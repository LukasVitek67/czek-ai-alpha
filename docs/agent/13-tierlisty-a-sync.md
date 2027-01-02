# 13. Které modely se použijí: tierlisty, combo a kontrola zdraví

Tahle kapitola popisuje, jak czek-ai z modelů poskytovatelů (free účty, klíče, lokální modely) složí tierlisty a combo v OmniRoute, v jakém pořadí se modely řadí, co se do OmniRoute zapisuje a kdy, jaké nastavení OmniRoute appka mění, a jak běží kontrola zdraví, pauzy, odsunutí a vyřazení modelů. Výpočet pořadí používá váhy z `src/providers.js` (skóre), měření z `src/evidence.js` (ověřené modely) a oborové skóre z `src/modelSkills.js`. Veřejný tierlist (`src/publicTier.js`) jen posílá souhrn volání a stahuje odsunutí. Synchronizace přes GitHub (`src/sync.js`) s tierlisty nesouvisí; je popsána na konci. Popis je ke stavu v tomto repozitáři.

## Vstup a výstup

Vstup:
- seznam modelů z registru (`registry.list()`), každý s polem `key` (`<provider>/<id>`), `provider`, `providerName`, `id`, `name`, `tools` (`true`, `false` nebo `null`), `context` (číslo nebo `null`), `local`, `usable`, `uncAuto`, u AI Horde navíc `maxLen`, `workers`, `eta` (`src/agent.js:91` «key: `${p.id}/${m.id}`, provider: p.id»)
- nastavení `settings.tiers` (ruční seznamy, aktivní tierlisty, záložní tierlist, vlastní tierlisty), `settings.favorites`, `settings.preferFamilies`
- měření: `src/model-evidence.json` (tvar `{updated, maxAgeDays, minRate, models: {<klíč>: [{ok, wallS, fixture, at, source, kind?, slow?}]}}`), `src/skill-scores.json` (tvar `{at, source, skills: {<obor>: {tasks: [...], models: {<klíč>: 0..1}}}}`)
- historie volání OmniRoute: `GET /api/usage/call-logs`
- pauzy OmniRoute: `GET /api/resilience/model-cooldowns`

Výstup:
- combo v OmniRoute: `zdarma-<tier>` pro každý aktivní tierlist a `zdarma-auto`, plus jedno combo na každý sjednocený model (název = slug, např. `kimi-k3`)
- paměť v `OmniRoute` (třída): `baseLists`, `comboModels`, `combos`, `applied`, `slow`, `flaky`, `limited`, `crowd`, `deadProviders`, `deadModels`, `paused`, `probePaused`, `probeSlow`
- seznam závodníků pro závod modelů: `raceCandidates()` (běh závodu je v `src/race.js`, kapitola `12-zavod-modelu.md`; zde jen výběr)
- soubor `zdarma-sync.json` v `DATA_DIR` OmniRoute (klíče jen jako SHA-256, pauzy, řady visení)

Sousední kapitoly: `01-start.md`, `02-konfigurace.md` (klíče a nastavení), `11-omniroute-plugin.md`, `12-zavod-modelu.md`, `14-omniroute-jadro.md` (instalace a proces OmniRoute), `15-poskytovatele-a-zaloha.md` (seznam poskytovatelů a záložní proxy), `16-zaznamy-a-monitor.md`.

## Přehled toku

1. Poskytovatelé se převedou na uzly OmniRoute `z-<id>` (nebo nativní poskytovatele OmniRoute) a zapíše se jejich klíč a seznam modelů (`syncInner`).
2. Z modelů se postaví tierlisty (`tiers.order`) a sjednocené modely (`tiers.uniteModels`); každý tierlist se změní na combo se strategií `priority`, sjednocený model na combo `lkgp`.
3. Zapíšou se jen změny (porovnání s tím, co je v OmniRoute, a s otiskem `applied`).
4. Po zápisu se načtou měření historie volání a sestaví se odsunutí (`loadSpeed`, `deadFrom`, `speedStats`).
5. Kontrola zdraví na čele tierů (`probeHeads`) zapíše pauzy; `syncCooldowns` načte pauzy OmniRoute.
6. `arrange()` seřadí modely každého `baseList` (živé nahoru, pak nespolehlivé, vyčerpané, pomalé) a `rebalance()` přepíše combo v OmniRoute, jen když se pořadí změnilo.

