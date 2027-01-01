// Přihlášení k předplatnému (src/ocAccounts.js): falešné OpenCode celou cestu; s OPENCODE_BIN i skutečné OpenCode
// (ChatGPT vydá adresu, nic se nepřihlašuje).   [OPENCODE_BIN=<opencode>] node test/oc-accounts.js
'use strict';
const assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawn, execFileSync } = require('node:child_process');
const { ocAccounts } = require('../src/ocAccounts');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  let connected = ['opencode'], release = null, calls = [], refuse = false;
  const srv = http.createServer(async (q, s) => {
    let b = ''; for await (const c of q) b += c; const j = b ? JSON.parse(b) : null; calls.push([q.method, q.url, j]);
    const out = (o, c = 200) => { s.writeHead(c, { 'content-type': 'application/json' }); s.end(JSON.stringify(o)); };
    if (q.url === '/provider/auth') return out({ openai: [{ type: 'oauth', label: 'ChatGPT (headless)' }, { type: 'oauth', label: 'ChatGPT Pro/Plus (browser)' }, { type: 'api', label: 'key' }], poe: [{ type: 'oauth', label: 'Poe' }], 'github-copilot': [{ type: 'api', label: 'key' }] });
    if (q.url === '/config/providers') return out({ providers: connected.map((id) => ({ id, name: id, models: id === 'openai' ? { a: { id: 'gpt-6-sol' } } : {} })), default: {} });
    if (q.url === '/provider') return out({ connected, all: [{ id: 'openai', models: { a: { id: 'gpt-6-sol' }, b: { id: 'gpt-4o' }, c: { id: 'gpt-5.5', status: 'deprecated' } } }, { id: 'poe', models: {} }, { id: 'github-copilot', models: {} }] });
    if (/openai\/oauth\/authorize/.test(q.url)) return out({ url: 'https://auth.example/x', method: 'auto', instructions: 'Dokonči v prohlížeči' });
    if (/poe\/oauth\/authorize/.test(q.url)) return out({ url: 'https://poe.example/x', method: 'code', instructions: 'Opiš kód' });
    if (/oauth\/callback/.test(q.url)) { if (/openai/.test(q.url)) await new Promise((r) => { release = r; }); if (refuse) return out({ name: 'ProviderAuthOauthCallbackFailed', data: { message: 'odmítnuto' } }, 400); connected = [...connected, q.url.split('/')[2]]; return out(true); }
    if (q.method === 'DELETE') { connected = connected.filter((x) => x !== q.url.split('/').pop()); return out(true); }
    out({}, 404);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const opened = [], events = [], A = ocAccounts({ ocUrl: () => `http://127.0.0.1:${srv.address().port}`, openUrl: (u) => opened.push(u), onChange: (e) => events.push(e) });
  let s = await A.state(); assert.deepEqual(s.list.map((x) => [x.id, x.connected, x.count]), [['openai', false, 1], ['poe', false, 0]], 'jen účty, které OpenCode umí přihlásit; staré modely se nepočítají');
  await A.login('openai'); await A.login('openai'); assert.deepEqual(opened, ['https://auth.example/x', 'https://auth.example/x'], 'druhý klik otevře totéž');
  assert.equal(calls.filter((c) => /openai\/oauth\/authorize/.test(c[1])).length, 1); assert.equal(calls.find((c) => /authorize/.test(c[1]))[2].method, 1, 'přihlášení přes prohlížeč');
  s = await A.state(); assert.equal(s.list[0].waiting.text, 'Dokonči v prohlížeči'); while (!release) await wait(10); release(); await wait(60);
  assert.deepEqual(events, [{ id: 'openai', connected: true }]); assert.equal((await A.state()).list[0].connected, true);
  await A.logout('openai'); assert.equal((await A.state()).list[0].connected, false);
  await A.login('poe'); assert.equal((await A.state()).list[1].waiting.code, true); refuse = true; await assert.rejects(A.submit('poe', '123'), /odmítnuto/); assert.equal((await A.state()).list[1].error, 'odmítnuto');
  refuse = false; await A.login('poe'); await A.submit('poe', ' 456 '); assert.equal(calls.filter((c) => /poe\/oauth\/callback/.test(c[1])).pop()[2].code, '456'); assert.equal((await A.state()).list[1].connected, true);
  await assert.rejects(A.login('cizi'), /neznámý/); assert.equal((await ocAccounts({ ocUrl: () => null, openUrl() {} }).state()).ready, false); srv.close(); srv.closeAllConnections();
  assert.equal(calls.filter((c) => c[0] === 'GET' && c[1] === '/provider').length, 1, 'celý katalog jen jednou');
  console.log('oc-accounts: falešné OpenCode OK');
  if (process.env.OPENCODE_BIN) {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-acc-')), x = (k) => { const d = path.join(base, k); fs.mkdirSync(d); return d; };
    const env = { ...process.env, XDG_CONFIG_HOME: x('c'), XDG_DATA_HOME: x('d'), XDG_STATE_HOME: x('s'), XDG_CACHE_HOME: x('k') }, port = require('./opencode-bin').freePort(), c = spawn(process.env.OPENCODE_BIN, ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: x('p'), env, stdio: 'ignore', windowsHide: true });
    try {
      const u = `http://127.0.0.1:${port}`; for (let i = 0; i < 200; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(2000) })).status) break; } catch {} await wait(250); }
      const urls = [], R = ocAccounts({ ocUrl: () => u, openUrl: (v) => urls.push(v) }); let st; for (let i = 0; i < 40; i++) { st = await R.state(); if (st.list.length > 2) break; await wait(500); }
      console.log('skutečné OpenCode nabízí:', st.list.map((a) => `${a.name} (${a.count})`).join(', ')); assert.ok(st.list.some((a) => a.id === 'openai' && a.count > 3) && st.list.some((a) => a.id === 'github-copilot'));
      await R.login('openai'); assert.match(urls[0], /^https:\/\/auth\.openai\.com\//); R.cancel(); console.log('oc-accounts: skutečné OpenCode OK');
    } finally { try { process.platform === 'win32' ? execFileSync('taskkill', ['/PID', String(c.pid), '/T', '/F'], { stdio: 'ignore' }) : c.kill('SIGKILL'); } catch {} }
  }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
