# 06 Plugin czek-guard: řídicí soubor index.mjs

Soubor `src/guard/index.mjs` (1145 řádků) je jediný export pluginu OpenCode `CzekGuard`. Registruje nástroje
(glob, grep, look, design, photos, site_start, game_start, browser, web_ai, read_many, css_*, clone_site, brainstorm,
codemode) a háčky OpenCode. Háčky jsou: `config`, `chat.headers`, `chat.params`, `chat.message`,
`experimental.chat.messages.transform`, `experimental.chat.system.transform`, `experimental.compaction.autocontinue`,
`tool.definition`, `tool.execute.before`, `tool.execute.after`, `event` (zpracovává `message.updated`, `session.error`,
`session.status`, `message.part.updated`) a `shell.env`. Většinu rozhodnutí dělají pomocné moduly: jádro smyček
`guard-core.mjs` (Guard, prahy, poznámky za nástroj), záchrana stránky `rescue.mjs`, smyčka /ralph `ralph.mjs`
a závod free modelů Zen `zen-tiers.mjs`. Index drží veškerý stav relací v `Map` objektech v paměti; při restartu
pluginu se nic z něj nepřenáší; na disku jsou jen soubory pomocných modulů (teacher.json, preset-extras.json, toolgate.json).
Automatické pokračování (`autoContinue`) je hlavní mechanismus: po `session.status` = `idle` pošle guard relaci
další zprávu sám, s pevnými texty a limity.

Vstup: události a háčky OpenCode 1.19.5 (volání `CzekGuard(ctx, options)`), volby `options` z konfigurace pluginu,
proměnné prostředí `CZEK_*`. Výstup: úpravy argumentů a výstupů nástrojů, výjimky s textem pro model
(= zablokované volání), zprávy přes `session.promptAsync` (automatická pokračování), volání `session.abort`,
`session.summarize`, zápisy do logu `CZEK_GUARD_LOG` a do souborů projektu (rescue, blind-write záloha).

Sousední kapitoly v `docs/agent/`: `07-guard-vstup.md` (co plugin mění na tom, co dostane model: systémový prompt, zprávy, popisy nástrojů), `08-guard-nastroje.md` (volání a výsledky nástrojů), `09-guard-weby-a-hry.md` (kontrola webu, nástroje pro weby a hry), `10-prohlizec-a-okna.md` (nástroje browser a look, desktopová okna), `12-zavod-modelu.md` (závodní proxy, zdroj chyby `stream_stalled`). Dál `01-start.md`, `02-konfigurace.md`, `03-okno-a-odeslani.md`, `11-omniroute-plugin.md`.

## 1. Obecné části souboru

