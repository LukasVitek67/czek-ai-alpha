'use strict';
const I18N = require('./i18n');
const COACHING = require('./coaching');
// Zápis poskytovatele "zdarma" do globální konfigurace OpenCode (~/.config/opencode/opencode.json).
// API klíče se do OpenCode nekopírují: zůstávají šifrované ve Zdarmě a doplňuje je proxy.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

// Stejně jako OpenCode: globální konfigurace v $XDG_CONFIG_HOME/opencode, jinak ~/.config/opencode.
// (OPENCODE_CONFIG_DIR je u OpenCode jen další vrstva navíc, nenahrazuje globální konfiguraci.)
const CONFIG_DIR = () => process.env.OPENCODE_CONFIG_DIR
  || path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'opencode');
const CONFIG_FILE = () => path.join(CONFIG_DIR(), 'opencode.json');
const DATA_DIR = () => process.env.OPENCODE_DATA_DIR
  || path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'opencode');
const AUTH_FILE = () => path.join(DATA_DIR(), 'auth.json');
const PLUGIN_DIR = () => path.join(CONFIG_DIR(), 'plugins', 'omniroute');
const { knownContext, tierContext, uniteModels } = require('./tiers');
const { applyCommands } = require('./commands');

// Kontext, který OpenCode vidí u auto combo OmniRoute (auto/coding, auto/fast). OmniRoute u nich hlásí kontext
// největšího kandidáta (auto/coding 1 050 000), OpenCode pak sám nezkracuje nikdy a dotaz přeteče u člena se
// 128k (0.15.6: Z.ai GLM 4.5 Flash na 98,7k). Stejně jako vlastní combo zdarma-* (96 000): OpenCode zkracuje
// od 96 000 − min(výstup, 32 000), tedy dřív, než to člen se 128k odmítne. Guard (přetečení → summarize) zůstává záloha.
const AUTO_CONTEXT = 96000;
const AUTO_MARK = '/*czek-auto-context-3*/';
// Claude 5.5+ přes OmniRoute plugin: dřív měl z-venus/claude-opus-5-6 jen max_output_tokens 8192 a combo 96k
// kontext (compaction každých ~8 kroků). 32 000 = 4× víc místa než 8192 (stejně jako čisté OpenCode), přitom
// bezpečné i pro NewAPI/Venus balance pre-check.
const CLAUDE_55_PLUGIN_OUT = 32000;
const CLAUDE_55_CTX = 200000;
// Claude 5.5+ (Opus 5.5/5.6, Sonnet 5.5/5.6, Haiku 5.5+): thinking counts toward max_tokens;
// Anthropic recommends 128,000 for agentic coding (claude.dev/blog/getting-the-most-out-of-opus-5-6/).
const CLAUDE_55_PLUS_RE = /claude[-_](?:(?:opus|sonnet|haiku|fable|mythos)[-_])?(?:5[._-](?:[5-9]|\d{2,})|(?:[6-9]|\d{2,})(?:[._-]\d+)?)(?=$|[^0-9])/i;
const claude55Out = (id) => (CLAUDE_55_PLUS_RE.test(String(id || '')) ? 128000 : null);
// Výstup: plugin u combo hlásí MINIMUM přes všechny členy (zdarma-unlimited: 60 členů, 35 z HuggingFace s 8192),
// OpenCode pak posílá max_tokens 8192. Se zapnutým uvažováním (reasoning_effort medium) to nestačí: 14. 11. krok
// spotřeboval všech 8192 tokenů na uvažování a skončil „length“ bez nástroje. Čisté OpenCode s jedním modelem
// dává 32 000. OmniRoute si požadovaný výstup sám sníží na strop konkrétního modelu (enforceOutputTokenBudget,
// maxOutputTokenCap), takže vyšší hodnota u combo nic nerozbije. 16 000 = 2× víc místa a zkracování kontextu
// (kontext − výstup) se posune jen z 87 800 na 80 000 tokenů.
const COMBO_OUTPUT = 16000;
const KEEP_RECENT = 6000;
// Model na titulky relací a drobnosti (small_model): tier Low (malé rychlé modely, řídí ho czek-ai). Dřív auto/fast.
const SMALL_MODEL = 'opencode-omniroute/zdarma-low';
// Výchozí model nových relací: tier Max (řídí ho czek-ai: mrtvé a nespolehlivé modely ven). Dřív auto/coding – combo
// OmniRoute, které czek-ai neřídí. Změřeno 19. 11. (těžší úloha, 15 testů): tier Max 15/15 za 120 s.
const DEFAULT_MODEL = 'opencode-omniroute/zdarma-max';
// Zastropuje kontext modelů auto/* v obou místech, kde plugin vrací katalog (hook provider.models i config shim).
const AUTO_CLAMP_FN = `function czekClampAuto(models) { ${AUTO_MARK}
  const c55Re = ${CLAUDE_55_PLUS_RE.toString()};
  for (const [key, m] of Object.entries(models || {})) {
    if (!m || !m.limit) continue;
    const auto = /(^|\\/)auto(\\/|$)/.test(key);
    if ((auto || /(^|\\/)zdarma-/.test(key)) && !(m.limit.output >= ${COMBO_OUTPUT})) m.limit.output = ${COMBO_OUTPUT};
    if (c55Re.test(key)) {
      if (!(m.limit.output >= ${CLAUDE_55_PLUGIN_OUT})) m.limit.output = ${CLAUDE_55_PLUGIN_OUT};
      if (!(m.limit.context >= ${CLAUDE_55_CTX})) m.limit.context = ${CLAUDE_55_CTX};
      continue;
    }
    if (!auto) continue;
    if (!(m.limit.context > 0) || m.limit.context > ${AUTO_CONTEXT}) m.limit.context = ${AUTO_CONTEXT};
    if (m.limit.input > ${AUTO_CONTEXT}) m.limit.input = ${AUTO_CONTEXT};
  }
  return models;
}
`;

// Kopie pluginu nesmí záviset na balíku @opencode-ai/plugin. OpenCode si ho do konfigurační složky doinstaluje
// samo, ale na čistém profilu až během první instance; když se import nepovede (15. 11. na kopii celé appky:
// „Cannot find package '@opencode-ai/plugin'“ při KAŽDÉM načtení instance až do restartu serveru), není žádný
// poskytovatel a appka je bez modelů. Plugin z balíku bere jen `tool` pro nástroj omniroute_sync_models, který
// máme vypnutý (tools.omniroute_sync_models = false) → náhrada bez závislosti a nástroj se neregistruje.
const NO_DEP_MARK = '/*czek-no-plugin-dep*/';
// Obrázky u tier combo (zdarma-*, auto/*): plugin hlásí obrázky jen když je umí VŠICHNI členové → u Max (Nemotron)
// ne, a OpenCode pak obrázek od uživatele modelu nahradí větou „Cannot read image.png (this model does not support
// image input)“ (živě 20. 11.). Combo teď obrázky přijme a proxy závodu je převede na soubor + popis od modelu
// s viděním (src/vision.js), takže je model bez vidění dostane jako text.
const VISION_MARK = '/*czek-vision*/';
const VISION_RE = '/^(zdarma-|auto\\/)/';
// Warm snapshot do úspěšného refreshe (root cause C z IT 54): když pozadí pluginu stáhne /v1/models a selže
// (OmniRoute nedostupný na 2. startu), dosázelo in-memory cache katalogu prázdným seznamem modelů
// (localRawModels = []) s budoucím TTL. Další vyhodnocení configu pak místo teplého katalogu (stovky modelů
// z diskové snapshoty) publikovalo prázdný „stub“ provider entry → catalog.updated → SPA stahla /provider
// znovu a pickér se dokreslil až po druhé vlně. Patch drží v cache data warm snapshotu, dokud refresh uspěje.
const WARM_HOLD_MARK = '/*czek-warm-hold*/';
const NO_DEP_SHIM = `${NO_DEP_MARK} const tool = Object.assign((def) => def, { schema: { string() { const s = { optional: () => s, describe: () => s }; return s; } } });`;

