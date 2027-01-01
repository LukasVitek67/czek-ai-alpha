// Skutečný OpenCode + falešný model: kolik definic nástrojů jde s krokem podle zadání (src/guard/toolgate.mjs).
//   OPENCODE_BIN=<opencode> node test/oc-toolgate.js
'use strict';
const assert = require('assert'); const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http');
const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');
require('./opencode-bin').requireOpencode();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-octg-'))), x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache') }); delete env.OPENCODE_CONFIG_DIR;
  env.CZEK_DESIGN_URL = env.CZEK_BROWSER_URL = 'http://127.0.0.1:9/x'; // jako v appce: plátno a prohlížeč jsou k dispozici
  const proj = x('proj'), seen = [];
  const up = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
    if (!req.url.includes('chat/completions')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"data":[]}'); }
    const j = JSON.parse(b), ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`;
    if ((j.tools || []).length) seen.push(j.tools);
    res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(ch({ role: 'assistant', content: 'Hotovo.' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n'); }); });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  process.env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME; delete process.env.OPENCODE_CONFIG_DIR;
  require('../src/opencode').writeConfig(up.address().port, [], { tiers: [{ id: 'max', name: 'Max', keys: [] }], snapshotOff: true, dcp: false, fullAuto: true });
  env.PWD = proj; const port = require('./opencode-bin').freePort(), u = `http://127.0.0.1:${port}`, q = '?directory=' + encodeURIComponent(proj);
  const child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' });
  let code = 1;
  try {
    for (let i = 0; i < 240; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).status) break; } catch {} await wait(250); }
    const post = async (p, body) => { const r = await fetch(u + p + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(90000) }); return r.json(); };
    const { providers } = await (await fetch(u + '/config/providers' + q)).json(), prov = providers.find((p) => Object.keys(p.models || {}).some((m) => /max/.test(m))), model = { providerID: prov.id, modelID: Object.keys(prov.models).find((m) => /max/.test(m)) };
    const ask = async (id, text) => { seen.length = 0; await post(`/session/${id}/message`, { model, parts: [{ type: 'text', text }] }); const t = seen.at(-1); return { names: t.map((y) => y.function.name), size: JSON.stringify(t).length }; };
    const s1 = await post('/session', {}), a = await ask(s1.id, 'oprav chybu v lib.rs, cargo check padá'), s2 = await post('/session', {}), w = await ask(s2.id, 'udělej web pro kavárnu');
    console.log(`oprava kódu: ${a.names.length} nástrojů, ${a.size} znaků | web: ${w.names.length} nástrojů, ${w.size} znaků`);
    for (const n of ['design', 'site_start', 'game_start', 'web_ai', 'css_find']) assert.ok(!a.names.includes(n), n + ' u opravy kódu nemá být');
    for (const n of ['read', 'edit', 'bash', 'grep', 'browser']) assert.ok(a.names.includes(n), n + ' chybí');
    assert.ok(w.names.includes('design') && w.names.includes('site_start') && !w.names.includes('game_start'));
    const b = await ask(s1.id, 'pokračuj'); assert.deepStrictEqual(b.names, a.names, 'pokračování beze změny');
    const c = await ask(s1.id, 'a teď předělej vzhled okna'); assert.ok(c.names.includes('design'), 'nová potřeba skupinu přidá');
    // zkrácení historie: pokračovací zprávu založí OpenCode sám (bez hooku chat.message) – seznam nástrojů musí platit dál
    seen.length = 0; await post(`/session/${s1.id}/summarize`, { ...model, auto: true }); for (let i = 0; i < 40 && !seen.length; i++) await wait(250);
    const d = (seen.at(-1) || []).map((y) => y.function.name); console.log(`po zkrácení historie: ${d.length} nástrojů, ${JSON.stringify(seen.at(-1) || []).length} znaků`);
    assert.deepStrictEqual(d, c.names, 'po zkrácení historie stejné nástroje jako předtím');
    console.log('oc-toolgate OK'); code = 0;
  } catch (e) { console.error(e); } finally { try { process.platform === 'win32' ? execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }) : child.kill('SIGKILL'); } catch {} process.exit(code); }
})();
