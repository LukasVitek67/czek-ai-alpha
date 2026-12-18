// IT 32 (focus soudu IT 31 #2): eskalace obnovy prázdného okna. Když po reloadu zůstane okno prázdné,
// escalujeme na restart serveru místo dalšího reloadu. Rozhodnutí je vědomě oddělené od main.js, aby šlo
// deterministicky otestovat (test/blank-recovery.js); main.js používá přesně tuhle funkci (žádná duplicitní logika).
'use strict';

// Okno eskalace: reload se počítá jako „vyzkoušený“ jen po tuhle dobu. Po uplynutí začneme znovu od reloadu.
const RELOAD_WINDOW_MS = 10 * 60000;

// Pravda, když poslední obnova (lastFix) byl reload v rámci okna a okno dál je prázdné → escalovat na restart.
// lastFix: null | { action: 'reload'|'restart', at: <ms epoch> }. before IT 32 se eskalovalo nikdy (vždy reload).
function reloadDidntHelp(lastFix, now = Date.now()) {
  return !!(lastFix && lastFix.action === 'reload' && now >= lastFix.at && now - lastFix.at < RELOAD_WINDOW_MS);
}

// IT 36 (focus soudu IT 35 #2): krátký záblesk obsahu v cyklu root→SPA redirect→/server/ nesmí eskalaci
// zrušit – dřív jakýkoli obsah resetoval ocLastFix a eskalace na restart serveru se v hangu nikdy
// nespustila (IT 35 run-2/3:cyklus reload→root→redirect→zase visí dokola). Poslední obnova se zahazuje
// až když stránka má obsah TADLETOU DOBU V KUSE (zdravá stránka), ne při prvním záblesku.
const HEALTHY_RESET_MS = 60000;

// Pravda, když lastFix existuje a stránka je zdravá (healthySince = kdy poprvé objevila obsah;
// 0 = nemocná) aspoň HEALTHY_RESET_MS. main.js volá přesně tuhle funkci (žádná duplicitní logika).
function healthyReset(lastFix, healthySince, now = Date.now()) {
  return !!(lastFix && healthySince && now - healthySince >= HEALTHY_RESET_MS);
}

// IT 39 (focus soudu IT 38 #1): falešný poplach „zmrazený renderer při načítání" pod zátěží CPU.
// Runy IT 38 2/3 (zátěž ~7): dokument se dočítá pomalu (iframe v ocPreload.js drží isLoading),
// renderer je zabraný, ale živý → probe time outuje → 2× timeout = „zmrazen" → crash+root →
// nabití od začátku → dokola; 3× rekrerce sežraly celý 240 s budget testu. Dvě opravy:
// (1) FROZEN_STREAK_MAX: 3 po sobě jdoucí timeouty místo 2 – zabraný renderer zpravidla aspoň
//     jeden probe v okně ~30 s zodpoví, skutečně zmrazené vlákno neodpoví nikdy. Detekce se
//     posouvá z ~55 s na ~75 s načítání – stále před loadLimit 90 s.
// (2) FROZEN_RETRY_MS: přerušení smyčky – zmrazený stav při načítání, který trvá i po čerstvé
//     frozen obnově, znamená, že rekrerce nepomáhají (pomalé nabití) → nerekruovat znovu,
//     nechat nabití doběhnout. Backstop zůstávají: strop 3× obnov za 10 min (recoverBlank) a
//     loadLimit 90/60 s; větev „neodezva" platí, jakmile isLoading končí.
const FROZEN_STREAK_MAX = 3;
const FROZEN_RETRY_MS = 3 * 60000;

// Pravda, když tolik po sobě jdoucích timeoutů probe rendereru při načítání (before IT 39: >= 2).
function frozenConfirmed(streak) {
  return streak >= FROZEN_STREAK_MAX;
}

