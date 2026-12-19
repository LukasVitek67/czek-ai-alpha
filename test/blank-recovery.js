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
// Mutanční kontrola (IT 62): pendingAsks signál z agentBusy pryč (chování před IT 62) → run4 scénář zčervená
// (restart by zabil fetch visící na otázce modelu).
// Mutanční kontrola (IT 67): recoverProceeds → `true` (chování před IT 67: čítač „picker chybí" se resetoval
// i na zablokovaném pokusu) → simulace „po odpovědi obnova v dalším tiku" zčervená (obnova v t60 = před odpovědí).
// Mutanční kontrola (IT 68): rebuildPendingAsks → `new Set()` (chování před IT 68: reconnect množinu slepě
// mazal) → simulace „žádost stále na serveru → blok zachován" zčervená (množina vyčistěna, obnova by zabila
// fetch visící na otázce modelu).
// Mutanční kontrola (IT 70): blankRecover → `!!blankSince` (bez 20s prahu → obnovy by startovaly okamžitě) →
// simulace tiků větve „prázdná" zčervená (první pokus v t5 místo t20); reset před voláním v simulaci (řádek
// main.js před IT 70) → „po odpovědi obnova v dalším tiku" zčervená (obnova v t60 = +10 s po odpovědi).
// Mutanční kontrola (IT 72): blockedTickLog → `due = true` (logovat každý tick = chování před IT 72) →
// simulace objemu logu zčervená (60 řádků za 5 min místo 5) a test throttlu zčervená (logováno vše).
// Mutanční kontrola (IT 77): busyLabel → race před pendingAsks (chování před IT 77) → test „race +
// pendingAsks současně" zčervená (label „(race: 1× dotaz na model)" = flake, na kterém app-asks selhává).
// Mutanční kontrola (IT 81): catalogWorthWaiting → `true` (chování před IT 81: waitOmniCatalog čekal
// 60 s i s 0 povolenými poskytovatele → fakeOmni wall +60 s) → test „0 povolených" zčervená.
'use strict';
const assert = require('assert');
const { reloadDidntHelp, healthyReset, frozenConfirmed, frozenRecoverBlocked, frozenVerdict, agentBusy, applyAskEvent, recoverProceeds, rebuildPendingAsks, blankRecover, blockedTickLog, busyLabel, catalogWorthWaiting, BLOCK_LOG_THROTTLE_MS, RELOAD_WINDOW_MS, HEALTHY_RESET_MS, BLANK_MISSING_MS, FROZEN_STREAK_MAX, FROZEN_RETRY_MS, PROXY_BUSY_RECENT_MS, BUSY_EVENT_WINDOW_MS } = require('../src/blankRecovery');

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

