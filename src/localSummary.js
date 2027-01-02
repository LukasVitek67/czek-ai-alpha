// Shrnutí historie bez modelu. Když se kontext plní, OpenCode pošle celou historii modelu a čeká na shrnutí;
// agent mezitím stojí. Změřeno na 194 skutečných voláních (3.–10. 12.): medián 28 s, 54× prázdná odpověď a
// 21× chyba. czek-ai ho proto složí sama přímo z textu požadavku (milisekundy, nemůže selhat na limitu):
// cíl, zadání uživatele doslova, upravené soubory, příkazy s výsledkem, poslední záměr agenta a minulé shrnutí.
// Oddíly a jejich pořadí jsou ty, které si OpenCode v požadavku vyžádá. ZDARMA_SUMMARY=model = zase přes model.

const { isInternalPrompt } = require('./guard/task-kind.cjs');
const AGENT_RE = /You are a context summarization agent/;
// zprávy „od uživatele“, které ve skutečnosti poslal OpenCode nebo czek-guard
const SYNTHETIC = /^(Continue if you have next steps|The previous attempt failed|Your previous (reply|tool call)|You announced|You ended with a question about starting|You answered as if|The model stopped|The project still does not compile|The conversation was compacted|The previous model \(|czek-ai stopped a loop|The previous request exceeded)/;
const KINDS = 'User|Assistant|Assistant reasoning|Assistant tool call|Tool result|Tool error';
const SPLIT = new RegExp(`^(?=\\[(?:${KINDS})\\]: )`, 'm');
const HEAD = new RegExp(`^\\[(${KINDS})\\]: `);
const EDITS = /^(edit|write|multiedit|apply_patch|edit_many)$/;
const AGENTS = /^(claude_code|codex|antigravity|acp)$/;
const MAX_CHARS = 7000; // modelová shrnutí měla medián 2 700, p90 3 500 znaků; rezerva na doslovné zadání

const textOf = (m) => (typeof m?.content === 'string' ? m.content : Array.isArray(m?.content) ? m.content.map((p) => p?.text || '').join('') : '');
const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
// Keep both the goal and end-of-message constraints within the original user excerpt budget.
const userText = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const userExcerpt = (s, n) => {
  if (s.length <= n) return s;
  const head = Math.floor((n - 1) * 2 / 3);
  const tail = n - 1 - head;
  const start = s.slice(0, head).replace(/[\uD800-\uDBFF]$/, '').trimEnd();
  const end = s.slice(-tail).replace(/^[\uDC00-\uDFFF]/, '').trimStart();
  return start + '…' + end;
};
const continueRequest = (text) => `Continue the latest user request: "${userExcerpt(text, 200)}"`;
const clean = (s) => String(s || '').replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').replace(/<dcp-[a-z-]+[^>]*>[\s\S]*?<\/dcp-[a-z-]+>/g, '').trim();

/** Je to požadavek OpenCode na shrnutí historie? */
function isSummaryRequest(body) {
  const m = body?.messages;
  if (!Array.isArray(m) || m.length < 2 || (Array.isArray(body.tools) && body.tools.length)) return false;
  return AGENT_RE.test(textOf(m[0]).slice(0, 400));
}

/** Rozebere požadavek: záznamy konverzace a minulé shrnutí. */
function parse(user) {
  const a = user.indexOf('<conversation>');
  const b = user.lastIndexOf('</conversation>');
  if (a < 0 || b <= a) return null;
  const entries = [];
  for (const chunk of user.slice(a + '<conversation>'.length, b).replace(/^\s+/, '').split(SPLIT)) {
    const h = HEAD.exec(chunk);
    if (h) entries.push({ kind: h[1], text: clean(chunk.slice(h[0].length)) });
  }
  const p = /<prior-summary>([\s\S]*?)<\/prior-summary>/.exec(user.slice(b));
  return { entries, prior: p ? p[1].trim() : '' };
}

/** Minulé shrnutí → { 'objective': [...], 'completed': [...] … } */
function sections(md) {
  const out = {};
  let key = '';
  for (const line of String(md).split('\n')) {
    const h = /^#{2,3}\s+(.+?)\s*$/.exec(line);
    if (h) { key = h[1].toLowerCase(); out[key] = []; continue; }
    const t = line.trim();
    if (!key || !t || /^(?:[-*]|\d+\.)?\s*\(none\)\.?$/i.test(t)) continue;
    const item = /^(?:[-*]|\d+\.)\s+(.*)$/.exec(t);
    if (item) out[key].push(item[1]);
    else if (out[key].length) out[key][out[key].length - 1] += ' ' + t;
    else out[key].push(t);
  }
  return out;
}

const arg = (json, key) => {
  const m = new RegExp(`"${key}":\\s*"((?:[^"\\\\]|\\\\.)*)`).exec(json);
  if (!m) return '';
  try { return JSON.parse(`"${m[1].replace(/\\$/, '')}"`); } catch { return m[1]; }
};
// stejný soubor píše model jako C:\…, C:/… i /c/… → jeden tvar
const short = (f) => String(f || '').replace(/\\/g, '/').replace(/^\/([a-z])\//i, (_, d) => d.toUpperCase() + ':/');
const relevantFileKey = (file) => {
  const full = short(file);
  return /^[a-z]:\//i.test(full) ? full.toLowerCase() : full;
};
const fileList = (json) => {
  if (!json.endsWith(')')) return [];
  try {
    const o = JSON.parse(json.slice(0, -1));
    const raw = Array.isArray(o?.edits) ? o.edits.map((x) => x?.filePath || x?.file_path) : Array.isArray(o?.files) ? o.files.map((x) => (typeof x === 'string' ? x : x?.filePath || x?.file_path || x?.path)) : [];
    return [...new Set(raw.filter(Boolean).map(short))];
  } catch { return []; }
};
const FAILED = /(^|\n)\s*(error\b|Error:|Traceback|fatal:)|command not found|No such file or directory|exit code [1-9]|SyntaxError|skončilo s kódem [1-9]/;
const hasFailed = (text) => FAILED.test(text.slice(0, 3000)) || (text.length > 3000 && FAILED.test(text.slice(-1000)));
const resultLine = (s, bad) => {
  const lines = String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);
  if (!lines.length) return 'no output';
  if (bad) return lines.find((x) => /error|not found|failed|fatal|no such|exit code [1-9]/i.test(x)) || lines[lines.length - 1];
  return lines[lines.length - 1];
};

// OpenCode starts a successful skill result with this named content wrapper.
// Trimmed outputs may lack the closing tag, but must still include some instructions.
function confirmedSkill(args, output) {
  const header = /^<skill_content name="([^"<>\r\n]+)">\r?\n/.exec(output);
  if (!header || !args.endsWith(')')) return '';
  const body = output.slice(header[0].length).trimStart();
  if (!body || /^<\/skill_content\s*>/.test(body) || body.startsWith('… [older skill output trimmed to save context:')) return '';
  try {
    const request = JSON.parse(args.slice(0, -1));
    return request && Object.hasOwn(request, 'name') && request.name === header[1] ? header[1] : '';
  } catch { return ''; }
}

