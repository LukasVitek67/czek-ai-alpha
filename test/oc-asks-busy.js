// IT 62 (focus soudu IT 61 #1): signál pendingAsks na skutečném OpenCode s falešným modelem – BEZ skutečných
// modelů (B kolo). Ověřuje smlouvu událostí /global/event, na které stojí applyAskEvent (src/blankRecovery.js):
// permission.asked (properties.id) → pendingAsks=1 → agentBusy=true (hlídač NESMÍ restartovat – režim run4);
// odpověď přes skutečnou cestu z src/autoAllow.js (permission/{id}/reply) → permission.replied
// (properties.requestID) → pendingAsks=0 → agentBusy=false (obnova SMÍ) a agent pokračuje (příkaz doběhne).
// OPENCODE_BIN=<opencode> node test/oc-asks-busy.js
'use strict';
const assert = require('assert');
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http');
const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');
const { applyAskEvent, agentBusy } = require('../src/blankRecovery');
const { replyFor } = require('../src/autoAllow');
require('./opencode-bin').requireOpencode(); // JIT: pojistka proti spawn(null) – viz test/opencode-bin.js
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-ocasks-')));
  const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache') });
  delete env.OPENCODE_CONFIG_DIR; const proj = x('proj'); env.PWD = proj;
  const types = []; const results = []; let asks = new Set(); let askedEv = null;
  const up = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => {
      const url = req.url.split('?')[0]; const json = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (url === '/v1/models') return json({ object: 'list', data: [{ id: 'm/a', object: 'model', owned_by: 'x', context_length: 131072, max_output_tokens: 8000, capabilities: { tool_calling: true } }] });
      const j = JSON.parse(b); const ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (!(j.tools || []).length) return res.end(ch({ role: 'assistant', content: 'Title' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n');
      const last = j.messages[j.messages.length - 1];
      if (last.role === 'tool') { results.push(typeof last.content === 'string' ? last.content : JSON.stringify(last.content)); return res.end(ch({ role: 'assistant', content: 'done' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n'); }
      res.end(ch({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_b', type: 'function', function: { name: 'bash', arguments: JSON.stringify({ command: 'echo asks-ok-62', description: 'echo' }) } }] }, null) + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const cfgDir = path.join(env.XDG_CONFIG_HOME, 'opencode'); fs.mkdirSync(cfgDir, { recursive: true });
  fs.writeFileSync(path.join(cfgDir, 'opencode.json'), JSON.stringify({ $schema: 'https://opencode.ai/config.json', permission: { bash: 'ask' }, provider: { fake: { npm: '@ai-sdk/openai-compatible', name: 'fake', options: { baseURL: `http://127.0.0.1:${up.address().port}/v1`, apiKey: 'k' }, models: { a: { name: 'a', tool_call: true, limit: { context: 131072, output: 8000 } } } } }, model: 'fake/a' }));
  const port = require('./opencode-bin').freePort(); const u = `http://127.0.0.1:${port}`; const q = '?directory=' + encodeURIComponent(proj);
  const child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore', detached: process.platform !== 'win32' });
  const ctrl = new AbortController();
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok) break; } catch {} await sleep(500); }
    (async () => { // stejná smyčka jako startOcEvents v main.js + krmení applyAskEvent (IT 62)
      const r = await fetch(u + '/global/event', { signal: ctrl.signal, headers: { accept: 'text/event-stream' } }); const dec = new TextDecoder(); let buf = '';
      for await (const c of r.body) { buf += dec.decode(c, { stream: true }).replace(/\r\n/g, '\n'); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const ev = buf.slice(0, i); buf = buf.slice(i + 2); const l = ev.split('\n').find((z) => z.startsWith('data:')); if (!l) continue; try { const o = JSON.parse(l.slice(5)); const pl = o?.payload; if (pl?.type) types.push(pl.type); if (pl?.type === 'permission.asked' && !askedEv) askedEv = o; asks = applyAskEvent(asks, pl); } catch {} } }
    })().catch(() => {});
    await sleep(1500);
    const post = async (p, body) => (await fetch(u + p + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
    // 1) model zavolá bash → OpenCode se zeptá na povolení → pendingAsks=1, hlídač MUSÍ být busy (režim run4)
    const s1 = await post('/session', {});
    fetch(u + `/session/${s1.id}/message` + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: { providerID: 'fake', modelID: 'a' }, parts: [{ type: 'text', text: 'run it' }] }), signal: AbortSignal.timeout(60000) }).catch(() => {});
    for (let i = 0; i < 120 && !asks.size; i++) await sleep(250);
    assert.ok(asks.size >= 1, 'permission.asked musí přijít a zvětšit pendingAsks');
    assert.ok(types.includes('permission.asked'), 'na streamu je permission.asked');
    assert.strictEqual(agentBusy({ pendingAsks: asks.size }), true, 'zatímco žádost nevyřízena, hlídač musí být zablokovaný');
    console.log('  permission.asked →', [...asks][0], '→ agentBusy=true (obnova zablokována)');
    // 2) odpověď přes skutečnou cestu z autoAllow → permission.replied → pendingAsks=0, obnova SMÍ
    const rep = replyFor(askedEv);
    assert.ok(rep && rep.path.startsWith('permission/'), 'autoAllow zná cestu pro odpověď: ' + (rep && rep.path));
    await fetch(u + '/' + rep.path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(rep.body) });
    for (let i = 0; i < 60 && asks.size; i++) await sleep(250);
    assert.strictEqual(asks.size, 0, 'permission.replied musí vyčistit pendingAsks');
    assert.ok(types.includes('permission.replied'), 'na streamu je permission.replied (types: ' + [...new Set(types)].join(', ') + ')');
    assert.strictEqual(agentBusy({ pendingAsks: asks.size }), false, 'po odpovědi je obnova opět povolena');
    for (let i = 0; i < 40 && !results.some((r) => /asks-ok-62/.test(r)); i++) await sleep(250);
    assert.ok(results.some((r) => /asks-ok-62/.test(r)), 'po povolení příkaz doběhl: ' + results.join(' | ').slice(0, 200));
    await sleep(1500); assert.strictEqual(asks.size, 0, 'pendingAsks zůstává vyčištěný (žádné flapping)');
    console.log('oc-asks-busy OK (skutečný OpenCode + falešný model: asked → busy=true, reply → busy=false + příkaz doběhl; eventy na streamu: ' + [...new Set(types)].join(', ') + ')');
  } finally {
    ctrl.abort();
    try { if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); else process.kill(-child.pid, 'SIGKILL'); } catch {}
    up.close(); setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} process.exit(); }, 1000);
  }
})().catch((e) => { console.error(e); process.exit(1); });