'use strict';
// Restart okna, o který si uživatel neřekl (na pozadí se našel nový model). Dřív přišel 30 s po startu a okno se načetlo podruhé i uprostřed
// psaní (31. 12. 2026, 2 ze 4 startů). Teď počká, až v okně aspoň minutu nikdo není; když odejde z appky dřív, nový model tam bude příště.
function createQuietRestart({ calm, restart, log = () => {}, every = 5000, need = 60000, clock = Date.now, timer = setTimeout } = {}) {
  let waiting = null, since = 0;
  const tick = async () => {
    const mine = waiting; if (!mine) return;
    const ok = await Promise.resolve().then(calm).catch(() => false); if (waiting !== mine) return;
    if (!ok) since = 0; else if (!since) since = clock();
    if (since && clock() - since >= need) { waiting = null; since = 0; log(`[opencode] okno je v klidu → restart kvůli změně: ${mine.why}`); await Promise.resolve().then(restart).catch((e) => log('[opencode] tichý restart selhal: ' + e.message)); return; }
    timer(tick, every)?.unref?.();
  };
  return {
    ask(why) { if (waiting) { waiting.why = why; return; } waiting = { why }; since = 0; log(`[opencode] ${why} → restart až bude okno v klidu`); timer(tick, every)?.unref?.(); },
    /** Mezitím proběhl jiný restart, tenhle už není potřeba. */
    done() { waiting = null; since = 0; },
    get waiting() { return !!waiting; },
  };
}
module.exports = { createQuietRestart };