// Úpravy kopie pluginu: [jméno, co hledat, čím nahradit]. Co se v jeho nové verzi nenajde, vypíše se do logu (dřív úprava tiše
// zmizela a kvůli chybějící značce se celý plugin kopíroval při každém zápisu konfigurace).
const PLUGIN_PATCHES = () => [
  ['combo-label',
    'name: combo.name && combo.name.trim().length > 0 ? combo.name : combo.id,',
    'name: /*zdarma-combo-display*/ (combo.displayName && combo.displayName.trim()) || (combo.name && combo.name.trim()) || combo.id,'],
  ['combo-label-compression',
        'const displayName = hasMembers && compressionSuffix ? `${friendlyName} ${compressionSuffix}` : friendlyName;',
        'const labelBase = (combo.displayName && combo.displayName.trim()) || friendlyName; const displayName = hasMembers && compressionSuffix ? `${labelBase} ${compressionSuffix}` : labelBase;'],
  ['combo-visible',
    'function passesComboAllowlist(combo, visible) {\n  if (!visible) return true;',
    'function passesComboAllowlist(combo, visible) {\n  if (!visible || combo?.id) return true;'],
  // auto/* s kontextem největšího kandidáta → strop AUTO_CONTEXT (viz nahoře)
  ['auto-clamp',
    '      return models;\n    }\n  };\n}\nfunction createOmniRouteFetchInterceptor(',
    () => '      return czekClampAuto(models);\n    }\n  };\n}\n' + AUTO_CLAMP_FN + 'function createOmniRouteFetchInterceptor('],
  ['auto-clamp-static',
    '    options: { baseURL, apiKey },\n    models\n  };',
    '    options: { baseURL, apiKey },\n    models: czekClampAuto(models)\n  };'],
  // Plugin bez závislosti na @opencode-ai/plugin (viz NO_DEP_MARK): import nahradit náhradou, nástroj
  // omniroute_sync_models (jediné použití) a jeho dva příkazy neregistrovat.
  ['no-dep', 'import { tool } from "@opencode-ai/plugin";', () => NO_DEP_SHIM],
  // obrázky u tier combo – statický katalog (config shim) i dynamický (hook models), viz VISION_MARK
  ['vision-static',
        '      const key = buildComboKey(combo, usedComboKeys, opts.omnirouteProviderId).split("/").pop();',
        () => `      ${VISION_MARK} if (${VISION_RE}.test(String(combo.name || ""))) { entry.attachment = true; entry.modalities = { input: [...new Set([...((entry.modalities && entry.modalities.input) || ["text"]), "image"])], output: (entry.modalities && entry.modalities.output) || ["text"] }; }\n      const key = buildComboKey(combo, usedComboKeys, opts.omnirouteProviderId).split("/").pop();`],
  ['vision-dynamic',
        '  const comboApiBlock = (() => {',
        () => `  ${VISION_MARK} if (${VISION_RE}.test(String(combo.name || ""))) { capabilities.attachment = true; capabilities.input.image = true; }\n  const comboApiBlock = (() => {`],
  // Warm snapshot do úspěšného refreshe (viz WARM_HOLD_MARK): při selhání pozadí (modelsFetchThrew) a
  // přítomné diskové snapshoty nestorovat cache prázdným lokálním výsledkem, ale daty ze snapshotu.
  ['warm-hold',
        '        cache.set(cacheKey, {\n          rawModels: localRawModels,\n          rawCombos: localRawCombos,\n          rawEnrichment: localRawEnrichment,\n          rawCompressionCombos: localRawCompressionCombos,\n          rawConnections: localRawConnections,\n          expiresAt: now() + resolved.modelCacheTtl\n        });',
        () => `        ${WARM_HOLD_MARK} cache.set(cacheKey, modelsFetchThrew && warmSnapshot ? {
          rawModels: warmSnapshot.rawModels,
          rawCombos: warmSnapshot.rawCombos,
          rawEnrichment: warmSnapshot.rawEnrichment,
          rawCompressionCombos: warmSnapshot.rawCompressionCombos,
          rawConnections: warmSnapshot.rawConnections,
          expiresAt: now() + resolved.modelCacheTtl
        } : {
          rawModels: localRawModels,
          rawCombos: localRawCombos,
          rawEnrichment: localRawEnrichment,
          rawCompressionCombos: localRawCompressionCombos,
          rawConnections: localRawConnections,
          expiresAt: now() + resolved.modelCacheTtl
        });`],
  ['no-sync-tool', /config: configWithSyncCommand,\s*tool: \{\s*omniroute_sync_models: syncTool\s*\}/, 'config: baseConfigHook'],
  // Gemini: ze schémat se maže klíč `ref` (odkaz ve schématu), ale i PARAMETR jménem ref → nástroj browser neměl čím ukázat na prvek
  ['gemini-ref', '    if (GEMINI_SCHEMA_KEYS_TO_REMOVE.has(key)) {\n      delete schema[key];', '    if (GEMINI_SCHEMA_KEYS_TO_REMOVE.has(key) && !(key === "ref" && isRecord2(schema[key]))) {\n      delete schema[key];'],
  // Seznam modelů patří jedné složce. OpenCode drží načtené nastavení v paměti a objekt `provider` z něj dává všem složkám
  // společný; plugin do něj zapisoval, takže první nepovedený (prázdný) seznam zůstal napořád: příště ho pokládal za nastavený
  // uživatelem („already set by user“) a modely už nenačetl ani po obnovení složky. 24. 12. 2026: 1718 marných obnovení za
  // 4 hodiny, pomohl jen restart appky. Plugin teď pracuje s vlastní kopií.
  ['own-provider', '    const existingProviders = input2.provider;\n', '    /*czek-own-provider*/ if (input2.provider) input2.provider = { ...input2.provider };\n    const existingProviders = input2.provider;\n'],
  // Ve startovní špičce OmniRoute odpoví na /v1/models jednou 503 a za vteřinu už normálně. Plugin se neptal znovu: složka zůstala
  // jen s tiery a pro příští start se neuložilo nic (25. 12. 2026, app-models-restart)
  ['models-retry', '            localRawModels = await fetcher(baseURL, apiKey, 3e4);\n', `            for (let try2 = 0; ; try2++) {
              try { localRawModels = await fetcher(baseURL, apiKey, 3e4); break; } catch (e2) {
                if (try2 >= 3 || !/ 50[234]\\b/.test(String(e2?.message))) throw e2;
                await new Promise((r) => setTimeout(r, 700 * (try2 + 1)));
              }
            }
`],
  // Uložený seznam modelů nepřepsat horším: když OmniRoute zrovna neodpoví na combo, další start by neměl tiery zdarma-*
  ['keep-snapshot', '    const file2 = diskSnapshotPath(providerId);\n    await mkdir(', () => `    const file2 = diskSnapshotPath(providerId);
    if (!entry.rawModels?.length) return;
    if (!entry.rawCombos?.length) { try { if (JSON.parse(await readFile(file2, "utf8")).rawCombos?.length) return; } catch {} }
    await mkdir(`],
  // Izolované profily a testy nastavují XDG_DATA_HOME (stejně jako OpenCode i DATA_DIR() výše); bez toho plugin zapisoval
  // do ~/.local/share/opencode/plugins uživatele a přepisoval mu otisk adresy/klíče pro rychlý start (25. 12. 2026).
  ['xdg-data-dir',
    '  const dir = process.env.OPENCODE_DATA_DIR ?? path.join(os.homedir(), ".local/share/opencode");',
    '  const dir = process.env.OPENCODE_DATA_DIR ?? (process.env.XDG_DATA_HOME ? path.join(process.env.XDG_DATA_HOME, "opencode") : path.join(os.homedir(), ".local/share/opencode"));'],
];

/** Nainstaluje oficiální @omniroute/opencode-plugin do <CONFIG_DIR>/plugins/omniroute (jako `omniroute setup opencode`). */
function installOmniPlugin(pluginSrc) {
  const src = pluginSrc || require('./omniroute').findPlugin();
  if (!src) throw new Error('Oficiální plugin @omniroute/opencode-plugin nebyl v instalaci OmniRoute nalezen.');
  const target = PLUGIN_DIR();
  const srcPkg = path.join(src, 'package.json');
  const dstPkg = path.join(target, 'package.json');
  const dstEntry = path.join(target, 'dist', 'index.js');
  const patches = PLUGIN_PATCHES(), stamp = `/*czek-patches:${crypto.createHash('sha1').update(patches.map(([, a, b]) => `${a}\0${typeof b === 'function' ? b() : b}`).join('\0')).digest('hex').slice(0, 12)}*/`;
  let same = false;
  try {
    same = fs.existsSync(dstEntry)
      && JSON.parse(fs.readFileSync(srcPkg, 'utf8')).version === JSON.parse(fs.readFileSync(dstPkg, 'utf8')).version
      && fs.readFileSync(dstEntry, 'utf8').includes(stamp);
  } catch {}
  if (!same) {
    fs.mkdirSync(target, { recursive: true });
    fs.copyFileSync(srcPkg, dstPkg);
    fs.cpSync(path.join(src, 'dist'), path.join(target, 'dist'), { recursive: true });
    // Zachovat combo.displayName (přehled poskytovatelů u sjednoceného modelu) jako popisek v OpenCode
    // a nechat combo projít i při zúžení raw modelů přes visibleModels.
    let code = fs.readFileSync(dstEntry, 'utf8');
    const missed = [];
    for (const [name, from, to] of patches) { const next = code.replace(from, to); if (next === code) missed.push(name); code = next; }
    installOmniPlugin.missed = missed;
    fs.writeFileSync(dstEntry, `${code}\n${stamp}\n`, 'utf8');
  }
  return dstEntry.replace(/\\/g, '/');
}

/** Odloží diskovou cache katalogu pluginu OmniRoute, aby OpenCode hned načetlo čerstvé sjednocené modely. Nesmazat: novou zapíše až OpenCode
 *  a když appka mezitím skončí (tichá aktualizace, 31. 12. 2026), příští start by na OmniRoute čekal 25 s místo 5. */
function clearOmniPluginCache() {
  for (const id of ['opencode-omniroute', 'omniroute']) {
    const f = path.join(DATA_DIR(), 'plugins', `omniroute-${id}.json`);
    try { fs.renameSync(f, f + '.prev'); } catch { try { fs.unlinkSync(f); } catch {} }
  }
}
/** Před rychlým startem: chybí-li cache, vrátit odloženou. Platnost a otisk ověří omniPluginCacheExists a plugin. */
function restoreOmniPluginCache() {
  for (const id of ['opencode-omniroute', 'omniroute']) {
    const f = path.join(DATA_DIR(), 'plugins', `omniroute-${id}.json`);
    try { if (!fs.existsSync(f) && fs.existsSync(f + '.prev')) fs.copyFileSync(f + '.prev', f); } catch {}
  }
}

/** Otisk (baseURL, apiKey) shodný s `diskSnapshotIdentityFingerprint` v `@omniroute/opencode-plugin`. */
function omniSnapshotFingerprint(baseURL, apiKey) {
  let norm = String(baseURL || '').replace(/\/+$/, '');
  try {
    const u = new URL(String(baseURL));
    u.hash = '';
    u.pathname = u.pathname.replace(/\/+$/, '') || '/';
    norm = u.toString();
  } catch {}
  return crypto.createHash('sha256').update(JSON.stringify([norm, apiKey, apiKey])).digest('hex');
}

/** Existuje platná disková cache katalogu pluginu OmniRoute (včetně modelů, combo a volitelně shody otisku
 *  adresy/klíče)? Z ní plugin warm-startuje instanci; při neshodě otisku nebo prázdném souboru ji plugin zahodí
 *  a rychlý start před naběhnutím OmniRoute by otevřel okno s 0 modely (25. 12. 2026). */
function omniPluginCacheExists(baseURL, apiKey) {
  const fp = baseURL && apiKey ? omniSnapshotFingerprint(baseURL, apiKey) : null;
  for (const id of ['opencode-omniroute', 'omniroute']) {
    try {
      const f = path.join(DATA_DIR(), 'plugins', `omniroute-${id}.json`);
      if (!fs.existsSync(f)) continue;
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (!j || j.v !== 2 || !Array.isArray(j.rawModels) || !j.rawModels.length) continue;
      if (!Array.isArray(j.rawCombos) || !j.rawCombos.length) continue;
      if (fp && j.identityFingerprint !== fp) continue;
      return true;
    } catch {}
  }
  return false;
}

/** Zapíše API klíč a adresu OmniRoute do auth.json OpenCode (ostatní přihlášení uživatele zachová). */
function writeOmniAuth(baseURL, apiKey) {
  const file = AUTH_FILE();
  let auth = {};
  if (fs.existsSync(file)) {
    try { auth = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch { auth = {}; }
  }
  const before = JSON.stringify(auth);
  const entry = { type: 'api', key: apiKey, baseURL };
  auth['opencode-omniroute'] = entry;
  auth.omniroute = entry;
  const changed = JSON.stringify(auth) !== before;
  if (changed) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(auth, null, 2) + '\n');
  }
  return changed;
}

// Každý model ze Zdarmy jako samostatná volba v OpenCode.
function modelEntries(models) {
  const out = {};
  for (const m of models || []) {
    if (!m.usable || !m.key) continue;
    const ctx = Math.min(knownContext(m) || 32000, 1000000);
    out[m.key] = {
      name: `${m.providerName || m.provider} · ${m.id}`.slice(0, 140),
      tool_call: true, // bez nativních nástrojů je doplní proxy textovým protokolem
      limit: { context: ctx, output: claude55Out(m.id) || m.maxLen || Math.min(8192, Math.max(1024, Math.floor(ctx / 4))) },
    };
  }
  return out;
}

