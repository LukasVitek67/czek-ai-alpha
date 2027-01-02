// OmniRoute (MIT, github.com/diegosouzapw/OmniRoute) jako směrovací jádro Zdarmy.
//
// Zdarma nepřepisuje jejich router: spustí nainstalovaný `omniroute serve --headless` (jen 127.0.0.1,
// vlastní DATA_DIR), přes jejich management API do něj zapíše poskytovatele + klíče a z tierlistů udělá
// OmniRoute combo `zdarma-<tier>` (strategie lkgp = drží se modelu, který naposledy fungoval).
// Každý poskytovatel Zdarmy je v OmniRoute OpenAI-kompatibilní uzel `z-<id>` se stejnou adresou, jakou
// Zdarma ověřila – i bezklíčoví (Kilo, Pollinations, OVH, LLM7: prázdný klíč = bez hlavičky Authorization).
// Proxy Zdarmy pak tierlisty jen přeposílá (aktivita, tokeny za projekt a limity dál fungují).
'use strict';
const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const tiers = require('./tiers');
const { chatUrlOf, PROVIDERS: ALL_PROVIDERS } = require('./providers');
// Poskytovatelé bez klíče: limit je na IP adresu (Kilo ~200/h i s účtem), ve třídě ho sdílí 30 instalací najednou.
const IP_SHARED = new Set(ALL_PROVIDERS.filter((p) => !p.needsKey && !p.local).map((p) => p.id));
const PROBE_SHARED_MAX = process.env.ZDARMA_PROBE_SHARED_MAX ? Number(process.env.ZDARMA_PROBE_SHARED_MAX) : 2; // dotazů kontroly na jednoho takového poskytovatele za kolo

const PREFIX = 'z-';
const COMBO = 'zdarma-';
const SKIP = new Set(['horde', 'omniroute']); // AI Horde není OpenAI API; OmniRoute sám sebe nepřidává
// Poskytovatelé, které má OmniRoute vestavěné nativně (s klíčem se zapíšou přímo jako nativní poskytovatelé OmniRoute).
const NATIVE = {
  opencode: 'opencode-zen',
  openrouter: 'openrouter',
  pollinations: 'pollinations',
  groq: 'groq',
  gemini: 'gemini',
  cerebras: 'cerebras',
  mistral: 'mistral',
  github: 'github', // odebráno z PROVIDERS 5. 12. 2026 (F1, mrtvý upstream); tady jen proto, aby sync mazal stará github připojení v OmniRoute
  nvidia: 'nvidia',
  huggingface: 'huggingface',
  sambanova: 'sambanova',
  ovh: 'ovhcloud',
  llm7: 'llm7',
  kilo: 'kilo-gateway',
  zai: 'zai',
  cohere: 'cohere',
  unorouter: 'unorouter',
  requesty: 'requesty',
  orcarouter: 'orcarouter',
  routeway: 'routeway',
  bazaarlink: 'bazaarlink',
  airforce: 'api-airforce',
  xkiro: 'xkiro',
  tokenharbor: 'tokenharbor',
  nara: 'nara',
  agnes: 'agnes',
  arcee: 'arcee-ai',
  vercel: 'vercel-ai-gateway',
  together: 'together',
  fireworks: 'fireworks',
  deepinfra: 'deepinfra',
  novita: 'novita',
  hyperbolic: 'hyperbolic',
  aimlapi: 'aimlapi',
  deepseek: 'deepseek',
};
const NATIVE_IDS = new Set(Object.values(NATIVE));

function nativeCatalogIndex(payload, prefixes) {
  const index = new Map();
  for (const entry of (Array.isArray(payload?.data) ? payload.data : [])) {
    const ref = entry?.id;
    if (typeof ref !== 'string' || entry.owned_by === 'combo') continue;
    const slash = ref.indexOf('/');
    if (slash < 1 || slash === ref.length - 1) continue;
    const provider = ref.slice(0, slash);
    if (!prefixes.has(provider)) continue;
    if (!index.has(provider)) index.set(provider, new Set());
    index.get(provider).add(ref);
  }
  return index;
}

/** Modely, které si uživatel sám vybral (tierlisty, oblíbené): „poskytovatel/model“. */
const chosenKeys = (settings) => new Set([...Object.values(settings?.tiers || {}).flatMap((t) => t?.models || []), ...(settings?.favorites || [])].map((x) => (typeof x === 'string' ? x : x?.key)).filter(Boolean));
/**
 * Použitelné modely poskytovatele, které katalog OmniRoute nezná a které stojí za to: prokázaně dobré v měření
 * (src/skill-scores.json, src/model-evidence.json) nebo vybrané uživatelem. Všechny brát nejde: 23. 12. se do čela
 * závodu dostaly pomalé a neměřené modely a šest kroků agenta trvalo 54 s místo 23 s.
 * Výstup: Gemini umí 65 536 tokenů, jinde opatrně 16 384 (tolik chce OpenCode); jinak by OmniRoute usekával na 8 192.
 */
function missingNative(known, ref, provider, models, chosen = new Set()) {
  const good = (id) => require('./modelSkills').proven(id) || require('./providers').PROVEN.test(id);
  return models.filter((m) => m.provider === provider && m.usable && m.tools !== false && !known.has(`${ref}/${m.id}`)
    && (chosen.has(`${provider}/${m.id}`) || good(m.id)))
    .map((m) => ({ ...m, maxLen: m.maxLen || (provider === 'gemini' ? 65536 : 16384) }));
}

function catalogSupportsNative(index, prefix, ref) {
  return index.get(prefix)?.has(ref) ?? true;
}
const WIN = process.platform === 'win32';

// Vlastní instalace czek-ai (src/installer.js): OmniRoute v <data>/omniroute-app, přenosný Node v <data>/node.
// Nastaví main.js; globální instalace mají přednost.
const local = { omniDir: null, nodeDir: null };
const setLocal = (o) => Object.assign(local, o);

/** Nainstalovaný OmniRoute (npm i -g omniroute) → { root, bin, version } nebo null. */
function find() {
  const roots = [];
  if (process.env.ZDARMA_OMNIROUTE_ROOT) roots.push(process.env.ZDARMA_OMNIROUTE_ROOT);
  if (process.env.APPDATA) roots.push(path.join(process.env.APPDATA, 'npm', 'node_modules', 'omniroute'));
  if (local.omniDir) roots.push(path.join(local.omniDir, 'node_modules', 'omniroute'));
  for (const root of roots) {
    const bin = path.join(root, 'bin', 'omniroute.mjs');
    if (!fs.existsSync(bin)) continue;
    let version = '?';
    try { version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version; } catch {}
    return { root, bin, version };
  }
  return null;
}

/** Přibalený oficiální plugin OmniRoute pro OpenCode (@omniroute/opencode-plugin) → cesta ke složce nebo null. */
function findPlugin() {
  const inst = find();
  if (!inst) return null;
  const dir = path.join(inst.root, '@omniroute', 'opencode-plugin');
  return fs.existsSync(path.join(dir, 'dist', 'index.js')) ? dir : null;
}

const nodeVerCache = new Map();
function nodeVer(c) {
  let st;
  try { st = fs.statSync(c); } catch { return ''; }
  if (!st.isFile()) return '';
  const k = `${c}|${st.mtimeMs}|${st.size}`;
  if (nodeVerCache.has(k)) return nodeVerCache.get(k);
  const v = spawnSync(c, ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 5000 }).stdout?.trim() || '';
  if (nodeVerCache.size > 32) nodeVerCache.clear();
  nodeVerCache.set(k, v);
  return v;
}

/** Systémový Node (OmniRoute má nativní moduly pro systémový Node, ne pro Electron). Chce >=22.22.2 <23 nebo >=24. */
function findNode() {
  const cands = [];
  if (!process.env.ZDARMA_IGNORE_SYSTEM_NODE) {
    const exe = WIN ? 'node.exe' : 'node';
    for (const d of String(process.env.PATH || process.env.Path || '').split(path.delimiter)) {
      if (d) cands.push(path.join(d.replace(/^"|"$/g, ''), exe));
    }
    if (WIN) cands.push(path.join(process.env.ProgramFiles || 'C:\\Program Files', 'nodejs', 'node.exe'));
  }
  if (local.nodeDir) cands.push(path.join(local.nodeDir, WIN ? 'node.exe' : 'node'));
  if (local.nodeDir && !WIN) cands.push(path.join(local.nodeDir, 'bin', 'node')); // přenosný Node pro Linux (installer.installNodeLinux)
  const seen = new Set();
  for (const c of cands) {
    const key = WIN ? c.toLowerCase() : c;
    if (seen.has(key)) continue;
    seen.add(key);
    const v = nodeVer(c);
    if (!v) continue;
    const [maj, min, pat] = v.replace(/^v/, '').split('.').map(Number);
    const ok = maj >= 24 || (maj === 22 && (min > 22 || (min === 22 && pat >= 2)));
    if (ok) return { node: c, version: v };
  }
  return null;
}

/**
 * Jako spawnSync, ale neblokuje hlavní proces Electronu (appka i záložní proxy během spawnSync stojí).
 * Vrací stdout ('' při stdio 'ignore'); chyba spuštění, limit času i nenulový kód se jen ohlásí prázdným/částečným výstupem.
 */
function runAsync(cmd, args, opts) {
  return new Promise((resolve) => {
    let out = '';
    try {
      const c = spawn(cmd, args, opts);
      c.stdout?.setEncoding('utf8');
      c.stdout?.on('data', (d) => { out += d; });
      c.once('error', () => resolve(out));
      c.once('close', () => resolve(out));
    } catch { resolve(out); }
  });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

function canListen(port) {
  if (!port) return Promise.resolve(false);
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
  });
}

/** Adresa chatu poskytovatele → { baseUrl, chatPath } pro uzel OmniRoute. */
function splitChatUrl(url) {
  const u = new URL(url);
  if (/\/chat\/completions\/?$/.test(u.pathname)) return { baseUrl: u.origin + u.pathname.replace(/\/chat\/completions\/?$/, ''), chatPath: '' }; // '' = výchozí /chat/completions
  return { baseUrl: u.origin, chatPath: u.pathname };
}
function splitAnthropicBase(url) {
  const u = new URL(url);
  const p = u.pathname.replace(/\/(?:chat\/completions|messages|models)\/?$/, '').replace(/\/+$/, '');
  return { baseUrl: u.origin + (p || '/v1'), chatPath: '/messages' };
}
// Unauthenticated probe: zjistí, jestli custom provider podporuje nativní Anthropic /v1/messages
// (HTTP 401/403 = endpoint žije, takže OmniRoute zapne cache_control i preserved thinking).
const _anthropicProbe = new Map();
async function supportsAnthropicMessages(baseUrl, fetchImpl = global.fetch) {
  if (process.env.ZDARMA_AUTO_ANTHROPIC === '0' || typeof fetchImpl !== 'function') return false;
  let probeUrl;
  try { probeUrl = splitAnthropicBase(baseUrl).baseUrl + '/messages'; } catch { return false; }
  if (_anthropicProbe.has(probeUrl)) return _anthropicProbe.get(probeUrl);
  let ok = false;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 3000);
  t.unref?.();
  try {
    const r = await fetchImpl(probeUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', signal: ctrl.signal });
    ok = r.status === 401 || r.status === 403;
  } catch { ok = false; } finally { clearTimeout(t); }
  _anthropicProbe.set(probeUrl, ok);
  return ok;
}

/** Bez hlavičky s klíčem (tu dává OmniRoute z připojení). */
function extraHeaders(prov) {
  const h = { ...(prov.p.headers ? prov.p.headers('') : {}) };
  for (const k of Object.keys(h)) if (/^(authorization|x-api-key|api-key)$/i.test(k)) delete h[k];
  return Object.keys(h).length ? h : null;
}