// Pravda, když frozen obnova při načítání proběhla čerstvě (within FROZEN_RETRY_MS) → další
// frozen stav při načítání přeruší smyčku rekrercí místo nové obnovy (before IT 39: vždy obnovit).
function frozenRecoverBlocked(lastFrozenAt, now = Date.now()) {
  return !!(lastFrozenAt && now - lastFrozenAt < FROZEN_RETRY_MS);
}

// IT 41 (root cause „zmrazení rendereru“ při 503 načítání – run IT 41, CPU měření): samotný
// timeout probe nestačí k rozlišení zmrazeného rendereru (IT 36) od zablokovaného serveru.
// Měření: v okně „mrazení“ je renderer IDLE (0–2 % CPU, stav S – blokované vlákno, ne smyčka),
// zatímco server spálí 1–2 jádra (bootstrap instance directory=/ spuštěný zhruba v okamžiku
// obnovy hlídače). Crash v tom stavu zničí ZDRAVÝ renderer a obnova nepomůže (nabití vzápětí
// znovu visí). Corroboration: odpovídá server na krátký HTTP dotaz → na vine je renderer → crash
// (chování IT 36); neodpovídá → na vine je server → recoverBlank eskaluje na restart serveru a
// renderer zachráníme (žádný crash). serverAlive: true/false z rychlé kontroly; undefined =
// nekontrolováno → zachovat dosavadní chování (frozen).
function frozenVerdict(streak, serverAlive) {
  if (!frozenConfirmed(streak)) return null;
  return serverAlive === false ? 'server-stall' : 'frozen';
}

// IT 61 (focus soudu IT 60 #1): obnova nesmí zabít rozjetý fetch zprávy. IT 60 run3/4: větev „bez
// výběru" dala reload v 16:52:36Z, o 65 s eskalovala na restart serveru → zabilo rozjetý message fetch
// („fetch failed" v app-fulllog) – i když agent právě pracoval (události session.status 'busy' každé
// 2–3 s, dotazy na model přes race proxy). Samotné ocServer.busy() nepomohlo (vracelo false – relace
// v adresáři instance, který /project nevypisuje, se nikdy neoptá); signály „agent zrovna pracuje":
// raceActive = dotaz na model právě běží (active() race proxy, src/race.js), proxyInflight/proxyLastAt
// = hlavní proxy (src/proxy.js – stejných 15 s okno už používá main.js pro markdown worker a
// refreshOpencodeModels), busyEventAt = poslední událost session.status jiná než 'idle' z /global/event.
// Kterýkoli signál → obnovu odložit (až po jeho vyhasnutí hlídač v dalším tiku 5 s obnoví normálně).
const PROXY_BUSY_RECENT_MS = 15000;
const BUSY_EVENT_WINDOW_MS = 15000;

// IT 62 (focus soudu IT 61 #1): režim run4 – model zavolal nástroj question (nebo žádá o povolení) a čeká na
// odpověď uživatele. session.status při tom přejde do 'idle' (žádné volání modelu), takže všechny signály IT 61
// vyhasnou (15s okno) a hlídač restartuje server → zabije rozjetý fetch zprávy, který legitimně čeká na uživatele
// (IT 61 run4: question.asked v 18:27:34Z, signály nebyly držené od 18:28:52Z, restart 18:29:57Z). Čtvrtý signál:
// počet nevyřízených žádostí (question.asked, permission.asked … do question.replied/rejected, permission.replied).
// Tvar událostí z /global/event ověřen na logu run4: { directory, payload: { type, properties } },
// properties.id = id žádosti (que_…/per_…), properties.requestID u replied/rejected.
const ASK_ADD_EVENTS = new Set(['question.asked', 'permission.asked']);
const ASK_REMOVE_EVENTS = new Set(['question.replied', 'question.rejected', 'permission.replied']);

