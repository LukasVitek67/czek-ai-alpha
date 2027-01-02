# Plugin czek-guard: co mění na tom, co model dostane

Kapitola popisuje plugin czek-guard v tomto repozitáři. Plugin se načítá do OpenCode 1.19.5 jako jeden export `CzekGuard` (`src/guard/index.mjs:126` «export const CzekGuard = async (ctx, options) => {») a přes hooky upravuje čtyři věci: systémový prompt, zprávy dotazu, popisy a seznam nástrojů a výstupy nástrojů. Většina úprav je deterministická funkce obsahu (stejný vstup → stejný výstup), jen část závisí na stavu relace (tabulky v souborech vedle pluginu, paměť v `Map`). Kapitola uvádí pořadí kroků každého hooku, prahy s jednotkami, doslovné texty posílané modelu a vypínače přes proměnné prostředí. Kořen pro cesty `src/…` je kořen repozitáře czek-ai; soubory OpenCode a OmniRoute jsou označeny `oc:` a `or:`.

Model nevidí zdrojáky pluginu, vidí jen výsledek hooků. Každý zásah proto končí jedním z tvarů: upravený text v poli `system`, upravená kopie `messages`, nahrazený `description` nebo `parameters` u nástroje, upravený argument nebo výstup nástroje, syntetická část zprávy (`synthetic: true`), nebo výzva odeslaná přes `session.promptAsync` (`src/guard/index.mjs:146` «const sendPrompt = async (o) => { const m = saidModel»).

## Vstup

- Hooky OpenCode 1.19.5 volané pluginem: `config`, `chat.headers`, `chat.params`, `chat.message`, `experimental.chat.messages.transform`, `experimental.chat.system.transform`, `experimental.compaction.autocontinue`, `tool.definition`, `tool.execute.before`, `tool.execute.after`, `event`, `shell.env` (`src/guard/index.mjs:1146` «return {»).
- Stav relace: `guards` (instance `Guard` po `sessionID`, max 50), `askOf`, `guardSent`, `presetOf`, `autoPreset`, `continued`, `broken`, `ralph` a další `Map` v uzavření `CzekGuard`, všechny omezené na 200 nebo 300 položek.
- Soubory vedle pluginu (složka `plugins/czek-guard` v konfiguraci OpenCode, `src/opencode.js:578` «const GUARD_DIR = () => path.join(CONFIG_DIR()»):

| Soubor | Zapisuje | Tvar |
|---|---|---|
| `teacher.json` | `src/opencode.js:621` «function writeTeacherState(state, on = true)» | `{ kitDir, default: bool, sessions: { <id>: bool }, pending: { on, at } nebo null }`; nejvýš 500 relací; funkce vypnuta = soubor smazán |
| `presets.json` | `src/opencode.js:840` «function applyPresets(cfg, on, available = null» | `{ agents: { <agent>: { id, name, skills: [..], core?: [..], plan } } }` |
| `preset-extras.json` | `src/opencode.js:868` «function writeExtrasState(state, on = true)» | `{ sessions: { <id>: [agent…] }, pending: { extras, at } nebo null }`; nejvýš 4 agenti |
| `output-rules.json` | `src/main.js:2867` «const rulesPath = () => path.join(» | `{ "*"?: text, "<agent>"?: text }`; text nejvýš 4000 znaků |
| `codemode.json` | `src/opencode.js:802` «fs.writeFileSync(CODEMODE_FILE()» | `{ servers, disabled: [jméno…], configDir }` |
| `toolgate.json` | sám plugin, `src/guard/toolgate.mjs:103` «fs.writeFileSync(file, JSON.stringify(» | `{ <sessionID>: ["game","web",…] }` |
| původy chatů (`CZEK_ORIGINS_FILE`) | `src/sync.js:176` «if (o.originsFile && originsChanged) writeJson(» | `{ <sessionID>: { device: { id, name, platform }, directory, at } }` |

- Volby pluginu: czek-ai předává jen `zenTiers` a `zenTierAliases`, a to jen když jsou tiery neprázdné (`src/opencode.js:737` «list.push(zenTiers?.length ? [entry, { zenTiers»). Všechny ostatní `opts.*` mají v appce výchozí hodnoty.
- Proměnné prostředí a přepínače viz kapitola níže («Vypínače»).

## Výstup

- `system` pole: úpravy v místě (`dropSkillIntro`, `compactSkillList`, `basePromptTrim`, `stripLegacyForClaude55`, `stripKit`) a přidané položky na konec (preset, kombinace, pravidla učitele, profil Claude 5.5+, poznámka o původu).
- `messages` (kopie pro daný krok): zkrácené staré výstupy a úvahy, vrácené zadání uživatele místo věty «Continue…», přidané tipy k editu a pravidla o nekompletních čteních/úpravách.
- `tool.definition`: zkrácený `description` a bez `$schema` v `parameters`.
- `tool.execute.before`: upravené `args` (opravené argumenty, rozšířený příkaz, timeout 600 000 ms u buildů, přesměrování na pozadí), nebo výjimka s textem pro model.
- `tool.execute.after`: upravený `output.output` (připojené poznámky v `<system-reminder>`, zkrácený výpis, odkaz místo opakovaného výstupu).
- `message.tools` (per zpráva): vypnuté skupiny nástrojů.
- `output.parts` (nová zpráva uživatele): syntetická část s poznámkou k opakované stížnosti.
- Události `session.promptAsync` (pokračování, výzvy, smyčka `/ralph`, pokračování po chybě).

---

## 1. Přehled hooků

| Hook | Kde v kódu | Co mění | Podmínka |
|---|---|---|---|
| `chat.params` | `src/guard/index.mjs:654` «'chat.params': async (input, output) => {» | `reasoningEffort` (výchozí `medium`) | jen `opencode-omniroute`, ne agent `title` |
| `chat.headers` | `src/guard/index.mjs:640` «'chat.headers': async (input, output) => {» | hlavička `x-czek-session` | `zdarma` nebo `opencode-omniroute`, ne `title`/`summary`/`compaction` |
| `chat.message` | `src/guard/index.mjs:667` «'chat.message': async (input, output) => {» | `message.tools`, `message.model`, `parts`, stav relace | každá zpráva uživatele |
| `experimental.chat.messages.transform` | `src/guard/index.mjs:819` «'experimental.chat.messages.transform': async (inp» | kopie `messages` (zkrácení, poznámky) | každý krok |
| `experimental.chat.system.transform` | `src/guard/index.mjs:849` «'experimental.chat.system.transform': async (input» | pole `system` | každý krok |
| `experimental.compaction.autocontinue` | `src/guard/index.mjs:934` «'experimental.compaction.autocontinue': async (inp» | `output.enabled = false` | po kompresi s dočasnou chybou |
| `tool.definition` | `src/guard/index.mjs:945` «'tool.definition': async (input, output) => {» | `description`, `parameters` | každý nástroj každý krok |
| `tool.execute.before` | `src/guard/index.mjs:952` «'tool.execute.before': (input, output) => hidden(» | `args`, výjimka | každé volání nástroje |
| `tool.execute.after` | `src/guard/index.mjs:1080` «'tool.execute.after': (input, output) => hidden(» | `output.output`, `output.metadata` | každé dokončené volání |
| `event` | `src/guard/index.mjs:1237` «event: async ({ event }) => {» | `session.promptAsync` | `message.updated`, `session.error`, `session.status`, `message.part.updated` |
| `shell.env` | `src/guard/index.mjs:1455` «'shell.env': async (_input, output) => {» | proměnné prostředí shellu | vždy |
| `config` | `src/guard/index.mjs:638` «config: async (cfg) => { allowOwnDirs(cfg); try { if (noSnapshot(cfg,» | jen log (`snapshot`) | start |

Pořadí v rámci jednoho kroku modelu v OpenCode 1.19.5: `chat.message` (jen při zprávě uživatele) → `tool.definition` pro každý nástroj (při sestavení nástrojů) → `messages.transform` (`oc:packages/opencode/src/session/prompt.ts:1255` «"experimental.chat.messages.transform"») → `system.transform` (`oc:packages/opencode/src/session/llm/request.ts:69` «"experimental.chat.system.transform",») → `chat.params` → `chat.headers` → model → pro každé volání `tool.execute.before` → nástroj → `tool.execute.after`. Hook `event` běží asynchronně.

`messages.transform` se volá i před shrnutím historie, nad kopií shrnované části (`oc:packages/opencode/src/session/compaction.ts:379` «"experimental.chat.messages.transform"»). Zkracování a ostatní úpravy kapitoly 4 tedy vidí i shrnující model. `system.transform` se volá i při generování agenta, bez `sessionID` (`oc:packages/opencode/src/agent/agent.ts:381` «"experimental.chat.system.transform"»).

---

## 2. Nastavení chatu: `chat.params`, `chat.headers`

### chat.params
1. `effort = opts.reasoningEffort ?? 'medium'` (`src/guard/index.mjs:514` «const effort = opts.reasoningEffort ?? 'medium';»).
2. Pokud `effort` je prázdné nebo `'off'`, nebo `output.options` chybí → konec.
3. Pokud `input.model.providerID !== 'opencode-omniroute'` nebo `input.agent === 'title'` → konec (`src/guard/index.mjs:663` «if (input?.model?.providerID !== 'opencode-omnirou»).
4. Pokud `output.options.reasoningEffort == null`, nastaví se na `effort` (`src/guard/index.mjs:664` «if (output.options.reasoningEffort == null) output»).

Hodnota se pak v OmniRoute převede pro každého poskytovatele zvlášť (komentář `src/guard/index.mjs:511` «// s vyhozeným reasoning_content z historie; opena»).

### chat.headers
1. Pokud `input.model.providerID` je `czek-puter` nebo `czek-free-llm-router` a poslední model relace je jiný → výjimka `Select this connection directly in the chat model picker.` (`src/guard/index.mjs:641` «if (['czek-puter', 'czek-free-llm-router'].include»).
2. Pokud poslední model relace je `czek-local` a nový není → výjimka `This chat runs on a model on this computer; nothing from it goes to another model.` (`src/guard/index.mjs:645` «if (localChat(input.sessionID) && !isLocal(input.model))»).
3. Pro `zdarma` a `opencode-omniroute`, pokud agent není `title`, `summary`, `compaction`: `output.headers['x-czek-session'] = input.sessionID` (`src/guard/index.mjs:649` «if (['zdarma', 'opencode-omniroute'].includes(inpu»).

### shell.env
Pro `CZEK_STRATA_LOCAL_KEY`, `CZEK_PUTER_CHAT_KEY`, `CZEK_FREE_LLM_ROUTER_KEY` nastaví prázdný řetězec (`src/guard/index.mjs:1456` «for (const name of ['CZEK_STRATA_LOCAL_KEY', 'CZEK»). Ostatní položky `SHELL_ENV` se doplní jen tam, kde chybí (`src/guard/index.mjs:1457` «for (const [k, v] of Object.entries(SHELL_ENV)) if»).

---

## 3. `chat.message` (zpráva uživatele)

Hook dostane `output.parts` a `output.message`. Pořadí kroků:

1. `said` = texty částí, které nejsou `synthetic`, spojené mezerou (`src/guard/index.mjs:669` «const said = (output?.parts || []).filter(p => p?.type»).
2. `fromGuard` = true, pokud `said` je rovno textu poslanému guardem v posledních 600 000 ms, nebo ho začíná prvními 80 znaky (`src/guard/index.mjs:670` «const fromGuard = !!said && (guardSent»). Pokud je zpráva od guardu, nebo `isInternalPrompt(said)` (prefixy v `src/guard/task-kind.cjs:30` «const internal = /^(?:czek-ai: keep going, round»), je `ownText = true`.
3. Pokud `said` není vlastní text, uloží se do `userSaid` (používá `wideKill`, FIFO 300 položek).
4. `continuing = isContinuation(said)` (holé „pokračuj“ / „continue“, `src/guard/acceptance.mjs:120` «export function isContinuation(text) {»). `fresh = said && !ownText && !continuing`.
5. `request = fresh ? taskKind(said) : null` (`src/guard/index.mjs:676` «const request = fresh ? taskKind(said) : null;»), viz `task-kind.cjs`.
6. `gate.apply(sessionID, output.message, ownText ? '' : said, { fresh, kind, presetId })` nastaví `output.message.tools` (`src/guard/index.mjs:679` «const now = gate.apply(input.sessionID, output.mes»).
7. Pokud žádná část zprávy nezačíná `czek-ai stopped a loop` (není to výzva po smyčce), smaže se `loopNudge` pro relaci (`src/guard/index.mjs:687` «if (!own) loopNudge.delete(input.sessionID); // už»). Potom se **vždy** (i u výzev guardu) volá `guard.userTurn(own)`, smaže se `lastAsst`, `broken.clear`, a resetují se `browserBudget` a `webaiBudget` (`src/guard/index.mjs:688` «guardOf(input.sessionID, opts, ctx.directory).user»).
8. Uloží se `lastModel` (providerID, modelID, agent) pro relaci (`src/guard/index.mjs:690` «if (input?.sessionID && input.model?.providerID &&»).
9. Pokud běží časovač automatického pokračování po chybě poskytovatele a text nezačíná `The previous attempt failed because the model provider`, zruší se (`src/guard/index.mjs:695` «if (input?.sessionID && resumeTimers.has(input.ses»).
10. Pokud `fresh`: smaže se `canvasDue`; `website = request?.id === 'web'` (nebo `/\bframer\b/i` bez `request`); `creation` = regex `(?:build|create|redesign|design|generate|make|develop|from scratch|ud[eě]lej|postav|vytvo[řr]|navrhni|od nuly|p[řr]ed[ěe]lej|vygeneruj)` na konci slova; `wantsCanvas` = `/figcraft|pl[aá]tn|canvas|mockup|wireframe/i`; `skipsCanvas` = regex „bez plátna / code only / jen kód“ (`src/guard/index.mjs:706` «const skipsCanvas = /bez (?:pl[aá]tna|figcraftu?|n»). Pokud je nástroj `design` dostupný, agent je `build`/prázdný nebo preset `web-design`/`ui-design`, zadání není otázka, nepřeskakuje se plátno, a platí `(website && creation) || (wantsCanvas && (creation || webPreset))`, nastaví se `canvasDue` (`src/guard/index.mjs:709` «if (tools.design && !skipsCanvas && !isQuestion(sa»).
11. Pokud zpráva má text, **není** to text guardu a `output.message.model` je vybrán: když vybraný model není `opencode` s `modelID` uloženým v `nativeRoute`, záznam `nativeRoute` se smaže; potom `nativeTiers.select(selected, parts)` může `output.message.model` přepsat na model Zen (původní se uloží jako `fallback`) (`src/guard/index.mjs:718` «const native = await nativeTiers.select(selected,»).
12. Jen pro text, který není od guardu: `askOf` pro relaci se nastaví na `{ action, tool: false, wrote: false, plan, sent: false, risky: isRisky(said) }`; při `continuing` se `action` a `plan` převezmou z předchozí hodnoty, jinak `action = isAction(said) || repeatedComplaint(said)` a `plan = WANTS_PLAN.test(said)` (`src/guard/index.mjs:732` «if (said && !ownText) {»).
13. Stížnost (`fresh`, `repeatedComplaint(said)`, `CZEK_COMPLAINTS !== '0'`, `opts.complaints !== false`): `noteForComplaint` vrátí poznámku jen pokud předchozí odpovědi obsahují aspoň jedno volání nástroje (`src/guard/index.mjs:157` «if (!replies.some((m) => (m.parts || []).some((p)»). Pak se (má-li poslední část řetězcové `id`) do `output.parts` přidá syntetická textová část s `id` = `id` poslední části s posledními 4 znaky nahrazenými `zzzz` (OpenCode řadí části podle `id`, `oc:packages/opencode/src/session/message-v2.ts:512` «.orderBy(PartTable.id)», takže poznámka je poslední), s textem `\n\n<system-reminder>\n${note}\n</system-reminder>` (`src/guard/index.mjs:744` «output.parts.push({ id: last.id.slice(0, -4) + 'zz»).
14. Pokud `said` není vlastní a nezačíná `LOOP_PREFIX`, uloží se `webTurn = { at, text, rounds: 0, last: '', running: false }`. Nová zpráva: `at = Date.now() - 1500`, `text = said`, a `desk.turn.start(sid)`. Holé „pokračuj“ převezme předchozí `at` a `text`.
15. Smyčka `/ralph`: `parseRalph(said)` (`src/guard/ralph.mjs`, mimo rozsah) → `ralph` a `askOf.action = true`; jinak zpráva uživatele smyčku ruší (`src/guard/index.mjs:760` «const loop = said.includes(STOP_TAG) ? null : pars»).
16. Pravidla učitele: pokud je `teacher.json` s `pending` mladším než 15 min (`src/guard/index.mjs:773` «Date.now() - t.pending.at < PENDING_MS»), relace převezme stav (`teacherAdopted`).
17. Kombinace presetů: `extrasFile` s `pending` mladším než 15 min převezme relace, pokud nemá vlastní záznam (`src/guard/index.mjs:781` «if (x?.pending && !Object.prototype.hasOwnProperty»).
18. Preset podle agenta: pokud `presets[input.agent]` existuje, uloží se `presetOf` a zapíše log. Pokud je agent `build`, vybere se automatický preset: `request.preset`, pokud není `autoPreset` = `'off'`, není vybrána kombinace a `CZEK_AUTO_PRESET !== '0'` (`src/guard/index.mjs:801` «const enabled = mode !== 'off' && !picked && opts.»). Jinak `presetOf = 'build'`. Podrobně pro agenta `build`: (a) když relace dosud měla jiný preset než `build`, který nebyl zvolen automaticky (není v `autoPreset`), nastaví se `autoPreset = 'off'` (`src/guard/index.mjs:798` «autoPreset.set(id, 'off');»); (b) automatika běží jen při `mode !== 'off'`, bez přidaných presetů, `opts.autoPreset !== false` a `CZEK_AUTO_PRESET !== '0'`; (c) postup je `request.preset`, pokud zpráva byla rozpoznána jako úkol, jinak dosavadní `mode`; (d) když postup chybí nebo není v `presets` a `mode` není `'off'`, záznam `autoPreset` se smaže. Agent s vlastním presetem záznam `autoPreset` maže. Jiný agent bez presetu: `presetOf.delete` (`src/guard/index.mjs:813` «else presetOf.delete(input.sessionID);»).

---

## 4. `experimental.chat.messages.transform` (kopie zpráv pro krok)

Pořadí kroků (`src/guard/index.mjs:819` «'experimental.chat.messages.transform': async (inp»):

1. `sid = messageSessionID(input, output.messages)`. Pokud je `many` (read_many zapnuto), `stepCalls` pro relaci se smaže a `readStreak` se nastaví na `singleReads(messages) || -singleReads(messages, isEdit)` (`src/guard/index.mjs:822` «if (many && sid) { stepCalls.delete(sid); readStre»).
2. `putRequestBack(messages)` (`keepRequest`, viz `keep-request.mjs`). Zadání se vrátí na místo věty „Continue…“ (`src/guard/index.mjs:825` «const back = await putRequestBack(output?.messages»).
3. Pokud `isClaude55Plus(msgModel || lastModel.get(sid)?.modelID)`, hook skončí (`src/guard/index.mjs:835` «if (isClaude55Plus(msgModel»). Úpravy 4–8 se pro Claude 5.5+ nedělají. Krok 2 proběhne i pro ně.
4. `cut = trimCut(messages)` (`src/guard/index.mjs:839` «const cut = trimCut(output?.messages); // před poz»), před přidáním poznámek.
5. `acceptance(messages, { isInternal })` (`src/guard/index.mjs:840` «acceptance(output?.messages, { isInternal });», `src/guard/acceptance.mjs`, mimo rozsah).
6. `editHints(messages, { root })` (`src/guard/index.mjs:841` «const hinted = editHints(output?.messages, { root:», `src/guard/edit-hint.mjs`, mimo rozsah): tip u neúspěšného editu.
7. `trimToolOutputs(messages, undefined, { isInternal, cut })` a `trimReasoning(messages, { cut })` (`src/guard/index.mjs:843` «const r = trimToolOutputs(output?.messages, undefi»), viz `trim.mjs`.
8. `sameOut.see`, `blind.see` (`src/guard/index.mjs:834` «if (sameOut && sid) sameOut.see(sid, output?.messa»).

Hook mění `output.messages` na místě (u zkrácených částí se nahrazují objekty kopiemi, `parts[k] = { ...p, state: nextState }`, `src/guard/trim.mjs:183` «parts[k] = { ...p, state: nextState }»).

`isInternal(text)` v krocích 5 a 7 = `isInternalPrompt(text)` nebo text přesně rovný některé výzvě v `guardSent` relace (`src/guard/index.mjs:838` «|| guardNotes.some(note => text === note.text);»).

### 4.1 `acceptance` (kontrolní seznam u výstupu, u kterého vznikl)

Poznámka se počítá v každém kroku ze skutečných výstupů (`review`), ale připojí se jen, když se její text změnil, nebo když od poslední připojené se stejným textem přibylo `REPEAT_AFTER` = 8 výsledků nástrojů (`src/guard/acceptance.mjs:152` «const REPEAT_AFTER = 8;»). Připojená poznámka zůstává u svého výstupu i v dalších krocích: paměť `sessions` drží pro relaci `callID → { field, text }` (nejvýš 50 relací, 200 poznámek na relaci) a při každém dotazu ji vrátí na stejné místo. Dotaz kroku N je proto předponou dotazu kroku N+1. Když už není co hlásit, zapomene se jen `last`, dřívější poznámky v historii zůstávají. Po restartu pluginu je paměť prázdná. Níže je, z čeho se text skládá.

`src/guard/acceptance.mjs:167` «export function acceptance(messages». Vypnutí `CZEK_REVIEW=0`.

1. Zadání = poslední zpráva uživatele s vlastním (ne syntetickým) textem, který není `isInternal` ani holé „pokračuj“. Bez něj konec.
2. Prochází části `tool` za zadáním. Počítá `edits` (dokončené `write`, `edit`, `apply_patch`, `multiedit`), `visual` (cesta nebo prvních 500 znaků patche obsahuje `.html .htm .css .scss .tsx .jsx .vue .svelte`), otevřené položky posledního `todowrite` (`pending`, `in_progress`) a kontrolní příkazy v `bash`, `powershell`, `shell`.
3. Kontrolní příkaz je ten, který začíná shodou regexu:
```text
/^(?:(?:npm|pnpm|yarn|bun)(?:\.cmd)?\s+(?:run\s+)?(?:test|build|lint|check|typecheck|e2e|validate)(?:[:\-][\w-]+)?|(?:(?:npx(?:\.cmd)?|pnpm exec)\s+)?(?:vitest|jest|tsc|playwright test)|node\s+(?:--test|--check|\.?[\\/]?tests?[\\/])|(?:(?:python3?|py)\s+-m\s+|uv run )?(?:pytest|unittest)|(?:gradle|gradlew(?:\.bat)?) test|cargo\s+(?:test|check|build)|go\s+test|dotnet\s+test|mvn\s+test)(?=\s|$|[\w.\\/-]*\.[cm]?js\b)/i
```
4. Pro každý (klíč = `workdir` + celý příkaz, poslední běh vyhrává, neúspěch se „drží“ do čistého běhu) se určí: `failed` (status jiný než `completed`, nenulový `exit`, nebo řádek se selháním ve výstupu), `empty` (běh testů, který nespustil žádný test), `incomplete` (výstup nad 65 536 znaků, `metadata.truncated`, zkompaktovaný nebo chybí), `rev` (počet editů v té chvíli). `clean` = `exit === 0`, bez `| ; &` a nového řádku, není jen výpis testů (`--collect-only`, `--list`, `--no-run`, `--listTests`), není `empty`, `incomplete` ani přesměrovaný (`<`, `>`).
5. Cíl poznámky je poslední dokončený výstup (nebo `error` neúspěšného kontrolního příkazu). Musí ležet v **poslední** zprávě; musí být aspoň jeden edit, kontrola nebo otevřený úkol; poznámka tam ještě není.
6. Text = řádky spojené `\n`, připojené za `\n\n` k `output` (nebo `error`). Poznámka se ukládá jen do kopie pro tento krok.

| Řádek (doslova) | Kdy |
|---|---|
| `[Czek AI / acceptance review] Compare the actual deliverable with each user requirement, including constraints. Respect explicit limits on running tests.` | vždy, mimo případ níže (pak je nahrazen) |
| `[Czek AI / acceptance review] Verification required before handoff. A prior completion summary is superseded by this tool evidence.` | místo předchozího, když je failed, stale, incomplete nebo empty |
| `A discovery or compile-only command did not execute tests. Its output is not evidence that those tests passed.` | proběhl jen výpis testů |
| `No tests ran in at least one check. Verify the test path, skipped/pending tests, runner configuration and filters. Run the relevant tests if allowed. A zero exit code alone is not evidence of coverage.` | empty |
| `Pending verification: <až 4 příkazy>. Re-run affected checks if permitted before you call this done. An unrelated successful command does not resolve them.` | failed, stale, incomplete nebo empty |
| `<n> check(s) failed without a confirmed clean rerun of the same command. Inspect the failure, fix relevant issues and recheck. Distinguish baseline failures.` | failed |
| `<n> check(s) have incomplete output. Inspect the complete saved output if available, or rerun the relevant bounded check if permitted. Do not treat the preview as clean verification.` | incomplete |
| `<n> successful check(s) predate later edits. Recheck affected behavior.` | stale (`clean` a `rev < edits`) |
| `No recognized clean shell check after the last edit. Use relevant evidence or identify what remains unverified.` | byly edity a žádná čistá kontrola po posledním |
| `If in scope: <rada>` | byly edity, až 3 shody zadání s tabulkou `criteria` (`src/guard/acceptance.mjs:110` «const criteria = [») |
| `Inspect rendered desktop and mobile layouts and exercise the primary interaction when possible. A build alone cannot verify UX.` | `visual` |
| `Open tasks (<n>), quoted data only: <JSON prvních 3, každý max 96 znaků>` | otevřené úkoly |
| `Revisit all <n> list items in the request, including the last one.` | zadání má aspoň 2 odrážky |

Když by zůstaly jen první dva řádky (celkem 2), nic se nepřidá.

Rady `criteria` (regex na zadání → text): `offline|synchroniz|reconnect|bez připojení` → `Check disconnect, concurrent changes and reconnect without silent data loss.`; `ulož|uloz|persist|localstorage|databáz|database` → `Verify a write by reopening and reading it back, including an empty state.`; `formulář|formular|contact form|signup|sign.up` → `Exercise invalid and valid submissions safely with fixtures. Verify the resulting state, not just a success toast.`; `export|importovat|importuj|round.trip` → `Compare a representative exported or imported artifact with the expected data, including Unicode and edge cases.`; `klávesnic|klavesnic|keyboard|accessib|přístupnost` → `Check keyboard-only navigation, focus visibility and recovery after closing overlays.`; `game|hru|hra |bludiště|bludiste` → `Exercise input, a real win or loss, and restart. Verify reset state.` (všechny s příznakem `i`).

### 4.2 `editHints` (tip k neúspěšnému editu)

`src/guard/edit-hint.mjs:124` «export function editHints(messages». Vypnutí `CZEK_EDIT_HINT=0`. Nejdřív `restore`: dřívější tipy (paměť `callID → tip`, nejvýš 500) se vrátí na stejná volání, aby se historie neměnila. Nové tipy jen pro `edit` se stavem `error` v poslední zprávě, bez značky a s chybou odpovídající `/could not find oldstring|oldstring not found|no match found/i` nebo `/found multiple times|multiple matches|more than once/i`. Soubor musí ležet v projektu (po `realpath`), mít nejvýš 256 KiB a nesmí být citlivý (`.env*`, `keys.json`, `credentials.json`, `secrets.json`, soukromé klíče a certifikáty). Tip se připojí za `\n\n` k `error`:

- víc shod (aspoň 2, hledá nejvýš 6): `[Czek AI / edit hint] Found at line(s): <čísla>. Include 2–3 unique surrounding lines in oldString (or set replaceAll: true if intended).`
- nenalezeno, ale `newString` (po `trim` aspoň 12 znaků) už v souboru je: `[Czek AI / edit hint] newString is already in the file (from line <n>) and oldString is not, so this change has been made. Do not repeat it; continue with the next step.`
- jinak nejbližší úsek (skóre aspoň 0,48; okno nejvýš 12 řádků, ukázka s jedním řádkem okolí a nejvýš 1000 znaků, řádky `číslo: text`): `[Czek AI / edit hint] Closest match on disk (<soubor>:<od>-<do>).[ File uses CRLF line endings.] Retry edit with the exact indentation/text below:\n<ukázka>`

### 4.3 Stejný výstup a slepý zápis

`sameOut.see(sid, messages)` si po zkrácení zapamatuje všechny celé výstupy `read`, `read_many`, `bash`, `webfetch`, `skill`, `grep` o délce aspoň 3000 znaků (`src/guard/same-output.mjs:5` «const MIN = 3000;»), nejvýš pro 100 relací. `check` v `tool.execute.after` nahradí totožný nový výstup (nebo prefix staršího, za kterým je jen `<system-reminder>` kratší než 4000 znaků) textem `Unchanged: the result is identical, character for character, to your earlier call "<nástroj a argument, max 120 znaků>", which is still in this conversation in full. Use that one; nothing has changed since. (Repeat the call if you really need the text again.)`. Když model o totéž řekne znovu (klíč nástroj, délka, prvních a posledních 200 znaků), dostane výstup celý. `blind.see(sid, messages)` jen uloží odkaz na zprávy (nejvýš 40 relací) pro kontrolu `write`; obsah nemění.

---

## 5. `experimental.chat.system.transform` (systémový prompt)

Tvar pole `system`: OpenCode 1.19.5 před hookem spojí prompt agenta nebo poskytovatele, prostředí, instrukce (`Instructions from: <cesta>`), MCP instrukce, seznam skills a `user.system` do **jednoho** řetězce (`oc:packages/opencode/src/session/llm/request.ts:57` «const system = [»). Hook tedy dostane pole s jedním prvkem a „přidat položku“ znamená přidat další systémovou zprávu. Po hooku, pokud má pole víc než 2 prvky a první se nezměnil, se prvky od druhého spojí jedním `\n` do jednoho (`oc:packages/opencode/src/session/llm/request.ts:73` «if (system.length > 2 && system[0] === header)»). Když guard první prvek upravil (zkrácení promptu nebo seznamu skills), zůstane každá přidaná položka samostatnou systémovou zprávou.

Základní prompt `default.txt`, který umí `basePromptTrim` zkrátit, dostávají jen modely, jejichž `api.id` nespadá pod jiný prompt (muse, gpt-4, o1, o3, gpt, gemini-, claude, trinity, kimi; `oc:packages/opencode/src/session/system.ts:28` «export function provider(model: Provider.Model)»).

Pořadí kroků (`src/guard/index.mjs:849` «'experimental.chat.system.transform': async (input»):

1. Pokud `output.system` není pole, nebo `isTitleRequest(output.system)`, hook skončí (`src/guard/presets.mjs:89` «export const isTitleRequest = (system) => Array.is»). Regex: `/title generator|generate a (short |brief )?title|thread title/i`.
2. `c55 = isClaude55Plus(input.model.modelID || input.model.id || lastModel...)`. Pokud `c55`, každá položka `system` projde `stripLegacyForClaude55` (`src/guard/index.mjs:852` «if (c55) {»).
3. Pro každou položku, v pořadí: `dropSkillIntro`, potom `compactSkillList` (`src/guard/index.mjs:862` «output.system[i] = dropSkillIntro(output.system[i]»). Pokud není `c55`, potom `basePromptTrim` (`src/guard/index.mjs:866` «if (!c55) {»).
4. Pokud `originNote(sessionID, originsFile)` vrátí text (chat ze jiného počítače), přidá se jako nová položka `system` (`src/guard/index.mjs:877` «const elsewhere = input?.sessionID ? originNote(in»).
   Hned za ním soubory projektu (`filelist.mjs`): `fileLists[sid] = fileList(ctx.directory)` se spočítá při prvním dotazu chatu a dál se nemění, aby začátek dotazu zůstal stejný. Do 80 souborů a 40 složek jde celý strom po složkách, jinak jen první úroveň (nejvýš 100 jmen), prázdná složka větu „It is empty.“; nejvýš 3 500 znaků. Vynechává `node_modules`, `.git`, sestavené složky a jména tajných souborů (`.env`, klíče). V domovské složce a v kořeni disku nic. Důvod: ve 130 měřených bězích šel jeden celý krok z 8 až 20 jen na `glob` nebo `ls`. Vypnutí `CZEK_FILELIST=0` nebo volba `fileList: false`.
5. Pravidla učitele (`src/guard/index.mjs:884` «const t = loadTeacher(teacherFile);»):
   - `on = sessionState ?? t.default`.
   - Bez `t.kitDir`: zapnuto → přidá se položka `# Czek AI teacher rules…` (text v `src/guard/index.mjs:890` «if (on) output.system.push('# Czek AI teacher rule»). Vypnuto nic.
   - S `t.kitDir`: zapnuto → `onBlock(kitDir, projectHasKit)`. Vypnuto → `stripKit` ze všech položek; pokud něco odstraní nebo `st === false`, přidá `OFF_BLOCK`.
6. Preset relace: `presetBlock(p, automatic)` jako nová položka (`src/guard/index.mjs:906` «if (p) output.system.push(presetBlock(p, autoPrese»).
7. Pokud je `canvasDue`, přidá se položka s textem plátna (`src/guard/index.mjs:907` «if (canvasDue.has(input.sessionID)) {»).
8. Kombinace: pro každý přidaný preset (bez primárního) `extraBlock(presets[x], p)` jako nová položka; jména skills z primárního i přidaných presetů se spojí do `names`; pokud `names.size > 0`, připojí se `presetSkillsBlock(names, presetsFile, userSkills, preload === 'full')` řetězcem `'\n\n'` na konec **posledního** prvku pole v tu chvíli (`src/guard/index.mjs:911` «if (input?.sessionID) {»).
9. `outputRules(a, extra, presetsFile)` jako položka (`src/guard/index.mjs:922` «const rules = outputRules(a, extra, opts.presetsFi»).
10. Pokud `c55`, přidá se `CLAUDE_55_PROFILE` (`src/guard/index.mjs:925` «if (c55) output.system.push(CLAUDE_55_PROFILE);»).

Pozice zásahů: položky 2–3 a 5 (`stripKit`) upravují text uvnitř existujících položek; položky 4, 5 (blok učitele), 6–10 přidávají na konec pole.

### Texty a algoritmy systémového promptu

- `basePromptTrim` (`src/guard/baseprompt.mjs:83` «export function basePromptTrim(text) {») se použije jen na prefix přesně známého základního promptu OpenCode v1.19.5. Kontroluje začátek `You are opencode, an interactive CLI tool ` (`baseprompt.mjs:23`) a délku + SHA-256 (`KNOWN_BASES`, `baseprompt.mjs:18–21`): délka 8527 znaků, nebo 2552 znaků. Jinak vrátí text beze změny. Pořadí úprav:
  1. `dropIntro`: smaže od `If the user asks for help` po `# Tone and style\n` (`baseprompt.mjs:64–70`).
  2. Sekce `# Tone and style` (až po `# Proactiveness`) → `COMPACT_TONE` (`baseprompt.mjs:32–37`).
  3. Sekce `# Proactiveness` se smaže (až po `# Following conventions`).
  4. Sekce `# Following conventions` se smaže (až po `# Code style`).
  5. Sekce `# Doing tasks` (až po `# Tool usage policy`) → `COMPACT_DOING` (`baseprompt.mjs:39–44`).
  6. Sekce `# Tool usage policy` (až po `# Code References`) → `COMPACT_TOOLUSE` (`baseprompt.mjs:46–49`). Pokud `CZEK_READ_MANY !== '0'`, přidají se dva řádky: `- Need two or more files, ranges or searches? One read_many call, not one read per message.` a `- Know the changes? Send all edit/write calls together in one message, also several for one file.` (`baseprompt.mjs:94`).
  7. `dropExample` smaže blok `<example>` začínající `user: Where are errors from the client handled?` (`baseprompt.mjs:95`).
  - Vypnutí: `ZDARMA_BASE_PROMPT=0` (`baseprompt.mjs:85`).
  - `COMPACT_DOING` (doslova, odsazení vynecháno):
    - `- Verify the solution with tests; never assume the test framework — check the README or the codebase.`
    - `- After completing a task, run the lint and typecheck commands (e.g. npm run lint, npm run typecheck, ruff) with Bash if they exist; if you cannot find them, ask and offer to write them to AGENTS.md.`
    - `- NEVER commit changes unless the user explicitly asks.`
    - `- <system-reminder> tags in tool results and messages carry reminders — they are NOT user input or tool output.`
  - `COMPACT_TONE` (doslova): první věta `Be concise and direct — answers stay short (CLI), no preamble or postamble.`, poslední věta `If you cannot or will not do something, do not lecture; offer a helpful alternative or keep it to 1-2 sentences.`; celkem 4 řádky, délka cca 330 znaků.
- `presetBlock(p, automatic)` (`src/guard/presets.mjs:77` «export function presetBlock(p, automatic = false)»): text `# czek-ai preset: <name>` + `\n` + věta `The user selected this preset.` (nebo `Czek AI automatically selected this workflow for the current task. Apply only the parts relevant to the latest user request.` při automatickém výběru) + ` ` + `Its guides are listed at the end. ` (jen pokud má preset skills) + `Follow explicit user instructions first. Skills are guides. Perform the work and verify the outcome yourself.` + `\n\n` + plán presetu (`p.plan`, z `presets.json`, délka závisí na plánu).
- `presetSkillsBlock` bez `preload='full'` (`src/guard/presets.mjs:50` «return [»): úvodní věta `Guides available for this preset. Open one with the skill tool only when it would change what you do next; one or two are usually enough. Nothing blocks you from working without them.`, pak řádky `- \`<jméno>\`: <popis> (<cesta>)`. Popis = první věta z `description:` v `SKILL.md`, nejvýš 140 znaků (`presets.mjs:42`). Chybějící skill → řádek `Preset skills unavailable in the installed library: …`. S `full`: celé texty `SKILL.md` (bez frontmatteru) po větě `The complete instructions for the installed preset skills follow.`.
- `extraBlock` (`src/guard/presets.mjs:123` «export function extraBlock(p, primary) {»): u primárního presetu `The user combined the "<primární>" preset with "<přidaný>". Follow both playbooks together; where they conflict, the "<primární>" playbook wins.`; bez primárního `The user added the "<přidaný>" preset to this chat. Follow its playbook below.`; obojí končí `Explicit instructions from the user always win.`
- `outputRules` (`src/guard/presets.mjs:11` «export function outputRules(agent, extras, file =»): věta `User preferences for the final response only. Later rules take priority on conflicts. Keep tool calls unchanged.` a bloky z `output-rules.json` (klíče `*`, přidané agenty, primární agent), oddělené `\n\n`.
- `onBlock` (`src/guard/teacher.mjs:58` «export function onBlock(kitDir, projectHasKit) {») s `projectHasKit = true` (610 znaků): začíná `# Teacher's rules: ON (Agentic Starter Kit)`, končí `Entry commands: /discover-project, /plan-increment, /work-task T-xxx.`. Bez AGENTS.md kitu (1163 znaků) začíná stejně, končí `czek-ai (OpenCode) reads AGENTS.md automatically and offers the entry commands itself.`. Obsahuje cestu `kitDir` a mapování šablon.
- `OFF_BLOCK` (476 znaků, `src/guard/teacher.mjs:69` «export const OFF_BLOCK = '# Teacher\'s rules: OFF\»): začíná `# Teacher's rules: OFF`, končí `Work normally by the user's requests.`.
- `CLAUDE_55_PROFILE` (1457 znaků, `src/guard/claude55.mjs:57` «export const CLAUDE_55_PROFILE = `# Claude 5.5+ pr»): začíná `# Claude 5.5+ profile (czek-ai)`, končí `preserve everything that is not marked for change.`. Má 10 odrážek: jasná gramatika a stručnost; před prvním voláním nástroje jedna věta o plánu, průběžně jen důležité, závěr začíná výsledkem; testy změněného jednou, celá sada jednou na konci, bez benchmarků a opakování; dodat v zadaném rozsahu, ptát se jen když by výklady vedly k jiné práci, ostatní zlepšení jen vyjmenovat; myslet samostatně; subagent jen pro velké nezávislé úkoly, ne pro kontrolu; přednost vestavěných read/edit/glob/grep před `cat`, `sed`, `head`, `tail`, `grep` a paralelní dávky; po nalezení příčiny hned upravit a jednou cíleně ověřit; přiložené snímky a náčrty číst přímo a při změně požadavků zachovat neoznačené.
- `stripLegacyForClaude55` (jen modely Claude 5.5+, `src/guard/claude55.mjs:34` «export function stripLegacyForClaude55(text)»):
  1. Blok od `# Caveman mode: ON by default in czek-ai` po první další řádek začínající jedním `#` a mezerou, jinak po konec řetězce (`src/guard/claude55.mjs:42` «const next = out.replace(/#»). Nadpisy `##` blok neukončují. Caveman je v `instructions` přidán jako poslední (`src/opencode.js:1085` «list.push(cave);») a jeho tělo další nadpis `# ` nemá, takže se s ním z jediného systémového řetězce smaže i všechno za ním, co takový řádek neobsahuje: MCP instrukce, seznam skills a `user.system`.
  2. Každý řádek celého řetězce (i z instrukcí projektu a uživatele), který odpovídá některému vzoru `LEGACY_LINE_PATTERNS`, se vypustí.
  3. Konce řádků se sjednotí na `\n`, tři a víc prázdných řádků na dva a text se ořízne. Položka se přepíše, jen když se něco odstranilo.
- Poznámka o původu `originNote` (`src/guard/origin.mjs:10` «return [»): `NOTE: earlier messages of this conversation were made on ANOTHER computer ("<jméno>", id <id>, <platforma>). You are now on "<zde>" (id <id>). The project folder there was <cesta>. Files, paths, installed programs and running processes mentioned earlier may not exist here. Check before you rely on them.` (cesta jen pokud je známa). Vrací se jen když se `device.id` liší od `CZEK_DEVICE_ID`.

### Seznam skills a popisy nástrojů v promptu
- `dropSkillIntro` (`src/guard/skilllist.mjs:77` «export function dropSkillIntro(text) {») smaže úvodní dva řádky OpenCode `Skills provide specialized instructions and workflows for specific tasks.` + `Use the skill tool to load a skill when a task matches its description.`, jen pokud před katalogem `<available_skills>` stojí přesně tento text a katalog se podaří rozebrat.
- `compactSkillList` (`src/guard/skilllist.mjs:93` «export function compactSkillList(text) {»): katalog se přepíše na úvod `Load one with the skill tool by its name.` a řádky `- <jméno>` (výchozí). Podmínky: tělo katalogu ≥ 6000 znaků (`MIN`), známý formát (`<skill><name>…</name><description>…</description><location>…</location></skill>`), a nová verze je kratší. `ZDARMA_SKILL_LIST=desc` přidá za jméno `: <popis>` zkrácený na 60 znaků (`DESC`), `ZDARMA_SKILL_LIST=full` vypne úpravu.

---

## 6. `experimental.compaction.autocontinue`

`src/guard/index.mjs:934` «'experimental.compaction.autocontinue': async (inp»:
1. `err = JSON.stringify(input.message.error ?? null)`.
2. `seen = true`, pokud `transientSeen` pro relaci je mladší než 120 000 ms (`src/guard/index.mjs:938` «const seen = sid ? Date.now() - (transientSeen.get»).
3. Pokud neplatí `TRANSIENT.test(err)` ani `seen`, hook skončí.
4. Jinak `output.enabled = false` (syntetická zpráva po kompresi se nevpraví), `compactionBlocked[sid] = now`, zápis do logu.

`TRANSIENT = /request too large|tokens per minute|\(tpm\)|retry_after/i` (`src/guard/index.mjs:217` «const TRANSIENT = /request too large|tokens per mi»).

---

## 7. `tool.definition`

`toolDescHook(input, output)` (`src/guard/tooldesc.mjs:129` «export function toolDescHook(input, output) {»):
1. Pokud `ZDARMA_TOOL_SCHEMA !== '0'`, odstraní se klíč `$schema` z `output.parameters` a `output.jsonSchema` (`stripSchema`, `tooldesc.mjs:112–121`).
2. Pokud `ZDARMA_TOOL_DESC === '0'` nebo `description` není řetězec, konec.
3. `s = SHORT[input.toolID]`. Pokud neexistuje, nebo `description` nezačíná `s.marker` (doslovná první věta OpenCode), konec. Popis se tak nahradí jen tehdy, když OpenCode neměnil text.
4. Nahrazení `description` textem `s.text`. U `bash` se připojí řádek `Be aware: OS: …` z původního popisu, pokud existuje (`tooldesc.mjs:133–134`).

Vlastní nástroje `glob` a `grep` pluginu začínají stejnou větou jako vestavěné (`src/guard/search.mjs:202` «'- Fast file pattern matching tool that works», `src/guard/search.mjs:238` «'- Fast content search tool that works with any»), takže jejich popisy se také nahradí a model nedostane jejich větu o vynechaných složkách závislostí (`src/guard/search.mjs:20` «const NOTE = '- Dependency and build folders»).

Nahrazené nástroje a délky nového textu (znaky):

| Nástroj | Marker (první věta OpenCode) | Délka nového textu |
|---|---|---|
| bash | `Executes a given bash command in a persistent shell session` | 1523 |
| compress | `Collapse a range in the conversation into a detailed summary.` | 1404 |
| task | `Launch a new agent to handle complex, multistep tasks autonomously.` | 1027 |
| edit | `Performs exact string replacements in files.` | 700 |
| read | `Read a file or directory from the local filesystem.` | 708 |
| grep | `- Fast content search tool that works with any codebase size` | 409 |
| glob | `- Fast file pattern matching tool that works with any codebase size` | 341 |
| write | `Writes a file to the local filesystem.` | 381 |
| webfetch | `- Fetches content from a specified URL` | 329 |
| skill | `Load a specialized skill when the task at hand matches` | 283 |
| clone_site | `Make a faithful local copy of a live website to use as a design reference` | 890 |

Texty do 700 znaků jsou doslova v kapitole 16.4. Text `bash` obsahuje výzvu `Git: commit/amend/push/PR only when explicitly requested.` a přesměrování `workdir` místo `cd dir && cmd`. Text `read` obsahuje `Lines longer than 2000 characters are truncated.`. Text `task` obsahuje `Do NOT use it when:`.

Kompletní texty jsou ve `SHORT` (`src/guard/tooldesc.mjs:11` «const SHORT = {»).

---

## 8. `tool.execute.before`

Pořadí kroků (`src/guard/index.mjs:952` «'tool.execute.before': (input, output) => hidden(»). Výjimka (`throw`) zastaví volání, OpenCode ji vrátí modelu jako chybu nástroje.

1. `fixArgs(input.tool, output.args)` (`src/guard/args.mjs`, mimo rozsah): opravené argumenty se zapíšou do logu `args`.
2. Pokud `many`: `stepCalls[sid] += 1`.
3. Pokud je relace na `czek-local` a nástroj je `task`, `web_ai`, `brainstorm` nebo `look` → výjimka `CLOUD_BLOCK` (`src/guard/index.mjs:969` «if (localChat(input.sessionID) && CLOUD_TOOLS»).
4. Plátno (jednorázově): pokud je `canvasDue` a `!canvas.reminded`, nástroj je `write`, `edit`, `apply_patch` nebo `site_start`, a cesta končí na `.html/.htm/.css/.scss/.tsx/.jsx/.vue/.svelte/.astro` (u `site_start` vždy), nastaví `reminded = true` a vyhodí výjimku s textem `Before coding, use design draft with desktop and mobile boards…` (`src/guard/index.mjs:973` «const canvas = canvasDue.get(input.sessionID);»). Při druhém pokusu se pokračuje.
5. `compilerEdit = autoCheck !== false && ^(edit|write|multiedit)$` a `compilerTurn = broken.turn(sid)` (`src/guard/index.mjs:980` «const compilerEdit = opts.autoCheck !== false && /»).
6. Pro `edit` s povoleným `CZEK_EDIT_FIX`: `fixEdit(args, dir)` (`src/guard/edit-fix.mjs`, mimo rozsah) může dosadit `oldString` podle souboru (zapíše log `edit-fix`, `index.mjs:772–773`).
7. `pending` uloží `args`, `compilerTurn`, `editFix` pod klíč `JSON.stringify([sessionID, callID])`, max 200 (`src/guard/index.mjs:986` «const pendingCall = { args: output.args, compilerT»).
8. `bash` s `wholeDisk(command)` → výjimka `WHOLE_DISK_NOTE` (`src/guard/index.mjs:991` «if (input.tool === 'bash' && wholeDisk(output.args»).
9. `bash` s `wideKill(command, userSaid)` → výjimka `wideKillNote(killed)` (`src/guard/index.mjs:992` «const killed = input.tool === 'bash' && wideKill(o»).
10. `g.widen(tool, args)`: příkaz s uříznutým výstupem (typicky `… | head -5`) se přepíše na rozšířený (`src/guard/index.mjs:1000` «if (g.widen(input.tool, output.args)) {», `guard-core.mjs`, mimo rozsah).
11. `bash` s příkazem odpovídajícím regexu `BUILD` a `timeout` < 600 000 ms (nebo chybějícím, `Number(undefined)` je NaN): `timeout = 600000` (`src/guard/index.mjs:1046` «if (input.tool === 'bash' && typeof output.args?.c»).
12. `msg = g.before(tool, args)`. Pokud `msg`, zapíše se log `block`, případně `breakLoop` (když `g.loopVerdict()` vrátí verdikt), a vyhodí se `msg` (`src/guard/index.mjs:1013` «const msg = g.before(input.tool, output.args);»).
13. `write`, pokud `CZEK_BLIND_WRITE !== '0'`: `blind.check(sid, args, dir)`. `block` → výjimka; `backup` → `pendingCall.backup` a původní soubor se uloží stranou (`src/guard/index.mjs:1023` «if (blind && input.tool === 'write') {», `blind-write.mjs`, mimo rozsah).
14. Zástupný komentář (`omission(tool, args, dir)`, `src/guard/index.mjs:1029` «if (opts.lazy !== false) {»): pokud je `line`, zvýší se počítadlo `omitBlocks` pro `sid|soubor`. Pro pokusy 1 a 2 vyhodí výjimku `OMIT_TEXT`. Od 3. pokusu se pustí (`omission-pass`).
15. `bash`: pokud `backgroundize(command, { session, cwd })` vrátí `bg`, příkaz se přepíše na spuštění na pozadí s logem, zapíše se `lastApp` (`src/guard/index.mjs:1046` «if (input.tool === 'bash' && typeof output.args?.c»). Jinak `releaseLocks(command)` může před příkazem ukončit appky spuštěné v relaci (`src/guard/index.mjs:1060` «const rl = releaseLocks(orig, { session: input.ses»). Příkazy `build|cargo|cp|copy|mv|move|Copy-Item|electron-builder|dist` nejdřív uvolní prohlížečovou appku (`src/guard/index.mjs:1048` «if (releaseBrowserApp && /\b(?:build|cargo|cp|copy»).

Vestavěná výjimka `OMIT_TEXT(tool, line)`: `czek-ai blocked this <tool>: it writes a placeholder instead of code ("<řádek, max 120 znaků>"), which would delete or skip real code. Send the real code: write out every line, or use edit with only the lines you change (no "rest of the code" comments).` (`src/guard/lazy.mjs:70` «export const OMIT_TEXT = (tool, line) => `czek-ai», 249 znaků).

---

## 9. `tool.execute.after`

Pořadí kroků (`src/guard/index.mjs:1080` «'tool.execute.after': (input, output) => hidden(»). Úpravy se skládají: `note` je text připojený k `output.output` na konci kroku (`appendGuardNote`).

1. `before = pending[key]`, `args = input.args ?? before.args`. `compilerTurn` se bere z `before`, nebo z `broken.turn` pokud `before` chybí a `compilerBeforeSeen` je false (`src/guard/index.mjs:1088` «const compilerTurn = opts.autoCheck !== false && /»).
2. `design` při aktivním plátně (`src/guard/index.mjs:1097` «if (input.tool === 'design' && canvasDue.has(input»): při chybě plátna (`canvas is not available`, `the canvas did not start`, `FigCraft could not be downloaded`, `the czek-ai OpenCode window is not open`) se `canvasDue` smaže. Akce `status` přidá `\nWeb Design: status is read-only. Next use design draft (or design with action html) for a blank desktop and mobile concept, or design batch in the matching existing file.` k výstupu. Úspěšný `draft`, `html` (s `htmlBoardsReady`), nebo `run`/`batch` s `node.create|set|update` zruší `canvasDue`.
3. `short = g.shrink(tool, args, output.output)`: pokud není `null`, `output.output = short` (`src/guard/index.mjs:1114` «const short = g.shrink(input.tool, args, output.ou», `guard-core.mjs`, mimo rozsah).
4. `shellMeta` pro `bash`: `exit` a `truncated` z metadat (`src/guard/index.mjs:1116` «const shellMeta = input.tool === 'bash' ? {»).
5. `bg`: pokud `before.background` odpovídá aktuálnímu příkazu a `workdir` (`src/guard/index.mjs:1123` «const bg = input.tool === 'bash' && before?.backgr»).
6. `note = g.after(tool, args, output.output, { widened, shellMeta, backgroundLaunch })` (`src/guard/index.mjs:1126` «let note = g.after(input.tool, args, output.output», `guard-core.mjs`, mimo rozsah). U `bg` se z výstupu vezme název `.exe` (`Running \`…\.exe`) a připojí se `bg.note`.
7. Kontrola po úpravě (`write|edit|multiedit` s cestou, `autoCheck !== false`, `src/guard/index.mjs:1138` «if (opts.autoCheck !== false && /^(edit|write|mult»):
   - Pro `.html`/`.htm` (`/\.x?html?$/i`) a `browser !== false`: `inspectPage({ url, root, file, tool })` (`src/guard/browser…`, mimo rozsah) přidá audit k výstupu.
   - `checked = broken.current(...) ? await autoCheck(abs, { structured: true, owner, ownerCurrent }) : { text: '', errors: null }`. Chyba = log `autocheck-error`.
   - `rep` = `checked.text`, pokud je kontrola stále aktuální, jinak `czek-guard: the inline check belongs to a previous or unverified request, not verification of the current task.`. Připojí se jako poznámka.
8. Desktop (`desk`, `src/guard/index.mjs:1157` «if (desk) {»): u `read|edit|write|multiedit` poznámky `hintNote`, `dragNote`, `portNote` (jednou za chat, klíč `sid + kind`), u `look` a `browser` stav `desk.turn`. U `bash` s `before.startedAt`: `desk.builds.after(...)` (pomalé sestavení) a `startNote`.
9. `footYearCheck({ tool, file, session, seen })` (`src/guard/footyear.mjs`, mimo rozsah): poznámka o zastaralém roce v patičce, jednou na relaci a soubor (`src/guard/index.mjs:1181` «if (opts.footYear !== false && file) {»).
10. Zkrácení výpisu: `bash` → `shapeShell(output, command)` (`src/guard/index.mjs:1192` «const shaped = shapeShell(output.output, args?.com»), `edit|multiedit` → `output.output += editResult(metadata.diff, file)` (`src/guard/index.mjs:1194` «} else if (/^(edit|multiedit)$/.test(input.tool))»).
11. `again = sameOut.check(sid, tool, output)`: pokud výstup je totožný s obsahem, který už je v dotazu celý, nahradí se odkazem (`src/guard/index.mjs:1196` «const again = sameOut?.check(input.sessionID, inpu»).
12. Počítadla: `streak` = počet po sobě jdoucích `readOnly` kroků (jediné čtení); počítá se jen při `many`, zaregistrovaném `read_many` a když tahle zpráva zavolala nejvýš jeden nástroj (`stepCalls <= 1`). Při `streak % 3 === 0` připojí `STREAK_NOTE(streak)` a vynuluje `readStreak` (`src/guard/index.mjs:1199` «const before3 = stepCalls.get(input.sessionID) > 1»). `edits` = počet po sobě jdoucích jediných úprav; při `edits % 3 === 2` připojí `EDIT_STREAK_NOTE(edits)` (`src/guard/index.mjs:1205` «const edits = many && isEdit(input.tool) ? Math.ma»).
13. `before.backup`: `The previous version was saved as <cesta>. Tell the user that the old file was replaced and where the copy is.` (`src/guard/index.mjs:1229` «if (before?.backup) note = appendGuardNote(note, `»).
14. `before.editFix` pro `edit`: připojí se text opravy (`src/guard/index.mjs:1230` «if (before?.editFix && input.tool === 'edit') note»).
15. `output.output += note` (`src/guard/index.mjs:1233` «if (note && typeof output.output === 'string') out»).

Formát poznámky `appendGuardNote(note, text)` (`src/guard/index.mjs:110` «function appendGuardNote(note, text) {»): pokud `note` končí `\n</system-reminder>`, text se vloží před koncovou značku; jinak se připojí `\n\n<system-reminder>\n` + text + `\n</system-reminder>`.

---

## 10. `event`

Hook přijímá události OpenCode. Čtyři typy:

### 10.1 `message.updated` (`src/guard/index.mjs:1239` «if (event?.type === 'message.updated') {»)
- `MessageAbortedError` u asistenta, pokud je relace ve smyčce `/ralph` a zastavil ji uživatel → smyčka se ruší (`src/guard/index.mjs:1243` «if (m?.role === 'assistant' && m.error?.name === '»).
- Selhání Zen (providerID `opencode`, chyba, ne `MessageAbortedError` a ne ruční zastavení) → `zenFail[sid]` (max 200 položek). Při chybě se `nativeTiers.failed` (`src/guard/index.mjs:1248` «if (m?.role === 'assistant' && m.sessionID && m.pr»).
- Úspěšný krok (`finish` bez `error`) smaže `resumeCount`. U Zen s route se zavolá `nativeTiers.ok` (`src/guard/index.mjs:1257` «if (m?.role === 'assistant' && m.sessionID && m.fi»).
- `lastAsst[sid] = { id, finish, providerID, modelID, agent: m.mode, summary, stalled: /stream_stalled/, toolval: TOOLVAL.test(error) }` (`src/guard/index.mjs:1267` «if (m?.role === 'assistant' && m.sessionID) lastAs»).
- Dočasný limit (`TRANSIENT`, ne `ContextOverflowError`) → log `rate-limit` (`src/guard/index.mjs:1271` «if (m?.role === 'assistant' && m.sessionID && m.er»).
- Jinak chyba s providerID/modelID a `OVERFLOW.test(error)` → `toCompact[sid]` (zkrácení kontextu po idle, `src/guard/index.mjs:1273` «} else if (m?.role === 'assistant' && m.error && m»).
- Asistent bez `summary` smaže `compactionBlocked` (`src/guard/index.mjs:1279` «if (m?.role === 'assistant' && !m.summary && m.ses»).

### 10.2 `session.error` (`src/guard/index.mjs:1284` «if (event?.type === 'session.error') {»)
- `TRANSIENT` → `transientSeen[sid] = now` (okno 120 s).
- `TOOLVAL` → `toolvalSeen[sid] = now` (okno 120 s).

### 10.3 `session.status` (`src/guard/index.mjs:1298` «if (event?.type === 'session.status') {»)

Při `busy` se spustí `armZenWatch` (`src/guard/index.mjs:1301` «if (st?.type === 'busy') armZenWatch(id);»). Zen watchdog: 180 000 ms bez nástroje → `nativeTiers.slow(modelID, 180000)`, zápis do `zenFail` (`Zen model <model> exceeded 180s step limit`) a `session.abort` (`src/guard/index.mjs:278` «w.timer = setTimeout(async () => {»).

**`idle`** (`src/guard/index.mjs:1303` «// relace zastavená kvůli smyčce → jen naše výzva,»):
1. Pokud `loopNudge[sid]` existuje → `sendLoopNudge` (text `LOOP_TEXT`) a konec (`src/guard/index.mjs:1304` «if (st?.type === 'idle' && loopNudge.has(id)) { ab»).
2. Jinak `la = lastAsst[sid]` (smaže se). Pořadí prvního platného větve:
   a. `zenWhy` a ne `overflowIdle` → `autoContinue(..., 'zen')` s modelem z `route.fallback` nebo `ZEN_FALLBACK` (`opencode-omniroute` / `zdarma-max`, `src/guard/index.mjs:258` «const ZEN_FALLBACK = opts.zenFallback || { provide»).
   b. `la.finish === 'length'` → `autoContinue(id, la)` (`why = 'length'`, text `CONTINUE_TEXT`).
   c. `la.stalled` → `'stalled'`.
   d. `la.toolval` nebo `toolvalSeen` mladší než 120 s → `'toolval'` (`src/guard/index.mjs:1322` «else if ((la?.toolval || Date.now() - (toolvalSeen»).
   e. `la.finish === 'stop'` a ne `overflowIdle`: vnitřní řetěz (první shoda vyhrává):
      - `rescue`: text je stránka vypsaná do chatu, `ask.action`, ne `tool`, ne `saved`, agent ne `plan`, existuje `ctx.directory` → `saveReply` (`rescue.mjs`, uloží do nového souboru), `autoContinue(..., 'rescue')`.
      - `tooltext`: `TOOL_AS_TEXT.test(text)`.
      - `ralph`: smyčka `/ralph` → `ralphNext` (`ralph.mjs`, mimo rozsah).
      - `promised`: `ask.action && !ask.tool && !ask.sent && agent !== 'plan' && PROMISE.test(text) && !REFUSE.test(text) && !/\?\s*$/`.
      - `start`: `ask.action && !ask.wrote && !ask.plan && !ask.startSent && !summary && agent !== 'plan' && opts.asksToStart !== false && asksToStart(text)`.
      - `announced`: `ask.tool && agent !== 'plan' && announcesNext(text)` (`announcesNext` z `guard-core.mjs`, mimo rozsah).
      - `lazy`: `lazyEnding(text)` vrátí frázi, `ask.action && !ask.lazySent && agent !== 'plan' && !summary`.
      - `broken`: `broken.count(id) > 0` a text nekončí `?`.
   f. Pokud žádná větev neodeslala (počet `continued` se nezměnil), není `ralph`, `summary`, `plan` a text nekončí `?`: pokud `desk.turn.due(...)` vrátí text → `'desktop'`; jinak `finishWeb(id, la)` (kontrola webu, `webcheck.mjs`, mimo rozsah, max `MAX_ROUNDS`).
3. Pokud `compactionBlocked[sid]` je mladší než 600 000 ms a není `overflowIdle` a počet `continued` se nezměnil → `autoContinue(..., 'compaction')` (`src/guard/index.mjs:1369` «const cb = compactionBlocked.get(id);»).
4. `partsOf` se smaže (`src/guard/index.mjs:1304` «partsOf.delete(id);»).
5. Pokud `toCompact[sid]`: nejvýše 2× za 600 000 ms `session.summarize({ auto: true })` po 300 ms (`src/guard/index.mjs:1376` «if (st?.type === 'idle' && toCompact.has(id)) {»).

**`retry`** (`src/guard/index.mjs:1388` «if (st?.type !== 'retry') { if (st?.type === 'idle»): po `st.type === 'retry'`:
- `Zen` (providerID `opencode`, ještě ne `zenAborted`) → `zenAborted` a `session.abort`. Pokračuje se přes `route.fallback` nebo `ZEN_FALLBACK` (`src/guard/index.mjs:1390` «if (id && lastAsst.get(id)?.providerID === 'openco»).
- `paidEmpty` (regex `/token quota is not enough|czek_paid_balance|…/`) → `abort`, bez opakování (`src/guard/index.mjs:1400` «const paidEmpty = /token quota is not enough|czek_»).
- `maxRetries > 0 && st.attempt >= maxRetries` (výchozí 3) → `abort` a `scheduleRetryResume(id, st.message)` (`src/guard/index.mjs:1407` «if (maxRetries > 0 && st.attempt >= maxRetries &&»). Čekání `[5, 30, 90, 240]` s, pokračování textem `RESUME_TEXT` (`src/guard/index.mjs:299` «const RESUME_TEXT = (why) => `The previous attempt», `:241`, `:252–258`). Počet pokusů nejvýš `resumeWaits.length`.

### 10.4 `message.part.updated` (`src/guard/index.mjs:1415` «if (event?.type !== 'message.part.updated') return»)
- Pro `text`, `reasoning`, `tool` se uloží do `partsOf[sid]` (text až `-300000` znaků, uvažování `-4000`). U `tool` se nastaví `rec.tool = true`; u dokončeného `WRITES` nastaví `ask.wrote = true` (`src/guard/index.mjs:1423` «if (p.type === 'tool') { rec.tool = true; for (const a»).
- Stav Zen watchdogu (`zenWatch`): `running` ruší časovač; `completed|error` znovu ho nastaví (`src/guard/index.mjs:1427` «if (p?.sessionID && p.type === 'tool' && p.callID)»).
- Chyba nástroje (`state.status === 'error'`, jednou na `callID`): `guardOf(...).fail(tool, args, error)` (`src/guard/index.mjs:1446` «if (!p || p.type !== 'tool' || p.state?.status !==»).

### Jednotné texty výzev (`autoContinue`, `src/guard/index.mjs:428` «const autoContinue = (id, la, why = 'length') => {»)

Limity `autoContinue`: nejvýš 2× za 600 000 ms na relaci (`src/guard/index.mjs:433` «if (recent.length >= 2) { glog('continue-skip', `a», `recent.length >= 2`). Navíc:
- `broken`: nejvýš 3× za hodinu (`src/guard/index.mjs:436` «if (hour.length >= 3) { glog('continue-skip', `pok»).
- `toolval`: nejvýš 2× za hodinu (`src/guard/index.mjs:446` «if (hour.length >= 2) { glog('continue-skip', `pok»), a duplikát do 2000 ms se přeskočí (`src/guard/index.mjs:444` «if (all.length && now - all[all.length - 1] < 2000»).

Výzva se odešle `setTimeout(…, 300)` přes `sendPrompt` (`promptAsync`), který při chybě spojení (ECONNRESET apod.) opakuje až 3× s pauzou 250 × (n+1) ms (`src/guard/index.mjs:146` «const sendPrompt = async (o) => { const m = saidModel»). Text je v `guardSent` (poslední 4 položky za 600 000 ms) a model je `{providerID, modelID}` z relace (`src/guard/index.mjs:464` «// zprávu, kterou guard sám odesílá, si zapamatuj:»).

Začátky textů (celá doslovná znění jsou v kapitole 16.1):

| Důvod (`why`) | Konstanta | Začátek textu | Řádek |
|---|---|---|---|
| `length` | `CONTINUE_TEXT` | `Your previous reply was cut off at the output token limit. Continue exactly where you stopped.` | `src/guard/index.mjs:241` «const CONTINUE_TEXT = 'Your previous reply was cut» |
| `promised` | `PROMISED_TEXT` | `You answered as if the task was done (or showed code in the chat), but you did not call any tool, so nothing was created or changed in the project.` | `src/guard/index.mjs:335` «const PROMISED_TEXT = 'You answered as if the task» |
| `announced` | `ANNOUNCED_TEXT` | `You announced the next step but ended your reply without calling a tool, so the task stopped unfinished.` | `src/guard/index.mjs:336` «const ANNOUNCED_TEXT = 'You announced the next ste» |
| `start` | `START_TEXT` (`user-signals.mjs:44`) | `You ended with a question about starting, but the user has already asked for this work, so you have their go-ahead.` | — |
| `lazy` | `LAZY_TEXT(phrase)` (`lazy.mjs:92`) | `You left part of the task undone ("<fráze, max 80 znaků>"). Finish all of it now with your tools…` | — |
| `tooltext` | `TOOLTEXT_TEXT` | `Your previous reply wrote a tool call as plain text (for example <tool_call>...), so nothing was executed` | `src/guard/index.mjs:247` «const TOOLTEXT_TEXT = 'Your previous reply wrote a» |
| `broken` | `BROKEN_TEXT(n)` | `The previous attempt failed verification: confirmed compiler checks reported <n> error(s)…` | `src/guard/index.mjs:328` «const BROKEN_TEXT = (n) => `The previous attempt f» |
| `stalled` | `STALLED_TEXT` | `The model stopped responding in the middle of your previous step, so that step was cancelled.` | `src/guard/index.mjs:321` «const STALLED_TEXT = 'The model stopped responding» |
| `toolval` | `TOOLVAL_TEXT` | `Your previous tool call was rejected by validation before it ran` | `src/guard/index.mjs:327` «const TOOLVAL_TEXT = 'Your previous tool call was» |
| `compaction` | `COMPACTION_TEXT` | `The conversation was compacted after a temporary provider rate limit (this was not a context overflow and no media was removed).` | `src/guard/index.mjs:324` «const COMPACTION_TEXT = 'The conversation was comp» |
| `zen` | `ZEN_TEXT(why, target)` | `The previous model (a free OpenCode Zen model) stopped: <důvod>. czek-ai continued this chat through <model>.` | `src/guard/index.mjs:295` «const ZEN_TEXT = (why, target) => `The previous mo» |
| `rescue` | `rescueText(savedAs)` | text skládá `src/guard/rescue.mjs`, viz `08-guard-nastroje.md` | `src/guard/index.mjs:463` «const text = why === 'rescue' ? rescueText(» |
| `desktop` | `la.deskText` (`desktop.mjs`) | mimo rozsah | — |
| `loop` | `LOOP_TEXT(tool, what)` | `czek-ai stopped a loop: you kept calling <tool> (<co>) after it was blocked, so nothing new happened. Do not call it again.` | `src/guard/index.mjs:473` «const LOOP_TEXT = (tool, what) => `${LOOP_PREFIX}:» |
| (retry) | `RESUME_TEXT(why)` | `The previous attempt failed because the model provider was overloaded or out of quota (<důvod, max 160 znaků>).` | `src/guard/index.mjs:299` «const RESUME_TEXT = (why) => `The previous attempt» |

`LOOP_TEXT` a výzva smyčky se pošle, když se stejný nástroj opakuje i po zablokování (`loopVerdict() === 'nudge'`). Pokud `loopVerdict` není `nudge`, relace se jen zastaví (`src/guard/index.mjs:486` «const breakLoop = (id, verdict, tool, args) => {»).

---

## 11. Moduly, které mění obsah

### 11.1 `task-kind.cjs` a `task-kinds.json`
- Načtení `task-kinds.json` (`src/guard/task-kind.cjs:6` «const spec = require('./task-kinds.json');»). Pravidlo se přijme, jen pokud má `id`, `skill`, `re` (řetězec) a regex neprojde prázdný řetězec (`src/guard/task-kind.cjs:11` «if (!kind?.id || !kind.skill || typeof kind.re !==»). Vadné pravidlo se přeskočí s varováním.
- `plain(s)` = prvních 4000 znaků, NFD, bez diakritiky, malá písmena (`src/guard/task-kind.cjs:24` «const plain = s => String(s || '').slice(0, 4000).»).
- `taskKind(text)` (`src/guard/task-kind.cjs:34` «function taskKind(text) {»):
  1. `t = plain(text)`. Pokud je prázdný, nebo `question.test(t)`, nebo `isInternalPrompt(text)` → `null`.
  2. Pro každé pravidlo v pořadí z JSON: `i = t.search(k.re)`. Pokud `i < 0`, nebo `k.early && i > k.early`, přeskočit (`src/guard/task-kind.cjs:40` «if (i < 0 || (k.early && i > k.early)) continue;»).
  3. `pos = k.early ? -1 : i` (`src/guard/task-kind.cjs:41` «const pos = k.early ? -1 : i; // „oprav…“ na začát»). Vyhrává nejmenší `pos`; při shodě první v pořadí (`pos < at`).
  4. Výsledek `{ id, preset, skill }` nebo `null`.
- `isQuestion(text)`: `question` = `/^\s*(?:(?:please|prosim)[,\s]+)?(?:co|jak|proc|kdo|kdy|kde|kolik|ktery|ktera|ktere|vysvetli(?:te)?|what|how|why|who|when|where|which|is|are|does|explain|can you explain)\b/` (`src/guard/task-kind.cjs:25` «const question = /^\s*(?:(?:please|prosim)[,\s]+)?»).
- Pravidla v `task-kinds.json` (pořadí = priorita; `early` = počet znaků od začátku, do kterého se shoda počítá jako první):

| id | preset | skill | early | Zdroj |
|---|---|---|---|---|
| bugfix | bugfix | code | 60 | `src/guard/task-kinds.json:4` «"early": 60,» |
| reverse | architecture | reverse | — | `src/guard/task-kinds.json:5` «{ "id": "reverse", "preset": "architecture", "skil» |
| cad | null | cad | — | `src/guard/task-kinds.json:6` «{ "id": "cad", "preset": null, "skill": "cad", "re» |
| organic | null | organic | — | `src/guard/task-kinds.json:7` «{ "id": "organic", "preset": null, "skill": "organ» |
| model3d | game-3d | model3d | — | `src/guard/task-kinds.json:8` «{ "id": "model3d", "preset": "game-3d", "skill": "» |
| game | game-3d | game | — | `src/guard/task-kinds.json:9` «{ "id": "game", "preset": "game-3d", "skill": "gam» |
| design | ui-design | web | — | `src/guard/task-kinds.json:10` «{ "id": "design", "preset": "ui-design", "skill":» |
| writing | null | writing | — | `src/guard/task-kinds.json:11` «{ "id": "writing", "preset": null, "skill": "writi» |
| image | null | image | — | `src/guard/task-kinds.json:12` «{ "id": "image", "preset": null, "skill": "image",» |
| school | school | code | — | `src/guard/task-kinds.json:13` «{ "id": "school", "preset": "school", "skill": "co» |
| refactor | refactor | code | — | `src/guard/task-kinds.json:14` «{ "id": "refactor", "preset": "refactor", "skill":» |
| backend | backend | code | — | `src/guard/task-kinds.json:15` «{ "id": "backend", "preset": "backend", "skill": "» |
| app | web-app | code | — | `src/guard/task-kinds.json:16` «{ "id": "app", "preset": "web-app", "skill": "code» |
| web | web-design | web | — | `src/guard/task-kinds.json:17` «{ "id": "web", "preset": "web-design", "skill": "w» |

Regexy jsou doslova v `task-kinds.json` (kapitola 15 je neopakuje).

- Výsledek se používá v `chat.message` (`src/guard/index.mjs:676` «const request = fresh ? taskKind(said) : null;», `:521`, `:539`, `:627`). Pro agenta `build` se z něj vybere automatický preset (`request.preset`).

### 11.2 `task-kind.mjs`
Jen předává funkce z `.cjs` (`src/guard/task-kind.mjs:2` «import classifier from './task-kind.cjs';»). Kvůli ESM.

### 11.3 `user-signals.mjs`
- `asksToStart(text)` (`src/guard/user-signals.mjs:36` «export function asksToStart(text) {»): posledních 420 znaků (`tail`). Poslední znak musí být `?` (s volitelnými uzavíracími znaky). Z posledních dvou vět s písmenem se sestaví `last`. Vrací `START.test(last) && !USERS_CALL.test(last)`.
- `repeatedComplaint(text)` (`src/guard/user-signals.mjs:55` «export function repeatedComplaint(text) {»): text max 1500 znaků a `FED_UP.test(t) || (STILL.test(t) && BAD.test(t))`.
- `complaintNote` (`src/guard/user-signals.mjs:65` «export function complaintNote({ claim = '', earlie») vrací poznámku (827 znaků). Začíná `czek-ai: the user says that the previous attempt did not fix this, so your picture of the cause is wrong somewhere.` a končí `If you could not check it, say so instead of calling it done.`. Obsahuje předchozí konec odpovědi (`claim`, max 300 znaků), až 3 dřívější zprávy uživatele (`earlier`, každá max 220 znaků) a kontrolní kroky (`look`, `browser`, nebo `app` s `browser open app="…"`).

### 11.4 `keep-request.mjs`
Vrací zadání uživatele místo věty „Continue…“ po zkrácení historie (kapitola 4, krok 2).
- `continueIndex(messages)`: od konce hledá zprávu `user` s částí `synthetic` a textem začínajícím `Continue if you have next steps` (`src/guard/keep-request.mjs:9` «const CONTINUE = /^Continue if you have next steps», `:21–27`).
- `lastRequest(all, contId, { isInternal, isContinuation })` (`src/guard/keep-request.mjs:33` «export function lastRequest(all, contId, { isInter»): prochází historii zpět, přeskočí interní výzvy a prázdné zprávy. Holé „pokračuj“ (`isContinuation`) uloží jen do `nudge` a pokračuje dál. Vrátí `{ id, text, files, nudge, note }`.
- `putBack(messages, i, req)` (`src/guard/keep-request.mjs:48` «export function putBack(messages, i, req) {»): pokud je zpráva s `req.id` ještě v `messages`, nic. Jinak se text části „Continue…“ nahradí tímto textem: `Continue if you have next steps: the earlier conversation was shortened to the summary above, and the user's latest message is repeated here word for word so that nothing is lost.` + (u příloh `The image they attached to it is attached here again.` nebo `The N files they attached to it are attached here again.`) + `Carry on with it now. The summary says what is already done, so do not start over; ask the user only if something essential is missing.` + `The user's latest message:\n<text>` + (pokud je `nudge`) `After that they only wrote: "<nudge, max 200 znaků>"` + poznámka uložená u zprávy. Přílohy se přidají jako `file` části (`image/*` nebo `application/pdf`, max 6).
- `clip(req.text, MAX_TEXT)` ořeže text nad 6000 znaků: první 4000 znaků + `\n…\n` + posledních 2000 znaků (`src/guard/keep-request.mjs:18` «const clip = (s, n) => (s.length <= n ? s : `${s.s», `:57`).
- `keepRequest(history, tests)` (`src/guard/keep-request.mjs:68` «export function keepRequest(history, tests) {»): cache `found` (max 50 položek) podle id zprávy „Continue…“. Historie se čte jen jednou na id, a když není dostupná (`null`), vrátí se bez změny a zkusí se to v dalším kroku.

### 11.5 `trim.mjs`
Zkracování starých výstupů nástrojů a úvah. Pořadí v `messages.transform` (kapitola 4, krok 7).

- Hranice `trimCut(messages, high = 80000, low = 24000)` (`src/guard/trim.mjs:35` «export function trimCut(messages, high = HIGH_CHAR»):
  1. Pro každou zprávu `size[i]` = součet `weight(part)` a `tools[i]` = počet vážených částí `tool`.
  2. `weight(part)`: u `reasoning` délka textu, pokud je delší než 1200 znaků a není podepsaný (`signed` = `metadata` obsahuje `signature|redacted|encrypted`). U `tool` ve stavu `completed` s textovým `output` součet délky `output` a `INPUT_KEYS` (`content`, `html`, `newString`, `oldString`, `patchText`, `commands`) (`src/guard/trim.mjs:27` «const weight = (p) => {»). Části už zkrácené (`time.compacted`) mají 0.
  3. `sum += size[i]`, `count += tools[i]`. Pokud `size[i] === 0` nebo `sum <= 80000`, pokračovat.
  4. Jinak posouvat hranici `cut` (starší zprávy se budou zkracovat, nic se nemaže): `while (cut < i && sum > 24000 && (count - tools[cut] >= 4 || sum > 60000))` odečíst `size[cut]` od `sum` a `tools[cut]` od `count`, zvýšit `cut`.
  5. Vrátí `cut`: zprávy s indexem menším než `cut` jsou staré.
- Dávkové zkracování: `batching(budget)` = `budget === undefined && !ZDARMA_TRIM_CHARS && CZEK_TRIM_BATCH !== '0'` (`src/guard/trim.mjs:49` «const batching = (budget) => budget === undefined»). Pokud platí, `edge = cut ?? trimCut(messages)`. Zkracují se jen výstupy se `i < edge`. Pokud neplatí, používá se klouzavé okno: `budget = ZDARMA_TRIM_CHARS || 24000`, posledních 4 výstupů (`KEEP_LAST`) zůstává celých a zkrací se vše za `used > budget`.
- `trimToolOutputs(messages, budget, { isInternal, cut })` (`src/guard/trim.mjs:127` «export function trimToolOutputs(messages, budget,»):
  - `allowance = min(8192, floor(budget / 4))`, ve výchozím stavu 6000 znaků **dohromady** pro nejvýš 2 aktivní skills. Aktivní = nejnovější výstup `skill` daného jména za posledním zadáním uživatele (hranicí je i zpráva s přílohou), s `metadata.name` rovným jménu, bez `truncated` a příloh, ve tvaru `<skill_content name="<jméno>">` … `</skill_content>`.
  - Zkrací se jen nástroje z `TRIMMABLE` (`read`, `read_many`, `bash`, `grep`, `glob`, `list`, `webfetch`, `websearch`, `browser`, `browser_js`, `design`, `look`, `clone_site`, `brainstorm`, `css_inspect`, `css_find`, `css_conditions`) a `skill` (pokud `ZDARMA_TRIM_SKILL !== '0'`).
  - Výstup delší než 1000 znaků (`SHORT`) se nahradí: `bash` → `terminalExcerpt` (prvních 120 znaků + `\n…\n` + posledních 177 znaků, celkem 300 i s oddělovačem); ostatní → prvních 300 znaků (`HEAD`). Pak `\n… [older <tool> output trimmed to save context: <N> characters. Run the tool again if you need the rest.]`. Výstup `skill` s `metadata.truncated` dostane jinou větu a případně footer s cestou ke spoolu (`skillRecoveryFooter`).
  - Vstupy (`content`, `html`, `newString`, `oldString`, `patchText`, `commands`) delší než 1000 znaků: prvních 300 znaků + `\n… [older <tool> input.<klíč> trimmed: <N> characters.]`. Platí pro každý dokončený nástroj za hranicí, i pro ty mimo `TRIMMABLE` (`write`, `edit` …) (`src/guard/trim.mjs:178` «const inTrim = trimInput(p, true);»).
  - Zkrácený výstup přijde i o přílohy: `attachments: []` (`src/guard/trim.mjs:174` «nextState = { ...nextState, output: note»).
  - Přesný text u `skill` s `metadata.truncated`: místo `Run the tool again if you need the rest.` je `The original skill output was already truncated.`; obnovovací patička (cesta na `…/tool-output/tool_<id>`) se zachová jen ve dvou přesně známých tvarech OpenCode (`src/guard/trim.mjs:86` «function skillRecoveryFooter(p, out)»).
- `trimReasoning(messages, { cut })` (`src/guard/trim.mjs:196` «export function trimReasoning(messages, { cut = nu»): úvahy delší než 1200 znaků, ne podepsané, v části `i < edge` (nebo mimo posledních 8 úvah v klouzavém okně) se zkrátí na prvních 600 znaků + ` …`. Prázdné se nikdy nevytvoří (`REASON_HEAD`).
- Vypínače: `ZDARMA_TRIM=0` (celé), `ZDARMA_TRIM_REASONING=0` (úvahy), `ZDARMA_TRIM_SKILL=0` (skills), `CZEK_TRIM_BATCH=0` (klouzavé okno), `ZDARMA_TRIM_CHARS` (rozpočet klouzavého okna).

### 11.6 `lazy.mjs`
- `placeholderLines(file, text)` (`src/guard/lazy.mjs:37` «export function placeholderLines(file, text) {»): jen pro přípony kódu (`CODE`, `src/guard/lazy.mjs:10` «const CODE = /\.(?:[cm]?[jt]sx?|py|rb|rs|go|java|k»), řádky max 300 znaků, z nich komentář (`commentOf`, `src/guard/lazy.mjs:26` «function commentOf(line, hash) {»), který odpovídá některému vzoru `OMIT`.
- `omission(tool, args, dir)` (`src/guard/lazy.mjs:52` «export function omission(tool, args, dir) {»): u `write` porovná řádky zástupného komentáře v novém `content` s těmi, co už jsou na disku (`read`, max 2 MB). U `edit` a `multiedit` porovnává `newString` s `oldString`. Vrátí první zástupný řádek, který je nový.
- `lazyEnding(text)` (`src/guard/lazy.mjs:85` «export function lazyEnding(text) {»): text bez bloků kódu. Pokud končí `?`, nebo je prázdný, vrátí `null`. Jinak první shoda z `DEFER` (kapitola 15).

### 11.7 `skilllist.mjs`
Kapitola 5, položka 3 (`dropSkillIntro`, `compactSkillList`).

### 11.8 `presets.mjs`
Kapitola 5, položky 6–9. Navíc:
- `presetSkillsBlock` hledá `<jméno>/SKILL.md` postupně ve složce `skills` o dvě úrovně nad `presets.json`, v `ZDARMA_CLAUDE_SKILLS` (jinak `~/.claude/skills`) a v `~/.agents/skills`; první neprázdný vyhrává (`src/guard/presets.mjs:31` «const roots = [path.resolve(»).
- `loadPresets(file)` (`src/guard/presets.mjs:59` «export function loadPresets(file = PRESETS_FILE) {»): přijme jen agenty s neprázdným `plan`. `skills` a `core` filtruje regexem `/^[a-z0-9-]+$/`.
- `loadExtras(file)` (`src/guard/presets.mjs:99` «export function loadExtras(file = EXTRAS_FILE) {»): cache podle `mtime`. Agenti pro kombinace `AGENT_RE = /^[a-z0-9][a-z0-9-]{0,63}$/`, nejvýš 4 (`.slice(0, 4)`, `src/guard/presets.mjs:96` «const cleanList = (a) => (Array.isArray(a) ? [...n»).
- `extrasOf(state, sid, adopted)` (`src/guard/presets.mjs:117` «export function extrasOf(state, sessionID, adopted»): výslovný záznam relace má přednost před převzatým `pending`, jinak `[]`.

### 11.9 `teacher.mjs`
- `loadTeacher(file)` (`src/guard/teacher.mjs:17` «export function loadTeacher(file = TEACHER_FILE) {»): cache podle `mtime`. Chybějící nebo vadný soubor = `null` (funkce vypnutá). Záznamy `sessions` jsou jen booleany. `pending` = `{ on, at }`.
- `sessionState(t, sid, adopted)` (`src/guard/teacher.mjs:52` «export function sessionState(t, sessionID, adopted»): výslovný stav > převzatý `pending` > `undefined` (= výchozí `t.default`).
- `stripKit(text)` (`src/guard/teacher.mjs:40` «export function stripKit(text) {»): vyřízne sekce `Instructions from: <soubor>\n<tělo>` až po další `Instructions from: ` nebo konec, pokud soubor je `AGENTS.md`/`CLAUDE.md` a tělo obsahuje `KIT_TEXT` (`src/guard/teacher.mjs:35` «const KIT_TEXT = /agentic-starter-kit|Agentic Star»).
- `PENDING_MS` (`src/guard/teacher.mjs:13` «const PENDING_MS = 15 * 60e3;») používá `index.mjs` pro převzetí stavu rozepsaného chatu (učitel i kombinace presetů).

### 11.10 `claude55.mjs`
- `isClaude55Plus(model)` (`src/guard/claude55.mjs:18` «export function isClaude55Plus(model) {»): regex `CLAUDE_55_PLUS_RE` (kapitola 15) na řetězec `modelID id model name`.
- Pro modely Claude 5.5+ se v `system.transform` nepoužije `basePromptTrim`, a v `messages.transform` se přeskočí zkracování a úpravy kopie zpráv (kapitola 4, krok 3), ale ne `keepRequest`.

### 11.11 `webai.mjs`
Nástroj `web_ai` je zaregistrován jen při `CZEK_WEBAIL_URL` (`src/guard/index.mjs:598` «if (opts.webai !== false && (process.env.CZEK_WEBA»).
- Brzda (`WebAiBudget`, `src/guard/webai.mjs:14` «export class WebAiBudget {»): při každé zprávě v chatu se `n = 0`, `hist = []`, `stopped = false` (`userTurn`, volá se z `src/guard/index.mjs:688` «guardOf(input.sessionID, opts, ctx.directory).user», i u výzev guardu).
  - `before(id, key)`: když `stopped` nebo `n >= 12`, nastaví `stopped` a vrátí `Blocked by czek-guard: <n> web_ai calls since the user's last message. Stop asking the web chat, work with the answers you already have.`. Když `key` je v `hist`, vrátí `Blocked by czek-guard: this exact web_ai prompt was already sent. The answer does not change on a resend – it only burns the service daily limit. …`.
  - `after(id, key)`: `n++`, `hist.push(key)`. Při `n === 6` vrátí poznámku `czek-guard: 6 web_ai calls since the user's last message. Summarise what you have; at 12 calls web_ai stops until the user replies.`.
- `key` = sha1 (12 znaků hex) z `service + \0 + prompt + \0 + JSON(context)` (`src/guard/webai.mjs:54` «const key = h((args.service || '') + '\u0000' + pr»).
- Volání `POST <url>/ask` s `AbortSignal.timeout(150000)` (150 000 ms, `src/guard/webai.mjs:62` «signal: AbortSignal.timeout(150000),»). Výsledek: `Web AI answer (<služba>):\n\n<text>`; při zkrácení promptu navíc `(czek-ai shortened the prompt from <A> to <B> characters …)`; při chybě `web_ai failed: <chyba>`; při `timed out|aborted` přidá `The web chat may be slow or hung. Do not resend the same prompt…`.

### 11.12 `brainstorm.mjs`
Nástroj `brainstorm` je zaregistrován jen při `CZEK_BRAINSTORM_URL` (`src/guard/index.mjs:573` «if (opts.brainstorm !== false && (process.env.CZEK»).
- `via: "api"` (výchozí): `POST <base>/api` s `{ question, dir }` a časovým limitem 5 min (`src/guard/brainstorm.mjs:51` «const r = await call(base + '/api', { method: 'POS»). Odpověď `Answer from <who> (saved as <file>):\n\n<text>` + `FOOT`.
- `via: "web"`: `POST <base>/web` (limit 15 000 ms, `:54`), potom smyčka: `GET <base>/web/<id>?wait=25` s limitem 40 000 ms (`:61`); při chybě `sleep(2000)`. Celkový limit `WEB_LIMIT_MS = 16 * 60000` (`:10`, `:59`), po něm `cancel` a stav `expired`. Zrušení uživatelem → `The user cancelled the web brainstorm with …`.
- `FOOT` (`src/guard/brainstorm.mjs:19` «const FOOT = '\n\nThis is advice from a stronger m»): `This is advice from a stronger model: follow it unless the code in front of you contradicts it, and check each step as you implement it.`
- Délka zadání: `question` min 10 znaků. Bez `CZEK_BRAINSTORM_URL` vrátí `brainstorm is not available in this app (no czek-ai proxy)…`.

### 11.13 `codemode.mjs`
Code Mode pro MCP (`src/guard/index.mjs:620` «if (opts.codemode !== false) {»): pokud `codemode.json` obsahuje servery, plugin nevystavuje jednotlivé nástroje MCP, ale dva:
- `mcp_search` — popis (`src/guard/codemode.mjs:188` «description: [»): `Search the tools of the connected MCP servers (<seznam>). They are not listed as separate tools: find what you need here, then call it with mcp_execute.` + řádky s `code:`, `Globals`, příklady. Parametr `code` (string). Běh v `vm` s globály `tools` a `servers`, limit 15 000 ms.
- `mcp_execute` — popis (`src/guard/codemode.mjs:204` «description: [»): `Run JavaScript that calls MCP server tools (<seznam>). Find tool names and input schemas with mcp_search first.` + `await mcp.call(server, tool, args)` + věta `No require, fs, process or fetch.`. Limit 60 000 ms (`RUN_MS`).
- Výstup: `formatResult` (`src/guard/codemode.mjs:156` «export function formatResult({ value, logs }) {») vrací JSON s odsazením 1, u delšího než 24 000 znaků (`OUT_MAX`) ořez s `…[cut at 24000 of <N> characters: filter or map inside the code and return only what you need]`.
- `Hub` (`src/guard/codemode.mjs:91` «export class Hub {»): spojení se servery paralelně, timeout připojení `connectMs = 20000` (výchozí, `:92`). Chyba serveru se uloží do `errors` a vrátí se modelu. Nástroje se berou z `tools/list` (stránkování přes `nextCursor`).
- `vm.createContext` (`src/guard/codemode.mjs:137` «const sandbox = vm.createContext({ ...BASE, ...glo») s `codeGeneration: { strings: false, wasm: false }`, bez `require`, `process`, `fs`, `fetch`.

### 11.14 `reasoning.js` (proxy, ne hook)
Používá se v `src/race.js:663` «if (chat && body != null && !bare && t === o.targe» (`carryReasoning(j.messages, j.model)`) a `src/race.js:746` «const data = Buffer.from(JSON.stringify({ ...body,». Nemění `index.mjs`.
- `wayFor(model)` (`src/reasoning.js:20` «function wayFor(model) {»): `null` (nic) pro `CZEK_REASONING_BACK=0`, pro modely odmítnuté dříve (`refused`), a pro `OMNI_KEEPS` (`deepseek|kimi|qwq|qwen.*think|glm.*think|mimo[-.]?v\d`). Pro `openrouter/`, `kilo/`, `z-openrouter/`, `z-kilo/` → `details`, pokud není uzavřený model (`CLOSED`). Pro `nvidia/…nemotron-3` → `think`. Pro `zai/` → `block`. Jinak `null`.
- `carryReasoning` (`src/reasoning.js:30` «function carryReasoning(messages, model) {»): u každé zprávy `assistant` bez `reasoning_details`, která má `reasoning_content` nebo `reasoning`, se úvaha přesune:
  - `details`: `reasoning_details: [{ type: 'reasoning.text', text, index: 0 }]`.
  - `think`: obsah se nahradí `<think>\n<úvaha>\n</think>\n<obsah>` (jen pokud obsah je řetězec nebo chybí).
  - `block`: obsah se nahradí polem `[{ type: 'thinking', thinking: <úvaha>, signature: 'czek-ai' }, ...text]`.
- `noteRefusal(model, status, text)` (`src/reasoning.js:52` «function noteRefusal(model, status, text) {»): HTTP 400 nebo 422, `wayFor` není `null`, a tělo odpovědi odpovídá `/reasoning|thinking|signature|<think>/i` → `refused.add(model)` do konce běhu proxy.

### 11.15 `lessons.js` (proxy, ne hook)
- `lessonsFor(id, sk)` (`src/lessons.js:7` «function lessonsFor(id, sk) {»): nic, pokud `CZEK_LESSONS=0`, nebo `L.skills[sk]` neexistuje, nebo `skills.strong(id)` je false. Jinak text `Known pitfalls for this kind of task, check them before you finish:` + řádky `- <poučení>` (data v `src/lessons.json`, obory `web` a `cad`).
- `withLessons(messages, id, sk)` (`src/lessons.js:12` «function withLessons(messages, id, sk) {»): text připojí na konec první zprávy `system`; když žádná není, vloží novou `system` zprávu na začátek. Zprávy na místě nemění (vrací kopii).
- Volá se na dvou různých cestách: `src/proxy.js:302` «const told = withLessons(body.messages» (vlastní proxy volá poskytovatele) a `src/race.js:746` «const data = Buffer.from(JSON.stringify(» (závodník posílá na OmniRoute, jen když `cb.skill`). Závodník jde na adresu `o.target()`, takže obě cesty se na tomtéž dotazu nepotkají. Texty poučení jsou v kapitole 16.5.
- `effortFor(id, now)` (`src/lessons.js:22` «function effortFor(id, now) {»): když `now` je `null` nebo `'medium'` a `L.effort[family(id)]` existuje, vrátí jeho hodnotu, jinak `now`. Data: `src/lessons.json` → `effort`: `glm-5.3-flash`, `glm-4.7-flash`, `glm-4.5-flash` = `low`. Volá se v `src/race.js:745` «const effort = body.reasoning == null ? effortFor(», `src/proxy.js:723` «registry, prov, model, body: effortInjected && !EF».

### 11.16 `toolgate.mjs` (které nástroje model dostane)

`gate.apply(sessionID, message, text, { fresh, kind, presetId, dir })` (`src/guard/toolgate.mjs:92` «apply(sessionID, message, text, info = {})») nastaví `message.tools[<nástroj>] = false` pro skupiny, které chat nepotřebuje. OpenCode takový nástroj do dotazu nevloží (`oc:packages/opencode/src/session/llm/request.ts:214` «input.user.tools?.[k] !== false»). Vypnutí `CZEK_TOOLGATE=0`.

- `text` = text zprávy, u zprávy od guardu prázdný. `presetId` = preset agenta zprávy, jinak `request.preset`.
- Skupiny se porovnávají s textem bez diakritiky a malými písmeny:

| Skupina | Nástroje | Regex |
|---|---|---|
| `framer` | `framer_` + `create_project`, `create_upload_url`, `exec`, `export_analytics`, `find_open_editors`, `follow_agent`, `get_editor_url`, `get_export_status`, `get_guest_claim_token`, `list_projects`, `list_workspaces`, `login`, `mention_projects`, `open_analytics`, `open_canvas`, `open_cms`, `open_localization`, `open_preview`, `open_project`, `open_settings`, `read_docs`, `read_only_exec`, `show_projects`, `submit_feedback`, `view_image`; dále `list_mcp_resources`, `list_mcp_resource_templates`, `read_mcp_resource` | `/\bframer\|\bmcp\b/` |
| `webai` | `web_ai` | `/web.?ai\|chat ?gpt\|\bkimi\b\|zeptej se (?:ai\|jine\|jineho)\|ask (?:another\|chatgpt)/` |
| `game` | `game_start` | `/\bhr[uayoe]\b\|\bhr(?:ou\|ach)\b\|\bhrick\|\bgames?\b\|bludist\|tetris\|plosinovk\|pexes\|strileck\|platformer/` |
| `js` | `browser_js`; zapnutá i vždy, když je zapnutá `web` | `src/guard/toolgate.mjs:19` «js: { tools: ['browser_js'], re:» (`/prohlizec\|browser\\|konzol\|console\|devtools\|breakpoint/`) |
| `web` | `design`, `site_start`, `photos`, `clone_site`, `css_inspect`, `css_find`, `css_conditions` | `src/guard/toolgate.mjs:20` «web: { tools: ['design', 'site_start', 'photos',» (celý regex na témže řádku) |

Regex skupiny `web` doslova:

```text
/\bweb|strank|\bhtml|\bcss\b|\bsite\b|landing|page\b|portfoli|e-?shop|\bui\b|\bux\b|vzhled|design|hezc|hezk|krasn|\bbarv|\bfont|layout|rozlozen|tailwind|\breact|svelte|\bvue\b|\bnext\.?js|frontend|figcraft|figma|platn|canvas|mockup|wireframe|obrazov|okn[aoue]|tlacit|animac|\bfot(?:k|o)|obrazk|\blogo|plakat|banner|klon|naklonuj|https?:\/\//
```

(V tabulce je svislítko v regexu zapsáno jako `\|`; ve zdrojáku je to `|`.)

- Zapnuté skupiny = dřívější skupiny relace + shody regexů. Navíc `game` při `kind === 'game'` nebo `presetId === 'game-3d'`; `web` při presetu `web-design`, `ui-design`, `web-app`.
- Nový nebo neznámý chat dostane `web`, ledaže jde o nový úkol (`fresh`) druhu `bugfix`, `reverse`, `cad`, `organic`, `writing`, `refactor`, `backend` (`src/guard/toolgate.mjs:23` «const NO_WEB = new Set(»). U nejasného úkolu (`kind` je `null`) rozhodne složka projektu: `webFolder(dir)` (`src/guard/toolgate.mjs:28` «export function webFolder(dir, ms = 120) {») ji projde do šířky bez `.git`, `node_modules`, `target`, `dist`, `build`, `out`, `vendor`, `.venv`, `venv`, `__pycache__` a vrátí `true` při prvním souboru `.html/.htm/.css/.scss/.sass/.less/.jsx/.tsx/.vue/.svelte/.astro/.figcraft`, když se nestihne do 120 ms, nebo když je ve složce méně než 4 soubory (nový projekt).
- Dřívější `message.tools[n] === true` se nepřepisuje.
- Stav se zapíše do `toolgate.json` jen u nového chatu nebo když skupin přibylo; drží se 300 relací. Když plugin běží přímo ze zdrojáků (`src/guard`), soubor je v dočasné složce systému.
- **Po zkrácení historie** založí OpenCode pokračovací zprávu sám: hook `chat.message` se nezavolá a zpráva nemá `tools`, takže by model dostal všechny nástroje (26. 12. 2026 takhle běželo 115 ze 175 kroků, +28 000 znaků na krok). `gate.keep()` v hooku `chat.params` seznam doplní; OpenCode nástroje filtruje až po tomto hooku (`resolveTools` v `session/llm/request.ts`).
- `dropUnused()` ze systémového promptu vyřadí návod MCP serveru Framer a odstavec o nástrojích na CSS, když chat danou skupinu nemá.

### 11.17 `origin.mjs` a `tooldesc.mjs`: viz kapitoly 5 a 7.

---

## 12. Vliv na cache předpony

Popis je podle kódu. Předpona = části dotazu, které se posílají beze změny od minulého kroku.

- `system` pole: přidané položky jsou na konci, takže se mění jen konec. Úpravy uvnitř položek (`dropSkillIntro`, `compactSkillList`, `basePromptTrim`, `stripLegacyForClaude55`, `stripKit`) jsou deterministické funkce obsahu, takže stejný vstup dává stejný výstup. Změna vstupu (např. nový skill, přepnutí učitele) změní bajty uprostřed předpony.
- Přidání `presetSkillsBlock` a `extraBlock` se připojuje za položku, která je v daném kroku poslední. Přidání nebo odebrání položky (preset, kanvas, `OFF_BLOCK`, poznámka o původu) mění délku pole.
- `CLAUDE_55_PROFILE` je pevný text přidaný na konec pro Claude 5.5+.
- `messages.transform`: u modelů jiných než Claude 5.5+ se stará část zkrácuje jen v dávkách. Hranice `cut` se mění až když součet přesáhne 80 000 znaků a pak se posune na 24 000 znaků. Mezi dávkami jsou zkrácené výstupy stejné. Kopie zpráv se tvoří pro každý krok, původní historie zůstává.
- `acceptance` a `editHints` vracejí své poznámky v každém dotazu na stejná místa, takže předponu nemění.
- `keepRequest` mění text části „Continue…“ v každém kroku na stejný text (cache `found` drží zadání podle id), a tato zpráva je v historii vždy na stejném místě.
- `tool.definition`: `description` se nahradí při každém kroku stejným textem. Odstraněný `$schema` je stejný při každém kroku.
- `message.tools`: skupiny nástrojů se přidávají do seznamu relace (`toolgate.json`); skupiny `framer`, `webai` a `game` se zase vezmou při novém zadání, které je nezmiňuje, pokud je model od minula nepoužil. Změna seznamu nástrojů mění předponu od místa definic nástrojů.
- Úvahy (`reasoning.js`) pro `details`, `think`, `block` se přesunou do jiného pole u všech dřívějších zpráv `assistant` při každém dotazu. Řetězec `reasoning_details` pro danou zprávu je stejný, takže je deterministický.
- `task-kind` a `preset` se volají jen při zprávě uživatele; výsledek se ukládá do `presetOf`/`autoPreset` a pak se nemění, dokud uživatel nezmění agenta.

---

## 13. Konstanty

| Jméno | Hodnota | Jednotka | Význam | Kotva |
|---|---|---|---|---|
| `effort` (výchozí `reasoningEffort`) | `'medium'` | — | úroveň uvažování pro OmniRoute | `src/guard/index.mjs:514` «const effort = opts.reasoningEffort ?? 'medium';» |
| `BUILD_TIMEOUT` | 600000 | ms | timeout buildu (`bash`) | `src/guard/index.mjs:140` «const BUILD_TIMEOUT = 600000;» |
| `maxRetries` | 3 | pokusy | po kolika pokusech 429/5xx se zastaví opakování | `src/guard/index.mjs:203` «const maxRetries = Number(opts.maxRetries ?? 3);» |
| `resumeWaits` | [5, 30, 90, 240] | s | čekání před automatickým pokračováním po přetížení | `src/guard/index.mjs:301` «: [5, 30, 90, 240];» |
| `ZEN_WATCHDOG_MS` | 180000 | ms | hlídání Zen modelu bez nástroje | `src/guard/index.mjs:261` «const ZEN_WATCHDOG_MS = Number(process.env» |
| `ZEN_FALLBACK` | opencode-omniroute / zdarma-max | — | záložní model pro Zen | `src/guard/index.mjs:258` «const ZEN_FALLBACK = opts.zenFallback ||» |
| limit `autoContinue` | 2 | ×/10 min | max automatických pokračování na relaci | `src/guard/index.mjs:433` «if (recent.length >= 2)» |
| okno `autoContinue` | 600000 | ms | okno pro limit 2× | `src/guard/index.mjs:431` «now - t < 600000» |
| limit `broken` | 3 | ×/h | pokračování po neověřené opravě překladu | `src/guard/index.mjs:436` «if (hour.length >= 3)» |
| limit `toolval` | 2 | ×/h | pokračování po chybě validace nástroje | `src/guard/index.mjs:446` «if (hour.length >= 2) {» |
| dedup `toolval` | 2000 | ms | duplicitní idle událost | `src/guard/index.mjs:444` «now - all[all.length - 1] < 2000» |
| okno přechodné chyby | 120000 | ms | `transientSeen`/`toolvalSeen` | `src/guard/index.mjs:938` «Date.now() - (transientSeen.get(sid) || 0) < 120000» |
| okno `compactionBlocked` | 600000 | ms | pokračování po falešném přetečení | `src/guard/index.mjs:1370` «Date.now() - cb < 600000» |
| okno `guardSent` | 600000 | ms | poznávání vlastních zpráv guardu | `src/guard/index.mjs:670` «Date.now() - g.at < 600000» |
| prefix `guardSent` | 80 | znaků | porovnání textu zprávy s výzvou | `src/guard/index.mjs:670` «said.startsWith(g.text.slice(0, 80))» |
| zpoždění výzvy | 300 | ms | čekání před `promptAsync` | `src/guard/index.mjs:369` «setTimeout(() => { sendPrompt(» |
| opakování `sendPrompt` | 3 | pokusy | při ECONNRESET apod. | `src/guard/index.mjs:146` «for (let go = 0; ; go++)» |
| okno `pending` presetů | 15 min | — | převzetí rozepsaného chatu | `src/guard/index.mjs:773` «Date.now() - t.pending.at < PENDING_MS» |
| `PENDING_MS` | 900000 | ms | jak dlouho smí nový chat převzít stav nastavený před první zprávou | `src/guard/teacher.mjs:13` «const PENDING_MS = 15 * 60e3;» |
| `omitBlocks` limit | 2 | pokusy | zástupný komentář se blokuje do 2. pokusu | `src/guard/index.mjs:1037` «if (n <= 2) {» |
| délka řádku omise | 300 | znaků | delší řádky se nekontrolují | `src/guard/lazy.mjs:42` «if (line.length > 300) continue;» |
| `userSaid` | 300 | položek | FIFO | `src/guard/index.mjs:673` «if (userSaid.size > 300)» |
| `LIMITS.same` | 2 (nepoužito) | — | klíč v `LIMITS` nikde nečte; opakování blokuje `hist.includes(key)` už od 2. volání | `src/guard/webai.mjs:10` «const LIMITS = { same: 2, note: 6, stop: 12 };» |
| `LIMITS.note` | 6 | volání | poznámka web_ai | `src/guard/webai.mjs:10` «const LIMITS = { same: 2, note: 6, stop: 12 };» |
| `LIMITS.stop` | 12 | volání | zastavení web_ai | `src/guard/webai.mjs:10` «const LIMITS = { same: 2, note: 6, stop: 12 };» |
| timeout web_ai | 150000 | ms | `fetch` na `/ask` | `src/guard/webai.mjs:62` «signal: AbortSignal.timeout(150000),» |
| `WEB_LIMIT_MS` | 16 × 60000 | ms | celkový limit webového brainstormu | `src/guard/brainstorm.mjs:10` «const WEB_LIMIT_MS = 16 * 60000;» |
| timeout brainstorm API | 5 × 60000 | ms | `/api` | `src/guard/brainstorm.mjs:51` «signal }, 5 * 60000);» |
| timeout start webu | 15000 | ms | `/web` | `src/guard/brainstorm.mjs:54` «signal }, 15000);» |
| timeout polling | 40000 | ms | `GET /web/<id>?wait=25` | `src/guard/brainstorm.mjs:61` «signal }, 40000);» |
| čekání při chybě | 2000 | ms | `sleep` v polling smyčce | `src/guard/brainstorm.mjs:61` «await sleep(2000);» |
| `KEEP_CHARS` | 24000 | znaků | rozpočet klouzavého okna výstupů | `src/guard/trim.mjs:18` «const KEEP_CHARS = 24000;» |
| `HIGH_CHARS` | 80000 | znaků | práh dávky (zkrácení začne) | `src/guard/trim.mjs:19` «const HIGH_CHARS = 80000, LOW_CHARS = 24000;» |
| `LOW_CHARS` | 24000 | znaků | cíl dávky | `src/guard/trim.mjs:19` «const HIGH_CHARS = 80000, LOW_CHARS = 24000;» |
| `KEEP_LAST` | 4 | výstupy | posledních výstupů zůstane celých | `src/guard/trim.mjs:20` «const KEEP_LAST = 4;» |
| `KEEP_REASONING` | 8 | úvahy | posledních úvah zůstane celých (klouzavé okno) | `src/guard/trim.mjs:21` «const KEEP_REASONING = 8, REASON_HEAD = 600;» |
| `REASON_HEAD` | 600 | znaků | zbytek úvahy po zkrácení | `src/guard/trim.mjs:21` «const KEEP_REASONING = 8, REASON_HEAD = 600;» |
| `SHORT` | 1000 | znaků | kratší výstupy se nekrátí | `src/guard/trim.mjs:22` «const SHORT = 1000;» |
| `HEAD` | 300 | znaků | začátek zkráceného výstupu | `src/guard/trim.mjs:23` «const HEAD = 300;» |
| `ACTIVE_SKILL_MAX` | 8192 | znaků | strop aktivního skillu | `src/guard/trim.mjs:70` «const ACTIVE_SKILL_MAX = 8192;» |
| `ACTIVE_SKILL_COUNT` | 2 | skills | počet úplných skillů | `src/guard/trim.mjs:71` «const ACTIVE_SKILL_COUNT = 2;» |
| `DESC` | 60 | znaků | popis skillu v režimu `desc` | `src/guard/skilllist.mjs:7` «const DESC = 60;» |
| `MIN` | 6000 | znaků | min. délka katalogu pro úpravu | `src/guard/skilllist.mjs:8` «const MIN = 6000;» |
| limit popisu preset skillu | 140 | znaků | `presetSkillsBlock` | `src/guard/presets.mjs:42` «.slice(0, 140)» |
| limit kombinací | 4 | presety | `cleanList` | `src/guard/presets.mjs:96` «.slice(0, 4)» |
| `MAX_TEXT` | 6000 | znaků | zkrácení zadání při návratu | `src/guard/keep-request.mjs:10` «const MAX_TEXT = 6000;» |
| `MAX_FILES` | 6 | soubory | přílohy vrácené s zadáním | `src/guard/keep-request.mjs:11` «const MAX_FILES = 6;» |
| `found` (cache) | 50 | položek | zadání podle id zprávy | `src/guard/keep-request.mjs:80` «if (found.size > 50)» |
| `tail` (signály) | 420 | znaků | konec odpovědi pro `asksToStart` | `src/guard/user-signals.mjs:37` «const end = tail(text, 420);» |
| limit stížnosti | 1500 | znaků | délka zprávy pro `repeatedComplaint` | `src/guard/user-signals.mjs:57` «if (!t || t.length > 1500) return false;» |
| `plain` (task-kind) | 4000 | znaků | délka textu pro rozpoznání úkolu | `src/guard/task-kind.cjs:24` «const plain = s => String(s || '').slice(0, 4000)» |
| `early` (bugfix) | 60 | znaků | pozice, do které rozhoduje shoda | `src/guard/task-kinds.json:4` «"early": 60,» |
| `OUT_MAX` | 24000 | znaků | strop výstupu Code Mode | `src/guard/codemode.mjs:16` «export const OUT_MAX = 24000;» |
| `RUN_MS` | 60000 | ms | strop běhu `mcp_execute` | `src/guard/codemode.mjs:17` «export const RUN_MS = 60000;» |
| timeout `mcp_search` | 15000 | ms | strop běhu `mcp_search` | `src/guard/codemode.mjs:199` «structuredClone(tools), servers }, 15000)» |
| timeout `vm` | 5000 | ms | `timeout` `vm.runInContext` | `src/guard/codemode.mjs:147` «vm.runInContext('__fn()', sandbox» |
| `connectMs` | 20000 | ms | připojení k MCP serveru | `src/guard/codemode.mjs:92` «{ connectMs = 20000 }» |
| počet sessions `toolgate` | 300 | položek | max záznamů v `toolgate.json` | `src/guard/toolgate.mjs:102` «while (m.size > 300)» |
| `MAX_REVIEW_CHARS` | 65536 | znaků | delší výstup kontroly je neúplný | `src/guard/acceptance.mjs:8` «const MAX_REVIEW_CHARS = 65536;» |
| `MAX_FILE_BYTES` (tip) | 262144 | B | největší soubor pro tip k editu | `src/guard/edit-hint.mjs:8` «const MAX_FILE_BYTES = 256 * 1024;» |
| `MAX_SNIPPET_CHARS` | 1000 | znaků | ukázka v tipu | `src/guard/edit-hint.mjs:9` «const MAX_SNIPPET_CHARS = 1000;» |
| `MIN` (stejný výstup) | 3000 | znaků | nejkratší nahrazovaný výstup | `src/guard/same-output.mjs:5` «const MIN = 3000;» |
| `DEFAULT_MAX` | 10 | kol | smyčka `/ralph` | `src/guard/ralph.mjs:6` «const DEFAULT_MAX = 10;» |
| `DEFER`, `OMIT` | — | — | regexy kapitoly 15 | `src/guard/lazy.mjs:14` «const OMIT = [» |

---

## 14. Vypínače (proměnné prostředí a volby)

| Proměnná / volba | Výchozí | Co vypne | Kotva |
|---|---|---|---|
| `ZDARMA_BASE_PROMPT=0` | zapnuto | zkrácení základního promptu OpenCode | `src/guard/baseprompt.mjs:85` «ZDARMA_BASE_PROMPT === '0'» |
| `ZDARMA_TOOL_DESC=0` | zapnuto | zkrácení popisů nástrojů | `src/guard/tooldesc.mjs:135` «process.env.ZDARMA_TOOL_DESC === '0'» |
| `ZDARMA_TOOL_SCHEMA=0` | zapnuto | odstranění `$schema` | `src/guard/tooldesc.mjs:134` «process.env.ZDARMA_TOOL_SCHEMA !== '0'» |
| `ZDARMA_SKILL_LIST=full` | name-only | úprava seznamu skills (`full` = původní) | `src/guard/skilllist.mjs:78` «process.env.ZDARMA_SKILL_LIST === 'full'» |
| `ZDARMA_SKILL_LIST=desc` | name-only | přidá popis skillu zkrácený na 60 znaků | `src/guard/skilllist.mjs:95` «const withDesc = process.env.ZDARMA_SKILL_LIST» |
| `CZEK_TOOLGATE=0` | zapnuto | skupiny nástrojů (vše dostupné) | `src/guard/toolgate.mjs:84` «process.env.CZEK_TOOLGATE === '0'» |
| `CZEK_KEEP_REQUEST=0` | zapnuto | vrácení zadání po zkrácení | `src/guard/keep-request.mjs:71` «CZEK_KEEP_REQUEST === '0'» |
| `ZDARMA_TRIM=0` | zapnuto | všechno zkracování historie | `src/guard/trim.mjs:129` «process.env.ZDARMA_TRIM === '0') return none;» |
| `ZDARMA_TRIM_REASONING=0` | zapnuto | zkracování úvah | `src/guard/trim.mjs:198` «process.env.ZDARMA_TRIM_REASONING === '0'» |
| `ZDARMA_TRIM_SKILL=0` | zapnuto | zkracování skills | `src/guard/trim.mjs:160` «process.env.ZDARMA_TRIM_SKILL !== '0'» |
| `CZEK_TRIM_BATCH=0` | dávky | klouzavé okno místo dávek | `src/guard/trim.mjs:49` «process.env.CZEK_TRIM_BATCH !== '0'» |
| `ZDARMA_TRIM_CHARS` | 24000 | rozpočet klouzavého okna (zapíná klouzavé okno) | `src/guard/trim.mjs:132` «budget ??= Number(process.env.ZDARMA_TRIM_CHARS)» |
| `CZEK_READ_MANY=0` | zapnuto | `read_many` a jeho text v základním promptu | `src/guard/index.mjs:526` «process.env.CZEK_READ_MANY !== '0'» |
| `CZEK_COMPLAINTS=0` | zapnuto | poznámka ke stížnosti | `src/guard/index.mjs:740` «process.env.CZEK_COMPLAINTS !== '0'» |
| `CZEK_AUTO_PRESET=0` | zapnuto | automatický výběr presetu | `src/guard/index.mjs:801` «process.env.CZEK_AUTO_PRESET !== '0'» |
| `CZEK_EDIT_FIX=0` | zapnuto | oprava `oldString` | `src/guard/index.mjs:984` «process.env.CZEK_EDIT_FIX !== '0'» |
| `CZEK_SAME_OUTPUT=0` | zapnuto | odkaz místo opakovaného výstupu | `src/guard/index.mjs:520` «process.env.CZEK_SAME_OUTPUT !== '0'» |
| `CZEK_BLIND_WRITE=0` | zapnuto | blokování zápisu do neotevřeného souboru | `src/guard/index.mjs:521` «process.env.CZEK_BLIND_WRITE !== '0'» |
| `CZEK_LESSONS=0` | zapnuto | poučení a výchozí úroveň uvažování (`effortFor`) | `src/lessons.js:8` «process.env.CZEK_LESSONS === '0'» |
| `CZEK_REASONING_BACK=0` | zapnuto | vrácení úvah modelu (proxy) | `src/reasoning.js:12` «process.env.CZEK_REASONING_BACK === '0'» |
| `CZEK_ZEN_WATCHDOG=0` | zapnuto | hlídání Zen modelu | `src/guard/index.mjs:269` «process.env.CZEK_ZEN_WATCHDOG === '0'» |
| `CZEK_RETRY_RESUME_SEC` | `5,30,90,240` | čekání před pokračováním po přetížení; prázdné = vypnuto | `src/guard/index.mjs:300` «const envWaits = process.env.CZEK_RETRY_RESUME_SEC;» |
| `CZEK_WEBAIL_URL` | nenastaveno | nástroj `web_ai` není zaregistrován | `src/guard/index.mjs:598` «if (opts.webai !== false && (process.env.CZEK_WEBAIL_URL» |
| `CZEK_BRAINSTORM_URL` | nenastaveno | nástroj `brainstorm` není zaregistrován | `src/guard/index.mjs:573` «if (opts.brainstorm !== false» |
| `CZEK_BROWSER_URL` | nenastaveno | nástroje `browser`, `browser_js` | `src/guard/index.mjs:586` «if (opts.browser !== false && (process.env.CZEK_BROWSER_URL» |
| `CZEK_DESIGN_URL` | nenastaveno | nástroj `design` | `src/guard/index.mjs:562` «if (opts.design !== false && (process.env.CZEK_DESIGN_URL» |
| `CZEK_REVIEW=0` | zapnuto | kontrolní seznam `acceptance` | `src/guard/acceptance.mjs:168` «process.env.CZEK_REVIEW === '0'» |
| `CZEK_EDIT_HINT=0` | zapnuto | tipy k neúspěšnému editu | `src/guard/edit-hint.mjs:125` «process.env.CZEK_EDIT_HINT === '0'» |
| `opts.loopStop = false` | zapnuto | zastavení smyčky | `src/guard/index.mjs:1016` «const verdict = opts.loopStop === false» |
| `opts.asksToStart = false` | zapnuto | větev `start` | `src/guard/index.mjs:1340` «opts.asksToStart !== false && asksToStart(text)» |
| `opts.complaints = false` | zapnuto | poznámka ke stížnosti | `src/guard/index.mjs:740` «opts.complaints !== false» |
| `opts.preload = 'full'` | jinak výpis | celé texty preset skills místo výpisu | `src/guard/index.mjs:915` «opts.preload === 'full'» |

Profil Claude 5.5+ vypínač nemá, řídí se jen názvem modelu. Volby `opts.*` czek-ai nenastavuje (kromě `zenTiers`, `zenTierAliases`).

---

## 15. Regulární výrazy (doslova)

Regexy jsou zkopírovány ze zdrojáků. Řádek v závorce je kotva.

**Úkol a rozhodování** (`src/guard/task-kind.cjs:25` «const question = /^\s*(?:(?:please|prosim)[,\s]+)?», `:30`):
```
question = /^\s*(?:(?:please|prosim)[,\s]+)?(?:co|jak|proc|kdo|kdy|kde|kolik|ktery|ktera|ktere|vysvetli(?:te)?|what|how|why|who|when|where|which|is|are|does|explain|can you explain)\b/
internal = /^(?:czek-ai: keep going, round|czek-ai: you changed the window of a desktop app|czek-ai (?:opened your page in a real browser|saved the page you posted in the chat|stopped a loop|loop, round)|You answered as if|You announced the next step|You ended with a question about starting|You left part of the task|Your previous (?:reply (?:was cut off|wrote a tool call)|tool call was rejected by validation)|The (?:previous attempt failed because the model provider|previous model \(a free OpenCode Zen model\)|model stopped responding in the middle|project still does not compile|conversation was compacted|previous request exceeded the provider's size limit))/
```

**Signály uživatele** (`src/guard/user-signals.mjs:11` «const L = '(?<![\\p{L}\\p{N}])'; // začátek slova», `:13–16`, `:31`, `:33`, `:47–53`):
```
L = (?<![\p{L}\p{N}])
E = (?![\p{L}\p{N}])
FILL_CS = (?:(?:to|s t[ií]m|te[dď]|teda|tedy|rovnou|hned|na tom|v tom)\s+)*
DO_CS = (?:za[cč][ií]t|pokra[cč]ovat|implementovat|prov[eé]st|pustit se|d[aá]t se do)
DID_CS = (?:za[cč]al|pokra[cč]oval|implementoval|provedl|pustil se|zkusil|ud[eě]lal|p[rř]idal|opravil|upravil)[ao]?
DO_EN = (?:go ahead|proceed|start|begin|continue|implement|apply|attempt|try|make|build|do (?:it|this|that))
START (složen z):
  nebo (?:m[uů][zž]u )?jedu{E}
  {L}m[aá]m {FILL_CS}{DO_CS}{E}
  {L}(?:m[uů][zž]u|mohu) {FILL_CS}{DO_CS}{E}
  {L}souhlas[ií][sš]{E}
  {L}(?:chce[sš]|m[aá]m|p[rř]eje[sš] si),? (?:abych|a[tť]) {FILL_CS}{DID_CS}{E}
  {L}potvr[dď](?:te|[ií][sš])?{E}
  {L}(?:shall|should|can|may) i (?:now |then )?{DO_EN}{E}
  (?:want|like) me to (?:now |then )?{DO_EN}{E}
  ready to (?:proceed|start|begin)
  (?:ok|okay|good) to (?:proceed|start|go)
  does (?:this|that|the)(?: \w+)? (?:sound|look) (?:good|right|ok|okay)
  sounds? good\s*\?
  {L}(?:shall i )?proceed\s*\?
USERS_CALL = /sma[zž]|vyma[zž]|odstran[ií]t? (?:soubor|slo[zž]k|data|datab)|delet|\bdrop\b|wipe|overwrit|p[rř]ep(?:sat|í[sš]u) (?:tv|existuj)|force.?push|publish|zve[rř]ejn|deploy|nasad[ií]|nahr[aá]t na|upload|zaplat|plac|koup|\bpay|purchas|subscri|p[rř]edplat|billing|hesl|password|api.?kl[ií][cč]|api key|admin|reinstal|p[rř]einstal|restartovat (?:po[cč][ií]ta[cč]|pc)|reboot|revert|vr[aá]tit zp[eě]t|odesl|poslat e-?mail|send (?:the |an )?e-?mail/iu
STILL = (?<![\p{L}\p{N}])(?:st[aá]le|po[rř][aá]d|furt|zase|op[eě]t|znovu|ani te[dď]|still|yet again|again)(?![\p{L}\p{N}])   (flags: iu)
BAD (složen z):
  (?<![\p{L}\p{N}])(?:nejde|nejdou|nefunguj[eí]|nefunguj[ií]|nen[ií]|nejsou|nic|nevid[ií]m|chyb[ií]|chyba|spatn|[sš]patn|sek[aá]|pad[aá]|bl?ik|rozbit|nesed[ií]|nereaguje|neotev[rř]|neukazuj|nespust|nezm[eě]n|nevypad[aá])
  (?<![\p{L}\p{N}])(?:not|isn'?t|doesn'?t|don'?t|can'?t|cannot|won'?t|wont|broken|wrong|same|missing|nothing|error|fails?|bad|shit|unusable|crash)
FED_UP = (?<![\p{L}\p{N}])(?:wtf|what the (?:hell|fuck)|(?:do|don'?t) you (?:even )?understand|nech[aá]pe[sš]|doprdele|do prdele|do h[aá]je|not fixed|nic se nezm[eě]nilo|nothing (?:has )?changed|neopravil(?:o|a|i)?|v[uů]bec ne(?:vypad|fung|opravil|jde))   (flags: iu)
isAction(text): src/guard/ask.mjs
PROMISE = /tady (to )?(m[aá][sš]|je)|hotovo|jasn[eě]|vytvo[rř](il|ím|im)|ud[eě]l(al|ám|am)|p[rř]ipravil|nap[ií][sš](u|e)|here('s| is| you go)|i('ll| will) (now )?(create|build|make|write|add|fix)|let me|sure|done|i('ve| have) (created|built|made|written|added|fixed)|```/i   (src/guard/index.mjs:274)
REFUSE = /neud[eě]l[aá]m|nem[uů][zž]u|nemohu|nepom[uů][zž]u|can'?t help|cannot|won'?t|i'?m (not able|unable)|unable to/i   (src/guard/index.mjs:275)
WANTS_PLAN = /(?<!\p{L})(?:(?<!(?:^|[^\p{L}])(?:z|ze|podle|dle|v|ve|do|the|from|per|this)\s(?:toho\s|na[sš]eho\s|dom?luven[eé]ho\s)?)pl[aá]n(?!et|\.\w)|nejd[rř][ií]v|nejprve|zeptej|ptej se|po[cč]kej|schv[aá]l|odsouhlas|jen navrhni|zat[ií]m ne)|brainstorm|(?<!(?:the|from|per|this|docs?[\\/])\s?)\bplan\b(?!\.\w)|\bask me\b|before you|\bwait\b|don'?t (?:start|implement|code)|\bproposal\b|\bapprov/iu   (src/guard/index.mjs:279)
WRITES = /^(?:write|edit|multiedit|apply_patch|patch|site_start|game_start|clone_site|design)$/   (src/guard/index.mjs:280)
```

**Zkopírované regexy z index.mjs** (`src/guard/index.mjs:154`, `:160`, `:168`, `:189`, `:1097`):
```
OVERFLOW = /prompt exceeds max(imum)? length|exceeds (the )?max(imum)? (input |prompt |context )?length|too many (input )?tokens|context (length|window|size) (exceeded|is exceeded)|input (is )?too long|prompt (is )?too long/i
TRANSIENT = /request too large|tokens per minute|\(tpm\)|retry_after/i
TOOLVAL = /tool call validation failed|did not match schema|not in request\.tools/i
TOOL_AS_TEXT = /<tool_call>|(?:^|\s)\[tool_call: ?\w|<\/tool_call>|<arg_key>|<arg_value>|<function=|<invoke\s+name=|<\|tool_call|\bproxy_(?:read|edit|write|bash|glob|grep|task|webfetch|skill)\b|"tool_calls"\s*:\s*\[/
paidEmpty = /token quota is not enough|czek_paid_balance|token remain quota|insufficient.{0,24}(?:balance|funds)|paid api balance|nedostatečný zůstatek/i
```

**Odmítnutí a zástupné komentáře** (`src/guard/lazy.mjs:10–11`, `:15–22`, `:72–82`):
```
CODE = /\.(?:[cm]?[jt]sx?|py|rb|rs|go|java|kt|swift|dart|c|h|cc|cpp|hpp|cs|php|html?|vue|svelte|astro|css|scss|less|sql|sh|ps1|lua)$/i
HASH = /\.(?:py|rb|sh|ps1)$/i
NOUN = (?:code|file|component|function|class|implementation|page|content|styles?|rules|script|html|css|markup|logic|methods?|functions?|routes?|handlers|imports|sections?|app)
OMIT[0] = /^(?:\.{3}|…)\s*[[(]?\s*(?:the\s+|your\s+|all\s+(?:the\s+)?)?(?:rest|remaining|remainder|existing|previous|original|other|unchanged|zbytek|ostatní|stávající|původní)\b/i
OMIT[1] = ^[[(]?\s*(?:the\s+)?rest\s+of\s+(?:the\s+|your\s+|this\s+)?{NOUN}(?!\s+(?:is\s+(?!unchanged|the same)|runs|will|can|should|must|does|expects|relies|handles|assumes|uses|works|only))\b   (flags: i)
OMIT[2] = ^[[(]?\s*(?:keep\s+(?:the\s+|all\s+)?)?(?:existing|previous|original|other)\s+{NOUN}\s*(?:\.{3}|…|(?:here|goes\s+here|remains?(?:\s+(?:the\s+same|unchanged))?|stays?\s+(?:the\s+same|unchanged)|unchanged|as\s+before)(?![\w-]))   (flags: i)
OMIT[3] = /^[[(]?\s*(?:the\s+)?(?:code|implementation|everything\s+else|all\s+else)\s+(?:remains?|stays?|is)\s+(?:the\s+same|unchanged)\b/i
OMIT[4] = ^(?:\.{3}|…)?\s*(?:the\s+)?(?:rest|remaining|other|more)\s+(?:\w+\s+){0,2}{NOUN}\s*(?:here\s*)?(?:\.{3}|…)   (flags: i)
OMIT[5] = /^(?:\.{3}|…)?\s*(?:zde\s+(?:je\s+|bude\s+)?)?(?:zbytek|ostatní|stávající|původní)\s+(?:část\s+)?(?:kódu|souboru|funkc[eí]|stylů|metod|obsahu|komponenty|stránky)(?![\p{L}])/iu
DEFER[0] = /\bfor (?:the sake of )?brevity\b/i
DEFER[1] = /\bin the interest of time\b/i
DEFER[2] = /\b(?:left|leave|leaving) (?:the rest|the remaining[^.\n]{0,40}|it) (?:as an exercise|to you|up to you)\b/i
DEFER[3] = /\bas an exercise (?:for|to) (?:you|the reader)\b/i
DEFER[4] = /\byou can (?:now |then |easily )?(?:add|implement|create|write|fill in|complete|finish) (?:the )?(?:rest(?! of the (?:day|week))|(?:remaining|other) (?:pages|files|sections|components|functions|features|code|logic|parts))\b/i
DEFER[5] = /\b(?:remaining|other) (?:pages|files|sections|components|functions|features) (?:can|should) be (?:added|implemented|created|done) (?:similarly|later|the same way|in the same way)\b/i
DEFER[6] = /pro stručnost(?![\p{L}])/iu
DEFER[7] = /zbytek (?:si )?(?:už )?(?:můžeš|můžete|doplň|doplňte|dodělej|dodělejte)(?![\p{L}])/iu
DEFER[8] = /(?:další|ostatní|zbylé) (?:stránky|soubory|sekce|funkce|komponenty|části) (?:si )?(?:už )?(?:můžeš|můžete) (?:přidat|doplnit|vytvořit|dodělat)/iu
```

**Úvodní a závěrečné pravidla v promptu** (`src/guard/baseprompt.mjs:23`, `src/guard/skilllist.mjs:75`, `src/guard/presets.mjs:89`, `src/guard/claude55.mjs:16`, `:26–30`, `:40`):
```
CLAUDE_55_PLUS_RE = /claude[-_](?:(?:opus|sonnet|haiku|fable|mythos)[-_])?(?:5[._-](?:[5-9]|\d{2,})|(?:[6-9]|\d{2,})(?:[._-]\d+)?)(?=$|[^0-9])/i
LEGACY sacrifice-grammar = /sacrifice\s+grammar/i
LEGACY caveman-terse = /respond\s+terse\s+like\s+smart\s+caveman|caveman\s+mode\s+on/i
LEGACY over-verify = /(?:double[- ]check|re[- ]verify)\s+(?:your\s+)?(?:answer|work|output)\b|use\s+a\s+subagent\s+to\s+verify|include\s+a\s+final\s+verification\s+step\s+for\s+any\s+non-trivial\s+task/i
LEGACY no-think = /\bdo\s+not\s+(?:think|reason)\b|\bdon't\s+(?:think|reason)\b/i
LEGACY verbatim-reasoning = /\b(?:write|output|include)\s+your\s+(?:exact|verbatim|raw)\s+(?:thinking|reasoning)\b/i
CAVEMAN block = /#\s*Caveman mode:\s*ON by default in czek-ai/i
TITLE = /title generator|generate a (short |brief )?title|thread title/i
```

**Ostatní** (`src/guard/index.mjs:1097`, `src/guard/teacher.mjs:35–36`, `src/guard/presets.mjs:42`, `src/guard/skilllist.mjs:17`):
```
KIT_TEXT = /agentic-starter-kit|Agentic Starter Kit|provozní řád projektu|jediný zdroj pravidel/i
SECTION = /Instructions from: ([^\n]*)\n([\s\S]*?)(?=\n+Instructions from: |$)/g
description (presets) = /^description:\s*(?:[>|][-+]?\s*\r?\n\s+)?(.+)$/m
task-kind rules: viz task-kinds.json:4–17 (14 regexů, nejsou opakované).
```

---

## 16. Doslovné texty posílané modelu

Text v blocích je vyhodnocený ze zdrojáku; místa v lomených závorkách `<…>` jsou proměnné.

### 16.1 Zprávy, které guard posílá jako zprávu uživatele

**CONTINUE_TEXT** (171 znaků, `src/guard/index.mjs:241` «const CONTINUE_TEXT = 'Your previous reply was cut»)

```text
Your previous reply was cut off at the output token limit. Continue exactly where you stopped. Keep reasoning brief; write large files in several smaller write/edit calls.
```

**TOOLTEXT_TEXT** (259 znaků, `src/guard/index.mjs:247` «const TOOLTEXT_TEXT = 'Your previous reply wrote a»)

```text
Your previous reply wrote a tool call as plain text (for example <tool_call>...), so nothing was executed and the task is not finished. Make the same call again through the real function-calling interface. Never write tool calls inside your text or reasoning.
```

**STALLED_TEXT** (180 znaků, `src/guard/index.mjs:321` «const STALLED_TEXT = 'The model stopped responding»)

```text
The model stopped responding in the middle of your previous step, so that step was cancelled. Continue the task from where it stopped (repeat the last tool call if it did not run).
```

**COMPACTION_TEXT** (254 znaků, `src/guard/index.mjs:324` «const COMPACTION_TEXT = 'The conversation was comp»)

```text
The conversation was compacted after a temporary provider rate limit (this was not a context overflow and no media was removed). The summary above is the full context. Continue the task exactly where it stopped; do not repeat steps that already finished.
```

**TOOLVAL_TEXT** (397 znaků, `src/guard/index.mjs:327` «const TOOLVAL_TEXT = 'Your previous tool call was»)

```text
Your previous tool call was rejected by validation before it ran (the parameters did not match the tool schema, or the tool is not available). Nothing was executed and the task is not done. Make the call again correctly: use only tools that are actually available and pass every required parameter with the right type and name. If you truly cannot proceed, say what is missing instead of stopping.
```

**PROMISED_TEXT** (301 znaků, `src/guard/index.mjs:335` «const PROMISED_TEXT = 'You answered as if the task»)

```text
You answered as if the task was done (or showed code in the chat), but you did not call any tool, so nothing was created or changed in the project. Do the task now with your tools: write/edit the files and run what is needed. If you truly need something from the user first, ask one concrete question.
```

**ANNOUNCED_TEXT** (211 znaků, `src/guard/index.mjs:336` «const ANNOUNCED_TEXT = 'You announced the next ste»)

```text
You announced the next step but ended your reply without calling a tool, so the task stopped unfinished. Do that step now with your tools and keep going until everything the user asked for exists and is checked.
```

**BROKEN_TEXT(n), pro n > 1 je slovo errors** (356 znaků, `src/guard/index.mjs:328` «const BROKEN_TEXT = (n) => `The previous attempt f»)

```text
The previous attempt failed verification: confirmed compiler checks reported <n> error for which no later matching clean check has verified a fix. Recheck if permitted, then address any remaining errors using the full compiler messages (read their note/help lines). If you truly cannot go on without the user, ask one concrete question instead of stopping.
```

**ZEN_TEXT(důvod, model); z konce důvodu se smažou tečky a mezery** (196 znaků, `src/guard/index.mjs:295` «const ZEN_TEXT = (why, target) => `The previous mo»)

```text
The previous model (a free OpenCode Zen model) stopped: <důvod>. czek-ai continued this chat through <model>. Continue the task exactly where it stopped; do not repeat steps that already finished.
```

**RESUME_TEXT(důvod); důvod max 160 znaků** (221 znaků, `src/guard/index.mjs:299` «const RESUME_TEXT = (why) => `The previous attempt»)

```text
The previous attempt failed because the model provider was overloaded or out of quota (<důvod>). The provider has had time to recover. Continue the task from where it stopped (repeat the last tool call if it did not run).
```

**LOOP_TEXT(nástroj, co); co = command, filePath, pattern nebo JSON argumentů, mezery sjednocené, max 120 znaků** (313 znaků, `src/guard/index.mjs:473` «const LOOP_TEXT = (tool, what) => `${LOOP_PREFIX}:»)

```text
czek-ai stopped a loop: you kept calling <nástroj> (<co>) after it was blocked, so nothing new happened. Do not call it again. Use the results you already have in this conversation and take a different next step. If the task is done, say so in a few sentences. If something blocks you, tell the user exactly what.
```

**START_TEXT** (453 znaků, `src/guard/user-signals.mjs:44` «export const START_TEXT = 'You ended with a questi»)

```text
You ended with a question about starting, but the user has already asked for this work, so you have their go-ahead. Do it now with your tools: pick the sensible option yourself (never one the user has already rejected), say in one line which one you picked, and keep going until the result exists and is checked. Stop to ask only when the answer changes something the user alone can decide, such as money, an account, publishing, or deleting their data.
```

**LAZY_TEXT(fráze); fráze max 80 znaků** (187 znaků, `src/guard/lazy.mjs:92` «export const LAZY_TEXT = (phrase) => `You left par»)

```text
You left part of the task undone ("<fráze>"). Finish all of it now with your tools: write every file and part the user asked for, then check it. Do not describe what could be done, do it.
```

Smyčka `/ralph`: `parseRalph` hledá značku `<czek-ralph>` (úkol je text před ní), přepínač `--max N` nebo `--max-iterations N` (1 až 100, výchozí 10, `src/guard/ralph.mjs:6` «const DEFAULT_MAX = 10;»). Značka `<czek-ralph-stop>` smyčku nespustí. Konec: `<promise>DONE</promise>`, otazník na konci odpovědi, strop kol, zpráva uživatele nebo Stop.

**roundText (další kolo smyčky)** (341 znaků, `src/guard/ralph.mjs:25` «export const roundText = (loop) => `czek-ai loop,»)

```text
czek-ai loop, round <kolo>/<max>. Task:
<úkol>

Check what is really done (read the files, run it or its tests), then do what is still missing or broken. When EVERY part is finished and verified, end your reply with <promise>DONE</promise>. Never write it before that is true. If you cannot go on without the user, ask one concrete question.
```

### 16.2 Poznámky v systémovém promptu a ke zprávě uživatele

**OFF_BLOCK** (476 znaků, `src/guard/teacher.mjs:69` «export const OFF_BLOCK = '# Teacher\'s rules: OFF\»)

```text
# Teacher's rules: OFF
The user switched the teacher's working system (Agentic Starter Kit: AGENTS.md "provozní řád", PROJECT.md, SPEC.md, TASKS.md, DECISIONS.md, phases, approvals, its slash commands) OFF for this chat. Ignore all of its rules completely - also any you followed earlier in this conversation; they no longer apply. Do not update those files or follow their process unless the user explicitly asks for it in a new message. Work normally by the user's requests.
```

**Pravidla učitele bez kitu** (358 znaků, `src/guard/index.mjs:890` «if (on) output.system.push('# Czek AI teacher rule»)

```text
# Czek AI teacher rules
Respect the project instructions. Explain the goal and acceptance criteria briefly, teach the reasoning behind key choices with concrete examples, make small verifiable changes and check the result against the assignment. End with a short explanation of what was verified and one way the learner can check it. Use the user’s language.
```

**Plátno v systémovém promptu** (428 znaků, `src/guard/index.mjs:908` «output.system.push('For this website or canvas req»)

```text
For this website or canvas request, use design draft with desktop and mobile boards (or design with action html to convert complete HTML+CSS into editable Desktop 1440 and Phone 390 layers) before implementation. Use the actual headings, visual hierarchy and primary action. If continuing an existing design, make the changes with design batch. Use the saved previews and implement the chosen composition in the requested stack.
```

**Plátno, chyba nástroje** (383 znaků, `src/guard/index.mjs:978` «throw new Error('czek-ai: Before coding, use des»)

```text
czek-ai: Before coding, use design draft with desktop and mobile boards and the actual copy (or design with action html for complete HTML+CSS converted into editable Desktop 1440 and Phone 390 layers), or draw in an existing FigCraft file with design batch. Preview both frames. For a from-scratch site, write your own CSS and skip site_start. If FigCraft is down, continue with original CSS.
```

Poznámka ke stížnosti (`complaintNote`) se skládá z těchto řádků spojených `\n`; prázdné se vynechají:

```text
czek-ai: the user says that the previous attempt did not fix this, so your picture of the cause is wrong somewhere.
Your previous reply ended with: "<konec minulé odpovědi, max 300>"
They already wrote before:
- "<dřívější zpráva, max 220>"
Before you edit anything, start the current build and look at exactly what they describe (`look` for a desktop window, `browser` for a page). Then find why the last change had no visible effect. Usual reasons: they run an older build or another copy of the file, the change went into code that is not used, it is overridden elsewhere, or the runtime (webview, window drag regions, cache) blocks it.
If the same kind of change has already failed, take a different approach. When it is fixed, repeat that same check and tell the user what you saw and which file to open (full path). If you could not check it, say so instead of calling it done.
```

Text v závorce za `what they describe` má čtyři podoby (`src/guard/user-signals.mjs:66` «const see = app ? `\`browser\` open app="${app}",»): s názvem desktopové appky `\`browser\` open app="<app>", then do there what they did, with real clicks, dragging and typing; a preview in a normal browser or synthetic events can pass although the app is broken`; jinak `\`look\` for a desktop window` a/nebo `\`browser\` for a page` spojené čárkou podle dostupných nástrojů; když není ani jeden, `run it and read its output`.

### 16.3 Poznámky k výstupům nástrojů

**STREAK_NOTE(n)** (225 znaků, `src/guard/readmany.mjs:130` «export const STREAK_NOTE = (n, readList»)

```text
czek-guard: <n> messages in a row with a single read or search. If you already know other files, line ranges or names you need, get them all now with one read_many call ({"files":["a.js","b.js:100-180"],"searches":["name"]}).
```

**EDIT_STREAK_NOTE(n)** (216 znaků, `src/guard/readmany.mjs:136` «export const EDIT_STREAK_NOTE = (n, many = false) => `czek-guard»)

```text
czek-guard: <n> messages in a row with a single edit. If you already know the next changes, send them all in one message as separate edit/write calls (or, when the race proxy offers it, `now in one edit_many call ({"edits":[…]})`), also several for one file. Each message costs a whole round trip.
```

### 16.4 Krátké popisy nástrojů (do 700 znaků)

**edit** (700 znaků, `src/guard/tooldesc.mjs:56` «marker: 'Performs exact string replaceme»)

```text
Performs exact string replacements in files.

- You must have seen the exact text earlier in this conversation; output of read, read_many, grep or cat all count. Never read a file again just because you are about to edit it.
- When matching text from Read output, preserve exact indentation (tabs/spaces) as it appears AFTER the `N: ` line-number prefix; never include the prefix in oldString/newString.
- Prefer editing existing files; never write new files unless explicitly required. No emojis unless asked.
- The edit FAILS when `oldString` is not found ("oldString not found in content"), or when it matches multiple times ("Found multiple matches for oldString") — then add surrounding lines to make the match unique, or use `replaceAll` (also for renaming a string across the file).
```

**grep** (409 znaků, `src/guard/tooldesc.mjs:74` «marker: '- Fast content search tool that»)

```text
- Fast content search tool that works with any codebase size
- Searches file contents using regular expressions; filter files with `include` (e.g. "*.js", "*.{ts,tsx}"). Returns file paths and line numbers with matching lines.
- Use to find files containing specific patterns; to count matches use Bash with `rg` directly (NOT `grep`). For open-ended searches that may need multiple rounds, use the Task tool.
```

**glob** (341 znaků, `src/guard/tooldesc.mjs:80` «marker: '- Fast file pattern matching to»)

```text
- Fast file pattern matching tool that works with any codebase size; supports patterns like "**/*.js" or "src/**/*.ts" and returns matching file paths.
- Use to find files by name patterns. For open-ended searches that may need multiple rounds of globbing and grepping, use the Task tool. Batch multiple speculative searches in one response.
```

**write** (381 znaků, `src/guard/tooldesc.mjs:84` «write: {»)

```text
Writes a file to the local filesystem.

- Overwrites the existing file if there is one at the path. Before you replace an existing file, you must have seen its content once (read, read_many or cat). Do not read it again if you already have.
- Prefer editing existing files; never write new files unless explicitly required.
- Never proactively create documentation (*.md) or README files — only when explicitly requested. No emojis unless asked.
```

**webfetch** (329 znaků, `src/guard/tooldesc.mjs:92` «webfetch: {»)

```text
- Fetches content from a specified URL and returns it (format: "markdown" default, "text", or "html"); read-only, does not modify files.
- The URL must be fully formed; HTTP is upgraded to HTTPS. Very large content may be summarized.
- If another tool offers better or less restricted web fetching for the task, prefer that tool.
```

**skill** (283 znaků, `src/guard/tooldesc.mjs:98` «skill: {»)

```text
Load a specialized skill when the task at hand matches one of the skills listed in the system prompt — injects the skill's instructions and resources (workflow guidance, scripts, files in the skill directory) into the conversation. The skill name must match one of the listed skills.
```

Popisy nad 700 znaků (první a poslední věta):

| Nástroj | Délka | První věta | Poslední věta | Kotva |
|---|---|---|---|---|
| `bash` | 1523 (+ řádek `Be aware: OS: …`) | `Executes a bash command in a persistent shell session.` | ``Use `gh` for GitHub tasks (PRs, issues, checks, releases) and return the PR URL.`` | `src/guard/tooldesc.mjs:13` «marker: 'Executes a given bash command in a» |
| `compress` | 1404 | `Collapse a range in the conversation into a detailed summary.` | `Format: { topic: string (short 3-5 word label), content: [{ startId: string, endId: string, summary: string }] }` | `src/guard/tooldesc.mjs:25` «marker: 'Collapse a range in the conversation» |
| `task` | 1027 | `Launch a new agent to handle complex, multistep tasks autonomously.` | `If an agent description says to use it proactively, use it without waiting to be asked.` | `src/guard/tooldesc.mjs:39` «marker: 'Launch a new agent to handle complex» |
| `read` | 708 | `Read a file or directory from the local filesystem; if the path does not exist, an error is returned.` | `Can read image files as attachments, and PDF, Word (.docx), Excel (.xlsx) and PowerPoint (.pptx) as text.` | `src/guard/tooldesc.mjs:65` «marker: 'Read a file or directory from the» |
| `clone_site` | 890 | `Make a faithful local copy of a live website as a design reference (1:1 layout, typography, colors, spacing).` | `Only for study and sites the user owns or may copy; keep the user's own text and images in the result.` | `src/guard/tooldesc.mjs:103` «marker: 'Make a faithful local copy of a live» |

### 16.5 Poučení (`lessons.json`, jen přes proxy)

**obor web** (506 znaků, `src/lessons.json:4` «"web": [»)

```text
Known pitfalls for this kind of task, check them before you finish:
- State belongs to data, not to DOM nodes: selection, sorting and filters must survive a re-render, keyed by id.
- If the URL reflects state, support Back and Forward (pushState + popstate).
- Shortcuts must not steal the browser's own behaviour inside text fields.
- Sort text with localeCompare and the page language, numbers as numbers.
- Check the layout at 320 px and one pixel on each side of every breakpoint; nothing may overflow.
```

**obor cad** (362 znaků, `src/lessons.json:11` «"cad": [»)

```text
Known pitfalls for this kind of task, check them before you finish:
- Write down each feature with its numeric position first, then build: all additions, then all cuts, so no later addition refills a hole.
- Check a point just inside and just outside every feature.
- Compute the limits you were given (volume, clearance, keep-out, connection) before you answer.
```


## Sousední kapitoly

`02-konfigurace.md` (zápis konfigurace a souborů pluginu), `04-opencode-smycka.md` (kde OpenCode hooky volá), `05-opencode-nastroje.md` (nástroje a jejich spouštění), `06-guard-rizeni.md` (řízení smyček a pokračování), `08-guard-nastroje.md` (vlastní nástroje pluginu), `11-omniroute-plugin.md`, `12-zavod-modelu.md` (proxy, `reasoning.js`, `lessons.js`).
