// Skutečný OpenCode (izolované XDG) + falešný model, který pořád vrací 529 „overloaded“ (jako Z.ai 13. 11.).
// Bez guardu OpenCode opakuje donekonečna („retrying … attempt #N“) a relace nikdy není idle (seznam úkolů
// visí). czek-guard musí požadavek po 3 pokusech zastavit → relace idle, model dostal jen pár požadavků.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');
require('./opencode-bin').requireOpencode(); // JIT: pojistka proti spawn(null) – viz test/opencode-bin.js

(async () => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-ocresume-')));
  const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache') });
  delete env.OPENCODE_CONFIG_DIR;
  env.CZEK_RETRY_RESUME_SEC = '1,1'; 
  process.env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME;
  delete process.env.OPENCODE_CONFIG_DIR;
  const proj = x('proj');

  let chat = 0;
  const up = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => {
      if (!req.url.includes('chat/completions')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[]}'); return; }
      const j = JSON.parse(b);
      if (!(j.tools || []).length) { // název relace apod.
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.end(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: { role: 'assistant', content: 'T' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
        return;
      }
      chat++;
      if (chat > 3) { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: { role: 'assistant', content: 'Resumed OK' }, finish_reason: 'stop' }] })}

data: [DONE]

`); return; }
      res.writeHead(529, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: '[1305] The service may be temporarily overloaded, please try again later', type: 'overloaded_error', code: 529 } }));
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));

  const oc = require('../src/opencode');
  oc.writeConfig(up.address().port, [], { tiers: [{ id: 'max', name: 'Max', keys: [] }], snapshotOff: true, dcp: false });

  env.PWD = proj;
  const port = require('./opencode-bin').freePort();
  const child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' });
  const u = `http://127.0.0.1:${port}`;
  const q = '?directory=' + encodeURIComponent(proj);
  const post = async (p, body) => (await fetch(u + p + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
    const s = await post('/session', {});
    post(`/session/${s.id}/message`, { model: { providerID: 'zdarma', modelID: 'max' }, parts: [{ type: 'text', text: 'hi' }] }).catch(() => {});
    // OpenCode opakuje 529; guard po 3. pokusu zastaví opakování a po 1 s sám pošle pokračování → 4. žádost uspěje
    const t0 = Date.now(); let ok = false;
    for (let i = 0; i < 120 && !ok; i++) {
      await new Promise((r) => setTimeout(r, 500));
      const msgs = await (await fetch(u + `/session/${s.id}/message` + q)).json();
      ok = JSON.stringify(msgs).includes('Resumed OK');
    }
    const secs = Math.round((Date.now() - t0) / 1000);
    assert.ok(ok, 'po zastavení opakování guard sám pokračoval a model odpověděl (žádostí: ' + chat + ')');
    assert.ok(chat === 4, 'přesně 3 neúspěšné pokusy + 1 pokračování, bylo: ' + chat);
    console.log(`oc-guard-resume OK (529 ×3 → opakování zastaveno → guard sám pokračoval za ${secs} s, model odpověděl)`);
  } finally {
    if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} } else { try { child.kill('SIGKILL'); } catch {} }
    up.close();
    setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} }, 1500);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
