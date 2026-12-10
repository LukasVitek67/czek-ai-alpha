'use strict';
// Framer MCP (src/framerMcp.js + applyFramer v src/opencode.js) proti falešnému serveru OpenCode API:
// přidání serveru za běhu, OAuth adresa → otevření v panelu, čekání na connected, odhlášení; konfigurace bez cizích zásahů.
const assert = require('assert');
const http = require('http');
const { applyFramer } = require('../src/opencode');
const { framerMcp, CONFIG } = require('../src/framerMcp');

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
      if (req.method === 'POST' && u.pathname === '/mcp/framer/auth') return j({ authorizationUrl: 'https://api.framer.com/auth/oauth/authorize?x=1', oauthState: 's' });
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
  assert.deepStrictEqual(opened, ['https://api.framer.com/auth/oauth/authorize?x=1'], 'adresa přihlášení otevřena v panelu');
  assert.ok(calls.includes('POST /mcp dir') && calls.includes('POST /mcp/framer/auth dir'), 'server přidán a OAuth spuštěn s directory: ' + calls.join(', '));
  st = 'connected';
  for (let i = 0; i < 20 && !states.includes('connected'); i++) await new Promise((x) => setTimeout(x, 250));
  assert.ok(states.includes('connected'), 'po přihlášení stav connected');
  const r2 = await fm.login('C:/p');
  assert.strictEqual(r2.status, 'connected', 'už přihlášen → nic neotevře');
  assert.strictEqual(opened.length, 1);
  await fm.logout('C:/p');
  assert.ok(calls.includes('DELETE /mcp/framer/auth dir'), 'odhlášení');
  assert.strictEqual(states[states.length - 1], 'off');
  assert.ok(/^error: /.test(await framerMcp({ ocUrl: () => null, openUrl: async () => {} }).status()), 'bez OpenCode → chyba, ne pád');
  srv.close();
  console.log('framer-mcp OK (applyFramer, přidání za běhu, OAuth v panelu, connected, odhlášení)');
})().catch((e) => { console.error('framer-mcp FAILED:', e.message); process.exit(1); });
