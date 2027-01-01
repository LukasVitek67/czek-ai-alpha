'use strict';
// Přihlášení k Frameru od začátku do konce na SKUTEČNÉM OpenCode proti napodobenině Frameru (MCP + OAuth na místním
// serveru). „Prohlížeč“ je fetch, který jde po přesměrováních: žádné okno se neotevře, na Framer nejde žádný požadavek.
// (test/framer-mcp.js s falešným OpenCode chybu „Invalid or expired state parameter“ nezachytil.)
// Spuštění: OPENCODE_BIN=<opencode> node test/oc-framer.js
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');
require('./opencode-bin').requireOpencode();

const CALLBACK_PORT = 19977; // 19876/19877 může držet běžící appka uživatele
process.env.CZEK_FRAMER_PORT = String(CALLBACK_PORT);
const { framerMcp, CONFIG } = require('../src/framerMcp');
const { applyFramer } = require('../src/opencode');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await wait(250); } return false; };

function fakeFramer() {
  const codes = new Map(); const tokens = new Set(); let base = '';
  const srv = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => { body += c; }); req.on('end', () => {
      const u = new URL(req.url, base);
      const json = (o, status = 200, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(o)); };
      if (u.pathname.startsWith('/.well-known/oauth-protected-resource')) return json({ resource: base + '/mcp', authorization_servers: [base] });
      if (u.pathname.startsWith('/.well-known/oauth-authorization-server')) {
        return json({ issuer: base, authorization_endpoint: base + '/authorize', token_endpoint: base + '/token', registration_endpoint: base + '/register', response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'] });
      }
      if (u.pathname === '/register') return json({ ...JSON.parse(body), client_id: 'czek-test' }, 201);
      if (u.pathname === '/authorize') {
        const code = crypto.randomBytes(8).toString('hex');
        codes.set(code, { challenge: u.searchParams.get('code_challenge'), redirect: u.searchParams.get('redirect_uri') });
        const back = new URL(u.searchParams.get('redirect_uri'));
        back.searchParams.set('code', code); back.searchParams.set('state', u.searchParams.get('state'));
        res.writeHead(302, { location: back.href }); return res.end();
      }
      if (u.pathname === '/token') {
        const p = new URLSearchParams(body); const c = codes.get(p.get('code'));
        const ok = c && c.redirect === p.get('redirect_uri') && crypto.createHash('sha256').update(p.get('code_verifier') || '').digest('base64url') === c.challenge;
        if (!ok) return json({ error: 'invalid_grant' }, 400);
        codes.delete(p.get('code'));
        const t = 'tok-' + crypto.randomBytes(8).toString('hex'); tokens.add(t);
        return json({ access_token: t, token_type: 'Bearer', expires_in: 3600 });
      }
      if (u.pathname === '/mcp') {
        if (!tokens.has(String(req.headers.authorization || '').replace(/^Bearer /, ''))) return json({ error: 'unauthorized' }, 401, { 'www-authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"` });
        if (req.method !== 'POST') { res.writeHead(405); return res.end(); }
        const m = JSON.parse(body);
        if (m.id === undefined) { res.writeHead(202); return res.end(); }
        const result = m.method === 'initialize' ? { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'framer', version: '1' } }
          : m.method === 'tools/list' ? { tools: [{ name: 'get_project', description: 'x', inputSchema: { type: 'object', properties: {} } }] } : {};
        return json({ jsonrpc: '2.0', id: m.id, result });
      }
      res.writeHead(404); res.end();
    });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${srv.address().port}`; r({ srv, url: base + '/mcp' }); }));
}

(async () => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-ocfr-')));
  const x = (k) => { const d = path.join(dir, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache') });
  delete env.OPENCODE_CONFIG_DIR;
  const proj = x('proj');
  const framer = await fakeFramer();
  CONFIG.url = framer.url;
  CONFIG.oauth = { redirectUri: `http://127.0.0.1:${CALLBACK_PORT}/mcp/oauth/callback` };

  const port = require('./opencode-bin').freePort();
  const oc = `http://127.0.0.1:${port}`;
  let child = null;
  const start = async () => {
    child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' });
    assert.ok(await until(async () => { try { return !!(await fetch(oc + '/', { signal: AbortSignal.timeout(3000) })).status; } catch { return false; } }, 60000), 'OpenCode naběhl');
  };
  const stop = () => {
    if (!child) return;
    if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} } else child.kill('SIGKILL');
    child = null;
  };

  const opened = []; const pages = []; const states = [];
  const browse = async (url) => { const r = await fetch(url); pages.push({ status: r.status, text: (await r.text()).replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() }); };
  const fm = framerMcp({ ocUrl: () => oc, openUrl: async (url) => { opened.push(url); }, onState: (s) => states.push(s.status), log: (...a) => console.log(...a) });
  try {
    await start();
    // 1) klik → adresa přihlášení; uživatel klikne ještě jednou, než v prohlížeči potvrdí → stejná adresa, první karta platí dál
    assert.strictEqual((await fm.login(proj)).status, 'auth');
    assert.strictEqual((await fm.login(proj)).status, 'auth');
    assert.strictEqual(opened.length, 2);
    await browse(opened[0]);
    console.log('stránka po potvrzení:', pages[0].status, pages[0].text.slice(0, 160));
    assert.strictEqual(pages[0].status, 200, 'zpětné volání přijato: ' + pages[0].text.slice(0, 200));
    assert.strictEqual(opened[1], opened[0], 'druhý klik otevře totéž přihlášení');
    assert.ok(await until(() => states.includes('connected')), 'appka se dozví, že je přihlášeno');
    assert.strictEqual(await fm.status(proj), 'connected', 'OpenCode má server framer připojený');

    // 2) cizí / podvržené zpětné volání se nepřijme
    await fm.logout(proj);
    assert.strictEqual((await fm.login(proj)).status, 'auth');
    const bad = await fetch(`http://127.0.0.1:${CALLBACK_PORT}/mcp/oauth/callback?code=x&state=podvrh`);
    assert.strictEqual(bad.status, 400, 'špatný state → odmítnuto');
    // 3) po odhlášení jde přihlásit znovu
    await browse(opened[opened.length - 1]);
    assert.strictEqual(pages[1].status, 200, pages[1].text.slice(0, 200));
    assert.ok(await until(async () => (await fm.status(proj)) === 'connected'), 'znovu připojeno');

    // 4) další start appky: server framer z konfigurace (applyFramer) se připojí s uloženým přihlášením
    stop(); await wait(1500);
    const cfg = {}; applyFramer(cfg, true);
    fs.mkdirSync(path.join(env.XDG_CONFIG_HOME, 'opencode'), { recursive: true });
    fs.writeFileSync(path.join(env.XDG_CONFIG_HOME, 'opencode', 'opencode.json'), JSON.stringify(cfg));
    await start();
    assert.ok(await until(async () => (await fm.status(proj)) === 'connected', 40000), 'po restartu zůstává přihlášeno: ' + await fm.status(proj));
    console.log('oc-framer OK (přihlášení, druhý klik, podvržený state odmítnut, znovu po odhlášení, po restartu přihlášeno)');
  } finally {
    stop(); framer.srv.close();
  }
  process.exit(0);
})().catch((e) => { console.error('oc-framer FAILED:', e.message); process.exit(1); });