// IT 62 (focus soudu IT 61 #1): režim run4 – model zavolá nástroj question (nebo žádá povolení) a čeká na
// uživatele. session.status přejde do 'idle' (žádná volání modelu), takže všechny signály IT 61 vyhasnou
// (15s okno) a hlídač restartuje server → zabije rozjetý message fetch (IT 61 run4: question.asked
// 18:27:34Z, signály nedržované od 18:28:52Z, restart 18:29:57Z). Čtvrtý signál: pendingAsks – počet
// nevyřízených žádostí z /global/event (tvar ověřen na logu run4: payload.properties.id / requestID).
t('IT 62: applyAskEvent – question.asked přidá, question.replied odebral', () => {
  let s = applyAskEvent(new Set(), { type: 'question.asked', properties: { id: 'que_1', sessionID: 'ses_1', questions: [] } });
  assert.strictEqual(s.size, 1);
  assert.ok(s.has('que_1'));
  s = applyAskEvent(s, { type: 'question.replied', properties: { requestID: 'que_1' } });
  assert.strictEqual(s.size, 0);
});
t('IT 62: applyAskEvent – permission.asked/replied cyklus; question.rejected také odebral', () => {
  let s = applyAskEvent(new Set(), { type: 'permission.asked', properties: { id: 'per_1', sessionID: 'ses_1' } });
  assert.strictEqual(s.size, 1);
  s = applyAskEvent(s, { type: 'permission.replied', properties: { requestID: 'per_1' } });
  assert.strictEqual(s.size, 0);
  s = applyAskEvent(s, { type: 'permission.asked', properties: { id: 'per_2' } });
  s = applyAskEvent(s, { type: 'question.rejected', properties: { requestID: 'per_2' } });
  assert.strictEqual(s.size, 0);
});
t('IT 62: applyAskEvent – cizí/neúplné události ignorovány; duplicitní add idempotentní; vstup nemutuje', () => {
  const s0 = new Set(['que_1']);
  const same = (ev) => assert.strictEqual(applyAskEvent(s0, ev), s0); // stejná reference = nedotčena
  same({ type: 'session.status', properties: { status: { type: 'busy' } } });
  same({ type: 'question.replied', properties: { requestID: 'que_x' } }); // neznámé id
  same({ type: 'question.asked', properties: {} }); // bez id
  same({ type: 'question.asked', properties: { id: 'que_1' } }); // duplicitní
  same(undefined);
  same(null);
  assert.strictEqual(s0.size, 1);
});
t('IT 62: agentBusy – pendingAsks > 0 → busy i když všechny ostatní signály vyhasly (run4)', () => {
  const t0 = now;
  // run4: question.asked v 0 s; v 78 s vyhasly všechny signály IT 61 (session.status 'idle', žádná
  // race/proxy aktivita), ale fetch stále čeká na odpověď uživatele → obnova musí zůstat zablokovaná.
  assert.strictEqual(agentBusy({ pendingAsks: 1 }, t0 + 78000), true);
  assert.strictEqual(agentBusy({ pendingAsks: 2, busyEventAt: 0, proxyLastAt: 0 }, t0 + 300000), true); // i po 5 min
  assert.strictEqual(agentBusy({ pendingAsks: 0 }, t0 + 78000), false); // odpovězeno → obnova SMÍ
  assert.strictEqual(agentBusy({}, t0 + 78000), false);
});
t('IT 62: scénář run4 – tik hlídače 5 s: otázka nevyřízena → bez obnovy celou dobu; po reply obnovena', () => {
  const t0 = now;
  let pending = applyAskEvent(new Set(), { type: 'question.asked', properties: { id: 'que_25c0', sessionID: 'ses_da3' } });
  const lastBusyEv = t0 - 20000; // session.status 'idle' před otázkou → busyEvent dávno vyhaslé (jako v run4)
  for (let s = 0; s <= 145; s += 5) { // 145 s čekání (run4: 18:27:34 → restart 18:29:57 = 143 s)
    const busy = agentBusy({ busyEventAt: lastBusyEv, pendingAsks: pending.size }, t0 + s * 1000);
    assert.strictEqual(busy, true, `tik v ${s} s – restart by zabil fetch visící na otázce modelu`);
  }
  pending = applyAskEvent(pending, { type: 'question.replied', properties: { requestID: 'que_25c0' } });
  assert.strictEqual(agentBusy({ busyEventAt: lastBusyEv, pendingAsks: pending.size }, t0 + 150000), false); // uživatel odpověděl → obnova SMÍ
});

// Zablokovaný pokus nesmí vynulovat čítač prázdné stránky.
t('IT 67: recoverProceeds – true jen když obnova skutečně proběhla', () => {
  assert.strictEqual(recoverProceeds({ ok: true, action: 'reload' }), true);
  assert.strictEqual(recoverProceeds({ ok: true, action: 'restart' }), true);
  assert.strictEqual(recoverProceeds({ ok: true, action: 'crash-reload' }), true);
  assert.strictEqual(recoverProceeds({ ok: false, why: 'busy' }), false); // zablokováno relací/pendingAsks
  assert.strictEqual(recoverProceeds({ ok: false, why: 'limit' }), false); // strop 3×/10 min
  assert.strictEqual(recoverProceeds({ ok: false, why: 'off' }), false);
  assert.strictEqual(recoverProceeds({}), false);
  assert.strictEqual(recoverProceeds(undefined), false);
  assert.strictEqual(recoverProceeds(null), false);
});
// IT 70 (focus #2 soudu IT 67): větev „prázdná stránka" (ocBlankSince, práh 20 s) měla stejný defekt jako
// větev „picker chybí" (IT 67) – čítač se resetoval PŘED voláním recoverBlank i na zablokovaném pokusu
// (pendingAsks/race/proxy) nebo na stropu 3×/10 min → další pokus až za 20 s; po odpovědi modelu čekala
// obnova zbytečně až 20 s. Oprava: reset jen když obnova proběhla (recoverProceeds) + in-flight guard
// (sdílený ocRecoverInflight – durante await recoverBlank další tick nesmí spustit druhou obnovu).
t('IT 70: blankRecover – true až po 20 s trvající prázdné stránky (práh větve „prázdná")', () => {
  assert.strictEqual(blankRecover(0), false);
  assert.strictEqual(blankRecover(undefined), false);
  assert.strictEqual(blankRecover(null), false);
  assert.strictEqual(blankRecover(now, now), false);                   // právě teď zaznamenána
  assert.strictEqual(blankRecover(now - 19000, now), false);
  assert.strictEqual(blankRecover(now - BLANK_MISSING_MS, now), true);
  assert.strictEqual(blankRecover(now - 25000, now), true);
});
t('IT 70: simulace tiků „prázdná" – zablokovaný pokus zachová čítač → po odpovědi obnova v dalším tiku (0–5 s), ne až +20 s', () => {
  // Scénář = app-asks ASKS_MODE=blank: stránka prázdná (text=0) od t0, žádost nevyřízena do odpovědy v t50,
  // hlídač tiká každých 5 s → první pokus obnovy v t20 (zablokován pendingAsks).
  const answeredAt = now + 50000;
  const attempt = (tt) => agentBusy({ pendingAsks: tt < answeredAt ? 1 : 0 }, tt) ? { ok: false, why: 'busy' } : { ok: true, action: 'reload' };
  // Politika před IT 70: čítač reset před voláním (i na zablokovaném pokusu) → další pokus až za 20 s.
  let blankSince = now; let proceedsOld = null;
  for (let s = 0; s <= 80; s += 5) {
    const tt = now + s * 1000;
    if (!blankRecover(blankSince, tt)) continue;
    blankSince = tt; // reset před voláním (řádek main.js před IT 70)
    const r = attempt(tt);
    if (r.ok) { proceedsOld = tt; break; }
  }
  // Politika IT 70: reset jen když obnova proběhla (recoverProceeds) → blokace čítač zachová.
  blankSince = now; let proceedsNew = null;
  for (let s = 0; s <= 80; s += 5) {
    const tt = now + s * 1000;
    if (!blankRecover(blankSince, tt)) continue;
    const r = attempt(tt);
    if (recoverProceeds(r)) { proceedsNew = tt; break; }
  }
  assert.strictEqual(proceedsOld, now + 60000); // defekt: pokus t20 zablokován+reset → pokusy t40, t60 → obnova t60 (+10 s po odpovědi)
  assert.strictEqual(proceedsNew, answeredAt);   // oprava: obnova v tiku hned po odpovědi (t50)
  assert.ok(proceedsNew - answeredAt <= 5000);
  assert.ok(proceedsOld - proceedsNew >= 5000);
});

