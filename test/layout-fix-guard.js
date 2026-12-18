'use strict';
// IT 47: deterministický test stráže jednorázového layout-fix reloadu (src/layoutFixGuard.js).
// Race z IT 46: stráž se kontrolovala před 1,5s awaitem → dvě překrývající se did-finish-load
// handlerY projetly obě a v 2. startu spustili 2× reload (04:09:48,97 + 04:09:52,42 v fulllogu).
// Mutace: odebrat `pending` claim → scénář A ČERVENO (2 reloady); s fixem ZELENO.
// Spuštění: node test/layout-fix-guard.js  (exit 0 = OK, 1 = FAIL)
const assert = require('assert');
const createLayoutFixGuard = require('../src/layoutFixGuard.js');

// Sleep, který umíme obsluhovat ručně – handler zůstane viset, dokud nesešle release().
function ctlSleep() {
  const waits = [];
  return {
    sleep: () => new Promise((r) => waits.push(r)),
    releaseAll() { const w = waits.splice(0); for (const r of w) r(); },
    pending: () => waits.length,
  };
}

function mk(o) {
  const calls = { reloads: 0, logs: 0, reads: 0 };
  const g = createLayoutFixGuard({
    isClassic: () => o.classic === true,
    sleep: o.sleep || (() => Promise.resolve()),
    isDestroyed: () => (typeof o.destroyed === 'function' ? o.destroyed() : o.destroyed === true),
    readNewLayout: () => { calls.reads++; return Promise.resolve(typeof o.v === 'function' ? o.v() : (o.v === undefined ? null : o.v)); },
    reload: () => { calls.reloads++; },
    log: () => { calls.logs++; },
  });
  return { g, calls };
}