// Tierlist jako volba v OpenCode. Kontextový limit: vlastní z editoru, jinak medián kontextů prvních
// modelů tierlistu (tiers.tierContext). OpenCode podle něj zkracuje konverzaci; proxy model, kterému
// by konverzace nevešla, přeskočí a vezme větší.
function tierEntries(tierList, models) {
  const present = new Set((models || []).filter((m) => m.usable).map((m) => m.key));
  const out = {};
  for (const t of tierList || []) {
    const ctx = t.context || tierContext(t.keys, models);
    const count = t.keys.filter((k) => present.has(k)).length;
    const fb = tierList.find((x) => x.id === t.fallback);
    const what = count ? I18N.models(count).replace(' free', '') : fb ? I18N.t('tier.emptyFb', { fb: fb.name }) : I18N.t('tier.empty');
    out[t.id] = {
      name: `${t.name} · ${what}${t.desc && !t.custom ? ` · ${t.desc}` : ''}`,
      tool_call: true,
      limit: { context: ctx, output: t.id === 'unfiltered' ? 2048 : COMBO_OUTPUT }, // jako s OmniRoute; nižší strop modelu hlídá proxy.js
    };
  }
  return out;
}

// Sjednocené modely napříč poskytovateli (záložní blok Zdarmy pro OpenCode).
function unitedEntries(models, o = {}) {
  const out = {};
  for (const u of uniteModels(models, o.settings || {}, o.registry || null)) {
    if (!u.usable.length || !u.tools) continue;
    out[u.slug] = {
      name: `${u.title} · ${u.usable.length}× (${u.providers.join(', ')})`.slice(0, 140),
      tool_call: true,
      limit: { context: u.context, output: claude55Out(u.slug) || 8192 },
    };
  }
  return out;
}

// Výchozí („lean") výběr modelů v OpenCode u živé cesty přes OmniRoute: auto/coding + pár ověřených modelů
// z měření (src/evidence.js). Tierlisty (combos zdarma-*) plugin ukazuje vždy; visibleModels je allowlist jen
// na jednotlivé modely a holý klíč bere jako suffix (část id za prvním „/"), takže ověřený model projde bez
// ohledu na to, který poskytovatel ho zrovna nabízí. Zbytek katalogu (stovky) zůstane schovaný; uživatel ho
// odkryje volbou „všechny modely" (onlyTiers=false → config bez visibleModels = „Další"). Když ověřený model
// zrovna v katalogu není, allowlist ho jen ignoruje – nic se nerozbije.
const PROVEN_VISIBLE = 8;
function provenModelKeys(limit = PROVEN_VISIBLE) {
  try {
    const ev = require('./evidence');
    const p = ev.proven(ev.load());
    return Object.entries(p).sort((a, b) => a[1].rank - b[1].rank).map(([k]) => k).slice(0, limit);
  } catch { return []; }
}
function leanVisible(o = {}) {
  const extra = Array.isArray(o.visibleModels) ? o.visibleModels : provenModelKeys(o.provenLimit || PROVEN_VISIBLE);
  return ['auto/coding', ...extra.filter((k) => k && k !== 'auto/coding')];
}

/**
 * @param {number} port
 * @param {Array} models  modely ze Zdarmy
 * @param {{tiers?: Array, onlyTiers?: boolean}} [o]  tierlisty (tiers.overview) a jestli nabízet jen je
 */
function providerBlock(port, models, o = {}) {
  const onlyTiers = o.onlyTiers !== false && Array.isArray(o.tiers);
  return {
    npm: '@ai-sdk/openai-compatible',
    name: I18N.lang === 'en' ? 'Free' : 'Zdarma',
    options: {
      baseURL: `http://127.0.0.1:${port}/v1`,
      apiKey: 'zdarma', // proxy klíč nepotřebuje, SDK ho ale chce
      timeout: false, // lokální modely a AI Horde umí generovat dlouho
      chunkTimeout: 600000,
    },
    models: {
      ...tierEntries(o.tiers, models),
      ...unitedEntries(models, o),
      auto: { name: I18N.t('tier.auto'), tool_call: true, limit: { context: 96000, output: COMBO_OUTPUT } },
      ...(onlyTiers ? {} : modelEntries(models)),
    },
  };
}

// JSONC → JSON: odstraní komentáře // a /* */ a čárky před } nebo ] (mimo řetězce, takže "https://…" zůstane).
function stripJsonc(s) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"') {
      let j = i + 1;
      while (j < s.length && s[j] !== '"') j += s[j] === '\\' ? 2 : 1;
      out += s.slice(i, j + 1);
      i = j;
    } else if (c === '/' && s[i + 1] === '/') {
      while (i < s.length && s[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && s[i + 1] === '*') {
      i = s.indexOf('*/', i + 2);
      if (i < 0) break;
      i++;
    } else out += c;
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}
const parseJsonc = (raw) => {
  const t = String(raw).replace(/^﻿/, '');
  if (!t.trim()) return {};
  try { return JSON.parse(t); } catch { return JSON.parse(stripJsonc(t)); }
};

// Rozbitý opencode.json = OpenCode i czek-ai se tiše nespustí (známá chyba OpenCode: „ProviderInitError“
// bez hlášky v GUI). Komentáře (JSONC) se přečtou; jinak se vezme poslední záloha .bak a rozbitý soubor
// se odloží vedle jako .broken, aby o nic nepřišel.
function readConfig() {
  const file = CONFIG_FILE();
  if (!fs.existsSync(file)) return {};
  const raw = fs.readFileSync(file, 'utf8');
  try { return parseJsonc(raw); } catch {}
  try {
    const bak = parseJsonc(fs.readFileSync(file + '.bak', 'utf8'));
    fs.copyFileSync(file, file + '.broken');
    readConfig.restored = file + '.broken';
    return bak;
  } catch {}
  throw new Error(`${file} není platný JSON a záloha .bak chybí nebo je taky rozbitá. Oprav soubor ručně (nebo ho smaž, czek-ai ho vytvoří znovu).`);
}

// Plný automatický režim: agent se na nic neptá. Výchozí OpenCode 1.19.5 je "*": allow, ale ptá se na
// soubory mimo projekt (external_directory), čtení .env a opakované stejné volání (doom_loop).
// Úmyslně ne "*" ani edit: uživatelská pravidla se slučují až PO pravidlech agenta a přebila by zákaz
// úprav v režimu Plan. question zůstává (otázka na uživatele není žádost o povolení).
const FULL_AUTO = {
  read: { '*': 'allow', '*.env': 'allow', '*.env.*': 'allow' },
  external_directory: { '*': 'allow' },
  bash: 'allow',
  glob: 'allow',
  grep: 'allow',
  list: 'allow',
  task: 'allow',
  lsp: 'allow',
  skill: 'allow',
  todowrite: 'allow',
  webfetch: 'allow',
  websearch: 'allow',
  doom_loop: 'allow',
};
// Původní "permission" uživatele se při zapnutí odloží sem (vedle konfigurace) a při vypnutí vrátí.
const PERM_BACKUP = () => path.join(CONFIG_DIR(), 'opencode.zdarma-permission.json');

// todowrite v permission přebije "tools": { todowrite: false } → u plného režimu se řídí volbou seznamu úkolů;
// skill si řídí applySkills (seznam povolených skills) → při porovnání „je to naše nastavení?“ se oba klíče vynechají
const sansTodo = (p) => { if (!p || typeof p !== 'object') return p; const { todowrite, skill, ...rest } = p; return rest; };

// Které skills OpenCode vypíše modelu v systémovém promptu KAŽDÉHO dotazu. Bez omezení vypisuje všechno, co najde:
// přibalené skills i soukromé skills uživatele z ~/.claude/skills a .agents/skills. Změřeno 15. 11. na PC uživatele:
// 49 skills = 21 100 znaků z 42 400 (čisté OpenCode: 18 700 celý prompt) – mezi nimi 11 skills pro tvorbu videa
// (acestep, elevenlabs, ffmpeg, remotion…) a 7× rodina caveman, která je stejně zapnutá trvale přes pokyny.
// allow = pole jmen skills, které zůstanou; ostatní se nevypisují ani nenačtou. null = bez omezení, jen skills
// v deny (cizí skills jen na ruční vyvolání, skills.manualOnly) se modelu nenabízejí.
// Vlastní pravidlo uživatele (permission.skill, které jsme nezapsali my) se nemění.
const SKILLS_FILE = () => path.join(CONFIG_DIR(), 'opencode.zdarma-skills.json');
function applySkills(cfg, allow, deny) {
  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(SKILLS_FILE(), 'utf8')); } catch {}
  const perm = cfg.permission && typeof cfg.permission === 'object' ? cfg.permission : null;
  const cur = perm ? perm.skill : undefined;
  const ours = cur === undefined || cur === 'allow' || (prev && JSON.stringify(cur) === JSON.stringify(prev));
  if (!ours) return;
  const list = (names, v) => Object.fromEntries([...new Set(names)].sort().map((n) => [n, v]));
  const rule = Array.isArray(allow) && allow.length ? { '*': 'deny', ...list(allow, 'allow') }
    : Array.isArray(deny) && deny.length ? { '*': 'allow', ...list(deny, 'deny') } : null;
  if (rule) {
    if (!perm) cfg.permission = {};
    cfg.permission.skill = rule;
    if (JSON.stringify(prev) !== JSON.stringify(rule)) { fs.mkdirSync(CONFIG_DIR(), { recursive: true }); fs.writeFileSync(SKILLS_FILE(), JSON.stringify(rule, null, 2) + '\n'); }
    return;
  }
  if (perm && cur !== undefined && cur !== 'allow') {
    delete perm.skill;
    if (!Object.keys(perm).length) delete cfg.permission;
  }
  try { fs.rmSync(SKILLS_FILE(), { force: true }); } catch {}
}
function applyFullAuto(cfg, on, todo = false) {
  const backup = PERM_BACKUP();
  const isOurs = JSON.stringify(sansTodo(cfg.permission)) === JSON.stringify(sansTodo(FULL_AUTO));
  if (on) {
    if (!fs.existsSync(backup) && !isOurs) {
      fs.mkdirSync(CONFIG_DIR(), { recursive: true });
      fs.writeFileSync(backup, JSON.stringify({ had: 'permission' in cfg, permission: cfg.permission ?? null }, null, 2) + '\n');
    }
    cfg.permission = { ...FULL_AUTO, todowrite: todo ? 'allow' : 'deny' };
    return;
  }
  if (fs.existsSync(backup)) {
    let b = null;
    try { b = JSON.parse(fs.readFileSync(backup, 'utf8')); } catch {}
    if (b && isOurs) { if (b.had) cfg.permission = b.permission; else delete cfg.permission; }
    if (b) fs.unlinkSync(backup);
  } else if (isOurs) delete cfg.permission;
}

