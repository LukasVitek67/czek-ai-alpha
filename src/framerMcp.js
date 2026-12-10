'use strict';
// Framer účet v czek-ai (10. 12. 2026, uživatel: „ať si uživatel musí udělat framer účet a v appce se na něj přihlásit“).
// Oficiální vzdálený MCP server Frameru (OAuth Framer účtem, dynamická registrace klienta) přidáme do běžícího
// OpenCode přes jeho API (POST /mcp). OpenCode vydá adresu přihlášení (POST /mcp/framer/auth), otevřeme ji
// v prohlížeči uživatele, ODPOVĚĎ PŘIJMEME SAMI na 127.0.0.1:19877 a kód předáme OpenCode
// (POST /mcp/framer/auth/callback). Tokeny uloží OpenCode (mcp-auth.json). Bez restartu serveru.
// Do 0.15.73 jsme odpověď nechávali na OpenCode, jenže po POST /auth na ni nečeká → vždy „Invalid or expired state
// parameter“. Test na skutečném OpenCode: test/oc-framer.js.

const http = require('http');

const URL_MCP = 'https://mcp.framer.com/mcp';
const NAME = 'framer';
const PORT = Number(process.env.CZEK_FRAMER_PORT) || 19877; // env jen pro testy; 19876 používá samo OpenCode
const PATH = '/mcp/oauth/callback';
const CONFIG = { type: 'remote', url: URL_MCP, oauth: { redirectUri: `http://127.0.0.1:${PORT}${PATH}` } };
const WAIT_MS = 10 * 60e3;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const page = (title, text) => `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title><body style="font:16px system-ui,sans-serif;background:#262624;color:#faf9f5;display:grid;place-content:center;min-height:90vh;margin:0;padding:24px;text-align:center"><h1 style="font-size:22px">${esc(title)}</h1><p style="color:#c2c0b6">${esc(text)}</p>`;

/**
 * @param {{ ocUrl: () => string|null, log?: Function, openUrl: (url: string) => Promise<any>, onState?: (s: object) => void }} o
 */
function framerMcp(o) {
  const log = o.log || (() => {});
  let pending = null; // rozdělané přihlášení: { dir, url, state, server, timer }
  let starting = null;
  const q = (dir) => (dir ? `?directory=${encodeURIComponent(dir)}` : '');
  const api = async (method, p, dir, body, ms = 20000) => {
    const base = o.ocUrl(); if (!base) throw new Error('OpenCode neběží');
    const r = await fetch(base.replace(/\/$/, '') + p + q(dir), { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(ms) });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
    if (!r.ok) throw new Error(`${method} ${p}: HTTP ${r.status} ${t.slice(0, 200)}`);
    return j;
  };

  async function status(dir) {
    try { const j = await api('GET', '/mcp', dir); return j?.[NAME]?.status || 'off'; } catch (e) { return 'error: ' + e.message.slice(0, 120); }
  }

  function finish() {
    const p = pending; pending = null;
    if (!p) return;
    clearTimeout(p.timer);
    p.server.close();
  }

  async function onCallback(req, res) {
    const u = new URL(req.url, 'http://127.0.0.1');
    const send = (code, title, text) => { res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', connection: 'close' }); res.end(page(title, text)); };
    if (u.pathname !== PATH) return send(404, 'czek-ai', 'Tady nic není.');
    const p = pending;
    // jen odpověď na přihlášení, které jsme sami spustili (state brání podvržení)
    if (!p?.state || u.searchParams.get('state') !== p.state) return send(400, 'Tahle karta už neplatí', 'Vrať se do czek-ai a klikni znovu na Přihlásit k Frameru.');
    p.state = null;
    try {
      const code = u.searchParams.get('code');
      if (!code) throw new Error(u.searchParams.get('error_description') || u.searchParams.get('error') || 'Framer neposlal kód');
      const r = await api('POST', `/mcp/${NAME}/auth/callback`, p.dir, { code }, 60000);
      if (r?.status !== 'connected') throw new Error(r?.error || r?.status || 'nepřipojeno');
      send(200, 'Přihlášeno k Frameru', 'Tuhle kartu můžeš zavřít a vrátit se do czek-ai.');
      log('[framer] přihlášeno, MCP připojen');
      o.onState?.({ status: 'connected' });
    } catch (e) {
      send(502, 'Přihlášení se nepovedlo', e.message);
      log('[framer] přihlášení selhalo', e.message);
      o.onState?.({ status: 'failed', error: e.message });
    } finally {
      if (pending === p) finish();
    }
  }

  const listen = () => new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => { onCallback(req, res).catch((e) => log('[framer] zpětné volání', e.message)); });
    server.once('error', (e) => reject(e.code === 'EADDRINUSE' ? new Error(`port ${PORT} je obsazený, neběží druhé czek-ai?`) : e));
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });

  async function start(dir) {
    const s = await status(dir);
    if (s === 'connected') { finish(); o.onState?.({ status: s }); return { status: s }; }
    // druhý klik, než uživatel v prohlížeči potvrdil: otevřít totéž, nové přihlášení by první kartu zneplatnilo
    if (pending && pending.dir === dir) { await o.openUrl(pending.url); return { status: 'auth', url: pending.url }; }
    finish();
    const server = await listen(); // dřív než /auth: OpenCode vidí obsazený port a vlastní příjem nespustí
    try {
      await api('POST', '/mcp', dir, { name: NAME, config: CONFIG }); // vždy: starší záznam mohl mít jinou adresu pro návrat
      log('[framer] MCP server přidán do OpenCode');
      const r = await api('POST', `/mcp/${NAME}/auth`, dir);
      if (!r?.authorizationUrl) {
        const now = await status(dir);
        if (now !== 'connected') throw new Error('OpenCode nevrátil adresu přihlášení');
        server.close(); o.onState?.({ status: now });
        return { status: now };
      }
      const timer = setTimeout(() => { finish(); log('[framer] přihlášení nedokončeno do 10 min'); o.onState?.({ status: 'needs_auth', timeout: true }); }, WAIT_MS);
      timer.unref?.();
      pending = { dir, url: r.authorizationUrl, state: new URL(r.authorizationUrl).searchParams.get('state'), server, timer };
      await o.openUrl(r.authorizationUrl);
      log('[framer] přihlášení otevřeno v prohlížeči');
      return { status: 'auth', url: r.authorizationUrl };
    } catch (e) {
      if (pending?.server === server) finish(); else server.close();
      throw e;
    }
  }

  /** Spustí přihlášení (druhý klik otevře totéž). Výsledek přijde přes onState, čeká se nejvýš 10 min. */
  const login = (dir) => starting || (starting = start(dir).finally(() => { starting = null; }));

  async function logout(dir) {
    finish();
    try { await api('DELETE', `/mcp/${NAME}/auth`, dir); } catch (e) { log('[framer] odhlášení', e.message); }
    try { await api('POST', `/mcp/${NAME}/disconnect`, dir); } catch {}
    o.onState?.({ status: 'off' });
    return { status: 'off' };
  }

  return { status, login, logout };
}

module.exports = { framerMcp, URL_MCP, NAME, CONFIG };
