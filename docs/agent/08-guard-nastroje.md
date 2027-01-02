# Plugin czek-guard: co mění na volání a výsledcích nástrojů

Plugin `CzekGuard` (`src/guard/index.mjs`) je hook-plugin OpenCode 1.19.5. Před každým voláním nástroje (`tool.execute.before`) může upravit argumenty, přepsat příkaz nebo volání zablokovat výjimkou. Po úspěšném volání (`tool.execute.after`) může zkrátit výstup, připsat poznámku pro model nebo nahradit výstup odkazem; neúspěšná volání zachytí hook `event`. Před krokem modelu (`experimental.chat.messages.transform`) doplní tip k neúspěšnému editu a zapamatuje si, co model v historii vidí. Zásahy tvoří moduly v `src/guard/`; z vnějších závislostí používají `@opencode-ai/plugin` se `zod`, `rg`, `git`, kompilátory a Git Bash.

Vstup: volání nástroje od modelu (`input.tool`, `input.sessionID`, `input.callID`, `output.args`), výstup nástroje (`output.output`, `output.metadata`), historie zpráv (`output.messages`), `opts` pluginu a proměnné prostředí `CZEK_*`. czek-ai předává pluginu z voleb jen `zenTiers` a `zenTierAliases` (`src/opencode.js:737` «list.push(zenTiers?.length ? [entry,»), takže všechny volby `opts.*` v této kapitole mají v czek-ai výchozí hodnotu.

Výstup: upravené `output.args`, vyhozená výjimka (volání se neprovede a model dostane text jako chybu nástroje), upravený `output.output`, upravená historie zpráv a soubory `.czek/zaloha/*`, `<tmp>/czek-out/out-*.log`, `<tmp>/czek-run/*`.

Sousední kapitoly: `05-opencode-nastroje.md` (nástroje OpenCode), `06-guard-rizeni.md` (celý `index.mjs`, jádro smyček `guard-core.mjs`), `07-guard-vstup.md` (co model dostane), `09-guard-weby-a-hry.md` (kontroly webu), `10-prohlizec-a-okna.md` (nástroje `browser` a `look`).

## 1. Stav v paměti, který tyto zásahy používají

| Objekt | Tvar | Zápis | Mazání |
|---|---|---|---|
| `pending` | `Map`, klíč `JSON.stringify([sessionID, callID])`, hodnota `{args, compilerTurn, widened, editFix, backup, background, startedAt, typed}` | `src/guard/index.mjs:992` «pending.set(pendingKey(input.sessionID, input.callID),» | začátek `tool.execute.after` (`src/guard/index.mjs:1097` «pending.delete(key);»); po chybě nástroje v hooku `event` (`src/guard/index.mjs:1460` «pending.delete(key);»); nad 200 položek nejstarší |
| `userSaid` | sessionID → poslední vlastní zpráva uživatele (nesyntetické textové části spojené mezerou) | `chat.message`, `src/guard/index.mjs:677` «userSaid.set(input.sessionID, said)» | nad 300 položek nejstarší |
| `readStreak` | sessionID → číslo (kladné = série čtení, záporné = série úprav) | `messages.transform` | nuluje se po připomenutí; nad 200 nejstarší |
| `stepCalls` | sessionID → počet nástrojů volaných od posledního kroku modelu | `tool.execute.before` | `messages.transform`; nad 200 nejstarší |
| `lastApp` | sessionID → název procesu naposledy spuštěné appky (výchozí cíl nástroje `look`) | `src/guard/index.mjs:1064` «lastApp.set(input.sessionID, appName(L.exe))» | bez limitu |
| `omitBlocks` | `sessionID\|soubor` → počet odmítnutí | `src/guard/index.mjs:1042` «omitBlocks.set(key, n);» | nad 200 nejstarší |
| `footYearSeen` | `Set` `session\|soubor` | `footYearCheck` | nad 500 nejstarší |
| `canvasDue` | sessionID → `{reminded}` | `chat.message` | viz kroky hooků; nad 200 nejstarší |
| `desk.told` | `Set` `sessionID + kind` | `src/guard/index.mjs:1169` «desk.told.add(sid + kind);» | celé se vyprázdní, když má víc než 500 položek |
| `desk.turn` | sessionID → `{root, kind, conf, file, seen, asked}` | `src/guard/desktop.mjs:106` «this.m.set(sid, { ...d, file, seen: false» | `start()` při nové zprávě uživatele (`src/guard/index.mjs:758` «if (!continuing) desk?.turn.start»); nad 200 nejstarší |
| `desk.builds` | sessionID → `{n, ms}` | `src/guard/desktop.mjs:89` «const s = this.m.get(sid)» | nad 200 nejstarší |
| `known` (edit-hint) | callID → text tipu | `src/guard/edit-hint.mjs:114` «const keep = (id, hint) =>» | nad 500 nejstarší |
| `SameOutput.s` | sessionID → `{whole: Map(výstup → popis), told: Set}` | `src/guard/same-output.mjs:18` «this.s.set(sid, { whole, told:» | nad 100 relací první vložená |
| `BlindWrites.hist` | sessionID → pole zpráv | `src/guard/blind-write.mjs:29` «see(sid, messages) { this.hist.delete(sid)» | nad 40 relací nejdéle neobnovená |
| `BlindWrites.asked` | `Set` `sessionID\|cesta` | `src/guard/blind-write.mjs:46` «this.asked.add(key)» | nad 200; klíč se odebere při druhém zápisu |
| `CompilerEvidence` | sessionID → Map(kontrola → `{errors, sequence}`) | `src/guard/autocheck.mjs:328` «scopes.set(checker, { errors, sequence });» | `clear()`; `turn()` vrací objekt relace, po `clear()` nový |
| `history` (autocheck) | identita kontroly → `{sig, n}` | `src/guard/autocheck.mjs:290` «history.set(root, { sig, n });» | bez limitu |
| `queues`, `currentBatches` | identita kontroly → dávka | `src/guard/autocheck.mjs:298` «const queues = new Map();» | `queues` při spuštění kontroly, `currentBatches` po jejím doběhnutí, není-li novější |
| `cache` (desktop) | složka → `{at, r}` | `src/guard/desktop.mjs:31` «cache.set(from, { at: Date.now(), r });» | platnost 30 s; nad 300 nejstarší |

## 2. Hook `experimental.chat.messages.transform` (před krokem modelu)

Pořadí:

1. `sid = messageSessionID(input, messages)`. Když je zapnuté `many` a `sid` existuje, smaže `stepCalls[sid]` a uloží `readStreak[sid] = singleReads(messages) || -singleReads(messages, isEdit)` (`src/guard/index.mjs:826` «readStreak.set(sid, singleReads(output?.messages)»). `singleReads` (`src/guard/readmany.mjs:120` «export function singleReads(messages, is = readOnly)») jde od konce a skončí na první zprávě, která není od asistenta nebo nemá právě jednu část `tool`, pro kterou platí `is(tool, state.input)`. U `isEdit` skončí i na úpravě se `state.status === 'error'`.
2. `putRequestBack` vrátí po zkrácení historie poslední zprávu uživatele (`keep-request.mjs`, viz `07-guard-vstup.md`).
3. Model Claude 5.5+ (podle poslední zprávy s `modelID`, jinak `lastModel`): funkce skončí (`src/guard/index.mjs:839` «if (isClaude55Plus(msgModel»). Kroky 4–8 se neprovedou; `sameOut.see` a `blind.see` tak pro tyto modely historii nedostanou a `sameOut.check` i `blind.check` vracejí `null`.
4. `trimCut` (`src/guard/index.mjs:843` «const cut = trimCut(output?.messages)»).
5. `acceptance` (viz `07-guard-vstup.md`).
6. `editHints(messages, {root: ctx.directory})` (kapitola 6.4); log `edit-hint`.
7. `trimToolOutputs`, `trimReasoning` (viz `07-guard-vstup.md`).
8. `sameOut.see(sid, messages)` (6.6), potom `blind.see(sid, messages)` (6.5).

## 3. Hook `tool.execute.before` (před voláním)

OpenCode volá hook před dekódováním argumentů schématem (`oc:packages/opencode/src/session/tools.ts:111` «const result = yield* item.execute(args, ctx)» následuje za hookem), takže opravené argumenty projdou kontrolou. Výjimka v kterémkoli kroku zastaví další kroky.

1. `fixArgs(input.tool, output.args)` (kapitola 6.1).
2. Při `many`: `stepCalls[sid] += 1`. Byly-li opravy, log `args`.
3. Poslední model relace má `providerID === 'czek-local'` a nástroj je `task`, `web_ai`, `brainstorm` nebo `look`: výjimka (`src/guard/index.mjs:974` «throw new Error(CLOUD_BLOCK);»).
4. Plátno: `canvasDue[sid]` existuje, `reminded` je nepravda, nástroj je `write`, `edit`, `apply_patch` nebo `site_start`, a buď jde o `site_start`, nebo `filePath || file_path || patchText` odpovídá `/\.(?:html?|css|scss|tsx|jsx|vue|svelte|astro)\b/i`. Nastaví `reminded = true` (jen jednou) a vyhodí (`src/guard/index.mjs:982` «throw new Error('czek-ai: Before coding, use design draft», 383 znaků): `Before coding, use design draft with desktop and mobile boards and the actual copy (or design with action html for complete HTML+CSS converted into editable Desktop 1440 and Phone 390 layers), or draw in an existing FigCraft file with design batch. Preview both frames. For a from-scratch site, write your own CSS and skip site_start. If FigCraft is down, continue with original CSS.`
5. Pro `edit`, `write`, `multiedit` při `opts.autoCheck !== false`: `compilerBeforeSeen = true` a `compilerTurn = broken.turn(sid)` (`src/guard/index.mjs:986` «const compilerTurn = compilerEdit ? broken.turn»).
6. Pro `edit`: `fixEdit(output.args, ctx.directory)` (kapitola 6.3); při úspěchu log `edit-fix`. Úplně nakonec háčku: `replaceAll: true` a v `newString` je `$$`, `$&`, `` $` `` nebo `$'` → tato `$` se zdvojí, protože OpenCode zapisuje přes JS `replaceAll` a vyložil by je jako náhradní vzory (`oc:packages/opencode/src/tool/edit.ts:715`). Po provedení se do historie zprávy vrátí původní text modelu.
7. `pending.set(…, {args, compilerTurn, widened: null, editFix: editFix?.note})`.
8. `bash` a `wholeDisk(command)`: výjimka `WHOLE_DISK_NOTE` (6.8).
9. `bash` a `wideKill(command, userSaid.get(sid))`: log `widekill`, výjimka `wideKillNote(jméno)` (6.9).
10. `g.widen(tool, args)` (`src/guard/guard-core.mjs:150` «if (!t || t.limit >= 150) return false;»): u `bash` s `head` pod 150 řádků přepíše limit na `200` a u `cargo` přidá ` --message-format=short`; podrobně `06-guard-rizeni.md`. Uloží `pendingCall.widened`.
11. `bash`, příkaz odpovídá `BUILD` a neplatí `Number(args.timeout) >= 600000`: `args.timeout = 600000` ms, log `timeout`. `BUILD` (`src/guard/index.mjs:143` «const BUILD = /\b(?:cargo») je `/\b(?:cargo\s+(?:build|test|install|tauri\s+build)|tauri\s+build|npm\s+(?:run\s+(?:build|tauri\s+build)|install|ci|i)\b|pnpm\s+(?:build|install)|yarn\s+(?:build|install)|dotnet\s+(?:build|publish)|gradlew?\s+\w|mvn\s|go\s+build|pip\s+install)/`.
12. `msg = g.before(tool, args)` (pravidla v `06-guard-rizeni.md`). Neprázdná zpráva: log `block`; když `opts.loopStop !== false` a `g.loopVerdict()` vrátí verdikt, `breakLoop(...)` (tamtéž); výjimka `msg`.
13. `write` a zapnutý `blind`: `blind.check` (6.5). `block` → log `blind-write`, výjimka; `backup` → `pendingCall.backup`.
14. `opts.lazy !== false`: `line = omission(tool, args, ctx.directory)` (`lazy.mjs`, vzory v `07-guard-vstup.md`; zástupný komentář typu „zbytek kódu“, který `write`/`edit`/`multiedit` do souboru s kódem nově přidává). Počítá se pokus pro `sid|soubor`. Pokus 1 a 2 (`src/guard/index.mjs:1044` «if (n <= 2) {»): log `omission`, výjimka `OMIT_TEXT` (`src/guard/lazy.mjs:70` «export const OMIT_TEXT = (tool, line)»): `czek-ai blocked this TOOL: it writes a placeholder instead of code ("LINE"), which would delete or skip real code. Send the real code: write out every line, or use edit with only the lines you change (no "rest of the code" comments).` (`LINE` = prvních 120 znaků). Od 3. pokusu volání projde a zapíše se log `omission-pass`.
15. `bash`: `pendingCall.startedAt = Date.now()`, `pendingCall.typed = command` (příkaz po krocích 10, před 16). Když příkaz odpovídá `/\b(?:build|cargo|cp|copy|mv|move|Copy-Item|electron-builder|dist)\b/` a nástroje prohlížeče jsou nasazené, `await releaseBrowserApp(sid)`: je-li v prohlížeči otevřená appka, jejíž cesta končí `.exe`, a existuje `CZEK_BROWSER_URL`, zapomene ji a pošle akci `app_release` s limitem 5000 ms (`src/guard/browser.mjs:198` «async releaseApp(sid)»).
16. `bash` a `opts.background !== false`: `backgroundize(command, {session: sid, cwd: args.workdir || ctx.directory})` (6.11). Výsledek přepíše `args.command`, uloží `pendingCall.background = {...bg, workdir: args.workdir}`, při nalezené `.exe` nastaví `lastApp` a zapíše log `background`. Bez výsledku se volá `releaseLocks(command, {session: sid})` a jeho neprázdný výsledek nahradí příkaz (log `release`).

## 4. Hook `tool.execute.after` (po úspěšném volání)

OpenCode hook spustí jen po úspěšném `execute` (`oc:packages/opencode/src/session/tools.ts:111` «const result = yield* item.execute(args, ctx)»). U nástrojů z MCP serverů dostane hook surový výsledek `{content: […]}` (`oc:packages/opencode/src/session/tools.ts:422` «{ tool: key, sessionID: ctx.sessionID, callID: opts.toolCall»): `output.output` tam neexistuje, takže poznámky a zkrácení se k němu nepřipojí.

Pořadí:

1. `before = pending.get(key)`, `args = input.args ?? before?.args`. `compilerTurn` (jen `opts.autoCheck !== false` a `edit|write|multiedit`): `before.compilerTurn`; bez `before` `null`, pokud už někdy proběhl before hook úpravy (`compilerBeforeSeen`), jinak `broken.turn(sid)`. Potom `pending.delete(key)`.
2. Plátno (`design` a `canvasDue[sid]`): výsledek odpovídající `/canvas is not available|the canvas did not start|FigCraft could not be downloaded|the czek-ai OpenCode window is not open/i` nárok smaže. Jinak u `action === 'status'` připojí k výstupu `\nWeb Design: status is read-only. Next use design draft (or design with action html) for a blank desktop and mobile concept, or design batch in the matching existing file.` (`src/guard/index.mjs:1110` «Web Design: status is read-only.»). Jinak, pokud výsledek nezačíná `design ` a neobsahuje `autosave failed`, nárok smaže: `draft` s výsledkem začínajícím `Draft saved to `; `html` s `htmlBoardsReady(result, args.widths)`; `run` s `command` odpovídajícím `/^node\.(create|set|update)$/`; `batch`, v jehož `commands` (pole nebo JSON řetězec) je takový krok.
3. `short = g.shrink(tool, args, output)` (jen `todowrite`, `06-guard-rizeni.md`); když není `null` a výstup je řetězec, nahradí ho (log `shrink`).
4. `bash`: `shellMeta = {exit, truncated}` z `output.metadata`. `bg = before.background`, jen když se `command` i `workdir` shodují s `args`.
5. `note = g.after(tool, args, output.output, {widened, shellMeta, backgroundLaunch: !!bg})` (poznámky proti smyčkám, `06-guard-rizeni.md`).
6. S `bg`: z výstupu `/Running `([^`]+?\.exe)/` nastaví `lastApp`; `note = appendGuardNote(note, bg.note)`.
7. Kontroly po editu (`src/guard/index.mjs:1146` «if (opts.autoCheck !== false && /^(edit»): `opts.autoCheck !== false`, `edit|write|multiedit`, `file = args.filePath || args.file_path`.
   - `opts.browser !== false` a `/\.x?html?$/i`: `inspectPage({url: opts.browserUrl || CZEK_BROWSER_URL, root, file, tool})` z `render-check.mjs` (`src/guard/index.mjs:1149` «const audit = await inspectPage(»; popis v `09-guard-weby-a-hry.md`). Neprázdný výsledek (hotový blok `<system-reminder>`) se připojí přímo k `output.output`.
   - Je-li `broken.current(sid, compilerTurn)`, `autoCheck(abs, {structured: true, owner: sid, ownerCurrent})` (6.13); výjimka → log `autocheck-error`, prázdný výsledek.
   - Když turn po kontrole neplatí, poznámkou je `czek-guard: the inline check belongs to a previous or unverified request, not verification of the current task.` Když platí, `broken.record(sid, checked, compilerTurn)`. Neprázdný text: log `autocheck` a `appendGuardNote`.
8. Desktopové zásahy, jen když `desk` existuje (6.10). Větve se vylučují:
   - `file` a `read|edit|write|multiedit`, soubor patří do projektu Tauri/Electron: `tools.browser` a appka v prohlížeči neotevřená → `tell('hint')`; u jiného než `read` `desk.turn.edited`, `tell('drag')`, `tell('port')`.
   - jinak `look` s výstupem `/^Screenshot of/` → `desk.turn.looked(sid)`.
   - jinak `browser`, když výstup odpovídá `/(?:^|\n)Opened the desktop app /`, nebo je appka otevřená a `args.action` odpovídá `/^(?:act|shot|snapshot|eval)$/` → `desk.turn.looked(sid, live)`, `live` = výstup řádek `Opened…` neobsahuje.
   - jinak `bash` s `before.startedAt`: při `tools.browser` text `desk.builds.after(sid, before.typed, doba, {cwd: args.workdir, dir})` se připojí pokaždé, když je neprázdný (log `desktop-build`), a `tell('start')`.
   - `tell(kind)` připojí text jen jednou pro `sid + kind` a zapíše log `desktop-<kind>` (`src/guard/index.mjs:1167` «const tell = (kind, text, about) =>»).
9. `opts.footYear !== false` a `file`: `footYearCheck` (`src/guard/footyear.mjs:21` «export function footYearCheck(»): jen `edit|write|multiedit`, `.html/.htm`, jednou na `session|soubor`, soubor do 2 000 000 B, roky ≥ 1990 různé od aktuálního v copyrightu. Text: `The copyright line in NAME says ROKY, but the current year is ROK. Fix the year (or write it with JavaScript: new Date().getFullYear()).` Log `foot-year`.
10. Je-li výstup řetězec (`src/guard/index.mjs:1200` «const shaped = shapeShell(output.output, args?.command);»): `bash` → `shapeShell` (6.7), log `shape` při zkrácení o víc než 2000 znaků; `edit` a `multiedit` → `output.output += editResult(output.metadata?.diff, file)`.
11. `again = sameOut?.check(sid, tool, output.output)` (6.6); neprázdný text výstup nahradí (log `same-output`).
12. `before3 = stepCalls[sid] > 1 ? 0 : readStreak[sid] || 0`. `streak = many && tools.read_many && readOnly(tool, args) ? max(0, before3) + 1 : 0`. Když `streak` je nenulový násobek 3: `STREAK_NOTE(streak)` a `readStreak[sid] = 0` (`src/guard/index.mjs:1208` «if (streak && streak % 3 === 0)»).
13. `edits = many && isEdit(tool) ? max(0, -before3) + 1 : 0`. Při `edits % 3 === 2`: `EDIT_STREAK_NOTE(edits)` a `readStreak[sid] = 0` (`src/guard/index.mjs:1214` «if (edits % 3 === 2)»).
14. `before.backup`: `The previous version was saved as BACKUP. Tell the user that the old file was replaced and where the copy is.`
15. `before.editFix` a nástroj `edit`: připojí text opravy (6.3).
16. Neprázdná poznámka: log `note`; je-li výstup řetězec, `output.output += note`.

`appendGuardNote(note, text)` (`src/guard/index.mjs:114` «function appendGuardNote(note, text) {»): když `note` končí `\n</system-reminder>`, vloží `\n` + `text` před tento konec; jinak vrátí `note + '\n\n<system-reminder>\n' + text + '\n</system-reminder>'`.

### 4.1 Chyba nástroje (hook `event`)

Při události `message.part.updated`, kde `part.type === 'tool'` a `state.status === 'error'` (i po výjimce z `before`), se pro každý `callID` jednou (`failedSeen`, nad 500 nejstarší) provede: `args = state.input ?? pending.get(key)?.args`, `pending.delete(key)`, log `tool-fail`, `guard.fail(tool, args, error)` (`src/guard/index.mjs:1462` «.fail(p.tool, args, p.state.error);», `06-guard-rizeni.md`).

## 5. Hook `tool.definition`

`toolDescHook` (`src/guard/index.mjs:949` «'tool.definition': async (input, output) => {») zkracuje popisy nástrojů (`tooldesc.mjs`, viz `07-guard-vstup.md`).

## 6. Moduly a algoritmy

### 6.1 args.mjs: opravy argumentů před voláním

Vstup: `(tool, args)`. Změny se dělají na místě. Vrací pole popisů (jen pro log).

Pořadí v `fixArgs` (`src/guard/args.mjs:60` «export function fixArgs(tool, args, dir = '') {»):

1. Argument není objekt nebo je pole → nic (`src/guard/args.mjs:62` «if (!args»).
2. Aliasy (`ALIAS[tool]`): pokud `args[klíč]` není `undefined`, přeskočí se. Jinak se hledá první jméno z pole, jehož hodnota je řetězec (u `replaceAll` i boolean). Hodnota se přesune na klíč a původní jméno se smaže (`src/guard/args.mjs:64` «for (const [key, names] of Object.entries(ALIAS[to»).
3. Volitelné (`OPTIONAL[tool]`): hodnota `null`, nebo prázdný řetězec (kromě `path`), se smaže (`src/guard/args.mjs:69` «for (const key of OPTIONAL[tool]»).
4. Čísla (`NUM[tool]`): řetězec odpovídající `/^\s*\d+(?:\.\d+)?\s*$/` se převede na `Number` (`src/guard/args.mjs:70` «for (const key of NUM[tool]»).
5. Logické hodnoty (`BOOL[tool]`, jen `edit.replaceAll`): řetězec odpovídající `/^(?:true|false)$/i` (po `trim`) se převede na boolean (`src/guard/args.mjs:75` «for (const key of BOOL[tool]»).
6. `task.task_id`, pokud je řetězec a nezačíná na `ses`, se smaže (`src/guard/args.mjs:77` «if (tool === 'task' && typeof args.task_id === 'st»).
   Před tím ještě cesty (`PATHS[tool]`): uvozovky poslané jako součást cesty (`"src/sort.js"`) se odstraní a tabulátor nebo nový řádek, který JSON přečetl z `src\test.js`, se vrátí na zpětné lomítko.

Hned po `fixArgs` se u nástroje `bash` na Windows opraví cesty se zpětnými lomítky mimo uvozovky (`winpath.mjs`,
`src/guard/winpath.mjs:43` «export function fixWinPaths(command, cwd»): bash lomítka spolkne, takže `cd C:\Users\x && npm test` propadne
vždycky (Nemotron takhle začínal 7 % příkazů). Mění se jen slovo mimo uvozovky, které začíná písmenem disku, a relativní cesta, která po
převodu opravdu existuje; u `cd` i cesta s mezerou, když taková složka je. Obsah uvozovek a heredoc zůstává, dvojitá lomítka taky.
Opraví se i cesta s promíchanými lomítky (`C:/Users/x\AppData/…`) a bez disku (`cd /Users/x/projekt`; takhle začínalo 11 z 63 měřených běhů).

**`/tmp` uvnitř kódu** (`fixTmpInCode`): v Git Bashi je `/tmp` složka TEMP. Argument programu bash přeloží, kód v `python -c`, `node -e` nebo `python - <<EOF` ne, a tam znamená `C:\tmp`. Model pak dvěma kroky pracoval se dvěma různými soubory téhož jména; jeden běh nad tím strávil přes 40 kroků (2. 1. 2027). V kódu, který příkaz rovnou spouští, se proto `/tmp` nahradí skutečnou složkou. Obsah zapisovaných souborů (`cat > x <<EOF`), skripty s `#!/` a příkazy přes ssh, docker nebo wsl se nemění. V nástrojích pro soubory totéž dělá `fromBash` v `args.mjs` (`/c/Users/…`, `/tmp/…`).

**Úprava bez `filePath`** (`fileOf` v `args.mjs`): doplní se soubor upravený v tomhle zadání nebo naposledy, když hledaný text obsahuje právě jednou a je jediný.

**Hotová migrace** (`doneMigration` v `codefacts.mjs`): úprava migrace, která už je v Gitu, se hned u úpravy vrátí k nové migraci. Rails, Django, Alembic, Prisma, Laravel, Supabase i `migrace/001_x.sql`.

**Starší kódování** (`src/guard/encoding.mjs`): soubor, který není v UTF-8 (windows-1250, ISO 8859-2, windows-1252, UTF-16), model při čtení dostane správně a jednou s větou, čím ho otevřít v programu. OpenCode by při úpravě celý soubor uložilo s náhradními znaky a háčky zničilo, proto se před úpravou převede do UTF-8 a po ní zpátky. Znak, který v tom kódování není, úpravu odmítne a soubor zůstane. Když nástroj skončí chybou, původní soubor vrátí `undo`. `CZEK_ENCODING=0` vypne.

Log `win-path`, vypnutí `CZEK_WINPATH=0`, test `test/guard-winpath.mjs` (ověřuje skutečným Git Bashem).

Cesty s jedním zpětným lomítkem uvnitř argumentů (`loosejson.cjs`): model pošle seznam `files` nebo pole `edits` jako text
`["C:\\Users\\x\\a.js"]` bez zdvojených lomítek, což není platný JSON. Dřív se seznam rozsekal na nesmysly (Nemotron 3.5 Super: 5 nepovedených
čtení na začátku úkolu) a skupina úprav skončila chybou „Missing key filePath“. `looseJson` neznámé lomítko zdvojí, `looseList` vezme i
`[a.js, b.js]` bez uvozovek a neukončené pole, `pathBack` vrátí `\t` a `\n` v cestě zpátky na text. Používá je `read` (`readlist.mjs`),
`read_many` (`readmany.mjs`) a rozepisování `edit_many` v proxy (`src/editMany.js`), které tak opraví i jedinou úpravu s neplatným JSON.
Test `test/guard-loosejson.mjs`.

Tabulky (doslova):

| Tabulka | Nástroj | Obsah |
|---|---|---|
| `NUM` | read | `offset`, `limit` |
| `NUM` | bash | `timeout` |
| `NUM` | grep, glob | `limit` |
| `NUM` | webfetch | `timeout` |
| `BOOL` | edit | `replaceAll` |
| `FILE` | read, write, edit | `filePath` ← `file_path`, `filepath`, `path`, `file`, `filename`, `file_name` |
| `ALIAS.write` | write | `content` ← `contents`, `text`, `file_text`, `data` |
| `ALIAS.edit` | edit | `oldString` ← `old_string`, `old_str`, `oldText`, `old_text`, `search`; `newString` ← `new_string`, `new_str`, `newText`, `new_text`, `replace`, `replacement`; `replaceAll` ← `replace_all` |
| `ALIAS.bash` | bash | `command` ← `cmd`, `script` |
| `ALIAS.grep` | grep | `pattern` ← `query`, `regex`, `search`; `include` ← `glob`, `include_pattern` |
| `ALIAS.glob` | glob | `pattern` ← `glob`, `query` |
| `ALIAS.webfetch` | webfetch | `url` ← `uri`, `link` |
| `ALIAS.apply_patch` | apply_patch | `patchText` ← `patch`, `input`, `patch_text` |
| `OPTIONAL` | read | `offset`, `limit` |
| `OPTIONAL` | bash | `timeout`, `workdir` |
| `OPTIONAL` | grep | `path`, `include`, `limit` |
| `OPTIONAL` | glob | `path`, `limit` |
| `OPTIONAL` | webfetch | `timeout`, `format` |
| `OPTIONAL` | edit | `replaceAll` |
| `OPTIONAL` | task | `task_id` |

Nedoplňuje se chybějící `newString`, protože by se mohl smazat kód (komentář `src/guard/args.mjs:4` «// chybějící newString se nedoplňuje (mohlo by to»).

Popisy změn pro log `args`: `JMÉNO → klíč`, `klíč prázdné`, `klíč jako číslo`, `klíč jako ano/ne`, `neplatné task_id`. Boolean vzniká jako `/true/i.test(hodnota)`.

### 6.2 readlist.mjs: read bere seznam souborů

Od 31. 12. 2026 dostane model místo dvojice `read` + `read_many` jeden nástroj `read` s jediným povinným parametrem `files` (seznam textů, každý s případným rozsahem `"src/b.js:120-260"`). Důvod: ve skutečných záznamech uživatele (6 357 kroků) mělo 94 % kroků jediné volání a `read_many` vedle `read` modely většinou nepoužily; se seznamem přímo v `read` si tři volné modely (Nemotron 3.5 Lightning, Gemini 3.1 a 3.5 Flash-Lite, na každém 18 stejných situací ze skutečného OpenCode) vzaly v jedné odpovědi průměrně 4,2 souboru místo 3,1 a čtení jediného souboru kleslo ze 17 na 8 případů. Celé úlohy (4 dvojice běhů) rozdíl v počtu kroků neukázaly, rozptyl mezi běhy je větší.

1. `tool.definition` vymění popis a schéma (`READ_DESC`, `READ_SCHEMA`).
2. Před voláním `splitRead` (`src/guard/readlist.mjs` «export function splitRead(») vybere jeden soubor pro vestavěný `read`: přednost má to, co `readMany` nesmí nebo neumí (mimo projekt, `.env`, obrázek, PDF), jinak první existující. Povolení tak dál řeší OpenCode.
3. Zbytek seznamu přečte po volání `readRest` a připojí za výstup. Chybějící soubor zbytek nezastaví.
4. Úzký výřez `widen` rozšíří na 150 řádků, soubor do 200 řádků dá celý. Šířka je z 1 293 skutečných výřezů: 150 řádků ušetří 2,0 % kroků a přidá 54 řádků na výřez, 220 řádků 2,7 % a 94, 600 řádků 4,0 % a 302. `sed -n` v bashi se nerozšiřuje: přidané řádky by stály víc tokenů, než ušetří kroky.

OpenCode ukládá do historie tentýž objekt argumentů, který dostane plugin. `hidden` (`src/guard/plan.mjs` «export async function hidden(») proto z argumentů `files`, `plan` a `step` na dobu práce vyjme a pak je vrátí. Cesta prvního souboru (`filePath`) v uložené historii zůstane kvůli zobrazení v okně, z dotazu pro model ji odebere `cleanReads` až po ostatních úpravách zpráv. `CZEK_READ_LIST=0` vrátí původní `read` a `read_many`.

### 6.2a plan.mjs: seznam úkolů bez kroků navíc

`todowrite` je vypnutý: slabší model volá v kroku jediný nástroj, takže každá změna seznamu stála celý krok, a založený seznam často zůstal na „0 of 6“. Seznam proto nesou nepovinné parametry běžných nástrojů: `step` u `read`, `bash`, `edit`, `write`, `glob`, `grep`, `browser` a `design`, `plan` jen u `read`, `bash`, `glob` a `write`, kterými úkoly začínají. Vestavěné nástroje dávají pluginu jen schéma Effect, proto je jejich přesné schéma v `BUILTIN`; hlídá ho `test/oc-plan.js`.

- Připomínka (`Plans.ask`): když zadání vypadá na víc kroků (úkol, ne otázka, váha podle `effort.cjs` vyšší než `low`) a seznam ještě není, přidá se k výsledku prvního nástroje věta s prosbou o `plan`, nejvýš dvakrát za zadání. Změřeno: bez ní seznam založil 1 dotaz z 15, s ní obě Gemini Flash-Lite 8 z 8. Nemotron 30B ho nezaloží nikdy; práci to neovlivní.
- Opsaný seznam: Gemini posílala `plan` znovu v každém volání, protože ho viděla ve své historii. Když už seznam je, opsaný se do historie nevrací a přepsat ho může jen nový se třemi a více kroky a platným číslem.
- `Plans.take` posune stav; změna jde do okna v metadatech volání (`czekPlan`), viz kapitola 03 §10.4.
- `edit_many` má `step` také, `src/editMany.js` ho předá první úpravě a v historii vrátí na místo.
- `CZEK_PLAN=0` vypne.

### 6.2b slowbuild.mjs: opakované dlouhé sestavení

Od druhého release sestavení, které trvalo aspoň 90 s, dostane agent radu na rychlejší kontrolu (`cargo check`, ladicí sestavení, dev server) a sestavit naplno až na konci. V jednom skutečném chatu zabralo asi 40 sestavení Tauri 185 z 300 minut práce nástrojů. `CZEK_SLOW_BUILD=0` vypne.

### 6.2ba timedout.mjs: příkaz, kterému vypršel čas

OpenCode na Windows neumí ukončit `find` a `grep` uprostřed čtení disku: `handle.kill(...).orDie` spadne, celý výpis se zahodí a model dostane jen `Unknown: ChildProcess.kill (…)`. V chatech uživatele to bylo 27×, vždy po dvou minutách čekání.

- `restoreLost` (`src/guard/timedout.mjs` «export function restoreLost(») dá do dotazu pro model místo vnitřní chyby to, co příkaz stihl vypsat (zůstává v `state.metadata.output`), délku limitu a radu. Uložený krok se nemění.
- `scanLimit` zkrátí příkazům, které jen prohledávají složky, limit na 40 s. Ze 159 skutečných takových příkazů jich déle běželo 18 a výsledek dal jediný. Limit nad 120 s, který si model řekne výslovně, platí.
- `CZEK_TIMED_OUT=0` vypne.

### 6.2bb order.mjs: pořadí volání v jednom kroku

OpenCode spouští všechna volání jedné odpovědi zároveň. Model přitom posílá úpravu a za ní test a počítá, že jdou po sobě; v chatech uživatele začal příkaz před koncem úpravy v 11 ze 16 takových kroků. `StepOrder` (`src/guard/order.mjs` «export class StepOrder») proto podrží `bash`, `read`, `grep`, `glob`, `look` a `browser`, dokud neskončí úpravy zaregistrované před nimi (nejdéle 120 s, úprava může čekat na svolení). Čtení a příkazy mezi sebou běží dál souběžně. Nepovedená úprava čekání ukončí hned.

### 6.2bc frames.mjs: řádky, na které ukazuje chyba

Výpis `node --test` a pád skriptu ukážou `queue.test.js:29:10`, ne kód. Když příkaz selže, `Frames.note` (`src/guard/frames.mjs` «export class Frames») přidá k výsledku nejvýš tři místa v projektu: šest řádků před, označený řádek a jeden za ním. Přeskočí `node_modules`, soubory mimo projekt a řádky, které už ve výpisu jsou (rustc, vitest, pytest). Když tatáž chyba (místo a hláška) přežije dvě další úpravy, přidá upozornění s konkrétními hodnotami (`facts`: vlastní hláška testu, skutečná a čekaná hodnota). Rada se s dalšími pády mění (`stuckText`): 2–3 přežité úpravy projít přesně ten vstup kódem, 4–6 spustit krátký příkaz s mezivýsledky, od 7 přestat a říct uživateli, který test neprochází. K druhému a čtvrtému stejnému pádu se přidají další volání týchž funkcí z téhož testu (`uses`; řádky s poznámkou napřed), k třetímu a pátému naposledy upravený soubor, jak je na disku (`current`, do 160 řádků). Po pokynu přestat vrací `gaveUp` true a závěrečná kontrola už model neposílá opravovat totéž, pokud selhání přiznal. Nová zpráva uživatele počítadla smaže. Stejná věta dokola nepomohla: Gemini 3.1 Flash-Lite ji dostala 12× a opravovala dál totéž. Podnět: Gemini 3.5 Flash-Lite kvůli jednomu řádku testu osmkrát přepsala soubor a šestkrát četla celý test. `CZEK_FRAMES=0` vypne.

### 6.2bd keep-tests.mjs: „testy neměň“

`testsRule` pozná ve zprávě uživatele zákaz měnit testy (česky i anglicky) a `KeepTests` pak v relaci odmítne `edit`, `multiedit`, `write`, `apply_patch` i zápis přes bash (`sed -i`, `>`, `tee`, `rm`, `mv`) do existujícího souboru testu. Nový test vytvořit smí. Zákaz trvá, dokud uživatel změnu testů sám nechce. U pomocného agenta platí zákaz z hlavního chatu (`checkAll`, dotaz na `parentID` jen když mění test). Podnět: Gemini 3.1 Flash-Lite změnila očekávanou hodnotu v testu a ohlásila, že testy procházejí. `CZEK_KEEP_TESTS=0` vypne.

### 6.2c readmany.mjs: nástroj read_many (jen s `CZEK_READ_LIST=0`; funkce čtení používá i readlist.mjs)

Registrace: `readManyTool(plug, ctx, {grep})` (`src/guard/readmany.mjs:86-105` «export function readManyTool(plug, ctx, { grep = n»). Nástroj se přidá jako `tools.read_many` (`src/guard/index.mjs:539` «if (many && !readList) { const plug = await loadP»), když je `many` (`CZEK_READ_MANY !== '0'` a `opts.readMany !== false`, `src/guard/index.mjs:530` «const many = opts.readMany !== false && process.en»).

Popis nástroje pro model (doslova, `src/guard/readmany.mjs:96` «description: [», spojené `\n`). První věta: `Read several files (or parts of files) and run several searches in ONE call.` Druhá: `Use it instead of read, grep, cat or sed whenever you need two or more things: every separate message costs the user about 30 seconds.` Poslední řádek: `Example: {"files":["src/index.js","src/db.js:1-120","test/db.test.js"],"searches":["createUser\\\\(","TODO"]}`. Celkem 714 znaků. Argumenty: `files` (max 20), `searches` (max 8), `path` (jen pro hledání).

Vstupní seznamy (`list`, `src/guard/readmany.mjs:17` «const list = (v) => {»): řetězec se rozdělí na řádky (nebo se pokusí o `JSON.parse`, pokud začíná `[`); jinak (nezačíná `[` nebo `JSON.parse` selže) se řádky po `trim` bez prázdných berou jako položky; pole se vyfiltruje od `null` a prázdných řetězců; samotný objekt se zabalí do pole; jiná hodnota dá prázdný seznam. Zdroje seznamů: `args.files ?? args.paths ?? args.file` a `args.searches ?? args.search ?? args.patterns`.

Adresa souboru (`target`, `src/guard/readmany.mjs:16-26` «export function target(x) {»):
- objekt: `path`/`filePath`/`file`, `offset`/`start`/`from` (min. 1), `limit` (počet řádků), `end`/`to`;
- řetězec: odstraní uvozovky a zkouší regulární výraz `/^(.*?[^:\\/]):L?(\d+)(?:\s*[-–,:]\s*L?(\d+))?$/`. Bez shody se celý řetězec bere jako cesta (od řádku 1, bez konce). Shoda s jedním číslem znamená okolí: od `číslo − 20` (min. 1) do `číslo + 100`. Shoda s dvěma čísly znamená rozsah. Konec menší než začátek (nebo 0) znamená do konce souboru. U objektu je konec `end ?? to`, jinak `od + limit − 1`, jinak 0.

Načtení souboru (`load`, `src/guard/readmany.mjs:31-44` «function load(t, root) {»), v tomto pořadí:
1. Prázdná cesta → `(empty path)`, chyba `no path given`.
2. Mimo kořen projektu (`path.relative` začíná `..` nebo je absolutní) → `outside the project – use the read tool for it`.
3. Název souboru odpovídá `/^\.env(?!\.(?:example|sample|template)$)/i` → `secrets file – use the read tool, the user decides`.
4. `fs.statSync`; `realpath` mimo projekt → `link outside the project – use the read tool for it`. Chyba stat → `not found` + případně `; did you mean X or Y?` (`near`, hledání stejného jména v podsložkách do hloubky 5, nejvýš 4000 položek, přeskakuje `.git`, `node_modules`, `target`, `dist`, `build`, `.venv`, `venv`, až 3 nálezy).
5. Složka: výpis položek (bez `.git`), řazeno složky první a podle názvu, nejvýš 200 položek, složky s koncovým `/`.
6. Velikost nad 5 MB (`NODE_BIG = 5e6`) → `N MB – use searches or read with offset/limit`.
7. Binární: nulový bajt v prvních 4000 bajtech → `binary file – use the read tool for images and PDFs`.
8. Čtení jako UTF-8, odstraní BOM, rozdělí na řádky (`/\r?\n/`), poslední prázdný řádek se zahodí.
9. `from` větší než počet řádků → `has only N lines`.
10. Řádky se vypisují jako `N: text`. Řádek delší než 1500 znaků se zkrátí a připojí se ` … [line cut]`.

Hledání (`src/guard/readmany.mjs:72` «const found = await Promise.all(searches.slice(0,»): každý dotaz je `pattern`, `path` (nebo `args.path`) a `include` (nebo `args.include`). Složka mimo projekt → `outside the project – use the grep tool for it`. Volá se `grep.execute` (nástroj grep z `search.mjs`); bez něj `search is not available, use the grep tool`; výjimka → `failed: …`.

Rozdělení rozpočtu (`shares`, `src/guard/readmany.mjs:61` «export function shares(sizes, total) {»): celkový limit `TOTAL = 42000` bajtů (komentář: OpenCode uřízne výstup nad 51 200 bajtů). Malé bloky se dají celé, zbytek se rozdělí rovným dílem mezi větší (seřazeno vzestupně).

Zkrácení bloku nad přidělený díl: vezmou se řádky od začátku, dokud se vejdou, zbytek se zahodí. Patička:
- soubor: `[cut to fit; continue with "NAME:OD-DO"]` (`OD = poslední + 1`, `DO = min(total, poslední + 400)`);
- hledání: `[more matches – narrow the pattern or add path]`.

Hlavičky bloků:
- soubor celý: `=== NAME (N lines, whole file) ===`;
- část: `=== NAME (lines A-B of N) ===`;
- složka: `=== NAME/ (N entries) ===`;
- hledání: `=== search "PATTERN" ===`;
- chyba: `=== NAME === TEXT`.

Duplicity: stejný klíč (cesta, od, do) se čte jen jednou (`src/guard/readmany.mjs:71` «for (const x of files.slice(0, MAX_FILES)) { const»). Nad 20 souborů: `[only the first 20 files were read]`, nad 8 hledání: `[only the first 8 searches were run]`. Bez souborů a hledání: `Nothing to read: pass files (["src/a.js", "src/b.js:120-200"]) and/or searches (["regex"]).`

Poznámky k sérii (`src/guard/readmany.mjs:130` «export const STREAK_NOTE = (n, readList»):
- `STREAK_NOTE(n)`: `czek-guard: N messages in a row with a single read or search. If you already know other files, line ranges or names you need, get them all now with one read_many call ({"files":["a.js","b.js:100-180"],"searches":["name"]}).`
- `EDIT_STREAK_NOTE(n)`: `czek-guard: N messages in a row with a single edit. If you already know the next changes, send them all in one message as separate edit/write calls (or, when the race proxy offers it, `now in one edit_many call ({"edits":[…]})`), also several for one file. Each message costs a whole round trip.`

Klasifikace (`readOnly`, `isEdit`, `src/guard/readmany.mjs:116` «const READ_CMD = /^\s*(?:cd\s+(?:"[^"]+"»):
- `readOnly(tool, input)`: `/^(read|grep|glob|list)$/` nebo `bash`, jehož `command` odpovídá `READ_CMD` = `/^\s*(?:cd\s+(?:"[^"]+"|'[^']+'|\S+)\s*(?:&&|;)\s*)?(?:cat|sed\s+-n|head|tail|grep|rg|ls|find)\b[^>]*$/` (bez přesměrování `>`).
- `isEdit(tool)`: `/^(edit|write|multiedit|apply_patch)$/`.

Ve výsledcích hledání se před rozdělením místa odstraní předpona kořene (`root` + oddělovač i tvar s `/`), `src/guard/readmany.mjs:77` «const bodies = [...got.map((g) =>». Popisy argumentů: `files` `Files to read, e.g. ["src/a.js", "src/b.js:120-200"]. Max 20.`, `searches` `Regex patterns to search for, e.g. ["createUser\\("]. Max 8.`, `path` `Only for searches: folder to search in. Omit for the whole project.` Kořen je `toolCtx.directory`, `ctx.directory`, `process.cwd()`; hledání volá `grep.execute` se stejným `toolCtx`.

### 6.3 edit-fix.mjs: oprava oldString podle souboru

Vstup: `fixEdit(args, root)` (`src/guard/edit-fix.mjs:97-108` «export function fixEdit(args, root) {»). Pracuje jen, když `filePath` a `oldString` jsou řetězce, soubor existuje, je běžný a nemá víc než `MAX_FILE = 1024 * 1024` bajtů. Výsledek: `null` (nic neměnit) nebo `{how, lines, note}`. `args.oldString` a `args.newString` se přepíší.

Funkce `repairEdit(content, oldString, newString, replaceAll)` (`src/guard/edit-fix.mjs:54-94` «export function repairEdit(content, oldString, new») v pořadí:

1. Nic, pokud některý vstup není řetězec nebo je `oldString` jen bílé místo (`src/guard/edit-fix.mjs:55` «if (typeof content !== 'string'»).
2. Pokud `oldString` (po převodu CRLF na LF) je v souboru doslova, vrátí `null` (`src/guard/edit-fix.mjs:57` «if (text.includes(old)) return null;»).
3. Pokud se shoduje jen po `trim` řádcích, vrátí `null` (opravu zvládne OpenCode sám), `src/guard/edit-fix.mjs:59` «if (`\n${trimmed(text)}\n`.includes(`\n${trimmed(o».
4. Čísla řádků z výstupu `read`: pokud `oldString` obsahuje řádky ve tvaru `N: `, `N\t` nebo `N| ` (regulární výraz `/^\s*\d+(?:: ?|\t|\| ?)(.*)$/` na každém řádku, prázdný poslední řádek je povolen), odstraní se. `newString` se očistí stejně, jde-li to (`noNum(next) ?? next`). Pokud je čistý `oldString` v souboru právě jednou (při `replaceAll` aspoň jednou), použije se (`how`: `line numbers copied from the read output`). Je-li v souboru, ale vícekrát bez `replaceAll` → `null`. Není-li tam, rekurze s očištěnými texty a `how` = `line numbers copied from the read output; …`; selže-li, `null`.
5. Typografické znaky (`CHARS`): uvozovky `‘’‚‛` → `'`, `“”„‟` → `"`, pomlčky `‐`–`―` a `−` → `-`, mezery `\u00A0`, `\u2002`–`\u200A`, `\u202F`, `\u205F`, `\u3000` → mezera. Pokud po převodu je přesně jeden výskyt, použije se skutečný text ze souboru (`how`: `quotes or dashes differed`) a `carry` přenese změnu.
6. Při `replaceAll` nebo `oldString.trim().length < MIN` (10) → `null`.
7. Hledání okna (`src/guard/edit-fix.mjs:76-93` «const tail = /\n$/.test(old), L = (tail ? old.slic»): `n` řádků `oldString` (bez koncového `\n`, koncové mezery řádků pryč). Jen když `n > 2`, musí mít okno ze souboru aspoň jeden opěrný řádek (index 0, `n − 1` nebo `n >> 1`) shodný po `trim`. Počet nebílých znaků okna se nesmí lišit o více než `block.length * 0.1`. Počítá se `score`, pokud `≤ 0.1`, přidá se do kandidátů. Limit výpočtu `WORK = 60e6` (součet `block.length²`), při překročení `null`.
8. Kandidáti se řadí podle skóre. `null`, pokud není žádný, nebo má druhý kandidát skóre menší než `max(best*2, best+0.04)`.
9. Když `oldString` i `newString` končí `\n`, koncový `\n` se z nového textu odřízne a na konci se vrátí; takové okno na posledním řádku souboru → `null`. Řádky `newString` se zbaví koncových mezer a změna se přenese (`carry`, `src/guard/edit-fix.mjs:43` «function carry(real, old, next) {»): `s` shodných řádků na začátku a `e` na konci starého a nového textu zůstane podle souboru; v prostřední části se každý nový řádek, který se rovná neprázdnému starému řádku lišícímu se od souboru, nahradí řádkem souboru. Nahrazovaný úsek `R` musí být v souboru právě jednou.

Skóre (`score`, `src/guard/edit-fix.mjs:40` «const score = (a, b) => { const max = Math.ceil(b.»): Levenshteinova vzdálenost (`distance`, s odříznutím shodného začátku a konce a s limitem) na řádcích; rozdíl jen v mezerách se váží `SPACE = 0.1`; výsledek se dělí délkou bloku.

Poznámka pro model (`src/guard/edit-fix.mjs:105-106` «const show = r.real.length > 1200 ? r.real.slice(0»): `oldString did not match the file exactly (HOW). The edit was applied to lines A-B; the text there was:\nTEXT\nLines you did not change were kept as they are in the file.` Text je zkrácen na 1200 znaků a `…` (`src/guard/edit-fix.mjs:105` «const show = r.real.length > 1200 ? r.real.slice(0»). Poznámka se připojí až po `tool.execute.after` (`src/guard/index.mjs:1238` «if (before?.editFix && input.tool === 'edit') note»).

`score(okno, blok)`: `raw` = vzdálenost se stropem `ceil(délka bloku × 0.1 / 0.1)`; 0 → 0; `core` = vzdálenost textů bez bílých znaků se stropem `ceil(délka × 0.1)`; výsledek `(core + max(0, raw − core) × 0.1) / délka bloku`. `lines` = řádek začátku a začátek + počet řádků úseku − 1 (koncový `\n` se nepočítá). U souboru s CRLF se `oldString` i `newString` vrátí s CRLF. Shoda starého a nového úseku → `null`. `replaceAll` je jen `args.replaceAll === true`; jakákoli výjimka v `fixEdit` → `null`.

### 6.4 edit-hint.mjs: tip po neúspěšném editu

Spouští se v `messages.transform` nad poslední zprávou seznamu (`src/guard/edit-hint.mjs:124-176` «export function editHints(messages, { root } = {})»). Vypnutí: `CZEK_EDIT_HINT=0`. Hledá části `edit` s `status === 'error'`, bez `time.compacted`, jejichž chybový text obsahuje `NOT_FOUND_RE` = `/could not find oldstring|oldstring not found|no match found/i` nebo `MULTIPLE_RE` = `/found multiple times|multiple matches|more than once/i`, a bez tipu (`MARK` = `[Czek AI / edit hint]`).

Ochrana cesty (`safeResolve`, `src/guard/edit-hint.mjs:20-36` «function safeResolve(root, filePath) {»): vyloučí názvy `.env*`, `keys.json`, `credentials.json`, `secret(s).json`, `id_rsa`, `id_ed25519`, `id_ecdsa`, `*.pem`, `*.key`, `*.pfx`, `*.p12`. Soubor musí být uvnitř kořene projektu (po `realpath`), běžný a nejvýš 256 KB.

Tipy:
- Více výskytů: pokud `findMultiples` (nejvýš 6 výskytů, čísla řádků) najde aspoň 2, text: `[Czek AI / edit hint] Found at line(s): L1, L2. Include 2–3 unique surrounding lines in oldString (or set replaceAll: true if intended).`
- Nenalezeno, a `newString` (délka ≥ 12) je v souboru: `[Czek AI / edit hint] newString is already in the file (from line N) and oldString is not, so this change has been made. Do not repeat it; continue with the next step.`
- Nenalezeno, jinak `bestWindow`: okno dle skóre řádků (`lineScore`: shoda po normalizaci mezer = 1; podřetězec = `0.72 * poměr délek + 0.2`; jinak podíl shodných slov `[a-z0-9_$]{2,}`). Kotva je první neprázdný řádek `oldString`, kandidát musí mít skóre ≥ 0.35 (více řádků) nebo ≥ 0.45 (jeden řádek). Skóre okna je průměr až 6 řádků (hledání v dalších řádcích do `span + 2`, `span = min(max(oldLines, 1), 12)`). Hranice: `score ≥ 0.48`. Text: `[Czek AI / edit hint] Closest match on disk (FILE:OD-DO).` + ` File uses CRLF line endings.` (pokud soubor má CRLF) + ` Retry edit with the exact indentation/text below:\n` + úryvek. Úryvek: řádky `N: text` od `startIdx − 1` do `startIdx + len + 1`, nejvýš 1000 znaků (`MAX_SNIPPET_CHARS`).

Tip se připojí ke chybovému textu (`src/guard/edit-hint.mjs:174` «last.parts[j] = { ...p, state: { ...p.state, error») a uloží do `known` (`keep`, max 500). Při každém dalším průchodu `restore` vrátí tip ke stejnému `callID` (`src/guard/edit-hint.mjs:116-122` «function restore(messages) {»).

`SENSITIVE_RE` = `/(?:^|[\\/])(?:\.env(?:\.[^\\/]+)?|keys\.json|credentials\.json|secrets?\.json|id_(?:rsa|ed25519|ecdsa)|.*\.(?:pem|key|pfx|p12))$/i` se zkouší na zadané i skutečné relativní cestě. Potřebné vstupy: `filePath || file_path` a neprázdný řetězec `oldString`. Zkouší se nejdřív `MULTIPLE_RE`; při méně než 2 nalezených výskytech se tip nepřidá. `newString` se hledá po převodu CRLF, jen když má po `trim` aspoň 12 znaků. `bestWindow` porovnává neprázdné řádky `oldString`, délka okna je `span`, nahrazuje se jen ostře lepším skóre.

### 6.5 blind-write.mjs: zápis přes soubor, který model neviděl

Vstup: `check(sid, args, root)` pro `write`. Vrací `{block}`, `{backup}` nebo `null`. Vypnutí: `CZEK_BLIND_WRITE=0` nebo `opts.blindWrite === false`.

Pořadí (`src/guard/blind-write.mjs:27-45` «check(sid, args, root) {»):
1. Bez zapamatované historie relace, bez `filePath` nebo bez `content` řetězce → `null`.
2. Cesta uvnitř složky `node_modules`, `.git`, `.czek`, `dist`, `build`, `out`, `coverage` (`SKIP`) → `null`.
3. Soubor neexistuje, není běžný nebo má méně než 300 bajtů (`MIN`) → `null`.
4. Soubor vznikl až v této relaci (`birthtimeMs >= created první zprávy`) → `null`.
5. Klíč `sid|cesta` je v `asked` → odebere se a vrátí se `{backup: save(file, root)}`.
6. Model obsah souboru zná (`known`: název je ve vstupu úspěšného nástroje, nebo ve shrnutí zkrácené historie) → `null`. Nepočítá se `glob`, `list` a příkazy, které obsah neukážou (`touch`, `ls`, `find`, `test`, `wc`, `git add`…, `NO_LOOK`): Gemini 3.1 Flash-Lite udělala `touch` zadání uživatele a pak ho přepsala.
7. Obsah souboru se rovná `content` → `null`.
8. Jinak se klíč přidá do `asked` (max 200) a vrátí se `{block}`.

Text bloku (`src/guard/blind-write.mjs:48` «return { block: `Not written: ${shown} already exi», doslova kostra): `Not written: SHOWN already exists (N characters, changed YYYY-MM-DD) and you have not opened it in this chat. Writing would destroy work that may matter to the user. It begins:\nHEAD\n\nIf this is something else than what you are making, keep it and write to a new name (e.g. NAME-2EXT or a new folder) and tell the user where it is. If the user asked to replace or change this file, read it first, or call write again with the same path.` Délka: pevná část 409 znaků bez proměnných plus `HEAD` (nejvýš 600 znaků, prvních 12 řádků, nebo `(binary file)`, pokud je v souboru nulový znak). Text je větší než 700 znaků, proto je uveden jen začátek a konec.

Záloha (`save`, `src/guard/blind-write.mjs:47-53` «save(file, root) {»): složka `<root>/.czek/zaloha/`, název `YYYY-MM-DD-HH-MM-SS-<basename>` (ISO čas UTC bez milisekund, `:` i `T` nahrazeny `-`), kopie `copyFileSync`. Vrací relativní cestu s `/`, při chybě `''`.

Při druhém zápisu (krok 5) `index.mjs` nastaví `pendingCall.backup` a po `tool.execute.after` připojí větu `The previous version was saved as ...` (`src/guard/index.mjs:1033` «if (b?.backup) { pendingCall.backup = b.backup; gl», `947`).

`SKIP` = `/(?:^|[\\/])(?:node_modules|\.git|\.czek|dist|build|out|coverage)(?:[\\/])/i` se zkouší na zobrazené cestě s `/` a přidaným koncovým `/`, takže vyřadí i soubor s takovým jménem. Zobrazená cesta `SHOWN` je relativní uvnitř kořene, jinak absolutní.

### 6.6 same-output.mjs: totéž znovu

Vstup: `see(sid, messages)` v `messages.transform` a `check(sid, tool, output)` po nástroji. Vypnutí: `CZEK_SAME_OUTPUT=0`.

`see` (`src/guard/same-output.mjs:12-20` «see(sid, messages) {»): projde všechny části `tool` se stavem `completed`, s nástrojem `read|read_many|bash|webfetch|skill|grep` (`TOOLS`), které nejsou `compacted`, a s výstupem délky aspoň 3000 znaků (`MIN`). Uloží mapu výstup → popis (`label`: `nástroj` + `filePath` nebo `command`, `url`, `name`, `pattern`, `files` s mezerami zredukovanými, nad 120 znaků zkráceno na 117 + `…`; bere se první neprázdné z `filePath`, `command`, `url`, `name`, `pattern`, `files`). Zachová `told` z předchozího volání. Max 100 relací.

`check` (`src/guard/same-output.mjs:22-33` «check(sid, tool, output) {»):
1. Výstup kratší než 3000 znaků nebo nástroj mimo `TOOLS` → `null`.
2. Přesná shoda výstupu v `whole` → popis `from`. Nebo výstup je začátek uloženého výstupu delšího o méně než 4000 znaků a následuje `<system-reminder>` (připojená poznámka guardu, `/^\s*<system-reminder>/`).
3. Klíč `tool + délka + prvních 200 + posledních 200 znaků`. Pokud je v `told`, odebere se z něj a vrátí `null` (druhé opakování se pustí celé).
4. Jinak se klíč přidá do `told` a vrátí se text: `Unchanged: the result is identical, character for character, to your earlier call "FROM", which is still in this conversation in full. Use that one; nothing has changed since. (Repeat the call if you really need the text again.)`. Délka je 224 znaků bez `FROM`.

### 6.7 shape.mjs: zkrácení výpisu bash a výpis úprav

Konstanty: `LIMIT = 12000` (běžný strop), `VIEW_LIMIT = 24000` (strop pro `cat`, `sed -n`, `head`, `tail` na jeden soubor), `LINE = 1500`. Vypnutí: `CZEK_SHAPE=0`.

`collapseProgress` (`src/guard/shape.mjs:17-20` «export function collapseProgress(text) {»): pokud text obsahuje `\r`, z každého řádku zbyde poslední neprázdný úsek (jako v terminálu při ukazatelích průběhu).

`shapeShell(output, command, {dir, limit})` (`src/guard/shape.mjs:32-51` «export function shapeShell(output, command = '', {») v pořadí:
1. Výstup není řetězec → `null`.
2. `max` = `limit`, nebo `VIEW_LIMIT`, pokud příkaz odpovídá `/^\s*(?:cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*&&\s*)?(?:cat|sed\s+-n|head|tail)\s[^|;&]*$/`, jinak `LIMIT`.
3. Řádky delší než `LINE` (1500) se zkrátí, pokud celý výstup je delší než `max`: prvních `LINE − 300` = 1200 znaků, text ` … [N characters of this line omitted] … `, posledních 200 znaků (`N = délka − LINE + 100`).
4. Pokud žádný řádek nebyl zkrácen a text se vejde do `max`, vrátí se celý výstup (po `collapseProgress`), nebo `null`, pokud se nic nezměnilo.
5. Jinak se celý výstup uloží do `<tmp>/czek-out/out-<ms>-<5 znaků>.log` (`save`). Staré soubory `out-N-word.log` starší než 864e5 ms (24 h) se smažou (`src/guard/shape.mjs:25` «for (const f of fs.readdirSync(dir)) if (/^out-\d+»).
6. Pokud je text delší než `max`: první `floor(max/3)` znaků (zarovnáno na konec řádku), poslední zbytek (zarovnáno na začátek řádku). Uprostřed:
   `[… N characters, about K lines omitted here. Full output: CESTA (search it with the grep tool or read a range).]`
7. Pokud je text v mezích, ale byly zkráceny řádky: připojí se `[N very long line(s) shortened (minified file?). Full output: CESTA (search it with the grep tool or read a range). For matches inside such lines use: grep -o '.\{0,80\}PATTERN.\{0,80\}'.]` (`src/guard/shape.mjs:49` «} else text += `\n[${long} very long line${long >»). Bez uložení souboru se věta s cestou vynechá.

`editResult(diff, file, max=1100)` (`src/guard/shape.mjs:54-77` «export function editResult(diff, file, max = 1100)»): z unified diffu (`@@ -a +b`) najde nové řádky a jejich čísla. Pokud diff neobsahuje `@@`, vrací `''`.
- Záhlaví: `\nNAME: +A −D. These lines now read (the rest is unchanged, no need to read the file again):` (`−` je U+2212).
- Řádek: `N: text`, text delší než 160 znaků se zkrátí na 160 + `…`.
- Blok nad 12 řádků: prvních 5, pak `…`, posledních 3.
- Smazání bez nových řádků: `N: (lines removed here)`.
- Rozpočet `max` = 1100 znaků; co se nevejde, se nahradí `…` na konci.
- Výsledek se připojí přímo k `output.output` pro `edit` a `multiedit` (`src/guard/index.mjs:1202` «} else if (/^(edit»).

`collapseProgress` při `\r` v textu převede i CRLF na LF. Zarovnání řezu: `a` = za posledním `\n` před `head` (je-li `a < head/2`, pak `head`); `b` = za prvním `\n` od `délka − tail` (není-li, nebo je dál než `tail/2`, pak `délka − tail`); `K` = počet řádků vynechaného úseku. Nelze-li soubor uložit, `Full output:` se vynechá. V `editResult` se hunk čte regexem `/^@@ -\d+(?:,\d+)? \+(\d+)/`, řádky začínající `\` se přeskočí, položka `(lines removed here)` se do rozpočtu nepočítá a bez `file` je jméno `The file`.

### 6.8 wholedisk.mjs: blokace hledání přes celý disk

Vstup: `wholeDisk(command)`. Vypnutí: `CZEK_WHOLEDISK=0`; na Windows zapnuto, na ostatních systémech zapnuto jen s `CZEK_WHOLEDISK=1` (`src/guard/wholedisk.mjs:9` «if (process.env.CZEK_WHOLEDISK === '0'»: `process.env.CZEK_WHOLEDISK === '0' || process.platform !== 'win32' && process.env.CZEK_WHOLEDISK !== '1'`).

Kořen (`ROOT`, `src/guard/wholedisk.mjs:4` «const ROOT = String.raw`["']?(?:\/») je: `/`, `/c`, `/mnt/c`, `X:\` nebo `X:/`, `~`, `$HOME`, `%USERPROFILE%`, `/c/Users`, `X:\Users` (s uživatelem nebo bez něj), případně v uvozovkách. Musí být následován bílým znakem nebo koncem.

Pravidla (`src/guard/wholedisk.mjs:8-12` «export function wholeDisk(command) {»):
1. `find` (volitelně `-H`/`-L`/`-P`) na kořeni, za ním argumenty, bez `-maxdepth 0` až `4` → blokováno.
2. `grep` s `-r`/`-R` (nebo `rg`), za kterým je aspoň jeden další argument a potom kořen zakončený bílým znakem nebo koncem → blokováno.
3. Jinak se příkaz pustí.

Blokace: výjimka `WHOLE_DISK_NOTE`:
`czek-ai: this searches the whole disk or home folder; on Windows that never finishes within the 2-minute limit. Search the project folder with the glob or grep tool, add -maxdepth 3, or ask the user where the file is.`

Příkaz se nespustí. Model dostane text jako chybu nástroje.

Doslova (`String.raw`):
```
ROOT = ["']?(?:\/|\/c\/?|\/mnt\/c\/?|[A-Za-z]:[\\/]*|~\/?|\$HOME\/?|%USERPROFILE%[\\/]?|(?:\/c|[A-Za-z]:)[\\/]+Users(?:[\\/]+[^\s"'\\/]+)?[\\/]*)["']?
FIND = (?:^|[;&|(\n]\s*)find\s+(?:-[HLP]\s+)?ROOT(?=\s|$)([^;&|\n]*)
GREP = (?:^|[;&|(\n]\s*)(?:grep\s+(?:-\S+\s+)*-\w*[rR]\w*|rg)\s[^;&|\n]*\sROOT(?=\s|$)
```
Výjimka z `find` se posuzuje regexem `/-maxdepth\s+[0-4]\b/` na zbytku za kořenem.

### 6.9 widekill.mjs: blokace ukončení sdíleného programu

Vstup: `wideKill(command, said)`, kde `said` je poslední zpráva uživatele. Vypnutí: `CZEK_WIDEKILL=0` (`src/guard/widekill.mjs:21` «if (process.env.CZEK_WIDEKILL === '0') return '';»).

Pořadí (`src/guard/widekill.mjs:20-30` «export function wideKill(command, said = '') {»):
1. Příkaz neobsahuje `taskkill|stop-process|spps|pkill|killall|wmic|\bkill\b` (`ANY`) → `''`.
2. Normalizace: `//taskkill` pryč (`//` na začátku slova před 1–3 písmeny → `/`), `MSYS_NO_PATHCONV=1` pryč.
3. Rozdělení na části (`parts`): pryč jdou těla heredocu (`<<`), části začínající `echo`, `printf`, `git`, `grep`, `rg`, delší než 2000 znaků nebo bez `ANY`.
4. Pět tvarů (`FORMS`): `taskkill … /im NAME`; `Stop-Process -Name NAME` (`stop-process`, `spps`, `kill`); `Get-Process NAME | Stop-Process`; `pkill`/`killall` bez `-f`/`--full`; `wmic … name=NAME … delete|terminate`.
5. Pokud část obsahuje `/fi` s `pid`, `windowtitle` nebo `imagename eq` (kromě `*`), přeskočí se (zúžené na konkrétní okno nebo proces).
6. Jméno bez přípony `.exe`, se musí shodovat s `SHARED` = `^(?:\*|node|electron|bun|deno|python[\d.]*w?|javaw?|dotnet|chrome|chromium|msedge|msedgewebview2|firefox|brave|opera|vivaldi|code|cursor|opencode|czek-ai[\w.-]*|claude|explorer|powershell|pwsh|cmd|bash|sh|git-bash|conhost|windowsterminal|wt)$` (bez rozlišení velikosti).
7. Pokud `asked(name, said)` je nepravda, vrátí se jméno. `asked`: `said` se normalizuje (NFD, bez diakritiky, malá písmena); alias `msedge` → `edge`, `code` → `vs ?code|vscode`, jinak `.` místo nealfanumerických znaků. Musí být shoda `\b(?:ALIAS)` a zároveň `\b(?:zabi|ukonc|zavr|zavir|vypn|sestrel|kill|terminat|stop|clos|quit|end\b)`.

Výjimka (`wideKillNote`, `src/guard/widekill.mjs:36` «export const wideKillNote = (name) => `czek-guard:»): `czek-guard: not run. It would end every NAME on the computer, including the programs the user has open` + (u `node|electron|opencode|czek-ai|bun` ` and czek-ai itself`) + `. End only what you started: a window opened with the browser tool by browser action="close", a program by its PID (taskkill //PID <pid> //T //F), a server by its port (netstat -ano | grep ":3000 " shows the PID). Apps you started with bash in this chat are ended by themselves before a build.` (397 znaků pro `chrome`).

Regulární výrazy (`src/guard/widekill.mjs:7` «const FORMS = [»); `NAME` = `["']?([\w.*-]+(?:\s*,\s*[\w.*-]+)*)["']?`, všechny s příznaky `gi`:
```
\btaskkill(?:\.exe)?\b(?=[^\n;&|]*\/im\s+NAME)([^\n;&|]*)
\b(?:stop-process|spps|kill)\b[^\n;&|]*?-(?:process)?name\s+NAME()
\b(?:get-process|gps)\s+(?:-(?:process)?name\s+)?NAME[^\n;|]*\|\s*(?:stop-process|spps|kill)\b()
\b(?:pkill|killall)\s+(?:-(?!f\b|-full\b)\S+\s+)*NAME()(?=\s*(?:$|[\n;&|>)]|\d>))
\bwmic\b[^\n;&|]*\bname\s*=\s*\\?["']+([\w.*-]+)\\?["']+([^\n;&|]*)\b(?:delete|terminate)\b
```
- `ANY` = `/taskkill|stop-process|spps|pkill|killall|wmic|\bkill\b/i`.
- Normalizace: `/(^|\s)\/\/(?=[a-z]{1,3}\b)/gi` → `$1/`, potom `/\bMSYS_NO_PATHCONV=1\s+/g` → nic.
- Heredoc: `/<<-?\s*(["']?)(\w+)\1[^\n]*\n[\s\S]*?(?:\n\s*\2(?=\s|$)|$)/g` → `\n`; dělení `/\n|;|&+/` (roura nedělí); část se vyřadí, když odpovídá `/^\s*(?:echo|printf|git|grep|rg)\b/`.
- Přeskočení zúženého příkazu: `/\/fi\s+["']?(?:pid|windowtitle|imagename\s+eq\s+(?!\*))/i` na celé shodě.
- Z `m[1]` se jména oddělí čárkou, `trim`, odstraní `.exe`; vrátí se první odpovídající `SHARED` v původní velikosti písmen.

### 6.10 desktop.mjs: projekty Tauri a Electron

Zásahy v `tool.execute.after` a výzva po odpovědi jsou zapnuté, když `opts.desktop !== false` a `CZEK_DESKTOP !== '0'` (`src/guard/index.mjs:137` «const desk = opts.desktop !== false»).

**Rozpoznání** `desktopRoot(path)` (`src/guard/desktop.mjs:17` «export function desktopRoot(p) {»): začne ve složce (u souboru nebo neexistující cesty v rodičovské) a zkouší ji a rodiče, celkem nejvýš 9 složek:
1. `src-tauri/{tauri.conf.json, tauri.conf.json5, Tauri.toml}` → `{root: složka, kind: 'tauri', conf}`;
2. jinak, jmenuje-li se složka `src-tauri` a má jeden z těch souborů → `root` je rodič;
3. jinak `package.json`, kde `dependencies` nebo `devDependencies` mají `electron` a `name !== 'czek-ai'` → `kind: 'electron'`.

`appArg(dir, root)` (`src/guard/desktop.mjs:36` «export const appArg = (dir, root) =>»): relativní cesta od složky chatu s `/`; `.` pro stejnou; když začíná `..` nebo písmenem disku, celá cesta `root`. V textech níže je to `APP`.

**Texty** (kotvy u funkcí):

`hint` (`src/guard/desktop.mjs:40` «export const hintNote = (d, dir) =>»), `KIND` = `Tauri` nebo `Electron`:
```
czek-ai: this is a desktop app (KIND) and you can operate its real window: browser open app="APP", then browser act ref=@e1 do=click|drag|fill with real mouse and keyboard. If the user reports that something in the window does not work, reproduce it there first, then fix it and repeat the same steps there.
```

`drag` (`src/guard/desktop.mjs:55` «export function dragNote(file, args, d,»). Podmínky: `win32`, `kind === 'tauri'`, soubor `/\.(?:[cm]?[jt]sx?|html?|svelte|vue|astro)$/i`, zapisovaný text (`content`, `newString`, `new_string` a `edits[].newString/new_string` spojené `\n`) odpovídá `HTML_DRAG`, a ani `conf`, ani žádný `*.rs` v `src/` vedle `conf` neodpovídá `DRAG_OFF`.
- `HTML_DRAG` = `/["'`](?:dragstart|dragover|drop)["'`]|\bon(?:DragStart|DragOver|Drop|dragstart|dragover|drop)\s*=|\bdraggable\s*[=:]\s*["'{]*\s*true|\bon:(?:dragstart|dragover|drop)\b|@(?:dragstart|dragover|drop)\b/`
- `DRAG_OFF` = `/["']?(?:dragDropEnabled|drag-drop-enabled)["']?\s*[:=]\s*false|\.disable_drag_drop_handler\s*\(/`
```
czek-ai: this is HTML5 drag and drop, and in a Tauri window on Windows it does not work with a real mouse: Tauri replaces the WebView2 drop handler, so dragover and drop never reach the page. It still passes with synthetic events and in a normal browser. For moving things inside the window use pointer events (pointerdown with setPointerCapture, pointermove, pointerup). Only if you really need HTML5 drag and drop, set "dragDropEnabled": false for the window in tauri.conf.json (Tauri then stops reporting files dropped from Explorer).
```

`port` (`src/guard/desktop.mjs:63` «export function portNote(file, args, d) {»): zapisovaný text obsahuje `remote-debugging-port` a soubor neodpovídá `/\.(?:md|txt|sh|ps1|cmd|bat)$/i`:
```
czek-ai: do not leave remote-debugging-port in the app. Every program on the computer could then control the window and read its data. You do not need it for testing: browser open app=… opens the port only for its own test run. Remove it from this file.
```

`start` (`src/guard/desktop.mjs:43` «export function startNote(command, { cwd, dir }»): příkaz odpovídá `START` a `desktopRoot(commandDir(command, cwd || dir))` najde projekt:
- `START` = `/\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:start|dev|electron(?::[\w-]+)?|tauri\s+dev)\b|\b(?:cargo\s+)?tauri\s+dev\b|(?:^|[\s;&|/])electron(?:\.cmd|\.exe)?["']?\s+["']?(?:\.|[a-z]:|\/)/im`
```
czek-ai: you cannot click or type in a window started with bash. browser open app="APP" starts the app by itself in a window you can operate.
```

`commandDir` (`src/guard/desktop.mjs:74` «export function commandDir(command, cwd) {»): vezme první `cd X` (`/(?:^|[\n;&|(]\s*)cd\s+(?:"([^"]+)"|'([^']+)'|([^\s;&|]+))/`), jinak `--manifest-path` (`/--manifest-path[= ](?:"([^"]+)"|'([^']+)'|(\S+))/`), na Windows `/c/…` změní na `c:/…` a vyhodnotí proti `cwd` (jinak `process.cwd()`).

`build` (`src/guard/desktop.mjs:83` «export class BuildClock {»): příkaz odpovídá `RELEASE`, doba ≥ 60 000 ms a jde o desktopový projekt. Relaci se přičte `n` a `ms`; text se vrací při `n === 1` a když `n % 3 === 0`.
- `RELEASE` = `/\btauri\s+build\b|\bcargo\s+(?:\+\S+\s+)?build\b[^\n;&|]*\s(?:--release|-r)\b|\belectron-builder\b|\belectron-forge\s+(?:make|package)\b|\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:dist|package|make|tauri\s+build)(?::[\w-]+)?\b/`
```
czek-ai: this release build took DOBA (N in this chat, SOUČET together). You do not need one to see or test a change: browser open app="APP" LIVE. Finish and check all changes there, then build once for the user.
```
Závorka je jen při `n > 1`. Doba: pod 60 s `S s`, jinak `M min` a při nenulovém zbytku ` S s`. `LIVE` pro Tauri: `runs the development version: changes in the HTML/CSS/JS show up in the open window within a second, Rust changes recompile much faster than a release build`; pro Electron: `starts the app straight from the source in seconds`.

**Neprohlédnuté okno** `DeskTurn` (`src/guard/desktop.mjs:101` «export class DeskTurn {»): `edited()` uloží záznam (`seen: false`, `asked` se zachová), jen když soubor odpovídá `FRONT` = `/\.(?:html?|css|scss|less|[cm]?[jt]sx?|svelte|vue|astro)$/i` a cesta od kořene neodpovídá `NOT_WINDOW` = `/(?:^|[\\/])(?:tests?|__tests__|e2e|scripts?|tools?|node_modules|dist|target|build)[\\/]|\.(?:test|spec|config)\.[cm]?[jt]sx?$/i`. `looked(sid, live)` nastaví `seen`, kromě `live` u Electronu. `due()` vrátí text jen když záznam existuje, není `seen` ani `asked`, a nastaví `asked`. `start()` záznam smaže při nové zprávě uživatele, která není pokračováním. `due` se volá po doběhnutí odpovědi, když je `tools.browser` (`src/guard/index.mjs:1360` «const see = desk && tools.browser ? desk.turn.due»; podmínky větve v `06-guard-rizeni.md`), a text se pošle jako automatické pokračování s důvodem `desktop`:
```
czek-ai: you changed the window of a desktop app (SOUBOR), but nobody has looked at it running since the last change. Open it with browser open app="APP" and do there exactly what the user asked for, with real input: click it, drag it, type into it. Fix what does not work, check it again and then tell the user what you saw. If the app cannot run here, say that you could not check it.
```
Když `tauri.conf.json` obsahuje `remote-debugging-port` (`src/guard/desktop.mjs:68` «export const portLeft = (d) =>»), přidá ` Also remove remote-debugging-port from CONF: it lets any program on the computer control the app.`

**`look`** (`src/guard/look.mjs:71` «const acted = o.canDrive?.() ? lookActionNote»): nezávisí na `CZEK_DESKTOP`. Když jsou nasazené nástroje prohlížeče a otázka odpovídá `ACTION_Q`, přidá se za hlavičku snímku řádek:
- `ACTION_Q` = `/^\s*(?:(?:please|now|then|first|try to)\s+)*(?:click|double-?click|press|tap|type|enter|drag|scroll|hover|open|close|switch|select|navigate|go to|klikn|stiskn|napi[sš]|p[rř]et[aá]hn|otev[rř]i|p[rř]epn)/iu`
```
NOTE: look only takes a picture. Nothing was clicked, typed or opened, so this shows the window as it was. To operate a Tauri or Electron app use the browser tool: browser open app="<project folder or .exe>", then browser act ref=… do=click|drag|fill.
```

### 6.11 launch.mjs: appka a dev server na pozadí

`backgroundize(command, {session, cwd, waitS})` (`src/guard/launch.mjs:235` «export function backgroundize(command, o = {}) {») vrací `{command, log, note}` nebo `null`. Vypnutí: `opts.background === false` (vypne i `releaseLocks`). Složky `czek-run` a `czek-out` povolí v `external_directory` hook `config` (`allowOwnDirs`, `src/guard/launch.mjs:157` «export function allowOwnDirs(cfg, tmp = os.tmpdir()) {»); textové pravidlo uživatele (`permission` nebo `external_directory` jako řetězec) zůstane beze změny.

**Jak příkaz dopadl** (`src/guard/outcome.mjs`, `outcome(exit, ms, text)`): OpenCode pošle modelu jen výpis, kód konce nechá v metadatech. Za výpis se proto připíše `[exit code 2, took 4 min 50 s]`; nula a čas pod 30 s ne, 141 (`| head`) není chyba. Ostatní kontroly čtou výpis před připsáním. `CZEK_EXIT_CODE=0` vypne.

**Znaky, které model nerozezná** (`src/guard/lookalike.mjs`): po `read` nebo `cat`/`head`/`sed` datového souboru jednou za chat poznámka o pevných a neviditelných mezerách, pomlčce místo minusu, BOM a CRLF, s čísly řádků. U kódu jen neviditelné znaky a pevné mezery mimo řetězce. `CZEK_LOOKALIKE=0` vypne.

**Výstup proti ukázce** (`src/guard/example.mjs`): vypíše-li příkaz JSON a zadání (nebo dokument, na který odkazuje) má v bloku kódu ukázku, porovnají se názvy polí a typy. Rozdíl dostane model hned u výpisu, tutéž větu nejvýš dvakrát za chat, a když zůstane, připomene ho závěrečná kontrola. Klíče, které jsou data (`{ "Služby": 80 }`), pole navíc a nesouvisející JSON se nehlásí. Když výstup ukázce odpovídá a kód se pak nezměnil, kontrola už nechce program spouštět znovu. Přehrání 28 přepisů: 65 porovnání, 1 skutečná chyba (`kategori` místo `kategorie`), 0 planých. `CZEK_EXAMPLE=0` vypne.

**Syntaxe hned po úpravě** (`src/guard/syntax.mjs`): `.js`, `.mjs`, `.cjs`, `.jsx`, `.ts`, `.tsx` přes parser Bunu, ve kterém OpenCode běží (do 5 ms), `.json` a `.py` (skutečný Python, ne zástupce z Microsoft Store). Model dostane řádek a důvod rovnou u úpravy, po opravě „parses again“. U Pythonu i jména, která v souboru nikdo nezavedl ani neimportoval (chybějící import), každé jednou za chat. Neposuzují se šablony, Flow, `.d.ts`, `.min.*`, `node_modules` a JSON s komentáři. Na 8 151 hotových souborech 0 planých hlášek. Rust a TypeScript s projektem dál kontroluje překladač (`autocheck.mjs`). `CZEK_SYNTAX=0` vypne.

**Chyby poznatelné z nových řádků** (`src/guard/codefacts.mjs`): hned u úpravy, jednou za chat a soubor, jen z řádků přidaných od poslední zprávy uživatele; testy ne.
- **Dny v milisekundách** (`clockMath`): `new Date(d.getTime() + n * 86400000)` v souboru, který pracuje s místním časem, posune po změně času hodinu. Nehlásí se `Date.now()`, UTC, platnosti a cache. Nemotron Ultra to napsal ve 3 z 5 běhů dlouhé zkoušky a pokaždé tím ztratil dva testy; v 31 998 cizích souborech 0 nálezů.
- **Zákaz z domluv** (`bans`): jednoznačný zákaz bez výjimky v README, CONTRIBUTING, AGENTS.md nebo CLAUDE.md („nikde jinde `new Date()`“, „never use `any`“). „Avoid… where possible“, „do not use `x` in public API“, soubory a příkazy ne.

Přehrání 30 přepisů: 5 hlášek, všech 5 oprávněných. `CZEK_CODE_FACTS=0` vypne.

**Výsledek se neuklízí** (`src/guard/keepresult.mjs`): `rm` souboru, který agent v tomhle chatu vytvořil a který zadání (nebo dokument, na který odkazuje) jmenuje, se neprovede. Přepsat ho smí; smazat ho smí, když to uživatel chce nebo když ho tentýž příkaz hned vytvoří znovu. `CZEK_KEEP_RESULT=0` vypne.

**Nespuštěný program** (`src/guard/unrun.mjs`): nový program (`.py`, `.mjs`, `.sh`…), který žádný příkaz nespustil (kontrola syntaxe se nepočítá), se před koncem vrátí jménem přes kontrolu proti zadání, i když je v úkolu jediný. Ne u skriptů stránky, po prošlých testech a když uživatel chce kód jen napsat. `CZEK_UNRUN=0` vypne.

**Změna po testech:** když model v zadání testy pouštěl a pak ještě změnil kód (nástrojem nebo příkazem, `editsCode` v `src/guard/unrun.mjs`), kontrola před koncem chce testy znovu, i když už jednou proběhla. `CZEK_STALE_TESTS=0` vypne. Složku projektu opsanou s překlepem nebo úplně vynechanou (`…/CHANGELOG.md` místo `…/sklad/CHANGELOG.md`) opraví `respell` v `src/guard/args.mjs`, vynechanou jen když napsaný soubor není a ten v projektu ano.

**Vlastní server** `runsServer(command, cwd)`: u `node x.js`, `python x.py`, `sh x.sh` a `./x.sh` na konci příkazu se podívá do souboru. Dlouhý je, když tam server naslouchá (`.listen(`, `app.run(`, `serve_forever(`…) a sám se nezavírá; u skriptu, když v popředí pouští příkaz, který by byl dlouhý sám. Testy, `timeout` a server, za kterým příkaz pokračuje, nechá být. Terminal-Bench 1. 1. 2027: bez toho 120 s čekání a ukončený server. `CZEK_SCRIPT_SERVER=0` vypne.

**Je příkaz dlouho běžící** `isLongRunning` (`src/guard/launch.mjs:194` «export function isLongRunning(command) {»):
1. Prázdný nebo obsahuje `czek-run/` → ne.
2. `findLaunch` najde `.exe` → ano.
3. Žádný výraz z `LONG` neodpovídá → ne. `LONG`:
   - `\bcargo\s+(?:\+\S+\s+)?run\b`
   - `\b(?:cargo\s+)?tauri\s+dev\b`
   - `\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:dev|start|serve|preview|watch|tauri(?::dev|\s+dev))\b`
   - `\bnpx\s+(?:--yes\s+|-y\s+)?(?:vite|serve|http-server|live-server|electron|nodemon|tauri\s+dev)\b`
   - `(?:^|[;&|(]\s*)vite(?:\s+(?:dev|serve|preview))?\s*(?:$|[;&|)])`
   - `\belectron\s+\.`
   - `\bpython3?\s+-m\s+http\.server\b`
   - `\b(?:flask\s+run|uvicorn|gunicorn|nodemon)\b`
4. Ne, když platí všechno: odpovídá `ONE_SHOT_CARGO`, příkaz po `trim` nekončí `&` a neodpovídá `/\b(?:tauri|server|serve|dev|watch)\b/i`. `ONE_SHOT_CARGO` = `/\bcargo\s+(?:\+\S+\s+)?run\b[^\n;&]*(?:\|\s*(?:head|tail|grep|rg|wc|jq|sed|awk|cut|sort|uniq|cat|tr|tee|python3?|node)\b|--(?:help|version)\b|-q(?:uiet)?\b[^\n;&]*--(?:\s|$)|--quiet\b[^\n;&]*--(?:\s|$))/i`
5. Ne, když odpovídá `QUERY` = `/\s--?(?:version|help|V|h)\b|\s(?:build|test|check|clippy|fmt|install|lint)\b(?!\S)/` a není to `cargo run`. Jinak ano.

**Hledání appky** `findLaunch` (`src/guard/launch.mjs:56` «export function findLaunch(command) {»): `splitCommands` dělí mimo uvozovky na `\n ; | & ( )` (`&` sousedící s `>` nedělí). V každé části po slovech (`"…"`, `'…'`, `\S+`): odstraní úvodní `^[A-Za-z_][A-Za-z0-9_]*=`; pak jedno `nohup|exec|env|time`; u `powershell|pwsh` vezme poslední argument nezačínající `-`, zkusí ho rekurzivně a jinak část přeskočí; u `cmd /c` (`//c`) odstraní dvě slova; u `start|start-process|saps|explorer(.exe)` odstraní slovo i následující prázdná slova a přepínače `-…`, `/…` nekončící `.exe`. První slovo musí končit `.exe`, jeho jméno nesmí být `bash, sh, cmd, powershell, pwsh, node, git, cargo, rustc, rustup, npm, npx, python, python3, py, pip, where, taskkill, tasklist, choco, winget, code, rg, curl, tar, 7z, ffmpeg, ffprobe, explorer` a zbytek argumentů nesmí odpovídat `QUERY`. První taková část vyhrává.

**Přepis.** `sess` = prvních 10 hex znaků SHA-1 relace (`'x'` bez relace), `key` = totéž z `cwd + '|' + BODY` bez přesměrování výstupu a se zredukovanými mezerami (`npm run dev` a `npm run dev > dev.log` je tentýž server). `DIR` = `<os.tmpdir()>/czek-run`; `LOG` = `DIR/sess-key-YYYY-MM-DDTHH-MM-SS.log`; `PID` = `DIR/sess-key.pid`. `BODY`: když je nalezena appka a příkaz neodpovídá `LONG`, `launchBody` (příkaz uříznutý na konci části s appkou, bez neuzavřených `(` a koncového `&`); jinak celý příkaz bez koncového `&`. `cargoRun` = `BODY` odpovídá `cargo run`; `exe` = ne `cargoRun`, appka nalezena a `BODY` neodpovídá `LONG`. Čekání `waitS`: `cargo run` 25 s, appka 6 s, ostatní 15 s. `READY` (`grep -qiE`, u appky se nepoužije): pro `cargo run` `'Running `'`, jinak `'ready|listening|localhost:|127\.0\.0\.1:|Local:|started server|compiled'`.

Výsledný skript (řádky spojené `\n`; v uvozovkách `'…'` jsou cesty, `src/guard/launch.mjs:262` «const lines = [»):
```
<ukončení nahrazených>
( BODY
) > 'LOG' 2>&1 < /dev/null &
czek_pid=$!
echo "$czek_pid:$(cat /proc/$czek_pid/winpid 2>/dev/null)" > 'PID'
czek_i=0; while [ $czek_i -lt WAIT ]; do sleep 1; czek_i=$((czek_i+1)); kill -0 $czek_pid 2>/dev/null || break; if grep -qiE READY 'LOG' 2>/dev/null; then sleep N; break; fi; done
if kill -0 $czek_pid 2>/dev/null; then echo "[czek-guard] běží na pozadí (zůstane spuštěné) – výstup: LOG"; else wait $czek_pid; czek_rc=$?; rm -f 'PID'; echo "[czek-guard] skončilo s kódem $czek_rc"; fi
echo "--- posledních 60 řádků výstupu:"; tail -n 60 'LOG' 2>/dev/null
```
`N` je 4 pro `cargo run`, jinak 1; u appky část `if grep …; fi;` chybí.

**Co se před spuštěním ukončí.** `stop` = PID soubor téhož klíče (stejný příkaz ve stejné složce nahradí předchozí) a `lockHolders(...)`; jiný příkaz nebo jiná složka běží dál, takže backend a frontend mohou běžet zároveň. `lockHolders` (`src/guard/launch.mjs:137` «function lockHolders(command, cwd, sess) {») vrací PID soubory appek (vedle PID je soubor `.app` se složkami projektu, zapisuje se jen u `.exe`, `cargo run`, `tauri dev`, `electron` a npm skriptů, které je spouštějí):
1. příkaz kopíruje, přesouvá nebo maže (`FILE_OP`) něco zamykatelného (`LOCKABLE` = `.exe`, `.dll` nebo složka `target|dist|build|out|release|win-unpacked`) → všechny appky relace;
2. příkaz sestavuje nebo spouští appku (`APP_BUILD`, `npm run build` desktopového projektu, další spuštění appky) → jen appky stejného projektu (stejná, nadřazená nebo podřízená složka; neznámá složka = raději ukončit);
3. jinak nic: `mv poznamky.md docs/` běžící dev server nechá být.

`killPids` (`src/guard/launch.mjs:184` «const killPids = (files) =>») je funkce `czek_kill` (`src/guard/launch.mjs:170` «const KILL_FN = [») a smyčka přes tyto soubory:
```
czek_kill() {
  local p="${1%%:*}" w0="${1##*:}" all chg c w
  [ -n "$p" ] && [ "$(cat /proc/$p/winpid 2>/dev/null)" = "$w0" ] || return 0
  all=" $p "; chg=1
  while [ $chg = 1 ]; do chg=0
    for c in $({ if [ -e /proc/$p/winpid ]; then ps | sed 's/^[^0-9]*//' | awk 'NR>1'; else ps -eo pid=,ppid=; fi; } | awk -v l="$all" 'index(l, " "$2" ") && !index(l, " "$1" ") {print $1}'); do all="$all$c "; chg=1; done
  done
  for c in $all; do w=$(cat /proc/$c/winpid 2>/dev/null); [ -n "$w" ] && taskkill //F //T //PID "$w" >/dev/null 2>&1; done
  for c in $all; do kill -9 "$c" 2>/dev/null; done
}
for f in 'PID1' 'PID2' …; do [ -f "$f" ] && czek_kill "$(cat "$f")"; rm -f "$f"; done
```

**Poznámka k výstupu** (`bg.note`, `src/guard/launch.mjs:274` «const note = `czek-guard ran this long-running»):
```
czek-guard ran this long-running command in the background so the bash tool does not hang until its timeout (OpenCode on Windows waits for background processes, and a timeout kills the app). It keeps running; its full output is in LOG (check with: tail -n 80 "LOG"). Running the same command in the same folder again replaces it; a desktop app is also stopped before its project is rebuilt or relaunched and before .exe/.dll or build output files are copied, moved or deleted, so they are never locked. Other dev servers keep running. Do not run it again just to see output.
```

**Náhledový server** (`safeServer`, `src/guard/launch.mjs:223` «export function safeServer(body) {»): `python -m http.server` se na Windows tiše posadí i na port cizího programu a poslouchá do celé sítě. Příkaz proto dostane `--bind 127.0.0.1` (pokud model `--bind` neuvedl sám) a před spuštěním se port zkusí; obsazený = server se nespustí, kód 98 a věta, ať model zvolí jiný. Server, který není appka, dostane značku `.srv` s číslem procesu appky (`CZEK_APP_PID`) a při `before-quit` ho ukončí `stopServers` (`src/guard/launch.mjs:287` «export function stopServers(owner) {»). Appky a `cargo run` běží dál.

**Git** (`src/guard/gitquiet.mjs:6` «export function quietGit(dir) {»): při načtení pluginu se do `.git/info/exclude` projektu přidá `.czek/` (snímky, zálohy, stažené weby), aby nebyly ve změnách ani v commitu. `.gitignore` se nemění. `CZEK_GIT_QUIET=0` vypne.

**Před buildem** `releaseLocks` (`src/guard/launch.mjs:279` «export function releaseLocks(command, o = {}) {»): příkaz není prázdný, neobsahuje `czek-run/` a `lockHolders` vrátí aspoň jeden existující PID soubor → vrátí `killPids` + `\n` + příkaz.

**Úklid** `pruneLogs` (`src/guard/launch.mjs:299` «export function pruneLogs() {»): při startu pluginu smaže v `DIR` soubory starší než 2 × 86400e3 ms.

### 6.12 search.mjs: glob a grep přes ripgrep

`searchTools(ctx)` (`src/guard/search.mjs:191` «export async function searchTools(ctx) {») vrací `{glob, grep}`, nebo `{}`, když chybí schéma plugin API nebo `rg`. Plugin nástroj stejného jména nahradí vestavěný. Vypnutí: `opts.search === false`. Když nic nasazeno není, loguje se `search-fallback`; při shimu `search-shim`.

`findRg` (`src/guard/search.mjs:47` «export function findRg() {»): `rg.exe`/`rg` v `PATH`, pak `(XDG_DATA_HOME || ~/.local/share)/opencode/bin`, pak `(XDG_CACHE_HOME || ~/.cache)/opencode/bin`.

`loadPluginApi` (`src/guard/search.mjs:176` «export async function loadPluginApi() {»): existuje-li vedle složky pluginu o dvě úrovně výš `node_modules/@opencode-ai/plugin/dist/index.js` i `node_modules/zod/package.json`, importuje soubor nejvýš 3× (`?retry=1`, `?retry=2`) a po každém neúspěchu čeká 1500 ms. Jinak vrátí ihned shim: `tool` je identita a `schema.string/number/boolean/array/object/enum/union` vytváří prosté JSON Schema objekty s `describe` a `optional`. OpenCode u takových polí označí všechna jako `required` (`oc:packages/opencode/src/tool/registry.ts:370` «required: Object.keys(properties),»); pole se značkou `optionalField` z toho vyjme hook `tool.definition` (`src/guard/tooldesc.mjs:132` «const js = output.jsonSchema;»). Funkce výsledek neukládá; `index.mjs` ji volá samostatně před registrací každé skupiny nástrojů.

**Vynechané složky** `exclusions(dir, ...texts)` (`src/guard/search.mjs:79` «export function exclusions(dir, ...texts) {»), každá jako `--glob=!**/N/**`: (rozhoduje zadaná cesta, glob a `include`; hledaný obsah u grep ne, takže `event.target` prohledávání `target/` nezapne)
- běžný kořen: `node_modules, target, .venv, venv, __pycache__, .next, .nuxt, .turbo, .gradle`, kromě těch, které jsou segmentem cesty `dir` nebo podřetězcem vzoru (u grep i `include`);
- velký kořen: všechny uvedené a navíc `.cargo, .rustup, .cache, vendor, Library, AppData, dist, build, out`, bez výjimek.

`isHugeRoot` (`src/guard/search.mjs:65` «export function isHugeRoot(dir) {»): `/^[A-Za-z]:[\\/]*$/`, kořen systému souborů, domovská složka (bez ohledu na velikost písmen) nebo segment `.cargo, .rustup, appdata, .cache`.

**Běh** `runRg` (`src/guard/search.mjs:96` «function runRg(rg, args, cwd, abort, onLine»): `spawn` s `windowsHide`, čte po řádcích; po 15 000 ms (velký kořen 8 000 ms) `child.kill()`; `abort` z kontextu nástroje → chyba `aborted`; stderr se drží do 4000 znaků. Poznámka na konci výstupu: u velkého kořene vždy `\n\n(Searched a very large root; dependency/cache folders were skipped and the search was time-limited. Narrow the path to your project for complete results.)`, jinak při vypršení `\n\n(Search time limit reached; results are partial. Narrow the path or pattern.)`.

Volitelné `path` a `include`: řetězec `undefined`/`null` (bez ohledu na velikost, po `trim`) nebo prázdný se bere jako vynechaný (`src/guard/search.mjs:29` «const cleanOpt = (v) =>»). Základní složka je `toolCtx.directory`, `ctx.directory`, `process.cwd()`.

`NOTE` (poslední řádek obou popisů): `- Dependency and build folders (node_modules, target, .venv, __pycache__, .next, ...) are skipped unless the pattern or path names them.`

**glob.** Popis (653 znaků), řádky spojené `\n`:
```
- Fast file pattern matching tool that works with any codebase size
- Supports glob patterns like "**/*.js" or "src/**/*.ts"
- Returns matching file paths
- Use this tool when you need to find files by name patterns
- When you are doing an open-ended search that may require multiple rounds of globbing and grepping, use the Task tool instead
- You have the capability to call multiple tools in a single response. It is always better to speculatively perform multiple searches as a batch that are potentially useful.
<NOTE>
```
Argumenty: `pattern` (`Glob pattern to match files against`), `path` volitelné (`The directory to search in. If not specified, the current working directory will be used. IMPORTANT: Omit this field to use the default directory. DO NOT enter "undefined" or "null" - simply omit it for the default behavior. Must be a valid directory path if provided.`). Není-li `path` složka: chyba `glob path must be a directory: DIR`. Příkaz: `rg --no-config --files --glob=PATTERN --glob=!**/.git/** <vynechané> .`. Výstup jsou absolutní cesty po řádcích, nejvýš 100; při dalších `\n\n(Results are truncated: showing first 100 results. Consider using a more specific path or pattern.)`; bez výsledku `No files found`. Návratový kód `rg` se nekontroluje.

**grep.** Popis má 894 znaků; první řádek `- Fast content search tool that works with any codebase size`, poslední je `NOTE` (`src/guard/search.mjs:238` «'- Fast content search tool that works»). Argumenty: `pattern` (`The regex pattern to search for in file contents`), `path` (`The directory to search in. Defaults to the current working directory.`), `include` (`File pattern to include in the search (e.g. "*.js"). Set ONLY when the user asks for specific file types; otherwise omit it or use "*" for all files.`). Bez `pattern` chyba `pattern is required`. Je-li `path` soubor, `cwd` je jeho složka a cíl jeho jméno. Příkaz: `rg --no-config --json --hidden --no-messages [--glob=INCLUDE] --glob=!**/.git/** <vynechané> -- PATTERN CÍL`. Berou se události `match`, nejvýš 100. Výstup: `Found N matches` (+ ` (more matches available)`), pro každý soubor prázdný řádek, `ABS_CESTA:` a řádky `  Line N: TEXT` (nad 2000 znaků uříznuto + `...`); po uříznutí `\n\n(Results truncated. Consider using a more specific path or pattern.)`. Bez nálezu `No files found`; byl-li proces nezastavený a kód není 0, 1 ani 2, chyba `ripgrep failed with code N`. Chybný vzor nebo glob (kód 2 a hláška na stderr, žádný nález) vrátí chybu `Invalid search pattern or include – ripgrep: …` s radou, jak znaky ošetřit, ne `No files found`. Řádky ze souborů `.env*` (mimo `.env.example|sample|template`) se do výsledku nedostanou, jen poznámka `secrets file – use the read tool, the user decides`.

### 6.13 autocheck.mjs: kompilátor po editu

`autoCheck(file, o)` (`src/guard/autocheck.mjs:342` «export function autoCheck(file, o = {}) {») s `structured: true` vrací `{text, errors, checker, sequence}`.

1. Jméno souboru odpovídá `/^(Cargo\.toml|package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|go\.mod|go\.sum|requirements\.txt|pyproject\.toml|Gemfile|Gemfile\.lock|composer\.json)$/i`: text `czek-guard: manifest changed; skipping inline check (dependency resolve is slow). The build will catch errors.`
2. `checkerFor(file)` (`src/guard/autocheck.mjs:22` «export function checkerFor(file) {»); bez kontroly prázdný text:
   - `/\.rs$|[\\/]Cargo\.toml$/i` a nejbližší `Cargo.toml` směrem nahoru: `cargo check --color never` v jeho složce, popisek `cargo check`;
   - `/\.(ts|tsx|mts|cts)$/i`, nejbližší `tsconfig.json` a v téže složce `node_modules/typescript/bin/tsc`: `node <tsc> --noEmit --pretty false -p KOŘEN`, popisek `tsc --noEmit`.
3. Dávka: klíč `JSON.stringify([kořen, druh])`. Každé volání přidá čekajícího a restartuje časovač 400 ms (`src/guard/autocheck.mjs:351` «const delay = o.delay ?? 400;»). Nová dávka dostane rostoucí `sequence` a je `currentBatches[klíč]`.
4. Po časovači: kontrola se spustí jen, je-li turn aspoň jednoho čekajícího platný, s limitem 90 000 ms (`src/guard/autocheck.mjs:371` «r = await (o.run || runCheck)(c, o.timeoutMs ?? 90000)»).

`runCheck` (`src/guard/autocheck.mjs:39` «export function runCheck(c, timeoutMs = 90000) {»): `spawn` v kořeni s `windowsHide` a `CARGO_TERM_COLOR=never`; po limitu `taskkill /pid PID /T /F` (mimo Windows `SIGKILL`) a `{timeout: true}`; chyba spuštění `null`; jinak `{out, code, signal}`. stdout a stderr se dekódují zvlášť a skládají podle doručení.

**Volba textu:**
- existuje novější dávka téhož klíče: `czek-guard: an older \`LABEL\` check was superseded by a newer check for this project. It does not verify the current state.`;
- žádný čekající nemá platný turn (a neplatným čekajícím vždy): `czek-guard: this inline check belongs to a previous request and does not verify the current task.` (`src/guard/autocheck.mjs:375` «const obsoleteText = `czek-guard: this inline check»);
- jinak `report(c, r)`.

`errors` je číslo jen u nenahrazené, platné a konkluzivní kontroly (`src/guard/autocheck.mjs:212` «function conclusive(r) {»: není `timeout`, `code` celé číslo, `signal` prázdný, `out` řetězec), která má chyby nebo `code === 0`; jinak `null`. Jen tehdy se přidá `stuckNote`. Mezi platnými čekajícími dostane text a `errors` poslední čekající každého vlastníka; ostatní `(czek-guard grouped this with the other edits in this step; the \`LABEL\` result is on the last edit.)` (při prázdném textu nic).

**Rozbor výstupu** `parse(kind, out)` (`src/guard/autocheck.mjs:132` «export function parse(kind, out) {»):
- `tsc`: chyby jsou řádky odpovídající `/^(error|warning|message|suggestion) TS\d+: /` nebo `/^(\S.*?)\([1-9]\d*,[1-9]\d*\): ((error|warning|message|suggestion) TS\d+: )/`, kde kategorie je `error`; varování se nepočítají.
- `cargo`, výstup obsahuje `/^\s*--> .+:\d+:\d+\s*$/m`: `blocks()` (`src/guard/autocheck.mjs:103` «export function blocks(out) {»). Blok začíná `/^(error|warning)(\[[A-Z]\d{4}\])?: /`, končí před dalším blokem nebo řádkem `/^\s+(Checking|Compiling|Finished|Blocking|Updating|Downloaded|Downloading|Locking|Adding|Building)\b|^(For more information about|Some errors have detailed explanations)/`. Vyřadí se hlavičky `/^error: (could not compile|aborting due to)|^warning: .*generated \d+ warnings?|^warning: build failed/`. Koncové prázdné řádky pryč, každý řádek zkrácen na 240 znaků. Krátký tvar chyby je `SOUBOR:Ř:S: HLAVIČKA` (podle prvního `-->`), jinak hlavička.
- `cargo` bez `-->`: chyby jsou řádky `/:\d+:\d+: error/` nebo `/^error(\[E\d+\])?:/` bez `/could not compile|aborting due to|^error: Recipe/`; varování `/:\d+:\d+: warning/`.

**Zkracování** `middleExcerpt(text, limit)` (`src/guard/autocheck.mjs:89` «function middleExcerpt(text, limit) {»): prostředek nahradí ` … [omitted] … `; začátek má 2/3 zbylého místa (nahoru), konec zbytek, surrogate páry se nepůlí. Řádek chyby nad 768 znaků: rozpoznaná hlavička (nejvýš 384) a zkrácený zbytek. „Ocas“ (`src/guard/autocheck.mjs:163` «function reportTail(out, rel) {»): posledních 15 řádků po 768 znacích, při delším výstupu s prvním řádkem `… [earlier output omitted]`. Z cest se odstraní `KOŘEN` + oddělovač.

**`report`** (`src/guard/autocheck.mjs:215` «export function report(c, r, maxLines = 50) {»); `L` = popisek:
- `r === null`: `czek-guard could not run \`L\` after this edit. No successful check was confirmed.`
- timeout: `czek-guard tried to run \`L\` after this edit, but it did not finish in time. Run it yourself once, in the background if it is slow.`
- bez chyb, nekonkluzivní: `czek-guard's \`L\` check after this edit did not complete (SIGNAL).` (závorka jen pro `SIG…`), případně `\nPartial output:\n` + ocas, potom `\nNo successful check was confirmed. Recheck if permitted before calling this done.`
- bez chyb, `code !== 0`: `czek-guard ran \`L\` after this edit and it failed (exit CODE):\n` + ocas.
- bez chyb, kód 0: `czek-guard ran \`L\` after this edit: no errors (N warnings). You do not need to run the check yourself.` (závorka jen při N > 0).

S chybami: vypíše se nejvýš 50 řádků chyb a 12 288 znaků, zbytek `\n… and K more`. Detail pro `cargo` (jen 1–8 chybových bloků): nejvýš 3 první bloky, další se nepřidá, když by součet přesáhl 90 řádků; blok nad 90 řádků = prvních 59, `… [middle detail lines omitted]`, posledních 30. Uvození `\nLABEL (the note/help lines often say exactly what to change):\n`, kde `LABEL` je `Selected compiler message excerpts` (něco zkráceno) nebo `Full compiler message` / `Full compiler messages`, při méně blocích než chyb s ` for the first N`; bloky oddělí prázdný řádek. Detail pro `tsc` (nejvýš 8 chyb, `tsNestedDetails`, `src/guard/autocheck.mjs:175` «function tsNestedDetails(out, shownCount) {»): řádky `/^ {2}.*\S/` těsně pod vypsanou chybou, pro nejvýš 3 chyby, 12 řádků, 2048 znaků a 512 na řádek (uříznuto `…`); tvar `\nSelected TypeScript nested diagnostic details (bounded excerpts):\nError #I:\n…`, případně `\n  … additional detail omitted`.

Nekonkluzivní s chybami: `czek-guard's \`L\` check after this edit did not complete (SIGNAL). N error(s) observed in partial output:\n…\nThis is incomplete compiler evidence. Recheck if permitted before calling this done.`

Jinak: `czek-guard ran \`L\` after this edit (CHECKNOTE). N errors remain:\n` (u jedné `1 error remains`) + řádky + more + detail + `\n` + `NEXT`. Omezený výstup (zkrácený řádek, vynechané chyby nebo zkrácený cargo detail): `CHECKNOTE` = `bounded excerpts; inspect full diagnostics if needed`, `NEXT` = `Address the shown errors, then recheck if permitted. Omitted diagnostics have not been verified as fixed.` Jinak `CHECKNOTE` = `you do not need to run it yourself`, `NEXT` = `Fix ALL of them in your next response: call the edit tool several times in that one response (one call per error), not one edit per response.`

**Opakované chyby** `stuckNote` (`src/guard/autocheck.mjs:284` «export function stuckNote(root, errors, kind»): podpis jsou seřazené chybové řádky bez pozice (`cargo`: první `:Ř:S:` → `:`; `tsc`: odstraní `(Ř,S)`). Stejný neprázdný podpis zvyšuje `n`, jiný nebo čistý výsledek nastaví 1. Od `n = 4` se přidá:
- `cargo`: `\nThe same ERRS survived your last N conclusive checks, so the current approach does not work. Do not try another small variation. Read the full compiler message (note/help), check the real signature of the API you call (crate sources are under ~/.cargo/registry/src), then change the approach: write the types out explicitly, or restructure that code.` (`ERRS` = `error has` nebo `K errors have`).
- `tsc`: `\nThe same D appeared in your last N conclusive checks. Review the full TypeScript diagnostics, including nested messages, before trying another small variation. Check the configuration or API types and reconsider the approach.` (`D` = `diagnostic headline has` nebo `K diagnostic headlines have`).

**Stav chyb** `CompilerEvidence` (`src/guard/autocheck.mjs:307` «export class CompilerEvidence {»): `record` přijme jen neprázdný `checker`, `errors ≥ 0`, kladnou `sequence`, platný turn a `sequence` vyšší než uložená; i čistý výsledek (0) se ukládá. `count(sid)` sčítá chyby, `clear(sid)` maže relaci a tím zneplatní starý turn.

### 6.14 big-dir.mjs a big-dir.cjs: vypnutí snímků složky

Vstup: `noSnapshot(cfg, dir)` z `config` hooku (`src/guard/index.mjs:642` «config: async (cfg) => { allowOwnDirs(cfg); try { if (noSnapshot(cfg,»). Pokud je `cfg.snapshot` již nastaven (volba uživatele) nebo `CZEK_BIGDIR=0`, nic. Jinak `dirNeedsNoSnapshot(dir)`; pokud ano, `cfg.snapshot = false` (`src/guard/big-dir.mjs:5-10` «export function noSnapshot(cfg, dir) {»). Snímky jsou funkce OpenCode, která před a po každém kroku volá git nad složkou.

Podmínky `dirNeedsNoSnapshot(dir, home)` (`src/guard/big-dir.cjs:69-71` «function dirNeedsNoSnapshot(dir, home = os.homedir»), platí logické NEBO:
1. `homeInGit` (`src/guard/big-dir.cjs:18-23` «function homeInGit(home = os.homedir()) {»): domovská složka nebo kterýkoli její nadřazený adresář obsahuje `.git`.
2. `hasEmbeddedGitRepos(dir, 2)` (`src/guard/big-dir.cjs:27-44` «function hasEmbeddedGitRepos(dir, maxDepth = 2) {»): složka sama je git repo a v podsložkách do hloubky 2 je další `.git` (přeskakují se `node_modules`, `target`, `dist`).
3. `hasManyFiles(dir)` (`src/guard/big-dir.cjs:55-68` «function hasManyFiles(dir, max = MAX_FILES, ms = 7»): složka je v gitu (nebo nadřazeném), a je v ní víc než `MAX_FILES = 8000` souborů (bez složek `.git`, `node_modules`, `target`, `dist`, `build`, `out`, `.next`, `.venv`, `venv`, `__pycache__`, `.gradle`, `.cache`), nebo se procházení nestihne do 700 ms.
   Pak `manyUnsaved` (`src/guard/big-dir.cjs:47-53` «function manyUnsaved(dir, max, ms = 4000) {»): `git -c core.longpaths=true ls-files --others --exclude-standard -z -- .` s limitem 4000 ms a 64 MB; více než `max` neuložených souborů nebo chyba → true.

Pravidlo vypnutí se uplatní jen jednou na složku v konfiguraci (`cfg.snapshot` se nastaví). Log `snapshot`.

`hasManyFiles` po překročení 8000 souborů nebo 700 ms vrací výsledek `manyUnsaved`; doběhne-li procházení dřív, vrací `false`. Stejnou funkci `dirNeedsNoSnapshot` používá i `src/opencode.js` při startu.

### 6.12 Snímky složky na pozadí (`snapshots.mjs`)

OpenCode fotí složku před krokem, po něm a potřetí kvůli seznamu změněných souborů (kapitola 05); na Windows to stálo 2,3 s v každém kroku. Plugin to nahrazuje, když `ctx.project.vcs === 'git'`, uživatel nenastavil `snapshot` a složka není z těch, kde jsou snímky vypnuté (`big-dir.cjs`). OpenCode čte `config.snapshot` při každém focení, proto stačí volbu za běhu přepínat (`src/guard/snapshots.mjs:152` «native(on) {»).

1. `chat.message`: `config.snapshot = false` a na pozadí `Shots.take()` (`src/guard/snapshots.mjs:112` «take() {»). Příkazy gitu, složka `<data>/opencode/snapshot/<projekt>/<sha1 pracovní složky>`, vynechání ignorovaných souborů a nových souborů nad 2 MiB jsou stejné jako v OpenCode, takže vyjde stejný otisk stromu. Navíc se do skladu zapíše `core.quotepath = false`: bez něj OpenCode při vracení víc souborů najednou nepozná jméno s diakritikou a soubor smaže.
2. `tool.execute.before`: nástroj mimo seznam `READS` počká na dokončení snímku, nejvýš 60 s (`src/guard/snapshots.mjs:19` «const WAIT_MS = 60000;»). Po vypršení se snímek zahodí a změny z té zprávy tlačítkem vrátit nejdou (log `snapshot-wait`).
3. Otisk se zapíše do první části `step-start` odpovědi (`PATCH /session/:id/message/:id/part/:id`), z ní OpenCode počítá seznam změn u zprávy.
4. `messages.transform` dalšího kroku a `session.idle`: byl-li v kroku zapisující nástroj, na pozadí `changed(otisk)` = nové soubory (`ls-files --others`), pak `diff --name-only <otisk>`; zprávě se přidá část `patch` s otiskem a soubory, které v ní ještě nebyly. Z ní OpenCode vrací změny.
5. `experimental.text.complete`: krok bez nástroje v odpovědi, která něco změnila, je poslední → volba se zapne a OpenCode ho vyfotí sám (kvůli seznamu změn).
6. `session.idle` bez dalšího běžícího chatu: volba se zapne, ať funguje „vrátit zpět“ a „obnovit“.
7. Nepovede-li se snímek (`take()` vrátí `null`), v té zprávě fotí OpenCode jako dřív (log `snapshot-fallback`). Zpráva, kterou po zkrácení historie založí OpenCode sám, dostane vlastní snímek (`info`).

Git se volá bez obalu `Git\\cmd\\git.exe`, který jen spouští druhý proces (`src/guard/snapshots.mjs:29` «export function gitBin(»). `CZEK_LAZY_SNAP=0` nebo `opts.lazySnapshots === false` vrátí původní chování. Měření: mezi kroky 2 436 ms → 81 ms (`test/oc-snapshots.js`).

### Hledání na webu a zaměřené čtení stránek (`web.mjs`, `focus.cjs`)

OpenCode dává `websearch` jen vlastnímu poskytovateli, modely přes OmniRoute proto do 2. 1. 2027 psaly verze a data zpaměti. Nástroj `web_search({ query, range? })` pošle hledaná slova na proxy appky (`POST /czek/web`, adresa v `CZEK_WEB_URL`), ta se střídavě ptá služeb Exa a Parallel bez klíče (`src/localAi/webRead.js`) a vrátí nejvýš 8 stránek s datem a úryvky k dotazu, dohromady do 7 000 znaků. Stejný dotaz podruhé se neposílá, na jednu zprávu uživatele je nejvýš 20 hledání. Místní chat nástroj nemá, vestavěný `websearch` se u modelů OpenCode vypne.

- **Samotný nástroj nestačil:** model si i tak verze vymyslel. Otázka na údaj, který se mění (`asksFacts`: verze, cena, konec podpory, licence, výzva k hledání), dostane skrytou větu, ať nejdřív hledá. Úkoly v projektu ji nedostanou.
- **`webfetch`** zůstává z OpenCode, má navíc `query`. Stránka nad 14 000 znaků se zkrátí na začátek a části k dotazu (jinak ke zprávě uživatele), celý text je v souboru. PDF a stránky složené až v prohlížeči přečte appka.
- **Měření** (`test/bench-real/web.mjs`, tři modely, 20 a 20 odpovědí): správně 8 → 19, u Qwenu 82 000 → 22 000 tokenů na otázku.

**Zkoušené a zahozené (2. 1. 2027): kontrola verzí knihoven proti registru.** Modely bez harnessu píší do nového projektu knihovny o hlavní verzi pozadu (102 ze 143), poznámka hned po zápisu `package.json` ale nepomohla: Nemotron 3 Ultra ji v 5 běžích z 5 přešel, i když obsahovala hotový příkaz. A projekt se sestavil a prošel testy pokaždé, se starými i novými verzemi (Express API, 9 běhů). Neexistující balíček se neobjevil ani jednou.

### PDF, Word, Excel a PowerPoint jako text (`docs.mjs`)

OpenCode na `.docx`, `.xlsx` a `.pptx` odpoví `Cannot read binary file`, PDF pošle jako přílohu, kterou modely zdarma nevidí. Před `read` se proto soubor převede do `<tmp>/czek-out/doc-<otisk>/<jméno>.md` a cesta v argumentech se vymění; další dokumenty ze seznamu `files` se připojí za výstup. Hotový převod se podruhé jen vrátí (otisk z cesty, velikosti a času).

- **PDF:** `pdftotext` z Gitu pro Windows, po stránkách. Sken bez textu to řekne. Poskytovatelům, jejichž modely PDF vidí (`seesPdf`), zůstane původní.
- **Word:** nadpisy, odrážky, tabulky, poznámky pod čarou; smazaný text ze sledování změn ne. **Excel:** spočítané hodnoty, data jako 2026-03-01, ke každému listu CSV pro skript. **PowerPoint:** snímky podle pořadí i s poznámkami. **LibreOffice:** `.odt`, `.ods`, `.odp`.
- **Přílohy:** PDF v dotazu se vymění za text (`messages.transform`, v chatu zůstane), soubor zmíněný přes @ také. Word a Excel okno OpenCode odmítalo; `initOfficeFiles` v `src/ocPreload.js` je cestou vymění za text (`oc:docText`). Do zprávy jde nejvýš 24 000 znaků, zbytek je v souboru.
- **Měření** (`test/bench-real/soubory.mjs`, pět otázek): Nemotron 3 Ultra 4 → 5 správně, 457 000 → 92 000 tokenů, 187 → 52 s; Nemotron 3.5 Lightning 3 → 5. Dřív u přiloženého PDF odpověděl z jiného souboru.

### Instalace, která by utekla z projektu (`stray-install.mjs`)

`npm install` ve složce bez `package.json` hledá projekt směrem nahoru. Kdo má `package.json` nebo `node_modules` v domovské složce, tomu se balíčky instalují tam: při měření 2. 1. 2027 skončily `docx` a `pptxgenjs` v `C:\Users\<jméno>`. Před příkazem se projde stejná cesta jako v npm (i po `cd` v příkazu, pro npm, pnpm, yarn a bun) a míří-li do domovské složky, nad ni, do Dokumentů, na Plochu nebo do Temp, dostane projekt vlastní `package.json` a model větu, proč. `npm init`, `--prefix`, `-g` a společný projekt nad složkou (monorepo) se nechají být. `CZEK_STRAY_INSTALL=0` vypne.

### Jmenovaný soubor na konci není (`outputs.mjs`)

Zadání „udělej prezentaci `prezentace.pptx`“ a model skončí s `presentation.pptx`. Před koncem se z vět, které chtějí něco vytvořit, vezmou jména souborů (ne ta, ze kterých se vychází, která se mažou nebo přejmenovávají) a porovnají se soubory projektu. Co chybí, dostane model jednou zpátky přes kontrolu před koncem (`review.mjs`) i s návrhem, který nový soubor stejného druhu to nejspíš je. `CZEK_OUTPUTS=0` vypne.

### Chyba v pojistce (`survive.mjs`)

OpenCode bere výjimku z háčku jako zákaz nástroje. Pojistky zakazují přes obyčejný `Error`; `TypeError`, `ReferenceError`, `RangeError` a `SyntaxError` znamenají chybu v kódu pojistky, zapíšou se do záznamu jako `guard-bug` a nástroj proběhne. Testy přes `tools/funkce/spust.mjs` mají `CZEK_GUARD_STRICT=1`, tam taková chyba nástroj shodí, aby se neschovala.

### `python3` ve Windows (`python.mjs`)

Instalátor Pythonu přidá jen `python`, pod `python3` je zástupce obchodu. V chatech uživatele tak selhalo 17 z 22 příkazů s `python3`. Háček `shell.env` dá na začátek `PATH` složku `<tmp>/czek-run/bin` se skripty `python3` a `pip3`, které spustí nalezený Python (`python.exe`, jinak `py -3`). Bez Pythonu řeknou, ať model píše v Node.js. Funguje-li `python3` sám, nemění se nic. `CZEK_PYTHON3=0` vypne.

## 7. Kanály textů pro model

| Kanál | Zdroj | Kdy |
|---|---|---|
| chyba nástroje (výjimka) | `tool.execute.before`, kroky 3, 4, 8, 9, 12, 13, 14 | zablokování volání |
| `<system-reminder>` na konci výstupu | `appendGuardNote`, `inspectPage` | poznámky po nástroji |
| výstup nahrazen | `same-output.mjs`, `g.shrink` | totéž znovu, seznam úkolů |
| výstup zkrácen nebo doplněn | `shape.mjs`, `read_many`, `glob`, `grep` | dlouhý výpis, úprava souboru |
| tip v chybě editu | `edit-hint.mjs` v `messages.transform` | neúspěšný edit |
| nová zpráva relaci | `autoContinue` s důvodem `desktop` | neprohlédnuté okno |
| popis nástroje | `read_many`, `glob`, `grep` | registrace |

## 8. Konstanty

| Jméno | Hodnota | Jednotka | Význam | Kotva |
|---|---|---|---|---|
| `TOTAL` (read_many) | 42000 | bajty | strop výstupu read_many (OpenCode uřízne nad 51 200) | `src/guard/readmany.mjs:13` «const TOTAL = 42000, LINE = 1500» |
| `LINE` (read_many) | 1500 | znaky | nejdelší řádek v read_many | `src/guard/readmany.mjs:13` «LINE = 1500, MAX_FILES = 20» |
| `MAX_FILES` | 20 | soubory | nejvýš souborů v jednom read_many | `src/guard/readmany.mjs:13` «MAX_FILES = 20, MAX_SEARCH = 8» |
| `MAX_SEARCH` | 8 | hledání | nejvýš hledání v read_many | `src/guard/readmany.mjs:13` «MAX_SEARCH = 8, NODE_BIG = 5e6» |
| `NODE_BIG` | 5e6 | bajty | soubor větší se v read_many nečte | `src/guard/readmany.mjs:13` «NODE_BIG = 5e6» |
| okno kontextu čtení | −20 / +100 | řádky | rozsah u `soubor:N` bez konce | `src/guard/readmany.mjs:32` «from: Math.max(1, from - 20), to: from + 100» |
| binární detekce | 4000 | bajty | prvních N bajtů se hledá nulový bajt | `src/guard/readmany.mjs:46` «buf.subarray(0, 4000)» |
| `LIMIT` (edit-fix) | 0.1 | podíl | nejvýš 10 % znaků jinak | `src/guard/edit-fix.mjs:10` «const LIMIT = 0.1;» |
| `SPACE` | 0.1 | váha | rozdíl jen v mezerách | `src/guard/edit-fix.mjs:11` «const SPACE = 0.1;» |
| `MIN` (edit-fix) | 10 | znaky | kratší oldString se neopravuje | `src/guard/edit-fix.mjs:12` «const MIN = 10;» |
| `WORK` | 60e6 | součin | strop výpočtu (řádky × délka²) | `src/guard/edit-fix.mjs:13` «const WORK = 60e6;» |
| `MAX_FILE` (edit-fix) | 1 048 576 | bajty | větší soubor se neopravuje | `src/guard/edit-fix.mjs:14` «const MAX_FILE = 1024 * 1024;» |
| text úpravy | 1200 | znaky | ukázka změněných řádků v poznámce | `src/guard/edit-fix.mjs:105` «r.real.length > 1200» |
| `MAX_FILE_BYTES` (edit-hint) | 262144 | bajty | soubor pro tip | `src/guard/edit-hint.mjs:8` «const MAX_FILE_BYTES = 256 * 1024;» |
| `MAX_SNIPPET_CHARS` | 1000 | znaky | úryvek v tipu | `src/guard/edit-hint.mjs:9` «const MAX_SNIPPET_CHARS = 1000;» |
| práh okna (jeden řádek) | 0.45 | skóre | kotva bestWindow | `src/guard/edit-hint.mjs:62` «if (s0 < 0.45 && want.length === 1) continue;» |
| práh okna (více řádků) | 0.35 | skóre | kotva bestWindow | `src/guard/edit-hint.mjs:63` «if (s0 < 0.35 && want.length > 1) continue;» |
| práh shody | 0.48 | skóre | minimální průměr pro tip | `src/guard/edit-hint.mjs:78` «return best.score >= 0.48» |
| řádky okna | 6 | řádky | kolik řádků oldString se porovnává | `src/guard/edit-hint.mjs:65` «const checks = Math.min(want.length, 6);» |
| rozsah okna | 12 | řádky | nejdelší okno | `src/guard/edit-hint.mjs:57` «const span = Math.min(Math.max(oldLines.length, 1), 12);» |
| výskyty | 6 | počet | kolik čísel řádků se hledá | `src/guard/edit-hint.mjs:87` «while (lineNums.length < 6) {» |
| cache tipů | 500 | položky | `known` | `src/guard/edit-hint.mjs:114` «if (known.size > 500) known.delete» |
| `MIN` (blind-write) | 300 | bajty | kratší soubor se nehlídá | `src/guard/blind-write.mjs:9` «const MIN = 300;» |
| hlava souboru | 12 řádků / 600 znaků | — | ukázka v zprávě o zablokování | `src/guard/blind-write.mjs:47` «text.split('\n').slice(0, 12).join('\n').slice(0, 600)» |
| cache relací | 40 | položky | `BlindWrites.hist` | `src/guard/blind-write.mjs:29` «if (this.hist.size > 40) this.hist.delete» |
| `asked` | 200 | položky | klíče upozorněných zápisů | `src/guard/blind-write.mjs:46` «if (this.asked.size > 200)» |
| `MIN` (same-output) | 3000 | znaky | kratší výstup se nenahrazuje | `src/guard/same-output.mjs:5` «const MIN = 3000;» |
| okno poznámky | 4000 | znaky | délka, kterou guard připojí za starý výstup | `src/guard/same-output.mjs:27` «o.length < output.length + 4000» |
| otisk | 200 | znaky | začátek a konec v klíči opakování | `src/guard/same-output.mjs:29` «const key = tool + output.length» |
| cache relací | 100 | položky | `SameOutput.s` | `src/guard/same-output.mjs:19` «if (this.s.size > 100)» |
| `LIMIT` (shape) | 12000 | znaky | běžný strop výpisu bash | `src/guard/shape.mjs:13` «const LIMIT = 12000, VIEW_LIMIT = 24000, LINE = 1500;» |
| `VIEW_LIMIT` | 24000 | znaky | strop pro cat, sed -n, head, tail | `src/guard/shape.mjs:13` «VIEW_LIMIT = 24000» |
| `LINE` (shape) | 1500 | znaky | řádek delší se zkrátí | `src/guard/shape.mjs:13` «VIEW_LIMIT = 24000, LINE = 1500» |
| stáří výpisů | 864e5 | ms (24 h) | smazání staršího out-*.log | `src/guard/shape.mjs:25` «mtimeMs > 864e5» |
| strop editResult | 1100 | znaky | rozpočet výpisu úprav | `src/guard/shape.mjs:54` «export function editResult(diff, file, max = 1100)» |
| řádek v editResult | 160 | znaky | zkrácení řádku ve výpisu úprav | `src/guard/shape.mjs:71` «x[1].length > 160 ? x[1].slice(0, 160)» |
| blok v editResult | 12 / 5 / 3 | řádky | kdy se zkracuje, kolik začátku a konce | `src/guard/shape.mjs:69` «const show = s.lines.length > 12» |
| `BUILD_TIMEOUT` | 600000 | ms | limit sestavení (10 min) | `src/guard/index.mjs:144` «const BUILD_TIMEOUT = 600000;» |
| `minMs` BuildClock | 60000 | ms | příliš krátké sestavení se nehlásí | `src/guard/desktop.mjs:84` «constructor(minMs = 60000)» |
| cache složek | 30000 / 300 | ms / položky | `desktopRoot` | `src/guard/desktop.mjs:22` «hit.at < 30000» |
| hloubka hledání kořene | 9 | úrovně | `desktopRoot` | `src/guard/desktop.mjs:24` «for (let i = 0; i < 9 && !r; i++)» |
| `desk.told` | 500 | položky | vymaže se celé | `src/guard/index.mjs:1169` «if (desk.told.size > 500) desk.told.clear();» |
| `WAIT` appka | 6 | s | čekání na spuštění `.exe` | `src/guard/launch.mjs:257` «const waitS = o.waitS ?? (cargoRun ? 25 : exe ? 6 : 15);» |
| `WAIT` cargo run | 25 | s | čekání na log `Running` | `src/guard/launch.mjs:257` «cargoRun ? 25» |
| `WAIT` ostatní | 15 | s | čekání na READY | `src/guard/launch.mjs:257` «exe ? 6 : 15» |
| sleep po READY | 4 / 1 | s | cargo / ostatní | `src/guard/launch.mjs:270` «sleep ${cargoRun ? 4 : 1}» |
| `tail` | 60 | řádky | konec logu v odpovědi | `src/guard/launch.mjs:272` «echo "--- posledních 60 řádků výstupu:"» |
| stáří logů | 2 × 86400e3 | ms (2 dny) | smazání v `<tmp>/czek-run` | `src/guard/launch.mjs:304` «> 2 * 86400e3» |
| `LIMIT` (search) | 100 | výsledky | nejvýš výsledků glob a grep | `src/guard/search.mjs:15` «const LIMIT = 100;» |
| `TIME_BUDGET_MS` | 15000 | ms | strop běžného hledání | `src/guard/search.mjs:16` «const TIME_BUDGET_MS = 15000;» |
| `HUGE_BUDGET_MS` | 8000 | ms | strop velkého kořene | `src/guard/search.mjs:17` «const HUGE_BUDGET_MS = 8000;» |
| text grep | 2000 | znaky | zkrácení řádku nálezu kolem pozice shody | `src/guard/search.mjs:279` «if (text.length > 2000) {» |
| pokusy importu | 3 / 1500 | počet / ms | `loadPluginApi` | `src/guard/search.mjs:181` «for (let i = 0; i < 3; i++) {» |
| `DETAIL_MAX_ERRORS` | 8 | chyby | nad to se plné hlášky nedávají | `src/guard/autocheck.mjs:147` «const DETAIL_MAX_ERRORS = 8;» |
| `DETAIL_BLOCKS` | 3 | bloky | kolik plných hlášek | `src/guard/autocheck.mjs:148` «const DETAIL_BLOCKS = 3;» |
| `DETAIL_LINES` | 90 | řádky | strop plných hlášek | `src/guard/autocheck.mjs:149` «const DETAIL_LINES = 90;» |
| `SUMMARY_LINE_UNITS` | 768 | znaky | strop jednoho řádku chyby | `src/guard/autocheck.mjs:150` «const SUMMARY_LINE_UNITS = 768;» |
| `SUMMARY_UNITS` | 12288 | znaky | strop všech řádků chyb | `src/guard/autocheck.mjs:151` «const SUMMARY_UNITS = 12288;» |
| `SUMMARY_LINES` | 50 | řádky | nejvýš řádků chyb | `src/guard/autocheck.mjs:152` «const SUMMARY_LINES = 50;» |
| `TS_DETAIL_LINES` | 12 | řádky | vnořené řádky na chybu | `src/guard/autocheck.mjs:172` «const TS_DETAIL_LINES = 12;» |
| `TS_DETAIL_UNITS` | 2048 | znaky | strop vnořených detailů na chybu | `src/guard/autocheck.mjs:173` «const TS_DETAIL_UNITS = 2048;» |
| `TS_DETAIL_LINE_UNITS` | 512 | znaky | strop řádku vnořené chyby | `src/guard/autocheck.mjs:174` «const TS_DETAIL_LINE_UNITS = 512;» |
| blok: zkrácení řádku | 240 | znaky | `blocks()` text bloku | `src/guard/autocheck.mjs:116` «b.lines.map((x) => middleExcerpt(x, 240))» |
| ocas výstupu | 15 | řádky | `reportTail` | `src/guard/autocheck.mjs:166` «.slice(-15).map(l =>» |
| `STUCK_AFTER` | 4 | kontroly | stejný podpis chyb za sebou | `src/guard/autocheck.mjs:282` «const STUCK_AFTER = 4;» |
| timeout kontroly | 90000 | ms | `runCheck` a `autoCheck` | `src/guard/autocheck.mjs:39` «export function runCheck(c, timeoutMs = 90000)» |
| zpoždění dávky | 400 | ms | sloučení editů | `src/guard/autocheck.mjs:351` «const delay = o.delay ?? 400;» |
| `MAX_FILES` (big-dir) | 8000 | soubory | strop počtu souborů | `src/guard/big-dir.cjs:13` «const MAX_FILES = 8000;» |
| čas procházení | 700 | ms | `hasManyFiles` | `src/guard/big-dir.cjs:55` «function hasManyFiles(dir, max = MAX_FILES, ms = 700)» |
| čas ls-files | 4000 | ms | `manyUnsaved` | `src/guard/big-dir.cjs:47` «function manyUnsaved(dir, max, ms = 4000)» |
| hloubka vnořených repozitářů | 2 | úrovně | `hasEmbeddedGitRepos` | `src/guard/big-dir.cjs:27` «function hasEmbeddedGitRepos(dir, maxDepth = 2)» |
| paměť `pending` | 200 | položky | | `src/guard/index.mjs:994` «if (pending.size > 200) pending.delete» |
| paměť `stepCalls`, `readStreak` | 200 | položky | | `src/guard/index.mjs:828` «if (readStreak.size > 200)» |
| připomínka série čtení | 3 | zprávy | každá třetí | `src/guard/index.mjs:1208` «if (streak && streak % 3 === 0)» |
| připomínka série úprav | 2 / 3 | zprávy | `edits % 3 === 2` | `src/guard/index.mjs:1214` «if (edits % 3 === 2)» |
| pokusy zástupného komentáře | 2 | pokusy | pak se pustí | `src/guard/index.mjs:1044` «if (n <= 2) {» |
| dlouhý výpis (desktop) | 2000 | znaky | rozdíl pro log `shape` | `src/guard/index.mjs:1201` «output.output.length - shaped.length > 2000» |
| paměť `userSaid` | 300 | položky | poslední zprávy uživatele | `src/guard/index.mjs:677` «if (userSaid.size > 300)» |
| paměť `omitBlocks` | 200 | položky | počty odmítnutí | `src/guard/index.mjs:1043` «if (omitBlocks.size > 200)» |
| paměť `failedSeen` | 500 | položky | zpracované chyby nástrojů | `src/guard/index.mjs:1457` «if (failedSeen.size > 500)» |
| `footYearSeen` | 500 | položky | jednou na soubor | `src/guard/footyear.mjs:30` «if (seen.size > 500)» |
| `app_release` | 5000 | ms | zavření appky v prohlížeči před buildem | `src/guard/browser.mjs:198` «'app_release', {}, 5000» |
| audit HTML | 7500 | ms | limit `render_check` | `src/guard/render-check.mjs:18` «AbortSignal.timeout(7500)» |
| popisek `SameOutput` | 120 | znaky | zkrácení popisu volání | `src/guard/same-output.mjs:7` «s.length > 120» |

## 9. Vypínače (proměnné prostředí a volby)

| Proměnná nebo volba | Vypne | Kotva |
|---|---|---|
| `CZEK_READ_MANY=0` nebo `opts.readMany === false` | nástroj read_many, série čtení a úprav | `src/guard/index.mjs:530` «const many = opts.readMany !== false && process.env.CZEK_REA» |
| `CZEK_EDIT_FIX=0` nebo `opts.editFix === false` | oprava oldString podle souboru | `src/guard/index.mjs:988` «process.env.CZEK_EDIT_FIX !== '0'» |
| `CZEK_EDIT_HINT=0` | tip k neúspěšnému editu | `src/guard/edit-hint.mjs:125` «process.env.CZEK_EDIT_HINT === '0'» |
| `CZEK_SAME_OUTPUT=0` nebo `opts.sameOutput === false` | `Unchanged:` náhrada výstupu | `src/guard/index.mjs:524` «process.env.CZEK_SAME_OUTPUT !== '0'» |
| `CZEK_BLIND_WRITE=0` nebo `opts.blindWrite === false` | blokace zápisu přes neotevřený soubor | `src/guard/index.mjs:525` «process.env.CZEK_BLIND_WRITE !== '0'» |
| `CZEK_SHAPE=0` | zkrácení výpisu bash a výpis úprav | `src/guard/shape.mjs:14` «const off = () => process.env.CZEK_SHAPE === '0';» |
| `CZEK_WHOLEDISK=0` (Windows); `CZEK_WHOLEDISK=1` (jiné systémy) | blokace hledání přes celý disk | `src/guard/wholedisk.mjs:9` «process.env.CZEK_WHOLEDISK !== '1') return false» |
| `CZEK_WIDEKILL=0` | blokace ukončení sdíleného programu | `src/guard/widekill.mjs:21` «if (process.env.CZEK_WIDEKILL === '0') return '';» |
| `CZEK_BIGDIR=0` | vypnutí snímků u velkých složek | `src/guard/big-dir.mjs:6` «process.env.CZEK_BIGDIR === '0'» |
| `CZEK_LAZY_SNAP=0` | snímky složky na pozadí (6.12) | `src/guard/index.mjs:153` «process.env.CZEK_LAZY_SNAP !== '0'» |
| `CZEK_DESKTOP=0` nebo `opts.desktop === false` | všechna desktopová upozornění a `BuildClock` | `src/guard/index.mjs:137` «process.env.CZEK_DESKTOP !== '0'» |
| `opts.autoCheck === false` | kontrola kompilátorem po editu a kontrola webu po HTML editu (`inspectPage`) | `src/guard/index.mjs:984` «const compilerEdit = opts.autoCheck !== false» |
| `opts.background === false` | backgroundize a releaseLocks u bash | `src/guard/index.mjs:1057` «opts.background !== false) {» |
| `opts.lazy === false` | zástupné komentáře | `src/guard/index.mjs:1036` «if (opts.lazy !== false) {» |
| `opts.search === false` | glob a grep z pluginu | `src/guard/index.mjs:522` «opts.search === false ? {}» |
| `opts.browser === false` | nástroje browser, audit HTML | `src/guard/index.mjs:1148` «if (opts.browser !== false && /\.x?html?$/i.test(file)) {» |
| `CZEK_GUARD_LOG` (nastaví czek-ai) | zápis JSON řádků do souboru (ne vypnutí) | `src/guard/index.mjs:105` «const f = process.env.CZEK_GUARD_LOG;» |
| `opts.footYear === false` | rok v patičce | `src/guard/index.mjs:1189` «if (opts.footYear !== false && file) {» |
| `opts.loopStop === false` | zastavení relace po opakovaných blocích | `src/guard/index.mjs:1023` «const verdict = opts.loopStop === false» |
| `CZEK_RENDER_CHECK=0` | kontrola HTML po editu (`inspectPage`) | `src/guard/render-check.mjs:6` «process.env.CZEK_RENDER_CHECK==='0'» |

`CZEK_DESKTOP=0` nevypíná řádek `NOTE: look only takes a picture…` v nástroji `look`. czek-ai volby `opts.*` z tabulky nenastavuje.

## 10. Pořadí zásahů (souhrn)

1. `config`: `noSnapshot` (kap. 6.14).
2. `messages.transform`: série čtení (6.2), vrácení zadání po zkrácení, Claude 5.5+ konec, trimCut, acceptance, tip k editu (6.4), zkrácení historie (07), `sameOut.see` (6.6), `blind.see` (6.5).
3. `tool.execute.before`: čekání na snímek složky (6.12), fixArgs (6.1), stepCalls, czek-local blok, plátno, compilerEdit, fixEdit (6.3), pending, wholeDisk (6.8), wideKill (6.9), g.widen, BUILD timeout 600 000 ms, g.before, blind-write (6.5), omission, releaseBrowserApp, backgroundize / releaseLocks (6.11).
4. `tool.execute.after`: pending.delete, plátno, g.shrink, g.after, bg.note, inspectPage, autocheck (6.13), desktop (6.10), footYear, shapeShell (6.7) / editResult (6.7), sameOut.check (6.6), STREAK_NOTE / EDIT_STREAK_NOTE (6.2), záloha, editFix note, zápis poznámky.
5. `event` (selhaný nástroj): pending.delete, g.fail (4.1).