// Kde snímky složky zdržují a proč: src/guard/big-dir.cjs (stejné pravidlo má i czek-guard, pro každou otevřenou složku)
const { homeInGit, hasEmbeddedGitRepos, dirNeedsNoSnapshot } = require('./guard/big-dir.cjs');
// Pokyny pro agenta, které OpenCode přidá do systémového promptu (konfigurace "instructions").
// Každý bod je z živého záznamu 8. 11.: `npm run tauri dev` v popředí 2× po 124 s utnuté a procesy
// visely dál; edit „Could not find oldString“; agent v nadřazené složce s 8 projekty; smyčky.
const AGENT_TIPS_FILE = () => path.join(CONFIG_DIR(), 'zdarma-agent.md');
const COACHING_FILE = () => path.join(CONFIG_DIR(), 'zdarma-coaching.md');
// Skill caveman (JuliusBrussee/caveman, Apache-2.0, přibalený ve skills/caveman) trvale zapnutý: jeho pravidla jdou
// do "instructions" → v každém dotazu, model ho nemusí načítat (uživatel 14. 11.: „always have turned on“).
const CAVEMAN_FILE = () => path.join(CONFIG_DIR(), 'czek-caveman.md');
// Pracovní postup czek-ai (skills/czek-method, vlastní skill): jak pracuje zkušený inženýr (porozumět → načíst skills →
// číst kód → malé kroky → ověřit → poctivá zpráva) + směrovač, které skills má agent SÁM načíst podle úkolu (impeccable,
// ui-ux-pro-max, czek-debugging…). Uživatel 25. 11.: „ať si model vždy sám skills automaticky bere bez nutnosti inputu“.
// Trvale v "instructions" jako caveman (~3,4 kB v každém dotazu).
const METHOD_FILE = () => path.join(CONFIG_DIR(), 'czek-method.md');
/** Text pokynů ze SKILL.md skillu czek-method (bez hlavičky YAML). */
function methodInstructions(skillFile) {
  const body = fs.readFileSync(skillFile, 'utf8').replace(/\r\n/g, '\n').replace(/^---\n[\s\S]*?\n---\n/, '').trim();
  return body + '\n';
}
/**
 * Pokyny skillu caveman do každého dotazu. Celý SKILL.md (4 700 znaků) šel do 26. 12. 2026 s každým krokem; tohle je jeho výtah
 * se všemi pravidly bez příkladů a zdůvodnění. Celé znění má model ve skillu. skillFile jen dokládá, že skill je přibalený.
 */
function cavemanInstructions(skillFile) {
  fs.accessSync(skillFile);
  return `# Caveman mode: ON by default in czek-ai

Active for every response, from the first message; do not announce it. The user switches it off with "stop caveman" or "normal mode", back on with "caveman mode".

Respond terse like smart caveman. All technical substance stay, only fluff die. A voice, not broken grammar:
- Answer first, then the reason, then the next step. No greeting, preamble, hedging, recap or closing offer.
- Short words, fragments fine, articles optional. Never drop not/never/no/only/except. One idea per sentence, max 20 words. No invented abbreviations.
- Code, commands, paths, API names, numbers and errors verbatim. Show only changed lines, not whole files. Never delete or shorten comments you were not asked to change.
- No text between routine tool calls; one line at a phase change, one line with the result.
- Reply in the user's language; compress the style, not the language. No "caveman" label, no decorative tables or emoji.

## When to break the rules
Full sentences for: security warnings, irreversible actions, steps whose order matters, a confused user, questions to the user, and everything stored outside the chat (code, comments, commits, docs, messages).
`;
}
const AGENT_TIPS = `# Working rules (added by Zdarma)
- Shell: bash is Git Bash on Windows, not PowerShell. Forward slashes in paths, \`VAR=value cmd\`, never \`$env:VAR=...\`. Windows commands called directly double flag slashes (\`taskkill //F //PID 123\`); inside \`cmd //c "..."\` use single slashes.
- Never kill processes by name (\`taskkill //IM node.exe\`, \`killall node\`), it kills your tools too. Kill only the PID you started.
- Slow, finite commands: bash stops after 2 minutes by default, but \`cargo build --release\`, \`npx tauri build\` or the first \`npm install\` take 3–15 minutes. Pass the bash \`timeout\` in milliseconds (\`600000\` = 10 min) and wait for the exit status. Redirect verbose ones with \`> build.log 2>&1\` and inspect the log (\`tail -40 build.log\`) in a separate command. Never sleep longer than 60 s.
- Start an app or dev server with its plain command (npm run dev, cargo run), without shell backgrounding, sleep or timeout. A recognized launch runs in the background when czek-guard is enabled and you get a log path: read the log instead of relaunching.
- Get the full list of compile or test errors once, fix all of them (several edits in one response), then check again. Copy oldString exactly from what you read; if an edit fails, read that part again instead of guessing.
- Facts from the task and its files (dates, versions, paths, numbers) beat what you remember.
- Work inside the project folder; with several projects there, use the one the user means. Never delete user files or reinstall everything to get past an error.
- Don't guess documentation URLs. Docs for the installed versions are in the project: \`node_modules/<package>/\` (README, \`*.d.ts\`, JSON schemas), \`node_modules/@tauri-apps/cli/config.schema.json\`, \`src-tauri/gen/schemas/\`, \`~/.cargo/registry/src/*/<crate>-<version>/\`. Grep them; fetch a URL only if the user gave it or a file links to it.
- Dependencies: \`cargo add <crate>\`, \`npm install <pkg>\`, never versions from memory. Frameworks: the official scaffolder with its no-prompt flags (\`npm create tauri-app@latest app -- --template vanilla --manager npm --yes\`, \`cargo tauri init --ci\`; a prompt would hang the shell), keep its layout, do not hand-write \`tauri.conf.json\` or icons.
- Iterate in debug (\`cargo build\`, \`npm run dev\`); a release build only once at the end.
- Keep reasoning short. Write a large file in several smaller write/edit calls (output-token limit per reply).
- For an app with a window, "it built and started" is not "it works". After any change to a GUI start it and look at it: \`look\` (screenshot described by a vision model) or \`browser open app=…\`. A blank window means a JavaScript error at startup: load the app-debugging skill, its \`scripts/cdp-console.cjs --dist ./dist\` prints the exception. Never say a GUI works without having looked.
- Images the user sends reach you as text: the file is saved in the project (\`.czek/obrazky/…\`) and a vision model describes it.
- The task ends when you answer in plain text without a tool call. There is no finish tool, and text in \`echo\` never reaches the user.
- When you finish something the user opens or runs, end your reply with its full path.

## Second opinion
- The task tool has a read-only "reviewer" (and "reviewer-alt" on another model). It costs a full extra run, so use it when a mistake would be expensive and you cannot check the result yourself by running it. Give it the request, the changed files and what to verify.
- A static web page you changed is opened and clicked through automatically after you finish; failures come back to you as a concrete list.
`;

// Počítač a uživatel (main.js → o.sysInfo). Živý záznam 14. 11.: model volal neexistující nástroj „ls“ a o
// uživateli nevěděl nic (uživatel: „model nemá kontext o systému … nedostalo kontext o uživateli“).
// Údaje se za běhu nemění → stejný text v každém dotazu (cache u poskytovatele).
const SYSTEM_FILE = () => path.join(CONFIG_DIR(), 'czek-system.md');
function systemContext(i) {
  const L = ['# This computer and its user (detected by czek-ai)'];
  if (i.os) L.push(`- OS: ${i.os}. A Windows path like C:\\Users\\x is /c/Users/x inside the bash tool.`);
  if (i.shell) L.push(`- The bash tool runs Git Bash (${i.shell}): ls, cat, grep, find, sed, curl work. PowerShell and cmd syntax do not.`);
  L.push('- There is no `ls` or `list` tool. List files with the glob tool or with `ls` in the bash tool.');
  if (i.user) L.push(`- User: Windows account "${i.user}", home ${i.home} (~ in bash).`);
  const dirs = [['Desktop', i.desktop], ['Documents', i.documents], ['Downloads', i.downloads]].filter(([, d]) => d);
  if (dirs.length) L.push(`- User folders: ${dirs.map(([n, d]) => `${n} ${d}`).join(', ')}.`);
  if (i.locale) L.push(`- System language: ${i.locale}. Reply in the language the user writes in.`);
  if (i.tools?.length) L.push(`- Installed command-line tools: ${i.tools.join(', ')}.`);
  return L.join('\n') + '\n';
}

// Značka, že snapshot:false zapsala Zdarma (ne uživatel) – aby šlo nastavení zase vrátit.
const SNAP_MARK = () => path.join(CONFIG_DIR(), 'opencode.zdarma-snapshot');

function applySnapshot(cfg, off) {
  const mark = SNAP_MARK();
  if (off) {
    if (cfg.snapshot === undefined) {
      cfg.snapshot = false;
      fs.mkdirSync(CONFIG_DIR(), { recursive: true });
      fs.writeFileSync(mark, 'snapshot:false zapsala Zdarma, protože domovská složka je git repozitář\n');
    }
    return;
  }
  if (fs.existsSync(mark)) {
    if (cfg.snapshot === false) delete cfg.snapshot;
    fs.unlinkSync(mark);
  }
}


