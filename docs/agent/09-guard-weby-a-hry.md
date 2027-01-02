# 09 – Nástroje a kontroly czek-ai pro weby, design a hry

Kapitola popisuje nástroje, které czek-guard (plugin OpenCode v `src/guard/`) přidává agentovi pro weby, grafický návrh a hry, a kontroly, které guard spouští po práci agenta. Popisuje stav v tomto repozitáři. Nástroje: `site_start`, `photos`, `game_start`, `clone_site`, `css_inspect`, `css_find`, `css_conditions`, `design`. Kontroly: automatická kontrola hotového webu (`webcheck.mjs`, prohlížeč a klikání), kontrola stránky po editu HTML (`render-check.mjs`), rok v patičce (`footyear.mjs`) a kontrola přijetí (`acceptance.mjs`), která se nepouští po dokončení, ale před každým dotazem na model. Všechny texty posílané modelu jsou uvedené doslova nebo v podobě šablony s vyznačenými proměnnými.

Vstup: zadání uživatele a změny souborů, které agent provede nástroji `edit`, `write`, `multiedit`, nebo nástroji shellu.
Výstup: nové soubory v projektu (weby, fotky, hry, kopie webu), textová hlášení v nástrojovém výstupu a `<system-reminder>`, a zprávy odeslané relaci přes `promptAsync` (kontrola webu).

Sousední kapitoly: `06-guard-rizeni.md` (řízení smyček a pokračování), `07-guard-vstup.md` (zpracování zprávy), `08-guard-nastroje.md` (ostatní nástroje), `10-prohlizec-a-okna.md` (prohlížeč czek-ai a okna).

## 1. Soubory a místa volání

| Soubor | Role | Volá se z |
|---|---|---|
| `src/guard/index.mjs` | sestavení nástrojů a zapojení kontrol do hooků OpenCode | samotný guard |
| `src/guard/webcheck.mjs` | kontrola hotového webu v prohlížeči | `finishWeb` v `index.mjs` |
| `src/guard/render-check.mjs` | kontrola HTML po editu přes lokální Chromium | hook po nástroji v `index.mjs` |
| `src/guard/footyear.mjs` | rok v patičce | hook po nástroji v `index.mjs` |
| `src/guard/acceptance.mjs` | poznámka k přijetí před předáním | hook `experimental.chat.messages.transform` v `index.mjs` |
| `src/guard/cdp.mjs` | skrytý Chrome/Edge přes CDP | `webcheck.mjs`, `photos.mjs` |
| `src/guard/photos.mjs` | nástroje `photos`, `site_start`, sada barev | `index.mjs` |
| `src/guard/photoindex.mjs` | místní rejstřík volných fotek | `photos.mjs` |
| `src/guard/sitebase.mjs` | základ stylů a kostry pro `site_start` | `photos.mjs` (`siteTool`), `index.mjs` |
| `src/guard/fontpairs.mjs` | 26 párů písem | `site_start` |
| `src/guard/game.mjs`, `src/guard/gamebase.js` | nástroj `game_start` a základ hry | `index.mjs` |
| `src/guard/clonesite.mjs` | nástroj `clone_site` | `index.mjs` |
| `src/guard/css-tool.mjs`, `src/guard/css-report.mjs` | nástroje `css_inspect`, `css_find`, `css_conditions` | `index.mjs:410-412` |
| `src/guard/design.mjs` | nástroj `design` (plátno FigCraft) | `index.mjs:435` |
| `src/designMain.js`, `src/designFix.js`, `src/designHtml.js` | hlavní proces: API plátna, opravy parametrů, převod HTML na vrstvy | server plátna v czek-ai |
| `src/htmlAudit.js` | audit HTML v odděleném okně bez sítě | `src/browserMain.js:313` «return require('./htmlAudit').audit(body.html);» |
| `src/siteDocument.js` | serializace dokumentu webu z pevného formátu (studio webů v nastavení; agent ho nepoužívá) | `src/siteSave.js:3`, `src/renderer/siteStudio.js` |
| `src/layoutFixGuard.js` | jednorázový reload rozvržení OpenCode (nesouvisí s weby) | v `src/` ho nic nenačítá, jen `test/layout-fix-guard.js` |

### 1.1 Které nástroje chat dostane

