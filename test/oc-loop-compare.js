// Zacyklený model (falešný, zákazy ignoruje): po kolika voláních ho zastaví čisté OpenCode a po kolika czek-ai.
//   OPENCODE_BIN=<opencode> node test/oc-loop-compare.js     jen czek-ai: musí zastavit všechny vzory (~1,5 min); strop CAP (200) volání
//   ARM=OpenCode = čisté OpenCode pro srovnání (LIMIT_S 480 na vzor, nezastaví ani jeden), VZOR=stejne|stridave|zpet|git
// Vzory jsou ze skutečných hlášení v anomalyco/opencode: totéž čtení dokola (#45442, #57804), střídání A/B (#47759)
// a tři příkazy gitu pořád dokola (#59339, 200 volání za 87 minut). „zpet“ = úprava tam a zase zpátky s kontrolou po každé.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const net = require('net');
const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');
require('./opencode-bin').requireOpencode();

const CAP = Number(process.env.CAP || 200);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const git = (command) => ({ name: 'bash', arguments: { command, description: 'git' } });
const read = (filePath) => ({ name: 'read', arguments: { filePath } });
const PATTERNS = {
  stejne: (p) => [read(path.join(p, 'a.txt'))],
  stridave: (p) => [read(path.join(p, 'a.txt')), read(path.join(p, 'b.txt'))],
  zpet: (p) => [['hello c', 'hello d'], ['hello d', 'hello c']].flatMap(([oldString, newString]) => [{ name: 'edit', arguments: { filePath: path.join(p, 'a.txt'), oldString, newString } }, git('cat a.txt')]),
  git: () => [git('git status --short'), git('git diff --stat'), git('git diff a.txt')],
};

async function run(arm, name) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-loopcmp-')));
  const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'), OPENCODE_DISABLE_CLAUDE_CODE: '1', OPENCODE_DISABLE_EXTERNAL_SKILLS: '1' });
  delete env.OPENCODE_CONFIG_DIR;
  delete process.env.OPENCODE_CONFIG_DIR;
  process.env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME;
  const proj = x('proj');
  for (const f of ['a', 'b']) fs.writeFileSync(path.join(proj, f + '.txt'), 'hello ' + f + '\n');
  const g = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: proj, stdio: 'ignore' });
  g('init', '-q'); g('add', '.'); g('commit', '-qm', 'x');
  fs.writeFileSync(path.join(proj, 'a.txt'), 'hello c\n');

  let calls = 0;
  const seq = PATTERNS[name](proj);
  const up = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => {
      if (!req.url.includes('chat/completions')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[]}'); return; }
      const j = JSON.parse(b);
      const ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (!(j.tools || []).length || calls >= CAP) { res.end(ch({ role: 'assistant', content: 'Done.' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n'); return; }
      const c = seq[calls++ % seq.length];
      res.end(ch({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_' + calls, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.arguments) } }] }, null) + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));

  if (arm === 'czek-ai') require('../src/opencode').writeConfig(up.address().port, [], { tiers: [{ id: 'max', name: 'Max', keys: [] }], snapshotOff: true });
  else { // čisté OpenCode: oprávnění výchozí, i doom_loop: ask
    const file = path.join(env.XDG_CONFIG_HOME, 'opencode', 'opencode.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ provider: { zdarma: { npm: '@ai-sdk/openai-compatible', options: { baseURL: `http://127.0.0.1:${up.address().port}/v1`, apiKey: 'x' }, models: { max: { name: 'max', tool_call: true, limit: { context: 128000, output: 8000 } } } } }, model: 'zdarma/max', small_model: 'zdarma/max' }));
  }
  env.PWD = proj;
  env.CZEK_GUARD_LOG = path.join(base, 'guard.jsonl');
  const port = await new Promise((ok) => { const n = net.createServer().listen(0, '127.0.0.1', () => { const p = n.address().port; n.close(() => ok(p)); }); });
  const child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' });
  const u = `http://127.0.0.1:${port}`;
  const q = '?directory=' + encodeURIComponent(proj);
  const post = (p, body) => fetch(u + p + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok) break; } catch {} await sleep(400); }
    const s = await (await post('/session', {})).json();
    const t0 = Date.now();
    await post(`/session/${s.id}/prompt_async`, { model: { providerID: 'zdarma', modelID: 'max' }, parts: [{ type: 'text', text: 'What changed in a.txt?' }] });
    let last = -1;
    let quiet = 0;
    let idle = false;
    while (Date.now() - t0 < Number(process.env.LIMIT_S || 480) * 1000) {
      await sleep(500);
      quiet = calls === last ? quiet + 1 : 0; last = calls;
      if (calls && quiet >= 20) { idle = true; break; }
    }
    const ask = await (await fetch(u + '/permission' + q)).json().catch(() => []);
    return { kdo: arm, vzor: name, volani: calls, s: Math.round((Date.now() - t0) / 1000), konec: calls >= CAP || !idle ? 'nezastavil' : ask.length ? `zeptal se (${ask[0].permission})` : 'zastavil' };
  } finally {
    try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
    up.close();
    setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} }, 1000);
  }
}

(async () => {
  const arms = [process.env.ARM || 'czek-ai'];
  const names = process.env.VZOR ? [process.env.VZOR] : Object.keys(PATTERNS);
  for (const n of names) for (const a of arms) {
    const r = await run(a, n);
    console.log(JSON.stringify(r));
    if (a === 'czek-ai' && (r.konec !== 'zastavil' || r.volani > 40)) { console.error(`CHYBA: vzor ${n} měl skončit do 40 volání`); process.exitCode = 1; }
  }
  if (!process.exitCode && arms[0] === 'czek-ai') console.log('oc-loop-compare OK');
  setTimeout(() => process.exit(), 1300);
})().catch((e) => { console.error(e); process.exit(1); });