// IT 68: rebuildPendingAsks – po reconnectu SSE množinu žádostí znovu z listů serveru (místo slepého mazání).
t('IT 68: rebuildPendingAsks – id z obou seznamů → nová množina', () => {
  const s = rebuildPendingAsks([{ id: 'que_1' }, { id: 'que_2' }], [{ id: 'per_1' }]);
  assert.ok(s instanceof Set);
  assert.strictEqual(s.size, 3);
  assert.ok(s.has('que_1') && s.has('que_2') && s.has('per_1'));
});
t('IT 68: rebuildPendingAsks – prázdné seznamy → prázdná množina (server říká „žádné")', () => {
  assert.strictEqual(rebuildPendingAsks([], []).size, 0);
});
t('IT 68: rebuildPendingAsks – neplatební vstup (null / HTML SPA) → prázdná množina', () => {
  assert.strictEqual(rebuildPendingAsks(null, undefined).size, 0);
  assert.strictEqual(rebuildPendingAsks('<html>', 42).size, 0);
});
t('IT 68: rebuildPendingAsks – položky bez id se přeskočí', () => {
  const s = rebuildPendingAsks([{ id: 'que_1' }, {}, null, { nope: 1 }], []);
  assert.strictEqual(s.size, 1);
  assert.ok(s.has('que_1'));
});
t('IT 68: simulace reconnectu – žádost naživu → blok zachován; odpověď zmeškaná → vyčistěno', () => {
  // žádost stále na serveru (živý server) → rebuild ji vrátí → pendingAsks trvá → obnova zůstane blokována
  let pendingAsks = new Set(['que_1']);
  pendingAsks = rebuildPendingAsks([{ id: 'que_1' }], []);
  assert.strictEqual(pendingAsks.size, 1);
  // odpověď zmeškaná během odpojení (server žádost nemá) → rebuild vyčistí → obnova se může pustit
  pendingAsks = new Set(['que_1']);
  pendingAsks = rebuildPendingAsks([], []);
  assert.strictEqual(pendingAsks.size, 0);
});

