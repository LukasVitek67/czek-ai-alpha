// Deterministický regresní test eskalace obnovy prázdného okna (IT 32, focus soudu IT 31 #2).
// Samotné visení na 503 je stochastické (root cause doposud otevřená, viz REPORT), takže ho nelze donutit
// end-to-end deterministicky; tento test deterministicky krytí ROZHODNUTÍ obnovy (reload vs restart serveru),
// které IT 32 přidalo, a IT 36 přidává healthyReset (kdy zahodit poslední obnovu). Sedí v src/blankRecovery.js
// – přesně ty funkce používá main.js → testuje se reálný kód.
//   node test/blank-recovery.js
// Mutanční kontrola (PŘED): vypneme eskalaci (reloadDidntHelp → false = chování před IT 32) a test zčervená.
// Mutanční kontrola (IT 36): healthyReset → `!!healthySince` (před-IT 36 chování: jakýkoli obsah zahodí
// eskalaci) → test „krátký záblesk obsahu…" zčervená.
// Mutanční kontrola (IT 39/40): FROZEN_STREAK_MAX=2 + frozenRecoverBlocked→false (chování před IT 39) →
// simulace „zabraný, ale živý renderer" zčervená (falešné frozen obnova pod zátěží) a simulace
// „skutečně zmrazený renderer" zčervená (žádné přerušení smyčky rekrercí).
// Mutanční kontrola (IT 41): `serverAlive === false` → `false` (verdict vždy 'frozen', chování před IT 41) →
// test „server MRTVÝ → server-stall" zčervená.
// Mutanční kontrola (IT 61): agentBusy → `false` (chování před IT 61: obnova hlídala jen ocServer.busy()) →
// IT 61 testy zčervenají (scénář IT 60: restart by zabil rozjetý fetch).
'use strict';
const assert = require('assert');
const { reloadDidntHelp, healthyReset, noPickerRecover, frozenConfirmed, frozenRecoverBlocked, frozenVerdict, agentBusy, RELOAD_WINDOW_MS, HEALTHY_RESET_MS, PICKER_MISSING_MS, FROZEN_STREAK_MAX, FROZEN_RETRY_MS, PROXY_BUSY_RECENT_MS, BUSY_EVENT_WINDOW_MS } = require('../src/blankRecovery');

const now = 1700000000000;
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok –', name); };

// Rozhodnutí main.js (recoverBlank): !reloadDidntHelp && serverAlive → reload, jinak restart serveru.
const decide = (lastFix, serverAlive, at = now) => (reloadDidntHelp(lastFix, at) || !serverAlive) ? 'restart' : 'reload';

t('první obnova (bez lastFix) + živý server → reload', () => {
  assert.strictEqual(decide(null, true), 'reload');
});
t('IT 32 eskalace: nedávný reload nepomohl → restart (před IT 32 by byl reload)', () => {
  const lastFix = { action: 'reload', at: now - 5000 };
  assert.strictEqual(decide(lastFix, true), 'restart');           // současné (IT 32) chování
  assert.strictEqual(reloadDidntHelp(lastFix, now), true);
  // před IT 32 (bez eskalace): server živý → vždy reload. Právě tohle test brání regresní.
  assert.notStrictEqual(decide(lastFix, true), 'reload');
});
t('reload starší než 10 min → znovu reload (okno vypršelo)', () => {
  assert.strictEqual(decide({ action: 'reload', at: now - RELOAD_WINDOW_MS - 1 }, true), 'reload');
});
t('hranice: reload přesně před 10 min → reload (< okno neplatí)', () => {
  assert.strictEqual(reloadDidntHelp({ action: 'reload', at: now - RELOAD_WINDOW_MS }, now), false);
  assert.strictEqual(decide({ action: 'reload', at: now - RELOAD_WINDOW_MS }, true), 'reload');
});
t('poslední obnova byl restart → reload', () => {
  assert.strictEqual(decide({ action: 'restart', at: now - 5000 }, true), 'reload');
});
t('mrtvý server → restart bez ohledu na lastFix', () => {
  assert.strictEqual(decide(null, false), 'restart');
  assert.strictEqual(decide({ action: 'reload', at: now - 1000 }, false), 'restart');
});
t('reloadDidntHelp: escaluje jen čerstvý reload', () => {
  assert.strictEqual(reloadDidntHelp(null, now), false);
  assert.strictEqual(reloadDidntHelp({ action: 'reload', at: now - 1 }, now), true);
  assert.strictEqual(reloadDidntHelp({ action: 'restart', at: now - 1 }, now), false);
});