// czek-guard: plugin proti smyčkám a drobení editů (src/guard). Kopíruje se vedle konfigurace OpenCode
// a zapíše do "plugin"; o.guard === false ho odebere.
const GUARD_DIR = () => path.join(CONFIG_DIR(), 'plugins', 'czek-guard');
function installGuard() {
  const src = path.join(__dirname, 'guard');
  const dst = GUARD_DIR();
  fs.mkdirSync(dst, { recursive: true });
  // Všechny moduly guardu ze složky (dřív pevný seznam: nový soubor, který index.mjs importuje, se nezkopíroval → import
  // selhal a OpenCode nenačetl CELÝ guard – 6. 12. footyear.mjs: oc-guard 0/2. V app.asar readdirSync funguje.)
  // Only ship static task rules. presets.json, teacher.json and output-rules.json belong to the profile.
  for (const f of fs.readdirSync(src).filter((n) => /\.(mjs|cjs|ps1)$|^gamebase\.js$|\.json\.gz$|^task-kinds\.json$/.test(n)).sort()) {
    const body = fs.readFileSync(path.join(src, f)); // Buffer: rejstřík fotek je binární
    let cur = null;
    try { cur = fs.readFileSync(path.join(dst, f)); } catch {}
    if (!cur || !cur.equals(body)) fs.writeFileSync(path.join(dst, f), body);
  }
  copyTeacherKit();
  return path.join(dst, 'index.mjs').split(path.sep).join('/');
}
// Pravidla učitele (Agentic Starter Kit, src/teacher-kit = kopie repa učitele bez .claude/): soubory pro OpenCode
// vedle pluginu (z app.asar je OpenCode číst neumí), stav po relacích v teacher.json (čte guard: src/guard/teacher.mjs),
// vstupní příkazy kitu jako příkazy OpenCode (/bootstrap-agentic-environment, /discover-project, /plan-increment,
// /work-task). Uživatel 26. 11.: přepínač, ne vynucení – výchozí stav pro nové chaty je vypnuto.
const TEACHER_SRC = path.join(__dirname, 'teacher-kit');
const TEACHER_DIR = () => path.join(GUARD_DIR(), 'teacher-kit');
const TEACHER_MARK = 'Pravidla učitele:';
// veřejné alpha repo kit učitele nemá (bez licence, tools/make-public.sh) → funkce se tam vypne celá
const teacherAvailable = () => fs.existsSync(path.join(TEACHER_SRC, 'commands'));
function copyTeacherKit() {
  const walk = (src, dst) => {
    let ents = [];
    try { ents = fs.readdirSync(src, { withFileTypes: true }); } catch { return; }
    fs.mkdirSync(dst, { recursive: true });
    for (const e of ents) {
      const s = path.join(src, e.name), d = path.join(dst, e.name);
      if (e.isDirectory()) { walk(s, d); continue; }
      const body = fs.readFileSync(s, 'utf8');
      let cur = null;
      try { cur = fs.readFileSync(d, 'utf8'); } catch {}
      if (cur !== body) fs.writeFileSync(d, body);
    }
  };
  try { walk(TEACHER_SRC, TEACHER_DIR()); } catch {}
}
/** teacher.json pro guard: { kitDir, default, sessions, pending }; on === false = smazat (funkce vypnutá). */
function writeTeacherState(state, on = true) {
  const file = path.join(GUARD_DIR(), 'teacher.json');
  try {
    if (!on) { fs.rmSync(file, { force: true }); return; }
    fs.mkdirSync(GUARD_DIR(), { recursive: true });
    const sessions = Object.fromEntries(Object.entries(state?.sessions || {}).filter(([k, v]) => /^[\w-]{4,80}$/.test(k) && typeof v === 'boolean').slice(-500));
    fs.writeFileSync(file, JSON.stringify({ kitDir: teacherAvailable() ? TEACHER_DIR() : '', default: state?.default === true, sessions, pending: state?.pending || null }, null, 1) + '\n');
  } catch {}
}
/** Vstupní příkazy kitu jako příkazy OpenCode (naše poznáme podle začátku popisu). */
function applyTeacher(cfg, on, state) {
  const cmds = cfg.command && typeof cfg.command === 'object' ? { ...cfg.command } : {};
  for (const [k, v] of Object.entries(cmds)) if (typeof v?.description === 'string' && v.description.startsWith(TEACHER_MARK)) delete cmds[k];
  if (on) {
    const dir = TEACHER_DIR();
    const tpl = path.join(dir, 'templates', 'agentic') + path.sep;
    const cmdDir = path.join(dir, 'commands') + path.sep;
    let files = [];
    try { files = fs.readdirSync(path.join(TEACHER_SRC, 'commands')).filter((f) => f.endsWith('.md')); } catch {}
    for (const f of files) {
      const name = f.replace(/\.md$/, '');
      if (cmds[name]) continue; // vlastní příkaz uživatele se stejným jménem nepřepisujeme
      const raw = fs.readFileSync(path.join(TEACHER_SRC, 'commands', f), 'utf8').replace(/\r\n/g, '\n');
      const fm = raw.match(/^---\n([\s\S]*?)\n---\n?/);
      const desc = (fm?.[1].match(/^description:\s*(.+)$/m)?.[1] || name).trim().replace(/^['"]|['"]$/g, '');
      const body = fm ? raw.slice(fm[0].length) : raw;
      const note = "(czek-ai: the teacher's Agentic Starter Kit is installed at " + dir + ". The kit's `.claude/templates/agentic/<file>` is `" + tpl + "<file>` and the kit's `.claude/commands/<file>` is `" + cmdDir + "<file>`. The user ran this command explicitly, so follow it even if the teacher's rules are switched off for this chat.)\n\n";
      cmds[name] = { template: note + body.trim() + '\n', description: `${TEACHER_MARK} ${desc}` };
    }
  }
  if (Object.keys(cmds).length) cfg.command = cmds; else delete cfg.command;
  writeTeacherState(state, on);
}
// Chytré zkracování kontextu: hotový plugin Dynamic Context Pruning (@tarquinen/opencode-dcp, AGPL-3.0,
// instaluje si ho OpenCode sám z npm; verze je připnutá). Průběžně zahazuje zastaralé a duplicitní výstupy
// nástrojů, takže kontext neroste na 150k tokenů a přepnutí na model s menším kontextem neselže.
// Od 24. 12. 2026 vypnutý (o.dcp === true ho vrátí; settings.dcp): jeho práci dělá czek-guard sám (trim.mjs, same-output.mjs)
// a shrnutí historie src/localSummary.js. Skutečné chaty 24. 11.–22. 12.: nástroj compress 110×, z toho 50 chyb, medián úspory
// vstupu 0, 28,5 minuty čekání. Každý krok stál 0,27 s (přepočet tokenů celé historie) a ~4 300 znaků pokynů. Srovnání
// test/bench-context.js: stejný počet zkrácení i přečtených souborů, o 4 % méně odeslaného textu bez něj.
const DCP = '@tarquinen/opencode-dcp@3.2.0';
function applyDcp(cfg, on) {
  const isDcp = (p) => String(Array.isArray(p) ? p[0] : p).includes('opencode-dcp');
  const list = Array.isArray(cfg.plugin) ? cfg.plugin.filter((p) => !isDcp(p)) : [];
  if (on) list.push(DCP);
  if (list.length) cfg.plugin = list; else delete cfg.plugin;
}
// Seznam úkolů (nástroj todowrite) vypnutý. Živě 13. 11.: model ho zavolal jednou na začátku úkolu
// (1 rozpracovaný, 5 čekajících) a za 599 kroků už nikdy; OpenCode pak u relace pořád ukazoval
// „0 of 6 todos completed“ a smazat seznam jinak než tímto nástrojem nejde (API má jen GET). Popis nástroje
// navíc stojí ~750 tokenů v každém kroku. o.todo === true ho vrátí.
function applyTodo(cfg, on) {
  const t = cfg.tools && typeof cfg.tools === 'object' ? { ...cfg.tools } : {};
  if (on) { if (t.todowrite === false) delete t.todowrite; } else t.todowrite = false;
  if (Object.keys(t).length) cfg.tools = t; else delete cfg.tools;
}

// Poskytovatelé připojení přímo v OpenCode (auth.json), jejichž klíč už má OmniRoute: v OpenCode skrytí,
// aby šlo všechno přes OmniRoute (záloha při 429/529, rozložení zátěže). Živě 13. 11.: 42 z 52 kroků šlo
// přímo na zai/glm-4.5-flash a 529 „overloaded“ dostal uživatel rovnou. Které jsme skryli my, je v souboru
// vedle konfigurace (OpenCode nesnese v configu neznámé klíče), aby šly zase vrátit.
// Kontroloví subagenti (jen čtení): primární agent je zavolá nástrojem task a nechá práci nezávisle zkontrolovat.
// reviewer = silný model, reviewer-alt = druhý model route (křížová kontrola).
function reviewerAgents(strong, alt) {
  const prompt = 'You are a strict, independent code reviewer. You did NOT write this code. Check: does it meet the request, is it correct, will it build/run, are there bugs, unsafe or missed cases, broken edits? Be concise. Reply with "PASS" if it is correct, otherwise "FAIL" and a short numbered list of concrete problems with file:line and the fix. Do not rewrite the code yourself.';
  // reviewer nesmí měnit kód (edit/write deny); bash smí – spustí build/testy, a v bezdialogovém režimu nevyskočí okno
  const permission = { edit: 'deny', write: 'deny', bash: 'allow' };
  return {
    reviewer: { mode: 'subagent', description: 'Independent reviewer on a strong model. Use after a non-trivial change or finished feature to verify correctness before saying done.', model: strong, prompt, permission, steps: 12 },
    'reviewer-alt': { mode: 'subagent', description: 'Second independent reviewer on a different model route, for cross-checking important work.', model: alt, prompt, permission, steps: 12 },
  };
}
// Zapne nebo vypne kontroloví subagenty; ostatní agenty (compaction) nechá.
function applyReviewers(cfg, on, strong, alt) {
  if (on) { cfg.agent = { ...(cfg.agent || {}), ...reviewerAgents(strong, alt) }; return; }
  if (!cfg.agent) return;
  delete cfg.agent.reviewer;
  delete cfg.agent['reviewer-alt'];
  if (!Object.keys(cfg.agent).length) delete cfg.agent;
}
const ROUTED_FILE = () => path.join(CONFIG_DIR(), 'opencode.zdarma-routed.json');
function applyRouted(cfg, ids) {
  let prev = [];
  try { prev = JSON.parse(fs.readFileSync(ROUTED_FILE(), 'utf8')); } catch {}
  const dis = new Set(Array.isArray(cfg.disabled_providers) ? cfg.disabled_providers : []);
  for (const id of prev) dis.delete(id);
  const now = (ids || []).filter((id) => id && !String(id).includes('omniroute'));
  for (const id of now) dis.add(id);
  if (dis.size) cfg.disabled_providers = [...dis]; else delete cfg.disabled_providers;
  try {
    if (now.length) { fs.mkdirSync(CONFIG_DIR(), { recursive: true }); fs.writeFileSync(ROUTED_FILE(), JSON.stringify(now)); }
    else fs.rmSync(ROUTED_FILE(), { force: true });
  } catch {}
  // vybraný model u skrytého poskytovatele → zpět na auto/coding
  const hidden = (v) => typeof v === 'string' && now.some((id) => v.startsWith(id + '/'));
  if (hidden(cfg.model)) cfg.model = DEFAULT_MODEL;
  if (hidden(cfg.small_model)) cfg.small_model = SMALL_MODEL;
}

// Vestavěný poskytovatel Zen: limit mezi kusy streamu (výchozí OpenCode 300 s → 9. 11. chat visel 69 min).
const ZEN_CHUNK_MS = 60000;
function applyZen(cfg, on) {
  const prov = cfg.provider && typeof cfg.provider === 'object' ? { ...cfg.provider } : {};
  const cur = prov.opencode && typeof prov.opencode === 'object' ? { ...prov.opencode } : null;
  const opts = { ...(cur?.options || {}) };
  if (on) opts.chunkTimeout = ZEN_CHUNK_MS; else if (opts.chunkTimeout === ZEN_CHUNK_MS) delete opts.chunkTimeout;
  const next = { ...(cur || {}) };
  if (Object.keys(opts).length) next.options = opts; else delete next.options;
  if (Object.keys(next).length) prov.opencode = next; else delete prov.opencode;
  if (Object.keys(prov).length) cfg.provider = prov; else delete cfg.provider;
}
function applyGuard(cfg, on, zenTiers, zenTierAliases) {
  const isGuard = (p) => String(Array.isArray(p) ? p[0] : p).includes('czek-guard');
  const list = Array.isArray(cfg.plugin) ? cfg.plugin.filter((p) => !isGuard(p)) : [];
  if (on) {
    const entry = installGuard();
    list.push(zenTiers?.length ? [entry, { zenTiers, zenTierAliases }] : entry);
  }
  if (list.length) cfg.plugin = list; else delete cfg.plugin;
}

// Code Mode (podle Cloudflare, blog.cloudflare.com/code-mode-mcp): MCP servery z konfigurace OpenCode přesuneme
// do codemode.json vedle czek-guard a v OpenCode je vypneme (enabled:false). Model pak místo jednoho nástroje za
// každou operaci MCP dostane jen 2 (mcp_search + mcp_execute, src/guard/codemode.mjs) a píše krátký JS.
// Bez přesunu: servery s OAuth (objekt oauth nebo uložené přihlášení OpenCode v mcp-auth.json) – přihlašování
// umí jen OpenCode; servery, které si uživatel vypnul sám. Vypnutí (on=false) vrátí servery do původního stavu.
// OpenCode při každém načtení okna 4–7× skládá katalog všech 324 poskytovatelů z models.dev. Změřeno 23. 12. 2026: 1,1–1,3 s
// čistého výpočtu na jeden dotaz a server mezitím neodpovídá nikomu (dlouhý chat se otevřel až za 25 s, panel ukázal
// „Zatím žádné chaty“, v logu 123× „renderer neodpovídá při načítání“). Zůstanou poskytovatelé, ke kterým má smysl se
// připojit, a všechno, co má uživatel v konfiguraci nebo přihlášené. Vlastní seznam uživatele se nemění.
// CZEK_LEAN_CATALOG=0 vypne.
const LEAN_MARK = 'czek-ai-short-list';
const LEAN = ['opencode', 'opencode-go', 'opencode-omniroute', 'omniroute', 'openai', 'anthropic', 'google', 'github-copilot', 'xai', 'poe', 'gitlab', 'openrouter', 'groq', 'mistral', 'cerebras',
  'deepseek', 'zai', 'zai-coding-plan', 'moonshotai', 'kimi-for-coding', 'minimax', 'minimax-coding-plan', 'alibaba', 'alibaba-coding-plan', 'huggingface', 'nvidia', 'togetherai', 'fireworks-ai', 'deepinfra',
  'baseten', 'novita-ai', 'siliconflow', 'vercel', 'cloudflare-workers-ai', 'cloudflare-ai-gateway', 'azure', 'amazon-bedrock', 'google-vertex', 'google-vertex-anthropic', 'cohere', 'perplexity', 'github-models',
  'ollama-cloud', 'lmstudio', 'digitalocean', 'snowflake-cortex', 'requesty', 'nebius', 'sambanova', 'orcarouter'];
function applyLeanCatalog(cfg) {
  const ours = Array.isArray(cfg.enabled_providers) && cfg.enabled_providers.includes(LEAN_MARK);
  if (cfg.enabled_providers && !ours) return;
  if (process.env.CZEK_LEAN_CATALOG === '0') { delete cfg.enabled_providers; return; }
  let signed = [];
  try { signed = Object.keys(JSON.parse(fs.readFileSync(AUTH_FILE(), 'utf8'))); } catch {}
  cfg.enabled_providers = [LEAN_MARK, ...new Set([...LEAN, ...Object.keys(cfg.provider || {}), ...signed])];
}

// Framer MCP (src/framerMcp.js): po přihlášení Framer účtem zůstane v konfiguraci i pro další starty. Objekt oauth
// ho drží mimo Code Mode (OAuth umí jen OpenCode). Vlastní záznam uživatele „framer“ s jinou adresou se nemění.
function applyFramer(cfg, on) {
  const { CONFIG } = require('./framerMcp');
  const mcp = cfg.mcp && typeof cfg.mcp === 'object' ? cfg.mcp : {};
  const ours = mcp.framer && mcp.framer.url === CONFIG.url;
  if (on && (!mcp.framer || ours)) { mcp.framer = { ...CONFIG, ...(ours ? { enabled: mcp.framer.enabled } : {}) }; if (mcp.framer.enabled === undefined) delete mcp.framer.enabled; cfg.mcp = mcp; }
  else if (!on && ours) { delete mcp.framer; cfg.mcp = mcp; }
}
const CODEMODE_FILE = () => path.join(GUARD_DIR(), 'codemode.json');
function applyCodeMode(cfg, on) {
  let prev = {};
  try { prev = JSON.parse(fs.readFileSync(CODEMODE_FILE(), 'utf8')); } catch {}
  const mcp = cfg.mcp && typeof cfg.mcp === 'object' ? cfg.mcp : {};
  // nejdřív vrátit, co jsme vypnuli minule (uživatel mohl konfiguraci mezitím změnit)
  for (const name of Array.isArray(prev.disabled) ? prev.disabled : []) {
    if (mcp[name] && mcp[name].enabled === false) delete mcp[name].enabled;
  }
  let authed = {};
  try { authed = JSON.parse(fs.readFileSync(path.join(DATA_DIR(), 'mcp-auth.json'), 'utf8')) || {}; } catch {}
  const servers = {};
  const disabled = [];
  if (on) {
    for (const [name, s] of Object.entries(mcp)) {
      if (!s || typeof s !== 'object' || s.enabled === false) continue;
      if (s.type === 'local' ? !Array.isArray(s.command) || !s.command.length : s.type !== 'remote' || !s.url) continue;
      if (s.type === 'remote' && ((s.oauth && typeof s.oauth === 'object') || authed[name])) continue;
      servers[name] = { ...s };
      delete servers[name].enabled;
      s.enabled = false;
      disabled.push(name);
    }
  }
  if (on || prev.disabled?.length) {
    try {
      fs.mkdirSync(GUARD_DIR(), { recursive: true });
      fs.writeFileSync(CODEMODE_FILE(), JSON.stringify({ servers, disabled, configDir: CONFIG_DIR() }, null, 1) + '\n');
    } catch {}
  }
}

// Presety chatu (src/presets, uživatel 26. 11.: na začátku chatu výběr presetu, preset = specifické skills + plán
// postupu). Každý preset = primární agent OpenCode BEZ vlastního promptu (vlastní prompt by nahradil základní prompt
// OpenCode a model by hůř zacházel s nástroji) → je i v nativním výběru agenta. Plán a povinné skills přidá do
// systémového promptu relace czek-guard (src/guard/presets.mjs) z presets.json vedle pluginu. Naše agenty poznáme
// podle začátku popisu; agenta uživatele se stejným jménem nepřepíšeme.
const PRESET_MARK = 'czek-ai preset:';
const PRESETS_DIR = path.join(__dirname, 'presets');
// Vlastní presety uživatele (settings.customPresets, editor ve výběru v nové relaci): agent `my-…`, plán povinný.
const CUSTOM_ID = /^my-[a-z0-9-]{1,40}$/;
function customPresets(list) {
  return (Array.isArray(list) ? list : []).filter((p) => p && CUSTOM_ID.test(p.id || '') && typeof p.plan === 'string' && p.plan.trim()).slice(0, 24).map((p) => ({
    id: p.id, agent: p.id, color: /^#[0-9a-f]{6}$/i.test(p.color || '') ? p.color : '#8A8F98', icon: null,
    name: String(p.name || p.id).slice(0, 40), tag: String(p.tag || '').slice(0, 40), desc: String(p.desc || '').slice(0, 160),
    nameEn: String(p.name || p.id).slice(0, 40), descEn: String(p.desc || '').slice(0, 160),
    skills: (Array.isArray(p.skills) ? p.skills : []).filter((x) => /^[a-z0-9][a-z0-9-]{0,63}$/.test(x)).slice(0, 12), plan: p.plan.trim().slice(0, 12000), custom: true,
  }));
}
/** Presety ze src/presets (+ vlastní před obecným chatem): jméno/popis v jazyce lang, plán z <id>.md (null = bez plánu). */
function presetsData(lang = 'cs', custom = []) {
  let spec;
  try { spec = JSON.parse(fs.readFileSync(path.join(PRESETS_DIR, 'presets.json'), 'utf8')); } catch { spec = { presets: [] }; }
  const t = (o, id) => (o && (o[lang] || o.cs || o.en)) || id;
  const out = (Array.isArray(spec.presets) ? spec.presets : []).filter((p) => p && /^[a-z0-9-]+$/.test(p.id || '') && /^[a-z0-9-]+$/.test(p.agent || '')).map((p) => {
    let plan = null;
    if (p.goal) { try { plan = fs.readFileSync(path.join(PRESETS_DIR, p.id + '.md'), 'utf8').replace(/^\s*<!--[\s\S]*?-->\s*/, '').trim() || null; } catch {} }
    return { id: p.id, agent: p.agent, color: p.color || null, icon: p.icon || null, name: t(p.name, p.id), tag: t(p.tag, ''), desc: t(p.desc, ''), nameEn: p.name?.en || p.id, descEn: p.desc?.en || '', skills: Array.isArray(p.skills) ? p.skills : [], ...(Array.isArray(p.core) ? { core: p.core } : {}), plan };
  });
  const mine = customPresets(custom).filter((c) => !out.some((p) => p.agent === c.agent));
  const gi = out.findIndex((p) => p.agent === 'build');
  if (gi < 0) return [...out, ...mine];
  return [out[gi], ...out.filter((_, i) => i !== gi), ...mine]; // výchozí volba první, vlastní na konci u tlačítka „Vlastní preset“
}
/** Zapíše primární agenty presetů a presets.json pro guard; available = povolené skills (Set) nebo null. Vrátí agenty. */
function applyPresets(cfg, on, available = null, custom = []) {
  const agents = cfg.agent && typeof cfg.agent === 'object' ? { ...cfg.agent } : {};
  for (const [k, v] of Object.entries(agents)) if (typeof v?.description === 'string' && v.description.startsWith(PRESET_MARK)) delete agents[k];
  const data = {};
  const skillRules = typeof cfg.permission === 'string' ? cfg.permission : cfg.permission?.skill ?? cfg.permission?.['*'];
  const permitted = (name) => {
    if (!skillRules || skillRules === 'allow') return true;
    if (typeof skillRules !== 'object') return false;
    const rule = Object.entries(skillRules).findLast(([pattern]) => path.matchesGlob(name, pattern));
    return rule?.[1] === 'allow';
  };
  if (on) {
    for (const p of presetsData('en', custom)) {
      if (!p.plan || p.agent === 'build' || p.agent === 'plan' || agents[p.agent]) continue;
      agents[p.agent] = { mode: 'primary', description: `${PRESET_MARK} ${p.nameEn} – ${p.descEn}` };
      data[p.agent] = { id: p.id, name: p.nameEn, skills: p.skills.filter((s) => (!available || available.has(s)) && permitted(s)), ...(p.core ? { core: p.core } : {}), plan: p.plan };
    }
  }
  if (Object.keys(agents).length) cfg.agent = agents; else delete cfg.agent;
  const file = path.join(GUARD_DIR(), 'presets.json');
  try {
    if (Object.keys(data).length) { fs.mkdirSync(GUARD_DIR(), { recursive: true }); fs.writeFileSync(file, JSON.stringify({ agents: data }, null, 2) + '\n'); }
    else fs.rmSync(file, { force: true });
  } catch {}
  return Object.keys(data);
}

/** preset-extras.json pro guard (kombinace presetů): { sessions: { id: [agent…] }, pending }; on === false = smazat. */
function writeExtrasState(state, on = true) {
  const file = path.join(GUARD_DIR(), 'preset-extras.json');
  try {
    const list = (a) => (Array.isArray(a) ? [...new Set(a.filter((x) => typeof x === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(x)))].slice(0, 4) : []);
    const sessions = Object.fromEntries(Object.entries(state?.sessions || {}).filter(([k, v]) => /^[\w-]{4,80}$/.test(k) && Array.isArray(v)).slice(-500).map(([k, v]) => [k, list(v)]));
    const pending = state?.pending && Number(state.pending.at) ? { extras: list(state.pending.extras), at: Number(state.pending.at) } : null;
    if (!on || (!Object.keys(sessions).length && !pending)) { fs.rmSync(file, { force: true }); return; }
    fs.mkdirSync(GUARD_DIR(), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ sessions, pending }, null, 1) + '\n');
  } catch {}
}

