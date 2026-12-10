'use strict';
// Framer účet v czek-ai (10. 12. 2026, uživatel: „ať si uživatel musí udělat framer účet a v appce se na něj přihlásit“).
// Oficiální vzdálený MCP server Frameru (https://www.framer.com/mcp/, OAuth Framer účtem, dynamická registrace klienta)
// přidáme do běžícího OpenCode přes jeho API (POST /mcp) a přihlášení spustíme také přes OpenCode (POST /mcp/framer/auth):
// OpenCode vrátí adresu přihlášení Frameru a sám poslouchá zpětné volání na 127.0.0.1:19876. Adresu otevřeme v panelu
// Prohlížeč (stejný profil jako Remix šablony), tokeny uloží OpenCode (mcp-auth.json). Bez restartu serveru.

const URL_MCP = 'https://mcp.framer.com/mcp';
const NAME = 'framer';
const CONFIG = { type: 'remote', url: URL_MCP, oauth: {} };

/**
 * @param {{ ocUrl: () => string|null, log?: Function, openUrl: (url: string) => Promise<any>, onState?: (s: object) => void }} o
 */
function framerMcp(o) {
  const log = o.log || (() => {});
  let polling = null;
  const q = (dir) => (dir ? `?directory=${encodeURIComponent(dir)}` : '');
  const api = async (method, p, dir, body) => {
    const base = o.ocUrl(); if (!base) throw new Error('OpenCode neběží');
    const r = await fetch(base.replace(/\/$/, '') + p + q(dir), { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
    if (!r.ok) throw new Error(`${method} ${p}: HTTP ${r.status} ${t.slice(0, 200)}`);
    return j;
  };

  async function status(dir) {
    try { const j = await api('GET', '/mcp', dir); return j?.[NAME]?.status || 'off'; } catch (e) { return 'error: ' + e.message.slice(0, 120); }
  }

  async function ensureServer(dir) {
    const s = await status(dir);
    if (s === 'off') { await api('POST', '/mcp', dir, { name: NAME, config: CONFIG }); log('[framer] MCP server přidán do OpenCode'); }
    return status(dir);
  }

  /** Přidá server (když chybí), spustí OAuth a otevře přihlášení v panelu. Čeká na připojení až 10 min na pozadí. */
  async function login(dir) {
    let s = await ensureServer(dir);
    if (s === 'connected') { o.onState?.({ status: s }); return { status: s }; }
    const r = await api('POST', `/mcp/${NAME}/auth`, dir);
    if (!r?.authorizationUrl) throw new Error('OpenCode nevrátil adresu přihlášení');
    await o.openUrl(r.authorizationUrl);
    log('[framer] přihlášení otevřeno v panelu');
    clearInterval(polling);
    const t0 = Date.now();
    polling = setInterval(async () => {
      s = await status(dir);
      if (s === 'connected' || Date.now() - t0 > 10 * 60e3) {
        clearInterval(polling); polling = null;
        if (s !== 'connected') { log('[framer] přihlášení nedokončeno do 10 min'); o.onState?.({ status: s, timeout: true }); return; }
        log('[framer] přihlášeno, MCP připojen');
        o.onState?.({ status: s });
      }
    }, 2000);
    return { status: 'auth', url: r.authorizationUrl };
  }

  async function logout(dir) {
    clearInterval(polling); polling = null;
    try { await api('DELETE', `/mcp/${NAME}/auth`, dir); } catch (e) { log('[framer] odhlášení', e.message); }
    try { await api('POST', `/mcp/${NAME}/disconnect`, dir); } catch {}
    o.onState?.({ status: 'off' });
    return { status: 'off' };
  }

  return { status, login, logout };
}

module.exports = { framerMcp, URL_MCP, NAME, CONFIG };
