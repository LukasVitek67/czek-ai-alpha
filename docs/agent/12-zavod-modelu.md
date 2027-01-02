# 12 Závod modelů: proxy mezi OpenCode a OmniRoute

Kapitola popisuje závodní proxy `src/race.js` (1461 řádků, v tomto repozitáři) a moduly `src/reasoning.js`, `src/vision.js` a `src/callLog.js`. Proxy běží na `127.0.0.1` na portu `CZEK_RACE_PORT` (výchozí 20139). OpenCode posílá dotazy `chat/completions` na tuto adresu místo přímo na OmniRoute. U kroku s nástroji nebo u sjednoceného modelu pošle proxy tentýž dotaz několika modelům (souběžně nebo s odstupem), první, který skutečně odpoví, vyhraje a ostatní se zruší. Ostatní dotazy jdou přímo na OmniRoute (`forward`). Selhání modelů se zapisují do paměti s pauzami, zálohou je druhá vlna závodu a nakonec celé combo na OmniRoute.

Závod se spustí jen u požadavků s `stream: true` a s počtem závodníků `n >= 2`, a to když má požadavek nástroje, nebo jde o sjednocený model (combo s popisem `zdarma-united`), nebo je zapnutá aspoň jedna služba Web AI. Textové kroky bez nástrojů na běžném tieru bez Web AI závodem neprojdou.

Vstup: HTTP požadavek od pluginu OmniRoute v OpenCode (tělo `chat/completions`, případně pomocné cesty `/czek/...`). Výstup: SSE proud jednoho vítěze (hlavička `x-czek-race-winner`), nebo přeposlaná odpověď OmniRoute, nebo chybová odpověď s českou hláškou. Vedlejší výstupy: stav paměti selhání (`race-memo.json`), časy do první odpovědi (`race-ttft.json`), záznam volání přes `onCall` (`src/callLog.js`).

Sousední kapitoly: `01-start.md` (start appky a spuštění proxy), `02-konfigurace.md` (zápis konfigurace OpenCode), `06-guard-rizeni.md` (hlídač smyček nad OpenCode), `07-guard-vstup.md` (`lessons.js`), `13-tierlisty-a-sync.md` (combo, `raceCandidates`, skóre oborů), `15-poskytovatele-a-zaloha.md` (záložní proxy, `localSummary.js`), `16-zaznamy-a-monitor.md` (záznamy a monitor).

## 1. Start a naslouchání

