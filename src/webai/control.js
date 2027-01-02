'use strict';
// Web AI ovládací vrstva (fáze 2): zapínání po službách (VE výchozím stavu VYPNUTÉ), kontrola tajemství PŘED
// odesláním (0 requestů ven), fronta po jednom dotazu na službu (chat souběh nezvládá), stavy pro Monitor.
// Skutečné weby otevírá vestavěný prohlížeč appky (persist:czek-browser – sdílí přihlášení uživatele z panelu);
// ochrany (CAPTCHA/přihlášení/limit) se jen hlásí, ne obcházejí (src/webai/engine.js).
// Testy (test/webai-control.js) injectují askFn a getWc – Electron tu nespouštějí.
const { ask, checkSecrets, states } = require('./engine');
const providers = require('./providers');
// browserMain (a tím electronem) se naimportuje až při prvním skutečném dotazu – unit testy control
// (test/webai-control.js) injectují askFn/getWc a Electron nespouštějí.

const IDLE_MS = 10 * 60 * 1000; // skryté view se po 10 minutách nečinnosti zavře (bez důvodu běht nenechává)

function webaiControl(o = {}) {
  // o: { settings: () => settings, log: fn, askFn: fn, secrets: () => string[], getWc: () => Promise<WebContents|null> }
  const queues = new Map(); // služba → Promise (jedna po druhé)
  const stats = new Map(); // služba → { attempts, ok, lastMs, lastAt, lastStatus } – success-rate pro Monitor
  let wcWin = null; let wcView = null; let idleTimer = null;

  const cfg = () => {
    const w = (o.settings && o.settings() && o.settings().webai) || null;
    return (w && typeof w === 'object' && w.enabled === true) ? w : null;
  };
  const serviceOn = (id) => { const w = cfg(); return !!(w && w.services && w.services[id] && w.services[id].enabled === true); };

  // Vestavěný prohlížeč: skryté view v tom samém trvalém profilu jako panel prohlížeče (přihlášení uživatele
  // platí; nic se nepřepisuje, uživatelova relace se nezabíjí). Lazy – Electron se naimportuje až při prvním dotaze.
  async function defaultGetWc() {
    const { BrowserWindow, WebContentsView, session } = require('electron');
    const { PARTITION } = require('../browserMain'); // stejný trvalý profil jako panel prohlížeče
    if (!wcWin || wcWin.isDestroyed()) {
      wcWin = new BrowserWindow({ show: false, width: 1100, height: 800, skipTaskbar: true, webPreferences: { sandbox: true } });
      wcView = new WebContentsView({ webPreferences: { session: session.fromPartition(PARTITION), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
      wcWin.contentView.addChildView(wcView);
    }
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { try { wcWin?.close(); } catch {} wcWin = null; wcView = null; }, IDLE_MS);
    idleTimer.unref?.();
    return wcView.webContents;
  }

  function statusText() {
    const w = cfg();
    if (!w) return 'Web AI is OFF (default). The user must enable a service in czek-ai settings (Nastavení → Web AI).';
    const parts = [];
    for (const [id, s] of Object.entries(w.services || {})) {
      const st = states.get(id);
      parts.push(`${id}: ${s?.enabled ? 'zapnuto' : 'vypnuto'}${st ? ' (' + st.status + (st.detail ? ', ' + st.detail : '') + ')' : ''}`);
    }
    const known = providers.list().map((p) => p.id).join(', ');
    return 'Web AI: ' + (parts.length ? parts.join('; ') : 'žádná služba nenastavena') + (known ? ` | adaptéry: ${known}` : ' | žádné adaptéry zatím (fáze 3)');
  }

  async function call(action, body = {}) {
    if (action === 'status') return { status: 'ok', text: statusText(), ok: true };
    if (action !== 'ask') throw new Error('neznámá akce ' + action);
    const prompt = String(body.prompt || '');
    const w = cfg();
    if (!w) return { ok: false, status: 'disabled', text: 'Web AI je Ve výchozím stavu VYPNUTO. Uživatel musí službu zapnout v Nastavení → Web AI (varování: text promptu se odešle třetí straně, může být proti jejím podmínkám a účet může být omezen).' };
    const service = String(body.service || Object.keys(w.services || {}).find((id) => w.services[id]?.enabled) || '');
    if (!service) return { ok: false, status: 'service-off', text: 'Žádná služba Web AI není zapnuta. Uživatel ji musí zapnout v Nastavení → Web AI.' };
    if (!serviceOn(service)) return { ok: false, status: 'service-off', text: `Služba ${service} Web AI není zapnuta (nastavení per-service, výchozí stav VYPNUTO).` };
    const adapter = providers.get(service);
    if (!adapter) return { ok: false, status: 'unknown-service', text: `Služba ${service} nemá adaptér (zatím žádná – fáze 3). Dostupné: ${providers.list().map((p) => p.id).join(', ') || 'žádné'}.` };
    if (!prompt.trim()) return { ok: false, status: 'no-prompt', text: 'Chybí prompt (prázdný dotaz se neposílá).' };

    // Kontrola tajemství PŘED odesláním: nález → prompt se NEodešle a agent dostane důvod (0 requestů ven).
    const secrets = (o.secrets && o.secrets()) || [];
    const sec = checkSecrets(prompt, secrets);
    if (sec.blocked) return { ok: false, status: 'blocked-secret', text: `Prompt obsahuje tajemství (${sec.kind}${sec.prefix ? ' ' + sec.prefix : ''}) – Web AI ho neodešle. Odstraň klíče/hodnoty z promptu a zkus to znovu.` };

    // Fronta po jednom dotazu na službu (jiné služby běží paralelně).
    const getWc = o.getWc || defaultGetWc;
    const run = async () => {
      const wc = await getWc();
      if (!wc) return { ok: false, status: 'no-browser', text: 'Prohlížeč appky nejde vytvořit (nelze otevřít chat služby).' };
      const r = await (o.askFn || ask)({ adapter, prompt, wc, secrets, opts: { timeoutMs: 120000, pollMs: 200, stableMs: 2000 }, log: o.log });
      const st = stats.get(service) || { attempts: 0, ok: 0, lastMs: null, lastAt: 0, lastStatus: '' };
      st.attempts++; if (r.ok) st.ok++; st.lastMs = r.ms ?? null; st.lastAt = Date.now(); st.lastStatus = r.status || '';
      stats.set(service, st);
      if (o.log) o.log('webai: ' + service + ' → ' + r.status, { service, status: r.status, ms: r.ms, mode: r.mode, chars: (r.text || '').length, stale: r.stale, truncated: r.truncated || null, detail: (r.detail || '').slice(0, 200) });
      return r;
    };
    const prev = queues.get(service) || Promise.resolve();
    const p = prev.then(run, run);
    queues.set(service, p.catch(() => {}));
    return p;
  }

  // Použití 3 (fáze 5, kolo 8): služby pro závod modelů (src/race.js) – kroky bez nástrojů (textové: shrnutí,
  // plán, nápady). Stejný per-service přepínač jako nástroj web_ai (výchozí VYPNUTO); race.js je přidá do závodu
  // jen, když je aspoň jedna zapnutá. Když je celá Web AI vypnutá, getter v main.js vrátí null → závod se nemění.
  function raceServices() {
    const w = cfg();
    if (!w || !w.services) return [];
    return Object.keys(w.services).filter((id) => w.services[id] && w.services[id].enabled === true);
  }

  function destroy() { clearTimeout(idleTimer); try { wcWin?.close(); } catch {} wcWin = null; wcView = null; }
  return { call, cfg, serviceOn, raceServices, statusText, destroy, get states() { return states; }, get stats() { return stats; } };
}

module.exports = { webaiControl };