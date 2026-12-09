'use strict';
// IT 47: jednorázový layout-fix reload (dřív inline v main.js) měl race: stráž `layoutFixes >= 1`
// se kontrovala PŘED 1,5s awaitem, takže dvě překrývající se did-finish-load handlerY (řetěze směrování
// / → /L2hvbWUv… → /server/…) projekly obě, obě přečetli localStorage a obě spustily reload
// (IT 46 naměřeno: 2× reload v 2. startu, 04:09:48,97 a 04:09:52,42).
// Fix: claim před awaitem – `pending` flag značí probíhající kontrolu, druhý handler hned ustoupí.
// Sémantika zůstává: při newLayoutDesigns≠true může další načtení zkusit znovu, po úspěšném reloadu
// je stráž zavřená.
// IT 49: stráž ale dřív platila jen v rámci jednoho běhu appky – protože si OpenCode stránka sama
// (neverzifikovaný efekt v bundle: `newLayoutDesigns!==!0 && n("general","newLayoutDesigns",!0)`)
// pokaždé při načtení zapíše true, stráž načetla true na KAŽDÉM startu a na každém startu donutila
// celou stránku znovu načíst (IT 49 fulllog: reload v 23,5 s 1. startu a 29,5 s 2. startu, picker
// modelů až po tom druhém bootstrapu, 40–45 s). Reload je jednorázový na PROFIL, ne na start:
// po prvním reloadu si appka trvale zapíše `layoutFixDone` (deps.markDone) a příští start stráž
// přeskočí (deps.done). Nové instalace reload pořád dostanou (flag starts empty).
// Deterministický test: test/layout-fix-guard.js (mutace: odebrat `pending` → scénář A ČERVENO;
// odebrat `done()` check → scénář G ČERVENO).
module.exports = function createLayoutFixGuard(deps) {
  const { isClassic, sleep, isDestroyed, readNewLayout, reload, log, done, markDone } = deps;
  const isDone = typeof done === 'function' ? done : () => false;
  const setDone = typeof markDone === 'function' ? markDone : () => {};
  let fixes = 0;       // úspěšné reloady (>= 1 → stráž zavřená)
  let pending = false; // kontrola právě běží (claim před awaitem)
  return async function onDidFinishLoad() {
    if (isDone() || isClassic() || fixes >= 1 || pending) return;
    pending = true;
    try {
      await sleep(1500);
      if (isDestroyed()) return;
      const v = await readNewLayout().catch(() => null);
      if (v === true) {
        fixes++;
        try { setDone(); } catch {} // flag se uloží i když by reload pak selhal – layout je kosmetika
        log('[opencode] layout fix: newLayoutDesigns=true → jednorázový reload rozvržení');
        reload();
      }
    } finally {
      pending = false;
    }
  };
};