// Skutečný OpenCode + plugin OmniRoute + proxy závodu + falešný model. Tři věci ze skutečných chatů (20.–23. 12. 2026):
//  1) historie se zkrátí hned po zprávě s obrázky (přepnutí na model s menším kontextem) → model je i se zprávou dostane (dřív jen „Continue if you have next steps…“)
//  2) model dostal úkol, nic neudělal a skončil „…nebo jedu?“ → guard jednou odpoví, že ano; chtěl-li uživatel plán, ne
//  3) „záložky stále nejdou přesouvat“ → model dostane poznámku, ať nejdřív najde, proč minulá oprava nezabrala
// OPENCODE_BIN=<opencode> node test/oc-signals.js     PRED=1 = staré chování, jen vypíše, co model dostal; PART=1|2|3 jen jedna část
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');
const { createRaceProxy } = require('../src/race');
require('./opencode-bin').requireOpencode();

const PRED = process.env.PRED === '1';
const part = (k) => !process.env.PART || process.env.PART === String(k);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PNG = ['iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGM4ISeHFTEMLQkAkL9BAbKfPiIAAAAASUVORK5CYII=', 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGOQkzuBFTEMLQkAO79BAXNTPmcAAAAASUVORK5CYII='];
const textOf = (m) => (typeof m?.content === 'string' ? m.content : (m?.content || []).map((p) => p.text || `[${p.type}]`).join('\n'));

(async () => {
  const pluginSrc = process.env.OMNI_PLUGIN_DIR || require('../src/omniroute').findPlugin();
  if (!pluginSrc) { console.log('oc-signals SKIP (plugin OmniRoute není nainstalovaný)'); return; }
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-ocsig-')));
  const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache') });
  delete env.OPENCODE_CONFIG_DIR;
  process.env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME; process.env.XDG_DATA_HOME = env.XDG_DATA_HOME; delete process.env.OPENCODE_CONFIG_DIR;
  const guardLog = path.join(base, 'guard.jsonl');
  env.CZEK_GUARD_LOG = guardLog;
  if (PRED) { env.CZEK_KEEP_REQUEST = '0'; env.CZEK_COMPLAINTS = '0'; }
  const proj = x('proj');

  let script = () => 'Hotovo.'; let reqs = []; let n = 0;
  const model = (id) => ({ id, object: 'model', owned_by: 'omniroute', context_length: /big|low/.test(id) ? 1000000 : 131072, max_output_tokens: 32000, capabilities: { tool_calling: true } });
  const up = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => {
      const url = req.url.split('?')[0];
      const json = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (url === '/v1/models') return json({ object: 'list', data: ['m/a', 'm/b', 'm/big', 'zdarma-max', 'zdarma-low'].map(model) });
      const members = ['m/a', 'm/b'].map((m) => ({ kind: 'model', model: m }));
      if (url === '/api/combos') return json({ combos: [{ id: 'c-max', name: 'zdarma-max', models: members }, { id: 'c-low', name: 'zdarma-low', models: [{ kind: 'model', model: 'm/big' }] }] });
      if (url.startsWith('/api/')) return json({ combos: [], data: [] });
      const j = JSON.parse(b);
      const ch = (d, f, usage) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: d, finish_reason: f }], ...(usage ? { usage } : {}) })}\n\n`;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (!(j.tools || []).length) return res.end(ch({ role: 'assistant', content: 'Title' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n');
      if (j.model === 'm/b') return setTimeout(() => res.end(ch({ role: 'assistant', content: 'late' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n'), 8000); // druhý v závodě nikdy nevyhraje
      reqs.push(j);
      const r = script(++n, j);
      const usage = { prompt_tokens: r.tokens || 1000, completion_tokens: 5, total_tokens: (r.tokens || 1000) + 5 };
      if (r.tool) return res.end(ch({ role: 'assistant', tool_calls: [{ index: 0, id: 'c' + Date.now() + n, type: 'function', function: { name: r.tool, arguments: JSON.stringify(r.args) } }] }, null) + ch({}, 'tool_calls', usage) + 'data: [DONE]\n\n');
      res.end(ch({ role: 'assistant', content: r.text || r }, null) + ch({}, 'stop', usage) + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  let seen = 0;
  const proxy = createRaceProxy({ target: () => `http://127.0.0.1:${up.address().port}`, candidates: (m) => (m === 'zdarma-max' ? ['m/a', 'm/b'] : []), n: () => 2, graceMs: 100, imageDir: () => x('fallback'),
    vision: async () => ({ text: `Screenshot number ${++seen}.`, model: 'qwen3-vl-30b' }) });
  const proxyUrl = await proxy.listen(0);
  env.CZEK_VISION_URL = proxyUrl + '/czek/vision';
  const oc = require('../src/opencode');
  oc.writeConfig(0, [], { omniUrl: proxyUrl, omniKey: 'test-key', pluginSrc, snapshotOff: true, dcp: false, agentTips: false });
  env.PWD = proj;
  const port = 4900 + Math.floor(Math.random() * 90);
  const child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' });
  const u = `http://127.0.0.1:${port}`;
  const q = '?directory=' + encodeURIComponent(proj);
  const get = async (p) => (await fetch(u + p + q)).json();
  const post = async (p, body) => { const r = await (await fetch(u + p + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json(); if (!r?.id && !r?.info) console.log('  chyba OpenCode:', JSON.stringify(r).slice(0, 600)); return r; };
  const say = (id, text, files = [], modelID = 'zdarma-max') => post(`/session/${id}/message`, { model: { providerID: 'opencode-omniroute', modelID }, parts: [{ type: 'text', text }, ...files] });
  const idle = async (id) => { for (let i = 0, calm = 0; i < 80 && calm < 6; i++) { await sleep(400); calm = (await get('/session/status'))[id] ? 0 : calm + 1; } };
  const start = async (fn) => { script = fn; reqs = []; n = 0; return (await post('/session', {})).id; };
  const log = () => (fs.existsSync(guardLog) ? fs.readFileSync(guardLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const users = (j) => j.messages.filter((m) => m.role === 'user').map(textOf);
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok) break; } catch {} await sleep(500); }
    await get('/config/providers'); await sleep(1500);

    // 1) zpráva s obrázky těsně před zkrácením
    let id;
    if (part(1)) {
    id = await start((k) => (k === 2 ? { text: 'Hotovo, první verze běží.', tokens: 125000 } : k === 1 || k === 3 ? { tool: 'bash', args: { command: 'echo ahoj', description: 'test' } } : 'Hotovo.'));
    await say(id, 'udělej prohlížeč v Rustu', [], 'zdarma-low'); await idle(id);
    const ask = 'search engine vubec nevypada jak má, dávám ti fotku jak ted vypada a jak ma ted vypadat';
    await say(id, ask, PNG.map((d, i) => ({ type: 'file', mime: 'image/png', filename: `image${i}.png`, url: 'data:image/png;base64,' + d }))); await idle(id);
    const ms = await get(`/session/${id}/message`);
    if (process.env.DEBUG) console.log(ms.map((m) => [m.info.role, m.info.modelID, m.info.finish, m.info.tokens?.input, m.info.tokens?.total, (m.parts || []).map((p) => p.type + (p.type === 'text' ? ':' + p.text.slice(0, 50) : '')).join(' ')].join(' | ')).join('\n'), JSON.stringify((await get('/config/providers')).providers.find((p) => p.id === 'opencode-omniroute')?.models?.['zdarma-max']?.limit));
    assert.ok(ms.some((m) => (m.parts || []).some((p) => p.type === 'compaction')), 'historie se zkrátila');
    const after = reqs.slice(2);
    const got = users(after[0]).join('\n');
    console.log(`  po zkrácení model dostal: ${JSON.stringify(users(after[0]).pop().slice(0, 900))}`);
    if (PRED) { assert.ok(!got.includes('saved as')); console.log('oc-signals PRED: obrázky ani zpráva u modelu nejsou'); return; }
    assert.ok(users(after[0]).pop().includes(ask), 'zpráva doslova');
    assert.strictEqual((got.match(/Image from the user, saved as/g) || []).length, 2, 'oba obrázky uložené a popsané');
    assert.ok(!/stop and ask for clarification/.test(got));
    assert.ok(after.length >= 2, 'krok s nástrojem a po něm další');
    assert.strictEqual(users(after[1])[users(after[0]).length - 1], users(after[0]).pop(), 'další krok má stejnou předponu (cache)');
    assert.ok(!ms.some((m) => (m.parts || []).some((p) => p.type === 'text' && /word for word/.test(p.text))), 'v chatu uživatele se nic nemění');
    assert.strictEqual(log().filter((e) => e.kind === 'keep-request').length, 1);

    }

    // 2) „…nebo jedu?“
    if (part(2)) {
    const Q = 'Plán: 1. barvy, 2. rozložení. Začínám úpravou `styles.css`. Máš k tomu nějakou konkrétní poznámku, nebo jedu?';
    const plan = (k) => (k === 1 ? { tool: 'bash', args: { command: 'echo ahoj', description: 'test' } } : k === 2 ? Q : k === 3 ? { tool: 'write', args: { filePath: path.join(proj, 'styles.css'), content: 'body{color:#111}' } } : 'Hotovo.');
    id = await start(plan);
    await say(id, 'předělej ui, aby bylo prakticky 1:1 google chrome'); await sleep(1500); await idle(id);
    assert.strictEqual(reqs.filter((j) => users(j).pop().startsWith('You ended with a question about starting')).length, 2, 'výzva a po ní práce');
    assert.ok(fs.existsSync(path.join(proj, 'styles.css')), 'model po výzvě opravdu něco udělal');
    id = await start(plan);
    await say(id, 'nejdřív mi navrhni plán, jak předělat ui'); await sleep(1500); await idle(id);
    assert.strictEqual(n, 2, 'uživatel chtěl plán → rozhoduje on');

    }

    // 3) stále to nejde
    if (part(3)) {
    id = await start((k) => (k === 1 ? { tool: 'write', args: { filePath: path.join(proj, 'main.js'), content: '// tabs' } } : k === 2 ? 'Hotovo. Drag & Drop funguje přetažením myši.' : k === 3 ? { tool: 'bash', args: { command: 'echo ahoj', description: 'test' } } : 'Zkontrolováno.'));
    await say(id, 'udělej přesouvání záložek'); await idle(id);
    assert.ok(!/previous attempt did not fix/.test(users(reqs[0]).join()), 'první zadání bez poznámky');
    await say(id, 'záložky stále nejdou přesouvat'); await idle(id);
    const two = reqs.slice(2).map((j) => users(j).pop());
    assert.ok(two.length === 2 && two.every((t) => /^záložky stále nejdou přesouvat/.test(t) && /previous attempt did not fix this/.test(t) && /Drag & Drop funguje/.test(t)), JSON.stringify(two));
    const stored = (await get(`/session/${id}/message`)).filter((m) => m.info.role === 'user').pop().parts;
    assert.deepStrictEqual(stored.map((p) => !!p.synthetic), [false, true], 'poznámka je uložená a skrytá, za textem uživatele');
    }
    console.log('oc-signals OK (obrázky a zpráva přežijí zkrácení; „nebo jedu?“ → práce; „stále to nejde“ → nejdřív najít proč)');
  } finally {
    if (process.env.DEBUG) console.log(log().map((e) => e.kind + ': ' + String(e.msg || '').slice(0, 160)).join('\n'));
    if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} } else { try { child.kill('SIGKILL'); } catch {} }
    up.close(); proxy.close();
    setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} }, 1500);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
