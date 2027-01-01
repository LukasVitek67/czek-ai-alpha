// Nástroj design (czek-guard → plátno czek-ai = FigCraft) na skutečném OpenCode: model vidí nástroj „design“, zavolá
// run (příkaz FigCraftu s parametry jako JSON) a batch; czek-ai je dostane s rozparsovanými parametry a složkou projektu
// relace a model dostane zpět výsledek. Server plátna = src/figcraft.js s falešnou obsluhou (FigCraft v panelu okna
// testuje test/app-design.js).
//   node test/oc-design.js
'use strict';
const assert = require('assert');
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http');
const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');
require('./opencode-bin').requireOpencode(); // JIT: pojistka proti spawn(null) – viz test/opencode-bin.js
const fc = require('../src/figcraft');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-ocdesign-')));
  const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache') });
  delete env.OPENCODE_CONFIG_DIR;
  const proj = x('proj');
  const apiCalls = [];
  const srv = fc.createServer({ webRoot: () => null, api: async (action, body) => {
    apiCalls.push({ action, body });
    if (action === 'draft') return { text: 'Draft saved to design/Original.figcraft.' };
    if (action === 'run') return { text: JSON.stringify({ id: 193 }) + '\n(saved to design/Untitled.figcraft)' };
    if (action === 'batch') return { text: JSON.stringify(body.commands.map((c, i) => ({ id: 194 + i }))) + '\n(saved to design/Untitled.figcraft)' };
    return { error: 'unexpected ' + action };
  } });
  await srv.listen(0);
  env.CZEK_DESIGN_URL = srv.apiUrl();
  const layout = {
    desktop: { height: 900, background: '#FFFFFF', layers: [{ x: 30, y: 30, width: 400, height: 50, color: '#202020', text: 'Northbank' }] },
    mobile: { height: 1200, background: '#FFFFFF', layers: [{ x: 15, y: 30, width: 300, height: 50, color: '#202020', text: 'Northbank' }] },
  };
  const CALLS = [
    { action: 'run', command: 'node.create', params: JSON.stringify({ type: 'frame', name: 'Home – phone', x: 0, y: 0, width: 390, height: 844 }) },
    { action: 'batch', label: 'Nadpis', commands: JSON.stringify([{ command: 'node.create', as: 't', params: { type: 'text', parent: 193, text: 'Úkoly na dnes' } }]) },
    { action: 'draft', name: 'Original', ...layout },
    { action: 'draft', name: 'Legacy', layout: JSON.stringify(layout) },
  ];
  let seenTool = null; let autoDesign = false; const results = [];
  const up = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => {
      if (!req.url.includes('chat/completions')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[]}'); return; }
      const j = JSON.parse(b);
      const ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (!(j.tools || []).length) { res.end(ch({ role: 'assistant', content: 'T' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n'); return; }
      autoDesign ||= j.messages.some(m => m.role === 'system' &&
        JSON.stringify(m.content).includes('use design draft with desktop and mobile boards'));
      seenTool = seenTool || (j.tools || []).find((t) => t.function?.name === 'design') || null;
      const tools = j.messages.filter((m) => m.role === 'tool');
      results.length = 0; results.push(...tools.map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))));
      if (tools.length < CALLS.length) {
        res.end(ch({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_' + tools.length, type: 'function', function: { name: 'design', arguments: JSON.stringify(CALLS[tools.length]) } }] }, null) + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
      } else res.end(ch({ role: 'assistant', content: 'done' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  process.env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME; delete process.env.OPENCODE_CONFIG_DIR;
  const oc = require('../src/opencode');
  oc.writeConfig(up.address().port, [], { tiers: [{ id: 'max', name: 'Max', keys: [] }], snapshotOff: true, dcp: false, fullAuto: true });
  env.PWD = proj;
  const port = require('./opencode-bin').freePort();
  const child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' });
  const u = `http://127.0.0.1:${port}`; const q = '?directory=' + encodeURIComponent(proj);
  try {
    for (let i = 0; i < 160; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).status) break; } catch {} await wait(250); }
    const s = await (await fetch(u + '/session' + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json();
    await fetch(u + `/session/${s.id}/message` + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: { providerID: 'zdarma', modelID: 'max' }, parts: [{ type: 'text', text: 'Create a responsive website for a Czech book exchange from scratch.' }] }), signal: AbortSignal.timeout(200000) }).then((r) => r.text());
    assert.ok(seenTool, 'model vidí nástroj design');
    assert.ok(autoDesign, 'plain website request enables FigCraft in the regular agent');
    console.log('popis nástroje:', seenTool.function.description.split('\n')[0]);
    assert.match(seenTool.function.description, /FigCraft/);
    assert.deepStrictEqual(seenTool.function.parameters.properties.action.enum, ['status', 'html', 'draft', 'commands', 'run', 'batch', 'inspect', 'screenshot', 'new', 'open', 'save', 'raw']);
    assert.deepStrictEqual(apiCalls.map((c) => c.action), ['run', 'batch', 'draft', 'draft'], 'všechny akce prošly na server plátna');
    assert.strictEqual(apiCalls[0].body.command, 'node.create');
    assert.deepStrictEqual(apiCalls[0].body.params, { type: 'frame', name: 'Home – phone', x: 0, y: 0, width: 390, height: 844 }, 'params jako objekt');
    assert.strictEqual(path.resolve(apiCalls[0].body.dir).toLowerCase(), path.resolve(proj).toLowerCase(), 'složka projektu relace');
    assert.strictEqual(apiCalls[1].body.commands[0].params.text, 'Úkoly na dnes');
    const boardSchema = seenTool.function.parameters.properties.desktop;
    assert.equal(boardSchema.type, 'object');
    assert.equal(boardSchema.properties.layers.items.properties.text.type, 'string');
    assert.deepStrictEqual(apiCalls[2].body.layout, layout, 'typed boards reach the canvas as objects');
    assert.deepStrictEqual(apiCalls[3].body.layout, layout, 'legacy layout JSON still works');
    assert.match(results[2], /Draft saved to design\/Original\.figcraft/);
    console.log('výsledky nástroje pro model:\n ' + results.map((r) => r.replace(/\s+/g, ' ')).join('\n '));
    assert.match(results[0], /"id":193[\s\S]*saved to design/, 'run: model dostal výsledek');
    assert.match(results[1], /"id":194/, 'batch: model dostal výsledek');
    console.log('oc-design OK (nástroj design v OpenCode: run + batch s JSON parametry přes server plátna, model dostal výsledky)');
  } finally {
    if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} } else { try { child.kill('SIGKILL'); } catch {} }
    up.close(); await srv.close();
    await wait(1500);
    try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
  }
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => setTimeout(() => process.exit(), 300));
