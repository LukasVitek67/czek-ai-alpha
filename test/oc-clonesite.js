// Nástroj clone_site na skutečném OpenCode (czek-guard): falešný model zavolá clone_site na lokální stránku → kopie v
// <projekt>/.czek/clone/<host>/ (offline/index.html, snímky, design.json) a agent dostane stručný souhrn s hodnotami.
// OPENCODE_BIN=<opencode> node test/oc-clonesite.js   (potřebuje Chrome/Edge; bez prohlížeče SKIP jako guard-clonesite)
'use strict';
const assert = require('assert');
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http');
const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const pluginSrc = process.env.OMNI_PLUGIN_DIR || require('../src/omniroute').findPlugin();
  if (!pluginSrc) { console.log('oc-clonesite SKIP (plugin OmniRoute není nainstalovaný)'); return; }
  // stejná smlouva jako guard-clonesite: bez Chrome/Edge test nemůže běžet → SKIP, ne FAIL (na tomto Linux PC
  // systémový prohlížeč není; Chrome z puppeteer cache by u AppArmor bez --no-sandbox nenaběhl)
  const { findBrowser } = await import('../src/guard/clonesite.mjs');
  if (!findBrowser()) { console.log('oc-clonesite SKIP (Chrome/Edge není nainstalovaný)'); return; }
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-occlone-')));
  const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache') });
  delete env.OPENCODE_CONFIG_DIR; process.env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME; process.env.XDG_DATA_HOME = env.XDG_DATA_HOME; delete process.env.OPENCODE_CONFIG_DIR;
  const proj = x('proj'); env.PWD = proj;
  const site = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end('<!DOCTYPE html><title>Mini</title><style>body{margin:0;background:#112233;color:#eee;font:18px Georgia}h1{font-size:48px}</style><h1>Ahoj</h1>'); });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const siteUrl = `http://127.0.0.1:${site.address().port}/`;
  const results = []; let toolNames = [];
  const up = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => {
      const url = req.url.split('?')[0]; const json = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      const model = (id) => ({ id, object: 'model', owned_by: 'omniroute', context_length: 131072, max_output_tokens: 32000, capabilities: { tool_calling: true } });
      if (url === '/v1/models') return json({ object: 'list', data: ['m/a', 'zdarma-max'].map(model) });
      if (url === '/api/combos') return json({ combos: [{ id: 'c-max', name: 'zdarma-max', models: [{ kind: 'model', model: 'm/a' }] }] });
      if (url.startsWith('/api/')) return json({ combos: [], data: [] });
      const j = JSON.parse(b); const ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (!(j.tools || []).length) return res.end(ch({ role: 'assistant', content: 'Title' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n');
      toolNames = j.tools.map((t) => t.function.name);
      const last = j.messages[j.messages.length - 1];
      if (last.role === 'tool') { results.push(typeof last.content === 'string' ? last.content : JSON.stringify(last.content)); return res.end(ch({ role: 'assistant', content: 'ok' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n'); }
      res.end(ch({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_c', type: 'function', function: { name: 'clone_site', arguments: JSON.stringify({ url: siteUrl, mobile: false }) } }] }, null) + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const oc = require('../src/opencode');
  oc.writeConfig(0, [], { omniUrl: `http://127.0.0.1:${up.address().port}`, omniKey: 'test-key', pluginSrc, snapshotOff: true, dcp: false, agentTips: false });
  const port = require('./opencode-bin').freePort();
  const child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' });
  const u = `http://127.0.0.1:${port}`; const q = '?directory=' + encodeURIComponent(proj);
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok) break; } catch {} await sleep(500); }
    await sleep(2000);
    const post = async (p, body) => (await fetch(u + p + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
    const s = await post('/session', {});
    await post(`/session/${s.id}/message`, { model: { providerID: 'opencode-omniroute', modelID: 'zdarma-max' }, parts: [{ type: 'text', text: 'copy this site' }] });
    assert.ok(toolNames.includes('clone_site'), 'agent má nástroj clone_site: ' + toolNames.join(','));
    const r = results.at(-1) || '';
    console.log('  výsledek (začátek):', r.slice(0, 200).replace(/\n/g, ' '));
    assert.match(r, /^Cloned http:\/\/127\.0\.0\.1:\d+\//); assert.match(r, /48px/); assert.match(r, /rgb\(17, 34, 51\)/); assert.match(r, /Do not republish the other site/);
    const dir = path.join(proj, '.czek', 'clone', '127.0.0.1');
    for (const f of ['offline/index.html', 'desktop.png', 'design.json', 'page.mhtml']) assert.ok(fs.existsSync(path.join(dir, f)), f);
    console.log('oc-clonesite OK (skutečný OpenCode + czek-guard: clone_site → offline kopie, snímek, design.json, souhrn s hodnotami; nástroje: ' + toolNames.join(', ') + ')');
  } finally {
    if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} } else { try { child.kill('SIGKILL'); } catch {} }
    up.close(); site.close(); setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} process.exit(); }, 2000);
  }
})().catch((e) => { console.error(e); process.exit(1); });
