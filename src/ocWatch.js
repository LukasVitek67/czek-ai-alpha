// Hlídání instancí OpenCode: každá složka projektu má v OpenCode vlastní instanci a plugin OmniRoute si
// při jejím vzniku jednou stáhne seznam modelů (limit 10 s). Když OmniRoute zrovna startuje nebo je
// vytížený, stažení vyprší a instance zůstane bez modelů až do restartu OpenCode („No model results“).
// Živě 13. 11.: po startu vznikly instance pro domov a lossless-player současně, domov měl 194 modelů,
// lossless-player žádný. POST /instance/dispose?directory=… instanci zahodí a při dalším dotazu vznikne
// znovu i se seznamem modelů (ověřeno na běžící appce uživatele: (none) → opencode-omniroute:194).
'use strict';

const q = (dir) => '?directory=' + encodeURIComponent(dir);

const { ocGet } = require('./ocGet');

async function getJson(url, ms = 60000) {
  const r = await ocGet(url, ms);
  if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status });
  return r.json();
}

/**
 * Počet modelů očekávaného poskytovatele v instanci složky (0 = chybí nebo je prázdný).
 * must = model, bez kterého seznam není úplný (výchozí tier). 26. 12. 2026: složka se načetla 5 s předtím, než se tiery zapsaly do
 * OmniRoute, měla jediný model auto/coding, hlídač hlásil „ok 1“ a výběr zůstal na „Big Pickle“ napořád.
 */
async function modelsIn(base, dir, providerID, must = null) {
  // 499 = složka si zapamatovala přerušené načtení (src/ocGet.js): modely nemá a sama se nespraví
  const j = await getJson(base + '/config/providers' + q(dir)).catch((e) => { if (e.status === 499) return { providers: [] }; throw e; });
  if (!Array.isArray(j?.providers)) throw new Error('Invalid OpenCode provider catalog');
  const p = j.providers.find((x) => x?.id === providerID);
  if (must && p && !Object.hasOwn(p.models || {}, must)) return 0;
  return p ? Object.keys(p.models || {}).length : 0;
}

async function busyIn(base, dir) {
  try {
    const st = await getJson(base + '/session/status' + q(dir), 15000);
    if (!st || typeof st !== 'object' || Array.isArray(st)) return true;
    return Object.values(st).some((s) => s && s.type && s.type !== 'idle');
  } catch (e) { return e.status !== 499; } // 499 = v téhle složce nic neběží. Nepodařilo se zjistit stav. Zahození instance by mohlo přerušit práci.
}

async function dispose(base, dir) {
  const r = await ocGet(base + '/instance/dispose' + q(dir), 20000, { method: 'POST' });
  if (!r.ok) throw new Error('OpenCode instance disposal HTTP ' + r.status);
}

const repairing = new Map(); // složka → rozběhnutá oprava
/** Složka, jejíž část vrací 499: počká, až v ní nic nepoběží, a načte ji znovu (okno si pak data vyžádá samo). */
function repair(base, dir, live = () => true, { every = 3000, tries = 40 } = {}) {
  if (!repairing.has(dir)) repairing.set(dir, (async () => {
    for (let i = 0; i < tries && live(); i++) {
      if (!(await busyIn(base, dir))) return dispose(base, dir).then(() => true, () => false);
      await new Promise((r) => setTimeout(r, every));
    }
    return false;
  })().finally(() => repairing.delete(dir)));
  return repairing.get(dir);
}

/**
 * Zkontroluje instanci složky; bez modelů ji (když v ní nic neběží) zahodí a ověří znovu.
 * @returns {Promise<{ok: boolean, models: number, healed: boolean, error?: string}>}
 */
async function heal(base, dir, providerID, o = {}) {
  const tries = o.tries ?? 3;
  const wait = o.wait ?? 10000;
  let models = 0;
  let healed = false;
  try {
    models = await modelsIn(base, dir, providerID, o.must);
    for (let i = 0; models === 0 && i < tries; i++) {
      if (o.canHeal?.() === false || await busyIn(base, dir) || o.canHeal?.() === false) {
        return { ok: false, models, healed, error: 'busy' };
      }
      await dispose(base, dir);
      healed = true;
      models = await modelsIn(base, dir, providerID, o.must);
      if (models === 0 && i < tries - 1) await new Promise((r) => setTimeout(r, wait));
    }
    return { ok: models > 0, models, healed };
  } catch (e) {
    return { ok: false, models, healed, error: e.message };
  }
}

/**
 * Za jak dlouho složku zkontrolovat znovu. Obnovení ji v OpenCode zavře a otevře (pluginy, MCP servery), takže při delším výpadku
 * jen zatěžuje počítač, který právě nestíhá: 24. 12. 2026 to bylo 1718× za 4 hodiny. První půlminuta po 5 s, pak řidčeji.
 */
const nextCheck = (bad) => (bad === 0 ? 30000 : bad <= 6 ? 5000 : bad <= 12 ? 15000 : 60000);

const RESCUE_MS = 15 * 60000;
/**
 * Obnovení složky nepomohlo `fails`× po sobě: co dál. Bez modelů se v okně nedá nic dělat a pomůže jen nový proces OpenCode
 * (server si pamatuje nepovedené načtení pluginu). Poprvé za čtvrt hodiny ho proto appka restartuje sama, pokud uživatel nemá
 * rozepsanou zprávu; jinak a podruhé jen nabídne nastavení. 24. 12. 2026: samotná nabídka se objevila 34× a okno bylo 4 hodiny
 * bez modelů.
 * @returns {'restart'|'offer'|null}
 */
function rescue({ fails, past = [], now = Date.now(), ready, typed }) {
  if (fails < 3 || !ready) return null;
  const recent = past.filter((t) => now - t < RESCUE_MS).length;
  return recent === 0 && !typed ? 'restart' : recent < 2 ? 'offer' : null;
}

/** Složka projektu z adresy webu OpenCode (první část cesty = base64url složky), nebo null. */
function dirFromUrl(u) {
  try {
    const seg = new URL(u).pathname.split('/').filter(Boolean)[0];
    if (!seg) return null;
    const d = Buffer.from(seg.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    return /^[a-zA-Z]:[\\/]|^\//.test(d) ? d : null;
  } catch { return null; }
}

/** Očekávaný poskytovatel podle výchozího modelu v konfiguraci („opencode-omniroute/auto/coding“ → …). */
const providerOf = (model) => (typeof model === 'string' && model.includes('/') ? model.slice(0, model.indexOf('/')) : null);

// Stav instance pro log. stateText = co se zapíše (i s chybou), stateKey = podle čeho se pozná změna (bez textu
// chyby). Dřív se do klíče počítal i text chyby → při výpadku sítě se chyba měnila každým pollem a hlídač zapsal
// „bez modelů" pokaždé (sebe-audit 23. 11.: 1046×). Teď se loguje jen přechod ok ↔ bez modelů, ne každý poll.
const stateText = (r) => (r && r.ok ? `ok ${r.models}` : `bez modelů${r && r.error ? ' (' + r.error + ')' : ''}`);
const stateKey = (r) => (r && r.ok ? `ok ${r.models}` : 'bez modelů');

module.exports = { heal, repair, nextCheck, modelsIn, dirFromUrl, providerOf, stateText, stateKey, rescue };