// Měření rychlosti modelů (rebalance): okno a hranice „pomalého“ modelu
// 2 h: rychlost modelu se tak rychle nemění a po přestávce v práci (restart Zdarmy) se pomalý model
// jinak zapomněl a první požadavek na něj zase čekal (NVIDIA DeepSeek V4.1 Flash, 110 s → 504).
const SPEED_WINDOW_MS = 2 * 3600 * 1000;
// 403 „token quota is not enough“ (NewAPI/Venus): velký dotaz se nevešel do zůstatku, poskytovatel mrtvý není
const PARTIAL_BALANCE_RE = /token quota is not enough|token remain quota/i;
const DEAD_WINDOW_MS = 6 * 3600 * 1000; // 402/404 platí dlouho: kredit ani přístup k modelu se během práce neobjeví
// 402 = účet bez kreditu (HuggingFace „Purchase pre-paid credits“): kredit se sám neobnoví. Po 6 h se HF vracel do
// combo i do nabídky (sjednocený „muse-spark“ jen od HF → uživatel ho 16. 11. vybral a dostal hned 402). 3 dny.
const CREDIT_WINDOW_MS = 72 * 3600 * 1000;
const SLOW_MS = 40000;
const HANG_WINDOW_MS = 20 * 60 * 1000; // „visel do limitu“ 2× po sobě: ven na 20 min od posledního (pak se zkusí znovu)
// Visí dál bez jediného úspěchu → ven na déle: 2× 20 min, 3× 2 h, 4× a víc 12 h (max HANG_HISTORY_MS).
// Živě 14. 11.: NVIDIA DeepSeek V4.1 Flash 39× visel, 0× odpověděl; po 20 min se vždy vrátil a stál další 2× 45 s.
const HANG_HISTORY_MS = 24 * 3600 * 1000;
// Řada visení se pamatuje i na disku (HANG_MEMO_MS): API vrací jen 500 posledních volání a paměť appky restart
// nepřežije, takže se chronicky visící model po 24 h nebo po restartu vrátil a stál další 2× 45 s (15. 11.: DeepSeek
// se 103 visením a 0 odpověďmi byl po 26 h zase první záloha; po přepnutí modelu uprostřed úkolu se navíc agent
// rozbil). Stupně: 2× 20 min, 3× 2 h, 4× 12 h, 5× 3 dny, dál 7 dní; návrat stojí jedno visení, ne dvě.
const HANG_MEMO_MS = 7 * 24 * 3600 * 1000;
const hangDeadMs = (n) => Math.min(HANG_MEMO_MS, HANG_WINDOW_MS * 6 ** (n - 2));
const LIMITED_MIN = 4; // pokusů za SPEED_WINDOW_MS, než se model počítá jako „limit vyčerpaný“
const LIMITED_SHARE = 0.75; // podíl odpovědí 429
const LIMIT_REPROBE_MS = Number(process.env.ZDARMA_LIMIT_REPROBE_MS ?? 10 * 60 * 1000); // model v limitu kontrola zkusí znovu po 10 min
const LIMIT_PROBE_MAX = Number(process.env.ZDARMA_LIMIT_PROBE_MAX ?? 6); // nejvýš tolik modelů v limitu na jedno kolo kontroly
// „Pomalý“ podle mediánu jen z aspoň tolika úspěšných pokusů: jeden 45s úspěch z dvou nesmí model přehodit
// (14. 11.: glm-4.7-flash měnil stav každé 2 min podle toho, který řádek zrovna spadl do 500 posledních).
const SLOW_MIN_SAMPLES = 3;
// závod modelů: závodníci jen z prvních RACE_TOP modelů combo v aktuálním pořadí (raceCandidates)
const RACE_TOP = 6;
const PROBE_RESERVE = 4; // kontrola zdraví bere i náhradníky závodu
// Souběžnost zapisování combo při startu (200 POSTů = 7 tierů + ~193 sjednocených modelů).
// Ladí se přes ZDARMA_SYNC_POOL. A/B měřeno 22. 11. 2026 (docs/research/loop-czek-perf/bench-syncpool.js,
// skutečný OmniRoute 3.8.53, čistá složka dat, 200 combo zapisů): span zapisů 6 → 10,0 s (průměr 296 ms),
// 16 → 10,2 s (787 ms), 32 → 18,1 s (2 665 ms, jeden zapis 18 s). OmniRoute zapisy serializuje (~20 combo/s),
// takže 6 je strop – vyšší souběžnost jen přidává čekání. Druhý start téže instance: skip logic = 0 zapisů, 0,3 s.
const SYNC_POOL = Math.max(1, Number(process.env.ZDARMA_SYNC_POOL) || 6);
// „Nespolehlivý“: za posledních FLAKY_WINDOW_MS aspoň FLAKY_MIN pokusů a FLAKY_SHARE z nich neskončilo odpovědí
// (5xx/529 přetížení, 429, visení). Jde za spolehlivé modely, ať je v čele combo model, který opravdu odpovídá.
// Změřeno 14. 11. (relace musicbee, tier Unlimited): GLM 4.7 Flash byl první v 85 ze 105 kroků s úspěšností 63 %
// (102× 529, 29× visení po 45 s, 25× 429) → na krok odpovídalo 6 různých modelů; GLM 4.5 Flash měl 95 %,
// Kilo Nemotron 96 %. OmniRoute u strategie priority relaci na úspěšném modelu nedrží (#15241), takže pořadí
// musí být správně už v combo.
const FLAKY_WINDOW_MS = 30 * 60 * 1000;
const FLAKY_MIN = 6;
const FLAKY_SHARE = 0.25;
// Pauzy modelů v OmniRoute (syncCooldowns): po 429 si OmniRoute model zablokuje na dobu z odpovědi poskytovatele
// (hlavička retry-after / x-ratelimit-reset, RetryInfo u Gemini) – hlavičková cesta nemá strop. Změřeno 20. 11. 2026:
// OVH bez klíče posílá „x-ratelimit-limit-year: 1“ a retry-after 3 543 201 s (do 1. 1.) → Qwen VL 41 dní venku; Gemini
// 3 Flash „retryDelay 37331s“ (denní kvóta). Pauzy jsou pravdivé, ale jen v paměti OmniRoute a nikde je czek-ai neviděla
// (závod zkoušel takový model každých 90 s, monitor ukazoval jen „pauza po selhání“). Model v pauze OmniRoute stejně
// odmítne (bez dotazu na poskytovatele), takže do závodu ani vidění nejde. Delší pauzu po REPROBE_MS czek-ai v OmniRoute
// smaže (DELETE /api/resilience/model-cooldowns): model se zkusí znovu a když poskytovatel dál odmítá, OmniRoute ho
// zablokuje znovu (1 rychlé 429 za REPROBE_MS) – žádný model tak není kvůli jedné odpovědi venku týdny.
const REPROBE_MS = 30 * 60 * 1000;
const PAUSE_LOG_MS = 10 * 60 * 1000; // do logu jen pauzy delší než tohle (krátké 429 jsou běžný provoz)
const SIGN_IN_RE = /sign in to use this model|log ?in to use this model/i; // healExpired()
const SIGN_IN_PAUSE_MS = 7 * 24 * 3600000;
const HEAL_EVERY_MS = 60000; // jedno připojení netestovat častěji
// Pauzy z kontroly čela tierů (probeHeads): OmniRoute zapisuje cooldown jen u některých selhání – timeout ani
// část 429 se do /api/resilience/model-cooldowns nedostane, takže syncCooldowns() pauzu nevidí a mrtvý model se
// vrátí do čela combo i do závodu. lokalní pauza = kratší než OmniRoute reprobe (REPROBE_MS), aby se model
// zkusil znovu. ZDARMA_PROBE_PAUSE=0 pauzy vypne (pro A/B měření).
const PROBE_MAX_TOKENS = Number(process.env.ZDARMA_PROBE_MAX_TOKENS) || 16; // strop výstupu kontroly zdraví (probeOnce)
const PROBE_GONE_MS = Number(process.env.ZDARMA_PROBE_GONE_MS || 12 * 3600000); // model u poskytovatele už není → znovu za 12 h
const { GONE_RE, FREE_QUOTA_RE, nextUtcMidnight } = require('./race');
// F24 (IT 68): 429/529 s textem „rate-limited upstream" / limit_source upstream_provider_shared_pool = limit
// sdíleného poolu upstream poskytovatele (OpenRouter gemma-4-31b-it:free → Google AI Studio; 7. 12. 5× za 35 min,
// kontrolní flint probe ve stejném okně 200 → limit poolu, ne účtu). Jiná povaha než přetížení modelu (F23) i
// kvóta účtu: model může být zdravý. Pouze příznak pro důvod pauzy v monitoru (eskalace řady platí stejně).
const UPSTREAM_LIMIT_RE = /rate.?limited upstream|upstream_provider/i;
const PROBE_PAUSE_MS = { 0: 5 * 60 * 1000, 429: 20 * 60 * 1000, 529: 20 * 60 * 1000, 401: REPROBE_MS, 402: REPROBE_MS, 404: REPROBE_MS, 502: 5 * 60 * 1000, 503: 5 * 60 * 1000, 504: 5 * 60 * 1000 };
// Dlouhotrvající přetížení (F23: zai glm-4.7-flash 5× za 3,4 h, 7. 12.) přichází jako 429 i 529 (code 1305
// „temporarily overloaded“; v logu uživatele 102× 529 vs 25× 429). Pauza 20 min oddálí kontrolu jen o jedno kolo
// (kontrola čela běží každých 30 min → přetěžovanému providerovi ~48 dotazů denně a model se každou hodinu vrací
// do závodu). Řadu po sobě jdoucích 429/529 eskaluj jako visení (hangDeadMs): 2. po sobě → 2 h, 3. a dál → 12 h.
// Řadu drží overloadMemo (zdarma-sync.json, přežije restart); skutečný úspěch (okAt) ji přeruší. Denní free kvóta
// (free-models-per-day) je limit účtu, ne přetížení modelu → do řady nepatří (pauzuje se do resetu 00:00 UTC).
// ZDARMA_PROBE_429_ESCALATE=0 eskalaci vypne (A/B: test/omni-probe-429.js).
const PROBE_429_STREAK2_MS = Number(process.env.ZDARMA_PROBE_429_STREAK2_MS || 2 * 3600000);
const PROBE_429_MAX_MS = Number(process.env.ZDARMA_PROBE_429_MAX_MS || 12 * 3600000);
const OVERLOAD_MEMO_MS = 24 * 3600000; // paměť řady: po takhle dlouhé bez 429 se počítá od nuly
// Timeout u fast probe (10 s) nemusí mean „dead“: pomalý model (12–18 s) jen nedokázal odpovědět v stropu.
// Druhá round (slowPass, 25 s) rozhodne: odpověděl → jen odsunut na konec combo, ne pauza.
const TIMEOUT_PAUSE_MS = Number(process.env.ZDARMA_PROBE_TIMEOUT_PAUSE_MS || 60 * 1000);
const PROBE_SLOW_MS = Number(process.env.ZDARMA_PROBE_SLOW_MS || 2 * 60 * 60 * 1000);   // demotion lasts this long (smyčka, kolo 21: 30 min → 2 h)
const SLOW_CHECK_MS = Number(process.env.ZDARMA_PROBE_SLOW_EVERY_MS || 2 * 60 * 60 * 1000); // each model retried at most once per 2 h
const SLOW_SUSPECT_MS = Number(process.env.ZDARMA_PROBE_SLOW_SUSPECT_MS || 24 * 60 * 60 * 1000); // „už dokázaně pomalý“ – paměť 24 h
// Gating kontroly zdraví (smyčka Strata, kola 26–28, přeneseno do main 23. 11.): model s čerstvým dokladem, že odpovídá
// (úspěšná kontrola NEBO skutečný krok agenta za PROBE_FRESH_MS) a bez novějšího selhání se nekontroluje znovu – nejvýš
// PROBE_SKIP_MAX kol po sobě (pojistka proti tichému umlknutí). Mock (test/omni-probe-gate-safety.js, 6 kol × 6 modelů,
// 3 běhy): dotazy kontroly 41/34/39 → 18 (−54 až −56 %), detekce tiché smrti modelu čela 8,7–13,1 s → 2,6–2,9 s.
// Ve třídě šetří free limity sdílené na jedné IP (48 kol denně × 18 modelů = až 864 dotazů na jednu instalaci).
const PROBE_FRESH_MS = Number(process.env.ZDARMA_PROBE_FRESH_MS || 2 * 60 * 60 * 1000);
const PROBE_SKIP_MAX = Number(process.env.ZDARMA_PROBE_SKIP_MAX || 3);
// Volání bez chatu: test připojení a výpis modelů (OmniRoute je loguje, nejsou to požadavky Zdarmy)
// (v DB uživatele 15. 11.: 748 řádků connection-test s cestou /api/providers/test a model-sync s /api/providers/<id>/models
// z 1 400 – všechny 200, takže by „uzdravily“ poskytovatele bez kreditu a vytlačily chat z 500 posledních)
const isTestRow = (r) => /^\/api\/providers(\/|$)/.test(String(r?.path || '')) || /^(connection|model-sync$)/i.test(String(r?.model || ''));
// Klíč řádku: id z OmniRoute, jinak otisk (řádky bez id se jinak nevejdou do paměti volání)
const histKey = (r) => (r.id != null ? String(r.id) : [r.timestamp, r.provider, r.model, r.status, r.duration].join('|'));

/**
 * Jeden dotaz = jeden výsledek. OmniRoute zapíše i každý svůj vnitřní pokus a nakonec souhrn, všechny se stejným
 * correlationId: jedno „503 high demand“ byly 3 řádky. 25. 12. 2026 tak měl gemini-3.5-flash-lite 5 chyb ze 17 (29 %),
 * i když selhal 1 dotaz ze 13, a nejlepší model šel za „spolehlivé“. Povedl-li se některý pokus, platí ten, jinak poslední.
 */
function oneResult(rows) {
  const best = new Map(), ok = (r) => Number(r.status) >= 200 && Number(r.status) < 300;
  for (const r of rows) {
    const k = r.call ? `${r.call}|${r.model}` : r, old = best.get(k);
    // „0“ a rychle zrušený dotaz (499) nic neříkají, skutečný výsledek téhož dotazu má přednost
    const says = (x) => (ok(x) ? 2 : Number(x.status) === 0 || (Number(x.status) === 499 && (Number(x.duration) || 0) < 30000) ? 0 : 1);
    if (!old || says(r) > says(old) || (says(r) === says(old) && Date.parse(r.timestamp) > Date.parse(old.timestamp))) best.set(k, r);
  }
  return [...best.values()];
}

const comboName = (tierId) => COMBO + String(tierId).replace(/[^a-zA-Z0-9_-]/g, '-');
/** Otisk zapsaného combo: všechno, co se může za běhu změnit (i kontext, popis a config, nejen pořadí). */
const comboSig = (list, meta) => JSON.stringify({ list, strategy: meta.strategy, displayName: meta.displayName, description: meta.description, context_length: meta.context_length, config: meta.config });

/** Úlohy (funkce vracející Promise) s nejvýše `n` běžícími najednou; první chyba se vyhodí až na konci. */
async function runPool(tasks, n) {
  let i = 0;
  let firstErr = null;
  const worker = async () => {
    while (i < tasks.length) {
      const t = tasks[i++];
      try { await t(); } catch (e) { firstErr ||= e; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, tasks.length) }, worker));
  if (firstErr) throw firstErr;
}

class OmniRoute {
  /**
   * @param {object} o
   * @param {string} o.dataDir  vlastní DATA_DIR (ne ~/.omniroute uživatele)
   * @param {(line: string) => void} [o.log]
   */
  constructor({ dataDir, log = () => {}, port = 0, onExit = null, dashboard = false }) {
    this.dataDir = dataDir;
    this.dashboard = dashboard; // true = celý OmniRoute i s nástěnkou (správa poskytovatelů a klíčů v jeho UI)
    this.log = log;
    this.onExit = onExit; // nečekaný konec procesu (ne přes stop()) – Zdarma ho spustí znovu
    this.wantPort = port;
    this.port = 0;
    this.proc = null;
    this.tokenValue = null;
    this.ready = false;
    this.nodeToProvider = new Map(); // id uzlu OmniRoute → id poskytovatele Zdarmy
    this.combos = new Map(); // id tierlistu / sjednoceného modelu → název combo
    this.comboModels = new Map(); // název combo → [{provider, id}] v pořadí
    this.comboMeta = new Map(); // název combo → { strategy, displayName, description, context_length, config }
    this.united = []; // poslední přehled sjednocených modelů [{ slug, title, strength, context, providers, ... }]
    this.rawModelIds = []; // syrová ID modelů poskytovatelů (z-kilo/..., nvidia/...) pro skrytí duplicit v OpenCode
    this.keyHashes = new Map(); // id připojení → otisk zapsaného klíče (aby se zbytečně nepřepisovalo)
    this.keyChangedAt = new Map(); // id poskytovatele Zdarmy → kdy se zapsal nový klíč (starší 401/402/403 pak neplatí)
    this.modelHashes = new Map(); // id poskytovatele OmniRoute → otisk zapsaných free modelů
    this.apiKey = null; // lokální API klíč OmniRoute pro oficiální plugin OpenCode
    this.baseLists = new Map(); // název combo → [{ref, provider, id}] v pořadí tierlistu (bez odsunutí)
    this.applied = new Map(); // název combo → pořadí, které je teď zapsané v OmniRoute
    this.slow = new Set(); // klíče Zdarmy (prov/model), které jsou teď pomalé → na konci combo
    this.slowInfo = new Map(); // klíč → { medianMs, bad, n } (pro zobrazení)
    this.paused = new Map(); // klíč Zdarmy (prov/model) → pauza modelu v OmniRoute { until, reason, since, reprobeAt } (syncCooldowns)
    this.probePaused = new Map(); // klíč Zdarmy → { until, status, ref } – selhání z probeHeads(), které OmniRoute nezapisuje
    this.overloadMemo = new Map(); // klíč Zdarmy → { n, last } – řada 429 po sobě z kontroly čela (eskalace F23), přežije restart
    this.probeSlow = new Map(); // klíč Zdarmy → { until, ms } – odpověděl až v slowPass: na konec combo, ne pauza
    this.slowChecked = new Map(); // klíč Zdarmy → kdy naposledy ho zkoušela slowPass (strop SLOW_CHECK_MS)
    this.slowSeen = new Map(); // klíč Zdarmy → kdy slowPass dokázala, že model jen odpovídá pomalu (24 h)
    this.okAt = new Map(); // klíč Zdarmy → kdy naposledy model skutečně odpověděl (kontrola nebo krok agenta)
    this.failAt = new Map(); // klíč Zdarmy → kdy naposledy skutečně selhal (ne prohraný závod)
    this.skipStreak = new Map(); // klíč Zdarmy → kolik kol po sobě ho kontrola vynechala
    this.restoredSlow = 0; // odsunutí pomalých načtená z diskové cache (restart appky)
    this.slowDirty = false;
    this.pausedSince = new Map(); // klíč → kdy czek-ai pauzu poprvé viděla
    this.reprobeMs = REPROBE_MS;
    this.lastSync = null;
    this.error = null;
  }

  get url() { return `http://127.0.0.1:${this.port}`; }

  /** Záznam všeho (src/guard/trace.cjs) v procesu OmniRoute: sám pozná, kdy je zapnutý, takže se kvůli přepnutí nerestartuje. */
  traced() {
    const env = this.env(), pre = require('./trace').nodeOption(this.dataDir); // i zrychlení src/omniFast.cjs
    return pre ? { ...env, NODE_OPTIONS: [env.NODE_OPTIONS, pre].filter(Boolean).join(' '), CZEK_TRACE_PROC: 'omniroute' } : env;
  }
  env() {
    return {
      ...process.env,
      DATA_DIR: this.dataDir,
      PORT: String(this.port),
      OMNIROUTE_SERVER_HOST: '127.0.0.1', // jinak poslouchá na 0.0.0.0 (celá síť)
      API_HOST: '127.0.0.1',
      OMNIROUTE_BASE_URL: this.url,
      OMNIROUTE_NO_UPDATE_NOTIFIER: '1',
      OMNIROUTE_CLI_SKIP_REPO_ENV: '1', // nečíst vzorové .env z npm balíčku (obsahuje INITIAL_PASSWORD)
      OMNIROUTE_CLI_SKIP_DEFAULT_DATA_ENV: '1', // jen náš DATA_DIR
      REQUIRE_API_KEY: 'false', // jen loopback; Zdarma je jediný klient
      // Výchozí časy OmniRoute jsou pro pomalé cloudy: 80–180 s na první odpověď každého modelu, 600 s
      // ticha uprostřed. Free poskytovatel, který požadavek přijme a mlčí (NVIDIA GLM Flash 8. 11.), tak
      // držel relaci OpenCode minuty ve stavu „pracuje“ – seznam úkolů zamrzl. Krátké limity = rychle další model.
      STREAM_READINESS_TIMEOUT_MS: '30000', // Nemotron Ultra odpověděl i na 177k tokenů do 10 s
      STREAM_READINESS_MAX_TIMEOUT_MS: '45000',
      STREAM_IDLE_TIMEOUT_MS: '90000',
      // FETCH_TIMEOUT_MS = jen čekání na začátek odpovědi (hlavičky). 300 s nechalo NVIDIA DeepSeek V4.1 Flash
      // držet každý krok 110 s, než vrátil 504, a celý tierlist pak narazil na 120 s limit Zdarmy (8. 11.).
      // Tělo odpovědi (dlouhé generování) má vlastní limit, ten zůstává 300 s.
      FETCH_TIMEOUT_MS: '45000',
      FETCH_HEADERS_TIMEOUT_MS: '45000',
      FETCH_BODY_TIMEOUT_MS: '300000',
      // call_logs: výchozí 90 dní. Změřeno 15. 11.: 137 MB JSON artefaktů za den; Zdarma čte jen 24 h (hlídání
      // visení) a 2 h (rychlost), takže 7 dní stačí a disk se nepřeplní.
      CALL_LOG_RETENTION_DAYS: '7',
      OMNIROUTE_AGENT_GOAL_POLICY_ENABLED: 'false', // jinak až 600 s, když v promptu najde „/goal“
    };
  }

  async health() {
    try {
      const r = await fetch(this.url + '/api/monitoring/health', { signal: AbortSignal.timeout(3000) });
      return r.ok;
    } catch { return false; }
  }

