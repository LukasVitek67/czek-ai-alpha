// Závod modelů: každý krok agenta (dotaz s nástroji na tier zdarma-*) jde současně na několik modelů tieru přes
// OmniRoute; vyhraje první, který začne skutečně odpovídat (text, volání nástroje, uvažování), ostatní se hned zruší.
// Silnější model (výš v pořadí tieru) dostane krátkou přednost (GRACE_MS): když začne do té doby, vyhraje on.
//
// Proč (uživatel 20. 11.: „aby vždy s promptem běželo několik různých modelů najednou, bude to rychlejší a lepší
// výsledek“): OmniRoute zkouší modely combo po jednom – pomalý nebo přetížený model v čele stojí každý krok čekání
// (14.–17. 11.: medián 4–8 s, p90 25–35 s jen do první odpovědi, visení 45 s). Strategie OmniRoute „fusion“ (panel +
// soudce) dotazy s nástroji pošle jen jednomu modelu, pro agenta tedy nic nedělá.
//
// Proxy sedí mezi pluginem OmniRoute v OpenCode a OmniRoute: všechno ostatní (/v1/models, /api/combos, titulky,
// kompakce bez nástrojů) jen přeposílá. Když selžou všichni závodníci, pošle dotaz na celé combo (OmniRoute pak
// zkouší modely po jednom jako dřív).
'use strict';
const http = require('http');
const fs = require('fs');
const { assemble } = require('./callLog');
const { hasImages, rewriteImages } = require('./vision');
const brainstorm = require('./brainstorm');
const localSummary = require('./localSummary');
const { toolBlock, parseToolCall } = require('./webai/toolcalls');
const { carryReasoning, noteRefusal } = require('./reasoning'); // předchozí úvahy modelu, které by OmniRoute cestou smazal
const { withLessons, effortFor } = require('./lessons'); // ověřená poučení pro silné modely + nižší reasoning_effort
const skills = require('./modelSkills'); // adaptivní řazení modelů podle typu úkolu
const { withEditMany, foldCalls, expandResponse } = require('./editMany'); // víc úprav jedním voláním
const { withCallNotes } = require('./geminiHistory'); // volání, která by OmniRoute z historie pro Gemini vynechal

