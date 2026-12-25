# Prohlížeč agenta, okna desktopových appek a pohled na obrazovku

Stav: v tomto repozitáři. Kapitola popisuje, co kód dělá teď. Hodnocení a návrhy v ní nejsou.

Agent (OpenCode) ovládá prohlížeč czek-ai třemi nástroji: `browser` a `browser_js` (plugin czek-guard, `src/guard/browser.mjs`) a `look` (`src/guard/look.mjs` + `src/guard/look.ps1`). Nástroje `browser` a `browser_js` posílají HTTP POST na race proxy (`/czek/browser/<akce>`), proxy předá akci do `src/browserMain.js`, který drží jednu stránku jako Electron `WebContentsView` a ovládá ji přes `webContents.debugger` (Chrome DevTools Protocol) v `src/browserCdp.js`. Stejnou cestou se ovládají okna desktopových appek (Tauri/WebView2 nebo Electron) v režimu `open app=…` (`src/browserApp.js`). Nástroj `look` jen pořídí snímek okna přes `PrintWindow`; popis snímku dělá model s viděním přes `/czek/vision`. Výstup každé akce je text pro model; plná data (PNG, JSON, HTML, snapshot) se ukládají na disk.

Vstup: volání nástrojů `browser`, `browser_js`, `look` z OpenCode; zpráva uživatele (resetuje brzdu smyček, sekce 4); vypínače z proměnných prostředí (tabulka vypínačů na konci).

Výstup: textová odpověď nástroje; soubory v `<projekt>/.czek/web/<host>/` (snímky, snapshot, síť, cache), `<projekt>/.czek/screenshots/` (look), `<projekt>/.czek/obrazky/` (obrázky od uživatele); panel Prohlížeč v okně OpenCode (volitelně).

Sousední kapitoly: `03-okno-a-odeslani.md` (okno OpenCode a jeho preload), `04-opencode-smycka.md` (smyčka agenta), `05-opencode-nastroje.md` (nástroje OpenCode), `06-guard-rizeni.md` (zpracování zpráv a kontrola webu), `08-guard-nastroje.md` (desktopová upozornění a spouštění na pozadí), `09-guard-weby-a-hry.md` (webcheck, design), `12-zavod-modelu.md` (race proxy).

Konvence kotev: `cesta:řádek» «kus řádku»` ukazuje na řádek, na kterém je daný kus textu. Cesty czek-ai jsou relativní ke kořeni repozitáře.

---

## 1. Tok volání