/** Z historie vytáhne fakta: zadání, soubory, příkazy, chyby, načtené skills, úkoly, poslední úvahy. */
function facts(entries) {
  const f = { users: [], files: new Map(), runs: [], errors: [], skills: new Set(), todos: [], completedTodos: [], notes: [], noteFloor: 0 };
  const waiting = []; // volání bez výsledku (výsledky přicházejí ve stejném pořadí)
  let seq = 0;
  let latestTodoCall = null;
  for (const e of entries) {
    seq++;
    if (e.kind === 'User') {
      const t = e.text;
      if (t && !SYNTHETIC.test(t) && !isInternalPrompt(t)) {
        f.users.push(t);
        // Keep prior notes for context, but don't promote them as new plans.
        f.noteFloor = f.notes.length;
      }
    } else if (e.kind === 'Assistant' || e.kind === 'Assistant reasoning') {
      if (e.text) f.notes.push(e.text);
    } else if (e.kind === 'Assistant tool call') {
      const m = /^([\w-]+)\(/.exec(e.text);
      const tool = m ? m[1] : 'tool';
      const json = m ? e.text.slice(m[0].length) : e.text;
      const kind = AGENTS.test(tool) ? arg(json, 'kind') : '';
      const oneFile = short(arg(json, 'filePath') || arg(json, 'file_path'));
      const manyFiles = (tool === 'edit_many' || tool === 'read') ? fileList(json) : [];
      const call = { tool: kind || tool, file: oneFile, files: manyFiles.length ? manyFiles : oneFile ? [oneFile] : [], command: arg(json, 'command'), json };
      if (tool === 'todowrite') {
        latestTodoCall = call;
        f.completedTodos = [];
        // A partial or unacknowledged call may inform open tasks, but cannot retire archived work.
        try {
          const snapshot = json.endsWith(')') ? JSON.parse(json.slice(0, -1)).todos : null;
          if (Array.isArray(snapshot) && snapshot.length && snapshot.every((t) =>
            typeof t?.content === 'string' && typeof t.status === 'string')) {
            call.completedTodos = snapshot.filter((t) => t.status === 'completed').map((t) => t.content.trim());
          }
        } catch {}
        const todos = [...json.matchAll(/"content":\s*"((?:[^"\\]|\\.)*)"[^{}]*?"status":\s*"(\w+)"/g)].map((x) => ({ content: x[1], status: x[2] }));
        if (todos.length) f.todos = todos;
      }
      waiting.push(call);
    } else {
      const call = waiting.shift();
      if (!call) continue;
      const isError = e.kind === 'Tool error';
      if (/Blocked by czek-guard/.test(e.text)) continue; // zablokované opakování nic neudělalo
      if (call.tool === 'skill' && e.kind === 'Tool result') {
        const name = confirmedSkill(call.json, e.text);
        if (name) f.skills.add(name);
      }
      if (!isError && call === latestTodoCall && call.completedTodos) f.completedTodos = call.completedTodos;
      if (EDITS.test(call.tool) && call.files.length) {
        if (!isError) for (const file of call.files) { const x = f.files.get(file) || { edits: 0, reads: 0 }; x.edits++; x.at = seq; f.files.set(file, x); f.errors = f.errors.filter((err) => err.key !== file); }
        else f.errors.push({ key: call.files[0], text: `${call.tool} ${call.files[0]}: ${clip(resultLine(e.text, true), 160)}`, at: seq });
      } else if (call.tool === 'read' && call.files.length) {
        if (!isError) for (const file of call.files) { const x = f.files.get(file) || { edits: 0, reads: 0 }; x.reads++; x.at = seq; f.files.set(file, x); }
      } else if (call.tool === 'bash' && call.command) {
        const bad = isError || hasFailed(e.text);
        const cmd = clip(call.command, 150);
        f.runs = f.runs.filter((r) => r.cmd !== cmd);
        f.runs.push({ cmd, bad, line: clip(resultLine(e.text, bad), 140), at: seq });
        f.errors = f.errors.filter((x) => x.key !== cmd);
        if (bad) f.errors.push({ key: cmd, text: `\`${cmd}\` → ${clip(resultLine(e.text, true), 160)}`, at: seq });
      } else if (isError) {
        f.errors.push({ key: call.tool, text: `${call.tool}: ${clip(resultLine(e.text, true), 160)}`, at: seq });
      } else if (!['skill', 'todowrite', 'compress'].includes(call.tool)) {
        const what = clip(call.file || arg(call.json, 'pattern') || arg(call.json, 'url') || arg(call.json, 'action'), 90);
        const cmd = `${call.tool}${what ? ' ' + what : ''}`;
        f.runs = f.runs.filter((r) => r.cmd !== cmd);
        f.runs.push({ cmd, bad: false, line: clip(resultLine(e.text, false), 100), at: seq });
      }
    }
  }
  return f;
}

