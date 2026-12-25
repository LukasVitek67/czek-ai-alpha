// Skutečný OpenCode (izolované XDG) + falešný model: než agent po větší práci skončí, dostane jednou zpátky zadání (i soubor,
// na který odkazuje) a zkontroluje ho bod po bodu (src/guard/review.mjs). Malá úprava, otázka ani CZEK_FINISH_REVIEW=0 kontrolu nespustí.
//   OPENCODE_BIN=<opencode> node test/oc-review.js
'use strict';
const assert = require('assert'); const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http'); const net = require('net');
const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');
require('./opencode-bin').requireOpencode();
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });

/** reply(n, poslední zpráva uživatele) = text (konec), nebo [[nástroj, argumenty], …]. */
async function scenario(name, text, reply, { env: extra = {}, waitMs = 5000 } = {}) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-ocrev-'))); const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'), ...extra }); delete env.OPENCODE_CONFIG_DIR; process.env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME; delete process.env.OPENCODE_CONFIG_DIR;
  const guardLog = env.CZEK_GUARD_LOG = path.join(base, 'guard.jsonl'); const proj = x('proj'); fs.mkdirSync(path.join(proj, 'docs')); fs.writeFileSync(path.join(proj, 'docs', 'UKOL.md'), '# Úkol\n1. a.txt\n2. b.txt\n3. c.txt\n');
  const users = []; let n = 0;
  const up = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
    if (!req.url.includes('chat/completions')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[]}'); return; }
    const j = JSON.parse(b), ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (!(j.tools || []).length) { res.end(ch({ role: 'assistant', content: 'Title' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n'); return; }
    const lu = [...j.messages].reverse().find((m) => m.role === 'user'); const t = typeof lu.content === 'string' ? lu.content : lu.content.map((p) => p.text || '').join('\n'); if (users.at(-1) !== t) users.push(t);
    const r = reply(++n, t);
    if (typeof r === 'string') res.end(ch({ role: 'assistant', content: r }, null) + ch({}, 'stop') + 'data: [DONE]\n\n');
    else res.end(ch({ role: 'assistant', tool_calls: r.map(([tool, args], i) => ({ index: i, id: `c${n}_${i}`, type: 'function', function: { name: tool, arguments: JSON.stringify(args) } })) }, null) + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
  }); });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const oc = require('../src/opencode'); oc.writeConfig(up.address().port, [], { tiers: [{ id: 'max', name: 'Max', keys: [] }], fullAuto: true, snapshotOff: true, dcp: false }); env.PWD = proj;
  const port = await freePort(), child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' });
  const u = `http://127.0.0.1:${port}`, q = '?directory=' + encodeURIComponent(proj), post = async (p, body) => (await fetch(u + p + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
    const s = await post('/session', {}); await post(`/session/${s.id}/message`, { model: { providerID: 'zdarma', modelID: 'max' }, parts: [{ type: 'text', text }] });
    await new Promise((r) => setTimeout(r, waitMs));
    const log = fs.existsSync(guardLog) ? fs.readFileSync(guardLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []; if (process.env.DEBUG) console.log(log.map((e) => e.kind + ': ' + String(e.msg || '').slice(0, 160)).join('\n'));
    const out = { reviews: log.filter((e) => e.kind === 'review').length, result: log.find((e) => e.kind === 'review-result'), prompt: users.find((t) => t.startsWith('czek-ai: before you finish')) || '', users: users.length, files: fs.readdirSync(proj).filter((f) => f.endsWith('.txt')).sort().join() };
    console.log(`  [${name}] kontrol ${out.reviews}, soubory ${out.files || '–'}, úprav po kontrole ${out.result?.writes ?? '–'}`); return out;
  } finally {
    if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} } else { try { child.kill('SIGKILL'); } catch {} }
    up.close(); setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} }, 1500);
  }
}
const W = (f) => ['write', { filePath: f, content: f + '\n' }];
(async () => {
  // model udělá dva ze tří bodů a ohlásí hotovo → kontrola → dodělá třetí → konec, druhá kontrola nepřijde
  const lazy = (n, t) => (t.startsWith('czek-ai: before you finish') ? (lazy.done ? 'Hotovo, všechny tři body.' : ((lazy.done = true), [W('c.txt')])) : n === 1 ? [W('a.txt'), W('b.txt')] : 'Hotovo.');
  const a = await scenario('nedodělaný úkol', 'udělej prosím docs/UKOL.md', lazy);
  assert.strictEqual(a.reviews, 1, 'jedna kontrola'); assert.strictEqual(a.files, 'a.txt,b.txt,c.txt', 'chybějící bod se dodělal'); assert.strictEqual(a.result?.writes, 1, 'v logu je, co kontrola přinesla');
  assert.match(a.prompt, /udělej prosím docs\/UKOL\.md/, 'zadání doslova'); assert.match(a.prompt, /requirements are in docs\/UKOL\.md: read it again/, 'soubor se zadáním');
  const small = await scenario('malá úprava', 'oprav překlep v a.txt', (n) => (n === 1 ? [W('a.txt')] : 'Opraveno.'), { waitMs: 3500 }); assert.strictEqual(small.reviews, 0, 'malá úprava bez kontroly');
  const ask = await scenario('končí otázkou', 'udělej docs/UKOL.md', (n) => (n === 1 ? [W('a.txt'), W('b.txt')] : 'Jakou chceš barvu?'), { waitMs: 3500 }); assert.strictEqual(ask.reviews, 0, 'na otázku odpoví uživatel');
  const off = await scenario('vypnuto', 'udělej docs/UKOL.md', (n) => (n === 1 ? [W('a.txt'), W('b.txt')] : 'Hotovo.'), { waitMs: 3500, env: { CZEK_FINISH_REVIEW: '0' } }); assert.strictEqual(off.reviews, 0, 'vypínač');
  // „Dokonči…“ je taky úkol; testy neprošly a model tvrdí opak (codestral 25. 12.) → zpráva to řekne rovnou, model opraví a testy projdou
  const T = (bad) => ['write', { filePath: 't.js', content: `console.log('# tests 15\\n# pass ${bad ? 9 : 15}\\n# fail ${bad ? 6 : 0}'); process.exit(${bad ? 1 : 0});\n` }], P = ['write', { filePath: 'package.json', content: '{"name":"x","version":"1.0.0","scripts":{"test":"node t.js"}}' }], run = ['bash', { command: 'npm test' }];
  const liar = (n, t) => (t.startsWith('czek-ai: before you finish') ? (liar.fixed ? 'Opraveno, 15 z 15.' : ((liar.fixed = true), [T(false), run])) : n === 1 ? [P, T(true), run] : 'Projekt byl dokončen a všechny testy prošly.');
  const f = await scenario('neprošlé testy', 'Dokonči tenhle projekt podle README.md, ať projdou všechny testy (npm test).', liar, { waitMs: 9000 });
  assert.strictEqual(f.reviews, 1); assert.match(f.prompt, /It is not finished: your last run of `npm test` FAILED \(6 failing\)/); assert.strictEqual(f.result?.writes, 1);
  console.log('oc-review OK'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
