# 11 · Plugin OmniRoute uvnitř OpenCode

Kapitola popisuje oficiální plugin `@omniroute/opencode-plugin` ve verzi, kterou czek-ai instaluje do konfigurace OpenCode. Plugin dodává OpenCode tři věci: přihlášení klíčem (auth), seznam modelů a kombinací (provider.models a statický blok `provider.<id>` přes config hook) a obalení HTTP požadavků na OmniRoute (fetch wrapper). Navíc obsahuje nástroj `omniroute_sync_models` a dva příkazy, které czek-ai při instalaci z konfigurace vypíná. czek-ai plugin nepřepisuje jako zdroj: kopíruje `dist/index.js`, na kopii provede textové náhrady (patch) a zapisuje mu volby a `auth.json`. Vše níže odpovídá kódu v tomto repozitáři.

S OpenCode 1.19.5 a touto konfigurací vzniká seznam modelů jen ze statického bloku config hooku; dynamický hook `provider.models` se nevolá (viz 4.1). Interceptor s telemetrií na požadavky modelů nezasahuje, protože `baseURL` od czek-ai nekončí na `/v1` (viz 5.2).

Plugin v `src/index.ts` (cesty `or:` jsou od kořene balíčku `@omniroute/opencode-plugin`, verze 0.2.1; kotvy míří do TypeScript zdroje, spouští se sestavený `dist/index.js`) řeší čtyři oblasti: katalog modelů s cache (TTL, disková záloha, rozhodnutí „teplý start“), převod surových záznamů `/v1/models` a `/api/combos` na modely OpenCode (LCD pro kombinace, obohacení názvy a cenami z `/api/pricing`), úpravu požadavků (Bearer, schémata pro Gemini, telemetrie) a pozadí (automatická synchronizace každých 5 minut). Zápisy do ladicího záznamu jsou redigované: hlavičky s tajemstvím dostanou hodnotu `[REDACTED]` a chybový text se čistí od přihlašovacích údajů. Na straně czek-ai navazuje `src/opencode.js` (`writeConfig`, patch, lehký katalog) a `src/main.js` (pořadí startu OmniRoute, čekání na katalog).

Kapitoly se sousedními tématy: `01-start.md` (pořadí startu appky), `06-guard-rizeni.md` (hlídač smyček nad stejnými relacemi OpenCode).

## Vstup

- Instalace OmniRoute s balíčkem pluginu: `findPlugin()` v `src/omniroute.js` (volá `src/opencode.js:92`).
- Konfigurace OpenCode `opencode.json` (globální, `CONFIG_FILE`, `src/opencode.js:14`).
- Přihlašovací údaje v `auth.json` (`AUTH_FILE`, `src/opencode.js:17`), pod klíči `opencode-omniroute` a `omniroute`.
- Volby pluginu zapsané czek-ai (`src/opencode.js:847-851`): `providerId: 'omniroute'`, `baseURL` a `features.visibleModels`.

## Výstup

- Statický blok `provider.opencode-omniroute` (config hook) s klíči bez prefixu (viz 4.3 a 4.4). Modely v OpenCode se proto jmenují např. `opencode-omniroute/zdarma-max`.
- Hook `provider.models` s klíči `omniroute/<id>` je definovaný, OpenCode 1.19.5 ho pro tohoto poskytovatele nevolá (viz 4.1).
- Obalený `fetch` (ladění, Gemini, interceptor), viz 5.
- Záznamy na disku: `<data>/plugins/omniroute-<providerId>.json` (snapshot katalogu), `omniroute-debug-<providerId>.jsonl` (jen při zapnutém ladění), `omniroute-startup-diagnostics.log` (jen při `startupDebug`).

---

## 1. Instalace a patch souboru `dist/index.js` (czek-ai)

### 1.1 Kopie a kontrola, zda je kopie aktuální

`installOmniPlugin(pluginSrc)` (`src/opencode.js:91`) cílí na `<CONFIG_DIR>/plugins/omniroute` (`PLUGIN_DIR`, `src/opencode.js:18`). Zdrojová složka se najde přes `findPlugin()`; chyba při nenalezení: `Oficiální plugin @omniroute/opencode-plugin nebyl v instalaci OmniRoute nalezen.` (`src/opencode.js:93`).

Kopie se přeskočí (`same = true`), pokud platí všechny podmínky (`src/opencode.js:100-106`):

1. existuje `dist/index.js` v cíli,
2. verze `package.json` zdroje a cíle je stejná,
3. cílový `dist/index.js` obsahuje značky: `/*zdarma-combo-display*/`, `AUTO_MARK` (`/*czek-auto-context-3*/`), `NO_DEP_MARK` (`/*czek-no-plugin-dep*/`), `VISION_MARK` (`/*czek-vision*/`), `WARM_HOLD_MARK` (`/*czek-warm-hold*/`).

Pokud některá podmínka neplatí (včetně chyby čtení v `try`), provede se kopie `package.json` a `dist/` (`fs.cpSync`, `src/opencode.js:110-111`) a patch. Kontroluje se jen těchto pět značek; náhrada, která nic nenajde, se tiše přeskočí (následky viz 13.2). S verzí pluginu 0.2.1 se uplatní všech deset náhrad z 1.2.

Cesta výstupu je vrácena s lomítky `/` (`src/opencode.js:171`).

### 1.2 Náhrady v kódu pluginu

Náhrady běží nad textem `dist/index.js` (`String.replace`; funkční varianta s `() => …` vkládá text doslova). Pořadí a účel:

| # | Hledaný text (zkráceno) | Co vloží czek-ai | Kotva |
|---|---|---|---|
| a | `name: combo.name && combo.name.trim()…` | jméno kombinace = `combo.displayName`, pak `combo.name`, pak `combo.id` | `src/opencode.js:95` «'name: combo.name && combo.name.trim()» |
| b | `const displayName = hasMembers && compressionSuffix…` | základ názvu `labelBase` = `displayName` kombinace nebo `friendlyName` | `src/opencode.js:99` «const displayName = hasMembers && compressionSuffix» |
| c | `function passesComboAllowlist(combo, visible) {` | podmínka `!visible \|\| combo?.id`: každá kombinace s `id` allowlistem projde, `visibleModels` tedy omezuje jen jednotlivé modely | `src/opencode.js:102` «function passesComboAllowlist(combo, visible)» |
| d | `return models;` před `function createOmniRouteFetchInterceptor(` | `return czekClampAuto(models);` a definice `AUTO_CLAMP_FN` | `src/opencode.js:106` «AUTO_CLAMP_FN + 'function» |
| e | `options: { baseURL, apiKey }, models` (statický blok) | `models: czekClampAuto(models)` | `src/opencode.js:109` «models: czekClampAuto(models)» |
| f | `import { tool } from "@opencode-ai/plugin";` | `NO_DEP_SHIM`: náhradní `tool` bez závislosti | `src/opencode.js:112` «import { tool } from "@opencode-ai/plugin";» |
| g | řádek `const key = buildComboKey(...)` ve statickém bloku | obrázek u kombinací `zdarma-*` a `auto/*` | `src/opencode.js:116` «entry.attachment = true; entry.modalities» |
| h | `const comboApiBlock = (() => {` | u těchto kombinací `capabilities.attachment = true; capabilities.input.image = true;` | `src/opencode.js:119` «capabilities.attachment = true; capabilities.input.image = true;» |
| i | `cache.set(cacheKey, {…})` v `doRefresh` (config hook) | pokud selhal `/v1/models` a existuje warm snapshot, uloží se data snapshotu | `src/opencode.js:124` «modelsFetchThrew && warmSnapshot ? {» |
| j | `config: configWithSyncCommand, tool: {…}` na konci | `config: baseConfigHook` (bez příkazů a bez nástroje) | `src/opencode.js:139` «['no-sync-tool', /config: configWithSyncCommand» |

Zkrácení klíčů: `ZDARMA_*` a `czek-*` značky jsou jen komentáře v JS (`/* … */`), kontrola podle nich je prostý `includes`.

### 1.3 Regulární výrazy a úpravy limitů doslova

- `VISION_RE` = `/^(zdarma-|auto\/)/` (`src/opencode.js:82` «const VISION_RE = »). Testuje `String(combo.name || "")`. Při shodě statický blok nastaví `entry.attachment = true` a `entry.modalities = { input: <dosavadní vstupy nebo ["text"], plus "image", bez duplicit>, output: <dosavadní výstupy nebo ["text"]> }`; dynamická varianta nastaví `capabilities.attachment = true` a `capabilities.input.image = true`.
- `CLAUDE_55_PLUS_RE` = `/claude[-_](?:(?:opus|sonnet|haiku|fable|mythos)[-_])?(?:5[._-](?:[5-9]|\d{2,})|(?:[6-9]|\d{2,})(?:[._-]\d+)?)(?=$|[^0-9])/i` (`src/opencode.js:36` «const CLAUDE_55_PLUS_RE = »).

`czekClampAuto(models)` (`src/opencode.js:52` «const AUTO_CLAMP_FN = ») projde všechny položky (klíč, model) a mění je na místě. Model bez `limit` přeskočí.

1. `auto` = klíč odpovídá `(^|\/)auto(\/|$)` (`src/opencode.js:56` «const auto = /»).
2. Když `auto` nebo klíč odpovídá `(^|\/)zdarma-` a `limit.output` není ≥ 16 000, nastaví `limit.output = 16000` (`src/opencode.js:57` «if ((auto »).
3. Když klíč odpovídá `CLAUDE_55_PLUS_RE`: `limit.output` aspoň 32 000 a `limit.context` aspoň 200 000; další krok se už neprovede (`src/opencode.js:58` «if (c55Re.test(key))»).
4. Jen pro `auto`: `limit.context` = 96 000, když není > 0 nebo je větší; `limit.input` větší než 96 000 se sníží na 96 000 (`src/opencode.js:64` «if (!(m.limit.context > 0)»).

Ve statickém bloku se funkce volá nad hotovými `models` v `buildStaticProviderEntry`, takže kombinace bez `limit` (viz 4.4) zůstane bez limitu.

---

## 2. Volby pluginu a jejich ověření

### 2.1 Schéma voleb (strict)

Volby se čtou jako druhý prvek `[name, opts]` v `plugin` (`or:@omniroute/opencode-plugin/src/index.ts:1090`, `export const OmniRoutePlugin: Plugin = async (_input, options) => {`). Každá volba prochází Zod schématem `optionsSchema` (`or:@omniroute/opencode-plugin/src/index.ts:210`). Neznámé klíče a prázdné hodnoty způsobí chybu `Invalid @omniroute/opencode-plugin options` (`or:@omniroute/opencode-plugin/src/index.ts:461`).

Pole `optionsSchema`: `providerId` (slug `^[a-z0-9-]+$`, `or:@omniroute/opencode-plugin/src/index.ts:215`), `displayName`, `modelCacheTtl` (kladné číslo, ms), `autoSyncIntervalMs` (celé číslo ≥ 0), `baseURL` (http/https), `managementReadToken`, `features`.

Pole `featuresSchema` (`or:@omniroute/opencode-plugin/src/index.ts:181`): `combos`, `autoCombos` (přijato, nepoužito), `enrichment`, `compressionMetadata`, `geminiSanitization`, `mcpAutoEmit`, `mcpToken`, `fetchInterceptor`, `usableOnly`, `visibleModels`, `hiddenModels`, `diskCache`, `diskCacheMaxAgeMs`, `providerTag`, `debugLog`, `startupDebug`, `logLevel` (`error|warn|info|debug`), `apiFormat`.

### 2.2 Výchozí hodnoty příznaků

`OMNIROUTE_FEATURE_DEFAULTS` (`or:@omniroute/opencode-plugin/src/index.ts:261`) je tabulka výchozích hodnot. Čtení příznaků v kódu je dvojí: „výchozí zapnuto“ se čte jako `!== false`, „výchozí vypnuto“ jako `=== true`.

| Příznak | Výchozí | Kotva |
|---|---|---|
| combos | zapnuto | `or:@omniroute/opencode-plugin/src/index.ts:263` «combos: true,» |
| enrichment | zapnuto | `or:@omniroute/opencode-plugin/src/index.ts:265` «enrichment: true,» |
| diskCache | zapnuto | `or:@omniroute/opencode-plugin/src/index.ts:266` «diskCache: true,» |
| providerTag | zapnuto | `or:@omniroute/opencode-plugin/src/index.ts:267` «providerTag: true,» |
| fetchInterceptor | zapnuto | `or:@omniroute/opencode-plugin/src/index.ts:268` «fetchInterceptor: true,» |
| geminiSanitization | zapnuto | `or:@omniroute/opencode-plugin/src/index.ts:269` «geminiSanitization: true,» |
| compressionMetadata | vypnuto | `or:@omniroute/opencode-plugin/src/index.ts:271` «compressionMetadata: false,» |
| usableOnly | vypnuto | `or:@omniroute/opencode-plugin/src/index.ts:272` «usableOnly: false,» |
| mcpAutoEmit | vypnuto | `or:@omniroute/opencode-plugin/src/index.ts:278` «mcpAutoEmit: false,» |
| debugLog | vypnuto | `or:@omniroute/opencode-plugin/src/index.ts:279` «debugLog: false,» |
| startupDebug | vypnuto | `or:@omniroute/opencode-plugin/src/index.ts:280` «startupDebug: false,» |

Příznaky `fetchInterceptor` a `geminiSanitization` se čtou při sestavení autentizace (`or:@omniroute/opencode-plugin/src/index.ts:609` «const wantFetchInterceptor = (features ?? {})»). `debugLog` se čte na stejném místě (`or:@omniroute/opencode-plugin/src/index.ts:611` «const wantDebugLog = (features ?? {})»).

### 2.3 Identifikátor poskytovatele

`resolveOmniRoutePluginOptions` (`or:@omniroute/opencode-plugin/src/index.ts:366`) vytvoří dvě jména:

- `providerId` s prefixem `opencode-` (pokud chybí): `opencode-omniroute` pro vstup `omniroute` (`or:@omniroute/opencode-plugin/src/index.ts:392` «rawProviderId.startsWith("opencode-")»). Kvůli bráně nativního adaptéru OpenCode 1.17.8+ (uvedeno v komentáři v kódu).
- `omnirouteProviderId` bez prefixu: `omniroute` (`or:@omniroute/opencode-plugin/src/index.ts:388` «const omnirouteProviderId = trimLeadingOpencodePrefix»). Používá se všude, kam se dostane identifikátor, který parsuje server OmniRoute (prefix modelu, `providerID`, klíče kombinací v dynamickém hooku).

Výchozí `displayName`: `OmniRoute`, pokud je `providerId` `opencode-omniroute`, jinak `OmniRoute (<providerId>)` (`or:@omniroute/opencode-plugin/src/index.ts:395-399`).

`modelCacheTtl`: pokud není kladné číslo, použije se `300_000` ms (`or:@omniroute/opencode-plugin/src/index.ts:316` «export const DEFAULT_MODEL_CACHE_TTL_MS»; podmínka `or:@omniroute/opencode-plugin/src/index.ts:401` «opts.modelCacheTtl > 0»).

### 2.4 Co czek-ai zapisuje do voleb

`writeConfig` zapíše do `plugin` (`src/opencode.js:847-858`) položku `[entry, plugOpts]` s `plugOpts = { providerId: 'omniroute', baseURL: o.omniUrl, features: { visibleModels: leanVisible(o) } }`. Volba `features` chybí, pokud `o.onlyTiers === false` (`src/opencode.js:850`); `main.js` předává `onlyTiers: settings.ocOnlyTiers !== false` (`src/main.js:1613` «onlyTiers: settings.ocOnlyTiers !== false»).

`leanVisible(o)` (`src/opencode.js:318` «function leanVisible(o = {}) {») vrací `['auto/coding', …extra]`, kde `extra` je `o.visibleModels` (je-li pole), jinak až 8 klíčů ověřených modelů: `evidence.proven(evidence.load())` seřazené podle `rank` (`src/opencode.js:315` «return Object.entries(p).sort»). Prázdné položky a druhé `auto/coding` se vyřadí (`src/opencode.js:320` «return ['auto/coding', ...extra.filter»). Chyba čtení důkazů dá prázdný seznam. `main.js` `visibleModels` ani `provenLimit` nepředává. Klíč s `/` se porovnává přesně, klíč bez `/` jako přípona za prvním `/` (viz 6.6). Ostatní volby (`autoSyncIntervalMs`, `modelCacheTtl`, `logLevel`, …) czek-ai nenastavuje. czek-ai zapisuje `baseURL` bez koncového `/v1`: adresu závodní proxy `http://127.0.0.1:<port>` (`src/race.js:1655` «const done = () => resolve(`http://127.0.0.1:»), jinak `omni.url`. Staré položky pluginu s `omniroute` v názvu nebo s `providerId: 'omniroute'` se před zápisem odfiltrují (`src/opencode.js:852-856`).

Do voleb pluginu se z parametrů `writeConfig` promítají jen `omniUrl`, `onlyTiers`, `visibleModels` a `provenLimit`; `builtinFree` a `reviewer` mění jiné části konfigurace (viz tabulka vypínačů).

---

## 3. Autentizace (auth hook)

`createOmniRouteAuthHook` (`or:@omniroute/opencode-plugin/src/index.ts:603`) vrací:

- `provider: providerId` (`or:@omniroute/opencode-plugin/src/index.ts:614` «provider: providerId,»),
- jednu metodu `api` s popiskem `` `${displayName} API Key` `` (`or:@omniroute/opencode-plugin/src/index.ts:618`) a textovým dotazem `apiKey` s hláškou `` OmniRoute API key (${providerId}) `` (`or:@omniroute/opencode-plugin/src/index.ts:623`). Model `oauth` ani `wellknown` plugin nenabízí.

Loader (`or:@omniroute/opencode-plugin/src/index.ts:628`):

1. Vezme `getAuth()`. Pokud není `type === "api"` nebo je `key` prázdný, vrátí `{}`.
2. `baseURL` = `opts.baseURL`, jinak `baseURL` z auth záznamu, jinak prázdné. Pokud je prázdné, vrátí `{ apiKey }` bez `fetch` (`or:@omniroute/opencode-plugin/src/index.ts:652` «if (!resolvedBaseURL) {»).
3. Jinak poskládá `fetch` (pořadí a zapouzdření v kapitole 5) a vrátí `{ apiKey, baseURL, fetch }`.

---

## 4. Seznam modelů

### 4.1 Dva zdroje, jeden zdroj dat

Plugin vrací z `OmniRoutePlugin` (`or:@omniroute/opencode-plugin/src/index.ts:1171-1178`) hooky `auth`, `provider` (dynamický `models`), `config` (statický blok) a `tool` (nástroj, který czek-ai vypíná, viz 9). Obě cesty čtou stejnou cache (`sharedCache`, `or:@omniroute/opencode-plugin/src/index.ts:1103`), jejíž položka obsahuje surová data: `rawModels`, `rawCombos`, `rawEnrichment`, `rawCompressionCombos`, `rawConnections`, `expiresAt` (`or:@omniroute/opencode-plugin/src/index.ts:3001` «rawModels: OmniRouteRawModelEntry[];» a následující pole, `expiresAt` na `or:@omniroute/opencode-plugin/src/index.ts:3009`).

Dynamický hook: `createOmniRouteProviderHook` (`or:@omniroute/opencode-plugin/src/index.ts:3058`), metoda `models` (`or:@omniroute/opencode-plugin/src/index.ts:3109`). Statický blok: `createOmniRouteConfigHook` (`or:@omniroute/opencode-plugin/src/index.ts:5108`) a `buildStaticProviderEntry` (`or:@omniroute/opencode-plugin/src/index.ts:4129`).

Chování OpenCode 1.19.5:

1. Config hooky se volají při inicializaci pluginů instance, jeden po druhém, a čeká se na ně; chyba se zaloguje `plugin config hook failed` a ignoruje (`oc:packages/opencode/src/plugin/index.ts:247` «try: () => Promise.resolve((hook as any).config?.(cfg))»). Studený start proto čeká na stažení katalogu.
2. Stav poskytovatelů nejdřív načte pluginy a až potom čte `cfg.provider` (`oc:packages/opencode/src/provider/provider.ts:1491` «load plugins first so config() hook runs»).
3. `provider.models` se volá jen pro `providerID`, který už je v databázi sestavené z katalogu models.dev (`oc:packages/opencode/src/provider/provider.ts:1514` «if (!provider) continue»). Poskytovatelé z konfigurace se do databáze přidávají až potom (`oc:packages/opencode/src/provider/provider.ts:1532` «extend database from config»). `opencode-omniroute` v katalogu models.dev není (odvozeno z toho, že jde o jméno vytvořené pluginem), takže dynamický hook se nevolá a platí jen statický blok.
4. `auth.loader` se volá, když jsou v `auth.json` údaje pro `opencode-omniroute`; jeho `apiKey`, `baseURL` a `fetch` se sloučí do voleb poskytovatele.
5. Poskytovatel, kterému nezbude žádný model, se smaže (`oc:packages/opencode/src/provider/provider.ts:1769` «if (Object.keys(provider.models).length === 0) {»). Prázdný „stub“ blok tedy v nabídce nic neukáže.
6. Při čtení statického bloku OpenCode doplní chybějící hodnoty: `temperature` = `false` (`oc:packages/opencode/src/provider/provider.ts:1572` «temperature: model.temperature ?? existingModel»), `toolcall` = `true` (`oc:packages/opencode/src/provider/provider.ts:1575` «toolcall: model.tool_call ?? existingModel»), `attachment` a `reasoning` = `false`, `limit.context` a `limit.output` = 0.

### 4.2 Dynamický hook `models(provider, ctx)`

V konfiguraci czek-ai s OpenCode 1.19.5 se tento hook nevolá (viz 4.1); oddíl popisuje kód pluginu.

Pořadí kroků (`or:@omniroute/opencode-plugin/src/index.ts:3109-3555`):

1. Autentizace: `ctx.auth` musí být `type === "api"` a `key` neprázdný, jinak vrátí `{}` (`or:@omniroute/opencode-plugin/src/index.ts:3113-3122`).
2. `apiKey` = `auth.key`; `managementReadToken` = `managementReadToken` z voleb, jinak `apiKey` (`or:@omniroute/opencode-plugin/src/index.ts:3123`, `or:@omniroute/opencode-plugin/src/index.ts:3126`).
3. `baseURL`: první neprázdné z voleb `baseURL`, `auth.baseURL`, `provider.options.baseURL`, jinak `""` (`or:@omniroute/opencode-plugin/src/index.ts:3140-3146`). Při prázdném výsledku se zapíše chyba `no baseURL resolvable` a vrátí se `{}` (`or:@omniroute/opencode-plugin/src/index.ts:3150`).
4. Klíč cache: `${baseURL}::sha256(apiKey + "\0" + managementReadToken)` (`or:@omniroute/opencode-plugin/src/index.ts:2976` «function modelsCacheKey»; hash `or:@omniroute/opencode-plugin/src/index.ts:2977` «createHash("sha256").update(credentialId)», výsledek `or:@omniroute/opencode-plugin/src/index.ts:2978` «return `${baseURL}::${h}`;»). Klíč tedy nikdy neobsahuje holý klíč.
5. Je-li položka v cache s `expiresAt > now`, použije se. Jinak se stahuje (kroky 6–9).
6. `/v1/models`: `fetcher(baseURL, apiKey, 10_000)` (`or:@omniroute/opencode-plugin/src/index.ts:3175`). Chyba se nezachytí a propaguje se do OpenCode.
7. `/api/combos`: jen pokud `features.combos !== false`, s `managementReadToken`, timeout 10 s (`or:@omniroute/opencode-plugin/src/index.ts:3186`). Chyba: `logger.warn("combos fetch failed, falling back to models-only catalog", err)` (`or:@omniroute/opencode-plugin/src/index.ts:3188`).
8. `/api/pricing/models` + `/api/pricing` + `/api/free-tier/summary` (obohacení): jen při `enrichment !== false`, timeout 10 s (`or:@omniroute/opencode-plugin/src/index.ts:3197`). Chyba: `enrichment fetch failed, falling back to raw ids`.
9. `/api/context/combos`: jen při `compressionMetadata === true` (`or:@omniroute/opencode-plugin/src/index.ts:3208`).
10. `/api/providers`: jen při `usableOnly === true` (`or:@omniroute/opencode-plugin/src/index.ts:3226`).
11. Zápis do cache s `expiresAt = t + modelCacheTtl` (`or:@omniroute/opencode-plugin/src/index.ts:3235-3242`). Zpráva na úrovni info (`or:@omniroute/opencode-plugin/src/index.ts:3249` «catalog refreshed for providerId»).

Mapování modelů (`or:@omniroute/opencode-plugin/src/index.ts:3303-3344`): vynechají se duplicity kanonických názvů (`canonicalDedup`, `or:@omniroute/opencode-plugin/src/index.ts:3306`), modely mimo `usable` (jen když `usableOnly` a `rawConnections.length > 0`, `or:@omniroute/opencode-plugin/src/index.ts:3285`), modely mimo allowlist/blocklist (`or:@omniroute/opencode-plugin/src/index.ts:3309`). Potom `mapRawModelToModelV2`, `applyEnrichment`, a při `providerTag !== false` `applyProviderTag` (`or:@omniroute/opencode-plugin/src/index.ts:3329`). Klíč výsledku je `model.id` (`or:@omniroute/opencode-plugin/src/index.ts:3343` «models[model.id] = model;»).

Kombinace (`or:@omniroute/opencode-plugin/src/index.ts:3364-3553`): kombinace se přeskočí, pokud je `isHidden === true` nebo (při `usableOnly`) žádný člen není usable, nebo (při allowlistu, jen v neupraveném pluginu; patch c v 1.2 to ruší) žádný člen není ve `visibleModels` (`or:@omniroute/opencode-plugin/src/index.ts:3386-3392`). Před tím se z `models` smažou klíče shodné se jménem neskryté kombinace (`or:@omniroute/opencode-plugin/src/index.ts:3370` «for (const key of Object.keys(models)) {»). Zpracují se ve smyčce až `MAX_COMBO_PASSES = 8` průchodů (`or:@omniroute/opencode-plugin/src/index.ts:3382`), protože vnořené kombinace (`kind: "combo-ref"`) musí být spočítané dřív (odložení, `or:@omniroute/opencode-plugin/src/index.ts:3420-3424`). Průchod bez postupu skončí; zbylé kombinace se do `models` nedostanou; vypíše se varování `could not resolve all nested combo-refs after` (`or:@omniroute/opencode-plugin/src/index.ts:3549-3553`), jehož text tvrdí, že budou hlásit context=0.

### 4.3 Statický blok (config hook)

Config hook běží před `auth.loader` (komentář `or:@omniroute/opencode-plugin/src/index.ts:3953-3962`). Čte `auth.json` přímo (`defaultReadAuthJson`, `or:@omniroute/opencode-plugin/src/index.ts:5035`, cesta `OPENCODE_DATA_DIR` nebo `~/.local/share/opencode` + `auth.json`, `or:@omniroute/opencode-plugin/src/index.ts:5036`). Při chybějícím nebo nepoznaném souboru jde o tiché přeskočení. Při chybném JSON (`null`) je jedno varování `config shim: auth.json failed to parse; treating as missing` (`or:@omniroute/opencode-plugin/src/index.ts:5174`). `null` vrací i platný JSON, který není objekt.

Přeskočení bez zápisu (`or:@omniroute/opencode-plugin/src/index.ts:5153-5216`):

- `input.provider[providerId]` už existuje (ruční nastavení vyhrává, `or:@omniroute/opencode-plugin/src/index.ts:5158`). Úprava `own-provider` `src/opencode.js:146` «['own-provider', » předtím objekt `provider` zkopíruje: OpenCode ho drží v paměti společný pro všechny složky, takže plugin dřív viděl vlastní zápis z minula, pokládal ho za ruční nastavení a po prvním nepovedeném načtení zůstal seznam modelů prázdný až do restartu (24. 12. 2026 čtyři hodiny). Test `test/oc-watch.js`,
- žádný `apiKey` pro `providerId` ani `omnirouteProviderId`, lookup jen `[providerId, bareKey]`, tedy `opencode-omniroute` a `omniroute` (`or:@omniroute/opencode-plugin/src/index.ts:5185` «const lookupKeys = [resolved.providerId];»),
- prázdný `baseURL` (volby, pak `auth.baseURL`, `or:@omniroute/opencode-plugin/src/index.ts:5212`).

Postup po přeskočení (`or:@omniroute/opencode-plugin/src/index.ts:5221-5549`):

1. Cache: pokud je `expiresAt > now`, data se použijí a nic se nestahuje (`or:@omniroute/opencode-plugin/src/index.ts:5236`).
2. Jinak, pokud `diskCache !== false`, čte snapshot z disku se shodnou fingerprintem. Snapshot s aspoň jedním modelem je „warm snapshot“ (`or:@omniroute/opencode-plugin/src/index.ts:5252`). Při nalezení se zapíše varování `config shim: warm startup from disk snapshot (N models, age Xh)` (`or:@omniroute/opencode-plugin/src/index.ts:5258-5261`).
3. Pokud je warm snapshot: blok z něj se publikuje hned a obnovení běží na pozadí (`or:@omniroute/opencode-plugin/src/index.ts:5482-5509`). Pokud už běží obnovení se stejným `cacheKey` (`_inflightRefresh`), nespustí se druhé.
4. Pokud warm snapshot není: obnovení se čeká (`or:@omniroute/opencode-plugin/src/index.ts:5525-5547`).

Obnovení `doRefresh` (`or:@omniroute/opencode-plugin/src/index.ts:5271` «const doRefresh = async (): Promise<void> => {»): všech pět dotazů běží souběžně přes `Promise.allSettled` (`or:@omniroute/opencode-plugin/src/index.ts:5346`). Timeouty: `/v1/models` 30 s (`or:@omniroute/opencode-plugin/src/index.ts:5283`), ostatní 10 s (`or:@omniroute/opencode-plugin/src/index.ts:5297`). Chyby mají vlastní varování (`config shim: /v1/models fetch failed; publishing stub provider entry`, `or:@omniroute/opencode-plugin/src/index.ts:5287`).

Po dotazech:

- Byl-li warm snapshot (ať `/v1/models` uspěl, nebo ne), doplní se ze snapshotu `computed_context_length` (podle `combo.id`, jen kladné číslo) kombinacím, které ho v živé odpovědi nemají (`or:@omniroute/opencode-plugin/src/index.ts:5364` «if (warmSnapshot) {»).
- Pokud `/v1/models` selhal, není warm snapshot a `diskCache !== false`, načte se disková záloha (`or:@omniroute/opencode-plugin/src/index.ts:5386`). Stáří přes `diskCacheMaxAgeMs` (když > 0 a překročeno) zvedne úroveň zprávy na `error` (`or:@omniroute/opencode-plugin/src/index.ts:5396-5407`).
- Záloha z předchozí odrážky se v praxi neuplatní: podmínka „není warm snapshot“ znamená, že čtení téhož souboru se stejným otiskem už jednou nic nevrátilo. Uplatnila by se jen tehdy, kdyby soubor mezitím zapsal někdo jiný. Totéž platí pro `diskCacheMaxAgeMs`.
- Výsledek se uloží do cache s `expiresAt = now + modelCacheTtl` i při částečném selhání (`or:@omniroute/opencode-plugin/src/index.ts:5418-5425`). V kopii czek-ai (patch i) se při selhání `/v1/models` s warm snapshotem uloží data snapshotu místo prázdného výsledku.
- Diskový snapshot se zapíše jen když `/v1/models` uspěl (`modelsFetchOk = !modelsFetchThrew && localRawModels.length > 0`, `or:@omniroute/opencode-plugin/src/index.ts:5354`, zápis `or:@omniroute/opencode-plugin/src/index.ts:5445`). Úprava `keep-snapshot` (kapitola 02) navíc zakáže přepsat uložený seznam prázdným, nebo seznamem bez combo, když předtím combo měl.
- Blok se publikuje do `input.provider[providerId]` jen když `modelsFetchOk || !warmSnapshot` (`or:@omniroute/opencode-plugin/src/index.ts:5463`, zápis `or:@omniroute/opencode-plugin/src/index.ts:5477`).

Při úspěšném výsledku se po obnovení znovu zapíše blok z živých dat. Pokud nic neprošlo a warm snapshot není, publikuje se prázdný blok (stub) s `models: {}` (`buildStaticProviderEntry` s prázdnými seznamy).

Na konci config hooku (`or:@omniroute/opencode-plugin/src/index.ts:5551-5571`) se blok sestaví z cache dat a zapíše do `input.provider[providerId]`. Pokud `input.provider` neexistuje, vytvoří se (`or:@omniroute/opencode-plugin/src/index.ts:5568-5570`).

### 4.4 Tvar statického bloku

`buildStaticProviderEntry` vrací `{ npm: "@ai-sdk/openai-compatible", name: displayName, options: { baseURL, apiKey }, models }` (`or:@omniroute/opencode-plugin/src/index.ts:4531-4536`). `options.baseURL` se bere z volby, jak je.

Surové modely (`or:@omniroute/opencode-plugin/src/index.ts:4182-4300`):

- přeskočí se, pokud je `id` jméno kombinace (`or:@omniroute/opencode-plugin/src/index.ts:4187`), nebo je kanonický dvojník (`or:@omniroute/opencode-plugin/src/index.ts:4189`), nebo je mimo `usable` / allowlist,
- `name` = obohacené jméno z `/api/pricing/models` (bez úpravy `normaliseFreeLabel`, na rozdíl od dynamického hooku), jinak `raw.id`; pokud `providerTag !== false` a je známý štítek poskytovatele, před jméno se připojí `<štítek> - ` (`or:@omniroute/opencode-plugin/src/index.ts:4211-4223`),
- `attachment` = `caps.attachment ?? caps.vision` (jen boolean), `reasoning` = `reasoning || thinking` (jen když je některý z nich boolean), `temperature`, `tool_call` (jen boolean),
- `limit` = `{ context, output }` jen když jsou obě hodnoty > 0 (`or:@omniroute/opencode-plugin/src/index.ts:4251-4261`),
- `modalities` = vstupní a výstupní seznam z `input_modalities` / `output_modalities` (jen modality `text|audio|image|video|pdf`, deduplikované), výchozí `["text"]` když seznam chybí, a jen když je aspoň jeden seznam neprázdný (`or:@omniroute/opencode-plugin/src/index.ts:4266-4273`),
- `cost` = `{ input, output, cache_read?, cache_write? }` jen když `pricing` má `input` nebo `output` (`or:@omniroute/opencode-plugin/src/index.ts:4277-4286`),
- `release_date` jen když je neprázdný řetězec (`or:@omniroute/opencode-plugin/src/index.ts:4289-4291`),
- klíč je `raw.id` bez přidaného prefixu (`or:@omniroute/opencode-plugin/src/index.ts:4298-4299`).

Kombinace ve statickém bloku (`or:@omniroute/opencode-plugin/src/index.ts:4341-4523`):

- klíč: `buildComboKey(...)` vrací `<omnirouteProviderId>/<slug>`, ale kód vezme jen část za posledním `/` (`or:@omniroute/opencode-plugin/src/index.ts:4507` «.split("/").pop()!;»), takže klíč je holý slug malými písmeny (např. `zdarma-max`); při kolizi slugů nese příponu z `combo.id`,
- zobrazený název: `friendlyName` + ` ` + `compressionSuffix`, pokud má kombinace členy a existuje výchozí kompresní kombinace (`or:@omniroute/opencode-plugin/src/index.ts:4409-4411`); v kopii czek-ai je základem `combo.displayName` (trim), když není prázdný (patch b),
- obohacení (jméno, cena) se na kombinace ve statickém bloku nepoužije,
- členové se skládají jako v dynamickém katalogu (krok `model` přes `rawModelById`, krok `combo-ref` přes už spočítanou vnořenou kombinaci, nejvýš 8 průchodů, `or:@omniroute/opencode-plugin/src/index.ts:4339`); nevyřešené kombinace se vynechají s varováním `in the static catalog could not resolve all nested combo-refs` (`or:@omniroute/opencode-plugin/src/index.ts:4527`),
- LCD (průnik) přes členy: `attachment`, `reasoning`, `temperature`, `tool_call`, modality; `limit` jen pokud je `preferredContext` a aspoň jeden `max_output_tokens` (`or:@omniroute/opencode-plugin/src/index.ts:4416-4482`),
- `preferredContext` = `computed_context_length`, jinak nejmenší `context_length` členů (`or:@omniroute/opencode-plugin/src/index.ts:4448-4453`),
- bez členů: `attachment`, `reasoning`, `temperature`, `tool_call` = `false` a bez `limit` (`or:@omniroute/opencode-plugin/src/index.ts:4483-4491`).

Klíče dynamického a statického katalogu se liší: dynamický dává `omniroute/<id>`, statický `<id>` (viz 13.4). Klíč statického bloku je zároveň hodnota pole `model` v odchozím požadavku. Všechny modely z bloku jdou přes `@ai-sdk/openai-compatible`; `resolveApiBlock` (6.1) se ve statickém bloku nepoužívá.

---

## 5. Zapouzdření `fetch` (úprava požadavků)

### 5.1 Pořadí vrstev

Loader sestaví řetězec (`or:@omniroute/opencode-plugin/src/index.ts:662-677`):

1. `createOmniRouteFetchInterceptor({ apiKey, baseURL })` (`or:@omniroute/opencode-plugin/src/index.ts:664`), jen pokud `fetchInterceptor !== false`.
2. `createGeminiSanitizingFetch(composedFetch ?? fetch)` (`or:@omniroute/opencode-plugin/src/index.ts:670`), jen pokud `geminiSanitization !== false`.
3. `createDebugLoggingFetch(composedFetch ?? fetch, providerId, wantDebugLog)` (`or:@omniroute/opencode-plugin/src/index.ts:673`), jen pokud `wantDebugLog || debugLogEnabled(providerId)` v okamžiku sestavení loaderu (`or:@omniroute/opencode-plugin/src/index.ts:672`).

Při požadavku se tedy volá: ladění → Gemini → interceptor → globální `fetch`. Vrácený objekt loaderu nese `fetch` jen pokud je `baseURL` známé (`or:@omniroute/opencode-plugin/src/index.ts:675-677`).

### 5.2 Interceptor (Bearer a telemetrie)

S konfigurací czek-ai interceptor požadavky modelů jen přepošle: poskytovatel má `baseURL` `http://127.0.0.1:<port>` bez `/v1` (blok i loader ho berou beze změny, `or:@omniroute/opencode-plugin/src/index.ts:4534` «options: { baseURL, apiKey },»), SDK proto volá `<baseURL>/chat/completions`, ale interceptor čeká `/v1/chat/completions`. Neshoda znamená, že interceptor nepřidá Bearer ani `Content-Type` (posílá je SDK samo z `apiKey`) a telemetrie z kapitoly 7 se neuplatní. OmniRoute přijímá `/chat/completions` přepisem na `/api/v1/chat/completions` (`or:dist/server.js`, pravidlo přepisu cest). Gemini vrstva a ladicí záznam se uplatní, protože testují jen podřetězec URL.

`createOmniRouteFetchInterceptor` (`or:@omniroute/opencode-plugin/src/index.ts:3595`):

- Základ: `baseOrigin` = origin z `baseURL`; cesty `inferencePaths` = `<basePath>/chat/completions`, `<basePath>/responses`, `<basePath>/messages`, `<basePath>/models`, kde `basePath = ensureV1Suffix(pathname)` (`or:@omniroute/opencode-plugin/src/index.ts:3604-3608`). Chybná adresa nevytvoří žádnou cestu, tedy nic se neinjektuje (komentář `or:@omniroute/opencode-plugin/src/index.ts:3610-3611`).
- Požadavek se upraví jen tehdy, když `origin` přesně odpovídá a normalizovaná cesta (bez koncových `/`) je v `inferencePaths` (`or:@omniroute/opencode-plugin/src/index.ts:3625-3628`). Jinak `return fetch(input, init)` (`or:@omniroute/opencode-plugin/src/index.ts:3630`).
- Hlavičky: nejdřív hlavičky z `Request`, pak z `init.headers`, pak `Authorization: Bearer <apiKey>` přepíše cokoli (`or:@omniroute/opencode-plugin/src/index.ts:3643`).
- `Content-Type: application/json` se nastaví jen když je tělo (`init.body != null` nebo vstup je `Request`) a hlavička chybí (`or:@omniroute/opencode-plugin/src/index.ts:3646-3648`).
- Odpověď prochází `applyOmniRouteInferenceTelemetry` (`or:@omniroute/opencode-plugin/src/index.ts:3651`).

### 5.3 Gemini: sanitizace schémat nástrojů

Konstanta klíčů k odstranění: `$schema`, `$ref`, `ref`, `additionalProperties` (`or:@omniroute/opencode-plugin/src/index.ts:3670`).

`createGeminiSanitizingFetch` (`or:@omniroute/opencode-plugin/src/index.ts:3848`) pro každý požadavek:

1. Určí URL (string, URL, nebo `Request.url`, jinak prázdný řetězec). Pokud `url.includes("/chat/completions")` nebo `url.includes("/responses")` není pravda, vrátí `inner(input, init)` (`or:@omniroute/opencode-plugin/src/index.ts:3861`). Cesta `/messages` se tedy nezpracovává.
2. Vezme tělo: string, `URLSearchParams` (vrátí se bez úpravy), `Buffer`, `Uint8Array`, objekt s metodou `text()` (buffer přes `await .text()`), `ReadableStream` (přeskočí se; jednorázové varování `[omniroute-plugin] sanitizeGemini: streaming Request body, skipping schema strip (Gemini may reject)`, `or:@omniroute/opencode-plugin/src/index.ts:3887`), a `Request` bez `init.body` (čte se z klonu).
3. Prázdné tělo nebo ne-JSON → `inner(input, init)`.
4. `shouldSanitizeForGemini(payload)`: `payload.model` je řetězec, který obsahuje `gemini` bez ohledu na velikost písmen (`/gemini/i`, `or:@omniroute/opencode-plugin/src/index.ts:3810`). Jinak `inner(input, init)`.
5. `sanitizeGeminiToolSchemas`: `structuredClone` payloadu, pak `sanitizeToolSchemaContainer` (`or:@omniroute/opencode-plugin/src/index.ts:3772-3785`).
6. Nové tělo `JSON.stringify(cleaned)` se pošle v `init` s `body` přepsaným (`or:@omniroute/opencode-plugin/src/index.ts:3934`).
7. Jakákoli výjimka v celém bloku → `inner(input, init)` (`or:@omniroute/opencode-plugin/src/index.ts:3936-3938`).

U tierů czek-ai je v poli `model` jméno kombinace (např. `zdarma-max`), takže test `/gemini/i` neprojde, ani když dotaz nakonec obslouží Gemini. Sanitizace se uplatní jen pro jednotlivé modely s `gemini` v id.

`sanitizeToolSchemaContainer` (`or:@omniroute/opencode-plugin/src/index.ts:3719`):

- odstraní klíče z konstanty i na úrovni payloadu,
- projde `tools[]`; u každého prvku s `function.parameters`, `function_declaration.parameters` nebo `input_schema` (objekty) zavolá `stripSchemaKeys`.

`stripSchemaKeys` (`or:@omniroute/opencode-plugin/src/index.ts:3684`) prochází objekt rekurzivně: klíč z konstanty smaže; `ref`, jehož hodnota je objekt, je jméno parametru a díky úpravě `gemini-ref` (kapitola 02) zůstává (nástroje `browser` a `browser_js`, `src/guard/browser.mjs:128` «ref: z.string().optional()»); pole prochází položky-objekty; vnořené objekty prochází dál. Vrací `true`, pokud něco smazal.

---

## 6. Obohacení katalogu a kombinace

Oddíly 6.1 až 6.4 popisují hlavně dynamický katalog (v této konfiguraci nevolaný, viz 4.1); obohacení, klíče kombinací, dvojníci a filtry (6.3 až 6.6) platí i pro statický blok.

### 6.1 Mapování surového modelu (dynamický katalog)

`mapRawModelToModelV2` (`or:@omniroute/opencode-plugin/src/index.ts:1370`):

- `id`: pokud už obsahuje `/` nebo `owned_by === "combo"`, zůstane; jinak `omniroute/<raw.id>` (`or:@omniroute/opencode-plugin/src/index.ts:1400`),
- `name`: `_normaliseFreeLabel(raw.id)` (`or:@omniroute/opencode-plugin/src/index.ts:1407`), potom přepsáno obohacením,
- `capabilities`: `temperature = caps.temperature ?? true`, `reasoning = reasoning || thinking`, `attachment = attachment ?? vision ?? false`, `toolcall = tool_calling ?? false`, modality podle `input_modalities` / `output_modalities` (výchozí `["text"]`), `interleaved = thinking` (`or:@omniroute/opencode-plugin/src/index.ts:1408-1428`),
- `cost`: nuly, `cache: { read: 0, write: 0 }` (`or:@omniroute/opencode-plugin/src/index.ts:1430-1433`), přepíše obohacení z `/api/pricing`,
- `limit`: `context` z `context_length` (jinak 0), `input` jen když je `max_input_tokens` číslo, `output` z `max_output_tokens` (jinak 0) (`or:@omniroute/opencode-plugin/src/index.ts:1434-1438`),
- `variants`: z `capabilities.effort_tiers` na `{ reasoningEffort: tier }`, jen když seznam není prázdný (`or:@omniroute/opencode-plugin/src/index.ts:1383-1386`),
- `status: "active"`, `options: {}`, `headers: {}`, `release_date` (jinak `""`), `providerID` = `omnirouteProviderId`, `api` = `resolveApiBlock` (`or:@omniroute/opencode-plugin/src/index.ts:1440-1445`).

`resolveApiBlock` (`or:@omniroute/opencode-plugin/src/index.ts:557`):

- pokud id končí na efortní příponu `-low`, `-medium`, `-high`, `-xhigh`, `-thinking`, `-minimal`, `-max` (seznam `or:@omniroute/opencode-plugin/src/index.ts:495`), vrátí se OpenAI-kompatibilní blok,
- prefix před prvním `/` v `DEFAULT_ANTHROPIC_PREFIXES` = `cc`, `claude`, `anthropic`, `kiro`, `kr` (`or:@omniroute/opencode-plugin/src/index.ts:487`) → `{ id: "anthropic", url: baseURL bez koncových /, npm: "@ai-sdk/anthropic" }` (`or:@omniroute/opencode-plugin/src/index.ts:569-570`),
- jinak `{ id: "openai-compatible", url: baseURL + /v1, npm: "@ai-sdk/openai-compatible" }` (`or:@omniroute/opencode-plugin/src/index.ts:574-575`).

Vlastní seznam prefixů se nastaví v `apiFormat.anthropicPrefixes` (`or:@omniroute/opencode-plugin/src/index.ts:562` «apiFormat?.anthropicPrefixes ?? DEFAULT_ANTHROPIC_PREFIXES»). czek-ai ho nenastavuje.

### 6.2 Kombinace jako ModelV2 (dynamický katalog)

`mapComboToModelV2` (`or:@omniroute/opencode-plugin/src/index.ts:1630`) počítá LCD přes členy:

- `capabilities`: booleany `every` přes členy; bez členů všechno `false` (`or:@omniroute/opencode-plugin/src/index.ts:1639`, `or:@omniroute/opencode-plugin/src/index.ts:1661-1668`); modality jen když všichni členové mají (`or:@omniroute/opencode-plugin/src/index.ts:1670-1682`),
- `limit.context`: `computed_context_length` (když > 0), jinak nejmenší `context_length` členů, jinak 0 (`or:@omniroute/opencode-plugin/src/index.ts:1716-1720`),
- `limit.input`: jen když každý člen má `max_input_tokens` (`or:@omniroute/opencode-plugin/src/index.ts:1721`),
- `limit.output`: nejmenší `max_output_tokens` (`or:@omniroute/opencode-plugin/src/index.ts:1722`),
- `api`: `anthropic` jen když všichni členové jsou anthropic, jinak OpenAI-kompatibilní (`or:@omniroute/opencode-plugin/src/index.ts:1689-1701`),
- `name`: `combo.name` (trim), jinak `combo.id` (`or:@omniroute/opencode-plugin/src/index.ts:1707`).

Členové kombinace se berou z `combo.models`: krok s `model` se hledá v `rawModelById` (chybějící se přeskočí), krok `combo-ref` se nahradí syntetickým členem z již spočítané vnořené kombinace (`or:@omniroute/opencode-plugin/src/index.ts:3413-3468`). Kombinace se uloží pod klíčem `buildComboKey(...)` (`or:@omniroute/opencode-plugin/src/index.ts:3505`).

### 6.3 Klíč kombinace

`buildComboKey` (`or:@omniroute/opencode-plugin/src/index.ts:2940`):

1. `friendlyName` = `combo.name` (trim), jinak `combo.id`.
2. `slug` = `slugifyComboName(friendlyName)`; pokud je prázdný, `combo.id` (`or:@omniroute/opencode-plugin/src/index.ts:2946-2947`).
3. `key` = `<providerId>/<slug>` (`or:@omniroute/opencode-plugin/src/index.ts:2948`).
4. Při kolizi v `used`: `<providerId>/<slug>-<první segment UUID>` (`or:@omniroute/opencode-plugin/src/index.ts:2950-2951`), při další kolizi celé `combo.id`.

`slugifyComboName` (`or:@omniroute/opencode-plugin/src/index.ts:2917`): malá písmena, každý běh znaků mimo `[^a-z0-9]+` nahradí `-` (`or:@omniroute/opencode-plugin/src/index.ts:2919` «replace(/[^a-z0-9]+/g, "-")»), potom ořeže pomlčky z obou stran.

### 6.4 Kolize a dvojníci

- Kanonický dvojník (`claude/…` vedle `cc/…`): `canonicalDedupSet` (`or:@omniroute/opencode-plugin/src/index.ts:2266`) vyřadí řádek, jehož prefix je kanonický název poskytovatele, když existuje řádek s aliasem a stejným modelem (`or:@omniroute/opencode-plugin/src/index.ts:2287` «if (aliasKeys.has(`${alias}/${modelId}`))»). Mapa kanonický→alias vzniká z obohacení (`buildCanonicalToAliasMap`, `or:@omniroute/opencode-plugin/src/index.ts:2178`).
- Kombinace vs model se stejným klíčem: kombinace vyhraje. Varování `combo key "…" collides with a model id; combo wins.` (`or:@omniroute/opencode-plugin/src/index.ts:3532`) se vypíše jen když to není záměrné: záměrné je, když `existing.id` je přesně jméno kombinace nebo končí na `/<jméno>` (`or:@omniroute/opencode-plugin/src/index.ts:3527`).

### 6.5 Obohacení (`/api/pricing/models`, `/api/pricing`, `/api/free-tier/summary`)

`defaultOmniRouteEnrichmentFetcher` (`or:@omniroute/opencode-plugin/src/index.ts:1815`). Kořen = baseURL bez koncového `/v1` a `/` (`or:@omniroute/opencode-plugin/src/index.ts:1822`). Tři nezávislé dotazy, každý s vlastním `AbortController` a timeoutem `timeoutMs` (výchozí 10 s); chyba jednoho nebrání dalším:

1. `${root}/api/pricing/models` (`or:@omniroute/opencode-plugin/src/index.ts:1832`): pro každý slot `{ id (kanonický), name (zobrazený štítek), models[] }` vytvoří záznam `{ providerAlias, providerCanonical, providerDisplayName?, name? }` pod klíči `<alias>/<id>` a holým `<id>` (`or:@omniroute/opencode-plugin/src/index.ts:1874-1876`).
2. `${root}/api/pricing` (`or:@omniroute/opencode-plugin/src/index.ts:1891`): čísla na milion tokenů. Klíče: `input`, `output`, `cached` (nebo `cacheRead`), `cache_creation` (nebo `cacheWrite`) (`or:@omniroute/opencode-plugin/src/index.ts:1911-1925`). Zápis do existujícího záznamu se sloučí.
3. `${root}/api/free-tier/summary` (`or:@omniroute/opencode-plugin/src/index.ts:1960`): položky `perModel` s `provider`, `modelId`, `freeType`, `monthlyTokens`, `creditTokens`, `displayName`. Hledání kandidátů v pořadí `${provider}/${modelId}`, `modelId`, `displayName` (`or:@omniroute/opencode-plugin/src/index.ts:1988-1992`). Ladicí zpráva `free-tier/summary: N models returned` na úrovni debug (`or:@omniroute/opencode-plugin/src/index.ts:2004`).

Názvy a štítky: `shortProviderLabel` (`or:@omniroute/opencode-plugin/src/naming.ts:52`): trim `providerDisplayName`, pokud má 1–12 znaků (`or:@omniroute/opencode-plugin/src/naming.ts:58` «raw.length <= PROVIDER_LABEL_MAX_CHARS»), použije se celý; jinak alias: do 5 znaků velká písmena, delší `titleCase`; jinak delší jméno. `applyProviderTag` (`or:@omniroute/opencode-plugin/src/index.ts:2146`) připojí `<štítek> - ` před jméno, a pokud jméno začíná `[Free] `, připojí se za něj.

Vzor `normaliseFreeLabel` (`or:@omniroute/opencode-plugin/src/naming.ts:82`): `.replace(/\s{0,8}\(free\)\s{0,8}$/i, "")` a `.replace(/[\s-]{1,8}free\s{0,8}$/i, "")`. Výsledek s `[Free] ` na začátku, pokud se něco odřízlo (`or:@omniroute/opencode-plugin/src/naming.ts:87`).

`formatFreeBudget` (`or:@omniroute/opencode-plugin/src/naming.ts:132`) a `buildModelDisplayName` se v `index.ts` nevolají; `freeType`, `monthlyTokens` a `creditTokens` se do jmen modelů nedostanou a objeví se jen ve startovní diagnostice.

Hledání obohacení k modelu (`lookupEnrichment`, `or:@omniroute/opencode-plugin/src/index.ts:2213`), první zásah vyhrává:

1. přesný klíč `rawId`,
2. má-li id prefix (`/` na pozici > 0): `<alias>/<model>`, kde alias je z mapy kanonický→alias,
3. holé `<model>`; celý záznam se vrátí jen tehdy, když nemá poskytovatele, nebo jeho `providerAlias` či `providerCanonical` se rovná prefixu nebo `owned_by`, jinak se z něj vezme jen `name` (`or:@omniroute/opencode-plugin/src/index.ts:2247` «if (entryProviders.length === 0 ||»).

Štítek poskytovatele (`resolveProviderTagEntry`, `or:@omniroute/opencode-plugin/src/index.ts:2360`): přímý záznam s aliasem nebo jménem poskytovatele; jinak záznam z indexu aliasů (`buildAliasIndex`, `or:@omniroute/opencode-plugin/src/index.ts:2311`, první záznam aliasu, nahrazený prvním, který má `providerDisplayName`) podle prefixu id, případně podle aliasu k jeho kanonickému jménu. Z indexu se přebírají jen `providerAlias`, `providerCanonical` a `providerDisplayName`.

### 6.6 Filtry viditelnosti a použitelnosti

- `usableOnly`: poskytovatel je použitelný, pokud má připojení s `isActive === true` a `testStatus` (když je řetězec) rovno `active` (`or:@omniroute/opencode-plugin/src/index.ts:2695-2696`). Filtr se použije jen když seznam připojení není prázdný (`or:@omniroute/opencode-plugin/src/index.ts:3285`). Neznámé prefixy (ani v `/api/providers`, ani v obohacení) se nevyřadí (`or:@omniroute/opencode-plugin/src/index.ts:2749`, `or:@omniroute/opencode-plugin/src/index.ts:2756`).
- `visibleModels` / `hiddenModels`: `compileModelListFilter` (`or:@omniroute/opencode-plugin/src/index.ts:2825`) rozdělí položky s `/` (přesná shoda) a bez `/` (shoda přípony za prvním `/`, `matchesSuffix`, `or:@omniroute/opencode-plugin/src/index.ts:2902-2907`). `passesModelAllowlist` (`or:@omniroute/opencode-plugin/src/index.ts:2856`): nejdřív skrytí (vyhrává), pak povinná viditelnost.
- Kombinace projdou allowlistem, když alespoň jeden člen projde (`or:@omniroute/opencode-plugin/src/index.ts:2878`); bez členů a bez prefixu projdou vždy.

---

## 7. Telemetrie OmniRoute

`or:@omniroute/opencode-plugin/src/telemetry.ts` čte hlavičky odpovědi (názvy v `HEADER`, `or:@omniroute/opencode-plugin/src/telemetry.ts:17`):

| Hlavička | Pole | Podmínka |
|---|---|---|
| `x-omniroute-response-cost` | `costUsd` | konečné číslo a ≥ 0 |
| `x-omniroute-tokens-in` | `tokensIn` | celé číslo ≥ 0 (zaokrouhleno) |
| `x-omniroute-tokens-out` | `tokensOut` | celé číslo ≥ 0 |
| `x-omniroute-tokens-per-second` | `tokensPerSecond` | číslo > 0 |
| `x-omniroute-ttft-ms` | `ttftMs` | číslo > 0 |
| `x-omniroute-latency-ms` | `latencyMs` | číslo > 0 |
| `x-omniroute-model` | `model` | neprázdný text |
| `x-omniroute-provider` | `provider` | neprázdný text |

`applyOmniRouteInferenceTelemetry` (`or:@omniroute/opencode-plugin/src/telemetry.ts:185`):

- `text/event-stream` s tělem: každý řádek `data: {…}` se přepíše (`mapSseBody`, `or:@omniroute/opencode-plugin/src/telemetry.ts:224`); řádky se dělí na `\n`, nedokončený konec se drží do dalšího bloku (`or:@omniroute/opencode-plugin/src/telemetry.ts:236`).
- Ostatní odpovědi s `json` v `content-type`: tělo se naparsuje a přepíše, když je to inferenční odpověď (`isInferencePayload`, `or:@omniroute/opencode-plugin/src/telemetry.ts:102`: `usage` objekt, pole `choices`, `object` = `chat.completion` nebo `response`, `type` = `message`, pole `output`).
- Ostatní typy (např. `text/plain`) se vrátí beze změny (`or:@omniroute/opencode-plugin/src/telemetry.ts:195`).

S `baseURL` od czek-ai se tato vrstva neuplatní (viz 5.2).

Přepsání (`attachToUsage`, `or:@omniroute/opencode-plugin/src/telemetry.ts:113`): do `usage` i `response.usage` se doplní `tokens_per_second` (jen když chybí nebo ≤ 0), `ttft_ms` (stejně), `cost` (jen když není číslo). Hlavička `model` přepíše pole `model` na úrovni odpovědi (`or:@omniroute/opencode-plugin/src/telemetry.ts:141`). Platné hodnoty `tokens_per_second` a `ttft_ms` přímo v `usage` mají přednost před hlavičkami. Řádek SSE se mění jen když po ořezu začíná `data:` a zbytek začíná `{`; neplatný JSON zůstane beze změny. Tokeny/s se z latence nikdy nedopočítávají (komentář `or:@omniroute/opencode-plugin/src/telemetry.ts:3-4`).

---

## 8. Nástroj a příkazy (a co czek-ai vypíná)

### 8.1 Nástroj `omniroute_sync_models`

`createOmniRouteSyncModelsTool` (`or:@omniroute/opencode-plugin/src/index.ts:971`):

- popis: `Force-refresh the OmniRoute model catalog (OpenCode equivalent of Pi \`/omni sync\`). Re-fetches GET /v1/models (and combos when enabled), then replaces the in-memory and disk caches; a failed fetch keeps the existing caches.` (`or:@omniroute/opencode-plugin/src/index.ts:979-981`),
- argument `reason` (volitelný text, popis `Optional reason for the sync (logging only)`, `or:@omniroute/opencode-plugin/src/index.ts:986`),
- výstup: při úspěchu `OmniRoute models synced.` s řádky `provider`, `baseURL`, `models`, `combos`, `clearedMemoryEntries`, `clearedDiskSnapshot`, `TTL`, `autoSyncIntervalMs` (`or:@omniroute/opencode-plugin/src/index.ts:1002-1012`). Při chybě `OmniRoute model sync failed for provider=<id>.` a řádek s chybou (`or:@omniroute/opencode-plugin/src/index.ts:994-996`).

Titulky výsledku jsou `OmniRoute sync: <n> models` a `OmniRoute sync failed`; k výstupu se připojí ` reason=<text>`, když byl zadán. Bez údajů vrací chybu `No OmniRoute credentials/baseURL available. Run `opencode connect omniroute` or set plugin baseURL.` (`or:@omniroute/opencode-plugin/src/index.ts:834`).

Nástroj volá `forceSyncOmniRouteModels` (`or:@omniroute/opencode-plugin/src/index.ts:779`): `resolveOmniRouteRuntimeAuth` čte `auth.json` (klíče `providerId`, `bareKey`, `omnirouteProviderId`, `or:@omniroute/opencode-plugin/src/index.ts:741-745`), pak `/v1/models` s timeoutem 10 s (`or:@omniroute/opencode-plugin/src/index.ts:845`). Pokud to selže, cache ani disk se nezmění (`or:@omniroute/opencode-plugin/src/index.ts:838-842`). Ostatní dotazy (kombinace, obohacení, komprese, providers) běží potom jeden po druhém s limitem 10 s; selhání dá prázdný seznam, který se uloží do cache i na disk. Snapshot se zapíše i když `/v1/models` vrátil prázdný seznam (config hook v tom případě nezapisuje). Při úspěchu se vymaže paměťová cache pro `baseURL` a pak celá (`or:@omniroute/opencode-plugin/src/index.ts:916-918`), zapíše nová položka (`or:@omniroute/opencode-plugin/src/index.ts:919`), zapíše disková snapshot (`or:@omniroute/opencode-plugin/src/index.ts:931`) a při odlišném `omnirouteProviderId` se smaže i jeho snapshot (`or:@omniroute/opencode-plugin/src/index.ts:936-938`).

### 8.2 Příkazy `omni-sync` a `omni-autosync`

Plugin je přidává do `config.command`, jen když tam příkaz téhož jména ještě není (`or:@omniroute/opencode-plugin/src/index.ts:1152-1168`):

- `omni-sync`: popis `Force-refresh OmniRoute model catalog (like Pi /omni sync)`, šablona: `Force-refresh the OmniRoute model catalog now using the omniroute_sync_models tool (provider <bareProviderId>). After the tool returns, briefly report model count and whether the sync succeeded.`
- `omni-autosync`: popis `Show OmniRoute auto-sync / cache status`, šablona: `Report OmniRoute discovery status for provider <bareProviderId>: autoSyncIntervalMs=<n>, modelCacheTtl=<n>. If the user asked to refresh now, call omniroute_sync_models.` (`or:@omniroute/opencode-plugin/src/index.ts:1164-1166`).

### 8.3 Co czek-ai z toho vypíná

- Nástroj: plugin ho vrací v `tool: { omniroute_sync_models: syncTool }` (`or:@omniroute/opencode-plugin/src/index.ts:1175-1177`). Patch nahradí celou konstrukci `config: configWithSyncCommand, tool: …` za `config: baseConfigHook` (`src/opencode.js:169`), takže se nástroj ani příkazy nevrátí. Objekt `syncTool` se stále vytváří (`or:@omniroute/opencode-plugin/src/index.ts:1125`), jen se nepublikuje.
- Shim `tool` (`NO_DEP_SHIM`) nahrazuje import `@opencode-ai/plugin`, aby kopie nezávisela na balíku (`src/opencode.js:70-74`, `src/opencode.js:88`).
- Konfigurace: `cfg.tools.omniroute_sync_models = false` se nastaví jen tehdy, když `cfg.tools` chybí nebo v něm klíč `omniroute_sync_models` ještě není (`src/opencode.js:896`). Uživatelská hodnota se tedy nepřepisuje.

---

## 9. Pozadí: automatická synchronizace a přípravy

### 9.1 Automatická synchronizace

`startOmniRouteAutoSync` (`or:@omniroute/opencode-plugin/src/index.ts:1024`) je spuštěna z `OmniRoutePlugin` pro každou instanci pluginu (`or:@omniroute/opencode-plugin/src/index.ts:1123`) se sdílenou cache.

- interval = `resolved.autoSyncIntervalMs`: výchozí `300_000` ms (`or:@omniroute/opencode-plugin/src/index.ts:319`), `0` vypne, záporné = výchozí, `(0, 60000)` = 60 000 ms (`or:@omniroute/opencode-plugin/src/index.ts:331-339`). czek-ai interval nenastavuje, platí výchozí 5 min.
- Pokud je interval `0`, vrátí se prázdná funkce (`or:@omniroute/opencode-plugin/src/index.ts:1038`).
- První běh je až po jednom intervalu (komentář `or:@omniroute/opencode-plugin/src/index.ts:1075`), ne hned. `setInterval(tick, intervalMs)` (`or:@omniroute/opencode-plugin/src/index.ts:1077`), časovač je `unref()` (`or:@omniroute/opencode-plugin/src/index.ts:1079`), takže nebrání ukončení procesu.
- Překrývání se brání: pokud běží `inFlight`, další tik se přeskočí (`or:@omniroute/opencode-plugin/src/index.ts:1048`).
- Každý tik volá `forceSyncOmniRouteModels` (`or:@omniroute/opencode-plugin/src/index.ts:1050`). Chyba: `auto-sync failed providerId=…` na úrovni error (`or:@omniroute/opencode-plugin/src/index.ts:1052`). Při nezměněném počtu modelů se nic nevypisuje; změna se zapíše jako info `auto-sync catalog size changed` (`or:@omniroute/opencode-plugin/src/index.ts:1060-1063`).
- Každý tik čte `auth.json` (`resolveOmniRouteRuntimeAuth`, viz 8.1).

Patch czek-ai automatickou synchronizaci neruší. Tik obnoví jen cache pluginu a diskový snapshot; seznam modelů v běžícím OpenCode se nezmění, protože statický blok vzniká jen v config hooku a dynamický hook se nevolá. Plugin nevrací hook `dispose` a funkci pro zastavení časovače zahazuje (`or:@omniroute/opencode-plugin/src/index.ts:1123` «startOmniRouteAutoSync({ resolved, cache: sharedCache, logger });»), takže každá instance OpenCode (každé vytvoření pluginu) přidá další časovač, který běží do konce procesu serveru. První tik si jen zapamatuje počet modelů.

### 9.2 Ladicí záznam a diagnostika

- `startupDebug`: při prvním načtení katalogu se zapíše `omniroute-startup-diagnostics.log` v `<data>/plugins/` s bloky `=== startupDebug <čas> ===`, počtem modelů, kombinací, obohacení, efektivními příznaky a až 10 volnými modely; soubor se zkrátí na posledních 65 536 bajtů (`or:@omniroute/opencode-plugin/src/index.ts:2093-2095`).
- `debugLog`: viz 10.

### 9.3 Čekání na katalog v czek-ai (main.js)

Na straně czek-ai `waitOmniCatalog` (`src/main.js:1745`) čeká, až `/v1/models` vrátí aspoň jeden model: smyčka až 60 s (`src/main.js:1759`), každé dotazování s `AbortSignal.timeout(10000)` (`src/main.js:1761`), mezi pokusy pauza 2 s (`src/main.js:1767`). Čekání se přeskočí jen při nule povolených poskytovatelů (`src/blankRecovery.js:197` «return enabledProviders > 0;»); počítají se `PROVIDERS` a vlastní poskytovatelé s `id` a `baseUrl`, u kterých `enabled !== false` (`src/main.js:1750`). Vrací `true` po prvním neprázdném seznamu, `false` po 60 s nebo při přeskočení. Volá ji jen otevírání okna OpenCode, když je OmniRoute připravený a disková cache pluginu neexistuje (`src/main.js:2052` «!opencode.omniPluginCacheExists()) await waitOmniCatalog();»).

---

## 10. Ladicí záznam volání (features.debugLog)

Zapnutí: volba `debugLog: true`, nebo runtime přepínač v souboru `omniroute-debug-<providerId>.state.json` s `{ "enabled": true }` (`debugLogEnabled`, `or:@omniroute/opencode-plugin/src/index.ts:4767-4776`; čte se při každém volání wrapperu, jen pokud byl wrapper při sestavení loaderu zapnut, viz 5.1).

Záznam (`DebugLogEntry`, `or:@omniroute/opencode-plugin/src/index.ts:4737`): `reqId` (UUID), `providerId`, `ts`, `url`, `method`, `reqHeaders`, `reqBody`, `resStatus`, `resHeaders`, `resBody`, `durationMs`, volitelně `error`.

Tělo požadavku: string se parsuje jako JSON, jinak se ořízne na 4 096 znaků (`or:@omniroute/opencode-plugin/src/index.ts:4957`); nestringové tělo se nahradí `[non-string body]` (`or:@omniroute/opencode-plugin/src/index.ts:4960`). Tělo odpovědi: JSON se zapíše celé (`or:@omniroute/opencode-plugin/src/index.ts:4986`), `text/event-stream` jako `[stream]` (`or:@omniroute/opencode-plugin/src/index.ts:4988`), `text/*` se ořízne na 4 096 znaků s `...[truncated]` (`or:@omniroute/opencode-plugin/src/index.ts:4991`), ostatní jako `[<content-type> body, status N]`.

Redakce před zápisem (`debugLogAppend`, `or:@omniroute/opencode-plugin/src/index.ts:4849`):

- hlavičky, jejichž název odpovídá `^(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key)$` nebo obsahuje `token`, `secret`, `key` (case-insensitive, `or:@omniroute/opencode-plugin/src/index.ts:4810`), se nahradí `[REDACTED]` (`or:@omniroute/opencode-plugin/src/index.ts:4844`),
- chybový text (`error`) se čistí třemi vzory: schéma `bearer|basic` s hodnotou (`or:@omniroute/opencode-plugin/src/index.ts:4823`), přiřazení `jméno=hodnota` nebo `jméno: hodnota`, kde jméno je (s volitelným `x-`) `api_key` (i `apikey`, `api-key`), `access_token`, `refresh_token`, `id_token`, `auth_token`, `secret`, `password`, `passwd`, `token` nebo `key` (`or:@omniroute/opencode-plugin/src/index.ts:4825`), uživatelská část v URL (`or:@omniroute/opencode-plugin/src/index.ts:4826`).

Těla požadavku a odpovědi (tedy i obsah konverzace) se neredigují.

Zápis: `appendFileSync` do `omniroute-debug-<providerId>.jsonl` (`or:@omniroute/opencode-plugin/src/index.ts:4862`). Chyba zápisu jen varuje `debugLogAppend failed`.

---

## 11. Disková cache katalogu

### 11.1 Umístění a formát

- Cesta: `diskSnapshotPath(providerId)` = `<dir>/plugins/omniroute-<providerId>.json`, kde `dir = OPENCODE_DATA_DIR`, jinak `~/.local/share/opencode` (`or:@omniroute/opencode-plugin/src/index.ts:4591-4593`). Pro czek-ai je `providerId` `opencode-omniroute`, takže soubor je `omniroute-opencode-omniroute.json`.
- Obsah (`OmniRouteDiskSnapshot`, `or:@omniroute/opencode-plugin/src/index.ts:4576`): `v: 2`, `identityFingerprint`, `rawModels`, `rawCombos`, `rawEnrichment` jako pole dvojic, `rawCompressionCombos`, `rawConnections`, `writtenAt` (ms).
- Otisk: `sha256` z JSON pole `[normalizedBaseURL, apiKey, managementReadToken]` (`or:@omniroute/opencode-plugin/src/index.ts:4639-4641`). Soubor tedy nenese holý klíč, ale otisk se shoduje jen pro stejný klíč a adresu.

Zápis (`defaultDiskSnapshotWriter`, `or:@omniroute/opencode-plugin/src/index.ts:4645`): složka se vytvoří s právy `0o700` (`or:@omniroute/opencode-plugin/src/index.ts:4654`), soubor se zapíše s `0o600` (`or:@omniroute/opencode-plugin/src/index.ts:4667`). Chyba se tiše pohltí.

Čtení (`defaultDiskSnapshotReader`, `or:@omniroute/opencode-plugin/src/index.ts:4675`): vrátí `undefined`, pokud soubor chybí, není platný JSON, `v !== 2` (`or:@omniroute/opencode-plugin/src/index.ts:4685`) nebo otisk nesedí (`or:@omniroute/opencode-plugin/src/index.ts:4687`). Soubor se při neshodě nemaže.

Mazání: `clearDiskSnapshot(providerId)` (`or:@omniroute/opencode-plugin/src/index.ts:4597`), czek-ai ho vyvolává přes `clearOmniPluginCache` při `freshModels` (`src/opencode.js:846`, mazané názvy `omniroute-opencode-omniroute.json` a `omniroute-omniroute.json`, `src/opencode.js:175-179`).

### 11.2 Kdy se snapshot používá

1. Warm start v config hooku: čte se před sítí, pokud `diskCache !== false` (viz 4.3, krok 2).
2. Záloha při selhání `/v1/models` bez warm snapshotu (`or:@omniroute/opencode-plugin/src/index.ts:5386`).
3. Zápis po každém úspěšném `/v1/models` v config hooku (`or:@omniroute/opencode-plugin/src/index.ts:5445`) a v ručním/automatickém syncu (`or:@omniroute/opencode-plugin/src/index.ts:931`).

---

## 12. Úpravy czek-ai nad rámec patche

### 12.1 Zápis do konfigurace (`src/opencode.js`)

Pokud je k dispozici URL a klíč OmniRoute (`o.omniUrl && o.omniKey`, `src/opencode.js:838`), `writeConfig` (`src/opencode.js:824`) provede:

- `installOmniPlugin` a `writeOmniAuth` (`src/opencode.js:842-843`),
- odstranění starého zdarma poskytovatele (`src/opencode.js:859-862`),
- `enabled_providers` se maže jen když je to jen `['zdarma']` (`src/opencode.js:863`),
- vestavěný poskytovatel `opencode` (Zen) se skryje, pokud `builtinFree !== true` (`src/opencode.js:874`), a volá se `applyZen` (`src/opencode.js:876`),
- výchozí model `DEFAULT_MODEL` a malý model `SMALL_MODEL` (`src/opencode.js:879`, `src/opencode.js:883`); modely `auto/fast` a `auto/coding` se přepíší (`src/opencode.js:882`),
- `isOurs(v)` = prázdná hodnota, nebo `/^(zdarma|omniroute)\//`, nebo (když `builtinFree !== true`) `/^opencode\//` (`src/opencode.js:951` «const isOurs = (v) => !v ||»),
- odstranění `agent.compaction.model`, pokud je to `opencode-omniroute/auto/coding` nebo `isOurs` (`src/opencode.js:886-891`),
- `compaction` = `{ auto: true, prune: true, preserve_recent_tokens: 6000 }`, když chybí nebo je `{"auto":true,"prune":true}` (`src/opencode.js:1004` «if (cfg.compaction === undefined ||»),
- `applyReviewers` s výchozím `opencode-omniroute/zdarma-high` (`src/opencode.js:895`),
- `applyLeanCatalog` (`src/opencode.js:1009`).

`writeOmniAuth` (`src/opencode.js:191`) zapisuje záznam `{ type: 'api', key, baseURL }` pod klíče `opencode-omniroute` a `omniroute` (`src/opencode.js:198-200`) a pouze při změně soubor přepíše (kopie `auth.json.bak` se nevytváří v této funkci).

### 12.2 Lehký katalog OpenCode

`applyLeanCatalog` (`src/opencode.js:697`) nastaví `enabled_providers` na značku `czek-ai-short-list` plus seznam `LEAN` (`src/opencode.js:693-696`) plus klíče z `provider` a z `auth.json`. Pokud je `CZEK_LEAN_CATALOG=0`, položka se smaže (`src/opencode.js:700`). Pokud `enabled_providers` existuje a nepatří czek-ai, funkce nic nedělá (`src/opencode.js:699`).

### 12.3 Startovní pořadí v main.js

- `startOmniOrWarm` (`src/main.js:650`): rychlý start nastane, jen když platí všechno: `settings.fastStart !== false`, existuje uložený klíč (`zdarma-opencode.key`, `src/main.js:647`), OmniRoute je nainstalovaný, existuje disková cache pluginu a `startRace()` vrátí stejnou adresu jako `settings.warmUrl` (`src/main.js:654`), a záložní proxy běží nebo má obsazený port (`src/main.js:680` «if (st.running || proxy.portBusy) {»). Pak se okno otevře hned a OmniRoute startuje na pozadí. Závodní proxy zatím posílá na záložní proxy jen dotazy na modely; ostatní cesty (`/v1/models`, `/api/*`) vrací 502 `OmniRoute neběží` (`src/race.js:647` «const t = o.target() ||»), takže plugin vystačí se snapshotem. Po naběhnutí se při změně klíče modely znovu zapíší (`src/main.js:663-665`).
- Když OmniRoute běží, závodní proxy přeposílá všechny cesty kromě `/czek/*` a `POST …/chat/completions` beze změny, tedy i `/api/combos`, `/api/pricing*` a `/api/free-tier/summary` (`src/race.js:1461` «if (!isChat) return forward(req, res, null);»).
- `refreshOpencodeModels` předá zápisu konfigurace `fresh` (`src/main.js:1668` «await syncOpencodeConfig({ fresh });»): `true` smaže diskový snapshot katalogu a nové instance ho stáhnou ze sítě, `false` (caveman, presety, všechny skills, `ocFullAuto`) ho nechá.
- Proces serveru OpenCode dostane `OPENCODE_DATA_DIR = <XDG_DATA_HOME>/opencode`, když je nastavené `XDG_DATA_HOME` a `OPENCODE_DATA_DIR` ne (`src/opencodeServer.js:50` «if (env.XDG_DATA_HOME && !env.OPENCODE_DATA_DIR)»).
- Adresa, kterou plugin dostane, je `process.env.ZDARMA_TEST_PLUGIN_URL`, jinak adresa závodní proxy (`raceUrl`), jinak `omni.url` (`src/main.js:1550`). Plugin tedy může mluvit s proxy, ne přímo s OmniRoute.
- `builtinFree: settings.ocBuiltinFree !== false` (`src/main.js:1552`).

---

## 13. Rozpory a neověřené

### 13.1 Adresář dat

czek-ai určuje data OpenCode jako `OPENCODE_DATA_DIR`, pak `XDG_DATA_HOME/opencode`, pak `~/.local/share/opencode` (`src/opencode.js:15-16`). Plugin čte jen `OPENCODE_DATA_DIR` nebo `~/.local/share/opencode` (`or:@omniroute/opencode-plugin/src/index.ts:4592`, `or:@omniroute/opencode-plugin/src/index.ts:5036`), ale serveru spuštěnému z czek-ai se `OPENCODE_DATA_DIR` z `XDG_DATA_HOME` doplní (12.3), takže se cesty shodují. Jádro OpenCode skládá data z `xdgData` (`oc:packages/core/src/global.ts:11` «const data = path.join(xdgData!, app)») a `OPENCODE_DATA_DIR` v `packages/core` ani `packages/opencode` nečte. Nastaví-li uživatel jen `OPENCODE_DATA_DIR`, czek-ai i plugin pracují s jinou složkou než OpenCode.

### 13.2 Patch se ověřuje jen značkami

Když po změně pluginu nenajde svůj text náhrada se značkou, značka v souboru chybí a `installOmniPlugin` kopii a patch opakuje při každém zápisu konfigurace (`src/opencode.js:100-106`). Náhrady bez vlastní značky (b, c, e, j) se nekontrolují: když selžou jen ony a verze pluginu je stejná, kopie platí za aktuální a neopakuje se. Totéž platí pro změnu konstant vložených patchem bez změny značky. Chybějící náhrada se v logu nehlásí.

### 13.3 Dvě odlišné časové meze pro `/v1/models`

Dynamický hook používá 10 s (`or:@omniroute/opencode-plugin/src/index.ts:3175`), config hook 30 s (`or:@omniroute/opencode-plugin/src/index.ts:5283`), ruční a automatický sync 10 s (`or:@omniroute/opencode-plugin/src/index.ts:845`). Čekání v main.js je 10 s na dotaz v rámci 60 s (`src/main.js:1761`).

### 13.4 Dva tvary klíčů

Dynamický katalog používá `omniroute/<id>` (`or:@omniroute/opencode-plugin/src/index.ts:1400`, `or:@omniroute/opencode-plugin/src/index.ts:3343`), statický `<id>` bez prefixu (`or:@omniroute/opencode-plugin/src/index.ts:4298-4299`). Kombinace jsou v dynamickém `omniroute/<slug>` a ve statickém jen `<slug>` (`or:@omniroute/opencode-plugin/src/index.ts:4507`). OpenCode 1.19.5 v této konfiguraci použije jen statický tvar (4.1).

### 13.5 Odstranění duplicit kombinací v dynamickém katalogu

Smazání modelů se shodným názvem kombinace (`or:@omniroute/opencode-plugin/src/index.ts:3370-3372`) porovnává holé jméno kombinace s klíči `models`, které pro většinu modelů nesou prefix `omniroute/`. Platí jen pro řádky bez přidaného prefixu (`owned_by === "combo"`, `or:@omniroute/opencode-plugin/src/index.ts:1400`). Ostatní duplicity řeší zápis klíče kombinace (`or:@omniroute/opencode-plugin/src/index.ts:3514-3536`).

### 13.6 Studený start může na obohacení čekat až 30 s

Obohacení (`or:@omniroute/opencode-plugin/src/index.ts:1815-2015`) volá tři endpointy za sebou, každý s limitem 10 s. Config hook ho čeká spolu s ostatními dotazy přes `Promise.allSettled` (`or:@omniroute/opencode-plugin/src/index.ts:5346`), který sám žádný společný limit nemá; `/v1/models` má limit 30 s.

### 13.7 Neověřeno

- Zda katalog models.dev nebo jeho místní kopie neobsahuje poskytovatele `opencode-omniroute` (na tom stojí závěr v 4.1, že `provider.models` se nevolá). Neověřeno za běhu.
- Zda klíč, který czek-ai vytvoří v OmniRoute jen se jménem (`src/omniroute.js:527` «this.api('POST', '/api/keys'»), smí číst všechny cesty `/api/*`, které plugin volá.

---

## Tabulka konstant

Konstanty pluginu (`or:` = `@omniroute/opencode-plugin`):

| Jméno | Hodnota | Jednotka | Význam | Kotva |
|---|---|---|---|---|
| DEFAULT_MODEL_CACHE_TTL_MS | 300000 | ms | TTL cache katalogu, když `modelCacheTtl` chybí | `or:@omniroute/opencode-plugin/src/index.ts:316` «export const DEFAULT_MODEL_CACHE_TTL_MS» |
| DEFAULT_AUTO_SYNC_INTERVAL_MS | 300000 | ms | interval automatické synchronizace | `or:@omniroute/opencode-plugin/src/index.ts:319` «export const DEFAULT_AUTO_SYNC_INTERVAL_MS» |
| MIN_AUTO_SYNC_INTERVAL_MS | 60000 | ms | nejmenší kladný interval, nižší se zvedne | `or:@omniroute/opencode-plugin/src/index.ts:322` «export const MIN_AUTO_SYNC_INTERVAL_MS» |
| timeout /v1/models (dynamický hook) | 10000 | ms | `fetcher(baseURL, apiKey, 10_000)` | `or:@omniroute/opencode-plugin/src/index.ts:3175` «rawModels = await fetcher(baseURL, apiKey, 10_000)» |
| timeout /v1/models (config hook) | 30000 | ms | `fetcher(baseURL, apiKey, 30_000)` | `or:@omniroute/opencode-plugin/src/index.ts:5283` «localRawModels = await fetcher(baseURL, apiKey, 30_000)» |
| timeout /v1/models (ruční a auto sync) | 10000 | ms | `fetcher(auth.baseURL, auth.apiKey, 10_000)` | `or:@omniroute/opencode-plugin/src/index.ts:845` «rawModels = await fetcher(auth.baseURL» |
| timeout /api/combos, obohacení, kompresní a providers | 10000 | ms | výchozí a volané timeouty | `or:@omniroute/opencode-plugin/src/index.ts:3186` «rawCombos = await combosFetcher(baseURL, managementReadToken» |
| timeout výchozího fetcheru /v1/models | 30000 | ms | výchozí parametr funkce | `or:@omniroute/opencode-plugin/src/index.ts:1267` «timeoutMs = 30_000» |
| max průchodů kombinací (dynamicky) | 8 | průchody | řešení vnořených kombinací | `or:@omniroute/opencode-plugin/src/index.ts:3382` «const MAX_COMBO_PASSES = 8;» |
| max průchodů kombinací (statický blok) | 8 | průchody | totéž pro statický blok | `or:@omniroute/opencode-plugin/src/index.ts:4339` «const MAX_STATIC_COMBO_PASSES = 8;» |
| max velikost startup diagnostiky | 65536 | bajty | ořez souboru diagnostiky | `or:@omniroute/opencode-plugin/src/index.ts:2093` «const KEEP = 65_536;» |
| ořez těla požadavku v ladění | 4096 | znaky | ořez textu v záznamu ladění | `or:@omniroute/opencode-plugin/src/index.ts:4957` «reqBody = init.body.slice(0, 4096);» |
| ořez těla odpovědi v ladění | 4096 | znaky | ořez `text/*` odpovědi | `or:@omniroute/opencode-plugin/src/index.ts:4991` «txt.length > 4096 ? txt.slice(0, 4096)» |
| náhrada skrytých hlaviček | `[REDACTED]` | text | hodnota místo tajemství v ladění | `or:@omniroute/opencode-plugin/src/index.ts:4808` «const DEBUG_LOG_REDACTED = "[REDACTED]";» |
| prefixy Anthropic | cc, claude, anthropic, kiro, kr | seznam | které prefixy jdou přes `@ai-sdk/anthropic` | `or:@omniroute/opencode-plugin/src/index.ts:487` «export const DEFAULT_ANTHROPIC_PREFIXES» |
| efortní přípony | -low, -medium, -high, -xhigh, -thinking, -minimal, -max | seznam | jdou vždy přes OpenAI-kompatibilní blok | `or:@omniroute/opencode-plugin/src/index.ts:495` «export const OPENAI_COMPAT_EFFORT_TIER_SUFFIXES» |
| klíče odstraňované pro Gemini | $schema, $ref, ref, additionalProperties | seznam | klíče schématu nástrojů | `or:@omniroute/opencode-plugin/src/index.ts:3670` «const GEMINI_SCHEMA_KEYS_TO_REMOVE» |
| oddělovač štítku poskytovatele | ` - ` | text | `<štítek> - <jméno>` | `or:@omniroute/opencode-plugin/src/naming.ts:15` «export const PROVIDER_TAG_SEPARATOR» |
| max délka štítku poskytovatele | 12 | znaky | delší jméno se nahradí aliasem | `or:@omniroute/opencode-plugin/src/naming.ts:18` «const PROVIDER_LABEL_MAX_CHARS = 12;» |
| max délka aliasu velkými písmeny | 5 | znaky | delší alias se převede na titleCase | `or:@omniroute/opencode-plugin/src/naming.ts:21` «const ALIAS_UPPER_MAX_CHARS = 5;» |
| hlavička ceny | x-omniroute-response-cost | text | telemetrie: náklad | `or:@omniroute/opencode-plugin/src/telemetry.ts:18` «cost: "x-omniroute-response-cost",» |
| hlavička ttft | x-omniroute-ttft-ms | text | telemetrie: čas do prvního tokenu | `or:@omniroute/opencode-plugin/src/telemetry.ts:22` «ttftMs: "x-omniroute-ttft-ms",» |
| výchozí log level | warn | úroveň | `let _level` | `or:@omniroute/opencode-plugin/src/logger.ts:24` «let _level: LogLevel = "warn";» |
| tag logu | [omniroute-plugin] | text | předpona zpráv | `or:@omniroute/opencode-plugin/src/logger.ts:18` «const TAG = "[omniroute-plugin]";» |
| PROVEN_VISIBLE | 8 | modely | počet ověřených modelů v `visibleModels` | `src/opencode.js:310` «const PROVEN_VISIBLE = 8;» |
| verze snapshotu | 2 | číslo | verze formátu diskového snapshotu (`v`) | `or:@omniroute/opencode-plugin/src/index.ts:4656` «v: 2,» |
| RACE_PORT | 20139 | port | port závodní proxy v `baseURL` pluginu (obsazený: libovolný volný) | `src/main.js:406` «const RACE_PORT = » |
| id v1 pluginu | @omniroute/opencode-plugin | text | identifikátor modulu | `or:@omniroute/opencode-plugin/src/index.ts:1194` «id: "@omniroute/opencode-plugin",» |
| cesta MCP | /api/mcp/stream | cesta | auto-emit MCP (jen s `mcpAutoEmit`) | `or:@omniroute/opencode-plugin/src/index.ts:5602` «url: `${mcpRoot}/api/mcp/stream`,» |
| práva složky snapshotu | 0o700 | oprávnění | složka `plugins` | `or:@omniroute/opencode-plugin/src/index.ts:4654` «mode: 0o700» |
| práva souboru snapshotu | 0o600 | oprávnění | snapshot a ladění | `or:@omniroute/opencode-plugin/src/index.ts:4667` «mode: 0o600,» |
| AUTO_CONTEXT | 96000 | tokeny | strop kontextu modelů `auto/*` a `zdarma-*`, když je větší | `src/opencode.js:27` «const AUTO_CONTEXT = 96000;» |
| COMBO_OUTPUT | 16000 | tokeny | minimální výstup kombinací `zdarma-*`/`auto/*` | `src/opencode.js:44` «const COMBO_OUTPUT = 16000;» |
| CLAUDE_55_PLUGIN_OUT | 32000 | tokeny | minimální výstup Claude 5.5+ v katalogu | `src/opencode.js:32` «const CLAUDE_55_PLUGIN_OUT = 32000;» |
| CLAUDE_55_CTX | 200000 | tokeny | minimální kontext Claude 5.5+ | `src/opencode.js:33` «const CLAUDE_55_CTX = 200000;» |
| výstup Claude 5.5+ (claude55Out) | 128000 | tokeny | doporučená hodnota pro agentní kódování | `src/opencode.js:37` «? 128000 : null» |
| KEEP_RECENT | 6000 | tokeny | `compaction.preserve_recent_tokens` ve výchozím nastavení czek-ai | `src/opencode.js:45` «const KEEP_RECENT = 6000;» |
| SMALL_MODEL | opencode-omniroute/zdarma-low | model | model titulků a drobností | `src/opencode.js:47` «const SMALL_MODEL = 'opencode-omniroute/zdarma-low';» |
| DEFAULT_MODEL | opencode-omniroute/zdarma-max | model | výchozí model nových relací | `src/opencode.js:50` «const DEFAULT_MODEL = 'opencode-omniroute/zdarma-max';» |
| doporučený model kontrolního subagenta | opencode-omniroute/zdarma-high | model | `applyReviewers` | `src/opencode.js:968` «applyReviewers(cfg, o.reviewer !== false» |
| značka lehkého katalogu | czek-ai-short-list | text | značka v `enabled_providers` | `src/opencode.js:741` «const LEAN_MARK = 'czek-ai-short-list';» |
| timeout čekání na katalog (main) | 60000 | ms | `waitOmniCatalog` smyčka | `src/main.js:1854` «while (Date.now() - t0 < 60000) {» |
| dotaz na katalog (main) | 10000 | ms | `AbortSignal.timeout` | `src/main.js:1856` «AbortSignal.timeout(10000)» |
| pauza mezi dotazy (main) | 2000 | ms | `setTimeout(res, 2000)` | `src/main.js:1862` «await new Promise((res) => setTimeout(res, 2000));» |

## Tabulka vypínačů

| Vypínač | Kde | Výchozí | Účinek | Kotva |
|---|---|---|---|---|
| `features.fetchInterceptor` | volba pluginu | zapnuto | bez Bearer injekce a telemetrie v interceptoru | `or:@omniroute/opencode-plugin/src/index.ts:609` «const wantFetchInterceptor = (features ?? {})» |
| `features.geminiSanitization` | volba pluginu | zapnuto | bez čištění schémat pro Gemini | `or:@omniroute/opencode-plugin/src/index.ts:610` «const wantGeminiSanitization = (features ?? {})» |
| `features.debugLog` | volba pluginu | vypnuto | záznam volání do JSONL | `or:@omniroute/opencode-plugin/src/index.ts:611` «const wantDebugLog = (features ?? {})» |
| `features.debugLog` (runtime) | soubor state.json | vypnuto | zapnutí za běhu přes `omniroute-debug-*.state.json` | `or:@omniroute/opencode-plugin/src/index.ts:4767` «export function debugLogEnabled» |
| `features.combos` | volba pluginu | zapnuto | bez `/api/combos` | `or:@omniroute/opencode-plugin/src/index.ts:3089` «const wantCombos = features.combos !== false;» |
| `features.enrichment` | volba pluginu | zapnuto | bez názvů a cen z `/api/pricing` | `or:@omniroute/opencode-plugin/src/index.ts:3090` «const wantEnrichment = features.enrichment !== false;» |
| `features.compressionMetadata` | volba pluginu | vypnuto | zapne `/api/context/combos` a příponu komprese | `or:@omniroute/opencode-plugin/src/index.ts:3091` «const wantCompressionMeta = features.compressionMetadata === true;» |
| `features.usableOnly` | volba pluginu | vypnuto | filtr podle `/api/providers` | `or:@omniroute/opencode-plugin/src/index.ts:3092` «const wantUsableOnly = features.usableOnly === true;» |
| `features.providerTag` | volba pluginu | zapnuto | bez předpony `<štítek> - ` | `or:@omniroute/opencode-plugin/src/index.ts:3093` «const wantProviderTag = features.providerTag !== false;» |
| `features.diskCache` | volba pluginu | zapnuto | bez snapshotu a warm startu | `or:@omniroute/opencode-plugin/src/index.ts:5150` «const wantDiskCache = features.diskCache !== false;» |
| `features.diskCacheMaxAgeMs` | volba pluginu | 0 (bez limitu) | nad limit se zpráva zvedne na error | `or:@omniroute/opencode-plugin/src/index.ts:5396` «const maxAgeMs = features.diskCacheMaxAgeMs;» |
| `features.mcpAutoEmit` | volba pluginu | vypnuto | zapíše `mcp.<providerId>` do konfigurace | `or:@omniroute/opencode-plugin/src/index.ts:5582` «if (features.mcpAutoEmit === true) {» |
| `features.visibleModels` / `hiddenModels` | volba pluginu | prázdné | allowlist a blocklist | `or:@omniroute/opencode-plugin/src/index.ts:3095` «const visibleFilter = compileModelListFilter(features.visibleModels);» |
| `features.startupDebug` | volba pluginu | vypnuto | diagnostický soubor a úroveň debug | `or:@omniroute/opencode-plugin/src/index.ts:1092` «const logger = createLogger(» |
| `features.logLevel` | volba pluginu | warn | úroveň logu | `or:@omniroute/opencode-plugin/src/index.ts:1093` «resolved.features?.startupDebug ? "debug" : (resolved.features?.logLevel ?? "warn")» |
| `autoSyncIntervalMs` | volba pluginu | 300000 | `0` vypne automatickou synchronizaci | `or:@omniroute/opencode-plugin/src/index.ts:1038` «if (!intervalMs» |
| `CZEK_LEAN_CATALOG=0` | proměnná prostředí | zapnuto | vypne `enabled_providers` lehkého katalogu | `src/opencode.js:749` «process.env.CZEK_LEAN_CATALOG === '0'» |
| `o.onlyTiers === false` | `writeConfig` | zapnuto | vynechá `visibleModels` | `src/opencode.js:923` «features: { visibleModels: leanVisible(o) }» |
| `o.builtinFree` / `ocBuiltinFree` | `writeConfig`, main | zapnuto (main) | jen `false` v nastavení (tedy `builtinFree !== true`) skryje vestavěného poskytovatele `opencode` | `src/opencode.js:947` «if (o.builtinFree === true) dis.delete('opencode')» |
| `o.reviewer === false` | `writeConfig` | zapnuto | vypne kontrolní subagenty | `src/opencode.js:968` «applyReviewers(cfg, o.reviewer !== false» |
| `o.freshModels` | `writeConfig` | vypnuto | smaže disková cache katalogu | `src/opencode.js:919` «if (o.freshModels) clearOmniPluginCache();» |
| `settings.fastStart` | main | zapnuto | `false` vypne start okna před OmniRoute | `src/main.js:678` «settings.fastStart !== false» |
| `ZDARMA_TEST_PLUGIN_URL` | main | nenastaveno | testovací adresa pluginu místo proxy | `src/main.js:1608` «process.env.ZDARMA_TEST_PLUGIN_URL» |
| `settings.ocOnlyTiers === false` | main | zapnuto | do voleb pluginu se nezapíše `visibleModels` | `src/main.js:1613` «onlyTiers: settings.ocOnlyTiers !== false» |
| `OPENCODE_DATA_DIR` | proměnná prostředí | nenastaveno | složka `auth.json`, snapshotu a logů pluginu | `or:@omniroute/opencode-plugin/src/index.ts:5036` «process.env.OPENCODE_DATA_DIR ??» |
| `XDG_DATA_HOME` | proměnná prostředí | nenastaveno | složka dat pro czek-ai; serveru OpenCode se z ní doplní `OPENCODE_DATA_DIR` | `src/opencodeServer.js:50` «if (env.XDG_DATA_HOME» |
| `ZDARMA_OMNIROUTE_ROOT` | proměnná prostředí | nenastaveno | z které instalace OmniRoute se plugin kopíruje | `src/omniroute.js:106` «process.env.ZDARMA_OMNIROUTE_ROOT» |
| `CZEK_RACE_PORT` | proměnná prostředí | 20139 | port závodní proxy, tedy `baseURL` pluginu | `src/main.js:406` «process.env.CZEK_RACE_PORT» |
