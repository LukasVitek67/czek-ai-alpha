// Skutečný OpenCode + falešný model, který donekonečna volá totéž a blok od hlídače ignoruje (jako v chatu
// 8. 12.: 130× za sebou). Hlídač musí relaci zastavit, jednou poslat výzvu a po dalším opakování skončit.
//   OPENCODE_BIN=<opencode> node test/oc-loop-stop.js          LOOP_OFF=1 = bez zastavování (srovnání)
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');
require('./opencode-bin').requireOpencode();

const OFF = process.env.LOOP_OFF === '1';
const CAP = 60; // pojistka testu: víc kroků model nedostane
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-ocloop-')));
  const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache') });
  delete env.OPENCODE_CONFIG_DIR;
  process.env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME;
  delete process.env.OPENCODE_CONFIG_DIR;
  const proj = x('proj');
  const file = path.join(proj, 'a.txt');
  fs.writeFileSync(file, 'hello\n');

  const seen = [];
  const up = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => {
      if (!req.url.includes('chat/completions')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[]}'); return; }
      const j = JSON.parse(b);
      const agent = (j.tools || []).length > 0;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`;
      if (!agent) { res.end(ch({ role: 'assistant', content: 'Title' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n'); return; }
      seen.push(j);
      if (seen.length > CAP) { res.end(ch({ role: 'assistant', content: 'Giving up.' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n'); return; }
      res.end(ch({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_' + seen.length, type: 'function', function: { name: 'read', arguments: JSON.stringify({ filePath: file }) } }] }, null) + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));

  const oc = require('../src/opencode');
  oc.writeConfig(up.address().port, [], { tiers: [{ id: 'max', name: 'Max', keys: [] }], snapshotOff: true });
  const cfg = JSON.parse(fs.readFileSync(oc.CONFIG_FILE(), 'utf8'));
  if (OFF) {
    cfg.plugin = cfg.plugin.map((p) => (String(Array.isArray(p) ? p[0] : p).includes('czek-guard') ? [Array.isArray(p) ? p[0] : p, { ...(Array.isArray(p) ? p[1] : {}), loopStop: false }] : p));
    fs.writeFileSync(oc.CONFIG_FILE(), JSON.stringify(cfg, null, 2));
  }

  env.PWD = proj;
  env.CZEK_GUARD_LOG = path.join(base, 'guard.jsonl');
  const port = 4330 + Math.floor(Math.random() * 60);
  const child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' });
  const u = `http://127.0.0.1:${port}`;
  const q = '?directory=' + encodeURIComponent(proj);
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok) break; } catch {} await sleep(500); }
    const s = await (await fetch(u + '/session' + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json();
    const t0 = Date.now();
    await fetch(u + `/session/${s.id}/prompt_async` + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: { providerID: 'zdarma', modelID: 'max' }, parts: [{ type: 'text', text: 'read a.txt' }] }) });
    let last = -1; let quiet = 0;
    while (Date.now() - t0 < 180000) {
      await sleep(1000);
      quiet = seen.length === last ? quiet + 1 : 0; last = seen.length;
      if (seen.length && quiet >= 10) break;
    }
    const text = (m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content));
    const nudged = seen.findIndex((r) => r.messages.some((m) => m.role === 'user' && text(m).includes('czek-ai stopped a loop')));
    const log = fs.existsSync(env.CZEK_GUARD_LOG) ? fs.readFileSync(env.CZEK_GUARD_LOG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
    const stops = log.filter((l) => l.kind === 'loop-stop').map((l) => l.verdict);
    console.log(JSON.stringify({ loopStop: !OFF, modelCalls: seen.length, nudgeAtCall: nudged >= 0 ? nudged + 1 : null, stops }));
    if (!OFF) {
      assert.deepStrictEqual(stops, ['nudge', 'stop'], 'stop with advice once, then stop for good');
      assert.ok(nudged >= 0, 'advice message reached the model');
      assert.ok(seen.length <= 14, 'model calls: ' + seen.length);
      console.log(`oc-loop-stop OK (${seen.length} volání modelu místo ${CAP}+)`);
    }
  } finally {
    if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} } else { try { child.kill('SIGKILL'); } catch {} }
    up.close();
    setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} }, 1500);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
