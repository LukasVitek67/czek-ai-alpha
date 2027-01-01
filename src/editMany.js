'use strict';
// edit_many: víc úprav jedním voláním. Slabší modely pošlou v kroku jediné volání, i když jim prompt říká opak: Gemini 3.1
// Flash-Lite dělal 25. 12. 2026 na opravě šesti chyb osm kroků za sebou jen s jednou úpravou (13 kroků místo 6), Nemotron
// 3.5 Lightning osm z čtyřiceti. Každý krok posílá celou konverzaci znovu a u Flash-Lite ukrojí i z limitu za minutu.
//
// Nástroj existuje jen mezi appkou a modelem: proxy závodu ho přidá do dotazu a jeho volání v odpovědi rozepíše na
// obyčejná volání edit (a write u nových souborů). OpenCode, czek-guard, povolení, vracení změn i zobrazení v okně tak
// pracují s jednotlivými úpravami jako vždy. V historii je model dostane zase složené do jednoho volání (foldCalls): Gemini 3.1
// Flash-Lite s rozepsanou historií hotové úpravy poslal znovu v 7 z 9 pokusů, se složenou v 0 ze 7. CZEK_EDIT_MANY=0 vypne.
const { StringDecoder } = require('string_decoder');
const { looseJson, pathBack } = require('./guard/loosejson.cjs'); // cesty se zpětným lomítkem, které JSON nezná

const NAME = 'edit_many', MAX_EDITS = 40;
const REPAIR_TOOLS = /^(?:read|write|read_many|glob|grep|bash)$/;
const PATH_KEYS = ['filePath', 'file_path', 'filepath', 'path', 'workdir'];
function repairArgs(raw) {
  try { JSON.parse(raw); return raw; } catch { /* opravit jen neplatný JSON */ }
  const j = looseJson(raw);
  if (!j || typeof j !== 'object' || Array.isArray(j)) return raw;
  const fixed = { ...j };
  for (const k of PATH_KEYS) if (typeof fixed[k] === 'string') fixed[k] = pathBack(fixed[k]);
  for (const k of ['files', 'paths']) if (Array.isArray(fixed[k])) fixed[k] = fixed[k].map((v) => (typeof v === 'string' ? pathBack(v) : v));
  return JSON.stringify(fixed);
}
const isValidJson = (s) => { if (typeof s !== 'string' || !s.trim()) return false; try { JSON.parse(s); return true; } catch { return false; } };
const SKIP = /claude|codex|gpt-[45](?!.*oss)|(?:^|[/_-])o[34](?:-|$)/i; // tyhle modely posílají víc volání v jednom kroku samy
const TOOL = { type: 'function', function: { name: NAME,
  description: [
    'Make several changes in ONE call, in one file or in many. Use it instead of edit and write whenever you already know two or more changes: every separate message costs the user about 30 seconds.',
    '- Change in an existing file: filePath, oldString, newString (works exactly like edit: oldString must match the file exactly and only once, or set replaceAll).',
    '- New file: filePath and content.',
    'Before calling, think through the whole task and put every change you already know into this one call. The changes are applied in the given order and each one reports its own result.',
    'Example: {"edits":[{"filePath":"src/a.js","oldString":"return x","newString":"return x + 1"},{"filePath":"src/b.js","oldString":"let n = 0","newString":"let n = 1"}]}',
  ].join('\n'),
  parameters: { type: 'object', required: ['edits'], properties: { edits: { type: 'array', description: 'All changes you already know, in the order they should be applied.', items: { type: 'object', required: ['filePath'], properties: {
    filePath: { type: 'string', description: 'File to change or create' },
    oldString: { type: 'string', description: 'Exact text to replace' },
    newString: { type: 'string', description: 'Text to put in its place' },
    replaceAll: { type: 'boolean', description: 'Replace every occurrence of oldString' },
    content: { type: 'string', description: 'Only for a new file: its whole content (instead of oldString and newString)' },
  } } } } } } };

const on = () => process.env.CZEK_EDIT_MANY !== '0';
const nameOf = (t) => t?.function?.name;