Spouštění (`src/main.js:771` «async function startOmni() {»): `registry.list()` se spustí souběžně se startem OmniRoute; po `eng.start()` a `startRace()` běží na pozadí řetěz `omniSync` → `runRebalance` → `probeHeads` → `syncCooldowns` → `runRebalance` (chyba kteréhokoli článku ukončí zbytek řetězu a zapíše se do logu). Kontrola se opakuje každých 30 min, ale jen když v posledních 35 min šel krok přes modely zdarma, a přepočet každé 2 min. Při `settings.router === 'zdarma'` se OmniRoute nespouští.

## 1. Poskytovatelé a klíče → uzly a připojení

### Registr modelů (vstup)

- `registry.providers()` = vestavění `PROVIDERS` a vlastní (`settings.customProviders` s `id` a `baseUrl`). Klíč: `settings.providers[id].key`, jinak klíč vlastního poskytovatele, jinak proměnná `<ID velkými>_API_KEY`; `enabled` = není `false` (`src/agent.js:42` «const envKey = process.env»).
- `usable` = poskytovatel nepotřebuje klíč, nebo klíč má (`src/agent.js:87` «const usable = !p.needsKey || !!key;»).
- `registry.list()` drží výsledek 10 min a sdílí rozběhnuté stahování (`src/agent.js:71` «this.cacheAt < 10 * 60 * 1000»). Na nelokálního poskytovatele se seznamem z minula čeká nejvýš 2500 ms (`ZDARMA_LIST_WAIT_MS`); pak použije starý seznam a po doběhnutí čerstvého cache zneplatní (`src/agent.js:28` «process.env.ZDARMA_LIST_WAIT_MS»). `invalidate()` cache smaže.

### syncInner

Zdroj: `src/omniroute.js:651` «async syncInner({ registry, models, settings }) {». Volání `sync()` jdou frontou `syncQueue`; `runSync` vyhodí chybu `OmniRoute neběží`, když `ready` není pravda, a na konci zapíše do logu počet požadavků a šest nejdražších cest.

Mapa nativních poskytovatelů `NATIVE` (id czek-ai → id OmniRoute), celá:

```js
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
```

Pořadí kroků:

1. Projde `registry.providers()`. Přeskočí se, když je `id` v `SKIP` (`horde`, `omniroute`), není `enabled` nebo nemá žádný model s `usable` (`src/omniroute.js:656` «if (SKIP.has(id) || !prov.enabled»).
2. Když je `id` v `NATIVE` a poskytovatel má klíč, je to nativní poskytovatel s prefixem `NATIVE[id]` (`src/omniroute.js:657` «if (NATIVE[id] && prov.key) {»). Bez klíče jde cestou vlastního uzlu.
3. Jinak adresa chatu `chatUrlOf(p, key)` = `p.chatUrlFor(key)`, jinak `p.chatUrl`, jinak `<baseUrl>/chat/completions` (`src/providers.js:1101` «return p.chatUrl || `${p.baseUrl}/chat/completions`;»). Výjimka nebo prázdná adresa = přeskočit.
4. Protokol: `anthropic-compatible`, když `p.protocol === 'anthropic'`, nebo je poskytovatel `custom`, má `usable` model s `claude` v id (bez ohledu na velikost) a sonda uspěje (`src/omniroute.js:665` «const useAnthropic = prov.p.protocol === 'anthropic'»). Sonda: `POST <base>/messages` s tělem `{}`, hlavička `content-type: application/json`, timeout 3000 ms, úspěch = stav 401 nebo 403; výsledek se pamatuje pro adresu do konce běhu (`src/omniroute.js:225` «ok = r.status === 401 || r.status === 403;»).
5. `splitChatUrl`: cesta končící `/chat/completions` (volitelně `/`) → `baseUrl` = origin + zbytek, `chatPath = ''`; jinak `baseUrl` = origin, `chatPath` = celá cesta (`src/omniroute.js:201` «function splitChatUrl(url) {»). `splitAnthropicBase`: z cesty se odstraní koncové `/chat/completions`, `/messages` nebo `/models` a lomítka; prázdný zbytek = `/v1`; `chatPath = '/messages'` (`src/omniroute.js:206` «function splitAnthropicBase(url) {»).
6. Uzel: `{type, name: 'czek-ai · <jméno>', prefix: 'z-<id>', baseUrl, chatPath, customHeaders}`, u `openai-compatible` navíc `apiType: 'chat'`, u `anthropic-compatible` bez `apiType` a s náhradním `openai-compatible` (`fallbackNode`). `customHeaders` = `p.headers('')` bez `authorization`, `x-api-key`, `api-key`; prázdné = `null` (`src/omniroute.js:232` «function extraHeaders(prov) {»).
7. Ochrana proti výpadku: když `lastSync.providers >= 3` a teď je poskytovatelů `<= 1`, sync skončí bez zápisu a vrátí `lastSync` (`src/omniroute.js:684` «process.env.ZDARMA_SYNC_OFFLINE_GUARD !== '0'»). Vypnutí: `ZDARMA_SYNC_OFFLINE_GUARD=0`.
8. `GET /api/provider-nodes` a `GET /api/providers`, načtení `zdarma-sync.json` (`loadHashes`), vyčištění `nodeToProvider`, naplnění `customProviders`. Uzly s prefixem `z-`, které nejsou potřeba, se smažou (chyba jen do logu); nativní připojení se jménem `zdarma` u poskytovatelů, kteří nejsou v seznamu, se smažou (chyba se spolkne) (`src/omniroute.js:701` «if (want.has(zid)) continue;»).
9. Nativní poskytovatel: `nodeToProvider[NATIVE[id]] = id`; chybí-li připojení `zdarma`, `POST /api/providers` `{provider, apiKey, name: 'zdarma', proxyEnabled: false, providerSpecificData: {importFreeModelsOnly: true, autoSync: true}}` (`src/omniroute.js:713` «providerSpecificData: { importFreeModelsOnly: true, autoSync»); pak `putConn` (se stejným `providerSpecificData`) a, má-li poskytovatel `extraModels`, `syncProviderModels(native, extraModels)`. Ostatní modely nativního poskytovatele se v tomto kroku nezapisují.
10. Vlastní uzel: hledá se podle `prefix`. Má-li jiný `type` (chybějící = `openai-compatible`), smaže se a založí znovu (`src/omniroute.js:725` «const typeChanged = node && nodeType !== w.node.type;»). `PUT /api/provider-nodes/<id>` se pošle, když se liší `baseUrl`, `chatPath` nebo `customHeaders` (jméno se neporovnává); nový uzel `POST`. Selže-li `POST` a existuje `fallbackNode`, pošle se ten.
11. Připojení uzlu (první s `provider === node.id`, na jménu nezáleží), jinak `POST /api/providers` `{provider: node.id, apiKey, name: 'zdarma', proxyEnabled: false}`; `putConn`; `syncProviderModels(node.id, modely)` s modely `usable` a `tools !== false` (`src/omniroute.js:706` «const provModels = models.filter((m) => m.usable»).
12. `saveHashes()`.

Chyby z `POST`/`PUT` uzlů (bez náhrady) a připojení nejsou zachyceny a ukončí celý sync.

### putConn a klíče

`putConn` (`src/omniroute.js:967` «async putConn(conn, key, providerSpecificData) {»): když je SHA-256 klíče stejný jako uložený pro `conn.id` a `conn.isActive !== false`, nic. Jinak `PUT /api/providers/<id>` `{apiKey, isActive: true, proxyEnabled: false, providerSpecificData?}`, otisk se uloží (persistuje se v `zdarma-sync.json`) a do `keyChangedAt[<poskytovatel>]` (jen v paměti) se dá čas. Starší 401/402/403 pak poskytovatele neoznačí za mrtvého.

### syncProviderModels a addMissingNative

- `syncProviderModels(omniId, modely, hashKey = omniId)` (`src/omniroute.js:1020` «async syncProviderModels(omniProviderId, provModels, hashKey»): bez nástěnky nebo s prázdným seznamem nic. Signatura = seřazená id spojená novým řádkem; shoda s `modelHashes[hashKey]` = nic. `GET /api/provider-models?provider=<id>` (chyba se spolkne). Pro prvních 60 modelů: `ctx` = `m.context`, jinak `knownContext(m)`, jinak 128000; `out` = `m.maxLen`, jinak `min(8192, max(1024, floor(ctx/4)))` (`src/omniroute.js:1034` «const out = m.maxLen ||»). Shodné `inputTokenLimit` i `outputTokenLimit` = neposílat; jinak `POST /api/provider-models` `{provider, modelId, modelName: name nebo id, isFree: true, max_input_tokens: ctx, max_output_tokens: out}`, chyba se spolkne. Signatura se uloží vždy, když `hashKey === omniId`; u jiného klíče jen když prošly všechny. Vrací množinu hotových id.
- `addMissingNative` (`src/omniroute.js:1064` «async addMissingNative(nativeLive, want, models, settings = »): jen s nástěnkou a bez `CZEK_NATIVE_MODELS=0`; jen nativní poskytovatelé, pro něž živý katalog (`nativeLive`) obsahuje aspoň jeden model; `opencode` se vynechává. `missingNative` (`src/omniroute.js:86` «function missingNative(known, ref, provider, models, chosen ») bere modely `usable`, `tools !== false`, které katalog nezná a jsou buď v `chosenKeys` (všechny ruční seznamy `settings.tiers[*].models` a `favorites`), nebo `modelSkills.proven(id)` či `PROVEN.test(id)`. `maxLen` = `m.maxLen`, jinak 65536 pro `gemini`, 16384 pro ostatní. Zapíší se s `hashKey` `<native>+klíč` a úspěšné (všechny, když funkce nic nevrátila) se přidají do `nativeLive`.

## 2. Klasifikace modelu do tieru

Zdroj: `classify` v `src/tiers.js:96-104`. Pořadí kroků:

1. Změřený model jde do `max`, kromě lehkých variant podle `SMALL_PROVEN_RE` (`src/tiers.js:106` «if (isProven(m.id) && !SMALL_PROVEN_RE.test»). Varianty GPT-5 mini a nano včetně desetinných verzí spadají do `low`.
2. Text `"<heuristicId> <name>"` v malých písmenech se postupně testuje proti `RULES` (první shoda vyhrává, `src/tiers.js:100`).
3. Jinak velikost z názvu `sizeB` (`src/tiers.js:84`, regulár `(?<![a-z\d.])(\d+(?:\.\d+)?)b(?![a-z])`): `>= 200` → `max`, `>= 60` → `high`, `>= 14` → `mid`, jinak `low` (`src/tiers.js:102`).
4. Jinak `mid` (`src/tiers.js:103`).

Pravidla `RULES` (`src/tiers.js:22-39`) se vyhodnocují v tomto pořadí.

- řádek 23, `low`: `/flash-lite|nano|tiny|instant|ministral|gemma-?3n|-1b\b|-3b\b|phi-4-mini|gpt-4\.1-nano|gpt-5-nano|(?<![a-z\d.])\d{2,3}m\b|-xs\b/`
- řádek 24, `high`: `/glm[-_.]?[0-9.]+v?-flash/], //`
- řádek 27, `max`: `/mimo[-_.]v2\.[6-9][-_.]pro|deepseek[-_.]?(v3|v4|r1(?!-distill)|chat|r1t)|kimi[-_]?k[23]|glm[-_.]?(4\.5(?!-air)|4\.6|4\.7|5)|qwen-?4[-_.]?(max|plus|pro|coder)(?!.*a[1-4]b)|qwen-?3\.[78][-_.]?(2\.4t|max|plus|pro|coder)|qwen-?3?-?coder.*480|qwen-?3-?coder(?!.*(30b|14b|7b|flash))|235b|253b|397b|405b|480b|671b|gpt-oss-120b|gemini-(?:4|neon|carbon|hydrogen|helium)(?!.*lite)|gemini-(2\.5|3)(\.\d)?-pro|gemini-3\.[6-9]-flash(?!-lite)|mistral-large|devstral-(medium|large)|magistral-medium|nemotron.*ultra|minimax[-_]?m(?:[12]|3(?![-_a-z0-9.]*flash))|grok-(3|4)(?!-mini)|claude|big-pickle|\bgpt-5(?!-(mini|nano))|\bgpt-4\.1(?!-(mini|nano))|\bgpt-4o(?!-mini)|\bo3(?!-mini)\b|\bo4(?!-mini)\b/`
- řádek 30, `low`: `/(?<![a-z\d.])[1-9](\.\d)?b\b/`
- řádek 34, `mid`: `/llama[-_]?3|llama-?4-(scout|maverick)|\bscout\b|maverick|qwen-?2(\.5)?[-_]|qwen2\b|mixtral|codestral|distill-llama|hermes-[34]-/`
- řádek 35, `high`: `/glm-4\.5-air|qwen-?4[-_.]?(?:flash|35b)|qwen-?3\.[5-8][-_.]?(?:flash|35b)|qwen-?3-32b|qwen-?3-30b|coder.*30b|devstral|gemini-(2\.5|3)(\.\d)?-flash|mistral-medium|command-a|gpt-4\.1-mini|gpt-5-mini|o3-mini|o4-mini|grok-3-mini|nemotron.*super|nemotron[-_.]?3\.5[-_.]?lightning|minimax[-_]?m3|mimo[-_.]v2\.[6-9][-_.]flash/`
- řádek 36, `mid`: `/gpt-oss-20b|openai-fast|gemma-?3-27b|gemma-?4|mistral-small|magistral-small|qwen.*14b|phi-4|gpt-4o-mini|nemotron-?3?[-_.]?(?:nano|omni)/`
- řádek 39, `low`: `/(?<!ge)mini(?!max)|small|lite|\b[1-9]b\b|-[1-9]b|:[1-9]b|(?<![\d.])[78]b\b/`

První pravidlo zařadí `flash-lite` do `low`, i když má v názvu `pro`. Samotné slovo `Gemini` se nepočítá jako příznak malé varianty.

### Ověřené modely (`PROVEN`, `src/evidence.js`)

`PROVEN = evidence.matcher(evidence.load(), undefined, evidence.QUALITY)` (`src/providers.js:982` «const PROVEN = evidence.matcher(»). `load` čte `src/model-evidence.json` (nebo `CZEK_EVIDENCE_FILE`), vezme `models`; chyba = `{}` (`src/evidence.js:238` «function load(file = process.env.CZEK_EVIDENCE_FILE»).

- Klíč modelu `modelKey(id)`: malá písmena, oříznout mezery, odstranit koncové `:free`, vzít část za posledním `/`, pak aliasy (`src/evidence.js:48` «function modelKey(id) {»): `ernie-5-5-flash-preview`→`ernie-5.5-flash-preview`, `nemotron-3-ultra-550b`→`nemotron-3-ultra-550b-a55b`, `glm-4-5-flash`→`glm-4.5-flash`, `glm-4-7-flash`→`glm-4.7-flash`. Dvě jména Googlu pro týž model: `gemini-4-helium` → `gemini-helium`, `gemini-3.5-flash` → `gemini-3.6-flash` (odpověď nese `modelVersion` druhého, ověřeno 25. 12. 2026).
- Čerstvé běhy: záznam má textové `at` a logické `ok`, `now − 45 dní <= at <= now`, a protože `QUALITY.solo`, jen samostatné: `kind === 'solo'`, nebo bez `kind` jméno souboru v `source` začíná `e2e-` (`czek-` nebo `tier Max` = `routed`, jinak `unknown`) (`src/evidence.js:109` «function runKind(r) {»).
- Úspěch = `ok` a ne `wallS > 600`. `rate = úspěchy / běhy`. `confidence` = dolní mez Wilsonova intervalu s `z = 1.96` (`src/evidence.js:133` «const confidence = (rate + zz / (2 * n)»). `fixtures` = počet různých úloh mezi úspěchy, `medianS` = dolní medián `wallS` úspěchů.
- Ověřený: `runs >= 3`, `fixtures >= 2`, `rate >= 0.5`. Pořadí (`rank` od 0): větší `min(fixtures, 3)`, pak menší `ratios(wallS) / confidence` (jak dlouho model úlohu dělá proti ostatním na téže úloze, děleno jistotou `src/evidence.js:146` «const worth = x =>»), pak menší `(medianS nebo 1e6) / rate`, pak klíč abecedně (`src/evidence.js:148` «rows.sort((a, b) => breadth(b) - breadth(a)»).
- `ratios(models, now, pole)`: jen úspěšné samostatné běhy s daným polem; pro každou úlohu aspoň se 3 modely medián modelu děleno mediánem modelů, pak průměr přes úlohy `src/evidence.js:162` «function ratios(models, now, field,». `efforts` = totéž pro `steps`; `PROVEN.effort(id)` vrací poměr kroků, neměřený `null`. Závod z něj počítá, kdo má vést (kapitola 12, bod 16).
- `test(text)` rozdělí text na slova podle mezer, každé převede `modelKey` a hledá v ověřených; `rank(text)` vrátí pořadí prvního nalezeného, jinak nekonečno. Výsledek se v paměti přepočítá, jen když čas dosáhne nejbližší hranice (vstup nebo vypršení některého záznamu) nebo hodiny skočí zpět (`src/evidence.js:213` «if (!p || time < seen || time >= next) {»).
- `recordsFrom` a `summarize` v témže souboru volá jen nástroj pro zápis měření, ne běžící appka.

### Obor zadání (`src/modelSkills.js`, `src/guard/task-kind.cjs`)

- Načtení (`src/modelSkills.js:18` «function load(file = process.env.CZEK_SKILL_FILE»): pro každý obor `family[<klíč bez koncového -free a -NNNN>]` = nejvyšší skóre sourozenců; `best` = nejvyšší skóre, jen když je `>= 0.2`, jinak 0.
- `skill(messages)` (`src/modelSkills.js:37` «function skill(messages) {»): `null` při `CZEK_SKILL_ORDER=0` nebo bez pole. Posledních 30 zpráv `user` od nejnovější, první rozpoznaná `taskKind(text).skill`. Jinak název postupu ze systémových zpráv regulárem `^# czek-ai preset: ([^\r\n]{1,60})\r?$` (příznak `m`) nebo `This chat uses the "([^"]{1,60})" playbook`; jméno (nebo id) z `src/presets/presets.json` se převede tabulkou `web-design`, `ui-design` → `web`; `web-app`, `backend`, `bugfix`, `school`, `refactor` → `code`; `game-3d` → `game`; `architecture` → `reverse` (`src/modelSkills.js:14` «const PRESET_SKILL = {»).
- `value(id, obor)`: `null` bez `best`; skóre `models[modelKey]`, jinak `family[...]`; neměřený = 0,8 (přímo, nedělí se `best`), měřený = skóre/`best` (`src/modelSkills.js:59` «return v === undefined ? UNKNOWN : v / s.best;»).
- `band(id, obor)` = 0 při `null`, jinak `floor((1 − value) / 0.12 + 1e-9)`. `order(list, obor)` stabilně řadí podle `band`; bez oboru, při vypnutí nebo bez `best` vrací seznam beze změny (`src/modelSkills.js:72` «function order(list, sk, idOf = (x) => x.id) {»).
- Obor `code`: model ověřený na skutečných úlohách agenta (`PROVEN`) má hodnotu 1 (první skupina) a `proven` pravdu bez ohledu na skóre jednorázových testů `src/modelSkills.js:52` «const agentProven = (id, sk) =>». Vypínač `CZEK_AGENT_PROVEN=0`.
- `proven(id, obor?)`: `false` při vypnutí; pravda, když v daném (bez argumentu v kterémkoli) oboru s `best` má model skóre `>= 0.7 × best` (neměřený = 0).

`taskKind(text)` (`src/guard/task-kind.cjs:34` «function taskKind(text) {»): z textu vezme prvních 4000 znaků, odstraní diakritiku, malá písmena. Vrací `null` pro prázdný text, pro otázku (`^\s*(?:(?:please|prosim)[,\s]+)?(?:co|jak|proc|kdo|kdy|kde|kolik|ktery|ktera|ktere|vysvetli(?:te)?|what|how|why|who|when|where|which|is|are|does|explain|can you explain)\b`) a pro vnitřní výzvy guardu (regulár `internal`, `src/guard/task-kind.cjs:30` «const internal = /^(?:czek-ai:», zkouší se na prvních 200 znacích). Pravidlo s `early` platí jen do té pozice shody a má pak přednost (pozice −1); jinak vyhrává shoda nejblíž začátku. Vadné pravidlo se přeskočí s varováním. Pravidla (`src/guard/task-kinds.json`):

```json
    { "id": "bugfix", "preset": "bugfix", "skill": "code", "early": 60, "re": "\\boprav(?:it|te|me|is|ime|uje|a|u|y)?\\b|nefunguj|\\bnejde\\b|\\bpada\\b|\\bspadl|hazi chyb|\\bcrash|\\bfix\\b|\\bbroken\\b|not working|doesn'?t work|\\bnevidim\\b|nezobrazuj|skryj[ei]|zmiz[ei]|nereaguj|nenacit|zasekl|zamrz|rozbil|rozbit|doesn'?t (?:show|render|open|load)|won'?t (?:open|load|start|render)|is (?:blank|empty|missing|hidden|stuck)|not showing|disappear" },
    { "id": "reverse", "preset": "architecture", "skill": "reverse", "re": "reverse.?engineer|zpetn[ae] anal|dekompil|decompil|disassembl|deobfusk|deobfusc|\\bghidra\\b|crackme|binarni soubor|\\bbinary\\b" },
    { "id": "cad", "preset": null, "skill": "cad", "re": "\\bcad\\b|openscad|cadquery|\\bstl\\b|3d tisk|na 3d tiskarn|vytisknout na 3d|3d print|drzak|ozuben|\\bfusion 360\\b|\\bstep soubor" },
    { "id": "organic", "preset": null, "skill": "organic", "re": "organick[ye] (model|tvar)|\\bsculpt|postav[uia]ck?[ua]? ve? 3d|3d (postav|zvir|hlav|oblicej|strom|character|creature)" },
    { "id": "model3d", "preset": "game-3d", "skill": "model3d", "re": "3d model|3d scen|3d scene|\\bblender\\b|three\\.?js|\\bwebgl\\b|\\bmesh\\b|\\bglb\\b" },
    { "id": "game", "preset": "game-3d", "skill": "game", "re": "\\bhr[uay]\\b|\\bhricku\\b|\\bhre\\b|\\bgames?\\b|plosinovk|bludist|\\btetris\\b|\\bpexes|strileck|platformer|\\bmaze\\b" },
    { "id": "design", "preset": "ui-design", "skill": "web", "re": "na platn|\\bfigcraft(?:u|em)?\\b|\\bfigma\\b|wireframe|\\bmockup|navrh (obrazov|vzhled|ui\\b|rozhran)|design system" },
    { "id": "writing", "preset": null, "skill": "writing", "re": "\\bbasen|\\bbasn|poezi|povidk|\\besej|slohov|\\bpohadk|\\bpribeh|\\bscenar|napis (mi )?(text|dopis|e-?mail|clanek|projev)|\\bpoem|\\bessay|short story|write (me )?(a )?(letter|article|email)" },
    { "id": "image", "preset": null, "skill": "image", "re": "\\bnakresl|\\bnamaluj|ilustrac|\\blogo\\b|\\bplakat|\\bobrazek\\b|\\bdraw\\b|\\bpaint\\b|illustration|\\bposter\\b" },
    { "id": "school", "preset": "school", "skill": "code", "re": "do skoly|domaci ukol|skolni (projekt|ukol|prac)|\\breferat|seminark|seminarni|maturit|homework|school project" },
    { "id": "refactor", "preset": "refactor", "skill": "code", "re": "refaktor|refactor|\\buklid(it|)? (v )?kod|zrychli|zoptimaliz|\\boptimi[sz]e\\b|clean up" },
    { "id": "backend", "preset": "backend", "skill": "code", "re": "\\bbackend|\\brest api\\b|\\bapi\\b|\\bserver\\b|databaz|\\bsql\\b|\\bendpoint|\\bdatabase\\b" },
    { "id": "app", "preset": "web-app", "skill": "code", "re": "aplikac|\\bappk|\\bdashboard|kalkulack|\\btodo\\b|\\bformular|prihlasov|\\bweb app|\\bapp\\b|calculator" },
    { "id": "web", "preset": "web-design", "skill": "web", "re": "\\bweb(u|ovk[uay]|ovou stranku|ove stranky|ovy\\s+portal|ik)?\\b|\\bstrank(?:a|u|y|ach)\\b|\\bsite\\b|landing|portfolio|e-?shop|homepage|\\bwebsite\\b|web ?page|\\bredesign" }
```

## 3. Tierlisty: definice, aktivní sada, záložní řetěz

### Vestavěné tierlisty

`BUILTIN` (`src/tiers.js:8-15`), pořadí id, jméno a záložní tierlist:

| id | jméno | záložní (`fallback`) | kotva |
|---|---|---|---|
| max | Max | high | `src/tiers.js:9` «{ id: 'max', name: 'Max'» |
| high | Code | mid | `src/tiers.js:10` «{ id: 'high', name: 'Code'» |
| mid | Context | low | `src/tiers.js:11` «{ id: 'mid', name: 'Context'» |
| low | Fast | max | `src/tiers.js:12` «{ id: 'low', name: 'Fast'» |
| unlimited | Reserve | max | `src/tiers.js:13` «{ id: 'unlimited', name: 'Reserve'» |
| unfiltered | Unfiltered | (žádný) | `src/tiers.js:14` «{ id: 'unfiltered', name: 'Unfiltered'» |

`tierDefs(settings)` (`src/tiers.js:113` «function tierDefs(settings) {»): vestavěné definice s uživatelovými `models` (jen pole, jinak `null`), `fallback` (platí, je-li klíč `fallback` přítomen) a `context` (→ `contextOverride`), `desc` z i18n `tier.<id>`; pak vlastní (`custom: true` a id mimo vestavěná): jméno max 40 znaků, `models` pole nebo `[]`, `fallback` nebo `null`.

`activeTiers` (`src/tiers.js:128` «function activeTiers(settings) {»): množina id v pořadí vložení `max`, `high`, `low`, pak tierlisty s `active === true`, pak vlastní a pak ručně upravené (`models` nebo `contextOverride`), pak všechny. Vezme se prvních 5 (`src/tiers.js:134` «const active = new Set([...selected].slice(0, 5));») a vrátí se v pořadí `tierDefs`. Bez nastavení je tedy aktivních `max`, `high`, `mid`, `low`, `unlimited`; `unfiltered` aktivní není.

`sanitize` (ukládání z UI, `src/tiers.js:277` «function sanitize(input) {»): id musí odpovídat `^[a-z0-9-]{1,40}$`; `active` jen `true`; vlastní dostane `name` (oříznuté, max 40, výchozí `Vlastní`); `models` = unikátní řetězce kratší než 300 znaků, max 200; `fallback` řetězec různý od vlastního id, jinak `null`; `context` celé číslo 4000–2000000, jinak se neuloží.

### Ruční a automatický seznam

`tierKeys(def, models, registry)` (`src/tiers.js:205` «function tierKeys(def, models, registry) {»): je-li `def.models`, vrátí kopii. Jinak `autoKeys`. U `high` a `mid` se pak první klíč modelu `freellmapi` splňujícího `gatewayFits` (u `mid` i `knownContext >= 128000`) přesune na začátek, když už tam není a dosavadní první klíč není v oblíbených (`src/tiers.js:215` «if (i > 0 && !favorites.includes(keys[0]))»).

`autoKeys` (`src/tiers.js:165` «function autoKeys(def, models, registry) {»); všechny varianty řadí `registry.autoOrder` (oddíl 4):
- `unfiltered`: `autoOrder(models, true)`.
- `unlimited`: modely `isUnlimited` (`unlimited === true`, nebo `zai` s `flash` v id), `freellmapi` nebo `local`.
- `max` obsahuje nejdřív modely klasifikované jako `max`. Následují explicitní zálohy a další vhodné modely ověřené na dovednostech.
- `high` začíná silnými modely ověřenými v testech nebo zaměřenými na kód. Následuje zbytek `max` a `high`, potom další ověřené a starší specializované modely.
- `mid` používá pásma kontextu od 900 000, 200 000 a 128 000 tokenů. V pásmu rozhoduje třída modelu, pak `autoOrder`. Na konci jsou zbývající modely `mid`.
- `low` zahrnuje třídu `low` a varianty flash, lightning, A3B, instant, mini a lite.
- id mimo `max`, `high`, `mid`, `low` (a mimo výše uvedené): prázdný seznam.

### Výpočet pořadí tierlistu (`order`)

`order(id, models, settings, registry)` (`src/tiers.js:194-231`):

1. Projde řetěz `id → fallback → …` (`src/tiers.js:224` «function order(id, models, settings, registry) {») (cykly ošetřeny `seenTier`). Z každého tierlistu vezme `tierKeys` a přidá jen modely, které jsou v `models` s `usable`, a jen jednou (`seenModel`) (`src/tiers.js:200-208`).
2. Po řetězu se přidá tierlist `unlimited` (pokud není v řetězu a `id` není `unfiltered`), jako poslední záloha (`src/tiers.js:210-216`).
3. Ruční pořadí, seznam do 60 modelů a seznam se všemi poskytovateli zastoupenými v první šedesátce se vracejí beze změny.
4. Když má seznam přes 60 modelů a některý poskytovatel by se do první šedesátky nevešel, dostane každý poskytovatel v prvním průchodu nejvýš 8 míst (`CAP = 8`) v zachovaném pořadí tierů a jeho další modely přejdou za konec, takže jeden poskytovatel s desítkami modelů nevytlačí ostatní, ale záložní tiery nepředskočí silné modely hlavního tieru.

Tak zůstane cesta k jinému poskytovateli i při výpadku služby s mnoha modely.

### Kontext tierlistu

- `tierContext(keys, models)` (`src/tiers.js:76` «function tierContext(keys, models) {»): známé kontexty prvních 8 klíčů, vzestupně, dolní medián; bez známého 32 000; jinak oříznuto na 16 000 až 96 000.
- Ruční `contextOverride` platí v `overview` (UI a konfigurace OpenCode) i pro `context_length` combo v OmniRoute.
- `knownContext(m)` (`src/tiers.js:56` «function knownContext(m) {»): `m.context`, jinak první shoda `KNOWN_CTX` nad `"<id> <name>"` malými písmeny, jinak `null`:

```js
const KNOWN_CTX = [
  [/gemini-(1\.5|2|3|4|flash|pro|omni)/, 1048576],
  [/gpt-4\.1(?!-nano)|gpt-5/, 1000000],
  [/kimi[-_]?k[23]/, 262144],
  [/codestral|devstral/, 256000],
  [/glm[-_.]?(4\.6|4\.7|5)|claude|minimax[-_]?m[23]/, 200000],
  [/deepseek/, 128000],
  [/gpt-oss|openai-fast|llama-3\.[1-3]|llama-4|qwen-?[34]|qwen2\.5|mistral-(large|medium|small)|magistral|ministral|nemotron|gemma-?3(?!-1b|n)|gemma-?4|glm[-_.]?4\.5|command-a|phi-3|jamba|granite-?4/, 131072],
  [/phi-4/, 16384],
];
```

- Strop 200 000 (jen `uniteModels`) platí, když `"<slug> <id>"` odpovídá:

```js
const CLAUDE_55_PLUS_RE = /claude[-_](?:(?:opus|sonnet|haiku|fable|mythos)[-_])?(?:5[._-](?:[5-9]|\d{2,})|(?:[6-9]|\d{2,})(?:[._-]\d+)?)(?=$|[^0-9])/i;
```

### Volba tieru pro `auto` mimo combo (`routeAuto`)

Používá ji záložní proxy (`src/proxy.js:663` «tiers.routeAuto(messages, tools, estTok)»), závod a vlastní agent; combo `zdarma-auto` ji nepoužívá. Podle textu poslední zprávy `user` (`src/tiers.js:141` «function routeAuto(messages, tools, tokens) {»), v tomto pořadí: systémová zpráva s `# czek-ai preset: (Reverse engineering|Zpětná analýza)` → `mid`; `tokens >= 48000` nebo `reverse engineering|zpětn[áéou]+ analýz|datov[éý] tok|trace the (?:flow|call)|architecture of` → `mid`; `debug|bugfix|refactor|failing tests?|npm test|oprav (?:chybu|test)|implementuj` → `high`; bez nástrojů, `tokens < 4000` a začátek `přelož|translate|summarize|shrň|title for` + mezera → `low`; jinak `max`. Výrazy mají příznak `i`.

## 4. Pořadí modelů: váhy a řazení

### Skóre modelu (`scoreModel`)

`src/providers.js:1082` «function scoreModel(m) {» vychází z žebříčkového skóre `ARENA_ELO` (Arena.ai / LMArena Text + Code/WebDev, prosinec 2026; 1 bod = 1 Elo bod nad 1000) určeného výhradně z `m.id` malými písmeny.

| podmínka | přírůstek | kotva |
|---|---|---|
| základ `arenaElo(rawId) - 1000` | 140 až 550 (neznámý fallback podle velikosti až 340, jinak 240) | `src/providers.js:1085` «let s = arenaElo(rawId) - 1000;» |
| `tools === true` / `tools === false` | +3 / −120 | `src/providers.js:1086` «if (m.tools === true) s += 3;» |
| specializace na kód | +2 | `src/providers.js:1088` «if (/coder|devstral|kimi» |
| verze modelu | až +4 | `src/providers.js:1089` «s += versionBonus(rawId);» |
| `m.context` | +min(2, log2(context/32000 + 1)) | `src/providers.js:1090` «if (m.context) s += Math.min(2,» |
| `PROVEN.test(m.id)` | +15 | `src/providers.js:1091` «if (PROVEN.test(m.id)) s += 15;» |
| `m.local` | −20 | `src/providers.js:1093` «if (m.local) s -= 20;» |
| `m.eta != null` | +min(5, workers nebo 1) − min(25, eta/10) | `src/providers.js:1094` «if (m.eta != null)» |

Při méně než polovině úspěšných samostatných běhů z alespoň tří pokusů odečte `PROVEN.weak` 12 bodů. Výsledek bez měření zůstává odhadem. Do přehledu v Kontextu a do nabídky modelů se pořadí načítá z `tierSnapshot`. Vyhledávání zachová relevanci výsledků OpenCode.

### Řazení `registry.autoOrder(models, unfiltered)`

`src/agent.js:195` «autoOrder(models, unfiltered = false) {»:

1. `usable` = modely `usable` a `tools !== false`; pro `unfiltered` modely `usable` a `isUncensored` (nástroje nerozhodují).
2. `favs` = modely z `settings.favorites` v pořadí oblíbených.
3. Zbytek: `tail` = poskytovatelé `huggingface` a `groq` (`src/agent.js:7` «const TAIL_PROVIDERS = new Set(») podle `scoreModel`; `main` = ostatní.
4. Jednotné řazení `rankScore = scoreModel + prefBoost` (`preferFamilies` přidává zdravým modelům +18 / +16 / +1 Elo; slabým podle `PROVEN.weak` nic). Každá další kopie téhož sjednoceného modelu u jiného poskytovatele má rozestup −14 Elo, aby čelo nezaplnily kopie téhož modelu.
5. Uvnitř šestnáctibodových Elo pásem se nejdřív vystřídají různé modely napříč poskytovateli a potom jejich záložní kopie.
6. FreeLLMAPI má mezi srovnatelnými kandidáty přednost. Potřebuje podporu nástrojů a alespoň stejnou třídu. Před měřeného vítěze smí jen jiný ověřený model. Při závěrečné úpravě pořadí v Contextu se kontroluje i pásmo kontextu.
7. Výsledek `[...favs, ...ranked]`.

`familyRank(m)` = index první položky `settings.preferFamilies` obsažené v `"<id> <name>"`, po převodu obou na malá písmena a mezer/`_` na `-`; bez nastavení nebo shody −1 (`src/agent.js:183` «familyRank(m) {»). `isUncensored(m)` = shoda `"<id> <name> <desc>"` s:

```js
const UNCENSORED = /uncensor|abliterat|heretic|unfilter|unrestrict|unaligned|dolphin|venice|nsfw|lexi\b|hermes|stheno|rocinante|behemoth|cydonia|magnum|euryale|lunaris|mythomax|remm-|weaver|meromero|hauhau|thedrummer|pygmalion|airoboros|wizard-?vicuna|tiger-gemma|big-tiger|nous-capybara|wicked|eclipse|bluestar/i;
```

### Sjednocení modelů (`uniteModels`)

`canonicalModel(m)` (`src/tiers.js:371` «function canonicalModel(m) {»): `raw` = id, `base` = `raw` bez koncového `:free` a pak `-free`. První pravidlo `SPECIAL_MODELS`, kterému odpovídá `raw` nebo `base`, určí `[slug, název]`:

```js
const SPECIAL_MODELS = [
  [/^(openai-fast)$/, 'gpt-oss-20b', 'GPT-OSS 20B'],
  [/(kilo-auto\/free|openrouter\/free|orcarouter\/free|^auto:free$)/i, 'free-router', 'Free Models Router'],
  [/(^|\/)(beam-free|beam|beam-1\.0-501b-a23b)(:free)?$/i, 'beam-1-0', 'Beam 1.0 501B'],
  [/glyph-cluster/i, 'glyph-cluster', 'Glyph Cluster'],
  [/big-pickle/i, 'big-pickle', 'Big Pickle'],
  [/(flint-40b|flint-v1\.0)/i, 'flint-40b', 'Flint 40B'],
  [/nemotron-3\.5-lightning/i, 'nemotron-3-5-lightning', 'Nemotron 3.5 Lightning'],
  [/nemotron-3\.5-super-vl/i, 'nemotron-3-5-super-vl', 'Nemotron 3.5 Super VL 120B'],
  [/nemotron-3-ultra-550b/i, 'nemotron-3-ultra-550b', 'Nemotron 3 Ultra 550B'],
  [/nemotron-3-(?:super-)?120b/i, 'nemotron-3-super-120b', 'Nemotron 3 Super 120B'],
  [/nemotron-3-nano-omni-30b/i, 'nemotron-3-nano-omni-30b', 'Nemotron 3 Nano Omni 30B'],
  [/nemotron-(?:nano-3|3-nano)[:\-]30b/i, 'nemotron-3-nano-30b', 'Nemotron 3 Nano 30B'],
  [/kimi-k3(\.1-pro)?$/i, 'kimi-k3', 'Kimi K3 / K3.1 Pro'],
  [/kimi-k2\.7-code/i, 'kimi-k2-7-code', 'Kimi K2.7 Code'],
  [/kimi-k2\.6/i, 'kimi-k2-6', 'Kimi K2.6'],
  [/kimi-k2\.5/i, 'kimi-k2-5', 'Kimi K2.5'],
  [/kimi-k2-instruct/i, 'kimi-k2', 'Kimi K2 Instruct'],
  [/deepseek-v4\.1-flash/i, 'deepseek-v4-1-flash', 'DeepSeek V4.1 Flash'],
  [/deepseek-v4-flash(?!-vision)/i, 'deepseek-v4-flash', 'DeepSeek V4 Flash'],
  [/deepseek-v4-pro/i, 'deepseek-v4-pro', 'DeepSeek V4 Pro'],
  [/deepseek-v3\.2/i, 'deepseek-v3-2', 'DeepSeek V3.2'],
  [/deepseek-r1(?!-distill)/i, 'deepseek-r1', 'DeepSeek R1'],
  [/glm-5\.3-flash(?!(?:x|-think|-search))/i, 'glm-5-3-flash', 'GLM 5.3 Flash'],
  [/glm-5\.3(?:-(?:bf16|fp8))?$/i, 'glm-5-3', 'GLM 5.3'],
  [/glm-5\.2/i, 'glm-5-2', 'GLM 5.2'],
  [/glm-4\.7-flash/i, 'glm-4-7-flash', 'GLM 4.7 Flash'],
  [/glm-4\.6v-flash/i, 'glm-4-6v-flash', 'GLM 4.6V Flash'],
  [/glm-4\.5-flash/i, 'glm-4-5-flash', 'GLM 4.5 Flash'],
  [/minimax-m3\.1-flash/i, 'minimax-m3-1-flash', 'MiniMax M3.1 Flash'],
  [/minimax-m3(?:-free)?$/i, 'minimax-m3', 'MiniMax M3'],
  [/mimo-v2\.6-flash/i, 'mimo-v2-6-flash', 'MiMo V2.6 Flash'],
  [/gpt-oss[:\-]120b/i, 'gpt-oss-120b', 'GPT-OSS 120B'],
  [/gpt-oss[:\-]20b/i, 'gpt-oss-20b', 'GPT-OSS 20B'],
  [/llama-3[._]3-70b/i, 'llama-3-3-70b', 'Llama 3.3 70B'],
  [/llama-4-scout/i, 'llama-4-scout', 'Llama 4 Scout'],
  [/codestral(?:-(?:latest|22b|2508|2501))?/i, 'codestral', 'Codestral'],
  [/devstral(?:-medium)?/i, 'devstral-medium', 'Devstral Medium'],
  [/mistral-large-4/i, 'mistral-large-4', 'Mistral Large 4'],
  [/mistral-large(?:-(?:2|24\d\d|25\d\d|latest|instruct))*$/i, 'mistral-large', 'Mistral Large'],
  [/mistral-medium-3[.\-]5/i, 'mistral-medium-3-5', 'Mistral Medium 3.5'],
  [/mistral-small-3[.\-]2/i, 'mistral-small-3-2', 'Mistral Small 3.2'],
  [/qwen3\.8-2\.4t/i, 'qwen3-8-2-4t', 'Qwen 3.8 2.4T'],
  [/qwen3\.5-397b/i, 'qwen3-5-397b', 'Qwen 3.5 397B'],
  [/qwen3-coder-plus/i, 'qwen3-coder-plus', 'Qwen 3 Coder Plus'],
  [/qwen3\.8-27b/i, 'qwen3-8-27b', 'Qwen 3.8 27B'],
  [/qwen3\.7-flash/i, 'qwen3-7-flash', 'Qwen 3.7 Flash'],
  [/qwen3\.6-35b/i, 'qwen3-6-35b', 'Qwen 3.6 35B'],
  [/qwen3\.6-27b/i, 'qwen3-6-27b', 'Qwen 3.6 27B'],
  [/qwen3\.5-35b/i, 'qwen3-5-35b', 'Qwen 3.5 35B'],
  [/qwen3\.5-27b/i, 'qwen3-5-27b', 'Qwen 3.5 27B'],
  [/qwen3\.5-9b/i, 'qwen3-5-9b', 'Qwen 3.5 9B'],
  [/qwen3-30b-a3b/i, 'qwen3-30b', 'Qwen 3 30B'],
  [/gemma-4-31b-it/i, 'gemma-4-31b', 'Gemma 4 31B'],
  [/gemma-4-26b(?:-(?:a4b)?(?:-it)?)?(?::free)?$/i, 'gemma-4-26b', 'Gemma 4 26B'],
  [/(?:cohere[\-\/])?command-a(?:-(?:03-2025))?(?::free)?$/i, 'command-a', 'Cohere Command A'],
];
```

Jinak se vezme část `base` za posledním `/` a postupně se nahradí (`src/tiers.js:377` «let s = base.split('/').pop() || raw;»):

```js
  s = s.replace(/^(meta|nvidia)-/i, '')
    .replace(/[_:]+/g, '-')
    .replace(/-(instruct|it|fp8|fp8-fast|bf16|nvfp4|awq|v0\.\d+|v1\.\d+|latest|free|rl)\b/gi, '')
    .replace(/-a\d+b\b/gi, '')
    .replace(/-(?:202\d-?)?(?:0[1-9]|1[0-2])(?:[0-3]\d)?$/g, '');
  let slug = s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'model';
  if (RESERVED_SLUGS.has(slug)) slug = 'model-' + slug;
  const title = s.replace(/-/g, ' ')
    .replace(/\b([a-z])/g, (c) => c.toUpperCase())
    .replace(/\b(Glm|Gpt|Oss|Vl|Lfm|R1|V2|V3|V4|Ai|It|Moe|Qwq)\b/gi, (w) => w.toUpperCase())
    .replace(/\b(\d+)b\b/gi, '$1B');
```

`RESERVED_SLUGS` = id vestavěných tierlistů, `auto`, `auto-unfiltered`.

`uniteModels(models, settings, registry)` (`src/tiers.js:397` «function uniteModels(models, settings = {}, registry = null)»):
- Vynechá modely bez id a poskytovatele `horde`. Skupina podle slugu; zvlášť mapa `usable` a `locked` po poskytovatelích.
- U jednoho poskytovatele se varianta nahradí pozdější, když má `tools === true` a dosavadní ne, nebo má vyšší `scoreModel` (`src/tiers.js:415` «if (!prev || (m.tools === true && prev.tools !== true)»).
- `usable` se řadí sestupně podle `rankMember` = oblíbený +1000, `tools === true` +30, plus `scoreModel`; `locked` = poskytovatelé bez použitelné varianty, podle `scoreModel`.
- `strength` = `classify({id: id prvního člena, name: název}, "<slug> <id>")`; `rawContext` = největší `knownContext` ve skupině, jinak 32 000; `context` = `max(16000, min(strop, rawContext))`.
- `familyRank` = `registry.familyRank({id: slug, name: název})`; `score` = nejvyšší `scoreModel` (usable i locked) + 2 × počet usable.
- Řazení: s `usable` napřed, síla `max` < `high` < `mid` < `low`, `familyRank` (záporný = 999), `score` sestupně, počet usable sestupně, název (`localeCompare`).

## 5. Co se z tierlistů zapíše do OmniRoute

### Combo tierlistů (`zdarma-<tier>`)

Smyčka `for (const tid of defs)` v `syncInner` (`src/omniroute.js:769-802`), kde `defs` = aktivní tierlisty + `auto` (`src/omniroute.js:705`):

Před smyčkou: `GET /api/combos`; má-li sync nativní poskytovatele, `GET /v1/models` (timeout 3500 ms, chyba = `null`), z něj `nativeCatalogIndex` (záznamy s `owned_by === 'combo'` se vynechají) a `addMissingNative`. Pak se vymažou `combos`, `comboModels`, `comboMeta`.

1. `order` = `registry.autoOrder(models)` pro `auto`, jinak `tiers.order(tid, …)` (`src/omniroute.js:837` «const order = tid === 'auto' ? registry.autoOrder(models)»).
2. Vyřadí se: model, jehož provider není v `want`; `tools === false`; vlastní poskytovatel (`custom`), který není v ručním seznamu tierlistu nebo ho model v seznamu nemá (`src/omniroute.js:780`); `opencode` s id končícím `-free` nebo `big-pickle` (`src/omniroute.js:783`); nativní model, který katalog OmniRoute nezná. Když katalog pro daný prefix žádný záznam nemá, model projde (`src/omniroute.js:94` «return index.get(prefix)?.has(ref) ?? true;»).
3. Duplicity podle `ref` = `<prefix>/<id>` (`src/omniroute.js:786-787`).
4. `base = picked.slice(0, 60)` (`src/omniroute.js:790`). Prázdný `base` = combo se nezapíše.
5. Název `comboName(tid)` = `zdarma-` + id, kde znaky mimo `a-zA-Z0-9_-` nahradí `-` (`src/omniroute.js:305`).
6. `upsertCombo(name, base, meta)` s `strategy: 'priority'`, `description: 'zdarma-tier'`, `context_length` = `tierContext` (u `auto` 96 000), `config: {maxRetries: 0}`, `displayName` = `Tier · <jméno> (<n> modelů)` nebo `Auto (<n> modelů)` (`src/omniroute.js:792-801`).

### Sjednocené combo (`lkgp`)

Smyčka `for (const u of unitedList)` (`src/omniroute.js:822-855`):

- Přeskočí se, když `name` (slug) už je jako tierlist (`wanted.has(name)`, `src/omniroute.js:842`). Tierlisty mají přednost.
- Model bez `usable` poskytovatele se přeskočí. `picked` = členové `u.usable`, jejichž poskytovatel je v `want`, `tools !== false`, ne `opencode` `-free`/`big-pickle`, známí nativnímu katalogu, bez duplicit refů, bez stropu počtu; prázdný = přeskočit.
- U slugu `nemotron-3-ultra-550b` se `picked` stabilně přeřadí: `nvidia` a `openrouter` napřed (`src/omniroute.js:905` «const verified = (p) => p.provider === 'nvidia' || p.provide»).
- Do `combos` se zapíše `<slug>` i `united:<slug>`; `context_length` = `u.context`; `rawModelIds` = refy všech `usable` modelů známých OmniRoute.
- `strategy`: `lkgp`, výjimka `nemotron-3-ultra-550b` → `priority` (`src/omniroute.js:848`). `lkgp` = drží se poskytovatele, který naposledy fungoval, dokud nevyčerpá limit (podle komentáře v `src/omniroute.js:805-806`).
- `config: {maxRetries: 0, failoverBeforeRetry: true}` (`src/omniroute.js:852`), `description: 'zdarma-united'`, `displayName` = `<title> · <n>× (<jména poskytovatelů>)`, max 180 znaků.

Po sestavení se zavolá `loadSpeed()` (chyba jen do logu). Sjednocené combo, jehož všichni členové jsou mrtví (`deadX`), se vyřadí ze všech map, nezapíše se a existující se smaže v úklidu (`src/omniroute.js:931` «if (meta.description !== 'zdarma-united' || !base.length || »).

### Kdy se co zapisuje (`placeCombo`, `importCombos`, úklid)

- `placeCombo` (`src/omniroute.js:741-766`): `arranged = this.arrange(base)`, `list` = refy, `sig` = `comboSig` = JSON `{list, strategy, displayName, description, context_length, config}`. Když combo v OmniRoute existuje a `applied` má stejný `sig` nebo `diffInOmni` nenajde rozdíl, nic se nezapíše.
- `diffInOmni` (`src/omniroute.js:716-729`) hlásí první rozdíl: počet modelů, pořadí od N-tého, strategie, název, popis, kontext, `config.<klíč>`. Důvod jde do logu (`zapsaná combo (n), důvod: …`, `src/omniroute.js:883`).
- `importCombos` (`src/omniroute.js:1584-1598`): u dvou a více nových combo se jednou zavolá `POST /api/combos/import` s `{combos, mode: 'merge'}`. Combo, která import nevytvořil, se zapíšou jako `POST /api/combos` po jednom. Vypnutí: `ZDARMA_COMBO_IMPORT=0`.
- Zápisy běží přes `runPool(writes, SYNC_POOL)` s `SYNC_POOL = 6` (`src/omniroute.js:237`, `src/omniroute.js:876`).
- Úklid (`src/omniroute.js:886-888`): combo, jejichž jméno začíná `zdarma-` nebo mají `description` `zdarma-united`/`zdarma-tier`, a nejsou v `wanted`, se smažou `DELETE /api/combos/<id>` (pool 6).
- `diffInOmni` porovnává název až po seřazení jmen v závorce na konci (`src/omniroute.js:787` «const dn = (s) => String(s || '').replace(»). První chyba zápisu z `runPool` se vyhodí až po doběhnutí ostatních a přeskočí úklid i `lastSync`.
- Po importu nových tier combo se znovu načte `comboIdName` (id → název). Výsledek `lastSync` = `{at, providers, combos, united}`.
- Serializace: `sync()` řadí volání do `syncQueue` (`src/omniroute.js:566-572`), takže dva syncy neběží souběžně.

## 6. Nastavení OmniRoute, které czek-ai mění

Všechna volání jsou na `http://127.0.0.1:<port>` s hlavičkou `x-omniroute-cli-token` (`src/omniroute.js:524-530`). Přesměrování je zakázáno (`redirect: 'error'`), výchozí timeout 30 000 ms, stav mimo 2xx vyhodí chybu `OmniRoute <metoda> <cesta>: HTTP <stav> <text do 200 znaků>`. Před prvním startem s nástěnkou se spustí `omniroute setup --non-interactive` (timeout 25 s). Detaily procesu: `14-omniroute-jadro.md`.

| kdy | volání | co se mění | kotva |
|---|---|---|---|
| po startu | `PUT /api/settings` `{proxyEnabled: false}` | vypne cizí proxy | `src/omniroute.js:503` «PUT', '/api/settings', { proxyEnabled: false }» |
| po startu | `PATCH /api/resilience` `{waitForCooldown: {enabled: false}}` | odmítnutý dotaz (429) se vrátí hned, OmniRoute ho nedrží až 90 s | `src/omniroute.js:507` «'/api/resilience', { waitForCooldown: { enabled: false } }» |
| po startu (nástěnka) | `POST /api/settings/require-login` `{requireLogin: false}` | přihlášení na loopbacku se nevyžaduje | `src/omniroute.js:512` «require-login», { requireLogin: false }» |
| po startu (nástěnka) | `PATCH /api/settings` | `setupComplete: true`, `hideNoThinkVariants: true`, `blockedProviders`: `cloudflare-playground`, `duckduckgo-web`, `uncloseai`, `devin-cli-agentic`, `auggie`, `zcode`, `codex-app-server`, `aihorde`, `veoaifree-web` | `src/omniroute.js:515` «hideNoThinkVariants: true» |
| po startu | `POST /api/keys` nebo `GET /api/keys` | lokální klíč pro plugin OpenCode, uložen v `zdarma-opencode.key` | `src/omniroute.js:538` «zdarma-opencode.key» |
| spuštění procesu (`serve`, `setup`, výpočet tokenu) | env procesu OmniRoute | `STREAM_READINESS_TIMEOUT_MS=30000`, `STREAM_READINESS_MAX_TIMEOUT_MS=45000`, `STREAM_IDLE_TIMEOUT_MS=90000`, `FETCH_TIMEOUT_MS=45000`, `FETCH_HEADERS_TIMEOUT_MS=45000`, `FETCH_BODY_TIMEOUT_MS=300000`, `CALL_LOG_RETENTION_DAYS=7` | `src/omniroute.js:443` «STREAM_READINESS_TIMEOUT_MS: '30000'» |
| spuštění procesu | env procesu | `OMNIROUTE_AGENT_GOAL_POLICY_ENABLED=false` | `src/omniroute.js:455` «OMNIROUTE_AGENT_GOAL_POLICY_ENABLED» |
| sync | `POST/PUT/DELETE /api/provider-nodes` | uzly `z-<id>` | `src/omniroute.js:697` «await this.api('DELETE', `/api/provider-nodes/» |
| sync | `POST/PUT /api/providers` | připojení `zdarma` s klíčem | `src/omniroute.js:711` «conn = (await this.api('POST', '/api/providers'» |
| sync | `POST /api/provider-models` | modely a limity | `src/omniroute.js:1037` «await this.api('POST', '/api/provider-models', {» |
| sync | `POST /api/combos/import`, `POST/PUT/DELETE /api/combos` | combo | `src/omniroute.js:1705` «this.api('POST', '/api/combos/import'» |
| rebalance | `PUT /api/combos/<id>` | změněné pořadí | `src/omniroute.js:1387` «await this.api('PUT', `/api/combos/» |
| kontrola zdraví | `DELETE /api/resilience/model-cooldowns` | smazání pauzy starší než REPROBE_MS | `src/omniroute.js:1910` «await this.api('DELETE', '/api/resilience/model-cooldowns'» |
| kontrola klíčů | `POST /api/providers/<id>/test` | test připojení | `src/omniroute.js:1333` «+ '/test', {}).catch» |

## 7. Měření: rychlost, visení, limit, nespolehlivost

Zdroj: `speedStats` (`src/omniroute.js:1065-1171`). Vstupem je `GET /api/usage/call-logs?limit=N`, kde N = 2000 při prvním volání a 500 pak (`src/omniroute.js:1071`).

### Zpracování řádků

1. Testovací řádky (`isTestRow`, `src/omniroute.js:301`: cesta `/api/providers…` nebo model `connection…`/`model-sync`) se vyřadí.
2. Řádky se ukládají do `callHist` s klíčem `histKey` (id, jinak `timestamp|provider|model|status|duration`) a drží se `HANG_HISTORY_MS` = 24 h (`src/omniroute.js:215`, `src/omniroute.js:1082`).
3. Řádky bez `model` (celé combo) se pro měření přeskočí (`src/omniroute.js:1100`).
   Do `callHist` se ukládá jen `{id, timestamp, provider, model, status, duration, call, routeGone, partialBalance}` (`call` = `correlationId`), text chyby ne (jen příznak, že šlo o nedostatečný zůstatek pro jeden velký dotaz) (`src/omniroute.js:1171` «this.callHist.set(k, { id: k,»). Řádky z aktuální odpovědi starší 24 h jdou navíc jen do `deadFrom`.
   Před měřením se řádky složí podle dotazu (`src/omniroute.js:345` «function oneResult(rows) {»): OmniRoute zapíše každý vnitřní pokus i souhrn se stejným `correlationId`, takže jeden dotaz s 503 byly 3 řádky. Ze skupiny `call|model` zůstane úspěch, jinak poslední skutečný výsledek; „0“ a 499 do 30 s jen když nic jiného není. Změřeno 25. 12. 2026: gemini-3.5-flash-lite 5 ze 17 řádků (29 %, tedy nespolehlivý), ve skutečnosti 1 dotaz ze 13 (8 %). Řádky bez `correlationId` se počítají po jednom.
4. Poskytovatel se najde přes `providerOf` nebo `providerOfModel` (jméno modelu, když je jednoznačné). Nenalezený se počítá do `skipped` (`src/omniroute.js:1103-1105`).
   `providerOf(uzel)`: `nodeToProvider`, pak zpětně `NATIVE`, pak id, které je klíčem `NATIVE`, pak id poskytovatele z některého `baseList`. `providerOfModel(model)` (vypnutí `ZDARMA_MODEL_FALLBACK=0`): porovná id (i bez přípony `:[a-z0-9-]+` a jako koncovku za `/`) s modely všech `baseList`; jen jediný poskytovatel, jinak `null` (`src/omniroute.js:1298` «return hits.size === 1 ? [...hits][0] : null;»). `matchKey(prov/model)`: v `baseList` hledá stejného poskytovatele a id shodné nebo končící `/model` (bez velikosti písmen), pak totéž bez přípony `:…`; jinak klíč beze změny (`src/omniroute.js:1301` «matchKey(key) {»).
5. Stav 0 a doba pod 30 s se přeskočí (rozpracovaný záznam, `src/omniroute.js:1112`). Stav 499 pod 30 s se přeskočí (prohraný závod nebo zrušení klientem, `src/omniroute.js:1115`).
6. Okno `SPEED_WINDOW_MS` = 2 h (`src/omniroute.js:206`, `src/omniroute.js:1099`).
7. Okno nespolehlivosti `FLAKY_WINDOW_MS` = 30 min (`src/omniroute.js:244`). Stav 0 a 400/413/422 se do něj nepočítají (`src/omniroute.js:1118`). Selhání v něm je vše mimo 2xx, tedy i 429. Klíčuje se přes `matchKey`.
8. Úspěch (2xx) zapíše `okAt`, selhání (499, ≥500, 401–404; stav 0 ne) zapíše `failAt` (`src/omniroute.js:1127-1129`). Úspěšné doby jdou do `okMs`, 429 do `n429` a `last429`, stav 0/499/≥500/401–404 do `bad`. Medián je dolní (`sorted[floor((n−1)/2)]`). Klíče `slow` se v `loadSpeed` převedou `matchKey`.

### Výpočet sad

- Pomalý (`slow`): medián úspěšných dob > `SLOW_MS` = 40 000 ms při aspoň `SLOW_MIN_SAMPLES` = 3 úspěších (`src/omniroute.js:1147`), nebo aspoň 2 `bad` a `bad/n ≥ 0.5` (`src/omniroute.js:1148`).
- Vyčerpaný limit (`limited`): `n ≥ LIMITED_MIN` = 4 a `n429/n ≥ LIMITED_SHARE` = 0,75 (`src/omniroute.js:1149`). Model se z limitu nepočítá, když má úspěch novější než poslední 429 (`src/omniroute.js:1153`). Pamatuje se `limitedAt`.
- Nespolehlivý (`flaky`): v okně nespolehlivosti buď `onlyFails` (`fail ≥ 1` a `fail === n`), nebo `n ≥ FLAKY_MIN` = 6 a `fail/n ≥ FLAKY_SHARE` = 0,25 (`src/omniroute.js:1164-1165`). Nezahrnuje pomalé a limitované.

### Mrtví poskytovatelé a modely (`deadFrom`, `src/omniroute.js:1018-1057`)

- Řádky starší než `HANG_MEMO_MS` = 7 dní se ignorují (`src/omniroute.js:1027`).
- Nejdřív se ze zapamatovaných řad převezmou ty s `n >= 2` a stářím do 7 dní (`seen` = jejich `last`; starší řádky se znovu nepočítají). Řádky se zpracují vzestupně podle času.
- 2xx: smaže `deadModels` a `deadProviders` pro daný klíč a řadu visení (pokud úspěch není starší než zapamatovaná řada) (`src/omniroute.js:1032-1034`).
- 401, 402, 403 → `deadProviders` (celý účet), pokud je řádek „recent“ a nevznikl před `keyChangedAt` (`src/omniroute.js:1043`). „Recent“ je do `DEAD_WINDOW_MS` = 6 h, pro 402 do `CREDIT_WINDOW_MS` = 72 h (`src/omniroute.js:1037`). Čas posledního 402 si `creditMemo` pamatuje i na disku (`zdarma-sync.json`, `credit`) celých 72 h nebo do úspěchu či změny klíče, takže restart ani vypadnutí řádku z historie účet bez kreditu nevrátí.
- 403, jehož `error`/`error_summary` obsahuje `token quota is not enough` nebo `token remain quota`, se ignoruje (`src/omniroute.js:1126` «const partialBalance = st === 403»). U řádků z `callHist` rozhoduje uložený příznak `partialBalance`.
- 404, nebo 400 s `routeGone === true` → `deadModels` (`src/omniroute.js:1044-1046`). `routeGone` = 400 a text odpovídá `GONE_RE` (`src/omniroute.js:1079`).
- Visení: stavy `[0, 408, 499, 504, 524]` s dobou ≥ 30 000 ms zvyšují řadu `hangs` (`src/omniroute.js:1050-1052`).
- Po průchodu: řada `n ≥ 2` s `now - last ≤ hangDeadMs(n)` je mrtvý model (`src/omniroute.js:1055`).

Doba mrtvosti visení: `hangDeadMs(n) = min(HANG_MEMO_MS, HANG_WINDOW_MS × 6^(n−2))` (`src/omniroute.js:221`). Hodnoty: n=2 → 20 min, n=3 → 2 h, n=4 → 12 h, n=5 → 3 dny, n≥6 → 7 dní. Řada se ukládá do `zdarma-sync.json` (`hangs`, `src/omniroute.js:947`), jen řady s `n >= 2` a jen při změně. Platnost 402 (72 h) se uplatní jen na řádky, které jsou v `callHist` (24 h) nebo v právě vrácených posledních 500 (poprvé 2000) voláních.

### Vyřazení z combo (`arrange`, `src/omniroute.js:998-1011`)

- `dead(x)`: `deadProviders` má `provider`, nebo `deadModels` má `provider/id` (`src/omniroute.js:999`).
- `isSlow(x)`: `slow` obsahuje klíč, nebo `probeSlow` má `until > now` (`src/omniroute.js:1707-1710`).
- `limited(x)`: `limited` má klíč a není pomalý ani mrtvý (`src/omniroute.js:1001`).
- `flaky(x)`: `flaky` nebo `crowd` má klíč a není pomalý, mrtvý ani limitovaný (`src/omniroute.js:1003`).
- `ok(x)`: není pomalý, mrtvý, limitovaný ani nespolehlivý (`src/omniroute.js:1004`).
- Výsledek (`src/omniroute.js:1009-1010`): `[...ok, ...flaky, ...limited, ...slow-nemrtvé]`; když je prázdný, vrátí se jen mrtvé (aby tierlist nebyl prázdný).

### Pauzy OmniRoute (`syncCooldowns`, `src/omniroute.js:1765-1820`)

- Načte `GET /api/resilience/model-cooldowns` a položky s `remainingMs > 0` převede na klíč `prov/model` (`src/omniroute.js:1770-1776`). Hodnota v `paused`: `{ref, until, reason, since, failures, reprobeAt}`; `ref` = `<nativní id>/<model>` nebo `z-<prov>/<model>`; z duplicit vyhrává delší `until`.
- Pauza, kterou czek-ai vidí déle než `reprobeMs` = `REPROBE_MS` = 30 min (`src/omniroute.js:255`), se smaže `DELETE /api/resilience/model-cooldowns` a model se zkusí znovu (`src/omniroute.js:1782`, `src/omniroute.js:1789-1791`). Tělo `DELETE` je `{provider, model}` (id uzlu OmniRoute). Výjimka: poskytovatel `opencode`. `pausedSince` se maže u pauz, které zmizely.
- Pauza se loguje do logu, když trvá déle než `PAUSE_LOG_MS` = 10 min (`src/omniroute.js:256`, `src/omniroute.js:1780`).
- Vypršelé `probePaused` a `probeSlow` se smažou, `slowSeen` starší 24 h také. Pauza z kontroly se nepřidá, když je pauza OmniRoute stejně dlouhá nebo delší.
- Pauzy z kontroly zdraví (`probePaused`) se přidají do `paused` s důvodem `kontrola čela (<status>[, model zmizel z katalogu][, denní free kvóta][, upstream limit][, N. po sobě])` (`src/omniroute.js:1812`).
- Intervaly: `syncCooldowns` každých 20 s (`src/main.js:2186-2196`). Před ním `healExpired` (viz oddíl 9).

## 8. Kontrola zdraví na čele tierů (`probeHeads`)

Kdy se smí spustit, rozhoduje `src/idleChecks.js` (`createIdleChecks`, časy v `settings.checks`): po startu jen tomu, kdo modely zdarma použil za posledních 48 h, pravidelné kolo jen při práci a po pauze delší než 2 h s prvním krokem (`modelsUsed` v `onCall` závodu). Modely s denním přídělem do 100 dotazů nebo skoro vyčerpaným limitem se na pozadí nezkoušejí vůbec (`spare`, `omni.probeSpare`); ruční „Zkontrolovat modely“ (`force`) zkouší všechny. Důvod: 31. 12. 2026 pracoval uživatel jen s předplatným a appka za 12 hodin poslala 946 volání. Přehrání jeho dvou dnů: 2 217 záznamů volání na pozadí, podle nových pravidel asi 100.

Zdroj: `src/omniroute.js:1413-1575`. Spouští se po startu (za synchronizací) a pak každých 30 min (`src/main.js:700-712`). Bez `ready` nebo bez lokálního API klíče (`ensureKey`) nedělá nic. Benchmark po průvodci (`runBench`, `src/main.js:3364-3380`) ji volá s `k = BENCH_K` = 15 a `force: true`.

### Výběr modelů

Parametry (`src/omniroute.js:1413-1416`):
- `k` = `RACE_TOP + PROBE_RESERVE` = 6 + 4 = 10. `RACE_TOP` je na `src/omniroute.js:230`, `PROBE_RESERVE` na `src/omniroute.js:231`.
- `combos` = `['max', 'high', 'unlimited']` → `zdarma-max`, `zdarma-high`, `zdarma-unlimited`.
- `timeoutMs` = `ZDARMA_PROBE_TIMEOUT_MS` nebo 10 000 ms.
- `slowTimeoutMs` = `ZDARMA_PROBE_SLOW_TIMEOUT_MS` nebo 25 000 ms.
- `concurrency` = `ZDARMA_PROBE_POOL` nebo 12.

Kroky výběru:
1. Nejdřív modely v limitu, jejichž poslední 429 je starší než `LIMIT_REPROBE_MS` = 10 min (`src/omniroute.js:224`). Nejvýš `LIMIT_PROBE_MAX` = 6 na kolo (`src/omniroute.js:225`, `src/omniroute.js:1443`). Berou se z celých `baseList` tří combo, bez `opencode`, vlastních poskytovatelů, pauzovaných a plných sdílených limitů.
2. Pro každé combo se vezme `arrange(base)` bez opencode, bez vlastních poskytovatelů a bez pauzy, prvních `k` (`src/omniroute.js:1450`).
3. Sdílený limit na IP: poskytovatelé s `needsKey: false`, kteří nejsou lokální (`IP_SHARED`: `pollinations`, `ovh`, `llm7`, `kilo`, `horde`; bez ohledu na to, zda uživatel klíč zadal) dostanou nejvýš `PROBE_SHARED_MAX` = 2 dotazy na kolo (`src/omniroute.js:18`, `src/omniroute.js:1430`); hodnotu mění `ZDARMA_PROBE_SHARED_MAX`. Model nad stropem se jen přeskočí, náhrada za prvních `k` se nebere.
4. Gating: model se přeskočí, když `okAt` je novější než `PROBE_FRESH_MS` = 2 h, `failAt ≤ okAt` a `skipStreak ≤ PROBE_SKIP_MAX` = 3 (`src/omniroute.js:1459`). Počítadlo `skipStreak` se zvyšuje a při dotazu nuluje (`src/omniroute.js:1458-1460`). `okAt`/`failAt` se berou jako maximum pro klíč i jeho `matchKey`. Vynuceno (`force`) gating neplatí. Když nezbude žádný dotaz, jen se zapíše hláška do logu. Dotazy běží souběžně po 12; model, který už je v seznamu pod stejným `ref`, se podruhé nepřidá.

### Dotaz (`probeOnce`, `probeModel`)

Proud, který skončí bez obsahu, je neúspěch (vrací se stav 502, `src/omniroute.js:1768` «prázdná odpověď (stream skončil bez obsahu)»); výjimkou je `finish_reason: length`, kdy strop kontroly spotřebovalo skryté uvažování a model žije.

`probeOnce` (`src/omniroute.js:1606-1650`) pošle `POST <url>/v1/chat/completions` s hlavičkou `authorization: Bearer <lokální klíč>` a tělem:

`{"model": "<ref>", "messages": [{"role": "user", "content": "Reply with OK."}], "max_tokens": 16, "stream": true}`

- Výchozí `content` je `Reply with OK.`, výchozí `max_tokens` je `PROBE_MAX_TOKENS` = 16 (`src/omniroute.js:264`, `src/omniroute.js:1606`).
- Stream: jako úspěch (status 200) se počítá první delta s `tool_calls` nebo neprázdným `content`, `reasoning_content` nebo `reasoning`. Pak se spojení zruší (`src/omniroute.js:1643-1645`). Delta se čte z `choices[0].delta`, `choices[0].message`, `delta` nebo celého objektu. Skončí-li proud bez obsahu, vrací se stav odpovědi (200) s `firstToken: false` a kontrola to počítá jako úspěch (`src/omniroute.js:1739` «return { status, ms: Date.now() - t, body: null, firstToken:»). Odpověď 200 bez `event-stream` je také úspěch. U stavu jiného než 200 se uloží prvních 300 znaků těla. Chyba v SSE dá status `error.code` nebo 502 (`src/omniroute.js:1640`).
- Vypnutí streamu: `ZDARMA_PROBE_STREAM=0`.
- Výjimka nebo timeout dá status 0 (`src/omniroute.js:1649`).
- `probeModel` (`src/omniroute.js:1659-1664`): když první dotaz vrátí 400 a tělo neodpovídá regulárnímu výrazu `not available in the active live catalog|model[_ ]not[_ ]found|does not exist|no such model` (`src/omniroute.js:1661`), pošle druhý dotaz s `max_tokens: 64` a `content: 'OK'` (`src/omniroute.js:1662`).

### Výsledek a pauzy

- 200: `okAt`, `skipStreak` = 0, smaže `overloadMemo` a `limited` (i `limitedAt`) (`src/omniroute.js:1480`). Jinak `failAt`.
- Offline pojistka: aspoň 4 dotazy, všechny selhaly a aspoň 80 % stavem 0 → žádné pauzy ani druhé kolo, návrat `{checked, ok: 0, bad, spanMs, local: 0, offline: true}` (`src/omniroute.js:1488-1491`). Vypnutí: `ZDARMA_PROBE_OFFLINE_GUARD=0`.
- `ZDARMA_PROBE_PAUSE=0` vypne všechny pauzy tohoto kola (druhé kolo běží dál).
- Stav 0 u modelu, který je v `slow` nebo má `slowSeen` mladší 24 h: místo pauzy se `probeSlow` prodlouží na teď + 2 h (`src/omniroute.js:1620` «process.env.ZDARMA_PROBE_SLOW_RENEW !== '0'»). Vypnutí: `ZDARMA_PROBE_SLOW_RENEW=0`.

Délka pauzy (první platná řádka):

| stav | pauza | kotva |
|---|---|---|
| 404 nebo 400 a tělo odpovídá `GONE_RE` | 12 h (`PROBE_GONE_MS`) | `src/omniroute.js:1629` «const gone = status === 404 \|\| (status === 400 && GONE_RE.test» |
| 0 | 60 s (`TIMEOUT_PAUSE_MS`) | `src/omniroute.js:1636` «let pauseMs = gone ? PROBE_GONE_MS» |
| 429, 529 | 20 min | `src/omniroute.js:309` «const PROBE_PAUSE_MS = {» |
| 401, 402 | 30 min (`REPROBE_MS`) | `src/omniroute.js:309` «const PROBE_PAUSE_MS = {» |
| 502, 503, 504 | 5 min | `src/omniroute.js:309` «const PROBE_PAUSE_MS = {» |
| cokoli jiného | 5 min | `src/omniroute.js:1636` «?? 5 * 60 * 1000);» |

Hodnota 5 min pro stav 0 v `PROBE_PAUSE_MS` se použije jen ve druhém kole.

- `GONE_RE`: `not available in the active live catalog|model[_ ]not[_ ]found|no such model|unknown model|model\b.{0,80}\b(does not exist|not found|has been (deprecated|decommissioned|removed|retired))` (příznak `i`, `src/race.js:67` «const GONE_RE =»).
- Eskalace 429/529 (ne u `gone`, ne u denní kvóty): řada pokračuje, když od poslední uplynulo nejvýš 24 h a mezitím nebyl úspěch (`okAt`); 1. = 20 min, 2. = 2 h, 3. a další = 12 h; do `overloadMemo` se uloží `{n, last}` (`src/omniroute.js:1642` «nOver = alive ? m.n + 1 : 1;»). Vypnutí: `ZDARMA_PROBE_429_ESCALATE=0`.
- Příznak `upstream`: 429/529, ne denní kvóta a tělo odpovídá `rate.?limited upstream|upstream_provider`.
- Existující pauza, která končí stejně nebo později, se nemění (`src/omniroute.js:1536`). Záznam: `{until, status, ref, since, gone?, over?, upstream?}`.
- Denní kvóta: když některý dotaz dostal 429 s `free-models-per-day`, všechny modely `openrouter` s koncovkou `:free` ze všech `baseList` dostanou pauzu do nejbližší 00:00 UTC `{…, status: 429, freeQuota: true}` (`src/omniroute.js:1660` «process.env.ZDARMA_PROBE_FREE_PAUSE !== '0'»). Vypnutí: `ZDARMA_PROBE_FREE_PAUSE=0`.
- Uložení do `zdarma-sync.json`, když vznikla pauza, obnovení odsunu nebo denní kvóta. Soubor: `{keyHashes, hangs, overload (jen n >= 2), probePaused (platné), probeSlow (platné), slowSeen}` (`src/omniroute.js:938-948`). Čte se jednou za běh (`loadHashes`, `src/omniroute.js:919-936`); obnovené odsuny dostanou `restored: true`.
- Funkce vrací `{probed, spanMs, results, probePaused, renewed, skipped, timedOut}`.

### Druhé kolo (`slowPass`, `src/omniroute.js:1672-1704`)

Běží na pozadí (`src/omniroute.js:1566-1568`). Zkouší jen modely, které v prvním kole vypršely (status 0). Čas posledního pokusu (`slowChecked`) je jen v paměti; dotaz je `probeModel` se souběžností 12. Každý model nejvýš jednou za `SLOW_CHECK_MS` = 2 h (`src/omniroute.js:287`, `src/omniroute.js:1678`). Dotaz má timeout 25 s:
- odpověď 200: smaže `probePaused`, kopii v `paused` s důvodem začínajícím `kontrola čela` i `pausedSince`, odsun `probeSlow` na `PROBE_SLOW_MS` = 2 h, `okAt`, `slowSeen` (`src/omniroute.js:1686-1693`)
- jiná odpověď: pauza podle `PROBE_PAUSE_MS` (`src/omniroute.js:1696`)

### Ovlivnění řazení a závodu

`arrange` pauzované modely nevyřazuje; vynechává je jen výběr ke kontrole a `raceCandidates` (`isPaused`: `paused` nebo `probePaused` s `until > now`, `src/omniroute.js:1833` «isPaused(x, now = Date.now()) {»). `comboPaused(name)` = všechny modely combo jsou v pauze.

`raceCandidates(comboName, n, racers = n, inputTokens = 0, skill = null)` (`src/omniroute.js:1428` «raceCandidates(comboName, n, racers = n,»):

1. `baseList` podle názvu nebo id combo (`comboIdName`); bez něj nebo `n < 2` → `[]`.
2. `arranged` = `arrange(base)` bez pauzovaných, bez id končících `/toolcall` nebo `/toolcall:free`, a bez modelů se známým `context < inputTokens + 1024`; pak `modelSkills.order(…, skill)`.
3. `bad` = v `flaky`, `crowd`, `limited` nebo `isSlow`. Rodina = poslední část id bez koncového `:[a-z-]+`. Vždy nejvýš jeden model na poskytovatele, jen Gemini Flash-Lite se počítají každý zvlášť: Google má limity na model, takže druhý Flash-Lite je nejlepší náhradník, když první vyčerpá tokeny za minutu `src/omniroute.js:1449` «const lane = (x) =>».
4. První výběr: z prvních 6 jen spolehlivé, nejvýš `min(n, racers)`; průchody: nová rodina, pak libovolná (`src/omniroute.js:1465` «pick(arranged.slice(0, RACE_TOP), Math.min(n, racers), true)»).
5. Druhý výběr: z celého seznamu do `n`; průchody: spolehlivý+nová rodina, spolehlivý, nespolehlivý+nová rodina, ostatní.
6. Spolehliví z prvních 6 se přesunou dopředu; `out.racers` = jejich počet, jinak `min(racers, počet)`.
7. Náhradníci navíc: z `arranged` bez již vybraných a bez `zai`, do `n`, nejvýš 2 další na poskytovatele. S `ZDARMA_RACE_DEEPRES=0`: do `min(n, 3)`, jen spolehlivé, 1 další na poskytovatele.
8. Méně než 2 → `[]`.

## 9. Oživení připojení po přihlášení (`healExpired`, `src/omniroute.js:1731-1758`)

Problém, který to řeší: jeden model, který chce přihlášení, označí OmniRoute celé připojení bez klíče jako `expired`. Postup:

1. `GET /api/providers?limit=500`; vyberou se připojení se `testStatus === 'expired'` a `lastError` odpovídající `/sign in to use this model|log ?in to use this model/i` (regulár `SIGN_IN_RE`, `src/omniroute.js:294` «const SIGN_IN_RE»).
2. Každé připojení se zpracuje nejvýš jednou za `HEAL_EVERY_MS` = 60 s (`src/omniroute.js:259`).
3. Z `GET /api/usage/call-logs?limit=300` se najdou řádky 401 s tímto připojením a textem přihlášení. Ty modely se dají do `probePaused` na `SIGN_IN_PAUSE_MS` = 7 dní (`src/omniroute.js:258`, `src/omniroute.js:1746`).
4. `POST /api/providers/<id>/test` připojení znovu otestuje.

Přeskočí se modely, které už mají platnou `probePaused`. Úspěch testu (`valid !== false`) se počítá do `healed`; chyba testu jde do logu. Volá se z intervalu každých 20 s (`src/main.js:2186-2189`).

### Kontrola klíčů (`keyHealth`)

`src/omniroute.js:1328` «async keyHealth({ test = false } = {}) {»: připojení z `GET /api/providers?limit=500` mimo `authType === 'oauth'`, jejichž poskytovatel je v `nodeToProvider`. S `test` se každé postupně otestuje `POST /api/providers/<id>/test` a seznam se načte znovu. Využití za 24 h z `call-logs?limit=1000`. Špatný klíč: stav odpovídá `unauthor|invalid|expired|forbidden|error|fail` nebo poslední chyba `\b(401|403)\b|invalid api key|unauthorized` (bez ohledu na velikost). Vrací `{provider, name, ok, status, error, lastTested, limitedUntil, calls24h, ok24h, limited24h}`. Výsledek jde do logu, do UI (`keys:health`) a monitoru.

## 10. Veřejný tierlist (`src/publicTier.js`)

Odesílá souhrn volání (jen id modelu, počty a medián doby) na `<url>/api/report` a stahuje souhrn z `<url>/api/tierlist`. Výchozí adresa je `https://czek-ai-tierlist.vercel.app` (`src/publicTier.js:17`). Přepsání: `ZDARMA_SHARE_URL`.

### Vypínače

- `sharing()` (`src/publicTier.js:103-107`): vypnuto `ZDARMA_NO_SHARE`; vypnuto v testech (`ZDARMA_HIDDEN` bez `ZDARMA_SHARE_URL`); jinak `settings.shareStats !== false`.
- `pulling()` (`src/publicTier.js:110`): vypnuto `ZDARMA_NO_PUBLIC_TIER` a v testech bez `ZDARMA_SHARE_URL`.

### Sběr (`ingest`, `src/publicTier.js:119-133`)

- Přeskočí se řádky bez `timestamp`, s modelem `model-sync`, s `requestedModel` obsahujícím `connection-test` nebo `model-sync` (`src/publicTier.js:122`), a řádky s `path`, které neodpovídá `chat/completions|/messages|/responses` (`src/publicTier.js:123`).
- Výsledek `outcome` (`src/publicTier.js:55-66`): 0 se nepočítá; 2xx = `ok`; 499 pod 30 s nepočítáno; 401 a 403 nepočítáno (chyba klíče uživatele); 429 = `rate_limited`; (pořadí podmínek: 0, 2xx, 499, 401/403, 429, 402, timeout, fail); 402 = `no_credit`; 408, 504, 499 nebo text „timeout“ = `timeout`; jinak `fail`.
- Identifikátor řádku `id`, jinak `timestamp|provider|model|status`; už odeslané a čekající se přeskočí; klíč delší než 120 znaků se zahodí (`src/publicTier.js:133` «if (!key || key.length > 120) continue;»).
- Klíč modelu `keyOf` (`src/publicTier.js:39-52`): podle `requestedModel` přes `baseLists`, jinak `poskytovatel/model` přes `matchKey`.
- `requestedModel` se přes `baseList` hledá jen u jmen, která nezačínají `zdarma-` ani `auto/`. Ve frontě `pending` nejvýš 5000 položek (`src/publicTier.js:132`).

### Odeslání (`flush`, `src/publicTier.js:136-157`)

- Nic neposílá při vypnutém sdílení nebo prázdné frontě. Hlavička `user-agent: czek-ai/<verze>`. Po úspěchu se z fronty odeberou řádky odeslaných modelů; modely nad prvních 150 počkají na další odeslání, po chybě zůstane všechno.
- Pošle `POST <url>/api/report` s tělem `{"install": <id>, "version": <verze>, "rows": [...]}`, nejvýš 150 modelů, timeout 10 s (`src/publicTier.js:139`, `src/publicTier.js:142-145`).
- Řádek modelu: `model`, `ok`, `fail`, `rate_limited`, `no_credit`, `timeout` (`fail` zahrnuje i poslední tři, ty jsou jeho podmnožiny), `p50_ms` (`src/publicTier.js:69-83`).
- `install` je náhodných 16 bajtů jako hex, uložených v nastavení (`src/publicTier.js:112-116`).
- Odeslaná id se přesunou do `sent` (když jich je přes 6000, zůstane posledních 5000, `src/publicTier.js:147-148`).

### Stažení a odsunutí (`pull`, `src/publicTier.js:162-189`)

- `GET <url>/api/tierlist`, timeout 10 s. Při chybě se použije `public-tier.json` v `dataDir`, pokud je mladší 24 h (`src/publicTier.js:174-177`).
- Pravidlo `demoted` (`src/publicTier.js:21-36`): model je odsunut, když má `installs ≥ 5`, `calls ≥ 30`, úspěšnost `ok / (ok + fail) < 0,25` a `last_ok` není mladší 6 h; `calls = ok + fail` (`src/publicTier.js:33`).
- Výsledek se zapíše do `omni.crowd` (matchKey) (`src/publicTier.js:186`). Odsunutí `crowd` se v `arrange` chová jako nespolehlivý model a v závodě jako nespolehlivý (`src/omniroute.js:1003`, `src/omniroute.js:1341`).
- Nahoru model veřejný tierlist nikdy nepřesune (komentář `src/publicTier.js:11`).

### Interval (`startPublicTier`, `src/main.js:131-142`)

- Každých 10 min (`ZDARMA_PUBLIC_TIER_MS`, výchozí `10 * 60000`) se načtou nové řádky `GET /api/usage/call-logs?limit=300` do `ingest` (`src/main.js:136`, `src/main.js:139`).
- Každé druhé kolo (20 min) `flush` a `pull` (`src/main.js:137`).
- Po startu se provede `pull` (`src/main.js:141`). `startPublicTier` se volá po otevření okna OpenCode. Nová instance OmniRoute (restart po pádu) si poslední stažené odsunutí vezme hned při synchronizaci (`publicTier.latest()`).
- Časovač má `unref`; `install`, vypínač v menu a `settings.shareStats` viz výše.

## 11. Ostatní periodické úlohy kolem tierů (`src/main.js`)

| úloha | interval / kdy | co dělá | kotva |
|---|---|---|---|
| sync combo | po startu; 1,5 s po každém uložení nastavení (`saveSettings`) a po změně modelů brány | `omniSync` → `registry.list()` → `omni.sync` | `src/main.js:960` «omniTimer = setTimeout(() => omniSync()» |
| kontrola brány (freellmapi) | 60 s; jen když OmniRoute běží, registr má cache, nestahuje, brána je zapnutá a má klíč | když se změní seznam (`id`, `tools`, `context`), `invalidate` a sync | `src/main.js:955` «}, 60000).unref();» |
| přepočet pořadí (rebalance) | 2 min | `omni.rebalance()` | `src/main.js:815` «setInterval(() => runRebalance()» |
| kontrola zdraví | 30 min | `probeHeads` → `syncCooldowns` → `runRebalance` | `src/main.js:813` «}, 30 * 60 * 1000);» |
| pauzy OmniRoute | 20 s | `healExpired`, `syncCooldowns` | `src/main.js:2603` «}, 20000).unref?.();» |
| klíče (zdraví) | 2 min po startu, pak 30 min | `omni.keyHealth({test: true})` | `src/main.js:3719` «setTimeout(() => runKeyHealth(idleChecks().keys()), 2 * 60e3);» |
| veřejný tierlist | 10 min | ingest, flush a pull každé druhé kolo | `src/main.js:167` «publicTierTimer = setInterval» |
| benchmark po průvodci | na žádost | `probeHeads({k: BENCH_K, force: true})` | `src/main.js:3893` «const BENCH_K = Number(process.env.ZDARMA_BENCH_K) || 15;» |
| záznam volání | 10 s, jen se zapnutým úplným logem | `call-logs?limit=200` do monitoru a úplného logu | `src/main.js:2134` «omniCallTimer = setInterval(async () => {» |
| snímek monitoru | na žádost, data starší 8 s | `call-logs?limit=300`; zůstatky vlastních API nejvýš 1× za 60 s | `src/main.js:2562` «Date.now() - omniRowsAt > 8000» |
| rychlý přepočet po pomalé odpovědi | 5 s po požadavku přes záložní proxy delším než 40 s | `runRebalance` | `src/main.js:1147` «if (e.ms > 40000 && omni?.ready» |
| rychlý přepočet po selhání | 1,5 s po novém chybovém řádku, nejvýš 1× za 15 s | `runRebalance` | `src/main.js:3445` «scheduleSlowRebalance(1500);» |

Restart OmniRoute: po pádu se spustí znovu za 3 s, nejvýš 5× za 10 min (`OMNI_RESTARTS = 5`, `src/main.js:777`; `src/main.js:779-796`). Chyba startu: nový pokus za 15 s, nejvýš 3× (`src/main.js:716-725`).

`stopOmni` ruší všechny časovače tierů. `rebalance()` pošle `PUT` jen u combo, které v OmniRoute existuje a jehož otisk se změnil; bez `applied` se otisk porovnává jako seznam refů spojený novým řádkem (`src/omniroute.js:1380` «const sig = this.applied.get(name)?.startsWith('{')»).

Rebalance: `runRebalance` nepouští dva najednou (`rebalancing`, `src/main.js:811-819`).

## 12. Sledování a stav pro uživatele

- `modelStatus.js` (`src/modelStatus.js`): ze záznamu volání podle relace (`x-czek-session`) vybere, který model odpověděl, a uchová posledních 100 relací. Vynechá se úspěch bez modelu a shrnutí na lokálním modelu (`src/modelStatus.js:20`). Záložní přechod na `zdarma-max` po vyčerpání kvóty má značku `quotaFallbackToMax` (`src/modelStatus.js:22-23`).
- `usage.js` (`src/usage.js`): denní počty požadavků a tokenů podle poskytovatele a modelu, ukládá se do `usage.json` s prodlevou 2 s (`src/usage.js:77`). Součty za projekt v `usage-projects.json`. Mimo tierlisty.
- `billing.js` (`src/billing.js`): zůstatek placených API vlastních poskytovatelů (`/v1/dashboard/billing/subscription`, `/v1/dashboard/billing/usage`, `/api/user/self`). Nezávisí na tierech. Klíč se nikdy nevrací ani nelogguje.

## 13. Synchronizace přes GitHub (`src/sync.js`)

Nesouvisí s tierlisty. Přenáší chaty, zařízení a `keys.json` do soukromého repozitáře `czek-ai-sync` (`src/sync.js:12`).

- Externí příkazy: timeout 120 s, bez interaktivních dotazů; git s přihlášením přes `gh auth git-credential`, `core.autocrlf=false`; klon má `user.name` `czek-ai`, `user.email` `czek-ai@localhost` (`src/sync.js:71` «await git(dir, 'config', 'user.email'»).
- `github.ensurePrivate` (`src/sync.js:33-38`): repozitář se založí (`gh repo create --private`) nebo najde; když není soukromý, sync se odmítne.
- `syncOnce` (`src/sync.js:69-83`): klon, `pull` s `reset --hard origin/main` (`src/sync.js:58-62`), `exchange`, `git add -A`, commit `sync: <jméno> (<id>)`, `push HEAD:main`. Při selhání pushe až 3 pokusy (`src/sync.js:79-80`).
- `exchange` (`src/sync.js:85-142`): každý chat je `chats/<id>.json` s `{device, updated, data}`; id musí odpovídat `^[A-Za-z0-9_-]{4,80}$` a shodovat se s `data.info.id`. Cizí chat se zapíše, když místní chybí nebo je starší; u importu z jiného zařízení se do `originsFile` uloží `{device, directory, at}`. `devices/<id>.json` (`…, lastSync`) se přepíše, když chybí, změnilo se jméno nebo se něco nahrálo. `pull` dělá `reset --hard` jen když `origin/main` existuje. Vyhrává novější (`src/sync.js:103`, `src/sync.js:113`). Chat nad `MAX_CHAT` = 95 MB se nenahraje (`src/sync.js:13`, `src/sync.js:117`).
- Klíče (`keys.json`): slučuje se tak, že se lokální a vzdálené poskytovatele (i `customProviders`) spojí a vzdálené se nemažou (`src/sync.js:183`); napřed se vzdálené sloučí do místních (`keys.merge`). Je-li synchronizace klíčů vypnutá, `keys.json` se z repozitáře smaže (`src/sync.js:194` «} else if (fs.existsSync(keysFile)) { fs.rmSync(keysFile);»). Výsledek `{pulled, pushed, keys, failed}`.

## Konstanty

| jméno | hodnota | jednotka | význam | kotva |
|---|---|---|---|---|
| PREFIX | z- | text | prefix uzlů OmniRoute pro poskytovatele Zdarmy | `src/omniroute.js:20` «const PREFIX = 'z-';» |
| COMBO | zdarma- | text | prefix názvů combo | `src/omniroute.js:21` «const COMBO = 'zdarma-';» |
| SKIP | horde, omniroute | seznam | poskytovatelé, kteří se do OmniRoute nezapisují | `src/omniroute.js:22` «const SKIP = new Set» |
| PROBE_SHARED_MAX | 2 | dotazů na kolo | strop dotazů na poskytovatele bez klíče | `src/omniroute.js:18` «const PROBE_SHARED_MAX» |
| SPEED_WINDOW_MS | 7 200 000 | ms (2 h) | okno měření rychlosti | `src/omniroute.js:241` «const SPEED_WINDOW_MS = 2 * 3600 * 1000;» |
| DEAD_WINDOW_MS | 21 600 000 | ms (6 h) | doba platnosti mrtvého poskytovatele/modelu (401, 403, 404) | `src/omniroute.js:244` «const DEAD_WINDOW_MS = 6 * 3600 * 1000;» |
| CREDIT_WINDOW_MS | 259 200 000 | ms (72 h) | doba platnosti 402 (kredit) | `src/omniroute.js:247` «const CREDIT_WINDOW_MS = 72 * 3600 * 1000;» |
| SLOW_MS | 40 000 | ms | medián úspěšných dob nad touto hodnotou = pomalý | `src/omniroute.js:248` «const SLOW_MS = 40000;» |
| HANG_WINDOW_MS | 1 200 000 | ms (20 min) | základ doby mrtvosti visení | `src/omniroute.js:249` «const HANG_WINDOW_MS = 20 * 60 * 1000;» |
| HANG_HISTORY_MS | 86 400 000 | ms (24 h) | jak dlouho se drží historie volání v paměti | `src/omniroute.js:252` «const HANG_HISTORY_MS = 24 * 3600 * 1000;» |
| HANG_MEMO_MS | 604 800 000 | ms (7 dní) | jak dlouho se řada visení pamatuje na disku | `src/omniroute.js:257` «const HANG_MEMO_MS = 7 * 24 * 3600 * 1000;» |
| LIMITED_MIN | 4 | pokusů | minimum pokusů pro „vyčerpaný limit“ | `src/omniroute.js:259` «const LIMITED_MIN = 4;» |
| LIMITED_SHARE | 0,75 | podíl | podíl odpovědí 429 pro „vyčerpaný limit“ | `src/omniroute.js:260` «const LIMITED_SHARE = 0.75;» |
| LIMIT_REPROBE_MS | 600 000 | ms (10 min) | po této době se model v limitu zkusí znovu | `src/omniroute.js:261` «const LIMIT_REPROBE_MS» |
| LIMIT_PROBE_MAX | 6 | modelů na kolo | strop kontrol modelů v limitu | `src/omniroute.js:262` «const LIMIT_PROBE_MAX» |
| SLOW_MIN_SAMPLES | 3 | úspěchů | minimum úspěchů pro medián | `src/omniroute.js:265` «const SLOW_MIN_SAMPLES = 3;» |
| RACE_TOP | 6 | modelů | závodníci jen z prvních N v combo | `src/omniroute.js:267` «const RACE_TOP = 6;» |
| PROBE_RESERVE | 4 | modelů | náhradníci závodu, kteří se kontrolují také | `src/omniroute.js:268` «const PROBE_RESERVE = 4;» |
| SYNC_POOL | 6 | souběžných zápisů | strop souběžných zápisů combo | `src/omniroute.js:274` «const SYNC_POOL = Math.max(1,» |
| FLAKY_WINDOW_MS | 1 800 000 | ms (30 min) | okno měření nespolehlivosti | `src/omniroute.js:281` «const FLAKY_WINDOW_MS = 30 * 60 * 1000;» |
| FLAKY_MIN | 6 | pokusů | minimum pokusů pro nespolehlivý | `src/omniroute.js:282` «const FLAKY_MIN = 6;» |
| FLAKY_SHARE | 0,25 | podíl | podíl selhání pro nespolehlivý | `src/omniroute.js:283` «const FLAKY_SHARE = 0.25;» |
| REPROBE_MS | 1 800 000 | ms (30 min) | pauza OmniRoute, po které se czek-ai smaže | `src/omniroute.js:292` «const REPROBE_MS = 30 * 60 * 1000;» |
| PAUSE_LOG_MS | 600 000 | ms (10 min) | pauzy delší než toto se logují | `src/omniroute.js:293` «const PAUSE_LOG_MS» |
| SIGN_IN_PAUSE_MS | 604 800 000 | ms (7 dní) | pauza modelu, který chce přihlášení | `src/omniroute.js:295` «const SIGN_IN_PAUSE_MS» |
| HEAL_EVERY_MS | 60 000 | ms | nejčastější test jednoho připojení | `src/omniroute.js:296` «const HEAL_EVERY_MS = 60000;» |
| PROBE_MAX_TOKENS | 16 | tokenů | strop výstupu kontroly | `src/omniroute.js:301` «const PROBE_MAX_TOKENS» |
| PROBE_GONE_MS | 43 200 000 | ms (12 h) | pauza modelu, který zmizel z katalogu | `src/omniroute.js:302` «const PROBE_GONE_MS» |
| PROBE_PAUSE_MS | viz oddíl 8 | ms | pauza podle stavu odpovědi | `src/omniroute.js:309` «const PROBE_PAUSE_MS = { 0: 5 * 60 * 1000» |
| PROBE_429_STREAK2_MS | 7 200 000 | ms (2 h) | pauza po 2. 429/529 po sobě | `src/omniroute.js:317` «const PROBE_429_STREAK2_MS» |
| PROBE_429_MAX_MS | 43 200 000 | ms (12 h) | pauza po 3. a dalším 429/529 | `src/omniroute.js:318` «const PROBE_429_MAX_MS» |
| OVERLOAD_MEMO_MS | 86 400 000 | ms (24 h) | jak dlouho se pamatuje řada 429/529 | `src/omniroute.js:319` «const OVERLOAD_MEMO_MS» |
| TIMEOUT_PAUSE_MS | 60 000 | ms | pauza po timeoutu v kontrole | `src/omniroute.js:322` «const TIMEOUT_PAUSE_MS» |
| PROBE_SLOW_MS | 7 200 000 | ms (2 h) | odsun pomalého modelu na konec combo | `src/omniroute.js:323` «const PROBE_SLOW_MS» |
| SLOW_CHECK_MS | 7 200 000 | ms (2 h) | nejčastější druhé kolo pro jeden model | `src/omniroute.js:324` «const SLOW_CHECK_MS» |
| SLOW_SUSPECT_MS | 86 400 000 | ms (24 h) | jak dlouho platí doklad pomalosti | `src/omniroute.js:325` «const SLOW_SUSPECT_MS» |
| PROBE_FRESH_MS | 7 200 000 | ms (2 h) | doba, po kterou čerstvý úspěch vynechá kontrolu | `src/omniroute.js:331` «const PROBE_FRESH_MS» |
| PROBE_SKIP_MAX | 3 | kol | po kolik kol se kontrola smí vynechat | `src/omniroute.js:332` «const PROBE_SKIP_MAX» |
| CALL_LOG_RETENTION_DAYS | 7 | dní | uchování záznamů volání v OmniRoute | `src/omniroute.js:454` «CALL_LOG_RETENTION_DAYS: '7'» |
| STREAM_READINESS_TIMEOUT_MS | 30 000 | ms | čekání na první odpověď proudu | `src/omniroute.js:443` «STREAM_READINESS_TIMEOUT_MS: '30000'» |
| STREAM_IDLE_TIMEOUT_MS | 90 000 | ms | ticho uprostřed odpovědi | `src/omniroute.js:445` «STREAM_IDLE_TIMEOUT_MS: '90000'» |
| FETCH_TIMEOUT_MS | 45 000 | ms | čekání na hlavičky odpovědi poskytovatele | `src/omniroute.js:449` «FETCH_TIMEOUT_MS: '45000'» |
| FETCH_BODY_TIMEOUT_MS | 300 000 | ms | čekání na tělo odpovědi | `src/omniroute.js:451` «FETCH_BODY_TIMEOUT_MS: '300000'» |
| AUTO_CTX_MAX | 96 000 | tokenů | strop automatického kontextu tierlistu | `src/tiers.js:73` «const AUTO_CTX_MAX = 96000;» |
| CLAUDE_55_CTX_MAX | 200 000 | tokenů | strop kontextu Claude 5.5+ | `src/tiers.js:74` «const CLAUDE_55_CTX_MAX = 200000;» |
| tierContext výchozí | 32 000 | tokenů | když není znám kontext žádného modelu | `src/tiers.js:79` «if (!ctxs.length) return 32000;» |
| tierContext dolní mez | 16 000 | tokenů | nejmenší kontext tierlistu | `src/tiers.js:80` «return Math.max(16000, Math.min(AUTO_CTX_MAX» |
| výstupní strop bez maxLen | 8 192 | tokenů | strop výstupu modelu zapsaného do OmniRoute (když není maxLen) | `src/omniroute.js:1034` «Math.min(8192, Math.max(1024, Math.floor(ctx / 4)))» |
| maxLen Gemini | 65 536 | tokenů | výstup nativního Gemini | `src/omniroute.js:90` «provider === 'gemini' ? 65536 : 16384» |
| maxLen ostatní | 16 384 | tokenů | výstup ostatních nativních modelů | `src/omniroute.js:90` «provider === 'gemini' ? 65536 : 16384» |
| strop combo tierlistu | 60 | modelů | strop combo tierlistu | `src/omniroute.js:855` «const base = picked.slice(0, 60);» |
| strop poskytovatele při přeplnění | 8 | modelů | nejvýš tolik modelů jednoho poskytovatele v prvním průchodu při >60 modelech | `src/tiers.js:254` «const CAP = 8;» |
| aktivních tierlistů | 5 | tierlistů | strop aktivních tierlistů | `src/tiers.js:134` «const active = new Set([...selected].slice(0, 5));» |
| BAND | 0,12 | podíl | šířka skupiny v oboru (rovnocenné modely) | `src/modelSkills.js:11` «const BAND = 0.12;» |
| MIN_BEST | 0,2 | podíl | nejlepší v oboru musí aspoň tolik, jinak se obor nepoužije | `src/modelSkills.js:12` «const MIN_BEST = 0.2;» |
| UNKNOWN | 0,8 | podíl | skóre neměřeného modelu v oboru | `src/modelSkills.js:13` «const UNKNOWN = 0.8;» |
| PROVEN (oboru) | 0,7 | podíl | model je v oboru prokázaně silný od 70 % nejlepšího | `src/modelSkills.js:61` «const PROVEN = 0.7;» |
| MAX_AGE_DAYS | 45 | dní | stáří měření, po kterém vyprší | `src/evidence.js:5` «const MAX_AGE_DAYS = 45;» |
| MIN_RATE | 0,5 | podíl | minimální úspěšnost pro ověřený model | `src/evidence.js:8` «const MIN_RATE = 0.5;» |
| QUALITY.minRuns | 3 | běhů | minimum běhů pro ověření | `src/evidence.js:9` «const QUALITY = { minRuns: 3, minFixtures: 2, solo: true };» |
| QUALITY.minFixtures | 2 | úloh | minimum různých úloh pro ověření | `src/evidence.js:9` «const QUALITY = { minRuns: 3, minFixtures: 2» |
| BROAD | 3 | úloh | strop šířky úloh při řazení | `src/evidence.js:10` «const BROAD = 3;» |
| SLOW_S | 600 | s | úspěch pomalejší než toto se počítá jako neúspěch | `src/evidence.js:14` «const SLOW_S = 600;» |
| publicTier DEFAULT_URL | https://czek-ai-tierlist.vercel.app | adresa | výchozí server veřejného tierlistu | `src/publicTier.js:17` «const DEFAULT_URL» |
| demoted minInstalls | 5 | instalací | minimum instalací pro odsun | `src/publicTier.js:26` «const minInstalls = o.minInstalls ?? 5;» |
| demoted minCalls | 30 | volání | minimum volání pro odsun | `src/publicTier.js:27` «const minCalls = o.minCalls ?? 30;» |
| demoted maxSuccess | 0,25 | podíl | úspěšnost pod touto hodnotou = odsun | `src/publicTier.js:28` «const maxSuccess = o.maxSuccess ?? 0.25;» |
| demoted okWithinMs | 21 600 000 | ms (6 h) | poslední úspěch novější než toto = bez odsunu | `src/publicTier.js:29` «const okWithinMs = o.okWithinMs ?? 6 * 3600000;» |
| public tier pending | 5 000 | řádků | strop fronty řádků k odeslání | `src/publicTier.js:136` «if (this.pending.size > 5000)» |
| public tier report | 150 | modelů | strop modelů v jednom odeslání | `src/publicTier.js:142` «slice(0, 150)» |
| public tier cache | 24 | h | jak dlouho se použije cache souhrnu | `src/publicTier.js:182` «Date.now() - c.at < 24 * 3600000» |
| interval veřejného tierlistu | 600 000 | ms (10 min) | ingest a každé druhé kolo odeslání | `src/main.js:167` «process.env.ZDARMA_PUBLIC_TIER_MS» |
| interval rebalance | 120 000 | ms (2 min) | přepočet pořadí combo | `src/main.js:815` «setInterval(() => runRebalance(), 2 * 60 * 1000)» |
| interval kontroly zdraví | 1 800 000 | ms (30 min) | kontrola čela tierů | `src/main.js:813` «}, 30 * 60 * 1000);» |
| interval pauz OmniRoute | 20 000 | ms | čtení pauz | `src/main.js:2603` «}, 20000).unref?.();» |
| OMNI_RESTARTS | 5 | pádů za 10 min | strop automatických restartů OmniRoute | `src/main.js:878` «const OMNI_RESTARTS = 5;» |
| BENCH_K | 15 | modelů | modelů na tier při benchmarku | `src/main.js:3893` «const BENCH_K = Number(process.env.ZDARMA_BENCH_K) || 15;» |
| sync MAX_CHAT | 95 MB | bajtů | strop jednoho chatu v synchronizaci | `src/sync.js:13` «const MAX_CHAT = 95 * 1024 * 1024;» |
| usage uložení | 2 000 | ms | prodleva zápisu usage.json | `src/usage.js:84` «this.saveTimer = setTimeout(() => this.flush(), 2000);» |
| billing QUOTA_UNIT | 500 000 | jednotek = 1 USD | přepočet kvóty NewAPI | `src/billing.js:5` «const QUOTA_UNIT = 500000;» |
| modelStatus | 100 | relací | strop paměti posledních odpovědí | `src/modelStatus.js:9` «if (completed.size > 100)» |
| FREE_QUOTA_RE | /free-models-per-day/i | regulár | denní free kvóta účtu (ne přetížení modelu) | `src/race.js:78` «const FREE_QUOTA_RE = /free-models-per-day/i;» |
| GONE_RE | viz zdroj | regulár | model už není v katalogu poskytovatele | `src/race.js:67` «const GONE_RE = /not available in the active live catalog» |
| UPSTREAM_LIMIT_RE | /rate.?limited upstream\|upstream_provider/i | regulár | limit sdíleného poolu poskytovatele (jen příznak) | `src/omniroute.js:308` «const UPSTREAM_LIMIT_RE» |
| SIGN_IN_RE | /sign in to use this model\|log ?in to use this model/i | regulár | model vyžaduje přihlášení | `src/omniroute.js:294` «const SIGN_IN_RE» |
| probe 400 retry regulár | viz oddíl 8 | regulár | „model není v katalogu“ (bez druhého pokusu) | `src/omniroute.js:1930` «not available in the active live catalog» |

| SKILL_LAST_USERS | 30 | zpráv | kolik zpráv uživatele se prohledá na obor | `src/modelSkills.js:39` «.slice(-30);» |
| Wilson z | 1,96 | — | dolní mez spolehlivosti ověření | `src/evidence.js:132` «const z = 1.96,» |
| registr cache | 10 | min | platnost seznamu modelů | `src/agent.js:71` «this.cacheAt < 10 * 60 * 1000» |
| sonda Anthropic | 3 000 | ms | timeout | `src/omniroute.js:221` «setTimeout(() => ctrl.abort(), 3000);» |
| živý katalog | 3 500, napoprvé 15 000 | ms | timeout `GET /v1/models`; když nepřijde, platí katalog z minula (i přes restart, `omni-catalog.json`) | `src/omniroute.js:763` «undefined, known.size ? 3500 : 15000)» |
| zůstatky | 4 000 | ms | timeout dotazu na zůstatek | `src/billing.js:25` «timeoutMs = 4000)» |
| MAX_RESERVES | gemini/gemini-3.1-flash-lite | — | rezerva tieru Max | `src/tiers.js:18` «const MAX_RESERVES» |
| TAIL_PROVIDERS | huggingface, groq | — | vždy na konci `autoOrder` | `src/agent.js:7` «const TAIL_PROVIDERS» |

## Vypínače (proměnné prostředí)

| proměnná | výchozí | efekt | kotva |
|---|---|---|---|
| ZDARMA_AUTO_ANTHROPIC | zapnuto | `0` = nezkoušet nativní Anthropic endpoint | `src/omniroute.js:215` «if (process.env.ZDARMA_AUTO_ANTHROPIC === '0'» |
| ZDARMA_SYNC_OFFLINE_GUARD | zapnuto | `0` = zapsat i při náhlém poklesu poskytovatelů | `src/omniroute.js:684` «process.env.ZDARMA_SYNC_OFFLINE_GUARD !== '0'» |
| ZDARMA_SYNC_POOL | 6 | souběžnost zápisů combo | `src/omniroute.js:274` «Number(process.env.ZDARMA_SYNC_POOL)» |
| ZDARMA_COMBO_IMPORT | zapnuto | `0` = combo jen po jednom | `src/omniroute.js:1702` «process.env.ZDARMA_COMBO_IMPORT === '0'» |
| CZEK_NATIVE_MODELS | zapnuto | `0` = nedoplňovat modely nativních poskytovatelů | `src/omniroute.js:1065` «process.env.CZEK_NATIVE_MODELS === '0'» |
| ZDARMA_PROBE_OFFLINE_GUARD | zapnuto | `0` = pauzovat i při výpadku sítě | `src/omniroute.js:1603` «process.env.ZDARMA_PROBE_OFFLINE_GUARD !== '0'» |
| ZDARMA_PROBE_PAUSE | zapnuto | `0` = kontrola bez lokálních pauz | `src/omniroute.js:1613` «if (process.env.ZDARMA_PROBE_PAUSE !== '0') {» |
| ZDARMA_PROBE_SLOW_RENEW | zapnuto | `0` = timeout znovu pauzovat i u pomalého | `src/omniroute.js:1620` «process.env.ZDARMA_PROBE_SLOW_RENEW !== '0'» |
| ZDARMA_PROBE_429_ESCALATE | zapnuto | `0` = bez eskalace řady 429/529 | `src/omniroute.js:1638` «process.env.ZDARMA_PROBE_429_ESCALATE !== '0'» |
| ZDARMA_PROBE_FREE_PAUSE | zapnuto | `0` = bez pauzy denní free kvóty OpenRouter | `src/omniroute.js:1660` «process.env.ZDARMA_PROBE_FREE_PAUSE !== '0'» |
| ZDARMA_PROBE_STREAM | zapnuto | `0` = kontrola na celou odpověď | `src/omniroute.js:1723` «String(process.env.ZDARMA_PROBE_STREAM ?? '1') !== '0'» |
| ZDARMA_PROBE_FRESH_MS | 7 200 000 | doba čerstvého dokladu (gating) | `src/omniroute.js:331` «Number(process.env.ZDARMA_PROBE_FRESH_MS» |
| ZDARMA_PROBE_SKIP_MAX | 3 | kol vynechání za sebou | `src/omniroute.js:332` «const PROBE_SKIP_MAX = Number(» |
| ZDARMA_PROBE_TIMEOUT_MS | 10 000 | timeout kontroly | `src/omniroute.js:1527` «process.env.ZDARMA_PROBE_TIMEOUT_MS» |
| ZDARMA_PROBE_SLOW_TIMEOUT_MS | 25 000 | timeout druhého kola | `src/omniroute.js:1528` «process.env.ZDARMA_PROBE_SLOW_TIMEOUT_MS» |
| ZDARMA_PROBE_POOL | 12 | souběžnost kontroly | `src/omniroute.js:1529` «concurrency = Number(process.env.ZDARMA_PROBE_POOL» |
| ZDARMA_PROBE_MAX_TOKENS | 16 | výstup kontroly | `src/omniroute.js:301` «const PROBE_MAX_TOKENS» |
| ZDARMA_PROBE_GONE_MS | 43 200 000 | pauza zmizelého modelu | `src/omniroute.js:302` «Number(process.env.ZDARMA_PROBE_GONE_MS» |
| ZDARMA_LIMIT_REPROBE_MS | 600 000 | doba kontroly modelu v limitu | `src/omniroute.js:261` «Number(process.env.ZDARMA_LIMIT_REPROBE_MS» |
| ZDARMA_LIMIT_PROBE_MAX | 6 | modelů v limitu na kolo | `src/omniroute.js:262` «Number(process.env.ZDARMA_LIMIT_PROBE_MAX ?? 6)» |
| ZDARMA_MODEL_FALLBACK | zapnuto | `0` = nehádat poskytovatele podle jména modelu | `src/omniroute.js:1287` «process.env.ZDARMA_MODEL_FALLBACK === '0'» |
| ZDARMA_OMNI_WAIT | vypnuto | `1` = OmniRoute odmítnutý dotaz sám drží a zkouší znovu (výchozí chování OmniRoute) | `src/omniroute.js:507` «process.env.ZDARMA_OMNI_WAIT !== '1'» |
| ZDARMA_RACE_DEEPRES | zapnuto | `0` = staré výběr závodníků | `src/omniroute.js:1487` «process.env.ZDARMA_RACE_DEEPRES !== '0'» |
| ZDARMA_BENCH_K | 15 | modelů na tier v benchmarku | `src/main.js:3893` «process.env.ZDARMA_BENCH_K» |
| ZDARMA_PUBLIC_TIER_MS | 600 000 | interval veřejného tierlistu | `src/main.js:167` «process.env.ZDARMA_PUBLIC_TIER_MS» |
| ZDARMA_NO_SHARE | vypnuto | `1` = neodesílat souhrn | `src/publicTier.js:108` «if (process.env.ZDARMA_NO_SHARE) return false;» |
| ZDARMA_NO_PUBLIC_TIER | vypnuto | `1` = nestahovat veřejný souhrn | `src/publicTier.js:114` «!process.env.ZDARMA_NO_PUBLIC_TIER» |
| ZDARMA_SHARE_URL | DEFAULT_URL | přepíše adresu veřejného tierlistu | `src/publicTier.js:104` «process.env.ZDARMA_SHARE_URL» |
| CZEK_SKILL_ORDER | zapnuto | `0` = pořadí podle oboru vypnuto | `src/modelSkills.js:29` «process.env.CZEK_SKILL_ORDER !== '0'» |
| CZEK_SKILL_FILE | src/skill-scores.json | jiný soubor měření oborů | `src/modelSkills.js:18` «process.env.CZEK_SKILL_FILE» |
| CZEK_EVIDENCE_FILE | src/model-evidence.json | jiný soubor měření (testy) | `src/evidence.js:238` «process.env.CZEK_EVIDENCE_FILE» |
| ZDARMA_PROBE_SHARED_MAX | 2 | dotazů na poskytovatele bez klíče za kolo | `src/omniroute.js:18` «const PROBE_SHARED_MAX» |
| ZDARMA_PROBE_TIMEOUT_PAUSE_MS | 60 000 | pauza po timeoutu | `src/omniroute.js:322` «const TIMEOUT_PAUSE_MS» |
| ZDARMA_PROBE_SLOW_MS | 7 200 000 | délka odsunu pomalého | `src/omniroute.js:323` «const PROBE_SLOW_MS» |
| ZDARMA_PROBE_SLOW_EVERY_MS | 7 200 000 | rozestup druhého kola | `src/omniroute.js:324` «const SLOW_CHECK_MS» |
| ZDARMA_PROBE_SLOW_SUSPECT_MS | 86 400 000 | platnost dokladu pomalosti | `src/omniroute.js:325` «const SLOW_SUSPECT_MS» |
| ZDARMA_PROBE_429_STREAK2_MS | 7 200 000 | pauza po 2. 429/529 | `src/omniroute.js:317` «const PROBE_429_STREAK2_MS» |
| ZDARMA_PROBE_429_MAX_MS | 43 200 000 | pauza po 3. 429/529 | `src/omniroute.js:318` «const PROBE_429_MAX_MS» |
| ZDARMA_LIST_WAIT_MS | 2 500 | čekání registru na pomalého poskytovatele | `src/agent.js:28` «process.env.ZDARMA_LIST_WAIT_MS» |
| ZDARMA_HIDDEN | vypnuto | bez `ZDARMA_SHARE_URL` vypne odesílání i stahování veřejného tierlistu | `src/publicTier.js:109` «if (process.env.ZDARMA_HIDDEN && !process.env.ZDARMA_SHARE_U» |

## Neznámé a nejisté

- Chování OmniRoute samotného (strategie `lkgp` a `priority`, vlastní pauzy, obsah call-logs, validace schématu) v této kapitole ověřeno z jeho zdrojů není; popsána jsou jen volání czek-ai a předpoklady z komentářů.
- Skutečný obsah polí `error`/`error_summary` v `GET /api/usage/call-logs` závisí na OmniRoute.
