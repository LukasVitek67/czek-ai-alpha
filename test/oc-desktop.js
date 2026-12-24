// Skutečný OpenCode + plugin + falešný model + napodobenina prohlížeče czek-ai: projekt Tauri.
//  1) model napíše přesouvání přes dragstart → hned u zápisu se dozví, že to v okně Tauri nefunguje; skončí „hotovo“ bez
//     pohledu na okno → jednou výzva vyzkoušet appku → otevře ji nástrojem browser (app, drag, to projdou až do czek-ai)
//  2) model appku po změně sám otevřel → žádná výzva
// OPENCODE_BIN=<opencode> node test/oc-desktop.js     PRED=1 = bez toho (CZEK_DESKTOP=0): „hotovo“ projde
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');
require('./opencode-bin').requireOpencode();
const PRED = process.env.PRED === '1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const textOf = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || `[${p.type}]`).join('\n'));

(async () => {
  const pluginSrc = process.env.OMNI_PLUGIN_DIR || require('../src/omniroute').findPlugin();
  if (!pluginSrc) { console.log('oc-desktop SKIP (plugin OmniRoute není nainstalovaný)'); return; }
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-ocdesk-')));
  const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache') });
  delete env.OPENCODE_CONFIG_DIR;
  process.env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME; process.env.XDG_DATA_HOME = env.XDG_DATA_HOME; delete process.env.OPENCODE_CONFIG_DIR;
  env.CZEK_GUARD_LOG = path.join(base, 'guard.jsonl');
  if (PRED) env.CZEK_DESKTOP = '0';
  const proj = x('proj'); x('proj/gui/src'); x('proj/gui/src-tauri');
  fs.writeFileSync(path.join(proj, 'gui/src-tauri/tauri.conf.json'), '{"app":{"windows":[{"title":"X"}]}}');

  let script = () => 'Hotovo.'; let reqs = []; let n = 0; const opened = [];
  const up = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => {
      const url = req.url.split('?')[0];
      const json = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (url.startsWith('/czek/browser/')) { const a = url.split('/').pop(); const j = JSON.parse(b); opened.push({ a, ...j }); return json({ text: a === 'open' ? 'Opened the desktop app gui (WebView2), window "X", 900 ms.\n@e1 tab "A"\n@e2 tab "B"' : 'drag @e1 done.' }); }
      if (url === '/v1/models') return json({ object: 'list', data: [{ id: 'zdarma-max', object: 'model', owned_by: 'omniroute', context_length: 131072, max_output_tokens: 32000, capabilities: { tool_calling: true } }] });
      if (url === '/api/combos') return json({ combos: [{ id: 'c', name: 'zdarma-max', models: [{ kind: 'model', model: 'm/a' }] }] });
      if (url.startsWith('/api/')) return json({ combos: [], data: [] });
      const j = JSON.parse(b);
      const ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: d, finish_reason: f }], usage: { prompt_tokens: 1000, completion_tokens: 5, total_tokens: 1005 } })}\n\n`;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (!(j.tools || []).length) return res.end(ch({ role: 'assistant', content: 'Title' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n');
      reqs.push(j);
      const r = script(++n, j);
      if (r.tool) return res.end(ch({ role: 'assistant', tool_calls: [{ index: 0, id: 'c' + Date.now() + n, type: 'function', function: { name: r.tool, arguments: JSON.stringify(r.args) } }] }, null) + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
      res.end(ch({ role: 'assistant', content: r }, null) + ch({}, 'stop') + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const upUrl = `http://127.0.0.1:${up.address().port}`;
  env.CZEK_BROWSER_URL = upUrl + '/czek/browser';
  require('../src/opencode').writeConfig(0, [], { omniUrl: upUrl, omniKey: 'test-key', pluginSrc, snapshotOff: true, dcp: false, agentTips: false });
  env.PWD = proj;
  const port = 4900 + Math.floor(Math.random() * 90);
  const child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' });
  const u = `http://127.0.0.1:${port}`; const q = '?directory=' + encodeURIComponent(proj);
  const get = async (p) => (await fetch(u + p + q)).json();
  const post = async (p, body) => (await fetch(u + p + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  const idle = async (id) => { for (let i = 0, calm = 0; i < 60 && calm < 6; i++) { await sleep(300); calm = (await get('/session/status'))[id] ? 0 : calm + 1; } };
  const run = async (fn, text) => { script = fn; reqs = []; n = 0; opened.length = 0; const id = (await post('/session', {})).id; await post(`/session/${id}/message`, { model: { providerID: 'opencode-omniroute', modelID: 'zdarma-max' }, parts: [{ type: 'text', text }] }); await sleep(1200); await idle(id); return reqs[reqs.length - 1].messages.map((m) => m.role + ': ' + textOf(m)).join('\n---\n'); };
  const write = (content) => ({ tool: 'write', args: { filePath: path.join(proj, 'gui', 'src', 'main.js'), content } });
  const PREFIX = 'you changed the window of a desktop app';
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok) break; } catch {} await sleep(400); }
    await get('/config/providers'); await sleep(1200);
    let all = await run((k) => (k === 1 ? write('tab.draggable = true; tab.addEventListener("dragstart", f);') : k === 2 ? 'Hotovo, záložky jdou přesouvat.' : k === 3 ? { tool: 'browser', args: { action: 'open', app: 'gui', then: '[{"action":"act","ref":"@e1","do":"drag","to":"@e2"}]' } } : 'Vyzkoušeno v okně.'), 'přidej přesouvání záložek myší');
    if (PRED) { assert.ok(!all.includes(PREFIX) && !/does not work with a real mouse|you can operate its real window/.test(all)); assert.strictEqual(n, 2); console.log('oc-desktop PRED: model skončil „hotovo“ po 2 dotazech, o nefunkčním tažení se nedozvěděl'); return; }
    assert.match(all, /tool: [\s\S]*does not work with a real mouse/, 'upozornění u zápisu');
    assert.strictEqual((all.match(/you can operate its real window: browser open app="gui"/g) || []).length, 1, 'jednou za chat: okno jde ovládat');
    assert.strictEqual((all.match(new RegExp(PREFIX, 'g')) || []).length, 1, 'jedna výzva'); assert.match(all, /browser open app="gui"/);
    assert.deepStrictEqual(opened.map((o) => [o.a, o.app || '', o.do || '', o.to || '']), [['open', 'gui', '', ''], ['act', '', 'drag', '@e2']]); assert.strictEqual(path.resolve(opened[0].dir), proj);
    assert.strictEqual(n, 4);
    all = await run((k) => (k === 1 ? write('el.onpointerdown = f;') : k === 2 ? { tool: 'browser', args: { action: 'open', app: 'gui' } } : 'Hotovo.'), 'uprav barvu záložek');
    assert.ok(!all.includes(PREFIX)); assert.strictEqual(n, 3);
    console.log('oc-desktop OK (tažení HTML5 v Tauri → upozornění; neprohlédnuté okno → jedna výzva; open app a drag dojdou do czek-ai)');
  } finally {
    if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} } else { try { child.kill('SIGKILL'); } catch {} }
    up.close(); up.closeAllConnections?.();
    setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} }, 1500);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
