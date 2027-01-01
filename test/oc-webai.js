// Nástroj web_ai na skutečném OpenCode (czek-guard): falešný model zavolá web_ai → guard pošle dotaz na
// CZEK_WEBAIL_URL (tady falešný server místo race proxy czek-ai) → odpověď dorazí modelu; SHODNÝ prompt 2×
// guard zablokuje BEZ druhého requestu na server (brzda smyček). Skutečné weby testuje test/webai-engine.js.
// OPENCODE_BIN=<opencode> [OMNI_PLUGIN_DIR=~/.config/opencode/plugins/omniroute] node test/oc-webai.js
'use strict';
const assert = require('assert');
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http');
const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const pluginSrc = process.env.OMNI_PLUGIN_DIR || require('../src/omniroute').findPlugin();
  if (!pluginSrc) { console.log('oc-webai SKIP (plugin OmniRoute není nainstalovaný)'); return; }
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-ocwebai-')));
  const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const PROMPT = 'Co je 2+2? Odpověz jednou větou.';
  const calls = [];
  const fakeWebai = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => {
      const action = req.url.split('/').pop(); const body = JSON.parse(b || '{}'); calls.push({ action, body });
      res.writeHead(200, { 'content-type': 'application/json' });
      if (action === 'ask') return res.end(JSON.stringify({ ok: true, status: 'ok', service: 'zai', text: 'Dvě a dvě jsou čtyři.' }));
      res.end(JSON.stringify({ error: 'unexpected ' + action }));
    });
  });
  await new Promise((r) => fakeWebai.listen(0, '127.0.0.1', r));
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'), CZEK_WEBAIL_URL: `http://127.0.0.1:${fakeWebai.address().port}/czek/webai` });
  delete env.OPENCODE_CONFIG_DIR; process.env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME; process.env.XDG_DATA_HOME = env.XDG_DATA_HOME; delete process.env.OPENCODE_CONFIG_DIR;
  const proj = x('proj'); env.PWD = proj;
  const results = []; let toolNames = []; let toolDesc = {}; let step = 0;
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
      toolDesc = Object.fromEntries(j.tools.map((t) => [t.function.name, t.function.description || '']));
      const last = j.messages[j.messages.length - 1];
      if (last.role === 'tool') results.push(typeof last.content === 'string' ? last.content : JSON.stringify(last.content));
      const tc = (name, args) => res.end(ch({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_' + step, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }, null) + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
      step++;
      if (step === 1) return tc('web_ai', { prompt: PROMPT, service: 'zai' });
      if (step === 2) return tc('web_ai', { prompt: PROMPT, service: 'zai' }); // stejný dotaz znovu → guard má blokovat
      res.end(ch({ role: 'assistant', content: 'done' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n');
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
    await post(`/session/${s.id}/message`, { model: { providerID: 'opencode-omniroute', modelID: 'zdarma-max' }, parts: [{ type: 'text', text: 'zeptej se ChatGPT: spočítej 2+2' }] });
    assert.ok(toolNames.includes('web_ai'), 'nástroj web_ai registrován: ' + toolNames.join(','));
    assert.ok((toolDesc.web_ai || '').length > 0 && toolDesc.web_ai.length <= 700, 'popis ≤ 700 znaků, je ' + (toolDesc.web_ai || '').length);
    assert.equal(calls.length, 1, 'stejný prompt 2× → jen 1 request na server, bylo jich ' + calls.length);
    assert.equal(calls[0]?.body.prompt, PROMPT);
    assert.equal(path.resolve(calls[0]?.body.dir || '').toLowerCase(), path.resolve(proj).toLowerCase(), 'složka projektu: ' + calls[0]?.body.dir);
    assert.match(results[0] || '', /Dvě a dvě jsou čtyři/);
    assert.match(results[1] || '', /already sent/i, 'druhý stejný prompt: blok guardu, bylo: ' + (results[1] || '').slice(0, 200));
    console.log('oc-webai OK (skutečný OpenCode + czek-guard: web_ai → CZEK_WEBAIL_URL se složkou projektu, odpověď modelu; stejný dotaz 2× zablokován bez 2. requestu; popis nástroje ' + toolDesc.web_ai.length + ' znaků)');
  } finally {
    if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} } else { try { child.kill('SIGKILL'); } catch {} }
    up.close(); fakeWebai.close(); setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} process.exit(); }, 2000);
  }
})().catch((e) => { console.error(e); process.exit(1); });