/** Nástroje dotazu s edit_many navíc; beze změny, když se nehodí (nemá edit s očekávanými parametry, silný model…). */
function withEditMany(tools, model = '') {
  if (!on() || !Array.isArray(tools) || SKIP.test(String(model)) || tools.some((t) => nameOf(t) === NAME)) return tools;
  const has = (name, ...p) => tools.findIndex((t) => nameOf(t) === name && p.every((k) => t.function.parameters?.properties?.[k])), i = has('edit', 'filePath', 'oldString', 'newString');
  if (i < 0 || has('write', 'filePath', 'content') < 0) return tools;
  const step = tools[i].function.parameters.properties.step, f = TOOL.function, one = step ? { ...TOOL, function: { ...f, parameters: { ...f.parameters, properties: { ...f.parameters.properties, step } } } } : TOOL; // číslo kroku ze seznamu úkolů (src/guard/plan.mjs)
  return [...tools.slice(0, i + 1), one, ...tools.slice(i + 1)];
}

/** Celé objekty z useknutého JSON pole: „{"edits":[{…},{…},{"file“ → první dva. */
function whole(text) {
  const out = []; let depth = 0, from = -1, str = false;
  for (let i = Math.max(0, text.indexOf('[')); i < text.length; i++) {
    const c = text[i];
    if (str) { if (c === '\\') i++; else if (c === '"') str = false; continue; }
    if (c === '"') str = true;
    else if (c === '{') { if (!depth++) from = i; }
    else if (c === '}' && depth && !--depth) { const o = looseJson(text.slice(from, i + 1)); if (o) out.push(o); }
  }
  return out;
}

/** Argumenty edit_many → [{ name: 'edit' | 'write', args }]; prázdné = nic použitelného. */
function toCalls(raw) {
  let j = looseJson(raw) ?? whole(String(raw || ''));
  for (let k = 0; k < 2 && typeof j === 'string'; k++) j = looseJson(j) ?? whole(j);
  let list = Array.isArray(j) ? j : j?.edits ?? j?.changes ?? (j?.filePath || j?.file_path ? [j] : []);
  if (typeof list === 'string') list = looseJson(list) ?? whole(list);
  const out = [], pathOf = (e) => pathBack(e?.filePath ?? e?.file_path ?? e?.filepath ?? e?.path ?? e?.file ?? e?.filename ?? e?.file_name), common = pathOf(j); // soubor jednou nahoře = tvar nástroje MultiEdit
  for (const e of (Array.isArray(list) ? list : [list]).slice(0, MAX_EDITS)) {
    const filePath = pathOf(e) ?? common; if (typeof filePath !== 'string' || !filePath) continue;
    const oldString = e.oldString ?? e.old_string ?? e.old_str ?? e.oldText ?? e.old_text, newString = e.newString ?? e.new_string ?? e.new_str ?? e.newText ?? e.new_text ?? e.replace ?? e.replacement, content = e.content ?? e.contents ?? e.text ?? e.file_text;
    if (typeof content === 'string' && !oldString) out.push({ name: 'write', args: { filePath, content } });
    else if (typeof oldString === 'string' && typeof newString === 'string') out.push({ name: 'edit', args: { filePath, oldString, newString, ...(e.replaceAll ?? e.replace_all ? { replaceAll: true } : {}) } });
  }
  if (out[0] && !Array.isArray(j)) for (const k of ['plan', 'step']) if (j?.[k] !== undefined) out[0].args[k] = j[k];
  return out;
}

