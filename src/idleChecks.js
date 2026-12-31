'use strict';
// Kontroly na pozadí jen tehdy, když modely zdarma někdo používá. 31. 12. 2026 pracoval uživatel celý den s předplatným Antigravity a appka přesto
// poslala za 12 hodin 946 volání: každých 30 minut 14 zkoušek klíčů a kolo dotazů na modely z čela tierů, i tam, kde je jich zdarma pár desítek denně.
// Bez kontroly se nic neztratí: závod zkouší víc modelů naráz a mrtvý model přeskočí sám; po delší pauze se kontrola spustí s prvním krokem.
const MIN = 60000, HOUR = 60 * MIN, ROUND = 30 * MIN, KEYS = 6 * HOUR, RECENT = 48 * HOUR, SMALL_DAY = 100;

/** store: { usedAt, probedAt, keysAt } se drží přes restart (nastavení appky); save = uložit (volá se nejvýš jednou za 10 min). */
function createIdleChecks({ store, save = () => {}, clock = Date.now } = {}) {
  let savedAt = 0;
  const keep = (now, hard) => { if (hard || now - savedAt > 10 * MIN) { savedAt = now; try { save(); } catch { /* jen příště znovu */ } } };
  return {
    /** Skutečný krok přes modely zdarma. Vrací true, když se má teď na pozadí zkontrolovat čelo tierů (po delší pauze). */
    used() { const now = clock(), first = !(now - (store.usedAt || 0) < 2 * HOUR); store.usedAt = now; keep(now, first); return !(now - (store.probedAt || 0) < 2 * HOUR); },
    /** Po startu: kdo modely zdarma poslední 2 dny nepoužil, tomu se nic neposílá. Neznámo (první start) = zkontrolovat. */
    boot() { const now = clock(); if (!store.usedAt) { store.usedAt = now; keep(now, true); return true; } return now - store.usedAt < RECENT; },
    /** Pravidelné kolo: jen když od minulého přibyl krok. */
    round() { const now = clock(); return now - (store.usedAt || 0) < ROUND + 5 * MIN; },
    keys() { const now = clock(); return now - (store.usedAt || 0) < RECENT && now - (store.keysAt || 0) > KEYS; },
    probed() { const now = clock(); store.probedAt = now; keep(now, true); },
    keysTested() { const now = clock(); store.keysAt = now; keep(now, true); },
  };
}
/** Model, kterému kontrola na pozadí nemá brát dotazy: malý denní příděl, nebo už skoro nic nezbývá (left = odpověď knihy limitů). */
const spare = (left) => !!left && (!!left.out || !!left.low || !!(left.reqOf && left.reqOf <= SMALL_DAY));
module.exports = { createIdleChecks, spare, ROUND, KEYS, RECENT };
