// Živá zkouška každého poskytovatele zvlášť, přímo (bez OmniRoute): seznam modelů, jeden malý dotaz s nástrojem, odkaz na klíč.
// CZEK_TEST_KEYS=<keys.json> node tools/funkce/poskytovatele.mjs [id,id…]   (bez klíčů jen bezklíčoví a adresy); výsledky zapíše do registru
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module'; import { execFileSync } from 'node:child_process';
const require = createRequire(import.meta.url), { PROVIDERS, chatUrlOf } = require('../../src/providers'), { ModelRegistry } = require('../../src/agent');
const HERE = path.dirname(fileURLToPath(import.meta.url)), file = process.env.CZEK_TEST_KEYS, raw = file ? JSON.parse(fs.readFileSync(file, 'utf8')).providers || {} : {};
const keys = Object.fromEntries(Object.entries(raw).map(([id, k]) => [id, typeof k === 'string' ? k : k?.key || ''])), secrets = Object.values(keys).filter((k) => k.length > 8);
const clean = (s) => secrets.reduce((t, k) => t.split(k).join('***'), String(s)).replace(/\s+/g, ' ').trim().slice(0, 150);
const only = process.argv[2]?.split(','), TOOLS = [{ type: 'function', function: { name: 'get_weather', description: 'Weather in a city', parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] } } }];
const get = async (url, o = {}) => { const r = await fetch(url, { redirect: 'follow', ...o, signal: AbortSignal.timeout(o.ms || 15000) }); return r; };

async function ask(p, key, model) {
  const t = Date.now(), r = await get(chatUrlOf(p, key), { method: 'POST', ms: 40000, headers: { 'content-type': 'application/json', ...(p.headers ? p.headers(key) : {}) }, body: JSON.stringify({ model, max_tokens: 400, messages: [{ role: 'user', content: 'What is the weather in Prague? Use the tool.' }], tools: TOOLS }) });
  const text = await r.text(); let m = null; try { m = JSON.parse(text).choices?.[0]?.message; } catch { /* není JSON */ }
  return { ok: r.ok && !!m, tool: m?.tool_calls?.[0]?.function?.name === 'get_weather', said: !!(m?.content || m?.reasoning_content || m?.reasoning || m?.tool_calls), status: r.status, s: ((Date.now() - t) / 1000).toFixed(1), err: r.ok ? '' : clean(text) };
}

async function one(p) {
  const key = keys[p.id] || '', usable = !p.needsKey || !!key, link = p.keyUrl ? await get(p.keyUrl, { headers: { 'user-agent': 'Mozilla/5.0' } }).then((r) => r.status, (e) => (/HEADERS_OVERFLOW/.test(e.cause?.code) ? 200 : clean(e.cause?.code || e.message))) : null; // moc hlaviček vadí jen Node, prohlížeči ne
  const linkNote = link === null || link < 400 || [401, 403, 405, 429].includes(link) ? '' : `odkaz na klíč nejde otevřít (${link})`;
  if (!usable) {
    const st = await get(`${p.baseUrl || chatUrlOf(p, 'x')}/models`).then((r) => r.status, (e) => clean(e.cause?.code || e.message));
    if (p.local || /127\.0\.0\.1|localhost/.test(p.baseUrl || '')) return ['nelze', 'na tomto počítači neběží']; const alive = typeof st === 'number' && st < 500, open = st === 200 ? await p.listModels('').then((l) => `veřejný seznam přečten: ${l.length} modelů${l.length ? '' : ' zdarma'}`, (e) => 'veřejný seznam nejde přečíst: ' + clean(e.message)) : '';
    return [alive && !linkNote && !/nejde/.test(open) ? 'nelze' : 'chyba', [alive ? `bez klíče neověřeno, služba odpovídá (${st})` : `služba neodpovídá (${st})`, open, linkNote].filter(Boolean).join('; ')];
  }
  let list = []; try { list = await p.listModels(key); } catch (e) { return [p.local ? 'nelze' : 'chyba', p.local ? 'na tomto počítači neběží' : 'seznam modelů: ' + clean(e.message)]; }
  if (!list.length) return [p.local ? 'nelze' : 'chyba', p.local ? 'na tomto počítači neběží' : 'prázdný seznam modelů'];
  if (p.kind === 'horde') return ['ok', `${list.length} modelů od dobrovolníků (dotaz čeká ve frontě, měří test horde)`];
  const settings = { providers: Object.fromEntries(PROVIDERS.map((x) => [x.id, { enabled: x.id === p.id, key: keys[x.id] || '' }])), customProviders: [], favorites: [], fallback: true };
  const reg = new ModelRegistry(() => settings), { models } = await reg.list(), order = reg.autoOrder(models.filter((m) => m.provider === p.id)); let last = null; const tried = [];
  // vzácné denní limity: u Gemini Flash-Lite, ne nejsilnější model
  const pick = (p.id === 'gemini' ? order.filter((m) => /3\.1-flash-lite/.test(m.id)) : order).slice(0, 4);
  for (const m of pick) { last = await ask(p, key, m.id).catch((e) => ({ ok: false, status: clean(e.cause?.code || e.name), err: '' })); tried.push(`${m.id} ${last.ok ? last.s + ' s' : last.status}`); if (last.ok && last.said) return [last.tool && !linkNote ? 'ok' : 'omezeně', [`${list.length} modelů; ${m.id} ${last.tool ? 'zavolal nástroj' : 'odpověděl bez nástroje'} za ${last.s} s`, tried.length > 1 ? 'předtím ' + tried.slice(0, -1).join(', ') : '', linkNote].filter(Boolean).join('; ')]; }
  if (tried.every((t) => /429$/.test(t))) return ['omezeně', `${list.length} modelů, teď je vyčerpaný limit (429)${last?.err ? ': ' + last.err : ''}`];
  if (tried.every((t) => /402$/.test(t))) return ['omezeně', `${list.length} modelů, účet zdarma nemá kredit (402)`];
  return ['chyba', `${list.length} modelů, ale žádný z ${tried.length} neodpověděl: ${tried.join(', ')}${last?.err ? ' – ' + last.err : ''}`];
}

const todo = PROVIDERS.filter((p) => !only || only.includes(p.id));
const res = await Promise.all(todo.map(async (p) => { const r = await Promise.race([one(p).catch((e) => ['chyba', clean(e.message)]), new Promise((ok) => setTimeout(ok, 150000, ['chyba', 'nestihlo se do 150 s']))]); return [p, ...r]; }));
for (const [p, st, note] of res) { execFileSync(process.execPath, [path.join(HERE, '../funkce.mjs'), 'zive', 'poskytovatel:' + p.id, st, note], { stdio: ['ignore', 'ignore', 'inherit'] }); console.log(`${st.padEnd(8)} ${p.id.padEnd(13)} ${note}`); }
process.exit(0);
