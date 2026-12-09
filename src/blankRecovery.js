// IT 32 (focus soudu IT 31 #2): eskalace obnovy prázdného okna. Když po reloadu zůstane okno prázdné,
// escalujeme na restart serveru místo dalšího reloadu. Rozhodnutí je vědomě oddělené od main.js, aby šlo
// deterministicky otestovat (test/blank-recovery.js); main.js používá přesně tuhle funkci (žádná duplicitní logika).
'use strict';

// Okno eskalace: reload se počítá jako „vyzkoušený“ jen po tuhle dobu. Po uplynutí začneme znovu od reloadu.
const RELOAD_WINDOW_MS = 10 * 60000;

// Pravda, když poslední obnova (lastFix) byl reload v rámci okna a okno dál je prázdné → escalovat na restart.
// lastFix: null | { action: 'reload'|'restart', at: <ms epoch> }. before IT 32 se eskalovalo nikdy (vždy reload).
function reloadDidntHelp(lastFix, now = Date.now()) {
  return !!(lastFix && lastFix.action === 'reload' && now - lastFix.at < RELOAD_WINDOW_MS);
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

// IT 38 (focus soudu IT 37 #1): stránka má text, ale bez výběru modelu (2. start při nedostupném
// OmniRoute; run IT 37: text=32 znaků, picker chyběl 245 s) dřív spadla do větve „zdravá" → žádná
// obnova a healthyReset jibral eskalaci. Teď je to nemocný stav: picker chybí → větev „bez výběru"
// (ocHealthySince = 0, eskalace přežije) a po PICKER_MISSING_MS v kuse → recoverBlank (reload →
// restart serveru; po restartu se plugin ohřeje z diskové cache katalogu).
// picker: 1 = tlačítko výběru existuje, 0 = chybí, -1/-2 = probe selhal/time out → NEVÍME → neobnovovat
// (selhání probe nemá spouštět obnovy; na slepého rendereru je větev „neodezva").
const PICKER_MISSING_MS = 60000;

function noPickerRecover(picker, missingSince, now = Date.now()) {
  return picker === 0 && !!missingSince && now - missingSince >= PICKER_MISSING_MS;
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

// Pravda, když některý signál říká, že agent zrovna pracuje nebo dotaz na model dolehl před chvílí.
function agentBusy(o = {}, now = Date.now()) {
  if ((o.raceActive || 0) > 0) return true;
  if ((o.proxyInflight || 0) > 0) return true;
  if (o.proxyLastAt && now - o.proxyLastAt < PROXY_BUSY_RECENT_MS) return true;
  if (o.busyEventAt && now - o.busyEventAt < BUSY_EVENT_WINDOW_MS) return true;
  return false;
}

module.exports = { reloadDidntHelp, healthyReset, noPickerRecover, frozenConfirmed, frozenRecoverBlocked, frozenVerdict, agentBusy, RELOAD_WINDOW_MS, HEALTHY_RESET_MS, PICKER_MISSING_MS, FROZEN_STREAK_MAX, FROZEN_RETRY_MS, PROXY_BUSY_RECENT_MS, BUSY_EVENT_WINDOW_MS };