const NEXT = /^(?:(?:ok(?:ay)?|so|good|great|now)\b[,:.! ]*)?(?:now|next|then|let me|let'?s|i'?ll|i will|i need to|i should|we need to|teď|nyní|dále|musím|pojďme)\b/i;
function nextStep(notes, noteFloor) {
  const cutoff = Math.max(noteFloor, notes.length - 4);
  for (let i = notes.length - 1; i >= cutoff; i--) {
    const s = notes[i].split(/(?<=[.!?:])\s+|\n+/).map((x) => x.trim()).filter((x) => NEXT.test(x) && x.length > 15);
    if (s.length) return s[s.length - 1];
  }
  return '';
}

const bullets = (list, none = '(none)') => (list.length ? list.map((x) => '- ' + x).join('\n') : '- ' + none);
const keepEnds = (list, head, tail) => (list.length > head + tail ? [...list.slice(0, head), ...list.slice(-tail)] : list);
const uniq = (list) => { const seen = new Set(); return list.filter((x) => { const k = x.toLowerCase().replace(/\W+/g, ' ').trim().slice(0, 80); if (seen.has(k)) return false; seen.add(k); return true; }); };

/** messages požadavku na shrnutí → text shrnutí, nebo null (neznámý tvar → ať shrne model). */
function summarize(messages) {
  const parsed = parse(textOf(messages?.[messages.length - 1]));
  if (!parsed || (!parsed.entries.length && !parsed.prior)) return null;
  const p = sections(parsed.prior);
  const f = facts(parsed.entries);
  const get = (k) => p[k] || [];

  // Keep the original objective and the true latest request independent of detail deduplication.
  const users = f.users.map(userText);
  const priorObjective = get('objective');
  // Our format has one or more goals before this final, quoted slot.
  // Earlier rows or a lone lookalike can be the user's actual prose.
  const priorRequest = priorObjective.length > 1
    ? /^Latest user request: "(.{1,300})"$/.exec(priorObjective.at(-1)) : null;
  const objective = (priorRequest ? priorObjective.slice(0, -1) : priorObjective).slice(0, 2).map((x) => clip(x, 300));
  if (!objective.length && users.length) objective.push(userExcerpt(users[0], 300));
  const latestUser = users[users.length - 1] || '';
  const latest = latestUser ? `Latest user request: "${userExcerpt(latestUser, 300)}"` : priorRequest?.[0];
  if (latest) objective.push(latest);

  const oldDetails = get('important details').filter((x) => !x.startsWith('Skills already loaded'));
  const oldSaid = oldDetails.filter((x) => x.startsWith('User said'));
  // An exact repeat can restore an earlier instruction. Compare full current text before clipping.
  const currentSaid = [...new Set(users.slice().reverse())].reverse().map((u) => `User said: "${userExcerpt(u, 400)}"`);
  // An archived line containing an ellipsis might have been clipped; it does not prove equality.
  const seenSaid = new Set(currentSaid.filter((x) => !x.includes('…')));
  const archivedSaid = oldSaid.reverse().filter((x) => {
    if (x.includes('…')) return true;
    if (seenSaid.has(x)) return false;
    seenSaid.add(x);
    return true;
  }).reverse();
  const said = [...archivedSaid, ...currentSaid];
  const otherDetails = uniq(keepEnds(oldDetails.filter((x) => !x.startsWith('User said')).map((x) => clip(x, 280)), 4, 4));
  const details = [...otherDetails, ...keepEnds(said, 3, 5)];
  const loaded = new Set([...(get('important details').find((x) => x.startsWith('Skills already loaded'))?.split(':').slice(1).join(':').split(',').map((s) => s.trim()).filter(Boolean) || []), ...f.skills]);
  if (loaded.size) details.push(`Skills already loaded (do not load them again): ${[...loaded].slice(-20).join(', ')}`);

  const files = [...f.files].sort((x, y) => y[1].at - x[1].at);
  const edited = files.filter(([, x]) => x.edits).slice(0, 12).map(([file, x]) => `Changed ${file}${x.edits > 1 ? ` (${x.edits} edits)` : ''}`);
  const done = f.runs.filter((r) => !r.bad).slice(-6).map((r) => `Ran \`${r.cmd}\` → ${r.line}`);
  const completed = uniq([...get('completed').slice(-10).map((x) => clip(x, 220)), ...edited, ...done]).slice(-22);

  const active = f.notes.slice(-2).map((n) => clip(n, 450));
  if (!active.length) active.push(...get('active').slice(0, 3).map((x) => clip(x, 300)));
  const blocked = f.errors.slice(-3).map((e) => e.text);
  if (!blocked.length && !parsed.entries.length) blocked.push(...get('blocked').slice(0, 3));

  const open = f.todos.filter((t) => t.status === 'in_progress').concat(f.todos.filter((t) => t.status === 'pending'));
  const ns = nextStep(f.notes, f.noteFloor);
  const next = [];
  const seenNext = new Set();
  // Compare whole tasks before clipping their display text; signs and casing can change the instruction.
  for (const [content, limit] of [...(ns ? [[ns, 300]] : []), ...open.map((t) => [t.content, 200])]) {
    const key = content.trim();
    if (!key || seenNext.has(key)) continue;
    seenNext.add(key);
    next.push(clip(key, limit));
    if (next.length === 3) break;
  }
  if (!next.length) {
    const completedTasks = new Set(f.completedTodos);
    // Rebuild the owned 300-char excerpt's 200-char next move, not ordinary archived tasks.
    const superseded = latestUser && priorRequest ? continueRequest(priorRequest[1]) : '';
    const archived = get('next move').filter((x) => {
      const text = x.trim();
      if (superseded && text === superseded) return false;
      return text.endsWith('…') || !completedTasks.has(text);
    });
    next.push(...archived.slice(0, 2).map((x) => clip(x, 250)));
  }
  if (!next.length && latestUser) next.push(continueRequest(latestUser));

  const relevant = files.slice(0, 14).map(([file, x]) => `${file}: ${x.edits ? 'changed' : 'read'}`);
  const known = new Set(files.map(([file]) => relevantFileKey(file)));
  for (const r of get('relevant files')) {
    if (relevant.length >= 20) break;
    const path = r.split(/:\s/)[0].trim().replace(/^`([^`]+)`$/, '$1');
    const name = relevantFileKey(path);
    if (name && !known.has(name)) { known.add(name); relevant.push(clip(r, 160)); }
  }

  const build = (c, d) => [
    '## Objective', bullets(objective), '',
    '## Important Details', bullets(d), '',
    '## Work State', '### Completed', bullets(c), '### Active', bullets(active), '### Blocked', bullets(blocked), '',
    '## Next Move', (next.length ? next.slice(0, 3) : ['(none)']).map((x, i) => `${i + 1}. ${x}`).join('\n'), '',
    '## Relevant Files', bullets(relevant),
  ].join('\n');
  let c = completed; let d = details;
  let out = build(c, d);
  // moc dlouhé → nejdřív starší hotové věci, pak starší detaily; zadání a další krok zůstávají
  while (out.length > MAX_CHARS && c.length > 6) { c = c.slice(1); out = build(c, d); }
  while (out.length > MAX_CHARS && d.length > 6) { d = [...d.slice(0, 2), ...d.slice(3)]; out = build(c, d); }
  return out.slice(0, MAX_CHARS + 1500);
}

/** Odpoví OpenCode stejně jako model (SSE, nebo JSON bez streamu). */
function reply(res, body, text) {
  const base = { id: 'czek-summary-' + Date.now().toString(36), created: Math.floor(Date.now() / 1000), model: String(body.model || 'czek-ai') };
  const prompt = Math.ceil(JSON.stringify(body.messages || []).length / 4);
  const completion = Math.ceil(text.length / 4);
  const usage = { prompt_tokens: prompt, completion_tokens: completion, total_tokens: prompt + completion };
  if (!body.stream) {
    res.writeHead(200, { 'content-type': 'application/json', 'x-czek-summary': 'local' });
    res.end(JSON.stringify({ ...base, object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage }));
    return usage;
  }
  const chunk = (o) => `data: ${JSON.stringify({ ...base, object: 'chat.completion.chunk', ...o })}\n\n`;
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', 'x-czek-summary': 'local' });
  res.write(chunk({ choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }] }));
  res.write(chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }));
  if (body.stream_options?.include_usage) res.write(chunk({ choices: [], usage }));
  res.end('data: [DONE]\n\n');
  return usage;
}

module.exports = { isSummaryRequest, summarize, reply };