// IT 36 (focus soudu IT 35 #2): záblesk obsahu v cyklu root→SPA redirect→/server/ nesmí zahodit eskalaci
// (dřív jakýkoli obsah resetoval ocLastFix a restart se v hangu nikdy nespustil – IT 35 run-2/3).
t('IT 36: krátký záblesk obsahu nezahodí eskalaci (lastFix přežije)', () => {
  const lastFix = { action: 'reload', at: now - 70000 };
  assert.strictEqual(healthyReset(lastFix, now - 3000, now), false);                    // 3 s obsahu = záblesk
  assert.strictEqual(healthyReset(lastFix, now - HEALTHY_RESET_MS + 1, now), false);    // o 1 ms málo
  assert.strictEqual(healthyReset(lastFix, 0, now), false);                             // nemocná stránka
  assert.strictEqual(healthyReset(null, now - 100000, now), false);                     // bez lastFix
});
t('IT 36: po 60 s v kuse zdravé stránky se eskalace zahodí (další sérii začneme reloadem)', () => {
  const lastFix = { action: 'reload', at: now - 120000 };
  assert.strictEqual(healthyReset(lastFix, now - HEALTHY_RESET_MS, now), true);
  assert.strictEqual(healthyReset(lastFix, now - HEALTHY_RESET_MS - 1, now), true);     // déle než strop
  assert.strictEqual(reloadDidntHelp(null, now), false);                                // po zaházení → reload
});

// IT 38 (focus soudu IT 37 #1): stránka s textem, ale bez výběru modelu (2. start při 503; run IT 37:
// text=32, picker chyběl 245 s) dřív patřila do větve „zdravá" → žádná obnova. Nyní je to nemocný
// stav: picker chybí → obnova po PICKER_MISSING_MS; probe selhal (-1/-2) → neobnovujeme (nevíme).
t('IT 38: picker chybí ≥ 60 s → obnovit (před IT 38: stránka s textem byla „zdravá", obnova nikdy)', () => {
  assert.strictEqual(noPickerRecover(0, now - PICKER_MISSING_MS, now), true);          // hranice
  assert.strictEqual(noPickerRecover(0, now - PICKER_MISSING_MS - 1, now), true);      // déle než strop
  assert.strictEqual(noPickerRecover(0, now - PICKER_MISSING_MS + 1, now), false);     // o 1 ms málo
  assert.strictEqual(noPickerRecover(0, 0, now), false);                               // sledování nezačalo
  assert.strictEqual(noPickerRecover(1, now - 120000, now), false);                    // picker je → zdravá
  assert.strictEqual(noPickerRecover(-1, now - 120000, now), false);                   // probe selhal → nevíme
  assert.strictEqual(noPickerRecover(-2, now - 120000, now), false);                   // probe time out → nevíme
  // nemocná stránka (picker=0) nesmí healthReset zahodit eskalaci: healthySince = 0 → false
  assert.strictEqual(healthyReset({ action: 'reload', at: now - 70000 }, 0, now), false);
});

// IT 39/40 (focus soudu IT 38 #1, dokončení IT 39): falešný poplach „zmrazený renderer při načítání"
// pod zátěží CPU + přerušení smyčky rekrercí. Runy IT 38 2/3 (load ~7): renderer zabraný, ale živý →
// probe time outuje → 2× timeout = „zmrazen" → crash+root → nabití od začátku → smyčka sežrala budget.
// Dvě opravy v src/blankRecovery.js: FROZEN_STREAK_MAX 3 (místo 2) a FROZEN_RETRY_MS (3 min) blok.
t('IT 39: frozenConfirmed – 3. timeout v kuse potvrzuje zmrazení (před IT 39: už 2. → falešný poplach)', () => {
  assert.strictEqual(frozenConfirmed(0), false);
  assert.strictEqual(frozenConfirmed(1), false);
  assert.strictEqual(frozenConfirmed(2), false);                 // před IT 39 (>= 2) by bylo true
  assert.strictEqual(frozenConfirmed(FROZEN_STREAK_MAX), true);  // hranice
  assert.strictEqual(frozenConfirmed(FROZEN_STREAK_MAX + 1), true);
});
t('IT 39: frozenRecoverBlocked – po čerstvé frozen obnově blokuje rekrerci FROZEN_RETRY_MS, pak pouští', () => {
  assert.strictEqual(frozenRecoverBlocked(0, now), false);                          // žádná obnova dosud
  assert.strictEqual(frozenRecoverBlocked(now - 1, now), true);                     // čerstvá
  assert.strictEqual(frozenRecoverBlocked(now - FROZEN_RETRY_MS + 1, now), true);   // o 1 ms málo
  assert.strictEqual(frozenRecoverBlocked(now - FROZEN_RETRY_MS, now), false);      // hranice: puští
  assert.strictEqual(frozenRecoverBlocked(now - FROZEN_RETRY_MS - 1, now), false);  // dávno → obnovit
});