// Čistý reduker událostí → množina nevyřízených žádostí (Set<id>); vrací NOVOU množinu (vstup nemutuje),
// nežádoucí události vrací stejnou referenci. main.js jen krmení událostmi a čte .size.
function applyAskEvent(pending, payload) {
  const t = payload && payload.type;
  if (!t) return pending;
  const pr = payload.properties || {};
  if (ASK_ADD_EVENTS.has(t)) {
    const id = pr.id != null ? String(pr.id) : null;
    if (!id || pending.has(id)) return pending;
    const next = new Set(pending); next.add(id); return next;
  }
  if (ASK_REMOVE_EVENTS.has(t)) {
    const id = pr.requestID != null ? String(pr.requestID) : null;
    if (!id || !pending.has(id)) return pending;
    const next = new Set(pending); next.delete(id); return next;
  }
  return pending;
}

// Pravda, když některý signál říká, že agent zrovna pracuje, dotaz na model dolehl před chvílí,
// nebo model čeká na odpověď/uživatelské povolení (IT 62).
function agentBusy(o = {}, now = Date.now()) {
  if ((o.raceActive || 0) > 0) return true;
  if ((o.proxyInflight || 0) > 0) return true;
  if (o.proxyLastAt && now - o.proxyLastAt < PROXY_BUSY_RECENT_MS) return true;
  if (o.busyEventAt && now - o.busyEventAt < BUSY_EVENT_WINDOW_MS) return true;
  if ((o.pendingAsks || 0) > 0) return true; // IT 62: nevyřízená žádost → fetch legitimně čeká na uživatele
  return false;
}

// Čítač prázdné stránky resetujeme až po skutečné obnově, aby po skončení práce
// agenta mohl hlídač jednat hned při dalším tiku.
function recoverProceeds(result) {
  return !!(result && result.ok);
}

// IT 68 (focus #1 soudu IT 67): po odpojení SSE streamu /global/event už nesmíme slepě mazat nevyřízené
// žádosti (IT 62 je resetla). Run IT 67 run2: question.asked 01:56:33Z, reconnect streamu 01:56:44Z množinu
// vyčistil, 01:57:16Z obnova neproběhla blokována a zabilа fetch visící na otázce modelu. Místo mazání se
// množina znovu načte ze serveru (GET /question + GET /permission = zdroj pravdy). Čistý rebuild z obou
// seznamů (pole objektů s .id) → nová množina id; neplatební vstup (null / není pole / HTML SPA) se bere
// jako prázdný. main.js volá přesně tuhle funkci (žádná duplicitní logika).
function rebuildPendingAsks(questionList, permissionList) {
  const next = new Set();
  for (const list of [questionList, permissionList]) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const id = item && item.id != null ? String(item.id) : null;
      if (id) next.add(id);
    }
  }
  return next;
}

// IT 70 (focus #2 soudu IT 67): větev „prázdná stránka" (ocBlankSince) měla stejný defekt jako větev
// „picker chybí" (IT 67) – čítač se v main.js resetoval PŘED voláním recoverBlank, i na zablokovaném
// pokusu (busy: pendingAsks/race/proxy, nebo strop 3×/10 min) → další pokus až za BLANK_MISSING_MS (20 s):
// po odpovědi modelu čekala obnova zbytečně až 20 s. Stejný vzor jako IT 67: práh v tuhle funkci
// (deterministicky testovatelná) a reset podmíněný recoverProceeds; main.js volá přesně tuhle funkci
// (žádná duplicitní logika). Druhý defekt téže větve: chyběl in-flight guard – pomalá obnova (>20 s,
// třeba visící restart serveru) by po uplynutí 20 s od resetu při volání spustila obnovu DRUHOU,
// zatímco ta první ještě await-uje (dřív synchronous reset čítače chránil jen proti druhému pokusu
// do 20 s od volání, ne proti pomalému await-u). Guard je sdílený s větví „picker chybí" (IT 67).
const BLANK_MISSING_MS = 20000;

// Pravda, když stránka je bez <body>/text aspoň BLANK_MISSING_MS v kuse (práh větev „prázdná").
function blankRecover(blankSince, now = Date.now()) {
  return !!blankSince && now - blankSince >= BLANK_MISSING_MS;
}