/** Přepisuje proud odpovědi (SSE, tvar OpenAI) po událostech; události bez volání nástroje nechává být. */
class Expander {
  constructor(onExpand = () => {}) { this.next = 0; this.index = new Map(); this.open = null; this.onExpand = onExpand; }
  /** Rozepíše dokončené volání edit_many na jednotlivá. První si nechá id i další pole původního volání (podpis Gemini). */
  close() {
    const o = this.open; this.open = null; if (!o) return [];
    // „edit“ s polem edits: model si nástroje popletl (skutečný běh 25. 12.); obyčejný edit i ostatní nástroje projdou s opravou JSON
    if (o.repair) return [{ ...o.more, index: o.at, function: { arguments: repairArgs(o.args) } }];
    if (o.plain) { const j = looseJson(o.args); if (!j || typeof j !== 'object' || j.oldString != null || !j.edits) {
      return [{ ...o.first, index: this.next++, function: { ...o.first.function, arguments: repairArgs(o.args) } }];
    } }
    const calls = toCalls(o.args), id = String(o.first.id || `call_${Date.now().toString(36)}`);
    this.onExpand(calls.length);
    if (!calls.length) return [{ ...o.first, index: this.next++, function: { ...o.first.function, name: 'edit', arguments: o.args || '{}' } }]; // OpenCode modelu napíše, co je špatně
    return calls.map((c, k) => ({ ...(k ? { type: 'function' } : o.first), index: this.next++, id: k ? `${id.slice(0, 56)}_${k}` : id, function: { ...(k ? {} : o.first.function), name: c.name, arguments: JSON.stringify(c.args) } }));
  }
  /** Text jedné události → text k odeslání. */
  feed(ev) {
    if (!this.open && !ev.includes('tool_calls')) return ev;
    const data = ev.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
    if (data === '[DONE]') { const rest = this.close(); return rest.length ? this.wrap({ choices: [{ index: 0, delta: { tool_calls: rest }, finish_reason: null }] }) + ev : ev; }
    let j; try { j = JSON.parse(data); } catch { return ev; }
    const c = j?.choices?.[0], delta = c?.delta, tcs = delta?.tool_calls;
    if (!c || (!Array.isArray(tcs) && !(c.finish_reason && this.open))) return ev;
    const out = []; let changed = false;
    for (const tc of Array.isArray(tcs) ? tcs : []) {
      const i = tc.index ?? 0;
      if (this.open?.i === i && !(tc.id && this.open.first.id && tc.id !== this.open.first.id)) { this.open.args += tc.function?.arguments || ''; changed = true; for (const [k, v] of Object.entries(tc)) if (!/^(?:index|id|type|function)$/.test(k)) (this.open.more || this.open.first)[k] = v; continue; }
      if (this.open) { out.push(...this.close()); changed = true; } // začalo další volání → předchozí je celé
      if (nameOf(tc) === NAME || nameOf(tc) === 'edit') { this.open = { i, first: { ...tc }, args: tc.function.arguments || '', plain: nameOf(tc) === 'edit' }; this.index.set(i, -1); changed = true; continue; }
      if (REPAIR_TOOLS.test(nameOf(tc) || '') && !isValidJson(tc.function?.arguments)) { // začátek volání jde hned, ať je v chatu vidět, že model píše soubor; argumenty až celé a opravené
        const at = this.next++; this.open = { i, at, first: tc, more: {}, args: tc.function?.arguments || '', repair: true }; this.index.set(i, at); changed = true; out.push({ ...tc, index: at, function: { ...tc.function, arguments: '' } }); continue; }
      if (nameOf(tc) || !this.index.has(i)) this.index.set(i, this.next++);
      const to = this.index.get(i); if (to !== i) changed = true; out.push({ ...tc, index: to });
    }
    if (c.finish_reason && this.open) { out.push(...this.close()); changed = true; }
    if (!changed) return ev;
    const { tool_calls, ...rest } = delta || {};
    return this.wrap({ ...j, choices: [{ ...c, delta: out.length ? { ...rest, tool_calls: out } : rest }, ...j.choices.slice(1)] });
  }
  wrap(j) { return `data: ${JSON.stringify(j)}\n\n`; }
}

/**
 * Historie pro model: úpravy rozepsané z jednoho edit_many složí zpátky do jednoho volání a jednoho výsledku, tedy do tvaru,
 * v jakém je model opravdu poslal. Rozepsané ho mátly: Gemini si podle podpisu pamatuje jedno volání se šesti úpravami,
 * v historii ale viděl jen první (OmniRoute volání bez podpisu vynechá) a ostatní poslal znovu.
 */
