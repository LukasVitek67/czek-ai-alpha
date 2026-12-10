'use strict';
// Framer MCP (src/framerMcp.js + applyFramer v src/opencode.js) proti falešnému serveru OpenCode API:
// přidání serveru za běhu, OAuth adresa → otevření v panelu, čekání na connected, odhlášení; konfigurace bez cizích zásahů.
const assert = require('assert');
const http = require('http');
process.env.CZEK_FRAMER_PORT = '19978'; // 19877 může držet běžící appka
const { applyFramer } = require('../src/opencode');
const { framerMcp, CONFIG } = require('../src/framerMcp');
const AUTH = 'https://api.framer.com/auth/oauth/authorize?x=1&state=s';

(async () => {
  // applyFramer: zapnutí, vlastní záznam uživatele se nemění, vypnutí maže jen náš
  let cfg = {};
  applyFramer(cfg, true);
  assert.deepStrictEqual(cfg.mcp.framer, CONFIG, 'zapnuto → náš server');
  applyFramer(cfg, false);
  assert.ok(!cfg.mcp.framer, 'vypnuto → pryč');
  cfg = { mcp: { framer: { type: 'remote', url: 'https://example.com/mcp' } } };
  applyFramer(cfg, true); applyFramer(cfg, false);
  assert.strictEqual(cfg.mcp.framer.url, 'https://example.com/mcp', 'cizí framer zůstal');
  cfg = { mcp: { framer: { ...CONFIG, enabled: false } } };
  applyFramer(cfg, true);
  assert.strictEqual(cfg.mcp.framer.enabled, false, 'vypnutí uživatelem zachováno');

  // falešné OpenCode API
  let st = 'off'; const calls = [];
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
      const u = new URL(req.url, 'http://x'); calls.push(req.method + ' ' + u.pathname + (u.searchParams.get('directory') ? ' dir' : ''));
      const j = (o) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
      if (req.method === 'GET' && u.pathname === '/mcp') return j(st === 'off' ? {} : { framer: { status: st } });
      if (req.method === 'POST' && u.pathname === '/mcp') { const p = JSON.parse(b); assert.strictEqual(p.name, 'framer'); assert.deepStrictEqual(p.config, CONFIG); st = 'needs_auth'; return j(true); }
      if (req.method === 'POST' && u.pathname === '/mcp/framer/auth') return j({ authorizationUrl: AUTH });
      if (req.method === 'POST' && u.pathname === '/mcp/framer/auth/callback') { assert.strictEqual(JSON.parse(b).code, 'kod'); st = 'connected'; return j({ status: st }); }
      if (req.method === 'DELETE' && u.pathname === '/mcp/framer/auth') { st = 'needs_auth'; return j(true); }
      if (req.method === 'POST' && u.pathname === '/mcp/framer/disconnect') return j(true);
      res.statusCode = 404; res.end('no');
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const opened = []; const states = [];
  const fm = framerMcp({ ocUrl: () => url, openUrl: async (x) => { opened.push(x); }, onState: (s) => states.push(s.status) });
  assert.strictEqual(await fm.status('C:/p'), 'off');
  const r = await fm.login('C:/p');
  assert.strictEqual(r.status, 'auth');
  assert.deepStrictEqual(opened, [AUTH], 'adresa přihlášení otevřena');
  assert.ok(calls.includes('POST /mcp dir') && calls.includes('POST /mcp/framer/auth dir'), 'server přidán a OAuth spuštěn s directory: ' + calls.join(', '));
  const back = await fetch(CONFIG.oauth.redirectUri + '?code=kod&state=s');
  assert.strictEqual(back.status, 200, 'zpětné volání přijato');
  assert.ok(calls.includes('POST /mcp/framer/auth/callback dir'), 'kód předán OpenCode');
  assert.ok(states.includes('connected'), 'po přihlášení stav connected');
  const r2 = await fm.login('C:/p');
  assert.strictEqual(r2.status, 'connected', 'už přihlášen → nic neotevře');
  assert.strictEqual(opened.length, 1);
  await assert.rejects(fetch(CONFIG.oauth.redirectUri), 'po přihlášení už na portu nic neposlouchá');
  await fm.logout('C:/p');
  assert.ok(calls.includes('DELETE /mcp/framer/auth dir'), 'odhlášení');
  assert.strictEqual(states[states.length - 1], 'off');
  assert.ok(/^error: /.test(await framerMcp({ ocUrl: () => null, openUrl: async () => {} }).status()), 'bez OpenCode → chyba, ne pád');
  srv.close();
  console.log('framer-mcp OK (applyFramer, přidání za běhu, OAuth adresa, zpětné volání, connected, odhlášení)');
})().catch((e) => { console.error('framer-mcp FAILED:', e.message); process.exit(1); });
