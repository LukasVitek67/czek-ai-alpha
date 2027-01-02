# 16. Co se o běhu agenta zaznamenává a kde to najít

Tato kapitola popisuje všechny zápisy o běhu agenta v czek-ai (v tomto repozitáři): úplný log, záznam volání modelů, monitor, log hlídače czek-guard, diagnostické soubory záložní proxy, usage (využití limitů), report o výkonu (self-report) a výsledky z chatu. Ke každému souboru uvádí umístění, formát záznamu, zapisovatele, rotaci a maskování klíčů. Na konci je postup, jak z logů zrekonstruovat jeden krok agenta, tabulka konstant a tabulka vypínačů. Chyby zápisu se polykají. Maskování klíčů se týká jen souborů psaných přes `FullLog`, `CallLog` a self-report; ostatní soubory (`guard.jsonl`, `zdarma.log`, `monitor-now.json`, `diagnostics/`, `zdarma-omniroute.log`) se zapisují bez masky.

Zdroje záznamů jsou čtyři vrstvy. Hlavní proces Electronu (`src/main.js`) píše úplný log, log volání, diagnostický `zdarma.log`, stav monitoru a soubory `diagnostics/`. Plugin czek-guard běžící uvnitř OpenCode (`src/guard/index.mjs`) píše `guard.jsonl`. Proxy závodu (`src/race.js`, kapitola 10) předává hotová volání do záznamu volání přes `onCall`. OmniRoute ukládá vlastní záznamy volání, které appka čte přes `/api/usage/call-logs`.

Vstup této kapitoly: zdrojáky `src/fullLog.js`, `src/callLog.js`, `src/monitor.js`, `src/selfReport.js`, `src/usage.js`, `src/usageView.js`, `src/result.js`, `src/guard/index.mjs` (funkce `glog`) a části `src/main.js`. Výstup: kompletní popis zápisů a čtení logů.

Sousední kapitoly: `01-start.md` (pořadí startu, kdy se spouští úplný log), `02-konfigurace.md` (nastavení `fullLog`, `selfReport`), `06-guard-rizeni.md`, `07-guard-vstup.md`, `08-guard-nastroje.md`, `09-guard-weby-a-hry.md` (kdy guard zapisuje), `10-prohlizec-a-okna.md` (okna), `11-omniroute-plugin.md`, `12-zavod-modelu.md` (odkud jde záznam volání), `14-omniroute-jadro.md`, `15-poskytovatele-a-zaloha.md` (záložní proxy).

Pozn. k cestám: `<userData>` je `app.getPath('userData')` (Electron, `src/main.js:124`), na Windows složka profilu appky. Testy ji přesměrují přes `ZDARMA_USER_DATA`.

---

## 1. Přehled souborů

| Soubor (od `<userData>`) | Obsah | Zapisovatel | Rotace / limit | Maska klíčů |
|---|---|---|---|---|
| `logs/YYYY-MM-DD.jsonl` | úplný log | `FullLog` (`src/fullLog.js`) | soubor na den (UTC), mazání po 30 dnech, bez limitu velikosti | ano |
| `logs/calls/YYYY-MM-DD.jsonl` | jedno volání modelu na řádek | `CallLog` (`src/callLog.js`) | 7 dní, strop 2 GiB za den | ano |
| `logs/calls/YYYY-MM-DD.msgs.jsonl` | zprávy konverzace, každá jednou za den | `CallLog` | jako výše | ano |
| `logs/calls/YYYY-MM-DD.tools.jsonl` | sady definic nástrojů, každá jednou za den | `CallLog` | jako výše | ano |
| `logs/guard.jsonl` | rozhodnutí czek-guard | plugin `glog` (proces OpenCode) | vyprázdněn při každém zapnutí úplného logu | ne |
| `logs/monitor-now.json` | poslední snímek monitoru | `main.js` po 15 s, jen při zapnutém logu | přepis | ne |
| `zdarma.log` (+ `.old`) | diagnostika hlavního procesu | `logLine` | nad 1 MB přejmenován | ne |
| `diagnostics/requests.jsonl` (+ `.1`) | požadavky záložní proxy | `diag.traceWriter` | 8 MiB | ne |
| `diagnostics/live.jsonl` (+ `.1`) | živý záznam: záložní proxy a události OpenCode | `diag.jsonlWriter` | 20 MiB | ne |
| `diagnostics/full.jsonl` (+ `.1`) | plné zachycení požadavků a odpovědí záložní proxy | `diag.jsonlWriter` | 60 MiB | ne |
| `diagnostics/endpoint.json` | adresy diagnostických koncových bodů a cesty k souborům | `writeEndpoint` | přepis při startu proxy | — |
| `usage.json`, `usage-projects.json` | využití záložní proxy | `Usage` (`src/usage.js`) | den / bez rotace | — |
| `self-report/<den>.md` (nebo `docs/self-report` v klonu repozitáře) | report o výkonu | `generateReport` | přepis | ano |
| `omniroute/zdarma-omniroute.log` | stdout a stderr procesu OmniRoute | `src/omniroute.js` (otevřen v režimu `a`) | v tomto kódu žádná | ne |
| `omniroute/logs/application/app.log` | vlastní aplikační log OmniRoute (appka ho jen čte) | OmniRoute | řídí OmniRoute | — |
| databáze OmniRoute v `omniroute/` | záznamy volání (`/api/usage/call-logs`) | OmniRoute | `CALL_LOG_RETENTION_DAYS: '7'` | — |
| `race-memo.json`, `race-ttft.json` | paměť závodu (kapitola 12), není log | `race.js` | — | — |

Mimo `<userData>` leží data OpenCode: databáze `opencode.db` (zprávy, díly, tokeny relací) v `$XDG_DATA_HOME/opencode/`, jinak `~/.local/share/opencode/` (`src/diagnostics.js:104` «return path.join(base, 'opencode', 'opencode.db');»), a log OpenCode `log/opencode.log` ve stejné datové složce (`oc:packages/core/src/observability/logging.ts:49` «path.join(Global.Path.log, "opencode.log")»). Úroveň logu OpenCode bez parametru je INFO, mění ji `OPENCODE_LOG_LEVEL`.

Cesta k `logs/` je `src/main.js:2097` «const FULLLOG_DIR = () => path.join(DATA(), 'logs');». Složky vytvářejí konstruktory `FullLog` a `CallLog` (`fs.mkdirSync(..., { recursive: true })`).

---

## 2. Úplný log (`src/fullLog.js`)

### 2.1 Zapnutí

`startFullLog()` vytvoří `FullLog`, jen když ještě neběží a platí `fullLogWanted()` (`src/main.js:2110` «if (fullLog || !fullLogWanted()) return;»):

```
fullLogWanted = () => process.env.CZEK_FULL_LOG === '1' || (settings.fullLog ?? !!keysFilePath())
```

Pořadí: 1) env `CZEK_FULL_LOG=1` vynutí zapnutí; 2) jinak `settings.fullLog`, když je v nastavení; 3) jinak zapnuto jen tehdy, když se našel soubor klíčů (`keysFilePath()`), tedy na PC vlastníka. Vypnutí přes menu nebo IPC `monitor:fullLog` volá `stopFullLog()`. Bez zapnutí se nic z níže uvedeného nezapisuje (ani `callLog`).

Po vytvoření `FullLog` se v tomto pořadí děje (`startFullLog`):
1. `new FullLog({ dir: FULLLOG_DIR(), secrets: ... })`, secrets = klíče všech `settings.providers` a `omni.apiKey`.
2. `new CallLog({ dir: <logs>/calls, secrets: ... })`.
3. zápis řádku `kind: 'start'` s celým `settings` (klíče nahrazeny `'***'`, pole `providers[k].key` = `'***'` nebo `''`).
4. `fs.writeFileSync(guardFile, '')` – `guard.jsonl` se vynuluje; `process.env.CZEK_GUARD_LOG = guardFile` (proces OpenCode ji zdědí, `serveEnv` kopíruje `process.env`; server OpenCode spuštěný před zapnutím logu proměnnou nemá).
5. `fullLog.follow(guardFile, 'czek-guard', 'guard', ...)` – sleduje guard.jsonl.
6. `fullLog.follow(<userData>/omniroute/zdarma-omniroute.log, 'omniroute', 'proces', ...)` – výstup procesu OmniRoute.
7. `setInterval` každých 10 000 ms: dotaz `GET /api/usage/call-logs?limit=200` na OmniRoute, nové záznamy (ID dosud neviděné, záznamy starší než `fullLogSince - 60000` ms se jen označí) jako `kind: 'call'`. Když OmniRoute není `ready`, tik nic nedělá. Řádky se zapisují od nejstaršího; ID je `r.id`, jinak `timestamp|provider|model|status`; množina viděných ID se po překročení 20 000 celá smaže. Stejné řádky jdou i do monitoru (`monitor.addOmniRows`).
8. `ocServer.onOutput` zapisuje výstup serveru OpenCode (`src: 'opencode-server'`, `kind: 'out'`) a `ocServer.extraArgs = ['--print-logs', '--log-level', 'INFO']`.

`stopFullLog()` zapíše `kind: 'stop'`, zavolá `fullLog.stop()` (zastaví sledování, zapíše souhrn repeats), nuluje `fullLog` i `callLog`, ruší interval 10 s, nastaví `ocServer.onOutput = null` a `extraArgs = []`, maže `process.env.CZEK_GUARD_LOG`.

### 2.2 Formát řádku

Soubor `logs/YYYY-MM-DD.jsonl`, den podle UTC (`day(t) = new Date(t).toISOString().slice(0, 10)`, `src/fullLog.js:22`). Jeden řádek = `JSON.stringify` objektu:

| pole | typ | význam |
|---|---|---|
| `t` | string | ISO čas zápisu (UTC) |
| `src` | string | zdroj: `app`, `opencode`, `race`, `omniroute`, `czek-guard`, `monitor`, `opencode-server`, název okna (`main`, `monitor`, …) |
| `kind` | string | druh záznamu (viz 2.3) |
| `msg` | string | čitelný popis česky |
| `data` | any | surová data; vynechá se, když je `undefined` |

Když `JSON.stringify` selže (cyklická data), zapíše se `data: String(data)`. Celý řádek jde přes `mask()` (2.5). Chyba zápisu se polyká (`catch {}`), zápis nikdy nespadne.

### 2.3 Zdroje a kinds

Události OpenCode přicházejí přes `ocEvent(ev)` (volá smyčka `startOcEvents`, `src/main.js:4154` «if (fullLog) fullLog.ocEvent(obj)»; pro `directory` jinou než `global` se do `data` přidá `dir`). Podle `payload.type`:

| `payload.type` | Zacházení | kind | src |
|---|---|---|---|
| `message.part.delta` | nezapisuje se (průběžné kousky textu) | – | – |
| `server.heartbeat` | jen počítadlo `count` | – (souhrn `event-repeats`) | – |
| `sync` | jen počítadlo, podle `directory` | – | – |
| `session.diff` | zapíše se jen neprázdné `diff` | `event` | opencode |
| `plugin.added` | jednou na dvojici `dir\|id` | `event` | opencode |
| `message.updated` | start zprávy (`message`), konec (`message-done` / `message-error`) | `message`, `message-done`, `message-error` | opencode |
| `message.part.updated` | díly: `tool-pending`, `tool-running`, `tool-completed`, `tool-error`, `thinking`, `user-text`, `model-text`, `step-start`, `step-finish`, `part-<typ>` | viz tabulku níže | opencode |
| `session.status` | `session-status` (u `retry` i pokus a čas dalšího pokusu) | `session-status` | opencode |
| `session.error` | `session-error` | `session-error` | opencode |
| `session.compacted` | `compacted` | `compacted` | opencode |
| ostatní | `event` | `event` | opencode |

Díly `message.part.updated` (`src/fullLog.js:161` «case 'message.part.updated': {»; `data` = `{ part }`):
- `tool`: `state.status` se mapuje na `kind` `'tool-' + status`. Text zprávy je `Nástroj SELHAL: <what> – důvod: <error>` u chyby, `Nástroj hotový: … (N ms)` u dokončení, `Model … volá nástroj <tool>` u pending.
- `reasoning`: zapíše se až když má `time.end` (text `Myšlení modelu …`, kind `thinking`).
- `text`: u asistenta až po `time.end`; uživatel hned. kind `user-text` / `model-text`.
- `step-start` / `step-finish`: kind `step-start` / `step-finish`; u finish `důvod: <reason>`, tokeny `vstup`, `cache`, `výstup`, `myšlení`.
- Ostatní typy dílů: kind `part-<typ>`, text `Díl zprávy typu <typ>`, stav = délka JSON dílu a `time.end`.
- U nástroje je stav jen `tool:<status>`, takže pro každý stav vznikne nejvýš jeden řádek; pozdější změny ve stejném stavu (např. průběžný výstup) se nezapisují.
- Role díla se bere z dříve viděné `message.updated`; když ji log neviděl, textový díl se posuzuje jako odpověď modelu (čeká na `time.end`).
- Deduplikace: `this.parts.get(part.id) === state` → nezapisuje se (stav = text/časy dílu). Mapa dílů je omezená na 50 000 položek (smaže se nejstarší).

Záznamy `message.updated`: `message-done` nese `info` včetně `tokens` a `cost`; `message-error` nese `error`. Zpráva se považuje za hotovou, když má `time.completed` nebo `error`.

Ostatní zdroje:

- `program`: celá řeč s Claude Code, Codexem, Antigravity a programy ACP, jak opravdu šla (`trace` v `src/agents/proc.js`). Kindy `start`, `out` (naše zpráva), `in` (zpráva programu), `text` (řádek, který není JSON), `stderr`, `exit`. `data.sessionID` = chat, `data.pid` = proces, `data.message` = zpráva celá; obrázky v base64 jen délkou.
- `src: 'race'`, `kind: 'race'`: callback `log` v `race.js` (main.js `log: (msg, data) => …`), data = objekt z závodu.
- `src: 'czek-guard'`, `kind: 'guard'`: každý řádek `guard.jsonl` (2.4).
- `src: 'omniroute'`, `kind: 'proces'`: každý řádek `zdarma-omniroute.log`, msg `OmniRoute: <řádek>`.
- `src: 'omniroute'`, `kind: 'call'`: záznam volání OmniRoute, msg `OmniRoute volání: <požadovaný model> → <poskytovatel>/<model>, stav <status>, <duration> ms[ – CHYBA: …]`. Chyba čtení: `call-logs-error`.
- `src: 'app'`, `kind: 'log'`: každý řádek `logLine` (kapitola 2.6).
- `src: 'app'`, `kind: 'ipc'` / `ipc-send` / `ipc-result` / `ipc-error`: `main.js` obaluje `ipcMain.handle` a `ipcMain.on` (`src/main.js:61` «const note = (kind, ch, args) => {»). Argumenty se maskují funkcí `redact` (klíč odpovídá `/^(key|apikey|api_key|token|secret|password)$/i` a hodnota je neprázdný řetězec → `'[REDACTED]'`; pro hloubku nad 4 se hodnota vrací beze změny). Když se JSON argumentů rovná minulému na stejném kanálu, řádek se nepíše a jen se počítá; po 300 000 ms vznikne řádek `ipc-repeats` (`Opakovaná stejná volání za posledních 5 min`, data = `{ kanál: počet }`). `ipc` je u `handle`, `ipc-send` u `on`. `ipc-result` (data `{ channel, result }`, výsledek bez `redact`) se píše jen po zapsaném `ipc`; `ipc-error` (`Akce <kanál> SELHALA: …`, data `{ channel, args, error }`) se píše vždy a `args` jsou v něm bez `redact`.
- `src: '<okno>'`, `kind: 'console'`: konzole okna (`omniroute-ui`, `chat`, `opencode`, `skills`, `monitor`). Šum (`CONSOLE_NOISE`) se zapíše jen poprvé, další výskyty se počítají. Chyby (`level` je `'error'` nebo `3`) a všechny zprávy při `ZDARMA_DEBUG` se místo `console` píší přes `logLine` (nejvýš 500 znaků, tedy do `zdarma.log` a do úplného logu jako `log`); ostatní jdou jako `console` celé, data `{ level, message, line, source }` (`src/main.js:223` «if (process.env.ZDARMA_DEBUG || lv === 'error' || lv === 3)»).
- `kind: 'navigate'`: `did-navigate` a `did-navigate-in-page` okna.
- `src: 'monitor'`, `kind: 'alert'` / `alert-end`: změny upozornění monitoru (kapitola 4.4).
- `src: 'opencode-server'`, `kind: 'out'`: stdout/stderr serveru OpenCode.
- `kind: 'event-repeats'`, `src: 'app'`: souhrn počítadel (viz 2.4).

### 2.4 Souhrny (počítadla) a sledování souborů

`count(key, sub?)` jen zvýší počítadlo v paměti. `flushRepeats()` každých `REPEAT_EVERY_MS = 5 * 60 * 1000` ms (5 min, `src/fullLog.js:44`) zapíše jeden řádek `event-repeats` s `data: { od, do, counts, detail }`, jen když je co psát. Konzolový šum je v `counts` pod klíči `konzole: <název>`. Počítá se: `server.heartbeat`, `sync` (rozpad podle adresáře), `session.diff prázdný`, `plugin.added opakovaně`, `ipc-repeats`.

`follow(file, src, kind, describe)` sleduje cizí soubor každé 2 000 ms (`setInterval(tick, 2000)`):
- pozice začíná na konci souboru při zapnutí;
- když `size < pos`, pozice se vrátí na 0 (přejmenovaný nebo nový soubor);
- čte nejvýš 8 MiB najednou (`8 * 1024 * 1024`);
- rozděluje na řádky `/\r?\n/`, poslední neúplný řádek se drží v `rest`;
- každý neprázdný řádek se zapíše jako `write(src, kind, describe(l, data), data)`, kde `data` je `JSON.parse(l)` nebo `undefined`.

### 2.5 Maskování klíčů

`KEY_RES` (`src/fullLog.js:14–20`) nahradí každý nalezený klíč prvními 6 znaky a `***` (`m.slice(0, 6) + '***'`):

| regulární výraz | co chytá |
|---|---|
| `/sk-or-v1-[A-Za-z0-9]{20,}/g` | OpenRouter |
| `/sk-ant-[A-Za-z0-9_-]{20,}/g` | Anthropic |
| `/sk-[A-Za-z0-9_-]{20,}/g` | obecný OpenAI styl |
| `/nvapi-[A-Za-z0-9_-]{20,}/g` | NVIDIA |
| `/gsk_[A-Za-z0-9]{20,}/g` | Groq |
| `/AIza[A-Za-z0-9_-]{30,}/g` | Google |
| `/hf_[A-Za-z0-9]{20,}/g` | Hugging Face |
| `/gh[pousr]_[A-Za-z0-9]{20,}/g` | GitHub |
| `/github_pat_[A-Za-z0-9_]{20,}/g` | GitHub jemný token |
| `/xai-[A-Za-z0-9]{20,}/g` | xAI |
| `/csk-[A-Za-z0-9]{20,}/g` | Cerebras |
| `/[a-z][a-z0-9+.-]*:\/\/[^\s:/@"'<>]+:[^\s@/"'<>]+@/gi` | heslo v URL (`ftp://uživatel:heslo@`) → prvních 6 znaků nálezu a `***`: `ftp://***host`, u `https://` vyjde `https:***host` |

Druhá vrstva: seznam uložených klíčů z `secrets()` (délka ≥ 8 znaků), sestaví se do jednoho regulárního výrazu a obnovuje se nejvýš jednou za 60 000 ms (`this.secretAt`). Nahrazuje se `***klíč***`. Maskování běží nad celým JSON řádkem před zápisem, tedy i nad daty.

Maska běží jen v `FullLog.write` a `CallLog.append` (a v reportu). `guard.jsonl` na disku je bez masky (do úplného logu se zamaskuje jeho kopie), stejně `monitor-now.json` (souhrny volání v paměti vznikají z nemaskovaného záznamu, `src/callLog.js:162` «this.recent.push(CallLog.summary({ ...rec, t }));»).

Poznámka: maska mění text, ne strukturu; pole se nemažou. Klíč, který není v seznamu a neodpovídá žádnému regulárnímu výrazu, se do logu dostane.

### 2.6 Diagnostika `zdarma.log`

`logLine(...parts)` (`src/main.js:173` «function logLine(...parts) {») připojí řádek `<ISO čas> <text>` do `<userData>/zdarma.log`. Před zápisem: když má soubor víc než `1024 * 1024` bajtů, přejmenuje se na `zdarma.log.old`. `formatLogLine` (`src/logFormat.js:7` «function formatLogLine(parts) {») vynechá `''`, `undefined` a `null`, neřetězce převede `JSON.stringify` a spojí mezerou. Stejný text jde do úplného logu (`src: 'app'`, `kind: 'log'`).

Vedle hlášení s prefixy (`[app]`, `[boot]`, `[opencode]`, `[závod]` jen pro zprávy závodu obsahující `selhalo`, `[self-report]`, `[omniroute]`, `[result]`, `[<okno>]`) sem jdou: `render-process-gone`, `did-fail-load`, `preload-error`, `unresponsive` / `znovu reaguje po N s`, `[main] uncaughtException` a `[main] unhandledRejection`. Jen u okna `opencode` se přes CDP zapisují `renderer exception` (500 znaků) a `renderer <zdroj>(error|warning)` (300 znaků) (`src/main.js:240` «function watchRendererCdp(w, name) {»).

### 2.7 Retence

`prune()` v konstruktoru (`src/fullLog.js:92–97`) smaže soubory `YYYY-MM-DD.jsonl`, jejichž datum je před `day(Date.now() - retentionDays * 86400000)`. Výchozí `retentionDays = 30` (`src/fullLog.js:53`). Soubory `guard.jsonl` a `*.msgs.jsonl` pattern nesplňují, nemažou se.

---

## 2a. Logovat úplně všechno (`src/trace.js`, `src/guard/trace.cjs`, `src/traceRead.js`)

Volba v Nastavení → Data a diagnostika, `settings.logAll`, výchozí vypnuto, přežije restart; `CZEK_LOG_ALL=1` ji vynutí. Zapne i úplný log (kapitola 2). Zapisují tři procesy, každý do svých souborů v `logs/vse/`:

| Proces | Jak se připojí | Co píše |
|---|---|---|
| `app` | `src/trace.js`, první modul po Electronu | okna, kliknutí, klávesy bez napsaného textu, posun, schránku (jen délku), co je vidět v chatu a kde jsou mezery, zadrhnutí, skoky obsahu, snímek po dopracování a po chybě; každé volání z okna s dobou a výsledkem; každou událost OpenCode; síť appky a okna; programy; zápisy souborů; výkon po 10 s |
| `opencode` | `traceAll()` v `src/guard/index.mjs` | dotazy na modely a odpovědi po částech (obal `fetch`, Bun nemá hlášení Nodu), spuštěné programy, co který háček dostal a změnil |
| `omniroute` | `NODE_OPTIONS=--require trace.cjs` (`traced()` v `src/omniroute.js`) | příchozí dotazy a všechny pokusy u poskytovatelů |

- **Zapnutí bez restartu:** appka vytvoří soubor `logs/vse/VSE`, ostatní procesy ho kontrolují po 1,5 s. Vypnuto = na síť se nic nepřipojuje.
- **Soubory:** `<den>T<hodina>.<proces>.jsonl`, řádek `{ t, p, src, kind, msg, d }`. Texty nad 1 000 znaků a data nad 4 000 jsou v `….text.jsonl` jen jednou a v `d` zůstane otisk `{ $ }` nebo `{ $j }`: každý krok posílá celou konverzaci znovu přes čtyři vrstvy.
- **Síť v Nodu** se čte z hlášení `diagnostics_channel`, do spojení se nezasahuje. Proud (SSE) se zapisuje po sekundě nebo 32 kB.
- **Velké odpovědi** (nad 16 000 znaků) rozebírá a maskuje druhé vlákno (`aside`), v procesu appky zůstane jen otisk. Dřív appka nad odpovědí s jedním starým chatem (9,6 MB) stála 4,2 s, teď u 11 MB 0,2 s.
- **Klíče:** tvary `KEY_RES`, hlavičky a pole podle jména, parametry adres, uložené klíče a každá hodnota, která se jednou objevila v hlavičce s klíčem. Otevřené nastavení se nefotí.
- **Úklid:** 7 dní, nejvýš 5 GB, kontrola po 10 min.
- **Cena** (2. 1. 2027, 13 kroků s falešným modelem, 3× vypnuto a 3× zapnuto): 9,65 s → 10,0 s, tedy 27 ms na krok, a asi 200 kB na krok.
- **Co zaznamenat nejde:** provoz Claude Code, Codexu a Antigravity s jejich servery. Je šifrovaný uvnitř cizího programu; zapisuje se vše mezi nimi a appkou.
- **Čtení:** tlačítko Přehled nebo `node tools/zaznam.mjs`; jeden dotaz i s tělem `--id <id>`.

---

## 3. Záznam volání modelů (`src/callLog.js`)

### 3.1 Co se zapisuje a kdy

`CallLog.record(rec)` se volá z `onCall` proxy závodu (`src/main.js:681` «onCall: (rec) => { modelsUsed(); chatModels.record(rec); try { tierLog()»), tedy pro každé dokončené volání chat/completions přes závod (úspěch, chyba i zrušení). Volání, která jdou jen záložní proxy (`src/proxy.js`), se sem nezapisují.

Tvar `rec` skládá `newTrace` a `finishTrace` v `src/race.js`:

| pole | obsah |
|---|---|
| `id` | `Date.now().toString(36) + '-' + (++seq).toString(36)` |
| `t` | čas příchodu dotazu (ms); v souboru ISO řetězec |
| `path` | `req.url` |
| `kind` | `'agent'` (dotaz má nástroje) nebo `'bez nástrojů'` |
| `combo` | `body.model` |
| `params` | tělo dotazu bez `messages` a `tools` |
| `headers` | hlavičky dotazu bez `authorization`, `cookie`, `x-api-key`, `api-key`; obsahují `x-czek-session` (ID relace) |
| `messages`, `tools` | v souboru nahrazeny `msgs` (otisky), `tools` (otisk) a `toolCount` |
| `skill` | jen když závod určil druh úkolu |
| `fallback` | jen `'zdarma-max'` po vyčerpání všech tras sjednoceného modelu |
| `race` | `{ n, pool, tried, winner, rank, fallback?, stalled?, doomLoop? }` |
| `runners` | pro každého závodníka `{ model, rank, startMs, ttftMs, endMs, status, why, aborted, won }`; poražený, který něco napsal, navíc `partial: { text, reasoning (po 1500 znacích), toolCalls (jména) }` |
| `response` | výsledek `assemble`: `{ text, reasoning, toolCalls: [{ id, name, arguments }], finish, usage, model, error, chunks }` nebo `null`. Nese-li kus odpovědi stejnou úvahu v `reasoning_content` i `reasoning` (OpenRouter, Kilo), bere se jen jednou |
| `ttftMs`, `totalMs` | ms do první smysluplné odpovědi a do konce |
| `upstream` | `{ status, model, provider? }` |
| `error` | text chyby, např. `OmniRoute neběží`, `HTTP <status> <300 znaků>`, `přerušeno: …`, `zrušeno klientem (OpenCode)`, `spojení přerušeno` |

Kotvy: `src/race.js:628` «const newTrace = (req, body, tools) => {», `src/race.js:631` «for (const k of ['authorization', 'cookie', 'x-api-key', 'api-key']) delete headers[k];», `src/race.js:1113` «const runnersInfo = (w) => runners.map((r) => {». Místní shrnutí historie se zapisuje také, s `upstream.model` `czek-ai/shrnuti`.

`chatModels.record(rec)` do souborů nepíše: drží v paměti poslední úspěšnou odpověď pro nejvýš 100 relací, pro štítek modelu v okně (`src/modelStatus.js:9` «if (completed.size > 100)»). Přeskočí záznam bez `x-czek-session`, s chybou, bez `upstream.model`, s modelem `czek-ai/shrnuti` nebo se statusem mimo 200–299.

### 3.2 Soubory a otisky

Složka `<userData>/logs/calls/` (`src/main.js:2117` «callLog = new CallLog({ dir: path.join(FULLLOG_DIR(), 'calls')»). Pro den `d` (`files(d)`, `src/callLog.js:85`):
- `d.jsonl` – jeden řádek na volání;
- `d.msgs.jsonl` – `{ h, m }`, každá zpráva konverzace jednou za den;
- `d.tools.jsonl` – `{ h, tools }`, každá různá sada definic nástrojů jednou za den.

Otisk `hash(v)`: `sha1` nad řetězcem (nebo `JSON.stringify`), prvních 16 znaků hex (`src/callLog.js:16`). Řádek volání nese `msgs: [h1, h2, …]` a `tools: h` (nebo `null`) místo textu. Důvod (komentář v souboru): každý krok agenta posílá celou konverzaci (50–90k tokenů), bez otisků by den měl gigabajty.

`record(rec)` (`src/callLog.js:139`) pro každý záznam:
1. `openDay(d)` při změně dne: načte z dnešních souborů už zapsané otisky (regulár `/^\{"h":"([0-9a-f]{16})"/gm`), spočítá bajty (`this.bytes`) a spustí `prune()`.
2. `capped = this.bytes > this.maxDayBytes` (2 GiB, `src/callLog.js:62`).
3. Když není capped: každá zpráva, jejíž otisk není v `seenMsg`, se připíše do `msgs.jsonl`; sada `tools` podobně.
4. Řádek volání: `{ ...rest, t: ISO, msgs: hs, tools: th, toolCount, capped? }`. Vynechá se `messages` a `tools`.
5. Když je capped: `response.text` a `response.reasoning` se zkrátí na 500 znaků (`clip` → `… (+N znaků)`) a řádek dostane `capped: true`. Otisky ani definice se nezapisují.
6. `append` maskuje řádek (`mask`) a zvětší počítadlo bajtů.
7. `recent.push(CallLog.summary(...))`; `recent` drží nejvýš `keep = 300` položek (`src/callLog.js:63`).
8. Celé `record` je v `try {} catch {}` – nikdy nehodí chybu.

Otisky z předchozích dnů se nepoužívají: den je vždy `day(rec.t)`, tedy zprávy se ukládají znovu za každý nový den.

### 3.3 Souhrn pro monitor (`CallLog.summary`)

Funkce `summary(rec)` (`src/callLog.js:118–136`) vrací: `id, t, kind, combo, model` (`race.winner` nebo `upstream.model` nebo `response.model` nebo `combo`), `ttftMs`, `totalMs`, `outTokens`, `tokPerS`, `modelTtftMs`, `inTokens` (`usage.prompt_tokens`), `finish`, `tools` (jména), `error` (`rec.error` celé; jinak chyba z odpovědi zkrácená na 300 znaků), `status` (`upstream.status`), `race` (`n`, `winner`, `rank`, `fallback`, `stalled`, `failed` – seznam `{ model, why }` nejvýš 160 znaků), `msgs` (počet zpráv).

Tokeny/s a výstupní tokeny (`speed`, `src/callLog.js:49–52`): `outTokens` = `usage.completion_tokens`, jinak odhad `round((text + reasoning + JSON(toolCalls)).length / 4)`; `tokPerS = round((out / genMs) * 10000) / 10`, pouze když `genMs > 200` a `out > 0`, `genMs = totalMs - ttftMs`. `estimated: true`, když chybí `completion_tokens`.

`modelTtftMs`: TTFT vítěze od jeho vlastního startu (`runners[won].ttftMs - startMs`), jinak `ttftMs`.

### 3.4 Čtení zpět

`loadRecent()` při startu načte posledních 300 souhrnů z konce dnešního souboru (čte nejvýš 8 MiB od konce; první neúplný řádek zahodí). `read(id)` (`src/callLog.js:181`) hledá dny od nejnovějšího, v `d.jsonl` najde `{"id":<id>,` a z něj řádek; zprávy skládá z `d.msgs.jsonl` podle `msgs` (když otisk chybí: `role: '?'`, text `(zpráva <h> nenalezena – den nad limitem nebo smazaný soubor)`); definice nástrojů z `d.tools.jsonl`. Výsledek: řádek + `messages` + `toolDefs`. Vrací `null`, když není nalezeno.

### 3.5 Maskování a retence

`mask(s)` (`src/callLog.js:75`): stejné regulárky jako `KEY_RES` (`fullLog.js`), pak seznam uložených klíčů (délka ≥ 8, obnova každých 60 s) → `***klíč***`. Retence: `prune()` smaže soubory `YYYY-MM-DD.*` starší než `retentionDays = 7` dnů (`src/callLog.js:61`).

---

## 4. Monitor (`src/monitor.js`, `src/main.js`)

### 4.0 Co monitor sbírá

`addOmniRows(rows)` (`src/monitor.js:56` «addOmniRows(rows, now = Date.now()) {») přeskočí řádek bez `timestamp`, s `model === 'model-sync'`, s požadovaným modelem `/connection-test|model-sync/`, nebo s `path`, která neodpovídá `/chat\/completions|\/messages|\/responses/`. Uloží `{ id, at, provider, model, requested, status, duration, error (300), tokensIn, tokensOut, cacheRead, cacheWrite }` pod ID `r.id`, jinak `timestamp|provider|model|status`, a smaže řádky starší 120 min.

`onOcEvent(ev)` (`src/monitor.js:79` «onOcEvent(ev, now = Date.now()) {») bere jen události se `sessionID`. Relace: `{ id, dir, status, attempt, retryMsg (300), since, steps, lastStepAt, model, modelAt, modelMessage, failed, lastSuccess, tokensIn, tokensOut, errors, compactions, lastAt }`.
- `session.status`: `status` (při změně i `since`), `attempt`, `retryMsg` jen u `retry`.
- `message.updated` asistenta: s modelem a bez `summary` nastaví `model`, `failed`, u dokončené bez chyby `lastSuccess`; chyba zprávy se přidá do `errors` jednou na ID zprávy.
- `message.part.updated` typu `step-finish`: jednou na ID dílu `steps++`, `lastStepAt`, součet tokenů (množina ID se nad 2000 smaže).
- `session.error`: `failed = true`, chyba do `errors`. `session.compacted`: `compactions++`.

### 4.1 Vstup a výstup

`Monitor` drží paměť: `omniRows` (řádky volání OmniRoute za posledních 120 min, `src/monitor.js:63`), `sessions` (nejvýš 30, `src/monitor.js:101`, s posledními 20 chybami, `src/monitor.js:99`), `guard` (posledních 100 zajímavých událostí, `src/monitor.js:136`).

Snímek `snapshot(x, now)` (`src/monitor.js:156` «snapshot(x, now = Date.now()) {») bere posledních 60 volání (nejnovější první), 8 naposledy aktivních relací, posledních 30 událostí guardu; `usage` = `summarizeOmniUsage` z řádků OmniRoute za 60 min (`{ calls, ok, tokensIn, tokensOut, cacheRead, cacheWrite, cacheHitPct }`, řádky se statusem 0 se nepočítají). Upozornění se počítají jen z těchto zkrácených seznamů. Vrací: `{ at, version, ok, components, alerts, active, balances, usage, models, calls, sessions, guard }`. `ok` = `!alerts.some(a => a.level === 'error')`.

Vstup `x` skládá `monitorSnapshot()` (`src/main.js`), který:
- každých 8 s (`Date.now() - omniRowsAt > 8000`) načte `GET /api/usage/call-logs?limit=300` a zapíše do `omniRows`;
- nejdřív po 60 s (`balancesAt`) a jen když existuje vlastní poskytovatel s `id`, `baseUrl` a `key`, načte zůstatky (`fetchAllBalances`); jako `lastErrors` předá poslední chyby řádků OmniRoute odpovídající `/quota|balance|insufficient/i`;
- změří volné místo na disku (`fs.statfsSync(DATA())`, `bavail * bsize`);
- předá stav OmniRoute, OpenCode, závodu (`race.stats`, `cool`, `coolClass`, `lag`, `active()`), `fullLog.file()`, `callLog.todayBytes()`, `callLog.recent`, `keyHealth`, `webaiInfo()`.

`monitorSnapshot` je sdílený: pokud už běží, vrátí stejný příslib (`monitorBusy`).

Každých 15 000 ms (`setInterval`, `src/main.js`, jen když `fullLog` běží): snímek → nová a skončená upozornění do úplného logu (`alertChanges` porovnává klíče `a.key`; `kind: 'alert'` s textem `Monitor – upozornění (<level>): <alertText>`, `kind: 'alert-end'`), a celý snímek bez `omniEngine` do `logs/monitor-now.json` (`JSON.stringify(light, null, 1)`, přepis).

Okno Monitor (zkratka `Ctrl+Shift+D`, menu) čte snímky přes IPC `monitor:snapshot` každé 2 000 ms (`src/renderer/monitor.js:235` «setInterval(refresh, 2000);»; snímek běží i bez zapnutého úplného logu, pak je `calls` prázdné); detail volání přes `monitor:call` (`callLog.read`); `monitor:report` napíše self-report a otevře ho.

### 4.2 Součásti (`buildComponents`)

| id | ok | state | podmínka |
|---|---|---|---|
| `omniroute` | `ready` | `ok` / `starting` / `down` | `o.ready`, `o.starting` |
| `opencode` | `running` | `ok` / `down` | `oc.running` |
| `race` | `!raceOn \|\| url` | `off` / `ok` / `down` | `raceOn = (r.n \|\| 0) >= 2` |
| `fulllog` | true | `ok` / `off` | `x.fullLog.on` |
| `calllog` | true | `ok` / `off` | `x.callLog.on` |
| `keys` | `badKeys` prázdné | `unknown` / `warn` / `ok` | `kh.at` chybí → `unknown` |
| `disk` | `free > 2 GiB` | `ok` / `warn` | jen když `diskFree != null` |
| `webai` | bez problémových služeb | `off` / `warn` / `ok` | jen když `x.webai` |

Pozn.: `fulllog` a `calllog` mají vždy `ok: true`, takže nevyvolají upozornění, jen stav `off`.

### 4.3 Stav modelů (`buildModels`)

Ref řádku OmniRoute je `requested`, když existuje a není combo (`/^zdarma-|^auto\//`), jinak `<poskytovatel uzlu>/<model>` (`src/monitor.js:20` «const rowRef = (r, nodeToProv)»). Řádek modelu vznikne z: volání OmniRoute za poslední hodinu (`now - r.at <= 60 * MIN`), volání závodu (`x.calls` za hodinu), pauz z `cool`, `lag`, `coolClass` (třída `openrouter :free`), pauz OmniRoute (`paused`), `probeSlow`, `limited`, `flaky`, `deadModels`, `deadProviders`. Řádky s `status === 0` se přeskakují (rozpracované).

Úspěšnost: `okStatus(s)` = `200 ≤ s < 300`; `aborted499(r)` = `status === 499 && duration < 30000` – přerušení (poražený v závodě), nepočítá se jako chyba. `okPct = round(ok / (ok + fail) * 100)`. `medianMs` z `duration` úspěšných; `ttftMs`, `tokPerS` medián z volání závodu.

Stavy (`states`), pořadí přidání:
- `dead`: poskytovatel v `deadProviders` nebo model v `deadModels`;
- `paused`: pauza OmniRoute aktivní (`paused.get(key).until > now`);
- `limited`, `flaky` (z `omni.limited`, `omni.flaky`);
- `slow`: `omni.slow` nebo `probeSlow` aktivní;
- `cooling`: `cool` aktivní; `lagging`: `lag.until > now`;
- `classPaused`: pauza třídy `openrouter :free`, jen když není `paused`.

Řazení: `calls` sestupně, pak `winsTotal`, pak název.

### 4.4 Upozornění (`buildAlerts`)

Každé upozornění: `{ level, code, params, key }`. Úrovně `error` (0), `warn` (1), `info` (2); výstup se řadí podle úrovně. Texty pro log: `alertText` (`src/monitor.js:360`).

| code | level | podmínka (prahy doslova) |
|---|---|---|
| `omniDown` | error | komponenta `omniroute` `down` |
| `ocDown` | error | `opencode` `down` a `x.opencode.expected` |
| `raceDown` | warn | `race` `down` |
| `badKeys` | warn | `keys` `warn` |
| `disk` | warn | `disk` `warn` (volné < 2 GiB) |
| `webaiAttention` | warn | `webai` `warn` |
| `mostFail` | error | za 10 min aspoň 5 pokusů (`recent.length >= 5`) a víc než 50 % selhání (`bad.length / recent.length > 0.5`) |
| `modelFails` | warn | model má ≥ 3 selhání za 10 min (`e.n >= 3`) |
| `omniPaused` | info | pauza OmniRoute zbývá ≥ 10 min |
| `raceClassPaused` | info | pauza třídy `openrouter :free` zbývá ≥ 10 min a model není v `pausedUntil` |
| `slowCall` | warn | volání za 15 min, `totalMs > 120000` (120 s) |
| `stalled` | warn | volání za 15 min, `race.stalled` |
| `callError` | warn | volání za 15 min s chybou, ne „zrušeno klientem“ |
| `fallback` | warn | volání za 15 min, `race.fallback` (všichni závodníci selhali) |
| `retry` | warn | relace ve stavu `retry` |
| `sessionError` | error | chyba relace za 15 min (poslední) |
| `stuck` | warn | relace `busy`, poslední krok před > 5 min (`5 * MIN`) |
| `guard_retryabort` | warn | guard `retry-abort` za 15 min |
| `guard_block` | warn | guard `block` za 15 min |
| `guardContinue` | info | guard `continue` za 15 min |

Upozornění z pauz (`omniPaused`, `raceClassPaused`) se nevyhodnocují, když zbývá méně než 10 min. Klíč upozornění (`a.key`) je `code:` + JSON parametrů nebo vlastní (např. `modelFails:<model>`, `slowCall:<id>`). Při změně klíčů se do logu zapíše jen přírůstek nebo konec.

Klíče: u komponent je klíč roven kódu; dál `mostFail`, `modelFails:<model>`, `omniPaused:<model>`, `raceClassPaused:<model>`, `slowCall:<id>`, `stalled:<id>`, `callError:<id>`, `fallback:<id>`, `retry:<relace>`, `sessionError:<relace>:<at>`, `stuck:<relace>`, `guard:<kind>:<at>`, `guard:continue:<at>`. `callError` se nevydá, když má volání `race.stalled`, ani když chyba obsahuje `zrušeno klientem`. Změny si drží `alertChanges` v mapě `alertState`; volá se jen ze smyčky po 15 s.

Texty `alertText` (do logu jako `Monitor – upozornění (<level>): <text>`; konec jako `Monitor – upozornění skončilo: <klíč>`):

| code | text |
|---|---|
| `omniDown` | `OmniRoute neběží` + (`: <error>`) |
| `ocDown` | `server OpenCode neběží` |
| `raceDown` | `proxy závodu nenaběhla – dotazy jdou přímo na OmniRoute` |
| `badKeys` | `neplatné nebo odmítnuté klíče: <list>` |
| `disk` | `málo místa na disku (<gb> GB)` |
| `mostFail` | `většina pokusů o model selhává (<bad> z <all> za 10 min)` |
| `webaiAttention` | `Web AI potřebuje pozornost: <services> – zkontroluj Nastavení → Web AI (přihlášení, limit, zastaralé výběry)` |
| `modelFails` | `<model>: <n> selhání za 10 min (poslední <status> <error 120>)` |
| `slowCall` | `krok modelu <model> trval <s> s` |
| `omniPaused` | `<model>: OmniRoute ho po limitu poskytovatele drží v pauze do <until> (<reason>); czek-ai ho do závodu nedá, znovu zkusí v <retry>` |
| `raceClassPaused` | `<model>: OpenRouter denní free kvóta (limit účtu) – celá třída openrouter :free v pauze do <until>; czek-ai ji do závodu nedá, znovu zkusí v <retry>` |
| `stalled` | `vítěz závodu <model> zmlkl uprostřed odpovědi` |
| `callError` | `volání <model> skončilo chybou: <error 160>` |
| `fallback` | `všichni závodníci selhali, dotaz šel na celé combo <combo>` |
| `retry` | `relace <session> opakuje dotaz (pokus <attempt>): <msg 160>` |
| `sessionError` | `chyba relace <session>: <name> <text 160>` |
| `stuck` | `relace <session> pracuje, ale <min> min bez dokončeného kroku` |
| `guard_retryabort` | `guard zastavil nekonečné opakování: <msg 200>` |
| `guard_block` | `guard zablokoval nástroj: <msg 200>` |
| `guardContinue` | `guard poslal pokračování: <msg 200>` |

Čas v textu (`when`, `src/monitor.js:23`): dnes `HH:MM`, jinak `D. M. HH:MM`, u jiného roku s rokem.

### 4.5 Hlídač smyček v monitoru (guard)

`readGuard()` (`src/monitor.js:120` «readGuard() {») se volá při každém snímku. Když se velikost `guard.jsonl` od minula nezměnila, nedělá nic. Jinak čte posledních `min(velikost - pozice, 4 MiB)` bajtů souboru (`src/monitor.js:130` «const start = st.size - len;»); když přibylo víc než 4 MiB, starší řádky se přeskočí. Neúplný poslední řádek zůstane pro příští čtení (pozice = konec posledního `\n`). Ukládají se jen kinds z `GUARD_KINDS` (`src/monitor.js:31`): `block`, `continue`, `continue-skip`, `retry-abort`, `overflow`, `compact`, `compact-skip`, `background`, `timeout`, `tool-fail`, `autocheck-error`, `continue-error`, `start`. Položka: `{ at, kind, msg (400 znaků), why, session }`; `why` a `session` se berou z kořene nebo z `data`. Nejvýš 100 položek.

Zmenšení `guard.jsonl` (velikost menší než minule) vynuluje pozici. Čas položky je `t` (jinak `time`, jinak teď).

---

## 5. Hlídač czek-guard (`src/guard/index.mjs`)

`glog(kind, msg, data)` (`src/guard/index.mjs:57`):

```
const f = process.env.CZEK_GUARD_LOG;
if (!f) return;
try { fs.appendFileSync(f, JSON.stringify({ t: new Date().toISOString(), kind, msg, ...data }) + '\n'); } catch {}
```

Když proměnná není nastavená (úplný log vypnutý), nic se nezapisuje. Pole `data` se rozbalí do kořene řádku (ne pod `data`). Typické pole: `session`, `tool`, `file`, `why`, `count`, `model`, `error`, `args`, `attempt`, `ms`. Chyba zápisu se polyká.

Kinds podle volání `glog` v `src/guard/index.mjs` (podmínky popisují kapitoly 06–09):

| kind | kdy (zkráceně) |
|---|---|
| `start` | plugin načten pro složku; `options` |
| `snapshot`, `snapshot-error` | snímky OpenCode vypnuté / chyba při tom |
| `codemode` | MCP servery zpřístupněné přes Code Mode |
| `search-fallback`, `search-shim` | náhradní glob/grep |
| `toolgate` | skupiny nástrojů relace |
| `teacher`, `preset`, `preset-combo` | pravidla učitele, presety |
| `complaint` | uživatel píše, že oprava nezabrala |
| `rescue` | stránka z chatu uložena do souboru |
| `zen-tier`, `zen-fail`, `zen-retry-abort`, `zen-watchdog-abort` | Zen modely a záloha |
| `retry-resume`, `retry-resume-skip`, `retry-resume-giveup`, `retry-resume-cancel` | pokračování po přetížení |
| `retry-abort`, `retry-abort-error` | zastavení opakování / zastavení relace selhalo |
| `continue`, `continue-skip`, `continue-error` | automatické pokračování (`why` určuje důvod) |
| `loop-stop` | opakované volání i po zablokování |
| `ralph-start`, `ralph-round`, `ralph-cancel`, `ralph-done`, `ralph-ask`, `ralph-max`, `ralph-skip` | smyčka `/ralph`; poslední čtyři píše `src/guard/index.mjs:359` «const end = (kind, msg) => { ralph.delete(id); glog(kind» |
| `rate-limit`, `overflow` | dočasný limit poskytovatele / přetečení kontextu |
| `compact`, `compact-skip`, `compact-error`, `compaction-guard` | zkrácení kontextu |
| `keep-request`, `keep-request-error` | vrácení zadání po zkrácení |
| `trim`, `baseprompt`, `claude55` | úpravy promptu a historie |
| `args`, `edit-fix`, `edit-hint` | oprava argumentů a editů |
| `widekill`, `widen`, `timeout`, `background`, `release` | úpravy a zákazy příkazů |
| `block` | `ZABLOKOVÁNO <tool>: <msg>`; `args` celé |
| `blind-write`, `omission`, `omission-pass` | zápis do neotevřeného souboru, zástupný komentář |
| `shrink` | výstup zkrácen pro model; `original` i `shortened` celé |
| `shape`, `same-output` | zkrácený výpis (jen když ubylo přes 2000 znaků), odkaz místo opakovaného výstupu |
| `note` | poznámka modelu k nástroji |
| `autocheck`, `autocheck-error` | kontrola po editu |
| `desktop-<druh>`, `desktop-build` | upozornění k desktopové appce |
| `foot-year` | zastaralý rok v patičce |
| `webcheck`, `webcheck-stop`, `webcheck-error`, `game-inline` | kontrola hotového webu |
| `tool-fail` | `src/guard/index.mjs:1452` «glog('tool-fail',»; `args`, `error` |

Monitor čte z `guard.jsonl` jen kinds z `GUARD_KINDS` (4.5); úplný log (`fullLog.follow`) čte všechny.

---

## 6. Využití limitů (`src/usage.js`, `src/usageView.js`)

### 6.1 Zápis

Záznam plní jen záložní proxy (`src/proxy.js`); volání přes závod a OmniRoute se do `usage.json` nezapisují. Proxy volá `tracker?.record({ provider, providerName, model, ok, kind, error, usage, rate, tier, project })` po úspěchu i chybě pokusu (`src/proxy.js:750` «usage: used, rate: r.rate»); `kind` chyby je `'server'`, `'network'` nebo druh z `ProviderError`.

`rate` vzniká v `rateHeaders` (`src/llm.js:41` «function rateHeaders(h) {»): `{ reqLimit, reqRemaining, reqReset, tokLimit, tokRemaining, tokReset }` z hlaviček `x-ratelimit-*` / `ratelimit-*`; `null`, když žádná není. `tier` se uloží u modelu.

V `src/` nikdo nevolá `Usage.snapshot`, `project` ani `allProjects`; soubory appka po startu jen načte a dál do nich zapisuje. `tracker` je instance `Usage` (`src/main.js:1011`: `new Usage(<userData>/usage.json, <userData>/usage-projects.json)`).

`record(e)` (`src/usage.js:55`):
- `rollDay()`: když se den změnil (`today()` = UTC `YYYY-MM-DD`), `data` se nahradí prázdným `{ day, providers: {} }`;
- zvýší `requests`, `ok`/`errors`, `tokensIn` (`usage.prompt_tokens`), `tokensOut` (`usage.completion_tokens`), `lastAt` u poskytovatele i modelu; `rate` (hlavičky limitu) se uloží s časem;
- `m.lastError` = `{ kind, message (200 znaků) }` nebo `null` při úspěchu;
- `recordProject` (klíč = složka bez lomítek, malá písmena, `projKey`).

`scheduleSave()` odloží zápis o 2 000 ms (`setTimeout`); `flush()` zapíše oba soubory (`JSON.stringify`, bez odsazení). Při `before-quit` se volá `src/main.js:4706` «usageTracker?.flush();».

Při prvním spuštění po migraci se `usage.json`, `usage-projects.json` a `sessions` kopírují ze staré složky `%APPDATA%\Zdarma` (`src/main.js:363` «'usage.json', 'usage-projects.json', 'sessions'»), když v nové neexistují.

### 6.2 Zobrazení (`src/usageView.js`)

Volání mimo OmniRoute (start appky, vlastní směrování) přičte `withDirect` z `usage.json` (`src/usageView.js:37` «function withDirect(today»); bez nich přehled hlásil, že dnes nic neodešlo.

`usageView(today, snap, nameOf)` (`src/usageView.js:10` «function usageView(today, snap») spojí dnešní data z OmniRoute (`omniToday()`, `src/main.js:2958`) a snímek monitoru. `omniToday` (výsledek drží 10 000 ms; vynechá testovací řádky `isTestRow` a model `model-sync`) bere `GET /api/usage/call-logs?limit=2000`, počítá jen řádky od místní půlnoci a dá každé dvojici `prov/model`: `calls`, `ok`, `errors`, `tokens` (`in + out`), `okAt` (poslední úspěch), `quotaAt` (poslední chyba, jejíž text odpovídá `QUOTA_RE`), `lastError` (text ≤ 140 znaků).

`QUOTA_RE` (`src/usageView.js:4`): `/per[- ]?day|daily|quota|insufficient|out of credits|add \d+ credits/i`.

Stav poskytovatele:
- `limit`, když `quotaAt > okAt` (naposledy odmítl kvótou a od té doby neodpověděl), nebo když má všechny modely v pauze;
- `ok`, když má aspoň jeden úspěch;
- `silent` jinak.

`until` u limitu: nejdřív pauza z monitoru (`pausedUntil`, `classUntil`) když všechny modely jsou v pauze; jinak reset podle `RESET`: `openrouter` = 00:00 UTC, `gemini` = 08:00 UTC (`nextUtc`, `src/usageView.js:6–7`).

Ze snímku monitoru se předpona `z-` u poskytovatele odstraní a berou se jen poskytovatelé, kteří dnes něco dělali. U řádku se uvádějí nejvýš 3 modely s nejvíc úspěchy (bez `:free`). Řazení: `ok` první, pak tokeny, pak volání. Zůstatky (`money`) jen s konečným `remainingUsd`.

---

### 6.3 Tiery (`src/tierView.js`)

Nahoře ve Využití je karta každého tieru: minulý → aktuální → další model, pod nimi proužek všech modelů v pořadí. Kliknutí rozbalí celý seznam: nejdřív kdo teď může odpovídat, pak záloha přímo v OpenCode, nakonec kdo teď nejde a proč.

- `tierSnapshot()` (`src/main.js:3493` «async function tierSnapshot() {») skládá data jen z paměti appky: pořadí `omni.arrange(baseLists)`, pauzy OmniRoute, `raceProxy.voice`, běžící závody. V záložním režimu `tiers.order`. Okno se ptá po 2 s (`src/ocSettings.js:361` «async function loadTiers() {»), jen když je oddíl vidět, a překreslí jen změnu.
- `tierHistory` (`src/tierView.js:19` «function tierHistory({ file = null, delay = 2000 } = {}) {»): kdo v tieru odpovídal, 12 posledních střídání na tier, soubor `tier-history.json`. Plní ho hotová volání závodu (jen `agent`, stav 2xx, combo `zdarma-*`), záložní proxy a volné modely OpenCode (`zen-tier` z guardu). Prázdná historie se doplní ze záznamu volání za poslední dva dny (`seed`). `left` = proč předchozí skončil: `limit`, `big`, `gone`, `error`, `slow`, `turn` (jiný byl rychlejší).
- Aktuální = vítěz běžícího závodu, jinak na koho se čeká, jinak kdo odpověděl naposledy. Další = první z `raceCandidates` po řazení `raceProxy.front` (`src/race.js:1721` «front: (list, last = null) => {»), který není aktuální; u rozpoznaného oboru úlohy může závod začít jiným.
- Kdo vede: `zenFirst(tier)` (`src/main.js:3548` «function zenFirst(tier, all = false) {») pro `max`, `high` a `auto` vrátí volné modely přímo v OpenCode, které mají v `src/model-evidence.json` dokončené skutečné úlohy, seřazené podle počtu kroků. Guard (`src/guard/zen-tiers.mjs`) jim dá zprávu; po chybě pokračuje na tieru závodem a model má pauzu 2 minuty, po vyčerpaném limitu 30. Zpráva s obrázkem jde vždy závodem. `CZEK_ZEN_FIRST=0` vypne. Měřeno 26. 12. 2026 na stejném úkolu: závod Max se do 240 s nevešel (28 z 29 testů), DeepSeek V4.1 Flash 61 s a 29 z 29, Hy4 Flash 119 s a 29 z 29 (`test/app-zen-first.js`, `test/zen-first.mjs`).
- `pace` a `weak`: tři kroky tieru po sobě za 6 minut bez prvního slova do 15 s → `gatewayReady` vrátí `false` a příští zprávu vezme volný model přímo v OpenCode (jen se zapnutým `ocBuiltinFree`). Podmínky OpenCode dovolují jeho volné modely jen v OpenCode, proto nejdou přes závod.

## 6a. Diagnostické soubory záložní proxy (`diagnostics/`)

Nezávisí na úplném logu a klíče nemaskuje.

- `requests.jsonl`: jeden řádek na požadavek záložní proxy: `{ at, requested, via, combo?, project, msgs (počet), estTok, maxTokensReq, tools (počet), attempts[], ok, status?, error?, model, ms }`. Nad 8 MiB se před zápisem přejmenuje na `.1` (`src/diagnostics.js:9` «const MAX_TRACE_BYTES = 8 * 1024 * 1024;»).
- `live.jsonl`: `{ t, src, kind, … }` (rotace nad 20 MiB, `src/main.js:119` «diag.jsonlWriter(LIVE_FILE(), 20 * 1024 * 1024)»). `src: 'proxy'`: `req` (počet zpráv, odhad tokenů, poslední zpráva do 400 znaků) a `res`. `src: 'omni'`, `kind: 'chain'`: pokusy uvnitř OmniRoute podle correlation ID, dotaz 1500 ms po odpovědi. `src: 'oc'`: píše ho smyčka událostí OpenCode vždy, když běží (`src/main.js:4119` «const summarize = diag.opencodeEventSummarizer((r) => liveWrite(r));»): `status`, `session-error` (600), `compacted`, `step` (model, ms, tokeny, finish), `tool` (input 600, output 800), `user` a `say` (1500), `compaction`, `permission` (400). Zapsané díly si pamatuje v množině, kterou nad 20 000 smaže.
- `full.jsonl`: celé `messages`, parametry, jména nástrojů a odpověď (`out`) nebo chyba každého požadavku záložní proxy (rotace nad 60 MiB, `src/main.js:120` «diag.jsonlWriter(FULL_FILE(), 60 * 1024 * 1024)»; `src/proxy.js:345` «const cap = (rec) => { if (!capture) return;»).
- `endpoint.json`: `{ version, pid, at, proxy, diag, live, full, requests, files }`.

Záložní proxy na `127.0.0.1` vydává přes GET `/zdarma/diag`, `/zdarma/live`, `/zdarma/full`, `/zdarma/requests` (parametr `n` omezený na 1–2000; bez něj 200, 5, 100). Požadavek s hlavičkou `Origin` odmítne kódem 403. Export z Nastavení → Diagnostika uloží výsledek `diagData` na plochu jako `czek-ai-diagnostika-<čas>.json` (`src/main.js:4246` «ipcMain.handle('diag:export'»); obsahuje statistiky, posledních 200 záznamů `requests`, pokusy OmniRoute, rozbor relací z `opencode.db`, 150 řádků `zdarma.log` a 80 chyb z `app.log` OmniRoute.

---

## 7. Report o výkonu (`src/selfReport.js`)

### 7.1 Vstup a výstup

`generateReport({ dir, days, outDir, now })`: čte soubory `YYYY-MM-DD.jsonl` z `dir` (= `logs/`) jen přímo ve složce (regulár `^\d{4}-\d{2}-\d{2}\.jsonl$`, takže `guard.jsonl` a `*.msgs.jsonl` se přeskočí). Vezme posledních `days` souborů (výchozí 2, `Math.max(1, opts.days ?? 2)`), čte je po řádcích (`readline`), každý řádek `JSON.parse`, rozbité se přeskočí. Zapíše jediný Markdown `outDir/<nejnovější den>.md` a maskuje ho `mask()`.

`writeSelfReport(reason, days = 1)` (`src/main.js`): když `settings.selfReport === false`, nic. Jinak `days` (výchozí 1); když `r.steps === 0` a `days < 3`, zopakuje s 3 dny (`src/main.js`, řádek s `if (!r.steps && days < 3)`). Vrací cestu k souboru nebo `''`. Spouští se: z menu „Report o výkonu“ (`reason: 'menu'`), z okna Monitor (`'monitor'`), z příkazové řádky `--self-report` nebo `--self-report=<dny>` (`'cli'`, výchozí 2 dny), při zavření appky s aktivitou modelu (`'zavření'`, když `sawModelActivity`).

`reportOutDir()`: když `keysFilePath()` leží ve složce `private`, report jde do `<klon repa>/docs/self-report`; jinak do `<userData>/self-report`.

### 7.2 Prahy (`T`, `src/selfReport.js:13–20`)

| konstanta | hodnota | význam |
|---|---|---|
| `modelMinCalls` | 3 | nejméně skutečných volání, aby model šel hodnotit |
| `modelErrRate` | 0.2 | chybovost, nad kterou je model „bad“ |
| `modelSlowMs` | 60000 ms | průměr nad tím = pomalý |
| `modelPersistMin` | 5 | nejméně chyb, aby šlo o „dead“ |
| `persistShare` | 0.6 | podíl trvalých chyb (jiná / 401/403) pro „dead“ |
| `offlineShare` | 0.6 | podíl chyb sítě pro „offline“ |
| `toolSlowMs` | 30000 ms | nástroj nad tím se počítá jako pomalý |
| `toolSlowCount` | 3 | počet pomalých volání pro nález |
| `toolNearKillMs` | 110000 ms | blízko 120 s limitu nástroje |
| `toolSaneMaxMs` | 900000 ms (15 min) | delší čas = uspání PC, vynechá se |
| `editFails` | 3 | nepovedené edity |
| `httpFails` | 3 | trvalé HTTP chyby |
| `repeatCmd` | 3 | stejný bash příkaz |
| `todoStreak` | 5 | `todowrite` za sebou |
| `guardType` | 3 | stejný typ hlídače |
| `ipcTotal` | 100 | součet `ipc-repeats` (informativně) |
| `ipcHuge` | 5000 | nález |
| `noModelMin` | 3 | hlášení „bez modelů“ |
| `startMs` | 90000 ms | start → první odpověď nad tím |
| `idleMs` | 600000 ms | nad tím = appka čekala nečinně (poznámka) |
| `compactMin` | 1 | přetečení kontextu |

### 7.3 Klasifikace chyb (`classify`, `src/selfReport.js:66`)

Pořadí podmínek:
1. text chyby obsahuje `ENOTFOUND|getaddrinfo|fetch failed|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|socket hang up` (`OFFLINE_RE`, `src/selfReport.js:24`) → `síť/offline`;
2. `/aborted|AbortError/i` nebo status `0` nebo `499` → `přerušeno` (poražený v závodě, zrušení; není to chyba modelu);
3. `429` → `rate-limit (denní)`;
4. `503` nebo `529` → `přetížený`;
5. `401` nebo `403` → `klíč/autorizace`;
6. jinak `jiná`.

Model je `bad`, když `realCalls >= 3` a `realErr / realCalls > 0.2` (přerušení se nepočítají). `dead`, když `realErr >= 5` a podíl `jiná + klíč/autorizace` mezi chybami je aspoň `0.6`. Report je `offline`, když `offAll >= 3`, `offAll / errAll >= 0.6` a zároveň `okAll < 3`; pak se jednotlivé modely neuvádějí jako nálezy, jen souhrnná poznámka.

### 7.4 Co se počítá z jednotlivých záznamů (`ingest`, `src/selfReport.js:127`)

| kind / podmínka | co se počítá |
|---|---|
| `start` | `starts`, `pendingStart` |
| `message-done`, `model-text`, `step-finish`, `call` se status 200 | odpověď modelu → `activeDays`, pár start → odpověď (`gaps`) |
| `step-start` / `step-finish` | `stepStart` (podle `messageID`), počet kroků, tokeny, `stepMs`, `outTrunc` když `reason === 'length'` |
| zpráva s `kontext zkrácen (compaction)` | `compactions` |
| `call` | `models[model]` (kromě `connection-test`, `model-sync`): volání, ok, chyby podle třídy, `duration`; HTTP chyby `jiná` a `klíč/autorizace` do `http` |
| zpráva s `timeout` (kromě `bez modelů` a `kontrola zdraví/čela`) | `timeouts` |
| `tool-completed` / `tool-error` | `invalid` (`unavailable tool '<jméno>'`), `bashRepeat`, `failEdits` (edit/multiedit), `todoRun` |
| `tool-completed` s časem | součty na nástroj; čas nad 900 s se vynechá (`idleInflated`) |
| `guard` (kromě `automatická kontrola` / `kontrola po editu`, `plugin načten`, `poznámka modelu k write|edit|multiedit`) | počítadlo podle prvního slova textu (`guards`) |
| `ipc-repeats` | `ipc` (součet čísel) |
| zpráva `bez modelů`, `prázdn… výb`, `žádný model` | `noModelN` |

U `guard` je `data` celý rozparsovaný řádek `guard.jsonl`, text je tedy `d.msg` (bez předpony `czek-guard: `). Typ pro počítadlo je první slovo textu (`src/selfReport.js:222` «const type = text.split(/[\s:(]/)[0]»), takže všechny zprávy začínající `relace <id>:` se sčítají pod typem `relace`. Regulární výrazy pro `timeout`, `bez modelů` a `kontext zkrácen (compaction)` se zkouší na `msg` každého záznamu, včetně textů modelu a uživatele.

### 7.5 Sekce reportu

Sekce: 1 Souhrn (vždy), 2 Modely, 3 Nástroje, 4 Chyby, 5 Smyčky a plýtvání, 6 Start, 7 Kontext. Sekce se vypisuje, jen když má nález (`flags`), poznámku (`notes`) nebo je souhrn. Závěr: `## Co z toho může Claude opravit` s akcemi, nebo `Bez zásadních nálezů.` Nálezy jsou řádky `- POZOR …`.

---

## 8. Výsledky z chatu (`src/result.js`)

Není to log, ale čte historii relace a zapisuje nic. `results(messages, dir)` vrací nejvýš dva výsledky posledního tahu, který nějaký má: `{ kind: 'app'|'page'|'doc'|'url', path, name, dir }`. Prochází tahy od konce, nejvýš 12 tahů zpět (`MAX_BACK = 12`).

Přípony: aplikace `\.(?:exe|msi|appimage)$`, stránka `\.html?$`, dokument `\.(?:pdf|docx|pptx|xlsx|csv|png|jpe?g|gif|svg|mp4|webm|stl|step|3mf|zip|vsix|apk)$`. Z nástrojů `write`, `edit`, `multiedit`, `apply_patch`, `patch`, `site_start`, `game_start`, `clone_site`, `design` se berou cesty (váha 2; web source → stránka `index.html` váha 1,5). Z `bash` cesty `.exe` v příkazu (váha 1) a v posledních 6 000 znacích výstupu, adresy `http://localhost:<port>` nebo `127.0.0.1` a `file://`. Z posledního textu asistenta cesty (váha 3, holé jméno 2,5). Vyřazení: cesty v `node_modules`, `.git`, `Program Files`, `AppData` a podobně (`FOREIGN`), složky `tmp`, `temp`, `test`, `fixtures`, `win-unpacked` (`SCRATCH`, −2), `target/release|debug` (−1), obrázky v `assets` (−2 u dokumentů), stránka musí jít otevřít bez serveru (`opensAlone`, bez vstupu Vite/Reactu). URL se ověří `fetch` s časovým limitem 900 ms (`alive`, `status < 500`, bez následování přesměrování). Výsledek musí mít váhu ≥ 1.

Volá ho IPC `oc:result` (`src/main.js:3647` «ipcMain.handle('oc:result'») nad posledními 120 zprávami relace. Úplné výrazy: `src/result.js:17` «const FOREIGN =» zahrnuje `node_modules`, `.git`, `.cargo`, `.rustup`, `Program Files`, `Program Files (x86)`, `Windows`, `AppData`, `.config`, `.claude`, `.czek`, `.vscode`, `deps`, `incremental`; `src/result.js:18` «const SCRATCH =» zahrnuje složky `tmp`, `.tmp`, `temp`, `test`, `tests`, `fixtures`, `coverage`, `win-unpacked` a jméno souboru začínající `test`, `tmp`, `debug`, `setup-`. Uvnitř projektu se oba zkouší jen na relativní cestě. Úpravy váhy: aplikace +1, dokument −1, SCRATCH −2, `target/…/release|debug` −1, dokument ve složce assetů −2. Opakovaný nález s jinou vahou bere vyšší z obou a přičte 0,5; holé jméno v posledním textu přidá stávající cestě 1,5. URL z bash má váhu 1, z posledního textu 3 (+0,5 ve výsledku); zkouší se nejvýš 3 a bere první živá. Druhý výsledek musí být jiného druhu a mít váhu ≥ 2,5. Tahy dělí zprávy uživatele s vlastním textem nebo souborem; zprávy se `summary` se vynechávají. Stránka se k webovému zdroji hledá jako `index.html` nejvýš 4 úrovně nahoru v rámci projektu.

---

## 9. Jak zrekonstruovat jeden krok agenta

1. ID relace (`ses_…`) a den (UTC) určí soubor `logs/YYYY-MM-DD.jsonl`. Řádky relace mají ID v `data.part.sessionID`, `data.info.sessionID` nebo `data.sessionID`.
2. Krok ohraničují `step-start` a `step-finish` se stejným `data.part.messageID`; `step-finish` nese `data.part.tokens` a `data.part.reason`. Model je v `message` / `message-done` (`data.info.providerID`, `modelID`).
3. Volání modelu: v `logs/calls/<den>.jsonl` řádek se stejným `headers['x-czek-session']` a `t` těsně před krokem. `t` je začátek volání, `t + totalMs` konec. Sdílené ID mezi krokem a voláním v záznamech není.
4. Detail: IPC `monitor:call` s `id` (okno Monitor) nebo `CallLog.read(id)`: `messages` složené z `msgs.jsonl`, `toolDefs`, `response`, `params`, `runners`.
5. Pokusy v OmniRoute: řádky `src: 'omniroute'`, `kind: 'call'` v okně `t` až `t + totalMs` (`data.requestedModel`, `data.model`, `data.status`, `data.duration`, `data.error`). Záznam neobsahuje zprávy a ID relace se z něj v tomto kódu nečte.
6. Průběh závodu: `src: 'race'` v úplném logu, pole `race` a `runners` v řádku volání.
7. Nástroje: `kind` začínající `tool-`; `data.part.tool`, `data.part.state.input`, `data.part.state.output` nebo `error`.
8. Zásahy hlídače: `src: 'czek-guard'` (nebo `logs/guard.jsonl`), relace v poli `session`.
9. Chyby: `message-error`, `session-error`, `rate-limit`, `overflow`, v `zdarma.log` `[závod] … selhalo`.

Bez úplného logu zůstávají `opencode.db`, `opencode.log`, `diagnostics/live.jsonl`, `zdarma.log` a záznamy OmniRoute. Otisky v `calls` odkazují jen na soubory téhož dne; po smazání nebo po překročení 2 GiB chybí a `read` vrátí náhradní text.

Po restartu appky se `guard.jsonl` vyprázdní (při zapnutí logu), `CallLog` načte souhrny z konce dnešního souboru (nejvýš 8 MiB, 300 položek) a naplní otisky, `usage.json` se převezme jen se shodným dnem, úplný log pokračuje v souboru téhož dne. Paměť monitoru (řádky, relace, guard, upozornění) začíná prázdná. Report při zavření se píše, jen když proud událostí v tomto běhu obsahoval `"step-finish"`.

---

## 10. Konstanty

| jméno | hodnota | jednotka | význam | kotva |
|---|---|---|---|---|
| `FullLog.retentionDays` (výchozí) | 30 | dny | smazání `YYYY-MM-DD.jsonl` starších | `src/fullLog.js:47` «this.retentionDays = o.retentionDays ?? 30;» |
| `REPEAT_EVERY_MS` | 300000 | ms (5 min) | interval souhrnu `event-repeats` | `src/fullLog.js:38` «const REPEAT_EVERY_MS = 5 * 60 * 1000;» |
| interval sledování souborů | 2000 | ms | `follow` kontroluje přírůstek | `src/fullLog.js:246` «const timer = setInterval(tick, 2000);» |
| max čtení `follow` | 8 388 608 | B (8 MiB) | strop jednoho čtení | `src/fullLog.js:232` «const len = Math.min(st.size - pos, 8 * 1024 * 1024);» |
| limit map dílů | 50000 | položky | paměť deduplikace dílů | `src/fullLog.js:200` «if (this.parts.size > 50000)» |
| limit map zpráv | 5000 | položky | paměť stavu zpráv | `src/fullLog.js:158` «if (this.msgs.size > 5000)» |
| `CallLog.retentionDays` | 7 | dny | smazání souborů `calls/` | `src/callLog.js:63` «this.retentionDays = o.retentionDays ?? 7;» |
| `CallLog.maxDayBytes` | 2 147 483 648 | B (2 GiB) | nad tím jen metadata a text 500 znaků | `src/callLog.js:64` «this.maxDayBytes = o.maxDayBytes ?? 2 * 1024 ** 3;» |
| `CallLog.keep` | 300 | položky | souhrny v paměti pro monitor | `src/callLog.js:65` «this.keep = o.keep ?? 300;» |
| zkrácení textu při capped | 500 | znaky | odpověď nad denním limitem | `src/callLog.js:159` «text: clip(line.response.text, 500)» |
| délka otisku | 16 | znaky hex | `hash` sha1 zkrácený | `src/callLog.js:16` «.digest('hex').slice(0, 16);» |
| výstupní tokeny odhad | 4 | znaky na token | jen bez `completion_tokens` | `src/callLog.js:52` «JSON.stringify(resp?.toolCalls \|\| []).length) / 4);» |
| minimální doba pro tok/s | 200 | ms | nižší genMs = bez tok/s | `src/callLog.js:53` «genMs > 200 && out ?» |
| chyba v souhrnu volání | 300 | znaky | `error` v `summary` | `src/callLog.js:132` «error: rec.error \|\| (r.error ? (r.error.message» |
| přerušení závodu | 30000 | ms | `499` kratší než tohle = přerušení (monitor) | `src/monitor.js:16` «const aborted499 = (r) => Number(r.status) === 499» |
| okno OmniRoute v monitoru | 120 | min | řádky `omniRows` | `src/monitor.js:75` «if (!(now - r.at <= 120 * MIN)) this.omniRows.delete(id);» |
| okno volání pro stav modelu | 60 | min | `buildModels` | `src/monitor.js:197` «if (now - r.at > 60 * MIN) continue;» |
| počet sezení v monitoru | 30 | položky | `sessions` | `src/monitor.js:113` «if (this.sessions.size > 30) {» |
| chyby sezení v monitoru | 20 | položky | `errors` relace | `src/monitor.js:111` «if (s.errors.length > 20)» |
| guard položky v monitoru | 100 | položky | `this.guard` | `src/monitor.js:148` «if (this.guard.length > 100)» |
| čtení guard.jsonl | 4 194 304 | B (4 MiB) | strop jednoho čtení | `src/monitor.js:128` «Math.min(st.size - this.guardPos, 4 * 1024 * 1024)» |
| zobrazená volání | 60 | položky | `calls` ve snímku | `src/monitor.js:159` «const calls = (x.calls \|\| []).slice(-60).reverse();» |
| zobrazené sezení | 8 | položky | `sessions` ve snímku | `src/monitor.js:160` «.slice(0, 8)» |
| zobrazený guard | 30 | položky | `guard` ve snímku | `src/monitor.js:161` «const guard = this.guard.slice(-30).reverse();» |
| okno chyb modelu | 10 | min | `mostFail`, `modelFails` | `src/monitor.js:327` «const recent = oneOmniResult(rows, nodeToProv).filter((r) => now - r.at <= 10 * MIN» |
| min. volání pro mostFail | 5 | volání | `mostFail` | `src/monitor.js:329` «if (recent.length >= 5 && bad.length / recent.length > 0.5)» |
| podíl chyb pro mostFail | 0.5 | podíl | `mostFail` | `src/monitor.js:329` «bad.length / recent.length > 0.5» |
| selhání modelu | 3 | selhání za 10 min | `modelFails` | `src/monitor.js:333` «if (e.n >= 3) add('warn', 'modelFails'» |
| pauza OmniRoute: práh zobrazení | 10 | min | `omniPaused` / `raceClassPaused` | `src/monitor.js:336` «m.pausedUntil - now < 10 * MIN» |
| pomalé volání | 120000 | ms | `slowCall` | `src/monitor.js:349` «if (c.totalMs > 120000)» |
| okno volání pro upozornění | 15 | min | `slowCall`, `stalled`, `callError`, `fallback` | `src/monitor.js:348` «if (now - c.t > 15 * MIN) continue;» |
| zaseknutá relace | 5 | min bez kroku | `stuck` | `src/monitor.js:360` «now - activeFrom > 5 * MIN» |
| nízké místo na disku | 2 147 483 648 | B (2 GiB) | `disk` | `src/monitor.js:300` «if (x.diskFree != null) c.push({ id: 'disk'» |
| interval snímku monitoru | 15000 | ms | `monitor-now.json` a upozornění do logu | `src/main.js:2614` «}, 15000).unref?.();» |
| interval volání OmniRoute do úplného logu | 10000 | ms | `call` řádky | `src/main.js:2151` «}, 10000);» |
| interval čtení snímku monitoru (OmniRoute řádky) | 8000 | ms | `addOmniRows` z `monitorSnapshot` | `src/main.js:2562` «Date.now() - omniRowsAt > 8000» |
| limit call-logs pro monitor | 300 | řádky | `monitorSnapshot` | `src/main.js:2564` «try { monitor.addOmniRows(await omni.api('GET', '/api/usage/call-logs?limit=300'));» |
| `MAX_TRACE_BYTES` | 8388608 | B | rotace `requests.jsonl` | `src/diagnostics.js:9` «const MAX_TRACE_BYTES = 8 * 1024 * 1024;» |
| rotace `live.jsonl` | 20971520 | B | přejmenování na `.1` | `src/main.js:119` «diag.jsonlWriter(LIVE_FILE(), 20 * 1024 * 1024)» |
| rotace `full.jsonl` | 62914560 | B | přejmenování na `.1` | `src/main.js:120` «diag.jsonlWriter(FULL_FILE(), 60 * 1024 * 1024)» |
| retence záznamů OmniRoute | 7 | dny | `CALL_LOG_RETENTION_DAYS` | `src/omniroute.js:454` «CALL_LOG_RETENTION_DAYS: '7',» |
| obnova seznamu klíčů pro masku | 60000 | ms | `mask` | `src/fullLog.js:96` «if (Date.now() - this.secretAt > 60000) {» |
| obnova okna Monitor | 2000 | ms | dotaz na snímek | `src/renderer/monitor.js:235` «setInterval(refresh, 2000);» |
| souhrny po restartu | 8388608 | B | čtení konce dnešního `calls` | `src/callLog.js:172` «const len = Math.min(st.size, 8 * 1024 * 1024);» |
| poražený v `runners.partial` | 1500 | znaky | text a úvahy | `src/race.js:1117` «text: part.text.slice(0, 1500)» |
| limit call-logs pro logování | 200 | řádky | `fullLog` interval | `src/main.js:2137` «/api/usage/call-logs?limit=200» |
| limit call-logs pro dnešní využití | 2000 | řádky | `omniToday` | `src/main.js:3381` «/api/usage/call-logs?limit=2000» |
| rotace zdarma.log | 1048576 | B (1 MB) | přejmenování na `.old` | `src/main.js:176` «if (fs.statSync(f).size > 1024 * 1024)» |
| souhrn IPC opakování | 300000 | ms (5 min) | `ipc-repeats` | `src/main.js:80` «}, 300000).unref?.();» |
| zpoždění zápisu usage | 2000 | ms | `scheduleSave` | `src/usage.js:84` «this.saveTimer = setTimeout(() => this.flush(), 2000);» |
| časový limit URL v výsledku | 900 | ms | `alive` v `result.js` | `src/result.js:113` «AbortSignal.timeout(900)» |
| zpět v chatu | 12 | tahy | `MAX_BACK` v `result.js` | `src/result.js:20` «const MAX_BACK = 12;» |
| čtení výstupu nástroje | 20000 | znaky | `out` u výsledků | `src/result.js:81` «String(p.state.output \|\| '').slice(0, 20000)» |
| výstup bash pro cesty | 6000 | znaky (posledních) | `result.js` | `src/result.js:94` «out.slice(-6000)» |
| vzorek URL v bash výstupu | 4000 | znaky (posledních) | `result.js` | `src/result.js:96` «out.slice(-4000)» |
| reset OpenRouter | 0 | UTC hodina | denní limit | `src/usageView.js:7` «const RESET = { openrouter: (now) => nextUtc(now, 0)» |
| reset Gemini | 8 | UTC hodina | denní limit (půlnoc Kalifornie) | `src/usageView.js:7` «gemini: (now) => nextUtc(now, 8)» |

Prahy reportu (`T` v `selfReport.js`) jsou uvedené v 7.2; kotva pro všechny: `src/selfReport.js:14` «modelMinCalls: 3, modelErrRate: 0.2, modelSlowMs: 60000,».

---

## 11. Vypínače a proměnné prostředí

| vypínač | kde | výchozí | účinek |
|---|---|---|---|
| `CZEK_FULL_LOG=1` | `fullLogWanted` (`src/main.js:1777`) | nevynuceno | zapne úplný log (a volání) i bez nastavení |
| `settings.fullLog` | nastavení appky, menu, IPC `monitor:fullLog` | `!!keysFilePath()` | zapne/vypne úplný log |
| `settings.selfReport === false` | `writeSelfReport` (`src/main.js`) | zapnuto | vypne report o výkonu (vrátí `''`) |
| `ZDARMA_USER_DATA` | `app.getPath('userData')` přesměrování | – | všechny logy jdou do této složky (testy) |
| `ZDARMA_HIDDEN=1` | okna Monitor (`show`) | – | okno se nezobrazí |
| `CZEK_GUARD_LOG` | nastavuje appka (`src/main.js`), čte guard | nastaví se při zapnutém logu | bez něj guard nezapisuje; appka ji maže při vypnutí |
| `ZDARMA_DEBUG` | `watchWindow` | nevynuceno | všechny zprávy konzole a události načítání do `zdarma.log` |
| `CZEK_FC_REQLOG=<soubor>` | `src/figcraft.js` | nevynuceno | záznam požadavků serveru FigCraft do souboru |
| `OPENCODE_LOG_LEVEL` | OpenCode | INFO | úroveň logu OpenCode |
| `settings.proxy === false` | `startProxy` | zapnuto | záložní proxy neběží, `diagnostics/requests.jsonl`, `full.jsonl` a `usage.json` se neplní |
| `keysFile` (`private/keys.json`) | `keysFilePath()` | najde klon repa | určuje default `fullLog` a složku reportu (`docs/self-report`) |