// IT 72 (focus #3 soudu IT 70): zablokované pokusy obnovy se logovaly KAŽDÝ tick hlídače (5 s ≈ 12
// řádků/min při dlouhé blokaci; IT 67 open #3, IT 70 open #5; měření app-asks: 16 řádků bloků za 75 s).
// Throttle blockedTickLog: první blok ihned, další po BLOCK_LOG_THROTTLE_MS s čítačem bloků; main.js drží
// stav (ocBlockLog) a resetuje po obnově (ok:true) a na zdravé stránce → nový blok loguje ihned.
t('IT 72: první zablokovaný pokus se loguje ihned (čítač bloků = 1)', () => {
  const r = blockedTickLog(null, now);
  assert.strictEqual(r.log, true);
  assert.strictEqual(r.blocks, 1);
  assert.strictEqual(r.at, now);
});
t('IT 72: pokus do 60 s po předchozím logu se neloguje, čítač roste; po 60 s se loguje s čítačem', () => {
  let st = blockedTickLog(null, now);
  assert.strictEqual(st.log, true);
  let logged = 1;
  for (let s = 5; s <= 55; s += 5) { st = blockedTickLog(st, now + s * 1000); if (st.log) logged++; }
  assert.strictEqual(logged, 1);      // tiky 5–55 s: žádný další řádek
  assert.strictEqual(st.blocks, 12);  // 1 + 11 zablokovaných tiků
  st = blockedTickLog(st, now + 60000); // 60. s: due
  assert.strictEqual(st.log, true);
  assert.strictEqual(st.blocks, 13);
});
t('IT 72: simulace objemu logu – 5 min blokace (60 tiků po 5 s): před IT 72 60 řádků, po 5 řádků', () => {
  let st = null; let logged = 0; let blocks = 0;
  for (let s = 0; s < 300; s += 5) {
    const r = blockedTickLog(st, now + s * 1000);
    st = r; blocks = r.blocks;
    if (r.log) logged++;
  }
  assert.strictEqual(blocks, 60);  // všech 60 tiků zablokováno (model čeká na odpověď celou dobu)
  assert.strictEqual(logged, 5);   // t = 0, 60, 120, 180, 240 s; před IT 72 by bylo 60 řádků (12/min)
});
t('IT 72: reset po obnově/zdravé stránce → nový blok loguje ihned (čítač od 1)', () => {
  let st = blockedTickLog(null, now);
  st = blockedTickLog(st, now + 5000); // zablokováno, nelogováno (throttle)
  st = null;                             // reset v main.js (ok:true / zdravá stránka)
  const r = blockedTickLog(st, now + 10000);
  assert.strictEqual(r.log, true);
  assert.strictEqual(r.blocks, 1);
});

// Label zablokovaného pokusu (IT 77, focus #1 soudu IT 76): pendingAsks má před race – při flaku
// (race + nevyřízená žádost současně) dřív label vyhrál race → test app-asks čekající na pendingAsks
// signál selhal (IT 75 run5, IT 76 after1). Rozhodnutí block (agentBusy) se nemění, jen text labelu.
t('IT 77: race + pendingAsks současně → label pendingAsks (dřív race = flake app-asks)', () => {
  assert.strictEqual(busyLabel({ pendingAsks: 1, raceActive: 1 }), '(model čeká na odpověď/povolení: 1×)');
});
t('IT 77: jen race → label race (původní chování zachováno)', () => {
  assert.strictEqual(busyLabel({ raceActive: 2 }), '(race: 2× dotaz na model)');
});
t('IT 77: jen busyEvent → relace hlásí busy; žádný signál → proxy aktivní', () => {
  assert.strictEqual(busyLabel({ busyEventAt: now - 1000 }), '(relace hlásí busy)');
  assert.strictEqual(busyLabel({}), '(proxy aktivní)');
});

// Čekat na katalog OmniRoute, když je co synchronizovat? (IT 81, focus #2 soudu IT 80): fakeOmni
// profil má každé id PROVIDERS s enabled:false → 0 povolených poskytovatelů → katalog bude navždy
// prázdný → waitOmniCatalog v main.js (PŘED: 60 s polling → „nepřipraven ani po 60 s") musí nespat.
t('IT 81: 0 povolených poskytovatelů → nečekat na katalog (fakeOmni, wall −60 s)', () => {
  assert.strictEqual(catalogWorthWaiting(0), false);
});
t('IT 81: aspoň 1 povolený poskytovatel → čekat jako dřív (produkce nezměněna)', () => {
  assert.strictEqual(catalogWorthWaiting(1), true);
  assert.strictEqual(catalogWorthWaiting(17), true);
});

t('clock rollback does not escalate a future-dated reload to a server restart', () => {
  const fix = { action: 'reload', at: now + 60_000 };
  assert.strictEqual(reloadDidntHelp(fix, now), false);
  assert.strictEqual(reloadDidntHelp(fix, fix.at), true);
  assert.strictEqual(reloadDidntHelp(fix, fix.at + RELOAD_WINDOW_MS - 1), true);
  assert.strictEqual(reloadDidntHelp(fix, fix.at + RELOAD_WINDOW_MS), false);
});

console.log(`blank-recovery OK (${n} testů, eskalace reload→restart + healthyReset + noPickerRecover + frozenConfirmed/frozenRecoverBlocked/frozenVerdict + agentBusy (IT 61) + pendingAsks/applyAskEvent (IT 62) + recoverProceeds/timing resetu (IT 67) + rebuildPendingAsks reconnect (IT 68) + blankRecover/timing resetu „prázdná" (IT 70) + blockedTickLog/throttle logování bloků (IT 72) + busyLabel/priorita pendingAsks přes race (IT 77) + catalogWorthWaiting/0 poskytovatelů nečeká (IT 81) deterministické)`);