// IT 41 (root cause „zmrazení“ při 503 načítání – run IT 41): timeout probe sám o sobě nerozliší
// zmrazený renderer od zablokovaného serveru. Měření CPU: renderer IDLE (0–2 %, stav S), server
// 1–2 jádra (bootstrap directory=/). Corroboration: server odpovídá → crash rendereru (IT 36);
// neodpovídá → restart serveru, renderer zůstává žít.
t('IT 41: frozenVerdict – pod FROZEN_STREAK_MAX nic (null), i když server mlčí', () => {
  assert.strictEqual(frozenVerdict(0, false), null);
  assert.strictEqual(frozenVerdict(FROZEN_STREAK_MAX - 1, false), null);
  assert.strictEqual(frozenVerdict(FROZEN_STREAK_MAX - 1, true), null);
});
t('IT 41: frozenVerdict – streak potvrzen + server ŽIVÝ → frozen (crash rendereru, chování IT 36)', () => {
  assert.strictEqual(frozenVerdict(FROZEN_STREAK_MAX, true), 'frozen');
  assert.strictEqual(frozenVerdict(FROZEN_STREAK_MAX + 2, true), 'frozen');
});
t('IT 41: frozenVerdict – streak potvrzen + server MRTVÝ → server-stall (restart serveru, ne crash rendereru)', () => {
  assert.strictEqual(frozenVerdict(FROZEN_STREAK_MAX, false), 'server-stall');
  assert.strictEqual(frozenVerdict(FROZEN_STREAK_MAX + 2, false), 'server-stall');
});
t('IT 41: frozenVerdict – server nekontrolovaný (undefined) → frozen (zpětná kompatibilita s IT 39)', () => {
  assert.strictEqual(frozenVerdict(FROZEN_STREAK_MAX, undefined), 'frozen');
});

// Simulace větve „nabíhá" v main.js s reálnými predikáty (tick 5 s, probe po 45 s načítání, každý
// time outující probe zdrží tick o 8 s – ocWatchBusy neumožní překryv). Probe script: -2 = time out,
// 1234 = odpověď (text). Návrat: seznam událostí { t, kind } v ms.
function simLoadBranch(probeScript, horizonMs = 300000) {
  const events = [];
  let loadSince = 0, streak = 0, lastFrozenAt = 0, t = 0, pi = 0;
  let lastFix = null;
  while (t < horizonMs) {
    t += 5000;
    const ls = t - loadSince;
    if (ls >= 45000) {
      const pr = probeScript[pi++ % probeScript.length];
      if (pr === -2) {
        t += 8000;
        streak++;
        if (frozenConfirmed(streak)) {
          if (frozenRecoverBlocked(lastFrozenAt, t)) {
            events.push({ t, kind: 'break' });
            loadSince = t; streak = 0;
            continue;
          }
          events.push({ t, kind: 'frozen-recover' });
          lastFrozenAt = t; loadSince = t; streak = 0;
          continue;
        }
      } else streak = 0;
    }
    const loadLimit = reloadDidntHelp(lastFix, t) ? 60000 : 90000;
    if (ls >= loadLimit) {
      events.push({ t, kind: 'load-limit' });
      lastFix = { action: 'reload', at: t };
      loadSince = t; streak = 0;
    }
  }
  return events;
}

t('IT 39 simulace: skutečně zmrazený renderer → obnova, přerušení smyčky, backstop po 3 min obnoví ZNOVU', () => {
  const ev = simLoadBranch([-2], 420000);
  const recovers = ev.filter((e) => e.kind === 'frozen-recover');
  const breaks = ev.filter((e) => e.kind === 'break');
  assert.ok(recovers.length >= 2, 'backstop: zmrazený renderer se po FROZEN_RETRY_MS obnoví znovu (nemaskuje naveky)');
  assert.ok(breaks.length >= 1, 'smyčka rekrercí se přeruší (break) místo další recreace');
  const gap = recovers[1].t - recovers[0].t;
  assert.ok(gap >= FROZEN_RETRY_MS && gap <= FROZEN_RETRY_MS + 90000,
    `obnovy odstupeny ${Math.round(gap / 1000)} s (FROZEN_RETRY_MS ${FROZEN_RETRY_MS / 1000} s + detekční cyklus)`);
});
t('IT 39 simulace: zabraný, ale živý renderer (občas odpoví) → ŽÁDNÁ frozen obnova; loadLimit 90 s jako backstop', () => {
  // 2× time out, pak odpověď → streak se resetuje dřív, než dosáhne 3 (před IT 39: 2× = falešně zmrazen)
  const ev = simLoadBranch([-2, -2, 1234]);
  assert.strictEqual(ev.filter((e) => e.kind === 'frozen-recover').length, 0, 'zabraný živý renderer nesmí spustit rekrerci');
  assert.ok(ev.some((e) => e.kind === 'load-limit'), 'pomalé nabití řeší loadLimit (90 s), ne rekrerce rendereru');
});