/**
 * Sloučí blok do existující konfigurace (ostatní obsah zachová, zálohu uloží jako .bak).
 * @returns {{file: string, changed: boolean}}
 */
// OpenCode před prvním pluginem nainstaluje do složky s nastavením balíček @opencode-ai/plugin z npm (62 MB) a čeká na něj: na nové
// instalaci 10–60 s po otevření okna bez modelů, ve škole i déle (změřeno 25. 12. 2026). Pluginy czek-ai ho nepotřebují (schémata
// nástrojů si umí sestavit samy, src/guard/search.mjs). Instalaci OpenCode přeskočí, když je tu node_modules a zámek, který balíček
// uvádí. Jakmile si uživatel přidá vlastní plugin nebo nástroj, zámek zmizí a OpenCode balíček nainstaluje. CZEK_PLUGIN_NPM=1 = postaru.
function skipPluginInstall(cfg) {
  const at = (f) => path.join(CONFIG_DIR(), f), mark = at('opencode.zdarma-deps'), mine = fs.existsSync(mark);
  const ours = (p) => /[\\/]plugins[\\/](?:czek-guard|omniroute)[\\/]/.test(String(Array.isArray(p) ? p[0] : p));
  const scripts = (d) => { try { return fs.readdirSync(at(d)).some((f) => /\.[cm]?[jt]s$/.test(f)); } catch { return false; } };
  const needs = () => { try { return /from\s*["']@opencode-ai\/plugin["']/.test(fs.readFileSync(path.join(PLUGIN_DIR(), 'dist', 'index.js'), 'utf8')); } catch { return false; } }; // nová verze pluginu OmniRoute, kde úprava NO_DEP nesedí
  const own = (Array.isArray(cfg.plugin) ? cfg.plugin : []).some((p) => !ours(p)) || needs() || ['plugin', 'plugins', 'tool', 'tools'].some(scripts);
  try {
    if (mine && (own || process.env.CZEK_PLUGIN_NPM === '1')) {
      for (const f of ['package-lock.json', 'package.json', 'opencode.zdarma-deps']) fs.rmSync(at(f), { force: true });
      try { fs.rmdirSync(at('node_modules')); } catch { /* není prázdná → něco už v ní je, nechat */ }
    }
    if (mine || own || process.env.CZEK_PLUGIN_NPM === '1' || ['node_modules', 'package.json', 'package-lock.json'].some((f) => fs.existsSync(at(f)))) return;
    const dependencies = { '@opencode-ai/plugin': '*' };
    fs.mkdirSync(at('node_modules'), { recursive: true });
    fs.writeFileSync(at('package.json'), JSON.stringify({ dependencies }, null, 2) + '\n');
    fs.writeFileSync(at('package-lock.json'), JSON.stringify({ name: 'opencode', lockfileVersion: 3, requires: true, packages: { '': { dependencies } } }, null, 2) + '\n');
    fs.writeFileSync(mark, 'Balíček @opencode-ai/plugin czek-ai nepotřebuje. Smaž tenhle soubor i package-lock.json, když ho chceš.\n');
  } catch { /* jen zrychlení prvního startu */ }
}

function writeConfig(port, models, o = {}) {
  const file = CONFIG_FILE();
  const cfg = readConfig();
  const before = JSON.stringify(cfg);
  cfg.$schema = cfg.$schema || 'https://opencode.ai/config.json';
  const localId = require('./localStrata').PROVIDER;
  const generated = new Set([localId, ...require('./chatProviders').PROVIDERS.map(source => source.id), ...require('./agents').PROVIDERS]);
  if (Array.isArray(cfg.enabled_providers) && cfg.enabled_providers.some(id => generated.has(id))) {
    cfg.enabled_providers = cfg.enabled_providers.filter(id => !generated.has(id));
    if (!cfg.enabled_providers.length) delete cfg.enabled_providers;
  }
  const onlyZdarma = JSON.stringify(cfg.enabled_providers) === JSON.stringify(['zdarma']);
  let authChanged = false;

  if (o.omniUrl && o.omniKey) {
    // Přímé napojení OpenCode → OmniRoute přes oficiální @omniroute/opencode-plugin.
    // V nabídce jsou sjednocené modely (lkgp combo napříč poskytovateli), tierlisty a auto/coding;
    // surové duplicity jednotlivých poskytovatelů jsou skryté (pokud není onlyTiers === false).
    const entry = installOmniPlugin(o.pluginSrc);
    authChanged = writeOmniAuth(o.omniUrl, o.omniKey);
    // Disková cache katalogu = jediná záloha pluginu, když /v1/models při vzniku instance nestihne odpovědět
    // (bez ní instance zůstane bez modelů, „No model results“, 13. 11.). Mazat jen při změně modelů (klíče).
    if (o.freshModels) clearOmniPluginCache();
    const plugOpts = {
      providerId: 'omniroute',
      baseURL: o.omniUrl,
      ...(o.onlyTiers === false ? {} : { features: { visibleModels: leanVisible(o) } }),
    };
    const plugins = Array.isArray(cfg.plugin) ? cfg.plugin.filter((p) => {
      if (typeof p === 'string') return !p.includes('omniroute');
      if (Array.isArray(p)) return p[1]?.providerId !== 'omniroute' && !String(p[0] || '').includes('omniroute');
      return true;
    }) : [];
    plugins.push([entry, plugOpts]);
    cfg.plugin = plugins;
    if (cfg.provider && 'zdarma' in cfg.provider) {
      delete cfg.provider.zdarma;
      if (!Object.keys(cfg.provider).length) delete cfg.provider;
    }
    if (onlyZdarma) delete cfg.enabled_providers;
    // Vestavěný poskytovatel „opencode“ (free modely Zen přímo v OpenCode) obchází OmniRoute: žádná záloha
    // při limitu ani hlídání zaseknutého streamu. 9. 11. na něm chat 69 min visel v půlce zápisu souboru
    // a OmniRoute nedostal jediný dotaz. Proto je v nabídce skrytý (o.builtinFree === true ho vrátí).
    // Poskytovatele, které si uživatel sám připojil v OpenCode, se to netýká.
    // 26. 11. (uživatel: „silně implementuj dsh-our-free-model“): Zen pustí free modely JEN skutečnému klientovi
    // OpenCode (jiný klient: „Free models work in OpenCode“ – dsh se proto za OpenCode vydává, czek-ai ne; czek-ai
    // OpenCode JE). Bez přihlášení OpenCode nabízí jen free modely Zen (9 ks: DeepSeek V4.1 Flash, GLM 5.3 Flash,
    // Nemotron 3 Ultra, Big Pickle…). Ochrany proti 9. 11.: chunkTimeout utne zaseknutý stream (60 s bez dat místo
    // 5 min) a czek-guard po limitu/chybě Zen pokračuje sám na tieru Max (guard: zenFallback).
    const dis = new Set(Array.isArray(cfg.disabled_providers) ? cfg.disabled_providers : []);
    if (o.builtinFree === true) dis.delete('opencode'); else dis.add('opencode');
    if (dis.size) cfg.disabled_providers = [...dis]; else delete cfg.disabled_providers;
    applyZen(cfg, o.builtinFree === true);
    applyRouted(cfg, o.routed);
    const isOurs = (v) => !v || /^(zdarma|omniroute)\//.test(v) || (o.builtinFree !== true && /^opencode\//.test(v));
    if (isOurs(cfg.model)) cfg.model = DEFAULT_MODEL;
    // auto/fast už v nabídce není (slabé modely); kdo ho měl vybraný, dostane výchozí model
    // dřívější výchozí auto/coding a auto/fast (už není v nabídce) → tier Max
    if (cfg.model === 'opencode-omniroute/auto/fast' || cfg.model === 'opencode-omniroute/auto/coding') cfg.model = DEFAULT_MODEL;
    if (isOurs(cfg.small_model) || cfg.small_model === 'opencode-omniroute/auto/fast') cfg.small_model = SMALL_MODEL;
    // kompakce: dřív vždy auto/coding (OmniRoute ho řadí sám, bez znalosti mrtvých modelů czek-ai); teď model relace
    const cm = cfg.agent?.compaction?.model;
    if (typeof cm === 'string' && (cm === 'opencode-omniroute/auto/coding' || isOurs(cm))) {
      const { model: _m, ...rest } = cfg.agent.compaction;
      cfg.agent = { ...cfg.agent, compaction: rest };
      if (!Object.keys(cfg.agent.compaction).length) delete cfg.agent.compaction;
      if (!Object.keys(cfg.agent).length) delete cfg.agent;
    }
    // Plugin OmniRoute dává agentovi nástroj omniroute_sync_models (obnova katalogu). Modely spravuje czek-ai,
    // agentovi nástroj jen přidává ~1 kB popisu do každého kroku a lákadlo k volání mimo úkol. Volbu uživatele nechá.
    // Kontroloví subagenti na silných routách OmniRoute (o.reviewer === false je vypne)
    applyReviewers(cfg, o.reviewer !== false, DEFAULT_MODEL, 'opencode-omniroute/zdarma-high');
    if (!cfg.tools || cfg.tools.omniroute_sync_models === undefined) cfg.tools = { ...(cfg.tools || {}), omniroute_sync_models: false };
  } else {
    const block = providerBlock(port, models, o);
    cfg.provider = { ...(cfg.provider || {}), zdarma: block };
    // Zbytek po režimu s OmniRoute, který teď neběží: plugin by nabízel modely, které neodpoví, a výchozí model by mířil na ně.
    if (Array.isArray(cfg.plugin)) cfg.plugin = cfg.plugin.filter((p) => !(Array.isArray(p) && p[1]?.providerId === 'omniroute'));
    // Výchozí model: tierlist Max – nejsilnější modely první, po vyčerpání záložní High → Mid → Low
    // (pro názvy relací Low). Přepíše jen prázdnou hodnotu nebo model Zdarmy, který už v nabídce není
    // (např. dřívější zdarma/auto); vlastní volbu uživatele nechá. o.migrateDefault: jednorázově přepnout
    // dřívější výchozí zdarma/high (nastavila ho Zdarma do 0.9.1, ne uživatel) na Max.
    const stale = (v) => !v || /^opencode-omniroute\//.test(v) || (/^zdarma\//.test(v) && !(v.slice(7) in block.models));
    const first = Object.keys(block.models)[0];
    const best = 'max' in block.models ? 'zdarma/max' : 'high' in block.models ? 'zdarma/high' : `zdarma/${first || 'auto'}`;
    if (stale(cfg.model) || (o.migrateDefault && cfg.model === 'zdarma/high')) cfg.model = best;
    if (stale(cfg.small_model)) cfg.small_model = 'low' in block.models ? 'zdarma/low' : cfg.model;
    // „Jen tierlisty“: v nabídce OpenCode jen poskytovatel Zdarma (skryje vestavěné modely OpenCode).
    // enabled_providers ["zdarma"] skryje v OpenCode i jeho dialog „Připojit poskytovatele“ (seznam webů,
    // Z.AI…). S o.ocProviders (výchozí ve Zdarmě) se omezení nepíše: tierlisty Zdarmy zůstanou bez
    // jednotlivých modelů a vedle nich jde v OpenCode připojit další poskytovatele po svém.
    if (o.onlyTiers !== false && Array.isArray(o.tiers) && !o.ocProviders) cfg.enabled_providers = ['zdarma'];
    else if (onlyZdarma) delete cfg.enabled_providers;
    // Kontroloví subagenti na silných modelech Zdarmy (silný = Max, alt = High; jinak totéž)
    const strong = 'max' in block.models ? 'zdarma/max' : best;
    applyReviewers(cfg, o.reviewer !== false, strong, 'high' in block.models ? 'zdarma/high' : strong);
    if ('max' in block.models && stale(cfg.agent?.compaction?.model)) {
      cfg.agent = { ...(cfg.agent || {}), compaction: { ...(cfg.agent?.compaction || {}), model: 'zdarma/max' } };
    }
  }

  // Starší výstupy nástrojů (čtení souborů, výpisy příkazů) průběžně zahazovat – OpenCode to má ve
  // výchozím stavu vypnuté a agent pak v každém kroku posílá celou historii (163–177k tokenů, 8. 11.).
  // Vlastní nastavení uživatele se nemění.
  // preserve_recent_tokens: kolik posledních zpráv zůstane po zkrácení doslova. Výchozí OpenCode = čtvrtina okna
  // (~20 000 z 96 000), které k promptu a nástrojům czek-ai přidalo tolik, že zbývalo málo místa a zkracovalo se dokola
  // (test/bench-context.js). Naše dřívější výchozí nastavení se doplní, vlastní nastavení uživatele zůstane.
  if (cfg.compaction === undefined || JSON.stringify(cfg.compaction) === '{"auto":true,"prune":true}') cfg.compaction = { auto: true, prune: true, preserve_recent_tokens: KEEP_RECENT };
  require('./chatTitle').applyTitleDefaults(cfg);
  applyFullAuto(cfg, !!o.fullAuto, o.todo === true);
  applySkills(cfg, o.skillsAllow, o.skillsDeny);
  applySnapshot(cfg, o.snapshotOff ?? dirNeedsNoSnapshot(o.cwd));
  applyGuard(cfg, o.guard !== false, o.builtinFree === true ? o.zenTiers : null, o.zenTierAliases);
  applyFramer(cfg, o.framer === true);
  applyCodeMode(cfg, o.guard !== false && o.codemode !== false); // MCP servery → mcp_search + mcp_execute v czek-guard
  // presety jen s guardem (plán a skills do promptu přidává on); o.presets === false = vypnuto
  applyPresets(cfg, o.guard !== false && o.presets !== false, Array.isArray(o.skillsAllow) ? new Set(o.skillsAllow) : null, o.customPresets);
  writeExtrasState(o.extrasState, o.guard !== false && o.presets !== false); // kombinace presetů (čte guard)
  // pravidla učitele (přepínač po relacích čte guard) – jen s guardem; o.teacher === false = vypnuto
  applyTeacher(cfg, o.guard !== false && o.teacher !== false, o.teacherState);
  applyCommands(cfg, o.commands !== false, { guard: o.guard !== false }); // /ralph, /unlazy, režimy (src/commands.js)
  applyDcp(cfg, o.dcp === true && process.env.CZEK_DCP !== '0'); // stahuje se z npm (~80 s při prvním startu)
  applyTodo(cfg, o.todo === true);
  // Pokyny pro agenta (soubor vedle konfigurace, cesta v "instructions"); o.agentTips === false = vypnuto
  const tips = AGENT_TIPS_FILE();
  const coaching = COACHING_FILE();
  const list = Array.isArray(cfg.instructions) ? cfg.instructions.filter((x) => x !== tips && x !== coaching) : [];
  fs.mkdirSync(CONFIG_DIR(), { recursive: true });
  let savedCoaching;
  try { savedCoaching = fs.readFileSync(coaching, 'utf8'); } catch {}
  if (savedCoaching !== COACHING) fs.writeFileSync(coaching, COACHING);
  list.push(coaching);
  if (o.agentTips !== false) {
    fs.mkdirSync(CONFIG_DIR(), { recursive: true });
    let cur = null;
    try { cur = fs.readFileSync(tips, 'utf8'); } catch {}
    const mine = process.platform === 'win32' ? AGENT_TIPS : AGENT_TIPS.replace(/^- Shell: bash is Git Bash.*\n/m, '').replace('`taskkill //IM node.exe`, ', ''); // na Linuxu žádný Git Bash není
    const text = o.reviewer === false ? mine.replace(/^- The task tool has a read-only "reviewer".*\n/m, '') : mine;
    if (cur !== text) fs.writeFileSync(tips, text);
    list.push(tips);
  }
  // počítač a uživatel (o.sysInfo z main.js; bez něj, např. v testech, nic)
  const sysf = SYSTEM_FILE();
  const si = list.indexOf(sysf);
  if (si >= 0) list.splice(si, 1);
  if (o.sysInfo) {
    const text = systemContext(o.sysInfo);
    let cur = null;
    try { cur = fs.readFileSync(sysf, 'utf8'); } catch {}
    fs.mkdirSync(CONFIG_DIR(), { recursive: true });
    if (cur !== text) fs.writeFileSync(sysf, text);
    list.push(sysf);
  }
  // pracovní postup + směrovač skills trvale zapnutý (o.method !== false a přibalený skill existuje)
  const meth = METHOD_FILE();
  const mi = list.indexOf(meth);
  if (mi >= 0) list.splice(mi, 1);
  if (o.method !== false && o.methodSkill && fs.existsSync(o.methodSkill)) {
    const text = methodInstructions(o.methodSkill);
    let cur = null;
    try { cur = fs.readFileSync(meth, 'utf8'); } catch {}
    fs.mkdirSync(CONFIG_DIR(), { recursive: true });
    if (cur !== text) fs.writeFileSync(meth, text);
    list.push(meth);
  } else {
    try { fs.rmSync(meth, { force: true }); } catch {}
  }
  // caveman trvale zapnutý (o.caveman !== false a přibalený skill existuje)
  const cave = CAVEMAN_FILE();
  const li = list.indexOf(cave);
  if (li >= 0) list.splice(li, 1);
  if (o.caveman !== false && o.cavemanSkill && fs.existsSync(o.cavemanSkill)) {
    const text = cavemanInstructions(o.cavemanSkill);
    let cur = null;
    try { cur = fs.readFileSync(cave, 'utf8'); } catch {}
    fs.mkdirSync(CONFIG_DIR(), { recursive: true });
    if (cur !== text) fs.writeFileSync(cave, text);
    list.push(cave);
  } else {
    try { fs.rmSync(cave, { force: true }); } catch {}
  }
  if (list.length) cfg.instructions = list; else delete cfg.instructions;
  const connected = { ...o.connectedProviders, ...(o.localProvider ? { [localId]: o.localProvider } : {}) };
  for (const id of generated) {
    if (connected[id]) {
      (cfg.provider ||= {})[id] = connected[id];
      if (Array.isArray(cfg.enabled_providers)) cfg.enabled_providers.push(id);
    } else if (cfg.provider) delete cfg.provider[id];
  }
  // v záložním režimu jen obnovit náš seznam z minula: chyběl by v něm poskytovatel zdarma a OpenCode by zůstal bez modelů
  if ((o.omniUrl && o.omniKey) || cfg.enabled_providers?.includes?.(LEAN_MARK)) applyLeanCatalog(cfg);
  if (cfg.provider && !Object.keys(cfg.provider).length) delete cfg.provider;
  if (o.localProvider) {
    // Let OpenCode compact with the session model when our generated cloud default was installed.
    const compaction = cfg.agent?.compaction;
    if (compaction && ['zdarma/max', 'opencode-omniroute/zdarma-max'].includes(compaction.model) && Object.keys(compaction).length === 1) {
      delete cfg.agent.compaction;
    }
  }
  const restored = readConfig.restored;
  readConfig.restored = null;
  skipPluginInstall(cfg);
  const changed = JSON.stringify(cfg) !== before || !!restored;
  if (changed) {
    fs.mkdirSync(CONFIG_DIR(), { recursive: true });
    // po obnově ze zálohy .bak nepřepisovat (rozbitý originál je v .broken)
    if (fs.existsSync(file) && !restored) fs.copyFileSync(file, file + '.bak');
    fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n');
  }
  return { file, changed: changed || authChanged };
}

function isConfigured(port, omniUrl) {
  try {
    const cfg = readConfig();
    if (omniUrl) return Array.isArray(cfg?.plugin) && cfg.plugin.some((p) => Array.isArray(p) && p[1]?.providerId === 'omniroute' && p[1]?.baseURL === omniUrl);
    if (Array.isArray(cfg?.plugin) && cfg.plugin.some((p) => Array.isArray(p) && p[1]?.providerId === 'omniroute')) return true;
    return cfg?.provider?.zdarma?.options?.baseURL === `http://127.0.0.1:${port}/v1`;
  } catch { return false; }
}

module.exports = { restoreOmniPluginCache, clearOmniPluginCache, parseJsonc, installOmniPlugin, applyCodeMode, applyFramer, CODEMODE_FILE, PRESET_MARK, presetsData, applyPresets, writeExtrasState, customPresets, CUSTOM_ID, applyZen, ZEN_CHUNK_MS, applyTeacher, writeTeacherState, TEACHER_DIR, TEACHER_MARK, teacherAvailable, AUTO_CONTEXT, COMBO_OUTPUT, DEFAULT_MODEL, SMALL_MODEL, writeConfig, isConfigured, writeOmniAuth, clearOmniPluginCache, omniPluginCacheExists, omniSnapshotFingerprint, providerBlock, modelEntries, tierEntries, unitedEntries, leanVisible, provenModelKeys, CONFIG_FILE, AUTH_FILE, PLUGIN_DIR, FULL_AUTO, PERM_BACKUP, homeInGit, hasEmbeddedGitRepos, dirNeedsNoSnapshot, SNAP_MARK, AGENT_TIPS, AGENT_TIPS_FILE, GUARD_DIR, ROUTED_FILE, CAVEMAN_FILE, cavemanInstructions, METHOD_FILE, methodInstructions, SYSTEM_FILE, systemContext };