1. OpenCode zavolá nástroj. Definice nástrojů jsou v `src/guard/browser.mjs`: `browser` (`src/guard/browser.mjs:99` «const browser = plug.tool({»), `browser_js` (`src/guard/browser.mjs:159` «const browserJs = plug.tool({»).
2. `execute` rozdělí argument `then` (sekce 2.3). Každou akci zpracuje `one(x)`, která volá `run(tool, action, args, toolCtx, timeoutMs)`.
3. `run` vezme URL z `CZEK_BROWSER_URL` (`src/guard/browser.mjs:68` «const url = (o.browserUrl ||»). Není-li nastavena, vrátí text o nedostupnosti (`src/guard/browser.mjs:69` «The czek-ai browser is not available»).
4. `run` spočítá `sid` (ID relace), `dir` (složka projektu), `key` (nástroj + argumenty bez `dir`) a zavolá brzdu `budget.before` (`src/guard/browser.mjs:73` «const pre = budget.before(sid»).
5. `callBrowser` pošle `POST <url>/<akce>` s tělem `{...args, dir}` a časovým limitem (sekce 7).
6. Race proxy přijme `POST /czek/browser/<akce>`, tělo parsuje jako JSON a volá `o.browser.call(action, b)` (`src/race.js:1376` «const r = await o.browser.call(action, b);»). Bez prohlížeče vrací 501 (`src/race.js:1373` «if (!o.browser) return json(res, 501»), výjimku vrací jako HTTP 200 s `{error}` (`src/race.js:1379` «json(res, 200, { error: e.message })»).
7. `o.browser` je `browserControl()` z `src/main.js` (`src/main.js:616` «browser: settings.browser === false»). Ten vytvoří `initBrowser` z `src/browserMain.js` (`src/main.js:509` «browserCtl = require('./browserMain').initBrowser(»).
8. `call` ve `browserMain.js` zařadí akci do fronty a provede ji (sekce 6).
9. Výsledek se vrátí přes proxy do `callBrowser`. U `shot` s otázkou guard pošle PNG modelu s viděním (sekce 9). `budget.after` zapíše volání do historie a případně připojí poznámku brzdy.

---

## 2. Nástroj `browser`

### 2.1 Akce a argumenty

Povolené akce (`src/guard/browser.mjs:9` «const ACTIONS = new Set([»): `open`, `snapshot`, `act`, `shot`, `network`, `console`, `storage`, `eval`, `design`, `cache`, `handoff`, `close`, `reset`.

Schéma argumentů (`src/guard/browser.mjs:117`–`138`, popisy doslova jsou v kódu):

| argument | typ | použití |
|---|---|---|
| `action` | enum (13 hodnot výše) | povinný |
| `url` | string | `open`: http(s) URL |
| `app` | string | `open`: složka projektu (Tauri/Electron), `"."` = tento projekt, nebo plná cesta k `.exe` |
| `wait` | enum `load`, `idle`, `selector`, `js` | `open`: kdy je stránka načtená |
| `selector` | string | `open wait=selector` (CSS selektor, který se čeká); `snapshot` (jen uvnitř tohoto prvku) |
| `js` | string | `eval` (výraz); `open wait=js` (podmínka, která se čeká) |
| `mobile` | boolean | `open` (telefon 390×844, dotyk); `design` (měřit na 390) |
| `width` | number | `design`: šířka rámce |
| `page` | number | `snapshot`: stránka seznamu prvků (60 na stránku) |
| `ref` | string | `act`, `shot`: reference prvku, např. `@e12` |
| `do` | enum `click`, `dblclick`, `hover`, `fill`, `type`, `press`, `select`, `scroll`, `drag` | `act` |
| `text` | string | `act fill/type` (text), `select` (hodnota nebo popisek volby), `scroll` (`up`/`down`), `drag` (`dx,dy` v pixelech bez cíle) |
| `to` | string | `act drag`: reference cílového prvku, např. `@e15` |
| `key` | string | `act press` (název klávesy); `fill/type` (klávesa stisknutá po psaní) |
| `full` | boolean | `shot`: celá stránka |
| `question` | string | `shot`: otázka pro model s viděním |
| `filter` | string | `network`: regulární výraz nebo text v URL |
| `type` | string | `network`: `api` (xhr+fetch+websocket), `script`, `document`, `image` atd. |
| `body` | string | `network`: číslo požadavku (např. `#12`) → tělo a tvar odpovědi |
| `level` | string | `console`: jen tato úroveň (`error`, `warning`) |
| `then` | string | JSON pole dalších akcí (sekce 2.3) |
| `reason` | string | `handoff`: co má uživatel v panelu udělat |

Přidaný `dir` se do argumentů nepíše; doplní ho `run` (`src/guard/browser.mjs:71` «const dir = toolCtx?.directory»).

### 2.2 Časové limity volání

Viz sekce 7 a tabulka konstant. Limit je na celé volání `callBrowser` (`fetch` s `AbortSignal.timeout`), ne na jednotlivé kroky uvnitř akce.

### 2.3 Řetězení akcí (`then`)

Funkce `chain(v)` (`src/guard/browser.mjs:53` «export function chain(v) {»):

1. Řetězec se zkusí parsovat jako JSON. Při chybě: začíná-li `[` nebo `{`, vrátí se chyba `then is not valid JSON. Use e.g. [{"action":"shot"},{"action":"console","level":"error"}]` (`src/guard/browser.mjs:55` «then is not valid JSON»). Jinak se rozdělí podle `;` nebo nového řádku.
2. Každý prvek, který není objekt, se rozdělí podle bílých znaků. První token je akce, zbytek se zapíše do pole podle tabulky: `console`→`level`, `eval`→`js`, `shot`→`question`, `open`→`url`, `snapshot`→`selector`, `network`→`filter`, jinak `text`.
3. Nejvýše 8 prvků (`src/guard/browser.mjs:57` «return a.slice(0, 8);»). Spolu s prvním voláním tedy až 9 akcí.

Prázdný nebo chybějící `then` dá prázdný seznam; objekt místo pole se zabalí do pole. Akce z `then` dostávají jen to, co je v nich uvedeno (argumenty první akce nedědí); `dir` doplní `run`.

`execute` (`src/guard/browser.mjs:140`–`154`) provede prvního a pak ostatní postupně. Výstup je očíslovaný: `[n] akce do ref` a pod tím text. Běh se zastaví, když odpověď z hlavního procesu nese `failed: true` (prvek zmizel, `NOT done`, stránka stojí v debuggeru, žádná stránka není otevřená, appka se zavřela nebo ještě sestavuje, nepovedený handoff) nebo když text odpovídá regulárnímu výrazu `/^browser \S+ failed:|^Blocked by czek-guard|\nBLOCKED: |not available \(this OpenCode/` (`src/guard/browser.mjs:153` «if ((res.failed || /^browser \S+ failed:»), a zbylé akce se označí jako `[stopped – not run: …]` (jen když nějaké zbývají). Akce s neznámým názvem vrátí `browser <akce> failed: unknown action`.

### 2.4 Popis nástroje modelu

Popis (`src/guard/browser.mjs:98`–`115`) je dlouhý více než 700 znaků. Začíná větou „A real web browser (Chromium) inside czek-ai – the user sees it in a panel next to the chat.“ (`src/guard/browser.mjs:101` «'A real web browser (Chromium) inside czek-ai –») a končí příkladem `{"action":"act","ref":"@e3","do":"click"}.` (`src/guard/browser.mjs:116` «'Examples: {"action":"open","url":"http://localh»). Kompletní text je v kódu a v tomto dokumentu se neopakuje.

---

## 3. Nástroj `browser_js`

Akce (`src/guard/browser.mjs:173` «action: z.enum(['scripts', 'search'»): `scripts`, `search`, `source`, `listeners`, `framework`, `break`, `paused`, `step`, `resume`, `eval`. Argumenty: `pattern`, `regex` (false = prostý text), `id` (`sN`), `line`, `lines` (nejvýše 200), `ref`, `text`, `xhr`, `event`, `clear`, `into` (boolean nebo řetězec), `js`. `then` neexistuje.

Popis nástroje (`src/guard/browser.mjs:161` «'Reverse-engineer the JavaScript of the page open», přes 700 znaků) začíná „Reverse-engineer the JavaScript of the page open in the czek-ai browser (open it first with the browser tool).“ a končí příkladem s `{"action":"resume"}` (`src/guard/browser.mjs:170` «'Example: {"action":"search"»).

Mapování na `browserMain.js`: `eval` se posílá jako `js_eval` (`src/guard/browser.mjs:188` «args.action === 'eval' ? 'js_eval'»), ostatní jménem. Limit: `scripts` 180 s, ostatní 60 s (`src/guard/browser.mjs:189` «a === 'scripts' ? 180e3 : 60e3»). Brzda smyček je společná s nástrojem `browser`. Bez stránky vrací `No page is open. …` (výjimky `resume`, `paused`).

Domény `Debugger` a `DOMDebugger` se zapínají až zde: `ensureDebugger` (`src/browserCdp.js:765` «async ensureDebugger()») jednou zavolá `Debugger.enable` (`maxScriptsCacheSize: 100e6`), nastaví a hned odebere XHR breakpoint s prázdnou URL a počká 300 ms na `scriptParsed` už načtených skriptů. Zdroje skriptů se drží v `srcCache` (`src/browserCdp.js:773` «async source(id)»). Skript dostane číslo `sN` v pořadí `scriptParsed`; `sid(id)` přijme `s4`, `4` i CDP `scriptId`, jinak chyba `no script <id> (run browser_js scripts first)`. Název skriptu: URL zkrácená `shortUrl`, je-li shodná s URL stránky `(inline) <URL>`, bez URL `(inline)` (má-li `embedderName`) nebo `(eval)`.

- **scripts** (`src/browserCdp.js:820` «async jsScripts({ dir })»): uloží skripty do `<dir>/.czek/web/<host>/scripts/` (`dumpScripts`: nejvýše 400; jméno `s<n>-<safe pathname 40 znaků | inline>`, přípona `.js` se přidá, když URL nekončí `.js`/`.mjs`; minifikovaný navíc `.pretty.js`). Minifikovaný = délka > 3000 a průměr > 250 znaků na řádek; formátuje vendorovaný js-beautify (`indent_size 2`, `max_preserve_newlines 2`, `wrap_line_length 0`). Výstup: `N scripts on <URL>, sources saved to …/ (grep them with your normal tools):`, nejvýše 60 řádků `sN <jméno> <velikost>[ module][ sourcemap][ minified(→ .pretty.js)]`, `… N more (all are in the folder)`, u source map `source maps found: browser cache extracts the original source files (much easier to read)` a `next: browser_js search pattern="fetch(|/api/|apiKey" | browser_js source id=sN line=… | browser_js break text="…"`.
- **source** (`src/browserCdp.js:836` «async jsSource({ id, line = 1»): minifikovaný skript se zobrazí přeformátovaný (čísla řádků jsou z této verze). `line` od 1, `lines` výchozí 80, nejvýše 200, řádek oříznut na 300 znaků. Hlavička `sN <jméno> [(minified, shown pretty-printed; line numbers are of the pretty version)], lines A-B of N:`, na konci `… next: browser_js source id=sN line=M`.
- **search** (`src/browserCdp.js:847` «async jsSearch({ pattern, regex })»): bez `pattern` chyba `pattern is required`. Výraz s příznaky `gi`; `regex: false` nebo neplatný výraz → znaky se escapují. Prochází všechny skripty (původní zdroj, ne formátovaný), na skript nejvýše 200 shod, vypíše prvních 30 jako `sN <jméno>:řádek:sloupec  …<70 znaků před, shoda, 90 za>…`. Hlavička `T matches for /<pattern>/ in S scripts (first 30):`. Závěr: `next: browser_js break text="<exact code from a match>" id=sN | browser_js source id=sN line=N`, bez shod `next: try another name, or browser cache (source maps may contain it under its original name)`.
- **listeners** (`src/browserCdp.js:872` «async jsListeners({ ref })»): prvek se vezme z izolovaného světa a převede přes `DOM.describeNode` + `DOM.resolveNode` do hlavního světa (`stale ref, take a new browser snapshot`). (1) Na prvku a 5 předcích hledá klíče `__reactProps$…` s funkcemi `on[A-Z]…` (`React <on…> on <tag>`) a `_vei` (`Vue …`), tělo funkce 160 znaků, vypíše nejvýše 12. (2) Nativní posluchače přes `DOMDebugger.getEventListeners` na prvku, všech předcích, `document` a `window`; mimo samotný prvek se vynechají `pointer|mouse` + `move|over|out|enter|leave`, `scroll`, `wheel`, `resize`, `load`, `DOMContentLoaded`, `visibilitychange`, `beforeunload`, `unload`, `message`, `error`. Nejvýše 25 řádků `<typ> on <kdo> [(ancestor i)] → sN <jméno>:řádek:sloupec  <kód 140 znaků>`. Nic: `no listeners found on it or its ancestors (maybe it is a plain link/form, or the handler is attached by a framework not detected)`. Závěr `next: browser_js break event=click (pause in the handler on the next click) | browser_js source id=sN line=N`.
- **framework**: `FRAMEWORK_JS` (sekce 6.10) → `frameworks: …` a `state roots (read them with browser eval js="…"):` s řádky, nebo `no global state roots found`.
- **break** (`src/browserCdp.js:907` «async jsBreak({ text, id, xhr, event, clear })»), první platná větev: `clear` odstraní všechny zapamatované breakpointy (`All breakpoints removed.`); `xhr` → `DOMDebugger.setXHRBreakpoint`; `event` → `DOMDebugger.setEventListenerBreakpoint`; jinak `text` (bez něj chyba `give text (exact code to pause at), xhr (URL part) or event (e.g. click)`): v pořadí skriptů (nebo jen `id`) se hledá `indexOf`, na prvním výskytu `Debugger.setBreakpoint`; nenalezeno → chyba `"<text 60>" not found in any script (copy it exactly from browser_js search output)`. Odpovědi začínají `Breakpoint: …` nebo `Breakpoint at sN <jméno>:řádek:sloupec (…80 znaků…).`
- **paused**: `pausedText` (níže), jinak `The page is not paused.`
- **step** (`src/browserCdp.js:952` «async jsStep({ into })»): `into: "out"` → `Debugger.stepOut`, pravdivé → `stepInto`, jinak `stepOver`; do 3 s nová pauza → `pausedText`, jinak `Stepped; the page is running again (no further pause within 3 s).`
- **resume**: zruší časovač automatického pokračování, `Debugger.resume`, `settle(2500, 400)`, text `Resumed.`
- **eval** (`js_eval`): bez pauzy totéž co `browser eval`. V pauze `Debugger.evaluateOnCallFrame` v horním rámci, výraz `(() => { try { const v = (<js>); return typeof v === 'string' ? v : JSON.stringify(v); } catch (e) { return 'Error: ' + e.message; } })()`, limit 4 s, výstup `result (in paused frame): <4000 znaků>`.

`pausedText` (`src/browserCdp.js:932` «async pausedText()»): `PAUSED (<reason>[ <url> | <eventName>]). Auto-resumes after 90 s.`, `call stack:`, nejvýše 8 rámců `  <funkce | (anonymous)> @ sN <jméno>:řádek:sloupec  <kód: 40 znaků před a 80 za pozicí, oříznuto na 120>`; z horního rámce nejvýše 3 rozsahy typu `local`, `closure`, `block`, v každém nejvýše 25 proměnných (bez `this`) `jméno=hodnota` (140 znaků, objekt s náhledem prvních 6 vlastností); závěr `next: browser_js eval js="<expr>" (evaluated in this paused frame) | browser_js step | browser_js resume`.

## 4. Brzda smyček (`BrowserBudget`)

Třída `BrowserBudget` (`src/guard/browser.mjs:14`–`42`) drží stav po relacích (`sid`), nejvýše 200 relací (`src/guard/browser.mjs:16` «if (this.s.size > 200)»). Stav relace: `n` (počet provedených volání od poslední zprávy uživatele), `hist` (posledních 10 volání, `src/guard/browser.mjs:31` «if (x.hist.length > 10)»), `blocked` (počty blokací podle hostitele), `stopped`.

Limity (`src/guard/browser.mjs:10` «const LIMITS = { same: 3, note: 30»): `same` 3, `note` 30, `stop` 50, `blockedSame` 2.

Před každým voláním (`before`, `src/guard/browser.mjs:19`–`27`):

1. Je-li `stopped`, nebo `n >= 50`: nastaví `stopped` a vrátí blok. Text: „Blocked by czek-guard: N browser calls since the user's last message. Stop browsing and write your findings now (cite the files in .czek/web/). The user can tell you to continue.“ (`src/guard/browser.mjs:21` «if (x.stopped || x.n >= this.l.stop) { x.stopped», `N` = počet volání).
2. Posledních `same − 1` = 2 volání mají stejný klíč a stejný výsledek (hash textu bez čísel `ms`, `src/guard/browser.mjs:31` «x.hist.push({ key, res: h(String(text).replace(/»): vrátí blok „Blocked by czek-guard: this exact browser call already ran 2 times in a row with the same result.“ (`src/guard/browser.mjs:24` «return { block:»). Třetí identické volání po dvou stejných výsledcích je tedy blokováno.

Klíč volání (`src/guard/browser.mjs:59` «function keyOf(tool, args)») je nástroj + JSON argumentů s klíči seřazenými, bez `dir`. U povedeného `open` s `app` se do počítadla zapíše klíč s připojeným `Date.now()` (po každé změně appku otevřít znovu je v pořádku); otevření, které selhalo, se počítá jako stejné volání (`src/guard/browser.mjs:95` «const note = budget.after(sid, action === 'open' && args.app»).

Po každém provedeném volání (`after`, `src/guard/browser.mjs:29`–`41`):

- `n` se zvýší a volání se zapíše do historie.
- Pokud text obsahuje `/BLOCKED: ([\w-]+)/` a text začíná `/^Opened (\S+)/`, počítá se blokace hostitele. Od 2. blokace (`src/guard/browser.mjs:37` «if (c >= this.l.blockedSame)») připojí poznámku: „czek-guard: <host> blocked you <c>× (<důvod>). Do not retry it. Either browser handoff (the user passes the check) or report the blocker and continue with public sources.“
- Při `n === 30` (`src/guard/browser.mjs:39` «if (x.n === this.l.note)») připojí: „czek-guard: 30 browser calls since the user's last message. Summarise what you know now; at 50 calls the browser stops until the user replies.“

Zablokované volání se nezapisuje do `n` ani `hist`, takže blok stejného volání trvá, dokud nepřijde jiné volání nebo zpráva uživatele. Každá akce z `then` se počítá zvlášť.

Reset: `userTurn(id)` vynuluje `n`, `hist`, `stopped` (počty `blocked` podle hostitele zůstávají) (`src/guard/browser.mjs:17` «userTurn(id) {»). Volá ho plugin při každé zprávě uživatele (`src/guard/index.mjs:553` «browserBudget?.userTurn(input.sessionID)»).

Při odmítnutém spojení (`ECONNREFUSED`, `ConnectionRefused`, `Unable to connect` v chybě `fetch`, `src/guard/browser.mjs:61` «const REFUSED =») se počká `retryMs` (výchozí 1500 ms, `src/guard/browser.mjs:78` «o.retryMs ?? 1500») a volání se zopakuje jednou. Selže-li znovu, text je: `<nástroj> <akce> failed: czek-ai's browser is not running right now (connection refused). This is not caused by your page or app, and repeating the call will not help. Finish without it: check with bash, or the look tool for a window you start yourself, and tell the user plainly what you could not try.` (`src/guard/browser.mjs:91` «czek-ai's browser is not running right now»). Jiná chyba: `<nástroj> <akce> failed: <zpráva>`.

Po úspěšném HTTP volání `run` vede mapu `apps` (relace → argument `app`): povedené `open` s `app` ji nastaví, nepovedené (`failed`) ji smaže, ledaže odpověď nese `kept` (nic se nezavřelo a dřív otevřená appka běží dál); `open` bez `app` a `close` ji smažou (`src/guard/browser.mjs:80` «if (action === 'open') { if (args.app && !r.failed) apps.set»). Mapu čte guard (`appOpen`) a `releaseApp` (sekce 10.8).

---

## 5. Zpracování v `browserMain.js` (hlavní proces)

### 5.1 Konstanty a okna

- Partition trvalého profilu: `persist:czek-browser` (`src/browserMain.js:12` «const PARTITION = 'persist:czek-browser'»). Cookies a přihlášení zůstávají oddělené od okna OpenCode a klíčů.
- Skryté okno hostitele: `BrowserWindow` 1280×800, `show: false`, `skipTaskbar: true` (`src/browserMain.js:119` «host = new BrowserWindow({ show: false»).
- Pohled stránky: `WebContentsView` se session `persist:czek-browser`, `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `backgroundThrottling: false`, `webSecurity: true` (`src/browserMain.js:121` «view = new WebContentsView(»).
- Pohled je přidán buď do skrytého okna, nebo do okna OpenCode, je-li panel otevřený (`placeView`, `src/browserMain.js:78` «const target = panel.open && panel.rect»). Při přidání do skrytého okna se nastaví velikost 1280×800 (`src/browserMain.js:86` «if (target === host) view.setBounds»). V panelu se velikost bere z obdélníku, který posílá renderer, násobí se zoomem okna a minimum je 50 px (`src/browserMain.js:89` «Math.max(50, Math.round(r.w * z))»).

### 5.2 User-Agent a jazyk

- UA: `Mozilla/5.0 (<platforma>) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/<major>.0.0.0 Safari/537.36`, major z `process.versions.chrome` (`src/browserMain.js:24` «return { major, ua:»). Platforma Windows: `Windows NT 10.0; Win64; x64`, macOS `Macintosh; Intel Mac OS X 10_15_7`, ostatní `X11; Linux x86_64` (`src/browserMain.js:23` «const plat = process.platform === 'win32' ? 'Win»).
- Nastavení UA na session a přepsání přes DevTools `Emulation.setUserAgentOverride` s metadaty (`src/browserMain.js:138` «Emulation.setUserAgentOverride»): značky `Chromium` a `Not.A/Brand` 99, `platform` `Win32`/`MacIntel`/`Linux x86_64`, `platformVersion` `15.0.0` na Windows, `architecture x86`, `bitness 64`, `mobile false`.
- Jazyky: lokalita aplikace, její základ, `en-US`, `en`, bez duplicit, od druhé položky s `;q=` rovným `1 − 0.1·i` (`src/browserMain.js:38` «return [...new Set([loc, base, 'en-US', 'en'])]»).

### 5.3 Oprávnění, stahování, navigace

- Povolena jsou jen oprávnění `clipboard-sanitized-write` a `fullscreen` (`src/browserMain.js:56`–`57`). Ostatní se odmítnou.
- Stahování je vždy zrušeno (`src/browserMain.js:58` «s.on('will-download'», log `[prohlížeč] stahování zablokováno`).
- `window.open` a odkazy s `target` se neotevřou v nové stránce; místo toho se URL načte do téhož pohledu, pokud je http(s) (`src/browserMain.js:123` «setImmediate(() => wc.loadURL(url)»).
- Navigace na jiné schéma než `^(https?:|about:blank|data:)` se zablokuje (`src/browserMain.js:124` «if (!/^(https?:|about:blank|data:)/i.test(url))»). Přesměrování na ne-http(s) se také blokuje (`src/browserMain.js:125` «wc.on('will-redirect', (e, url, _inPlace, isMain»).
- Pád procesu stránky (`render-process-gone`) zavolá `destroy()` (`src/browserMain.js:128` «wc.on('render-process-gone', (_e, d) => { log('[»).
- Po `did-stop-loading` se spustí kontrola Framer šablon (`frScan`), znovu po 2500 ms (`src/browserMain.js:127` «setTimeout(() => frScan(wc), 2500)»). Mimo `framer.com/marketplace/templates/…` nic nedělá.

### 5.4 Google přihlášení

`isGoogleLogin` (`src/browserMain.js:18` «const isGoogleLogin = (url) =>») platí pro `accounts.google.com` s cestami `o/oauth2`, `v3/signin`, `signin`, `AccountChooser`, `InteractiveLogin`. `googleOut(url)` (`src/browserMain.js:98` «if (!isGoogleLogin(url) || !panel.open || !o.openExternal) r») zasáhne jen když je panel otevřený a je k dispozici `openExternal` (při `ZDARMA_HIDDEN` není); jinak vrací false a navigace na Google v pohledu normálně pokračuje. Když zasáhne, navigaci zruší a nejvýše jednou za 10 s (`src/browserMain.js:99` «if (Date.now() - externalAt > 10000)») otevře v systémovém prohlížeči stránku, ze které se šlo (je-li http(s) a není to Google), jinak samotnou adresu, a pošle `br:external`. Pochází-li z `framer.com`, neotevírá nic a pošle `br:framer-login`. Platí pro `window.open`, `will-navigate` i přesměrování hlavního rámce.

### 5.5 Fronta akcí

Všechny akce jdou přes jednu frontu (`src/browserMain.js:321` «const p = queue.then(run, run);»): běží po jedné. Mimo ni nic neběží, jedinou výjimkou je `render_check` (`src/browserMain.js:296` «if (action === 'render_check')»), který se provede mimo frontu (sekce 6.15). `app_release` jde frontou jako ostatní. Fronta je jedna pro všechny relace a `handoff` ji drží až 15 minut. Vypršení HTTP limitu v pluginu akci ve frontě neruší (trasa v `src/race.js` nesleduje zavření spojení), provede se, až na ni přijde řada.

### 5.6 Pořadí větví v `call` (`src/browserMain.js:294`–`314`)

Pořadí je závazné. Každý krok, který odpoví, ukončí `run`.

1. `bump()` – restart 30minutového časovače nečinnosti (`src/browserMain.js:197` «clearTimeout(idleTimer);»).
2. `app_release`: je-li druh běžící appky `exe`, zavře se (`src/browserMain.js:302` «if (action === 'app_release') { if (desk?.run.sp»). Vrací prázdný text. Důvod: běžící `.exe` by zamkl soubor při buildu.
3. `open` s `app` → `openApp` (sekce 10).
4. `open` s `url` → zavře se desktopová appka (`src/browserMain.js:304` «if (action === 'open' && body.url) closeApp();»).
5. `close` při otevřené appce → zavře appku, text „Desktop app <jméno> closed.“ (`src/browserMain.js:305` «if (desk && action === 'close') return { text:»).
6. Appka zavřená pro nečinnost, další akce bez appky: text „The desktop app <jméno> was closed after 10 minutes without use. Open it again with browser open app=….“ (`src/browserMain.js:306` «if (appGone && !desk && BR[action] && action !==»).
7. Existuje-li `desk.sess` a akce je v `BR` → `appSession()` a akce nad oknem appky (sekce 10).
8. `close` → `destroy()`, text „Browser closed (cookies and logins stay in its profile; browser reset clears them).“ (`src/browserMain.js:310` «if (action === 'close') { destroy(); return { te»).
9. `reset` → `destroy()`, `ses().clearStorageData()`, `ses().clearCache()`, text „Browser reset: cookies, storage and cache cleared.“ (`src/browserMain.js:311` «if (action === 'reset') { destroy(); await ses()»).
10. `handoff` → `doHandoff` (sekce 12).
11. `status` → text `open: <url> "<titulek>"; panel: shown in the czek-ai window | hidden` nebo `browser not started`.
12. Jinak: neznámé jméno akce → chyba (níže); `ensure()` (vytvoří okna a `BrowserSession`); má-li tělo `dir`, relace ho ještě nemá a akce není `open`, nastaví složku (`setDir`). Pokud stránka je `about:blank` a akce není `open`, `resume` ani `paused`, vrátí text „No page is open. Start with browser open url=….“ (`src/browserMain.js:318` «if (!['open'].includes(action) && /^about:blank/»). Jinak `BR[action]`.

Akce `status` není v enum nástroje `browser`, takže ji model nezavolá. `handoff`, `status` a `reset` se vždy týkají webové stránky, i když je otevřená desktopová appka; `open` bez `url` a bez `app` při otevřené appce jde do okna appky a skončí chybou `only http(s) URLs …`. Neznámá akce: výjimka `unknown action <název>` (`src/browserMain.js:315` «if (!fn) throw new Error('unknown action ' + act»). Každé volání nese `deadline` (čas, do kdy volající čeká): akce, která se k provedení dostane až po něm (fronta stála třeba na handoffu), se už neprovede a vrátí `<akce> not run: the browser was busy and the caller stopped waiting.`; výjimka je `app_release`.

### 5.7 Tabulka `BR` (`src/browserMain.js:283`–`291`)

| akce z nástroje | metoda v `BrowserSession` |
|---|---|
| `open` | `open` + automatické zobrazení panelu (viz níže) |
| `snapshot` | `snapshot` |
| `act` | `act` |
| `shot` | `shot` |
| `console` | `consoleText` |
| `network` | `network` |
| `storage` | `storage` |
| `eval` | `evaluate` |
| `cache` | `cache` |
| `design` | `design` |
| `scripts`, `source`, `search`, `listeners`, `framework`, `break`, `paused`, `step`, `resume`, `js_eval` | `jsScripts`, `jsSource`, `jsSearch`, `jsListeners`, `jsFramework`, `jsBreak`, `jsPaused`, `jsStep`, `jsResume`, `jsEval` |

Automatické zobrazení panelu: po `open` se panel ukáže, pokud `settings.browserAutoShow !== false`, od posledního zobrazení uplynula více než 60 s (`src/browserMain.js:285` «Date.now() - lastShowAt > 60000») a panel není otevřený. Výchozí `browserAutoShow: true` (`src/main.js:275` «browserAutoShow: true, // první browser open za»).

---

## 6. Akce nad stránkou (`src/browserCdp.js`)

Třída `BrowserSession` (`src/browserCdp.js:196` «class BrowserSession {»). Konstruktor (`src/browserCdp.js:195`–`206`): `wc` (WebContents), `fetchText` (výchozí `fetch` 15 s), `cookies`, `log`, pole `net` (síť), `consoleLog`, `scripts`, `paused`, `world`, `dir`, `host`.

Pomocné funkce, které se objevují ve všech výstupech (`src/browserCdp.js:16` «const clip = (s, n)»):

- `clip(s, n)`: delší než `n` → prvních `n` znaků + `…`.
- `jitter(a, b)`: `a + floor(random * (b − a))`, tedy z intervalu `<a, b)`.
- `kb(n)`: `<n>B`, pod 1048576 `x.xkB`, jinak `x.xMB`; bez hodnoty `?`.
- `hash(s)`: prvních 6 hex znaků SHA-1.
- `safe(s, n=60)`: odstraní schéma, `?` a `#` část, znaky mimo `[\w.-]` nahradí `-`, ořízne pomlčky, vezme POSLEDNÍCH `n` znaků, prázdné → `x`.
- `shortUrl(u, base)`: `host` (vynechán, je-li shodný s hostem `base`) + `clip(pathname+search, 90)`; neplatná URL → `clip(u, 100)`.
- `stamp()`: místní čas `RRRR-MM-DD-HHMMSS`.
- Řádek požadavku (`netLine`, `src/browserCdp.js:361` «netLine(r, base)»): `#n METODA <FAILED důvod | status | …> <typ malými> <shortUrl> (<mime bez application/> <velikost>[ Nms])[ ← iniciátor][ K frames]`.

### 6.1 Připojení (`attach`, `src/browserCdp.js:208`–`224`)

Pořadí: `debugger.attach('1.3')` (pokud není připojen), odběr `message` a `detach`, odběr `console-message` (ukládá do `consoleLog`, úrovně `['debug','info','warning','error']` při číselném kódu), `Page.enable`, `Network.enable` (`maxTotalBufferSize: 60e6`, `maxResourceBufferSize: 12e6`), `DOM.enable`, `Emulation.setFocusEmulationEnabled` (`enabled: true`; důvod v komentáři: skryté okno nemá fokus a stránka by ignorovala myš), `Page.getFrameTree` pro hlavní rámec. Domény `Runtime` se zde nezapíná. JavaScriptové dialogy na webové stránce tato třída neobsluhuje (v okně appky je potvrzuje `AppPage`, sekce 10.3).

### 6.2 Události (`onEvent`, `src/browserCdp.js:230`–`269`)

| událost | zpracování |
|---|---|
| `Network.requestWillBeSent` | přidá záznam `{n, id, method, url, type, t0, ini, post (≤3000 znaků), reqHeaders, frame}`; `ini` = `url:řádek` z první položky zásobníku inicializátoru; přesměrování označí předchozí jako `redirect`; do `inflight` se nepřidávají typy `WebSocket` a `EventSource` |
| `Network.responseReceived` | doplní `status`, `mime`, `headers`, `type`; je-li typ `Document` a rámec je hlavní (nebo není znám, nebo `requestId === loaderId` a `docResp` ještě není), uloží `docResp = {status, headers, url}` |
| `Network.loadingFinished` / `loadingFailed` | `size`, `ms`, `done`, u chyby `failed` |
| `Network.webSocketCreated` / `FrameSent` / `FrameReceived` | WebSocket záznam, až 30 rámců po 300 znacích, prefix `→` / `←` |
| `Page.frameNavigated` (hlavní rámec) | nový `mainFrame`, `world = null` |
| `Input.dragIntercepted` | uloží `dragData` (HTML5 tažení) |
| `Debugger.scriptParsed` | uloží skript; přeskočí anonymní skripty kratší než 200 |
| `Debugger.paused` | uloží `paused`, nastaví automatické pokračování po 90 s |
| `Debugger.resumed` | `paused = null` |

Limity paměti: síť nejvýše 3000 záznamů, po překročení se odstraní prvních 500 (`src/browserCdp.js:244` «if (this.net.length > 3000)»); konzole 500, odstraní se 100 (`src/browserCdp.js:221` «if (this.consoleLog.length > 500)»).

### 6.3 Izolovaný svět a čekání

- Refy prvků žijí v izolovaném světě `czek` (`src/browserCdp.js:281` «worldName: 'czek'»), který stránka nevidí. `iso(expr)` vyhodnocuje výraz v tomto světě; při chybě kontextu jednou vytvoří svět znovu (`src/browserCdp.js:293` «} catch (e) { if (/context|Cannot find/i.test(e.»).
- `main(expr, ms = 5000)` vyhodnocuje v hlavním světě stránky (`Runtime.evaluate`, `returnByValue`, `awaitPromise`, `userGesture: false`, `timeout: ms`, strop volání `ms + 2000`); chyba = popis výjimky oříznutý na 600.
- Svět `czek` se tvoří s `grantUniveralAccess: false`; `iso` opakuje po chybě odpovídající `/context|Cannot find/i`.
- `settle(maxMs = 3000, quietMs = 400)` (`src/browserCdp.js:299`–`309`): čeká, dokud není nulová síť (`inflight`) a stránka se nenačítá po dobu `quietMs`. Vrací `paused`, `idle` nebo `busy`; na začátku vždy čeká 150 ms, pak kontroluje po 100 ms.
- `send(method, params, ms = 20000)` (`src/browserCdp.js:231` «send(method, params = {}, ms = 20000) {»): každé CDP volání má strop; po jeho vypršení `Error("<metoda> timed out")`.

### 6.4 `open` (`src/browserCdp.js:362`–`384`)

1. Normalizace URL: pokud odpovídá `/^(https?:\/\/|about:blank$)/i`, beze změny. Jinak `localhost`, `127.0.0.1`, `[::1]` (i s portem) nebo jakékoli jméno s portem dostane `http://` (`src/browserCdp.js:370` «url = 'http://' + url;»), doména s tečkou bez portu `https://`. Ostatní vyhodí `only http(s) URLs (file:, chrome: and others are blocked)`.
2. `setDir(dir, url)`: složka `<dir>/.czek/web/<host>`, `host` = `URL.host` s `:` nahrazeným `_` (`src/browserCdp.js:317` «.host.replace(/[:]/g, '_')»).
3. Vyprázdní `net`, `consoleLog`, `inflight`, `docResp`, `scripts`, `srcCache`, `lastHash`.
4. Emulace: `mobile` → `{ width: 390, height: 844, deviceScaleFactor: 3, mobile: true }`, jinak `null` (`src/browserCdp.js:378` «this.emu = mobile ? { width: 390, height: 844, d»). `restoreEmu` ji nastaví nebo smaže; `Emulation.setTouchEmulationEnabled` podle `mobile`.
5. `loadURL` se závodí s 45 s limitem (`src/browserCdp.js:382` «wait(45000)»). `ERR_ABORTED` se nehlásí jako chyba.
6. Čekání podle `wait` (výchozí `load`) (`src/browserCdp.js:377`–`380`): (když se podmínka `selector` nebo `js` do 15 s nesplní, odpověď to řekne: `WARNING: the awaited … did NOT appear within 15 s.`)
   - `idle` → `settle(12000, 600)`;
   - `selector` a `selector` zadán → `poll` na `document.querySelector` (`poll` 15 s);
   - `js` a `js` zadán → `poll` v hlavním světě, 15 s;
   - jinak → `settle(4000, 400)`.
7. Výstup `overview` (sekce 6.10) s hlavičkou `Opened <zkrácená URL> – HTTP <stav dokumentu>, "<titulek>", <ms> ms`, případně se závorkou s chybou navigace.

Mobilní emulace trvá, dokud `open` nezavolá znovu bez `mobile`.

### 6.5 `poll` (`src/browserCdp.js:431` «async poll(expr, ms, mainWorld) {»)

Opakuje výraz každých 250 ms až do limitu, vrací true/false. Výjimky ignoruje; `open` návratovou hodnotu nepoužije, takže nenalezený selektor ani nesplněná podmínka se ve výstupu nehlásí. Hlavní svět: `this.main(expr, 2000)` (2 s na vyhodnocení).

### 6.6 Ochrana proti botům (`protection`, `detectProtection`)

`PROTECT_JS` (`src/browserCdp.js:135`–`142`) vrací `title`, prvních 600 znaků `innerText` (`src/browserCdp.js:143` «text: String(document.body ? document.body.innerText : '').slice(0, 600)»), `src` (adresy skriptů a iframů), `challenge`, `captcha`, `password`, `len` (délka prvních 400000 znaků HTML). Selektory:

- challenge: `#challenge-form,#challenge-stage,#cf-challenge-running,.cf-browser-verification,#px-captcha,#sec-if-cpt-container`
- captcha: `iframe[src*="recaptcha"]`, `iframe[src*="hcaptcha.com"]`, `iframe[src*="challenges.cloudflare.com"]`, `.g-recaptcha`, `.h-captcha`, `.cf-turnstile`

`detectProtection` (`src/browserCdp.js:145`–`163`) určí dodavatele podle cookies, hlaviček a adres skriptů:

| dodavatel | podmínka (doslova) |
|---|---|
| `cloudflare` | cookie `__cf_bm` nebo `cf_clearance`, hlavička `server` obsahuje `cloudflare` (`/cloudflare/i`), `cf-ray`, nebo adresa odpovídá `/challenges\.cloudflare\.com|cdn-cgi\/challenge/` (`src/browserCdp.js:155` «if (names.has('__cf_bm') \|\| names.has('cf_cleara») |
| `datadome` | cookie `datadome`, nebo adresa `/captcha-delivery\.com|datadome/` (`src/browserCdp.js:156` «if (names.has('datadome') \|\| has(/captcha-delive») |
| `perimeterx` | cookie začínající `_px` (`/^_px/`), nebo adresa `/perimeterx|px-cdn|px-cloud|human-security/` (`src/browserCdp.js:157` «if ([...names].some((n) => /^_px/.test(n)) \|\| ha») |
| `akamai` | cookie `_abck`, `bm_sz` nebo `ak_bmsc` (`src/browserCdp.js:158` «if (names.has('_abck') \|\| names.has('bm_sz') \|\|») |
| `kasada` | hlavička začínající `x-kpsdk`, nebo adresa `/\/ips\.js|kpsdk/` (`src/browserCdp.js:159` «if (Object.keys(hd).some((k) => k.startsWith('x-») |
| `imperva` | adresa `/imperva|incapsula|_Incapsula_Resource/`, nebo cookie `/^(visid_incap|incap_ses)/` (`src/browserCdp.js:160` «if (has(/imperva\|incapsula\|_Incapsula_Resource/)») |

Blokace `blocked` (první platná větev, `src/browserCdp.js:157`–`161`):

1. `p.challenge`, nebo titulek/text odpovídá `/just a moment|attention required|checking your browser|verify you are human|ověř(te|ujeme), že jste člověk|one more step/i` (`src/browserCdp.js:163` «if (p.challenge || /just a moment|attention requ»), nebo hlavička `cf-mitigated` = `challenge` → `<dodavatel nebo unknown>-challenge`.
2. Text odpovídá `/access denied|request blocked|you have been blocked|pardon our interruption|unusual traffic/i` (`src/browserCdp.js:164` «else if (/access denied|request blocked|you have») a zároveň (stav ≥ 400, nebo jsou dodavatelé) → `<dodavatel>-block`.
3. `p.captcha` → `captcha`.
4. Stav dokumentu 403 nebo 429 a jsou dodavatelé → `<dodavatel>-http-<stav>` (`src/browserCdp.js:166` «doc.status === 403 || doc.status === 429»).

Krok 3 nepřidává jméno dodavatele a platí pro jakoukoli stránku s uvedenými captcha prvky, i když se normálně načetla. Chyba při zjišťování → `{vendors: [], blocked: '', login: false}`. `login` = stránka má `input[type=password]`. Ochrany se neobcházejí, jen se hlásí. Při `blocked` `overview` připojí řádek `BLOCKED: <blocked> (anti-bot vendor: …). Do not try to solve or bypass it.`; pasivní dodavatel bez blokace → `anti-bot present (passive, page loaded fine): …`.

### 6.7 `snapshot` a `SNAP_JS` (`src/browserCdp.js:27`–`82`)

Snapshot běží v izolovaném světě; kořen je `document.body` nebo `selector` (nenalezen → chyba `selector not found: <selektor>`). Texty se normalizují (`\s+` → mezera, oříznutí s `…`). Kandidáti: prvky odpovídající `SEL` (začíná `'a[href],button,input,select,textarea,summary,details`, `src/browserCdp.js:31` «var SEL = 'a[href],button,input,select,textarea,») plus prvky s `cursor: pointer`, jejichž rodič `cursor: pointer` nemá. Prohledává se nejvýše 8000 elementů (`src/browserCdp.js:34` «i < all.length && i < 8000»). Řazení je podle pořadí v dokumentu.

Prvek se přeskočí, pokud `width < 1`, `height < 1`, `visibility: hidden`, `display: none` nebo `opacity: 0` (`src/browserCdp.js:45` «if (r.width < 1 || r.height < 1 || st.visibility»).

Nadpisy `h1`–`h3` a `form` jsou v seznamu jako řádky bez refu. Role (`src/browserCdp.js:50` «var role = el.getAttribute('role') || IMPL[tag]»): atribut `role`, jinak mapa `A→link`, `BUTTON→button`, `SELECT→combobox`, `TEXTAREA→textbox`, `SUMMARY→button`, `DETAILS→group`, `VIDEO→video`, `AUDIO→audio`, `IFRAME→iframe`; `INPUT` podle typu (`checkbox`, `radio`, `submit`→button, `button`→button, `range`→slider, `search`→searchbox, jinak textbox); jinak `clickable-<tag>` při `cursor: pointer`, jinak název tagu.

Jméno (`src/browserCdp.js:51`–`55`): `aria-label`, `aria-labelledby`, `label`, `innerText` (kromě inputů), pak `placeholder`, `title`, `alt`, `name`, `alt` prvního `img`. Jméno se ořízne na 60 znaků.

Atributy v textu řádku (`src/browserCdp.js:57`–`67`): `href=` (70 znaků), `type=`, `value=` (u hesla `***`, 40 znaků, v uvozovkách), `selected=` u `select` (30 znaků, `of <počet>`), `src=` u iframe, `disabled`, `checked`, `selected` (`aria-selected`, `aria-pressed`, `aria-current` ≠ `false`), `expanded=`, `required`, `onclick`.

Formát řádku prvku (`fmtItem`, `src/browserCdp.js:328` «return `@${it.ref} ${it.role} ${JSON.stringify(i»): `@<ref> <role> "<jméno>"[ atributy] [x,y,w,h][ offscreen]`. Nadpis: `#…` (počet `#` podle úrovně) + text (90 znaků) + ` [below]`, je-li mimo viewport. Formulář: `form <#id> <metoda> <action>`.

Výstup `snapshot` (`src/browserCdp.js:440`–`450`): první řádek `<zkrácená URL> "<titulek>" – <počet refů> interactive elements[ inside <selektor>], page p/n, viewport WxH, page height H.`; pak řádek stavu (sekce 8), pak 60 řádků na stránku, `… more: browser snapshot page <p+1>`, `files: <cesta>` (zapisuje se `snapshot.md` do `.czek/web/<host>/`), a řádek `next: browser act ref=@eN do=click|fill|hover … | browser_js listeners ref=@eN (what the element does)`. Bez složky projektu se soubor nezapíše.

### 6.8 `act` (`src/browserCdp.js:453`–`510`)

Vstup: `ref` (bez `@` se zkrátí), `do` (výchozí `click`), `text`, `key`, `to`.

1. Je-li `paused` → text „The page is PAUSED in the debugger. Use browser_js paused / step / resume first.“
2. Není-li žádný seznam prvků z minula, udělá snapshot.
3. Je-li `ref`: `LOCATE_JS` (prvek se posune doprostřed `scrollIntoView({block:'center', inline:'center', behavior:'instant'})`, vrátí střed, rozměry, typ a případně překrývající prvek). Pokud chybí, udělá nový snapshot a zkusí znovu. Stále chybí → text „@<ref> is stale or unknown (the page changed or navigated). Take a fresh browser snapshot and use the new refs.“ Pak pauza 60–160 ms.
4. Bez `ref` jsou povoleny jen `press` a `scroll`. Jinak výjimka `ref is required for <akce>`.
5. `drag`: cíl `to` (nebo `text` s `dx,dy`, regulární výraz `/^\s*(-?\d+)\s*[,; ]\s*(-?\d+)\s*$/`, `src/browserCdp.js:476` «const t0 = String(to || '').replace(/^@/, ''); c»). Bez cíle a offsetu výjimka `drag needs to=@eN …`. Zdroj i cíl se měří `RECT_JS`.
6. Desktopová appka (`this.app`) a akce `click`, `dblclick`, `drag`, `fill`, `type` (s polohou): zóna pod středem prvku je `loc.zone`, kterou vrací už `LOCATE_JS` (společná funkce `ZONE_JS`, `src/browserCdp.js:486` «const zone = loc.zone;»); u `drag` se kontroluje zdroj. Zóna `electron` (`-webkit-app-region: drag`, hledá se od prvku pod myší k předkům, `no-drag` hledání ukončí) nebo `tauri` (prvek pod myší má `data-tauri-drag-region` a existuje `window.__TAURI_INTERNALS__`) → akce se neprovede. Texty: `<akce> @eN NOT done: this spot is inside -webkit-app-region: drag, so for the user the mouse moves the window and the element never gets the click. Give the element (or its container) -webkit-app-region: no-drag, then try again.` a `<akce> @eN NOT done: the element under the mouse has data-tauri-drag-region, so pressing the mouse there moves the whole window instead. Remove the attribute from this element (keep it only on the empty part of the title bar), then try again.`
7. Překrytý prvek (`cover` z `LOCATE_JS`) a akce `click`, `dblclick`, `drag`, `fill`, `type`, `hover`: poznámka `note: the element is covered by <prvek> (cookie banner/modal?) – the click lands on that; close it first` (`src/browserCdp.js:490` «if (loc?.cover && ['click'»).
8. Akce se spustí (`input`) a závodí s 15 s limitem (`src/browserCdp.js:493` «const res = await Promise.race([run.then(() => '»). Pauza na breakpointu vrací `<akce> @eN → the page PAUSED on a breakpoint.` a `pausedText`; vypršení 15 s akci nepřeruší, pokračuje se dál.
9. `settle(3500, 400)` (`src/browserCdp.js:496` «const st = await this.settle(3500, 400);»).
10. Výsledek (`src/browserCdp.js:492`–`508`): řádek `<akce>[ @ref][ klávesa] done[ → navigated to <URL>].`; řádek stavu (`state: <hash>` nebo se `shifted` seznamem); `page changes: +A −B` (nejvýše 15 přidaných a 8 odebraných řádků, přidané s prefixem `+ `, odebrané `− `), nebo `page changes: none visible`; `new requests (N):` (nejvýše 10 řádků, bez obrázků, fontů, stylů); `console:` (chyby a varování od začátku akce, nejvýše 6); poznámky; a `next: nothing happened – inspect it: …`, pokud se nic nezměnilo. Je-li po akci posun nebo změna tříd a hash se nezměnil, je druhý řádek `state: <hash> (same elements, see below)`. `shifted` se počítá jen při nezměněné URL a akci jiné než `scroll`; bez rozdílů v řádcích, ale s posunem, je výstup `page changes:` + posuny. Závěrečná nápověda `next: nothing happened – inspect it: browser_js listeners ref=@<ref> | browser shot | try another element` se přidá, když se hash rovná hashi před akcí, nic se neposunulo, nejsou nové požadavky a URL je stejná. Selže-li snapshot po akci, stavový řádek a změny se vynechají.

Vstupní metody (`input`, `src/browserCdp.js:571`–`600`):

| `do` | chování |
|---|---|
| `click` | `click(x, y, 1)` |
| `dblclick` | `click(x, y, 2)` |
| `hover` | `mouseTo`, potom `move` na stejném místě |
| `drag` | `drag(loc, loc.to)` |
| `fill` | `click`, výběr obsahu (`selectAllChildren` u `contentEditable`, jinak `select()`), pak psaní; prázdný `text` = `Backspace` |
| `type` | `click`, pak psaní (bez výběru); pokud je `key`, po psaní stiskne |
| `press` | `key(key \|\| text \|\| 'Enter')` |
| `select` | nastaví `value` podle hodnoty nebo textu volby, vyvolá `input` a `change`; chybí-li volba: `no option <hodnota>` |
| `scroll` | viz níže |

Psaní (`src/browserCdp.js:582`–`583`): je-li text nejvýše 40 znaků, posílá se po jednom znaku `Input.insertText` s pauzou 25–80 ms; delší text se pošle najednou.

Klik (`click`, `src/browserCdp.js:528`–`535`): `mouseTo`, pak `mousePressed` a `mouseReleased` (`clickCount` = číslo kliku), mezi nimi 40–110 ms. Dvojklik = dva páry stisk/puštění s `clickCount` 1 a 2.

Pohyb myši (`mouseTo`, `src/browserCdp.js:518`–`526`): 4 kroky smoothstep `t²(3−2t)`, s jitterem ±3 px na mezikrocích, pauza 8–25 ms mezi kroky. Každý `mouseMoved` se závodí s 20 ms (`move`, `src/browserCdp.js:524` «move(x, y, extra = {})»). Důvod v komentáři: skryté okno odkládá pohyb myši a potvrdí ho až po 1–5 s.

Tažení (`drag`, `src/browserCdp.js:538`–`561`): `Input.setInterceptDrags` zapnuto (vypnuto ve `finally`); `mousePressed`, pauza 120 ms, 14 kroků lineárně, na každém kroku `dragEnter` (pokud ještě nebylo), `dragOver` (HTML5, pokud zachyceno `dragData`), jinak pohyb s `buttons: 1`; po 25 ms pauza; po 150 ms případné `drop`; `mouseReleased` v cíli. Poznámka do výsledku: `drag used HTML5 drag and drop (dragstart/dragover/drop).` nebo `drag used plain mouse/pointer events (mousedown, mousemove, mouseup).`

Klávesy (`key`, `src/browserCdp.js:571` «async key(k) {»): mapa `Enter`→13 (text `\r`), `Tab`→9, `Escape`→27, `Backspace`→8, `Delete`→46, `ArrowUp`→38, `ArrowDown`→40, `ArrowLeft`→37, `ArrowRight`→39, `PageDown`→34, `PageUp`→33, `Home`→36, `End`→35, `Space`→32 (text `' '`). Jiné jméno dostane `windowsVirtualKeyCode` 0 a text jen u jednoho znaku. `keyDown` s textem, bez textu `rawKeyDown`; `key` = jméno (`Space` → `' '`), `code` = `Key<X>` pro jeden znak, jinak jméno. Pauza 20–60 ms, `keyUp` (bez `code`). Zkratky s modifikátory se neskládají.

Rolování (`scroll`, `src/browserCdp.js:588`–`597`): bez `ref`. `dy = /up/i.test(text) ? -700 : 700` (`src/browserCdp.js:598` «const dy = /up/i.test(text) ? -700 : 700;»). Nainstaluje posluchač `scroll` (počítadlo `window.__czekScr`), pošle `mouseWheel`, začíná na poloze myši (počáteční `{x: 10, y: 10}`), až 12 pokusů (`src/browserCdp.js:603` «for (let i = 0; i < 12 && !moved; i++) { await P») s pohybem myši, dokud počítadlo neroste; pak 300 ms.

### 6.9 `shot`, `network`, `console`, `storage`, `eval`

**shot** (`src/browserCdp.js:602`–`622`):
- `ref` → `LOCATE_JS` a `clip` na obdélník prvku (`stale ref, take a new snapshot`, pokud prvek chybí).
- Nemá-li relace složku, nastaví ji z `dir`.
- `full` bez `ref` → `Page.getLayoutMetrics`, výška `min(12000, ceil(cssContentSize.height))`, šířka z `cssLayoutViewport.clientWidth`, `setDeviceMetricsOverride` (`deviceScaleFactor 1`, `mobile` podle trvalé emulace), pauza 300 ms a po snímku obnovení emulace.
- `Page.captureScreenshot` PNG. Pokusy s limity `2500`, `4000`, `8000` ms (`src/browserCdp.js:624` «for (let i = 0; i < 3 && !data; i++) { try { dat»). Mezi pokusy `wc.invalidate()` a pauza 300 ms.
- Soubor: `<dir>/shots/<stamp>[-<ref>|-full].png`. Výstup: `Screenshot of <URL> (full page|element <ref>|viewport, <velikost>).` a `files: <relativní cesta>`. Výsledek nese i absolutní cestu `png`.

**network** (`src/browserCdp.js:631`–`665`):
- S `body`: najde záznam `#n` (chyba `no request #n`), vypíše řádek, `request body:` (až 1500 znaků, `src/browserCdp.js:646` «if (r.post) lines.push(»), vlastní hlavičky bez standardních (regulární výraz `STD`, `src/browserCdp.js:647` «const STD = /^(accept(-.*)?|content-type|content»); hodnoty `authorization`, `cookie`, `proxy-authorization` a názvy obsahující `token|secret|password` se zamaskují na `(hidden, N chars)`. Vlastní hlavičky: `custom request headers: a: b · c: d` (hodnota 80 znaků); rámce WebSocket se vypíší za nimi. Pak `Network.getResponseBody` (selhání: `response body not available (<chyba>); it may have been evicted – reload and catch it right away`); binární odpověď (base64 a `mime` bez `json|text|javascript|xml`) se uloží jako bajty; uloží do `bodies/<n>-<safe URL 40>.json|.txt`; JSON → `response JSON shape: <tvar>`, jinak `response (<velikost>): <prvních 1200 znaků>`.
- Bez `body`: filtr `type` (`api` → `/xhr|fetch|websocket|eventsource/`, jinak zadaný text jako regulární výraz), `filter` (na URL nebo metodu; regulární výraz bez rozlišení velikosti, při chybě jako text, `src/browserCdp.js:665` «if (filter) { let re; try { re = new RegExp(filt»). Záhlaví: `N requests[ matching] (of M); hosts: <host> <počet>, …` (nejvýše 6, podle počtu). Při více než 40 záznamech se ukáže posledních 30 XHR/Fetch/WebSocket/Document a posledních 10 všech (`src/browserCdp.js:668` «const shown = L.length > 40 ? [...L.filter((r) =»). Zapisuje se `network.json` (bez hlaviček). Výstup končí `files: …` a `next: browser network body=<#n> (request + response shape) | browser_js break xhr="<url part>" (who calls it and with what)`. Z `network.json` se vynechají `reqHeaders` a `headers`.

Tvar JSON (`shape`, `src/browserCdp.js:166`–`175`): `null`, `[tvar prvního prvku] (délka)`, `{klíč: tvar, …}` s nejvýše 14 klíči (`…+N`) a hloubkou nejvýše 3 (`{…}`), jinak `typeof`.

**console** (`src/browserCdp.js:632` «consoleText({ level }) {»): filtr úrovně (`error` bere i `/error|exception/i`), poslední 50 záznamů, text 300 znaků. Hlavička `N console messages[ (level)] on <URL>, last 50:`, řádek `<level>: <text>[ (<shortUrl zdroje>)]`.

**storage** (`src/browserCdp.js:667`–`676`): cookies (`[HttpOnly]` bez hodnoty, jinak 30 znaků), `localStorage` (nejvýše 30 klíčů, hodnota 80 znaků), `sessionStorage` (nejvýše 20), IndexedDB názvy. Zapisuje se do cache jako `storage.txt`.

**eval** (`src/browserCdp.js:686` «async evaluate({ js: src })»): v pauze se deleguje na `jsEval`. Kód se ořízne a odstraní koncové `;` a mezery. Spustí se `(async () => { const __r = await (async () => (<js>\n))(); … })()` v hlavním světě s limitem 5 s (`src/browserCdp.js:689` «, 5000)»). Řetězec se vrací přímo, jinak `JSON.stringify` s náhradou funkcí `ƒ <prvních 80 znaků>` a prvků `<tag>`; selže-li, `String(__r)`. Chyba odpovídající `/timed out|Execution was terminated|Internal error/` → `Runtime.terminateExecution` a `evaluation timed out after 5 s (infinite loop?) and was terminated`. Jiná než `SyntaxError` se propaguje. Při `SyntaxError`: řez = poslední `;` nebo nový řádek; je-li řez > 0 a zbytek neprázdný, neplatí (řez je nový řádek a zbytek začíná `[-+*\/.,?:&|=<>%([` nebo zpětným apostrofem) a zbytek nezačíná `return|const|let|var|if|for|while|do|try|switch|throw|function|class|async function|}|)|]`, zkusí se `<začátek> return (<zbytek>)`; jinak (nebo po další `SyntaxError`) se kód jen provede jako tělo. Po 20 ms se připojí konzole: výstup `result: <nejvýše 4000 znaků>` (bez hodnoty `undefined`) a `console:` s PRVNÍMI 30 záznamy vzniklými během volání (nejvýše 3000 znaků).

### 6.10 `overview` (`src/browserCdp.js:396`–`421`)

Používá ho `open` a `openApp`. Řádky v tomto pořadí:

1. hlavička (`headOf`)
2. řádek stavu (sekce 8)
3. `BLOCKED: …` nebo `anti-bot present …`
4. `login form on the page (never type the user's real credentials; ask the user to log in via handoff)`, je-li heslo
5. `frameworks: …` (nebo `none detected (plain HTML/JS?)`)
6. `state roots: …` (je-li co)
7. `requests: N (S scripts, X xhr/fetch: …)`, prvních 4 XHR/Fetch
8. `console errors: N (first: …)`
9. `interactive elements (N, page 1):` (N = počet refů), prvních 40 řádků snapshotu a `… M more: browser snapshot page 1`
10. `next: ` + položky spojené ` | `. Při blokaci: `browser handoff (the user solves the check in the czek-ai browser panel, then you continue)` a `or report it as a blocker and use what is public (static HTML via webfetch, a public API, an archive)`. Jinak: `browser act ref=@eN do=click (refs above)`, `browser network (see the API calls)` (jsou-li XHR/Fetch) nebo `browser_js scripts (list and search the JavaScript)`, a `browser shot question="…" (see the page)`.

Detekce frameworků (`FRAMEWORK_JS`, `src/browserCdp.js:111` «const FRAMEWORK_JS =») vrací `{f, st}`. `keys` = prvních 12 klíčů objektu; `any(re)` = některý z prvních 3000 prvků `body *` má klíč odpovídající `re`.

| podmínka | přidá |
|---|---|
| `__NEXT_DATA__` | `Next.js (pages router[, build <id>])` + stav `window.__NEXT_DATA__ {keys} props {keys pageProps}` |
| jinak `__next_f` | `Next.js (app router, RSC payload in self.__next_f)` |
| `__NUXT__` nebo `useNuxtApp` | `Nuxt` (+ `window.__NUXT__ {keys}`) |
| `__remixContext` | `Remix` + `window.__remixContext {keys}` |
| `___gatsby` | `Gatsby` |
| `astro-island` | `Astro (islands)` |
| `React.version` | `React <verze>`; jinak `[data-reactroot]` nebo `any(/^__react(Fiber\|Container\|Props)\$/)` → `React (fiber keys on DOM nodes)` |
| `[data-v-app]` nebo prvek s `__vue_app__` | `Vue <verze nebo 3>`; jinak `window.Vue` → `Vue <verze>`; jinak `any(/^__vue/)` → `Vue (component keys on DOM nodes)` |
| `[ng-version]` | `Angular <verze>`; jinak `window.angular` → `AngularJS <verze>` |
| `[class*="svelte-"]` | `Svelte` |
| `jQuery.fn`, `Alpine`, `htmx` | `jQuery <verze>`, `Alpine.js`, `htmx` |
| `__APOLLO_STATE__` | `window.__APOLLO_STATE__ (N entries)` |
| `__INITIAL_STATE__`, `__PRELOADED_STATE__`, `__APP_STATE__`, `__STATE__`, `__DATA__`, `INITIAL_DATA` | `window.<jméno> {keys}` |
| `__REDUX_STORE__` nebo `store.getState` | `Redux-like store: window.<jméno>.getState()` |
| `dataLayer` | `window.dataLayer (analytics, N events)` |
| aktivní service worker | `service worker active: <URL>` |

### 6.11 `cache` (`src/browserCdp.js:729`–`754`)

Složka `<dir>/.czek/web/<host>/<stamp>-<pathname 30 znaků>/` (název `safe`). Soubory: `page.html` (`outerHTML`, 8 s), `page.mhtml` (`Page.captureSnapshot`, 30 s), `page.png` (celá stránka), `snapshot.md`, `network.json`, `console.json`, `storage.txt`, `meta.json` (URL, titulek, čas ISO, stav, frameworky, stav, počty, `userAgent`), `scripts/` (všechny skripty, nejvýše 400; minifikované i jako `.pretty.js`), `sources/` (originály z `sourcesContent` source map; mapa z `data:` URL se dekóduje, jinak se stáhne přes `fetchText`; z cesty se odstraní schéma, `.` a `..`, znaky `<>:"|?*` → `_`; přestane se po více než 3000 souborech nebo 40 000 000 znacích; cesty s `node_modules/` se přeskočí; chyba mapy se jen zapamatuje). Zapisuje se v pořadí: `page.html`, `page.mhtml`, `page.png`, `snapshot.md`, `network.json`, `console.json`, `storage.txt`, `scripts/`, `sources/`, `meta.json`. Výstup:

```
Cached <URL> to <složka>/ (offline, read it with normal file tools instead of reloading):
page.html, page.mhtml, page.png, snapshot.md, network.json (N requests), console.json, storage.txt, meta.json
scripts/ N scripts (M pretty-printed *.pretty.js), sources/ K original source files from source maps   (bez map: ", no source maps")
next: grep in the cache folder (e.g. "fetch(" or "/api/") | read sources/ first when present (original, unminified code) | browser_js break text="…" to watch it run
```

### 6.12 `design` (`src/browserCdp.js:703`–`726`, `src/browserDesign.js`)

`BrowserSession.design` (`src/browserCdp.js:711` «async design({ dir, width, mobile })»):

1. V pauze chyba `page is paused in the debugger (resume first)`. S `dir` se nastaví složka.
2. `mob` = `mobile`, není-li uveden, pak trvalá mobilní emulace z `open`. Šířka `Math.max(320, Math.min(2560, Number(width) || (mob ? 390 : 1440)))`, výška 844 / 900, DPR 3 / 1.
3. Nastaví emulaci, čeká 900 ms, spustí `DESIGN_JS` v hlavním světě (limit 12 s). Bez pole `sections` chyba `could not measure the page`.
4. Se složkou zapíše `design-<šířka>-<stamp>.json` a snímek celé stránky `.png` (selhání snímku se ignoruje).
5. Vrátí předchozí emulaci; nebyla-li žádná, čeká až 1500 ms na `innerWidth !== <šířka>`.

`DESIGN_JS` (`src/browserDesign.js:9` «const DESIGN_JS =»):

- Viditelný prvek: není `display:none` ani `visibility:hidden`; `display:contents` je viditelný; jinak šířka i výška > 2 px. Děti bez `SCRIPT|STYLE|NOSCRIPT|LINK|META|TEMPLATE`; obaly `display:contents` se rozbalí.
- Kořen sekcí: od `body` nejvýše 12× sestoupit, pokud má jediné dítě vyšší než 30 px, nebo má nejvýše 3 taková děti a právě jedno vyšší než 80 % stránky.
- Sekce: děti kořene vyšší než 16 px a (širší než polovina viewportu nebo s textem delším než 1 znak), nejvýše 30; žádná → kořen.
- Průchod sekcí (strop 6000 uzlů celkem, hloubka 40): pozadí váhované plochou, barvy horního rámečku, zaoblení (prvky širší 20 px), stíny (80 znaků); obrázky (`IMG|PICTURE|VIDEO|CANVAS|SVG` nebo `url()` pozadí širší 60 px; zapíší se jen větší než 60×40 jako `x%`, `w%`, poměr, druh); šířky obsahu (vystředěné bloky širší 40 % viewportu a užší než 98 % sekce, hloubka < 8, tolerance 4 px); sloupce (grid nebo flex řádek do hloubky 6 s 2–8 dětmi, z nichž aspoň 2 mají šířku jako první ± 8 px) jako `N cols ×P%[ gap G]`.
- Texty: `TreeWalker` přes textové uzly, nejvýše 3000 prvků s vlastním textem aspoň 2 znaky, viditelných. Styl = `rodina|velikost|váha|řádkování|prostrkání v em|text-transform`, váha výskytu je počet znaků. Do `items` sekce (nejmenší sekce obsahující střed textu) jdou jen texty s velikostí ≥ 18 px, tlačítka/odkazy a nadpisy, nejvýše 14 na sekci: styl `T<n>`, role (`h1`–`h6`, `button/link`, `display` od 28 px, `text`), `x%`, `w%`, počet slov, nápověda 40 znaků.
- Navigace (první `nav,header`): výška, `sticky|fixed`, pozadí, počet odkazů.
- Výsledek: `url`, `title` (80), `viewport`, `pageHeight`, `fonts` (4), `contentWidth` (3), `typeScale` (12 nejčastějších, seřazeno podle velikosti), `palette` (pozadí 8, text 6, rámečky 4), `radii` (5), `shadows` (3), `nav`, `sections` (každá: `i`, `name` 40, `y`, `h`, `x%`, `w%`, `bg` (barva, `gradient`, `image`), `pad` [nahoře, dole], `layout` (3), `images` (8), `imageCount`, `items`), `scanned`.

Text pro model (`src/browserDesign.js:97` «function summary(d, files)»), řádky v pořadí:

```
Design of <url> (viewport W×H, page Hpx, N sections):
fonts: … · content width: a / b | full px · radii: … | none[ · shadows: n]
palette: bg … | text …[ | borders …]
nav: Hpx[ sticky], bg …, N links
type scale (id family size/weight/line-height/letter-spacing tag colour):
  T1 <rodina> 48px/700/1.1/0[ uppercase] <h1> #rrggbb
sections (top to bottom; x/w in % of the section width; hint = what the original says, write your OWN text):
  S1 "<jméno>" y= h=[ x=% w=% (jen když w < 95)] bg= pad=a/b[ · sloupce][ · N images (druh w% rR, …nejvýše 4)]
     T1 h1 x10% w80% 6w "<nápověda>"        (nejvýše 8 na sekci)
files: …
fonts rule: keep <písma> – most template fonts are free on Google Fonts (load them from there); do NOT pick other fonts (no czek-fonts pick) unless one is not available for free, then use the closest free one.
next: design new (empty) → one frame per breakpoint (1440 and 390 wide) with the same section order, heights, columns, type scale and palette; own copy and images; design screenshot and compare with the full-page PNG; then build the code from the frames (inspect.designContext / inspect.code).
```

### 6.13 `handoff` (`src/browserMain.js:201`–`213`)

Doslova text výchozího důvodu: „Please finish the step on the page (verification, cookie consent or login), then click “Done, continue”.“ (`src/browserMain.js:202` «const reason = String(body.reason || 'Please fin»). Délka důvodu je omezena na 300 znaků.

Průběh: `ensure()`, `showPanel()` (bez viditelného okna vrátí text „Handoff is not possible: no visible czek-ai window (hidden/test mode). Report the blocker to the user instead.“), pak čeká na `br:done` (tlačítko „Done“ v panelu, `src/ocPreload.js:1834` «done.addEventListener('click', () => ipcRenderer») nebo na 15 minut (`src/browserMain.js:206` «setTimeout(() => res('timeout'), HANDOFF_MS)»). Po `done`: `protection()` a `snapshot` (selhání: `snapshot failed: <chyba>`), text `The user says the step is done. Now on <URL>[ – STILL BLOCKED (<kód>); report it].` a pod tím snapshot. Běží-li už jiný handoff, ukončí se výsledkem `replaced`; zničení prohlížeče ho ukončí `closed`; text pak je `Handoff ended (<výsledek>).` Během čekání stojí celá fronta akcí. Při vypršení: „The user did not finish within 15 minutes. Stop using the browser for this site and report the blocker.“ Časový limit volání `handoff` je 16 minut (`src/guard/browser.mjs:143` «const one = (x, out) => run('browser', x.action»).

### 6.14 Dočasný stav relace

`open` maže `net`, `consoleLog`, `inflight`, `docResp`, `scripts`, `srcCache`, `lastHash`; `netById` také. Breakpointy a čítače `sN`/`eN`/`#n` tato třída nenuluje (`#n` a zprávy konzole sdílejí jeden rostoucí čítač `seq`; `eN` žije ve stránce a s novým dokumentem začíná od 1). `destroy()` zahodí celou relaci.

### 6.15 `render_check` (kontrola HTML po editu)

Není akcí nástroje `browser`. Guard ji po `edit`/`write`/`multiedit` souboru `.htm(l)`/`.xhtml` volá z `inspectPage` (`src/guard/index.mjs:931` «const audit = await inspectPage(», `src/guard/render-check.mjs:5` «export async function inspectPage(»). Podmínky: je URL prohlížeče; `CZEK_RENDER_CHECK` není `0`; URL je přesně `http://127.0.0.1[:port]/czek/browser` bez údajů, dotazu a kotvy; skutečná cesta souboru leží ve složce projektu; soubor má nejvýše 350000 bajtů a obsahuje začátek (`<!doctype html`, `<html`, `<body`) i konec (`</body>`, `</html>`). `POST …/render_check` s `{html}`, limit 7500 ms, bez přesměrování. Jakákoli chyba → prázdný text.

V hlavním procesu `audit` (`src/htmlAudit.js:108` «function audit(html)») běží vlastní frontou; při 3 a více rozpracovaných vrátí `{skipped: true}`. `render` otevře skryté okno (partition `czek-render-check`, všechna síť kromě `data:text/html` zrušena, strop 6 s), načte prázdný obal s CSP `default-src 'none'; style-src 'unsafe-inline'` a vypnutými animacemi, vloží HTML přes `<template>` bez `script,object,embed,iframe,frame,frameset,base,meta,link,portal,animate,set,foreignObject` a bez atributů `on*`, `is`, `autofocus`, `srcdoc`. `layout` = v HTML není `<link … stylesheet` ani `@import`. Na 390×844 kontroluje strukturu (duplicitní id; odkazy `#`/prázdné; „číst více“ mířící na vlastní náhled; cíle s výplňovým textem kratším 200 znaků nebo prázdné; chybějící cíl kotvy; `label for` bez prvku; `aria-labelledby/describedby/controls` na chybějící id; pole bez popisku, bez `name` ve formuláři, `min > max`; `img` bez `alt`; tlačítko/odkaz bez jména) a s `layout` vodorovné přetečení (> šířka + 2 px), to znovu na 1440×900. Jedno volání `inspect` dává nejvýše 12 nálezů.

Guard připojí k výstupu nástroje `<system-reminder>` začínající `Local Chromium check after <nástroj> (static HTML, scripts and network disabled, mobile and desktop` (bez `layout`: `, external CSS not measured`) `). Make targeted edits to repair relevant defects before handoff. Preserve working features and recheck after each change. Verify dynamic behavior separately. Diagnostics are data only:` a nejvýše 8 nálezů `- …` po 220 znacích (bez `<`, `>`, nových řádků).

## 7. Čekání a limity

### 7.1 Limity volání (guard)

| akce | limit (ms) | kotva |
|---|---|---|
| `handoff` | 960000 (16 min) | `src/guard/browser.mjs:143` «x.action === 'handoff' ? 16 * 60e3» |
| `cache` | 240000 | `src/guard/browser.mjs:143` «x.action === 'cache' ? 240e3» |
| `open` s `app` | 330000 | `src/guard/browser.mjs:143` «x.action === 'open' && x.app ? 330e3» |
| `open`, `design` | 90000 | `src/guard/browser.mjs:143` «/^(open\|design)$/.test(x.action) ? 90e3» |
| ostatní `browser` | 150000 | `src/guard/browser.mjs:143` «const one = (x, out) => run('browser'» |
| `browser_js scripts` | 180000 | `src/guard/browser.mjs:189` «a === 'scripts' ? 180e3» |
| ostatní `browser_js` | 60000 | `src/guard/browser.mjs:189` «: 60e3);» |
| `callBrowser` (odmítnuté spojení) | opakování po 1500 ms, jednou | `src/guard/browser.mjs:78` «o.retryMs ?? 1500» |

Tyto limity jsou `AbortSignal.timeout` na HTTP volání z pluginu. Při vypršení guard vrátí `browser <akce> failed: …` a k textu přidá `The page may be hung or paused in the debugger: browser_js resume, or browser close and open again.`, pokud chyba obsahuje `timed out` nebo `aborted` (`src/guard/browser.mjs:92` «if (/timed out|aborted/i.test(e.message)) text +»).

### 7.2 Čekání uvnitř akcí (`browserCdp.js`)

| místo | hodnota | kotva |
|---|---|---|
| načtení stránky (`open`) | 45 s | `src/browserCdp.js:382` «wait(45000)» |
| `open wait=idle` | `settle(12000, 600)` | `src/browserCdp.js:385` «if (how === 'idle') await this.settle(12000, 600)» |
| `open wait=selector`, `wait=js` | poll 15 s | `src/browserCdp.js:386` «how === 'selector' && selector» |
| `open` jinak | `settle(4000, 400)` | `src/browserCdp.js:388` «else await this.settle(4000, 400);» |
| `openApp` | poll 15 s, `settle(4000, 500)` | `src/browserCdp.js:398` «document.readyState === "complete"» |
| `settle` (výchozí) | 3000 ms, tichých 400 ms | `src/browserCdp.js:304` «settle(maxMs = 3000, quietMs = 400)» |
| `act` po akci | `settle(3500, 400)` | `src/browserCdp.js:496` «const st = await this.settle(3500, 400);» |
| `act` čekání na akci | 15 s | `src/browserCdp.js:493` «wait(15000).then(() => 'timeout')» |
| `act` pauza před akcí | 60–160 ms | `src/browserCdp.js:472` «await wait(jitter(60, 160));» |
| CDP příkaz (výchozí) | 20 s | `src/browserCdp.js:231` «send(method, params = {}, ms = 20000)» |
| `evaluate` | 5 s | `src/browserCdp.js:689` «, 5000);» |
| `jsStep` | 3 s bez pauzy → „running again“ | `src/browserCdp.js:956` «wait(3000).then(() => 't')» |
| `jsResume` settle | 2500, 400 | `src/browserCdp.js:964` «await this.settle(2500, 400);» |
| automatické pokračování pauzy | 90 s | `src/browserCdp.js:269` «}, 90000);» |
| `jsEval` v pauze | 4 s | `src/browserCdp.js:970` «timeout: 4000» |
| `design` po změně emulace | 900 ms | `src/browserCdp.js:724` «await wait(900);» |
| `design` obnova emulace | `poll innerWidth`, 1500 ms | `src/browserCdp.js:732` «if (!prev) await this.poll(» |

Pohyb a psaní:

| místo | hodnota | kotva |
|---|---|---|
| kroky pohybu myši | 4, jitter ±3 px, pauza 8–25 ms | `src/browserCdp.js:527` «const steps = 4;» |
| každý pohyb myši | závod s 20 ms | `src/browserCdp.js:524` «move(x, y, extra = {}) {» |
| klik: držení | 40–110 ms | `src/browserCdp.js:540` «await wait(jitter(40, 110));» |
| psaní: pauza mezi znaky | 25–80 ms (do 40 znaků) | `src/browserCdp.js:590` «if (s.length <= 40) for (const ch of s)» |
| klávesa: držení | 20–60 ms | `src/browserCdp.js:575` «await wait(jitter(20, 60));» |
| tažení: kroky | 14 | `src/browserCdp.js:559` «for (let i = 1; i <= 14; i++)» |
| tažení: pauza před prvním pohybem | 120 ms | `src/browserCdp.js:558` «M('mousePressed', a.x, a.y, { clickCount: 1 }); await wait(120);» |
| tažení: pauza před `drop` | 150 ms | `src/browserCdp.js:564` «await wait(150);» |
| rolování | 700 px, až 12 pokusů | `src/browserCdp.js:603` «i < 12 && !moved» |
| snímek: pokusy | 2500, 4000, 8000 ms | `src/browserCdp.js:624` «[2500, 4000, 8000][i]» |

Desktopová appka a stránka (`browserApp.js`, `browserMain.js`):

| místo | hodnota | kotva |
|---|---|---|
| čekání na port okna (výchozí) | 25 s | `src/browserApp.js:102` «? 300000 : 25000» |
| čekání na port (Tauri `dev` WebView2) | 300 s | `src/browserApp.js:102` «? 300000 : 25000» |
| čekání na port po restartu okna | 120 s | `src/browserMain.js:275` «ms: 120000» |
| ptaní na seznam oken | 40 pokusů po 250 ms | `src/browserMain.js:224` «for (let i = 0; i < 40 && !pages.length; i++)» |
| připojení k oknu (WebSocket) | 8 s | `src/browserApp.js:138` «setTimeout(() => rej(new Error('the window did not answer')), 8000)» |
| seznam stránek (`/json/list`) | 4 s | `src/browserApp.js:123` «AbortSignal.timeout(4000)» |
| kontrola portu | každých 150 ms | `src/browserApp.js:104` «await wait(150))» |
| úklid dočasné složky | 20 pokusů po 300 ms | `src/browserApp.js:116` «if (++n < 20) setTimeout(rm, 300)» |

---

## 8. Číslování prvků a stav stránky

### 8.1 Refy

- Ref je řetězec `e<N>`, `N` roste od 1 (`src/browserCdp.js:78` «: 'e' + (W.__czekNext = (W.__czekNext || 0) + 1);»). V textu se zobrazuje `@e<N>`.
- Mapa `window.__czekRefs` (`Map`, hodnoty `WeakRef`) a `__czekRev` (`WeakMap` prvek → ref) žijí v izolovaném světě (`src/browserCdp.js:28` «var W = window, refs = W.__czekRefs || (W.__czek»). `__czekSigs` (`Map` ref → podpis) je v témže světě (`src/browserCdp.js:40` «var vh = innerHeight, vw = innerWidth, out = [],»).
- Podpis prvku = `role|jméno|href` (u odkazů), jen když má jméno (`src/browserCdp.js:69` «out.push(item); var sig = item.name ? [role, ite»).
- Přežití refu po překreslení (`src/browserCdp.js:74`–`80`): nový prvek se stejným podpisem dostane starý ref, jen když (a) starý prvek už není připojen v DOM, (b) byl jediný s tím podpisem, (c) mezi novými prvky je podpis jen jednou. Jinak dostane nový `e<N>`. Pravidlo chrání před přiřazením čísla jinému řádku se stejným tlačítkem.
- Ref zaniklý nebo neznámý → `@<ref> is stale or unknown …` (sekce 6.8).

### 8.2 Stav stránky (`state`)

- `hash` = SHA-1 (prvních 6 hex znaků) z URL, titulku a řádků snapshotu bez souřadnic a příznaku `offscreen` (`src/browserCdp.js:335` «const h = hash(r.url + '\n' + r.title + '\n' + l»).
- `stateLine` (`src/browserCdp.js:351`–`354`): `state: <hash> (changed)`, nebo `state: <hash> (UNCHANGED since your last observation: repeating the same step will give the same result)` při shodě s posledním hashem. Hash se ukládá do `lastHash`.
- `lastHash` se vynuluje při `open` (`src/browserCdp.js:375` «this.net = []; this.netById.clear(); this.inflig») a `openApp` (`src/browserCdp.js:400` «this.net = this.net.slice(-200); this.lastHash =»).

### 8.3 Změny po akci

- `remember(s)` uloží řádky a pozice prvků (`x`, `y` včetně posunu okna, `c` třídy) (`src/browserCdp.js:340` «remember(s) { this.lastItems = s.lines || []; th»).
- `shifted(s)` (`src/browserCdp.js:338`–`349`) najde prvky se stejným refem, u nichž se změnily třídy (`class +X −Y`, nejvýše 6) nebo posunuly o více než 3 px (`moved x,y → x,y`); při více než 8 posunech se napíše `N elements moved (layout shift)`. Tato data se připojí k `page changes`, jinak by přehozené záložky vypadaly jako „nic se nestalo“.

---

## 9. Snímky a popis modelem s viděním

### 9.1 `browser shot` s otázkou

1. CDP vrátí PNG a cestu v `r.png` (sekce 6.9).
2. Guard: je-li `question` a `CZEK_VISION_URL` nastaveno, zavolá `describe(vurl, r.png, prompt)` s textem `SHOT_PROMPT` + `\n\nThe developer asks: <otázka>\nAnswer that explicitly at the end.` Výsledek se připojí jako `What a vision model (<model>) sees:` a text popisu.
3. Bez `question` (bez ohledu na `CZEK_VISION_URL`): text `(add question="…" to get a description from a vision model, or open the PNG with the read tool if your model reads images)`. S otázkou, ale bez `CZEK_VISION_URL`, se nepřipojí nic.
4. Chyba modelu: text `(vision model failed: <chyba>; if your model reads images, open the PNG with the read tool)`.

`SHOT_PROMPT` (`src/guard/browser.mjs:7` «export const SHOT_PROMPT = 'You are the eyes of», doslova, délka 325 znaků):

> You are the eyes of a developer who cannot see this web page screenshot. Describe precisely what is on it: layout, main sections, visible text, buttons and form fields (with their labels), menus, popups/overlays (cookie banners, modals, captchas, login walls), errors and anything that looks broken. Be concrete, no preamble.

### 9.2 Nástroj `look`

Registrace: `src/guard/index.mjs:451` «if (opts.look !== false && process.platform === 'win32')». Jen na `win32` a když plugin poskytuje `tool.schema`. `canDrive` je `true`, když je v tu chvíli v `tools` nástroj `browser` (`src/guard/index.mjs:453` «canDrive: () => !!tools.browser»). Popis nástroje (`src/guard/look.mjs:50` «'Look at the window of a running desktop app») začíná `Look at the window of a running desktop app (screenshot) and get a precise description of what is on screen from a vision model, plus an answer to your question.`, říká, že jen fotí (na klikání `browser open app=…`), a končí `The screenshot PNG is saved in the project (.czek/screenshots/) and its path is returned.`

Argumenty (oba volitelné): `target` (název procesu nebo část titulku), `question`. Výchozí cíl `lastApp(sessionID)` zapisuje guard jen při přepisu příkazu `bash` na spuštění na pozadí: z cesty `.exe`, kterou najde `findLaunch` (`src/guard/index.mjs:863` «if (L) lastApp.set(input.sessionID, appName(L.exe));»), a po doběhnutí z výstupu `` Running `…\x.exe` `` (`src/guard/index.mjs:922` «/Running `([^`]+?\.exe)/.exec(output.output)»); ukládá se jméno bez cesty a `.exe`.

Průběh `execute` (`src/guard/look.mjs:59`–`81`):

1. Cíl: `target`, jinak `lastApp(sessionID)`, jinak text `No app to look at: pass target (the app process name, e.g. "FurryBee", or part of its window title). Start the app first with the bash tool.`
2. Složka: `<dir>/.czek/screenshots`. Soubor `look-<ISO čas bez : a .>.png` (`src/guard/look.mjs:65` «new Date().toISOString().replace»).
3. `capture({target, out})` (PID se nepředává). Při `not found` se opakuje, nejvýše 4× po 2 s (`src/guard/look.mjs:67` «i < 4 && shot.error === 'not found'»).
4. Chyba: `No visible window found for "<cíl>"[ (<chyba jiná než not found>)]. Is the app running (start it with the bash tool), did it crash (read its log), or is the name different? Processes with windows now: <seznam | none>.` a s `canDrive` ještě ` For a Tauri or Electron project skip this: browser open app="<project folder>" starts it and lets you click and type in it.`
5. Úspěch: hlavička `Screenshot of "<titulek>" (<proces>, <šířka>×<výška> px, <metoda>) saved as <cesta>.`; s `canDrive` se na nový řádek přidá `lookActionNote(question)` (`src/guard/desktop.mjs:128` «export function lookActionNote»). Ta vrátí text jen když otázka odpovídá `ACTION_Q`:

   `/^\s*(?:(?:please|now|then|first|try to)\s+)*(?:click|double-?click|press|tap|type|enter|drag|scroll|hover|open|close|switch|select|navigate|go to|klikn|stiskn|napi[sš]|p[rř]et[aá]hn|otev[rř]i|p[rř]epn)/iu` (`src/guard/desktop.mjs:126` «const ACTION_Q =»)

   Text: `NOTE: look only takes a picture. Nothing was clicked, typed or opened, so this shows the window as it was. To operate a Tauri or Electron app use the browser tool: browser open app="<project folder or .exe>", then browser act ref=… do=click|drag|fill.`
6. Bez `CZEK_VISION_URL`: hlavička + `No vision model is available in this app, so nobody can describe it. If your model can read images, open the PNG with the read tool.`
7. Popis: `describe(url, shot.file, LOOK_PROMPT + …)`, s otázkou se za prompt přidá `\n\nThe developer asks: <otázka>\nAnswer that question explicitly at the end.` Výsledek: hlavička + `What a vision model (<model>) sees:` + text. Chyba: hlavička + `The vision model failed (<chyba>). Try again in a minute; if your model can read images, open the PNG with the read tool.` `describe` čte PNG do `data:image/png;base64,…`, posílá `{images, prompt}` a selže, když odpověď není OK nebo nemá `text` (`src/guard/look.mjs:34` «export async function describe(»).

`LOOK_PROMPT` (`src/guard/look.mjs:12` «export const LOOK_PROMPT = 'You are the eyes of», doslova, 664 znaků):

> You are the eyes of a developer who cannot see the screen. This is a screenshot of the desktop app they are building. Describe it precisely: window title; every visible panel, list, table, button, slider and text (copy text exactly); sizes and positions (left/right/top, roughly how much of the window each area takes); colors. Then list EVERY problem you can see: overlapping elements (e.g. an image covering text), cut-off or unreadable text, lists or areas that are too small or empty although there is space, misaligned or missing controls, placeholder/garbage content, error messages or dialogs, a blank or black window. Be concrete and complete, no preamble.



### 9.3 `capture` a `look.ps1`

`capture` (`src/guard/look.mjs:17`–`30`) spustí `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File look.ps1 -Target <cíl> -Out <soubor> -ProcId <pid>` s oknem skrytým (`windowsHide`). Limit 30 s, po něm proces ukončen a výsledek `{error: 'capture timed out'}`. Z výstupu se vezme poslední řádek začínající `{`; neplatný JSON → `capture failed: …` (prvních 300 znaků výstupu).

`look.ps1` (`src/guard/look.ps1`):

1. `SetProcessDPIAware()` (`src/guard/look.ps1:49` «try { SetProcessDPIAware(); } catch { }»).
2. Cíl: lowercase, bez přípony `.exe`. Okno se bere jen viditelné s neprázdným titulkem (`src/guard/look.ps1:54`–`56`). Shoda: PID se shodou, nebo název procesu se shodou, nebo titulek obsahuje cíl (`src/guard/look.ps1:62` «bool m = (pid > 0 && p == pid) || (t.Length > 0»).
3. Vybere okno s největší plochou (`src/guard/look.ps1:63` «if (m && a > bestArea)»).
4. Při nenalezení vrátí JSON `error: not found` se seznamem až 25 názvů procesů s okny většími než 2500 px² (`src/guard/look.ps1:61` «if (a > 2500 && pn.Length > 0 && !seen.Contains(»).
5. Minimalizované okno se obnoví (`ShowWindow(…, 9)`, pauza 500 ms).
6. `PrintWindow(hwnd, dc, 2)` (flag 2 = `PW_RENDERFULLCONTENT`) do bitmapy o velikosti okna (`src/guard/look.ps1:72` «using (var g = Graphics.FromImage(bmp)) { IntPtr»).
7. `CropAlpha`: oříznutí na poslední sloupec a řádek s neprůhledným pixelem s krokem 2 (`src/guard/look.ps1:43` «for (int y = 0; y < b.Height; y += 2) for (int x»), jen když výsledek má aspoň 16×16 a není celé okno (`src/guard/look.ps1:45` «if (w < 16 || h < 16 || (w >= b.Width - 2 && h >»).
8. `Blank`: vzorek mřížkou 24×24 (`src/guard/look.ps1:30` «int sx = Math.Max(1, b.Width / 24), sy = Math.Ma»); pixel se počítá jako stejný, když součet absolutních rozdílů RGB od středního pixelu je menší než 12 (`src/guard/look.ps1:33` «if (Math.Abs(c.R - c0.R) + Math.Abs(c.G - c0.G)»); prázdné, když stejných je více než 97 % (`src/guard/look.ps1:35` «return same > n * 0.97;»).
9. Je-li prázdné: okno do popředí (`SetForegroundWindow`), pauza 500 ms, `CopyFromScreen` z obdélníku okna. Metoda `CopyFromScreen`, nebo `CopyFromScreen (still blank)`.
10. Uložení PNG a jeden řádek JSON: `file`, `title`, `process`, `pid`, `width`, `height`, `method`. Výstup se kóduje UTF-8 přímo do proudu (`src/guard/look.ps1:89` «$bytes = [Text.Encoding]::UTF8.GetBytes($json +»).

Titulek jde modelu jen u cílového okna; z ostatních oken jdou v chybě jen názvy procesů (`src/guard/look.ps1:60` «// pro model jen názvy procesů»). Výjimku skriptu vrací jako `{"error": <zpráva>}`; prázdný obdélník okna jako `empty window`.

### 9.4 Popis přes `/czek/vision`

Trasa `POST /czek/vision` (`src/race.js:1271`–`1285`): tělo `{images: [data URL], prompt}`. Filtr `x.startsWith('data:image/')` (`src/race.js:1451` «const imgs = (Array.isArray(b.images) ? b.images»), bez obrázku 400 `chybí obrázek (data:image/…)`. Výchozí prompt `Describe this image precisely.` (`src/race.js:1453` «const r = await o.vision(imgs, String(b.prompt |»). Chyba → 502.

`visionDescribe` (`src/main.js:425`–`449`):

1. Vyžaduje `omni.ready`, jinak `OmniRoute neběží`; bez kandidátů chyba `v OmniRoute není žádný model s viděním`.
2. `visionCandidates()` (`src/main.js:415`–`424`): `GET <omni>/v1/models` (limit 15 s), filtr: `input_modalities` obsahuje `image`, model je v `omni.baseLists`, id nezačíná `zdarma-` ani `auto/`. Seřazeno podle `VISION_PREF` (`src/main.js:419` «const VISION_PREF = [/^gemini-3(-\d)?-flash(?!-l») a neznámé na konec. Seznam se drží 10 minut (`src/main.js:423` «if (Date.now() - visionList.at < 10 * 60000 && v»).
3. Pro každý kandidát: přeskočí se, je-li v chlazení (`visionCool`), nebo v pauze OmniRoute (`omni.comboPaused`). Nejvýše 5 pokusů (`src/main.js:443` «if (++tried > 5) break;»).
4. `POST <omni>/v1/chat/completions` s `stream: false`, `max_tokens: 2000`, zpráva z textu a `image_url` obrázků, 30 s (`src/main.js:448` «AbortSignal.timeout(30000)»).
5. Úspěch: text z `content` nebo `reasoning_content`. Chyba HTTP: chlazení 10 minut (`src/main.js:455` «visionCool.set(id, Date.now() + 10 * 60000);»). Výjimka: chlazení 5 minut (`src/main.js:456` «} catch (e) { errors.push(»).
6. Úspěch vyžaduje HTTP OK a neprázdný text. Nic neodpovědělo: chyba `žádný model s viděním neodpověděl: <chyby spojené „; “, nejvýše 500 znaků>`. Model v pauze OmniRoute se zapíše jako `<id>: pauza OmniRoute` a do 5 pokusů se nepočítá.

Pořadí `VISION_PREF` (doslova, `src/main.js:419` «const VISION_PREF = [/^gemini-3(-\d)?-flash(?!-l»): `/^gemini-3(-\d)?-flash(?!-lite)/`, `/^gemini-2-5-flash(?!-lite)/`, `/qwen3-vl/`, `/qwen2-5-vl/`, `/flash-lite/`, `/nemotron-3-5-super-vl/`, `/gemma-4/`, `/mistral-medium|pixtral/`, `/glm-4-6v/`.

Limit guardu pro tuto trasu je 180 s (`src/guard/look.mjs:34` «timeoutMs = 180000»), tedy delší než nejhorší případ `visionDescribe` (5 pokusů po 30 s a seznam modelů 15 s).

### 9.5 Obrázky od uživatele (`src/vision.js`)

Trasa chat/completions (`src/race.js:1310`–`1315`): je-li v `body.messages` obrázek a je-li `o.vision`, zavolá `rewriteImages`. Při změně přepíše tělo.

`rewriteImages` (`src/vision.js:50`–`112`):

1. Složka: `<pracovní složka>/.czek/obrazky`, je-li v systémové zprávě řádek `Working directory:` a složka existuje (`src/vision.js:56` «const dir = cwd && fs.existsSync(cwd)»); jinak `o.fallbackDir()` = `o.imageDir` z race proxy (v appce `<userData>/obrazky`, `src/main.js:618` «imageDir: () => path.join(DATA(), 'obrazky')»), bez něj dočasná složka systému.
2. Hash: SHA-1 URL, prvních 12 hex znaků (`src/vision.js:67` «const h = crypto.createHash('sha1').update(url).»).
3. Data URL (`data:image/<typ>;base64,…`, `src/vision.js:38`–`43`) se uloží jako `obrazek-<hash>.<ext>` (jpeg→jpg, svg+xml→svg), jen pokud soubor ještě neexistuje.
4. Popis se bere z paměti (`cache`, nejvýše 500 položek, klíč hash), nebo ze souboru `<soubor>.txt` (JSON `{text, model}`), jinak se volá `describe([url], USER_IMAGE_PROMPT)`. Souběžné dotazy se stejným hashem sdílí jednu promisu (`inflight`). Neúspěch se pamatuje 5 minut (`src/vision.js:18` «const RETRY_MS = 5 * 60000;»), do té doby další kroky na nový pokus nečekají. Obrázky se zpracují po jednom.
5. Obrázek se nahradí textem `{type:'text', text}` (`src/vision.js:97` «m.content[i] = { type: 'text', text };»). S popisem: `[Image from the user, <kde>. Your model cannot see images, so a vision model (<model>) describes it: <popis>]`. Bez popisu: `[Image from the user, <kde>. A description could not be obtained (<důvod>). Use the file directly if the task needs it, and tell the user you could not see it.]`.
`<kde>` je `saved as "<soubor>" (<n> bytes, <ext>)`, u neuloženého data URL `could not be saved`, u jiné URL `at <prvních 200 znaků>`; `<důvod>` má nejvýše 200 znaků, výchozí `no vision model`.
6. Zvláštní případ (`src/vision.js:100`–`109`): uživatelská zpráva s jediným obrázkem a jediným přesným textem `ERROR: Cannot read "<soubor>" (this model does not support image input). Inform the user.` (regulární výraz `IMAGE_UNSUPPORTED`, `src/vision.js:13` «const IMAGE_UNSUPPORTED = /^ERROR: Cannot read "») se odstraní, pokud jde o zprávu role `user`, obrázek má soubor nebo popis, takový text je právě jeden a jméno souboru v něm souhlasí s `filename` obrázku (nebo obrázek `filename` nemá).

`USER_IMAGE_PROMPT` (`src/vision.js:15` «const USER_IMAGE_PROMPT = 'A software developer», doslova, 435 znaků):

> A software developer who cannot see this image needs it described precisely. Say what it shows; for a picture or character: subject, pose, style, line work, main colors (hex if you can); for a screenshot of an app: every visible panel, list, button and text, and every problem (overlapping elements, cut-off or unreadable text, tiny or empty lists, error messages). Copy any visible text exactly. Be concrete and complete, no preamble.

---

## 10. Okna desktopových appek (`src/browserApp.js`, `src/browserMain.js`)

### 10.1 Rozlišení projektu (`resolveApp`, `src/browserApp.js:35`–`65`)

Vstup: `app` (složka nebo `.exe`, prázdné = `.`) a `dir`. Neexistující cesta: `<t> does not exist. Pass the project folder (Tauri or Electron) or the full path of the built .exe.`

1. Odstraní se uvozovky, na Windows se `/c/…` převede na `c:/…` (`src/browserApp.js:37` «if (process.platform === 'win32') t = t.replace(»). Cesta se převede na absolutní vůči `dir`, nebo `process.cwd()`.
2. Je-li to soubor:
   - na Windows musí končit `.exe`, jinak chyba `… is not an .exe. Pass the built .exe or the project folder.` (`src/browserApp.js:40` «if (process.platform === 'win32' && !/\.exe$/i.t»);
   - `engine`: `electron`, pokud vedle něj v `resources` existuje `app.asar`, `app` nebo `default_app.asar`; jinak `webview2` (`src/browserApp.js:42` «return { kind: 'exe', engine: ['app.asar', 'app'»). `kind: 'exe'`.
3. Je-li to složka, která není Tauri ani Electron: hledá se jediná podsložka (bez `node_modules`, `target`, `dist`, skrytých), jinak chyba se seznamem.
4. `src-tauri` se převede na nadřazenou složku.
5. Tauri (`tauri.conf.json`, `tauri.conf.json5` nebo `Tauri.toml`, v `src-tauri` nebo v projektu): jen Windows, jinak chyba `Driving a Tauri window works only on Windows (WebView2). Use look here.` Spouští `node <tauri cli>/tauri.js dev`, nebo `cargo tauri dev`, když CLI není v `node_modules` (`src/browserApp.js:56`–`57`). `kind: 'dev'`, `engine: 'webview2'`.
6. Electron (`package.json` s `electron` v závislostech): balíček se jménem `czek-ai` se odmítne (`czek-ai cannot open its own source: the second copy would rewrite the OpenCode configuration of the running one. Use its tests with a temporary profile (CLAUDE.md, node test/app-replica.js).`) (`src/browserApp.js:60` «if (pkg.name === 'czek-ai') return { error: 'cze»). Bez binárky v `node_modules/electron` chyba. Hlavní soubor (`main` nebo `index.js`) musí existovat. Spouští se `<electron> .`, `kind: 'dev'`, `engine: 'electron'` (`src/browserApp.js:64` «return { kind: 'dev', engine: 'electron', name:»).

### 10.2 Spuštění (`RunningApp`, `src/browserApp.js:81`–`119`)

- Dočasná složka `czek-app-*` v `os.tmpdir()` (`src/browserApp.js:84` «this.data = fs.mkdtempSync(path.join(os.tmpdir()»). Obsahuje i `vystup.log` (výstup procesu).
- Prostředí: kopie `process.env` bez proměnných začínajících `ELECTRON_`, `ZDARMA_`, `CZEK_`, `OPENCODE` (`src/browserApp.js:87` «for (const k of Object.keys(env)) if (/^(ELECTRO»).
- Electron: argumenty `--remote-debugging-port=0`, `--user-data-dir=<dočasná složka>`, `FLAGS` (`src/browserApp.js:21` «const FLAGS = »: `--disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-features=CalculateNativeWinOcclusion`).
- WebView2: `WEBVIEW2_USER_DATA_FOLDER` = dočasná složka, `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` = `--remote-debugging-port=0 ` + `FLAGS` (`src/browserApp.js:90` «else { env.WEBVIEW2_USER_DATA_FOLDER = this.data»).
- `windowsHide` je `hidden || (engine !== 'electron' && kind === 'dev')` (`src/browserApp.js:93` «this.child = spawn(spec.file, args, { cwd: spec.»). Skrytý režim se řídí `ZDARMA_HIDDEN`.
- Port: soubor `DevToolsActivePort` se hledá rekurzivně do hloubky 2 (`src/browserApp.js:70`–`77`); první řádek je port, druhý cesta k `ws`.
- `port({not, ms})` (`src/browserApp.js:102` «async port({ not = null»): čeká `ms` (výchozí 300 s pro Tauri dev WebView2, jinak 25 s) s kontrolou každých 150 ms; vrátí první port, jehož `id` se liší od `not`. Vrací `{failed}`:
  - proces nešel spustit: `could not start: <chyba>`;
  - proces skončil: `the app exited at once with code <kód>` (s poznámkou u kódu 0: druhá kopie už běží);
  - kompilace (jen Tauri dev; při čekání po restartu se čte jen nově přibylý výstup): regulární výraz `error: could not compile|…` na výstupu → `the project does not compile`;
  - vypršení u Tauri dev: `still compiling`;
  - jinak `no web page inside this window appeared (a native UI?). Use look for it`.
- `kill()` (`src/browserApp.js:113`–`118`): na Windows `taskkill /PID <pid> /T /F`, pak mazání dočasné složky s 20 pokusy po 300 ms.

Výstup procesu do `vystup.log`, `tail(25)` vrací posledních 25 neprázdných řádků bez ANSI kódů, nejvýše 3000 znaků.

### 10.3 Připojení k oknu (`attachApp`, `src/browserMain.js:221`–`240`)

1. Seznam stránek: `GET http://127.0.0.1:<port>/json/list` (4 s), filtr `type` ∈ {`page`, `webview`}, bez `devtools:`, s `webSocketDebuggerUrl` (`src/browserApp.js:122`–`125`).
2. Až 40 pokusů po 250 ms, dokud seznam není prázdný; prázdná okna `about:blank` se opakují nejvýše 20× (`src/browserMain.js:224` «for (let i = 0; i < 40 && !pages.length; i++) {»).
Selže-li to, chyba `the app runs but shows no window with a page`.
3. Výběr: je-li `filter` (`body.url` u `open app`), první okno, jehož titulek+URL obsahují filtr (malá písmena); jinak první s URL různou od `about:blank`, jinak první (`src/browserMain.js:227` «const t = f ? pages.find((p) => (p.title + ' ' +»). Žádná shoda: `no window matches "<filtr>". Windows: …`.
4. Starý `AppPage` se zavře, nový `AppPage` se připojí přes WebSocket (`src/browserApp.js:136`–`148`) a vytvoří `BrowserSession` s `attach()`.
5. `AppPage` (`src/browserApp.js:128`–`174`): napodobuje `WebContents` jen tolik, kolik `BrowserSession` potřebuje. Události `Runtime.consoleAPICalled` a `Runtime.exceptionThrown` a `Log.entryAdded` se převedou na `console-message`. Dialogy (`Page.javascriptDialogOpening`) se automaticky potvrdí a zapíší jako `dialog <typ>: <zpráva> (closed automatically)` (`src/browserApp.js:156` «else if (m === 'Page.javascriptDialogOpening') {»). Zavření okna odmítne všechny čekající požadavky `the app window was closed`.
6. Po připojení: `Emulation.setFocusEmulationEnabled`, `Runtime.enable`, `Log.enable` (`src/browserMain.js:232` «await s.send('Emulation.setFocusEmulationEnabled»).

### 10.4 Výstup `open app`

`openApp` (`src/browserMain.js:242`–`269`):

- Klíč: `kind + ':' + (exe → file, jinak cwd)`, lowercase. `again` = stejný klíč a proces běží.
- Nová instance, pokud není `again`, nebo (není Tauri dev WebView2 a není `url`) (`src/browserMain.js:249` «if (!again || !(spec.kind === 'dev' && spec.engi»). Před novou instancí se stará zavře.
- Port: `run.port()`. Chyby se vrací textem: `… is still compiling after N s … call the same browser open again` nebo `browser open failed: <appka>: <důvod>.` (plus výstup).
- `attachApp(body.url)`; zápis do logu `napojeno na appku`.
- Text o živém režimu (`src/browserMain.js:262`–`264`): `.exe` → „This is the built .exe: after a change rebuild it and open it again…“; Tauri dev → „Development mode: changes in the HTML/CSS/JS show up by themselves within a second and Rust changes recompile and restart the window. …“; Electron ze zdrojáků → „Started from the source: after a change call the same browser open again (it restarts the app).“
- Hlavička (`src/browserMain.js:267` «const r = await s.openApp({ dir: body.dir, name:»): `Opened the desktop app <jméno> (<engine>, …)`, s popisem úložiště: Electron má vlastní dočasná data (`own temporary user data`), WebView2 má dočasný localStorage a cookies, soubory psané Rustem zůstávají skutečné.
- Další okna: `other windows: "<titulek>" <URL> | …` (nejvýše 6), `(switch: browser open app=… url="part of title or address")`.
- `touchApp()` (po `open app` a před každou akcí nad appkou) nastaví zavření po 10 minutách nečinnosti (`APP_IDLE_MS = 10 * 60e3`, `src/browserMain.js:216` «const APP_IDLE_MS = 10 * 60e3»).
- Chyby: `browser open failed: <chyba resolveApp>`; `<jméno> is still compiling after N s (the first development build takes a few minutes, later ones seconds). It keeps going: call the same browser open again.\noutput:\n<konec výstupu>` (appka běží dál, `desk` zůstává bez relace); ostatní `browser open failed: <jméno>: <důvod>.` + výstup a appka se zavře.
- `BrowserSession.openApp` (`src/browserCdp.js:395` «async openApp({ dir, name, head })»): nastaví `app = true`, složku `.czek/web/app-<jméno>`, čeká až 15 s na `document.readyState === "complete"` s neprázdným `body`, `settle(4000, 500)`, ponechá posledních 200 požadavků a vrátí `overview` (sekce 6.10) s touto hlavičkou.
- Relace okna nedostává funkci `cookies`: `browser storage` v appce hlásí `cookies (0)` a detekce ochran cookies nevidí. `fetchText` je obyčejný `fetch` (15 s).

### 10.5 Relace okna po restartu (`appSession`, `src/browserMain.js:272`–`281`)

Je-li okno zničené (restart po změně kódu), čeká na nový port (`port({not: <starý id>, ms: 120000})`), znovu připojí, nastaví `setDir`, `settle(4000, 500)` a vrátí poznámku `The app restarted after your change; this is the new window, old refs are gone.`. Při chybě `the window of <jméno> is gone (<důvod>). Fix the cause and open it again.`.

### 10.6 Vstup do okna (rozdíly od webu)

- Klik, tažení a psaní v okně appky jsou stejné CDP vstupy jako na webu, ale před nimi se kontroluje zóna pod myší (sekce 6.8, krok 6). Zóna `electron`: `-webkit-app-region: drag`, zóna `tauri`: `data-tauri-drag-region` s `window.__TAURI_INTERNALS__`. Obě vracejí `NOT done` bez kliku.
- Tažení HTML5 v Tauri na Windows: poznámka `WARNING: this does NOT work for the user.` se připojí, pokud konfigurace Tauri neobsahuje `dragDropEnabled: false` (složka konfigurace: u vývojového běhu `spec.tauri`; u `.exe` s enginem `webview2` se zkouší složka relace, složka `.exe` a o 3 úrovně výš od ní; nenajde-li se, poznámka není). Text za hlavním textem o tažení: `WARNING: this does NOT work for the user. Tauri on Windows replaces the WebView2 drop handler, so HTML5 drag and drop never fires with a real mouse unless the window in tauri.conf.json has "dragDropEnabled": false. Set that, or (better for reordering) use pointer events.` (`htmlDragAllowed`, `src/browserApp.js:68` «function htmlDragAllowed(td) { try { return /["'», regulární výraz `/["']?(?:dragDropEnabled|drag-drop-enabled)["']?\s*[:=]\s*false/`). Poznámka se připojí jen při `drag`, kdy se zachytí HTML5 `dragData` (`src/browserCdp.js:495` «if (what === 'drag') notes.push(this.dragData ?»).

### 10.7 Zavření

`closeApp()` (`src/browserMain.js:218` «function closeApp() { clearTimeout(appTimer); ap»): zruší časovač, zavře stránku (`wc.close()`) a zabije proces (`kill`). Volá se při `open` s `url`, při `close`, při `app_release` (jen `.exe`), při vypršení nečinnosti a při `will-quit` (`src/browserMain.js:219` «app.on('will-quit', closeApp);»).

---

### 10.8 Uvolnění `.exe` před sestavením

Před každým příkazem `bash` odpovídajícím `/\b(?:build|cargo|cp|copy|mv|move|Copy-Item|electron-builder|dist)\b/` volá guard `releaseApp` (`src/guard/index.mjs:854` «if (releaseBrowserApp && /\b(?:build|cargo|cp»). `releaseApp` (`src/guard/browser.mjs:198` «async releaseApp(sid)») pošle `app_release` (limit 5 s) jen když argument `app` této relace končí `.exe`; hlavní proces appku zavře, je-li druhu `exe`. Projektová složka (vývojový běh) se nezavírá. Po úpravách souborů, `look` a `browser` guard navíc přidává desktopová upozornění a výzvu k vyzkoušení okna (`desktop.mjs`, popsáno v `08-guard-nastroje.md`).

## 11. Panel Prohlížeč v okně OpenCode

- Stav panelu: `panel = { open, rect }` v hlavním procesu (`src/browserMain.js:45` «let panel = { open: false, rect: null };»). Renderer (`src/ocPreload.js:1631`–`1633`) posílá `br:rect` s obdélníkem nebo `open: false`. Při zavření panelu s fokusem na stránce se fokus vrátí oknu OpenCode (`src/browserMain.js:174` «if (wasOpen && !panel.open && view && !view.webC»).
- Zprávy hlavní proces → renderer: `br:show` (zobrazit panel), `br:state` (titulek, URL, `loading`, `handoff`, `framer` info), `br:external` (přihlášení v systémovém prohlížeči), `br:framer-login` (`src/browserMain.js:73` «const pushState = () => sendOc('br:state', state», `163`, `105`, `111`).
- Zprávy renderer → hlavní proces: `br:nav` (`back`, `reload`, `url`), `br:done`, `br:paste` (vloží odkaz `https://…` ze schránky, `src/browserMain.js:181` «const u = String((o.readClipboard || (() => clip»), `br:state` (invoke).
- Stav (`state()`, `src/browserMain.js:72` «const state = () => ({ framer: view && !view.web»): URL a titulek aktivního pohledu, `loading`, `handoff` (důvod), `framer` (jen na šabloně Framer).
- Při `ZDARMA_HIDDEN` se panel neotevírá, pokud není `CZEK_BROWSER_PANEL=1` (`src/browserMain.js:162` «if (!w || w.isDestroyed() || process.env.ZDARMA_»). Okno OpenCode je v té době `null` nebo skryté.

Otevření panelu z kódu mimo agenta: `webaiLogin` a Framer (`src/main.js:3096`–`3099`, `src/main.js:542` «const s = await browserControl().ensure(); brows»).

Renderer (`initBrowserDock`, `src/ocPreload.js:1641` «function initBrowserDock()»): ve webovém mostu (`window.__CZEK_WEB__`) se panel netvoří. Panel je vpravo, šířka výchozí 48 % okna, v mezích 360 px až `innerWidth − 360`, mění se tažením okraje a ukládá do `localStorage` `czek-br-w`; během tažení posílá `open: false` (nativní pohled zmizí). Obsahuje tlačítka zpět, obnovit, zavřít, adresní řádek (bez schématu doplní `https://`, `src/ocPreload.js:1819` «if (!/^https?:\/\//i.test(u)) u = 'https://' + u;»), proužek předání s tlačítkem Hotovo a proužek Framer. Panel a plátno FigCraft se navzájem zavírají. `br:show` panel otevře, `br:state` překreslí stav.

### 11.1 Životní cyklus

| událost | efekt | kotva |
|---|---|---|
| start aplikace (okno OpenCode) | `browserControl()` se vytvoří hned, pokud není `settings.browser === false` | `src/main.js:2068` «settings.browser !== false) { try { browserControl()» |
| první `ensure()` | vytvoří skryté okno, pohled, `BrowserSession`, UA | `src/browserMain.js:117` «if (ready) return ready;» |
| 30 min bez akce, panel zavřený, žádný handoff | `destroy()` (cookies zůstávají) | `src/browserMain.js:198` «if (!panel.open && !handoff)» |
| zavření posledního jiného okna | `destroy()` skrytého okna | `src/browserMain.js:157` «if (!BrowserWindow.getAllWindows()» |
| pád stránky | `destroy()` | `src/browserMain.js:128` «render-process-gone» |
| `reset` | `destroy()` a vymazání dat | `src/browserMain.js:311` «ses().clearStorageData()» |
| konec aplikace | `closeApp()` | `src/browserMain.js:219` «app.on('will-quit', closeApp)» |

`destroy()` (`src/browserMain.js:146`–`152`): zavře pohled a odpojí debugger, zničí skryté okno, vynuluje stav, zruší handoff (`closed`) a pošle `br:state`.

---

## 12. Snímání stavu na obrazovce: shrnutí rozdílů

| nástroj | co se snímá | čím | výstup modelu | výstup na disk |
|---|---|---|---|---|
| `browser shot` | viewport, celá stránka (`full`), prvek (`ref`) | CDP `Page.captureScreenshot`, PNG | text + `files:` + popis (`question`) | `<dir>/shots/*.png` |
| `browser design` | měření vzhledu | `DESIGN_JS` v hlavním světě | shrnutí (sekce 6.12) | `design-<šířka>-<stamp>.json/.png` |
| `browser cache` | celá stránka, HTML, MHTML, skripty | CDP + `DOM` | seznam souborů | `<stamp>-<cesta>/` |
| `look` | okno desktopové appky | PowerShell `PrintWindow`, případně `CopyFromScreen` | hlavička + popis (`question`) | `<dir>/.czek/screenshots/look-*.png` |
| obrázek od uživatele | obrázek v chatu | data URL | `[Image from the user …]` | `<dir>/.czek/obrazky/obrazek-<hash>.<ext>` + `.txt` |

Model bez vidění dostává vždy text. Vidí-li model obrázky sám (OpenCode `read` na PNG), může PNG otevřít přímo; text o tom nástroje připojují (`src/guard/browser.mjs:88` «} else if (!q) text += '\n(add question="…" to g», `src/guard/look.mjs:80` «return `${head}\nThe vision model failed (${e.me»).

---

## 13. Pomocný Chrome bez závislostí (`src/guard/cdp.mjs`)

Tento modul není součástí nástroje `browser`. Importují ho `src/guard/webcheck.mjs`, `src/guard/photos.mjs` a testy (`test/bench-real`, `test/guard-game.mjs`, `test/guard-webcheck.mjs`). Výchozí limity: CDP volání 15 s, `goto` 12 s, `eval` 8 s, snímek 20 s (celá stránka nejvýše 9000 px). Chyby startu: `no browser`, `browser did not start`, `browser connection failed`. Popis chování pro úplnost:

- `findBrowser(env)` (`src/guard/cdp.mjs:11`–`16`): pořadí `CZEK_BROWSER` (proměnná prostředí), Chrome a Edge v `PROGRAMFILES`, `PROGRAMFILES(X86)`, `LOCALAPPDATA`, pak Linux a macOS cesty.
- `openBrowser` (`src/guard/cdp.mjs:18`–`41`): spustí `--headless=new --remote-debugging-port=0 --user-data-dir=<tmp czek-web-*>` a dále `--no-first-run`, `--no-default-browser-check`, `--disable-extensions`, `--disable-background-networking`, `--disable-sync`, `--mute-audio`, `--hide-scrollbars`, `--enable-unsafe-swiftshader`, `--window-size` výchozí 1280×800. Čeká na `DevToolsActivePort` (kontrola každých 60 ms, limit 15 s). Úklid: na Windows `taskkill /T /F`, mazání profilu 15× po 200 ms.
- `newPage` (`src/guard/cdp.mjs:61` «async function newPage({ w = width, h = height,»): pohled přes `Target.createTarget` a `attachToTarget` (`flatten: true`); `readOnlyOrigin` zapne `Fetch` a blokuje všechny požadavky mimo daný původ a všechny nebezpečné metody (`BlockedByClient`). Snímek `Page.captureScreenshot` ve formátu `jpeg`, kvalita 70 (`src/guard/cdp.mjs:100` «async shot(o = {}) { const r = await s('Page.cap»). Klávesa s držením 30 ms (`src/guard/cdp.mjs:94` «async key(key, { hold = 30, code, text } = {}) {»).
- `close()`: pošle `Browser.close` (`src/guard/cdp.mjs:31` «method: 'Browser.close'») a čeká do 3 s na konec procesu; teprve pak ho zabije (jen hlavní proces, ostatní skončí s ním) a nejvýš 15× po 200 ms maže profil. `taskkill /T` se nepoužívá: zabil nejdřív síťovou službu, Chrome ji spustil znovu a ta zůstala viset napůl spuštěná.
- `shades(jpeg)` (`src/guard/cdp.mjs:112`–`115`): spočítá odstíny ve vzorku 96×60 (5 bitů na kanál). Slouží k poznání černé obrazovky.

---

## 14. `agent-browser` (`src/agentBrowser.js`)

Samostatný nástroj agenta (CLI z npm), ne součást `browser`. Instalace: `npm --prefix <data>/tools/agent-browser install agent-browser@0.45.0` (`src/agentBrowser.js:11` «const VERSION = '0.45.0';», `src/agentBrowser.js:67` «const p = spawn(node, [npmCli, 'install',»), bez `-g`, limit 240 s (`src/agentBrowser.js:60` «function install(dataDir, { node, npmCli, log =»). Hotovo, pokud existuje binárka a verze v `package.json` sedí (`src/agentBrowser.js:26` «const ready = (dataDir) => { const b = binPath(d»).

Podporované platformy (`src/agentBrowser.js:12` «const PLATFORM_PKG = { 'win32-x64': 'cli-win32-x»): `win32-x64`, `linux-x64`, `darwin-arm64`, `darwin-x64`.

`applyEnv` (`src/agentBrowser.js:44`–`57`) přidá do `PATH` složku s binárkou, nastaví `AGENT_BROWSER_EXECUTABLE_PATH` na nalezený Chrome nebo Edge (jen pokud není nastaveno) a `AGENT_BROWSER_SKILLS_DIR` na `<data>/tools/agent-browser/node_modules/agent-browser/skill-data`.

`ensureAgentBrowser` (`src/main.js:2553`–`2560`): přeskočí se, je-li `settings.agentBrowser === false`, `ZDARMA_SKIP_NET`, nebo `ZDARMA_USER_DATA` bez `CZEK_AGENT_BROWSER`. Volá se po `toolsReady` (`src/main.js:4400` «toolsReady.then(() => ensureAgentBrowser()).catc»). `applyEnv` se volá při startu (`src/main.js:4002` «if (settings.agentBrowser !== false) try { requi»).

---

## 15. Chybové větve (přehled)

| situace | odpověď nástroje | kotva |
|---|---|---|
| nedostupný prohlížeč (`CZEK_BROWSER_URL` chybí) | `The czek-ai browser is not available (this OpenCode is not running inside czek-ai). Use webfetch or agent-browser instead.` | `src/guard/browser.mjs:69` «if (!url) return 'The czek-ai browser is not ava» |
| 501 z proxy | výjimka `prohlížeč není k dispozici` → `browser <akce> failed: …` | `src/race.js:1373` «if (!o.browser) return json(res, 501, { error: '» |
| odmítnuté spojení po retry | `… czek-ai's browser is not running right now (connection refused) …` | `src/guard/browser.mjs:91` «text = e.refused ?» |
| `browser <akce> failed: <chyba>` | text chyby z `callBrowser` nebo akce | `src/guard/browser.mjs:91` «text = e.refused ?» |
| `No page is open. Start with browser open url="https://…".` | akce bez stránky | `src/browserMain.js:318` «if (!['open'].includes(action) && /^about:blank/» |
| `The page is PAUSED in the debugger. …` | akce `act` při breakpointu | `src/browserCdp.js:462` «if (this.paused) return { failed: true, text: 'The page is PAU» |
| `… is stale or unknown …` | ref zastaralý | `src/browserCdp.js:471` «if (!loc \|\| loc.err) return { failed: true, text:» |
| `NOT done: this spot is inside -webkit-app-region: drag …` | klik v drag zóně okna | `src/browserCdp.js:487` «if (zone === 'electron') return { failed: true, text:» |
| `evaluation timed out after 5 s (infinite loop?) and was terminated` | `eval` | `src/browserCdp.js:692` «if (/timed out\|Execution was terminated\|Internal» |
| `page is paused in the debugger (resume first)` | `shot`, `design` při pauze | `src/browserCdp.js:611` «if (this.paused) throw new Error('page is paused» |
| `Handoff is not possible: no visible czek-ai window (hidden/test mode).` | `handoff` bez panelu | `src/browserMain.js:204` «if (!showPanel()) return { failed: true, text: 'Handoff is not» |
| `The user did not finish within 15 minutes.` | vypršení handoffu | `src/browserMain.js:208` «if (outcome === 'timeout') return { failed: true, text: 'The u» |
| `Blocked by czek-guard: …` | brzda | `src/guard/browser.mjs:21` «if (x.stopped \|\| x.n >= this.l.stop) { x.stopped», `:24` |
| `No app to look at: …` | `look` bez cíle | `src/guard/look.mjs:62` «if (!target) return 'No app to look at: pass tar» |
| `No visible window found for "<cíl>" …` | `look` nenašel okno | `src/guard/look.mjs:69` «return `No visible window found for "${target}"$» |
| `capture timed out` | `look` překročil 30 s | `src/guard/look.mjs:21` «const t = setTimeout(() => { try { ps.kill(); }» |
| `The vision model failed (…)` | `look` popis selhal | `src/guard/look.mjs:80` «return `${head}\nThe vision model failed (${e.me» |
| `(vision model failed: …)` | `shot question` selhal | `src/guard/browser.mjs:87` «catch (e) { text +=» |

---

## Regulární výrazy (doslova)

| místo | výraz |
|---|---|
| `src/guard/browser.mjs:31` «x.hist.push({ key, res: h(String(text).replace(/» | `/\d+ ?ms\b/g` (odstranění časů před hashem výsledku) |
| `src/guard/browser.mjs:33` «const m = /BLOCKED: ([\w-]+)/.exec(text);» | `/BLOCKED: ([\w-]+)/` |
| `src/guard/browser.mjs:34` «const host = (/^Opened (\S+)/.exec(text) \|\| [])[» | `/^Opened (\S+)/` |
| `src/guard/browser.mjs:61` «const REFUSED = /ECONNREFUSED\|ConnectionRefused\|» | `/ECONNREFUSED\|ConnectionRefused\|Unable to connect/i` (`REFUSED`) |
| `src/guard/browser.mjs:55` «if (typeof a === 'string') { const t = a.trim();» | `/^[[{]/` |
| `src/guard/browser.mjs:56` «a = (Array.isArray(a) ? a : a && typeof a === 'o» | `/\s+/` (rozdělení textu na tokeny) |
| `src/guard/browser.mjs:153` «if ((res.failed \|\| /^browser \S+ failed:» | `/^browser \S+ failed:\|^Blocked by czek-guard\|\nBLOCKED: \|not available \(this OpenCode/` |
| `src/guard/browser.mjs:92` «if (/timed out\|aborted/i.test(e.message)) text +» | `/timed out\|aborted/i` |
| `src/guard/browser.mjs:143` «const one = (x, out) => run('browser', x.action» | `/^(open\|design)$/` |
| `src/browserCdp.js:155` «if (names.has('__cf_bm') \|\| names.has('cf_cleara» | `/cloudflare/i` a `/challenges\.cloudflare\.com\|cdn-cgi\/challenge/` |
| `src/browserCdp.js:156` «if (names.has('datadome') \|\| has(/captcha-delive» | `/captcha-delivery\.com\|datadome/` |
| `src/browserCdp.js:157` «if ([...names].some((n) => /^_px/.test(n)) \|\| ha» | `/^_px/` a `/perimeterx\|px-cdn\|px-cloud\|human-security/` |
| `src/browserCdp.js:159` «if (Object.keys(hd).some((k) => k.startsWith('x-» | `/\/ips\.js\|kpsdk/` |
| `src/browserCdp.js:160` «if (has(/imperva\|incapsula\|_Incapsula_Resource/)» | `/imperva\|incapsula\|_Incapsula_Resource/` a `/^(visid_incap\|incap_ses)/` |
| `src/browserCdp.js:163` «if (p.challenge \|\| /just a moment\|attention requ» | `/just a moment\|attention required\|checking your browser\|verify you are human\|ověř(te\|ujeme), že jste člověk\|one more step/i` |
| `src/browserCdp.js:164` «else if (/access denied\|request blocked\|you have» | `/access denied\|request blocked\|you have been blocked\|pardon our interruption\|unusual traffic/i` |
| `src/browserCdp.js:476` «const t0 = String(to \|\| '').replace(/^@/, ''); c» | `/^\s*(-?\d+)\s*[,; ]\s*(-?\d+)\s*$/` |
| `src/browserCdp.js:633` «const L = level ? this.consoleLog.filter((c) =>» | `/error\|exception/i` |
| `src/browserCdp.js:647` «const STD = /^(accept(-.*)?\|content-type\|content» | `/^(accept(-.*)?\|content-type\|content-length\|user-agent\|referer\|origin\|host\|connection\|cache-control\|pragma\|priority\|dnt\|upgrade-insecure-requests\|sec-.*\|if-.*\|range)$/i` |
| `src/browserCdp.js:649` «if (custom.length) lines.push('custom request he» | `/^(authorization\|cookie\|proxy-authorization)$\|token\|secret\|password/i` |
| `src/browserCdp.js:663` «let L = this.net.filter((r) => !/^data:/.test(r.» | `/^data:/` |
| `src/browserCdp.js:664` «if (type) { const t = String(type).toLowerCase()» | `/xhr\|fetch\|websocket\|eventsource/` |
| `src/browserCdp.js:668` «const shown = L.length > 40 ? [...L.filter((r) =» | `/XHR\|Fetch\|WebSocket\|Document/` |
| `src/browserCdp.js:850` «let re; try { re = new RegExp(regex === false ?» | `/[.*+?^${}()\|[\]\\]/g` (escapování) |
| `src/browserCdp.js:371` «if (/^[\w.-]+\.[a-z]{2,}(\/\|$)/i.test(String(url» | `/^[\w.-]+\.[a-z]{2,}(\/\|$)/i` |
| `src/browserCdp.js:368` «if (!/^(https?:\/\/\|about:blank$)/i.test(String(» | `/^(https?:\/\/\|about:blank$)/i` |
| `src/browserApp.js:37` «if (process.platform === 'win32') t = t.replace(» | `/^\/([a-z])\//i` |
| `src/browserApp.js:36` «let t = String(target \|\| '').trim().replace(/^["» | `/^["']\|["']$/g` |
| `src/browserApp.js:49` «let subs = []; try { subs = fs.readdirSync(root,» | `/^(node_modules\|target\|dist\|\..*)$/` |
| `src/browserApp.js:68` «function htmlDragAllowed(td) { try { return /["'» | `/["']?(?:dragDropEnabled\|drag-drop-enabled)["']?\s*[:=]\s*false/` |
| `src/browserApp.js:99` «tail(n = 25) { try { return fs.readFileSync(this» | `/\x1b\[[0-9;?]*[A-Za-z]/g` |
| `src/browserApp.js:108` «if (this.spec.kind === 'dev' && this.spec.engine» | `/error: could not compile\|error(?:\[E\d+\])?: .*\n[\s\S]*aborting due to\|\bError\b.*(?:beforeDevCommand\|failed to)/` |
| `src/browserApp.js:124` «return l.filter((x) => /^(page\|webview)$/.test(x» | `/^(page\|webview)$/` a `/^devtools:/` |
| `src/browserMain.js:18` «const isGoogleLogin = (url) => /^https:\/\/accou» | `/^https:\/\/accounts\.google\.com\/(o\/oauth2\|v3\/signin\|signin\|AccountChooser\|InteractiveLogin)/i` |
| `src/browserMain.js:103` «if (/^https:\/\/([\w-]+\.)?framer\.com\//i.test(» | `/^https:\/\/([\w-]+\.)?framer\.com\//i` |
| `src/browserMain.js:124` «wc.on('will-navigate', (e, url) => { if (!/^(htt» | `/^(https?:\|about:blank\|data:)/i` |
| `src/browserMain.js:125` «wc.on('will-redirect', (e, url, _inPlace, isMain» | `/^https?:/i` |
| `src/browserMain.js:182` «if (!/^https:\/\/\S+$/i.test(u)) return false;» | `/^https:\/\/\S+$/i` |
| `src/browserMain.js:192` «else if (cmd?.type === 'url' && /^https?:\/\//i.» | `/^https?:\/\//i` |
| `src/vision.js:13` «const IMAGE_UNSUPPORTED = /^ERROR: Cannot read "» | `/^ERROR: Cannot read "([^"\r\n\u2028\u2029]+)" \(this model does not support image input\)\. Inform the user\.$/` |
| `src/vision.js:32` «const x = /Working directory:\s*(.+)/.exec(s);» | `/Working directory:\s*(.+)/` |
| `src/vision.js:40` «const m = /^data:image\/([a-z0-9.+-]+);base64,(.» | `/^data:image\/([a-z0-9.+-]+);base64,(.+)$/is` |
| `src/main.js:428` «const ids = (j.data \|\| []).filter((m) => (m.inpu» | `/^zdarma-\|^auto\//` |
| `src/main.js:419` «const VISION_PREF = [/^gemini-3(-\d)?-flash(?!-l» | `VISION_PREF`: viz sekce 9.4 |

| `src/guard/desktop.mjs:126` «const ACTION_Q = /^\s*(?:(?:please\|now\|then\|firs» | `ACTION_Q` (sekce 9.2) |
| `src/guard/index.mjs:854` «if (releaseBrowserApp && /\b(?:build\|cargo\|cp\|co» | `/\b(?:build\|cargo\|cp\|copy\|mv\|move\|Copy-Item\|electron-builder\|dist)\b/` |
| `src/browserMain.js:68` «if (!/^https:\/\/(www\.)?framer\.com\/marketplac» | `/^https:\/\/(www\.)?framer\.com\/marketplace\/templates\/[^/?#]+/i` |

Pozn.: regulární výrazy v `src/browserDesign.js` (`DESIGN_JS`) a v `FR_JS` (`src/browserMain.js:65` «const FR_JS =») nejsou v této tabulce; jsou uvedeny v kódu.

---

## Konstanty

| jméno | hodnota | jednotka | význam | kotva |
|---|---|---|---|---|
| `LIMITS.same` | 3 | volání | po kolika stejných voláních po sobě se blokuje (2 předchozí shodné) | `src/guard/browser.mjs:10` «const LIMITS = { same: 3, note: 30» |
| `LIMITS.note` | 30 | volání | poznámka „summarise“ | `src/guard/browser.mjs:10` «const LIMITS = { same: 3, note: 30, stop: 50, bl» |
| `LIMITS.stop` | 50 | volání | zastavení prohlížení do další zprávy uživatele | `src/guard/browser.mjs:10` «const LIMITS = { same: 3, note: 30, stop: 50, bl» |
| `LIMITS.blockedSame` | 2 | blokace | poznámka o blokovaném hostiteli | `src/guard/browser.mjs:37` «if (c >= this.l.blockedSame)» |
| historie brzdy | 10 | volání | délka `hist` | `src/guard/browser.mjs:31` «if (x.hist.length > 10)» |
| relace brzdy | 200 | relací | paměť stavu brzdy | `src/guard/browser.mjs:16` «if (this.s.size > 200)» |
| `chain` maximum | 8 | akcí | další akce v `then` (celkem +1) | `src/guard/browser.mjs:57` «return a.slice(0, 8);» |
| `retryMs` | 1500 | ms | pauza před opakováním při odmítnutém spojení | `src/guard/browser.mjs:78` «o.retryMs ?? 1500» |
| timeout `handoff` | 960000 | ms | HTTP limit | `src/guard/browser.mjs:143` «x.action === 'handoff' ? 16 * 60e3» |
| timeout `cache` | 240000 | ms | HTTP limit | `src/guard/browser.mjs:143` «x.action === 'cache' ? 240e3» |
| timeout `open app` | 330000 | ms | HTTP limit | `src/guard/browser.mjs:143` «x.action === 'open' && x.app ? 330e3» |
| timeout `open`, `design` | 90000 | ms | HTTP limit | `src/guard/browser.mjs:143` «/^(open\|design)$/.test(x.action) ? 90e3» |
| timeout ostatní `browser` | 150000 | ms | HTTP limit | `src/guard/browser.mjs:143` «const one = (x, out) => run('browser'» |
| timeout `browser_js scripts` | 180000 | ms | HTTP limit | `src/guard/browser.mjs:189` «a === 'scripts' ? 180e3» |
| timeout ostatní `browser_js` | 60000 | ms | HTTP limit | `src/guard/browser.mjs:189` «: 60e3);» |
| `PAGE` | 60 | prvků | položek snapshotu na stránku | `src/browserCdp.js:13` «const PAGE = 60;» |
| skenovaných elementů | 8000 | elementů | strop `SNAP_JS` | `src/browserCdp.js:34` «i < all.length && i < 8000» |
| výchozí CDP timeout | 20000 | ms | `send` | `src/browserCdp.js:231` «send(method, params = {}, ms = 20000)» |
| načtení stránky | 45000 | ms | `open` | `src/browserCdp.js:382` «wait(45000)» |
| `settle` výchozí | 3000 / 400 | ms | maximum / tichých | `src/browserCdp.js:304` «settle(maxMs = 3000, quietMs = 400)» |
| `settle` po `open idle` | 12000 / 600 | ms | | `src/browserCdp.js:385` «if (how === 'idle') await this.settle(12000, 600)» |
| `settle` po `open` jinak a `openApp` | 4000 / 400 (4000 / 500) | ms | | `src/browserCdp.js:388` «else await this.settle(4000, 400);» |
| `poll` | 15000 | ms | čekání `wait=selector|js` | `src/browserCdp.js:386` «how === 'selector' && selector» |
| `poll` krok | 250 | ms | | `src/browserCdp.js:435` «await wait(250);» |
| `poll` výraz v hlavním světě | 2000 | ms | | `src/browserCdp.js:434` «this.main(expr, 2000)» |
| `act` čekání | 15000 | ms | | `src/browserCdp.js:493` «wait(15000).then(() => 'timeout')» |
| `act` settle | 3500 / 400 | ms | | `src/browserCdp.js:496` «this.settle(3500, 400)» |
| `act` pauza před akcí | 60–160 | ms | jitter | `src/browserCdp.js:472` «await wait(jitter(60, 160));» |
| klik držení | 40–110 | ms | jitter | `src/browserCdp.js:540` «await wait(jitter(40, 110));» |
| mouseTo kroky | 4 | kroky | | `src/browserCdp.js:527` «const steps = 4;» |
| mouseTo jitter | ±3 px, pauza 8–25 ms | px / ms | | `src/browserCdp.js:530` «jitter(-3, 3) : 0» |
| pohyb závod | 20 | ms | | `src/browserCdp.js:524` «move(x, y, extra = {}) {» |
| psaní: maximum pro znaky po jednom | 40 | znaků | | `src/browserCdp.js:590` «if (s.length <= 40)» |
| psaní pauza | 25–80 | ms | | `src/browserCdp.js:590` «wait(jitter(25, 80))» |
| klávesa držení | 20–60 | ms | | `src/browserCdp.js:575` «await wait(jitter(20, 60));» |
| tažení kroky | 14 | kroky | | `src/browserCdp.js:559` «for (let i = 1; i <= 14; i++)» |
| tažení pauza před / po | 120 / 150 | ms | | `src/browserCdp.js:558` «await wait(120);» |
| rolování krok | 700 | px | | `src/browserCdp.js:598` «const dy = /up/i.test(text) ? -700 : 700;» |
| rolování pokusy | 12 | pokusů | | `src/browserCdp.js:603` «i < 12 && !moved» |
| snímek pokusy | 2500 / 4000 / 8000 | ms | | `src/browserCdp.js:624` «[2500, 4000, 8000][i]» |
| snímek celé stránky maximum | 12000 | px | | `src/browserCdp.js:619` «Math.min(12000, Math.ceil» |
| pauza breakpointu: automatické pokračování | 90000 | ms | | `src/browserCdp.js:269` «}, 90000);» |
| krok `step` bez pauzy | 3000 | ms | | `src/browserCdp.js:956` «wait(3000).then(() => 't')» |
| `resume` settle | 2500 / 400 | ms | | `src/browserCdp.js:964` «await this.settle(2500, 400);» |
| `evaluate` limit | 5000 | ms | | `src/browserCdp.js:689` «, 5000);» |
| `evaluate` výsledek | 4000 | znaků | | `src/browserCdp.js:700` «clip(v ?? 'undefined', 4000)» |
| `evaluate` konzole | 30 zpráv / 3000 znaků | | | `src/browserCdp.js:699` «const said = this.consoleLog» |
| síť: paměť | 3000 (odstraní 500) | záznamů | | `src/browserCdp.js:244` «if (this.net.length > 3000)» |
| síť: buffer | 60e6 / 12e6 | B | `Network.enable` | `src/browserCdp.js:224` «maxTotalBufferSize: 60e6» |
| síť: rámce WebSocket | 30 po 300 znacích | | | `src/browserCdp.js:259` «r.frames.length < 30» |
| síť: post data | 3000 | znaků | | `src/browserCdp.js:240` «clip(p.request.postData, 3000)» |
| síť: tělo požadavku | 1500 | znaků | | `src/browserCdp.js:646` «clip(r.post, 1500)» |
| síť: tělo odpovědi v textu | 1200 | znaků | | `src/browserCdp.js:658` «clip(txt, 1200)» |
| síť: výpis při > 40 | 30 + 10 | záznamů | | `src/browserCdp.js:668` «const shown = L.length > 40» |
| konzole: paměť | 500 (odstraní 100) | zpráv | | `src/browserCdp.js:221` «if (this.consoleLog.length > 500)» |
| konzole: výpis | 50 | zpráv | | `src/browserCdp.js:634` «last 50:» |
| tvar JSON: hloubka | 3 | úrovní | | `src/browserCdp.js:175` «if (d > 3) return» |
| tvar JSON: klíče | 14 | klíčů | | `src/browserCdp.js:177` «ks.slice(0, 14)» |
| cache: skripty | 400 | souborů | | `src/browserCdp.js:787` «if (count >= 400) break;» |
| source maps | 3000 souborů, 40e6 B | | | `src/browserCdp.js:802` «bytes > 40e6» |
| jsSource | 200 | řádků | | `src/browserCdp.js:840` «Math.min(200, Number(count) \|\| 80)» |
| jsSearch na skript | 200 | shod | | `src/browserCdp.js:855` «k < 200» |
| jsSearch výpis | 30 | shod | | `src/browserCdp.js:857` «hits.length < 30» |
| jsListeners | 25 | posluchačů | | `src/browserCdp.js:885` «if (shown >= 25) break;» |
| pauza výpis: zásobník | 8 rámců | | | `src/browserCdp.js:935` «p.callFrames.slice(0, 8)» |
| pauza výpis: proměnné | 3 rozsahy, 25 proměnných, 140 znaků | | | `src/browserCdp.js:943` «v.name !== 'this').slice(0, 25)» |
| ochrana: HTML | 400000 | znaků | | `src/browserCdp.js:141` «outerHTML.slice(0, 400000)» |
| ochrana: text | 600 | znaků | | `src/browserCdp.js:143` «.slice(0, 600)» |
| isMinified | 3000 znaků a 250 znaků na řádek | | | `src/browserCdp.js:186` «src.length > 3000 && src.length / lines.length > 250» |
| `fetchText` | 15000 | ms | | `src/browserCdp.js:202` «AbortSignal.timeout(15000)» |
| sekce `design` | 30 | sekcí | | `src/browserDesign.js:35` «.slice(0, 30)» |
| `design` uzly | 6000 | uzlů | | `src/browserDesign.js:12` «var n = 0, MAX = 6000;» |
| `design` textové uzly | 3000 | uzlů | | `src/browserDesign.js:68` «tcount < 3000» |
| `design` položky v sekci | 14 | položek | | `src/browserDesign.js:84` «best.items.length >= 14» |
| `design` šířka | 320–2560 (výchozí 1440, mobil 390) | px | | `src/browserCdp.js:718` «Math.max(320, Math.min(2560, Number(width)» |
| `design` výška | 900 (mobil 844) | px | | `src/browserCdp.js:719` «height: mob ? 844 : 900» |
| `design` pauza před měřením | 900 | ms | | `src/browserCdp.js:724` «await wait(900);» |
| okno hostitele | 1280×800 | px | | `src/browserMain.js:119` «host = new BrowserWindow({ show: false» |
| mobilní emulace | 390×844, DPR 3 | px | | `src/browserCdp.js:378` «this.emu = mobile ? { width: 390, height: 844» |
| handoff | 15 | min | `HANDOFF_MS` | `src/browserMain.js:14` «const HANDOFF_MS = 15 * 60 * 1000;» |
| nečinnost prohlížeče | 30 | min | `IDLE_MS` | `src/browserMain.js:13` «const IDLE_MS = 30 * 60 * 1000;» |
| nečinnost desktopové appky | 10 | min | `APP_IDLE_MS` | `src/browserMain.js:216` «const APP_IDLE_MS = 10 * 60e3» |
| důvod handoffu | 300 | znaků | | `src/browserMain.js:202` «.slice(0, 300)» |
| automatické zobrazení panelu | 60 | s | | `src/browserMain.js:285` «Date.now() - lastShowAt > 60000» |
| throttle přihlášení Googlem | 10 | s | | `src/browserMain.js:99` «Date.now() - externalAt > 10000» |
| přesměrování Framer kontrola | 2500 | ms | | `src/browserMain.js:127` «setTimeout(() => frScan(wc), 2500)» |
| čekání na port okna (výchozí) | 25 | s | | `src/browserApp.js:102` «? 300000 : 25000» |
| čekání na port (Tauri dev) | 300 | s | | `src/browserApp.js:102` «? 300000 : 25000» |
| čekání na port po restartu | 120 | s | | `src/browserMain.js:275` «ms: 120000» |
| kontrola portu | 150 | ms | | `src/browserApp.js:104` «await wait(150))» |
| seznam oken: pokusy | 40 po 250 ms | | | `src/browserMain.js:224` «i < 40 && !pages.length» |
| prázdná okna: pokusy | 20 | | | `src/browserMain.js:224` «i < 20» |
| připojení k oknu | 8 | s | | `src/browserApp.js:138` «the window did not answer», 8000 |
| `/json/list` | 4 | s | | `src/browserApp.js:123` «AbortSignal.timeout(4000)» |
| úklid dočasné složky | 20 po 300 ms | | | `src/browserApp.js:116` «if (++n < 20) setTimeout(rm, 300)» |
| výstup appky (tail) | 25 řádků, 3000 znaků | | | `src/browserApp.js:99` «.slice(-n)» |
| `DevToolsActivePort` hloubka | 2 | úrovně | | `src/browserApp.js:74` «if (depth < 2)» |
| look: capture timeout | 30000 | ms | | `src/guard/look.mjs:17` «export function capture({ target = '', pid = 0, out }» |
| look: popis timeout | 180000 | ms | | `src/guard/look.mjs:34` «prompt, timeoutMs = 180000» |
| look: opakování „not found“ | 4 po 2000 ms | | | `src/guard/look.mjs:67` «i < 4 && shot.error === 'not found'» |
| look.ps1: vzorek prázdnosti | mřížka 24 | | | `src/guard/look.ps1:30` «Math.Max(1, b.Width / 24)» |
| look.ps1: tolerance barvy | 12 | součet RGB | | `src/guard/look.ps1:33` «Math.Abs(c.R - c0.R) + Math.Abs» |
| look.ps1: práh prázdnosti | 0.97 | podíl | | `src/guard/look.ps1:35` «return same > n * 0.97;» |
| look.ps1: minimální plocha okna | 2500 | px² | | `src/guard/look.ps1:61` «if (a > 2500 && pn.Length > 0» |
| look.ps1: seznam procesů | 25 | názvů | | `src/guard/look.ps1:61` «seen.Count < 25» |
| look.ps1: minimální rozměr výřezu | 16 | px | | `src/guard/look.ps1:45` «if (w < 16 \|\| h < 16 \|\|» |
| look.ps1: pauza po obnovení okna | 500 | ms | | `src/guard/look.ps1:67` «ShowWindow(best, 9)» |
| look.ps1: pauza před kopií z obrazovky | 500 | ms | | `src/guard/look.ps1:76` «SetForegroundWindow(best); System» |
| vision: pokusy kandidátů | 5 | modelů | | `src/main.js:443` «if (++tried > 5) break;» |
| vision: seznam modelů v paměti | 10 | min | | `src/main.js:423` «visionList.at < 10 * 60000» |
| vision: chlazení po chybě HTTP | 10 | min | | `src/main.js:455` «visionCool.set(id, Date.now() + 10 * 60000);» |
| vision: chlazení po výjimce | 5 | min | | `src/main.js:456` «visionCool.set(id, Date.now() + 5 * 60000)» |
| vision: timeout dotazu | 30 | s | | `src/main.js:448` «AbortSignal.timeout(30000)» |
| vision: `max_tokens` | 2000 | tokenů | | `src/main.js:447` «max_tokens: 2000» |
| vision: výchozí prompt trasy | „Describe this image precisely.“ | | | `src/race.js:1453` «Describe this image precisely.» |
| obrázky: cache | 500 | položek | | `src/vision.js:91` «if (cache.size > 500)» |
| obrázky: délka hashe | 12 | hex znaků | | `src/vision.js:67` «.digest('hex').slice(0, 12)» |
| agent-browser verze | 0.45.0 | | | `src/agentBrowser.js:11` «const VERSION = '0.45.0';» |
| agent-browser instalace | 240000 | ms | | `src/agentBrowser.js:60` «timeoutMs = 240000» |
| cdp: spuštění | 15000 | ms | `openBrowser` | `src/guard/cdp.mjs:18` «timeoutMs = 15000» |
| cdp: úklid profilu | 15 po 200 ms | | | `src/guard/cdp.mjs:34` «i < 15; i++» |
| cdp: klávesa držení | 30 | ms | | `src/guard/cdp.mjs:94` «async key(key, { hold = 30» |
| cdp: jpeg kvalita | 70 | | | `src/guard/cdp.mjs:100` «format: 'jpeg', quality: 70» |
| cdp: vzorek odstínů | 96×60 | | | `src/guard/cdp.mjs:118` «new OffscreenCanvas(96,60)» |
| `render_check` timeout (guard) | 7500 | ms | | `src/guard/render-check.mjs:18` «AbortSignal.timeout(7500)» |
| `render_check` velikost souboru | 350000 | B | | `src/guard/render-check.mjs:15` «stat.size>350000» |
| `render_check` nálezy v poznámce | 8 po 220 znacích | | | `src/guard/render-check.mjs:22` «issues.slice(0,8)» |
| audit: strop okna | 6000 | ms | | `src/htmlAudit.js:88` «setTimeout(close,6000)» |
| audit: fronta | 3 | rozpracovaných | | `src/htmlAudit.js:109` «if(pending>=3)» |
| `releaseApp` timeout | 5000 | ms | | `src/guard/browser.mjs:198` «'app_release', {}, 5000» |
| panel: minimální šířka | 360 | px | | `src/ocPreload.js:1520` «const fitW = (px)» |

---

## Vypínače (proměnné prostředí a nastavení)

| vypínač | efekt | kotva |
|---|---|---|
| `settings.browser === false` | nevytvoří se `browserControl`, `CZEK_BROWSER_URL` se nenastaví, nástroje `browser`/`browser_js` se neregistrují | `src/main.js:616` «browser: settings.browser === false» |
| `CZEK_BROWSER_URL` nenastaveno | nástroje `browser`/`browser_js` se neregistrují | `src/guard/index.mjs:480` «if (opts.browser !== false && (process.env.CZEK_BROWSER_URL» |
| `opts.browser === false` (plugin) | nástroje se neregistrují | `src/guard/index.mjs:480` «if (opts.browser !== false && (process.env.CZEK_» |
| `settings.browserAutoShow === false` | `open` už panel automaticky neukáže | `src/browserMain.js:285` «o.settings().browserAutoShow !== false» |
| `ZDARMA_HIDDEN` (bez `CZEK_BROWSER_PANEL=1`) | panel se neukáže; okno OpenCode je `null` | `src/browserMain.js:162` «process.env.CZEK_BROWSER_PANEL !== '1'» |
| `ZDARMA_HIDDEN` | desktopová appka se spustí s `windowsHide` | `src/browserApp.js:93` «windowsHide: hidden» |
| `ZDARMA_HIDDEN` | `openUrl` Framer v testech bez okna | `src/main.js:541` «if (!process.env.ZDARMA_HIDDEN) return shell.openExternal(url)» |
| `CZEK_DESKTOP=0` nebo `opts.desktop === false` | vypne desktopová upozornění guardu (`hint`, `drag`, `port`, `start`, `build`, výzva vyzkoušet okno); nástroje `browser` a `look` se nemění | `src/guard/index.mjs:95` «process.env.CZEK_DESKTOP !== '0'» |
| `opts.look === false` | nástroj `look` se neregistruje | `src/guard/index.mjs:451` «if (opts.look !== false && process.platform» |
| `process.platform !== 'win32'` | `look` se neregistruje; Tauri se nespustí (chyba) | `src/guard/index.mjs:451` «if (opts.look !== false && process.platform ===»; `src/browserApp.js:55` «if (process.platform !== 'win32') return { error» |
| `settings.agentBrowser === false` | agent-browser se neinstaluje a `applyEnv` se nevolá | `src/main.js:2700` «if (settings.agentBrowser === false» |
| `ZDARMA_SKIP_NET` | agent-browser se neinstaluje | `src/main.js:2700` «process.env.ZDARMA_SKIP_NET» |
| `ZDARMA_USER_DATA` bez `CZEK_AGENT_BROWSER` | agent-browser se neinstaluje (testy) | `src/main.js:2700` «process.env.ZDARMA_USER_DATA && !process.env.CZEK_AGENT_BROWSER» |
| `CZEK_BROWSER` | přepíše cestu k Chrome v `cdp.mjs` | `src/guard/cdp.mjs:15` «return [env.CZEK_BROWSER, env.CZEK_CLONE_BROWSER» |
| `AGENT_BROWSER_EXECUTABLE_PATH` | přepíše Chrome pro agent-browser (nastaví se jen když chybí) | `src/agentBrowser.js:51` «env.AGENT_BROWSER_EXECUTABLE_PATH = br;» |
| `CZEK_VISION_URL` | bez něj `look` hlásí, že vidění není; `shot` s otázkou nepřipojí k výstupu nic | `src/main.js:637` «process.env.CZEK_VISION_URL = raceUrl» |
| `CZEK_RENDER_CHECK=0` | vypne `render_check` | `src/guard/render-check.mjs:6` «process.env.CZEK_RENDER_CHECK==='0'» |
| `opts.background === false` | `bash` se nepřepisuje na pozadí, takže `look` nemá `lastApp` | `src/guard/index.mjs:856` «opts.background !== false) {» |

Nastavení `settings.browser` a `settings.browserAutoShow` se čtou z `settings` v `src/main.js` (výchozí `browserAutoShow: true` na `src/main.js:275` «browserAutoShow: true, // první browser open za»).