// IT 61 (focus soudu IT 60 #1): obnova prázdného okna nesmí zabít rozjetý fetch zprávy. IT 60 run3/4:
// větev „bez výběru" dala reload v 16:52:36Z a po 65 s escalaci restart serveru (16:53:41Z), který zabil
// rozjetý message fetch („fetch failed"), i když agent právě pracoval (session.status 'busy' každé 2–3 s,
// dotazy na model přes race proxy). Samotné ocServer.busy() selhalo (vracelo false – relace v instance,
// kterou /project nevypisuje, se nikdy neoptá). agentBusy hlídá signály „agent zrovna pracuje":
// raceActive (race proxy), proxyInflight/proxyLastAt (hlavní proxy, 15s okno jako main.js), busyEventAt
// (poslední session.status event jiný než 'idle' z /global/event, 15s okno).
t('IT 61: race proxy má rozjetý dotaz → busy', () => {
  assert.strictEqual(agentBusy({ raceActive: 2 }, now), true);
  assert.strictEqual(agentBusy({ raceActive: 0 }, now), false);
  assert.strictEqual(agentBusy({}, now), false); // žádný signál → obnova SMÍ proběhnout
});
t('IT 61: hlavní proxy: inflight > 0 nebo aktiva před chvílí → busy', () => {
  assert.strictEqual(agentBusy({ proxyInflight: 1 }, now), true);
  assert.strictEqual(agentBusy({ proxyLastAt: now - 1000 }, now), true);
  assert.strictEqual(agentBusy({ proxyLastAt: now - PROXY_BUSY_RECENT_MS }, now), false); // hranice: přesně 15 s = vyhaslo
  assert.strictEqual(agentBusy({ proxyLastAt: now - PROXY_BUSY_RECENT_MS - 1 }, now), false);
  assert.strictEqual(agentBusy({ proxyLastAt: 0 }, now), false); // nikdy nepoužitá
});
t('IT 61: session.status event (busy/retry) před chvílí → busy; starý/žádný → ne', () => {
  assert.strictEqual(agentBusy({ busyEventAt: now - 2000 }, now), true);
  assert.strictEqual(agentBusy({ busyEventAt: now - BUSY_EVENT_WINDOW_MS }, now), false); // hranice: přesně 15 s = vyhaslo
  assert.strictEqual(agentBusy({ busyEventAt: 0 }, now), false);
});
t('IT 61: scénář IT 60 – agent pracuje (busy event každé 3 s) → obnova blokována po celou dobu; po dobehnutí povolená', () => {
  // run3/4: události 'busy' v 16:52:00, 16:52:01, … až TĚSNĚ před restartem 16:53:41Z. Tik hlídače (5 s)
  // by při signálech viděl event mladi 15 s → „ale běží relace → bez obnovy"; fetch by přežil.
  const t0 = now;
  for (let s = 0; s <= 100; s += 5) { // 100 s práce agenta, busy event každé 3 s, race občas zabraná
    const evAt = t0 + Math.floor(s / 3) * 3000;
    assert.strictEqual(agentBusy({ busyEventAt: evAt, raceActive: s % 10 < 7 ? 1 : 0 }, t0 + s * 1000), true, `tik v ${s} s`);
  }
  const lastEv = t0 + 100000; // agent dobehl, poslední event před 15 s + 1 ms
  assert.strictEqual(agentBusy({ busyEventAt: lastEv }, lastEv + BUSY_EVENT_WINDOW_MS + 1), false); // obnova SMÍ
});

console.log(`blank-recovery OK (${n} testů, eskalace reload→restart + healthyReset + noPickerRecover + frozenConfirmed/frozenRecoverBlocked/frozenVerdict + agentBusy (IT 61) deterministické)`);