- `startRace()` (`src/main.js:578`) skončí hned, když už má `raceUrl`. Jinak vytvoří proxy přes `raceProxy ||= createRaceProxy({...})` (`src/main.js:652` «raceProxy ||= createRaceProxy({») a zavolá `raceProxy.listen(RACE_PORT)` (`src/main.js:627`). Po naslouchání nastaví proměnné pro proces OpenCode: `CZEK_ROUTE_URL` (`…/czek/free-route/`), `CZEK_VISION_URL`, `CZEK_BRAINSTORM_URL`, `CZEK_REA_URL`, `CZEK_BROWSER_URL` (jen když není funkce vypnutá) a `CZEK_WEBAIL_URL` (jen při `settings.webai.enabled`). Když `listen` selže, `raceUrl` je `null`.
- Port: `const RACE_PORT = Number(process.env.CZEK_RACE_PORT) || 20139;` (`src/main.js:399`). Proměnná slouží jen testům.
- `listen(port = 0)` (`src/race.js:1448`) naslouchá na `127.0.0.1`. Pokud je port obsazený (`EADDRINUSE`), zkusí náhodný volný port (`src/race.js:1451`). Výsledná adresa je `http://127.0.0.1:<port>`.
- `close()` (`src/race.js:1457`) před zavřením zapíše rozepsanou paměť TTFT.
- Proxy se vytváří jen jednou. Funkce `n`, `qualityFirst`, `webai`, `keyedCount`, `target`, `warm`, `keysSig` se volají při požadavcích, takže změna nastavení platí bez restartu. Objekty `brainstorm`, `rea` a `browser` se vyhodnotí jen při vytvoření (`src/main.js:683` «brainstorm: settings.brainstorm === false ? null»).

## 2. Rozcestí požadavků (handler serveru)

Handler `http.createServer` je v `src/race.js:1179`. Pořadí kontrol je pevné; první shoda odpoví:

1. `GET /czek/free-route/(auto|max|high|mid|low)` (`src/race.js:1181`) vrátí `204`, pokud `gatewayReady(tier)` je pravda (zprávu vezme závod), jinak `404` (kterýkoli volný model OpenCode). Vrátí-li `gatewayReady` seznam, odpoví `200` a `{"first": [...]}`: jen tyhle volné modely OpenCode mají před závodem přednost. Hlavička `Cache-Control: no-store`.
2. `GET /czek/rea/ensure…` (`src/race.js:1188`) volá `o.rea.ensure({ waitMs })`; `wait` se ořezává na 0 až 100 s. Bez `o.rea` odpoví `501`.
3. `POST /czek/browser/<akce>` (`src/race.js:1195`) volá `o.browser.call(akce, tělo)`. Chyba = `200` s `{ error }`.
4. `POST /czek/webai/<akce>` (`src/race.js:1212`). Když `o.webai()` vrátí null, odpoví `501` s hláškou `Web AI is OFF (default)…`.
5. Cesta začínající `/czek/brainstorm` (`src/race.js:1227`). Bez `o.brainstorm` `501` `brainstorm není k dispozici`. `POST /czek/brainstorm/api` `{question, dir}`: otázka kratší než 10 znaků po `trim` dá `400` `chybí zadání (question)`, jinak `api(q)`. `POST /czek/brainstorm/web` `{question, dir, site}` (výchozí `site` je `deepseek`): stejná kontrola délky, `web.start`, odpověď `{id, site, siteName}`, `dir` a otázka se uloží do `bsPending` pod `id`. `GET /czek/brainstorm/web/<bs číslo>?wait=<s>` čeká nejvýš 30 s; dokud stav není `done`, vrací `{status, site}`. `POST …/<id>/cancel` vrací `{ok:true}`. Hotová odpověď má tvar `{text, file, via, who, chars}` (u webu navíc `status:'done'`): při zadaném `dir` se uloží soubor v `<dir>/.czek/brainstorm/`, `text` se zkrátí na 7000 znaků. Neznámá cesta `404`, chyba začínající `busy` nebo `unknown site` `409`, jiná `502`.
6. `POST /czek/vision` (`src/race.js:1271`): tělo `{ images, prompt }`, obrázky musí začínat `data:image/`; bez nich `400`. Výchozí prompt `'Describe this image precisely.'` (`src/race.js:1279`).
7. `isChat = POST` a cesta odpovídá `/\/chat\/completions(\?|$)/` (`src/race.js:1286`). Ostatní požadavky jdou `forward(req, res, null)` (`src/race.js:1287`), tedy přímo na OmniRoute bez zásahu.

Routy s tělem čtou tělo do konce (`end`) a parsují JSON. Chyby: `browser` a `webai` odpovídají `200` s chybou v těle, `vision` `400`/`501`/`502`, `brainstorm` viz výše.

## 3. Chat požadavek: předzpracování

Vykonává se v `req.on('end')` (`src/race.js:1290`), v tomto pořadí:

1. Tělo se parsuje (`JSON.parse`); při chybě zůstane `body = null`, nezávodí se a surové tělo jde přes `forward` s `chat = false` (`src/race.js:1434`).
2. Místní shrnutí historie. Když `LOCAL_SUMMARY` a `localSummary.isSummaryRequest(body)` (aspoň 2 zprávy, žádné nástroje, v prvních 400 znacích první zprávy text `You are a context summarization agent`), zavolá se `localSummary.summarize(body.messages)`. Vrátí-li text, `localSummary.reply` odpoví sama s hlavičkou `x-czek-summary: local` (při `stream` SSE, jinak JSON `chat.completion`), zvýší se `stats.summaries`, do záznamu jde model `czek-ai/shrnuti` a zpracování končí. Když vrátí `null` (v poslední zprávě není blok `<conversation>`, nebo nejsou záznamy ani `<prior-summary>`) nebo vyhodí chybu, pokračuje se jako u běžného dotazu (`src/race.js:1507` «if (body && LOCAL_SUMMARY && localSummary.isSummaryRequest»). `LOCAL_SUMMARY = o.localSummary ?? process.env.ZDARMA_SUMMARY !== 'model'` (`src/race.js:506`). Skládání textu popisuje `15-poskytovatele-a-zaloha.md`.
3. Obrázky. Pokud `o.vision` existuje a `hasImages(body.messages)`, zavolá se `rewriteImages(body, …)` (`src/race.js:1312`), viz oddíl 13. Když něco nahradil, `raw` se znovu serializuje; chyba se jen zaloguje.
4. `n = Number(o.n()) || 0` (`src/race.js:1316`). `raceN()` (`src/main.js:402`): `settings.race === false` → 0; jinak `Math.min(4, Math.max(2, Number(settings.raceN) || (WIZARD.keyed(settings) >= 4 ? 3 : 2)))`.
5. `checkKeys()` (`src/race.js:1317`): porovná otisk klíčů (`keysSig`) s posledním. Při změně vymaže paměť selhání (viz oddíl 8).
6. Určení parametrů:
   - `tools` = `body.tools` je neprázdné pole a `tool_choice !== 'none'` (`src/race.js:1319`).
   - `tier = o.resolveTier(body.model) || body.model` (`src/race.js:1324`): `omni.comboIdName` mapuje id combo na název tieru.
   - `united = o.isUnited(tier)` (`src/race.js:1325`). V `main.js` je to `comboMeta.get(name).description === 'zdarma-united'` (`src/main.js:674` «isUnited: (name) => omni?.comboMeta»).
   - `wbCtl`: jen když `body.stream && n >= 2 && !united && o.webai` (`src/race.js:1327`).
   - `webaiIds`: u kroku s nástroji se Web AI nepoužije, pokud není `ZDARMA_RACE_WEBAI_TOOLS=1` (`src/race.js:1331`). Jinak `wbCtl.raceServices()`.
   - `canRace = body && body.stream && n >= 2 && (tools || united || webaiIds.length)` (`src/race.js:1333`).
7. `len` = délka JSON zpráv + délka JSON nástrojů (znaky), jen když `canRace` nebo tier `zdarma-auto` (`src/race.js:1334`). `inputTokens = Math.ceil(len / 3.2)` (`src/race.js:1335`).
8. `zdarma-auto`: `require('./tiers').routeAuto(body.messages, tools, inputTokens)` vybere tier `zdarma-<výběr>`, pokud `o.hasCombo` potvrdí existenci combo (`src/race.js:1336`–`1343`).
9. `routedTier = canRace && (o.resolveTier(body.model) || body.model)`; `qualityFirst = canRace && tools && !united && /^zdarma-(max|high)$/.test(routedTier) && o.qualityFirst()` (`src/race.js:1345`). `o.qualityFirst()` = `settings.raceQualityFirst !== false` (`src/main.js:602`), tedy výchozí zapnuto.
10. `taskSkill = canRace && !united ? skills.skill(body.messages) : null` (`src/race.js:1347`). Obor úkolu z `src/modelSkills.js`.
11. `smallFor(m)` (`src/race.js:1349`) = model, který sám na úlohách agenta vždycky selhal (`PROVEN.failed`, `src/evidence.js:229` «failed: (id) =>»; 25. 12. 2026 codestral-2508 a flint-v1.1), nebo `isSmall(m)` a zároveň ne změřeně dobrý v oboru. `bandOf(m)` (`src/race.js:1350`) = pásmo v oboru (0 bez oboru).
12. Kandidáti: `cand = canRace ? o.candidates(body.model, n + RESERVE, n, inputTokens, taskSkill) || [] : []` (`src/race.js:1351`), `RESERVE = 4`. `k = cand.racers`, pokud je celé číslo, jinak `cand.length` (`src/race.js:1353`). `o.candidates` je `omni.raceCandidates`, výjimka dá `[]` (`src/main.js:671` «candidates: (model, total, racers, tokens, skill)»). Její pravidla jsou v oddílu 3.1.
13. Kandidát je použitelný (`usable`, `src/race.js:1354`), pokud:
   - není v pauze (`cooling`),
   - není `tools && isNoTools(m)` (model odmítl nástroje),
   - délka `len` je menší než `Math.min(hardCharLimit(m), tooBig.get(m) ?? Infinity)`.
14. `racersOk = cand.slice(0, k).filter(usable)`; `frontBase = racersOk.filter(!lagging)` (`src/race.js:1355`–`1356`).
15. `recovered = !united && frontBase[0] && cool.get(frontBase[0])?.quota === true` (`src/race.js:1357`). `preferHead = qualityFirst || recovered` (`src/race.js:1358`).
   Co závod o modelech ví, dostane i výběr kandidátů: `voice(m)` (`src/race.js:1698` «voice: (m) => {») vrací pauzu, mlčení, nejdelší dotaz, který model vezme, medián prvního slova a `live` (v posledních 6 h se ozval, čekání do 12 s, bez pauzy). `main.js` ho předá jako `omni.voice` (`src/main.js:792` «omni.voice = (ref) => raceProxy?.voice(ref) || null;»). `raceCandidates` pak: modely s pauzou nebo příliš krátkým stropem nezabírají místo (nejvýš tři s pauzou jdou na úplný konec), mlčící jsou až za ostatními a mezi náhradníky jsou aspoň dva `live`, i od poskytovatele, který už závodí. `ZDARMA_RACE_VOICE=0` vypne. Na datech z 26. 12. 2026 bylo z prvních 7 míst 6 pro nikoho, teď 1 (`test/race-voice.js`).
16. Řazení čela: pokud `TTFTORD && !preferHead`, seřadí se `frontBase` podle `bandOf` vzestupně, při shodě podle mediánu TTFT vzestupně; neměřené (`Infinity`) jdou nakonec, shodné zůstávají v pořadí (`src/race.js:1360`). Jinak zůstává pořadí kandidátů, jen v kvalitním režimu (`qualityFirst && !recovered`) se změřené modely seřadí mezi sebou podle odhadu, kdo úkol dokončí dřív: `taskCost(m) = effort(m) × (očekávané čekání + 2000 ms)` `src/race.js:547` «const taskCost = (m) =>». Očekávané čekání = `(3000 + součet čekání) / (1 + počet odpovědí)` z posledních 20 startů včetně zrušených (paměť `heard`, viz 8.4, nejvýš 2 h stará). `effort` je poměr počtu kroků proti ostatním modelům na stejném zadání (`src/evidence.js`, `efforts`); neměřený model (`null`) drží své místo. Vítěz minulého kroku konverzace má cenu × 0,75. Vypínač `ZDARMA_RACE_EFFORT=0`.
17. Deduplikace aliasů v čele (`src/race.js:1591` «const aliasOf = (m) =>»): jméno bez `/` je samo sobě klíčem. Jinak `prov` = část před prvním `/` bez `^z-`, malými písmeny; `id` = zbytek, z něj se odstraní úvodní `~`, pak `/-latest(:free)?$/i` → `$1`, pak `/-v\d+(?:\.\d+)?(:free)?$/i` → `$1`. Zůstane první model s klíčem `prov/id`. Vyřazený dvojník se do fronty už nevrátí (náhradníci se berou jen z vyměněných, mlčících a z `cand.slice(k)`).
18. Doplnění (backfill): jen když `ZDARMA_RACE_BACKFILL !== '0'` a `0 < front.length < Math.min(n, k)`; doplní se použitelné, nemlčící modely z `cand.slice(k)`, které v čele nejsou, nejvýš do `min(n, k)` (`src/race.js:1372`). Log: `závod: čelo má jen <počet> živých → přidávám náhradníky <seznam>`.
19. Záměna podle TTFT, jen když `TTFTORD`, `ZDARMA_RACE_TTFTSWAP !== '0'`, `!preferHead` a čelo není prázdné (`src/race.js:1606` «if (TTFTORD && TTFTSWAP && !preferHead && front.length)»). Náhradníci pro záměnu: použitelné, nemlčící modely z `cand.slice(k)` mimo čelo. Pro každé čelo s konečným mediánem `fmed` se najde dosud nepoužitý náhradník s nejmenším konečným mediánem `bmed` a `bandOf(r) <= bandOf(čelo)`; pokud `bmed * 2 <= fmed`, nahradí ho (`stats.swaps++`, log `závod: čelo <model> má medián TTFT <s> s → do čela stavím <náhradník> (<s> s)`). Po aspoň jedné záměně se čelo znovu seřadí podle pásma a mediánu.
20. Sestavení fronty (`src/race.js:1400`): `reserveOk = [...vyměnění, ...racersOk.filter(lagging), ...cand.slice(k).filter(usable).filter(m => !front.includes(m))]`, `pool = [...front, ...reserveOk bez mlčících, ...reserveOk mlčící]`.
21. Zaseknutí a věrnost vítězi (`src/race.js:1402`–`1417`), viz oddíl 11. V kvalitním režimu (ve výchozím nastavení každý krok s nástroji na `zdarma-max` a `zdarma-high`) platí vlastní pravidlo `kept` (oddíl 11).
22. Když `taskSkill`, `pool = skills.order(pool, taskSkill)`: stabilní seřazení celé fronty podle pásma oboru (`src/race.js:1418`). Potom, když `strongOnly(body)` a ve frontě je aspoň jeden model, pro který `smallFor` neplatí, jdou malé na konec (`src/race.js:1419`). `strongOnly(b)` = `ZDARMA_RACE_SMALL !== '0'` a `STRONG_TIERS` odpovídá `body.model` po odstranění všeho do posledního `/` (bez `resolveTier`) (`src/race.js:617` «const strongOnly = (b) =>»).
23. Web AI: `webaiEntries = webaiIds.map('webai/' + id)` bez služeb v pauze (`src/race.js:1423`). Přidají se za modely (`src/race.js:1428`); u tieru `zdarma-unlimited` bez nástrojů s jedinou uživatelskou zprávou se přidají na začátek. Když OmniRoute neběží (`!o.target()`), pool = jen `webaiEntries` (`src/race.js:1430`).
24. `nRace = front.length ? Math.min(n, front.length) : Math.min(n, pool.length)` (`src/race.js:1432`). Uvnitř `race()` je `n` rovno `nRace`, takže náhradníci začínají od `pool[nRace]` a při `nRace = 1` není žádný odstup.
25. Záznam: `tr = o.onCall ? newTrace(req, body, !!tools) : null` (`src/race.js:1433`).
26. Přímé přeposlání místo závodu (`src/race.js:1434`): pokud `!pool.length`, nebo `pool.length < 2` bez Web AI, nebo není OmniRoute a není Web AI → `forward(req, res, raw, tr, …)`.
27. Jinak se `tr.skill = taskSkill` (je-li záznam i obor) a spustí se `race(req, res, body, pool, nRace, tr, conv, inputTokens, preferHead, bandOf, smallFor, taskSkill)` (`src/race.js:1436`). Devátý parametr se v `race` jmenuje `qualityFirst` a dostává hodnotu `preferHead`.

### 3.0 Víc úprav jedním voláním (`edit_many`)

Slabší modely posílají v kroku jediné volání, i když jim prompt říká opak. Proxy proto do dotazu s nástroji `edit` a `write` přidá nástroj `edit_many` `src/editMany.js:47` «function withEditMany(tools, model = '') {» a volání v odpovědi rozepíše na jednotlivá volání `edit` a `write` `src/editMany.js:86` «class Expander {». OpenCode, czek-guard, povolení i vracení změn tak pracují s jednotlivými úpravami. V historii, kterou model dostane v dalším kroku, se složí zpátky do jednoho volání `edit_many` a jednoho očíslovaného výsledku `src/editMany.js:133` «function foldCalls(messages) {»: s rozepsanou historií poslal Gemini 3.1 Flash-Lite hotové úpravy znovu v 7 z 9 pokusů, se složenou v 0 ze 7 (25. 12. 2026). První rozepsané volání si nechá původní `id` (podpis úvah Gemini), další mají `<id>_1`, `<id>_2`. Useknutý JSON → použijí se celé úpravy; nic použitelného → jedno volání `edit` s původním textem, OpenCode modelu napíše chybu. Modely Claude, GPT-4/5 a Codex nástroj nedostanou. Přepisuje se jen proud `text/event-stream`, chyby projdou beze změny. Vypínač `CZEK_EDIT_MANY=0`.

### 3.1 Výběr kandidátů, obor a tier (cizí moduly, jen co závod potřebuje)

- `raceCandidates(comboName, n, racers, inputTokens, skill)` (`src/omniroute.js:1410` «raceCandidates(comboName, n, racers = n, inputTokens = 0»): vrátí `[]`, když combo (jménem nebo id) nezná, je prázdné, nebo `n < 2`. Ze seznamu comba seřazeného `arrange()` vyřadí modely v pauze OmniRoute nebo kontroly zdraví, `/toolcall` modely a modely s `context < inputTokens + 1024`, pak řadí podle oboru. Vybírá po jednom modelu na poskytovatele: nejdřív nejvýš `min(n, racers)` spolehlivých z prvních 6 (`RACE_TOP`), pak doplní do `n` (přednost mají různé rodiny modelů). Spolehliví z první šestky jdou dopředu a jejich počet je `out.racers` (když žádný není, `min(racers, délka)`). Nakonec přidá do `n` nejvýš 2 další modely na poskytovatele (ne `zai`; `ZDARMA_RACE_DEEPRES=0`: nejvýš do 3 a jeden navíc na poskytovatele). Méně než 2 modely dá `[]`. Podrobně `13-tierlisty-a-sync.md`.
- `skills.skill(messages)` (`src/modelSkills.js:37` «function skill(messages)»): obor z nejnovější z posledních 30 zpráv uživatele, ze které ho `taskKind` pozná; jinak podle názvu presetu v systémové zprávě; jinak `null`. `CZEK_SKILL_ORDER=0` dá vždy `null`.
- `skills.band(m, obor)` = `floor((1 - value) / 0.12 + 1e-9)`, kde `value` je skóre modelu dělené nejlepším v oboru, neměřený model má 0.8; bez použitelných měření 0 (`src/modelSkills.js:70` «const band = (id, sk) =>»). `skills.proven(m, obor)`: skóre aspoň 0.7 nejlepšího (bez oboru v aspoň jednom oboru). `skills.order` seřadí stabilně podle pásma.
- `routeAuto(messages, tools, tokens)` (`src/tiers.js:135`), bere text poslední zprávy uživatele, první shoda: systémová zpráva obsahuje `/# czek-ai preset: (Reverse engineering|Zpětná analýza)/i` → `mid`; `tokens >= 48000` nebo text `/reverse engineering|zpětn[áéou]+ analýz|datov[éý] tok|trace the (?:flow|call)|architecture of/i` → `mid`; `/debug|bugfix|refactor|failing tests?|npm test|oprav (?:chybu|test)|implementuj/i` → `high`; bez nástrojů, `tokens < 4000` a `/^(?:přelož|translate|summarize|shrň|title for)\s/i` → `low`; jinak `max`.

## 4. Průběh závodu: počáteční stav

`race(...)` (`src/race.js:881`):

- `t0 = tr.t` nebo `Date.now()`. `runners = []`.
- `reserve = pool.slice(n)`, `tried = pool.slice(0, n)`.
- `saveScarce = preferHead && pool.slice(1, n).some(scarce)` `src/race.js:1017` «const saveScarce = preferHead &&». `scarce(m)` = `isScarce(m)`, ale Gemini Flash-Lite (`LITE_RE`) je vzácný až po 300 startech za den (den podle tichomořského času, kdy Google limity nuluje). Vzácný poskytovatel = `SCARCE_RE` (`src/race.js:175`): `openrouter/…:free`, `openrouter/~…`, `orcarouter/…`, `gemini/…`. Vypnutí `ZDARMA_RACE_SCARCE=0` (`src/race.js:176`).
- `size = JSON.stringify(messages).length + JSON.stringify(tools).length` (`src/race.js:891`); používá se pro zápis `tooBig` a pro filtr modelů druhé vlny.
- `launch(m, i)` (`src/race.js:893`): `webai/…` → `webaiRunner`, jinak `runner`. Zapíše `setRunner(tr, m, i, 'čeká')` a zvýší `stats.calls`.

## 5. Odstupňovaný start, eskalace, druhá vlna, rozhodování

### 5.1 Odstup (hedge)

`hedge = n >= 2 ? (preferHead ? Math.min(1500, Math.max(0, o.qualityHeadStartMs ?? 1500)) : hedgeFor(pool[0])) : 0` (`src/race.js:1159`).

- `hedge > 0`: spustí se jen `pool[0]`. Ostatní z `pool.slice(1, n)` jdou do `pending` jako `[model, pořadí]` a `hedgeTimer = setTimeout(launchPending, hedge)` (`src/race.js:1160`–`1163`).
- `hedge == 0`: všech `n` se spustí hned (`src/race.js:1164`).

`qualityFirst` (včetně předaného `preferHead`) tedy dává odstup 1500 ms. Výjimka od 26. 12. 2026: „ověřený“ vedoucí (`trusted`: vedl minulý krok konverzace, nebo má aspoň 3 měření TTFT) dostane odstup podle `hedgeFor` a zálohy po něm přicházejí **po jedné** (`launchPending(1)`, další po STAGGER), ne všechny najednou. Důvod: v záznamu 19.–26. 12. vyhrál první model v 447 z 562 kroků, a přesto odešlo 565 zbytečných dotazů (32 milionů tokenů). `ZDARMA_RACE_ONEBYONE=0` vrátí staré chování.

**Kniha limitů** (`src/quota.js`): každý odeslaný dotaz se započítá (`sent`), po odpovědi se odhad tokenů nahradí skutečností (`done`), odmítnutý se odečte (`refused`). `left(model, tokeny)` vrací, kolik zbývá. Závod podle toho: model, kterému se dotaz do limitu nevejde (`out`), vynechá; komu limit dochází (`low`), nezačíná novou práci, rozdělanou dokončí; kdo má plnou minutu (`wait`), jde až za ostatní, jen na vedoucího rozdělané konverzace se nejvýš PACE_MS počká. Chat s modelem `auto/coding` (řazení samotného OmniRoute, bez závodu) pracuje jako tier Max. Známé limity jsou v tabulce `LIMITS`; kde je služba neuvádí, zapamatuje si appka, kolik dotazů prošlo před odmítnutím, a bere to jen jako varování. `CZEK_QUOTA=0` vypne. Jinak `hedgeFor(model)` (`src/race.js:495`):

1. `o.hedgeMs` (testy), pak env `ZDARMA_RACE_HEDGE_MS` (pevný odstup; `0` = souběžný závod).
2. Méně než 3 měření TTFT u modelu → `0` (souběžně), pokud `ZDARMA_RACE_COLDPAR` není `0`; pak `HEDGE_DEFAULT_MS` = 3000 (`src/race.js:502`).
3. Jinak `clamp(p75 * 1.5, HEDGE_MIN_MS, HEDGE_MAX_MS)` z posledních měření TTFT, rozsah 2000 až 6000 ms (`src/race.js:503`).

`launchPending()` (`src/race.js:911`) spustí čekající modely. Když `saveScarce`, spustí jen nevzácné; vzácné zůstanou v `pending`.

### 5.2 Eskalace

Časovač `escTimer = setTimeout(escalate, saveScarce ? Math.max(ESCALATE, hedgeFor(pool[0])) : ESCALATE)` (`src/race.js:1166`). `ESCALATE` = 4000 ms (`src/race.js:188`), přepsání `ZDARMA_RACE_ESCALATE_MS` (`src/race.js:406`); `0` vypne.

`escalate()` (`src/race.js:895`) skončí, pokud:
- závod je rozhodnutý (`committed`, `finished`), nebo už někdo odpovídá (`emitted.size`),
- nejsou náhradníci (`reserve`) a zároveň neplatí `saveScarce` s neprázdným `pending`,
- už proběhlo `ESCALATE_MAX = 3` eskalací (`src/race.js:189`, `src/race.js:897`).

Dále: když je `pending` prázdné, `reserve[0]` je Web AI a `hasLiveApi()` (běží nebo čeká nevypadlý závodník mimo `webai/`), funkce skončí a další tah neplánuje (`src/race.js:899`). Když `saveScarce` a `pending` není prázdné, spustí se jeden čekající (`stats.hedged++`, do `escalated` se nepočítá) a naplánuje se další tah (`src/race.js:900`–`902`). Jinak `launchPending()`, `m = reserve.shift()`, `escalated++`, `stats.escalated++`, `launch(m, pool.indexOf(m))` a další tah za `ESCALATE` (`src/race.js:904`–`909`). Log: `závod: <s> s bez odpovědi → přidávám <model>`. První tah se měří od začátku závodu.

Když nezbyl žádný náhradník ani čekající a běží jen model, který mlčí, zkouší `escalate` každé 4 s jeden z odložených: `spare()` = kandidáti s pauzou do 3 min (ne třídová pauza, ne bez nástrojů, ne moc velký dotaz), nejdřív ten, komu končí nejdřív; model, který vypadl v tomhle závodě, znovu až po 8 s; navíc nejvýš 3 `src/race.js:1043` «const m = spare().find(». Důvod: 25. 12. 2026 všichni ostatní odmítli do 2 s a na jediný zaseknutý model se čekalo 42 s.

### 5.3 Náhrada za vypadlého

Na konci `onFail` (`src/race.js:1145`–`1154`), jen když není rozhodnuto a nikdo neodpovídá (`!committed && !finished && !emitted.size`):

1. Jsou-li `pending`, zavolá se `launchPending()`. Při `saveScarce` platí, že pokud nic nespustila a `pending` není prázdné, spustí se jeden vzácný, a náhradník z `reserve` se už nebere.
2. Jinak (nebo po kroku 1, když `saveScarce` neplatí) se vezme `reserve.shift()` a spustí se. Bez `saveScarce` tedy pád vedoucího během odstupu spustí všechny čekající a zároveň jednoho náhradníka.

Log: `závod: místo <model> nastupuje <náhradník>`. Výjimka: `reserve[0]` je Web AI a `hasLiveApi()`. Pak následuje `decide()`.

### 5.4 Druhá vlna a combo

`fallback()` (`src/race.js:937`) se volá, když nikdo neběží ani nečeká (`src/race.js:1070`).

1. Pokud `WAVE2` (`ZDARMA_RACE_WAVE2 !== '0'` a `WAVE2_N > 0`, `src/race.js:410`) a druhá vlna ještě nebyla použita, `wave2Candidates()` (`src/race.js:924`) zavolá `o.candidates(body.model, n + RESERVE + WAVE2_N + 6, n, inputTokens, united ? null : taskSkill)` (`src/race.js:928`) a vezme až `WAVE2_N` (výchozí 6, `ZDARMA_RACE_WAVE2_N`) modelů. Vynechají se: už zkoušené, duplicity, `cooling`, `lagging`, `tools && isNoTools` a `size >= min(hardCharLimit(m), tooBig)`. Spustí se všechny najednou s pořadím `pool.length + j` (`src/race.js:944`), `stats.wave2++`. Log: `závod: všech <n> modelů selhalo → druhá vlna (<počet> hlubších v tierlistu): <seznam>`.
2. Jinak combo: `stats.fallbacks++`, `committed = { fallback: true }`, zruší `graceTimer` a `escTimer`, do záznamu zapíše `race.fallback` a runnery a zavolá `forward(req, res, JSON.stringify(body), tr, true)` (`src/race.js:950`–`952`). Log: `závod: všech <n> modelů selhalo → dotaz na celé combo <combo>`. Odpověď nemá hlavičku `x-czek-race-winner`.

### 5.5 Rozhodnutí (decide)

`decide()` (`src/race.js:1054`) se volá po každé změně (odpověď, pád, timeout). Vítěz je nejlepší odpovídající runner podle `rank` (`best()`, `src/race.js:1051`; odpovídající = v `emitted` a ne `errored`).

Pokud `best` existuje:
- Pracující vedoucí má přednost: čeká-li závodník s nižším `rank`, který je ověřený (`provenAgent`), posílá úvahy (poslední před méně než `WORK_GAP_MS`) a běží míň než `WORK_MAX_MS` (proti stejně ověřenému modelu) nebo `WORK_WEAK_MS` (proti neověřenému) `src/race.js:1034` «const working = (r, max = WORK_WEAK) =>», hotová odpověď počká v bufferu a rozhoduje se znovu po 500 ms. Gemini totiž pošle volání nástroje až celé, takže psaní velkého souboru vypadá 10–30 s jako přemýšlení; dřív krok dostal slabší model a vedoucí šel po třech takových krocích na 10 min mezi náhradníky. Dokud pracuje, nespouští se do `WORK_BACKUP_MS` od začátku kroku ani další závodníci, ani eskalace `src/race.js:1036` «const early = () =>». Vypínač `ZDARMA_RACE_WORKING=0`.
- `measured = GRACEWARM && TTFTORD && Number.isFinite(ttftMedian(b.model))` (`src/race.js:1061`): model má aspoň 3 měření TTFT.
- `holdSmall`: odpověděl malý model v silném tieru a čeká se na silný (`!smallFor`); `holdSkill`: ještě může začít někdo lepší v oboru `src/race.js:1250` «const skilled = waiting.filter(». Odložené (mlčící, viz 8.4) modely se do obojího nepočítají. Lepší v oboru se počítá jen s `waitOf(m) ≤ GRACE_SKILL_MS` (test: `skillWaitMs`), tedy když podle posledních startů včetně zrušených odpovídá do 6 s; dřív se na něj čekalo nejmíň 1,5 s v každém kroku, i když mu odpověď trvala 15–18 s (weby 25. 12. 2026).
- `ahead` = čeká neodložený závodník s nižším `rank`.
- Pokud nic nedrží a (`!ahead` nebo `!qualityFirst && measured`), okamžitě `commit(b)` (`src/race.js:1065`). `ahead` znamená, že čeká závodník s nižším `rank` (výš v pořadí).
- Jinak se, pokud žádný `graceTimer` neběží, nastaví s čekáním: `holdSmall` a `holdSkill` jen tak dlouho, dokud to lepší model obvykle stihne (75. percentil jeho časů do první odpovědi + 1 s, od jeho startu; neměřený 5 s), nejmíň 1500 ms a nejvýš 12000 ms (`holdSmall`) nebo 6000 ms (`holdSkill`) `src/race.js:1256` «const wait = holdSmall ? until(better, GRACE_SMALL)», jinak `qualityFirst` → `min(GRACE, 1500)`, jinak `GRACE` 2500 ms (`src/race.js:1066`). Běžící časovač se nepřepočítává. Po vypršení `b2 = best()`; existuje-li, `commit(b2)` bez dalších podmínek, jinak `decide()`. `rank` je index ve frontě (`pool.indexOf`), u druhé vlny `pool.length + j`.

Pokud `best` neexistuje a nikdo nečeká, pak `launchPending()` (pokud jsou čekající) nebo `fallback()` (`src/race.js:1070`).

`onOutput` (`src/race.js:1074`) zapíše TTFT závodníka do `ttftHist` (při `TTFTORD`), uloží `saveTtft()` s debounce 500 ms (`src/race.js:483`), přidá závodníka do `emitted` a volá `decide()`.

### 5.6 Vítěz (commit)

`commit(w)` (`src/race.js:968`):

1. `committed = w`; zruší `graceTimer`, `hedgeTimer`, `escTimer`; `pending = []`.
2. Vynuluje paměť selhání modelu (`cool.delete`, `lag.delete`), u tools i `noTools`, `noToolsClass` (`src/race.js:971`–`973`). Pokud měl záznam `n`, uloží se paměť.
3. Ukládá sticky vztah konverzace (viz oddíl 11).
4. Mlčící (`src/race.js:1152` «if (r === w || r.rank > w.rank»): závodník s nižším `rank` než vítěz (stál výš), který nevypadl a nezačal odpovídat (`!emitted.has(r)`), dostane `n++`. Při `n >= 3` (`LAG_AFTER`) se `n` vynuluje a `lag.until = teď + 10 min`. Log: `závod: <model> 3× za sebou nezačal včas → 10 min mezi náhradníky`.
5. Ostatní běžící se přeruší (`r.abort()`) se stavem `zrušen`.
6. Statistiky: `stats.races++`, `stats.won[model]++`, `stats.lastMs` (max 50 hodnot), `stats.last`.
7. Log: `závod <n> modelů: vyhrál <model> (<rank+1>. v pořadí) za <ms> ms, spuštěno <počet>`.
8. Odpověď klientovi: `200`, hlavičky `content-type: text/event-stream`, `cache-control: no-cache`, `connection: keep-alive`, `x-czek-race-winner: <model>` (`src/race.js:996`). Pak se pošlou všechny události vyhrávajícího runneru z bufferu (`w.events`).
9. Hlídač zmlknutí `arm()` (oddíl 5.7).
10. `w.onEvent` přeposílá každou další událost. `w.onEnd` ukončí odpověď a zapíše záznam (`done`). Pokud `w.isEnded()` už platí, zavolá se hned `onEnd`.

### 5.7 Hlídač zmlknutí a zacyklení

- Po commitu běží časovač `STALL_MS` = 90000 ms (`src/race.js:269`), znovu se nastaví u každé události, která má řádek začínající `data:` (`src/race.js:1017`). Vypršení: `finished = true`, `stats.stalls++`, pauza modelu 180 s s důvodem `zmlkl za běhu` (bez `saveMemo()` a bez počítadla `n`), přerušení runneru a konec odpovědi událostí `data: {"error":{"message":"czek-ai: model <model> přestal odpovídat (90 s bez dat)","type":"stream_stalled","code":"stream_stalled"}}` (`src/race.js:1007`). Záznam má `stalled: true`.
- Dlouhý blok dokola: každých 1000 nových znaků se hledá, jestli konec odpovědi neopakuje přesně týž blok, v textu aspoň 3× a 4000 znaků, v obsahu volání nástrojů 6× a 12000 `src/race.js:109` «function repeatedBlock(text, [times, min]) {». Skutečná smyčka z 25. 12. 2026 (84000 znaků, 160 s) se tak pozná po 6000 znacích. Následek je stejný jako u zacyklení níž.
- Zacyklení (doom loop), když `ZDARMA_RACE_DOOMLOOP !== '0'` (`src/race.js:1012`): kontrolují se jen události přeposlané po commitu (ne už uložené v bufferu) a jen `content`; drží se posledních 600 znaků. `isDoomLoop(text)` (`src/race.js:86`): délka aspoň 96; `/(.{6,80}?)\1{5,}$/` na posledních 600 znacích; shoda aspoň 96 znaků; z opakované jednotky se odstraní `/[\s\-_=|*#.:`~+,;:/\\()[\]{}]+/g` a zbytek musí mít aspoň 4 znaky a odpovídat `/[\p{L}\p{N}]/u`. Pak `stats.doomLoops++` i `stats.stalls++`, pauza 10 min s důvodem `opakování textu (doomloop)`, `saveMemo()`, přerušení a chyba `czek-ai: model <model> se zacyklil (opakovaný text), přepínám na jiný model` (`type: stream_stalled`, `code: doom_loop`). `[DONE]` se v obou případech neposílá.
- `w.onEnd`: zruší časovač, `res.end()`, `done(w, w.errored && !w.streamDone ? { error: 'spojení přerušeno' } : {})` (`src/race.js:1047`). Klient dostane u useknutého proudu prosté ukončení; chyba je jen v záznamu a model pauzu nedostane.

### 5.8 Klient zrušil

`res.on('close')` (`src/race.js:1167`): zruší časovače, `pending = []`. Pokud už skončilo nebo jde o combo, nic. Jinak přeruší všechny runnery a zapíše záznam s chybou `zrušeno klientem (OpenCode)` (`src/race.js:1172`).

## 6. Runner: čtení proudu jednoho modelu

`runner(req, body, model, rank, cb)` (`src/race.js:630`). Jeden HTTP `POST` na `o.target()` (OmniRoute) s těmito úpravami:

- `effort = body.reasoning == null ? effortFor(model, body.reasoning_effort) : undefined` (`src/race.js:633`); pole se přidá jen, když je hodnota neprázdná. `effortFor(id, now)`: když `CZEK_LESSONS !== '0'` a `now` je `null` nebo `'medium'`, vrátí hodnotu z `src/lessons.json` `effort[rodina]` (`glm-5.3-flash`, `glm-4.7-flash`, `glm-4.5-flash` → `low`), jinak `now` (`src/lessons.js:23` «return process.env.CZEK_LESSONS !== '0' && (now == null»).
- Tělo: `{ ...body, model, reasoning_effort (je-li), messages: carryReasoning(cb.skill ? withLessons(body.messages, model, cb.skill) : body.messages, model) }` (`src/race.js:634`). `withLessons` připojí k první systémové zprávě (nebo vloží jako novou první) text `Known pitfalls for this kind of task, check them before you finish:` a body `- …` z `lessons.json` `skills[obor]` (obory `web`, `cad`), jen pro celkově silné modely (`skills.strong`) a bez `CZEK_LESSONS=0` (`src/lessons.js:8`). Viz `07-guard-vstup.md`.
- Hlavičky: `upHeaders(req, host, { content-length, accept: 'text/event-stream', accept-encoding: 'identity' })` (`src/race.js:636`). `upHeaders` (`src/race.js:338`) zkopíruje hlavičky klienta, nastaví `host`, odstraní `x-czek-session`, `content-length`, `transfer-encoding`, `connection`, `keep-alive`. Autorizační hlavičky se přeposílají (jen trasa záznamu je maže, `src/race.js:519`).

Stav runneru: `got` (přišel první skutečný obsah), `ended`, `resp`, `buf`, `events` (všechny SSE události surově), `tStart`, `tFirst`, `tEnd`, `status`, `why`, `aborted`, `reasoning`, `toolText`, `txt`, `reasonTail`.

Časovače:
- `FIRST = 45000` ms (`src/race.js:47`). Start: `fail('bez odpovědi do 45 s')` (`src/race.js:639`).
- `MAX_REASONING = FIRST * 2` = 90000 ms od startu runneru (`src/race.js:404`). Každá delta jen z uvažování zavolá `armFirst()` (`src/race.js:642`): časovač se nastaví na `min(FIRST, zbývá do stropu)`; vypršení hlásí `uvažování přes limit 90 s`, pokud už nějaké uvažování přišlo, a po stropu se tak hlásí hned. Jiné události (i text označený jako volání nástroje) časovač neobnovují, takže runner s `toolText`, jehož proud trvá přes limit, vypadne s důvodem `bez odpovědi do 45 s`.

Odpověď HTTP:
- Stav `>= 400`: tělo se přečte celé; `retryAfterMs` jen pro `429, 503, 529`; `resetMs = cooldownResetMs(tělo)`; `noteRefusal` (viz oddíl 12); pád `fail('HTTP <status> <tělo do 160 znaků>')` (`src/race.js:653`).
- Stav `< 400`: `setEncoding('utf8')`, data se dělí na události (`splitEvents`: hranice `\n\n` nebo `\n\r\n`, `src/race.js:305`). `parseData` vezme řádky `data:`, spojí je `\n`, `[DONE]` → `SSE_DONE`, jinak `JSON.parse`, při chybě `null`.
- Událost `[DONE]` po prvním obsahu nastaví `r.streamDone = true`.
- Chyba ve streamu před prvním obsahem (`j.error && !got`): `resetMs = cooldownResetMs(j)`, `fail('chyba ve streamu: ' + JSON.stringify(j.error).slice(0, 160))` (`src/race.js:663`).

Rozhodnutí o prvním obsahu (jen když `!got` a `meaningful(j)`, viz níže):
- `hasReal` = pole `tool_calls` neprázdné, nebo `content` je neprázdný řetězec.
- Pokud `NOREASON` (výchozí, `ZDARMA_RACE_NOREASON !== '0'`, `src/race.js:433`) a `!hasReal`: jde o uvažování. Pokud `TOOLTEXT`, hledá se ve `reasonText` (posledních 600 znaků uvažování) regulární výraz `<(?:tool_call|function=|invoke\s+name=|arg_key>)|<\|tool_call|\bproxy_(?:read|edit|write|bash|glob|grep|task|webfetch|skill)\b`. Pokud najde, `fail('odpověď: volání nástroje jako text v uvažování')` (`src/race.js:679`). Jinak `r.reasoning = true`, `armFirst()`, `continue` (událost zůstává v bufferu, klientovi nic nejde).
- `TOOLTEXT` (`ZDARMA_RACE_TOOLTEXT !== '0'`, `src/race.js:426`): u delty s textem nebo nástrojem se `content` přidává do `r.txt`. Když `r.toolText || startsAsToolText(r.txt)`, runner se poprvé označí `toolText = true`, `stats.textTool++`, log `závod: <model> začíná odpověď voláním nástroje jako text → nebere se jako vítěz`; událost se přeskočí a runner už nikdy nevyhraje.
- `startsAsToolText(s)` (`src/race.js:291`): `t` = text bez úvodních mezer a bez úvodních plotů `/^(?:```[a-zA-Z]*\s*)+/`. Pravda, když platí jedno z: `/^<\s*(?:tool_call|tool|function|invoke|arg_key|arg_value)[\s>]/i`; `/^<\|tool_call/`; `/^proxy_(?:read|edit|write|bash|glob|grep|task|webfetch|skill)\b/`; `/^"tool_calls"\s*:/`; začíná `{"` a obsahuje zároveň `/"(?:name|tool|tool_name)"\s*:/` i `/"(?:arguments|input|parameters)"\s*:/`.
- Jinak `got = true`, `tFirst = Date.now()`, `clearTimeout(timer)`, `cb.onOutput(r)` (`src/race.js:701`). Pokud `onOutput` už událost commitla (`committedHere`), nepošle se podruhé přes `onEvent` (`src/race.js:705`).

Konec streamu (`rs.on('end')`, `src/race.js:708`):
- `got` → `r.onEnd()` (když vyhrál).
- `r.toolText` → `fail('odpověď: volání nástroje jako text')`. Stejný důvod dostane runner s `toolText`, i když mu vyprší časovač první odpovědi nebo strop uvažování (`src/race.js:752` «const lateWhy = (why) =>»).
- `r.reasoning && NOREASON` → `stats.reasoningOnly++`, `fail('odpověď: jen uvažování bez obsahu')`.
- jinak `fail('stream skončil bez obsahu')`.

Předčasné uzavření (`rs.on('close')`, `src/race.js:718`): pokud konec nepřišel a runner není `failed`, nastaví se `r.errored = true`. Před prvním obsahem `fail('spojení přerušeno')`. Po obsahu u vítěze (má `onEnd`) se zavolá `onEnd`; u runneru, který začal odpovídat, ale ještě nevyhrál, `cb.onBroken(r)` (pauza 60 s `přerušil odpověď`, `decide()`; `best()` ho vynechá). Chyba HTTP požadavku jde přes `fail(e.message)`.

`fail(why)` (`src/race.js:650`) nastaví `failed`, `why`, `tEnd`, zruší časovač, zničí spojení a volá `cb.onFail(r, why)`. Po prvním skutečném obsahu (`got`) už `fail` nic nedělá.

`r.abort()` (`src/race.js:726`): `aborted = true` (pokud neskončil), zruší časovač, zničí spojení a odpověď.

`meaningful(chunk)` (`src/race.js:272`): událost je smysluplná, pokud `choices[0].delta` (nebo `message`) má neprázdné `tool_calls`, nebo neprázdný text v `content`, `reasoning_content` nebo `reasoning`.

## 7. Závodník Web AI

`webaiRunner(req, body, serviceId, rank, cb)` (`src/race.js:742`) není HTTP. Volá `wb.call('ask', { prompt, service: serviceId })` (`src/race.js:758`).

- `prompt`: `lastUserText` (`src/race.js:235`): od konce první zpráva `role: user`, jejíž `content` je řetězec, nebo pole s neprázdnými textovými částmi (spojí se `\n`); jinak `''`. U kroku s nástroji a neprázdným textem `userText + '\n\n' + toolBlock(tools)` (`src/race.js:746`).
- `toolBlock` (`src/webai/toolcalls.js:37` «function toolBlock(tools)») vrací `''` bez pojmenovaných nástrojů, jinak tyto řádky spojené `\n`: `[webai tool-call format]`, `If you need to call one of the tools below, reply with EXACTLY one line and nothing else:`, `TOOL: {"name": "<tool name>", "arguments": {<arguments as a JSON object>}}`, `If no tool is needed, reply with normal text.`, prázdný řádek, `Available tools:`, katalog. Katalog: z prvních 24 nástrojů ty se jménem, řádek `- <jméno>: <popis>; params: <p1> (<typ>, required), <p2> (<typ>)`; popis má sloučené mezery a nejvýš 160 znaků, chybějící typ je `any`, prázdné části se vynechají.
- `parseToolCall(text, tools)` (`src/webai/toolcalls.js:58`): po `trim` neprázdné a nejvýš 4000 znaků; může být celé v jednom plotu ``` ; musí odpovídat `/^TOOL:\s*([\s\S]+)$/`; zbytek platný JSON objekt (ne pole) s neprázdným řetězcem `name` ze seznamu nástrojů a `arguments` objektem (chybí nebo `null` → `{}`). Důvody selhání: `prázdná odpověď`, `odpověď dlouhá <n> znaků (ne tool call)`, `odpověď není řádek TOOL:`, `po TOOL: není platné JSON`, `neočekávaná struktura odpovědi`, `chybí name (string)`, `neznámý nástroj <jméno>`, `arguments není JSON objekt`.
- Služby: `raceServices()` vrací id služeb s `enabled === true` (`src/webai/control.js:92` «function raceServices()»). `call('ask')` řadí dotazy do fronty po službě, před odesláním kontroluje tajemství (`blocked-secret`) a čeká na odpověď nejvýš 120 s (`src/webai/control.js:76` «timeoutMs: 120000»).
- Časový strop `o.webaiMs ?? WEBAI_MS` = 120 000 ms (`src/race.js:46`, `src/race.js:753`): `fail('webai timeout: bez odpovědi')`.
- Chyby (vždy před prvním výstupem): nemá-li `wb` → `webai error: Web AI není dostupné`; prázdný text → `webai no-prompt: krok nemá uživatelský text`; `!res.ok` → `webai <status>: <text do 120 znaků>`; prázdná odpověď → `webai error: prázdná odpověď` (`src/race.js:755`–`762`). Výjimka → `webai error: <message>`.
- Bez nástrojů: události `chat.completion.chunk` s `delta: { role: 'assistant', content: text }`, pak `finish_reason: 'stop'`, pak `[DONE]` (`src/race.js:774`–`776`).
- S nástroji: `parseToolCall(text, tools)`. Pokud `!parsed.ok` → `fail('webai tool-format: ' + parsed.why)`. Jinak chunk s `tool_calls` (`id: 'call_webai_' + tStart`, `index 0`, `type function`), pak `finish_reason: 'tool_calls'`, pak `[DONE]` (`src/race.js:769`–`772`).
- Úspěch: `clearTimeout`, `tFirst`, `tEnd`, `status = 200`, `cb.onOutput(r)`.

Web AI se nepoužije pro kroky s nástroji, pokud není `ZDARMA_RACE_WEBAI_TOOLS=1` (viz oddíl 3). Web AI běží až jako poslední závodník v poolu, s výjimkou tieru `zdarma-unlimited` bez nástrojů s jedinou zprávou.

## 8. Klasifikace selhání a pauzy

### 8.0 Oznámení služby místo odpovědi (`src/notice.js`)

Některé brány zdarma pošlou hlášku o limitu nebo o dobití jako obyčejný text se stavem 200 (30. 12. 2026: „accounts that have not been recharged can only try 10 times“) a appka ji brala jako hotovou práci. `maybe(text)` (`src/notice.js:29` «function maybe(text) {») řekne, jestli text tak ještě může začínat; do té doby runner nevyhraje a kusy drží. `isNotice(text, user)` (`src/notice.js:35` «function isNotice(text, user = '') {») rozhodne na konci: krátký text bez volání nástrojů a bez bloku kódu, který odpovídá některému vzoru `SURE`. Když se uživatel sám ptá na limity, kredit nebo klíče, nic se nezadrží jako hláška. Hláška = runner vypadl (`stats.notices`), pokračují ostatní. Běžná odpověď, která podobně začíná, projde celá, jen o chvíli později. Totéž dělá záložní proxy (kapitola 15). `CZEK_NOTICE=0` vypne.

### 8.1 Mapování důvodu na pauzu (`coolSpec`)

`coolSpec(why, resetMs)` (`src/race.js:115`) vrací `{ ms, why }`. Pořadí podmínek je důležité (první shoda vyhraje):

| Podmínka (kontroluje se shora) | Pauza | Důvod v monitoru | Kotva |
|---|---|---|---|
| `resetMs` > 0 (z `model_cooldown`) | `min(600000, max(15000, resetMs))` | pauza OmniRoute (reset_seconds) | `src/race.js:144` «if (resetMs) return { ms: Math.min(COOL_OMNI_MAX_MS» |
| `isGone` (HTTP 404, nebo HTTP 400 s `GONE_RE`) | 6 h | model zmizel z katalogu | `src/race.js:154` «if (isGone(w)) return» |
| `oznámení služby místo odpovědi` a chce dobít účet | 24 h, celá služba | účet bez dobití nedá žádný model (AIHubMix od 30. 12. 2026: 10 dotazů na zkoušku); `quota.block` vynechá všechny její modely, první odpověď blok zruší | `src/race.js:152` «if (/^oznámení služby/.test(w) && NOTICE.needsTopUp(w))», `src/quota.js:50` «function block(ref, ms)» |
| `oznámení služby místo odpovědi` | 60 min | služba místo odpovědi chtěla dobít kredit nebo přihlásit (viz níže) | `src/race.js:152` «if (/^oznámení služby/.test(w)» |
| HTTP 402, nebo `CREDIT_RE` | 72 h | došly kredity poskytovatele | `src/race.js:157` «if (/^HTTP 402\b/.test(w)» |
| `PROMPT_TOO_BIG_RE` | 10 min | kontext relace pro model moc velký | `src/race.js:158` «if (PROMPT_TOO_BIG_RE.test(w))» |
| `ZEN_ONLY_RE` | 6 h | Zen free funguje jen přímo v OpenCode | `src/race.js:160` «if (ZEN_ONLY_RE.test(w))» |
| `SIGNUP_WALL_RE` | 2 h | limit anonymního účtu (vyžaduje přihlášení) | `src/race.js:161` «if (SIGNUP_WALL_RE.test(w))» |
| `NO_TOOLS_RE` | 60 s | model nepodporuje nástroje | `src/race.js:162` «if (NO_TOOLS_RE.test(w))» |
| `^HTTP 429`, `^HTTP 529`, `rate.?limit`, `limit exceeded`, `daily limit`, `cooling down`, `cooldown`, `quota` (bez rozlišení velikosti) | 90 s | limit poskytovatele | `src/race.js:165` «if (/^HTTP 429» |
| `^bez odpovědi` | 180 s | nezačal odpovídat | `src/race.js:166` «if (/^bez odpovědi/.test(w))» |
| `^uvažování přes limit` | 180 s | uvažování přes limit | `src/race.js:167` «if (/^uvažování přes limit/.test(w))» |
| `jako text` | 60 s | volání nástroje jako text | `src/race.js:170` «if (/jako text/.test(w))» |
| `jen uvažování` | 60 s | odpověď jen z uvažování | `src/race.js:173` «if (/jen uvažování/.test(w))» |
| `^webai (login-required\|captcha)` | 30 min | web AI potřebuje člověka | `src/race.js:150` «if (/^webai (login-required» |
| `^webai limit` | max(60 s, do 00:00 UTC) | limit služby web AI (do resetu) | `src/race.js:151` «if (/^webai limit/.test(w))» |
| cokoli jiného | 60 s | chyba | `src/race.js:174` «return { ms: COOL_ERROR_MS, why: 'chyba' };» |

Regulární výrazy použité v klasifikaci a výběru (doslova):

| Jméno | Výraz | Kotva |
|---|---|---|
| GONE_RE (jen s `HTTP 400`; `HTTP 404` platí bez textu) | `/not available in the active live catalog\|model[_ ]not[_ ]found\|no such model\|unknown model\|model\b.{0,80}\b(does not exist\|not found\|has been (deprecated\|decommissioned\|removed\|retired))/i` | `src/race.js:67` «const GONE_RE = /not available» |
| CREDIT_RE | `/pre-?paid credit\|credit balance\|out of credits?\|insufficient credit/i` | `src/race.js:74` «const CREDIT_RE = /pre-?paid credit» |
| FREE_QUOTA_RE | `/free-models-per-day/i` | `src/race.js:78` «const FREE_QUOTA_RE =» |
| PROMPT_TOO_BIG_RE | `/^HTTP 413\b\|\[413\]\|too large\|prompt (?:is )?(?:too long\|longer than)\|exceeds (?:the )?max(?:imum)? (?:input \|prompt \|context )?length\|context[._ ]length\|maximum context/i` | `src/race.js:47` «const PROMPT_TOO_BIG_RE =» |
| SIGNUP_WALL_RE | `/sign up for free to continue/i` | `src/race.js:86` «const SIGNUP_WALL_RE =» |
| ZEN_ONLY_RE | `/free models work in opencode/i` | `src/race.js:87` «const ZEN_ONLY_RE =» |
| NO_TOOLS_RE | `/needs?\s+tool\s+calling\|none of the configured providers.{0,60}support tools\|does not support (?:tools\|tool[ _-]?call\|function[ _-]?call)\|tool[ _-]?call(?:ing)? is not supported/i` | `src/race.js:88` «const NO_TOOLS_RE =» |
| NO_TOOLS_CLASS_RE | `/none of your available models support tools/i` | `src/race.js:89` «const NO_TOOLS_CLASS_RE =» |
| SMALL_RE | `/flash-?lite\|[-_/]lite\b\|\bnano\b\|[-_/:]mini\b\|[-_/]small\b\|toolcall\|openai-fast\|[-_/:](?:[1-9]\|1\d\|2[0-4])b\b/i` | `src/race.js:34` «const SMALL_RE = /flash-?lite» |
| SCARCE_RE | `/^(openrouter\/.*(:free\|\/free)$\|openrouter\/~\|orcarouter\/\|gemini\/)/i` | `src/race.js:207` «const SCARCE_RE =» |
| hardCharLimit | `/^(?:z-)?pollinations\/openai-fast$/i` → 15500, `/^(?:z-)?groq\//i` → 36000, jinak bez stropu | `src/race.js:43` «return 15500;» |
| třídy (`classOf`) | `/^(?:z-)?openrouter\/.*:free$/i` → `openrouter:free`, `/^(?:z-)?kilo\//i` → `kilo:free`, `/^opencode(?:-zen)?\//i` → `opencode-zen:omni` | `src/race.js:127` «return CLASS_OR_FREE;» |

Pravidla `^webai …` stojí před pravidlem pro limit poskytovatele: za stavem je připojený text služby a slova jako `rate limit` nebo `quota` v něm o délce pauzy nerozhodují.

Délka pauzy v `onFail`: `ms = r.resetMs ? spec.ms : (r.retryAfterMs ?? spec.ms)` (`src/race.js:1088`). `retryAfterMs` se čte jen u stavů 429, 503, 529 z hlavičky `Retry-After` (počet sekund nebo datum; musí být kladné, strop 7 dní, `src/race.js:262`) a nahradí pauzu i směrem dolů.

Navíc od 25. 12. 2026: u modelů `gemini/` znamená 429 s textem „You exceeded your current quota“ nejčastěji limit tokenů za minutu → 45 s `src/race.js:163` «return { ms: COOL_MINUTE_MS, why: 'limit za minutu' };»; 503 s textem o náporu („high demand“, „try again later“) → 20 s `src/race.js:164` «return { ms: COOL_DEMAND_MS, why: 'chvilkový nápor' };». Opakované selhání pauzu zdvojnásobuje jako jinde.

### 8.2 Zvyšování pauzy (`onFail`)

`onFail(r, why)` (`src/race.js:1080`):

1. `noCool = /^webai (blocked-secret|tool-format|prompt-too-long)/` (`src/race.js:1084`): tyto pády neovlivní pauzu služby.
2. `quota = status 429 || resetMs || why začíná 'HTTP 429'` (`src/race.js:1086`); u quota se maže `lag`. Záznam pauzy dostane `quota: true`, který po vypršení pauzy vydrží do výhry, přepsání, nebo dokud model v čele jednou nestihne odpovědět dřív než jiný a na disk se neukládá. Z něj vychází `recovered` v kroku 15 oddílu 3.
3. Pokud není `noCool`:
   - Počítání `n` (`src/race.js:1094`–`1101`) jen když `DEADMEM` (`ZDARMA_RACE_DEADMEM !== '0'`, `src/race.js:154`), není `resetMs`, není `retryAfterMs`, není `FREE_QUOTA_RE` a `spec.ms <= ESCALATE_BAND_MS` (10 min).
   - `n` se zvýší o 1, jen když model není už v pauze (souběžné dotazy na tentýž výpadek se počítají jednou; `src/race.js:1097`). Pak `n = max(1, n)`.
   - `ms = escalatedMs(spec.ms, n) = min(48 h, spec.ms * 2^(min(n-1, 20)))` (`src/race.js:155`, `ESCALATE_CAP_MS` = 48 h, `src/race.js:152`). Příklad: základ 60 s → 60 s, 120 s, 240 s, … až 48 h.
   - Výjimka: 429 s textem `BUSY_RE` („Provider returned error“, „rate-limited upstream“, dočasné přetížení) = zdroj je chvíli plný, ne vyčerpaný limit; pauza neroste nad 10 min `src/race.js:1296` «ms = quota && BUSY_RE.test(String(why))».
   - `cool.set(model, { until: now + ms, why, quota?, n })`.
   - `tooBig`: pokud `size > 12000` a `PROMPT_TOO_BIG_RE`, nastaví se `tooBig = min(prev, floor(size * 0.9))` (`src/race.js:1103`).
   - `noTools`: pokud je `hasTools` a `NO_TOOLS_RE`, `noTools` na 24 h (`NO_TOOLS_TTL_MS`). Pokud je důvod `NO_TOOLS_CLASS_RE` a poskytovatel `freellmapi`, `noToolsClass` na 30 min (`src/race.js:1106`–`1108`).
   - `saveMemo()`.
4. `setRunner(… 'vypadl: ' + why)`, log `závod: <model> vypadl (<why>)`.
5. Třídové pauzy (`ZDARMA_RACE_FREE_PAUSE !== '0'` vypne všechny tři):
   - HTTP 429 s `free-models-per-day` → celá třída `openrouter:free` do příští půlnoci UTC (`nextUtcMidnight`, `src/race.js:70`). Log `závod: OpenRouter free-models-per-day (limit účtu) → …`.
   - `ZEN_ONLY_RE` u třídy `opencode-zen:omni` → 6 h (`src/race.js:1127`).
   - HTTP 429 `SIGNUP_WALL_RE` u třídy `kilo:free` → 2 h (`src/race.js:1137`).
6. Náhrada (viz 5.3).
7. `decide()`.

`onBroken` (`src/race.js:1157`): pauza 60 s s důvodem `přerušil odpověď`.

### 8.4 Kdo se neozývá (`heard`)

U každého modelu se pamatuje posledních 20 startů: jak dlouho čekal a jestli se ozval (vypadlí s jinou chybou se nepočítají). Průměrné čekání na jednu odpověď `(8 + součet s) / (1 + odpovědi)` nad 30 s a aspoň 3 starty → model je na 30 min odložený, při opakování dvojnásobek, nejvýš 6 h `src/race.js:548` «const heard = new Map();». Odložený model neztratí místo v tieru, ale nezávodí, nečeká se na něj a ve frontě je až za ostatními (`lagging` ho zahrnuje). Změna klíčů paměť smaže. Důvod (záznam 20.–24. 12. 2026): `nvidia/z-ai/glm-5.3-flash` 75 startů a žádná odpověď, `zai/glm-4.7-flash` 55 a 2. Vypínač `ZDARMA_RACE_MUTE=0`. Model, který při zrušení právě pracoval (5.5), se nepočítá, a u volání, které přišlo celé najednou, se od čekání odečte doba psaní `src/race.js:554` «const waitMs = (r) =>».

### 8.3 Pauzy OmniRoute

`cooldownResetMs(err)` (`src/race.js:250`) přečte `error.code === 'model_cooldown'` a `reset_seconds` (kladné číslo). Pak se použije v `coolSpec` (oddíl 8.1).

## 9. Paměť závodu na disku a kontrola klíčů

- Soubor `race-memo.json` v `DATA()` (`src/main.js:689` «memoFile: path.join(DATA(), 'race-memo.json')»). Zapisuje se s odkladem 500 ms (`src/race.js:832`). Obsah: `{ at, models: { <model>: { until, why, n? } }, classes?, noTools?, tooBig?, keys? }` (`src/race.js:823`). Z `models` se ukládají jen záznamy s `until > now` nebo `n > 0`. `lag`, `noToolsClass`, `sticky` a `avoid` jsou jen v paměti.
- Načtení při vytvoření proxy (`src/race.js:834`–`859`), jen když `DEADMEM`: `keys`; třídy a `noTools` jen s `until > now`; `tooBig` jen když `at` chybí nebo je mladší než 24 h; model se zahodí, pokud jeho pauza vypršela před víc než 48 h.
- `keysSig`: otisk klíčů z `main.js` (SHA-256 z JSON seznamu `providers` (id, klíč, zapnuto) a `customProviders` (id, klíč, baseUrl), prvních 16 znaků hex, `src/main.js:691` «keysSig: () =>»). `checkKeys()` (`src/race.js:868`) běží u každého chat dotazu, ne při startu. První hodnota se jen zapamatuje; při pozdější změně se vymažou `cool`, `coolClass`, `lag`, `tooBig`, `noTools`, `noToolsClass` (`src/race.js:874`), log `závod: klíče se změnily → vyřazené modely se zkusí znovu`.
- Vítěz vynuluje paměť modelu: `cool.delete` a `saveMemo` v `commit` (`src/race.js:971`–`972`).
- `ZDARMA_RACE_DEADMEM=0` vypne počítání `n`, čtení i zápis `race-memo.json`; pauzy v paměti platí dál.
- `isNoTools(m)` je pravda, když má model platný záznam v `noTools` (24 h), nebo jeho poskytovatel (část před prvním `/` bez `z-`, malými písmeny) záznam v `noToolsClass` (30 min); prošlé záznamy se při dotazu smažou (`src/race.js:443`). `cooling(m)` je pravda při platné pauze modelu nebo jeho třídy (`src/race.js:794`).

Soubor `race-ttft.json` (`src/main.js:620`): `{ at, ttft: { <model>: [ms, …] }, heard, lite }` (`heard` viz 8.4, `lite` = počet startů Flash-Lite dnes), posledních 10 měření na model (`src/race.js:476`, `src/race.js:490`). Při `ZDARMA_RACE_TTFT=0` se nezapisuje a nečte.

## 10. Přímé přeposlání (`forward`) a chybové hlášky

`forward(req, res, body, tr, chat, backup, bare)` (`src/race.js:541`) přepošle požadavek na `t = o.target() || (chat && o.warm ? o.warm() : null)` (`src/race.js:544`). Bez cíle `502` s tělem `{"error":{"message":"OmniRoute neběží"}}` (`src/race.js:546`). `o.warm` je záložní proxy `src/proxy.js` během rychlého startu (`src/main.js:670` «warm: () => (omniWarming && proxy.port»), viz `15-poskytovatele-a-zaloha.md`. `o.target()` je adresa OmniRoute, jen když je `ready`.

Postup:

1. U chat dotazu bez `bare` a jen proti `o.target()` se zprávy projdou `carryReasoning(j.messages, j.model)` (oddíl 12) (`src/race.js:551`).
2. S tělem: hlavičky `upHeaders(req, host, { content-length })`, u chat nebo záznamu navíc `accept-encoding: identity` (`src/race.js:553`). Bez těla (nechatové cesty): hlavičky klienta s přepsaným `host` a tělo se rourou přepošle (`req.pipe(up)`). Se záznamem se zapíše runner `tr.fallback || tr.combo` ve stavu `čeká`.
3. Když `(tr || chat)`, stav `>= 400`, obsah není `event-stream` a `content-encoding` neodpovídá `/gzip|br|deflate/i`, tělo se přečte (nejvýš asi 64 KB, `src/race.js:563`):
   - Pokud se tělo kvůli úvahám změnilo a `noteRefusal(model, status, raw)` vrátí true, pošle se znovu původní tělo přes `forward(…, bare = true)`, log `<combo> odmítl předchozí úvahy (HTTP <status>) → znovu bez nich` (`src/race.js:568`).
   - Pokud `!backup && chat && status == 429`, tělo odpovídá `/all targets were skipped|model_cooldown/i`, `isUnited(route)` (`route = resolveTier(combo) || combo`) a existuje combo `zdarma-max`, přepošle se dotaz s `model: 'zdarma-max'` a `backup = true`, log `závod: všechny trasy <route> dočasně nedostupné → zdarma-max` (`src/race.js:569`–`575`).
   - Jinak `friendlyNoQuota(status, raw, combo, keyed, t)` (`src/race.js:370`); `keyed = o.keyedCount ? o.keyedCount() : 1`. `msg` = `error.message || message || raw` z těla, mezery sloučené. Pravidla v tomto pořadí, jinak `null` a jde původní tělo:
     - 403 nebo 402 a `/token quota is not enough|token remain quota|need quota:|remain(?:ing)?\s+quota|insufficient.{0,24}(?:balance|funds)/i`: `type: czek_paid_balance`, klíč `race.paidBalance`; částky z `/remain(?:ing)?\s+quota\s*[:=]\s*[$＄]?\s*([0-9]+(?:\.[0-9]+)?)|need\s+quota\s*[:=]\s*[$＄]?\s*([0-9]+(?:\.[0-9]+)?)/gi` (chybějící je `?`); tělo má i `remaining` a `needed`.
     - 429 nebo 529 a `/overloaded|temporarily unavailable/i`: `type: czek_provider_overloaded`, klíč `race.overloaded`.
     - 429 nebo 529 a `/rate.?limited upstream|upstream_provider/i` (v `msg` nebo v celém těle): `type: czek_provider_upstream`, klíč `race.upstream`; `orig` je `error.metadata.raw`, pokud výrazu odpovídá, jinak `msg`.
     - stav 402 nebo 429, nebo (jakýkoli stav) `msg` odpovídá `/cooling down|rate.?limit|quota|too many requests|credits?|insufficient|exhausted|sign up/i`: `type: czek_no_free_quota`, klíč `race.noQuota` (`keyed > 0`) nebo `race.noQuotaNoKeys`; `{wait}` je `race.noQuotaWait` s `ceil(reset_seconds / 60)`, jinak prázdné (`src/race.js:392`).
   - Tvar těla: `{"error":{"message":…,"type":…,"code":<status>,"original":<msg do 300 znaků>}}`; `{orig}` v textu je nejvýš 160 znaků; `{combo}` bez comba je `model` (placené), jinak `tier`.
   - Odpověď: stejný status, `content-type: application/json`, `content-length`, případně `retry-after` z OmniRoute (`src/race.js:580`). Do záznamu `HTTP <status> <tělo do 300 znaků>`.
4. Úspěšná odpověď: `res.writeHead(status, headers)` přímo z OmniRoute (`src/race.js:587`). Bez trace jen `pipe`. Trace s komprimovanou odpovědí se nezaznamená.
5. Trace: SSE se parsuje po událostech (`parseData`), jiná odpověď se skládá do 5 MB (`src/race.js:607`). Po `end` se složí `assemble(objs)` (`src/callLog.js:20`) a zapíše `finishTrace`. `ttftMs` = první smysluplná událost. Hlavičky `x-omniroute-model` a `x-omniroute-provider` jdou do `upstream.model` a `upstream.provider`.
6. Zrušení klientem (`res.once('close')`): zničí spojení na OmniRoute, záznam `zrušeno klientem (OpenCode)` (`src/race.js:623`).
7. Chyba spojení na OmniRoute: `502` s `{"error":{"message":"OmniRoute: <message>"}}` (`src/race.js:620`).

Texty (česky; anglická varianta vedle) z `src/i18n.js`:

- `race.noQuota` (`src/i18n.js:1018`): `Free modely tieru {combo} mají teď vyčerpaný limit{wait}. Zkus to za chvíli znovu, nebo přidej další vlastní free klíče: menu czek-ai → Průvodce klíči. (OmniRoute: {orig})`
- `race.noQuotaNoKeys` (`src/i18n.js:1019`): `Free modely bez klíče mají teď vyčerpaný limit – sdílí ho všichni na stejné síti (celá třída){wait}. Založ si vlastní free klíče, limit pak máš jen pro sebe: menu czek-ai → Průvodce klíči (2–3 minuty na klíč). (OmniRoute: {orig})`
- `race.noQuotaWait` (`src/i18n.js:1020`): ` (uvolní se asi za {min} min)`
- `race.overloaded` (`src/i18n.js:1021`): `Poskytovatel {combo} je teď dočasně přetížený – není to limit vašeho účtu, tak klíče řešit nemusíte. Zkuste to za pár minut znovu; appka mezitím zkusí jiné modely. (Poskytovatel: {orig})`
- `race.upstream` (`src/i18n.js:1022`): `Poskytovatel {combo} má teď zrovna dočasně omezený sdílený zdroj (upstream) – model je zdravý, není to limit vašeho účtu, tak klíče řešit nemusíte. Zkuste to za chvíli znovu; appka mezitím zkusí jiné modely. (Poskytovatel: {orig})`
- `race.paidBalance` (`src/i18n.js:1023`): `Nedostatečný zůstatek na placeném API účtu pro {combo}{amounts}. Dobij kredit u poskytovatele nebo přepni na jiný model. ({orig})`
- `race.paidBalanceAmounts` (`src/i18n.js:1024`): ` (zbývá {remain}, potřeba {need})`

## 11. Věrnost vítězi, zaseknutí, řazení

Konverzace se identifikuje klíčem `convKey(body)` (`src/race.js:222`): `sha1(model + '\n' + první uživatelská zpráva, max 20000 znaků)`. Používá se jen u kroků s nástroji (`conv = STICKY && cand.length && tools ? convKey(body) : null`, `src/race.js:1402`).

- Sticky: po commitu `sticky.set(conv, { model, at })` (`src/race.js:979`). Výjimka: `strongOnly(body) && smallFor(winner)` (malý model v silném tieru se neusazuje). Max 300 záznamů (`STICKY_MAX`, `src/race.js:200`). Platnost 30 min (`STICKY_MS`, `src/race.js:199`, kontrola `src/race.js:1411`).
- Kvalitní režim (Max, Code): konverzaci vede model, který udělal minulý krok (`kept`) `src/race.js:1654` «let kept = false;», dokud není v pauze, mlčící ani v `avoid`, není malý vedle silnějšího, v oboru není o víc než jedno pásmo horší, nemá malý denní limit (když ho nemá první v pořadí) a jeho odhad na dokončení úkolu (`taskCost`; nezměřený 2 × čekání) je nejvýš 2,5násobek nejlepšího z prvních `n`. Po obnovení limitu prvního modelu se nezměřené modely vracejí k němu, změřené zůstávají. Vedoucí dostane náskok `max(1500, hedgeFor)` místo pevných 1,5 s. Důvod: 25. 12. 2026 se v jednom chatu střídaly dva stejně dobré modely a přepisovaly si práci (89 kroků, 12 z 15 testů; každý sám 7 a 11 kroků, 15 z 15). Vypínač `ZDARMA_RACE_KEEP=0`.
- Handler (před voláním `race`) dá vítěze minulého kroku na začátek fronty, pokud není `preferHead`, model není v `avoid`, je ve `front` na jiném místě než prvním, a jeho pásmo v oboru není horší než prvního (`src/race.js:1414`–`1417`). Počítadlo `stats.sticky`.
- Zaseknutí: `repeatedToolResult(messages)` (`src/race.js:205`) jde od konce; krok je zpráva `assistant`, za kterou následovala `tool` zpráva (bere se poslední z nich), a zpráva `user` procházení ukončí. Potřebuje 2 kroky s neprázdným a shodným výsledkem a zároveň shodné volání (JSON seznamu `[název, argumenty]`), nebo výsledek, jehož prvních 400 znaků odpovídá `/\b(fail(ed|s)?|error|invalid|not valid|required|blocked|not found|cannot|unknown)\b/i`. Když platí a konverzace má sticky model: sticky se smaže, model jde na 60 min do `avoid` (nejvýš 300 záznamů), `stats.unstuck++`, log `závod: <model> opakuje stejný výsledek nástroje → jiný model`. Jinak se sticky starší 30 min smaže. Model z `avoid` jde na konec fronty, pokud má víc než 2 položky, i v dalších krocích po dobu 60 min (`src/race.js:1412`).
- Pořadí fronty podle měření (`ttftMedian`, `src/race.js:461`): medián z posledních měření, u méně než 3 měření `Infinity` (pořadí tieru).
- Mlčící (lag): viz oddíl 5.6.
- Vzácní poskytovatelé: oddíly 5.1 a 5.2 (`isScarce`).

### Záchranář z minulého kroku (`rescue`)

Vyhrál-li krok model spuštěný pozdě (eskalací, nebo jako náhrada za vypadlého víc než 0,5 s po `hedge`), odpověděl první a někdo dřív spuštěný pořád mlčel, uloží se pro konverzaci do `rescue` (`src/race.js:1131` «if (RESCUE && conv) {»; nejvýš 300 konverzací, platnost `STICKY_MS`). V dalším kroku startuje s čekajícími závodníky po `hedge` (při `hedge = 0` hned), ne až po `ESCALATE_MS`. Model s malým denním limitem (`isScarce`) startuje až po `RESCUE_SCARCE_MS` = 3000 ms (`src/race.js:267` «const RESCUE_SCARCE_MS = 3000;»), ať se nečerpá v krocích, které vedoucí stihne sám; vypadne-li některý závodník dřív, nastoupí hned místo něj. Když už někdo odpovídá, nestartuje. Pořadí, a tím přednost silnějších (GRACE), se nemění; model v pauze nebo v `avoid` se nepoužije. Paměť se smaže, až vedoucí zvládne `RESCUE_KEEP` = 3 kroky po sobě bez něj: přetížený model odpoví jednou včas a pak zase mlčí. Důvod: ve skutečných bězích 24. a 25. 12. 2026 šlo po sobě několik kroků po 9–11 s, protože se v každém znovu 6 s čekalo na tytéž mlčící modely. `ZDARMA_RACE_RESCUE=0` vypne. Test `test/race-rescue.js`.

## 12. Úvahy modelu (`src/reasoning.js`)

OpenCode posílá v každém dotazu předchozí úvahy (`reasoning_content`). OmniRoute je u kroků s nástroji u většiny poskytovatelů smaže. `carryReasoning(messages, model)` (`src/reasoning.js:30`) je přesune do pole, které poskytovatel přečte. Původní pole nemění (vrací nové pole).

Způsob podle modelu, `wayFor(model)` (`src/reasoning.js:20`), v tomto pořadí:

1. Vypnuto `CZEK_REASONING_BACK=0` (`src/reasoning.js:12`), nebo model už jednou odmítl (`refused`), nebo `OMNI_KEEPS` (`deepseek|kimi|qwq|qwen.*think|glm.*think|mimo[-.]?v\d`, `src/reasoning.js:14`): `null`, nic se nemění.
2. `openrouter/` nebo `kilo/` (volitelně `z-` a `kilo-gateway`): `details`, pokud není `CLOSED` (`\/(?:~?anthropic|x-ai)\/|\/~?openai\/(?!gpt-oss)|gemini`, `src/reasoning.js:16`). Pak zpráva dostane `reasoning_details: [{ type: 'reasoning.text', text, index: 0 }]` (`src/reasoning.js:39`) a `reasoning_content`/`reasoning` se odstraní.
3. `nvidia/…nemotron-3`: `think`. Obsah se změní na `<think>\n<text>\n</think>\n<původní obsah nebo prázdno>` (`src/reasoning.js:42`). Pokud `content` není řetězec, zpráva se nemění.
4. `zai/`: `block`. Obsah se změní na pole `[{ type: 'thinking', thinking: text, signature: 'czek-ai' }, …]`; za ním neprázdný textový obsah jako `{ type: 'text' }`, nebo dosavadní pole částí (`src/race.js:634` volá, úprava `src/reasoning.js:46` «content: [{ type: 'thinking'»).
5. Jinak `null`.

Zpráva se mění jen pokud má `role: assistant`, nemá `reasoning_details` a má neprázdnou úvahu (`src/reasoning.js:35`–`37`). Pokud se nic nezměnilo, vrátí se původní pole.

`noteRefusal(model, status, text)` (`src/reasoning.js:52`): pokud status je 400 nebo 422, `wayFor` není null a tělo odpovědi obsahuje `reasoning|thinking|signature|<think>`, model se přidá do `refused` a vrátí true. Od té doby se mu úvahy pro tento běh neposílají. Volá se v runneru (`src/race.js:653`) a v `forward` (`src/race.js:568`), kde se dotaz pošle znovu bez úvah.

### 12.1 Historie pro Gemini

OmniRoute volání nástroje bez podpisu (`thought_signature`) z historie pro Gemini vynechá a nechá jen text výsledku (`or:open-sse/translator/request/openai-to-gemini.ts:510` «signaturelessToolCallMode === "context"»). Podpis má jen první volání, které v kroku udělal sám Gemini; druhé a další souběžné volání a všechny kroky jiných modelů ho nemají. `withCallNotes(messages, model)` `src/geminiHistory.js:29` «function withCallNotes(messages, model) {» proto u modelů `gemini/…` před takový výsledek připíše `(Earlier step: <co volání udělalo>. Result:)`. Bez poznámky Gemini na otázku, který příkaz dal nejlepší výsledek, neodpověděl ani jednou ze 6, s ní pokaždé. Volá se na stejných místech jako `carryReasoning`. Vypínač `CZEK_GEMINI_HISTORY=0`.

Pozn.: `carryReasoning` se volá v `runner` (`src/race.js:634`) a v `forward` jen při `chat && !bare` a `t === o.target()` (`src/race.js:551`).

## 13. Obrázky (`src/vision.js`)

Před závodem (`src/race.js:1310`) se obrázky ve zprávách (`type` `image_url`, `input_image` nebo `image`, `src/vision.js:18`) nahradí textem:

1. Pracovní složka: `/Working directory:\s*(.+)/` v systémových zprávách (`src/vision.js:31`). Pokud existuje na disku, obrázek `data:image/…;base64` se uloží do `<složka>/.czek/obrazky/obrazek-<sha1 URL, 12 znaků>.<přípona>` (`src/vision.js:55`, `src/vision.js:74`), jinak do `o.imageDir()` (v appce `<DATA>/obrazky`) nebo `os.tmpdir()`. Existující soubor se nepřepisuje. Přípony: `jpeg` → `jpg`, `svg+xml` → `svg` (`src/vision.js:41`).
2. Popis: cache podle otisku v paměti (max 500, `src/vision.js:88`) nebo soubor `<obrázek>.txt` (JSON `{ text, model }`). Jinak `o.describe([url], USER_IMAGE_PROMPT)` (`src/vision.js:84`). Souběžné dotazy na stejný obrázek sdílejí jeden dotaz (`inflight`).
3. Text, který model uvidí (`src/vision.js:91`–`93`):
   - s popisem: `[Image from the user, <kde>. Your model cannot see images, so a vision model (<model>) describes it: <popis>]`,
   - bez popisu: `[Image from the user, <kde>. A description could not be obtained (<důvod do 200 znaků, jinak no vision model>). Use the file directly if the task needs it, and tell the user you could not see it.]`,
   - `<kde>` je `saved as "<cesta>" (<bajty> bytes, <přípona>)`; bez souboru `could not be saved` (data URL) nebo `at <URL do 200 znaků>`.
4. Prompt pro vidění `USER_IMAGE_PROMPT` (`src/vision.js:15`), doslova: `A software developer who cannot see this image needs it described precisely. Say what it shows; for a picture or character: subject, pose, style, line work, main colors (hex if you can); for a screenshot of an app: every visible panel, list, button and text, and every problem (overlapping elements, cut-off or unreadable text, tiny or empty lists, error messages). Copy any visible text exactly. Be concrete and complete, no preamble.`
5. Hlášení OpenCode `ERROR: Cannot read "<soubor>" (this model does not support image input). Inform the user.` (`src/vision.js:13`) se ze zprávy odstraní, jen když: zpráva je `user`, má právě jeden obrázek, ten se uložil nebo má popis, právě jedna textová část je celá tímto hlášením a případné `filename` obrázku souhlasí se jménem v hlášení (`src/vision.js:100`–`108`).

Vidění pro `look`, `/czek/vision` i obrázky uživatele dělá `visionDescribe` (`src/main.js:477` «async function visionDescribe»): modely OmniRoute s obrazovým vstupem seřazené podle `VISION_PREF`, nejvýš 5 pokusů, `max_tokens: 2000`, limit 30 s na pokus; po chybné odpovědi pauza modelu 10 min, po výjimce 5 min.

## 14. Záznam volání (`src/callLog.js`)

`onCall(rec)` (`src/main.js:681` «onCall: (rec) =>») volá `chatModels.record(rec)` a `callLog.record(rec)`. Záznam vzniká jen s `o.onCall` a JSON tělem a uzavírá ho jednou `finishTrace` (`src/race.js:525`), i při chybě nebo zrušení. `newTrace` (`src/race.js:516`): `id` = `Date.now()` v base36 + `-` + pořadí v base36, `t`, `path`, `kind` (`agent` s nástroji, jinak `bez nástrojů`), `combo`, `params` (tělo bez `messages` a `tools`), `headers` bez `authorization`, `cookie`, `x-api-key`, `api-key`, `messages`, `tools`. Při uzavření přibývá `totalMs` a podle cesty `race` `{n, pool, tried, winner, rank, fallback?, stalled?, doomLoop?}`, `runners` `[{model, rank, startMs, ttftMs, endMs, status, why, aborted, won, partial?}]` (`partial` u poražených: text a uvažování do 1500 znaků, jména nástrojů), `response`, `ttftMs`, `upstream`, `error`.

- Soubory v `logs/calls/`: `YYYY-MM-DD.jsonl` (řádek = volání, zprávy jen jako otisky `msgs`), `YYYY-MM-DD.msgs.jsonl` (`{ h, m }`, každá zpráva jednou za den), `YYYY-MM-DD.tools.jsonl` (`{ h, tools }`, definice nástrojů jednou za den). Otisk je sha1 zkrácený na 16 znaků (`src/callLog.js:16`).
- Limit dne: `maxDayBytes` = 2 GB (`src/callLog.js:62`). Nad limit se zapisují jen metadata a text odpovědi se ořeže na 500 znaků (`src/callLog.js:145`, `src/callLog.js:157`).
- Uchování: 7 dní (`src/callLog.js:61`), mazání starých souborů při `prune()` (`src/callLog.js:87`).
- Paměť `recent`: posledních 300 souhrnů (`src/callLog.js:63`).
- Maskování: `KEY_RES` z `src/fullLog.js` (prefix 6 znaků + `***`) a seznam uložených klíčů (`***klíč***`), seznam se obnovuje každých 60 s (`src/callLog.js:77`–`81`).
- `read(id)` (`src/callLog.js:181`) složí celé volání ze dvou souborů.

`assemble(objs)` (`src/callLog.js:20`) skládá SSE do `{ text, reasoning, toolCalls, finish, usage, model, error, chunks }`. `speed(resp, genMs)` (`src/callLog.js:49`): výstupní tokeny `completion_tokens`, jinak (délka textu + uvažování + JSON volání nástrojů) / 4; tokeny za sekundu jen při `genMs > 200`.

Stav v paměti proxy: `stats` (`src/race.js:529` «const stats = { races: 0»), `active` (běžící dotazy, maže `finishTrace`), `cool`, `coolClass`, `noTools`, `noToolsClass`, `tooBig`, `lag`, `ttftHist`, `sticky`, `avoid`, `bsPending`, `imageCache`. Vrácený objekt: `{ server, stats, active(), cool, coolClass, lag, listen, close }` (`src/race.js:1439`).

## 15. Hlavičky přidané k odpovědi

| Hlavička | Kdy | Obsah | Kotva |
|---|---|---|---|
| `x-czek-race-winner` | vítěz závodu (commit) | jméno vítězného modelu | `src/race.js:1167` «'x-czek-race-winner': w.model» |
| `x-czek-summary: local` | místní shrnutí historie | pevná hodnota | `src/localSummary.js:306` «'x-czek-summary': 'local'» |
| `content-type: text/event-stream` | vítěz závodu | SSE | `src/race.js:1167` «res.writeHead(200, { 'content-type': 'text/event-stream'» |
| `cache-control: no-cache`, `connection: keep-alive` | vítěz závodu | stream | `src/race.js:1167` «'cache-control': 'no-cache', connection: 'keep-alive'» |
| `retry-after` | chyba limitu (přeposlání nebo hláška) | z OmniRoute / Retry-After | `src/race.js:692` «'retry-after': wait» |
| `content-type: application/json` | chyby z proxy | JSON | `src/race.js:692` «res.writeHead(r.statusCode, { 'content-type'» |
| hlavičky OmniRoute | přeposlání | beze změny | `src/race.js:699` «res.writeHead(r.statusCode, r.headers);» |
| `x-omniroute-model` | čtení v trace | jen čtení, nevrací se klientovi | `src/race.js:726` «model: r.headers['x-omniroute-model']» |
| `x-czek-session` | zahozena při přeposlání s tělem | u nechatových cest bez těla se přeposílá | `src/race.js:407` «delete h['x-czek-session'];» |

## 16. Konstanty

| Jméno | Hodnota | Jednotka | Význam | Kotva |
|---|---|---|---|---|
| GRACE_MS | 2500 | ms | čekání na silnějšího závodníka, když vyhrál slabší | `src/race.js:29` «const GRACE_MS = 2500;» |
| GRACE_SMALL_MS | 12000 | ms | čekání na silný model, když vyhrál malý v tieru Max/Code; ozve-li se mezitím silný, běžící čekání se zkrátí na jeho vlastní (GRACE) | `src/race.js:37` «const GRACE_SMALL_MS = 12000;» |
| GRACE_SKILL_MS | 6000 | ms | čekání na model lepší v oboru | `src/race.js:38` «const GRACE_SKILL_MS = 6000;» |
| hardCharLimit pollinations/openai-fast | 15500 | znaky | strop délky dotazu | `src/race.js:43` «return 15500;» |
| hardCharLimit groq | 36000 | znaky | strop délky dotazu | `src/race.js:44` «return 36000;» |
| WEBAI_MS | 120000 | ms | strop čekání na web AI | `src/race.js:48` «const WEBAI_MS = 120000;» |
| FIRST_OUTPUT_MS | 45000 | ms | bez první odpovědi (i bez obsahu) se závodník vzdá | `src/race.js:49` «const FIRST_OUTPUT_MS = 45000;» |
| RESERVE | 4 | modely | kandidáti navíc nad závodníky (`n + 4`) | `src/race.js:50` «const RESERVE = 4;» |
| COOL_LIMIT_MS | 90000 | ms | pauza při limitu poskytovatele | `src/race.js:51` «const COOL_LIMIT_MS = 90000;» |
| COOL_ERROR_MS | 60000 | ms | pauza při chybě, přerušení a textu nástroje | `src/race.js:60` «const COOL_ERROR_MS = 60000;» |
| COOL_HANG_MS | 180000 | ms | pauza po visení a zmlknutí vítěze | `src/race.js:61` «const COOL_HANG_MS = 180000;» |
| COOL_TOO_LARGE_MS | 600000 | ms | pauza při 413 (příliš dlouhý kontext) a horní hranice pásma eskalace | `src/race.js:62` «const COOL_TOO_LARGE_MS = 10 * 60000;» |
| COOL_GONE_MS | 21600000 | ms | pauza modelu, který zmizel z katalogu (6 h) | `src/race.js:66` «const COOL_GONE_MS = 6 * 3600000;» |
| COOL_CREDIT_MS | 259200000 | ms | pauza při došlých kreditech (72 h) | `src/race.js:72` «const COOL_CREDIT_MS = 72 * 3600000;» |
| COOL_DOOMLOOP_MS | 600000 | ms | pauza po zacyklení textu | `src/race.js:95` «const COOL_DOOMLOOP_MS = 10 * 60000;» |
| COOL_SIGNUP_MS | 7200000 | ms | pauza třídy kilo:free při anonymní zdi (2 h) | `src/race.js:120` «const COOL_SIGNUP_MS = 2 * 3600000;» |
| COOL_ZEN_OMNI_MS | 21600000 | ms | pauza třídy opencode-zen:omni (6 h) | `src/race.js:121` «const COOL_ZEN_OMNI_MS = 6 * 3600000;» |
| COOL_OMNI_MIN_MS | 15000 | ms | nejkratší pauza z reset_seconds OmniRoute | `src/race.js:135` «const COOL_OMNI_MIN_MS = 15000;» |
| COOL_OMNI_MAX_MS | 600000 | ms | nejdelší pauza z reset_seconds OmniRoute | `src/race.js:136` «const COOL_OMNI_MAX_MS = 10 * 60000;» |
| NO_TOOLS_CLASS_TTL_MS | 1800000 | ms | pauza FreeLLMAPI bez modelu s nástroji (30 min) | `src/race.js:90` «const NO_TOOLS_CLASS_TTL_MS = 30 * 60000;» |
| NO_TOOLS_TTL_MS | 86400000 | ms | paměť, že model nezvládá nástroje (24 h) | `src/race.js:512` «const NO_TOOLS_TTL_MS = 24 * 3600000;» |
| ESCALATE_CAP_MS | 172800000 | ms | strop gradace pauzy (48 h) | `src/race.js:184` «const ESCALATE_CAP_MS = 48 * 3600000;» |
| ESCALATE_BAND_MS | = COOL_TOO_LARGE_MS | ms | okna nad touto hodnotou se negradují | `src/race.js:185` «const ESCALATE_BAND_MS = COOL_TOO_LARGE_MS;» |
| HEDGE_DEFAULT_MS | 3000 | ms | odstup, když je vypnuto studené párování (`COLDPAR=0`) | `src/race.js:236` «const HEDGE_DEFAULT_MS = 3000;» |
| HEDGE_MIN_MS | 2000 | ms | nejmenší odstup druhého závodníka | `src/race.js:237` «const HEDGE_MIN_MS = 2000;» |
| HEDGE_MAX_MS | 6000 | ms | největší odstup druhého závodníka | `src/race.js:238` «const HEDGE_MAX_MS = 6000;» |
| qualityHeadStartMs (výchozí) | 1500 | ms | odstup závodníků u kvalitního režimu (`qualityFirst`/`preferHead`), když vedoucí ještě nemá 3 měření | `src/race.js:1357` «const hedge = pace + (n >= 2 ?» |
| STAGGER | 3000 | ms | rozestup dalších záloh ověřeného vedoucího | `src/race.js:486` «const ONEBYONE = process.env» |
| PACE_MS | 8000 | ms | nejdelší čekání na uvolnění minutového limitu vedoucího | `src/race.js:486` «const ONEBYONE = process.env» |
| ESCALATE_MS | 4000 | ms | po této době bez odpovědi přibude náhradník | `src/race.js:247` «const ESCALATE_MS = 4000;» |
| ESCALATE_MAX | 3 | tahy | nejvýš přidaných náhradníků | `src/race.js:248` «const ESCALATE_MAX = 3;» |
| WAVE2_N_DEFAULT | 6 | modely | počet modelů druhé vlny | `src/race.js:257` «const WAVE2_N_DEFAULT = 6;» |
| STICKY_MS | 1800000 | ms | platnost věrnosti vítězi (30 min) | `src/race.js:258` «const STICKY_MS = 30 * 60000;» |
| STICKY_MAX | 300 | záznamy | max konverzací ve sticky a avoid | `src/race.js:259` «const STICKY_MAX = 300;» |
| AVOID_MS | 3600000 | ms | odsunutí zaseknutého vítěze (60 min) | `src/race.js:260` «const AVOID_MS = 60 * 60000;» |
| LAG_AFTER | 3 | závody | kolikrát za sebou mlčel, než jde na LAG_MS | `src/race.js:332` «const LAG_AFTER = 3;» |
| LAG_MS | 600000 | ms | odsunutí mlčícího modelu (10 min) | `src/race.js:333` «const LAG_MS = 10 * 60000;» |
| WORK_GAP_MS | 12000 | ms | jak dlouho smí být ticho mezi úvahami pracujícího vedoucího | `src/race.js:230` «const WORK_GAP_MS = 12000;» |
| WORK_MAX_MS | 60000 | ms | nejdelší čekání na pracujícího vedoucího | `src/race.js:231` «const WORK_MAX_MS = 60000;» |
| WORK_WEAK_MS | 150000 | ms | totéž, když hotovou odpověď má jen neověřený model; o tolik delší je pak i strop uvažování ověřeného | `src/race.js:234` «const WORK_WEAK_MS = 150000;» |
| WORK_BACKUP_MS | 20000 | ms | kdy se k pracujícímu vedoucímu spustí záloha | `src/race.js:235` «const WORK_BACKUP_MS = 20000;» |
| STALL_MS | 90000 | ms | bez dat od vítěze → přerušení | `src/race.js:336` «const STALL_MS = 90000;» |
| SMALL_RE | (regulární výraz) | - | pozná malý model podle názvu | `src/race.js:34` «const SMALL_RE = /flash-?lite» |
| STRONG_TIERS | `/^zdarma-(?:max\|high)$/` | - | tiery, kde malé modely jsou jen záchrana | `src/race.js:36` «const STRONG_TIERS = /^zdarma-(?:max» |
| SCARCE_RE | (regulární výraz) | - | poskytovatelé s malým denním limitem | `src/race.js:207` «const SCARCE_RE = /^(openrouter» |
| DOOM_LOOP_RE | `/(.{6,80}?)\1{5,}$/` | - | opakovaná sekvence (zacyklení) | `src/race.js:94` «const DOOM_LOOP_RE = /(.{6,80}?)\1{5,}$/;» |
| doom: min. délka | 96 | znaky | min. délka opakování, `tail` 600 znaků | `src/race.js:97` «if (!text || text.length < 96) return false;» |
| MAX_REASONING | FIRST × 2 = 90000 | ms | strop čekání na obsah při uvažování | `src/race.js:474` «const MAX_REASONING = o.maxReasoningMs ?? FIRST * 2;» |
| tooBig prah velikosti | 12000 | znaky | nad touto velikostí se zapamatuje strop 90 % | `src/race.js:1300` «if (size > 12000 && PROMPT_TOO_BIG_RE» |
| TTFT min. měření | 3 | měření | pod tímto počtem je TTFT neplatné | `src/race.js:534` «if (!h || h.length < 3) return Infinity;» |
| TTFT paměť | 10 | měření | max. počet měření na model | `src/race.js:1271` «if (h.length > 10) h.shift(); ttftHist.set» |
| stats.lastMs | 50 | záznamy | délka historie časů závodů | `src/race.js:1164` «if (stats.lastMs.length > 50) stats.lastMs.shift();» |
| debounce zápisu paměti | 500 | ms | paměť selhání | `src/race.js:1239` «}, 500);» |
| debounce zápisu TTFT | 500 | ms | `race-ttft.json` | `src/race.js:590` «ttftTimer = setTimeout(writeTtft, 500);» |
| hranice odpovědi tool text | 600 | znaky | okno pro hledání volání nástroje v uvažování a zacyklení | `src/race.js:790` «r.reasonTail = reasonText.slice(-600);» |
| hranice TTFT odstup faktor | 1,5 | násobek | odstup = p75 × 1,5 | `src/race.js:613` «return Math.max(HEDGE_MIN_MS, Math.min(HEDGE_MAX_MS» |
| TTFT záměna faktor | 2 | násobek | záměna jen když náhradník je aspoň 2× rychlejší | `src/race.js:1618` «if (best !== null && bmed * 2 <= fmed) {» |
| odhad tokenů | 3,2 | znaky/token | `inputTokens = len / 3.2` | `src/race.js:1555` «const inputTokens = Math.ceil(len / 3.2);» |
| max. tělo chyby | 65536 | bajty | čtení těla chyby z OmniRoute | `src/race.js:675` «if (raw.length < 65536) raw += c;» |
| max. tělo odpovědi trace | 5242880 | bajty | 5 MB, jinak se nezaznamená text | `src/race.js:719` «else if (raw.length < 5 * 1024 * 1024) raw += c;» |
| délka prvního zadání v `convKey` | 20000 | znaky | část první zprávy uživatele v klíči konverzace | `src/race.js:294` «c.slice(0, 20000)» |
| limit hlášení chyby | 160 / 300 | znaky | délka zprávy v hlášení a v `original` | `src/race.js:453` «const text = t('race.overloaded'» |
| UTC půlnoc | - | - | reset denního limitu OpenRouter | `src/race.js:80` «function nextUtcMidnight(now = Date.now()) {» |
| callLog maxDayBytes | 2147483648 | bajty | denní limit záznamů (2 GB) | `src/callLog.js:64` «this.maxDayBytes = o.maxDayBytes ?? 2 * 1024 ** 3;» |
| callLog retentionDays | 7 | dny | uchování záznamů | `src/callLog.js:63` «this.retentionDays = o.retentionDays ?? 7;» |
| callLog keep | 300 | záznamy | paměť posledních souhrnů | `src/callLog.js:65` «this.keep = o.keep ?? 300;» |
| callLog zkrácení textu | 500 | znaky | text odpovědi nad limitem dne | `src/callLog.js:159` «clip(line.response.text, 500)» |
| vision prompt délka | 435 | znaky | výchozí prompt pro popis obrázku | `src/vision.js:15` «const USER_IMAGE_PROMPT = 'A software developer» |
| vision cache | 500 | záznamy | paměť popisů obrázků | `src/vision.js:91` «{ cache.set(h, d); if (cache.size > 500)» |
| COOL_* z `Retry-After` | nejvýš 604800000 | ms | strop pauzy z hlavičky (7 dní) | `src/race.js:329` «Math.min(ms, 7 * 86400000)» |
| čekání brainstorm web | 30000 | ms | nejdelší `wait` | `src/race.js:1468` «const ms = Math.min(30000» |
| čekání REA | 100 | s | nejdelší `wait` | `src/race.js:1401` «Math.min(100, Number(» |
| minimum otázky brainstorm | 10 | znaky | kratší dá 400 | `src/race.js:1452` «if (q.length < 10)» |
| částečná odpověď poraženého | 1500 | znaky | text a uvažování v záznamu | `src/race.js:1117` «part.text.slice(0, 1500)» |
| MAX_TOOLS / DESC_MAX / RESP_MAX | 24 / 160 / 4000 | ks / znaky / znaky | katalog a odpověď Web AI | `src/webai/toolcalls.js:13` «const MAX_TOOLS = 24;» |
| port závodu | 20139 | port | výchozí port proxy | `src/main.js:448` «const RACE_PORT = Number(process.env.CZEK_RACE_PORT)» |
| raceN | 2 až 4, výchozí 2 nebo 3 | závodníci | počet závodníků | `src/main.js:451` «const raceN = () => (settings.race === false ? 0 :» |
| CLASS_OR_FREE | `openrouter:free` | - | název třídy účtového limitu | `src/race.js:122` «const CLASS_OR_FREE = 'openrouter:free';» |

Regulární výrazy jsou doslova v oddílech 6, 8, 10 a 11.

## 17. Proměnné prostředí a volby

| Proměnná | Výchozí | Efekt | Kotva |
|---|---|---|---|
| CZEK_RACE_PORT | 20139 | port závodní proxy (jen testy) | `src/main.js:448` «const RACE_PORT = Number(process.env.CZEK_RACE_PORT)» |
| CZEK_GEMINI_HISTORY | zapnuto | `0` = Gemini nedostane poznámky o voláních, která OmniRoute z historie vynechá | `src/geminiHistory.js:30` «process.env.CZEK_GEMINI_HISTORY === '0'» |
| CZEK_REASONING_BACK | zapnuto | `0` vypne vracení úvah modelu | `src/reasoning.js:12` «const off = () => process.env.CZEK_REASONING_BACK» |
| CZEK_LESSONS | zapnuto | `0` vypne poučení v systémové zprávě a změnu `reasoning_effort` | `src/lessons.js:8` «process.env.CZEK_LESSONS === '0'» |
| CZEK_SKILL_ORDER | zapnuto | `0` vypne obor úkolu a řazení podle něj | `src/modelSkills.js:29` «process.env.CZEK_SKILL_ORDER !== '0'» |
| CZEK_SKILL_FILE | `src/skill-scores.json` | jiný soubor skóre | `src/modelSkills.js:18` «process.env.CZEK_SKILL_FILE» |
| ZDARMA_RACE_DEEPRES | zapnuto | `0` = méně hlubokých náhradníků v `raceCandidates` | `src/omniroute.js:1469` «process.env.ZDARMA_RACE_DEEPRES» |
| ZDARMA_SUMMARY | místní | `model` = shrnutí přes model | `src/race.js:616` «process.env.ZDARMA_SUMMARY !== 'model'» |
| ZDARMA_RACE_DEADMEM | zapnuto | `0` vypne počítání selhání a gradaci pauz | `src/race.js:186` «const DEADMEM = process.env.ZDARMA_RACE_DEADMEM» |
| ZDARMA_RACE_HEDGE_MS | prázdné | pevný odstup druhého závodníka; `0` = souběžný start | `src/race.js:530` «const HEDGE_ENV = process.env.ZDARMA_RACE_HEDGE_MS;» |
| ZDARMA_RACE_COLDPAR | zapnuto | `0` = studený vedoucí čeká 3 s místo souběžného startu | `src/race.js:612` «if (h.length < 3) return process.env.ZDARMA_RACE_COLDPAR» |
| ZDARMA_RACE_SCARCE | zapnuto | `0` vypne odložený start vzácných poskytovatelů | `src/race.js:208` «const isScarce = (m) => process.env.ZDARMA_RACE_SCARCE» |
| ZDARMA_RACE_MUTE | zapnuto | `0` vypne odkládání mlčících modelů | `src/race.js:550` «process.env.ZDARMA_RACE_MUTE» |
| ZDARMA_RACE_WORKING | zapnuto | `0` = na model, který posílá úvahy a píše, se nečeká | `src/race.js:549` «process.env.ZDARMA_RACE_WORKING !== '0'» |
| ZDARMA_RACE_KEEP | zapnuto | `0` = v Max a Code se vedoucí vybírá každý krok znovu | `src/race.js:1655` «process.env.ZDARMA_RACE_KEEP !== '0'» |
| ZDARMA_RACE_EFFORT | zapnuto | `0` vypne řazení vedoucích podle odhadu, kdo úkol dokončí dřív | `src/race.js:541` «process.env.ZDARMA_RACE_EFFORT === '0'» |
| ZDARMA_RACE_ESCALATE_MS | 4000 | jiná hodnota = tah eskalace; `0` vypne | `src/race.js:476` «const ESCALATE = o.escalateMs ??» |
| ZDARMA_RACE_WAVE2 | zapnuto | `0` vypne druhou vlnu | `src/race.js:480` «const WAVE2 = process.env.ZDARMA_RACE_WAVE2 !== '0'» |
| ZDARMA_RACE_WAVE2_N | 6 | počet modelů druhé vlny | `src/race.js:479` «const WAVE2_N = o.wave2N ??» |
| ZDARMA_RACE_TTFT | zapnuto | `0` vypne řazení podle TTFT a soubor `race-ttft.json` | `src/race.js:485` «const TTFTORD = process.env.ZDARMA_RACE_TTFT !== '0';» |
| ZDARMA_RACE_TTFTSWAP | zapnuto | `0` vypne záměnu čela | `src/race.js:1604` «const TTFTSWAP = process.env.ZDARMA_RACE_TTFTSWAP» |
| ZDARMA_RACE_GRACEWARM | zapnuto | `0` = GRACE i pro změřeného odpovědětele | `src/race.js:494` «const GRACEWARM = process.env.ZDARMA_RACE_GRACEWARM» |
| ZDARMA_RACE_TOOLTEXT | zapnuto | `0` vypne detekci nástroje napsaného jako text | `src/race.js:497` «const TOOLTEXT = process.env.ZDARMA_RACE_TOOLTEXT» |
| ZDARMA_RACE_NOREASON | zapnuto | `0` = uvažování může vyhrát (staré chování) | `src/race.js:504` «const NOREASON = process.env.ZDARMA_RACE_NOREASON» |
| ZDARMA_RACE_SMALL | zapnuto | `0` vypne pravidla pro malé modely | `src/race.js:617` «process.env.ZDARMA_RACE_SMALL !== '0'» |
| ZDARMA_RACE_STICKY | zapnuto | `0` vypne věrnost vítězi | `src/race.js:620` «const STICKY = o.sticky ??» |
| ZDARMA_RACE_RESCUE | zapnuto | `0` vypne časný start záchranáře z minulého kroku | `src/race.js:623` «const RESCUE = process.env.ZDARMA_RACE_RESCUE !== '0';» |
| ZDARMA_RACE_BACKFILL | zapnuto | `0` vypne doplnění čela | `src/race.js:1600` «if (process.env.ZDARMA_RACE_BACKFILL !== '0'» |
| ZDARMA_RACE_WEBAI_TOOLS | vypnuto | `1` povolí Web AI i u kroků s nástroji | `src/race.js:1551` «const webaiIds = !(tools && process.env» |
| ZDARMA_RACE_DOOMLOOP | zapnuto | `0` vypne hlídač zacyklení textu | `src/race.js:1184` «const DOOMLOOP = process.env.ZDARMA_RACE_DOOMLOOP» |
| ZDARMA_RACE_FREE_PAUSE | zapnuto | `0` vypne třídové pauzy (OpenRouter, Zen, Kilo) | `src/race.js:1314` «if (process.env.ZDARMA_RACE_FREE_PAUSE !== '0'» |

Kdy se čtou: `ZDARMA_RACE_DEADMEM` při načtení modulu. `HEDGE_MS`, `ESCALATE_MS`, `WAVE2`, `WAVE2_N`, `TTFT`, `GRACEWARM`, `TOOLTEXT`, `NOREASON`, `STICKY` a `ZDARMA_SUMMARY` při vytvoření proxy. `COLDPAR`, `SCARCE`, `SMALL`, `BACKFILL`, `TTFTSWAP`, `DOOMLOOP`, `FREE_PAUSE`, `WEBAI_TOOLS` a `CZEK_*` při každém použití.

Volby `createRaceProxy`, které přebíjejí konstanty (appka je nepředává, slouží testům): `graceMs`, `graceSmallMs`, `graceSkillMs`, `skillWaitMs`, `firstOutputMs`, `maxReasoningMs`, `stallMs`, `escalateMs`, `wave2N`, `hedgeMs`, `qualityHeadStartMs`, `webaiMs`, `sticky`, `localSummary`, `t`.