(async () => {
  // A) RACE (podstata IT 46): dva překrývající se handlerY, newLayoutDesigns=true →
  //    jen jeden smí doběhnout ke kontrole a reloadovat (dřív: 2× reload).
  {
    const sl = ctlSleep();
    const { g, calls } = mk({ sleep: sl.sleep, v: () => true });
    const p1 = g();
    const p2 = g(); // druhý handler dřív, než první doběhne k 1,5s awaitu
    assert.strictEqual(sl.pending(), 1, 'A: druhý handler nesmí startovat kontrolu (claim před awaitem)');
    sl.releaseAll();
    await Promise.all([p1, p2]);
    assert.strictEqual(calls.reloads, 1, `A: čekáno 1 reload, je ${calls.reloads}`);
    assert.strictEqual(calls.logs, 1, 'A: čekán 1 log řádek');
  }

  // B) newLayoutDesigns≠true → žádný reload, ale další načtení smí zkusit znovu (stará sémantika).
  {
    let v = false;
    const { g, calls } = mk({ v: () => v });
    await g();
    assert.strictEqual(calls.reloads, 0, 'B: při false žádný reload');
    v = true; // nastavení se objeví při dalším načtení
    await g();
    assert.strictEqual(calls.reloads, 1, 'B: další pokus po true projde');
  }

  // C) Po úspěšném reloadu je stráž zavřená navždy (další did-finish-load nic nedělá).
  {
    const { g, calls } = mk({ v: () => true });
    await g();
    await g();
    await g();
    assert.strictEqual(calls.reloads, 1, `C: po reloadu už žádný další, je ${calls.reloads}`);
  }

  // D) ocClassicLayout=false (uživatel chtěl klasické rozvržení) → stráž nikdy nezasáhne.
  {
    const { g, calls } = mk({ classic: true, v: () => true });
    await g();
    assert.strictEqual(calls.reloads, 0, 'D: klasické rozvržení = žádný reload');
    assert.strictEqual(calls.reads, 0, 'D: nedorazí se ani k čtení localStorage');
  }

  // E) Okno zmizí během 1,5s awaitu → žádný reload, čte se do něj; pending se uvolní
  //    (další načtení na novém okně už stráž neblokuje).
  {
    const sl = ctlSleep();
    let destroyed = false;
    const { g, calls } = mk({ sleep: sl.sleep, destroyed: () => destroyed, v: () => true });
    const p = g();
    destroyed = true; // okno zavřené, kontrola visí ve sleep
    sl.releaseAll();
    await p;
    assert.strictEqual(calls.reloads, 0, 'E: zmizlé okno se nerekreloaduje');
    assert.strictEqual(calls.reads, 0, 'E: do zmizlého okna se nečte');
    destroyed = false;
    const p2 = g(); // novy pokus – naprve musi vlozit wait do ctlSleep
    sl.releaseAll(); // dalsi pokus taky pres ctlSleep - bez tohohu uvolneni by IIFE visel_navždy
    await p2; // nove okno, straz musi byt znovu otevrena
    assert.strictEqual(calls.reloads, 1, 'E: po uvolnění pending nový pokus projde');
  }

  // F) executeJavaScript selže (zmrazený renderer) → tichý návrat, další načtení smí zkusit.
  {
    let boom = true;
    const calls = { reloads: 0 };
    const g = createLayoutFixGuard({
      isClassic: () => false,
      sleep: () => Promise.resolve(),
      isDestroyed: () => false,
      readNewLayout: () => { if (boom) { boom = false; return Promise.reject(new Error('render gone')); } return Promise.resolve(true); },
      reload: () => { calls.reloads++; },
      log: () => {},
    });
    await g(); // reject → .catch(() => null) uvnitř stráže
    assert.strictEqual(calls.reloads, 0, 'F: při chybě čtení žádný reload');
    await g();
    assert.strictEqual(calls.reloads, 1, 'F: po chybě další pokus projde');
  }

  // G) IT 49: reload je jednorázový na PROFIL, ne na běh. Stránka OpenCode si sama pokaždé zapíše
  //    newLayoutDesigns=true → bez perzistence by stráž reloadovala na KAŽDÉM startu (měřeno v IT 49:
  //    reload v 23,5 s 1. startu a 29,5 s 2. startu). Po prvním reloadu markDone() → další běh
  //    (nová instance stráže, done()===true) nerekreloaduje a ani nečte localStorage.
  {
    let done = false;
    const marks = { n: 0 };
    const mkRun = (v) => {
      const calls = { reloads: 0, reads: 0 };
      const g = createLayoutFixGuard({
        isClassic: () => false,
        done: () => done,
        markDone: () => { done = true; marks.n++; },
        sleep: () => Promise.resolve(),
        isDestroyed: () => false,
        readNewLayout: () => { calls.reads++; return Promise.resolve(v); },
        reload: () => { calls.reloads++; },
        log: () => {},
      });
      return { g, calls };
    };
    const a = mkRun(true); // 1. start: flag ještě není → reload + markDone
    await a.g();
    assert.strictEqual(a.calls.reloads, 1, 'G: první start reloadne');
    assert.strictEqual(marks.n, 1, 'G: markDone zavolán právě jednou');
    const b = mkRun(true); // 2. start: stejný profil, flag uložen → stráž mlčí
    await b.g();
    assert.strictEqual(b.calls.reloads, 0, `G: další start už nerekreloaduje, je ${b.calls.reloads}`);
    assert.strictEqual(b.calls.reads, 0, 'G: nedorazí se ani k čtení localStorage');
  }

  // H) Bez done/markDone deps zpětně kompatibilní: staré chování (single-shot na běh) platí.
  {
    const { g, calls } = mk({ v: () => true });
    await g();
    await g();
    assert.strictEqual(calls.reloads, 1, 'H: bez deps se chová jako dřív (1 reload na běh)');
  }

  // I) A failed dispatch is not a successful one-shot reload, even in this process.
  {
    let attempts = 0;
    let marks = 0;
    const g = createLayoutFixGuard({
      isClassic: () => false,
      sleep: () => Promise.resolve(),
      isDestroyed: () => false,
      readNewLayout: () => Promise.resolve(true),
      reload: () => { if (++attempts === 1) throw new Error('reload failed'); },
      log: () => {},
      done: () => marks > 0,
      markDone: () => { marks++; },
    });
    await assert.rejects(g(), /reload failed/);
    assert.strictEqual(marks, 0, 'I: do not persist a failed reload');
    await g();
    await g();
    assert.strictEqual(attempts, 2, 'I: try again, but only once after success');
    assert.strictEqual(marks, 1, 'I: persist the successful reload once');
  }

  console.log('LAYOUT-FIX-GUARD-OK 9/9');
})().catch((e) => { console.error('LAYOUT-FIX-GUARD-FAIL:', (e && e.message) || e); process.exit(1); });