// IT 72 (focus #3 soudu IT 70): zablokovaný pokus obnovy (busy – model čeká na odpověď/povolení, race,
// proxy) se v main.js loguje KAŽDÝ tick hlídače (5 s ≈ 12 řádků/min při dlouhé blokaci; měření IT 72:
// 16 řádků bloků za 75 s blokace v test/app-asks.js; IT 67 open #3, IT 70 open #5). Throttle: první
// zablokovaný pokus zalogovaný ihned, další po BLOCK_LOG_THROTTLE_MS, s čítačem po sobě jdoucích bloků
// („blokován N× po sobě" – diagnostika zůstává, jen max 1 řádek/min). Stav drží main.js (ocBlockLog);
// reset po obnově (ok:true) a na zdravé stránce → nový blok loguje ihned. Čistý predikát + čítač,
// deterministicky testovatelný (test/blank-recovery.js: simulace 5 min blokace 60 → 5 řádků).
const BLOCK_LOG_THROTTLE_MS = 60000;

function blockedTickLog(state, now) {
  const prev = state || { blocks: 0, at: 0 };
  const blocks = prev.blocks + 1;
  const due = prev.at === 0 || now - prev.at >= BLOCK_LOG_THROTTLE_MS;
  return { log: due, blocks, at: due ? now : prev.at };
}

// IT 77 (focus #1 soudu IT 76): label zablokovaného pokusu obnovy dával PŘEDnost race signálu před
// pendingAsks – při flaku (IT 75 run5, IT 76 after1: startup race na reálné poskytovatele z replikovaného
// profilu + nevyřízená žádost modelu současně) label zněl „(race: 1× dotaz na model)" místo
// „(model čeká na odpověď/povolení: 1×)" → test app-asks, který čeká na pendingAsks signál, selhal
// (environment flake, ne regrese – rozhodnutí block přes agentBusy bylo správně). Model čekající na
// odpověď/povolení je konkrétnější a akčnější (TREBA ODPOVĚT) než probíhající dotaz na model →
// pendingAsks má před race. Rozhodnutí block se nemění – jen text labelu v logu. main.js volá přesně
// tuhle funkci (žádná duplicitní logika).
function busyLabel(o = {}) {
  if ((o.pendingAsks || 0) > 0) return `(model čeká na odpověď/povolení: ${o.pendingAsks}×)`;
  if ((o.raceActive || 0) > 0) return `(race: ${o.raceActive}× dotaz na model)`;
  if (o.busyEventAt) return '(relace hlásí busy)';
  return '(proxy aktivní)';
}

// IT 81 (focus #2 soudu IT 80): waitOmniCatalog v main.js čeká na /v1/models až 60 s, dokud katalog
// nebude mít modely. Katalog se plní jen z poskytovatelů, které appka synchronizuje do OmniRoute –
// 0 povolených poskytovatelů (fakeOmni test profil IT 78: každé id má enabled:false; uživatel, který
// vypne všechny poskytovatele) → OmniRoute nesynchronizuje nic → katalog bude NAVŽDY prázdný → čekat
// 60 s je čistá ztráta (měření IT 78/80: wall +~50 s oproti reálnému profilu). Počet povolených
// poskytovatelů počítá main.js stejnou logikou jako ModelRegistry.providers() (src/agent.js:
// cfg.enabled !== false, vestavěné PROVIDERS + customProviders s baseUrl) – tady jen čistý predikát.
function catalogWorthWaiting(enabledProviders) {
  return enabledProviders > 0;
}

module.exports = { reloadDidntHelp, healthyReset, frozenConfirmed, frozenRecoverBlocked, frozenVerdict, agentBusy, applyAskEvent, recoverProceeds, rebuildPendingAsks, blankRecover, blockedTickLog, busyLabel, catalogWorthWaiting, BLOCK_LOG_THROTTLE_MS, RELOAD_WINDOW_MS, HEALTHY_RESET_MS, BLANK_MISSING_MS, FROZEN_STREAK_MAX, FROZEN_RETRY_MS, PROXY_BUSY_RECENT_MS, BUSY_EVENT_WINDOW_MS };