Registrované nástroje `design`, `site_start`, `photos`, `clone_site`, `css_inspect`, `css_find`, `css_conditions` patří do skupiny `web` a `game_start` do skupiny `game` (`src/guard/toolgate.mjs:18` «game: { tools: ['game_start']», `src/guard/toolgate.mjs:20` «web: { tools: ['design', 'site_start', 'photos'»). Skupina, která pro chat není zapnutá, se zprávě vypne (`{ nástroj: false }`). Skupina se zapne regulárním výrazem skupiny nad textem zprávy bez diakritiky a malými písmeny, druhem úkolu `game` nebo presetem `game-3d` (hry), presetem `web-design`, `ui-design`, `web-app` (web); v novém chatu je `web` zapnutý, pokud nejde o první zprávu druhu `bugfix`, `reverse`, `cad`, `organic`, `writing`, `refactor`, `backend` (`src/guard/toolgate.mjs:23` «const NO_WEB = new Set([»). Jednou zapnutá skupina v chatu zůstane. `CZEK_TOOLGATE=0` filtr vypne (`src/guard/toolgate.mjs:84` «process.env.CZEK_TOOLGATE === '0'»). Podrobnosti patří do `07-guard-vstup.md`.

## 2. Automatická kontrola hotového webu (`webcheck.mjs`)

### 2.1 Kdy se spustí

1. Při zprávě s textem, který není vlastní výzva guardu ani interní prompt a nezačíná prefixem smyčky (`src/guard/index.mjs:738` «!said.startsWith(LOOP_PREFIX)»), se uloží záznam `webTurn` relace: `at` = `Date.now() − 1500` ms, `text` = text zprávy, `rounds` = 0, `last` = '', `running` = false (`src/guard/index.mjs:741` «at: previous?.at ?? Date.now() - 1500»). U pokračování („pokračuj“) se `at` a `text` převezmou z předchozího záznamu, počty se ale vynulují (`src/guard/index.mjs:739` «const previous = continuing ?»). Vlastní výzva guardu je text shodný s některým z `guardSent` mladším 10 minut nebo začínající jeho prvními 80 znaky (`src/guard/index.mjs:661` «const fromGuard = !!said &&»), takže zpráva kontroly webu záznam nepřepíše.
2. Mapa má nejvýš 200 záznamů; při přetečení se smaže nejstarší (`src/guard/index.mjs:742` «if (webTurn.size > 200)»).
3. Kontrola se spustí při události `session.status` = `idle`, ve větvi `la?.finish === 'stop'` bez čekajícího zkrácení kontextu (`src/guard/index.mjs:1297` «la?.finish === 'stop' && !overflowIdle»), a jen když zároveň (`src/guard/index.mjs:1324` «!ralph.has(id) && !la.summary»):
   - neběží smyčka `/ralph`,
   - poslední zpráva není shrnutí historie (`!la.summary`) ani od agenta `plan`,
   - v tomto kole nepřibyla žádná automatická výzva (`continued.get(id)` má stejnou délku jako před větvemi),
   - text odpovědi nekončí na `?`,
   - není čekající upozornění desktopové appky (`desk.turn.due`, jen když existuje `desk` a nástroj `browser`); pokud je, pošle se ono a kontrola webu se neprovede (`src/guard/index.mjs:1334` «if (!sent) finishWeb(id, la);»).
4. `finishWeb` končí bez kontroly, když: `opts.webCheck === false`, záznam chybí, kontrola už běží (`running`), `rounds >= MAX_ROUNDS`, chybí `ctx.directory` (`src/guard/index.mjs:176` «w.rounds >= MAX_ROUNDS»), nebo je relace podagent (`src/guard/index.mjs:180` «if (info?.data?.parentID) return;»). Adresář kontroly je adresář relace, jinak `ctx.directory`.

### 2.2 Výběr souborů a stránek

1. `changedWebFiles(dir, since)` projde strom s limitem 4000 položek a hloubkou 4 (`src/guard/webcheck.mjs:20` «export function changedWebFiles»; `src/guard/webcheck.mjs:27` «if (++n > max) return;»). Vynechá adresáře `node_modules`, `.git`, `.czek`, `.claude`, `.opencode`, `dist`, `build`, `target`, `vendor`, `.next`, `.venv`, `__pycache__` (`src/guard/webcheck.mjs:16` «const SKIP = /^(node_modules|»). Bere soubory s příponou html, htm, css, js, mjs, cjs, ts, tsx, jsx, vue, svelte, astro, scss (`src/guard/webcheck.mjs:29` «[cm]?js|tsx?|jsx|vue|svelte|astro|scss») a `mtime >= since`.
2. Soubory patřící desktopovým appkám (Tauri/Electron, `desktopRoot`) se vynechají (`src/guard/webcheck.mjs:387` «!desktopRoot(f)»).
3. `builtPages`: u projektu s frameworkem (`vite`, `astro`, `react-scripts`, `next`, `@sveltejs/kit` v `package.json`, `src/guard/webcheck.mjs:57`) se použije sestavená `dist|build|out/index.html`, pokud je novější než zdroje (tolerance 1000 ms, `src/guard/webcheck.mjs:79`). Výstupní soubor musí po `realpath` ležet v adresáři projektu s `package.json` a seznam má nejvýš 3 položky. Sestavená stránka se zkouší přes izolovaný lokální server (viz 2.3 bod 0), ostatní stránky se otevírají přímo z disku (`file://`).
4. `pagesOf`: změněné `.html` soubory. Když žádný není, hledá se nejbližší `index.html` nad každým změněným souborem, nejvýš po adresář projektu (`src/guard/webcheck.mjs:37`). O tom, zda stránka patří k buildu, rozhoduje první čitelný `package.json` na cestě nahoru. Obsah stránky se pro test šablony čte do 2 000 000 znaků. Stránky z buildu (dle `package.json`, seznam `vite`, `next`, `react-scripts`, `astro`, `webpack`, `parcel`, `@angular/core`, `@sveltejs/kit`, `electron`, `@tauri-apps/cli`, `src/guard/webcheck.mjs:45`) se vynechají, stejně jako šablony se `{%`, `{{ x }}` nebo `<?php` (`src/guard/webcheck.mjs:49`). Výsledek je seřazen (`index.html` první, pak kratší cesta) a omezen na 3 (`src/guard/webcheck.mjs:51` «.slice(0, 3);»).
5. `webCheck` spojí `builtPages` a `pagesOf`, omezí je na 3 (`src/guard/webcheck.mjs:389` «const pages = [...builds, ...pagesOf(dir, files)]») a bez stránek nebo bez nalezeného prohlížeče (`findBrowser`) vrátí `null`.
6. `direct = !/localhost|server/i.test(userText)` (`src/guard/webcheck.mjs:321`). Stránka se z disku otevře vždy; když zadání obsahuje „localhost“ nebo „server“, jen se nepřidá hlášení o `file://`.

7. **Stránka vlastního serveru** (`serverRoot`): stránka volá API od kořene (`fetch('/…')`, `action="/…"`) nebo má soubory od kořene (`/styl.css`) a projekt má server (`npm start`/`dev` spouští Node, Express apod., `server.js`, `app.py`, `manage.py`…). Otevře se přes místní server souborů ve správné složce a zkouší se jen vzhled, chybějící soubory a chyby v kódu; tlačítka, formuláře a data ne, protože API neběží. Do 31. 12. 2026 se otevírala z disku a agent kvůli falešným chybám přepisoval cesty a styly.
8. **Co bylo na stránce už dřív, se nehlásí.** `keepBefore` v `index.mjs` si před první úpravou v zadání schová původní obsah souborů webu. Když kontrola něco najde, zkusí stejně i původní verzi (kopie v dočasné složce, do 500 souborů a 30 MB) a stejné nedostatky odečte (`earlier`). Neodečítá u nové stránky, u souborů změněných jinak než editačními nástroji a když si uživatel na stránku stěžuje nebo chce web.

### 2.3 Průběh `checkPage` (pořadí kroků)

Kontrola běží v jednom skrytém prohlížeči přes CDP (`src/guard/cdp.mjs`). `findBrowser` (společné i pro `clone_site`) vezme první existující z: `CZEK_BROWSER`, `CZEK_CLONE_BROWSER`, `AGENT_BROWSER_EXECUTABLE_PATH`, Chrome a pak Edge pod `PROGRAMFILES`, `PROGRAMFILES(X86)`, `LOCALAPPDATA`, pak `/usr/bin/google-chrome`, `google-chrome-stable`, `chromium`, `chromium-browser`, `/snap/bin/chromium`, `microsoft-edge` a Chrome v macOS (`src/guard/cdp.mjs:15` «return [env.CZEK_BROWSER, env.CZEK_CLONE_BROWSER»). Prohlížeč běží s `--headless=new` a dočasným profilem, okno 1280 × 800, na start má 15000 ms (`src/guard/cdp.mjs:20` «width = 1280, height = 800, timeoutMs = 15000»). `goto` čeká na `load` nejvýš 12000 ms, `eval` má limit 8000 ms, jiné CDP volání 15000 ms. Do `events.errors` jdou nezachycené výjimky (první řádek se souborem a řádkem), `console.error` a chybové záznamy `Log` mimo síťové; do `events.failed` neúspěšné požadavky a odpovědi se stavem ≥ 400. Dialogy se hned potvrdí a zapíší do `events.dialogs` (`src/guard/cdp.mjs:93` «Page.handleJavaScriptDialog»). Každá stránka se otevře, počká 900 ms (`src/guard/webcheck.mjs:173` «await page.wait(900);»), a provede se toto pořadí:

0. **Sestavená stránka** (z `builtPages`): server na `127.0.0.1` s náhodným portem přidává CSP `default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; … form-action 'self'; sandbox allow-same-origin allow-scripts allow-forms`, na jinou metodu než GET/HEAD odpoví 405 (`src/guard/webcheck.mjs:120` «if (isolated && !['GET', 'HEAD']») a prohlížeč blokuje všechny požadavky mimo tento origin (`src/guard/cdp.mjs:97` «if (readOnlyOrigin) {»).

1. **Chyba při načtení z disku** (jen nesestavené stránky). Pokud chyby nebo nenačtené soubory odpovídají `CORS policy|origin 'null'|Failed to fetch|ERR_FAILED|URL scheme "file"` (`src/guard/webcheck.mjs:152`), hlásí se větu o file:// (jen při `direct`), stránka se zavře a znovu otevře přes lokální server.
2. **JS chyby** při načtení: max 4 unikátní (`src/guard/webcheck.mjs:195` «for (const e of uniq(page.events.errors).filter(»).
3. **Nenačtené soubory**: položky začínající `file:`, obsahující `127.0.0.1` nebo `HTTP 4xx/5xx`, bez favicon, `ERR_ABORTED`, `ERR_INTERNET|NAME|CONNECTION|ADDRESS|NETWORK|TIMED|PROXY|CERT` (`src/guard/webcheck.mjs:160`), max 5.
4. **Prázdná stránka**: `!document.body || (!innerText.trim() && !querySelector('canvas,svg,img,video,iframe'))` (`src/guard/webcheck.mjs:163`). Pokud je prázdná, přeskočí se tlačítka, kalkulačka, nepoužité fotky, vzhled, stock fotky a formuláře; kontroly cizích znaků, čitelnosti, plátna, odkazů, skrytého textu a mobilu běží dál.
5. **Cizí znaky** (`src/guard/webcheck.mjs:167`): počítají se znaky Han, Hiragana, Katakana, Hangul. Hlásí se jen když je jich 1–12 a zároveň ≤ max(3, 2 % délky textu) a řádek obsahuje dvě latinská písmena. Max 3 řádky.
6. **Čitelnost textu** (`src/guard/webcheck.mjs:171`): u prvků s vlastním neprůhledným pozadím (bez obrázku, bez gradientu, bez `background-clip:text`) se počítá kontrast WCAG z relativní luminance. Hlásí se, když `k < 2` (`if(k<2)out.push(`). Max 3 výskyty.
7. **Tlačítka** (`CONTROLS`, `src/guard/webcheck.mjs:112`): `button`, `[role=button]`, `input[type=button|submit]`, `a[onclick]`. Vyfiltrují se prvky s šířkou i výškou > 3 px, viditelné (`visibility`, `display`, `checkVisibility`), nezakázané, bez `formaction` nebo `form.action` na `http:`, `https:`, `mailto:` a `//`. Pořadí: prvky s textem odpovídajícím `START` (`start|play|begin|enter|launch|continue|hrát|hraj|začít|zač[ií]n|vstoup|spustit|pokračovat|nová hra`, `src/guard/webcheck.mjs:113`) první. Vynechají se jednoznakové texty `[\d.,+\-−–*×x÷/=()%^]`. Deduplikace podle textu, max 12 tlačítek (`src/guard/webcheck.mjs:219` «.slice(0, 12);»).
8. **Každé tlačítko zvlášť** (`tryControl`, `src/guard/webcheck.mjs:123`): nové načtení stránky, vymazání chyb a dialogů, 350 ms, znovu očíslování prvků (`src/guard/webcheck.mjs:222` «await page.wait(350);»). Prvek se posune doprostřed a jeho střed (ořezaný do okna) se zkusí `elementFromPoint`. Je zakrytý, když nalezený prvek není uvnitř tlačítka, neplatí „tlačítko je uvnitř něj a on je v `button,label,[role=button]`“ a nemá `shadowRoot` → hlášení „cannot be clicked“. Před kliknutím se nastaví `MutationObserver`. Po kliknutí 250 ms (`src/guard/webcheck.mjs:131`). Chyby JS z kliknutí → „throws“. Kontroluje se: `handled` = prvek ve formuláři, odkaz s `href`, `popovertarget`/`commandfor`, nebo listener (`hasListener`: na prvku, jeho předcích nebo `window` je `click`, `mousedown`, `mouseup`, `pointerdown`, `pointerup`, `touchstart` nebo `touchend`; chyba zjišťování se bere jako „má“, `src/guard/cdp.mjs:131` «listeners.some(»). Selhání vyhodnocení změny DOM se bere jako změna. Pokud není `handled`, žádný dialog, žádná změna DOM a žádná změna URL nebo scrollu → „does nothing“.
9. **Kalkulačka** (`calcCheck`, pokud je méně než 6 problémů; `src/guard/webcheck.mjs:184`). Viz 2.6.
10. **Nepoužité fotky** (`unusedPhotos`, jen když CSS začíná `/* Base from czek-ai`, `src/guard/webcheck.mjs:309`): `images/*.jpg` (nejvýš 4) ve složce stránky, jejichž název není v žádném html, css ani js téže složky; CSS se hledá v souborech `site*.css`.
11. **Vzhled** (`LOOKS`, `src/guard/webcheck.mjs:286`): viz 2.5.
12. **Stock fotky pod sekcí „naše práce“**: `stockPhotos` čte jména z `images/FOTKY.txt` regexem `^([\w-]+\.jpg): ` (příznaky `gm`). `OWN_WORK` vybere `h2`/`h3`, jejichž text odpovídá (příznak `i`) `naš(e|í|ich|i)\s+(prác|realizac|zakáz|výrob|projekt|tým|lid)|ukázk[ya]\s+(naší\s+)?(prác|realizac|tvorby)|^realizace|^reference|portfolio|z naší dílny|our (work|team|projects)`, v jejichž `section` (jinak rodiči) je obrázek se `src` končícím `/<jméno>` a text sekce neobsahuje `ilustrační|illustrat|stock photo` (`src/guard/webcheck.mjs:347` «const OWN_WORK»).
13. **Formuláře** (nejvýš první 2 z `document.forms`, `src/guard/webcheck.mjs:236` «Math.min(forms, 2)»): před každým nové načtení a 400 ms. `FILL` formulář přeskočí, když není viditelný, má `role="search"`, obsahuje `[type=search|password|file]`, jeho `action` začíná `http:`, `https:`, `mailto:` nebo `//`, nemá nezakázané odesílací tlačítko, nebo nemá žádný prvek typu `text|email|tel|textarea|date|number|select-one` (`src/guard/webcheck.mjs:146` «const FILL»). Vyplňují se viditelná, povolená, zapisovatelná pole mimo `hidden|submit|button|reset|fieldset|output`: `select-one` první volbou s hodnotou, `checkbox`/`radio` se zaškrtnou, `email` `jana@example.com`, `tel` `+420777123456`, `date` dnes + 3 dny (omezeno `max`), `time` `17:00`, `datetime-local` `<den>T17:00`, `month` `RRRR-MM`, `url` `https://example.com`, `color` `#336699`, `number`/`range` `max(min, 1)`, ostatní `Jana Nováková`; po každém `input` a `change`. Klikne se na odesílací tlačítko a čeká 1600 ms (`src/guard/webcheck.mjs:240` «await page.wait(1600);»). Chyba JS → hlášení „throws“ (ne, když už některé hlášení tu chybu obsahuje). Dialog → v pořádku. Když se stránka nenačetla znovu a je v ní `:invalid` pole → nehlásí se. Nenačetla se a `innerText` je shodný → „does nothing visible“; načetla se znovu a oříznutý text je shodný → „only reloads the page“.
14. **Hra / plátno** (`src/guard/webcheck.mjs:206`): spustí se, když existuje `canvas` s plochou > 40000 px (`c.width*c.height>40000`) nebo `new (THREE.)?WebGL(1)?Renderer` v HTML. Postup: načíst, 1200 ms, kliknout první START, 1800 ms, držet 250 ms klávesy `w`, `ArrowUp`, `d` (`src/guard/webcheck.mjs:211`), 600 ms, zachytit chyby. Pokud START zůstal v seznamu tlačítek, hlásí se, že hra nenastartovala. Chyby: nejvýš 2 různé, jen ty, které ještě v hlášeních nejsou. „Nenastartovala“ se hlásí, když prvek se stejným popiskem je po klávesách stále mezi viditelnými tlačítky a žádné hlášení popisek neobsahuje. Snímek (JPEG kvality 70) se zmenší na 96 × 60 a spočítají se různé barvy po 5 bitech na kanál (`src/guard/cdp.mjs:143` «s.add((d[i]>>3)<<10»); méně než 8 → hlášení.
15. **Odkazy `#`**: po novém načtení a 400 ms všechny `a[href^="#"]`, jejichž cíl (po `decodeURIComponent`) není prázdný, není `top`, nezačíná `/` a nemá odpovídající `id` ani `name`; různé hodnoty, nejvýš 6 (`src/guard/webcheck.mjs:263` «const dead = await page.eval(»).
16. **Text neviditelný po scrollu** (`src/guard/webcheck.mjs:222`): scroll po 500 px s pauzou 90 ms do max 15000 px, pak 1100 ms; pokud ≥ 2 prvky `main h1,h2,h3,p, section h2,h3,p` s textem a `offsetParent`, mimo `[aria-hidden=true],dialog,[role=dialog],[inert]`, mají součin `opacity` přes předky < 0.05, hlásí se (v textu nejvýš 3, po 40 znacích). Časový limit této části 15000 ms.
17. **Mobil**: pro šířky 375 a 320 px (`src/guard/webcheck.mjs:224`) se nastaví výška 812 a 500 ms čekání. Když chybí `meta name="viewport"`, hlásí se a šířky se nezkouší dál. Jinak se hlásí, když `scrollWidth > min(clientWidth, šířka) + 2`.
18. Výsledek: `uniq(problems).slice(0, 8)` (`src/guard/webcheck.mjs:232`).

### 2.4 Kola a zastavení

1. `webCheck` po kontrole všech stránek vrátí `{pages: [{file, problems}], took}`. Celková kontrola má limit `timeoutMs = 75000` ms (`src/guard/webcheck.mjs:314`). Mezi stránkami se nová stránka nespustí, když už uplynula polovina limitu (`src/guard/webcheck.mjs:398` «if (Date.now() - t0 > timeoutMs / 2) break;»).
2. Překročení limitu: kontrola skončí a vrátí chyby, které do té doby našla; nedokončené stránky mají `incomplete: true` (`src/guard/webcheck.mjs:395` «const out = pages.map((f) => ({ file:») a text pro model končí větou, že kontrola nestihla doběhnout a není úplná.
Vrací `{ ms: 0, pages, took }`; po kontrole se prohlížeč vždy zavře. Když mezitím přišla zpráva uživatele (`webTurn` relace je jiný objekt), výsledek se zahodí (`src/guard/index.mjs:182` «webTurn.get(id) !== w»). Každý výsledek se loguje jako `webcheck`.
3. Když nejsou problémy, zavolá se jen `oneFile` (vložení základu hry do jednoho souboru, 2.7) a konec.
4. Když je signatura problémů (`JSON.stringify` stránek s problémy) stejná jako v předchozím kole (`w.last`), zavolá se `oneFile`, zaloguje `webcheck-stop` a výzva se nepošle (`src/guard/index.mjs:188` «if (sig === w.last)»).
5. Jinak `w.rounds++` a odeslání zprávy relaci přes `promptAsync` se stejným modelem a agentem jako poslední kolo (`src/guard/index.mjs:138`). Text se před odesláním uloží do `guardSent` relace (ponechají se nejvýš 4 předchozí mladší 10 minut a přidá se nový, `src/guard/index.mjs:350` «guardSent.set(id, [...(guardSent.get(id) || []).filter((g) => now - g.at < 600000)»). Odeslání se při chybě `ECONNRESET|socket connection was closed|ECONNREFUSED|EPIPE` opakuje nejvýš 3× po 250, 500 a 750 ms (`src/guard/index.mjs:144` «const sendPrompt = async (o)»); jiná chyba se zaloguje jako `webcheck-error`.
6. `MAX_ROUNDS = 3` (`src/guard/webcheck.mjs:15` «export const MAX_ROUNDS = 3;»). Třetí (poslední) výzva už obsahuje větu o poslední kontrole (2.5), protože `webText` dostává `rounds` po zvýšení.

### 2.5 Texty pro model

`WEB_PREFIX` (`src/guard/webcheck.mjs:420` «export const WEB_PREFIX»):

```
czek-ai opened your page in a real browser
```

Text zprávy (`webText(pages, round)`, `src/guard/webcheck.mjs:329`), šablona:

```
czek-ai opened your page in a real browser and clicked through it. These things do not work:
<pro každou stránku s problémy>
<soubor stránky>
- <problém>
...

Fix the causes in the files, then finish with a short message in the user's language. The page is checked again when you finish.<pokud round >= MAX_ROUNDS: " This was the last check: if something still cannot be fixed, tell the user plainly which of these points does not work.">
```

Stránky se oddělují `\n`, problémy v rámci stránky jsou řádky `- …`.

Hlášení kontroly (anglicky, doslova). Proměnné jsou v `${…}`:

| Podmínka | Text (doslova) | Zdroj |
|---|---|---|
| file:// blokuje moduly | `Opened directly from disk (double-click on the file) the page does not work: the browser blocks ES modules and fetch() on file://. Use classic <script> tags and inline data so it works without a server.` | `webcheck.mjs:153` |
| JS chyba při načtení | `JavaScript error on load: ${e}` | `:161` |
| nenačtený soubor | `File not loaded: ${f}` | `:162` |
| prázdná stránka | `The page is empty: nothing is visible after it loads.` | `:164` |
| cizí znaky | `Stray foreign characters in the text: ${"řádky"}` | `:168` |
| hlavní nadpis pod fotkou (`HIDDEN_H1`: přes 60 % bodů textu `h1` kryje `img` nebo `video`) | `The main heading "…" is hidden behind <img src="…">, visitors cannot see it. …` | `src/guard/webcheck.mjs:209` «if (under) problems.push(» |
| useknutý atribut `on…` (`CUT_HANDLERS`: `new Function` ho nepřečte) | `The ${name} attribute of <form id="…"> is cut off after "…": a double quote inside the attribute ends it, …` | `src/guard/webcheck.mjs:207` «for (const c of cut) problems.push(» |
| kód viditelný jako text (`CODE_TEXT`: `' + x + '`, `${…}`, `{{x}}`, `[object …]`, `undefined`, `NaN`; ne v `pre`, `code`, `textarea`) | `Pieces of code are visible as text on the page: …` | `src/guard/webcheck.mjs:211` «if (code.length) problems.push(» |
| nečitelný text | `Unreadable text, almost the same colour as its background: ${…}. Aim for at least 4.5:1.` | `:172` |
| tlačítko překryté | `The button ${"text"} cannot be clicked: another element (${prvek}) covers it.` | `:127` |
| chyba při kliknutí | `Clicking ${"text"} throws: ${chyba}` | `:133` |
| tlačítko bez účinku | `The button ${"text"} does nothing: no click handler is attached to it.` | `:134` |
| text tlačítka prázdný | `"button without text"` (náhradní popisek) | `:119` |
| nepoužité fotky | `Photos were prepared but the page does not use them: ${seznam}. Put them in: a \`section class="half"\` with a photo beside text, or \`section class="photos"\`.` | `:187` |
| stock fotky u vlastní práce | `Under "${nadpis}" there are stock photos, so visitors would take them for this business's own work or people. Add a short visible note to that section (in Czech "Ilustrační foto"), or use text there instead.` | `:190` |
| formulář hodí chybu | `Submitting the filled form with ${"popisek"} throws: ${chyba}` | `:199` |
| formulář nic neudělá | `Submitting the filled form with ${"popisek"} does nothing visible: show a clear confirmation (and keep it on screen).` | `:203` |
| formulář jen přenačte | `… only reloads the page: show a clear confirmation (and keep it on screen).` | `:203` |
| hra: chyba | `JavaScript error after clicking ${"start"} and pressing movement keys: ${chyba}` nebo `JavaScript error while running: ${chyba}` | `:213` |
| hra nenastartovala | `After clicking ${"start"} the start screen stays visible, so the game does not start.` | `:214` |
| plátno jednobarevné | `The canvas shows almost a single colour after start (${n} distinct shades), so the player sees nothing. Check the camera, lights and the render loop.` | `:216` |
| mrtvé odkazy | `Links point to sections that do not exist: ${seznam}` | `:221` |
| neviditelný text | `Text stays invisible (opacity 0) even after scrolling to it: ${"texty"}. Content must be visible without the animation.` | `:223` |
| chybí viewport | `The page has no <meta name="viewport" content="width=device-width, initial-scale=1">, so it is tiny on a phone.` | `:227` |
| vodorovný scroll | `On a ${šířka} px wide phone the page scrolls sideways (${scrollWidth} px, caused by ${prvek}).` | `:228` |
| kalkulačka: 7 + 8 | `This is a calculator, but clicking 7 + 8 = does not show 15.` + (` Error on click: ${chyba}.`) + (` ${n} onclick attributes contain \' with a backslash. HTML needs plain quotes: onclick="add('7')".`) | `:271` |
| kalkulačka: bez desetinné tečky | `The calculator has no decimal point key, so 0.5 cannot be entered with the mouse.` | `:273` |
| kalkulačka: 0,1 + 0,2 | `Clicking 0.1 + 0.2 = does not show 0.3.` + detail + ` Format the display value only, for example String(Number(result.toPrecision(12))), and keep the unrounded numeric value for subsequent operations. Recheck 7 + 8 = 15 too.` | `:280` |

Detail u 0.1 + 0.2: zobrazená hodnota je první nová hodnota tvaru `^0\.3\d{10,}$` s odchylkou od 0.3 menší než 1e-10, jinak poslední nová hodnota; pokud nějaká je, detail je ` The display shows <hodnota>.`, jinak ` The result display does not update.` (`src/guard/webcheck.mjs:322` «const detail = observed ?»).

Texty z kontroly vzhledu (`LOOKS`, `src/guard/webcheck.mjs:286`), doslova v JS:
- `The photo ${soubor} is on the page ${n} times. Use it once; get other photos or replace the rest with text.` (při > 2 výskytech, fotka širší než 300 px)
- `${n} photo(s) are squeezed into a narrow strip (${seznam}). Fix the layout of that section.` (výška > 200 a šířka < výška / 3.2, nebo šířka > 400 a výška < 40)
- `Text almost invisible against its background (contrast ${k}:1, needs 4.5): ${texty}${ a N more}.` (kontrast < 2.6, mimo plochu obrázku)
- `Text overlaps other text: ${a} and ${b}. Fix the layout of that section.` (překryv > 12 px vodorovně a > 45 % výšky menšího; max 250 bloků, okno 9)

Zprávy se nepřidávají do výstupu nástroje, ale jako nová zpráva relace (2.4).

### 2.6 Kalkulačka (`calcCheck`, `src/guard/webcheck.mjs:239`)

1. Vyžaduje tlačítka `0`–`9`, `+` a `=`; chybí-li některé, kontrola se přeskočí (`src/guard/webcheck.mjs:243`).
2. Desetinná tečka: `.`, jinak `,`, jinak chybí (hlášení).
3. Test 1: klikne `7`, `+`, `8`, `=` a čte zobrazení. Výsledek 15 musí být v nových hodnotách zobrazení (počítají se rozdíly oproti stavu před kliknutím, `counts`).
4. Test 2: `0`, tečka, `1`, `+`, `0`, tečka, `2`, `=`; očekává se `0.3` (`Number(value) === 0.3`).
Klávesy jsou `button,input[type=button],[role=button],[onclick]` s textem kratším než 4 znaky a šířkou > 8 px (první výskyt textu). Po načtení 300 ms, po každé klávese 40 ms, před čtením 150 ms; po neúspěchu testu 1 se test 2 nespustí.
5. Zobrazení se čte z `input`, `output`, `[role=status]`, nebo z listu bez potomků, po `=` (poslední hodnota za `=`), pouze číslo `^[-−+]?\d+(?:[.,]\d+)?$`.

### 2.7 Vložení základu hry do jednoho souboru (`inlineBase`, `src/guard/game.mjs:66`)

Když zadání odpovídá `ONE_FILE` = `/(?:do|v|jako|jeden|jednoho|jednom|single|one|an?)\s+(?:jeden |jednoho |jednom |single |one )?(?:html|soubor\w*|file)\b/i` (`src/guard/game.mjs:64` «const ONE_FILE =») a stránka obsahuje `<script src="game-base.js"></script>`, guard po kontrole, která nehlásí chybu nebo hlásí stejné chyby jako minule, nahradí tag obsahem `game-base.js` (`<script>\n…</script>`), pokud `game-base.js` leží vedle stránky a neobsahuje `</script`. Vrací `true`, když změnil soubor.

## 3. Nástroje pro weby a hry

### 3.1 `photos`

Schéma (`src/guard/photos.mjs:138`):

| Parametr | Typ | Popis (doslova, zkráceno) |
|---|---|---|
| `photos` | string, povinný | „At most 6 entries separated by ";", each "words:count:shape"…“ |
| `folder` | string, volitelný | složka v projektu, výchozí `images` |

Popis pro model (`src/guard/photos.mjs:142` «description: 'Get real, free photographs»), doslova:

```
Get real, free photographs (public domain) into the project, plus a matching colour palette computed from them. Use it for any website about a place, product, food, people, travel or craft when the user gave no photos: a page with real photos looks designed, one without looks like a template. One call with all the photos you need (a hero and 2-4 details). Returns file paths, what each photo shows and ready CSS colour variables.
```

Popisy parametrů: `photos` = `At most 6 entries separated by ";", each "words:count:shape". Words = 2-4 simple English words for what is in the picture, count 1-4, shape wide | tall | square (both optional). Example: "coffee shop interior:1:wide; espresso machine:2"`; `folder` = `Folder in the project, default "images"`. `execute` spojí `args.photos` středníkem, rozdělí na `;` nebo nový řádek, zahodí prázdné položky a předá `t.abort` jako signál.

Postup:
1. Vstup se rozdělí na `;` nebo nový řádek a každý záznam na `slovo:počet:tvar` (`parseQuery`, `src/guard/photos.mjs:131`). Počet = `+count || 1`, tvar musí být `wide|tall|square`, jinak se ignoruje.
2. `getPhotos(dir, queries, {folder, max = 1600})` (`src/guard/photos.mjs:83`). Bez Chrome/Edge chyba `Chrome or Edge is needed to prepare the photos and none was found`. Složka musí být uvnitř projektu.
3. Pro každý dotaz (max 6): `want = min(4, max(1, count))`, `spare = 5` (`src/guard/photos.mjs:91`).
4. `search(query, shape, signal, first)` (`src/guard/photos.mjs:41`; `first` = první dotaz):
   - nejdřív místní rejstřík `searchIndex` (3.1.1); vrátí-li aspoň 3 výsledky a `coverage(query).full ≥ FULL` = 8 fotek má všechna známá slova dotazu, končí a vrací jen je,
   - Openverse (`license: cc0,pdm`, `source: stocksnap,rawpixel`, `mature: false`, `page_size: 20`, `aspect_ratio` = tvar, je-li zadán) s nejvýš 3 slovy, která rejstřík zná (bez známého slova jen u prvního dotazu, s prvními 3 slovy); limit 10 hledání denně na IP, proto nejvýš 3 na jedno volání `getPhotos` a po 429 hodinu nic (`dryUntil`); chyba nebo 429 = prázdný seznam; dohromady ≥ 3 → vrací `[Openverse, místní]`,
   - Wikimedia Commons (`src/guard/photos.mjs:19` «gsrlimit: 20»): `gsrsearch: "<dotaz> filetype:bitmap haslicense:unrestricted"`, `gsrnamespace: 6`, `iiurlwidth: 1920`; zůstanou jen `image/jpeg` s náhledem a licencí `^(cc0|public domain|pdm?\b)` (příznak `i`, `src/guard/photos.mjs:27`); při < 3 výsledcích a > 2 slovech se přidají výsledky pro první dvě slova,
   - výsledky Commons seřadí `tidy` (názvy odpovídající `ODD` na konec) a rozdělí na ty, které sedí na tvar (`wide` k > 1.2, `tall` k < 0.85, `square` 0.8 < k < 1.25), a ostatní; vrací se `[místní, Openverse, sedící, nesedící]`.

   `ODD` (`src/guard/photos.mjs:42` «const ODD =»):

```js
const ODD = /\b(museum|MET|LCCN\w*|NARA|DP\d+|class|meeting|conference|president|minister|signs?|map|plan|diagram|chart|logo|poster|portrait|painting|drawing|engraving|design for|century|statue|stamp|coin|ruins?|damage|war|army|navy|1[5-9]\d\d|16-17c|IMG|DSC\w*)\b/i;
```

   Commons požadavek: limit 20000 ms; při HTTP 429 nejvýš 2 opakování po `min(15, retry-after || 7)` s + 300 ms; odpověď s `error` se opakuje po 2500 × (pokus+1) ms, dokud je číslo pokusu < 3 (počítadlo je společné). Jiná než OK odpověď vyhodí `the photo library is rate limited right now, try again in a minute` (429) nebo `photo library answered HTTP <stav>`; chyba hledání se uloží jako důvod dotazu. Požadavky mají vlastní `user-agent` `czek-ai-photo-bot/1.0` s odkazem na repozitář.
5. Kandidáti (`src/guard/photos.mjs:92`): z výsledků zůstanou jen ty se šířkou ≥ 1000 (všechny zdroje) a dosud nepoužitou adresou. `pool` = výsledky prvního dotazu se štítky (`tags`, tedy Openverse). `good` = `tidy(hits)` bez položek, které nemají štítky, nejsou z místního rejstříku a odpovídají `ODD`. Zkouší se v pořadí: `good`, pak nejvýš 6 nepoužitých z `pool`, pak zbytek `hits`, dokud není `want` fotek. Když od začátku uplynulo > 100000 ms a už jsou aspoň 3 fotky, dotaz se po vyhledání přeskočí s poznámkou `skipped "<dotaz>": the photo library is slow now`.
6. Stahování (`src/guard/photos.mjs:100`): limit 20000 ms; při HTTP 429 čekání `min(12, max(1.2, retry-after || 3))` s, nejvýš 5 opakování (6 požadavků); trvá-li 429, dotaz končí s důvodem `the photo library is rate limited right now`. Obrázek musí být `image/jpeg|png|webp` a do 25 MB. V prohlížeči se zmenší na delší stranu nejvýš `max` (1600 px), uloží jako JPEG 0.82 a z vzorku 48 × 48 se spočítá `white` (podíl bodů s min(r,g,b) > 235), `grey` (průměrná sytost v OKLab < 0.012), `light` (průměrná světlost L), `hue` (odstín průměrného a, b) a `bins` (5 nejsilnějších z 24 pásem po 15°, jen body se sytostí > 0.04; limit volání 30000 ms). Vyřadí se fotka s šířkou i výškou < 700; fotka s `white > 0.2` nebo `grey` se přeskočí, dokud `spare-- > 0` (5 přeskočení na dotaz), pak se přijme. Chyba jednoho obrázku (mimo zrušení) se ignoruje.
7. Uložení do `<folder>/<slug>.jpg`, při kolizi `<slug>-2.jpg` atd. (`free`, `flag: 'wx'`). `slug`: odstranit diakritiku, malá písmena, vše mimo `a-z0-9` na `-`, bez krajních `-`, 40 znaků, prázdné → `photo`. `about` = název a prvních 8 štítků spojených `, `, 160 znaků. Na konci se do `<folder>/FOTKY.txt` připíší řádky `soubor.jpg: popis (zdroj)` (závorka jen se zdrojem); nový soubor začíná `Volné fotky z databáze (public domain), vyměň je za vlastní:`. Chyba zápisu seznamu se ignoruje.
8. Pokud dotaz nic nevrátí: poznámka `nothing usable for "<dotaz>" (<důvod nebo try simpler English words>)`. Po 100 000 ms (`src/guard/photos.mjs:95`) se další dotazy přeskočí, pokud už existují aspoň 3 fotky (`skipped "<dotaz>": the photo library is slow now`).
9. Barvy (`palette`, `src/guard/photos.mjs:66`): ze shluků odstínů (`bins`, sečtené přes fotky podle středu pásma) se vybere akcent: nejsilnější odstín mimo rozsah 275–345° včetně mezí (výchozí 35). Neutrály mají odstín `hue` první fotky. Světlé: `bg 0.985 0.005`, `surface 0.95 0.012`, `line 0.87 0.016`, `ink 0.22 0.025`, `muted 0.45 0.03`, `accent 0.46 0.125`, `on-accent 0.99 0.005`. Tmavé: `bg 0.17 0.012`, `surface 0.22 0.016`, `line 0.33 0.02`, `ink 0.95 0.01`, `muted 0.75 0.02`, `accent 0.78 0.12`, `on-accent 0.18 0.02`.

Výstup (`report`, `src/guard/photos.mjs:124`): řádek `images/x.jpg  WxH, light|mid-tone|dark; shows: <popis>` pro každou fotku, poznámky, a bloky `light  :root { … }` a `dark   :root { … }`, následuje věta `The photos are public domain (CC0), no credit needed. Set width, height and a real alt text. Text goes beside a photo or on a solid panel, not straight on a busy one.` Světlost: > 0.62 `light`, < 0.42 `dark`, jinak `mid-tone`.

Chyba: `Photos are not available: ${e}. Design the page without photos (typography, colour blocks); do not draw SVG pictures of objects instead.`

#### 3.1.1 Místní rejstřík (`searchIndex`, `src/guard/photoindex.mjs:32`)

Data: `src/guard/photo-index.json.gz` vedle modulu, pole záznamů `[title, width, height, tags, desc]` (štítky oddělené `|`); vyrábí ho `tools/photo-index.mjs`. Načte se jednou; chyba čtení = prázdný seznam a `searchIndex` vrací `[]`. `words(s)`: NFD bez diakritiky, malá písmena, shody `[a-z]{2,}`, bez duplicit, bez `STOP`, pak `stem`. Obrácený index slovo → (fotka → váha): název bez `(Unsplash…` a přípony váha 1, štítky 0.9, popis 0.6, platí nejvyšší.

Dotaz může být česky nebo slovensky: `toEnglish(query)` (`src/guard/photoindex.mjs:21` «export function toEnglish(query) {») porovná začátek každého slova bez háčků se slovníkem `CZ` („kavarn“ → „cafe“, „truhl“ → „carpentry“) a výplň („na“, „míru“, „domácí“, „čerstvý“) vynechá; bez jediné shody vrátí dotaz beze změny. Stejně ho překládá i `search` v `photos.mjs`, takže platí i pro hledání na síti. Důvod: 25. 12. 2026 model hledal „espresso kava“ a dostal slovinskou ledovou kávu.
Fotka, která v názvu nebo štítcích jmenuje něco z `OTHER` (telefon, notebook, cedule, kočka, auto…) a dotaz to nechtěl, má skóre × 0,6: „Tinder, book and croissant“ vyhrávala dotaz na pečivo. U dotazů, které se netýkají jídla (`EATING`), platí totéž pro jídlo (`EATS`); snímky na bílém pozadí mají × 0,6 vždy.

```js
const STOP = new Set('a an the of in on at and or with for by to from is are its it this that photo photos image picture pictures view detail close closeup up small big old new nice beautiful modern cozy warm professional real custom people person homemade handmade fresh delicious tasty local traditional happy quality best luxury elegant rustic natural bright dark light web website real estate online'.split(' '));
// slova, která modely píšou, a jak totéž pojmenovali autoři fotek
const SAME = { carpentry: 'carpenter woodworking', carpenter: 'carpentry woodworking', woodworking: 'carpentry carpenter', workshop: 'workbench tools', joinery: 'carpentry woodworking', furniture: 'table chair sofa', wooden: 'wood', wood: 'wooden timber', timber: 'wood lumber', cafe: 'coffee coffeehouse', coffeehouse: 'cafe coffee', barista: 'coffee cafe', espresso: 'coffee', cappuccino: 'coffee', latte: 'coffee', bakery: 'bread pastry baking', pastry: 'croissant cake dessert', pastries: 'croissant cake bakery', bread: 'bakery loaf', cake: 'dessert', restaurant: 'dining food table', food: 'dish meal', meal: 'food dish', gym: 'fitness exercise', fitness: 'gym exercise', workout: 'fitness gym', hair: 'barber hairdresser', hairdresser: 'barber hair', barber: 'hairdresser barbershop beard razor', barbershop: 'barber', tattoo: 'tattooed', grooming: 'dog', garden: 'plant flower', gardening: 'garden plant', florist: 'flower bouquet', flower: 'bouquet', office: 'desk computer', desk: 'office workspace', workspace: 'desk office', computer: 'laptop', laptop: 'computer desk', hotel: 'bedroom room', bedroom: 'bed', kitchen: 'cooking', car: 'automobile', automobile: 'car', garage: 'car', bike: 'bicycle', bicycle: 'bike cycling', cycling: 'bicycle', mountain: 'hiking', hiking: 'mountain trail', forest: 'tree', dog: 'puppy', cat: 'kitten', wedding: 'bride', concert: 'music stage', music: 'guitar concert', yoga: 'meditation', spa: 'massage candle', beer: 'brewery bar', brewery: 'beer', wine: 'vineyard', construction: 'building scaffolding', builder: 'construction', house: 'home architecture', home: 'house interior', tailor: 'sewing fabric', sewing: 'fabric thread', book: 'library reading', bookstore: 'book library', library: 'book', school: 'classroom book', child: 'kid', kid: 'child', doctor: 'medical hospital', dentist: 'medical', ceramic: 'pottery', pottery: 'ceramic clay', jewelry: 'jewellery ring', tool: 'hammer', lake: 'water', river: 'water', farm: 'field agriculture', vegetable: 'food market', fruit: 'food market', ice: 'icecream', tea: 'teapot cup' };
// samo o sobě neříká, o čem web je: „barber shop“ bez holiče nechceme, holiče bez obchodu ano
const LOOSE = new Set('shop store studio room office table interior exterior background texture outdoor indoor service equipment product business work making cup repair'.split(' '));
const stem = (w) => w === 'woods' ? 'forest' : w.length > 4 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 4 && /(sh|ch|x|ss)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w) ? w.slice(0, -1) : w;
export const words = (s) => [...new Set(String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z]{2,}/g) || [])].filter((w) => !STOP.has(w)).map(stem);
```

Skórování (`src/guard/photoindex.mjs:35`): `idf(w) = ln(1 + N/n)` (0, když slovo není). Pro každé slovo dotazu: fotka dostane `váha × idf(w)`; pro příbuzná slova z `SAME[w]` `váha × 0.55 × min(idf(s), idf(w) || 9)`, bere se maximum. `score` se sčítá, `hit` +1 za přímou shodu, jinak +0.7. Zůstanou jen fotky obsahující některé hlavní slovo (slova mimo `LOOSE`, jinak všechna) nebo jeho příbuzné. Výsledek = `score × (0.35 + 0.65 × hit/počet slov) × (tvar sedí ? 1 : 0.45) × (0.7, když název nebo štítky obsahují `men|women|man|woman|portrait|girl|boy|people` a dotaz o lidi nežádá, jinak 1) × (0.92 + náhoda × 0.16)`. Tvar: `wide` k > 1.2, `tall` k < 0.85, `square` 0.6 < k < 1.6. Seřazeno sestupně, nejvýš 24. Záznam výsledku: `{ url, title (název + 4 štítky), width, height, local: true, foreign_landing_url (stránka souboru na Commons), license: 'cc0' }`. `url` (`commonsUrl`, `src/guard/photoindex.mjs:26`) je z MD5 názvu s podtržítky; širší než 1920 px → náhled `…/thumb/<a>/<ab>/<název>/1920px-<název>`, jinak originál.

### 3.2 `site_start`

Schéma (`src/guard/photos.mjs:161`):

| Parametr | Typ | Popis |
|---|---|---|
| `about` | string, povinný | co web je a jeho nálada, jedna věta |
| `photos` | string, povinný | max 6 záznamů `slovo:počet:tvar`, první je hlavní fotka |
| `theme` | `light` \| `dark`, volitelný | výchozí `light` |
| `folder` | string, volitelný | podsložka, nutná, když projekt už má jiné soubory |

Postup (`src/guard/photos.mjs:167`):
1. Složka musí být v projektu. Jinak `folder must be inside the project.`.
2. Když `about` odpovídá `APP` a zároveň neodpovídá `PLACE`, vrátí se `APP_GUIDE` bez zápisu souborů (`src/guard/photos.mjs:155` «const APP =»):

```js
const APP = /\b(calculator|kalkula[cč]k\w*|to-?do|task list|converter|p[rř]evodn[ií]k|timer|stopwatch|pomodoro|dashboard|admin|editor|notes app|tracker|generator|chat app|quiz|kv[ií]z|(web )?app(lication)?|aplikace|tool)\b/i, PLACE = /\b(landing|company|shop|studio|agency|caf[eé]|restaurant|firm\w*|portfolio|website for|web pro|page for|promot\w*|present\w*)\b/i;
```
3. Fotky: `getPhotos` (3.1). Chyba → poznámka `Photos are not available (…): use "open-type" and no images.`
4. Pár písem `pickPair(about)` a povaha `pickCharacter(about)` (3.2.2), barvy z fotek, a když žádné nejsou, náhradní paleta z hodnoty `about` (`palette([{hue: 60, bins: [[(about.length * 47) % 260, 1, 0.1]]}])`).
Náhradní paleta tedy má neutrály v odstínu 60 a akcent `(délka about × 47) mod 260`. Fotky jdou vždy do `<folder>/images`.
5. Vytvoření složky a zápis `site.css` (`free`, `flag: 'wx'`, případně `site-2.css`) obsahem `baseCss({colors, font: fontCss(pair), character})` (`src/guard/photos.mjs:175`).
6. Výstup: `Written: <cesta>.css (<light|dark>, fonts <display> + <body>)`, řádky fotek `<cesta> WxH; shows: …`, poznámky, a pokud je fotek 1–2, věta `A site needs about 3 photos: call \`photos\` once for 2 more details (other, simpler words) before writing the page.`, pak `Public domain photos, no credit needed. Paths in HTML are relative to index.html. Real alt text, width and height on each.`, prázdný řádek a `guide(...)` (3.2.1).

Popis nástroje (`src/guard/photos.mjs:166` «description: 'Start a NEW website»), doslova:

```
Start a NEW website (landing page, café, shop, company, portfolio, event…): puts real free photos into the project and writes a finished stylesheet with colours taken from the photos, a fitting font pair and ready components (openings, sections, price rows, forms, buttons). Then you write index.html using its classes. Call it once, before writing any HTML, when the user has no design of their own. Not for existing projects, games or web apps and tools (calculator, to-do, converter, dashboard).
```

Popisy parametrů: `about` = `What the site is and its mood, one sentence`; `photos` = `Photos to find, at most 6 entries separated by ";", each "words:count:shape" in simple English, the opening photo first, then 2-4 details. Example: "coffee shop interior:1:wide; espresso machine:1; latte art:1:tall; bakery croissant:1"`; `theme` = `light (default) or dark when the place or mood is dark`; `folder` = `Subfolder for the new site; needed when the project folder already has other files in it`.

#### 3.2.1 Text pro model: `guide` (`src/guard/sitebase.mjs:118`)

Začíná `How to use ${css} (write index.html now, in one write call):` a končí `- Want something the base lacks? Add it at the end of ${css} using its variables.`. Délka se souborem `site.css` je 2618–2619 znaků podle povahy (povaha mění jen jméno doporučeného úvodu). Obsahuje pravidla: `<link rel="stylesheet" href="${css}">`, `<html lang>` podle jazyka uživatele, viewport meta, hlavičku `<header class="top">`, tři úvodní varianty (`open-split`, `open-photo`, `open-type`), 5–8 `<section id>` s různými rozvrženími (`side`, `half tint`, `strong half`, `photos` se 2–4 obrázky), seznamy `rows`/`rows columns`, mapu OpenStreetMap (`iframe class="map"`), formulář s `<script>` (`form.outerHTML = '<p class="done">…</p>'`), větu „These are stock photos, not pictures of this business“ a požadavek „150-300 lines of HTML.“.

APP_GUIDE (`src/guard/photos.mjs:156` «export const APP_GUIDE =», 961 znaků) začíná `Nothing was written: this is an app people use, so it needs no photos and no landing page sections.` a končí `Controls at least 44 px high, and the layout works at 375 px width.`.

#### 3.2.2 Výběr písem a povahy, soubor stylů

`pickPair(about)` (`src/guard/fontpairs.mjs:321` «export function pickPair(brief)»): slova = malá písmena bez diakritiky, dělit na `[^a-z0-9]+`, jen délky > 1. Skóre páru = počet slov popisu, která jsou „stejná“ s některým slovem `mood`: shodná, nebo kratší z nich má ≥ 4 znaky a shoduje se prvních `max(4, n−2)` znaků. Řazení: vyšší skóre, pak menší otisk FNV-1a (start 2166136261, násobitel 16777619) z normalizovaného popisu + `id`.

| id | mood (slova pro shodu) | display | dw | body | bw | tracking | leading | size |
|---|---|---|---|---|---|---|---|---|
| pivovar | řemeslo, pivovar, pražírna, dílna, poctivost / craft, brewery, roastery, workshop | Alumni Sans | 700 | Commissioner | 400;600 | -0.01em | 0.95 | 1.25 |
| etiketa | kavárna, pekárna, obchod, potraviny, hravá klasika / cafe, bakery, shop, food, warm | Young Serif | 400 | Afacad | 400;600 | -0.015em | 1.05 | 1 |
| kniha | knihovna, nakladatelství, škola, historie, muzeum / library, publisher, museum, history | Brygada 1918 | 600 | Brygada 1918 | 400;600 | -0.015em | 1.08 | 1.05 |
| noviny | zprávy, magazín, blog, dlouhé texty / news, magazine, blog, long reading | Faustina | 700 | Libre Franklin | 400;600 | -0.02em | 1.05 | 0.95 |
| galerie | galerie, umění, výstava, festival, móda / gallery, art, exhibition, fashion | Familjen Grotesk | 600 | Familjen Grotesk | 400;600 | -0.03em | 1 | 1 |
| plakat | koncert, festival, sport, akce, kampaň / concert, sport, event, campaign, bold | League Gothic | 400 | Archivo | 400;600 | 0 | 0.9 | 1.5 |
| stadion | fitness, klub, závody, auto-moto / gym, team, racing, cars | Sofia Sans Extra Condensed | 800 | Sofia Sans | 400;600 | -0.005em | 0.9 | 1.4 |
| technik | IT služby, servis, průmysl, strojírna, elektro / IT services, industry, engineering, repair | Barlow Condensed | 600 | Barlow | 400;600 | -0.005em | 1 | 1.2 |
| panel | dashboard, administrace, data, nástroj / dashboard, admin, data, tool | Schibsted Grotesk | 600 | Schibsted Grotesk | 400;500;600 | -0.015em | 1.15 | 0.8 |
| produkt | aplikace, SaaS, startup, produkt / app, saas, startup, product | Golos Text | 600 | Golos Text | 400;500 | -0.025em | 1.08 | 0.95 |
| terminal | vývojáři, open source, CLI, API, hacker / developers, open source, api | Sometype Mono | 600 | Hanken Grotesk | 400;600 | -0.04em | 1.1 | 0.85 |
| hra | hra, retro, arkáda, pixel / game, retro, arcade, pixel | Pixelify Sans | 600 | Chakra Petch | 400;600 | 0 | 1.05 | 1.1 |
| scifi | sci-fi hra, vesmír, kyber / sci-fi, space, cyber | Tektur | 700 | Sofia Sans | 400;600 | -0.01em | 1.02 | 1 |
| horor | horor, fantasy, temná hra, středověk / horror, fantasy, dark, medieval | Grenze Gotisch | 600 | Grenze | 400;600 | 0 | 0.95 | 1.35 |
| deti | děti, školka, hračky, kroužek, zábava / kids, kindergarten, toys, fun | Grandstander | 700 | Afacad | 400;600 | -0.01em | 1.05 | 1 |
| zdravi | lékař, zdraví, péče, poradna, přístupnost / doctor, health, care, accessibility | Atkinson Hyperlegible Next | 700 | Atkinson Hyperlegible Next | 400;600 | -0.02em | 1.1 | 0.95 |
| finance | finance, banka, právník, pojištění, poradenství / finance, bank, lawyer, insurance | Gelasio | 600 | Public Sans | 400;600 | -0.02em | 1.1 | 0.95 |
| hotel | hotel, restaurace, víno, svatba, luxus / hotel, restaurant, wine, wedding, luxury | Bodoni Moda | 500 | Jost | 400;600 | -0.02em | 1.02 | 1.1 |
| priroda | příroda, zahrada, farma, turistika, ekologie / nature, garden, farm, hiking, eco | Alegreya | 700 | Alegreya Sans | 400;500;700 | -0.01em | 1.02 | 1.1 |
| mesto | město, úřad, obec, doprava, instituce / city, municipality, transport, institution | Encode Sans Condensed | 700 | Source Sans 3 | 400;600 | -0.01em | 1.05 | 1.1 |
| studio | portfolio, designér, architekt, studio, agentura / portfolio, designer, architect, studio, agency | Special Gothic Expanded One | 400 | Special Gothic | 400;600 | -0.02em | 1 | 0.8 |
| atelier | fotograf, keramika, řemeslný ateliér, osobní web / photographer, ceramics, atelier, personal | Petrona | 500 | Red Hat Text | 400;600 | -0.025em | 1.05 | 1.05 |
| slab | dřevo, truhlář, stavba, hospoda, venkov / wood, carpenter, construction, pub, rustic | Hepta Slab | 700 | Asap | 400;600 | -0.025em | 1.05 | 0.85 |
| hudba | hudba, klub, dj, label, noční život / music, club, dj, label, night | Dela Gothic One | 400 | Host Grotesk | 400;600 | -0.02em | 0.95 | 0.9 |
| veda | věda, výzkum, univerzita, dokumentace / science, research, university, docs | STIX Two Text | 600 | Source Sans 3 | 400;600 | -0.015em | 1.1 | 1 |
| eshop | e-shop, móda pro mladé, streetwear, kosmetika / shop, streetwear, beauty | Gabarito | 700 | Gabarito | 400;500 | -0.025em | 1.02 | 1 |

`fontCss(p)` (`src/guard/fontpairs.mjs:325`): váhy těla = `bw` (a `dw`, když je `display === body`), seřazené; odkaz `https://fonts.googleapis.com/css2?family=<display>[:wght@dw, ne pro 400]&family=<body>:wght@<váhy>&display=swap`; `display`/`body` = `"<rodina>", sans-serif`; `weight` = dw; `lh1` = leading; `h3` = 1.35·size rem; `name` = 1.6·size rem; `h1` = `clamp(2.6·size rem, 6·size vw, 5.25·size rem)`; `h2` = `clamp(1.8·size rem, 3.4·size vw, 2.9·size rem)` (rem na 2 desetinná místa, vw na 1).

`pickCharacter(about)` (`src/guard/sitebase.mjs:29`): FNV-1a otisk popisu (bez normalizace) modulo 4 vybere z `split, frame, poster, soft`.

Povahy a základní styl (`src/guard/sitebase.mjs:5` «export const CHARACTERS»), doslova (`${…}` doplní `colors` s `; ` rozloženými na řádky, `font` a CSS povahy):

```js
export const CHARACTERS = {
  split: { opening: 'open-split', css: '' },
  frame: { opening: 'open-photo', css: `
/* character: frame */
.top { flex-direction: column; justify-content: center; text-align: center; padding-block: 1.75rem 1.1rem; position: static; } .name { font-size: 2.4rem; } .top nav { justify-content: center; }
.open-photo { margin: 0 var(--edge); } .open-photo > div { margin: 0 auto; max-width: 44rem; border-radius: var(--radius) var(--radius) 0 0; }
.side { grid-template-columns: minmax(0, 1fr); gap: 1.5rem; } .side > h2 { border-bottom: 3px solid var(--ink); padding-bottom: .8rem; margin: 0; } .tint { margin-inline: var(--edge); padding-inline: clamp(1.25rem, 4vw, 4rem); } .tint + .tint:not(.tint + .tint + .tint) { background: var(--surface); margin-top: 1rem; }
.photos { padding-inline: var(--edge); } .photos img:nth-child(n of img) { grid-column: span 6; } .photos img:only-of-type { grid-column: 1 / -1; } .photos > :not(img, figure) { padding-inline: 0; }
` },
  poster: { opening: 'open-type', css: `
/* character: poster */
:root { --radius: 0px; } .top { border-bottom: 3px solid var(--ink); } h2 { font-size: clamp(2.1rem, 4.4vw, 3.75rem); line-height: 1; }
.open-type { background: var(--accent); color: var(--on-accent); padding-bottom: clamp(2.5rem, 5vw, 5rem); } .open-type .lead { color: inherit; } .open-type .button { background: var(--on-accent); color: var(--accent); border-color: var(--on-accent); } .open-type .button:is(.quiet, .outline, .secondary, .ghost), .open-type .actions .button + .button:not(.primary) { background: transparent; color: var(--on-accent); }
.strong { background: var(--accent); color: var(--on-accent); } .strong .button { background: var(--on-accent); color: var(--accent); border-color: var(--on-accent); }
.rows li { border-top: 2px solid var(--ink); font-size: 1.2rem; } .strong .rows li { border-color: currentColor; } .side { grid-template-columns: minmax(0, 8fr) minmax(0, 4fr); } .side > h2 { grid-column: 2; grid-row: 1; text-align: right; }
` },
  soft: { opening: 'open-split', css: `
/* character: soft */
:root { --radius: 18px; } .top { border: 0; padding-block: 1.4rem; } .button { border-radius: 999px; padding-inline: 1.8rem; } input, select, textarea { border-radius: 10px; }
.open-split { grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); padding: 0 var(--edge); min-height: min(74vh, 42rem); } .open-split > div { align-self: center; padding: 2rem clamp(1.5rem, 4vw, 4rem) 2rem 0; } .open-split > img { border-radius: var(--radius); } .open-split > img:first-child { order: 2; }
.tint, .strong { margin-inline: var(--edge); border-radius: calc(var(--radius) * 1.5); padding-inline: clamp(1.25rem, 4vw, 4rem); } .tint + .strong, .strong + .tint { margin-top: 1rem; } .tint + .tint:not(.tint + .tint + .tint) { background: var(--surface); margin-top: 1rem; }
.photos { padding-inline: var(--edge); } .photos > :not(img, figure) { padding-inline: 0; } .photos img { border-radius: var(--radius); } .side { grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); }
` },
};
export const pickCharacter = (about) => { const k = Object.keys(CHARACTERS); return k[[...String(about)].reduce((h, c) => Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0, 2166136261) % k.length]; };
export const baseCss = ({ colors, font, character = 'split' }) => `/* Base from czek-ai. Change it freely: it is your stylesheet now. Colours come from the photos. */
@import url("${font.link}");
:root {
  ${colors.replace(/; /g, ';\n  ')}
  --font-display: ${font.display}; --font-body: ${font.body};
  --radius: 4px; --gap: clamp(1.25rem, 3vw, 2.5rem); --edge: clamp(1.25rem, 5vw, 5rem); --space: clamp(4rem, 9vw, 8rem);
}
*, *::before, *::after { box-sizing: border-box; }
html { scroll-behavior: smooth; scroll-padding-top: 5rem; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 400 1.0625rem/1.6 var(--font-body); -webkit-font-smoothing: antialiased; }
h1, h2, h3, .name { font-family: var(--font-display); font-weight: ${font.weight}; text-wrap: balance; margin: 0; }
h1 { font-size: ${font.h1}; line-height: ${font.lh1}; letter-spacing: ${font.tracking}; }
h2 { font-size: ${font.h2}; line-height: 1.1; letter-spacing: ${font.tracking}; margin-bottom: 1.5rem; }
h3 { font-size: ${font.h3}; line-height: 1.25; }
p { margin: 0 0 1rem; max-width: 62ch; text-wrap: pretty; }
img { display: block; max-width: 100%; height: auto; }
a { color: inherit; text-underline-offset: .2em; }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
.lead { font-size: 1.25rem; line-height: 1.5; color: var(--muted); }
small { font-size: .9375rem; } .small { font-size: .9375rem; color: var(--muted); }

/* top bar */
.top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .5rem 2rem; padding: 1rem var(--edge); border-bottom: 1px solid var(--line); background: var(--bg); position: sticky; top: 0; z-index: 5; }
.name { font-size: ${font.name}; text-decoration: none; }
.top nav { display: flex; align-items: center; flex-wrap: wrap; gap: .25rem 1.5rem; }
.top nav a:not(.button) { text-decoration: none; padding: .4rem 0; border-bottom: 2px solid transparent; }
.top nav a:not(.button):hover { border-color: var(--accent); }

/* buttons */
.button { display: inline-block; padding: .8rem 1.5rem; border: 2px solid var(--accent); border-radius: var(--radius); background: var(--accent); color: var(--on-accent); font: 600 1.0625rem/1.2 var(--font-body); text-decoration: none; cursor: pointer; transition: filter .15s, background .15s; }
.button:hover { filter: brightness(1.12); } .button:active { filter: brightness(.92); } .button[disabled] { opacity: .5; cursor: default; }
.button:is(.quiet, .outline, .secondary, .ghost), .actions .button + .button:not(.primary) { background: transparent; color: var(--accent); }
.actions { display: flex; flex-wrap: wrap; gap: .75rem; margin-top: 2rem; }

/* openings: pick one */
.open-split { display: grid; grid-template-columns: minmax(0, 6fr) minmax(0, 6fr); min-height: min(80vh, 46rem); }
.open-split > div { align-self: end; padding: var(--space) var(--edge) clamp(2.5rem, 5vw, 4.5rem); }
.open-split > img { width: 100%; height: 100%; object-fit: cover; }
.open-photo { position: relative; display: grid; align-items: end; min-height: min(86vh, 50rem); }
.open-photo > img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.open-photo > div { position: relative; z-index: 1; background: var(--bg); padding: clamp(1.75rem, 4vw, 3.5rem) var(--edge); max-width: 46rem; border-radius: 0 var(--radius) 0 0; }
.open-type { padding: var(--space) var(--edge) var(--gap); }
.open-type h1 { font-size: clamp(3.25rem, min(11vw, 15svh), 9.5rem); max-width: 14ch; }
.open-type + img, .wide { width: 100%; max-height: 38rem; object-fit: cover; }
h1 + p { margin-top: 1.25rem; } * + h1 { margin-top: .3em; }

/* sections: change the kind from one to the next */
section { padding: var(--space) var(--edge); }
.open-split, .open-photo { padding: 0; } .tint { background: var(--surface); } .tint + .tint:not(.tint + .tint + .tint) { background: var(--bg); }
:is(body, main):not(:has(.tint, .strong)) > section:nth-of-type(3n):not(.photos, [class*=open-]) { background: var(--surface); }
.strong { background: var(--ink); color: var(--bg); } .strong .small, .strong .lead, .strong small { color: inherit; opacity: .8; } .strong .button { background: var(--bg); color: var(--ink); border-color: var(--bg); } .strong .button:is(.quiet, .outline, .secondary, .ghost), .strong .actions .button + .button:not(.primary) { background: transparent; color: inherit; border-color: currentColor; }
.side { display: grid; grid-template-columns: minmax(0, 4fr) minmax(0, 8fr); gap: var(--gap); }
.half { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--gap); align-items: start; }
.half > img, .half > figure img { width: 100%; height: 100%; max-height: 44rem; object-fit: cover; border-radius: var(--radius); }
.flip > :first-child:not(h2) { order: 2; } .half > .columns, .side > .columns { grid-column: 1 / -1; }
.photos { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: .75rem; padding-inline: 0; }
.photos img { width: 100%; height: clamp(14rem, 34vw, 30rem); object-fit: cover; grid-column: span 5; } .photos img:nth-child(4n + 1 of img), .photos img:nth-child(4n of img) { grid-column: span 7; } .photos img:only-of-type { grid-column: 1 / -1; }
.photos:has(> img:nth-of-type(3):last-of-type) img:nth-child(n of img) { grid-column: span 4; }
.photos > :not(img, figure) { grid-column: 1 / -1; padding-inline: var(--edge); } .photos > :is(figure, div:has(> img)) { margin: 0; padding: 0; grid-column: span 6; } .photos > :is(figure, div) img { grid-column: auto; } .photos > div > img + * { margin-top: .75rem; } .photos figcaption { padding: .6rem 0 0; font-size: .9375rem; color: var(--muted); }


.side > .map, .side > iframe { grid-column: 1 / -1; } .photos:has(> figure, > div > img) { padding-inline: var(--edge); } section .photos.photos { padding-inline: 0; }
/* lists: prices, hours, programme, contact */
.rows, .rows ul, .columns ul { list-style: none; margin: 0; padding: 0; }
.rows li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: .1rem 1.5rem; padding: .9rem 0; border-top: 1px solid var(--line); }
.rows li > :last-child:not(:only-child) { font-variant-numeric: tabular-nums; } .rows b { font-weight: 600; } .rows small { grid-column: 1 / -1; color: var(--muted); font-size: .9375rem; }
.columns { columns: 2; column-gap: var(--gap); } .columns li { break-inside: avoid; } .columns h3 { break-after: avoid; margin-bottom: .6rem; } .columns ul + h3 { margin-top: 2rem; }
.columns:has(> div + div) > div { break-inside: avoid; padding-bottom: 2rem; } .columns > div > h3:first-child { margin-top: 0; } p + .columns { margin-top: 2.25rem; }
.rows + h3, .columns + h3 { margin-top: 2.5rem; } h3 + .rows { margin-top: .75rem; } h3 + form, .rows + form { margin-top: 1.25rem; }

/* forms */
form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1.1rem var(--gap); max-width: 46rem; }
label { display: grid; gap: .35rem; font-weight: 600; } .full, form > .button, form > p { grid-column: 1 / -1; } form > .button { justify-self: start; }
input, select, textarea { width: 100%; padding: .75rem .85rem; border: 1px solid var(--muted); border-radius: var(--radius); background: var(--bg); color: var(--ink); font: inherit; font-weight: 400; }
textarea { min-height: 7rem; resize: vertical; } input:user-invalid, select:user-invalid { border-color: #b3261e; border-width: 2px; }
.done { padding: 1.25rem 1.5rem; border: 2px solid var(--accent); border-radius: var(--radius); font-weight: 600; }
.map { width: 100%; height: 24rem; border: 0; border-radius: var(--radius); background: var(--surface); }

footer { display: flex; flex-wrap: wrap; gap: 1rem 3rem; justify-content: space-between; padding: 2.5rem var(--edge); border-top: 1px solid var(--line); font-size: .9375rem; color: var(--muted); }

${CHARACTERS[character].css}
@media (max-width: 52rem) {
  .open-split, .side, .half, form { grid-template-columns: minmax(0, 1fr); } .open-split > img { order: -1; height: 46vh; } .open-split > div { padding-block: 2rem 3rem; }
  .flip > :first-child, .side > h2 { order: 0; grid-column: auto; grid-row: auto; text-align: left; } .tint { margin-inline: 0; } .open-photo { margin: 0; }
  .open-split { padding: 0; } .open-split > div { padding-inline: var(--edge); } .open-split > img { border-radius: 0; } .columns { columns: 1; } .photos img, .photos img:nth-child(n of img), .photos:has(> img:nth-of-type(3):last-of-type) img:nth-child(n of img), .photos > :is(figure, div:has(> img)) { grid-column: span 12; } .photos img { height: 60vw; } .open-photo { padding-top: 52vh; min-height: 0; } .open-photo > img { height: 56vh; bottom: auto; }
}
@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } * { transition: none !important; } }
`;
```

### 3.3 `game_start`

Schéma (`src/guard/game.mjs:48`): `view` enum `first|top|side` (povinný), `folder` (volitelný).

Popis (`src/guard/game.mjs:47` «description: 'Start a NEW browser game»), doslova:

```
Start a NEW browser game (maze, horror, escape, collecting, shooter from above, platformer, first person 3D): writes game-base.js with a finished engine - first-person, top and side view, light and shadows, collisions, random mazes, enemies that find their way, sound, touch, start/pause/win/lose screens - and returns a short guide. Then you write only the HTML file with the rules, map and theme. Call it once before writing code. Not for existing games, board or card games, quizzes, or when the user names another engine.
```

Parametry: `view` = `first = first person 3D (best for horror, mazes, exploring), top = from above, side = platformer`; `folder` = `Subfolder for the game; needed when the project folder already has other files in it`.

Postup (`src/guard/game.mjs:52`):
1. Složka uvnitř projektu, vytvoří se (`mkdirSync recursive`).
2. Zkopíruje se `gamebase.js` jako `game-base.js` s `flag: 'wx'` (existující soubor se nepřepíše).
3. `view` mimo enum → `top`.
4. Výstup: `Ready: <cesta>/game-base.js. Write the HTML file into the same folder.` + guide.

Guide (`gameGuide(view)`, `src/guard/game.mjs:7`, 3994–3996 znaků) začíná `How to use it (write the HTML file now, in one write call; do not rewrite or read game-base.js):` a končí `- Make it this game and not a sample: own names, story lines, colours and textures of the place, 2-3 mechanics of its own (…). Usually 80-200 lines.`. Obsahuje kostru `Game.start({ title, intro, view, colors, wallTexture, dark, ambience, map, legend, player, setup, onTouch, onSpotted, update, hud, winText, loseText })`.

Engine (`src/guard/gamebase.js`, `window.Game`, řádek 280): `start`, `maze`, `arena`, `sound`, `art`, `texture`, `rnd`, `pick`, `clamp`, `lerp`. Klíčové konstanty:
- `maze(w=21, h=15, {loops: 0.1, rooms: 2})` (`src/guard/gamebase.js:52`, `:55`, `:56`), `arena(w=24, h=16, n=14)` (`:60`).
- Hráč (`src/guard/gamebase.js:160`): `speed` 6 v side, jinak 2.7; `run` 1.7; `light` 5.5; `hp` 1; `jump` 11; `gravity` 26; `r` 0.24 top, 0.3 jinde.
- Věci (`src/guard/gamebase.js:137`): `size` 0.7, `glow` true, `r` 0.45.
- Nepřátelé (`src/guard/gamebase.js:138`): `size` 1, `speed` 1.7, `sense` 7, `r` 0.28, `hp` 1, `damage` 1; `ai` `patrol` v side, jinak `hunt`.
- Hledání (`src/guard/gamebase.js:204`, jen `ai` `hunt`): `aware` když `d < sense` a vidí hráče, nebo `d < sense·0.45`, nebo hráč běží a je v dosahu `sense·1.3` krokům. Ztráta po 5 s (`src/guard/gamebase.js:205` «e.lost = 5;»).
- Konec hry (`src/guard/gamebase.js:149`): `finish` odloží obrazovku o 700 ms (`lose`) nebo 300 ms (`win`).
- Tlumení zvuků (`src/guard/gamebase.js:107`): `heart` 600 ms, `growl` 900, `step` 220, `hurt` 300, `locked` 300 (`quiet`). Výchozí 50 ms.
- Plátno: hustota `min(2, devicePixelRatio || 1)`. Pomocná bitmapa pro pohled `first`: měřítko `min(1, 640/W)`, nejméně 160 × 120 (`src/guard/gamebase.js:123` «const k = Math.min(1, 640 / W);»).
- Velikost buňky v `top`/`side`: `max(26, min(W, H) / zoom)` px; `zoom` z `o.zoom`, jinak 10 (side), 11 (`dark: false`), 8 (tma) (`src/guard/gamebase.js:219` «const scale = () => Math.max(26»).
- Srdce: `n` = vzdálenost nejbližšího nepřítele (nekonečno v `side` nebo při explicitním nepravdivém `enemySound`); `n < 7` → `heart(0.45 × (1 − n/8))`, další za `0.35 + n × 0.13` s (`src/guard/gamebase.js:214` «const n = view === 'side' ||»).
- Výběr přízraku podle názvu: otisk `h = (h·31 + kód znaku) >>> 0` od 7, `h % 4` z `['ghost','skull','spider','stalker']` (`src/guard/gamebase.js:111`).
- Jazyk UI podle `<html lang>`, jinak `en`; texty `cs` / `en` v `src/guard/gamebase.js:100`.
- Chyba v pravidlech hry se zachytí `safe()` a jednou se vypíše do konzole (`src/guard/gamebase.js:105`); hra běží dál.

### 3.4 `clone_site`

Schéma (`src/guard/clonesite.mjs:292`): `url` (`Full http(s) address of the page to copy.`), `width` number volitelný (výchozí 1440), `mobile` boolean volitelný (výchozí true).

Popis (`src/guard/clonesite.mjs:276` «'Make a faithful local copy of a live website», 924 znaků) začíná `Make a faithful local copy of a live website to use as a design reference (1:1 layout, typography, colors, spacing).` a končí `Only for study and for sites the user owns or may copy; keep the user's own text and images in the result.` Popisy parametrů `width`: `Desktop viewport width in px (default 1440).`, `mobile`: `Also capture a 390 px mobile screenshot (default true).`

Postup `cloneSite` (`src/guard/clonesite.mjs:141`):
1. Nečitelná adresa → `Neplatná adresa: <url>`; protokol jiný než `http:`/`https:` → `Jen adresy http:// a https://`.
2. Domény Frameru (`framer.com|website|app|ai|media|photos|wiki`, `framerusercontent.com`) se odmítnou s chybou `Weby a šablony na Frameru clone_site nekopíruje…` (`:147`).
3. Prohlížeč: `CZEK_CLONE_BROWSER`, pak `AGENT_BROWSER_EXECUTABLE_PATH`, pak instalovaná Chrome nebo Edge (`findBrowser`, `:19`). Bez něj `Nenašel jsem Chrome ani Edge (nastav CZEK_CLONE_BROWSER na cestu k prohlížeči).`.
4. Šířka `max(320, min(2560, Number(width) || 1440))`. `host` = jméno serveru se znaky mimo `[a-z0-9.-]` nahrazenými `_`, nejvýš 60, prázdné → `site`. Složka `<projekt>/.czek/clone/<host>/`, smaže se předchozí obsah. Profil v `os.tmpdir()/czek-clone-*`.
5. Spuštění: `--headless=new --remote-debugging-port=0 --no-first-run --no-default-browser-check --disable-gpu --hide-scrollbars --mute-audio --disable-extensions about:blank`; port se čte z `DevToolsActivePort`, 100 pokusů × 150 ms (max 15 s), jinak `Prohlížeč nenaběhl (DevToolsActivePort).`; zrušení při čekání → `Zrušeno`. Chyba navigace → `Stránku se nepodařilo načíst (<errorText>): <url>`. CDP volání má výchozí limit 30000 ms (`<metoda>: časový limit`), čtení stránky, scroll a snímky 60000 ms, tělo odpovědi 15000 ms.
6. Emulace: UA bez `HeadlessChrome`, viewport `width × 900`, `deviceScaleFactor` 1.
7. Čeká se na `Page.loadEventFired`, max 35000 ms; pak na klid sítě (žádný požadavek 900 ms, max 12000 ms); pak scroll po 500 px s pauzou 120 ms (max 30000 px), návrat nahoru, 400 ms; pak znovu klid sítě 700 ms, max 8000 ms.
8. HTTP status hlavního dokumentu ≥ 400 → chyba `Server vrátil HTTP …`.
9. `EXTRACT` (`clonesite.mjs:56`) projde nejvýš 5000 prvků bez `display:none` a vrátí design tokeny (chyba → `Čtení stránky selhalo: …`; nejčetnější: text 10, pozadí 10, okraje 6, písma 6, velikosti 14, váhy 6, výšky řádků 8, prostrkání 5, rádiusy 6, stíny 6, rozestupy 14, mezery 6; nejvýš 30 media queries, 30 `@font-face`, 30 nadpisů, 12 tlačítek, 20 odkazů): barvy textu, pozadí, ohraničení (top 10, 10, 6), písma, velikosti, váhy, výšky řádků, rozestupy písmen, rádiusy, stíny, rozestupy, CSS proměnné z `:root|html|body`, media queries, `@font-face`, osnovu (max 40 prvků), nadpisy, tlačítka, obrázky (max 40), odkazy v navigaci a HTML bez `script`, `noscript`, `iframe`, `object`, `embed` a předběžných odkazů; odstraní se `onclick`, `onload`, `onerror`.
10. Soubory: stáhnou se CSS, fonty a obrázky z hotových odpovědí (max 400, typy `Stylesheet|Font|Image`, status 2xx), limit 6 MiB na soubor (`MAX_ASSET`) a 60 MiB celkem (`MAX_TOTAL`), jméno `sha1(url)[0:10].<přípona>` (adresa bez `#`, stejná jen jednou; přípona podle MIME, jinak z cesty `^[a-z0-9]{2,5}$`, jinak `bin`). CSS se přepíše přes `rewriteUrls` (`src/guard/clonesite.mjs:118`): `url(…)` mimo `data:` na lokální soubor, v CSS jinak na absolutní adresu; v HTML navíc atributy `src`, `href`, `poster`, `data-src` a `srcset` (mimo `data:`, `#`, `mailto:`, `tel:`, `javascript:`) na lokální, jinak absolutní. Do `<head>` se vloží `<meta charset="utf-8">` a komentář `<!-- kopie <url> (<datum>), skripty odstraněny, jen vzhled -->`.
11. Uloží se `offline/index.html` (odkazy přepsané na `assets/…`), `desktop.png` (výška 200–14000 px, `MAX_SHOT_H`), `page.mhtml`, `mobile.png` (390 × 844 mobilně, po 900 ms, pokud `mobile !== false`; chyba `page.mhtml` se ignoruje), `design.json` (`{url, ...design}`).

Výstup `summarize` (`clonesite.mjs:259`) je řádková zpráva: `Cloned <url> → <složka>`, `Files: offline/index.html (renders from disk, scripts removed, N local assets, X MB), page.mhtml, desktop.png, mobile.png, design.json (all tokens).`, `Title: <titul nebo -> · page <š>×<v>px · body background <barva>`, `Fonts: …` (4), `Font sizes: …` (10) ` · weights …` (5) ` · line-heights …` (4), `Text colors: …` (6), `Backgrounds: …` (6), `Borders: …` (3) ` · radii …` (4), `Shadows: …` (3), `Spacing scale (px): …` (10), `Breakpoints: …` (6), `CSS variables: N (prvních 5 jako jméno: hodnota)`, `Sections: tag "nadpis" š×v → …` (10), a `Look at <cesta>/desktop.png (and mobile.png) first, then rebuild with the exact values from design.json and the CSS in offline/assets/*.css.`. Za to se připojí FOOT: `Use this as a design reference: rebuild the layout, spacing, type and color system with your own markup and the user's real content. Do not republish the other site's text, logos, photos or brand marks, and do not deliver the scraped files as the product.` (`clonesite.mjs:280`, 257 znaků včetně dvou úvodních odřádkování).

Chyba: `clone_site failed: ${e}. Try agent-browser to open the page and read its HTML and styles instead.`.

### 3.5 `css_inspect`, `css_find`, `css_conditions`

Nástroje se registrují, když `opts.css !== false` a je `ctx.directory` (`src/guard/index.mjs:533` «if (opts.css !== false && ctx.directory)»). Parametry: `file` string, `page` number a u `css_find` `property` string; všechny bez popisu. Chyby se vyhazují jako výjimky nástroje.

Společné (`src/guard/css-tool.mjs:6`, `inspectCss`; konce řádků se předem sjednotí na `\n`, komentáře se v mapě nahradí `/**/`, `\x` se přebírá doslova):
1. Cesta musí končit `.css`, být relativní a uvnitř projektu (`CSS must be inside the project`). Chyby: `Use a project-relative .css path`, `page must be a positive integer`, `CSS source must be a file`.
2. Čte se nejvýše 512 KiB (`LIMIT = 512 * 1024`, `css-tool.mjs:5`) jedním `handle.read`; větší soubor → `CSS file exceeds 512 KiB`.
3. `cssReport` (`css-report.mjs:2`) vytvoří text `CSS-MAP 1`. Každý řádek `SOURCE LINE <n> <odsazení>RULE|AT-BEGIN|AT|DECL|TEXT|END <JSON>`. Zdrojový řádek je řádek v originálu. Závorky `(`, `[`, `{` uvnitř deklarace se nepočítají jako blok (`css-report.mjs:41`). Chyby: `Unclosed comment at line N`, `Unexpected } at line N`, `CSS nesting exceeds 100 blocks`, `Unclosed CSS block, group, or string`.
4. Stránkování: 10000 znaků na stranu. Hlavička `Authored CSS, not computed styles. Page p/N.`; `Report has only N pages` při překročení.

Nástroje:
- `css_inspect` (`file`, `page`, `css-tool.mjs:57`): `Read a local CSS file as a deterministic, source-ordered text map…`.
- `css_find` (`file`, `property`, `page`): `findDeclarations` (`css-tool.mjs:37`) vrací všechny deklarace vlastnosti včetně obalujících RULE a AT-BEGIN, výstup `CSS-DECLARATIONS 1`. Vlastnost musí odpovídat `^(?:--|-)?[a-z][a-z0-9-]*$`, jinak `Provide an exact CSS property name`. Vlastní vlastnosti (`--…`) se porovnávají citlivě, ostatní bez ohledu na velikost písmen.
- `css_conditions` (`file`, `page`): `listConditions` (`css-tool.mjs:32`) vrací řádky `AT-BEGIN "@media|@container|@supports…"`, hlavička `CSS-CONDITIONS 1`.

### 3.6 `design` (plátno FigCraft)

Schéma (`src/guard/design.mjs:59`): `action` enum `status|html|draft|commands|run|batch|inspect|screenshot|new|open|save|raw` (povinný); volitelné `html`, `widths`, `command`, `params`, `commands`, `desktop`, `mobile`, `layout`, `label`, `filter`, `id`, `ids`, `depth`, `fields`, `outline`, `scale`, `question`, `template`, `name`, `path`, `method`. Popis (`src/guard/design.mjs:44` «'Design on the czek-ai canvas: FigCraft», 2278 znaků) začíná `Design on the czek-ai canvas: FigCraft, a full Figma-like editor` a končí `Load the czek-design skill for the conventions (coordinates, auto layout, components, colours) before designing.` Nástroj se registruje, když `opts.design !== false` a je `CZEK_DESIGN_URL` nebo `opts.designUrl` (`src/guard/index.mjs:559` «if (opts.design !== false &&»). `params`, `commands`, `layout`, `ids`, `fields` se parsují z JSON (chyba `<jméno> is not valid JSON: …`); tělo požadavku nese i `dir` = adresář relace. Odpověď bez textu = `ok`. Volání: `POST <url>/<action>`; odpověď s `error` se vyhodí, nečitelná = `HTTP <stav>`.

Schéma desky (`src/guard/design.mjs:41` «const board = z.object(»): `{height: number, background: string, layers: [{name?, x, y, width, height, color, text?, size?, font?}]}`; `widths` je pole čísel, `scale` a `depth` čísla, `outline` boolean, `id` číslo nebo string, ostatní parametry jsou stringy.

Akce (`src/designMain.js`, funkce `runApi`; požadavky běží po jednom za sebou, `src/designMain.js:398` «const next = pendingApi.then»). Před každou akcí: adresář musí existovat (`project directory does not exist: …`), u `draft` se nejdřív ověří vstup, pak `ensurePanel` (chyby `FigCraft could not be downloaded (no internet?). Try again later.`, `the czek-ai OpenCode window is not open`, `the canvas did not start in time`):
- `draft` (`src/designMain.js:34` «function draftSteps(layout)»): desky `desktop` (1440 px, x 0, jméno `Desktop 1440`) a `mobile` (390 px, x 1520, `Phone 390`). Každá: `height` 200–7000, `background` `#RRGGBB`, 2–48 vrstev, aspoň jedna s textem; jinak `<deska> requires height (200–7000), a hex background and 2–48 layers including readable text`. Vrstva musí mít hex barvu a celá ležet na desce (`<deska>: each layer must fit inside the board and use a hex colour`). Vrstva s textem = `text` (`fontSize` `size` v rozsahu 8–160, jinak 20; `font` do 60 znaků), jinak `rectangle`; jméno vrstvy `name || text || 'Shape'` do 80 znaků; text nejvýš 500 znaků (`DRAFT_TEXT_LIMIT`, bez rozdělení surrogate páru; je-li prefix jen mezery, ořízne se začátek). Provede `file.new`, `command.batch`, uloží `design/<name>-<8 hex>.figcraft` (`name` = `body.name` nebo `Website concept`, 70 znaků), vytvoří náhledy. Výsledek začíná `Draft saved to <cesta>. Use these previews and the actual layout when building the page.` + JSON `{previews, pages}`.
- `run`: bez `command` chyba `command required (e.g. node.create, node.set, file.newFromTemplate); list them with action "commands"`. U `node.create` bez rodiče přidá poznámku: pro typ mimo `frame`/`section` `note: created at the top level of the page (no parent) – to put it inside a frame or section pass params.parent = its id.`; pro `frame`/`section`, jehož jméno neodpovídá `desktop|phone|mobile|tablet|page|screen|artboard` a šířka není 320, 360, 375, 390, 393, 412, 430, 768, 1024, 1280, 1366, 1440, 1536, 1920, `note: top-level frame (no parent) – if it is a section of a page frame, pass params.parent = the page frame id.`
- `batch`: bez pole kroků chyba začínající `batch needs the parameter commands = a JSON array of steps` a končící `Look up a command with action "commands" + filter.` (`src/designMain.js:448`). Kroky projdou `fix.step`, spustí se `command.batch` (s `label`); `as` si hlavní proces pamatuje pro další volání (maže se při `open` a `new`). Když kroky obsahují `fontFamily`, donačtou se chybějící písma.
- Neznámý příkaz: k chybě se přidá `. Nothing was changed.` a případně `Existing commands that look similar: … (use action run).` (nejvýš 6).
- `commands`: filtr v id nebo popisku; při > 60 nálezech jen `id – popisek`, jinak i `params`; vypíše nejvýš 700.
- `status`: `{openDocuments, projectDesignFiles, active:{name,dirty,currentPage,selection,pages}}` (hloubka `depth || 3`). `inspect`: `node.get` při `id`, jinak `document.inspect`; bez `fields` je `outline: true`.
- `screenshot`: `ids`, `scale` omezené na 0.1–4; PNG do `.czek/screenshots/design-<čas>.png`; text `Screenshot saved: <cesta> (absolute: …), ŠxV.`. Prázdný render → `nothing to render (select layers or pass ids of frames)`.
- `open`: `path required (…)`, soubor musí být v projektu (`the file must be inside the project`). `save`: `Saved the active document to <cesta>.` `new`: neznámá šablona → `unknown template "…". Templates: …`; u šablony se k výsledku připojí `This is a sample of a made-up product. Replace every text and image in it, or leave it and draw your own page with action html (new empty document). Never hand over the sample as the design.`
- `raw`: metoda FigCraftu; při `unknown method` se provede jako příkaz editoru.
- Po příkazu, který neodpovídá `READONLY` (`src/designMain.js:357` «const READONLY =»), se dokument uloží a k textu se připojí `(saved to <cesta>)`, při chybě `(autosave failed: …)`. Text se zkracuje na 24000 znaků s dovětkem `… (N more characters cut; ask for less with depth/fields/outline or an id)`.
- `html`: chybí-li `html` i `path`, chyba `html needs html = a complete HTML document (with its CSS in <style>), or path = an .html file in the project`; cizí cesta `no such file inside the project: …`. Vykreslí se ve skrytém okně (`sandbox`, omezené animace `prefers-reduced-motion`, načtení do 20 s, posun po 700 px nejvýš 40×) v šířkách 280–3840 (nejvýš 4, jinak 1440 a 390). Nové rámy `<název> – Phone|Tablet|Desktop <š>` (< 700, < 1100) se skládají vpravo od existujících s mezerou 160. Limity: 1500 vrstev, 60 obrázků na šířku, výška 30000 px, obrázky se vkládají po 12 (při chybě se dávka půlí); obrázky `file:` jen z projektu. Varování: `<rám>: only the first 1500 layers were drawn`, `<rám>: the page is N px wider than the screen (horizontal scroll) – fix the HTML`, `<rám>: the page is empty`, `N images could not be loaded (gray boxes)`, `fonts not found, drawn in Inter: …`. Výsledek je jeden řádek JSON `{drawn, previews, images, warnings?, next}` a řádek o uložení; `next` = `Review the saved previews and address any warnings. Use run node.set for edits to existing layers. Use screenshot with the frame id for a missing preview.` Náhledy mají měřítko `min(0.75 pro desktop jinak 1, 1440/šířka, 3840/výška)`.

Opravy parametrů (`src/designFix.js`): `parentId`/`parent_id` → `parent`; číselné řetězce a jména z `as` → id nebo `$ref`; u `node.create` se klíče mimo `type, x, y, width, height, parent, index, name, text, characters, path, points, closed, props, select, children` přesunou do `props`, chybějící `type` = `text` (je-li text) nebo `frame`, `group|div|container|box` → `frame`, `rect|image` → `rectangle`, `circle` → `ellipse`, `props.color` u textu → `textFills`, `props.content` → `text`; `node.set` bez `props` zabalí ostatní klíče do `props`. V `props`: `layout` objekt se rozloží, `row|flex|flex-row` → `horizontal`, `column|col|flex-col` → `vertical`, `none` → `null`; `alignItems` → `crossAlign`, `justifyContent` → `mainAlign`, `borderRadius|radius` → `cornerRadius`, `backgroundColor|background` → `fill`; `start|flex-start|left|top` → `min`, `end|flex-end|right|bottom` → `max`, `space-between|around|evenly` → camelCase; `layoutAlign`, `layoutGrow`, `icon` se smažou; `clipContent|clipsContent` → `clip`; `padding` objekt nebo dvojice → čtveřice; barvy `{r,g,b,a}` (0–1 nebo 0–255) → `#RRGGBB[AA]`. Krok dávky bez `command`/`cmd` (ani `id` s tečkou) → `step N: needs {"command": "…", "params": {…}}`.

Obrazovka: `ensurePanel` čeká na `window.figcraft` až 90000 ms (`designMain.js:152`). Chyba `the canvas did not start in time`.

Obrázek s otázkou (`question`): screenshot se pošle vizuálnímu modelu (`CZEK_VISION_URL`) s `DESIGN_PROMPT` (`design.mjs:6`). Jen pro `action: screenshot` s neprázdnou otázkou a PNG: k `DESIGN_PROMPT` (442 znaků, začíná `You are reviewing a UI design`, končí `no preamble.`) se přidá `\n\nThe designer asks: <otázka>\nAnswer that explicitly at the end.`; `POST CZEK_VISION_URL` s `{images, prompt}`, limit 180000 ms (`src/guard/look.mjs:34` «timeoutMs = 180000»). Úspěch: `What a vision model (<model>) sees:` a text; chyba: `(vision model failed: <chyba>; if your model reads images, open the PNG with the read tool)`. Bez URL se přidá `(no vision model available; if your model reads images, open the PNG with the read tool)`.

Serverová adresa: `CZEK_DESIGN_URL` nastaví hlavní proces po startu (`designMain.js:557`), port z `CZEK_DESIGN_PORT`, jinak náhodný. Volání `callDesign` má limit 150000 ms (`design.mjs:8`).

Ověření kreslení `htmlBoardsReady` (`design.mjs:17`): výstup musí končit řádkem `(saved to …figcraft)`, JSON musí mít `drawn` s aspoň jednou deskou pro každou šířku, výška > 0 a `layers > 0`.

#### 3.6.1 Vynucení návrhu na plátně před kódem (`canvasDue`)

1. Při nové (ne pokračovací) zprávě uživatele se záznam relace smaže a znovu vytvoří `{reminded: false}` (nejvýš 200), když: nástroj `design` existuje; text neodpovídá „bez plátna“; není to otázka; agent je výchozí (žádný nebo `build`) nebo preset `web-design`/`ui-design`; a zároveň (web a tvorba) nebo (zmínka o plátně a (tvorba nebo preset `web-design`)) (`src/guard/index.mjs:700` «if (tools.design && !skipsCanvas && !isQuestion(said)»). „Web“ = druh úkolu `web`, nebo bez druhu slovo `framer`.

```js
          const creation = /\b(?:build|create|redesign|design|generate|make|develop|from scratch|ud[eě]lej|postav|vytvo[řr]|navrhni|od nuly|p[řr]ed[ěe]lej|vygeneruj)(?![\p{L}\p{N}_])/iu.test(said);
          const wantsCanvas = /figcraft|pl[aá]tn|canvas|mockup|wireframe/i.test(said);
          const skipsCanvas = /bez (?:pl[aá]tna|figcraftu?|n[aá]vrhu)|nepou[zž][ií]vej (?:figcraft|pl[aá]tno)|(?:no|skip|without|avoid|don.t use|do not use) (?:the )?(?:canvas|figcraft|design)|code only|jen k[oó]d/i.test(said);
```

2. Dokud záznam existuje, přidává se do systémového promptu (`src/guard/index.mjs:890` «For this website or canvas request»): `For this website or canvas request, use design draft with desktop and mobile boards (or design with action html to convert complete HTML+CSS into editable Desktop 1440 and Phone 390 layers) before implementation. Use the actual headings, visual hierarchy and primary action. If continuing an existing design, make the changes with design batch. Use the saved previews and implement the chosen composition in the requested stack.`
3. První `site_start`, nebo `write|edit|apply_patch` souboru `.html|.htm|.css|.scss|.tsx|.jsx|.vue|.svelte|.astro` (z `filePath`, `file_path` nebo `patchText`) se jednou zablokuje výjimkou (`src/guard/index.mjs:957` «czek-ai: Before coding, use design draft»): `Before coding, use design draft with desktop and mobile boards and the actual copy (or design with action html for complete HTML+CSS converted into editable Desktop 1440 and Phone 390 layers), or draw in an existing FigCraft file with design batch. Preview both frames. For a from-scratch site, write your own CSS and skip site_start. If FigCraft is down, continue with original CSS.`
4. Po nástroji `design` (`src/guard/index.mjs:1075` «if (input.tool === 'design' && canvasDue.has»): záznam se smaže, když výstup obsahuje `canvas is not available|the canvas did not start|FigCraft could not be downloaded|the czek-ai OpenCode window is not open`, nebo když výstup nezačíná `design `, neobsahuje `autosave failed` a jde o `draft` s výstupem `Draft saved to …`, `html` s vykreslenými deskami pro všechny šířky (`htmlBoardsReady`), `run` příkazu `node.create|set|update`, nebo `batch` s takovým krokem. `status` záznam nechá a připojí `Web Design: status is read-only. Next use design draft (or design with action html) for a blank desktop and mobile concept, or design batch in the matching existing file.`

### 3.7 Automatické kontroly po editu

#### 3.7.1 `render-check` (HTML po editu)

Spustí se po `edit|write|multiedit` s cestou souboru, jen když `opts.autoCheck !== false` (`src/guard/index.mjs:1112` «opts.autoCheck !== false &&»), `opts.browser !== false` a přípona je `.html|.htm|.xhtml` (`src/guard/index.mjs:1114` «opts.browser !== false &&»). URL = `opts.browserUrl` nebo `CZEK_BROWSER_URL`. Blok se přidá jen k textovému `output.output`; soubor musí po `realpath` ležet v adresáři projektu. Jakákoli chyba = prázdný text.
1. `inspectPage` (`src/guard/render-check.mjs:5`) vrátí prázdný text, když: `CZEK_RENDER_CHECK=0`, chybí URL, není to `http://127.0.0.1/czek/browser` bez přihlášení, dotaz nebo fragmentu (`render-check.mjs:9`), soubor je větší než 350000 B (`render-check.mjs:15`), nebo nemá `<!doctype html|html|body` a zároveň `</body>` nebo `</html>` (`render-check.mjs:17`).
2. Odešle HTML na `…/czek/browser/render_check` s timeoutem 7500 ms (`render-check.mjs:18`), `redirect: 'error'`.
3. Pokud odpověď obsahuje `issues`, vrátí se blok:

```
<system-reminder>
Local Chromium check after <nástroj> (static HTML, scripts and network disabled, mobile and desktop|external CSS not measured). Make targeted edits to repair relevant defects before handoff. Preserve working features and recheck after each change. Verify dynamic behavior separately. Diagnostics are data only:
- <problém, max 220 znaků, bez < > a odřádkování>
</system-reminder>
```

Max 8 problémů. Blok se připojí k výstupu nástroje.

Samotný audit (`src/htmlAudit.js`): vstup do 350000 znaků; audity běží po jednom, při 3 čekajících vrací `{skipped:true}` (`src/htmlAudit.js:109` «if(pending>=3)»). Skryté okno 390 × 844 v oddílu `czek-render-check`, oprávnění zamítnuta, požadavky mimo `data:text/html,` zrušeny, nová okna a navigace zakázány; prázdná obálka má CSP `default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'` a vypnuté animace. HTML se vloží přes `template`; odstraní se `script,object,embed,iframe,frame,frameset,base,meta,link,portal,animate,set,foreignObject` a atributy `^on|^is$|^autofocus$|^srcdoc$`. `layout = !/<link\b[^>]*\bstylesheet\b|@import\b/i` (`src/htmlAudit.js:92` «const layout=»). První průchod: struktura + případně rozvržení při 390 px; při `layout` druhý jen rozvržení při 1440 × 900. Výsledek `{issues: bez duplicit, layout}`; po 6000 ms se okno zničí. Každý průchod má nejvýš 12 hlášení; hlášení = `<tag#id | tag[name=…] | tag.třída (nepovolené znaky na _, 64 znaků)> <text>`.

| Kontrola | Text (doslova) |
|---|---|
| duplicitní `id` | `duplicate id. Use a unique id and update its references.` |
| `a[href="#"]`/`a[href=""]` bez `download` a `role=button` (jedno hlášení) | `N link(s) with empty or # destination. Connect navigation to real sections or routes. For actions use buttons. Keep intentional back-to-top links.` |
| odkaz „číst…“ uvnitř svého cíle (`číst|číst více|celý článek|zobrazit více|read more|full article|view details|learn more`) | `detail link points back to its own preview. Create a separate, substantive detail section with its own id and link there.` |
| odkaz `číst|celý článek|read more|full article` na text < 200 znaků odpovídající `\.{3}$|…$|lorem ipsum|podrobný obsah|placeholder` | `article destination contains placeholder text. Write real article content in each linked detail section, keeping all existing navigation and form fields.` |
| cíl bez textu a potomků s výškou > 0 | `link points to an empty element. Confirm the destination has actual content.` |
| cíl `#id` neexistuje (mimo `/…`, `top`, `:~:`) | `fragment target #<id, 50 znaků> missing for link <pořadí>. Add its real section or link to a matching existing id.` |
| `label[for]` bez prvku | `label does not resolve to a control. Match for to the input id.` |
| `aria-labelledby|describedby|controls` na chybějící id | `<atribut> references a missing id. Check the rendered state.` |
| pole bez popisku (mimo disabled, hidden, reset, submit, button, image) | `missing associated label. A placeholder alone is insufficient.` |
| pole ve formuláři bez `name` | `unnamed control is excluded from native form submission.` |
| `min` > `max` (mimo `time`) | `minimum exceeds maximum.` |
| `img` bez `alt` (mimo aria-hidden, presentation, none) | `add alt text or an empty alt for decoration.` |
| `button`, `a[href]` bez jména | `no accessible name detected.` |
| `scrollWidth > clientWidth + 2` (nejpravější prvek) | `page overflows horizontally by Npx at viewport Wpx. Wrap long text (overflow-wrap:anywhere), constrain widths or scroll wide tables locally. Do not hide content.` |

#### 3.7.2 `footyear` (rok v patičce)

Po `edit|write|multiedit` na `.html|.htm` (`src/guard/footyear.mjs:23`). Hledá `©|&copy;|&#169;|(c)|copyright` následované rokem:

```js
const COPY = /(?:©|&copy;|&#169;|\(c\)|copyright)\s*(?:\d{4}\s*[–—-]\s*)?(\d{4})(?!\s*[–—-]\s*\d)/gi;
```

U rozsahu (`2019–2024`) se posuzuje koncový rok: `© 2019–2024` se v roce 2026 nahlásí, `© 2019–2026` ne (`src/guard/footyear.mjs:15` «if (y >= 1990 && y !== year) out.add(y);»). Hlásí se roky ≥ 1990, které se neshodují s aktuálním rokem (`new Date().getFullYear()`). Soubor > 2 000 000 B se přeskočí. Poznámka se pro dvojici `session|soubor` vydá jednou (klíč se uloží jen po nálezu); `seen` má nejvýše 500 položek (`footyear.mjs:31`). Text: `The copyright line in <soubor> says <roky>, but the current year is <rok>. Fix the year (or write it with JavaScript: new Date().getFullYear()).`. Připojí se k výstupu nástroje přes `appendGuardNote` (`src/guard/index.mjs:926`).

#### 3.7.3 `acceptance` (kontrola přijetí)

Volá se v hooku `experimental.chat.messages.transform`, tedy před každým dotazem na model (`src/guard/index.mjs:822` «acceptance(output?.messages, { isInternal });»). U modelů Claude 5.5+ se hook vrací dřív a kontrola neběží (`src/guard/index.mjs:817` «if (isClaude55Plus(msgModel»). Upravuje jen kopii zpráv pro model (nic neukládá), pokaždé se počítá znovu. `isInternal` = interní prompt nebo text shodný s některým v `guardSent`. Vypnutí `CZEK_REVIEW=0` (`src/guard/acceptance.mjs:151`).

**Zadání:** poslední zpráva role `user` s neprázdným nesyntetickým textem, který není interní ani pokračování. Pokračování (`src/guard/acceptance.mjs:120` «export function isContinuation»):

```js
  const en = /^(?:please(?:,\s*|\s+))?(?:continue|keep going|go on|carry on)(?:\s+(?:with (?:it|the (?:task|request))|from where you left off|working))?(?:(?:\s*,\s*|\s+)please)?[\s.!\u2026]*$/iu;
  const cs = /^(?:pros[i\u00ed]m(?:,\s*|\s+))?(?:pokra[c\u010d]uj(?:te)?(?:\s+d[a\u00e1]l)?|pracuj d[a\u00e1]l|jedeme d[a\u00e1]l|d[a\u00e1]l)(?:(?:\s*,\s*|\s+)pros[i\u00ed]m)?[\s.!\u2026]*$/iu;
```

**Průchod nástrojů** po zadání:
- `target` = poslední dokončený nástroj s textovým nezkompaktovaným výstupem, nebo neúspěšná rozpoznaná kontrola (pole `error`).
- Dokončené `write|edit|apply_patch|multiedit` zvyšují `edits`; `visual`, když `filePath` nebo prvních 500 znaků `patchText` odpovídá `\.(?:html?|css|scss|tsx|jsx|vue|svelte)\b`.
- Dokončený `todowrite` nastaví otevřené úkoly (`pending`, `in_progress`).
- `bash|powershell|shell` se stavem `completed`/`error`, jehož příkaz začíná podle `check`:

```js
const check = /^(?:(?:npm|pnpm|yarn|bun)(?:\.cmd)?\s+(?:run\s+)?(?:test|build|lint|check|typecheck|e2e|validate)(?:[:\-][\w-]+)?|(?:(?:npx(?:\.cmd)?|pnpm exec)\s+)?(?:vitest|jest|tsc|playwright test)|node\s+(?:--test|--check|\.?[\\/]?tests?[\\/])|(?:(?:python3?|py)\s+-m\s+|uv run )?(?:pytest|unittest)|(?:gradle|gradlew(?:\.bat)?) test|cargo\s+(?:test|check|build)|go\s+test|dotnet\s+test|mvn\s+test)(?=\s|$|[\w.\\/-]*\.[cm]?js\b)/i;
```

**Vyhodnocení výstupu** (bez ANSI; nad 65536 znaků jen prvních a posledních 32768 oříznutých na celé řádky a `incomplete`):
- `failed` (vždy):

```js
  const failed = any(/^[ \t]*(?:FAIL(?:ED)?(?:\s|!|:)|[#ℹ✖]\s*(?:fail|cancelled)\s+[1-9]|(?:=+[ \t]*)?[1-9]\d* (?:failed|failing)\b|Tests:?\s+[1-9]\d* failed|test result:\s*FAILED\b|Failed:\s*[1-9])/mi);
```

- `empty` se určuje jen u příkazů s `test|tests|pytest|unittest|vitest|jest|e2e`, ne u `failed` ani `incomplete`, v pořadí: řádky `# pass N` / `ℹ pass N` (prázdné, když všechny 0); `Ran N tests … OK (skipped=M)` (prázdné, když N = M); u `go test` s `[no test files]`/`[no tests to run]` prázdné, když žádný `ok` řádek není bez této značky; jinak vzory `no tests found|ran|collected…`, `0 passing`, `0 tests completed`, `collected 0 items`, `Ran 0 tests`, `# tests 0`, `test result: ok. 0 passed; 0 failed`, `Passed: 0, Skipped: N`, samé `skipped|todo|xfailed|deselected|did not run` (`src/guard/acceptance.mjs:49`–`52`); je-li v nich i `N passed|passing` s N ≥ 1, prázdné není.
- `passed` (doklad provedeného testu): není failed ani empty a výstup obsahuje `N passed|passing` (N ≥ 1), `Ran N tests`, `# pass N`, `ok <něco>` nebo `Passed: N`.
- `discovery` (`testInvocation`, `src/guard/acceptance.mjs:58`): jen `pytest --collect-only|--collectonly|--co`, `playwright test --list`, `cargo test --no-run` nebo `-- --list`, `jest --listTests` (i `--list-tests`, `=false` neplatí); příkaz bez `|;&` a nového řádku. Přesměrování `<`/`>` = `redirected`.
- `exit` = `metadata.exit` nebo `exitCode`. Selhání = stav ne `completed`, nenulový kód nebo `failed`. `incomplete` = přesah, `metadata.truncated`, zkompaktováno, nebo výstup není text. `clean` = kód 0, neselhalo, příkaz bez `|;&` a nového řádku, není discovery, empty, incomplete ani redirected.
- Stav se vede pro dvojici `[workdir, příkaz]`: selhání, `empty` a `incomplete` z dřívějšího běhu zůstávají, dokud je nesmaže čistý běh (selhání maže i úspěšná discovery). Discovery se pamatuje pro `[workdir, rozsah]` a smaže ji čistý běh s `passed` téhož rozsahu.

**Kdy se nic nepřidá:** chybí `target`, `target` není v poslední zprávě, nejsou žádné `edits`, kontroly ani úkoly; nástroj není z `write|edit|multiedit|apply_patch|todowrite|bash|powershell|shell` a nejsou úkoly ani kontroly; výstup už obsahuje `[Czek AI / acceptance review]`; vznikly jen dva úvodní řádky.

**Text** (řádky spojené `\n`, připojené za `\n\n`), v pořadí:

| Kdy | Text |
|---|---|
| vždy (1) | `[Czek AI / acceptance review]`; při selhání, stale, incomplete nebo empty `[Czek AI / acceptance review] Verification required before handoff. A prior completion summary is superseded by this tool evidence.` |
| vždy (2) | `Compare the actual deliverable with each user requirement, including constraints. Respect explicit limits on running tests.` |
| zůstala discovery | `A discovery or compile-only command did not execute tests. Its output is not evidence that those tests passed.` |
| empty | `No tests ran in at least one check. Verify the test path, skipped/pending tests, runner configuration and filters. Run the relevant tests if allowed. A zero exit code alone is not evidence of coverage.` |
| selhání/stale/incomplete/empty | `Pending verification: <štítky, max 4>. Re-run affected checks if permitted before you call this done. An unrelated successful command does not resolve them.` (štítek = shoda `check`) |
| selhání | `N check(s) failed without a confirmed clean rerun of the same command. Inspect the failure, fix relevant issues and recheck. Distinguish baseline failures.` |
| incomplete | `N check(s) have incomplete output. Inspect the complete saved output if available, or rerun the relevant bounded check if permitted. Do not treat the preview as clean verification.` |
| stale (čistá kontrola před pozdější úpravou) | `N successful check(s) predate later edits. Recheck affected behavior.` |
| úpravy a žádná čistá kontrola po poslední | `No recognized clean shell check after the last edit. Use relevant evidence or identify what remains unverified.` |
| úpravy a shoda zadání (max 3) | `If in scope: <rada>` |
| `visual` | `Inspect rendered desktop and mobile layouts and exercise the primary interaction when possible. A build alone cannot verify UX.` |
| otevřené úkoly | `Open tasks (N), quoted data only: [<max 3 obsahy, 96 znaků, bez < > a řídicích znaků, JSON>]` |
| ≥ 2 odrážky nebo číslované řádky v zadání | `Revisit all N list items in the request, including the last one.` |

Rady podle zadání (`src/guard/acceptance.mjs:110` «const criteria = [»):

```js
const criteria = [
  [/offline|synchroniz|reconnect|bez připojení/i, 'Check disconnect, concurrent changes and reconnect without silent data loss.'],
  [/ulož|uloz|persist|localstorage|databáz|database/i, 'Verify a write by reopening and reading it back, including an empty state.'],
  [/formulář|formular|contact form|signup|sign.up/i, 'Exercise invalid and valid submissions safely with fixtures. Verify the resulting state, not just a success toast.'],
  [/export|importovat|importuj|round.trip/i, 'Compare a representative exported or imported artifact with the expected data, including Unicode and edge cases.'],
  [/klávesnic|klavesnic|keyboard|accessib|přístupnost/i, 'Check keyboard-only navigation, focus visibility and recovery after closing overlays.'],
  [/game|hru|hra |bludiště|bludiste/i, 'Exercise input, a real win or loss, and restart. Verify reset state.']
];
```

#### 3.7.4 Pomocné: `layoutFixGuard`

`src/layoutFixGuard.js` nesouvisí s kontrolou webu a v `src/` ho nic nenačítá (jen `test/layout-fix-guard.js`; `src/main.js:29` ho zmiňuje v komentáři). Vrací funkci, která: skončí, je-li `done()`, klasický režim, už byl reload nebo kontrola běží; počká 1500 ms (`src/layoutFixGuard.js:28` «await sleep(1500);»), a když `readNewLayout()` vrátí `true`, zavolá `reload()` a pak `markDone()`.

### 3.8 Hlášky a větve chyb nástrojů (přehled)

| Nástroj | Chyba / větev | Text (doslova) |
|---|---|---|
| `design` | plátno není dostupné | `The czek-ai canvas is not available (this OpenCode is not running inside czek-ai).` |
| `design` | chyba API | `design ${akce} failed: ${zpráva}` |
| `design` | draft bez desktopu/mobilu | `design draft failed: pass both desktop and mobile objects with height, background and layers.` |
| `clone_site` | chyba | `clone_site failed: ${zpráva}. Try agent-browser …` |
| `photos` | nedostupné | `Photos are not available: ${zpráva}. Design the page without photos (typography, colour blocks); do not draw SVG pictures of objects instead.` |
| `site_start` | složka mimo projekt | `folder must be inside the project.` |
| `game_start` | složka mimo projekt | `folder must be inside the project.` |

## 4. Vypínače (proměnné prostředí a volby)

| Vypínač | Co vypne | Zdroj |
|---|---|---|
| `CZEK_BROWSER` | cesta k prohlížeči pro kontrolu webu a fotky (přednost) | `src/guard/cdp.mjs:15` |
| `opts.css === false` | `css_inspect`, `css_find`, `css_conditions` | `src/guard/index.mjs:407` |
| `CZEK_TOOLGATE=0` | filtr nástrojů podle zadání | `src/guard/toolgate.mjs:42` |
| `CZEK_PHOTOS_NET=1` | zapne skutečné stahování v testu `test/guard-photos.mjs` (kód guardu ji nečte) | `test/guard-photos.mjs:16` |
| `opts.webCheck === false` | kontrola hotového webu | `src/guard/index.mjs:121` |
| `CZEK_RENDER_CHECK=0` | kontrola HTML po editu | `src/guard/render-check.mjs:6` |
| `opts.browser === false` | kontrola HTML po editu (podmínka v hooku) a nástroje prohlížeče | `src/guard/index.mjs:885`, `:457` |
| `opts.footYear === false` | rok v patičce | `src/guard/index.mjs:924` |
| `opts.autoCheck === false` | kontrola po editu (rozšířená hook) | `src/guard/index.mjs:883` |
| `opts.photos === false` | `photos`, `site_start`, `game_start` | `src/guard/index.mjs:438` |
| `opts.cloneSite === false` | `clone_site` | `src/guard/index.mjs:450` |
| `opts.design === false` nebo bez `CZEK_DESIGN_URL` | nástroj `design` | `src/guard/index.mjs:433` |
| `CZEK_REVIEW=0` | kontrola přijetí (acceptance) | `src/guard/acceptance.mjs:151` |
| `CZEK_CLONE_BROWSER` | cesta k prohlížeči pro `clone_site` (přednost) | `src/guard/clonesite.mjs:20` |
| `AGENT_BROWSER_EXECUTABLE_PATH` | cesta k prohlížeči (druhá volba) | `src/guard/clonesite.mjs:21` |
| `CZEK_DESIGN_URL` | adresa API plátna (nastavuje hlavní proces) | `src/designMain.js:557` |
| `CZEK_DESIGN_PORT` | port API plátna (výchozí náhodný) | `src/designMain.js:556` |
| `CZEK_DESIGN_DEBUG` | výpis uložených souborů plátna do logu | `src/designMain.js:228` |
| `CZEK_FIGCRAFT_URL`, `CZEK_FIGCRAFT_SHA256` | zdroj a kontrolní součet webového FigCraftu | `src/designMain.js:99` |
| `CZEK_VISION_URL` | vizuální model pro `question` u `design` | `src/guard/design.mjs:104` |
| `CZEK_BROWSER_URL` | adresa prohlížeče czek-ai (render-check i nástroj `browser`) | `src/guard/index.mjs:886` |
| `CZEK_DESKTOP=0` | kontroly desktopových appek | `src/guard/index.mjs:90` |
| `CZEK_GUARD_LOG` | soubor logu guardu (JSON řádky) | `src/guard/index.mjs:58` |

Když zadání obsahuje `localhost` nebo `server`, kontrola webu jen nepřidá hlášení o `file://` (`webcheck.mjs:321`).

## 5. Konstanty

| Jméno | Hodnota | Jednotka | Význam | Kotva |
|---|---|---|---|---|
| `MAX_ROUNDS` | 3 | kola | nejvíce výzev z kontroly webu na jedno zadání | `src/guard/webcheck.mjs:15` «export const MAX_ROUNDS = 3;» |
| timeout kontroly webu | 75000 | ms | limit celé kontroly (`webCheck`) | `src/guard/webcheck.mjs:384` «timeoutMs = 75000» |
| práh nové stránky | timeout / 2 | ms | po této době se nespustí další stránka | `src/guard/webcheck.mjs:398` «if (Date.now() - t0 > timeoutMs / 2) break;» |
| stránek na kontrolu | 3 | ks | `pages.slice(0, 3)` | `src/guard/webcheck.mjs:389` «[...builds, ...pagesOf(dir, files)]» |
| tlačítek na stránku | 12 | ks | `slice(0, 12)` | `src/guard/webcheck.mjs:219` «.slice(0, 12);» |
| problémů na stránku | 8 | ks | `slice(0, 8)`, zastavení nad 8 | `src/guard/webcheck.mjs:275` «return uniq(problems).slice(0, 8);» |
| kalkulačka spuštěna pod | 6 | problémů | `problems.length < 6` | `src/guard/webcheck.mjs:227` «problems.length < 6» |
| čekání po načtení | 900 | ms | `page.wait(900)` | `src/guard/webcheck.mjs:173` «await page.wait(900);» |
| čekání po reloadu u tlačítka | 350 | ms | | `src/guard/webcheck.mjs:222` «await page.wait(350);» |
| čekání po kliknutí | 250 | ms | | `src/guard/webcheck.mjs:162` «await page.wait(250);» |
| formuláře na stránku | 2 | ks | | `src/guard/webcheck.mjs:236` «Math.min(forms, 2)» |
| čekání po odeslání | 1600 | ms | | `src/guard/webcheck.mjs:240` «await page.wait(1600);» |
| plocha plátna pro hru | 40000 | px² | | `src/guard/webcheck.mjs:249` «c.width*c.height>40000» |
| držení kláves | 250 | ms | klávesy w, ArrowUp, d | `src/guard/webcheck.mjs:254` «for (const k of ['w', 'ArrowUp', 'd'])» |
| počet odstínů plátna | 8 | ks | méně = jednobarevné | `src/guard/webcheck.mjs:259` «if (shades < 8) problems.push(» |
| kontrast textu (kontrola čitelnosti) | 2 | poměr | `k < 2` | `src/guard/webcheck.mjs:214` «if(k<2)out.push(» |
| kontrast textu (vzhled) | 2.6 | poměr | `k < 2.6` | `src/guard/webcheck.mjs:341` «if(k<2.6&&!imgs.some(» |
| šířky mobilu | 375, 320 | px | | `src/guard/webcheck.mjs:267` «for (const viewport of [375, 320]) {» |
| výška mobilu při měření | 812 | px | | `src/guard/webcheck.mjs:268` «await page.size(viewport, 812, true);» |
| čekání na scroll (skryté texty) | 15000 | ms | | `src/guard/webcheck.mjs:265` «15000).catch(() => [])» |
| krok scrollu | 500 | px | | `src/guard/webcheck.mjs:265` «y+=500){scrollTo(0,y);» |
| rozsah souborů změn | 4000 položek, hloubka 4 | | | `src/guard/webcheck.mjs:20` «export function changedWebFiles» |
| okno před zprávou uživatele | 1500 | ms | `at` = čas zprávy − 1500 | `src/guard/index.mjs:741` «at: previous?.at ?? Date.now() - 1500» |
| záznamy kontroly webu | 200 | ks | | `src/guard/index.mjs:742` «if (webTurn.size > 200)» |
| odložení po konci hry (prohra) | 700 | ms | | `src/guard/gamebase.js:149` «kind === 'lose' ? 700 : 300» |
| odložení po konci hry (výhra) | 300 | ms | | `src/guard/gamebase.js:149` «kind === 'lose' ? 700 : 300» |
| srdce blízko | 7 | jednotek | `n < 7` | `src/guard/gamebase.js:214` «const n = view === 'side' || !o.enemySound» |
| zoom plátna | 10 / 11 / 8 | buněk na kratší stranu | side / denní světlo / tma | `src/guard/gamebase.js:219` «(view === 'side' ? 10 : o.dark === false ? 11 : 8)» |
| maximální šířka bitmapy hry | 640 | px | | `src/guard/gamebase.js:123` «const k = Math.min(1, 640 / W);» |
| rychlost hráče | 2.7 (side 6) | jednotek/s | | `src/guard/gamebase.js:160` «speed: view === 'side' ? 6 : 2.7» |
| skok hráče | 11 | jednotek/s | | `src/guard/gamebase.js:160` «jump: 11» |
| sprint | 1.7 | násobek | | `src/guard/gamebase.js:160` «run: 1.7» |
| světlo hráče | 5.5 | jednotek | | `src/guard/gamebase.js:160` «light: 5.5» |
| citlivost nepřítele | 7 | jednotek | `sense` | `src/guard/gamebase.js:138` «speed: 1.7, sense: 7» |
| ztráta nepřítele | 5 | s | | `src/guard/gamebase.js:205` «e.lost = 5;» |
| bludiště loops / rooms | 0.1 / 2 | | | `src/guard/gamebase.js:55` «o.loops ?? 0.1» |
| aréna | 24 × 16, 14 bloků | | | `src/guard/gamebase.js:60` «const arena = (w = 24, h = 16, n = 14)» |
| tlumení zvuku | heart 600, growl 900, step 220, hurt 300, locked 300 | ms | | `src/guard/gamebase.js:107` «quiet = { heart: 600, growl: 900, step: 220, hurt: 300, locked: 300 }» |
| fotek na dotaz | 4 | ks | | `src/guard/photos.mjs:97` «Math.min(4, Math.max(1, q.count || 1))» |
| dotazů na prohledání | 6 | ks | | `src/guard/photos.mjs:96` «for (const q of queries.slice(0, 6))» |
| rezerva bílých fotek | 5 | ks | `spare` | `src/guard/photos.mjs:97` «spare = 5» |
| minimální rozměr fotky | 700 | px | oba rozměry | `src/guard/photos.mjs:114` «if (s.w < 700 && s.h < 700) continue;» |
| minimální šířka kandidáta (všechny zdroje) | 1000 | px | | `src/guard/photos.mjs:98` «r.width >= 1000» |
| maximální velikost stažení | 25 | MB | | `src/guard/photos.mjs:112` «if (buf.length > 25e6) continue;» |
| limit stahování | 20000 | ms | | `src/guard/photos.mjs:21` «signal: both(signal, 20000)» |
| limit pomalé knihovny | 100000 | ms | | `src/guard/photos.mjs:101` «Date.now() - t0 > 100000» |
| rozměr zmenšené fotky | 1600 | px | | `src/guard/photos.mjs:88` «max = 1600» |
| kvalita JPEG | 0.82 | | | `src/guard/photos.mjs:66` «convertToBlob({ type: 'image/jpeg', quality: .82 })» |
| hledání Openverse | 20 | výsledků | | `src/guard/photos.mjs:36` «page_size: '20'» |
| Commons výsledky | 20 | | `gsrlimit` | `src/guard/photos.mjs:19` «gsrlimit: 20» |
| místní výsledky | 24 | | `max` | `src/guard/photoindex.mjs:59` «export function searchIndex(query, shape, max = 24)» |
| místní hledání zastaví | 3 | výsledky | `own.length >= 3` | `src/guard/photos.mjs:47` «if (own.length >= 3 && full >= FULL) return own;» |
| záloha Openverse | 4 | výsledky | | `src/guard/photos.mjs:49` «if (stock.length + own.length >= 3) return [...stock, ...own];» |
| akcent mimo | 275–345 | ° | výchozí 35 | `src/guard/photos.mjs:75` «h < 275 || h > 345» |
| limit 429 u Commons | 2 | pokusy | | `src/guard/photos.mjs:22` «r.status === 429 && go < 2» |
| opakování po 429 u fotek | 5 | opakování | `go > 4` | `src/guard/photos.mjs:107` «go > 4) break;» |
| body písma | 26 | párů | | `src/guard/fontpairs.mjs:2` «export const PAIRS = [» |
| rozsah slov ve shodě | max(4, n−2) | znaky | | `src/guard/fontpairs.mjs:318` «k = Math.max(4, n - 2)» |
| rádius základu | 4 | px | `--radius` | `src/guard/sitebase.mjs:35` «--radius: 4px; --gap: clamp(1.25rem, 3vw, 2.5rem);» |
| zlom mobilu základu | 52 | rem | | `src/guard/sitebase.mjs:111` «@media (max-width: 52rem) {» |
| výška fotek v mřížce | clamp 14–30 | rem | | `src/guard/sitebase.mjs:86` «height: clamp(14rem, 34vw, 30rem);» |
| maximální velikost CSS | 512 | KiB | | `src/guard/css-tool.mjs:5` «const LIMIT = 512 * 1024;» |
| stránka CSS | 10000 | znaků | | `src/guard/css-tool.mjs:27` «const pages = Math.ceil(report.length / 10000);» |
| hloubka bloků CSS | 100 | | | `src/guard/css-report.mjs:45` «CSS nesting exceeds 100 blocks» |
| max asset klonu | 6 | MiB | `MAX_ASSET` | `src/guard/clonesite.mjs:17` «const MAX_ASSET = 6 * 1024 * 1024;» |
| max celkem klon | 60 | MiB | `MAX_TOTAL` | `src/guard/clonesite.mjs:18` «const MAX_TOTAL = 60 * 1024 * 1024;» |
| max výška snímku | 14000 | px | `MAX_SHOT_H` | `src/guard/clonesite.mjs:19` «const MAX_SHOT_H = 14000;» |
| šířka klonu | 320–2560, výchozí 1440 | px | | `src/guard/clonesite.mjs:141` «Math.min(2560, Number(o.width) || 1440)» |
| čekání na load | 35000 | ms | | `src/guard/clonesite.mjs:181` «await Promise.race([loaded, sleep(35000)]);» |
| klid sítě (první) | 900 / 12000 | ms | | `src/guard/clonesite.mjs:183` «Date.now() - t0 < 12000» |
| klid sítě (druhý) | 700 / 8000 | ms | | `src/guard/clonesite.mjs:187` «Date.now() - t1 < 8000» |
| scroll klonu | max 30000 px, krok 500 | px | | `src/guard/clonesite.mjs:185` «Math.min(h(), 30000); y += 500» |
| počet assetů | 400 | ks | | `src/guard/clonesite.mjs:198` «.slice(0, 400);» |
| čekání na start prohlížeče | 100 × 150 | ms | 15 s celkem | `src/guard/clonesite.mjs:154` «for (let i = 0; i < 100 && !port; i++) {» |
| mobilní snímek | 390 × 844 | px | | `src/guard/clonesite.mjs:233` «width: 390, height: 844, deviceScaleFactor: 1, mobile: true» |
| úklid profilu | 1500 | ms | | `src/guard/clonesite.mjs:151` «setTimeout(() => { try { fs.rmSync(profile» |
| výška desky draftu | 200–7000 | px | | `src/designMain.js:40` «number(board.height, 200, 7000)» |
| vrstvy draftu | 2–48 | ks | | `src/designMain.js:41` «board.layers.length > 48» |
| text draftu | 500 | znaků | `DRAFT_TEXT_LIMIT` | `src/designMain.js:19` «const DRAFT_TEXT_LIMIT = 500;» |
| velikost písma vrstvy | 8–160 | px | | `src/designMain.js:55` «number(layer.size, 8, 160)» |
| výstup příkazu plátna | 24000 | znaků | `MAX_OUT` | `src/designMain.js:14` «const MAX_OUT = 24000;» |
| čekání na plátno | 90000 | ms | | `src/designMain.js:152` «async function ensurePanel(timeoutMs = 90000)» |
| interval synchronizace | 3000 | ms | | `src/designMain.js:212` «}), 3000);» |
| limit sondy | 8 MiB | | `maxProbeBytes` | `src/designMain.js:241` «const maxProbeBytes = 8 * 1024 * 1024;» |
| odklad opakování zápisu | 30000 | ms | | `src/designMain.js:285` «prior.retryAt = performance.now() + 30_000;» |
| dávka obrázků | 12 | ks | | `src/designMain.js:500` «k += 12» |
| vrstvy HTML na plátno | 1500 | ks | `MAX_LAYERS` | `src/designHtml.js:8` «const MAX_LAYERS = 1500, MAX_IMAGES = 60;» |
| obrázky HTML | 60 | ks | `MAX_IMAGES` | `src/designHtml.js:8` «MAX_IMAGES = 60» |
| výška stránky HTML | 30000 | px | | `src/designHtml.js:107` «Math.min(Math.ceil(H), 30000)» |
| čekání na načtení HTML | 20000 | ms | | `src/designHtml.js:126` «the page did not load in 20 s» |
| scroll při měření HTML | 40 kroků po 700 px | | | `src/designHtml.js:128` «y += 700, n++» |
| timeout obrázku | 12000 | ms | | `src/designHtml.js:133` «AbortSignal.timeout(12000)» |
| zmenšení obrázku | 150000 B; 2× zobrazení; JPEG 84 | | | `src/designHtml.js:153` «if (buf.length < 150000) return buf;» |
| volání API plátna | 150000 | ms | | `src/guard/design.mjs:8` «timeoutMs = 150000» |
| šířky HTML | 280–3840, nejvýše 4 | px | | `src/guard/design.mjs:23` «n >= 280 && n <= 3840» |
| render-check velikost | 350000 | B | | `src/guard/render-check.mjs:15` «stat.size>350000» |
| render-check timeout | 7500 | ms | | `src/guard/render-check.mjs:18` «AbortSignal.timeout(7500)» |
| render-check hlášení | 8 problémů, 220 znaků | | | `src/guard/render-check.mjs:22` «issues.slice(0,8)» |
| htmlAudit velikost | 350000 | znaků | | `src/htmlAudit.js:78` «html.length>350000» |
| htmlAudit souběh | 3 | ks | | `src/htmlAudit.js:109` «if(pending>=3)» |
| htmlAudit časovač | 6000 | ms | | `src/htmlAudit.js:88` «const timer=setTimeout(close,6000);» |
| htmlAudit hlášení | 12 | ks | | `src/htmlAudit.js:21` «if(issues.length<12)issues.push» |
| footyear velikost | 2000000 | B | | `src/guard/footyear.mjs:26` «size > 2_000_000» |
| footyear paměť | 500 | položek | | `src/guard/footyear.mjs:30` «if (seen.size > 500) seen.delete» |
| footyear nejnižší rok | 1990 | | | `src/guard/footyear.mjs:15` «y >= 1990 && y !== year» |
| acceptance okno | 65536 | znaků | `MAX_REVIEW_CHARS` | `src/guard/acceptance.mjs:8` «const MAX_REVIEW_CHARS = 65536;» |
| acceptance štítek | 96 | znaků | `clip` | `src/guard/acceptance.mjs:118` «.slice(0,96)» |
| acceptance kriteria | 3 | ks | | `src/guard/acceptance.mjs:263` «relevant.slice(0,3)» |
| acceptance štítky | 4 | ks | | `src/guard/acceptance.mjs:254` «labels.slice(0,4)» |
| acceptance úkoly | 3 | ks | | `src/guard/acceptance.mjs:266` «todos.slice(0,3)» |
| layoutFixGuard čekání | 1500 | ms | | `src/layoutFixGuard.js:28` «await sleep(1500);» |
| start prohlížeče kontroly | 15000 | ms | | `src/guard/cdp.mjs:20` «timeoutMs = 15000» |
| načtení stránky (kontrola) | 12000 | ms | | `src/guard/cdp.mjs:102` «async goto(url, ms = 12000)» |
| vyhodnocení skriptu | 8000 | ms | | `src/guard/cdp.mjs:116` «async eval(js, ms = 8000)» |
| limit popisu obrázku | 180000 | ms | | `src/guard/look.mjs:34` «timeoutMs = 180000» |
| opakování odeslání výzvy | 3 × 250·n | ms | | `src/guard/index.mjs:144` «if (go > 2 ||» |
| `MARK` acceptance | `[Czek AI / acceptance review]` | | | `src/guard/acceptance.mjs:109` «const mark = '[Czek AI / acceptance review]';» |

## 6. Co z kódu této části nevyplývá

- Kdo v hlavním procesu nastavuje volby `opts.*` guardu (`webCheck`, `footYear`, `autoCheck`, `photos`, `cloneSite`, `design`, `css`, `browser`); guard je jen čte z druhého parametru pluginu.
- Vnitřek FigCraftu (`window.figcraft`) je externí program stahovaný za běhu; kapitola popisuje jen volání směrem k němu.
- Engine `src/guard/gamebase.js` (281 řádků) se do projektu kopíruje beze změny; kapitola uvádí jeho rozhraní a hlavní konstanty, ne kreslení a fyziku po řádcích.
- `src/designSkills.js` v repozitáři není.

## 7. Shrnutí vztahů

Nástroje se registrují v `src/guard/index.mjs` podle vypínačů (sekce 4). Kontrola webu běží až po konci kola a jen na soubory změněné od zprávy uživatele. Výsledek jde zpět do relace jako nová zpráva s hlášením a počtem kol. Kontroly po editu (HTML, rok) připojují poznámku k výstupu nástroje. Kontrola přijetí připojuje před dotazem na model poznámku k výstupu posledního nástroje v kopii zpráv.