  async start() {
    const inst = find();
    if (!inst) throw new Error('OmniRoute není nainstalovaný (npm i -g omniroute)');
    const nd = findNode();
    if (!nd) throw new Error('OmniRoute potřebuje Node.js 22.22+ nebo 24+');
    this.inst = inst;
    this.nodeBin = nd.node;
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.port = (await canListen(this.wantPort)) ? this.wantPort : await freePort();
    if (this.wantPort) this.wantPort = this.port; // při případném restartu držet stejný port
    if (this.dashboard) await this.preseedDashboard();
    const out = fs.openSync(path.join(this.dataDir, 'zdarma-omniroute.log'), 'a');
    // --no-open --no-tray: nástěnka běží, ale OmniRoute sám neotevírá prohlížeč ani nepřidává ikonu do lišty
    const args = [inst.bin, 'serve', ...(this.dashboard ? ['--no-open', '--no-tray'] : ['--headless']), '--port', String(this.port)];
    const child = spawn(nd.node, args, {
      cwd: this.dataDir, env: this.traced(), windowsHide: true, stdio: ['ignore', out, out],
    });
    this.proc = child;
    fs.closeSync(out);
    child.on('exit', (code) => {
      if (this.proc !== child) return; // ukončeno přes stop()
      const wasReady = this.ready;
      this.ready = false;
      this.proc = null;
      this.log(`OmniRoute skončil (${code})`);
      // 8. 11.: agent v OpenCode spustil `taskkill //F //IM node.exe` a zabil i OmniRoute
      if (wasReady && this.onExit) { try { this.onExit(code); } catch {} }
    });
    const t0 = Date.now();
    while (Date.now() - t0 < 90000) {
      if (!this.proc) throw new Error('OmniRoute se nespustil (viz zdarma-omniroute.log)');
      if (await this.health()) break;
      await new Promise((r) => setTimeout(r, 700));
    }
    if (!(await this.health())) { this.stop(); throw new Error('OmniRoute nenaběhl do 90 s'); }
    this.tokenValue = await this.token();
    if (!this.tokenValue) { this.stop(); throw new Error('Nepodařilo se získat přístup k OmniRoute (CLI token)'); }
    await this.api('PUT', '/api/settings', { proxyEnabled: false }).catch(() => {}); // žádné cizí proxy
    // Odmítnutý dotaz (429, limit za minutu) vrátit hned. OmniRoute jinak drží spojení až 90 s, 5× za sebou, a potichu to
    // zkouší znovu: závod to viděl jako mlčící model a místo náhradníka čekal (25. 12. 2026: krok 62 s, protože Gemini
    // vyčerpal tokeny za minutu). ZDARMA_OMNI_WAIT=1 nechá čekání zapnuté.
    if (process.env.ZDARMA_OMNI_WAIT !== '1') await this.api('PATCH', '/api/resilience', { waitForCooldown: { enabled: false } }).catch((e) => this.log('čekání na limit: ' + e.message));
    // Nástěnka na loopbacku: úvodní průvodce a přihlášení přeskočit (OmniRoute poslouchá jen na 127.0.0.1),
    // ať se uživatel dostane rovnou ke správě poskytovatelů – jako po `omniroute setup` bez hesla.
    // Vypnout rozbité no-auth poskytovatele (Cloudflare/DDG chtějí Playwright, UncloseAI zavřelo veřejnou betu).
    if (this.dashboard) {
      await this.api('POST', '/api/settings/require-login', { requireLogin: false }).catch((e) => this.log('require-login: ' + e.message));
      await this.api('PATCH', '/api/settings', {
        setupComplete: true,
        hideNoThinkVariants: true,
        blockedProviders: [
          'cloudflare-playground', 'duckduckgo-web', 'uncloseai',
          'devin-cli-agentic', 'auggie', 'zcode', 'codex-app-server', 'aihorde', 'veoaifree-web',
        ],
      }).catch((e) => this.log('nastavení nástěnky: ' + e.message));
      await this.ensureKey().catch((e) => this.log('api klíč: ' + e.message));
    }
    this.ready = true;
    this.log(`OmniRoute ${inst.version} běží na ${this.url}`);
    return this.port;
  }

  /** Před startem serveru dokončí nastavení nástěnky bez hesla pomocí oficiálního `omniroute setup --non-interactive`. */
  async preseedDashboard() {
    await runAsync(this.nodeBin, [this.inst.bin, 'setup', '--non-interactive'], {
      cwd: this.dataDir, env: this.env(), windowsHide: true, stdio: 'ignore', timeout: 25000,
    });
  }

  /** Získá nebo vytvoří API klíč OmniRoute pro oficiální plugin OpenCode (uložený v DATA_DIR). */
  async ensureKey() {
    if (this.apiKey) return this.apiKey;
    const keyFile = path.join(this.dataDir, 'zdarma-opencode.key');
    try {
      const saved = JSON.parse(fs.readFileSync(keyFile, 'utf8'));
      if (saved?.key && saved?.id) {
        const list = await this.api('GET', '/api/keys');
        const keys = Array.isArray(list) ? list : (list?.keys || list?.data || []);
        if (keys.some((k) => k.id === saved.id)) {
          this.apiKey = saved.key;
          return this.apiKey;
        }
      }
    } catch {}
    const created = await this.api('POST', '/api/keys', { name: 'czek-ai (OpenCode)' });
    const key = created?.key || created?.apiKey?.key || created?.data?.key || null;
    if (key) {
      this.apiKey = key;
      try { fs.writeFileSync(keyFile, JSON.stringify({ id: created.id, key }, null, 2)); } catch {}
    }
    return this.apiKey;
  }