- Log: `glog(kind, msg, data)` (`src/guard/index.mjs:104` «const glog = (kind, msg, data) => {»). Zapisuje řádek JSON
  `{t, kind, msg, ...data}` připojením do souboru `process.env.CZEK_GUARD_LOG`. Bez této proměnné nic nedělá.
  Chyby zápisu se tiše zahodí.
- `appendGuardNote(note, text)` (`src/guard/index.mjs:114` «function appendGuardNote(note, text) {») vkládá poznámku
  před uzavírací značku `</system-reminder>`. Pokud poznámka tímto koncem nekončí, vrátí `(note || '') + '\n\n<system-reminder>\n' + text + '\n</system-reminder>'`.
- Mapa relací `guards` (`src/guard/index.mjs:121` «const guards = new Map(); // sessionID → Guard»): nejvýš 50
  záznamů, nejstarší se maže (`src/guard/index.mjs:124` «if (guards.size > 50) guards.delete»). `guardOf` vrací instanci `Guard` z `guard-core.mjs`
  a nastaví jí `directory`.
- Předdefinované konstanty mimo háčky:
  - `BUILD` (`src/guard/index.mjs:143` «const BUILD = /\b(?:cargo») rozpoznává build a instalace.
  - `BUILD_TIMEOUT = 600000` ms (`src/guard/index.mjs:144` «const BUILD_TIMEOUT = 600000»).
  - `pruneLogs()` se volá hned při načtení pluginu (`src/guard/index.mjs:145` «pruneLogs();»).

## 2. Stav v paměti (všechny mapy, klíč = sessionID, pokud není uvedeno)

Tabulka: mapa, co drží, kdy se maže, limit velikosti. „Limit“ = kolik položek se drží (mazání nejstarší z `keys().next()`).

| Mapa / Set | Obsah | Mazání | Limit |
|---|---|---|---|
| `guards` | instance Guard | nikdy během běhu kromě přetečení | 50 |
| `userSaid` | poslední vlastní zpráva uživatele (pro widekill) | přepis | 300 |
| `pending` | klíč `JSON[sid,callID]` → args, compilerTurn, widened, editFix, backup, background, startedAt, typed | `tool.execute.after` nebo chyba nástroje v `message.part.updated` | 200 |
| `webTurn` | `{at,text,rounds,last,running}` od poslední zprávy uživatele | přepis při nové zprávě | 200 |
| `failedSeen` | callID chyb, které už guard započítal | nikdy kromě přetečení | 500 |
| `aborted` | relace, kde guard zastavil opakování (retry-abort) | `session.status` idle (i ve větvi výzvy po smyčce) | – |
| `toCompact` | relace s chybou přetečení kontextu | idle (po zpracování) | – |
| `compacted` | časy automatického zkrácení | filtr 10 min | – |
| `compactionBlocked` | čas, kdy guard vypnul syntetickou zprávu po kompresi | po libovolném `message.updated` asistenta bez `summary` (i nedokončeném nebo chybném), nebo po použití | – |
| `transientSeen` | čas poslední dočasné chyby limitu (`session.error`) | přepis | 200 |
| `toolvalSeen` | čas posledního `session.error` s chybou validace nástroje | jen po použití v idle | – |
| `toolvalSent` | časy pokračování po chybě validace | filtr 1 h | – |
| `lastAsst` | `{id,finish,providerID,modelID,agent,summary,stalled,toolval}` poslední aktualizace zprávy asistenta (`agent` = `m.mode`) | `chat.message`, idle (po zpracování), větev výzvy po smyčce | – |
| `continued` | časy automatických pokračování | filtr 10 min | – |
| `partsOf` | `{messageID, texts Map(id→text), tool}` pro poslední odpověď | idle (`delete`) | 200 |
| `broken` | `CompilerEvidence` (autocheck.mjs) | `chat.message` (`clear`) | – |
| `brokenSent` | časy pokračování „broken“ | filtr 1 h | – |
| `zenWatch` | `{timer, tools Set<callID>}` | `clearZenWatch` při idle | – |
| `nativeRoute` | `{modelID, fallback}` vybraný tier Zen | při změně modelu, při idle (zen) | 200 |
| `zenFail` | důvod selhání Zen (text ≤ 200 znaků) | idle | 200 |
| `zenAborted` | relace, kde zastavil guard (ne uživatel) | idle | – |
| `resumeTimers` | id časovače pokračování po přetížení | fire, zrušení uživatelem | – |
| `resumeCount` | kolikrát už guard pokračoval po přetížení | `finish` zprávy bez chyby; zrušení uživatelem | – |
| `lastModel` | `{providerID, modelID, agent}` z `chat.message` a tierů | přepis | 200 (hlídá se jen při zápisu z `input.model`) |
| `guardSent` | `[{text, at}]` zprávy, které guard sám odeslal | při každém zápisu filtr 10 min a `slice(-4)` + nový záznam, tedy max 5 na relaci | 200 relací (hlídá jen `autoContinue`) |
| `ralph` | `{task, max, round}` aktivní smyčka | konec smyčky (viz §11) | 50 |
| `omitBlocks` | `relace\|soubor` → počet pokusů se zástupným komentářem | jen přetečení | 200 |
| `loopNudge` | text výzvy po zastavení smyčky | odeslání v idle, `chat.message` bez prefixu `czek-ai stopped a loop` | – |
| `askOf` | `{action,tool,wrote,plan,sent,saved,startSent,lazySent}` | přepis při nové zprávě | 200 |
| `canvasDue` | `{reminded}` povinnost navrhnout plátno | smazání po splnění nebo chybě | 200 |
| `presetOf`, `autoPreset`, `teacherAdopted`, `teacherSeen`, `extrasAdopted`, `extrasSeen` | stav presetů a pravidel učitele | různě | 200 |
| `readStreak`, `stepCalls` | počet čtení / volání v kroku (read_many) | `messages.transform` | 200 |
| `lastApp` | název exe naposledy spuštěné appky (výchozí cíl look) | přepis | – |
| `footYearSeen` | `relace\|soubor` poznámka o roce jednou | nikdy | – |
| `compilerBeforeSeen` | bool: už proběhl `before` editu | nikdy | – |
| `trimLogged`, `baseTrimLogged` | bool: log `trim` / `baseprompt` už zapsán | nikdy | – |
| `releaseBrowserApp`, `browserAppOpen`, `browserBudget`, `webaiBudget` | funkce a brzdy z nástrojů browser a web_ai | nikdy | – |
| `desk` | `{turn: DeskTurn, builds: BuildClock, told: Set}` nebo null; `told` = `sid+druh` už řečených upozornění | `desk.turn.start` při nové zprávě; `told` se při velikosti nad 500 vymaže celý | 500 (`told`), 200 (`turn`) |

Pozn.: `guardSent` se zkracuje jen v `autoContinue` (`src/guard/index.mjs:357` «if (guardSent.size > 200)»),
ostatní zápisy do `guardSent` mapu nezkracují.

`CompilerEvidence` je `Map` relace → `Map` kontroler → `{errors, sequence}` (`src/guard/autocheck.mjs:307` «export class CompilerEvidence {»). `turn(sid)` vrátí (a případně založí) vnitřní mapu, která slouží jako doklad „tohoto kola“; `current(sid, turn)` platí, jen dokud je to tatáž mapa; `clear(sid)` ji smaže; `record` přijme výsledek jen s neprázdným `checker`, celým `errors >= 0`, kladným `sequence` vyšším než uložené; `count(sid)` sčítá `errors` všech kontrolerů.

Instance `Guard` (guard-core.mjs) drží: `calls` (max 60 záznamů), `warned` Map, `n` (počet after+fail),
`failed` (soubor → počet nepovedených editů), `turn` (soubor → počet editů od zprávy uživatele), `edits` (max 30),
`todoRun`, `widened` (WeakMap), `blockRun`, `blockTurn`, `loopStops`. Mazání: `userTurn` (viz §4).

## 3. Konstanty textů a regulárních výrazů

Vše níže jsou hodnoty z kódu; delší texty posílané modelu jsou v §13.

| Jméno | Kotva | Hodnota / význam |
|---|---|---|
| `REMINDER_END` | `src/guard/index.mjs:113` «const REMINDER_END = » | `'\n</system-reminder>'` |
| `OVERFLOW` | `src/guard/index.mjs:215` «const OVERFLOW = /prompt exceeds max» | regex přetečení kontextu, které OpenCode nepozná (Z.ai) |
| `TRANSIENT` | `src/guard/index.mjs:221` «const TRANSIENT = /request too large» | `/request too large\|tokens per minute\|\(tpm\)\|retry_after/i` – dočasný limit poskytovatele, ne přetečení |
| `TOOLVAL` | `src/guard/index.mjs:229` «const TOOLVAL = /tool call validation failed» | `/tool call validation failed\|did not match schema\|not in request\.tools/i` (F9) |
| `CONTINUE_TEXT` | `src/guard/index.mjs:245` «const CONTINUE_TEXT = 'Your previous reply was cut off» | text pro `finish=length` |
| `TOOL_AS_TEXT` | `src/guard/index.mjs:250` «const TOOL_AS_TEXT = /<tool_call>» | regex volání nástroje psaného jako text (viz §10) |
| `TOOLTEXT_TEXT` | `src/guard/index.mjs:251` «const TOOLTEXT_TEXT = 'Your previous reply wrote» | výzva pro tool-as-text |
| `ZEN_FALLBACK` | `src/guard/index.mjs:262` «const ZEN_FALLBACK = opts.zenFallback» | `{providerID:'opencode-omniroute', modelID:'zdarma-max'}` |
| `ZEN_WATCHDOG_MS` | `src/guard/index.mjs:265` «Number(process.env.CZEK_ZEN_WATCHDOG_MS) || 180000» | 180000 ms (3 min), přepsatelné env |
| `ZEN_TEXT` | `src/guard/index.mjs:299` «const ZEN_TEXT = (why, target) =>» | šablona (§13) |
| `RESUME_TEXT` | `src/guard/index.mjs:303` «const RESUME_TEXT = (why) =>» | šablona (§13) |
| `resumeWaits` default | `src/guard/index.mjs:305` «: [5, 30, 90, 240];» | `[5, 30, 90, 240]` s |
| `STALLED_TEXT` | `src/guard/index.mjs:325` «const STALLED_TEXT = 'The model stopped» | §13 |
| `COMPACTION_TEXT` | `src/guard/index.mjs:328` «const COMPACTION_TEXT = 'The conversation was compacted» | §13 |
| `TOOLVAL_TEXT` | `src/guard/index.mjs:331` «const TOOLVAL_TEXT = 'Your previous tool call was rejected» | §13 |
| `BROKEN_TEXT` | `src/guard/index.mjs:332` «const BROKEN_TEXT = (n) =>» | šablona (§13) |
| `isAction`, `isRisky` | `src/guard/ask.mjs:23` «export const isAction = (text) =>» | úkol od uživatele: rozkaz i zdvořilá prosba česky a anglicky, s diakritikou i bez ní, ne otázka „jak se…?“; `isRisky` = mazání, nasazení, odeslání (na „opravdu?“ odpoví jen uživatel) |
| `PROMISE` | `src/guard/index.mjs:337` «const PROMISE = /tady» | regex „slíbil, že udělal“ |
| `REFUSE` | `src/guard/index.mjs:338` «const REFUSE = /neud» | regex odmítnutí (`neudělám`, `nemohu`, `cannot`, `won't` …) |
| `PROMISED_TEXT` | `src/guard/index.mjs:339` «const PROMISED_TEXT = 'You answered as if» | §13 |
| `ANNOUNCED_TEXT` | `src/guard/index.mjs:340` «const ANNOUNCED_TEXT = 'You announced» | §13 |
| `WANTS_PLAN` | `src/guard/index.mjs:343` «const WANTS_PLAN = /(?<!\p{L})» | regex „zadání chce plán / ptej se nejdřív“ |
| `WRITES` | `src/guard/index.mjs:344` «const WRITES = /^(?:write|edit|multiedit» | nástroje, které po úspěchu nastaví `askOf.wrote` |
| `LOOP_PREFIX` | `src/guard/index.mjs:476` «const LOOP_PREFIX = 'czek-ai stopped a loop';» | začátek výzvy po zastavení smyčky |
| `LOOP_TEXT` | `src/guard/index.mjs:477` «const LOOP_TEXT = (tool, what) =>» | §13 |
| `effort` | `src/guard/index.mjs:518` «const effort = opts.reasoningEffort ?? 'medium';» | výchozí `reasoning_effort` `'medium'` |
| `maxRetries` | `src/guard/index.mjs:207` «const maxRetries = Number(opts.maxRetries ?? 3);» | 3 |
| `MAX_ROUNDS` | `src/guard/webcheck.mjs:15` «export const MAX_ROUNDS = 3;» | 3 kola kontroly webu na zprávu uživatele |
| `SHELL_ENV` | `src/guard/guard-core.mjs:361` «export const SHELL_ENV = {» | viz §16 |

### 3a. Regulární výrazy doslova

Řádky zkopírované ze zdrojáku (v komentáři nad blokem je soubor a řádek).

```js
// BUILD: src/guard/index.mjs:96
const BUILD = /\b(?:cargo\s+(?:build|test|install|tauri\s+build)|tauri\s+build|npm\s+(?:run\s+(?:build|tauri\s+build)|install|ci|i)\b|pnpm\s+(?:build|install)|yarn\s+(?:build|install)|dotnet\s+(?:build|publish)|gradlew?\s+\w|mvn\s|go\s+build|pip\s+install)/;
// OVERFLOW: src/guard/index.mjs:154
const OVERFLOW = /prompt exceeds max(imum)? length|exceeds (the )?max(imum)? (input |prompt |context )?length|too many (input )?tokens|context (length|window|size) (exceeded|is exceeded)|input (is )?too long|prompt (is )?too long/i;
// TRANSIENT: src/guard/index.mjs:160
const TRANSIENT = /request too large|tokens per minute|\(tpm\)|retry_after/i;
// TOOLVAL: src/guard/index.mjs:168
const TOOLVAL = /tool call validation failed|did not match schema|not in request\.tools/i;
// TOOL_AS_TEXT: src/guard/index.mjs:189
const TOOL_AS_TEXT = /<tool_call>|(?:^|\s)\[tool_call: ?\w|<\/tool_call>|<arg_key>|<arg_value>|<function=|<invoke\s+name=|<\|tool_call|\bproxy_(?:read|edit|write|bash|glob|grep|task|webfetch|skill)\b|"tool_calls"\s*:\s*\[/;
// úkol od uživatele: isAction v src/guard/ask.mjs (slova v konstantách CS, RISK, EN, EN_RISK; test/guard-ask.mjs)
// PROMISE: src/guard/index.mjs:274
const PROMISE = /tady (to )?(m[aá][sš]|je)|hotovo|jasn[eě]|vytvo[rř](il|ím|im)|ud[eě]l(al|ám|am)|p[rř]ipravil|nap[ií][sš](u|e)|here('s| is| you go)|i('ll| will) (now )?(create|build|make|write|add|fix)|let me|sure|done|i('ve| have) (created|built|made|written|added|fixed)|```/i;
// REFUSE: src/guard/index.mjs:275
const REFUSE = /neud[eě]l[aá]m|nem[uů][zž]u|nemohu|nepom[uů][zž]u|can'?t help|cannot|won'?t|i'?m (not able|unable)|unable to/i;
// WANTS_PLAN: src/guard/index.mjs:279
const WANTS_PLAN = /(?<!\p{L})(?:(?<!(?:^|[^\p{L}])(?:z|ze|podle|dle|v|ve|do|the|from|per|this)\s(?:toho\s|na[sš]eho\s|dom?luven[eé]ho\s)?)pl[aá]n(?!et|\.\w)|nejd[rř][ií]v|nejprve|zeptej|ptej se|po[cč]kej|schv[aá]l|odsouhlas|jen navrhni|zat[ií]m ne)|brainstorm|(?<!(?:the|from|per|this|docs?[\\/])\s?)\bplan\b(?!\.\w)|\bask me\b|before you|\bwait\b|don'?t (?:start|implement|code)|\bproposal\b|\bapprov/iu;
// WRITES: src/guard/index.mjs:280
const WRITES = /^(?:write|edit|multiedit|apply_patch|patch|site_start|game_start|clone_site|design)$/;
// paidEmpty: src/guard/index.mjs:1097
const paidEmpty = /token quota is not enough|czek_paid_balance|token remain quota|insufficient.{0,24}(?:balance|funds)|paid api balance|nedostatečný zůstatek/i.test(String(st.message || ''));
// CHECK_START: src/guard/guard-core.mjs:96
const CHECK_START = /^(?:cargo[ \t]+(?:check|build|clippy|test)|(?:npx[ \t]+)?tsc|npm[ \t]+run[ \t]+(?:build|check|lint|test)|pnpm[ \t]+(?:build|check)|go[ \t]+(?:build|vet)|dotnet[ \t]+build|(?:\.\/)?gradlew?|make)(?=[ \t]|$)/;
// SIMPLE_WORDS: src/guard/guard-core.mjs:97
const SIMPLE_WORDS = /^[\p{L}\p{M}\p{N}._:/,+=-]+(?:[ \t]+[\p{L}\p{M}\p{N}._:/,+=-]+)*$/u;
// HEAD: src/guard/guard-core.mjs:98
const HEAD = /\|[ \t]*head[ \t]+-(?:n[ \t]*)?([0-9]+)[ \t]*$/;
// wait (isPolling): src/guard/guard-core.mjs:78
const wait = /^sleep[ \t]+([0-9]+(?:\.[0-9]+)?)[smhd]?(?:[ \t]*(?:;|&&)[ \t]*(.+))?$/.exec(c);
// read (isPolling): src/guard/guard-core.mjs:86
const read = /^(tail|cat)[ \t]+(?:(-(?:n[ \t]*)?[0-9]+|--lines(?:=|[ \t]+)[0-9]+)[ \t]+)?(?:--[ \t]+)?(?:"([\p{L}\p{M}\p{N}._:/,+ -]+)"|'([\p{L}\p{M}\p{N}._:/,+ -]+)'|([\p{L}\p{M}\p{N}._:/,+-]+))(?:[ \t]+2>\/dev\/null)?$/u.exec(c);
// NEXT_EN: src/guard/guard-core.mjs:345
const NEXT_EN = /^(?:(?:ok(?:ay)?|now|next|then|first|so|great|good|perfect|alright)\b[,:.! ]*)*(?:let me|let'?s|i'?ll|i will|i'?m going to|i am going to|i need to)\s+(?!(?:know|be|wait|leave|stop|help|assist|explain|ask)\b)/i;
// NEXT_CS: src/guard/guard-core.mjs:346
const NEXT_CS = /^(?:(?:a|tak|dobře|ok|super)[, ]+)*(?:teď|nyní|dále|následně|jdu|pojďme|začnu|pokračuji|pokračuju)(?![\p{L}])(?!.*(?:můžeš|máš|je hotov|funguje|stačí))/iu;
```

### 3b. Prahy Guardu

Konstanty `guard-core.mjs` (`DEFAULTS`, `src/guard/guard-core.mjs:17` «export const DEFAULTS = {»):

| Klíč | Hodnota | Význam | Kotva |
|---|---|---|---|
| `window` | 10 | počet posledních volání pro porovnání | `src/guard/guard-core.mjs:18` «window: 10, repeat: 3, block: 5» |
| `repeat` | 3 | poznámka při stejném vstupu/výsledku | `src/guard/guard-core.mjs:18` «window: 10, repeat: 3, block: 5» |
| `block` | 5 | blok při stejném vstupu (`block-1` = 4 shodná v okně) | `src/guard/guard-core.mjs:18` «window: 10, repeat: 3, block: 5» |
| `tinyLines` | 3 | edit je „drobný“, pokud max(řádky old, new) ≤ 3 | `src/guard/guard-core.mjs:18` «tinyLines: 3» |
| `tinyEdits` | 3 | počet drobných editů téhož souboru v okně → poznámka | `src/guard/guard-core.mjs:18` «tinyLines: 3, tinyEdits: 3» |
| `tinyWindow` | 8 | okno pro drobné edity | `src/guard/guard-core.mjs:18` «tinyWindow: 8» |
| `checkRepeat` | 2 | počet kontrol se zkráceným výstupem v okně 12 volání | `src/guard/guard-core.mjs:18` «checkRepeat: 2» |
| `failEdits` | 3 | nepovedené edity téhož souboru → blok, dokud se nepřečte | `src/guard/guard-core.mjs:19` «failEdits: 3,» |
| `turnEdits` | 8 | editů téhož souboru od zprávy uživatele → poznámka | `src/guard/guard-core.mjs:20` «turnEdits: 8,» |
| `todoStreak` | 3 | todowrite za sebou → blok | `src/guard/guard-core.mjs:21` «todoStreak: 3,» |
| `todoShrink` | true | zkrácení výstupu todowrite | `src/guard/guard-core.mjs:22` «todoShrink: true,» |
| `loopRun` | 3 | zablokovaná volání za sebou → zastavení | `src/guard/guard-core.mjs:23` «loopRun: 3,» |
| `loopTurn` | 8 | zablokovaná volání celkem od zprávy uživatele → zastavení | `src/guard/guard-core.mjs:24` «loopTurn: 8,» |

Volby `o` se rozbalí přes DEFAULTS (`src/guard/guard-core.mjs:126` «this.o = { ...DEFAULTS, ...o };»), a protože
se do `new Guard(opts, …)` předává celý objekt `opts`, lze prahy přepsat i volbami pluginu se stejným jménem.

Konstanty a časy v `index.mjs`, které nejsou v tabulce výše:

| Konstanta | Kotva | Hodnota | Význam |
|---|---|---|---|
| zpoždění odeslání výzvy | `src/guard/index.mjs:373` «setTimeout(() => { sendPrompt» | 300 ms | po doběhnutí obsluhy události |
| okno „poslední 10 min“ | `src/guard/index.mjs:435` «const recent = (continued.get(id) || [])» | 600000 ms (filtr `now - t < 600000`) | limity automatických pokračování |
| limit pokračování | `src/guard/index.mjs:437` «if (recent.length >= 2)» | 2× / 10 min | `autoContinue` |
| okno duplicitní idle | `src/guard/index.mjs:448` «if (all.length && now - all[all.length - 1] < 2000)» | 2000 ms | dedupe pokračování po chybě validace |
| limit „broken“ | `src/guard/index.mjs:440` «if (hour.length >= 3)» | 3× / 1 h | |
| limit „toolval“ | `src/guard/index.mjs:450` «if (hour.length >= 2)» | 2× / 1 h | |
| zpoždění zkrácení | `src/guard/index.mjs:1394` «}, 300);» | 300 ms | `session.summarize` |
| limit zkrácení | `src/guard/index.mjs:1390` «if (recent.length < 2) {» | 2× / 10 min | `compacted` |
| okno guardSent | `src/guard/index.mjs:356` «guardSent.set(id, [...(guardSent.get(id) || []).filter((g) => now - g.at < 600000)» | 600000 ms, max 4 starých + 1 nový | |
| okno compactionBlocked | `src/guard/index.mjs:1379` «if (cb && Date.now() - cb < 600000» | 600000 ms | falešné přetečení |
| okno transientSeen | `src/guard/index.mjs:942` «(transientSeen.get(sid) || 0) < 120000» | 120000 ms | |
| okno toolvalSeen | `src/guard/index.mjs:1330` «Date.now() - (toolvalSeen.get(id) || 0) < 120000» | 120000 ms | |
| zpoždění výzvy ralph a po smyčce | `src/guard/index.mjs:373` «setTimeout(() => { sendPrompt» | 300 ms | další kolo, `sendLoopNudge` |
| pokusy `sendPrompt` | `src/guard/index.mjs:150` «const sendPrompt = async (o) =>» | 4 pokusy, pauzy 250/500/750 ms | jen chyby spojení |
| BUILD timeout | `src/guard/index.mjs:1016` «output.args.timeout = BUILD_TIMEOUT;» | 600000 ms | |
| práh logu `shape` | `src/guard/index.mjs:1201` «if (output.output.length - shaped.length > 2000)» | 2000 znaků | jen log |

## 3c. Start pluginu a malé háčky

Při volání `CzekGuard(ctx, options)`: `opts` je `options`, jen když je to objekt; zavolá se `pruneLogs()`; zapíše se log `start`; postupně se s `await` registrují nástroje (každý jen když je splněná jeho podmínka z §15 a `loadPluginApi()` vrátí `tool.schema`). `searchTools` chybu spolkne a vrátí `{}`. Po registraci: když `opts.search !== false` a mapa nástrojů je prázdná, log `search-fallback`; jinak když `pluginApiWasShim()`, log `search-shim` (`src/guard/index.mjs:551` «if (opts.search !== false && !Object.keys(tools).length) {»). Klíč `tool` se ve výsledku uvede jen při neprázdné mapě. Code Mode registruje `process.once('exit', …)` se zavřením hubu (`src/guard/index.mjs:630` «process.once('exit', () => cm.hub.close());»).

- `config` (`src/guard/index.mjs:642` «config: async (cfg) =>»): `noSnapshot(cfg, ctx.directory)` (big-dir.mjs); vrátí-li true, log `snapshot`, chyba se zapíše jako `snapshot-error`.
- `chat.headers` (`src/guard/index.mjs:644` «'chat.headers': async (input, output) =>»), v tomto pořadí: (1) model `czek-puter` nebo `czek-free-llm-router` a `lastModel` relace má jiný `providerID` (nebo žádný) → výjimka `Select this connection directly in the chat model picker.`; (2) `lastModel` je `czek-local` a model není `czek-local` → výjimka `This Local AI turn can only use the selected Strata model.`; (3) `providerID` je `zdarma` nebo `opencode-omniroute`, je `sessionID` a agent není `title`, `summary` ani `compaction` → `output.headers['x-czek-session'] = sessionID`.
- `chat.params` (`src/guard/index.mjs:658` «'chat.params': async (input, output) =>»): když `effort` není prázdné ani `off`, existuje `output.options`, poskytovatel je `opencode-omniroute`, agent není `title` a `output.options.reasoningEffort` je `null`/nenastavené → nastaví `reasoningEffort = effort`.
- `tool.definition` (`src/guard/index.mjs:949` «'tool.definition': async (input, output) => {»): předá `toolDescHook` (tooldesc.mjs, kapitola `07-guard-vstup.md`).

## 4. Háček `chat.message` (nová zpráva uživatele)

Pořadí kroků:

1. `said` = `output.parts` s `type==='text'` bez `synthetic`, jejich `text` spojený mezerou a oříznutý.
2. `fromGuard` = true, pokud `said` se rovná (nebo začíná prvními 80 znaky) textu v `guardSent` mladším 10 min.
   `ownText = fromGuard || isInternalPrompt(said)`. Neprázdné `said`, které není `ownText`, se uloží do `userSaid[sid]`.
   (`src/guard/index.mjs:674` «const fromGuard = !!said && (guardSent.get»)
3. `continuing = isContinuation(said)`; `fresh = said && !ownText && !continuing`; `request = fresh ? taskKind(said) : null`.
4. Je-li `output.message` a `sid`: `gate.apply(sid, output.message, ownText ? '' : said, {fresh, kind: request?.id || null, presetId: presets[input.agent]?.id || request?.preset || null})` (toolgate.mjs); vrátí-li skupiny, log `toolgate`.
5. Je-li `sid`: `own` = některá textová část (i syntetická) začíná `LOOP_PREFIX` nebo `FINISH_PREFIX` (§8d). Pokud ne, `loopNudge.delete(sid)`.
   Pak `guardOf(...).userTurn(own)`, `lastAsst.delete(sid)`, `broken.clear(sid)`, `browserBudget?.userTurn`, `webaiBudget?.userTurn`.
   Krok 5 běží pro každou zprávu, tedy i pro zprávy, které odeslal sám guard: počítadla Guardu, `lastAsst`, `broken` a brzdy browser/web_ai se nulují i při automatickém pokračování; jen `loopStops` a `loopNudge` chrání prefix `czek-ai stopped a loop`.
   (`src/guard/index.mjs:692` «guardOf(input.sessionID, opts, ctx.directory).userTurn(own);»)
6. `lastModel` = `{providerID, modelID, agent}` z `input.model`, pokud je úplný (cap 200).
7. Pokud je aktivní `resumeTimers` a `said` nezačíná `The previous attempt failed because the model provider`, zruší
   časovač a vynuluje `resumeCount` (log `retry-resume-cancel`).
8. Pokud `fresh`: smaže `canvasDue` a podle podmínky níže ho znovu založí jako `{reminded: false}`.
9. Výběr tieru Zen (`said && !ownText && output.message.model`): nejdřív se `nativeRoute[sid]` smaže, pokud vybraný model není `opencode` nebo se jeho `modelID` liší od uloženého. Pak `nativeTiers.select(selected, output.parts || [])`; vrátí-li model, přepíše `output.message.model`, uloží `nativeRoute[sid] = {modelID, fallback: selected}`, `lastModel[sid] = {...native, agent}` a log `zen-tier`.
10. `askOf` (jen `said && !ownText`): `action = continuing ? askOf.action : isAction(said) || repeatedComplaint(said)`;
    `plan = continuing ? askOf.plan : WANTS_PLAN.test(said)`; nový záznam `{action, tool:false, wrote:false, plan, sent:false}`.
    (`src/guard/index.mjs:737` «isAction(said) || repeatedComplaint(said)»)
11. Stížnost (`fresh`, `repeatedComplaint(said)`, `opts.complaints !== false`, `CZEK_COMPLAINTS !== '0'`, `output.message.id`, neprázdné `output.parts`): `noteForComplaint` (§4a) vrátí poznámku; je-li neprázdná a poslední část má textové `id`, přidá se část `{id: last.id.slice(0, -4) + 'zzzz', sessionID, messageID, type: 'text', synthetic: true, text: '\n\n<system-reminder>\n' + note + '\n</system-reminder>'}` a log `complaint` (s prvními 200 znaky `said`). (`src/guard/index.mjs:744` «if (fresh && opts.complaints !== false»)
12. `webTurn` (jen když `said` je neprázdné, není `ownText` a nezačíná `LOOP_PREFIX`): `previous` = stávající záznam jen při `continuing`; pokud `!continuing`, `desk.turn.start(sid)`. Záznam
    `{at: previous?.at ?? now-1500, text: previous?.text ?? said, rounds:0, last:'', running:false}`.
13. `ralph`: `loop = said.includes(STOP_TAG) ? null : parseRalph(said)` (bez ohledu na `ownText`). Je-li `loop`: `ralph.set`, `askOf.set(sid, {action:true, tool:false, sent:false})` (bez `wrote` a `plan`), log `ralph-start`. Jinak, pokud je `said` neprázdné, není `ownText`, nezačíná `LOOP_PREFIX` a `ralph.delete(sid)` vrátí true, log `ralph-cancel`.
14. Pravidla učitele: `t = loadTeacher(teacherFile)`; je-li `t.pending`, relace nemá vlastní stav (`sessionState(t, sid, teacherAdopted) === undefined`) a `now - t.pending.at < PENDING_MS` (900000 ms), `teacherAdopted[sid] = t.pending.on`. Kombinace presetů: `x = loadExtras(extrasFile)`; je-li `x.pending`, `sid` není v `x.sessions` ani v `extrasAdopted` a pending je mladší 900000 ms, `extrasAdopted[sid] = x.pending.extras`.
15. Preset podle agenta, jen když je `input.agent` (viz §4b).

Podmínka vytvoření povinnosti plátna (`canvasDue`, `src/guard/index.mjs:713` «if (tools.design && !skipsCanvas»):
`tools.design` existuje, `!skipsCanvas`, `!isQuestion(said)`, agent je `build` nebo `web-design` nebo preset `ui-design`,
a `(website && creation) || (wantsCanvas && (creation || webPreset))`. Regexy:

- `creation` = `/\b(?:build|create|redesign|design|generate|make|develop|from scratch|ud[eě]lej|postav|vytvo[řr]|navrhni|od nuly|p[řr]ed[ěe]lej|vygeneruj)(?![\p{L}\p{N}_])/iu`
- `wantsCanvas` = `/figcraft|pl[aá]tn|canvas|mockup|wireframe/i`
- `skipsCanvas` = `/bez (?:pl[aá]tna|figcraftu?|n[aá]vrhu)|nepou[zž][ií]vej (?:figcraft|pl[aá]tno)|(?:no|skip|without|avoid|don.t use|do not use) (?:the )?(?:canvas|figcraft|design)|code only|jen k[oó]d/i`
- `website` = `request?.id === 'web' || (!request && /\bframer\b/i.test(said))`

### 4a. `noteForComplaint` (`src/guard/index.mjs:157` «const noteForComplaint = async (id, messageID) =>»)

1. `all` = `history(id)` (`session.messages`; chyba nebo nic → prázdné pole) bez aktuální zprávy.
2. `replies` = zprávy asistenta bez `summary`. Pokud žádná nemá část `type === 'tool'`, vrátí `''`.
3. `claim` = poslední neprázdný text odpovědi (textové nesyntetické části spojené `\n`); posílá se `claim.slice(-300)`.
4. `earlier` = texty dřívějších zpráv uživatele, které nejsou `isInternalPrompt` a splňují `repeatedComplaint`.
5. `files` = `state.input.filePath` (jen řetězce) z částí `edit|write|multiedit` posledních 60 odpovědí.
6. Když je `desk` i nástroj `browser`: od konce `files` první, pro který `desktopRoot(path.resolve(ctx.directory, f))` vrátí kořen.
7. Vrátí `complaintNote({claim, earlier, look: !!tools.look, browser: !!tools.browser, app: d ? appArg(ctx.directory, d.root) : ''})` (user-signals.mjs).

### 4b. Preset podle agenta (`src/guard/index.mjs:790` «preset relace = agent zprávy uživatele»)

- Agent je preset (`presets[input.agent]`): `autoPreset.delete`, `presetOf = agent`; log `preset` při změně.
- Agent `build`: `was = presetOf.get(sid)`. Pokud `was` je jiný než `build` a `autoPreset` nemá záznam, nastaví se
  `autoPreset = 'off'` (uživatel si preset vybral sám). `mode = autoPreset.get`. `picked` = počet přidaných presetů.
  `enabled = mode !== 'off' && !picked && opts.autoPreset !== false && CZEK_AUTO_PRESET !== '0'`.
  `auto = enabled && (request ? request.preset : mode)`. Je-li `auto` platný preset, nastaví `presetOf` i `autoPreset`
  na něj; jinak (`mode !== 'off'`) smaže `autoPreset` a nastaví `presetOf = 'build'`.
- Jiný agent bez presetu: `presetOf.delete(sid)`.

## 5. Háček `experimental.chat.messages.transform`

Pořadí:

1. `sid = messageSessionID(input, output.messages)`. Při `many` (read_many zapnuto) `stepCalls.delete(sid)` a
   `readStreak.set(sid, singleReads(msgs) || -singleReads(msgs, isEdit))` (úpravy záporně).
2. `putRequestBack(output.messages)` (keep-request.mjs): vrátí poslední zadání uživatele, pokud ho zkrácení odstranilo.
   Log `keep-request`.
3. Pokud model poslední zprávy je Claude 5.5+ (`isClaude55Plus`), funkce končí (neupravuje dřívější zprávy;
   kotva `src/guard/index.mjs:839` «if (isClaude55Plus(msgModel || lastModel.get»).
4. `guardNotes = guardSent[sid]`; `cut = trimCut(msgs)`; `acceptance(msgs, {isInternal})` (acceptance.mjs); `editHints(msgs, {root})` (edit-hint.mjs).
5. `trimToolOutputs(msgs, undefined, {isInternal, cut})` a `trimReasoning(msgs, {cut})` (trim.mjs), součet do `r`.
6. `sameOut.see(sid, msgs)` a `blind.see(sid, msgs)`. Log `trim` jen jednou na instanci pluginu.

`isInternal(text)` = `isInternalPrompt(text)` nebo text je rovný některému `guardSent` záznamu.

## 6. Háček `experimental.chat.system.transform`

Pořadí (`src/guard/index.mjs:666`):

1. Pokud `output.system` není pole nebo `isTitleRequest(output.system)`, konec.
2. Claude 5.5+: `stripLegacyForClaude55` odebere staré bloky (log `claude55`).
3. Pro každý blok: `dropSkillIntro`, `compactSkillList` (skilllist.mjs); pokud není 5.5+, `basePromptTrim` (log `baseprompt`).
4. Je-li `sid`: `originNote(sid, opts.originsFile || CZEK_ORIGINS_FILE)` (origin.mjs); neprázdný text se přidá do `output.system`.
5. Pravidla učitele (`teacher.mjs`), jen když `loadTeacher` něco vrátil a je `sid`: `st = sessionState(…)`, `on = st ?? t.default`, `projectKit = hasKit(output.system)`.
   - Bez `t.kitDir`: jen při `on` přidá text (`src/guard/index.mjs:894` «# Czek AI teacher rules»): «# Czek AI teacher rules\nRespect the project instructions. Explain the goal and acceptance criteria briefly, teach the reasoning behind key choices with concrete examples, make small verifiable changes and check the result against the assignment. End with a short explanation of what was verified and one way the learner can check it. Use the user’s language.» Při vypnutí se nic neodstraňuje.
   - S `kitDir` a `on`: přidá `onBlock(t.kitDir, projectKit)`.
   - S `kitDir` a `!on`: ze všech bloků `stripKit`; `OFF_BLOCK` se přidá, pokud se něco vyřízlo nebo `st === false`.
   - Při změně klíče (`on:project`, `on:kit`, `off`) log `teacher`.
6. `a = presetOf.get(sid)`, `p = presets[a]`; je-li `p`, přidá `presetBlock(p, autoPreset.get(sid) === a)`.
7. Pokud `canvasDue.has(sid)`, připojí se text (§13, `src/guard/index.mjs:715`).
8. Jen když je `sid`: `extra = extrasOf(…)` bez `a` a bez neznámých presetů; pro každý `extraBlock(presets[x], p)`. `names` = skills primárního i přidaných; jsou-li, k poslednímu prvku `output.system` se přilepí `'\n\n' + presetSkillsBlock(names, opts.presetsFile, opts.userSkills, opts.preload === 'full')`. Při změně kombinace log `preset-combo`. Pak `outputRules(a, extra, opts.presetsFile)`; neprázdné se přidá.
9. Claude 5.5+: připojí `CLAUDE_55_PROFILE`.

## 7. Háček `experimental.compaction.autocontinue`

- Pokud `TRANSIENT.test(JSON(input.message.error))` nebo `transientSeen` mladší 120 s: `output.enabled = false`,
  `compactionBlocked.set(sid, now)`, log `compaction-guard`. Jinak nic (OpenCode vpraví syntetickou zprávu).
  Kotva: `src/guard/index.mjs:943` «if (!TRANSIENT.test(err) && !seen) return;».

## 8. Háček `tool.execute.before` (volání se může zablokovat)

Pořadí kroků (přesně v tomto pořadí; výjimka = volání se neprovede):

1. `fixArgs(input.tool, output.args)` (args.mjs), pokud něco opravil, log `args`.
2. Při `many`: `stepCalls[sid] += 1`.
3. `lastModel` providerID `czek-local` a nástroj `task`, `web_ai`, `brainstorm` nebo `look` → výjimka s textem v kódu (§13).
4. Plátno: `canvas = canvasDue.get(sid)`. Pokud `canvas && !canvas.reminded`, nástroj je `write|edit|apply_patch|site_start`
   a (`site_start`, nebo cesta (`args.filePath || args.file_path || args.patchText`) obsahuje `.html|.htm|.css|.scss|.tsx|.jsx|.vue|.svelte|.astro` na hranici slova), nastaví `reminded = true`
   a vyhodí výjimku s textem (řádek 766). Jen jednou na zadání.
   Regex cesty: `/\.(?:html?|css|scss|tsx|jsx|vue|svelte|astro)\b/i`
   (`src/guard/index.mjs:979` «&& (input.tool === 'site_start' ||»).
5. `compilerEdit` = `opts.autoCheck !== false` a nástroj `edit|write|multiedit`; `compilerTurn = broken.turn(sid)`.
6. `editFix`: pro `edit` a `opts.editFix !== false` a `CZEK_EDIT_FIX !== '0'`: `fixEdit(output.args, directory)` (edit-fix.mjs)
   přepíše `oldString` podle souboru; log `edit-fix`.
7. `pending.set(pendingKey(sid, callID), {args, compilerTurn, widened:null, editFix})`, cap 200.
8. `bash` a `wholeDisk(command)` → výjimka `WHOLE_DISK_NOTE` (wholedisk.mjs).
9. `bash` a `wideKill(command, userSaid[sid])` → log `widekill`, výjimka `wideKillNote(killed)` (widekill.mjs). Hned potom `wideDelete(command, …)` (widedelete.mjs): rekurzivní smazání domovské složky, kořene disku, systémových složek nebo hromadné `rm -rf` nad proměnnou, která může být prázdná → log `widedelete`, výjimka s vysvětlením. Mazání uvnitř projektu a dočasných složek projde. Vypínač `CZEK_WIDEDELETE=0`.
10. `g.widen(tool, args)`: jen `bash` a příkaz končí `| head -N` s N < 150 (regex `HEAD`, §3a a §12a). Nahradí N za `200`;
    u `cargo check|build|clippy` přidá ` --message-format=short`, pokud nejsou `--`, `--message-format` ani `--config`.
    Uloží `pendingCall.widened = takeWidened(args)`. Log `widen`.
11. Build: `bash`, příkaz odpovídá `BUILD` a `timeout < 600000` ms (nebo chybí) → `args.timeout = 600000`. Log `timeout`.
12. `msg = g.before(tool, args)`. Pokud `msg`: log `block`, `verdict = opts.loopStop === false ? null : g.loopVerdict()`;
    pokud `verdict`, `breakLoop(sid, verdict, tool, args)`; výjimka `msg`.
13. `write` při `blind` (blind-write.mjs): `b.block` → výjimka; `b.backup` → `pendingCall.backup` (původní soubor se uloží stranou).
14. Zástupný komentář (`opts.lazy !== false`): `omission(tool, args, dir)` (lazy.mjs) vrátí řádek. Počet pokusů
    `omitBlocks[sid|file]` += 1. Pokud `n <= 2`: výjimka `OMIT_TEXT(tool, line)`. Od třetího pokusu se pustí (log `omission-pass`).
15. `bash`: `pendingCall.startedAt = now`, `pendingCall.typed = command`. Pokud příkaz obsahuje
    `\b(?:build|cargo|cp|copy|mv|move|Copy-Item|electron-builder|dist)\b` → `releaseBrowserApp(sid)` (zamčené .exe).
16. `bash` (s textovým `command`) a `opts.background !== false`: `backgroundize(orig, {session, cwd})` (launch.mjs). Pokud vrátí `bg`, příkaz se
    přepíše na `bg.command`, uloží `pendingCall.background`, `lastApp` z `findLaunch`. Jinak `releaseLocks(orig, {session})`
    může příkaz předřadit ukončení appek (log `release`).

## 9. Háček `tool.execute.after` (výstup, který uvidí model)

Pořadí:

1. `key`, `before = pending.get(key)`, `args = input.args ?? before?.args`; `compilerTurn` (pro edit/write/multiedit:
   `before.compilerTurn`, nebo při zmizelém záznamu `null` pokud už byl viděn `before`, jinak `broken.turn(sid)`).
   `pending.delete(key)`.
2. Nástroj `design` a `canvasDue.has(sid)`: vyhodnotí výsledek. Chybové hlášky (`canvas is not available|the canvas did not start|FigCraft could not be downloaded|the czek-ai OpenCode window is not open`) plátno zruší. `action==='status'` připojí řádek „status is read-only“. Úspěšný `draft`, `html` (htmlBoardsReady), `run`/`batch` s `node.create|set|update` plátno splní a smaže.
3. `g.shrink(tool, args, output)`: jen `todowrite` s polem `todos` → text „Todo list saved (…)“ (log `shrink`).
4. `bash`: `shellMeta = {exit, truncated}` z `output.metadata`.
5. `bg` = `before.background`, pokud příkaz i `workdir` přesně sedí (generovaný obal spouštění appky).
6. `note = g.after(tool, args, output, {widened, shellMeta, backgroundLaunch: !!bg})` (§8b). Pro `poll` vrací ''.
7. `bg`: z výstupu `Running \`…\.exe` nastaví `lastApp`; připojí `bg.note`.
8. Kontrola po editu (`edit|write|multiedit` a `file`, `opts.autoCheck !== false`):
   - Cesta odpovídá `/\.x?html?$/i` a `opts.browser !== false`: `inspectPage({url: opts.browserUrl || CZEK_BROWSER_URL, root: ctx.directory, file, tool})` (render-check.mjs); audit se přilepí přímo k `output.output` (ne do `note`).
   - `broken.current(sid, compilerTurn)` → `autoCheck(abs, {structured:true, owner, ownerCurrent})` (autocheck.mjs).
     Jinak text `czek-guard: the inline check belongs to a previous or unverified request, …`.
   - Jen aktuální kolo: `broken.record(sid, checked, compilerTurn)`; poznámka se připojí.
9. Desktop (`desk` není null), jedna z větví:
   - `file` a nástroj `read|edit|write|multiedit`: je-li `desktopRoot(abs)`: `hint` = `hintNote(d, ctx.directory)` (jen s nástrojem `browser` a bez otevřeného okna appky); mimo `read` navíc `desk.turn.edited(sid, abs, d)`, `drag` = `dragNote(abs, args, d)`, `port` = `portNote(abs, args, d)`.
   - `look` s výstupem začínajícím `Screenshot of`: `desk.turn.looked(sid)`.
   - `browser`: výstup obsahuje řádek `Opened the desktop app ` → `looked(sid, false)`; jinak je okno appky otevřené a `action` je `act|shot|snapshot|eval` → `looked(sid, true)`.
   - `bash` se `startedAt`: s nástrojem `browser` `desk.builds.after(sid, typed, trvání, {cwd, dir})`; neprázdný text se přidá do `note` pokaždé (log `desktop-build`). S nástrojem `browser` také `start` = `startNote(typed, …)`.
   Upozornění `hint`, `drag`, `port`, `start` se říkají jednou na relaci a druh (log `desktop-<druh>`).
10. Rok v patičce (`footYearCheck`, footyear.mjs), pokud `opts.footYear !== false` a `file`.
11. Výstup `bash` → `shapeShell(output, command)` (shape.mjs), pokud se zkrátí o > 2000 znaků, log `shape`.
    Výstup `edit|multiedit` → připojí `editResult(metadata.diff, file)` (shape.mjs).
12. `sameOut.check(sid, tool, output)`: pokud je výstup totožný s něčím v dotazu, nahradí se odkazem (log `same-output`).
13. Série (`src/guard/index.mjs:1207` «const before3 = stepCalls.get(input.sessionID) > 1 ? 0»): `before3` = 0, pokud tento krok už volal víc než jeden nástroj, jinak `readStreak[sid] || 0`. `streak` = `many && tools.read_many && readOnly(tool, args) ? max(0, before3) + 1 : 0`; při `streak > 0 && streak % 3 === 0` přidá `STREAK_NOTE(streak)` a `readStreak = 0`. `edits` = `many && isEdit(tool) ? max(0, -before3) + 1 : 0`; při `edits % 3 === 2` (2., 5., 8.) přidá `EDIT_STREAK_NOTE(edits)` a `readStreak = 0`.
14. `before.backup` → text „The previous version was saved as … Tell the user …“ (§13). `before.editFix` pro `edit` → poznámka.
15. `output.output += note` (pokud je výstup string).

Log `note` zapisuje každou připojenou poznámku.

### 8a. Pravidla v `Guard.check` (guard-core.mjs, volá se z kroku 12 `tool.execute.before`)

Vrací text bloku, nebo null. Před kontrolou je `Guard.before`, které při bloku zvýší `blockRun` a `blockTurn`.

Otisky (`src/guard/guard-core.mjs:11` «const norm = (v, exact = false) =>», `src/guard/guard-core.mjs:53` «const callHash = (tool, args, directory) =>»):

- `norm(v, exact)`: pole po prvcích, objekty s klíči seřazenými, řetězce (jen když ne `exact`) oříznuté a s bílými znaky sraženými na jednu mezeru.
- `hash(x, exact)` = prvních 12 hex znaků SHA-1 z `JSON.stringify(norm(x, exact)) || ''`.
- `callHash`: souborové nástroje (`read|edit|multiedit|apply_patch|write`) `hash([tool, args, fileOf(args, dir) || dir], true)`; `bash` `hash([tool, args, dir], true)`; ostatní `hash([tool, args])`.
- `resultHash(tool, kind, text, shellMeta)` (`kind` = `output` nebo `error`): souborové `hash([kind, text], true)`; `bash` `hash([kind, text, shellMeta], true)`; ostatní `hash(kind === 'error' ? 'ERR ' + text : text)`. Dvojice `pair` = vstupní otisk + výsledkový.
- `fileOf(args, dir)`: `args.filePath || args.file_path || args.path` (jen řetězec). Na Windows cesty zařízení (`\\?\`, `\\.\`), `C:x` a `\x` zůstanou beze změny. Relativní cesta se spojí s `dir`, pokud je `dir` plný kořen (`C:\…` nebo UNC). Na Windows se `\` mění na `/` a písmeno disku na velké. Velikost ostatních znaků a `..` se nemění.
- `shellCommandKey` = `JSON.stringify([dir ?? null, args.workdir ?? null, args.command ?? ''])`.

1. `bash` a `isPolling(command)` → null (čekání `sleep N` nebo `tail`/`cat` jednoho `.log` souboru je vždy povoleno).
2. Stejný vstup: v posledních 10 záznamech `calls` (`window`) je `same.length >= block-1` (= 4) a všechny mají stejný `pair` (`new Set(pairs).size === 1`) → blok, text v §13 (`src/guard/guard-core.mjs:219` «call already ran»).
3. Kolečko libovolné délky (`cycle(input)`, `src/guard/guard-core.mjs:196` «cycle(input) {»): totéž volání má od poslední zprávy uživatele
   aspoň `block-1` (= 4) záznamů se stejným `pair` a od druhého z těch posledních čtyř nepřibylo v `calls` (posledních 60) nic, co by tam
   už předtím nebylo → blok s textem „you are going in a circle of N calls“. Bod 2 vidí jen 10 volání, takže tři a víc příkazů dokola nikdy
   nezablokoval (`test/oc-loop-compare.js`: 200 volání, teď 19; OpenCode 1.19.5 samo 155 volání za 8 minut a nezastaví). Nová úprava,
   jiný výsledek nebo zpráva uživatele (`turnAt`) kolečko přeruší. `cycle: false` vypne.
4. `edit|multiedit|apply_patch`: `failed.get(file) >= 3` (`failEdits`) → blok (text §13, kotva `src/guard/guard-core.mjs:231` «have failed in a row»).
5. `todowrite` a `todoRun >= 3` → blok (kotva `src/guard/guard-core.mjs:235` «todowrite was called»).

`isPolling` (`src/guard/guard-core.mjs:75` «function isPolling(command) {»): příkaz je řetězec do 8192 znaků bez `\r`, `\n`, U+2028, U+2029; po oříznutí mezer a tabulátorů:

1. Sedí-li `wait` (regex v §3a): číslo musí být konečné a > 0. Bez zbytku → polling. Se zbytkem po `;` nebo `&&` se dál testuje jen ten zbytek (musí to být čtení níže).
2. Sedí `read`: jeden soubor (holý, v uvozovkách nebo apostrofech), volitelně `-N`, `-n N`, `--lines N`, `--`, `2>/dev/null`. Jméno po oříznutí nesmí být prázdné ani začínat `-`. `tail` projde vždy, `cat` jen bez volby a se souborem končícím `.log`.

`Guard.fail` (volá se z `message.part.updated` se stavem `error`, `src/guard/index.mjs:1462` «.fail(p.tool, args, p.state.error)»): chyba obsahující `Blocked by czek-guard` se ignoruje. Jinak `n++`, záznam do `calls` (`file: ''`, `tiny: false`, `check: ''`), ořez na 60, pro jiný nástroj než `todowrite` `todoRun = 0`, a u `edit|multiedit|apply_patch` (ne `write`) `failed[file] += 1`. `blockRun` se chybou nenuluje.

### 8b. Poznámky v `Guard.after` (`src/guard/guard-core.mjs:271` «after(tool, args, output,»)

Pořadí:

1. `n++`, `blockRun = 0`. `poll` = `bash` a (`backgroundLaunch` nebo `isPolling(command)`).
2. Záznam `{tool, input, pair, file, tiny, check, poll}` do `calls` (ořez na 60). `file` jen u `edit|multiedit|apply_patch|write`. `tiny` = nástroj `edit`, `max(řádky oldString, řádky newString) <= 3` a ne `replaceAll`. `check` = `shellCommandKey`, pokud `bash` a `checkHead(cmd)` sedí.
3. `todoRun` = `todowrite` ? +1 : 0. U `read` a editačních nástrojů `failed.delete(file)`.
4. `poll` → vrátí `''` (kroky 1 až 3 proběhly).
5. Poznámky v tomto pořadí; „recent“ = posledních 10 záznamů. `once(key, every, text)` text přidá, jen když od posledního přidání se stejným klíčem uplynulo aspoň `every` volání (`n`).

| # | Podmínka | Klíč, `every` | Text doslova |
|---|---|---|---|
| 1a | stejný `pair` v recent >= 3 | `pair:<pair>`, 2 | `You have run this exact <tool> call <N> times and got the same result each time. It will be blocked if repeated. Change the approach or ask the user.` |
| 1b | jinak (když 1a neplatí) stejný vstup >= 3 | `input:<input>`, 3 | `You have repeated this exact <tool> call <N> times. If the result is not what you need, try a different command or read the relevant file instead.` |
| 2 | v celém `calls` poslední 4 vstupy A,B,A,B a A≠B | `pingpong`, 4 | `You are alternating between the same two calls. Stop and decide on one change that would make progress.` |
| 3 | `tiny && file`; v posledních 8 záznamech drobných editů téhož souboru >= 3 | `tiny:<file>`, 3 | `This is your <N>th one-line edit of <label> in a row. Each step re-sends the whole conversation, so this is slow. Collect ALL remaining problems first (full compiler/test output, not just the first lines), then fix them together: several edits in one step (call the edit tool multiple times in one response) or rewrite the affected function in one edit.` |
| 3b | `edit` s řetězci `oldString`, `newString`, různými, a v `edits` je záznam téhož souboru s opačnou dvojicí (SHA-256 z `JSON.stringify` textu; `edits` max 30) | `undo:<file>:<hash([old,new], true)>`, 1 | `This edit reverses the requested text of one of your earlier edits of <label>. This may be intentional; verify the desired result against the actual file or test output before editing <label> again.` |
| 3c | editační nástroj s `file`; počítadlo `turn[file]` (od zprávy uživatele) >= 8 | `turn:<file>`, 8 | `You have changed <label> <N> times for this request. If you are fixing it piece by piece, stop: read the whole file once, list every problem, then fix them together in one edit call.` |
| 4a | `bash` a doklad rozšíření `widened.key` = `shellCommandKey(args)` | bez `once` | `czek-guard widened this command (output was cut to <L> lines in the requested command; the limit is now 200). More diagnostics may still be missing. Review the full check output if needed, fix confirmed related errors together, and run the check again.` |
| 4b | jinak `check`, `limit <= 40` a v posledních 12 záznamech stejný `check` >= 2 | `check:<check>`, 4 | `You ran this check <N> times with output limited to <L> lines. More diagnostics may be missing. Inspect the complete check output without a head limit, or its saved log, then fix related confirmed problems together.` |

`<label>` je cesta tak, jak ji poslal model. Výsledek: `'\n\n<system-reminder>\n' + poznámky spojené '\n' + '\n</system-reminder>'`, bez poznámek `''`.

`widen` a `checkHead`: viz §12a. `announcesNext` (`src/guard/guard-core.mjs:376` «export const announcesNext = (text) =>»): text po oříznutí neprázdný a nekončící `?`; poslední věta = poslední neprázdný kus s písmenem po rozdělení `/(?<=[.!:…])\s+|\n+/`; true, když má méně než 300 znaků a sedí `NEXT_EN` (s `’` nahrazeným `'`) nebo `NEXT_CS`; jinak true, když posledních 300 znaků textu sedí `/(?:^|[.!\n]\s*)(?:next steps?|další (?:krok|fáze)|následuje)\s*[:\-–]\s*\S[^\n]{0,240}$/iu`.

### 8c. Zastavení smyček (`loopVerdict`, `breakLoop`, `sendLoopNudge`)

- `Guard.before` při bloku zvýší `blockRun` a `blockTurn`. `loopVerdict()`: pokud `blockRun < 3` a `blockTurn < 8`, vrátí null.
  Jinak vynuluje obě a vrátí `'nudge'` pro první zastavení v relaci (`loopStops === 1`), jinak `'stop'`.
  (`src/guard/guard-core.mjs:182` «return ++this.loopStops === 1 ? 'nudge' : 'stop';»)
- `breakLoop` (`src/guard/index.mjs:368`): `setTimeout(…, 0)`. Při `nudge` a relaci bez `parentID` (`session.get`)
  uloží `loopNudge[sid] = LOOP_TEXT(tool, what)`. Pak `session.abort`. `what` = `args.command || args.filePath || args.pattern || JSON.stringify(args || {})`, bílé znaky sražené na jednu mezeru, prvních 120 znaků. Log `loop-stop`.
- `sendLoopNudge(sid)` se volá při `session.status` idle, pokud `loopNudge` má záznam: pošle výzvu s modelem z `lastModel`
  nebo `lastAsst` po 300 ms (s jejich `agent`) a přidá do `guardSent`. Bez modelu se výzva zahodí.
- `userTurn(own)` (guard-core.mjs:167): vynuluje `turn`, `todoRun`, `blockRun`, `blockTurn`; `loopStops` jen pokud `!own`; tehdy také `turnAt = n` (kolečko se počítá od zprávy uživatele).
- Podagent (`parentID`) se jen zastaví, výzva se neposílá.

### 8d. Model, který má hotovo a neumí skončit (`finish.mjs`)

Úkol v OpenCode končí zprávou bez nástroje. Slabší model místo ní pouští `echo "Task complete"`, volá nástroj `finish`, který není, nebo
znovu testy, které už prošly (31. 12. 2026 Nemotron 3.5 Lightning: 22 z 53 kroků). Příkaz je pokaždé trochu jiný, takže §4 ani §8c nezaberou.

- `Finish` drží pro relaci `passed` (příkaz testů → počet prošlých), `idle` a `told`. Prošlé testy ruší každý nástroj mimo čtecí
  (`READS`) a neprošlé testy; `idle` nuluje i příkaz, který opravdu něco dělá (ne čtení jako `cat`, `ls`, `git status`), a každá zpráva.
- `after(sid, tool, args, output, exit)` zvýší `idle` a vrátí poznámku u: příkazu, který jen vypisuje text (`echoOnly`: žádná proměnná,
  dosazení, roura ani přesměrování); nástroje `invalid` se jménem hlásícím konec (`finishTool`); testů, které už prošly a od té doby se nic
  nezměnilo, i když je výpis uříznutý a výsledek z něj nejde poznat (`known`). Log `finish-note`.
- `before(sid, tool, args)`: při `idle >= 2` a dalším takovém volání vrátí jednou za zprávu text s `FINISH_PREFIX`. `askFinal` ho uloží do
  `loopNudge`, relaci zastaví (log `finish`) a výzva odejde stejnou cestou jako po smyčce. `chat.message` u ní nastaví v `message.tools`
  všechny známé nástroje (`toolNames`, sbírá je háček `tool.definition`) na `false`, takže model musí odpovědět textem. Další zpráva má nástroje zpátky.
- Pokyny modelu to říkají i předem (`AGENT_TIPS`): úkol končí textem bez nástroje. Vypnutí `CZEK_FINISH=0` nebo volba `finish: false`.
  Test `test/oc-finish.js`: 5 volání modelu, bez opravy strop 40.

## 10. Události `event`

### 10a. `message.updated`

Pořadí (`src/guard/index.mjs:955`):

1. `assistant` + `MessageAbortedError` + `ralph` aktivní a relace není v `aborted`, `zenAborted` ani `loopNudge` → `ralph.delete` (`ralph-cancel`).
2. `assistant`, `providerID === 'opencode'`, `error` a (`name !== 'MessageAbortedError'` nebo `zenAborted`): `zenFail[sid]` = `data.message || name || 'error'` (bílé znaky sraženy, max 200 znaků), a to i když už tam důvod je (přepíše důvod z watchdogu nebo retry; log `zen-fail` jen při prvním); pokud `nativeRoute` odpovídá modelu, `nativeTiers.failed(modelID)` (přepíše i delší chlazení ze `slow`).
3. `assistant`, `finish` a bez `error`: `resumeCount.delete(sid)`; pokud `opencode` a `nativeRoute` odpovídá, `nativeTiers.ok(modelID)`.
4. `assistant`: `lastAsst.set(sid, {id, finish, providerID, modelID, agent: m.mode, summary, stalled: /stream_stalled/, toolval: TOOLVAL})`.
5. `assistant` se `sid` a chybou, která matchuje `TRANSIENT` (a `name !== 'ContextOverflowError'`): jen log `rate-limit`.
   Jinak `assistant` s chybou (ne `ContextOverflowError`), `providerID` a `modelID` a `OVERFLOW.test`: `toCompact[sid] = {providerID, modelID}`, log `overflow`.
6. `assistant` se `sid` bez `summary` → `compactionBlocked.delete(sid)`. Pak `return`.

### 10b. `session.error`

- `TRANSIENT` v `properties.error` → `transientSeen[sid] = now`, log `rate-limit`.
- Jinak `TOOLVAL` → `toolvalSeen[sid] = now`.
- Obě větve jen když `properties.sessionID` a `properties.error` existují; testuje se `JSON.stringify(error)`. Žádné pokračování se zde nespouští.

Událost typu `session.idle` guard nezpracovává; nečinnost čte jen z `session.status` se `status.type === 'idle'`.

### 10c. `session.status`

#### a) `busy`

`armZenWatch(sid)`: jen pokud je `CZEK_ZEN_WATCHDOG !== '0'` a model je Zen (`nativeRoute` modelID, nebo `lastModel` providerID `opencode`).
Není-li model Zen, `clearZenWatch`. Zruší starý časovač. Pokud `zenWatch.tools` obsahuje běžící nástroj, neměří. Jinak nastaví `setTimeout(ZEN_WATCHDOG_MS)`.
Po vypršení (bez běžícího nástroje a bez `zenAborted`):
`zenAborted.add`, `nativeTiers.slow(modelID, ZEN_WATCHDOG_MS)` (chlazení 3 min jen když je limit >= 180000 ms; s menším `CZEK_ZEN_WATCHDOG_MS` se nechladí), `zenFail` = `Zen model <id> exceeded <s>s step limit`, log `zen-watchdog-abort` (text říká „pauza 3 min“ vždy),
`session.abort`. Časovač je `unref`.

Běžící nástroj (`message.part.updated`, stav `running`) časovač zruší; po `completed`/`error` se znovu nastaví.

#### b) `idle` (hlavní větev)

Pořadí (`src/guard/index.mjs:1010`):

1. `armZenWatch` / `clearZenWatch` (busy/idle).
2. `loopNudge.has(sid)`: `aborted.delete`, `partsOf.delete`, `sendLoopNudge`, `lastAsst.delete`, konec.
3. `overflowIdle = toCompact.has(sid)`.
4. `la = lastAsst.get(sid)`, `lastAsst.delete`. `zenWhy = zenFail.get(sid)`; `zenFail.delete`, `zenAborted.delete`.
5. Pokud `zenWhy && !overflowIdle`: `nativeRoute` zruší; `autoContinue(sid, {...lastModel, ...la, ...(route.fallback || ZEN_FALLBACK), zenWhy}, 'zen')`.
6. Jinak `la.finish === 'length'` a ne přetečení: `autoContinue(la)` (důvod `length`; `summary` ani `agent` se netestují).
7. Jinak `la.stalled`: `autoContinue(la, 'stalled')`.
8. Jinak `la.toolval` nebo `toolvalSeen` mladší 120 s: `toolvalSeen.delete`, `autoContinue(la || {}, 'toolval')`.
9. Jinak `la.finish === 'stop'` (a ne přetečení):
   - `rec = partsOf[sid]`; `text` = texty i uvažování (`reasoning`) poslední zprávy, jen pokud `rec.messageID === la.id` a `!rec.tool`, spojené mezerou; jinak null. Regexy níže tedy testují i uvažování.
   - `ask = askOf[sid]`; `lazy = lazyEnding(text)` pokud `ask.action && !ask.lazySent && agent !== 'plan' && !la.summary`.
   - Řetěz `else if` (první shoda rozhoduje):
     a. **rescue**: `!ralph && text && ask.action && !ask.tool && !ask.saved && agent !== 'plan' && ctx.directory && saveReply(dir, text, webTurn.text)` → nastaví `ask.saved/sent/tool = true`, `autoContinue(la+savedAs, 'rescue')`.
     b. **tooltext**: `TOOL_AS_TEXT.test(text)` → `autoContinue(la, 'tooltext')`.
     c. **ralph**: `ralph.has(sid) && !la.summary` → `ralphNext` (§11) s texty `rec` (i když ve zprávě byl nástroj).
     d. **promised**: `text && ask.action && !ask.tool && !ask.sent && agent !== 'plan' && PROMISE.test(text) && !REFUSE.test(text) && !/\?\s*$/` → `ask.sent = true`, `autoContinue(la, 'promised')`.
     e. **start**: `text && ask.action && !ask.wrote && !ask.plan && !ask.startSent && !la.summary && agent !== 'plan' && opts.asksToStart !== false && asksToStart(text)` → `ask.startSent = true`, `autoContinue(la, 'start')`.
     f. **announced**: `text && ask.tool && agent !== 'plan' && announcesNext(text)` → `autoContinue(la, 'announced')`.
     g. **lazy**: `lazy` → `ask.lazySent = true`, `autoContinue(la+lazyPhrase, 'lazy')`.
     h. **broken**: `text && broken.count(sid) > 0 && !/\?\s*$/` → `autoContinue(la, 'broken')`.
   - Pak (stále jen při `finish=stop`), pokud není `ralph` (i když ho právě ukončil `ralphNext`), `!la.summary`, `agent !== 'plan'`, délka pole `continued[sid]` je stejná jako na začátku idle (`contBefore`) a text `rec` (spojený, oříznutý) nekončí `?`. Délka se porovnává bez filtru stáří: `autoContinue` pole nejdřív zkrátí na záznamy z posledních 10 min a pak přidá nový, takže po vypadnutí starých záznamů může být délka stejná, i když pokračování právě odešlo.
     `see = desk && tools.browser ? desk.turn.due(sid, dir) : ''`. Napřed `reviewDue(ask)` (review.mjs): zadání se měnilo soubory, není plán, kontrola ještě neproběhla a práce měla aspoň 2 zápisy nebo 8 volání, anebo zadání odkazuje na dokument a vznikl kód (`specNamed`) (ne když zadání chtělo jen opravit testy, ty po poslední úpravě prošly a není dokument, okno ani domluva projektu ke kontrole: `onlyTests`, log `review-skip`; při prošlých testech bod 3 kontroly říká, že se znovu pouštět nemají; při `ask.unproven` i menší: kód se změnil, testy po poslední změně neběžely a odpověď tvrdí, že procházejí, nebo to chtělo zadání; `claimsTests`, `wantsTests`; při `ask.gaveUp`, tedy po pokynu přestat a přiznaném selhání, se neposílá nic), nebo poslední běh testů neprošel, nebo chybí, co domluvy projektu chtějí ke každé změně (§10c, část e); po kontrole ještě jednou, když po ní něco změnil a testy dál neprocházejí (`ask.test` z `testRun` `src/guard/testrun.mjs:16` «export function testRun(command, output, exit) {»; zpráva pak začíná tím, že práce hotová není, a kolik testů padá) → `finishReview` pošle agentovi jednou zpátky jeho zadání doslova, soubor, na který odkazuje, a pokyn projít každý požadavek, dodělat chybějící a spustit výsledek; `see` se přidá do téže zprávy. Neposílá se podagentovi. Když se kontrola neposlala: je-li `see`, `autoContinue(la+deskText, 'desktop')`; jinak `finishWeb(sid, la)` (kontrola hotové stránky, §10c, část d). Log `review` a po dokončení `review-result` (kolik úprav kontrola přinesla).
7. Kompresní větev: `compactionBlocked` mladší 10 min, ne přetečení, žádné nové pokračování → `autoContinue(la, 'compaction')`.
8. `partsOf.delete(sid)`.
9. Pokud `toCompact` má záznam: smaže ho; pokud `compacted` v posledních 10 min má < 2 záznamy, za 300 ms
   `session.summarize({path, body: {...body, auto: true}})`. Jinak log `compact-skip`.

Kompresní větev běží po hlavní větvi bez ohledu na `finish` a vyžaduje `!overflowIdle` a nezměněnou délku `continued` (`src/guard/index.mjs:1379` «if (cb && Date.now() - cb < 600000 && !overflowIdle»).

#### c) `retry` (chyba opakování OpenCode)

Pořadí (`src/guard/index.mjs:1086`):

1. Ne `retry` → `aborted.delete` při `idle`; konec.
2. `lastAsst[sid].providerID === 'opencode'` a `zenAborted` nemá sid (bez ohledu na číslo pokusu): `zenAborted.add`, `nativeTiers.failed(route.modelID)`, při `free_tier_limit` nebo textu „Free usage …“ i `nativeTiers.limit(st.next)` (limit je společný všem volným modelům OpenCode: do času `next`, nejméně 5 min a nejvýš 24 h, router žádný nevybere; čas je v `zen-limit.json` vedle pluginu, takže ho znají i ostatní složky, Využití a appka po restartu),
   log `zen-retry-abort`, `zenFail` z `st.message` (max 200 znaků), pokud tam ještě není, `session.abort`. Konec.
3. `st.message` matchuje `paidEmpty` (§3a) a sid není v `aborted`:
   `aborted.add`, `session.abort`, log `retry-abort` s `paidBalance:true`. Konec, bez resume.
4. `maxRetries > 0 && st.attempt >= 3 && !aborted`: `aborted.add`, `session.abort`, `scheduleRetryResume(sid, st.message)`.

#### d) Kontrola webu (`finishWeb`, webcheck.mjs)

Spustí se jen z idle větve 6 a jen když `opts.webCheck !== false`, `webTurn` existuje, `!running`, `rounds < MAX_ROUNDS`,
existuje `ctx.directory` a relace není podagent (`session.get().parentID`). Po dobu běhu `running = true`. Volá `webCheck(session.directory || ctx.directory, w.at, {userText: w.text, before})`; když nevrátí nic nebo mezitím vznikl nový `webTurn`, konec. Log `webcheck`. `bad` = stránky s problémy, `sig = JSON.stringify(bad)`.
- Bez problémů: pro každou stránku `inlineBase(cesta, w.text)` (game.mjs; úspěch se loguje `game-inline`), konec.
- `sig === w.last`: totéž vložení a log `webcheck-stop`, konec.
- Jinak `w.last = sig`, `w.rounds++`, `text = webText(pages, w.rounds)`, zápis do `guardSent`, `sendPrompt` (bez zpoždění); model jen když je `la.providerID` i `la.modelID`, `agent` když je.

Chyba se zapíše jako `webcheck-error`. Text (`src/guard/webcheck.mjs:421` «export const webText = (pages, round, request = '') =>»), `WEB_PREFIX` = `czek-ai opened your page in a real browser`: «czek-ai opened your page in a real browser and clicked through it. These things do not work:\n<soubor>\n- <problém>\n…\n\nFix the causes in the files. The page is checked again when you finish.» a původní zadání, na které má závěrečná zpráva odpovědět Při `round >= 3` se přidá « This was the last check: if something still cannot be fixed, tell the user plainly which of these points does not work.».

#### d1) Práce podagenta

Zápisy, příkazy, testy a původní obsah souborů z podagenta (nástroj `task`) se počítají i chatu, který ho pustil (`parentOf`, `rootOf`; z událostí `session.created` a `session.updated`). Dřív hlavní chat vypadal, že nic nezměnil, a závěrečná kontrola nepřišla (1. 1. 2027, dlouhá zkouška: 7 z 9).

#### d2) Co je vidět z rozdílu (difffacts.mjs)

Závěrečná kontrola dostane jmenovitě dvě věci, které jdou zjistit bez modelu. Původní obsah souborů drží `webTurn.before` (první zápis v zadání), rozdíl počítá `turnChanges` a `lineDiff`.

- **Přejmenovaný text** (`lostTexts`): řetězec z kódu, který zmizel a místo něj je skoro stejný (`Cena` → `Cena (Kč)`), pokud ho zadání nejmenuje. Testy, styly a JSON ne.
- **Přepsaný řádek** (`rewritten`): domluvy chtějí ke každé změně řádek do souboru, soubor se změnil, ale řádek nepřibyl.

- **Opravená kontrola, kterou sousední funkce nevolá** (`uncalled`): model opravil `obsazeno({ kurt, zacatek, delka })`, volá ji jen `pridej`, a `uprav` přepisuje tytéž údaje bez ní. Jen JavaScript a TypeScript, funkce, která nic nezapisuje a má aspoň dvě jména parametrů, která něco říkají (`req`, `data`, `options` ne). Nemotron Ultra to přehlédl v 6 z 12 běhů; v tom jediném, kde už kontrola byla, ji dostal a opravil to (7 → 9 z 9). V 50 změnách tohoto repozitáře se neozve ani jednou.

- **Přepsané očekávání staršího testu** (`retested`): test, který tu byl už před zadáním, má po úpravě jinou očekávanou hodnotu. Řekne se to hned u úpravy (jednou za soubor a zadání) a znovu v kontrole: je-li nová hodnota v zadání, mlčí; jinak je špatně kód, ne test. 2. 1. 2027 agent takhle schoval sloupec navíc v domluveném výpisu.
- **Opravená pojistka, kterou jiná cesta obchází** (`bypassed`, `src/guard/bypass.mjs`): funkce dostala jinou podmínku a pak zapisuje přes pomocnou funkci nebo do tabulky, kam zapisuje i někdo jiný, třeba v jiném souboru. Kontrola jmenuje obě cesty. JavaScript, TypeScript a Python. Mlčí, když model v tomtéž zadání upravil i druhou cestu, když je pojistka přímo v zápisu, když se změnil jen text chyby a když se pomocná funkce volá bez údajů (`uloz()`).

- **„Výstup musí zůstat stejný“** (`sameWanted` v review.mjs, `oldCopy` v `src/guard/oldcopy.mjs`): kontrola chce starou a novou verzi pustit nad stejnými daty a porovnat. Stará verze je připravená v `.czek/pred/` (bez testů a tajných souborů, do 3 000 souborů a 30 MB) a po kontrole se smaže.
- **Domluva „každá změna má test“** bez cesty v uvozovkách (`testsChanged`): když se změnil program a žádný test, kontrola to řekne. Domluvy se berou i z AGENTS.md a CLAUDE.md.

Změřeno v dlouhé zkoušce s Nemotronem Ultra: obecnou větu „vrať přejmenované sloupce“ třikrát ze tří přešel, jmenovité upozornění splnil. Log `review-facts`, `CZEK_DIFF_FACTS=0` vypne.

Druhé čtení týmž modelem bez historie se zkusilo a zahodilo: `docs/research/2027-01-01-druhy-pohled/README.md`.

#### e) Domluvené názvy a domluvy projektu (contract.mjs, review.mjs)

Přidáno 31. 12. 2026 podle zkoušky šesti zadání po sobě (`test/bench-real/kurty.mjs`). Bez modelu, jen porovnáním textu:

- **Dokument ze zadání.** `specFiles` vezme soubory jmenované v zadání; když tam žádný není, `namedDocs` hledá `.md`/`.txt` v kořeni, `docs/` a `doc/`, jehož jméno zadání zmiňuje i skloňované („z plánu“ → `docs/PLAN.md`, „issue 42“ → `ISSUE-42.md`). README, CHANGELOG a AGENTS se neberou. Text dokumentů jde do kontroly rovnou celý (`specTexts`, dohromady nejvýš 9 000 znaků, jen `.md`, `.txt`, `.json`, `.yaml`, `.csv`), aby je model nemusel číst znovu; delší nebo netextové si přečte sám.
- **Domluvené názvy.** `contractGaps` z částí dokumentu, jejichž nadpis zadání zmiňuje, vybere klíče JSON, cesty API a jejich parametry a hledá je v kódu (bez testů, komentářů a dokumentace; nejvýš 600 souborů a 3 MB, jinak nic nehlásí). Chybějící jdou do kontroly proti zadání (`gaps`); když chybí i potom, `finishContract` je pošle jednou za zadání samostatně (`CONTRACT_PREFIX`). Log `contract`.
- **Domluvy projektu.** `projectRules` najde v CONTRIBUTING nebo README oddíl s domluvami, pravidly nebo konvencemi (nejvýš 1 600 znaků, „pravidla hry“ ne) a kontrola ho modelu připomene. `untouched` z řádků „ke každé / vždy / every“ vybere soubory a složky v obrácených apostrofech, které se od zprávy uživatele nezměnily; když agent měnil kód a něco takového chybí, kontrola přijde i po malé úpravě (`ruleDue`).
- **Rozbité testy.** `okTests` si pamatuje, kolik testů v chatu už prošlo. Když stejný příkaz po změně neprojde, kontrola řekne, že je rozbila změna, ne prostředí.
- **Úkol bez rozkazu.** Když model kvůli zprávě změní kód („od 1. února stojí víkend 320“), bere se jako úkol (`ask.action = true`). „Z plánu“ a „podle docs/PLAN.md“ není přání jen plánovat (`WANTS_PLAN`).
- **Závěrečná odpověď.** Výzva z kontroly webu a z porovnání názvů nese původní zadání a chce, aby poslední zpráva odpovídala na něj, ne na výzvu. Jazyk se jmenuje přímo („Write it in Czech“, `langOf` v `lang.mjs`), obecné „in the user's language“ slabší modely přehlížely; bez nadpisů a odškrtávacích seznamů (`finalForm`).
- **Jen plán místo práce.** U úkolu agent něco přečetl, nic nezapsal a skončil větami „Přidám… Ověřím…“ (`plansOnly` v `guard-core.mjs`) → jednou za zadání výzva `announced`.

Změřeno 31. 12. 2026, šest zadání, 38 skrytých kontrol (stará = 0.15.152 → nová). Tier Max: 35, 32 → 37, 25 z 38; stejný model kolísá víc, než kolik je rozdíl, takže **vyšší počet splněných kontrol prokázaný není**. Prokázané je to, co hlídač řeší přímo: řádek v CHANGELOG podle domluv projektu mělo 6 z 27 zadání staré verze a 16 ze 17 nové (jen doběhlé běhy). Zbytečná výzva z kontroly webu přišla ve 3 z 5 běhů staré verze, v nové v žádném ze 3. Vlastních testů bylo na konci u Flash-Lite 7 → 13, u Max 7 a 19 → 25 a 23.

Testy: `guard-contract`, `guard-review`, `guard-webcheck-server`, `oc-review`.

### 10d. Výsledek `scheduleRetryResume` (čekání po přetížení)

`src/guard/index.mjs:307` «const scheduleRetryResume = (id, why) =>»: model z `lastAsst`, má-li `providerID`, jinak z `lastModel` (bez modelu log `retry-resume-skip`); předchozí časovač relace se zruší; `agent` ze stejného zdroje; `modelID` s koncovkou `unlimited` se přepíše na `max`.
Pokud `resumeCount >= resumeWaits.length` (default 4), log `retry-resume-giveup`, konec. Jinak timer `resumeWaits[n] * 1000` ms
(default 5, 30, 90, 240 s, časovač `unref`) → `resumeCount = n + 1`, hned odeslání `RESUME_TEXT(why)` (max 160 znaků důvodu), `guardSent`. Hodnota z `CZEK_RETRY_RESUME_SEC` se dělí čárkami, převádí `Number` a nechávají se čísla >= 0; `opts.retryResumeSec` (pole) má přednost.
Timer se zruší zprávou uživatele (`chat.message`) a `resumeCount` se vynuluje při první úspěšné odpovědi (`finish` bez chyby).

### 10e. `message.part.updated`

- `text`/`reasoning`/`tool` části: `partsOf[sid]` (nový objekt při změně `messageID`). `tool` → `rec.tool = true`
  a `askOf.tool = true`; při `completed` a `WRITES` → `askOf.wrote = true`. `text` → `texts.set(id, text.slice(-300000))`,
  `reasoning` → `slice(-4000)`.
- `tool` s `callID`, jen existuje-li `zenWatch[sid]`: `running` přidá do `tools` a zruší časovač; `completed`/`error` odebere a zavolá `armZenWatch` (viz 10c a).
- `tool` se `state.status === 'error'` (jednou na `callID`): `args = state.input ?? pending.args`, `pending` se smaže, `guardOf(...).fail(tool, args, error)`, log `tool-fail`.

## 11. Smyčka /ralph (`ralph.mjs` a `ralphNext`)

- Spuštění: zpráva uživatele obsahuje `<czek-ralph>` (`src/guard/ralph.mjs:4` «export const START_TAG = '<czek-ralph>';»).
  Úkol = text před tagem. `--max N` nebo `--max-iterations N` nebo `=N`, `\d{1,4}`, ořez na 1–100; výchozí 10
  (`src/guard/ralph.mjs:6` «const DEFAULT_MAX = 10;»). Bez úkolu nic.
  Regex: `/(?:^|\s)--max(?:-iterations)?(?:\s+|=)(\d{1,4})(?=\s|$)/`.
- Konec (`ralphNext`, `src/guard/index.mjs:289`), v tomto pořadí:
  1. Text obsahuje `<promise>DONE</promise>` (regex `/<promise>\s*DONE\s*<\/promise>/i`) → `ralph-done`.
  2. Text končí `?` → `ralph-ask` (model se ptá).
  3. `round >= max` → `ralph-max`.
  4. Chybí model → `ralph-skip`.
  5. Jinak `round += 1`, text `roundText(loop)` (§13), `guardSent`, log `ralph-round`, odeslání po 300 ms.
- Konec z uživatele: `STOP_TAG` (`<czek-ralph-stop>`), jakákoli jiná vlastní zpráva, `MessageAbortedError`.

## 11a. Otevřené zadání: práce v kolech (`src/guard/ongoing.mjs`)

Zadání jako „vylepšuj dál“ nebo „keep improving“ nemá konec, který by model poznal. Udělal jednu dávku, vypsal další nápady a skončil větou „stačí napsat vylepšuj dál“ (Antigravity 2. 1. 2027: 341 s a 335 s práce, mezi tím ticho). Proto:

- **Kdo:** všechny modely i Claude Code, Codex a Antigravity. Je to jediná výzva, kterou programům s předplatným posíláme. Vrstva obaluje hotové háčky hlídače (`Ongoing.wrap`).
- **Kdy:** `openEnded(text)` pozná nedokonavé „vylepšuj, zlepšuj, pracuj dál“; ne otázku, „jen…“, „jednou“, „pak skonči“ ani režim plánu. „Pokračuj“ drží původní zadání.
- **Další kolo:** 1,5 s po `idle`, když mezitím nezačala jiná výzva hlídače. Stejný model, agent i síla přemýšlení. Text začíná `czek-ai: keep going, round N` a říká, kolik minut zbývá, v chatu je z něj řádek „czek-ai: pokračuj dalším kolem“.
- **Konec:** kolo bez jediného nástroje, model napsal, že už nic nemá, otázka na peníze, hesla, mazání nebo zveřejnění, chyba modelu (i vyčerpaný limit), Stop, nová zpráva uživatele, tři kola za sebou s méně než 5 nástroji, nebo 3 hodiny od zadání. Počet kol nic neomezuje (do 0.15.167 jich bylo nejvýš 8, naživo to vyšlo na 30 minut). V logu `ongoing` a `ongoing-end` s důvodem.
- **Vypnout:** Nastavení → Dovednosti a oprávnění → Pracovat, dokud je co dělat (soubor `ongoing-off` vedle hlídače, platí hned), nebo `CZEK_ONGOING=0`.

## 12. Odkazy na pomocné moduly a jejich chování (výběr z přečtených zdrojáků)

### 12a. `guard-core.mjs`

- `checkHead` (`src/guard/guard-core.mjs:99` «function checkHead(command) {»): příkaz musí končit `| head -N` (`HEAD`
  `src/guard/guard-core.mjs:98` «const HEAD = »), před rourou jednoduchá kontrola (`CHECK_START`
  `src/guard/guard-core.mjs:96` «const CHECK_START = /^(?:cargo»: cargo check|build|clippy|test, tsc, npx tsc,
  npm run build|check|lint|test, pnpm build|check, go build|vet, dotnet build, gradlew, `./gradlew`, make). Nepřijme `--help`, `-h`,
  `--version`, `-V`. Příkaz má nejvýš 8192 znaků a žádný nový řádek. Před kontrolou může být `cd <cesta> &&`, za ní `2>&1`.
- `widen` (`src/guard/guard-core.mjs:146` «widen(tool, args) {»): jen `bash`, `checkHead` sedí a `limit < 150`. Číslo za `head` se nahradí `200`; u `cargo check|build|clippy` bez `--`, `--message-format` a `--config` se hned za podpříkaz vloží ` --message-format=short`. Doklad `{key: shellCommandKey, lines: původní limit}` se ukládá do `WeakMap` pod objektem `args`.
- `SIMPLE_WORDS` (`src/guard/guard-core.mjs:97`): jen jednoduchá slova, bez uvozovek a escapů.

### 12b. `rescue.mjs` (záchrana stránky z chatu)

- `NOT_FILE` (`src/guard/rescue.mjs:6`): uživatel napsal „do chatu“, „neukládej“, „in the chat“ apod. → nic neukládat.
- `htmlInReply` (`src/guard/rescue.mjs:39` «export function htmlInReply(text) {»): nejdelší `<!doctype html … </html>`
  delší než 400 znaků; pokud je text JSON-escapovaný (`\n`), dekóduje se.
- `callsInReply` (`src/guard/rescue.mjs:14`): volání `[tool_call: write … content=…]` psané textem; cesty uvnitř projektu,
  max 5 úrovní, bez `node_modules`, jen přípony `html|htm|css|js|mjs|json|svg|txt|md`.
- `callsInReply` vrátí prázdný seznam, jakmile jediná cesta nevyhoví. Obsah, v němž jsou všechny apostrofy escapované (`\'`), se odescapuje (totéž v `htmlInReply`). Volání se uloží (`saveReply`), jen když aspoň jeden z nich obsahuje `<!doctype html`; `saveReply` ale vždy nejdřív vyžaduje nalezený HTML dokument.
- `saveCalls` (`src/guard/rescue.mjs:25`): uloží všechny soubory, nebo žádný; existující soubor → null; odkaz ven z projektu → null; zápis `flag: 'wx'`; při chybě smaže uložené.
- `saveReply` (`src/guard/rescue.mjs:49`): jméno = první `*.html` zmíněné v zadání nebo odpovědi, jinak `index.html`;
  při kolizi `name-2.html` … do 49. Zápis `flag: 'wx'` (nikdy nepřepíše).
- Text `rescueText(name)` = §13.

### 12c. `zen-tiers.mjs` (závod free modelů Zen)

- Tiery `auto|max|high|mid|low` s kandidáty (`src/guard/zen-tiers.mjs:9` «export const candidates = {»). Min. kontext:
  `contextFloor` (`src/guard/zen-tiers.mjs:13` «const contextFloor = { auto: 128000»): 128000, mid 512000.
- Model musí být `opencode`, `cost.input === 0`, `cost.output === 0`, `capabilities.toolcall === true`
  (`src/guard/zen-tiers.mjs:15` «const freeWithTools = (model) =>»).
- `select` vrací null také bez zapnutých tierů, mimo poskytovatele `zdarma`/`opencode-omniroute`, pro tier mimo `opts.zenTiers` (po aliasu a odříznutí `zdarma-`) a když je ve zprávě část `type: 'file'`.
- Lokální router: `CZEK_ROUTE_URL` ve tvaru `http://127.0.0.1:<port>/czek/free-route/`; probe `fetch(route + tier)` s
  časovým limitem 350 ms (`src/guard/zen-tiers.mjs:31`); odpověď 204 → vrátí null (ponechat model).
- Katalog: `client.config.providers` s limitem 1500 ms; cache 60 s při úspěchu, 10 s při chybě (`src/guard/zen-tiers.mjs:56` «expires = Date.now() + (catalog ? 60000 : 10000);»).
- Výběr: první kandidát v pořadí `all(candidates[tier], extra)` (extra = všechny `*-free` v katalogu, seřazené), který není
  v chlazení (`cooling`) a splní `freeWithTools` a kontext.
- Chlazení: `failed` = 2 min (`src/guard/zen-tiers.mjs:48`); `slow(model, ms)` jen pro `ms >= 180000`, chlazení 3 min
  (`src/guard/zen-tiers.mjs:51`); `ok` smaže chlazení.

### 12d. Ostatní moduly

`index.mjs` dále volá moduly popsané v sousedních kapitolách (`07-guard-vstup.md`, `08-guard-nastroje.md`, `09-guard-weby-a-hry.md`, `10-prohlizec-a-okna.md`): autocheck, acceptance, user-signals, lazy, webcheck, task-kind, toolgate, trim, readmany, same-output, blind-write, edit-fix, launch, desktop, wholedisk, widekill, shape, presets, teacher, keep-request, search, look, design, browser, photos, sitebase, game, clonesite, brainstorm, codemode, claude55, origin, skilllist, baseprompt, tooldesc, args, big-dir, edit-hint, footyear, render-check, fontpairs. Jejich vnitřní pravidla tato kapitola neopisuje; texty, které do řízení relace vstupují, jsou v §13.

## 13. Texty posílané modelu (doslova, z kódu)

Krátké texty (do 700 znaků) jsou uvedené celé. Obsah v závorce je šablona.

- `CONTINUE_TEXT` (výstup limitu, `src/guard/index.mjs:184`): «Your previous reply was cut off at the output token limit. Continue exactly where you stopped. Keep reasoning brief; write large files in several smaller write/edit calls.»
- `TOOLTEXT_TEXT` (`src/guard/index.mjs:190`): «Your previous reply wrote a tool call as plain text (for example <tool_call>...), so nothing was executed and the task is not finished. Make the same call again through the real function-calling interface. Never write tool calls inside your text or reasoning.»
- `STALLED_TEXT` (`src/guard/index.mjs:262`): «The model stopped responding in the middle of your previous step, so that step was cancelled. Continue the task from where it stopped (repeat the last tool call if it did not run).»
- `COMPACTION_TEXT` (`src/guard/index.mjs:265`): «The conversation was compacted after a temporary provider rate limit (this was not a context overflow and no media was removed). The summary above is the full context. Continue the task exactly where it stopped; do not repeat steps that already finished.»
- `TOOLVAL_TEXT` (`src/guard/index.mjs:268`): «Your previous tool call was rejected by validation before it ran (the parameters did not match the tool schema, or the tool is not available). Nothing was executed and the task is not done. Make the call again correctly: use only tools that are actually available and pass every required parameter with the right type and name. If you truly cannot proceed, say what is missing instead of stopping.»
- `PROMISED_TEXT` (`src/guard/index.mjs:276`): «You answered as if the task was done (or showed code in the chat), but you did not call any tool, so nothing was created or changed in the project. Do the task now with your tools: write/edit the files and run what is needed. If you truly need something from the user first, ask one concrete question.»
- `ANNOUNCED_TEXT` (`src/guard/index.mjs:277`): «You announced the next step but ended your reply without calling a tool, so the task stopped unfinished. Do that step now with your tools and keep going until everything the user asked for exists and is checked.»
- `RESUME_TEXT(why)` (`src/guard/index.mjs:239`): «The previous attempt failed because the model provider was overloaded or out of quota (<why, max 160 znaků>). The provider has had time to recover. Continue the task from where it stopped (repeat the last tool call if it did not run).»
- `ZEN_TEXT(why, target)` (`src/guard/index.mjs:235`): «The previous model (a free OpenCode Zen model) stopped: <why bez koncové tečky a mezer>. czek-ai continued this chat through <target>. Continue the task exactly where it stopped; do not repeat steps that already finished.»
- `BROKEN_TEXT(n)` (`src/guard/index.mjs:269`): «The previous attempt failed verification: confirmed compiler checks reported <n> error(s) for which no later matching clean check has verified a fix. Recheck if permitted, then address any remaining errors using the full compiler messages (read their note/help lines). If you truly cannot go on without the user, ask one concrete question instead of stopping.» (`error` s `s` pro n > 1.)
- `LOOP_TEXT(tool, what)` (`src/guard/index.mjs:366`): «czek-ai stopped a loop: you kept calling <tool> (<what>) after it was blocked, so nothing new happened. Do not call it again. Use the results you already have in this conversation and take a different next step. If the task is done, say so in a few sentences. If something blocks you, tell the user exactly what.»
- `rescueText(name)` (`src/guard/rescue.mjs:64`): «czek-ai saved the page you posted in the chat as <name> in the project folder (an existing file was not touched). Code in the chat is not a result: use the write and edit tools from now on. Read <name> once, fix anything unfinished in it, then tell the user in their language in 1-2 sentences what it is and which file to open.»
- `roundText(loop)` (`src/guard/ralph.mjs:25`): «czek-ai loop, round <round>/<max>. Task:\n<task>\n\nCheck what is really done (read the files, run it or its tests), then do what is still missing or broken. When EVERY part is finished and verified, end your reply with <promise>DONE</promise>. Never write it before that is true. If you cannot go on without the user, ask one concrete question.»
- Kanvas (`src/guard/index.mjs:715`, systémový text, jen když `canvasDue`): «For this website or canvas request, use design draft with desktop and mobile boards (or design with action html to convert complete HTML+CSS into editable Desktop 1440 and Phone 390 layers) before implementation. Use the actual headings, visual hierarchy and primary action. If continuing an existing design, make the changes with design batch. Use the saved previews and implement the chosen composition in the requested stack.»
- Výjimka plátna (`src/guard/index.mjs:766`, jednou): «czek-ai: Before coding, use design draft with desktop and mobile boards and the actual copy (or design with action html for complete HTML+CSS converted into editable Desktop 1440 and Phone 390 layers), or draw in an existing FigCraft file with design batch. Preview both frames. For a from-scratch site, write your own CSS and skip site_start. If FigCraft is down, continue with original CSS.»
- Výjimka pro místní model (`CLOUD_BLOCK` v `src/guard/local.mjs`): `This chat runs on a model on this computer and nothing from it may leave the machine; this tool would send it to another AI model. Go on with the other tools.`
- Výjimka chat.headers (`src/guard/index.mjs:495`): «Select this connection directly in the chat model picker.»; (`src/guard/index.mjs:498`): «This Local AI turn can only use the selected Strata model.»
- Blok stejného volání (`src/guard/guard-core.mjs:198`): `Blocked by czek-guard: this exact <tool> call already ran <N> times with the same result. Repeating it cannot help. Do something different: read the full error, change the approach, or tell the user what is blocking you.` (`<prefix>` níže i zde je `Blocked by czek-guard`, konstanta `OURS`, `src/guard/guard-core.mjs:69` «const OURS = 'Blocked by czek-guard';»).
- Blok po nepovedených editech (`src/guard/guard-core.mjs:208`): `<prefix>: <N> edits of <path> have failed in a row, so your idea of the file's content is out of date (a formatter may have changed it, or an earlier edit already applied). Read <path> again with the read tool first. Then either make one edit with oldString copied exactly from the fresh content, or rewrite the whole file with the write tool.`
- Blok todowrite (`src/guard/guard-core.mjs:212`): `<prefix>: todowrite was called <N> times in a row without any other work in between. The todo list is saved. Do the next task now (read, edit, run), and update the list only after an item is actually finished.`
- Výstup todowrite (`src/guard/guard-core.mjs:244`): `Todo list saved (<n> items: <c> completed, <i> in progress, <p> pending).<Work on: "…" (max 160 znaků)> Do the work now; call todowrite again only when an item's status changes.`
- Poznámky za nástroj: plné texty v tabulce v §8b.
- Vrácení přepsaného souboru: `The previous version was saved as <backup>. Tell the user that the old file was replaced and where the copy is.` (`src/guard/index.mjs:947`).
- Autokontrola bez souvislosti: `czek-guard: the inline check belongs to a previous or unverified request, not verification of the current task.` (`src/guard/index.mjs:894`).
- `START_TEXT` (`src/guard/user-signals.mjs:44` «export const START_TEXT = »): «You ended with a question about starting, but the user has already asked for this work, so you have their go-ahead. Do it now with your tools: pick the sensible option yourself (never one the user has already rejected), say in one line which one you picked, and keep going until the result exists and is checked. Stop to ask only when the answer changes something the user alone can decide, such as money, an account, publishing, or deleting their data.»
- `LAZY_TEXT(fráze)` (`src/guard/lazy.mjs:92` «export const LAZY_TEXT = (phrase) =>», fráze na 80 znaků): `You left part of the task undone ("${phrase.slice(0, 80)}"). Finish all of it now with your tools: write every file and part the user asked for, then check it. Do not describe what could be done, do it.`
- `OMIT_TEXT(tool, řádek)` (`src/guard/lazy.mjs:70` «export const OMIT_TEXT = (tool, line) =>», řádek na 120 znaků): `czek-ai blocked this ${tool}: it writes a placeholder instead of code ("${line.slice(0, 120)}"), which would delete or skip real code. Send the real code: write out every line, or use edit with only the lines you change (no "rest of the code" comments).`
- `STREAK_NOTE(n)` (`src/guard/readmany.mjs:130` «export const STREAK_NOTE = (n, readList»): `czek-guard: ${n} messages in a row with a single read or search. If you already know other files, line ranges or names you need, get them all now with one read_many call ({"files":["a.js","b.js:100-180"],"searches":["name"]}).`
- `RUN_STREAK_NOTE(n, tests)`: třetí, šestá… zpráva po sobě s jediným příkazem, který prošel → zbylé zkoušky jedním příkazem s nápisy; v projektu s testy a po úpravě kódu rovnou jako testy. V 64 měřených bězích šlo takhle 187 z 1 377 kroků.
- `EDIT_STREAK_NOTE(n)` (`src/guard/readmany.mjs:136` «export const EDIT_STREAK_NOTE = (n, many = false) =>»): `czek-guard: ${n} messages in a row with a single edit. If you already know the next changes, send them all in one message as separate edit/write calls (or, when the race proxy offers it, `now in one edit_many call ({"edits":[…]})`), also several for one file. Each message costs a whole round trip.`
- `WHOLE_DISK_NOTE` (`src/guard/wholedisk.mjs:7` «export const WHOLE_DISK_NOTE = »): «czek-ai: this searches the whole disk or home folder; on Windows that never finishes within the 2-minute limit. Search the project folder with the glob or grep tool, add -maxdepth 3, or ask the user where the file is.»
- `wideKillNote(jméno)` (`src/guard/widekill.mjs:36` «export const wideKillNote = (name) =>»): «czek-guard: not run. It would end every <jméno> on the computer, including the programs the user has open<a případně „ and czek-ai itself“ pro jména začínající node|electron|opencode|czek-ai|bun>. End only what you started: a window opened with the browser tool by browser action="close", a program by its PID (taskkill //PID <pid> //T //F), a server by its port (netstat -ano | grep ":3000 " shows the PID). Apps you started with bash in this chat are ended by themselves before a build.»
- Text desktopové výzvy (`src/guard/desktop.mjs:123` «return `${DESK_PREFIX}»): «czek-ai: you changed the window of a desktop app (<soubor relativně ke kořeni appky>), but nobody has looked at it running since the last change. Open it with browser open app="<appArg>" and do there exactly what the user asked for, with real input: click it, drag it, type into it. Fix what does not work, check it again and then tell the user what you saw. If the app cannot run here, say that you could not check it.» Pokud je v projektu zapnutý ladicí port, přidá se « Also remove remote-debugging-port from <soubor>: it lets any program on the computer control the app.». Výzva vzniká, když po úpravě okna nebylo okno prohlédnuto, jednou na zprávu uživatele (`src/guard/desktop.mjs:113` «due(sid, dir) {»).
- Texty `complaintNote`, `hintNote`, `dragNote`, `portNote`, `startNote` a `desk.builds.after` patří do kapitol `07-guard-vstup.md` a `10-prohlizec-a-okna.md`.

## 14. Pořadí podmínek pro `autoContinue` (důvody, limity, texty)

| Důvod (`why`) | Spouští se | Limit | Text | Log kind |
|---|---|---|---|---|
| `length` (výchozí) | idle, `finish=length`, bez přetečení | 2× / 10 min | CONTINUE_TEXT | `continue` |
| `zen` | idle, `zenFail` (watchdog, retry, chyba Zen) | 2× / 10 min | ZEN_TEXT | `continue` |
| `stalled` | idle, `lastAsst.stalled` (`/stream_stalled/`) | 2× / 10 min | STALLED_TEXT | `continue` |
| `toolval` | idle, `lastAsst.toolval` nebo `toolvalSeen` < 120 s | 2× / 10 min, pak dedupe 2 s a 2× / 1 h | TOOLVAL_TEXT | `continue` |
| `rescue` | `finish=stop`, text uložen do souboru | 2× / 10 min | rescueText | `rescue`, pak `continue` |
| `tooltext` | `finish=stop`, text obsahuje `TOOL_AS_TEXT` | 2× / 10 min | TOOLTEXT_TEXT | `continue` |
| `promised` | `finish=stop`, `ask.action`, nic nenástrojovaného, PROMISE a ne REFUSE, ne `?` | 2× / 10 min, jednou na zadání (`ask.sent`) | PROMISED_TEXT | `continue` |
| `start` | `finish=stop`, `asksToStart(text)`, bez zápisu, ne plán | 2× / 10 min, jednou na zadání | START_TEXT | `continue` |
| `announced` | `finish=stop`, `ask.tool`, `announcesNext(text)` | 2× / 10 min | ANNOUNCED_TEXT | `continue` |
| `lazy` | `finish=stop`, `lazyEnding(text)` | 2× / 10 min, jednou na zadání | LAZY_TEXT(fráze) | `continue` |
| `broken` | `finish=stop`, `broken.count > 0`, ne `?` | 2× / 10 min a 3× / 1 h | BROKEN_TEXT(n) | `continue`/`continue-skip` |
| `desktop` | `finish=stop`, `desk.turn.due` | 2× / 10 min | `la.deskText` | `continue` |
| `compaction` | `compactionBlocked` < 10 min, bez přetečení | 2× / 10 min | COMPACTION_TEXT | `continue` |

Společné: `autoContinue` vrátí bez akce, pokud `la.providerID` nebo `la.modelID` chybí. Model pro odeslání je `la`
(u zen fallback). Přidá se `agent`, pokud je v `la`. Text se přidá do `guardSent`. Odeslání přes `sendPrompt`
(4 pokusy, při ECONNRESET/socket closed/ECONNREFUSED/EPIPE čekání 250, 500, 750 ms) po 300 ms.

Každé přeskočení kvůli limitu se loguje jako `continue-skip`; obecný limit 2× / 10 min se testuje první a platí pro všechny důvody dohromady (`continued` je jedno pole na relaci). Soubor uložený záchranou stránky zůstává i při přeskočeném pokračování.

Pořadí rozhodnutí v `idle`: zen → length → stalled → toolval → (stop: rescue → tooltext → ralph → promised → start → announced → lazy → broken → desktop/web) → compaction.

## 15. Vypínače a proměnné prostředí

### 15a. Proměnné `CZEK_*` a `ZDARMA_*` čtené v tomto souboru a v guard-core/rescue/zen-tiers

Zdrojáky `index.mjs`, `guard-core.mjs`, `rescue.mjs`, `ralph.mjs`, `zen-tiers.mjs` nečtou žádnou proměnnou `ZDARMA_*`.
Níže vše, co čtou; proměnné modulů, které plugin volá, jsou v §15c.

| Proměnná | Kotva | Účinek |
|---|---|---|
| `CZEK_GUARD_LOG` | `src/guard/index.mjs:105` «const f = process.env.CZEK_GUARD_LOG;» | cesta k logu guardu; bez ní se nic nezapisuje |
| `CZEK_ZEN_WATCHDOG` | `src/guard/index.mjs:273` «process.env.CZEK_ZEN_WATCHDOG === '0') return;» | `0` vypne watchdog Zen |
| `CZEK_ZEN_WATCHDOG_MS` | `src/guard/index.mjs:265` «process.env.CZEK_ZEN_WATCHDOG_MS» | limit kroku Zen v ms (default 180000) |
| `CZEK_ORIGINS_FILE` | `src/guard/index.mjs:881` «process.env.CZEK_ORIGINS_FILE» | soubor pro poznámku o původu chatu |
| `CZEK_RETRY_RESUME_SEC` | `src/guard/index.mjs:304` «const envWaits = process.env.CZEK_RETRY_RESUME_SEC;» | seznam čekání v s, `""` vypne; jinak default `[5,30,90,240]` |
| `CZEK_DESKTOP` | `src/guard/index.mjs:137` «process.env.CZEK_DESKTOP !== '0'» | `0` vypne desktop logiku (a `opts.desktop`) |
| `CZEK_READ_MANY` | `src/guard/index.mjs:530` «process.env.CZEK_READ_MANY !== '0'» | `0` vypne read_many |
| `CZEK_SAME_OUTPUT` | `src/guard/index.mjs:524` «process.env.CZEK_SAME_OUTPUT !== '0'» | `0` vypne sameOut |
| `CZEK_BLIND_WRITE` | `src/guard/index.mjs:525` «process.env.CZEK_BLIND_WRITE !== '0'» | `0` vypne blind-write |
| `CZEK_EDIT_FIX` | `src/guard/index.mjs:988` «process.env.CZEK_EDIT_FIX !== '0'» | `0` vypne oprava editu |
| `CZEK_COMPLAINTS` | `src/guard/index.mjs:744` «process.env.CZEK_COMPLAINTS !== '0'» | `0` vypne poznámku ke stížnosti |
| `CZEK_AUTO_PRESET` | `src/guard/index.mjs:805` «process.env.CZEK_AUTO_PRESET !== '0'» | `0` vypne automatický preset |
| `CZEK_DESIGN_URL` | `src/guard/index.mjs:566` «(process.env.CZEK_DESIGN_URL || opts.designUrl)» | zapne nástroj design |
| `CZEK_BRAINSTORM_URL` | `src/guard/index.mjs:577` «(process.env.CZEK_BRAINSTORM_URL || opts.brainstormUrl)» | zapne brainstorm |
| `CZEK_BROWSER_URL` | `src/guard/index.mjs:590` «(process.env.CZEK_BROWSER_URL || opts.browserUrl)» | zapne browser a browser_js; též `inspectPage` (`src/guard/index.mjs:886`) |
| `CZEK_WEBAIL_URL` | `src/guard/index.mjs:602` «(process.env.CZEK_WEBAIL_URL || opts.webaiUrl)» | zapne web_ai |
| `CZEK_ROUTE_URL` | `src/guard/zen-tiers.mjs:43` «const route = process.env.CZEK_ROUTE_URL;» | lokální router tierů |
| `CZEK_STRATA_LOCAL_KEY`, `CZEK_PUTER_CHAT_KEY`, `CZEK_FREE_LLM_ROUTER_KEY` | `src/guard/index.mjs:1465` «for (const name of ['CZEK_STRATA_LOCAL_KEY'» | nastaveny na `''` v `shell.env` |
| `SHELL_ENV` hodnoty | `src/guard/guard-core.mjs:362` «CI: '1', GIT_EDITOR: 'true'» | doplní se, pokud shell proměnnou nemá (§16) |

### 15b. Volby `options` pluginu (`opts.*`)

Vypnuto = hodnota `false` (pokud není uvedeno jinak). Default = chování bez volby.

| Volba | Kotva (použití) | Default | Účinek |
|---|---|---|---|
| `desktop` | `src/guard/index.mjs:137` «opts.desktop !== false» | zapnuto | desktop logika |
| `slowBuildMs` | `src/guard/index.mjs:137` «new BuildClock(opts.slowBuildMs)» | – | prah pomalého sestavení |
| `webCheck` | `src/guard/index.mjs:182` «opts.webCheck === false» | zapnuto | kontrola hotového webu |
| `maxRetries` | `src/guard/index.mjs:207` «opts.maxRetries ?? 3» | 3 | počet opakování před zastavením |
| `retryResumeSec` | `src/guard/index.mjs:305` «Array.isArray(opts.retryResumeSec)» | `[5,30,90,240]` | čekání po přetížení; `[]` vypne |
| `zenFallback` | `src/guard/index.mjs:262` «opts.zenFallback» | `opencode-omniroute/zdarma-max` | záložní tier |
| `zenTiers`, `zenTierAliases` | `src/guard/index.mjs:263` «opts.zenTiers, opts.zenTierAliases» | prázdné | tiery Zen (bez nich `select` vrací null) |
| `presets` | `src/guard/index.mjs:376` «opts.presets === false» | zapnuto | presety chatu |
| `presetsFile`, `userSkills`, `preload` | `src/guard/index.mjs:305,722` | – | soubory a režim skills |
| `autoPreset` | `src/guard/index.mjs:805` «opts.autoPreset !== false» | zapnuto | automatický preset |
| `toolgateFile` | `src/guard/index.mjs:385` «opts.toolgateFile» | `toolgate.json` | soubor brány nástrojů |
| `teacherFile`, `extrasFile`, `originsFile` | `src/guard/index.mjs:313,316,688` | – | soubory (testy) |
| `search` | `src/guard/index.mjs:522` «opts.search === false» | zapnuto | glob/grep |
| `readMany` | `src/guard/index.mjs:530` «opts.readMany !== false» | zapnuto | read_many |
| `sameOutput` | `src/guard/index.mjs:524` «opts.sameOutput !== false» | zapnuto | odkaz místo opakovaného výstupu |
| `blindWrite` | `src/guard/index.mjs:525` «opts.blindWrite !== false» | zapnuto | ochrana přepisu |
| `css` | `src/guard/index.mjs:540` «opts.css !== false» | zapnuto | css_inspect, css_find, css_conditions |
| `look` | `src/guard/index.mjs:561` «opts.look !== false» | zapnuto (jen win32) | nástroj look |
| `design`, `designUrl` | `src/guard/index.mjs:433` | zapnuto při URL | plátno |
| `photos` | `src/guard/index.mjs:571` «opts.photos !== false» | zapnuto | photos, game_start, site_start |
| `brainstorm`, `brainstormUrl` | `src/guard/index.mjs:444` | zapnuto při URL | brainstorm |
| `cloneSite` | `src/guard/index.mjs:583` «opts.cloneSite !== false» | zapnuto | clone_site |
| `browser`, `browserUrl` | `src/guard/index.mjs:457` | zapnuto při URL | browser, browser_js; `inspectPage` u HTML |
| `webai`, `webaiUrl` | `src/guard/index.mjs:469` | zapnuto při URL | web_ai |
| `codemode`, `codemodeFile` | `src/guard/index.mjs:624` «opts.codemode !== false» | zapnuto | mcp_search, mcp_execute |
| `complaints` | `src/guard/index.mjs:744` «opts.complaints !== false» | zapnuto | poznámka ke stížnosti |
| `autoCheck` | `src/guard/index.mjs:984` «opts.autoCheck !== false» | zapnuto | kontrola po editu, `broken` |
| `editFix` | `src/guard/index.mjs:988` «opts.editFix !== false» | zapnuto | oprava oldString |
| `loopStop` | `src/guard/index.mjs:1023` «opts.loopStop === false» | zapnuto | zastavení smyčky |
| `lazy` | `src/guard/index.mjs:1036` «opts.lazy !== false» | zapnuto | odmítnutí zástupných komentářů |
| `background` | `src/guard/index.mjs:1057` «opts.background !== false» | zapnuto | běh appek na pozadí |
| `asksToStart` | `src/guard/index.mjs:1348` «opts.asksToStart !== false» | zapnuto | větev start |
| `footYear` | `src/guard/index.mjs:1189` «opts.footYear !== false» | zapnuto | rok v patičce |
| `reasoningEffort` | `src/guard/index.mjs:518` «opts.reasoningEffort ?? 'medium'» | `medium` | `'off'` neposílá |
| `loopRun` … (prahy) | `src/guard/guard-core.mjs:126` «this.o = { ...DEFAULTS, ...o };» | viz §3b | přepsání prahů |

Pozn.: `search: false` vynechá jen glob a grep; `read_many` a `css_*` se registrují nezávisle (`read_many` pak nemá k dispozici vlastní grep). `toolgateFile` má výchozí cestu vedle pluginu, při spuštění ze složky `src/guard` v dočasné složce systému.

### 15c. Proměnné čtené moduly, které plugin volá

| Proměnná | Kotva | Účinek |
|---|---|---|
| `CZEK_KEEP_REQUEST` | `src/guard/keep-request.mjs:71` «process.env.CZEK_KEEP_REQUEST === '0'» | `0` nevrací zadání po zkrácení historie |
| `CZEK_FINISH_REVIEW` | `src/guard/index.mjs:394` «process.env.CZEK_FINISH_REVIEW !== '0'» | `0` vypne kontrolu proti zadání před koncem práce |
| `CZEK_REVIEW` | `src/guard/acceptance.mjs:168` «process.env.CZEK_REVIEW === '0'» | `0` vypne acceptance |
| `CZEK_EDIT_HINT` | `src/guard/edit-hint.mjs:125` «process.env.CZEK_EDIT_HINT === '0'» | `0` vypne tip k neúspěšnému editu |
| `CZEK_TOOLGATE` | `src/guard/toolgate.mjs:84` «process.env.CZEK_TOOLGATE === '0'» | `0` vypne bránu nástrojů |
| `CZEK_BIGDIR` | `src/guard/big-dir.mjs:6` «process.env.CZEK_BIGDIR === '0'» | `0` nevypíná snímky velkých složek |
| `CZEK_WHOLEDISK` | `src/guard/wholedisk.mjs:9` «process.env.CZEK_WHOLEDISK === '0'» | `0` vypne blok hledání po celém disku; `1` ho zapne i mimo Windows |
| `CZEK_WIDEKILL` | `src/guard/widekill.mjs:21` «process.env.CZEK_WIDEKILL === '0'» | `0` vypne blok hromadného ukončení procesů |
| `CZEK_SHAPE` | `src/guard/shape.mjs:14` «process.env.CZEK_SHAPE === '0'» | `0` vypne úpravy výstupu bash a edit |
| `CZEK_RENDER_CHECK` | `src/guard/render-check.mjs:6` «process.env.CZEK_RENDER_CHECK==='0'» | `0` vypne audit stránky po editu |
| `CZEK_TRIM_BATCH` | `src/guard/trim.mjs:49` «process.env.CZEK_TRIM_BATCH !== '0'» | `0` vypne dávkové zkracování |
| `ZDARMA_TRIM` | `src/guard/trim.mjs:129` «process.env.ZDARMA_TRIM === '0'» | `0` vypne zkracování výstupů i uvažování |
| `ZDARMA_TRIM_REASONING` | `src/guard/trim.mjs:198` «process.env.ZDARMA_TRIM_REASONING === '0'» | `0` vypne zkracování uvažování |
| `ZDARMA_TRIM_CHARS` | `src/guard/trim.mjs:132` «Number(process.env.ZDARMA_TRIM_CHARS) || KEEP_CHARS» | vlastní rozpočet ve znacích |
| `ZDARMA_TRIM_SKILL` | `src/guard/trim.mjs:134` «process.env.ZDARMA_TRIM_SKILL !== '0'» | `0` nezkracuje výstupy skillů |
| `ZDARMA_BASE_PROMPT` | `src/guard/baseprompt.mjs:85` «process.env.ZDARMA_BASE_PROMPT === '0'» | `0` nechá původní základní prompt |
| `ZDARMA_SKILL_LIST` | `src/guard/skilllist.mjs:95` «process.env.ZDARMA_SKILL_LIST === 'desc'» | `full` původní seznam, `desc` jméno a začátek popisu |
| `ZDARMA_TOOL_DESC` | `src/guard/tooldesc.mjs:135` «process.env.ZDARMA_TOOL_DESC === '0'» | `0` nechá původní popisy nástrojů |
| `ZDARMA_TOOL_SCHEMA` | `src/guard/tooldesc.mjs:134` «process.env.ZDARMA_TOOL_SCHEMA !== '0'» | `0` neupravuje schémata nástrojů |
| `ZDARMA_CLAUDE_SKILLS` | `src/guard/presets.mjs:30` «process.env.ZDARMA_CLAUDE_SKILLS» | složka skills pro presety |
| `CZEK_VISION_URL` | `src/guard/look.mjs:73` «process.env.CZEK_VISION_URL» | adresa popisu obrázků (look, browser, design) |
| `CZEK_DEVICE_ID, CZEK_DEVICE_NAME` | `src/guard/origin.mjs:5` «process.env.CZEK_DEVICE_ID» | toto zařízení pro poznámku o původu |
| `CZEK_BROWSER` | `src/guard/cdp.mjs:15` «env.CZEK_BROWSER,» | cesta k prohlížeči pro pomocný Chrome |
| `CZEK_CLONE_BROWSER` | `src/guard/cdp.mjs:15` «CZEK_CLONE_BROWSER» | prohlížeč pro všechny nástroje (společné `findBrowser`), po `CZEK_BROWSER` |

## 16. Shell proměnné (`shell.env`)

`src/guard/index.mjs:1140`: vyprázdní `CZEK_STRATA_LOCAL_KEY`, `CZEK_PUTER_CHAT_KEY`, `CZEK_FREE_LLM_ROUTER_KEY`
a doplní `SHELL_ENV`, pokud je proměnná `null`/neexistuje (`src/guard/guard-core.mjs:338`):

| Proměnná | Hodnota |
|---|---|
| `CI` | `1` |
| `GIT_EDITOR` | `true` |
| `GIT_PAGER` | `cat` |
| `PAGER` | `cat` |
| `npm_config_yes` | `true` |
| `DEBIAN_FRONTEND` | `noninteractive` |
| `GIT_TERMINAL_PROMPT` | `0` |
| `LANG` | `C.UTF-8` |
| `PYTHONUTF8` | `1` |
| `PYTHONIOENCODING` | `utf-8` |

## 17. Detekce a záznamy (co se loguje)

Log `CZEK_GUARD_LOG` (JSON řádky) s `kind`: `start`, `search-fallback`, `search-shim`, `codemode`, `toolgate`, `preset`,
`preset-combo`, `teacher`, `claude55`, `baseprompt`, `trim`, `keep-request`, `keep-request-error`, `complaint`,
`zen-tier`, `zen-watchdog-abort`, `zen-fail`, `zen-retry-abort`, `retry-abort`, `retry-abort-error`,
`retry-resume`, `retry-resume-giveup`, `retry-resume-cancel`, `retry-resume-skip`, `continue`, `continue-skip`,
`continue-error`, `rescue`, `loop-stop`, `omission`, `omission-pass`,
`widen`, `timeout`, `args`, `edit-fix`, `blind-write`, `background`, `release`, `widekill`, `tool-fail`, `shrink`,
`same-output`, `shape`, `note`, `autocheck`, `autocheck-error`, `desktop-*`, `foot-year`, `webcheck`, `webcheck-stop`,
`webcheck-error`, `game-inline`, `compact`, `compact-skip`, `compact-error`, `compaction-guard`, `overflow`, `rate-limit`,
`snapshot`, `snapshot-error`, `edit-hint`, `block`, `ralph-start`, `ralph-round`, `ralph-done`, `ralph-ask`, `ralph-max`, `ralph-skip`, `ralph-cancel`.

Úplný text poznámky připojené k výstupu nástroje se zapíše do kind `note`.

## 18. Hlavní detekce smyček (shrnutí prahů)

| Situace | Práh | Reakce |
|---|---|---|
| stejný vstup i výsledek, 5. volání | 4 shodná v posledních 10; u jiných nástrojů než zápisů se počítá až od poslední úpravy souboru (`Guard.since`), kontrola po úpravě není opakování | blok (guard-core check) |
| stejný vstup i výsledek v posledních 10 | 3 | poznámka (after) |
| stejný vstup | 3 z 10 | poznámka |
| A-B-A-B | 4 volání | poznámka |
| drobné edity téhož souboru | 3 z 8 | poznámka |
| edit vrací předchozí změnu | 1 | poznámka |
| edity téhož souboru od zprávy uživatele | 8 | poznámka |
| nepovedené edity téhož souboru | 3 | blok do čerstvého čtení |
| todowrite za sebou | 3 | blok |
| zablokovaná volání za sebou | 3 | zastavení (nudge, pak stop) |
| zablokovaná volání od zprávy uživatele | 8 | zastavení |
| kontrola se zkrácením | 2 v 12, limit ≤ 40 | poznámka |
| Zen krok bez odpovědi | 180 s | přechod na jiný tier |

## 19. Chování po jednotlivých událostech (přehled)

| Událost | Co guard udělá |
|---|---|
| `message.updated` (assistant) | uloží `lastAsst`; mění `zenFail`, `toCompact`, `transientSeen` (log) |
| `message.updated` (MessageAbortedError) | zruší smyčku ralph, pokud ji nezastavil guard |
| `session.error` | zapamatuje TRANSIENT (120 s) a TOOLVAL (120 s) |
| `session.status` busy | spustí watchdog Zen |
| `session.status` idle | smyčka nudge; větve autoContinue (§14); kontrola webu; zkrácení kontextu |
| `session.status` retry | zastaví Zen; paid balance; po 3 pokusech zastaví + čekání |
| `message.part.updated` | plní `partsOf`, `askOf`, `zenWatch`; u chyby nástroje `fail` |
| `chat.message` | §4 |

## Tabulka konstant

| Jméno | Hodnota | Jednotka | Význam | Kotva |
|---|---|---|---|---|
| BUILD_TIMEOUT | 600000 | ms | limit buildu | `src/guard/index.mjs:144` «const BUILD_TIMEOUT = 600000» |
| guards | 50 | relací | instance Guard | `src/guard/index.mjs:124` «if (guards.size > 50)» |
| maxRetries | 3 | pokusů | zastavení opakování | `src/guard/index.mjs:207` «opts.maxRetries ?? 3» |
| ZEN_WATCHDOG_MS | 180000 | ms | limit kroku Zen | `src/guard/index.mjs:265` «|| 180000» |
| resumeWaits | 5, 30, 90, 240 | s | čekání po přetížení | `src/guard/index.mjs:305` «[5, 30, 90, 240]» |
| obecný limit pokračování | 2 | za 10 min | autoContinue | `src/guard/index.mjs:437` «if (recent.length >= 2)» |
| limit broken | 3 | za 1 h | pokračování kvůli překladu | `src/guard/index.mjs:440` «if (hour.length >= 3)» |
| limit toolval | 2 | za 1 h | po chybě validace | `src/guard/index.mjs:450` «if (hour.length >= 2)» |
| dedupe toolval | 2000 | ms | duplicitní idle | `src/guard/index.mjs:448` «- all[all.length - 1] < 2000» |
| limit zkrácení | 2 | za 10 min | session.summarize | `src/guard/index.mjs:1390` «if (recent.length < 2) {» |
| okno transientSeen | 120000 | ms | vypnutí syntetické zprávy | `src/guard/index.mjs:942` «< 120000» |
| okno toolvalSeen | 120000 | ms | pokračování po validaci | `src/guard/index.mjs:1330` «< 120000» |
| okno compactionBlocked | 600000 | ms | pokračování po kompresi | `src/guard/index.mjs:1379` «cb < 600000» |
| pending převzetí | 900000 | ms | učitel a kombinace presetů | `src/guard/teacher.mjs:13` «const PENDING_MS = 15 * 60e3;» |
| rezerva webTurn.at | 1500 | ms | začátek kola pro kontrolu webu | `src/guard/index.mjs:759` «Date.now() - 1500» |
| MAX_ROUNDS | 3 | kol | kontrola webu | `src/guard/webcheck.mjs:15` «MAX_ROUNDS = 3» |
| DEFAULT_MAX | 10 | kol | /ralph | `src/guard/ralph.mjs:6` «const DEFAULT_MAX = 10;» |
| window / repeat / block | 10 / 3 / 5 | volání | smyčky | `src/guard/guard-core.mjs:18` «window: 10, repeat: 3, block: 5» |
| tiny* | 3 / 3 / 8 | řádky / edity / volání | drobné edity | `src/guard/guard-core.mjs:18` «tinyLines: 3, tinyEdits: 3» |
| failEdits | 3 | selhání | blok editu | `src/guard/guard-core.mjs:19` «failEdits: 3» |
| turnEdits | 8 | editů | poznámka | `src/guard/guard-core.mjs:20` «turnEdits: 8» |
| todoStreak | 3 | volání | blok todowrite | `src/guard/guard-core.mjs:21` «todoStreak: 3» |
| loopRun / loopTurn | 3 / 8 | bloků | zastavení relace | `src/guard/guard-core.mjs:23` «loopRun: 3» |
| widen | 150 / 200 | řádků | práh a nový limit head | `src/guard/guard-core.mjs:150` «t.limit >= 150» |

## Tabulka vypínačů

Úplný seznam proměnných prostředí je v §15a a §15c, voleb pluginu v §15b.

| Co se vypíná | Proměnná | Volba pluginu |
|---|---|---|
| log | bez `CZEK_GUARD_LOG` | – |
| desktop | `CZEK_DESKTOP=0` | `desktop:false` |
| watchdog Zen | `CZEK_ZEN_WATCHDOG=0` | – |
| pokračování po přetížení | `CZEK_RETRY_RESUME_SEC=""` | `retryResumeSec:[]` |
| zastavování opakování podle počtu | – | `maxRetries:0` |
| zastavení smyček | – | `loopStop:false` |
| automatický preset | `CZEK_AUTO_PRESET=0` | `autoPreset:false` |
| kontrola webu | – | `webCheck:false` |
| kontrola po editu (i důvod `broken`) | – | `autoCheck:false` |
| otázka „smím začít“ | – | `asksToStart:false` |
