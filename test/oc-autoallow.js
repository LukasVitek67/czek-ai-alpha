// „Povolit vše“ na skutečném OpenCode: oprávnění bash = ask → agent se zeptá (událost permission.asked) → czek-ai odpoví
// „povolit jednou“ (src/autoAllow.js) → příkaz doběhne. Bez odpovědi agent čeká (kontrola, že se opravdu ptá).
// OPENCODE_BIN=<opencode> node test/oc-autoallow.js
'use strict';
const assert = require('assert');
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http');
const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');
const { autoAllow, replyFor } = require('../src/autoAllow');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  // jednotkově: tvar odpovědi pro obě generace API, jiné události se ignorují
  assert.deepStrictEqual(replyFor({ payload: { type: 'permission.asked', properties: { id: 'per_1', sessionID: 's1' } }, directory: 'C:/p' }), { path: 'permission/per_1/reply?directory=C%3A%2Fp', body: { reply: 'once' }, pr: { id: 'per_1', sessionID: 's1' } });
  assert.strictEqual(replyFor({ payload: { type: 'permission.updated', properties: { id: 'p2', sessionID: 's9' } } }).path, 'session/s9/permissions/p2');
  assert.strictEqual(replyFor({ payload: { type: 'permission.updated', properties: { id: 'p2', sessionID: 's9' } } }).body.response, 'once');
  assert.strictEqual(replyFor({ payload: { type: 'session.status', properties: { id: 'x' } } }), null);
  assert.strictEqual(autoAllow('http://127.0.0.1:1', { payload: { type: 'message.updated', properties: {} } }), null);

  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-ocaa-')));
  const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache') });
  delete env.OPENCODE_CONFIG_DIR; const proj = x('proj'); env.PWD = proj;
  const results = [];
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
      res.end(ch({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_b', type: 'function', function: { name: 'bash', arguments: JSON.stringify({ command: 'echo permission-ok-42', description: 'echo' }) } }] }, null) + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const cfgDir = path.join(env.XDG_CONFIG_HOME, 'opencode'); fs.mkdirSync(cfgDir, { recursive: true });
  fs.writeFileSync(path.join(cfgDir, 'opencode.json'), JSON.stringify({ $schema: 'https://opencode.ai/config.json', permission: { bash: 'ask' }, provider: { fake: { npm: '@ai-sdk/openai-compatible', name: 'fake', options: { baseURL: `http://127.0.0.1:${up.address().port}/v1`, apiKey: 'k' }, models: { a: { name: 'a', tool_call: true, limit: { context: 131072, output: 8000 } } } } }, model: 'fake/a' }));
  const port = 4333; const u = `http://127.0.0.1:${port}`; const q = '?directory=' + encodeURIComponent(proj);
  const child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' });
  const ctrl = new AbortController(); const asked = []; let enabled = false; const logs = [];
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok) break; } catch {} await sleep(500); }
    (async () => { // stejná smyčka jako startOcEvents v main.js
      const r = await fetch(u + '/global/event', { signal: ctrl.signal, headers: { accept: 'text/event-stream' } }); const dec = new TextDecoder(); let buf = '';
      for await (const c of r.body) { buf += dec.decode(c, { stream: true }).replace(/\r\n/g, '\n'); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const ev = buf.slice(0, i); buf = buf.slice(i + 2); const l = ev.split('\n').find((z) => z.startsWith('data:')); if (!l) continue; try { const o = JSON.parse(l.slice(5)); if (/^permission\./.test(o?.payload?.type || '')) asked.push(o.payload.type); if (enabled) autoAllow(u, o, (...a) => logs.push(a.join(' '))); } catch {} } }
    })().catch(() => {});
    await sleep(1500);
    const post = async (p, body) => (await fetch(u + p + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
    const msg = (sid, text) => fetch(u + `/session/${sid}/message` + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: { providerID: 'fake', modelID: 'a' }, parts: [{ type: 'text', text }] }), signal: AbortSignal.timeout(60000) });

    // 1) bez režimu: agent se zeptá a čeká (příkaz neběží)
    const s1 = await post('/session', {}); msg(s1.id, 'run it').catch(() => {});
    for (let i = 0; i < 60 && !asked.length; i++) await sleep(250);
    assert.ok(asked.length, 'agent se zeptá na oprávnění (událost permission.*)');
    await sleep(1500); assert.strictEqual(results.length, 0, 'bez povolení příkaz neběží');
    console.log('  událost:', asked[0], '→ příkaz čeká');

    // 2) „povolit vše“ zapnuto: nová relace → czek-ai odpoví sama → příkaz doběhne
    enabled = true;
    const s2 = await post('/session', {}); await msg(s2.id, 'run it again');
    assert.ok(results.some((r) => /permission-ok-42/.test(r)), 'příkaz doběhl po automatickém povolení: ' + results.join(' | ').slice(0, 200));
    assert.ok(logs.some((l) => /povoleno/.test(l)), 'záznam v logu: ' + logs.join(' | '));
    console.log('oc-autoallow OK (skutečný OpenCode: ask → bez režimu čeká, s režimem czek-ai povolí jednou a příkaz doběhne; ' + logs[0] + ')');
  } finally {
    ctrl.abort();
    try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
    up.close(); setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} process.exit(); }, 1500);
  }
})().catch((e) => { console.error(e); process.exit(1); });