function foldCalls(messages) {
  if (!on() || !Array.isArray(messages)) return messages;
  const parse = (c) => { if (!/^(?:edit|write)$/.test(nameOf(c) || '')) return null; try { const a = JSON.parse(c.function.arguments); return a && typeof a.filePath === 'string' ? a : null; } catch { return null; } };
  const textOf = (m) => (typeof m?.content === 'string' ? m.content : Array.isArray(m?.content) ? m.content.map((p) => p?.text || '').join('') : 'no result');
  let changed = false, into = new Map(); const out = []; // into: id výsledku → { at: kde ve výstupu je společný výsledek, n: kolikátý }
  for (const m of messages) {
    if (m?.role === 'assistant') {
      into = new Map(); const calls = []; let g = null;
      for (const c of m.tool_calls || []) {
        const a = parse(c);
        if (g && a && c.id === `${g.key}_${g.edits.length}`) { g.edits.push(a); g.ids.push(c.id); continue; }
        g = { call: c, key: String(c.id || '').slice(0, 56), edits: [a], ids: [c.id] }; calls.push(g);
      }
      if (!calls.some((x) => x.edits.length > 1)) { out.push(m); continue; }
      changed = true;
      out.push({ ...m, tool_calls: calls.map((x) => (x.edits.length > 1 ? { ...x.call, function: { ...x.call.function, name: NAME, arguments: JSON.stringify(((e) => { const { plan, step, ...first } = e[0]; return { edits: [first, ...e.slice(1)], ...(plan === undefined ? {} : { plan }), ...(step === undefined ? {} : { step }) }; })(x.edits)) } } : x.call)) });
      for (const x of calls) if (x.edits.length > 1) { const box = { at: -1, texts: x.ids.map(() => 'no result') }; x.ids.forEach((id, n) => into.set(id, { box, n, id: x.call.id })); }
      continue;
    }
    const to = m?.role === 'tool' && into.get(m.tool_call_id); if (!to) { out.push(m); continue; }
    to.box.texts[to.n] = textOf(m); const content = to.box.texts.map((t, i) => `${i + 1}. ${t}`).join('\n');
    if (to.box.at < 0) { to.box.at = out.length; out.push({ ...m, tool_call_id: to.id, content }); } else out[to.box.at] = { ...out[to.box.at], content };
  }
  return changed ? out : messages;
}

/** Odpověď klientovi půjde přes Expander; chyby a jiné odpovědi než proud projdou beze změny. */
function expandResponse(res, onExpand) {
  const write = res.write.bind(res), end = res.end.bind(res), head = res.writeHead.bind(res), dec = new StringDecoder('utf8');
  let x = null, buf = '';
  const take = (text, last) => {
    buf += text; let out = '', i;
    while ((i = buf.search(/\r?\n\r?\n/)) >= 0) { const n = /^\r?\n\r?\n/.exec(buf.slice(i))[0].length; out += x.feed(buf.slice(0, i + n)); buf = buf.slice(i + n); }
    if (last && buf) { out += buf; buf = ''; }
    return out;
  };
  res.writeHead = (status, ...a) => {
    const h = a.find((v) => v && typeof v === 'object') || {}, type = Object.entries(h).find(([k]) => k.toLowerCase() === 'content-type')?.[1];
    if (/event-stream/i.test(String(type || '')) && !Object.entries(h).some(([k, v]) => k.toLowerCase() === 'content-encoding' && /gzip|br|deflate/i.test(String(v)))) x = new Expander(onExpand);
    return head(status, ...a);
  };
  res.write = (c, ...a) => { if (!x) return write(c, ...a); const t = take(typeof c === 'string' ? c : dec.write(c), false); return t ? write(t, ...a) : true; };
  res.end = (c, ...a) => { if (!x || typeof c === 'function') { const t = x ? take(dec.end(), true) : ''; if (t) write(t); return end(c, ...a); } const t = take((c == null ? '' : typeof c === 'string' ? c : dec.write(c)) + dec.end(), true); return t ? end(t, ...a) : end(...a); };
  return res;
}

module.exports = { NAME, TOOL, withEditMany, foldCalls, toCalls, Expander, expandResponse };
