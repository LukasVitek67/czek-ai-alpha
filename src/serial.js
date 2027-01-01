'use strict';
// Volání téže funkce jedno po druhém, v pořadí, v jakém přišla. Zápis nastavení OpenCode si na začátku přečte stav (klíče, místní modely) a pak
// i vteřiny čeká na seznamy poskytovatelů; starší zápis tak mohl doběhnout po novějším a právě přidaný model nebo klíč z nastavení zase smazat.
// maxMs: zaseklé volání ostatní nedrží napořád.
function serial(fn, { maxMs = 60_000 } = {}) {
  let tail = Promise.resolve();
  return (...args) => {
    const run = tail.then(() => fn(...args)); let t;
    tail = Promise.race([run.catch(() => {}), new Promise((r) => { tail.then(() => { t = setTimeout(r, maxMs); t.unref?.(); }); })]).finally(() => clearTimeout(t));
    return run;
  };
}
module.exports = { serial };