  /** Lokální přístupový token – spočítá ho kód OmniRoute (HMAC machine-id + sůl v DATA_DIR). Jen v paměti. */
  async token() {
    const mod = 'file:///' + path.join(this.inst.root, 'bin', 'cli', 'utils', 'cliToken.mjs').replace(/\\/g, '/');
    const code = `const m = await import(${JSON.stringify(mod)}); process.stdout.write(await m.getCliToken());`;
    const out = await runAsync(this.nodeBin, ['--input-type=module', '-e', code], { env: this.env(), windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], timeout: 30000 });
    const t = out.trim();
    return /^[0-9a-f]{64}$/.test(t) ? t : null;
  }

  /** Počítá volání API během synchronizace (jen pro souhrnný řádek v logu): počet a součet ms na METHOD cesta. */
  async api(method, p, body, timeoutMs) {
    const t0 = Date.now();
    try {
      return await this.request(method, p, body, timeoutMs);
    } finally {
      if (this.stat) {
        const k = method + ' ' + p.split('?')[0].split('/').map((s, i) => (i === 3 && (/\d/.test(s) || s.length >= 20) ? ':id' : s)).join('/');
        const c = this.stat.get(k) || { n: 0, ms: 0 };
        c.n++; c.ms += Date.now() - t0;
        this.stat.set(k, c);
      }
    }
  }

  async request(method, p, body, timeoutMs = 30000) {
    const r = await fetch(this.url + p, {
      method,
      headers: { accept: 'application/json', 'content-type': 'application/json', 'x-omniroute-cli-token': this.tokenValue || '' },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await r.text();
    let data = null;
    try { data = JSON.parse(text); } catch {}
    if (!r.ok) {
      const det = (Array.isArray(data?.error?.details) ? data.error.details : []).map((d) => `${d.field}: ${d.message}`).join('; ');
      throw new Error(`OmniRoute ${method} ${p}: HTTP ${r.status} ${(data?.error?.message || text).slice(0, 200)}${det ? ' (' + det + ')' : ''}`);
    }
    return data;
  }

  stop() {
    this.ready = false;
    const p = this.proc;
    this.proc = null;
    if (!p) return;
    // serve spouští další node (server-ws.mjs) – zabít celý strom, jinak zůstane viset
    if (WIN) spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true });
    else try { process.kill(-p.pid); } catch { try { p.kill(); } catch {} }
    // Child při SIGTERM flushuje stav (SQLite/JSON) – volající, který po stop() hned maže dataDir,
    // u rmSync narazí na ENOTEMPTY (změřeno 6. 12. v testu omni-probe-pause: 2. běh v zátěži spadl).
    // Vrací promise, která vyřeší, když child skutečně skončí (nebo po 3 s); stávající volání ji ignorují.
    return new Promise((resolve) => {
      let t = null;
      const done = () => { if (t) clearTimeout(t); resolve(); };
      if (p.exitCode !== null || p.signalCode !== null) return done();
      t = setTimeout(done, 3000);
      p.once('exit', done);
      p.once('error', done);
    });
  }

  /**
   * Zapíše do OmniRoute poskytovatele, klíče a tierlisty. Idempotentní (uzly/combo Zdarmy se aktualizují,
   * přebytečné se smažou; cizí věci v OmniRoute se nemění).
   */
  sync(o) {
    // Synchronizace mění společné mapy i vzdálené combo. Každá musí doběhnout celá.
    const previous = this.syncQueue || Promise.resolve();
    const result = previous.then(() => this.runSync(o));
    this.syncQueue = result.catch(() => {});
    return result;
  }

  async runSync(o) {
    if (!this.ready) throw new Error('OmniRoute neběží');
    const t0 = Date.now();
    this.stat = new Map();
    try {
      return await this.syncInner(o);
    } finally {
      const all = [...this.stat.values()];
      const n = all.reduce((s, c) => s + c.n, 0);
      const top = [...this.stat.entries()].sort((a, b) => b[1].ms - a[1].ms).slice(0, 6)
        .map(([k, c]) => `${k} ${c.n}× ${(c.ms / 1000).toFixed(1)} s`).join(', ');
      const list = Number.isFinite(o?.listMs) ? `, registry.list ${(o.listMs / 1000).toFixed(1)} s` : '';
      this.log(`sync: ${n} požadavků za ${((Date.now() - t0) / 1000).toFixed(1)} s${list} (${top})`);
      this.stat = null;
    }
  }

  async syncInner({ registry, models, settings }) {
    const usableProv = new Set(models.filter((m) => m.usable).map((m) => m.provider));
    const want = new Map(); // id poskytovatele Zdarmy → { prov, ref (prefix modelu v combo), node | native }
    for (const prov of registry.providers()) {
      const id = prov.p.id;
      if (SKIP.has(id) || !prov.enabled || !usableProv.has(id)) continue;
      if (NATIVE[id] && prov.key) {
        want.set(id, { prov, ref: NATIVE[id], native: NATIVE[id] });
        continue;
      }
      let url;
      try { url = chatUrlOf(prov.p, prov.key); } catch { continue; }
      if (!url) continue;
      const hasClaude = models.some((m) => m.usable && m.provider === id && /claude/i.test(String(m.id || '')));
      const useAnthropic = prov.p.protocol === 'anthropic'
        || (prov.p.custom && hasClaude && await supportsAnthropicMessages(prov.p.baseUrl || url));
      if (useAnthropic) {
        const { baseUrl, chatPath } = splitAnthropicBase(prov.p.baseUrl || url);
        const fallback = splitChatUrl(url);
        // OmniRoute Zod schema nepřijímá apiType: 'messages' (povoluje jen chat|responses|embeddings|audio-*|images-generations) →
        // u anthropic-compatible vynechat apiType. Zároveň držíme fallback na openai-compatible, aby provider nikdy nezmizel.
        want.set(id, {
          prov, ref: PREFIX + id,
          node: { type: 'anthropic-compatible', name: `czek-ai · ${prov.p.name || id}`, prefix: PREFIX + id, baseUrl, chatPath, customHeaders: extraHeaders(prov) },
          fallbackNode: { type: 'openai-compatible', name: `czek-ai · ${prov.p.name || id}`, prefix: PREFIX + id, apiType: 'chat', baseUrl: fallback.baseUrl, chatPath: fallback.chatPath, customHeaders: extraHeaders(prov) },
        });
      } else {
        const { baseUrl, chatPath } = splitChatUrl(url);
        want.set(id, { prov, ref: PREFIX + id, node: { type: 'openai-compatible', name: `czek-ai · ${prov.p.name || id}`, prefix: PREFIX + id, apiType: 'chat', baseUrl, chatPath, customHeaders: extraHeaders(prov) } });
      }
    }
    // Ochrana proti dočasnému výpadku sítě / probuzení notebooku ze spánku:
    // když bylo dřív živých ≥ 3 poskytovatelů a teď se náhle načetl ≤ 1, nemažeme zdravá combo.
    if (process.env.ZDARMA_SYNC_OFFLINE_GUARD !== '0' && (this.lastSync?.providers || 0) >= 3 && want.size <= 1) {
      this.log(`OmniRoute: náhlý pokles poskytovatelů ${this.lastSync.providers}→${want.size} (síť nedostupná / probuzení) → stávající combo zachována`);
      return this.lastSync;
    }
    const prefixes = new Set([...want.values()].filter((w) => w.node).map((w) => w.ref));

    const nodes = (await this.api('GET', '/api/provider-nodes')).nodes || [];
    const conns = (await this.api('GET', '/api/providers')).connections || [];
    this.loadHashes();
    this.nodeToProvider.clear();
    this.customProviders = new Set([...want.values()].filter((w) => w.prov.p.custom).map((w) => w.prov.p.id));
    for (const n of nodes) {
      if (!String(n.prefix || '').startsWith(PREFIX)) continue;
      if (!prefixes.has(n.prefix)) await this.api('DELETE', `/api/provider-nodes/${encodeURIComponent(n.id)}`).catch((e) => this.log(e.message));
    }
    // nativní poskytovatelé OmniRoute (připojení se jménem "zdarma"): přebytečná smazat
    for (const [zid, omniId] of Object.entries(NATIVE)) {
      if (want.has(zid)) continue;
      for (const c of conns.filter((x) => x.provider === omniId && x.name === 'zdarma')) await this.api('DELETE', `/api/providers/${encodeURIComponent(c.id)}`).catch(() => {});
    }
    for (const w of want.values()) {
      const key = w.prov.key || '';
      const provModels = models.filter((m) => m.usable && m.provider === w.prov.p.id && m.tools !== false);
      if (w.native) {
        this.nodeToProvider.set(w.native, w.prov.p.id);
        let conn = conns.find((c) => c.provider === w.native && c.name === 'zdarma');
        if (!conn) {
          conn = (await this.api('POST', '/api/providers', {
            provider: w.native, apiKey: key, name: 'zdarma', proxyEnabled: false,
            providerSpecificData: { importFreeModelsOnly: true, autoSync: true },
          })).connection;
        }
        await this.putConn(conn, key, { importFreeModelsOnly: true, autoSync: true });
        if (Array.isArray(w.prov.p.extraModels) && w.prov.p.extraModels.length) {
          await this.syncProviderModels(w.native, w.prov.p.extraModels);
        }
        continue;
      }
      const prefix = w.ref;
      let node = nodes.find((n) => n.prefix === prefix);
      const nodeType = node?.type || 'openai-compatible';
      const typeChanged = node && nodeType !== w.node.type;
      if (typeChanged) {
        // OmniRoute určuje protokol podle prefixu ID uzlu (anthropic-compatible-* vs openai-compatible-*):
        // při změně typu se starý uzel smaže a založí nový.
        await this.api('DELETE', `/api/provider-nodes/${encodeURIComponent(node.id)}`).catch((e) => this.log(e.message));
        this.log(`OmniRoute: přepínám ${w.prov.p.id} na ${w.node.type} (prompt caching)`);
        node = null;
      }
      const same = node && nodeType === w.node.type && node.baseUrl === w.node.baseUrl && (node.chatPath || '') === (w.node.chatPath || '')
        && JSON.stringify(node.customHeaders || null) === JSON.stringify(w.node.customHeaders);
      if (node && !same) node = (await this.api('PUT', `/api/provider-nodes/${encodeURIComponent(node.id)}`, w.node)).node || node;
      if (!node) {
        try {
          node = (await this.api('POST', '/api/provider-nodes', w.node)).node;
        } catch (e) {
          if (!w.fallbackNode) throw e;
          this.log(`OmniRoute: ${w.prov.p.id} jako ${w.node.type} selhal (${e.message}) → vracím openai-compatible`);
          node = (await this.api('POST', '/api/provider-nodes', w.fallbackNode)).node;
        }
      }
      this.nodeToProvider.set(node.id, w.prov.p.id);
      let conn = conns.find((c) => c.provider === node.id);
      if (!conn) conn = (await this.api('POST', '/api/providers', { provider: node.id, apiKey: key, name: 'zdarma', proxyEnabled: false })).connection;
      await this.putConn(conn, key);
      await this.syncProviderModels(node.id, provModels);
    }
    this.saveHashes();

    // tierlisty → combo (priority) + sjednocené modely napříč poskytovateli → combo (lkgp)
    const combosNow = (await this.api('GET', '/api/combos')).combos || [];
    // OmniRoute can reject a model from its native provider even while our upstream cache still lists it.
    // A provider with an absent/empty live catalog can still be synchronizing. Only reconcile families with evidence.
    const nativePrefixes = new Set([...want.values()].filter((w) => w.native).map((w) => w.ref));
    // Když katalog do 3,5 s nepřijde, platí ten z minula (i přes restart). Dřív se pak bralo, že OmniRoute umí všechno: nabídka
    // skákala mezi 78 a 180 modely, každý skok smazal nebo založil 26 combo a 23 přepsal (20–68 s práce OmniRoute), celý den
    // každých 5–20 minut (záznamy z 24. 12. 2026). Napoprvé se počká déle.
    const known = this.lastCatalog || (this.lastCatalog = this.readCatalog());
    const liveCatalog = nativePrefixes.size
      ? await this.api('GET', '/v1/models', undefined, known.size ? 3500 : 15000).catch(() => null)
      : null;
    const nativeLive = nativeCatalogIndex(liveCatalog, nativePrefixes);
    if (nativeLive.size) { await this.addMissingNative(nativeLive, want, models, settings); this.saveCatalog(nativeLive); }
    else for (const [p, refs] of known) if (nativePrefixes.has(p)) nativeLive.set(p, refs);
    // id combo (UUID) → název: dynamický katalog pluginu posílá jako model id combo, statický název (závod modelů)
    this.comboIdName = new Map(combosNow.filter((c) => c?.id && c?.name).map((c) => [c.id, c.name]));
    const defs = [...tiers.activeTiers(settings).map((d) => d.id), 'auto'];
    this.combos.clear();
    this.comboModels.clear();
    this.comboMeta.clear();
    const wanted = new Set();
    const writes = []; // zápisy combo, až po všech výpočtech (běží souběžně, viz runPool)
    const fresh = []; // nová combo {name, body, sig}: jedním POST /api/combos/import (importCombos)
    // Stejné combo už v OmniRoute je (po restartu Zdarmy je paměť prázdná, combo z minula zůstává):
    // porovná se, co se zapisuje (modely v pořadí, strategie, názvy, limity, config), ne jen otisk.
    // Vrací null, když je combo stejné, jinak krátký důvod rozdílu (jde do logu synchronizace).
    const reasons = [];
    const diffInOmni = (ex, list, meta) => {
      const have = (ex.models || []).map((m) => (typeof m === 'string' ? m : m?.model));
      if (have.length !== list.length) return `počet modelů ${have.length}→${list.length}`;
      const at = have.findIndex((r, i) => r !== list[i]);
      if (at >= 0) return `pořadí od ${at + 1}. (${have[at]} → ${list[at]})`;
      // názvy poskytovatelů v závorce se řadí podle toho, který skončil první (živé skóre) → pořadí v závorce neporovnávat
      const dn = (s) => String(s || '').replace(/\(([^)]*)\)\s*$/, (_, p) => `(${p.split(', ').sort().join(', ')})`);
      if (ex.strategy !== meta.strategy) return `strategie ${ex.strategy}→${meta.strategy}`;
      if (dn(ex.displayName) !== dn(meta.displayName)) return `název „${ex.displayName}“→„${meta.displayName}“`;
      if (meta.description && ex.description !== meta.description) return 'popis';
      if (meta.context_length && ex.context_length !== meta.context_length) return `kontext ${ex.context_length}→${meta.context_length}`;
      const k = Object.entries(meta.config || {}).find(([key, v]) => JSON.stringify(ex.config?.[key]) !== JSON.stringify(v));
      return k ? `config.${k[0]}` : null;
    };
    // Dvě fáze: nejdřív se všechna combo jen zapíšou do baseLists (upsertCombo), pak se JEDNOU načte, co je mrtvé
    // a pomalé (loadSpeed), a teprve potom se pořadí porovná s OmniRoute a zapíše (placeCombo). Dřív se po každém
    // startu skládalo pořadí bez znalosti mrtvých modelů → vrátily se do combo a rebalance je o chvíli později zase
    // vyhodil (2 zápisy na combo a okno, kdy se mrtvý model zase zkoušel).
    const pending = [];
    const upsertCombo = (name, base, meta) => {
      wanted.add(name);
      this.baseLists.set(name, base);
      this.comboMeta.set(name, meta);
      pending.push([name, base, meta]);
    };
    const placeCombo = (name, base, meta) => {
      const arranged = this.arrange(base);
      const list = arranged.map((x) => x.ref);
      const sig = comboSig(list, meta);
      this.comboModels.set(name, arranged.map(({ provider, id }) => ({ provider, id })));
      const ex = combosNow.find((c) => c.name === name);
      const why = ex ? diffInOmni(ex, list, meta) : 'nové';
      if (ex && (this.applied.get(name) === sig || !why)) { this.applied.set(name, sig); return; }
      reasons.push(`${name}: ${why}`);
      const body = {
        name,
        ...(meta.displayName ? { displayName: meta.displayName } : {}),
        ...(meta.description ? { description: meta.description } : {}),
        ...(meta.context_length ? { context_length: meta.context_length } : {}),
        strategy: meta.strategy,
        enabled: true,
        models: list,
        config: meta.config,
      };
      // nová combo jedním importem (níž), změněná po jednom přes PUT
      if (!ex) { fresh.push({ name, body, sig }); return; }
      writes.push(async () => {
        await this.api('PUT', `/api/combos/${encodeURIComponent(ex.id)}`, body);
        this.applied.set(name, sig);
      });
    };

    const allTierDefs = tiers.tierDefs(settings);
    for (const tid of defs) {
      const tDef = allTierDefs.find((d) => d.id === tid);
      const manualKeys = new Set(Array.isArray(tDef?.models) ? tDef.models : []);
      const order = tid === 'auto' ? registry.autoOrder(models) : tiers.order(tid, models, settings, registry);
      const picked = [];
      const seenRef = new Set();
      for (const m of order) {
        const w = want.get(m.provider);
        if (!w || m.tools === false) continue;
        // Vlastní (často placené) API providery (např. Venus) nedávat do free tier combo (zdarma-*),
        // pokud je tam uživatel ručně nepřidal – jinak by se tiše pálil placený kredit a probovala se jejich kvóta.
        if (w.prov.p.custom && !manualKeys.has(`${m.provider}/${m.id}`) && !manualKeys.has(m.key)) continue;
        // OpenCode Zen free modely přes OmniRoute vždy odmítají („Free models work in OpenCode“, 0/28 v živém logu),
        // zatímco přímo v OpenCode (zen-tiers.mjs) fungují na 100 % → do OmniRoute combo patří jen případné placené modely.
        if (m.provider === 'opencode' && /(-free|^big-pickle)$/i.test(String(m.id))) continue;
        const ref = `${w.ref}/${m.id}`;
        if (w.native && !catalogSupportsNative(nativeLive, w.ref, ref)) continue;
        if (seenRef.has(ref)) continue;
        seenRef.add(ref);
        picked.push({ ref, provider: m.provider, id: m.id, context: tiers.knownContext(m) });
      }
      const base = picked.slice(0, 60);
      if (!base.length) continue;
      const name = comboName(tid);
      this.combos.set(tid, name);
      const displayName = tDef ? `Tier · ${tDef.name} (${base.length} modelů)` : `Auto (${base.length} modelů)`;
      upsertCombo(name, base, {
        strategy: 'priority',
        displayName,
        description: 'zdarma-tier',
        // ruční kontext tierlistu platí i tady (stejně jako v UI a v konfiguraci OpenCode)
        context_length: tDef ? tDef.contextOverride || tiers.tierContext(base.map((x) => `${x.provider}/${x.id}`), models) : 96000,
        config: { maxRetries: 0 },
      });
    }

    // Sjednocené modely: každý unikátní model napříč všemi poskytovateli jako jedno combo se strategií lkgp.
    // lkgp drží jednoho poskytovatele (Last Known Good Provider) bez přepínání, dokud nedojdou kredity/limit,
    // a teprve pak přepne na dalšího poskytovatele téhož modelu (a připne se na něj).
    const unitedList = tiers.uniteModels(models, settings, registry);
    const syncedUnited = [];
    const rawIds = new Set();
    const availableRef = (w, m) => {
      const ref = `${w.ref}/${m.id}`;
      return !w.native || catalogSupportsNative(nativeLive, w.ref, ref) ? ref : null;
    };
    for (const m of models) {
      const w = want.get(m.provider);
      if (!w || !m.usable) continue;
      const ref = availableRef(w, m);
      if (ref) rawIds.add(ref);
    }
    this.rawModelIds = [...rawIds];

    for (const u of unitedList) {
      if (!u.usable.length) continue;
      const picked = [];
      const seenRef = new Set();
      for (const m of u.usable) {
        const w = want.get(m.provider);
        if (!w || m.tools === false) continue;
        if (m.provider === 'opencode' && /(-free|^big-pickle)$/i.test(String(m.id))) continue;
        const ref = availableRef(w, m);
        if (!ref || seenRef.has(ref)) continue;
        seenRef.add(ref);
        picked.push({ ref, provider: m.provider, id: m.id, providerName: w.prov.p.name || m.provider });
      }
      if (!picked.length) continue;
      const name = u.slug;
      if (name === 'nemotron-3-ultra-550b') {
        // Na těchto trasách vrací Nemotron vlastní identitu. Ostatní dostupné varianty zůstávají rezervou.
        const verified = (p) => p.provider === 'nvidia' || p.provider === 'openrouter';
        picked.sort((a, b) => Number(verified(b)) - Number(verified(a)));
      }
      if (wanted.has(name)) continue;
      this.combos.set(name, name);
      this.combos.set('united:' + name, name);
      const provNames = picked.map((p) => p.providerName).join(', ');
      const displayName = `${u.title} · ${picked.length}× (${provNames})`.slice(0, 180);
      upsertCombo(name, picked, {
        strategy: name === 'nemotron-3-ultra-550b' ? 'priority' : 'lkgp',
        displayName,
        description: 'zdarma-united',
        context_length: u.context,
        config: { maxRetries: 0, failoverBeforeRetry: true },
      });
      syncedUnited.push({ ...u, combo: name, displayName });
    }
    this.united = syncedUnited;
    try { await this.loadSpeed(); } catch (e) { this.log('rychlost modelů před zápisem combo nejde načíst: ' + e.message); }
    // Sjednocený model, jehož všichni poskytovatelé jsou mrtví (účet bez kreditu, model neexistuje, trvale visí), se do
    // OmniRoute nezapíše a z nabídky zmizí (existující combo smaže úklid níž). 16. 11. uživatel vybral
    // „muse-spark-open-816b“ (jen HuggingFace bez kreditu) a dostal hned chybu 402. Tierlisty zůstávají vždy.
    const deadX = (x) => (this.deadProviders || new Set()).has(x.provider) || (this.deadModels || new Set()).has(`${x.provider}/${x.id}`);
    const hiddenDead = [];
    for (let i = pending.length - 1; i >= 0; i--) {
      const [name, base, meta] = pending[i];
      if (meta.description !== 'zdarma-united' || !base.length || !base.every(deadX)) continue;
      pending.splice(i, 1);
      wanted.delete(name); this.baseLists.delete(name); this.comboMeta.delete(name); this.combos.delete(name); this.combos.delete('united:' + name);
      hiddenDead.push(name);
    }
    if (hiddenDead.length) {
      this.united = this.united.filter((u) => !hiddenDead.includes(u.combo));
      this.log(`OmniRoute: sjednocené modely bez živého poskytovatele skryté (${hiddenDead.length}): ${hiddenDead.slice(0, 12).join(', ')}`);
    }
    // nová instance (restart po pádu) dostane odsunutí z veřejného tierlistu hned, ne až při dalším stažení
    const crowd = require('./publicTier').latest();
    if (crowd) this.crowd = new Set([...crowd].map((k) => this.matchKey(k)));
    for (const p of pending) placeCombo(...p);
    await this.importCombos(fresh, writes);
    await runPool(writes, SYNC_POOL);
    if (fresh.some((c) => c.body.description === 'zdarma-tier')) {
      const { combos = [] } = await this.api('GET', '/api/combos').catch(() => ({}));
      for (const c of combos) if (c?.id && c?.name) this.comboIdName.set(c.id, c.name);
    }
    const out = [...(this.deadProviders || []), ...(this.deadModels || [])];
    if (out.length || this.slow.size || this.flaky?.size) this.log(`OmniRoute: při synchronizaci mimo combo (mrtvé): ${out.join(', ') || 'žádné'}; nespolehlivé: ${[...(this.flaky || [])].join(', ') || 'žádné'}; na konci (pomalé): ${[...this.slow].join(', ') || 'žádné'}; zapsáno combo: ${writes.length}`);
    if (reasons.length) this.log(`OmniRoute: zapsaná combo (${reasons.length}), důvod: ${reasons.slice(0, 8).join(' | ')}${reasons.length > 8 ? ' | …' : ''}`);

    // přebytečná combo smazat souběžně (po skrytí mrtvých sjednocených modelů jich je při 1. startu ~120: po jednom 44 s)
    const orphans = combosNow.filter((c) => (String(c.name).startsWith(COMBO) || c.description === 'zdarma-united' || c.description === 'zdarma-tier') && !wanted.has(c.name));
    await runPool(orphans.map((c) => () => this.api('DELETE', `/api/combos/${encodeURIComponent(c.id)}`).catch(() => {})), 6);
    for (const n of [...this.baseLists.keys()]) if (!wanted.has(n)) { this.baseLists.delete(n); this.applied.delete(n); this.comboMeta.delete(n); }
    this.lastSync = { at: Date.now(), providers: want.size, combos: this.combos.size, united: syncedUnited.length };
    this.log(`OmniRoute: ${want.size} poskytovatelů, ${syncedUnited.length} sjednocených modelů`);
    return this.lastSync;
  }

  /**
   * Klíč a stav připojení zapsat jen při změně. OmniRoute po každém zápisu připojení testuje (požadavek
   * na poskytovatele) a klíč zpět nevydá → pamatuje se otisk toho, co Zdarma zapsala (jen v paměti).
   */
  async putConn(conn, key, providerSpecificData) {
    const hash = require('crypto').createHash('sha256').update(String(key)).digest('hex');
    if (this.keyHashes.get(conn.id) === hash && conn.isActive !== false) return;
    await this.api('PUT', `/api/providers/${encodeURIComponent(conn.id)}`, {
      apiKey: key, isActive: true, proxyEnabled: false,
      ...(providerSpecificData ? { providerSpecificData } : {}),
    });
    this.keyHashes.set(conn.id, hash);
    this.keyHashesDirty = true;
    // nový klíč (dobitý kredit, nový účet): dřívější 401/402/403 tohoto poskytovatele už neplatí
    const zid = this.providerOf(conn.provider);
    if (zid) this.keyChangedAt.set(zid, Date.now());
  }

  /**
   * Otisky zapsaných klíčů přežijí restart appky (soubor vedle dat OmniRoute; jen SHA-256, klíč z něj nejde získat).
   * Bez toho se při každém startu přepsalo všech 12 připojení a OmniRoute každé otestoval dotazem na poskytovatele
   * (změřeno 15. 11.: 12× PUT, 5 s, a 748 řádků connection-test v jeho logu za 5 dní).
   */
  hashFile() { return this.dataDir && path.isAbsolute(this.dataDir) && fs.existsSync(this.dataDir) ? path.join(this.dataDir, 'zdarma-sync.json') : null; }

  loadHashes() {
    if (this.hashesLoaded) return;
    this.hashesLoaded = true;
    try {
      const j = JSON.parse(fs.readFileSync(this.hashFile(), 'utf8'));
      for (const [id, h] of Object.entries(j.keyHashes || {})) if (!this.keyHashes.has(id) && /^[0-9a-f]{64}$/.test(h)) this.keyHashes.set(id, h);
      this.hangMemo = new Map(Object.entries(j.hangs || {}).filter(([, m]) => m && Number.isFinite(m.n) && Number.isFinite(m.last)));
      this.creditMemo = new Map(Object.entries(j.credit || {}).filter(([, t]) => Number.isFinite(t)));
      // pauzy a odsunutí z kontroly zdraví přežijí restart appky (jinak by první kroky po restartu zkoušely modely,
      // které kontrola před chvílí našla mrtvé, než doběhne nová kontrola)
      const now = Date.now();
      // řada 429 (eskalace pauz F23) přežije restart; mimo okno 24 h se zahazuje (počítá se od nuly)
      this.overloadMemo = new Map(Object.entries(j.overload || {}).filter(([, m]) => m && Number.isFinite(m.n) && Number.isFinite(m.last) && now - m.last <= OVERLOAD_MEMO_MS));
      for (const [k, v] of Object.entries(j.probePaused || {})) if (v && v.until > now && !this.probePaused.has(k)) this.probePaused.set(k, v);
      for (const [k, v] of Object.entries({ ...(j.slow || {}), ...(j.probeSlow || {}) })) if (v && v.until > now && !this.probeSlow.has(k)) { this.probeSlow.set(k, { ...v, restored: true }); this.restoredSlow++; }
      for (const [k, t] of Object.entries(j.slowSeen || {})) if (Number.isFinite(t) && now - t < SLOW_SUSPECT_MS) this.slowSeen.set(k, t);
      if (this.restoredSlow) this.log(`kontrola čela: ${this.restoredSlow} pomalých modelů odsunuto z minulého běhu (zdarma-sync.json) – znovu se zkouší až za ${Math.round(SLOW_CHECK_MS / 3600000)} h`);
    } catch {}
  }

  saveHashes() {
    if (!this.keyHashesDirty && !this.slowDirty) return;
    const f = this.hashFile();
    if (!f) return;
    const now = Date.now();
    const live = (m) => Object.fromEntries([...(m || [])].filter(([, v]) => v && v.until > now));
    // on disk keep only streaks from the 2nd 429 on (n=1 is the default and would pause 20 min anyway)
    const overload = Object.fromEntries([...(this.overloadMemo || [])].filter(([, m]) => m && m.n >= 2 && now - m.last <= OVERLOAD_MEMO_MS));
    try { fs.writeFileSync(f, JSON.stringify({ keyHashes: Object.fromEntries(this.keyHashes), hangs: Object.fromEntries(this.hangMemo || []), credit: Object.fromEntries(this.creditMemo || []), overload, probePaused: live(this.probePaused), probeSlow: live(this.probeSlow), slowSeen: Object.fromEntries(this.slowSeen || []) })); this.keyHashesDirty = false; this.slowDirty = false; } catch {}
  }

  /** Zapíše ověřené free modely k poskytovateli v OmniRoute, aby je jeho vlastní směrování auto/coding i combo viděly. */
  async syncProviderModels(omniProviderId, provModels, hashKey = omniProviderId) {
    if (!this.dashboard || !Array.isArray(provModels) || !provModels.length) return;
    const sig = provModels.map((m) => m.id).sort().join('\n');
    if (this.modelHashes.get(hashKey) === sig) return;
    const done = new Set();
    let failed = false;
    // Modely, které OmniRoute už má se stejnými limity, se nepošlou znovu (po restartu je paměť prázdná)
    const have = new Map();
    try {
      const r = await this.api('GET', `/api/provider-models?provider=${encodeURIComponent(omniProviderId)}`);
      for (const m of r?.models || []) have.set(m.id, m);
    } catch {}
    for (const m of provModels.slice(0, 60)) {
      const ctx = m.context || tiers.knownContext(m) || 128000;
      const out = m.maxLen || Math.min(8192, Math.max(1024, Math.floor(ctx / 4)));
      const old = have.get(m.id);
      if (old && old.inputTokenLimit === ctx && old.outputTokenLimit === out) { done.add(m.id); continue; }
      await this.api('POST', '/api/provider-models', {
        provider: omniProviderId, modelId: m.id, modelName: m.name || m.id, isFree: true,
        max_input_tokens: ctx, max_output_tokens: out,
      }).then(() => done.add(m.id), () => { failed = true; });
    }
    if (!failed) this.modelHashes.set(hashKey, sig); // nepovedený zápis → příště znovu
    return done;
  }

  /**
   * Připojení s importFreeModelsOnly zná jen vlastní krátký seznam OmniRoute (23. 12. změřeno: Gemini 4 modely, Groq 4,
   * Mistral 3, NVIDIA 1) a ostatní odmítá („not available in the active live catalog“), i když je klíč umí. Modely, které
   * nám poskytovatel k tomuto klíči opravdu vypsal, se proto zapíšou jako vlastní; OmniRoute je ke svému seznamu přidá.
   * CZEK_NATIVE_MODELS=0 vypne.
   */
  catalogFile() { return this.dataDir && path.isAbsolute(this.dataDir) && fs.existsSync(this.dataDir) ? path.join(this.dataDir, 'omni-catalog.json') : null; }
  /** Poslední katalog nativních poskytovatelů (předpona → množina modelů), prázdný, když ještě žádný není. */
  readCatalog() {
    try { return new Map(Object.entries(JSON.parse(fs.readFileSync(this.catalogFile(), 'utf8'))).map(([p, l]) => [p, new Set(l)])); } catch { return new Map(); }
  }
  saveCatalog(index) {
    this.lastCatalog = new Map([...index].map(([p, refs]) => [p, new Set(refs)]));
    const text = JSON.stringify(Object.fromEntries([...index].sort().map(([p, refs]) => [p, [...refs].sort()])));
    if (text === this.catalogText || !this.catalogFile()) return;
    try { fs.writeFileSync(this.catalogFile(), text); this.catalogText = text; } catch { /* jen zrychlení příštího startu */ }
  }

  async addMissingNative(nativeLive, want, models, settings = {}) {
    if (process.env.CZEK_NATIVE_MODELS === '0' || !this.dashboard) return; // bez dashboardu OmniRoute zápis modelů nemá
    const added = [];
    for (const w of want.values()) {
      const known = w.native && nativeLive.get(w.ref);
      if (!known || w.prov.p.id === 'opencode') continue; // Zen free modely jdou jen přes samotný OpenCode
      const missing = missingNative(known, w.ref, w.prov.p.id, models, chosenKeys(settings));
      if (!missing.length) continue;
      const done = await this.syncProviderModels(w.native, missing, w.native + '+klíč');
      for (const m of missing) if (!done || done.has(m.id)) known.add(`${w.ref}/${m.id}`);
      added.push(`${w.prov.p.id} +${done ? done.size : missing.length}`);
    }
    if (added.length) this.log(`OmniRoute: modely z klíče, které jeho seznam neznal: ${added.join(', ')}`);
  }

  /** Pořadí combo: rychlé v pořadí tierlistu, pomalé za nimi (taky v pořadí tierlistu). */
  arrange(base) {
    const dead = (x) => (this.deadProviders || new Set()).has(x.provider) || (this.deadModels || new Set()).has(`${x.provider}/${x.id}`);
    const isSlow = (x) => this.isSlow(x);
    const limited = (x) => (this.limited || new Set()).has(`${x.provider}/${x.id}`) && !isSlow(x) && !dead(x);
    // nespolehlivé lokálně, nebo podle veřejného tierlistu u mnoha instalací (src/publicTier.js, „dav jen shazuje“)
    const flaky = (x) => ((this.flaky || new Set()).has(`${x.provider}/${x.id}`) || (this.crowd || new Set()).has(`${x.provider}/${x.id}`)) && !isSlow(x) && !dead(x) && !limited(x);
    const ok = (x) => !isSlow(x) && !dead(x) && !limited(x) && !flaky(x);
    // pořadí: fungující → vyčerpaný limit (429) → pomalé. Mrtvé (účet bez kreditu/přístupu, model neexistuje,
    // 2× po sobě visel do limitu 45 s) VEN z combo: na konci se pořád zkoušely, když všechno před nimi selhalo.
    // Živě 13.–14. 11.: NVIDIA DeepSeek V4.1 Flash 14× po 45 s (499), pokaždé když GLM vrátil 529/429 → kroky
    // 100–190 s. Uzdraví se po DEAD_WINDOW_MS (6 h). Kdyby byly mrtvé všechny, zůstanou (tier nesmí být prázdný).
    const alive = [...base.filter(ok), ...base.filter(flaky), ...base.filter(limited), ...base.filter((x) => isSlow(x) && !dead(x))];
    return alive.length ? alive : base.filter(dead);
  }

  /**
   * Mrtví poskytovatelé a modely z posledních DEAD_WINDOW_MS: 401/402/403 = celý účet (HF „402 kredity“
   * platí pro všechny jeho modely, ale OmniRoute zaloguje jen první zkoušený), 404 = ten jeden model.
   * Stačí jedna taková odpověď; uzdraví se, až model/poskytovatel znovu odpoví 2xx.
   */
  deadFrom(rows, now = Date.now(), memo = null, creditMemo = null) {
    const deadProviders = new Set();
    const deadModels = new Set();
    const hangs = new Map(); // klíč → { n: po sobě jdoucích „nezačal odpovídat“ (504/408/499/0 po ≥ 30 s), last, seen }
    // zapamatovaná řada z dřívějška; řádky do času „seen“ už v ní započítané jsou
    if (memo) for (const [k, m] of memo) if (m && m.n >= 2 && now - m.last <= HANG_MEMO_MS) hangs.set(k, { n: m.n, last: m.last, seen: m.last });
    // 402 z dřívějška (řádky už z paměti i z API vypadly): klíč poskytovatele → čas posledního
    const credit = new Map(creditMemo || []);
    const sorted = (Array.isArray(rows) ? rows : []).slice().sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    for (const r of sorted) {
      const t = Date.parse(r?.timestamp);
      if (!Number.isFinite(t) || now - t > HANG_MEMO_MS) continue;
      const prov = this.providerOf(r?.provider) || this.providerOfModel(r?.model);
      if (!prov) continue;
      const key = `${prov}/${r.model || ''}`;
      const st = Number(r.status) || 0;
      if (st >= 200 && st < 300) {
        deadModels.delete(this.matchKey(key)); deadProviders.delete(prov);
        if (credit.get(prov) <= t) credit.delete(prov);
        if (!(hangs.get(key)?.seen >= t)) hangs.delete(key); // úspěch starší než zapamatovaná řada ji neruší
        continue;
      }
      const recent = now - t <= (st === 402 ? CREDIT_WINDOW_MS : DEAD_WINDOW_MS);
      // 403 „token quota is not enough“ (NewAPI/Venus): jen jeden velký dotaz se nevešel do zbývajícího zůstatku
      // (např. zbývá $0.65, Opus chtěl $1.38) – nezabíjet celého poskytovatele na 6 h (levnější modely pořád fungují).
      // z callHist přijde jen příznak (text chyby se neukládá), ze starších řádků API celý text
      const partialBalance = st === 403 && (r.partialBalance === true || PARTIAL_BALANCE_RE.test(String(r.error?.message || r.error || r.error_summary || '')));
      if (partialBalance) continue; // neschovávat ani model ani poskytovatele (menší dotaz / cache / dobití projde)
      if (st === 402) credit.set(prov, Math.max(credit.get(prov) || 0, t));
      if ([401, 402, 403].includes(st)) { if (recent && !(t < (this.keyChangedAt?.get(prov) || 0))) deadProviders.add(prov); }
      else if (st === 404 || (st === 400 && r.routeGone === true)) {
        if (recent) deadModels.add(this.matchKey(key));
      }
      // nezačal odpovídat (NVIDIA DeepSeek V4.1 Flash: 504 po 110 s celé odpoledne; od FETCH_TIMEOUT_MS 45 s ho
      // OmniRoute loguje jako 499 „Request aborted“). Počítá se řada bez úspěchu mezi: přetížený model, který
      // mezitím odpovídá (GLM 4.7 Flash visel 13× za 2 dny, 263× odpověděl), se úspěchem vynuluje.
      else if ([0, 408, 499, 504, 524].includes(st) && (Number(r.duration) || 0) >= 30000) {
        const h = hangs.get(key) || { n: 0, last: 0 };
        if (!(h.seen >= t)) hangs.set(key, { n: h.n + 1, last: Math.max(h.last, t), seen: h.seen });
      }
    }
    for (const [key, h] of hangs) if (h.n >= 2 && now - h.last <= hangDeadMs(h.n)) deadModels.add(this.matchKey(key));
    for (const [prov, t] of credit) {
      if (now - t > CREDIT_WINDOW_MS || t < (this.keyChangedAt?.get(prov) || 0)) credit.delete(prov);
      else deadProviders.add(prov);
    }
    return { deadProviders, deadModels, hangs, credit };
  }

  /**
   * Rychlost modelů z metadat OmniRoute (call_logs přes jeho API): jen model, poskytovatel, trvání,
   * stav a čas – obsah požadavků (requestSummary, error) se nečte ani neukládá.
   * Pomalý = medián úspěšných pokusů > SLOW_MS, nebo aspoň 2 pokusy skončily časovým limitem / 5xx /
   * přerušením a je to aspoň polovina jeho pokusů (za posledních SPEED_WINDOW_MS).
   */
  async speedStats(now = Date.now()) {
    // Bez excludeTests: OmniRoute 3.8.x s excludeTests=1 vrací vždy prázdný seznam (změřeno 15. 11. na replice:
    // 0 řádků, 500 bez parametru). Testovací řádky se vyřadí tady. Řádky Zdarmy jsou v 500 posledních volaních jen
    // za pár hodin, proto se držej v callHist (24 h).
    // první dotaz po startu sahá hlouběji (2000 volání): řada visení se tak pozná i po delší pauze a hned se zapíše
    // do paměti na disku; pak stačí 500 posledních
    const rows = await this.api('GET', `/api/usage/call-logs?limit=${this.speedCalls ? 500 : 2000}`);
    this.speedCalls = (this.speedCalls || 0) + 1;
    const list = Array.isArray(rows) ? rows : [];
    this.callHist ||= new Map();
    for (const r of list) {
      if (!r || isTestRow(r) || !Number.isFinite(Date.parse(r.timestamp))) continue;
      const k = histKey(r);
      const error = typeof r.error === 'string' ? r.error : r.error?.message;
      const routeGone = Number(r.status) === 400 && GONE_RE.test(String(error || ''));
      const partialBalance = Number(r.status) === 403 && PARTIAL_BALANCE_RE.test(String(error || ''));
      this.callHist.set(k, { id: k, timestamp: r.timestamp, provider: r.provider, model: r.model, status: r.status, duration: r.duration, call: r.correlationId || null, routeGone, partialBalance });
    }
    for (const [id, r] of this.callHist) if (!(now - Date.parse(r.timestamp) <= HANG_HISTORY_MS)) this.callHist.delete(id);
    const hist = [...this.callHist.values()];
    this.loadHashes();
    // řádky starší než 24 h z aktuálního dotazu (první dotaz sahá hlouběji) jdou jen do počítání řad visení
    const older = list.filter((r) => r && !isTestRow(r) && Number.isFinite(Date.parse(r.timestamp)) && !this.callHist.has(histKey(r)));
    const dd = this.deadFrom(older.length ? [...older, ...hist] : hist, now, this.hangMemo, this.creditMemo);
    this.deadProviders = dd.deadProviders;
    this.deadModels = dd.deadModels;
    // řady visení (≥ 2) na disk; úspěch nebo stáří je smaže
    const memoNow = new Map([...dd.hangs].filter(([, h]) => h.n >= 2).map(([k, h]) => [k, { n: h.n, last: h.last }]));
    if (JSON.stringify([...memoNow]) !== JSON.stringify([...(this.hangMemo || [])])) { this.hangMemo = memoNow; this.keyHashesDirty = true; this.saveHashes(); }
    if (JSON.stringify([...dd.credit]) !== JSON.stringify([...(this.creditMemo || [])])) { this.creditMemo = dd.credit; this.keyHashesDirty = true; this.saveHashes(); }
    const per = new Map();
    const recent = new Map(); // klíč → { n, fail } za FLAKY_WINDOW_MS
    // diagnostika řádku rebalance: kolik řádků a které poskytovatele nešlo spárovat s uzlem/nativním poskytovatelem
    const diag = { fetched: list.length, tests: list.filter(isTestRow).length, window: 0, byProvider: {}, skipped: {} };
    for (const r of oneResult(hist)) {
      const t = Date.parse(r.timestamp);
      if (!Number.isFinite(t) || now - t > SPEED_WINDOW_MS) continue;
      if (!r.model) continue; // řádek celého combo
      diag.window++;
      diag.byProvider[r.provider] = (diag.byProvider[r.provider] || 0) + 1;
      const up = this.providerOf(r.provider);
      const prov = up || this.providerOfModel(r.model);
      if (!prov) { diag.skipped[r.provider] = (diag.skipped[r.provider] || 0) + 1; continue; } // cizí poskytovatel
      if (!up) diag.recovered = (diag.recovered || 0) + 1; // doklad spárovaný podle jména modelu
      const key = `${prov}/${r.model}`;
      const s = per.get(key) || { n: 0, bad: 0, n429: 0, okMs: [] };
      const status = Number(r.status) || 0;
      // stav 0 do 30 s = rozpracovaný / zdvojený záznam OmniRoute („No HTTP response observed“),
      // nesmí sám o sobě srazit zdravý model v pořadí ani započítat selhání
      if (status === 0 && (Number(r.duration) || 0) < 30000) continue;
      // 499 do 30 s = dotaz zrušil klient: prohraný závod modelů (src/race.js) nebo uživatel zastavil – model za to
      // nemůže. Visení (499 po ≥ 30 s, limit OmniRoute) se počítá dál.
      if (status === 499 && (Number(r.duration) || 0) < 30000) continue;
      // stav 0 = rozpracovaný nebo zdvojený řádek OmniRoute („No HTTP response observed“), visení má vlastní 499/504;
      // 400/413/422 je chyba konkrétního dotazu (moc velký, špatné pole), ne modelu
      if (now - t <= FLAKY_WINDOW_MS && status !== 0 && ![400, 413, 422].includes(status)) {
        // podle klíče v combo: upstream vrací stejný model i bez přípony („…-a55b“ a „…-a55b:free“ u Kilo)
        const fk = this.matchKey(key);
        const f = recent.get(fk) || { n: 0, fail: 0 };
        f.n++;
        if (!(status >= 200 && status < 300)) f.fail++;
        recent.set(fk, f);
      }
      // doklad pro gating kontroly zdraví: úspěšný skutečný krok agenta = model odpovídá (kontrola ho pak nezkouší)
      if (status >= 200 && status < 300) { this.okAt.set(this.matchKey(key), Math.max(this.okAt.get(this.matchKey(key)) || 0, t)); if (!up) diag.okPairs = (diag.okPairs || 0) + 1; }
      // 0 = „No HTTP response observed“ (prohraný závod, zrušený dotaz) → selhání to není
      else if (status === 499 || status >= 500 || [401, 402, 403, 404].includes(status)) { this.failAt.set(this.matchKey(key), Math.max(this.failAt.get(this.matchKey(key)) || 0, t)); if (!up) diag.failPairs = (diag.failPairs || 0) + 1; }
      s.n++;
      if (status === 429) { s.n429++; s.last429 = Math.max(s.last429 || 0, t); }
      if (status >= 200 && status < 300) s.okMs.push(Number(r.duration) || 0);
      // 401/402/403/404 = trvale nedostupný pro tenhle účet (NVIDIA Kimi „404 for account“, HF „402 kredity“):
      // jinak by se zkoušel na začátku každého požadavku. 429 je dočasný limit, ten se nepočítá.
      else if (status === 0 || status === 499 || status >= 500 || [401, 402, 403, 404].includes(status)) s.bad++;
      per.set(key, s);
    }
    const slow = new Map();
    // Vyčerpaný limit: aspoň LIMITED_MIN pokusů a LIMITED_SHARE z nich 429. Živě 8. 11. na Mid:
    // Codestral 45/53 × 429, Gemma 35/35 → každý krok agenta je zkoušel první a když Codestral
    // výjimečně prošel, model se uprostřed úkolu měnil (Kilo → Codestral → OVH → Kilo…).
    this.limited = new Set();
    this.limitedAt = new Map(); // klíč → poslední 429 (kontrola zdraví zkusí model v limitu znovu po LIMIT_REPROBE_MS)
    for (const [key, s] of per) {
      const sorted = s.okMs.slice().sort((a, b) => a - b);
      const medianMs = sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : null;
      const slowByMedian = s.okMs.length >= SLOW_MIN_SAMPLES && medianMs > SLOW_MS;
      if (slowByMedian || (s.bad >= 2 && s.bad / s.n >= 0.5)) slow.set(key, { medianMs, bad: s.bad, n: s.n });
      else if (s.n >= LIMITED_MIN && s.n429 / s.n >= LIMITED_SHARE) {
        // obnovený limit: novější úspěch (kontrola zdraví nebo krok agenta) než poslední 429 → už ne „limit“.
        // 26. 11.: Kilo ERNIE odpovídal 200 za 0,85 s a byl dál v „limitu“ (14. místo) – okno 2 h, nikdo ho nezkusil.
        const mk = this.matchKey(key);
        if ((this.okAt.get(mk) || this.okAt.get(key) || 0) > (s.last429 || 0)) continue;
        this.limited.add(mk);
        this.limitedAt.set(mk, Math.max(this.limitedAt.get(mk) || 0, s.last429 || 0));
      }
    }
    this.flaky = new Set();
    this.flakyInfo = new Map();
    const slowKeys = new Set([...slow.keys()].map((x) => this.matchKey(x)));
    for (const [k, f] of recent) {
      // jen selhání a žádná odpověď → odsunout hned po prvním (model, o kterém za půl hodiny víme jen to, že
      // neodpověděl, nemá být v čele; v čele zůstanou ty s odpovědí nebo zatím nezkoušené)
      const onlyFails = f.fail >= 1 && f.fail === f.n;
      if (!(onlyFails || (f.n >= FLAKY_MIN && f.fail / f.n >= FLAKY_SHARE)) || slowKeys.has(k) || this.limited.has(k)) continue;
      this.flaky.add(k);
      this.flakyInfo.set(k, f);
    }
    this.speedDiag = diag;
    return slow;
  }

  /**
   * Zdarma id poskytovatele pro řádek OmniRoute (uzel nebo nativní jméno). Když mapa uzlů řádek nezná
   * (sync se nedokončil, nativní poskytovatel ještě nezapsán), spadne se na NATIVE nebo na jméno z combo;
   * jinak null (počítá se do „nespárované“, nikdy se tiše nevynechá).
   */
  providerOf(node) {
    if (!node) return null;
    const m = this.nodeToProvider.get(node);
    if (m) return m;
    for (const [zid, omniId] of Object.entries(NATIVE)) if (omniId === node) return zid;
    if (Object.prototype.hasOwnProperty.call(NATIVE, node)) return node;
    for (const base of this.baseLists.values()) if (base.some((x) => x.provider === node)) return node;
    return null;
  }

  /** Klíč Zdarmy z řádku měření → klíč v combo (upstream může vracet model bez prefixu poskytovatele). */
  /**
   * Poskytovatel podle jména modelu, když OmniRoute hlásí uzel, který mapa uzlů nezná (sync nedokončen, uzel přidaný
   * ručně). Bez toho se řádky skutečných kroků agenta zahodí a gating nevidí, že model selhal. Stejné id u víc
   * poskytovatelů → null (nehádat). Smyčka Strata, kolo 27.
   */
  providerOfModel(model) {
    if (!model || process.env.ZDARMA_MODEL_FALLBACK === '0') return null;
    const m = String(model).toLowerCase();
    const strip = (x) => x.replace(/:[a-z0-9-]+$/, '');
    const bare = strip(m);
    const hits = new Set();
    for (const base of this.baseLists.values()) {
      for (const x of base) {
        const id = String(x.id).toLowerCase();
        if (id === m || strip(id) === bare || id.endsWith('/' + m) || strip(id).endsWith('/' + bare)) hits.add(x.provider);
      }
    }
    return hits.size === 1 ? [...hits][0] : null;
  }

  matchKey(key) {
    const [prov, ...rest] = key.split('/');
    const model = rest.join('/').toLowerCase();
    for (const base of this.baseLists.values()) {
      const hit = base.find((x) => x.provider === prov && (x.id.toLowerCase() === model || x.id.toLowerCase().endsWith('/' + model)));
      if (hit) return `${hit.provider}/${hit.id}`;
    }
    // druhý pokus bez přípony („…-a55b:free“ v combo, upstream v odpovědi vrací „…-a55b“ – Kilo, OpenRouter)
    const strip = (s) => s.replace(/:[a-z0-9-]+$/, '');
    const bare = strip(model);
    for (const base of this.baseLists.values()) {
      const hit = base.find((x) => { const id = strip(x.id.toLowerCase()); return x.provider === prov && (id === bare || id.endsWith('/' + bare)); });
      if (hit) return `${hit.provider}/${hit.id}`;
    }
    return key;
  }

  /**
   * Pomalé modely na konec combo, ostatní v pořadí tierlistu. Do OmniRoute se zapisuje jen při změně
   * pořadí. Vrací { slow: [klíče], changed: počet přepsaných combo }.
   */
  /**
   * Stav klíčů (služba kontroly klíčů): OmniRoute si u každého připojení drží výsledek testu, poslední chybu
   * a pauzu po limitu. S test=true každé připojení s klíčem znovu ověří (jeho /api/providers/:id/test,
   * levný dotaz bez generování) a přidá využití za 24 h z call_logs. Klíče samotné se nečtou ani nevrací.
   * @returns {Promise<Array<{provider:string,name:string,ok:boolean,status:string,error:string,lastTested:string|null,limitedUntil:string|null,calls24h:number,ok24h:number,limited24h:number}>>}
   */
  async keyHealth({ test = false } = {}) {
    if (!this.ready) return [];
    let conns = (await this.api('GET', '/api/providers?limit=500')).connections || [];
    conns = conns.filter((c) => c.authType !== 'oauth' && this.nodeToProvider.has(c.provider));
    if (test) {
      for (const c of conns) await this.api('POST', '/api/providers/' + encodeURIComponent(c.id) + '/test', {}).catch(() => {});
      conns = ((await this.api('GET', '/api/providers?limit=500')).connections || []).filter((c) => c.authType !== 'oauth' && this.nodeToProvider.has(c.provider));
    }
    const use = new Map();
    try {
      const rows = await this.api('GET', '/api/usage/call-logs?limit=1000');
      const since = Date.now() - 24 * 3600e3;
      const mapped = (Array.isArray(rows) ? rows : []).filter((r) => r && !isTestRow(r) && Date.parse(r.timestamp) > since)
        .map((r) => ({ ...r, call: r.correlationId || r.correlation_id || null }));
      for (const r of oneResult(mapped)) {
        const id = this.providerOf(r?.provider);
        if (!id) continue;
        const s = Number(r.status) || 0;
        const dur = Number(r.duration) || 0;
        if ((s === 0 || s === 499) && dur < 30000) continue; // prohraný závod / zrušený dotaz není selhání klíče
        const u = use.get(id) || { calls: 0, ok: 0, limited: 0 };
        u.calls++; if (s >= 200 && s < 300) u.ok++; if (s === 429) u.limited++;
        use.set(id, u);
      }
    } catch {}
    return conns.map((c) => {
      const id = this.nodeToProvider.get(c.provider);
      const u = use.get(id) || { calls: 0, ok: 0, limited: 0 };
      const st = String(c.testStatus || c.test_status || '');
      const err = String(c.lastError || c.last_error || '').slice(0, 200);
      const bad = /unauthor|invalid|expired|forbidden|error|fail/i.test(st) || /\b(401|403)\b|invalid api key|unauthorized/i.test(err);
      return { provider: id, name: c.name || '', ok: !bad, status: st, error: bad ? err || st : '', lastTested: c.lastTested || c.last_tested || null, limitedUntil: c.rateLimitedUntil || c.rate_limited_until || null, calls24h: u.calls, ok24h: u.ok, limited24h: u.limited };
    });
  }

  /** Načte měření (speedStats) a nastaví this.slow / deadProviders / deadModels / limited pro arrange(). */
  async loadSpeed() {
    const measured = await this.speedStats();
    this.slow = new Set();
    this.slowInfo = new Map();
    for (const [k, info] of measured) { const key = this.matchKey(k); this.slow.add(key); this.slowInfo.set(key, info); }
  }

  async rebalance() {
    if (!this.ready || !this.baseLists.size) return { slow: [...this.slow], changed: 0 };
    await this.loadSpeed();
    let combosNow = null;
    let changed = 0;
    for (const [name, base] of this.baseLists) {
      const arranged = this.arrange(base);
      const list = arranged.map((x) => x.ref);
      const meta = this.comboMeta.get(name) || { strategy: 'priority', config: { maxRetries: 0 } };
      const sig = this.applied.get(name)?.startsWith('{')
        ? comboSig(list, meta)
        : list.join('\n');
      if (sig === this.applied.get(name)) continue;
      combosNow ||= (await this.api('GET', '/api/combos')).combos || [];
      const ex = combosNow.find((c) => c.name === name);
      if (!ex) continue;
      await this.api('PUT', `/api/combos/${encodeURIComponent(ex.id)}`, {
        name,
        ...(meta.displayName ? { displayName: meta.displayName } : {}),
        ...(meta.description ? { description: meta.description } : {}),
        ...(meta.context_length ? { context_length: meta.context_length } : {}),
        strategy: meta.strategy,
        enabled: true,
        models: list,
        config: meta.config,
      });
      this.applied.set(name, sig);
      this.comboModels.set(name, arranged.map(({ provider, id }) => ({ provider, id })));
      changed++;
    }
    // nespárované řádky (poskytovatel bez uzlu a bez nativního jména) jen když nějaké jsou – řádek zůstane krátký
    const sk = Object.entries(this.speedDiag?.skipped || {});
    const skipped = sk.length ? `, řádků ${this.speedDiag.fetched}, nespárované: ${sk.map(([k, v]) => `${k} ${v}`).join(', ')}` : '';
    if (changed) this.log(`OmniRoute: nespolehlivé za spolehlivé (${[...(this.flaky || [])].map((k) => `${k} ${this.flakyInfo.get(k).fail}/${this.flakyInfo.get(k).n}`).join(', ') || 'žádné'}), pomalé na konec (${[...this.slow].join(', ') || 'žádné'}), limit 429 (${[...(this.limited || [])].join(', ') || 'žádné'}), mrtvé (${[...(this.deadProviders || [])].join(', ')} ${[...(this.deadModels || [])].join(', ')}), přepsáno combo: ${changed}${skipped}`);
    return { slow: [...this.slow], changed };
  }

  /** Které combo obslouží požadovaný model Zdarmy (tierlist / auto), jinak null. */
  comboFor(requested) { return this.ready ? this.combos.get(requested) || null : null; }

  /** Hlavičky odpovědi OmniRoute → klíč modelu Zdarmy (prov/model). Streamy s nástroji je nemají → null. */
  modelKeyFrom(headers, combo) {
    const node = headers.get('x-omniroute-provider');
    const model = headers.get('x-omniroute-model');
    const prov = node && this.nodeToProvider.get(node);
    if (prov && model) return `${prov}/${model}`;
    return model ? this.keyForModel(combo, model) : null;
  }

  /**
   * Závodníci pro závod modelů (src/race.js): prvních `n` modelů combo v aktuálním pořadí (mrtvé venku, nespolehlivé,
   * vyčerpané a pomalé vzadu), každý od jiného poskytovatele – stejný poskytovatel by si limit dělil (Z.ai dovolí jen
   * 1 souběžný dotaz) a padl by se stejnou chybou. Přednost mají i různé modely: bench 20. 11. – všichni tři byli
   * Nemotron 3 Ultra (Kilo, OpenRouter, NVIDIA) a když byl přetížený sám model, čekalo se 15,9 s.
   * Pořadí výběru: spolehlivý a nový model → spolehlivý → nespolehlivý a nový model → ostatní.
   * Vrací řetězce modelů pro OmniRoute (jako v combo); [] = nezávodit.
   */
  raceCandidates(comboName, n, racers = n, inputTokens = 0, skill = null) {
    const base = this.baseLists.get(comboName) || this.baseLists.get(this.comboIdName?.get(comboName));
    if (!base || !base.length || !(n >= 2)) return [];
    // model v pauze OmniRoute by OmniRoute odmítl hned (429 model_cooldown) – ani jako náhradník (syncCooldowns)
    // směrovače nástrojů (…/toolcall) z uložených combo a seznamů z minula: k práci agenta nejsou (~128 tokenů výstupu, živý test 10. 12.)
    // obor rozdělané práce (src/modelSkills.js) → nejvhodnější modely tieru dopředu ještě před výběrem čela RACE_TOP
    let arranged = require('./modelSkills').order(this.arrange(base).filter((x) => !this.isPaused(x) && !/\/toolcall(:free)?$/i.test(String(x.id))
      && (!inputTokens || !x.context || x.context >= inputTokens + 1024)), skill);
    // Co o modelech ví závod (race.voice): mlčící až za ostatní. 26. 12. 2026 držela v tieru Max místa NVIDIA qwen4 a inkling, které
    // se za večer neozvaly ani jednou, živé modely Kila zůstaly venku a kroky trvaly 10–25 s, kdykoli vedoucí zpomalil.
    const voice = process.env.ZDARMA_RACE_VOICE !== '0' && this.voice ? (x) => this.voice(x.ref) || {} : () => ({});
    // Kdo má pauzu nebo mu dotaz nevejde, místo nedostane (závod by ho vyškrtl až potom a zbylo by jich míň); s pauzou jde za všechny.
    const out0 = arranged.filter((x) => { const v = voice(x); return v.until > Date.now() || (inputTokens && inputTokens * 3.2 >= (v.max ?? Infinity)); });
    if (out0.length && out0.length < arranged.length) arranged = arranged.filter((x) => !out0.includes(x)); else out0.length = 0;
    const quiet = new Set(arranged.filter((x) => voice(x).quiet).map((x) => x.ref));
    if (quiet.size) arranged = [...arranged.filter((x) => !quiet.has(x.ref)), ...arranged.filter((x) => quiet.has(x.ref))];
    const bad = (x) => quiet.has(x.ref) || (this.flaky || new Set()).has(`${x.provider}/${x.id}`) || (this.crowd || new Set()).has(`${x.provider}/${x.id}`) || (this.limited || new Set()).has(`${x.provider}/${x.id}`) || this.isSlow(x);
    // stejný model u různých poskytovatelů: „nvidia/nemotron-3-ultra-550b-a55b:free“ = „nemotron-3-ultra-550b-a55b“
    const fam = (x) => String(x.id).toLowerCase().split('/').pop().replace(/:[a-z-]+$/, '');
    const out = []; const provs = new Set(); const fams = new Set();
    // Gemini má limity na model, ne na účet: druhý Flash-Lite je nejlepší náhradník, když první vyčerpá tokeny za minutu
    const lane = (x) => (x.provider === 'gemini' && /flash-lite/i.test(String(x.id)) ? x.ref : x.provider);
    const pick = (list, max, reliableOnly = false) => {
      for (const [reliable, newModel] of reliableOnly ? [[true, true], [true, false]] : [[true, true], [true, false], [false, true], [false, false]]) {
        for (const x of list) {
          if (out.length >= max) return;
          if (provs.has(lane(x)) || bad(x) === reliable || (newModel && fams.has(fam(x)))) continue;
          provs.add(x.provider); provs.add(lane(x)); fams.add(fam(x)); out.push(x.ref);
        }
      }
    };
    // Závodníci (první RACE_N) jen ze špičky tieru: vítězí ten, kdo ZAČNE první, a model hlouběji v tieru je slabší
    // nebo pomalý v generování. Bench 20. 11. (4. běh): diverzita sahala hluboko, vyhrál Mistral Large 4 (začal za
    // 2,5 s, zbytek odpovědi 6,5 min a přerušení) → 4/15 testů. Náhradníci za vypadlé smějí i níž (jako combo).
    // Závodníci jen SPOLEHLIVÍ (ne nespolehlivý / limit 429 / pomalý): živě 20. 11. večer byl Kimi K3.1 Pro (NVIDIA,
    // „pomalý“) v 57 závodech a ani jednou nezačal – jen dotaz navíc (a kvóta NVIDIA) v každém kroku. Nespolehliví
    // smějí jen jako náhradníci za vypadlé. Když spolehlivý není žádný, závodí první jako dřív.
    pick(arranged.slice(0, RACE_TOP), Math.min(n, racers), true);
    pick(arranged, n);
    // smějí závodit všichni spolehliví z prvních RACE_TOP (vychladlého závodníka v src/race.js nahradí další z nich);
    // napřed oni, za nimi náhradníci. out.racers = kolik prvních smí závodit (src/race.js)
    const top = new Set(arranged.slice(0, RACE_TOP).filter((x) => !bad(x)).map((x) => x.ref));
    const eligible = out.filter((r) => top.has(r));
    const sorted = [...eligible, ...out.filter((r) => !top.has(r))];
    out.splice(0, out.length, ...sorted);
    out.racers = eligible.length || Math.min(racers, out.length); // žádný spolehlivý → závodí první jako dřív
    // málo poskytovatelů (ostatní v pauze/mrtví) → na konec i druhý a třetí model téhož poskytovatele jako náhradník,
    // až do požadovaného součtu (A3, IT 3). Živě 9.–10. 12. (zavod-steps.json, 971 kroků): velikost poolu se rovná
    // počtu poskytovatelů s živým modelem (jeden model na poskytovatele) a ve 66 % závodů bylo jen 2–3 modely; po jejich
    // selhání celé combo (150–200 s). Náhradník smějí být i nespolehlivé/limitované/pomalé – arrange() už vyhodilo
    // mrtvé a v pauze. Z.ai zůstává venku (1 souběžný dotaz). Kill switch ZDARMA_RACE_DEEPRES=0 = staré chování
    // (nejvýš 3, jen spolehlivé, jeden navíc na poskytovatele).
    // Aspoň dva náhradníci, kteří se v posledních hodinách opravdu ozvali, i když jsou od poskytovatele, který už závodí.
    if (n > racers) {
      const top = out.slice(0, out.racers), live = arranged.filter((x) => voice(x).live && x.provider !== 'zai' && !bad(x)).map((x) => x.ref);
      const have = out.filter((r) => live.includes(r) && r !== top[0]).length;
      const add = live.filter((r) => !out.includes(r)).slice(0, Math.max(0, 2 - have));
      if (add.length) { const rest = out.slice(out.racers); const k = out.racers; out.splice(0, out.length, ...[...top, ...rest.filter((r) => live.includes(r)), ...add, ...rest.filter((r) => !live.includes(r))].slice(0, n)); out.racers = k; }
    }
    const deepRes = process.env.ZDARMA_RACE_DEEPRES !== '0';
    const second = new Set(); // staré chování: jeden navíc na poskytovatele
    const extra = new Map();  // deepRes: nejvýš dva navíc na poskytovatele
    for (const x of arranged) {
      if (out.length >= (deepRes ? n : Math.min(n, 3))) break;
      if (out.includes(x.ref) || x.provider === 'zai') continue; // Z.ai: 1 souběžný dotaz
      if (deepRes) {
        const c = extra.get(x.provider) || 0;
        if (c >= 2) continue;
        extra.set(x.provider, c + 1);
      } else {
        if (second.has(x.provider) || bad(x)) continue;
        second.add(x.provider);
      }
      out.push(x.ref);
    }
    for (const x of out0.filter((y) => voice(y).until > Date.now()).slice(0, 3)) out.push(x.ref); // až zbude jen mlčící model, zkusí se krátce odložené
    // pořadí = pořadí průchodů (v každém pořadí combo): závodí prvních n, další jsou náhradníci (src/race.js)
    return out.length >= 2 ? out : [];
  }

  /**
   * Kontrola zdraví po startu: na prvních `k` modelů každého combo (jen tierlisty, kde se pracuje) pošle jeden drobný
   * dotaz (max_tokens 1) přes OmniRoute. Odpovědi 402/404/429 OmniRoute zapíše do historie volání, ze které rebalance
   * pozná mrtvé poskytovatele/modely (402 = celý účet bez kreditu na 72 h) a pauzy → nefunkční modely jdou z čela pryč
   * dřív, než na ně narazí první krok agenta. 22. 11. 2026: na čisté instalaci závod zkoušel HF bez kreditu (402) a
   * vyčerpané kvóty (429) v prvních krocích (docs/research/2026-11-22-claude-e2e). Stojí k drobných dotazů na combo.
   * Volá se až po sync(): baseLists plní sync, dřív je kontrola tichá no-op (0 modelů). 22. 11. 2026: strop
   * 20 s / 4 souběžné → 10 s / 12. Deterministický mock s 18 head modely: 39.7 s → 12.6 s
   * (docs/research/loop-czek-perf/results/probeheads-mock-2026-11-22.json); na skutečné instalaci 12 head modelů
   * za 10.0 s, vypadlé modely v závodě 3 → 1, median czasu závodu 7.1 s → 2.5 s, max 46.1 s → 6.4 s,
   * 15/15 testů stále pass (docs/research/loop-czek-perf/results/probe-ab-summary-2026-11-22.json). Pomalé,
   * kteří odpovědí, se stropem 10 s ztratí jen pro první krok – rebalance je pozná z historie volání OmniRoute.
   */
  // Souběžnost 12 (smyčka Strata, kolo 13, mock 18 modelů): 20 s / 4 → 39,7 s, 20 s / 12 → 22,5 s se stejně
  // nalezenými mrtvými. Strop 10 s → 12,6 s, ale pomalé živé modely (12–18 s) by vypadli z čela – proto druhá
  // round jen pro modely, které do 10 s ne odpověděly (slowPass na pozadí, startup neblokuje).
  // k = RACE_TOP + PROBE_RESERVE: i náhradníci závodu (src/race.js RESERVE 4). 22. 11.: Gemini 3 Flash (8. v pořadí)
  // vracel 429 „cooling down“ jako náhradník v každém běhu, kontrola prvních 6 ho nikdy neviděla.
  async probeHeads({ k = RACE_TOP + PROBE_RESERVE, combos = ['max', 'high', 'unlimited'].map(comboName),
    timeoutMs = Number(process.env.ZDARMA_PROBE_TIMEOUT_MS || 10000),
    slowTimeoutMs = Number(process.env.ZDARMA_PROBE_SLOW_TIMEOUT_MS || 25000),
    concurrency = Number(process.env.ZDARMA_PROBE_POOL || 12), force = false } = {}) {
    if (!this.ready) return { probed: 0, spanMs: 0 };
    const key = this.apiKey || await this.ensureKey().catch(() => null);
    if (!key) return { probed: 0, spanMs: 0 };
    const refs = new Map(); // ref OmniRoute → { provider, id } (pauza se zapisuje klíč Zdarmy)
    // gating: čerstvý doklad odpovědi (kontrola nebo krok agenta) a žádné novější selhání → model se teď nezkouší
    // (force = ruční „Zkontrolovat modely“ / kontrola po průvodci: vždy všechny)
    const freshMs = force ? 0 : Number(process.env.ZDARMA_PROBE_FRESH_MS ?? PROBE_FRESH_MS);
    const skipMax = Number(process.env.ZDARMA_PROBE_SKIP_MAX ?? PROBE_SKIP_MAX);
    const nowGate = Date.now();
    let skipped = 0;
    // Ve třídě (30 instalací na jedné IP) by kontroly samy vyčerpaly sdílený limit poskytovatelů bez klíče (26. 11.: až 7
    // dotazů na Kilo za kolo × 30 = víc než 200/h). Proto nejvýš PROBE_SHARED_MAX na takového poskytovatele za kolo.
    // malý denní příděl nebo skoro vyčerpaný limit → na pozadí mu dotazy nebrat (src/idleChecks.js, spare)
    const saved = (x) => { try { return !force && !!this.probeSpare?.(`${x.provider}/${x.id}`); } catch { return false; } };
    const sharedUsed = new Map();
    const sharedFull = (x) => IP_SHARED.has(x.provider) && (sharedUsed.get(x.provider) || 0) >= PROBE_SHARED_MAX;
    const takeShared = (x) => { if (IP_SHARED.has(x.provider)) sharedUsed.set(x.provider, (sharedUsed.get(x.provider) || 0) + 1); };
    // (napřed, aby jim strop sdílené IP nezabraly modely z čela – návrat špičkového modelu má přednost)
    // Modely v limitu stojí za fungujícími, takže je kontrola čela nezkouší a nový úspěch, který by limit zrušil, nemá
    // odkud přijít (okno 2 h). Proto i ty, jejichž poslední 429 je starší než LIMIT_REPROBE_MS (hodinové limity se
    // obnovují dřív), nejvýš LIMIT_PROBE_MAX na kolo.
    let limitRetry = 0;
    const isCustomProv = (p) => !!(this.customProviders && this.customProviders.has(p));
    for (const name of combos) {
      for (const x of this.baseLists.get(name) || []) {
        if (x.provider === 'opencode' || isCustomProv(x.provider) || limitRetry >= LIMIT_PROBE_MAX || refs.has(x.ref) || this.isPaused(x) || sharedFull(x) || saved(x)) continue;
        const mk = this.matchKey(`${x.provider}/${x.id}`);
        const at = this.limitedAt?.get(mk);
        if (!this.limited?.has(mk) || !at || nowGate - at < LIMIT_REPROBE_MS) continue;
        refs.set(x.ref, x); limitRetry++; takeShared(x);
      }
    }
    for (const name of combos) {
      const base = this.baseLists.get(name);
      if (!base?.length) continue;
      for (const x of this.arrange(base).filter((y) => y.provider !== 'opencode' && !isCustomProv(y.provider) && !this.isPaused(y)).slice(0, k)) {
        if (refs.has(x.ref) || sharedFull(x) || saved(x)) continue;
        const kk = `${x.provider}/${x.id}`;
        if (freshMs > 0) {
          const alt = this.matchKey(kk);
          const ks = alt === kk ? [kk] : [kk, alt];
          const ok = Math.max(...ks.map((q) => this.okAt.get(q) || 0));
          const fail = Math.max(...ks.map((q) => this.failAt.get(q) || 0));
          const streak = (this.skipStreak.get(kk) || 0) + 1;
          if (ok && nowGate - ok < freshMs && fail <= ok && streak <= skipMax) { this.skipStreak.set(kk, streak); skipped++; continue; }
          this.skipStreak.set(kk, 0);
        }
        refs.set(x.ref, x); takeShared(x);
      }
    }
    if (!refs.size) {
      if (skipped) { this.log(`kontrola zdraví: čelo tierů má čerstvý doklad odpovědi (< ${Math.round(freshMs / 60000)} min) → 0 dotazů, vynecháno ${skipped}`); return { probed: 0, spanMs: 0, skipped }; }
      this.log('kontrola zdraví: tierlisty ještě nejsou složeny (probeHeads volána před sync) → 0 modelů');
      return { probed: 0, spanMs: 0 };
    }
    const results = {};
    const why = {}; // tělo ne-200 odpovědi (max 300 znaků) – podle něj se 400 rozliší od mrtvého modelu
    const t0 = Date.now();
    await runPool([...refs.keys()].map((ref) => async () => {
      const r = await this.probeModel(ref, key, timeoutMs);
      results[ref] = r.status;
      if (r.status !== 200 && r.body) why[ref] = r.body;
      const x = refs.get(ref);
      if (x) {
        const kk = `${x.provider}/${x.id}`;
        if (r.status === 200) { this.okAt.set(kk, Date.now()); this.skipStreak.set(kk, 0); this.overloadMemo.delete(kk); const mk = this.matchKey(kk); if (this.limited?.delete(mk)) this.limitedAt?.delete(mk); } else this.failAt.set(kk, Date.now());
      }
    }), concurrency).catch(() => {});
    const bad = Object.entries(results).filter(([, s]) => s !== 200);
    const spanMs = Date.now() - t0;
    const timeouts = bad.filter(([, s]) => s === 0).length;
    // Ochrana proti výpadku sítě / probuzení ze spánku: když selžou úplně všechny dotazy a ≥ 80 % jsou timeouty,
    // nejde o výpadek 17 poskytovatelů najednou, ale o odpojenou síť → žádné pauzy modelů ani eskalace.
    if (process.env.ZDARMA_PROBE_OFFLINE_GUARD !== '0' && refs.size >= 4 && bad.length === refs.size && timeouts / refs.size >= 0.8) {
      this.log(`kontrola zdraví: všech ${refs.size} dotazů vypršelo za ${spanMs} ms (${timeouts}× timeout – síť nedostupná / probuzení) → pauzy modelů nenastavovány`);
      return { checked: refs.size, ok: 0, bad: bad.length, spanMs, local: 0, offline: true };
    }
    // Selhání, která OmniRoute nezapisuje do cooldownů (timeout, většina 429): bez lokalní pauzy je syncCooldowns()
    // nevidí a mrtvý model se vrátí do čela combo i do závodu. Timeout dostává jen krátkou pauzu – slowPass
    // rozhodne, jest model jen pomalý (→ konec combo) nebo skutečně mrtvý (→ dlouhá pauza).
    let local = 0;
    let renewed = 0;
    let freeClass = 0; // třída pauz :free modelů (free-models-per-day) – musí se uložit i bez per-model pauzy (soudce IT 51)
    if (process.env.ZDARMA_PROBE_PAUSE !== '0') {
      const now = Date.now();
      for (const [ref, status] of bad) {
        const x = refs.get(ref); if (!x) continue;
        const kk = `${x.provider}/${x.id}`;
        // timeout u modelu, o kterém 2. kolo už ví, že je jen pomalý: pauza by ho vyřadila i jako náhradníka (60 s výpadek
        // každé kolo kontroly) → jen obnovit odsun na konec combo (smyčka Strata, kolo 21)
        if (status === 0 && process.env.ZDARMA_PROBE_SLOW_RENEW !== '0' && (this.slow.has(kk) || now - (this.slowSeen.get(kk) || 0) < SLOW_SUSPECT_MS)) {
          const prevS = this.probeSlow.get(kk);
          const untilS = now + PROBE_SLOW_MS;
          if (!prevS || prevS.until < untilS) this.probeSlow.set(kk, { until: untilS, ms: prevS?.ms ?? 0, renewed: true });
          this.slowDirty = true; renewed++;
          continue;
        }
        // 404 nebo 400 „model/funkce u poskytovatele už není“ (OmniRoute live catalog / NVIDIA Function Not found) = dlouhá pauza (12 h):
        // dřív 404 dostávalo jen 30 min (REPROBE_MS) → mrtvý model se zkoušel 48× denně (27.–28. 12.: nvidia/nemotron-3-ultra-550b-a55b)
        const gone = status === 404 || (status === 400 && GONE_RE.test(why[ref] || ''));
        // F24: 429/529 s limit upstream poolu (gemma na OpenRouter, „rate-limited upstream") – model může být
        // zdravý, limituje sdílený pool poskytovatele. Jen příznak pro důvod pauzy; řada eskaluje stejně.
        const upstream = (status === 429 || status === 529) && !FREE_QUOTA_RE.test(why[ref] || '') && UPSTREAM_LIMIT_RE.test(why[ref] || '');
        // Dlouhotrvající 429/529 (F23 – zai vrací přetížení jako 429 i 529, code 1305) escaluj podle řady po sobě
        // jdoucích 429/529 z kontroly (overloadMemo): provider přetížený hodiny a dál se nedostává dotazu každých 30 min.
        // Denní free kvóta je limit účtu → mimo řadu (pauza do resetu).
        let pauseMs = gone ? PROBE_GONE_MS : status === 0 ? TIMEOUT_PAUSE_MS : (PROBE_PAUSE_MS[status] ?? 5 * 60 * 1000);
        let nOver = 0;
        if ((status === 429 || status === 529) && !gone && process.env.ZDARMA_PROBE_429_ESCALATE !== '0' && !FREE_QUOTA_RE.test(why[ref] || '')) {
          const m = this.overloadMemo.get(kk);
          const okT = Math.max(this.okAt.get(kk) || 0, this.okAt.get(this.matchKey(kk) || kk) || 0);
          const alive = m && now - m.last <= OVERLOAD_MEMO_MS && !(okT > m.last); // úspěch od poslední 429/529 řadu přeruší
          nOver = alive ? m.n + 1 : 1;
          this.overloadMemo.set(kk, { n: nOver, last: now });
          this.keyHashesDirty = true;
          if (nOver >= 3) pauseMs = PROBE_429_MAX_MS;
          else if (nOver === 2) pauseMs = PROBE_429_STREAK2_MS;
          this.log(`kontrola čela: ${ref} – ${nOver}. ${status} po sobě → pauza ${Math.round(pauseMs / 60000)} min${upstream ? ' (limit upstream poskytovatele)' : ''}`);
        }
        const until = now + pauseMs;
        const prev = this.probePaused.get(kk);
        if (prev && prev.until >= until) continue;
        this.probePaused.set(kk, { until, status, ref, since: prev?.since ?? now, ...(gone ? { gone: true } : {}), ...(nOver ? { over: nOver } : {}), ...(upstream ? { upstream: true } : {}) });
        local++;
      }
      // 429 „free-models-per-day“ je limit celého OpenRouter účtu (50 free requestů/den, reset 00:00 UTC), ne modelu:
      // 20min pauza na jednom :free modelu jen přesune kontrolu na další :free model, který spadne na stejný limit
      // (log uživatele 5. 12.: 34× takový 429 za den). Stejně jako v závodě (coolClass v src/race.js): po prvním
      // takovém 429 vyřadíme kontrolu až do resetu ze všech openrouter :free modelů. ZDARMA_PROBE_FREE_PAUSE=0
      // vypne (A/B: test/omni-probe-free-quota.js).
      if (process.env.ZDARMA_PROBE_FREE_PAUSE !== '0' && bad.some(([ref, status]) => status === 429 && FREE_QUOTA_RE.test(why[ref] || ''))) {
        const until = nextUtcMidnight();
        let n = 0;
        for (const base of this.baseLists.values()) for (const x of base) {
          if (x.provider !== 'openrouter' || !/:free$/i.test(x.id)) continue;
          const kk = `${x.provider}/${x.id}`;
          const prev = this.probePaused.get(kk);
          if (prev && prev.until >= until) continue;
          this.probePaused.set(kk, { until, status: 429, ref: x.ref, since: prev?.since ?? now, freeQuota: true });
          n++;
        }
        if (n) { freeClass = n; this.log(`kontrola zdraví: OpenRouter free-models-per-day (limit účtu) → všech ${n} openrouter :free modelů do pauzy do resetu ${new Date(until).toISOString()}`); }
      }
    }
    // Třída pauz musí být uložená samostatně: i kdyby v tomhle kole nevznikla žádná per-model pauza
    // (local=0), bez tohoto saveHashes by freeQuota pauzy po restartu zmizly a kontrola by znovu padala na limit účtu.
    if (local || freeClass) this.keyHashesDirty = true;
    if (local || renewed || freeClass) this.saveHashes();
    const timedOut = bad.filter(([, s]) => s === 0).map(([ref]) => ref);
    // Druhá round na pozadí: startup nesmí chekat 25 s na visící modely. Promise je uložen, aby test/ladění
    // mohl `await omni.slowPassing`.
    this.slowPassing = timedOut.length && slowTimeoutMs > 0
      ? this.slowPass(timedOut, refs, key, slowTimeoutMs, concurrency).catch((e) => this.log(`slowPass: ${e.message}`))
      : null;
    // 400, které zůstalo i po druhém pokusu: vypsat, co model odpověděl – bez těla se z logu nedá poznat, jestli
    // jde o neplatný model (404), vyčerpaný limit (429) nebo jen o tvar požadavku (400).
    const bad400 = bad.filter(([, s]) => s === 400);
    if (bad400.length) this.log(`kontrola zdraví: 400 i po druhém pokusu (max_tokens 64): ${bad400.slice(0, 4).map(([r]) => `${r} „${(why[r] || '').slice(0, 120)}“`).join(', ')}${bad400.length > 4 ? ` … +${bad400.length - 4}` : ''}`);
    this.log(`kontrola zdraví: ${Object.keys(results).length} modelů z čela tierů za ${spanMs} ms, nefunkční ${bad.length}${bad.length ? ` (${bad.map(([r, s]) => `${r} ${s || 'timeout'}`).join(', ')})` : ''}${local ? `, lokalní pauza ${local} modelů` : ''}${renewed ? `, pomalých znovu na konec ${renewed}` : ''}${skipped ? `, vynecháno s čerstvým dokladem ${skipped}` : ''}${timedOut.length ? `, druhá round: ${timedOut.length} modelů do 25 s` : ''}`);
    return { probed: Object.keys(results).length, spanMs, results, probePaused: local, renewed, skipped, timedOut: timedOut.length };
  }

  /** Jeden probe dotaz: { status, ms } – status 0 = žádná odpověď do stropu (timeout/abort). */
  /**
   * Nová combo jedním požadavkem POST /api/combos/import (mode merge) místo POST /api/combos po jednom.
   * OmniRoute zápisy combo řadí za sebe: 160 combo po jednom 13,0 s, importem 0,17 s, uložená pole stejná 160/160
   * (docs/research/2026-11-25-startup/import-check.js). Co import nezaloží (chyba, přeskočené jméno), jde postaru
   * do `writes` jako POST po jednom. ZDARMA_COMBO_IMPORT=0 = vždy po jednom.
   */
  async importCombos(fresh, writes) {
    if (!fresh.length) return;
    const one = (f) => async () => { await this.api('POST', '/api/combos', f.body); this.applied.set(f.name, f.sig); };
    if (fresh.length < 2 || process.env.ZDARMA_COMBO_IMPORT === '0') { for (const f of fresh) writes.push(one(f)); return; }
    let created = new Set();
    try {
      const r = await this.api('POST', '/api/combos/import', { combos: fresh.map((f) => f.body), mode: 'merge' });
      created = new Set(r?.created || []);
    } catch (e) { this.log(`OmniRoute: hromadný import combo selhal (${String(e.message).slice(0, 160)}), zapisuji po jednom`); }
    for (const f of fresh) {
      if (created.has(f.name)) this.applied.set(f.name, f.sig);
      else writes.push(one(f));
    }
    if (created.size) this.log(`OmniRoute: nová combo importem ${created.size}/${fresh.length}`);
  }

  // Dotaz kontroly STREAMUJE a měří čas do prvního smysluplného tokenu (obsah, uvažování nebo volání nástroje), pak
  // spojení zavře – stejně jako krok závodu (src/race.js). Port ze smyčky Strata (loop/czek-perf, kola 37–42):
  // kontrola na celou odpověď odsouvala modely, které agentovi odpovídají hned (Kilo Nemotron 3.5 Super VL bez streamu
  // 10 s, první token 0,6 s; docs/research/2026-11-25-probe-concurrency). maxTokens 16, ne 1: OpenRouter přes OmniRoute
  // na max_tokens 1 neodpoví vůbec (30 s ticho i místo 429), od 8 výš vrátí skutečný stav.
  // ZDARMA_PROBE_STREAM=0 = postaru (celá odpověď) pro A/B.
  async probeOnce(ref, key, ms, { maxTokens = PROBE_MAX_TOKENS, content = 'Reply with OK.' } = {}) {
    const t = Date.now();
    const stream = String(process.env.ZDARMA_PROBE_STREAM ?? '1') !== '0';
    try {
      const r = await fetch(`${this.url}/v1/chat/completions`, {
        method: 'POST', signal: AbortSignal.timeout(ms),
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}`, ...(stream ? { accept: 'text/event-stream' } : {}) },
        body: JSON.stringify({ model: ref, messages: [{ role: 'user', content }], max_tokens: maxTokens, stream }),
      });
      const status = r.status;
      // Tělo jen u chyby: u 400 je to jediná stopa, proč model „nefunguje“ (log jinak ukáže jen číslo).
      if (status !== 200) {
        const body = (await r.text().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 300);
        return { status, ms: Date.now() - t, body };
      }
      // bez streamu, nebo poskytovatel vrátil celé JSON místo SSE: celá odpověď = obsah
      if (!stream || !/event-stream/.test(String(r.headers.get('content-type') || ''))) {
        await r.arrayBuffer().catch(() => {});
        return { status, ms: Date.now() - t, body: null, firstToken: true };
      }
      const reader = r.body?.getReader?.();
      if (!reader) { await r.arrayBuffer().catch(() => {}); return { status, ms: Date.now() - t, body: null, firstToken: true }; }
      let buf = '';
      let finish = null;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += Buffer.from(value).toString('utf8');
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          let j = null; try { j = JSON.parse(payload); } catch { continue; }
          if (j?.error) { try { reader.cancel(); } catch {} return { status: Number(j.error.code) || 502, ms: Date.now() - t, body: String(j.error.message || '').slice(0, 300) }; }
          finish = j?.choices?.[0]?.finish_reason || finish;
          const d = j?.choices?.[0]?.delta || j?.choices?.[0]?.message || j?.delta || j;
          if (!d) continue;
          const hit = (Array.isArray(d.tool_calls) && d.tool_calls.length)
            || ['content', 'reasoning_content', 'reasoning'].some((k) => typeof d[k] === 'string' && d[k].trim());
          if (hit) { try { reader.cancel(); } catch {} return { status: 200, ms: Date.now() - t, body: null, firstToken: true }; }
        }
      }
      // Stream skončil bez obsahu = model neodpovídá (kontrola i slowPass hodnotí stav, proto ne 200).
      // „length“ je výjimka: skryté uvažování spotřebovalo celý strop kontroly, model žije.
      if (finish === 'length') return { status, ms: Date.now() - t, body: null, firstToken: false };
      return { status: 502, ms: Date.now() - t, body: 'prázdná odpověď (stream skončil bez obsahu)', firstToken: false };
    } catch { return { status: 0, ms: Date.now() - t, body: null }; } // strop před prvním tokenem
  }

  /**
   * Kontrola jednoho modelu: drobný dotaz, a když vrátí 400, ještě jednou s normálním stropem výstupu.
   * 400 na „max_tokens: 1“ znamená, že model odmítá TVAR kontroly (reasoning modely potřebují víc výstupních
   * tokenů), ne že je mrtvý: 23. 11. na Windows hlásila kontrola 400 u nvidia/nemotron-3-ultra-550b-a55b, přitom
   * v téže relaci vyhrál 31 kroků (docs/research/2026-11-23-self-report/report-2026-11-23d-live-0.15.40.md).
   * Falešná pauza pak na 5 min vyhodila nejsilnější model z čela tieru i ze závodu.
   */
  async probeModel(ref, key, ms) {
    const first = await this.probeOnce(ref, key, ms);
    if (first.status !== 400 || GONE_RE.test(first.body || '')) return first;
    const second = await this.probeOnce(ref, key, ms, { maxTokens: 64, content: 'OK' });
    return { ...second, firstStatus: first.status, firstBody: first.body };
  }

  /**
   * Druhá round pro modely, které se neozvaly do fast stropu (10 s). Odpovědí-li do 25 s, nejsou mrtvé –
   * jen pomalé: se demotí na konec combo (coverage zůstává, závod je nechá jako náhradníka), místo pauzy,
   * která by je vyřadila i z combo. Mrtvé dostává pauzu podle PROBE_PAUSE_MS. Náklad: každý model se zkouší
   * nanejvys jednou za SLOW_CHECK_MS (2 h) – kontrola čela tak nenásobí dotazy do Zdarmy.
   */
  async slowPass(refList, refs, key, slowTimeoutMs, concurrency) {
    const now = Date.now();
    const due = [];
    for (const ref of refList) {
      const x = refs.get(ref); if (!x) continue;
      const kk = `${x.provider}/${x.id}`;
      if (now - (this.slowChecked.get(kk) || 0) < SLOW_CHECK_MS) continue;
      this.slowChecked.set(kk, now);
      due.push([ref, x, kk]);
    }
    if (!due.length) return { checked: 0, slow: 0 };
    let slow = 0;
    await runPool(due.map(([ref, x, kk]) => async () => {
      const r = await this.probeModel(ref, key, slowTimeoutMs);
      if (r.status === 200) {
        this.probePaused.delete(kk);
        // syncCooldowns() kopíruje probePaused do this.paused – bez vymazání kopie by model zůstal „v pauze“
        // i po demotion (60 s) a combo by ho nepustil ani jako náhradníka.
        if (String(this.paused.get(kk)?.reason || '').startsWith('kontrola čela')) { this.paused.delete(kk); this.pausedSince.delete(kk); }
        this.probeSlow.set(kk, { until: Date.now() + PROBE_SLOW_MS, ms: r.ms });
        this.okAt.set(kk, Date.now()); // pomalý, ale odpovídá
        this.slowSeen.set(kk, Date.now());
        slow++;
      } else {
        const until = Date.now() + (PROBE_PAUSE_MS[r.status] ?? 5 * 60 * 1000);
        const prev = this.probePaused.get(kk);
        if (!prev || prev.until < until) this.probePaused.set(kk, { until, status: r.status, ref, since: prev?.since ?? Date.now() });
      }
    }), concurrency).catch(() => {});
    this.keyHashesDirty = true; this.saveHashes();
    if (slow) this.log(`kontrola čela tierů (2. round): ${slow} modelů odpovědělo až po fast probe → odsun na konec combo, ne pauza`);
    return { checked: due.length, slow };
  }

  /** Pomalý model: z historie volání (this.slow) nebo z 2. round kontroly čela (this.probeSlow). */
  isSlow(x, now = Date.now()) {
    const kk = `${x.provider}/${x.id}`;
    return this.slow.has(kk) || (this.probeSlow.get(kk)?.until || 0) > now;
  }

  /** Je model ({provider, id} Zdarmy) teď v pauze – OmniRoute nebo kontrola čela tierů? */
  isPaused(x, now = Date.now()) {
    const kk = `${x.provider}/${x.id}`;
    return Math.max(this.paused.get(kk)?.until || 0, this.probePaused.get(kk)?.until || 0) > now;
  }

  /** Jsou v pauze všechny modely combo (např. sjednocené combo modelu s viděním u více poskytovatelů)? */
  comboPaused(name, now = Date.now()) {
    const base = this.baseLists.get(name);
    return !!(base && base.length && base.every((x) => this.isPaused(x, now)));
  }

  /**
   * Po 401 od JEDNOHO modelu, který chce přihlášení, označí OmniRoute celé připojení bez klíče za „expired“ a všechny
   * jeho modely pak vrací 401 do dalšího testu připojení. Živě 10. 12.: kontrola čela zkusila kilo/recursive/flint-v1.1
   * (21:24) → celé Kilo mrtvé, i beam-contributor s odpovědí za 2 s; ruční test připojení ho hned oživil.
   * Model, který přihlášení chtěl, jde na 7 dní do pauzy a připojení se znovu otestuje (levný test bez generování).
   * Jiné chyby klíče (neplatný, prošlý) se neřeší. Vrací { healed, paused }.
   */
  async healExpired(now = Date.now()) {
    const conns = (await this.api('GET', '/api/providers?limit=500'))?.connections || [];
    const bad = conns.filter((c) => c.id && String(c.testStatus || c.test_status) === 'expired' && SIGN_IN_RE.test(String(c.lastError || c.last_error || ''))
      && now - (this.healedAt?.get(c.id) || 0) >= HEAL_EVERY_MS);
    if (!bad.length) return { healed: 0, paused: [] };
    const rows = await this.api('GET', '/api/usage/call-logs?limit=300').catch(() => []);
    const paused = [];
    let healed = 0;
    for (const c of bad) {
      for (const r of Array.isArray(rows) ? rows : []) {
        if (r?.connectionId !== c.id || Number(r.status) !== 401 || !r.model || !SIGN_IN_RE.test(String(r.error || ''))) continue;
        const prov = this.nodeToProvider.get(r.provider) || r.provider;
        const key = `${prov}/${r.model}`;
        if ((this.probePaused.get(key)?.until || 0) > now) continue;
        const ref = `${NATIVE_IDS.has(r.provider) || !this.nodeToProvider.has(r.provider) ? r.provider : PREFIX + prov}/${r.model}`;
        this.probePaused.set(key, { until: now + SIGN_IN_PAUSE_MS, status: 401, ref, since: now });
        paused.push(key);
      }
      (this.healedAt ||= new Map()).set(c.id, now);
      try {
        const t = await this.api('POST', '/api/providers/' + encodeURIComponent(c.id) + '/test', {});
        if (t?.valid !== false) healed++;
      } catch (e) { this.log(`OmniRoute: připojení nejde znovu otestovat: ${e.message}`); }
    }
    if (paused.length) { this.keyHashesDirty = true; this.saveHashes(); }
    if (healed || paused.length) this.log(`OmniRoute: připojení označené za neplatné kvůli modelu s přihlášením → znovu otestováno (${healed}), bez přihlášení nejde: ${paused.join(', ') || '?'}`);
    return { healed, paused };
  }

  /**
   * Pauzy modelů, které teď drží OmniRoute (GET /api/resilience/model-cooldowns: provider = id uzlu, model,
   * remainingMs, reason) → this.paused (klíč Zdarmy prov/model). Pauzu, kterou czek-ai vidí déle než reprobeMs,
   * v OmniRoute smaže (model se zkusí znovu). Vrací { paused, reprobed }.
   */
  async syncCooldowns(now = Date.now()) {
    const j = await this.api('GET', '/api/resilience/model-cooldowns');
    const items = Array.isArray(j?.items) ? j.items : [];
    const next = new Map();
    const reprobe = new Map(); // klíč → { provider (uzel OmniRoute), model }
    for (const it of items) {
      const rem = Number(it?.remainingMs) || 0;
      if (!it?.model || !it.provider || rem <= 0) continue;
      const prov = this.nodeToProvider.get(it.provider) || it.provider;
      const key = `${prov}/${it.model}`;
      // model tak, jak ho dostává OmniRoute (combo, závod, řádky volání): nativní poskytovatel „gemini/…“, uzel „z-ovh/…“
      const ref = `${NATIVE_IDS.has(it.provider) || !this.nodeToProvider.has(it.provider) ? it.provider : PREFIX + prov}/${it.model}`;
      const since = this.pausedSince.get(key) ?? now;
      if (!this.pausedSince.has(key)) {
        this.pausedSince.set(key, since);
        if (rem > PAUSE_LOG_MS) this.log(`OmniRoute: ${key} v pauze ${Math.round(rem / 3600000)} h (${it.reason || '?'}, do ${new Date(now + rem).toISOString()}) – czek-ai ho do závodu nedá, znovu zkusí za ${Math.round(this.reprobeMs / 60000)} min`);
      }
      if (prov !== 'opencode' && now - since >= this.reprobeMs) { reprobe.set(key, { provider: it.provider, model: it.model }); continue; }
      const until = now + rem;
      const prev = next.get(key);
      if (prev && prev.until >= until) continue;
      next.set(key, { ref, until, reason: String(it.reason || ''), since, failures: Number(it.failureCount) || 0, reprobeAt: until > since + this.reprobeMs ? since + this.reprobeMs : null });
    }
    for (const [key, x] of reprobe) {
      try {
        await this.api('DELETE', '/api/resilience/model-cooldowns', x);
        this.log(`OmniRoute: pauza ${key} smazána po ${Math.round(this.reprobeMs / 60000)} min – model se zkusí znovu`);
      } catch (e) { this.log(`OmniRoute: pauzu ${key} nejde smazat: ${e.message}`); }
      this.pausedSince.delete(key);
      next.delete(key);
    }
    for (const key of [...this.pausedSince.keys()]) if (!next.has(key) && !reprobe.has(key)) this.pausedSince.delete(key); // vypršela / restart OmniRoute
    // selhání z probeHeads, která OmniRoute do cooldownů nezapisuje (timeout, většina 429): pauza musí survive
    // i přes `this.paused = next`, jinak se mrtvý model vrátí do čela combo i do závodu
    let fromProbe = 0;
    for (const [key, p] of this.probePaused) {
      if (p.until <= now) { this.probePaused.delete(key); continue; }
      const cur = next.get(key);
      if (cur && cur.until >= p.until) continue; // OmniRoute pauza je delší, ta stačí
      // řada eskalace (over ≥ 2) musí být i v důvodu: monitor a úplný log rozliší první 20min pauzu od
      // 2h/12h (soudce IT 62). over=1 zůstává holý tvar („kontrola čela (429)“) – prefix startsWith platí.
      // freeQuota (429 free-models-per-day = limit celého účtu do resetu 00:00 UTC) se od přechodného 429
      // přetížení liší: monitor musí uživateli říct, že nejde o výpadek modelu, ale o denní kvótu (soudce IT 66).
      // upstream (F24, IT 68): „rate-limited upstream" = limit sdíleného poolu poskytovatele (gemma na OpenRouter)
      // – model může být zdravý; monitor musí odlišit i tenhle důvod od přetížení modelu (F23).
      // gone (IT 72): model u poskytovatele už není (400 „not available in the active live catalog“) → 12h pauza;
      // bez tohohle propisu se ztrácel v holém „kontrola čela (400)“ a monitor neřekl, proč je model pryč na 12 h.
      next.set(key, { ref: p.ref, until: p.until, reason: `kontrola čela (${p.status || 'timeout'}${p.gone ? ', model zmizel z katalogu' : ''}${p.freeQuota ? ', denní free kvóta' : ''}${p.upstream ? ', upstream limit' : ''}${p.over >= 2 ? `, ${p.over}. po sobě` : ''})`, since: p.since, failures: 0, reprobeAt: null });
      fromProbe++;
    }
    for (const [key, s] of this.probeSlow) if (s.until <= now) this.probeSlow.delete(key); // demotion expires
    for (const [key, t] of this.slowSeen) if (now - t > SLOW_SUSPECT_MS) this.slowSeen.delete(key); // doklad pomalosti stárne
    this.paused = next;
    this.pausedAt = now;
    return { paused: next.size, reprobed: [...reprobe.keys()], fromProbe };
  }

  /** Název modelu z odpovědi (pole "model") → klíč Zdarmy podle seznamu combo. */
  keyForModel(combo, model) {
    if (!model) return null;
    const list = this.comboModels.get(combo) || [];
    const m = String(model).toLowerCase();
    const hit = list.find((x) => x.id.toLowerCase() === m) || list.find((x) => x.id.toLowerCase().endsWith('/' + m) || m.endsWith('/' + x.id.toLowerCase()));
    return hit ? `${hit.provider}/${hit.id}` : null;
  }
}

module.exports = { OmniRoute, find, findPlugin, findNode, setLocal, splitChatUrl, comboName, PREFIX, NATIVE, isTestRow, nativeCatalogIndex, catalogSupportsNative, missingNative };