// Přednost silnějšího modelu: vyhraje-li slabší, čeká se ještě GRACE_MS, jestli nezačne model výš v pořadí.
// 1,2 s bylo málo (bench 20. 11.: Nemotron začíná za 2–3 s, slabší modely za 1 s) → slabší vítězili.
const GRACE_MS = 2500;
// Malé modely v tierech Max a Code: 14. 12. vyhrál gemini-3.1-flash-lite jeden krok (odpověděl dřív než silný model),
// věrnost vítězi a řazení podle rychlosti ho pak držely na 1. místě → 45 z 81 kroků „Max“ za ten den dělal on. Malý model je
// v těchto tierech jen záchrana: jde až za silné, v konverzaci se neusadí a na silný, který už běží, počká GRACE_SMALL_MS.
// ZDARMA_RACE_SMALL=0 vypne (A/B).
const SMALL_RE = /flash-?lite|[-_/]lite\b|\bnano\b|[-_/:]mini\b|[-_/]small\b|toolcall|openai-fast|lightning|[-_/:](?:\d\.\d+|[1-9]|1\d|2[0-4])b\b/i;
const isSmall = (m) => SMALL_RE.test(String(m || ''));
const STRONG_TIERS = /^zdarma-(?:max|high)$/;
const GRACE_SMALL_MS = 12000;
const GRACE_SKILL_MS = 6000; // model prokazatelně lepší v oboru, který uživatel dělá (src/modelSkills.js)
// Strop délky promptu známý z bezplatného API: Pollinations Classic API odmítne vše nad 16 000 znaků až po ~14 s streamu,
// Groq free tier má tvrdý strop 6–12 tis. tokenů/požadavek (413 Request too large u delších agentních relací).
const hardCharLimit = (m) => {
  const s = String(m || '');
  if (/^(?:z-)?pollinations\/openai-fast$/i.test(s)) return 15500;
  if (/^(?:z-)?groq\//i.test(s)) return 36000;
  return Infinity;
};
const PROMPT_TOO_BIG_RE = /^HTTP 413\b|\[413\]|too large|prompt (?:is )?(?:too long|longer than)|exceeds (?:the )?max(?:imum)? (?:input |prompt |context )?length|context[._ ]length|maximum context/i;
const WEBAI_MS = 120000; // web AI bez odpovědi (engine svůj limit někdy nedodrží: 19. 12. visel ChatGPT 3× po sobě 5 min)
const FIRST_OUTPUT_MS = 45000; // stejně jako limit OmniRoute na první odpověď
const RESERVE = 4; // náhradníků za vypadlé
const COOL_LIMIT_MS = 90000; // 429 / vyčerpaný limit
// „Provider returned error“ = zdroj je na chvíli plný, ne vyčerpaný limit. particle-1 u Kila tak 25. 12. odmítl 18 z 26
// dotazů, vždy do půl sekundy, a mezi nimi sám dokončil celou úlohu. Pauza proto neroste na hodiny, nejvýš na 10 minut.
const BUSY_RE = /provider returned error|rate.?limited upstream|temporarily (?:rate|unavailable|overloaded)/i;
const COOL_BUSY_MAX_MS = 10 * 60000;
// Gemini zdarma: „You exceeded your current quota“ je nejčastěji limit 250 000 tokenů za minutu, který se sám uvolní.
// Opravdový denní limit pozná až opakované odmítnutí a pauza pak roste jako jinde. 503 „high demand“ trvá pár vteřin.
const COOL_MINUTE_MS = 45000; const MINUTE_RE = /exceeded your current quota/i;
const COOL_DEMAND_MS = 20000; const DEMAND_RE = /^HTTP 503\b.*(?:high demand|try again later|temporarily)/is;
const COOL_ERROR_MS = 60000; // 5xx, chyba streamu
const COOL_HANG_MS = 180000; // nezačal odpovídat do FIRST_OUTPUT_MS
const COOL_TOO_LARGE_MS = 10 * 60000; // 413 – kontext relace pro model moc velký (jen roste; Groq gpt-oss 20. 11. pokaždé)
// Model u poskytovatele už není (OmniRoute: „not available in the active live catalog“, 404, model_not_found). Dřív 60 s
// jako běžná chyba → zpátky v čele: 30. 11.–5. 12. u uživatele nvidia/nemotron-3-ultra a gemini/gemini-3.6-flash
// 76× každý na místě 1 a 2 závodu (2 starty navíc každý krok), přitom nemotron přes kilo/openrouter vyhrál 190×.
const COOL_GONE_MS = 6 * 3600000;
const GONE_RE = /not available in the active live catalog|model[_ ]not[_ ]found|no such model|unknown model|function\b.{0,120}\bnot found|model\b.{0,80}\b(does not exist|not found|has been (deprecated|decommissioned|removed|retired))/i;
const isGone = (why) => /^HTTP 404\b/.test(String(why || '')) || (/^HTTP 400\b/.test(String(why || '')) && GONE_RE.test(String(why || '')));
// 402 = účet poskytovatele bez kreditů (HuggingFace „Purchase pre-paid credits“): kredit se sám neobnoví, na rozdíl
// od denních limitů (429). Stejné okno jako CREDIT_WINDOW_MS v omniroute.js (3 dny). Log uživatele 5. 12.: 4 HF modely
// daly 402 v jednom kole; před IT 92 to padalo do generických 60 s → závod každou minutu zkoušel mrtvý model znovu.
const COOL_CREDIT_MS = 72 * 3600000;
// Pozor: „Add 10 credits to unlock“ (OpenRouter free-models-per-day, 429) nesmí odpovídat – to je denní limit, ne kredity.
const CREDIT_RE = /pre-?paid credit|credit balance|out of credits?|insufficient credit/i;
// OpenRouter „free-models-per-day“: 429 na celý účet (50 free requestů/den, reset 00:00 UTC), ne na konkrétní model.
// Log uživatele 5. 12.: 34× takový 429 – particle-1 / ernie-5.5 / nemotron-3-ultra každý 10×: pauza
// 90 s na jednom :free modelu jen přesune závod na další :free model, který spadne na stejný účetní limit.
const FREE_QUOTA_RE = /free-models-per-day/i;
/** Další 00:00 UTC – reset denní free kvóty OpenRouter (x-ratelimit-reset v 429 odpovídá přesně tomuhle). */
function nextUtcMidnight(now = Date.now()) {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0);
}
// Třída modelů pauzovaná při účtovém 429 jako celek (coolClass v createRaceProxy, exportuje se pro monitor –
// single source of truth, kdo do třídy openrouter :free patří).
const SIGNUP_WALL_RE = /sign up for free to continue/i;
const ZEN_ONLY_RE = /free models work in opencode/i;
const NO_TOOLS_RE = /needs?\s+tool\s+calling|none of the configured providers.{0,60}support tools|does not support (?:tools|tool[ _-]?call|function[ _-]?call)|tool[ _-]?call(?:ing)? is not supported/i;
const NO_TOOLS_CLASS_RE = /none of your available models support tools/i;
const NO_TOOLS_CLASS_TTL_MS = 30 * 60000;
const hasTools = (b) => !!(b && Array.isArray(b.tools) && b.tools.length && b.tool_choice !== 'none');
// Token-degeneration doomloop (např. „grep. Execute. GO. bash “ opakované 12 min):
// přesná sekvence 6–80 znaků opakovaná ≥ 6× za sebou (celkem ≥ 96 znaků), bez čistě interpunkce/mezer/oddělovačů tabulek.
const DOOM_LOOP_RE = /(.{6,80}?)\1{5,}$/;
const COOL_DOOMLOOP_MS = 10 * 60000;
function isDoomLoop(text) {
  if (!text || text.length < 96) return false;
  const tail = text.slice(-600);
  const m = DOOM_LOOP_RE.exec(tail);
  if (!m || m[0].length < 96) return false;
  const unit = m[1];
  const meaningfulChars = unit.replace(/[\s\-_=|*#.:`~+,;:/\\()[\]{}]+/g, '');
  return meaningfulChars.length >= 4 && /[\p{L}\p{N}]/u.test(meaningfulChars);
}
// Dlouhý blok dokola: codestral 25. 12. 2026 psal do chatu tytéž ukázky kódu (blok přes tisíc znaků) 160 s, až do stropu výstupu.
// Přesně stejný blok za sebou: v textu aspoň 3× a 4 000 znaků, v obsahu volání nástroje 6× a 12 000 (tabulky a mřížky se opakují i právem).
const BLOCK_TEXT = [3, 4000]; const BLOCK_ARGS = [6, 12000]; const BLOCK_KEEP = 48000; const BLOCK_EVERY = 1000;
/** Délka bloku, který konec textu opakuje aspoň `times`× za sebou v délce aspoň `min` znaků; jinak 0. */
function repeatedBlock(text, [times, min]) {
  const n = text.length; if (n < min) return 0;
  const end = text.slice(-80); let at = n - 80;
  for (let i = 0; i < 8; i++) { // nejbližší dřívější výskyty konce textu = možné délky bloku
    at = at > 0 ? text.lastIndexOf(end, at - 1) : -1; if (at < 0) return 0;
    const p = n - 80 - at, k = Math.max(times, Math.ceil(min / p)); if (p * k > n) return 0;
    const block = text.slice(n - p); let same = 1; while (same < k && text.slice(n - p * (same + 1), n - p * same) === block) same++;
    if (same >= k) return p;
  }
  return 0;
}
const COOL_SIGNUP_MS = 2 * 3600000;
const COOL_ZEN_OMNI_MS = 6 * 3600000;
const CLASS_OR_FREE = 'openrouter:free';
const CLASS_KILO_FREE = 'kilo:free';
const CLASS_ZEN_OMNI = 'opencode-zen:omni';
const classOf = (m) => {
  const s = String(m || '');
  if (/^(?:z-)?openrouter\/.*:free$/i.test(s)) return CLASS_OR_FREE;
  if (/^(?:z-)?kilo\//i.test(s)) return CLASS_KILO_FREE;
  if (/^opencode(?:-zen)?\//i.test(s)) return CLASS_ZEN_OMNI;
  return null;
};
// 429 „model_cooldown“ od OmniRoute nese reset_seconds (kolik model ještě drží v pauze). Krátká pauza = jen tak dlouho,
// dlouhá = nejvýš COOL_OMNI_MAX_MS: dlouhodobě model z kandidátů vyřadí OmniRoute.syncCooldowns (i s opakovaným
// pokusem po 30 min), paměť závodu jen do první synchronizace.
const COOL_OMNI_MIN_MS = 15000;
const COOL_OMNI_MAX_MS = 10 * 60000;

// Proč vypadl + jak dlouhá pauza, na jednom místě (jeden zdroj pravdy): do monitoru putuje krátký český text
// důvodu (jako u důvodů pauz v OmniRoute.syncCooldowns). IT 89.
const NOTICE = require('./notice');
const COOL_NOTICE_MS = 60 * 60000, COOL_TOPUP_MS = 24 * 3600000;
const coolSpec = (why, resetMs, model = '') => {
  const w = String(why || '');
  if (resetMs) return { ms: Math.min(COOL_OMNI_MAX_MS, Math.max(COOL_OMNI_MIN_MS, resetMs)), why: 'pauza OmniRoute (reset_seconds)' };
  // Web AI (použití 3, kolo 8): stav služby z enginu (src/webai/engine.js) → pauza. login-required/captcha = je
  // potřeba člověk (přihlášení v panelu, CAPTCHA) → 30 min (služba se nepozastavuje navždy, neobchází se ji);
  // limit = „zkus to zítra" → do 00:00 UTC (denní limit služby = pauza do obnovení, ne obcházení). blocked-secret
  // není vina služby (prompt obsahoval tajemství) → onFail v závodě pro ni pauzu nastavovat nebude.
  // Před ostatními pravidly: za stavem je připojený text služby („rate limit“, „quota“…), ten nesmí rozhodnout.
  if (/^webai (login-required|captcha)/.test(w)) return { ms: 30 * 60000, why: 'web AI potřebuje člověka (přihlášení/CAPTCHA)' };
  if (/^webai limit/.test(w)) return { ms: Math.max(60000, nextUtcMidnight() - Date.now()), why: 'limit služby web AI (do resetu)' };
  if (/^oznámení služby/.test(w) && NOTICE.needsTopUp(w)) return { ms: COOL_TOPUP_MS, why: 'limit: služba chce nejdřív dobít účet' };
  if (/^oznámení služby/.test(w)) return { ms: COOL_NOTICE_MS, why: 'limit: služba místo odpovědi chtěla dobít nebo přihlásit' };
  if (isGone(w)) return { ms: COOL_GONE_MS, why: 'model zmizel z katalogu' };
  // 402 / došlé kredity → 3 dny ven z závodu (kredit se sám neobnoví; stejné okno jako CREDIT_WINDOW_MS v omniroute.js,
  // který podle toho věcně vyřazuje poskytovatele z combo). Dřív generických 60 s. IT 92.
  if (/^HTTP 402\b/.test(w) || CREDIT_RE.test(w)) return { ms: COOL_CREDIT_MS, why: 'došly kredity poskytovatele' };
  if (PROMPT_TOO_BIG_RE.test(w)) return { ms: COOL_TOO_LARGE_MS, why: 'kontext relace pro model moc velký' };
  // 529 = přetížený poskytovatel (zai 1305, Anthropic overloaded) → třída limitu jako 429 (IT 83; dřív 60s generika)
  if (ZEN_ONLY_RE.test(w)) return { ms: COOL_ZEN_OMNI_MS, why: 'Zen free funguje jen přímo v OpenCode' };
  if (SIGNUP_WALL_RE.test(w)) return { ms: COOL_SIGNUP_MS, why: 'limit anonymního účtu (vyžaduje přihlášení)' };
  if (NO_TOOLS_RE.test(w)) return { ms: COOL_ERROR_MS, why: 'model nepodporuje nástroje' };
  if (/^gemini\//i.test(model) && /^HTTP 429/.test(w) && MINUTE_RE.test(w)) return { ms: COOL_MINUTE_MS, why: 'limit za minutu' };
  if (DEMAND_RE.test(w)) return { ms: COOL_DEMAND_MS, why: 'chvilkový nápor' };
  if (/^HTTP 429|^HTTP 529|rate.?limit|limit exceeded|daily limit|cooling down|cooldown|quota/i.test(w)) return { ms: COOL_LIMIT_MS, why: 'limit poskytovatele' };
  if (/^bez odpovědi/.test(w)) return { ms: COOL_HANG_MS, why: 'nezačal odpovídat' };
  if (/^uvažování přes limit/.test(w)) return { ms: COOL_HANG_MS, why: 'uvažování přes limit' };
  // TASK C12: model odpověděl, ale volání nástroje napsal jako text (krok by zahodil OpenCode) → krátká pauza
  // jako u chyby; DEADMEM čítač selhání se aplikuje (trvalé chování modelu ven na hodiny, výhra ho vynuluje)
  if (/jako text/.test(w)) return { ms: COOL_ERROR_MS, why: 'volání nástroje jako text' };
  // TASK C16 (IT 22): stream skončil, ale obsah ani volání nástroje nikdy nepřišla – jen uvažování → pauza
  // jako u chyby; DEADMEM čítač selhání se aplikuje (trvalé chování modelu ven na hodiny, výhra ho vynuluje)
  if (/jen uvažování/.test(w)) return { ms: COOL_ERROR_MS, why: 'odpověď jen z uvažování' };
  return { ms: COOL_ERROR_MS, why: 'chyba' };
};

// Paměť po sobě jdoucích selhání: mrtvý model (0 odpovědí z desítek pokusů) se jinak vrací každých 60–180 s donekonečna
// (TASK 10. 12.: 36× selhali všichni závodníci = 31 % času modelů, openrouter/nvidia/nemotron-3-ultra:free 0/58).
// Každé další selhání za sebou pauzu zdvojnásobí, strop ESCALATE_CAP_MS = hodiny až dny; další zkouška přijde sama,
// jak okno vyprší (zkouška mimo krok uživatele dělá probeHeads v OmniRoute). Dlouhá okna (zmizel 6 h, kredity 72 h,
// pauza OmniRoute s reset_seconds) se nenasobují – sama jsou hodiny/dny. Účetový limit free-models-per-day se do
// čítače nepočítá (resetuje se každých 24 h, není to vina modelu). Čítač přežije restart přes o.memoFile;
// výhra ho vynuluje. ZDARMA_RACE_DEADMEM=0 vypne (A/B).
const ESCALATE_CAP_MS = 48 * 3600000;
const ESCALATE_BAND_MS = COOL_TOO_LARGE_MS; // prodlužují se jen okna do 10 min (60 s, 90 s, 180 s, 413)
const DEADMEM = process.env.ZDARMA_RACE_DEADMEM !== '0';
const escalatedMs = (base, n) => Math.min(ESCALATE_CAP_MS, base * 2 ** Math.min(n - 1, 20));

// Věrnost vítězi: model, který vyhrál předchozí krok TÉŽE konverzace, jde v dalším kroku na první místo (dostane
// přednost GRACE). Závod dál chrání dostupnost, ale konverzaci vede jeden model. 22. 11. (bench-czek bugfix): závod
// střídal ERNIE a Nemotron (14 + 9 vítězství) → 23 kroků a 75 s, ERNIE samotná 7 kroků a 25 s – modely si navzájem
// předělávaly práci. ZDARMA_RACE_STICKY=0 věrnost vypne (A/B).
// Odstupňovaný závod (hedging): krok jde nejdřív JEN vedoucímu modelu (vítěz minulého kroku / první v pořadí);
// další závodníci startují, až když vedoucí do HEDGE ms nezačne odpovídat, nebo hned, když vypadne. Dřív šel každý
// krok na 2 modely najednou a poražený jen pálil free limit: ve třídě na jedné IP (Kilo 200 dotazů/h) to znamenalo
// 2× rychlejší vyčerpání. HEDGE = 1,5× typický čas do první odpovědi vedoucího (p75 z posledních výher), 2–6 s;
// bez historie 3 s. ZDARMA_RACE_HEDGE_MS=0 = starý souběžný závod (A/B), číslo = pevný odstup.
// IT 16 (TASK A5): vedoucí bez historie (< 3 měření TTFT = první krok nové relace / nový model v čele) už nemá
// odstup – startuje se PARALELNě (hedge 0). Odstup má smysl jen když je vedoucí rychlý (pali kvótu jen 1 dotaz);
// bez historie to nevíme a první krok relace je nejpomalejší (TASK: 10 % kroků čeká přes 30 s = 61 % času modelů).
// ZDARMA_RACE_COLDPAR=0 = staré chování (studený vedoucí 3 s sám).
// Vzácné denní limity (OpenRouter a OrcaRouter 50 dotazů denně, Gemini desítky): i zrušený poražený se do nich počítá.
// Změřeno na logu 20.–23. 12. (248 kroků): 3 závodníci už po 1,5 s, ale v 79 % kroků vyhrál první; na OpenRouteru
// 149 zrušených dotazů proti 62 výhrám. Proto další závodníci od těchto poskytovatelů čekají 1,5× typický čas vedoucího
// (nejmíň do první eskalace) a jdou po jednom; ostatní startují dál po 1,5 s. Přehrání logu: 1,52 → 0,79 vzácného
// dotazu na krok, čekání v průměru +1 s. ZDARMA_RACE_SCARCE=0 vypne.
const SCARCE_RE = /^(openrouter\/.*(:free|\/free)$|openrouter\/~|orcarouter\/|gemini\/)/i;
const isScarce = (m) => process.env.ZDARMA_RACE_SCARCE !== '0' && SCARCE_RE.test(String(m));
// Výjimka: Gemini Flash-Lite má denní limit v řádu stovek (19. 12. 2026: 287 úspěšných volání za den), ne desítek.
// Jako vzácný čekal do 4.–6. s, a protože druhé místo mezitím držel mlčící model, čekalo se celou dobu na vedoucího.
// Nad LITE_PER_DAY startů za den je zase vzácný (zbytek limitu zůstane na obrázky a zálohu).
const LITE_RE = /^gemini\/.*flash-lite/i;
const LITE_PER_DAY = 300;
// Kdo se v závodě opravdu ozývá. Mlčení se dřív počítalo jen modelům výš než vítěz; druhý a třetí závodník, který nikdy
// nezačal, zabíral místo pořád (nvidia/z-ai/glm-5.3-flash 75 startů a 0 odpovědí, zai/glm-4.7-flash 55 a 2; 21.–25. 12.
// 2026). Z posledních HEARD_MAX startů: čekání na jednu odpověď = (8 s + součet čekání) / (1 + počet odpovědí). Nad
// MUTE_S jde model na MUTE_MS až za náhradníky (podruhé dvakrát déle, nejvýš MUTE_MAX_MS); ozve-li se, začíná znovu.
// ZDARMA_RACE_MUTE=0 vypne.
const HEARD_MAX = 20;
const MUTE_MIN = 3; // poprvé až po 3 startech: dva pomalé kroky po startu appky (OmniRoute se teprve rozjíždí) nic nedokazují
const HEARD_FRESH_MS = 2 * 3600 * 1000; // rychlost poskytovatele se během dne mění, starší měření pořadí neurčuje
const MUTE_S = 30;
const MUTE_MS = 30 * 60000;
const MUTE_MAX_MS = 6 * 3600000;
// Model, od kterého chodí úvahy, pracuje: Gemini pošle volání nástroje až celé najednou, takže než dopíše velký soubor nebo
// jich několik, je 10–30 s vidět jen přemýšlení. Závod to bral jako mlčení: dal krok slabšímu, 17 000 napsaných tokenů
// zahodil a po třech takových krocích vedoucího na 10 min odsunul (25. 12. 2026). Na ověřený model výš v pořadí se proto
// čeká, dokud se ozývá: mezi dvěma známkami nejvýš WORK_GAP_MS (změřeno do 5 s, 20kB soubor ~10 s), celkem WORK_MAX_MS.
// Další modely se přitom spustí až po WORK_BACKUP_MS jako záloha. ZDARMA_RACE_WORKING=0 vypne.
const WORK_GAP_MS = 12000;
const WORK_MAX_MS = 60000;
// Hotovou odpověď má jen neověřený model: na pracujícího ověřeného se čeká déle. Bez Gemini (25. 12. 2026) po 80 s vyhrál
// codestral, tři moduly rozbil (9 z 15 testů) a napsal, že všechno prošlo; Nemotron Super VL přitom psal dál.
const WORK_WEAK_MS = 150000;
const WORK_BACKUP_MS = 20000;
const HEDGE_DEFAULT_MS = 3000;
const HEDGE_MIN_MS = 2000;
const HEDGE_MAX_MS = 6000;
// Eskalace: nikdo ze spuštěných ani po ESCALATE_MS nic neposlal → přidá se další model z náhradníků (nejvýš
// ESCALATE_MAX navíc). Dřív náhradník nastoupil jen po selhání, takže dva modely ve frontě poskytovatele znamenaly
// 45 s čekání, pak combo dalších 150–200 s (log uživatele 9.–10. 12.: 9 % kroků nad 30 s = 61 % času modelů,
// 36 pádů na combo = 31 % času). Dotazy navíc jen u pomalých kroků. ZDARMA_RACE_ESCALATE_MS=0 vypne (A/B).
// IT 18: 7000 → 4000. Živý závod 11. 12. (2 běhy × 12 kroků bez klíčů): všechny pomalé kroky (9,8–20,8 s) čekaly
// plný tahu eskalace (7 s), než první náhradník vůbec nastoupil; u dvou tahů (14 s) vítězný náhradník odpovídal
// ještě za svých 3–7 s. Zkrácení tahu na 4 s start náhradníka posune dřív o 3 s (druhý tah o 6 s). Rychlí
// vítězové obou běhů odpovídali pod 3,8 s → na rychlých krocích se neodešle žádný dotaz navíc.
const ESCALATE_MS = 4000;
const ESCALATE_MAX = 3; const SPARE_MAX = 3; const SPARE_MS = 3 * 60000; const SPARE_AGAIN_MS = 8000; // odložené modely, když zbyl jen mlčící: nejvýš 3, s pauzou do 3 min, téhož znovu po 8 s
// Druhá vlna závodu (TASK 10. 12., A2): když všech n + náhradníků selže, combo zkouší modely po jednom – u
// uživatele medián 98 s na takový krok (až 45 s na model; 36 pádů na combo = 31 % času modelů). Místo toho se
// najednou nechá závodit WAVE2_N modelů hlouběji v tierlistu (jiní poskytovatelé, které první vlna nebrala) a
// combo zůstane úplně poslední záchrana. ZDARMA_RACE_WAVE2=0 vypne (A/B v test/race-wave2.js).
// IT 10: 3 → 6. Ocas naměřený na 36 pádech (zavod-steps.json): combo p50 42,8 s, p90 161,2 s – sekvenční
// zkoušení modelů po jednom je celý ocas. Vlna beží najednou, takže nejhorší doba je stejná jako se 3 modely
// (každý visí jen FIRST, paralelně), jen šance na záchranu je větší; dotazy navíc jen u kroků, které stejně
// selhaly. Strop 6 = hloubka, kterou raceCandidates umí dodat (1 model na poskytovatele + deepRes extra).
const WAVE2_N_DEFAULT = 6;
const STICKY_MS = 30 * 60000; // konverzace bez kroku déle → zapomenout
const STICKY_MAX = 300;
const AVOID_MS = 60 * 60000; // zaseknutý vítěz konverzace jde na tak dlouho na konec pořadí
// Záchranář hned: vyhrál-li model spuštěný až eskalací, zatímco ostatní mlčeli, další krok téže konverzace ho
// spustí už s ostatními čekajícími (po HEDGE), ne až po ESCALATE (skutečný běh: kroky 9–11 s místo 4–5 s).
// Pořadí a přednost silnějších se nemění. Platí STICKY_MS / STICKY_MAX. ZDARMA_RACE_RESCUE=0 vypne.
// Model s malým denním limitem (isScarce) počká RESCUE_SCARCE_MS, ať se nečerpá v krocích, které vedoucí stihne sám.
// Zapomene se až po RESCUE_KEEP krocích, které vedoucí zvládl bez něj: přetížený model odpoví jednou včas a pak zase mlčí
// (běh 25. 12. 2026: 5 kroků po sobě se střídavě čekalo 6 s, protože jediný dobrý krok paměť smazal).
const RESCUE_SCARCE_MS = 3000;
const RESCUE_KEEP = 3;
/** Model se točí na místě: poslední 2 kroky vrátily stejný výsledek nástroje a ten je chyba/blok, nebo i volání bylo
 *  stejné (název + argumenty). Samotné stejné „ok“ z různých volání (design batch) je postup, ne zaseknutí. */
const TOOL_ERR_RE = /\b(fail(ed|s)?|error|invalid|not valid|required|blocked|not found|cannot|unknown)\b/i;
function repeatedToolResult(messages) {
  const msgs = Array.isArray(messages) ? messages : [];
  const txt = (m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content || '')).trim();
  const steps = []; // [{ result, call }] od konce
  let cur = null;
  for (let i = msgs.length - 1; i >= 0 && steps.length < 2; i--) {
    const m = msgs[i];
    if (!m) continue;
    if (m.role === 'tool') { if (!cur) cur = { result: txt(m) }; }
    else if (m.role === 'assistant') {
      if (cur) { cur.call = JSON.stringify((m.tool_calls || []).map((c) => [c.function?.name, c.function?.arguments])); steps.push(cur); cur = null; }
    } else if (m.role === 'user') break; // nová zpráva uživatele → nový začátek
  }
  if (steps.length < 2 || !steps[0].result || steps[0].result !== steps[1].result) return false;
  return steps[0].call === steps[1].call || TOOL_ERR_RE.test(steps[0].result.slice(0, 400));
}
/** Klíč konverzace: combo + první zadání uživatele (u OpenCode stejné ve všech krocích relace). */
function convKey(body) {
  const msgs = Array.isArray(body?.messages) ? body.messages : [];
  const first = msgs.find((m) => m && m.role === 'user');
  if (!first) return null;
  const c = typeof first.content === 'string' ? first.content : JSON.stringify(first.content || '');
  return require('crypto').createHash('sha1').update(String(body.model || '') + '\n' + c.slice(0, 20000)).digest('hex');
}

/**
 * Poslední uživatelský text kroku → prompt pro web AI (použití 3, závod textových kroků). Web chat dostane jen
 * poslední zadání (ne celou historii) – prompt je krátký a soukromé věci neodcházejí; obrázky se vynechají
 * (web chat je na text). Obsah string i OpenAI pole částí se spojí; žádný user → ''.
 */
function lastUserText(messages) {
  const msgs = Array.isArray(messages) ? messages : [];
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (!m || m.role !== 'user') continue;
    if (typeof m.content === 'string') return m.content;
    if (Array.isArray(m.content)) {
      const t = m.content.filter((p) => p && p.type === 'text' && typeof p.text === 'string').map((p) => p.text).join('\n');
      if (t.trim()) return t;
    }
  }
  return '';
}

/** reset_seconds z chyby OmniRoute model_cooldown (tělo 429 nebo chyba ve streamu) → ms, jinak null. */
function cooldownResetMs(err) {
  let e = err;
  if (typeof e === 'string') { try { e = JSON.parse(e); } catch { return null; } }
  e = e?.error || e;
  if (!e || e.code !== 'model_cooldown') return null;
  const s = Number(e.reset_seconds);
  return Number.isFinite(s) && s > 0 ? s * 1000 : null;
}
function retryAfterMs(value, now = Date.now()) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const seconds = Number(value);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - now;
  return Number.isFinite(ms) && ms > 0 ? Math.min(ms, 7 * 86400000) : null;
}

const LAG_AFTER = 3; // závodů za sebou, kdy výš postavený model mlčel a vyhrál slabší
const LAG_MS = 10 * 60000;
// Vítěz už posílá klientovi; když pak STALL_MS nepošle žádná data, spojení se ukončí chybou (OpenCode krok
// zopakuje) a model dostane pauzu. Bench 20. 11.: Mistral Large 4 začal za 2,5 s a pak 6,5 min nic → přerušení.
const STALL_MS = 90000;

/** Má delta v řádku SSE skutečný obsah (ne jen roli / prázdný text)? */
function meaningful(chunk) {
  const ch = chunk?.choices?.[0];
  if (!ch) return false;
  const d = ch.delta || ch.message || {};
  if (Array.isArray(d.tool_calls) && d.tool_calls.length) return true;
  for (const k of ['content', 'reasoning_content', 'reasoning']) if (typeof d[k] === 'string' && d[k].trim()) return true;
  return false;
}

// TASK C12: slabý model napíše volání nástroje jako text → OpenCode z toho nemá tool_calls a krok se zahodí
// (u uživatele 59 kroků bez textu i nástroje = 7 % času modelů; guard teprve PO kroku pošle výzvu – krok je pryč).
// Závod takovou odpověď nevezme jako vítěze: runner zůstává „čeká" (deltas se bufferují, klient jich nedostane),
// dokud stream nekončí → pak vypadl a závod pokračuje na další modely / náhradníka / druhou vlnu. Znát se musí
// už podle ZACÁTKU odpovědi (čekat na celý text by zdražilo TTFT každého kroku). Vzory z guardu TOOL_AS_TEXT
// (src/guard/index.mjs, ověřené na reálných chatech) + tvar JSON volání. Nezasahuje, když odpověď začíná
// proza textem; guard zůstává záchrana pro případy proza+volání. ZDARMA_RACE_TOOLTEXT=0 vypne (A/B test/race-tooltext.js).
const TOOLTEXT_JSON_NAME = /"(?:name|tool|tool_name)"\s*:/;
const TOOLTEXT_JSON_ARGS = /"(?:arguments|input|parameters)"\s*:/;
/** Začíná text odpovědi voláním nástroje napsaným jako text? (XML marker na start, nebo JSON tvar s name+arguments) */
function startsAsToolText(s) {
  const t = String(s || '').replace(/^\s+/, '').replace(/^(?:```[a-zA-Z]*\s*)+/, '');
  if (!t) return false;
  if (/^<\s*(?:tool_call|tool|function|invoke|arg_key|arg_value)[\s>]/i.test(t)) return true;
  if (/^<\|tool_call/.test(t)) return true;
  if (/^proxy_(?:read|edit|write|bash|glob|grep|task|webfetch|skill)\b/.test(t)) return true;
  if (/^"tool_calls"\s*:/.test(t)) return true;
  if (/^\{"/.test(t)) return TOOLTEXT_JSON_NAME.test(t) && TOOLTEXT_JSON_ARGS.test(t);
  return false;
}

/** Rozdělí buffer SSE na celé události (LF nebo CRLF), vrátí { events, rest }. */
function splitEvents(buf) {
  const events = [];
  const boundary = /\n\r?\n/g;
  let start = 0;
  while (boundary.exec(buf)) {
    events.push(buf.slice(start, boundary.lastIndex));
    start = boundary.lastIndex;
  }
  return { events, rest: buf.slice(start) };
}

const SSE_DONE = Object.freeze({ done: true });

function parseData(ev) {
  const lines = ev.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim());
  if (!lines.length) return null;
  const s = lines.join('\n');
  if (s === '[DONE]') return SSE_DONE;
  try { return JSON.parse(s); } catch { return null; }
}

/**
 * @param {object} o
 * @param {() => string|null} o.target URL OmniRoute (http://127.0.0.1:port)
 * @param {() => string|null} [o.warm] záložní proxy pro dotazy na modely, dokud OmniRoute nenaběhl (rychlý start)
 * @param {(model: string, total: number, racers: number) => string[]} o.candidates modely závodu pro combo: prvních
 *   racers závodí, další jsou náhradníci (prázdné = nezávodit)
 * @param {() => number} o.n počet závodníků (0/1 = vypnuto)
 * @param {(msg: string, data?: object) => void} [o.log]
 * @param {(dataUrls: string[], prompt: string) => Promise<{text: string, model: string}>} [o.vision] popis obrázků modelem s viděním (src/vision.js, nástroj look)
 * @param {{api: (question: string) => Promise<{text: string, model: string}>, web: object}} [o.brainstorm] nástroj brainstorm (src/brainstorm.js): api = nejsilnější model přes OmniRoute, web = relace přes schránku
 * @param {() => string} [o.imageDir] kam uložit obrázek, když pracovní složka není známá
 * @param {(rec: object) => void} [o.onCall] hotové volání celé (dotaz, odpověď, časy, závod) – úplný záznam, src/callLog.js
 */
/** Hlavičky klienta pro dotaz na OmniRoute: bez hop-by-hop a délky (tělo se posílá znovu, jinak dlouhé). */
function upHeaders(req, host, extra) {
  const h = { ...req.headers, host };
  delete h['x-czek-session'];
  for (const k of ['content-length', 'transfer-encoding', 'connection', 'keep-alive']) delete h[k];
  return { ...h, ...extra };
}

// Celé combo selhalo na limitech (všechny modely tieru „cooling down“, 429, 402): místo anglické hlášky OmniRoute
// česky, co se stalo a co dělat. 22. 11. po dni měření: OpenCode ukazoval „All credentials for model zdarma-max are
// cooling down“ – student neví, že stačí počkat nebo si přidat vlastní free klíče (limity bez klíče sdílí celá třída).
const QUOTA_RE = /cooling down|rate.?limit|quota|too many requests|credits?|insufficient|exhausted|sign up/i;
// Placený API klíč s vyčerpaným zůstatkem (NewAPI/OneAPI HTTP 403 „token quota is not enough, token remain quota: $0.65, need quota: $1.38“).
// Nesmí se hlásit jako „všechny free modely mají vyčerpaný limit“ a guard ho nesmí opakovat.
const PAID_BALANCE_RE = /token quota is not enough|token remain quota|need quota:|remain(?:ing)?\s+quota|insufficient.{0,24}(?:balance|funds)/i;
const PAID_AMT_RE = /remain(?:ing)?\s+quota\s*[:=]\s*[$＄]?\s*([0-9]+(?:\.[0-9]+)?)|need\s+quota\s*[:=]\s*[$＄]?\s*([0-9]+(?:\.[0-9]+)?)/gi;
function parsePaidAmounts(text) {
  let remain = null; let need = null;
  for (const m of String(text || '').matchAll(PAID_AMT_RE)) {
    if (m[1] != null) remain = m[1];
    if (m[2] != null) need = m[2];
  }
  return { remain, need };
}
// IT 83 (F23 zai): „temporarily overloaded“ (kód 1305, bývá jako 429 i 529) je dočasná přetíženost poskytovatele, ne
// limit účtu – navrhnout klíče by byla špatná rada a syrová anglická chyba nesrozumitelná. Probe stranu (omniroute.js)
// to IT 62 řešilo eskalací; závodní straně to chybělo: 529 padalo do 60s generika, 429 dostalo kvóto hlášku.
const OVERLOAD_RE = /overloaded|temporarily unavailable/i;
// IT 84 (F24 přes kilo): „temporarily rate-limited upstream“ (kilo gemma :free → OpenRouter → sdílený pool Google AI
// Studio, živý archiv results/kilo-gemma-probe-2026-12-09T05-31-54*) je dočasný limit sdíleného zdroje, ne limit účtu –
// model je zdravý a klíče nepomohou (kilo je bez klíče). Stejná signatura jako na probe straně (omniroute.js, IT 68);
// závodní straně chyběla – 429 padalo do kvóto hlášky s návrhem klíčů (tá samá díra co 1305 v IT 83).
const UPSTREAM_LIMIT_RE = /rate.?limited upstream|upstream_provider/i;
function friendlyNoQuota(status, raw, combo, keyed, t) {
  let msg = raw;
  try { const j = JSON.parse(raw); msg = j?.error?.message || j?.message || raw; } catch {}
  msg = String(msg || '').replace(/\s+/g, ' ').trim();
  // tier, pro který teď není ani jeden model (Unfiltered bez služby s necenzurovanými modely): OmniRoute combo nezná a radí předponu poskytovatele
  const empty = /Unable to determine provider for model '(zdarma-[\w-]+)'/.exec(msg);
  if (empty) return JSON.stringify({ error: { message: t(empty[1] === 'zdarma-unfiltered' ? 'race.emptyUnfiltered' : 'race.emptyTier', { combo: empty[1].replace('zdarma-', '') }), type: 'czek_empty_tier', code: status } });
  if ((status === 403 || status === 402) && PAID_BALANCE_RE.test(msg)) {
    const { remain, need } = parsePaidAmounts(msg);
    const amounts = remain != null || need != null
      ? t('race.paidBalanceAmounts', { remain: remain != null ? '$' + remain : '?', need: need != null ? '$' + need : '?' })
      : '';
    const text = t('race.paidBalance', { combo: combo || 'model', amounts, orig: msg.slice(0, 160) });
    return JSON.stringify({ error: { message: text, type: 'czek_paid_balance', code: status, remaining: remain != null ? Number(remain) : null, needed: need != null ? Number(need) : null, original: msg.slice(0, 300) } });
  }
  if ((status === 429 || status === 529) && OVERLOAD_RE.test(msg)) {
    const text = t('race.overloaded', { combo: combo || 'tier', orig: msg.slice(0, 160) });
    return JSON.stringify({ error: { message: text, type: 'czek_provider_overloaded', code: status, original: msg.slice(0, 300) } });
  }
  if ((status === 429 || status === 529) && (UPSTREAM_LIMIT_RE.test(msg) || UPSTREAM_LIMIT_RE.test(raw))) {
    let orig = msg; // kilovo/openrouterovské obaly mají detail v metadata.raw, ne v error.message
    try { const r0 = JSON.parse(raw)?.error?.metadata?.raw; if (r0 && UPSTREAM_LIMIT_RE.test(String(r0))) orig = String(r0); } catch {}
    const text = t('race.upstream', { combo: combo || 'tier', orig: String(orig).slice(0, 160) });
    return JSON.stringify({ error: { message: text, type: 'czek_provider_upstream', code: status, original: String(orig).slice(0, 300) } });
  }
  if (!(status === 402 || status === 429 || (status >= 500 && QUOTA_RE.test(msg)) || QUOTA_RE.test(msg))) return null;
  let wait = null;
  try { const s = Number(JSON.parse(raw)?.error?.reset_seconds); if (s > 0) wait = Math.ceil(s / 60); } catch {}
  const text = t(keyed > 0 ? 'race.noQuota' : 'race.noQuotaNoKeys', { combo: combo || 'tier', wait: wait ? t('race.noQuotaWait', { min: wait }) : '', orig: msg.slice(0, 160) });
  return JSON.stringify({ error: { message: text, type: 'czek_no_free_quota', code: status, original: msg.slice(0, 300) } });
}

function createRaceProxy(o) {
  const tr18 = o.t || ((k, v) => require('./i18n').t(k, v));
  const log = o.log || (() => {});
  const GRACE = o.graceMs ?? GRACE_MS; // testy zkracují
  const FIRST = o.firstOutputMs ?? FIRST_OUTPUT_MS;
  const MAX_REASONING = o.maxReasoningMs ?? FIRST * 2;
  const STALL = o.stallMs ?? STALL_MS;
  const ESCALATE = o.escalateMs ?? (process.env.ZDARMA_RACE_ESCALATE_MS !== undefined ? Number(process.env.ZDARMA_RACE_ESCALATE_MS) || 0 : ESCALATE_MS);
  // Druhá vlna po selhání všech závodníků (viz WAVE2_N_DEFAULT výše): kolik modelů hlouběji v tierlistu; 0 =
  // přesně staré chování (combo). Čte se při každém proxy, aby A/B v testu měnilo env mezi proxymi.
  const WAVE2_N = o.wave2N ?? (process.env.ZDARMA_RACE_WAVE2_N !== undefined ? Math.max(0, Number(process.env.ZDARMA_RACE_WAVE2_N) || 0) : WAVE2_N_DEFAULT);
  const WAVE2 = process.env.ZDARMA_RACE_WAVE2 !== '0' && WAVE2_N > 0;
  // A4 (IT 4): závodníky v čele pořádat podle naměřeného času do první odpovědi (medián ttftHist níže). Dřív:
  // v čele stál zai (p50 7,3 s), i když jsou modely s 2–5 s (TASK, měření 9.–10. 12.: kilo 2,4 s, glyph-cluster 5,4 s);
  // GRACE pak nechá pomalejší čelo vyhrát, když odpoví do 2,5 s dřív odpovědi rychlejšího. Bez měření zůstává pořadí
  // tieru (stabilní řazení). Paměť přes restarty v o.ttftFile (main.js). ZDARMA_RACE_TTFT=0 = přesně staré chování.
  const TTFTORD = process.env.ZDARMA_RACE_TTFT !== '0';
  const ONEBYONE = process.env.ZDARMA_RACE_ONEBYONE !== '0'; const STAGGER = o.staggerMs ?? 3000; const PACE_MS = o.paceMs ?? 8000;
  // IT 23: při zapnutém TTFTORD je čelo seřazené podle naměřené rychlosti, ne podle síly tieru – GRACE přednost
  // (vyčkat na výš postaveného závodníka) proto dává smysl jen u neměřených modelů (rozehřátí = pořadí tieru).
  // Měřený odpovědětel (≥3 TTFT) už v pořadí podle měření vyhrál on; čelo, které v tomhle kroku mlčí déle než
  // odpovědětel, je sázka proti mediánu – vyčkat na něj jen protahuje čekání uživatele (klient dostává až commit,
  // připravená odpověď zůstává v bufferu o GRACE ms déle; měření 11. 12. v test/race-gracewarm.js: 825 ms místo
  // 200 ms při zkrácené GRACE 600 ms, v produkci až +2,5 s na dotčený krok). ZDARMA_RACE_GRACEWARM=0 = přesně
  // staré chování (GRACE pro každého).
  const GRACEWARM = process.env.ZDARMA_RACE_GRACEWARM !== '0';
  // TASK C12 (viz startsAsToolText výše): odpověď, která začíná voláním nástroje napsaným jako text, se
  // nevezme jako vítěz. Čte se při každém proxy, aby A/B v testu měnilo env mezi proxymi (jako WAVE2).
  const TOOLTEXT = process.env.ZDARMA_RACE_TOOLTEXT !== '0';
  // TASK C16 (IT 22): delta jen z uvažování (reasoning_content/reasoning) se nebere jako odpověď – starý kód
  // vyhrál na prvním delta uvažování a OpenCode z toho mělo krok bez textu i nástroje (u uživatele 59 takových
  // kroků = 7 % času modelů; IT 21: kilo lightning na krátký dotaz „jen reasoning/0 obsahu"). Runner zůstává
  // živý (FIRST timer se resetuje uvažováním), deltas se bufferují; obsah/volání nástroje commitne jako dřív
  // (uvažování se klientovi pošle před ním); stream končící bez obsahu → vypadl (pauza + DEADMEM), závod pokračuje.
  // Čte se při každém proxy, aby A/B v testu měnilo env mezi proxymi. ZDARMA_RACE_NOREASON=0 = přesně staré chování.
  const NOREASON = process.env.ZDARMA_RACE_NOREASON !== '0';
  // model → délka nejmenšího dotazu, který odmítl jako moc velký (413): delší už mu neposílat (Groq 8–30 tis. tokenů,
  // kroky agenta mají 40–80 tis.; dřív zpátky do závodu po každých 10 minutách)
  const tooBig = new Map();
  // modely, které u poskytovatele odmítly dotaz s nástroji (422 „needs tool calling…“) → přeskočit jen u dotazů s nástroji (TTL 24 h)
  const noTools = new Map();
  // poskytovatel, u kterého ŽÁDNÝ dostupný model neumí nástroje (např. FreeLLMAPI bez tool-calling klíče) → TTL 30 min
  const noToolsClass = new Map();
  const NO_TOOLS_TTL_MS = 24 * 3600000;
  const provKey = (m) => String(m || '').split('/')[0].replace(/^z-/, '').toLowerCase();
  const isNoTools = (m) => {
    const now = Date.now();
    const until = noTools.get(m);
    if (until) {
      if (until <= now) noTools.delete(m);
      else return true;
    }
    const pk = provKey(m);
    const cUntil = noToolsClass.get(pk);
    if (cUntil) {
      if (cUntil <= now) noToolsClass.delete(pk);
      else return true;
    }
    return false;
  };
  const stats = { races: 0, won: {}, fallbacks: 0, wave2: 0, stalls: 0, doomLoops: 0, lastMs: [], last: null, sticky: 0, calls: 0, hedged: 0, textTool: 0, reasoningOnly: 0, swaps: 0 };
  const HEDGE_ENV = process.env.ZDARMA_RACE_HEDGE_MS;
  const ttftHist = new Map(); // model → posledních 10 časů do první odpovědi (ms) z odpovědí (vítězů i poražených, A4)
  const ttftMedian = (m) => {
    const h = ttftHist.get(m);
    if (!h || h.length < 3) return Infinity; // rozehřátí: pod 3 měření pořadí tieru (stejná pravidla jako hedgeFor)
    const s = [...h].sort((a, b) => a - b);
    return s[Math.floor((s.length - 1) / 2)];
  };
  // Kdo úkol nejspíš dokončí dřív: kolik kroků na úkoly potřebuje (evidence.effort, změřeno po jednom modelu na
  // stejném zadání) × jak dlouho mu teď trvá krok. Neměřený model (null) zůstane na svém místě. ZDARMA_RACE_EFFORT=0 vypne.
  const failedAgent = o.failedAgent || ((m) => !!require('./providers').PROVEN.failed?.(m)); // na skutečných úlohách vždycky selhal → v Max a Code jen záchrana
  const effortOf = process.env.ZDARMA_RACE_EFFORT === '0' ? () => null : o.effort || ((m) => require('./providers').PROVEN.effort(m));
  // Čekání na první slovo z posledních startů včetně zrušených: kdo se do zrušení neozval, čekal by aspoň tak dlouho.
  // Medián jen z odpovědí tohle neviděl: qwen4 u NVIDIE 25. 12. dopoledne vedl kroky dál, i když z 18 startů odpověděl 3×.
  const waitOf = (m) => { const h = heard.get(m), r = h && Date.now() - (h.at || 0) < HEARD_FRESH_MS ? h.r : []; return (3000 + r.reduce((a, [ms]) => a + ms, 0)) / (1 + r.reduce((a, [, ok]) => a + ok, 0)); };
  const provenAgent = o.provenAgent || ((m) => require('./providers').PROVEN.test(m)); // zvládl skutečné úlohy agenta (src/model-evidence.json)
  const KEEP_RATIO = 2.5; // vedoucí konverzace končí, až když by ho jiný dokončil víc než 2,5× dřív
  const taskCost = (m) => { const e = effortOf(m); return e == null ? null : e * (waitOf(m) + 2000); };
  const heard = new Map(); // model → { r: [[čekal ms, 1 = ozval se], …], until, k = kolikrát po sobě odložen }
  const WORKING = process.env.ZDARMA_RACE_WORKING !== '0', WORK_GAP = o.workGapMs ?? WORK_GAP_MS, WORK_MAX = o.workMaxMs ?? WORK_MAX_MS, WORK_WEAK = o.workWeakMs ?? WORK_WEAK_MS, WORK_BACKUP = o.workBackupMs ?? WORK_BACKUP_MS;
  const MUTE = process.env.ZDARMA_RACE_MUTE !== '0';
  const muted = (m) => MUTE && (heard.get(m)?.until || 0) > Date.now();
  const MU = { s: MUTE_S, ms: MUTE_MS, prior: 8, ...o.mute };
  // Volání, které přišlo celé najednou (Gemini): psaní není čekání (~1 500 znaků/s), jinak by psaní velkých souborů vypadalo jako pomalost.
  const waitMs = (r) => { const ms = r.tFirst - r.tStart; return Math.max(ms / 5, ms - (r.whole > 500 ? r.whole / 1.5 : 0)); };
  const perAnswer = (h) => (MU.prior + h.r.reduce((a, [ms]) => a + ms, 0) / 1000) / (1 + h.r.reduce((a, [, ok]) => a + ok, 0));
  const hear = (m, ms, ok) => {
    if (!MUTE || !(ms >= 0) || String(m).startsWith('webai/')) return;
    const h = heard.get(m) || { r: [], until: 0, k: 0 };
    h.r.push([Math.round(ms), ok ? 1 : 0]); if (h.r.length > HEARD_MAX) h.r.shift();
    h.at = Date.now();
    if (ok) { h.until = 0; h.k = 0; } else if (h.until <= Date.now() && perAnswer(h) > MU.s && (h.k > 0 || h.r.length >= MUTE_MIN)) {
      const ms2 = Math.min(MUTE_MAX_MS, MU.ms * 2 ** h.k++); h.until = Date.now() + ms2;
      log(`závod: ${m} se neozývá (${h.r.length} startů, ${h.r.filter((x) => x[1]).length} odpovědí) → ${Math.round(ms2 / 60000)} min až za náhradníky`, { model: m });
      h.r = [[Math.max(0, MU.s - MU.prior - 2) * 1000, 0]]; // po návratu stačí pár vteřin mlčení a je zpátky mimo závod
    }
    heard.set(m, h); saveTtft();
  };
  let lite = { day: '', n: {} }; // starty Flash-Lite za den (Google počítá den podle Kalifornie)
  const liteDay = () => { const day = new Date(Date.now() - 8 * 3600000).toISOString().slice(0, 10); if (lite.day !== day) lite = { day, n: {} }; return lite.n; };
  // Kniha limitů (src/quota.js): kolik modelu zbývá. PACE_MS = tak dlouho se na vedoucího konverzace počká, než se mu uvolní
  // minutový limit (AIHubMix 5 dotazů/min); jiný model by celou konverzaci četl znovu.
  const leftOf = (m, need = 0) => { try { return o.quota?.left(m, need) || null; } catch { return null; } };
  const scarce = (m) => leftOf(m)?.tight || isScarce(m) && !(LITE_RE.test(String(m)) && (liteDay()[m] || 0) < (o.litePerDay ?? LITE_PER_DAY));
  // A4: TTFT paměť přes restarty (o.ttftFile z main.js) – jiný soubor než race-memo.json, aby šlo A/B zapnout
  // jen řazení bez paměti selhání a aby bench-race změřil jen tento efekt (paměť selhání zůstává čerstvá na krok).
  let ttftTimer = null; let ttftDirty = false;
  const writeTtft = () => {
    ttftDirty = false;
    if (!o.ttftFile || !TTFTORD) return;
    try {
      const ttft = {};
      for (const [m, h] of ttftHist) if (Array.isArray(h) && h.length) ttft[m] = h;
      fs.writeFileSync(o.ttftFile, JSON.stringify({ at: Date.now(), ttft, heard: Object.fromEntries(heard), lite }));
    } catch {}
  };
  const saveTtft = () => {
    if (!o.ttftFile || !TTFTORD) return;
    ttftDirty = true;
    clearTimeout(ttftTimer);
    ttftTimer = setTimeout(writeTtft, 500);
    ttftTimer.unref?.();
  };
  if (o.ttftFile && TTFTORD) {
    try {
      const j = JSON.parse(fs.readFileSync(o.ttftFile, 'utf8'));
      for (const [m, h] of Object.entries(j.ttft || {})) {
        if (!Array.isArray(h)) continue;
        const vals = h.map(Number).filter((x) => Number.isFinite(x) && x > 0).slice(-10);
        if (vals.length) ttftHist.set(m, vals);
      }
      for (const [m, h] of Object.entries(j.heard || {})) if (Array.isArray(h?.r)) heard.set(m, { r: h.r.filter((x) => Array.isArray(x) && x[0] >= 0).slice(-HEARD_MAX), until: Number(h.until) || 0, k: Number(h.k) || 0, at: Number(h.at) || 0 });
      if (j.lite?.day && j.lite.n) lite = j.lite;
    } catch {}
  }
  const hedgeFor = (model) => {
    if (o.hedgeMs != null) return o.hedgeMs;
    if (HEDGE_ENV != null && HEDGE_ENV !== '') return Number(HEDGE_ENV);
    const h = (ttftHist.get(model) || []).slice().sort((a, b) => a - b);
    // IT 16 (TASK A5): studený vedoucí (< 3 měření TTFT) → odstup 0 = souběžný start. Odstup se vyplatí jen,
    // když je vedoucí rychlý (ušetří kvótu); bez historie to nevíme a první krok relace je nejpomalejší.
    // ZDARMA_RACE_COLDPAR=0 = staré chování (studený vedoucí 3 s sám). Čte se při každém kroku → A/B v testu.
    if (h.length < 3) return process.env.ZDARMA_RACE_COLDPAR === '0' ? HEDGE_DEFAULT_MS : 0;
    return Math.max(HEDGE_MIN_MS, Math.min(HEDGE_MAX_MS, Math.round(h[Math.floor(h.length * 0.75)] * 1.5)));
  };
  // shrnutí historie složí czek-ai sama (localSummary.js); ZDARMA_SUMMARY=model = přes model jako dřív
  const LOCAL_SUMMARY = o.localSummary ?? process.env.ZDARMA_SUMMARY !== 'model';
  const strongOnly = (b) => process.env.ZDARMA_RACE_SMALL !== '0' && STRONG_TIERS.test(String(b?.model || '').replace(/^.*\//, ''));
  const GRACE_SMALL = o.graceSmallMs ?? GRACE_SMALL_MS;
  const GRACE_SKILL = o.graceSkillMs ?? GRACE_SKILL_MS;
  const STICKY = o.sticky ?? process.env.ZDARMA_RACE_STICKY !== '0';
  const sticky = new Map(); // klíč konverzace → { model, at }
  const avoid = new Map(); // klíč konverzace → { model, until }: zaseknutý vítěz jde na konec
  const RESCUE = process.env.ZDARMA_RACE_RESCUE !== '0';
  const rescue = new Map(); // klíč konverzace → { model, at }: záchranář z minulého kroku
  // Právě běžící dotazy na modely (monitor): id → { id, t, combo, kind, runners: [{ model, rank, state }], winner }
  const active = new Map();
  let seq = 0;
  const newTrace = (req, body, tools) => {
    const { messages, tools: tl, ...params } = body;
    const headers = { ...req.headers };
    for (const k of ['authorization', 'cookie', 'x-api-key', 'api-key']) delete headers[k];
    const tr = { id: Date.now().toString(36) + '-' + (++seq).toString(36), t: Date.now(), path: req.url, kind: tools ? 'agent' : 'bez nástrojů',
      combo: String(body.model || ''), params, headers, messages: Array.isArray(messages) ? messages : [], tools: Array.isArray(tl) ? tl : [] };
    active.set(tr.id, { id: tr.id, session: headers['x-czek-session'], t: tr.t, combo: tr.combo, kind: tr.kind, runners: [], winner: null });
    return tr;
  };
  const finishTrace = (tr, extra) => {
    if (!tr || tr.done) return;
    tr.done = true;
    Object.assign(tr, extra);
    tr.totalMs = Date.now() - tr.t;
    active.delete(tr.id);
    if (o.onCall) { try { const { done, ...rec } = tr; o.onCall(rec); } catch {} }
  };
  const setRunner = (tr, model, rank, state) => {
    const a = tr && active.get(tr.id);
    if (!a) return;
    const x = a.runners.find((y) => y.model === model);
    if (x) x.state = state; else a.runners.push({ model, rank, state, since: Date.now() });
  };

  /** Přeposlání na OmniRoute; u chat dotazu (trace) se odpověď zároveň skládá do úplného záznamu. */
  const forward = (req, res, body, tr = null, chat = false, backup = false, bare = false) => {
    // OmniRoute ještě startuje → dotaz na model obslouží záložní proxy. Katalog a ostatní adresy ne: plugin
    // OmniRoute by si z nich přepsal seznam modelů, takhle zůstane u toho z minula.
    const t = o.target() || (chat && o.warm ? o.warm() : null);
    if (!t) {
      res.writeHead(502, { 'content-type': 'application/json' }); res.end('{"error":{"message":"OmniRoute neběží"}}');
      finishTrace(tr, { error: 'OmniRoute neběží', upstream: { status: 502 } });
      return;
    }
    const plain = body;
    if (chat && body != null && !bare && t === o.target()) { try { const j = JSON.parse(body), messages = withCallNotes(carryReasoning(j.messages, j.model), j.model); if (messages !== j.messages) body = JSON.stringify({ ...j, messages }); } catch {} }
    const u = new URL(req.url, t);
    const headers = body != null ? upHeaders(req, u.host, { 'content-length': Buffer.byteLength(body), ...(chat || tr ? { 'accept-encoding': 'identity' } : {}) }) : { ...req.headers, host: u.host };
    const activeModel = tr?.fallback || tr?.combo;
    if (tr) setRunner(tr, activeModel, 0, 'čeká');
    const up = http.request(u, { method: req.method, headers }, (r) => {
      const live = tr && active.get(tr.id);
      if (live && r.statusCode < 300 && r.headers['x-omniroute-model']) live.winner = r.headers['x-omniroute-model'];
      // dotaz agenta, na který combo odpovědělo chybou limitu → srozumitelná hláška (status zůstává)
      if ((tr || chat) && r.statusCode >= 400 && !/event-stream/.test(String(r.headers['content-type'] || '')) && !/gzip|br|deflate/i.test(String(r.headers['content-encoding'] || ''))) {
        let raw = '';
        r.setEncoding('utf8');
        r.on('data', (c) => { if (raw.length < 65536) raw += c; });
        r.on('end', () => {
          if (res.destroyed || res.writableEnded) return;
          const combo = tr?.combo || (() => { try { return JSON.parse(body || '{}').model; } catch { return ''; } })();
          const route = o.resolveTier?.(combo) || combo;
          if (body !== plain && noteRefusal(JSON.parse(plain).model, r.statusCode, raw)) { log(`${combo} odmítl předchozí úvahy (HTTP ${r.statusCode}) → znovu bez nich`, { model: combo }); return forward(req, res, plain, tr, chat, backup, true); }
          if (!backup && chat && r.statusCode === 429 && /all targets were skipped|model_cooldown/i.test(raw)
            && o.isUnited?.(route) && o.hasCombo?.('zdarma-max')) {
            const next = 'zdarma-max';
            const data = JSON.stringify({ ...JSON.parse(body), model: next });
            if (tr) { tr.fallback = next; setRunner(tr, combo, 0, 'selhal'); }
            log(`závod: všechny trasy ${route} dočasně nedostupné → ${next}`, { combo, fallback: next, status: 429 });
            return forward(req, res, data, tr, chat, true);
          }
          const nice = friendlyNoQuota(r.statusCode, raw, combo, o.keyedCount ? o.keyedCount() : 1, tr18);
          const out = nice || raw;
          const wait = r.headers['retry-after'];
          try { res.writeHead(r.statusCode, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(out), ...(wait ? { 'retry-after': wait } : {}) }); res.end(out); } catch {}
          if (nice) log(/czek_paid_balance/.test(nice) ? 'závod: placený API účet nemá dostatečný zůstatek' : 'závod: combo bez volného limitu → hláška s průvodcem klíči', { combo, status: r.statusCode });
          finishTrace(tr, { error: 'HTTP ' + r.statusCode + ' ' + raw.slice(0, 300), upstream: { status: r.statusCode } });
        });
        r.on('error', (e) => finishTrace(tr, { error: 'přerušeno: ' + e.message, upstream: { status: r.statusCode } }));
        return;
      }
      res.writeHead(r.statusCode, r.headers);
      // komprimovanou odpověď (přes accept-encoding: identity by neměla přijít) jen poslat dál beze změny
      if (!tr || /gzip|br|deflate/i.test(String(r.headers['content-encoding'] || ''))) {
        r.pipe(res);
        if (tr) r.on('end', () => finishTrace(tr, { error: 'odpověď komprimovaná (' + r.headers['content-encoding'] + ') – nezaznamenána', upstream: { status: r.statusCode } }));
        return;
      }
      // odbočka: stream (SSE) se parsuje po událostech, jiná odpověď se složí na konci (max 5 MB)
      const sse = /event-stream/.test(String(r.headers['content-type'] || ''));
      const objs = []; let buf = ''; let raw = ''; let first = null;
      r.setEncoding('utf8');
      r.on('data', (c) => {
        try { res.write(c); } catch {}
        if (sse) {
          buf += c;
          const sp = splitEvents(buf); buf = sp.rest;
          for (const ev of sp.events) { const j = parseData(ev); if (j) {
            if (live && !live.winner && j.model && j.model !== activeModel) live.winner = j.model;
            objs.push(j); if (!first && !j.done && meaningful(j)) { first = Date.now(); setRunner(tr, activeModel, 0, 'odpovídá'); }
          } }
        } else if (raw.length < 5 * 1024 * 1024) raw += c;
      });
      r.on('end', () => {
        try { res.end(); } catch {}
        if (!sse) { try { objs.push(JSON.parse(raw)); } catch { if (raw) objs.push({ error: { message: raw.slice(0, 2000) } }); } }
        const resp = assemble(objs);
        finishTrace(tr, { response: resp, ttftMs: first ? first - tr.t : null,
          upstream: { status: r.statusCode, model: r.headers['x-omniroute-model'] || resp.model || null, provider: r.headers['x-omniroute-provider'] || null },
          ...(r.statusCode >= 400 ? { error: 'HTTP ' + r.statusCode + ' ' + String(resp.error?.message || raw).slice(0, 300) } : {}) });
      });
      r.on('error', (e) => finishTrace(tr, { error: 'přerušeno: ' + e.message, response: assemble(objs), upstream: { status: r.statusCode } }));
    });
    up.on('error', (e) => {
      try { res.writeHead(502, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: 'OmniRoute: ' + e.message } })); } catch {}
      finishTrace(tr, { error: 'OmniRoute: ' + e.message, upstream: { status: 502 } });
    });
    const cancel = () => { if (!res.writableEnded) { up.destroy(); finishTrace(tr, { error: 'zrušeno klientem (OpenCode)' }); } };
    res.once('close', cancel);
    up.once('close', () => res.removeListener('close', cancel));
    if (body != null) up.end(body); else req.pipe(up);
  };

  /** Jeden závodník: stream z OmniRoute s daným modelem. Volá cb.onOutput / cb.onFail. */
  const runner = (req, body, model, rank, cb) => {
    const t = o.target();
    const u = new URL(req.url, t);
    const effort = body.reasoning == null ? effortFor(model, body.reasoning_effort) : undefined;
    const data = Buffer.from(JSON.stringify({ ...body, model, ...(effort ? { reasoning_effort: effort } : {}), messages: withCallNotes(carryReasoning(cb.skill ? withLessons(body.messages, model, cb.skill) : body.messages, model), model) }));
    // identity: stream se tu čte jako text (gzip od OmniRoute by čtení rozbil) a klientovi jde nekomprimovaný
    const headers = upHeaders(req, u.host, { 'content-length': data.length, accept: 'text/event-stream', 'accept-encoding': 'identity' });
    let buf = ''; const events = []; let got = false; let ended = false; let resp = null;
    const r = { model, rank, events, res: null, abort: () => {}, started: false, failed: false, tStart: Date.now(), tFirst: null, tEnd: null, status: null, why: null, aborted: false, reasoning: false };
    // runner s nástrojem jako textem se nekommituje ani po dlouhém streamu → po limitu vypadne s tím důvodem
    const lateWhy = (why) => (r.toolText ? 'odpověď: volání nástroje jako text' : why);
    let timer = setTimeout(() => { if (!got) { fail(lateWhy('bez odpovědi do ' + FIRST / 1000 + ' s')); } }, FIRST);
    const reasonDeadline = r.tStart + (WORKING && provenAgent(model) ? Math.max(MAX_REASONING, o.maxReasoningMs ? 0 : WORK_WEAK) : MAX_REASONING);
    // TASK C16: delta uvažování drží runnera živého, ale jen do tvrdého stropu MAX_REASONING (žádné nekonečné „myšlení“)
    const armFirst = () => {
      const left = reasonDeadline - Date.now();
      if (left <= 0) { fail(lateWhy('uvažování přes limit ' + Math.round(MAX_REASONING / 1000) + ' s')); return; }
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!got) fail(lateWhy(r.reasoning ? 'uvažování přes limit ' + Math.round(MAX_REASONING / 1000) + ' s' : 'bez odpovědi do ' + FIRST / 1000 + ' s'));
      }, Math.min(FIRST, left));
    };
    const fail = (why) => { if (r.failed || got) return; r.failed = true; r.why = why; r.tEnd = Date.now(); clearTimeout(timer); try { up.destroy(); } catch {} cb.onFail(r, why); };
    const up = http.request(u, { method: 'POST', headers }, (rs) => {
      resp = rs; r.res = rs; r.status = rs.statusCode;
      if (rs.statusCode >= 400) { let e = ''; rs.on('data', (c) => { e += c; }); rs.on('end', () => { r.retryAfterMs = [429, 503, 529].includes(rs.statusCode) ? retryAfterMs(rs.headers['retry-after']) : null; r.resetMs = cooldownResetMs(e); if (noteRefusal(model, rs.statusCode, e)) log(`závod: ${model} odmítl předchozí úvahy (HTTP ${rs.statusCode}) → příště bez nich`, { model }); fail(`HTTP ${rs.statusCode} ${e.slice(0, 160)}`); }); return; }
      rs.setEncoding('utf8');
      rs.on('data', (c) => {
        if (r.failed) return;
        buf += c;
        const sp = splitEvents(buf); buf = sp.rest;
        for (const ev of sp.events) {
          events.push(ev);
          const j = parseData(ev);
          if (got && j === SSE_DONE) r.streamDone = true;
          if (j && j.error && !got) { r.resetMs = cooldownResetMs(j); fail('chyba ve streamu: ' + JSON.stringify(j.error).slice(0, 160)); return; }
          let committedHere = false;
          if (!got && j && !j.done && meaningful(j)) {
            const d = j.choices?.[0]?.delta || j.choices?.[0]?.message || {};
            // TASK C16: meaningful tu nastává jen pro tool_calls/content/reasoning; !hasReal ⇒ delta je jen z
            // uvažování → nekommituje se (krok by skončil bez textu i nástroje), runner zůstává živý a delta
            // zůstává v bufferu. Viz NOREASON výše.
            const hasReal = (Array.isArray(d.tool_calls) && d.tool_calls.length) || (typeof d.content === 'string' && d.content.trim());
            if (NOREASON && !hasReal) {
              if (TOOLTEXT) {
                const rchunk = typeof d.reasoning_content === 'string' ? d.reasoning_content : typeof d.reasoning === 'string' ? d.reasoning : '';
                if (rchunk) {
                  const reasonText = (r.reasonTail || '') + rchunk;
                  r.reasonTail = reasonText.slice(-600);
                  if (/<(?:tool_call|function=|invoke\s+name=|arg_key>)|<\|tool_call|\bproxy_(?:read|edit|write|bash|glob|grep|task|webfetch|skill)\b/i.test(reasonText)) {
                    stats.textTool++;
                    fail('odpověď: volání nástroje jako text v uvažování');
                    return;
                  }
                }
              }
              r.reasoning = true; r.alive = Date.now(); armFirst(); continue;
            }
            if (TOOLTEXT) {
              if (typeof d.content === 'string') r.txt = (r.txt || '') + d.content;
              // TASK C12: volání nástroje napsané jako text – nebere se jako odpověď (OpenCode z toho nemá
              // tool_calls a krok by zahodil). Deltas zůstávají v bufferu r.events, ale commit tento runner
              // nedostane → klient jich nic nedostane; stream se doběhne a runner na konci vypadne.
              // Po flagování se už nikdy necommitne (i kdyby další delta přišla) – jinak by druhý kus
              // multi-kusové odpovědi vyhrál a celá detekce by byla na nic.
              if (r.toolText || startsAsToolText(r.txt)) {
                if (!r.toolText) {
                  r.toolText = true; stats.textTool++;
                  log(`závod: ${r.model} začíná odpověď voláním nástroje jako text → nebere se jako vítěz`, { model: r.model });
                }
                continue;
              }
            }
            // hláška brány o limitu nebo dobití místo odpovědi (src/notice.js): dokud tak text vypadá, nikdo nevyhrál
            if (!r.plain) {
              if (!(Array.isArray(d.tool_calls) && d.tool_calls.length) && typeof d.content === 'string' && NOTICE.maybe((r.lead || '') + d.content)) { r.lead = (r.lead || '') + d.content; r.alive = Date.now(); armFirst(); continue; }
              r.plain = true;
            }
            got = true; r.tFirst = Date.now(); r.whole = (d.tool_calls || []).reduce((a, t) => a + String(t.function?.arguments || '').length, 0); clearTimeout(timer); cb.onOutput(r); committedHere = !!r.onEvent;
          }
          // Když onOutput spustil commit synchronně, commit() už tuto událost poslal z bufferu (events) → neposílat
          // ji přes onEvent znovu, jinak se první smysluplný kus odpovědi vítěze zdvojí („Done.Done.“).
          if (r.onEvent && !committedHere) r.onEvent(ev);
        }
      });
      rs.on('end', () => {
        ended = true; r.tEnd = Date.now();
        if (got) { if (r.onEnd) r.onEnd(); return; }
        if (r.lead?.trim() && !r.failed) {
          if (NOTICE.isNotice(r.lead, lastUserText(body.messages))) { stats.notices = (stats.notices || 0) + 1; fail('oznámení služby místo odpovědi (limit): ' + r.lead.replace(/\s+/g, ' ').slice(0, 120)); return; }
          got = true; r.tFirst = Date.now(); clearTimeout(timer); cb.onOutput(r); return; // krátká odpověď, která jen podobně začínala
        }
        if (r.toolText) { fail('odpověď: volání nástroje jako text'); return; }
        // TASK C16: stream skončil, ale obsah ani volání nástroje nikdy nepřišla – jen uvažování → vypadl
        if (r.reasoning && NOREASON) { stats.reasoningOnly++; fail('odpověď: jen uvažování bez obsahu'); return; }
        fail('stream skončil bez obsahu');
      });
      rs.on('error', () => {}); // následuje 'close'
      // spojení spadlo bez konce streamu: před první odpovědí = vypadl; po ní už nesmí vyhrát (useknutá odpověď)
      rs.on('close', () => {
        if (ended || r.failed) return;
        ended = true; r.errored = true;
        if (!got) fail('spojení přerušeno'); else if (r.onEnd) r.onEnd(); else cb.onBroken(r);
      });
    });
    up.on('error', (e) => fail(e.message));
    up.end(data);
    r.abort = () => { if (!r.failed && !ended) { r.aborted = true; r.tEnd = Date.now(); } clearTimeout(timer); r.failed = true; try { up.destroy(); } catch {} try { resp?.destroy(); } catch {} };
    r.isEnded = () => ended;
    return r;
  };

  /**
   * Závodník webai/<služba> (použití 3, kolo 8+9): není HTTP volání, ale web AI engine (src/webai/engine.js přes
   * control.js – fronta na službu + kontrola tajemství před odesláním). Textové kroky: prompt = poslední
   * uživatelský text (lastUserText), odpověď jako OpenAI SSE (obsah + finish_reason stop + [DONE]). Kroky s
   * nástroji (kolo 9): prompt = poslední uživatelský text + striktní katalog nástrojů (src/webai/toolcalls.js);
   * odpověď drží-li formát `TOOL: {json}`, převede se na tool_calls delta události (finish_reason tool_calls);
   * špatný formát = „webai tool-format: …" → kandidát zahodit, závod jde jinou cestou (modely/combo), služba
   * se nepauzuje. Bez FIRST timeru: engine má vlastní timeout (120 s na službu), WEBAI_MS je pojistka nad ním. Selhání hlásí
   * „webai <status>…" → coolSpec namapuje (login-required/captcha → 30 min, limit → do 00:00 UTC, blocked-secret,
   * tool-format a prompt-too-long → bez pauzy, viz onFail). Zrušení závodu (r.abort) nenechá volání zrušit – fronta služby doběhne, výsledek se zahodí.
   */
  const webaiRunner = (req, body, serviceId, rank, cb) => {
    const wb = typeof o.webai === 'function' ? o.webai() : o.webai;
    const tools = body && Array.isArray(body.tools) && body.tools.length && body.tool_choice !== 'none' ? body.tools : null;
    const userText = lastUserText(body && body.messages);
    const prompt = tools && userText.trim() ? userText + '\n\n' + toolBlock(tools) : userText;
    const r = { model: 'webai/' + serviceId, rank, events: [], res: null, abort: () => {}, started: true, failed: false, tStart: Date.now(), tFirst: null, tEnd: null, status: null, why: null, aborted: false, reasoning: false };
    let ended = false;
    let cap = null;
    const fail = (why) => { clearTimeout(cap); if (r.failed || ended || r.tFirst) return; r.failed = true; r.why = why; r.tEnd = Date.now(); ended = true; cb.onFail(r, why); };
    r.abort = () => { clearTimeout(cap); if (!r.failed && !ended) { r.aborted = true; r.tEnd = Date.now(); } ended = true; };
    r.isEnded = () => ended;
    cap = setTimeout(() => fail('webai timeout: bez odpovědi'), o.webaiMs ?? WEBAI_MS); cap.unref?.();
    (async () => {
      if (!wb) return fail('webai error: Web AI není dostupné');
      if (!userText.trim()) return fail('webai no-prompt: krok nemá uživatelský text');
      try {
        const res = await wb.call('ask', { prompt, service: serviceId });
        if (r.aborted || r.failed || ended || r.tFirst) return; // závod už rozhodnut (model vyhrál / klient zrušil)
        if (!res || !res.ok) return fail('webai ' + String((res && res.status) || 'error') + (res && res.text ? ': ' + String(res.text).slice(0, 120) : ''));
        const text = String((res && res.text) || '');
        if (!text.trim()) return fail('webai error: prázdná odpověď');
        const id = 'chatcmpl-webai-' + r.tStart;
        const at = Math.floor(Date.now() / 1000);
        if (tools) {
          // striktní formát → tool_calls; cokoli jiného = špatný formát → kandidát zahodit (jiná cesta závodu)
          const parsed = parseToolCall(text, tools);
          if (!parsed.ok) return fail('webai tool-format: ' + parsed.why);
          const callId = 'call_webai_' + r.tStart;
          r.events.push('data: ' + JSON.stringify({ id, object: 'chat.completion.chunk', created: at, model: r.model, choices: [{ index: 0, delta: { role: 'assistant', tool_calls: [{ index: 0, id: callId, type: 'function', function: { name: parsed.name, arguments: JSON.stringify(parsed.args) } }] }, finish_reason: null }] }) + '\n\n');
          r.events.push('data: ' + JSON.stringify({ id, object: 'chat.completion.chunk', created: at, model: r.model, choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] }) + '\n\n');
          r.events.push('data: [DONE]\n\n');
        } else {
          r.events.push('data: ' + JSON.stringify({ id, object: 'chat.completion.chunk', created: at, model: r.model, choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }] }) + '\n\n');
          r.events.push('data: ' + JSON.stringify({ id, object: 'chat.completion.chunk', created: at, model: r.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + '\n\n');
          r.events.push('data: [DONE]\n\n');
        }
        clearTimeout(cap); r.tFirst = Date.now(); r.tEnd = Date.now(); r.status = 200; ended = true;
        cb.onOutput(r);
      } catch (e) { fail('webai error: ' + (e && e.message ? e.message : String(e))); }
    })();
    return r;
  };

  // Náhradníci: když závodník vypadne dřív, než kdokoli začal odpovídat, hned nastoupí další model z pořadí (ne až
  // po všech, kdy se čekalo na nejpomalejší selhání a pak na combo). Bench 20. 11.: první krok relace – 2 modely hned
  // 429 / chyba streamu, třetí visel 45 s, pak combo dalších 52 s; Nemotron dál v pořadí odpovídal do 2 s.
  // Krátká paměť selhání: model, který v závodě vypadl, se chvíli nezkouší (beam-free „cooling down“ 3× za 20 s,
  // než ho odsunul přepočet pořadí).
  const cool = new Map(); // model → { until, why }: do kdy vynechat a proč vypadl (IT 89 – monitor ukazuje i důvod)
  // Účetový limit (OpenRouter free-models-per-day): celá třída openrouter :free se pauzuje najednou – 90s pauza
  // jen na jednom modelu přesune závod na další :free model, který spadne na stejný limit účtu (viz FREE_QUOTA_RE).
  const coolClass = new Map(); // třída → do kdy vynechat všechny modely třídy (CLASS_OR_FREE/classOf module scope)
  const cooling = (m) => {
    const c = classOf(m);
    if (c && (coolClass.get(c) || 0) > Date.now()) return true;
    const e = cool.get(m);
    return !!(e && e.until > Date.now());
  };
  // Po sobě jdoucí selhání na model + paměť přes restarty (o.memoFile z main.js: <userData>/race-memo.json).
  // Čítač selhání žije v cool záznamu modelu (pole n): přežije vypršení pauzy (další zkouška graduje – viz
  // ESCALATE_CAP_MS výše), výhra (cool.delete) a clear() paměť selhání mažou. ZDARMA_RACE_DEADMEM=0 vypne.
  let memoTimer = null; let memoDirty = false;
  let keysSig = null; // otisk klíčů, se kterými paměť vznikla (checkKeys níže)
  const writeMemo = () => {
    memoDirty = false;
    if (!o.memoFile || !DEADMEM) return;
    try {
      const now = Date.now();
      const models = {};
      for (const [m, e] of cool) {
        if (!e) continue;
        const hasN = Number.isFinite(e.n) && e.n > 0;
        if (e.until > now || hasN) models[m] = { until: e.until, why: e.why, ...(hasN ? { n: e.n } : {}) };
      }
      const classes = {};
      for (const [c, until] of coolClass) if (until > now) classes[c] = until;
      const nt = {};
      for (const [m, until] of noTools) if (until > now) nt[m] = until;
      const tb = {};
      for (const [m, limit] of tooBig) if (Number.isFinite(limit) && limit > 0) tb[m] = limit;
      fs.writeFileSync(o.memoFile, JSON.stringify({
        at: now,
        models,
        ...(Object.keys(classes).length ? { classes } : {}),
        ...(Object.keys(nt).length ? { noTools: nt } : {}),
        ...(Object.keys(tb).length ? { tooBig: tb } : {}),
        ...(keysSig !== null ? { keys: keysSig } : {}),
      }));
    } catch {}
  };
  const saveMemo = () => {
    if (!o.memoFile || !DEADMEM) return;
    memoDirty = true;
    clearTimeout(memoTimer);
    memoTimer = setTimeout(writeMemo, 500);
    memoTimer.unref?.();
  };
  if (o.memoFile && DEADMEM) {
    try {
      const j = JSON.parse(fs.readFileSync(o.memoFile, 'utf8'));
      const now = Date.now();
      if (typeof j.keys === 'string') keysSig = j.keys;
      for (const [c, until] of Object.entries(j.classes || {})) {
        if (Number.isFinite(until) && until > now) coolClass.set(c, until);
      }
      for (const [m, until] of Object.entries(j.noTools || {})) {
        if (Number.isFinite(until) && until > now) noTools.set(m, until);
      }
      if (!Number.isFinite(j.at) || now - j.at < NO_TOOLS_TTL_MS) {
        for (const [m, limit] of Object.entries(j.tooBig || {})) {
          if (Number.isFinite(limit) && limit > 0) tooBig.set(m, limit);
        }
      }
      for (const [m, e] of Object.entries(j.models || {})) {
        if (!e || typeof e !== 'object') continue;
        // vypršená pauza starší než strop gradace = historie stará → zahodit, čítač se obnovovat nebude
        if (Number.isFinite(e.until) && e.until <= now && now - e.until > ESCALATE_CAP_MS) continue;
        const entry = { until: Number.isFinite(e.until) ? e.until : 0, why: String(e.why || 'paměť závodu') };
        if (Number.isFinite(e.n) && e.n > 0) entry.n = e.n;
        cool.set(m, entry);
      }
    } catch {}
  }
  // Mlčící: model výš v pořadí, který při výhře slabšího (i po GRACE) ještě nezačal odpovídat. Nevypadne, jen se
  // zruší (krátké 499 statistiky OmniRoute schválně nepočítají), takže by v čele zůstal napořád. Bench 20. 11.:
  // Kimi K3.1 Pro první v každém závodě, ani jednou nezačal → každý krok +1,2 s čekání a dotaz navíc. Po LAG_AFTER
  // takových závodech za sebou jde na LAG_MS mezi náhradníky (dál se může dosadit za vypadlé).
  const lag = new Map(); // model → { n, until }
  const lagging = (m) => (lag.get(m)?.until || 0) > Date.now() || muted(m);
  // Nový nebo opravený klíč = staré pauzy neplatí. Bez toho zůstal model se špatným klíčem (pauza se s každým
  // selháním zdvojuje) i po opravě vyřazený až 48 h, i po restartu. o.keysSig() z main.js = otisk klíčů.
  const checkKeys = () => {
    if (!o.keysSig) return;
    let sig = null;
    try { sig = String(o.keysSig()); } catch { return; }
    if (sig === keysSig) return;
    if (keysSig !== null) {
      cool.clear(); coolClass.clear(); lag.clear(); heard.clear(); tooBig.clear(); noTools.clear(); noToolsClass.clear();
      log('závod: klíče se změnily → vyřazené modely se zkusí znovu', {});
    }
    keysSig = sig;
    saveMemo();
  };

  const race = (req, res, body, pool, n, tr = null, conv = null, inputTokens = 0, preferHead = false, bandOf = () => 0, smallFor = isSmall, taskSkill = null, kept = false, spare = () => []) => {
    const t0 = tr ? tr.t : Date.now();
    const runners = [];
    const reserve = pool.slice(n);
    const tried = pool.slice(0, n);
    let committed = null; let graceTimer = null; let graceAt = 0; let finished = false;
    const emitted = new Set();
    // preferHead = kvalitní režim NEBO návrat modelu z čela po pauze limitu: čelo dostane náskok a přednost
    const saveScarce = preferHead && pool.slice(1, n).some(scarce);
    let pending = []; let hedgeTimer = null; let paceTimer = null; // odstupňovaný start: [model, pořadí] čekající na HEDGE
    // Vedoucí, který se ozývá v známém čase: zálohy přicházejí po jedné, ne všechny najednou. Záznam 19.–26. 12. 2026: v 447 z 562
    // kroků vyhrál první model, a přesto se zbytečně poslalo 565 dotazů = 32 milionů tokenů (vítězové dohromady 52 milionů).
    const trusted = ONEBYONE && hedgeFor(pool[0]) > 0 && (kept || (ttftHist.get(pool[0]) || []).length >= 3);
    let escTimer = null; let escalated = 0; let waited = false;
    const size = JSON.stringify(body.messages || []).length + JSON.stringify(body.tools || []).length;
    // webai/<služba> nejde přes OmniRoute (je to web chat v okně appky) → jiný runner, stejná smlouva
    let rescuer = null; // model ze záchranářů, který v tomhle kroku startuje s ostatními čekajícími
    let rescueNext = null; let rescueTimer = null; // vzácný záchranář [model, pořadí] čekající na RESCUE_SCARCE_MS
    const launchRescuer = () => {
      if (!rescueNext || committed || finished || emitted.size) return false; // odpovídá-li někdo, zůstane jako náhrada
      clearTimeout(rescueTimer); const next = rescueNext; rescueNext = null;
      stats.hedged++; launch(...next); return true;
    };
    const launch = (m, i) => { runners.push(String(m).startsWith('webai/') ? webaiRunner(req, body, m.slice(6), i, cb) : runner(req, body, m, i, cb)); setRunner(tr, m, i, 'čeká'); stats.calls++; runners[runners.length - 1].q = o.quota?.sent(m, inputTokens); if (LITE_RE.test(String(m))) { const n = liteDay(); n[m] = (n[m] || 0) + 1; } const x = runners[runners.length - 1]; x.rescue = m === rescuer; return x; };
    const hasLiveApi = () => runners.some((x) => !x.failed && !String(x.model).startsWith('webai/')) || pending.some(([m]) => !String(m).startsWith('webai/'));
    const working = (r, max = WORK_WEAK) => WORKING && !r.failed && !emitted.has(r) && r.alive && Date.now() - r.alive < WORK_GAP && Date.now() - r.tStart < max && provenAgent(r.model);
    const awaited = (b) => runners.some((x) => x.rank < b.rank && working(x, provenAgent(b.model) ? WORK_MAX : WORK_WEAK)); // výš postavený ověřený model právě píše
    const early = () => Date.now() - t0 < WORK_BACKUP && runners.some((r) => working(r)); // vedoucí píše → další zatím nespouštět
    const escalate = () => {
      escTimer = null;
      if (!committed && !finished && early()) { escTimer = setTimeout(escalate, Math.min(1000, ESCALATE)); return; }
      // Zbyl jen model, který mlčí: zkusit ty, které jsou v krátké pauze (limit za minutu, nápor), místo čekání do 45 s.
      // Skutečný krok 25. 12.: všichni ostatní odmítli do 2 s a na jediný zaseknutý model se čekalo 42 s.
      if (!committed && !finished && !emitted.size && !reserve.length && !pending.length && escalated < ESCALATE_MAX + SPARE_MAX) {
        const m = spare().find((x) => !runners.some((r) => r.model === x && (!r.failed || Date.now() - r.tEnd < (o.spareAgainMs ?? SPARE_AGAIN_MS))));
        if (m) { escalated++; tried.push(m); log(`závod: ${Math.round((Date.now() - t0) / 1000)} s bez odpovědi, zbyl jen mlčící → zkouším odložený ${m}`, { model: m }); launch(m, pool.length + escalated).esc = true; }
        escTimer = setTimeout(escalate, ESCALATE); return; // odložený se může hodit i o pár vteřin později
      }
      if (committed || finished || emitted.size || (!reserve.length && !(saveScarce && pending.length)) || escalated >= ESCALATE_MAX) return;
      // Nespouštět těžký Web AI prohlížeč, dokud ještě běží živý API model (Web AI nastoupí hned, jakmile selže poslední API model).
      if (!pending.length && String(reserve[0] || '').startsWith('webai/') && hasLiveApi()) return;
      if (saveScarce && pending.length) { // odložený závodník se vzácným limitem: teď, a jen jeden
        const [m, i] = pending.shift(); stats.hedged++; launch(m, i).esc = true;
        escTimer = setTimeout(escalate, ESCALATE); return;
      }
      if (launchPending(trusted ? 1 : Infinity) && trusted) { escTimer = setTimeout(escalate, ESCALATE); return; }
      const m = reserve.shift(); tried.push(m); escalated++;
      stats.escalated = (stats.escalated || 0) + 1;
      log(`závod: ${Math.round((Date.now() - t0) / 1000)} s bez odpovědi → přidávám ${m}`, { model: m });
      launch(m, pool.indexOf(m)).esc = true;
      escTimer = setTimeout(escalate, ESCALATE);
    };
    const hedgeStart = () => {
      if (!committed && !finished && early()) { hedgeTimer = setTimeout(hedgeStart, 500); return; }
      launchPending(trusted ? 1 : Infinity);
      if (pending.length && !committed && !finished && trusted) hedgeTimer = setTimeout(hedgeStart, STAGGER);
    };
    const launchPending = (max = Infinity) => {
      clearTimeout(hedgeTimer); hedgeTimer = null;
      // když už někdo odpovídá, záchranář není potřeba
      const held = ([m]) => saveScarce && scarce(m);
      const ready = pending.filter((x) => !held(x) && !(emitted.size && x[0] === rescuer)), p = ready.slice(0, max);
      pending = pending.filter((x) => held(x) || ready.indexOf(x) >= max);
      if (p.length && !committed && !finished) { stats.hedged++; p.forEach(([m, i]) => launch(m, i)); }
      return p.length;
    };
    // Druhá vlna (A2): dřív, než combo zkouší modely po jednom (u uživatele medián 98 s), se najednou nechá
    // závodit WAVE2_N modelů hlouběji v tierlistu – jiní poskytovatelé než v první vlně (kandidáti se volají
    // s větším součtem, takže raceCandidates sáhne hlouběji). Filtrovaní: už zkušení (tried), v pauze,
    // odsunutí (mlčeli) a modely, které už jednou odmítly dotaz téže velikosti (tooBig). Když ani druhá vlna
    // neodpoví (nebo žádné další modely nejsou), combo zůstává poslední záchrana přesně jako dřív.
    let wave2Used = false;
    const wave2Candidates = () => {
      const out = [];
      try {
        const united = o.isUnited?.(o.resolveTier?.(body.model) || body.model);
        const cand = o.candidates(String(body.model || ''), n + RESERVE + WAVE2_N + 6, n, inputTokens, united ? null : taskSkill) || [];
        for (const m of cand) {
          if (out.length >= WAVE2_N) break;
          if (tried.includes(m) || out.includes(m) || cooling(m) || lagging(m) || (hasTools(body) && isNoTools(m)) || size >= Math.min(hardCharLimit(m), tooBig.get(m) ?? Infinity)) continue;
          out.push(m);
        }
      } catch {}
      return out;
    };
    const fallback = () => {
      if (WAVE2 && !wave2Used) {
        wave2Used = true;
        const deep = wave2Candidates();
        if (deep.length) {
          stats.wave2++;
          log(`závod: všech ${tried.length} modelů selhalo → druhá vlna (${deep.length} hlubších v tierlistu): ${deep.join(', ')}`, { combo: body.model, tried: [...tried], wave2: deep });
          deep.forEach((m, j) => { tried.push(m); launch(m, pool.length + j); });
          return;
        }
      }
      stats.fallbacks++;
      log(`závod: všech ${tried.length} modelů selhalo → dotaz na celé combo ${body.model}`, { combo: body.model, tried });
      committed = { fallback: true }; clearTimeout(graceTimer); clearTimeout(escTimer); clearTimeout(rescueTimer);
      if (tr) { tr.race = raceInfo(null, { fallback: true }); tr.runners = runnersInfo(null); }
      forward(req, res, JSON.stringify(body), tr, true);
    };
    // průběh závodu do úplného záznamu: kdo běžel, kdy začal / skončil, proč vypadl, co stihl napsat poražený
    const raceInfo = (w, extra = {}) => ({ n, pool, tried: [...tried], winner: w?.model || null, rank: w ? w.rank : null, ...extra });
    const runnersInfo = (w) => runners.map((r) => {
      const part = r === w ? null : assemble(r.events.map(parseData).filter(Boolean));
      return { model: r.model, rank: r.rank, startMs: r.tStart - t0, ttftMs: r.tFirst ? r.tFirst - t0 : null, endMs: r.tEnd ? r.tEnd - t0 : null,
        status: r.status, why: r.why, aborted: r.aborted, won: r === w,
        ...(part && (part.text || part.reasoning || part.toolCalls.length) ? { partial: { text: part.text.slice(0, 1500), reasoning: part.reasoning.slice(0, 1500), toolCalls: part.toolCalls.map((x) => x.name) } } : {}) };
    });
    const done = (w, extra) => {
      if (w?.q) o.quota.done(w.q, assemble(w.events.map(parseData).filter(Boolean)).usage?.total_tokens);
      if (!tr) return;
      tr.race = raceInfo(w, extra.race || {});
      const resp = w ? assemble(w.events.map(parseData).filter(Boolean)) : null;
      finishTrace(tr, { runners: runnersInfo(w), response: resp, ttftMs: w?.tFirst ? w.tFirst - t0 : null, upstream: w ? { status: w.status, model: w.model } : null, ...(extra.error ? { error: extra.error } : {}) });
    };
    const commit = (w) => {
      if (committed || finished) return;
      committed = w; clearTimeout(graceTimer); clearTimeout(hedgeTimer); clearTimeout(escTimer); clearTimeout(rescueTimer); pending = []; rescueNext = null;
      if (DEADMEM && cool.has(w.model)) saveMemo(); // výhra maže čítač selhání modelu (i v paměti na disku)
      cool.delete(w.model); lag.delete(w.model);
      if (RESCUE && conv) {
        // pozdě spuštěný (eskalace i náhrada za vypadlého), odpověděl první a někdo dřív spuštěný pořád mlčí
        const first = !runners.some((x) => x !== w && x.tFirst && x.tFirst < w.tFirst);
        const late = (w.esc || w.tStart - t0 > hedge + 500) && runners.some((x) => x !== w && x.tStart < w.tStart && !x.tFirst && !x.failed);
        const known = rescue.get(conv);
        if ((late || w.rescue) && first && !w.model.startsWith('webai/')) {
          rescue.delete(conv); rescue.set(conv, { model: w.model, at: Date.now(), alone: 0 });
          if (rescue.size > STICKY_MAX) rescue.delete(rescue.keys().next().value);
        } else if (known && !w.rescue && ++known.alone >= RESCUE_KEEP) rescue.delete(conv); // vedoucí už zase stíhá sám
      }
      if (hasTools(body)) { noTools.delete(w.model); noToolsClass.delete(provKey(w.model)); }
      // A4: při zapnutém řazení se TTFT zapisuje v onOutput pro každého, kdo odpověděl (ne jen vítěz) – odtud
      // nepisovat, aby se nevěřilo dvakrát. Kill switch (ZDARMA_RACE_TTFT=0) = přesně staré chování: TTFT vítěze
      // jen do ttftHist pro hedgeFor, bez řazení čela a bez souboru (saveTtft pod switchem nic nepíše).
      if (!TTFTORD && w && w.tFirst) { const h = ttftHist.get(w.model) || []; h.push(w.tFirst - w.tStart); if (h.length > 10) h.shift(); ttftHist.set(w.model, h); }
      if (conv && STICKY && !(strongOnly(body) && smallFor(w.model))) {
        sticky.delete(conv); sticky.set(conv, { model: w.model, at: Date.now() });
        if (sticky.size > STICKY_MAX) sticky.delete(sticky.keys().next().value);
      }
      for (const r of runners) if (!r.failed && (emitted.has(r) || !working(r))) hear(r.model, emitted.has(r) && r.tFirst ? waitMs(r) : Date.now() - r.tStart, emitted.has(r));
      for (const r of runners) {
        if (r === w || r.rank > w.rank || r.failed || emitted.has(r)) continue;
        // po vypršení pauzy limitu dostal šanci v čele a nestihl to → dál ho neprotěžovat (recovered)
        const c = cool.get(r.model); if (c?.quota && c.until <= Date.now()) delete c.quota;
        const l = lag.get(r.model) || { n: 0, until: 0 };
        l.n++;
        if (l.n >= LAG_AFTER) { l.n = 0; l.until = Date.now() + LAG_MS; log(`závod: ${r.model} ${LAG_AFTER}× za sebou nezačal včas → ${LAG_MS / 60000} min mezi náhradníky`, { model: r.model }); }
        lag.set(r.model, l);
      }
      for (const r of runners) if (r !== w) { r.abort(); setRunner(tr, r.model, r.rank, 'zrušen'); }
      setRunner(tr, w.model, w.rank, 'vyhrál'); { const a = tr && active.get(tr.id); if (a) a.winner = w.model; }
      stats.races++; stats.won[w.model] = (stats.won[w.model] || 0) + 1;
      const ms = Date.now() - t0;
      stats.lastMs.push(ms); if (stats.lastMs.length > 50) stats.lastMs.shift();
      stats.last = { combo: body.model, winner: w.model, rank: w.rank, ms, at: Date.now(), candidates: [...tried] };
      log(`závod ${tried.length} modelů: vyhrál ${w.model} (${w.rank + 1}. v pořadí) za ${ms} ms, spuštěno ${runners.length}`, { winner: w.model, rank: w.rank, ms, candidates: [...tried], runners: runners.length });
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-czek-race-winner': w.model });
      for (const ev of w.events) res.write(ev);
      let stall = null;
      const arm = () => {
        clearTimeout(stall);
        stall = setTimeout(() => {
          if (finished) return;
          finished = true; stats.stalls++;
          cool.set(w.model, { until: Date.now() + COOL_HANG_MS, why: 'zmlkl za běhu' });
          saveMemo();
          log(`závod: vítěz ${w.model} ${STALL / 1000} s neposlal data → ukončeno chybou, model na pauze`, { model: w.model });
          w.abort();
          const err = { error: { message: `czek-ai: model ${w.model} přestal odpovídat (${STALL / 1000} s bez dat)`, type: 'stream_stalled', code: 'stream_stalled' } };
          try { res.end('data: ' + JSON.stringify(err) + '\n\n'); } catch {}
          done(w, { race: { stalled: true }, error: err.error.message });
        }, STALL);
      };
      const DOOMLOOP = process.env.ZDARMA_RACE_DOOMLOOP !== '0';
      let contentTail = ''; const written = { text: '', args: '', next: BLOCK_EVERY, len: 0 };
      arm();
      w.onEvent = (ev) => {
        if (finished) return;
        if (/^data:/m.test(ev)) {
          arm();
          if (DOOMLOOP) {
            const j = parseData(ev);
            const d = j && j !== SSE_DONE ? (j.choices?.[0]?.delta || j.choices?.[0]?.message || null) : null;
            const args = (d?.tool_calls || []).map((t) => t.function?.arguments || '').join('');
            if ((typeof d?.content === 'string' && d.content) || args) {
              const text = typeof d.content === 'string' ? d.content : '';
              contentTail = (contentTail + text).slice(-600);
              written.text = (written.text + text).slice(-BLOCK_KEEP); written.args = (written.args + args).slice(-BLOCK_KEEP); written.len += text.length + args.length;
              let block = 0;
              if (written.len >= written.next) { written.next = written.len + BLOCK_EVERY; block = repeatedBlock(written.text, BLOCK_TEXT) || repeatedBlock(written.args, BLOCK_ARGS); }
              if (block || (text && isDoomLoop(contentTail))) {
                clearTimeout(stall);
                finished = true; stats.doomLoops++; stats.stalls++;
                cool.set(w.model, { until: Date.now() + COOL_DOOMLOOP_MS, why: 'opakování textu (doomloop)' });
                saveMemo();
                log(`závod: vítěz ${w.model} se zacyklil (opakování textu) → ukončeno, pauza 10 min`, { model: w.model });
                w.abort();
                const err = { error: { message: `czek-ai: model ${w.model} se zacyklil (opakovaný text), přepínám na jiný model`, type: 'stream_stalled', code: 'doom_loop' } };
                try { res.end('data: ' + JSON.stringify(err) + '\n\n'); } catch {}
                done(w, { race: { stalled: true, doomLoop: true }, error: err.error.message });
                return;
              }
            }
          }
        }
        try { res.write(ev); } catch {}
      };
      w.onEnd = () => {
        clearTimeout(stall);
        if (finished) return;
        finished = true;
        try { res.end(); } catch {}
        // A committed response cannot be retried, but a truncated stream is not a success.
        done(w, w.errored && !w.streamDone ? { error: 'spojení přerušeno' } : {});
      };
      if (w.isEnded()) w.onEnd();
    };
    const best = () => runners.filter((r) => emitted.has(r) && !r.errored).sort((a, b) => a.rank - b.rank)[0];
    // Po každé změně (někdo začal odpovídat / vypadl / spadl): nejlepší odpovídající vyhraje hned, když žádný výš
    // postavený už nemůže začít; jinak dostanou výš postavení GRACE ms. Nikdo neodpovídá a nikdo nečeká → combo.
    const decide = () => {
      if (committed || finished) return;
      const b = best();
      const waiting = runners.filter((x) => !x.failed && !emitted.has(x));
      if (b) {
        // výš postavený ověřený model právě píše → hotová odpověď slabšího počká v bufferu (viz WORK_GAP_MS)
        if (awaited(b)) {
          if (!waited) { waited = true; stats.held = (stats.held || 0) + 1; }
          clearTimeout(graceTimer); graceAt = Date.now() + 500; graceTimer = setTimeout(() => { graceTimer = null; decide(); }, 500);
          return;
        }
        // IT 23: naměřený odpovědětel (TTFTORD a ≥3 TTFT) se commitne hned i když čeká výš postavený závodník –
        // GRACE přednost zůstává jen neměřeným (rozehřátí, pořadí tieru). Viz GRACEWARM výše.
        const measured = GRACEWARM && TTFTORD && Number.isFinite(ttftMedian(b.model));
        // Čekat má cenu jen na toho, kdo se v závodě ozývá, a nejvýš do doby, kdy to obvykle stihne (p75 + 1 s; neměřený 5 s).
        // Dřív 12 s vždycky: 15× z 522 kroků, celkem 397 s, a čekalo se hlavně na modely, které nezačaly nikdy.
        const better = strongOnly(body) && smallFor(b.model) ? waiting.filter((x) => !smallFor(x.model) && !muted(x.model)) : [];
        // Na lepšího v oboru jen když to podle posledních startů (i zrušených) do GRACE_SKILL_MS stihne. Weby 25. 12. 2026: Flash-Lite
        // měl krok za 1,2 s, čekalo se další 3 s na glyph-cluster, kterému odpověď trvá 15–18 s, a tak v každém kroku.
        const skilled = waiting.filter((x) => bandOf(x.model) < bandOf(b.model) && !muted(x.model) && waitOf(x.model) <= (o.skillWaitMs ?? GRACE_SKILL_MS));
        const holdSmall = better.length > 0; const holdSkill = skilled.length > 0;
        const hope = (x) => { const h = (ttftHist.get(x.model) || []).slice().sort((p, q) => p - q); return (h.length < 3 ? 5000 : h[Math.floor(h.length * 0.75)]) + 1000 - (Date.now() - x.tStart); };
        const until = (list, max) => Math.min(max, Math.max(1500, ...list.map(hope)));
        const ahead = waiting.some((x) => x.rank < b.rank && !muted(x.model));
        if (!holdSmall && !holdSkill && (!ahead || (!preferHead && measured))) return commit(b);
        const wait = holdSmall ? until(better, GRACE_SMALL) : holdSkill ? until(skilled, GRACE_SKILL) : preferHead ? Math.min(GRACE, 1500) : GRACE;
        // kratší čekání (ozval se silný model po malém) zkrátí i už běžící časovač; delší ho neprodlužuje
        if (!graceTimer || Date.now() + wait < graceAt) {
          clearTimeout(graceTimer); graceAt = Date.now() + wait;
          graceTimer = setTimeout(() => { graceTimer = null; const b2 = best(); if (b2 && !awaited(b2)) commit(b2); else decide(); }, wait);
        }
        return;
      }
      if (!waiting.length && !launchRescuer()) { if (pending.length) launchPending(); else fallback(); }
    };
    const cb = {
      skill: taskSkill,
      onOutput: (r) => {
        // A4: čas do první odpovědi každého závodníka (tFirst nastaví runner při prvním smysluplném kusu) →
        // podklad pro řazení čela podle naměřené rychlosti (ttftMedian) a pro odstupňovaný start (hedgeFor)
        if (r.tFirst && TTFTORD) { const h = ttftHist.get(r.model) || []; h.push(waitMs(r)); if (h.length > 10) h.shift(); ttftHist.set(r.model, h); saveTtft(); }
        emitted.add(r); setRunner(tr, r.model, r.rank, 'odpovídá'); decide();
      },
      onFail: (r, why) => {
        // Web AI blocked-secret (control.js zastavil prompt s tajemstvím před odesláním), tool-format (model na
        // webu nedržel striktní formát) a prompt-too-long (služba odmítla délku promptu – 413/400 s hláškou)
        // nejsou vina služby → službu nepauzujeme (vina je v promptu/odpovědi, ne ve službě).
        const noCool = /^webai (blocked-secret|tool-format|prompt-too-long)/.test(String(why || ''));
        const spec = coolSpec(why, r.resetMs, r.model);
        const quota = !!(r.status === 429 || r.resetMs || /^HTTP 429\b/.test(why));
        if (quota || r.status >= 400 || /cooling down|rate.?limit/i.test(String(why))) o.quota?.refused(r.q, String(why));
        if (/^oznámení služby/.test(String(why)) && NOTICE.needsTopUp(why)) o.quota?.block(r.model, COOL_TOPUP_MS); // platí pro celý účet
        if (quota) lag.delete(r.model);
        if (/^bez odpovědi/.test(String(why || ''))) hear(r.model, Date.now() - r.tStart, false);
        let ms = r.resetMs ? spec.ms : (r.retryAfterMs ?? spec.ms);
        if (!noCool) {
          // Po sobě jdoucí selhání: mrtvý model se nevrací každých 60–180 s, ale po coraz delších pauzách (viz
          // ESCALATE_CAP_MS výše). Negradují se dlouhá okna (reset OmniRoute, 6 h, 72 h) a účetový free-limit
          // (denní reset, nevina modelu). Čítač žije v cool záznamu (pole n) → přežije vypršení okna i restart.
          const prev = cool.get(r.model);
          let n = prev && Number.isFinite(prev.n) ? prev.n : 0;
          if (DEADMEM && !r.resetMs && !r.retryAfterMs && !FREE_QUOTA_RE.test(String(why || '')) && spec.ms <= ESCALATE_BAND_MS) {
            // souběžné dotazy (podagenti) narazí na tentýž výpadek najednou → počítá se jednou; model už v pauze = to ono
            if (!(prev && prev.until > Date.now())) n += 1;
            n = Math.max(1, n);
            ms = quota && BUSY_RE.test(String(why)) ? Math.min(COOL_BUSY_MAX_MS, escalatedMs(spec.ms, n)) : escalatedMs(spec.ms, n);
            if (ms > spec.ms) log(`závod: ${r.model} vypadl ${n}× za sebou (${why}) → pauza ${Math.round(ms / 60000)} min (místo ${spec.ms / 1000} s)`, { model: r.model, why, n, ms });
          }
          cool.set(r.model, { until: Date.now() + ms, why: spec.why, ...(quota ? { quota: true } : {}), ...(n > 0 ? { n } : {}) });
          if (size > 12000 && PROMPT_TOO_BIG_RE.test(String(why))) tooBig.set(r.model, Math.min(tooBig.get(r.model) ?? Infinity, Math.floor(size * 0.9)));
          if (hasTools(body) && NO_TOOLS_RE.test(String(why))) {
            noTools.set(r.model, Date.now() + NO_TOOLS_TTL_MS);
            if (NO_TOOLS_CLASS_RE.test(String(why)) && provKey(r.model) === 'freellmapi') {
              noToolsClass.set('freellmapi', Date.now() + NO_TOOLS_CLASS_TTL_MS);
              log('závod: FreeLLMAPI nemá žádný dostupný model s podporou nástrojů → přeskakuji z-freellmapi/* u kroků s nástroji na 30 min', { model: r.model });
            }
          }
          saveMemo();
        }
        setRunner(tr, r.model, r.rank, 'vypadl: ' + String(why).slice(0, 80));
        log(`závod: ${r.model} vypadl (${why})`, { model: r.model, why });
        // 429 free-models-per-day = limit celého účtu, ne modelu → všechny openrouter :free do pauzy do resetu
        // (00:00 UTC). ZDARMA_RACE_FREE_PAUSE=0 vypne (A/B v test/race-free-quota.js).
        if (process.env.ZDARMA_RACE_FREE_PAUSE !== '0' && /^HTTP 429\b/.test(String(why)) && FREE_QUOTA_RE.test(String(why))) {
          const until = nextUtcMidnight();
          if ((coolClass.get(CLASS_OR_FREE) || 0) < until) {
            coolClass.set(CLASS_OR_FREE, until);
            saveMemo();
            log(`závod: OpenRouter free-models-per-day (limit účtu) → všechny openrouter :free do pauzy do ${new Date(until).toISOString()}`, { until });
          }
        }
        // OpenCode Zen free modely přes OmniRoute vždy odmítají („Free models work in OpenCode“, 0/28 v logu).
        if (process.env.ZDARMA_RACE_FREE_PAUSE !== '0' && ZEN_ONLY_RE.test(String(why)) && classOf(r.model) === CLASS_ZEN_OMNI) {
          const until = Date.now() + COOL_ZEN_OMNI_MS;
          if ((coolClass.get(CLASS_ZEN_OMNI) || 0) < until) {
            coolClass.set(CLASS_ZEN_OMNI, until);
            saveMemo();
            log('závod: OpenCode Zen free přes OmniRoute nefunguje → pauza 6 h (používej ho napřímo)', { model: r.model, class: CLASS_ZEN_OMNI, until });
          }
        }
        // Kilo anonymní zeď („Sign up for free to continue“) → pauza pro celou třídu kilo / z-kilo na 2 h,
        // ať se nezkouší 9 dalších Kilo modelů do stejné zdi (v logu 19.–20. 12. celkem 107× zbytečných 429).
        if (process.env.ZDARMA_RACE_FREE_PAUSE !== '0' && /^HTTP 429\b/.test(String(why)) && SIGNUP_WALL_RE.test(String(why)) && classOf(r.model) === CLASS_KILO_FREE) {
          const until = Date.now() + COOL_SIGNUP_MS;
          if ((coolClass.get(CLASS_KILO_FREE) || 0) < until) {
            coolClass.set(CLASS_KILO_FREE, until);
            saveMemo();
            log(`závod: Kilo vyžaduje přihlášení (limit anonymního účtu) → všechny kilo modely do pauzy na 2 h`, { model: r.model, class: CLASS_KILO_FREE, until });
          }
        }
        // vedoucí vypadl dřív, než přišel čas na další závodníky → startují hned (nečekat na HEDGE)
        let replaced = launchRescuer(); // záchranář z minula je nejlepší náhrada
        if (!committed && !finished && !emitted.size && pending.length) {
          const got = launchPending(trusted ? 1 : Infinity); if (got && trusted) replaced = true;
          if (saveScarce) { if (!got && pending.length) { const [m, i] = pending.shift(); stats.hedged++; launch(m, i); } replaced = true; } // náhrada už běží, další dotaz netřeba
        }
        if (!replaced && !committed && !finished && !emitted.size && reserve.length && !(String(reserve[0] || '').startsWith('webai/') && hasLiveApi())) {
          const m = reserve.shift(); tried.push(m);
          log(`závod: místo ${r.model} nastupuje ${m}`, { model: m, replaces: r.model });
          launch(m, pool.indexOf(m));
        }
        decide();
      },
      onBroken: (r) => { cool.set(r.model, { until: Date.now() + COOL_ERROR_MS, why: 'přerušil odpověď' }); saveMemo(); log(`závod: ${r.model} přerušil odpověď`, { model: r.model }); decide(); },
    };
    const pace = Math.min(PACE_MS, leftOf(pool[0], inputTokens)?.wait || 0);
    const hedge = pace + (n >= 2 ? (kept || trusted ? Math.max(o.qualityHeadStartMs ?? 1500, hedgeFor(pool[0])) : preferHead ? Math.min(1500, Math.max(0, o.qualityHeadStartMs ?? 1500)) : hedgeFor(pool[0])) : 0);
    const rs = RESCUE && conv ? rescue.get(conv) : null;
    if (rs && Date.now() - rs.at > STICKY_MS) rescue.delete(conv);
    else if (rs && pool.indexOf(rs.model) > 0 && !cooling(rs.model) && avoid.get(conv)?.model !== rs.model) rescuer = rs.model;
    // záchranář z náhradníků se přidá k čekajícím závodníkům (pořadí v poolu, a tím přednost silnějších, zůstává)
    const extra = [];
    if (rescuer && reserve.includes(rescuer)) {
      reserve.splice(reserve.indexOf(rescuer), 1); tried.push(rescuer);
      extra.push([rescuer, pool.indexOf(rescuer)]);
    }
    let start = [...pool.slice(0, n).map((m, i) => [m, i]), ...extra];
    if (rescuer && scarce(rescuer)) { rescueNext = start.find(([m]) => m === rescuer); start = start.filter((x) => x !== rescueNext); rescueTimer = setTimeout(launchRescuer, o.rescueScarceMs ?? RESCUE_SCARCE_MS); }
    if (hedge > 0) {
      if (pace) { stats.paced = (stats.paced || 0) + 1; paceTimer = setTimeout(() => { if (!committed && !finished) launch(...start[0]); }, pace); } else launch(...start[0]);
      pending = start.slice(1);
      hedgeTimer = setTimeout(hedgeStart, hedge);
    } else start.forEach(([m, i]) => launch(m, i));
    // vzácní čekají na typický čas vedoucího; bez historie jako dřív první eskalace
    if (ESCALATE > 0) escTimer = setTimeout(escalate, pace + (saveScarce || trusted ? Math.max(ESCALATE, hedgeFor(pool[0])) : ESCALATE));
    res.on('close', () => {
      clearTimeout(hedgeTimer); clearTimeout(paceTimer); clearTimeout(escTimer); clearTimeout(rescueTimer); pending = []; rescueNext = null;
      if (finished || committed?.fallback) return;
      for (const r of runners) r.abort();
      finished = true;
      done(committed && !committed.fallback ? committed : null, { error: 'zrušeno klientem (OpenCode)' });
    });
  };

  const bsPending = new Map(); // id relace webového brainstormu → { dir, question } (kam uložit odpověď)
  const imageCache = new Map(); // otisk obrázku → text, který ho ve zprávách nahradí
  const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
  const server = http.createServer((req, res) => {
    res.setHeader('connection', 'close'); // OpenCode drží spojení mezi kroky; dotaz poslaný ve chvíli zavírání nečinného spojení padal na ECONNRESET
    // REA (src/rea.js): příkaz `rea` v PATH agenta se tady zeptá, jestli je Node >= 24.22.1 a rea-agents nainstalované (první použití je stáhne)
    const route = req.method === 'GET' && /^\/czek\/free-route\/(auto|max|high|mid|low)$/.exec(req.url);
    if (route) {
      let active = false;
      try { active = o.gatewayReady?.(route[1]) || false; } catch {}
      if (Array.isArray(active)) return json(res, 200, { first: active }); // tyhle volné modely OpenCode mají přednost, jinak závod
      res.writeHead(active ? 204 : 404, { 'Cache-Control': 'no-store' }).end();
      return;
    }
    if (req.method === 'GET' && req.url.startsWith('/czek/rea/ensure')) {
      if (!o.rea) return json(res, 501, { state: 'error', msg: 'REA není k dispozici' });
      const wait = Math.max(0, Math.min(100, Number(new URL(req.url, 'http://x').searchParams.get('wait')) || 0)) * 1000;
      o.rea.ensure({ waitMs: wait }).then((r) => json(res, 200, r), (e) => json(res, 200, { state: 'error', msg: e.message }));
      return;
    }
    // prohlížeč pro agenta (src/browserMain.js): nástroje browser/browser_js z czek-guard → { text, png? }
    if (req.method === 'POST' && req.url.startsWith('/czek/browser/')) {
      const action = req.url.slice('/czek/browser/'.length).split('?')[0];
      const ps = []; req.on('data', (c) => ps.push(c));
      req.on('end', async () => {
        if (!o.browser) return json(res, 501, { error: 'prohlížeč není k dispozici' });
        try {
          const b = JSON.parse(Buffer.concat(ps).toString('utf8') || '{}');
          const r = await o.browser.call(action, b);
          log('prohlížeč: ' + action, { action, chars: (r.text || '').length });
          json(res, 200, r);
        } catch (e) { json(res, 200, { error: e.message }); }
      });
      return;
    }
    // Web AI pro nástroj web_ai (czek-guard): prompt → free web chat → celá odpověď (src/webai/control.js).
    // Výchozí stav VYPNUTÉ: getter v main.js vrátí null (nastavení webai=false) a tool dostane 501 – žádný
    // provoz ven. Getter umožňuje přepínač v Nastavení i za běhu (fáze 4); přímý objekt dál také funguje.
    if (req.method === 'POST' && req.url.startsWith('/czek/webai/')) {
      const action = req.url.slice('/czek/webai/'.length).split('?')[0];
      const ps = []; req.on('data', (c) => ps.push(c));
      req.on('end', async () => {
        const wb = typeof o.webai === 'function' ? o.webai() : o.webai;
        if (!wb) return json(res, 501, { error: 'Web AI is OFF (default). The user must enable a service in czek-ai settings.' });
        try {
          const b = JSON.parse(Buffer.concat(ps).toString('utf8') || '{}');
          const r = await wb.call(action, b);
          json(res, 200, r);
        } catch (e) { json(res, 200, { ok: false, status: 'error', text: e.message }); }
      });
      return;
    }
    // brainstorm pro nástroj brainstorm (czek-guard): api = silný model přes OmniRoute, web = člověk ve smyčce (schránka + karta)
    if (req.url.startsWith('/czek/brainstorm')) {
      const bsRoute = o.brainstorm;
      const ps = []; req.on('data', (c) => ps.push(c));
      req.on('end', async () => {
        if (!bsRoute) return json(res, 501, { error: 'brainstorm není k dispozici' });
        const path = req.url.split('?')[0];
        try {
          const b = req.method === 'POST' ? JSON.parse(Buffer.concat(ps).toString('utf8') || '{}') : {};
          const finish = (r, via, who, dir, question) => {
            const file = dir ? brainstorm.saveNote(dir, { question, answer: r, via, who }) : '';
            return { text: brainstorm.trimAnswer(r, brainstorm.MAX_ANSWER, file), file, via, who, chars: r.length };
          };
          if (req.method === 'POST' && path === '/czek/brainstorm/api') {
            const q = String(b.question || '').trim();
            if (q.length < 10) return json(res, 400, { error: 'chybí zadání (question)' });
            const r = await bsRoute.api(q);
            log('brainstorm: odpověděl ' + r.model, { model: r.model, chars: r.text.length });
            return json(res, 200, finish(r.text, 'api', r.model, b.dir, q));
          }
          if (req.method === 'POST' && path === '/czek/brainstorm/web') {
            const q = String(b.question || '').trim();
            if (q.length < 10) return json(res, 400, { error: 'chybí zadání (question)' });
            const s = bsRoute.web.start({ question: q, site: String(b.site || 'deepseek') });
            bsPending.set(s.id, { dir: b.dir, question: q });
            log('brainstorm: webový chat ' + s.siteName + ' čeká na člověka', { site: s.site });
            return json(res, 200, s);
          }
          const m = /^\/czek\/brainstorm\/web\/(bs\d+)(\/cancel)?$/.exec(path);
          if (m && req.method === 'POST' && m[2]) { bsRoute.web.cancel(m[1]); return json(res, 200, { ok: true }); }
          if (m && req.method === 'GET') {
            const ms = Math.min(30000, Math.max(0, Number(new URL(req.url, 'http://x').searchParams.get('wait')) * 1000 || 0));
            const r = await bsRoute.web.wait(m[1], ms);
            if (r.status !== 'done') return json(res, 200, { status: r.status, site: r.siteName });
            const p = bsPending.get(m[1]) || {};
            const out = finish(r.text, 'web', r.siteName, p.dir, p.question || '');
            log('brainstorm: odpověď z webu ' + r.siteName, { chars: r.text.length });
            return json(res, 200, { status: 'done', ...out });
          }
          json(res, 404, { error: 'neznámá cesta brainstormu' });
        } catch (e) { json(res, /^(busy|unknown site)/.test(e.message) ? 409 : 502, { error: e.message }); }
      });
      return;
    }
    // vidění pro nástroj look (czek-guard): { images: [data URL], prompt } → { text, model }
    if (req.method === 'POST' && req.url.startsWith('/czek/vision')) {
      const ps = []; req.on('data', (c) => ps.push(c));
      req.on('end', async () => {
        if (!o.vision) return json(res, 501, { error: 'vidění není k dispozici' });
        try {
          const b = JSON.parse(Buffer.concat(ps).toString('utf8') || '{}');
          const imgs = (Array.isArray(b.images) ? b.images : []).filter((x) => typeof x === 'string' && x.startsWith('data:image/'));
          if (!imgs.length) return json(res, 400, { error: 'chybí obrázek (data:image/…)' });
          const r = await o.vision(imgs, String(b.prompt || 'Describe this image precisely.'));
          log('vidění: popsal ' + r.model, { model: r.model, chars: (r.text || '').length });
          json(res, 200, r);
        } catch (e) { json(res, 502, { error: e.message }); }
      });
      return;
    }
    // web pro nástroje web_search a webfetch (src/guard/web.mjs): { op: 'search', query, range } → { results }, { op: 'read', url } → { url, title, text }
    if (req.method === 'POST' && req.url.startsWith('/czek/web') && !req.url.startsWith('/czek/webai')) {
      const ps = []; req.on('data', (c) => ps.push(c));
      req.on('end', async () => {
        if (!o.web) return json(res, 501, { error: 'web search is not available' });
        const stop = new AbortController(); res.on('close', () => { if (!res.writableEnded) stop.abort(); });
        try {
          const b = JSON.parse(Buffer.concat(ps).toString('utf8') || '{}');
          if (b.op === 'search' && String(b.query || '').trim()) return json(res, 200, { results: await o.web.search(String(b.query).slice(0, 400), { range: b.range, signal: stop.signal }) });
          if (b.op === 'read' && b.url) { const p = await o.web.read(String(b.url), { signal: stop.signal }); return json(res, 200, { url: p.url, title: p.title, text: p.text.slice(0, 2e6) }); }
          json(res, 400, { error: 'op must be search or read' });
        } catch (e) { json(res, 502, { error: e.message }); }
      });
      return;
    }
    const isChat = req.method === 'POST' && /\/chat\/completions(\?|$)/.test(req.url);
    if (!isChat) return forward(req, res, null);
    const parts = [];
    req.on('data', (c) => parts.push(c));
    req.on('end', async () => {
      let raw = Buffer.concat(parts).toString('utf8');
      let body = null;
      try { body = JSON.parse(raw); } catch {}
      // OpenCode zkracuje historii a čeká na shrnutí: model na tom trávil medián 28 s a ve 28 % nevrátil nic
      // (194 volání 3.–10. 12.), agent mezitím stál. Místní shrnutí je hotové za milisekundy.
      if (body && LOCAL_SUMMARY && localSummary.isSummaryRequest(body)) {
        const t0 = Date.now();
        let text = null;
        try { text = localSummary.summarize(body.messages); } catch (e) { log('shrnutí historie: místní selhalo, posílám modelu: ' + e.message); }
        if (text) {
          const tr0 = o.onCall ? newTrace(req, body, false) : null;
          const usage = localSummary.reply(res, body, text);
          stats.summaries = (stats.summaries || 0) + 1;
          log(`shrnutí historie složila czek-ai sama za ${Date.now() - t0} ms (${text.length} znaků)`, { ms: Date.now() - t0, chars: text.length });
          finishTrace(tr0, { response: { text, reasoning: '', toolCalls: [], model: 'czek-ai/shrnuti', usage, finish: 'stop' }, ttftMs: Date.now() - t0, upstream: { status: 200, model: 'czek-ai/shrnuti' } });
          return;
        }
      }
      // obrázky ve zprávách → soubor v projektu + popis od modelu s viděním (src/vision.js); modely tieru je nečtou
      if (body && o.vision && hasImages(body.messages)) {
        try {
          const k = await rewriteImages(body, { describe: o.vision, fallbackDir: o.imageDir || (() => require('os').tmpdir()), cache: imageCache, log: (m, d) => log('vidění: ' + m, d) });
          if (k) raw = JSON.stringify(body);
        } catch (e) { log('vidění: obrázky nejde zpracovat: ' + e.message); }
      }
      const n = Number(o.n()) || 0;
      checkKeys();
      // závodí jen krok agenta: stream + nástroje + tier/combo, pro který máme víc kandidátů
      const tools = body && Array.isArray(body.tools) && body.tools.length && body.tool_choice !== 'none';
      // Použití 3 (fáze 5, kolo 8+9): když je Web AI zapnutá, dostanou kandidáty i kroky s nástroji – webai/<služba>
      // se přidá do závodu jako další model (modely vyhrají první, web AI je náhradník až kdy modely vypadnou; u
      // nástrojových kroků vyhraje jen s odpovědí ve striktním formátu TOOL: → tool_calls, špatný formát = zahodit).
      // Bez Web AI (getter null / žádná zapnutá služba) se nic nemění: kroky jdou rovnou na combo.
      const tier = body && (o.resolveTier?.(body.model) || body.model);
      const united = tier && o.isUnited?.(tier);
      if (tier && /^auto\/(?:coding|fast)$/.test(body.model) && tier !== body.model) { body.model = tier; raw = JSON.stringify(body); } // řazení OmniRoute → náš tier
      // edit_many existuje jen mezi proxy a modelem: přidá se do nástrojů a volání se v odpovědi rozepíše na edit/write
      if (tools && body.stream) {
        const more = withEditMany(body.tools, body.model);
        if (more !== body.tools) {
          body.tools = more; body.messages = foldCalls(body.messages); raw = JSON.stringify(body); // a v historii zase jako jedno volání
          expandResponse(res, (k) => { stats.editMany = (stats.editMany || 0) + 1; stats.editManyEdits = (stats.editManyEdits || 0) + k; log(`závod: edit_many → ${k} úprav v jednom kroku`, { edits: k }); });
        }
      }
      // U jmenovitě zvoleného sjednoceného modelu zálohujeme poskytovatele stejného modelu.
      const wbCtl = body && body.stream && n >= 2 && !united && o.webai ? (typeof o.webai === 'function' ? o.webai() : o.webai) : null;
      // Kroky s nástroji už web AI nedostanou: log 19.–22. 12. = 76 startů, 0 výher, 65 min čekání (ChatGPT visel vždy
      // 2–5 min, dokud krok nezrušil OpenCode) a poslední záchrana (combo) mezitím nenastoupila.
      // ZDARMA_RACE_WEBAI_TOOLS=1 vrátí staré chování; nástroj web_ai na přání uživatele funguje dál.
      const webaiIds = !(tools && process.env.ZDARMA_RACE_WEBAI_TOOLS !== '1') && wbCtl && typeof wbCtl.raceServices === 'function' ? wbCtl.raceServices() : [];
      // kandidáti v pořadí combo bez nedávno vypadlých; prvních n závodí, další jsou náhradníci
      const canRace = body && body.stream && n >= 2 && (tools || united || webaiIds.length);
      const len = canRace || tier === 'zdarma-auto' ? JSON.stringify(body.messages || []).length + JSON.stringify(body.tools || []).length : 0;
      const inputTokens = Math.ceil(len / 3.2);
      if (tier === 'zdarma-auto') {
        const selected = require('./tiers').routeAuto(body.messages, tools, inputTokens);
        const target = 'zdarma-' + selected;
        if (o.hasCombo?.(target)) {
          body.model = target;
          raw = JSON.stringify(body);
        }
      }
      const routedTier = canRace && (o.resolveTier?.(body.model) || body.model);
      const qualityFirst = !!(canRace && tools && !united && /^zdarma-(max|high)$/.test(routedTier) && o.qualityFirst?.());
      // Co uživatel právě dělá → které modely mají přednost (src/modelSkills.js). Jmenovitě zvolený model se nemění.
      const taskSkill = canRace && !united ? skills.skill(body.messages) : null;
      // malý jen podle jména; v oboru (nebo celkově), kde změřeně patří k nejlepším, se za malý nepočítá
      const smallFor = (m) => failedAgent(m) || isSmall(m) && !(taskSkill ? skills.proven(m, taskSkill) : skills.proven(m)) && !provenAgent(m);
      const bandOf = taskSkill ? (m) => skills.band(m, taskSkill) : () => 0;
      const cand = canRace ? (o.candidates(String(body.model || ''), n + RESERVE, n, inputTokens, taskSkill) || []) : [];
      // cand.racers (OmniRoute.raceCandidates) = kolik prvních smí závodit (spolehliví); další jen náhradníci
      const k = Number.isInteger(cand.racers) ? cand.racers : cand.length;
      const usable = (m) => !cooling(m) && !leftOf(m, inputTokens)?.out && !(tools && isNoTools(m)) && !(len >= Math.min(hardCharLimit(m), tooBig.get(m) ?? Infinity));
      const racersOk = cand.slice(0, k).filter(usable);
      const frontBase = racersOk.filter((m) => !lagging(m));
      const recovered = !united && frontBase[0] && cool.get(frontBase[0])?.quota === true;
      const preferHead = qualityFirst || recovered;
      // A4 (IT 4): závodníky seřadit podle kvality v oboru (bandOf) a pak naměřeného času do první odpovědi
      let front = TTFTORD && !preferHead ? frontBase.slice().sort((a, b) => { if (bandOf(a) !== bandOf(b)) return bandOf(a) - bandOf(b); const ta = ttftMedian(a); const tb = ttftMedian(b); return ta === tb ? 0 : ta < tb ? -1 : 1; }) : frontBase;
      // Kvalitní režim (Max, Code): změřené modely se mezi sebou seřadí podle odhadu, kdo úkol dokončí dřív. Kdo vedl
      // minulý krok konverzace, má slevu čtvrtinu, ať se modely nestřídají kvůli drobnému rozdílu.
      if (qualityFirst && !recovered) {
        const last = tools && sticky.get(convKey(body))?.model, cost = new Map(front.map((m) => [m, taskCost(m)]).filter(([, c]) => c != null));
        if (last && cost.has(last)) cost.set(last, cost.get(last) * 0.75);
        const byCost = [...cost.keys()].sort((a, b) => cost.get(a) - cost.get(b)); let at = 0;
        if (cost.size > 1) front = front.map((m) => (cost.has(m) ? byCost[at++] : m));
      }
      // Stejný alias téhož modelu u stejného poskytovatele (např. openrouter/~recursive/flint-latest:free + openrouter/recursive/flint-v1.1:free) nemá zabírat 2 sloty v jedné vlně.
      const seenAlias = new Set();
      const aliasOf = (m) => {
        const s = String(m || '');
        const i = s.indexOf('/');
        if (i < 0) return s;
        const prov = s.slice(0, i).replace(/^z-/, '').toLowerCase();
        const id = s.slice(i + 1).replace(/^~/, '').replace(/-latest(:free)?$/i, '$1');
        return `${prov}/${id.replace(/-v\d+(?:\.\d+)?(:free)?$/i, '$1')}`;
      };
      front = front.filter((m) => { const k = aliasOf(m); if (seenAlias.has(k)) return false; seenAlias.add(k); return true; });
      if (process.env.ZDARMA_RACE_BACKFILL !== '0' && front.length > 0 && front.length < Math.min(n, k)) {
        const fill = cand.slice(k).filter(usable).filter((m) => !lagging(m) && !front.includes(m)).slice(0, Math.min(n, k) - front.length);
        if (fill.length) { front = [...front, ...fill]; log(`závod: čelo má jen ${front.length - fill.length} živých → přidávám náhradníky ${fill.join(', ')}`); }
      }
      const TTFTSWAP = process.env.ZDARMA_RACE_TTFTSWAP !== '0';
      const swappedOut = [];
      if (TTFTORD && TTFTSWAP && !preferHead && front.length) {
        const candRes = cand.slice(k).filter(usable).filter((m) => !lagging(m) && !front.includes(m));
        const used = new Set();
        for (let i = 0; i < front.length; i++) {
          const fmed = ttftMedian(front[i]);
          if (!Number.isFinite(fmed)) continue; // neměřené čelo = rozehřátí, pořadí tieru platí
          let best = null; let bmed = Infinity;
          for (const r of candRes) {
            if (used.has(r) || bandOf(r) > bandOf(front[i])) continue; // rychlejší, ale v tomhle oboru slabší = ne
            const rm = ttftMedian(r);
            if (Number.isFinite(rm) && rm < bmed) { best = r; bmed = rm; }
          }
          if (best !== null && bmed * 2 <= fmed) {
            log(`závod: čelo ${front[i]} má medián TTFT ${(fmed / 1000).toFixed(1)} s → do čela stavím ${best} (${(bmed / 1000).toFixed(1)} s)`);
            swappedOut.push(front[i]);
            front[i] = best;
            used.add(best);
            stats.swaps++;
          }
        }
        if (swappedOut.length) front.sort((a, b) => { if (bandOf(a) !== bandOf(b)) return bandOf(a) - bandOf(b); const ta = ttftMedian(a); const tb = ttftMedian(b); return ta === tb ? 0 : ta < tb ? -1 : 1; });
      }
      const reserveOk = [...swappedOut, ...racersOk.filter(lagging), ...cand.slice(k).filter(usable).filter((m) => !front.includes(m))]; // vyměněný čelník zpátky mezi náhradníky; mlčící až za ostatní
      let pool = [...front, ...reserveOk.filter((m) => !lagging(m)), ...reserveOk.filter(lagging)];
      const conv = STICKY && cand.length && tools ? convKey(body) : null;
      const st = conv && sticky.get(conv);
      const av = conv && avoid.get(conv);
      if (av && Date.now() > av.until) avoid.delete(conv);
      if (st && conv && repeatedToolResult(body.messages)) {
        sticky.delete(conv); avoid.set(conv, { model: st.model, until: Date.now() + AVOID_MS });
        if (avoid.size > STICKY_MAX) avoid.delete(avoid.keys().next().value);
        stats.unstuck = (stats.unstuck || 0) + 1;
        log(`závod: ${st.model} opakuje stejný výsledek nástroje → jiný model`);
      } else if (st && Date.now() - st.at > STICKY_MS) sticky.delete(conv);
      const avm = conv && avoid.get(conv)?.model;
      if (avm && pool.length > 2 && pool.includes(avm)) pool = [...pool.filter((m) => m !== avm), avm];
      if (!preferHead && st && sticky.get(conv) === st && st.model !== avm && front.includes(st.model) && front.indexOf(st.model) > 0 && bandOf(st.model) <= bandOf(front[0])) {
        pool = [st.model, ...pool.filter((m) => m !== st.model)];
        stats.sticky++;
      }
      const quiet = pool.filter(lagging); // kdo se neozývá, zůstane až za všemi, i když je podle oboru nebo velikosti lepší
      pool = pool.filter((m) => !lagging(m));
      if (taskSkill) pool = skills.order(pool, taskSkill, (m) => m);
      if (strongOnly(body) && pool.some((m) => !smallFor(m))) pool = [...pool.filter((m) => !smallFor(m)), ...pool.filter(smallFor)];
      // Max a Code: konverzaci vede model, který udělal minulý krok, dokud odpovídá a ostatní nejsou na úkol zjevně lepší.
      // Když 25. 12. rozhodovala u každého kroku jen rychlost, střídaly se v jednom chatu Flash-Lite a qwen4 a přepisovaly
      // si práci: 89 kroků a 12 z 15 testů; sám ji každý z nich zvládl na 15 z 15 za 7 a 11 kroků. Vedoucí proto dostane
      // náskok podle toho, jak rychle obvykle odpovídá (hedgeFor), ne pevných 1,5 s. ZDARMA_RACE_KEEP=0 vypne.
      let kept = false;
      if (qualityFirst && st && sticky.get(conv) === st && st.model !== avm && pool.includes(st.model) && process.env.ZDARMA_RACE_KEEP !== '0'
        && !(strongOnly(body) && smallFor(st.model) && pool.some((m) => !smallFor(m))) && bandOf(st.model) <= bandOf(pool[0]) + 1
        && (!scarce(st.model) || scarce(pool[0])) // s malým denním limitem zachraňuje, ale nevede
        && !(recovered && (taskCost(st.model) == null || taskCost(pool[0]) == null))) { // nezměřené: po obnovení limitu se vrací první v pořadí
        const price = (m) => taskCost(m) ?? 2 * (waitOf(m) + 2000); // nezměřený model: jako by potřeboval dvakrát tolik kroků
        if (price(st.model) <= KEEP_RATIO * Math.min(...pool.slice(0, n).map(price))) { kept = true; pool = [st.model, ...pool.filter((m) => m !== st.model)]; stats.sticky++; }
      }
      // Komu dochází denní limit, nezačíná novou práci (rozdělanou dokončí); kdo má plnou minutu, jde až za ostatní. Vedoucí
      // rozdělané konverzace na uvolnění minuty počká (PACE_MS).
      const ahead = pool[0] === st?.model ? pool.slice(0, 1) : [], others = pool.slice(ahead.length), l = new Map(others.map((m) => [m, leftOf(m, inputTokens)]));
      const later = (m) => (l.get(m)?.wait > 0 ? 2 : l.get(m)?.low ? 1 : 0);
      if (others.some(later)) pool = [...ahead, ...[0, 1, 2].flatMap((k) => others.filter((m) => later(m) === k))];
      if (ahead.length && leftOf(ahead[0], inputTokens)?.wait > PACE_MS) pool = [...pool.slice(1), ahead[0]];
      pool = [...pool, ...quiet];
      // webai/<služba> (použití 3) se přidá za modely = nejnižší priorita: modely odpoví první, web AI přebírá až
      // když modely vypadnou (náhradníci v race(); u nástrojových kroků jen striktní formát TOOL: → tool_calls).
      // Služba v pauze se přeskočí (pauzu už závod zná).
      const webaiEntries = webaiIds.map((id) => 'webai/' + id).filter((m) => !cooling(m) && !pool.includes(m));
      if (webaiEntries.length) {
        // Reserve: u samostatného textového dotazu zapoj i povolený web.
        const firstText = tier === 'zdarma-unlimited' && !tools &&
          body.messages?.length === 1 && body.messages[0].role === 'user';
        pool = firstText ? [...webaiEntries, ...pool] : [...pool, ...webaiEntries];
        // OmniRoute nejede → závodí jen web AI (textové kroky poradí i bez modelů; jinak by to bylo 502 dopředu)
        if (!o.target()) pool = webaiEntries;
      }
      const nRace = front.length ? Math.min(n, front.length) : Math.min(n, pool.length);
      const tr = o.onCall && body && typeof body === 'object' ? newTrace(req, body, !!tools) : null;
      if (!pool.length || (pool.length < 2 && !webaiEntries.length) || (!o.target() && !webaiEntries.length)) return forward(req, res, raw, tr, !!(body && Array.isArray(body.messages)));
      if (tr && taskSkill) tr.skill = taskSkill;
      race(req, res, body, pool, nRace, tr, conv, inputTokens, preferHead, bandOf, smallFor, taskSkill, kept,
        () => cand.filter((m) => { const c = cool.get(m), k = classOf(m); return c && c.until > Date.now() && c.until - Date.now() <= SPARE_MS && !(k && (coolClass.get(k) || 0) > Date.now()) && !(tools && isNoTools(m)) && len < Math.min(hardCharLimit(m), tooBig.get(m) ?? Infinity); }).sort((a, b) => cool.get(a).until - cool.get(b).until));
    });
  });
  return {
    server,
    stats,
    /** Právě běžící dotazy (pro monitor): [{ id, combo, kind, ms, runners, winner }] */
    active: () => [...active.values()].map((a) => ({ ...a, ms: Date.now() - a.t, runners: a.runners.map((r) => ({ ...r, ms: Date.now() - r.since })) })),
    cool,
    coolClass,
    lag,
    /** Co o modelu závod ví: mlčí-li (quiet), do kdy má pauzu (until, why), a ozval-li se v posledních hodinách do 12 s (live). */
    voice: (m) => {
      const t = Date.now(), h = heard.get(m), c = cool.get(m), k = classOf(m), cls = (k && coolClass.get(k)) || 0, med = ttftMedian(m), fresh = h && t - (h.at || 0) < 6 * 3600e3;
      const q = leftOf(m, 1), until = Math.max(c?.until || 0, cls, q?.out ? q.until : 0);
      return { until: until > t ? until : 0, why: c?.until > t ? c.why : cls > t || q?.out ? '429' : '', quiet: lagging(m), quietUntil: Math.max(lag.get(m)?.until || 0, h?.until || 0),
        max: Math.min(hardCharLimit(m), tooBig.get(m) ?? Infinity), // delší dotaz (znaky) model nevezme
        ttft: Number.isFinite(med) ? med : null, live: !!(fresh && !lagging(m) && until <= t && h.r.some(([, ok]) => ok) && waitOf(m) <= 12000) };
    },
    /** Kdo z použitelných povede příští krok (totéž řazení jako u Max a Code: změřený dřív hotový napřed). */
    front: (list, last = null) => {
      const ok = list.filter((m) => !cooling(m) && !lagging(m)), cost = new Map(ok.map((m) => [m, taskCost(m)]).filter(([, c]) => c != null));
      if (last && cost.has(last)) cost.set(last, cost.get(last) * 0.75);
      const by = [...cost.keys()].sort((a, b) => cost.get(a) - cost.get(b)); let at = 0;
      return cost.size > 1 ? ok.map((m) => (cost.has(m) ? by[at++] : m)) : ok;
    },
    // stálý port (adresa je v konfiguraci OpenCode – jiná adresa = změna konfigurace); obsazený → libovolný volný
    listen: (port = 0) => new Promise((resolve, reject) => {
      const done = () => resolve(`http://127.0.0.1:${server.address().port}`);
      server.once('error', (e) => {
        if (port && e.code === 'EADDRINUSE') { server.listen(0, '127.0.0.1', done); return; }
        reject(e);
      });
      server.listen(port, '127.0.0.1', done);
    }),
    // close flushuje rozepsanou TTFT i memo paměť – bez toho by krátké kroky a rychlé ukončení ztrácely měření i pauzy
    close: () => new Promise((r) => { if (ttftDirty) { clearTimeout(ttftTimer); writeTtft(); } if (memoDirty) { clearTimeout(memoTimer); writeMemo(); } server.close(() => r()); }),
  };
}

module.exports = { friendlyNoQuota, createRaceProxy, repeatedToolResult, meaningful, startsAsToolText, cooldownResetMs, lastUserText, GRACE_MS, isSmall, isGone, GONE_RE, COOL_GONE_MS, nextUtcMidnight, FREE_QUOTA_RE, CLASS_OR_FREE, classOf, coolSpec, isDoomLoop, repeatedBlock, BLOCK_TEXT, BLOCK_ARGS };
