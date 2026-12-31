# 05 Nástroje OpenCode: co každý dělá

Kapitola popisuje nástroje, které OpenCode 1.19.5 nabízí modelu v czek-ai v tomto repozitáři, a co každý z nich přesně dělá: schéma argumentů, postup, limity, zkracování výstupu, texty chyb, oprávnění a to, co se ukládá a posílá modelu. Registr nástrojů (`src/tool/registry.ts`) sestaví seznam podle modelu, agenta a flagů; každý nástroj pak prochází společným obalem `Tool.define` (`src/tool/tool.ts`), který dekóduje argumenty, zkrátí výstup a vrátí výsledek. Před během nástroje a po něm běží hooky czek-guard, které mění argumenty, popisy i výstupy (podrobnosti v `08-guard-nastroje.md`). Oprávnění řeší `src/permission/index.ts` a v czek-ai je mění `FULL_AUTO` v `src/opencode.js`. Zdrojáky OpenCode jsou ve stromu `oc:packages/opencode/src/`; soubory czek-ai jsou relativně ke kořeni repozitáře.

Vstup: volání nástroje od modelu v kroku relace (AI SDK `tool()` vytvořený v `oc:packages/opencode/src/session/tools.ts:92`).

Výstup: výsledek nástroje (`title`, `output`, `metadata`, případně `attachments`) uložený jako část zprávy a poslaný modelu jako výsledek nástroje; vedlejší efekty na soubory, proces, snímky a diagnostiku.

Sousední kapitoly: `01-start.md` (start aplikace), `02-konfigurace.md` (konfigurace OpenCode, `syncOpencodeConfig`), `06-guard-rizeni.md` a `08-guard-nastroje.md` (czek-guard hooky a jejich pravidla).

## 1. Pořadí jednoho volání nástroje

Pořadí kroků je stejné pro všechny nástroje, které jsou zaregistrované přes `Tool.define`:

1. `session/tools.ts` vytvoří `ctx` (`sessionID`, `messageID`, `callID`, `agent`, `messages`, `extra.model`, `extra.bypassAgentCheck`, `extra.promptOps`). `ctx.ask` předává oprávnění s pravidly `Permission.merge(agent.permission, session.permission)` (`oc:packages/opencode/src/session/tools.ts:87` «ruleset: Permission.merge(input.agent.permission»).
2. Plugin hook `tool.execute.before` s `{ tool, sessionID, callID }` a `{ args }` (`oc:packages/opencode/src/session/tools.ts:107` «"tool.execute.before",»). Hook mění objekt argumentů na místě. czek-guard tady argumenty opravuje a volání blokuje (`src/guard/index.mjs:877` «'tool.execute.before': (input, output) => hidden(»).
3. `item.execute(args, ctx)` (obal z `tool/tool.ts`):
   - dekódování Effect schématem; při chybě `InvalidArgumentsError` (`oc:packages/opencode/src/tool/tool.ts:32` «was called with invalid arguments»), jehož text je: `The <tool> tool was called with invalid arguments: <detail>.` a za ním nový řádek `Please rewrite the input so it satisfies the expected schema.`;
   - vlastní `execute` nástroje;
   - pokud výsledek nemá `metadata.truncated` (`oc:packages/opencode/src/tool/tool.ts:131` «if (result.metadata.truncated !== undefined) {»), spustí se obecné zkrácení výstupu (kapitola 2).
   - chyba v `execute` se převádí na defekt (`Effect.orDie`, `oc:packages/opencode/src/tool/tool.ts:145`), takže nástroj vrátí chybu modelu a hook `tool.execute.after` se nespustí (potvrzeno komentářem v `src/guard/index.mjs:952`).
4. Přílohám výsledku se doplní `id`, `sessionID`, `messageID` a proběhne hook `tool.execute.after` s `{ tool, sessionID, callID, args }` (`oc:packages/opencode/src/session/tools.ts:122` «"tool.execute.after",»). Hook mění výstup na místě, až po obecném zkrácení.
5. Jen když byl během běhu zrušen `abortSignal`, zapíše nástroj výsledek sám přes `completeToolCall` (`oc:packages/opencode/src/session/tools.ts:126` «if (options.abortSignal?.aborted) {»).

Volání neznámého nástroje nebo volání s argumenty, které AI SDK nepřijme, opraví `experimental_repairToolCall`: pokud existuje nástroj se stejným jménem malými písmeny, použije se; jinak se volání přepíše na nástroj `invalid` se vstupem `{ tool, error }` (`oc:packages/opencode/src/session/llm.ts:309` «toolName: "invalid",»). Samotný `invalid` se modelu nenabízí v `activeTools` (`oc:packages/opencode/src/session/llm.ts:316` «.filter((x) => x !== "invalid")»).

## 2. Registr nástrojů a které nástroje dostane který model

### 2.1 Sestavení seznamu

`ToolRegistry` (`oc:packages/opencode/src/tool/registry.ts`) sestaví seznam jednou na instanci (`InstanceState.make`) v tomto pořadí:

1. Vlastní nástroje z adresářů `{tool,tools}/*.{js,ts}` v konfiguračních adresářích (`oc:packages/opencode/src/tool/registry.ts:185` «Glob.scanSync("{tool,tools}/*.{js,ts}"»). Název je `<soubor>` pro export `default`, jinak `<soubor>_<export>` (`oc:packages/opencode/src/tool/registry.ts:195` «custom.push(fromPlugin(id === "default"»).
2. Nástroje z pluginů (`plugin.list()`, `oc:packages/opencode/src/tool/registry.ts:199` «const plugins = yield* plugin.list()»). Plugin nástroj dostane `ctx.ask` s mostem na Promise a výstup prochází stejným zkrácením jako vestavěné nástroje (`oc:packages/opencode/src/tool/registry.ts:159` «const out = yield* truncate.output(output, {}, info)»).
3. Vestavěné nástroje, pokud jsou zapnuté (`builtin`, `oc:packages/opencode/src/tool/registry.ts:231` «builtin: [»):

| Id nástroje | Soubor | Kdy je zařazen |
|---|---|---|
| `invalid` | `tool/invalid.ts` | vždy |
| `question` | `tool/question.ts` | klient `app`, `cli`, `desktop`, nebo `OPENCODE_ENABLE_QUESTION_TOOL` (`oc:packages/opencode/src/tool/registry.ts:207` «const questionEnabled = ["app", "cli", "desktop"]») |
| `bash` | `tool/shell.ts` | vždy (id je `bash` kvůli kompatibilitě, `oc:packages/opencode/src/tool/shell/id.ts:16` «export const ToolID = "bash"») |
| `read` | `tool/read.ts` | vždy |
| `glob` | `tool/glob.ts` | vždy |
| `grep` | `tool/grep.ts` | vždy |
| `edit` | `tool/edit.ts` | vždy, ale ne u modelů `gpt-` (kapitola 2.2) |
| `write` | `tool/write.ts` | vždy, ale ne u modelů `gpt-` |
| `task` | `tool/task.ts` | vždy |
| `webfetch` | `tool/webfetch.ts` | vždy |
| `todowrite` | `tool/todo.ts` | vždy (v czek-ai se odebírá, kapitola 14) |
| `websearch` | `tool/websearch.ts` | jen u providera `opencode`/`opencode-go` nebo s flagem `OPENCODE_ENABLE_EXA` / `OPENCODE_ENABLE_PARALLEL` (kapitola 2.2) |
| `skill` | `tool/skill.ts` | vždy |
| `apply_patch` | `tool/apply_patch.ts` | jen u modelů `gpt-` (kapitola 2.2) |
| `execute` | `tool/code-mode.ts` | jen s `OPENCODE_EXPERIMENTAL_CODE_MODE` |
| `lsp` | `tool/lsp.ts` | jen s `OPENCODE_EXPERIMENTAL_LSP_TOOL` (`oc:packages/opencode/src/tool/registry.ts:247` «...(flags.experimentalLspTool ? [tool.lsp] : [])») |
| `plan_exit` | `tool/plan.ts` | jen s `OPENCODE_EXPERIMENTAL_PLAN_MODE` a klientem `cli` (`oc:packages/opencode/src/tool/registry.ts:248` «flags.experimentalPlanMode && flags.client === "cli"») |

### 2.2 Filtr podle modelu

`tools({ providerID, modelID, agent, permission })` (`oc:packages/opencode/src/tool/registry.ts:297` «const usePatch =») vynechá nástroje takto:

- `websearch`: zapnutý jen když `webSearchEnabled(providerID)` je pravda (`oc:packages/opencode/src/tool/registry.ts:294` «return webSearchEnabled(input.providerID»). Pravda je pro `opencode` a `opencode-go` (`oc:packages/opencode/src/tool/registry.ts:60` «providerID === ProviderV2.ID.opencode ||») a při flagu EXA nebo PARALLEL.
- `apply_patch` jen když `usePatch` (`modelID` obsahuje `gpt-`, neobsahuje `oss` ani `gpt-4`) (`oc:packages/opencode/src/tool/registry.ts:298` «input.modelID.includes("gpt-")»).
- `edit` a `write` jen když `usePatch` není (`oc:packages/opencode/src/tool/registry.ts:300` «if (tool.id === EditTool.id || tool.id === WriteTool.id)»).

Popis nástroje `task` se doplňuje seznamem podřízených agentů, na které má agent právo (`describeTask`): první řádek `Available agent types and the tools they have access to:`, pak `- <jméno>: <popis>` seřazeně podle jména. Agent bez popisu dostane text `This subagent should only be called manually by the user.` (`oc:packages/opencode/src/tool/registry.ts:274` «This subagent should only be called manually»). Agenti s `mode: "primary"` se do seznamu nedostanou (`oc:packages/opencode/src/tool/registry.ts:266` «item.mode !== "primary"»).

Před odesláním modelu dostane každý popis a schéma hook `tool.definition` (`oc:packages/opencode/src/tool/registry.ts:318` «plugin.trigger("tool.definition"»). Hook smí přepsat `description` a `parameters`. czek-guard tímto hookem zkracuje popisy `bash`, `compress` a `task` (kapitola 14).

### 2.3 Odebrání nástrojů před požadavkem na model

Registr nástroje neodfiltruje podle oprávnění. To dělá až `resolveTools` (`oc:packages/opencode/src/session/llm/request.ts:209` «function resolveTools(»): nástroj se do požadavku nepošle, pokud (a) `Permission.disabled` vrátí jeho název, tedy poslední pravidlo (z pravidel agenta a relace), jehož klíč oprávnění sedí, má `pattern: "*"` a `action: "deny"`, nebo (b) `user.tools[<id>] === false`, kde `user` je uživatelská zpráva daného kroku (`oc:packages/opencode/src/session/llm/request.ts:214` «input.user.tools?.[k] !== false»).

Konfigurační klíč `tools` se do `user.tools` nedostává. Při načtení konfigurace se převede na oprávnění: `true` → `allow`, `false` → `deny`, jména `write`, `edit` a `patch` na klíč `edit` (`oc:packages/opencode/src/config/config.ts:567` «if (result.tools) {»). Klíče z `permission` mají přednost (`oc:packages/opencode/src/config/config.ts:577` «mergeDeep(perms, result.permission ?? {})»).

Mapování oprávnění (`oc:packages/opencode/src/permission/index.ts:205` «const edits = ["edit", "write", "apply_patch"]»): `edit`, `write`, `apply_patch` se kontrolují pod klíčem `edit`; `list_mcp_resources`, `list_mcp_resource_templates`, `read_mcp_resource` pod klíčem `read`; ostatní pod svým id.

Nástroje z pluginů stojí v seznamu za vestavěnými a `resolveTools` je ukládá do mapy podle id, takže nástroj pluginu se stejným id jako vestavěný ho nahradí (tak czek-guard nahrazuje `glob` a `grep`). Filtr podle modelu platí i pro ně. Vrátí-li `tool.definition` jiné `parameters` a nenastaví-li `jsonSchema`, schéma se odvodí z nových `parameters` (`oc:packages/opencode/src/tool/registry.ts:320` «output.parameters === tool.parameters»). Výsledné schéma ještě upraví `ProviderTransform.schema` podle modelu (`oc:packages/opencode/src/session/tools.ts:98` «ProviderTransform.schema(input.model»).

## 3. Obecné zkrácení výstupu (`tool/truncate.ts`)

Platí pro každý výstup, který nenese `metadata.truncated` (`oc:packages/opencode/src/tool/tool.ts:131`). Nástroje `read`, `glob`, `grep` a `bash` tento klíč nastavují, takže se na ně obecné zkrácení nepoužije; vlastní zkracování mají (kapitoly 5, 7, 8, 9).

- Limity: `MAX_LINES = 2000`, `MAX_BYTES = 50 * 1024` (`oc:packages/opencode/src/tool/truncate.ts:14` «export const MAX_LINES = 2000»). Konfigurace `tool_output.max_lines` a `tool_output.max_bytes` je přepíše (`oc:packages/opencode/src/tool/truncate.ts:80` «cfg?.tool_output?.max_lines ?? MAX_LINES»; číslo řádku je u `limits()`).
- Výstup, který se vejde do obou limitů, se vrací beze změny. Jinak se vezme prefix (`direction: "head"`, výchozí), řádky po jednom, dokud nepřekročí počet řádků nebo bajty (bajty počítané v UTF-8 včetně `\n`).
- Plný text se uloží do souboru `<Global.Path.data>/tool-output/tool_<ascending id>` (`oc:packages/opencode/src/tool/truncation-dir.ts:4` «path.join(Global.Path.data, "tool-output")»).
- Výsledný `content`: `<prefix>\n\n...<N> lines truncated...\n\n<hint>`, kde `<N>` je počet vynechaných řádků, nebo bajtů, pokud zastavil bajtový limit (`bytes`).
- Hint, pokud je agent `task`-kapabilní (`hasTaskTool`, agent nemá pro `task` pravidlo `deny`): `The tool call succeeded but the output was truncated. Full output saved to: <file>` a druhý řádek `Use the Task tool to have explore agent process this file with Grep and Read (with offset/limit). Do NOT read the full file yourself - delegate to save context.` Bez `task`: druhý řádek `Use Grep to search the full content or Read with offset/limit to view specific sections.` (`oc:packages/opencode/src/tool/truncate.ts:130` «Use the Task tool to have explore agent process this file»).
- Úklid: každou hodinu, první běh 1 minutu po startu; smaže soubory s prefixem `tool_` a `mtime` starší než 7 dní (`oc:packages/opencode/src/tool/truncate.ts:12` «const RETENTION = Duration.days(7)», `oc:packages/opencode/src/tool/truncate.ts:145` «Effect.repeat(Schedule.spaced(Duration.hours(1)))»).

## 4. Oprávnění (`permission/`)

### 4.1 Vyhodnocení pravidla

`evaluate(permission, pattern, ...rulesets)` projde pravidla spojená ze všech sad (`flat()`) a vezme **poslední** shodu (`findLast`) podle wildcardu u oprávnění i u vzoru. Když nic nesedí, vrátí `{ action: "ask", permission, pattern: "*" }` (`oc:packages/opencode/src/permission/index.ts:32` «.findLast((rule) => Wildcard.match(permission, rul»; výchozí `ask` na `oc:packages/opencode/src/permission/index.ts:33` «action: "ask",»).

Konfigurace se převádí `fromConfig`: řetězec `"allow"` znamená pravidlo `pattern: "*"`; objekt `{ vzor: akce }` dává pravidlo na každý vzor. Vzor začínající `~/`, `~`, `$HOME/` nebo `$HOME` se rozbalí na domovský adresář (`oc:packages/opencode/src/permission/index.ts:179` «if (pattern.startsWith("~/"))»).

### 4.2 Průběh `ask`

1. Pro každý vzor požadavku se vezme `evaluate(permission, vzor, ruleset, approved)`. `approved` je seznam pravidel přidaných tlačítkem „always“ a je na konci, takže vyhrává.
2. `deny` → okamžitě `DeniedError` s pravidly, která se k oprávnění vztahují.
3. `allow` → pokračuje se dalším vzorem. Pokud žádný vzor nevyžaduje dotaz, `ask` skončí bez čekání.
4. Jinak se vytvoří žádost s id, uloží do `pending`, publikuje se událost `Asked` a volání čeká na `Deferred` (`oc:packages/opencode/src/permission/index.ts:100` «yield* events.publish(Event.Asked, info)»).
5. Odpověď (`reply`):
   - `once` → jen tato žádost se schválí;
   - `always` → do `approved` se přidají pravidla `allow` pro každý vzor z `always` a schválí se i čekající žádosti stejné relace, které teď projdou (`oc:packages/opencode/src/permission/index.ts:145` «for (const pattern of existing.info.always) {»);
   - `reject` → žádost se odmítne. S textem `message` vznikne `CorrectedError` (zpětná vazba modelu), bez něj `RejectedError`. Všechny čekající žádosti stejné relace se také odmítnou (`oc:packages/opencode/src/permission/index.ts:121` «if (input.reply === "reject") {»).
6. Stav `pending` a `approved` žije v paměti instance; při ukončení se čekající žádosti odmítnou (`oc:packages/opencode/src/permission/index.ts:54` «yield* Effect.addFinalizer(() =>»).

Texty chyb, které dostane model jako výsledek nástroje:

| Chyba | Text | Kotva |
|---|---|---|
| `DeniedError` | `The user has specified a rule which prevents you from using this specific tool call. Here are some of the relevant rules <JSON pravidel>` | `oc:packages/core/src/v1/permission.ts:25` «The user has specified a rule which prevents you» |
| `RejectedError` | `The user rejected permission to use this specific tool call.` | `oc:packages/core/src/v1/permission.ts:9` «The user rejected permission to use this specific» |
| `CorrectedError` | `The user rejected permission to use this specific tool call with the following feedback: <text>` | `oc:packages/core/src/v1/permission.ts:17` «with the following feedback» |
| odmítnutá otázka | `The user dismissed this question` | `oc:packages/opencode/src/question/index.ts:29` «The user dismissed this question» |

Po `RejectedError` (oprávnění i otázka) se smyčka agenta zastaví, pokud konfigurace nemá `experimental.continue_loop_on_deny: true` (`oc:packages/opencode/src/session/processor.ts:647` «continue_loop_on_deny !== true»).

### 4.3 Klíče oprávnění nástrojů

| Nástroj | Klíč | Vzory (`patterns`) | `always` | Zdroj |
|---|---|---|---|---|
| `read` | `read` | relativní cesta k souboru nebo adresáři | `*` | `oc:packages/opencode/src/tool/read.ts:256` «permission: "read",» |
| `write`, `edit`, `apply_patch` | `edit` | relativní cesty | `*` | `oc:packages/opencode/src/tool/write.ts:56` «patterns: [path.relative(instance.worktree, filepath)],» |
| `glob` | `glob` | pattern | `*` | `oc:packages/opencode/src/tool/glob.ts:29` «permission: "glob",» |
| `grep` | `grep` | pattern obsahu | `*` | `oc:packages/opencode/src/tool/grep.ts:40` «permission: "grep",» |
| `bash` | `external_directory` pro cesty mimo projekt, pak `bash` pro příkazy | dir/* nebo prefixy příkazů | prefix + ` *` | `oc:packages/opencode/src/tool/shell.ts:284` «permission: ShellID.ToolID,» |
| `external_directory` | `external_directory` | `<adresář>/*` | stejný vzor | `oc:packages/opencode/src/tool/external-directory.ts:36` «permission: "external_directory",» |
| `webfetch` | `webfetch` | URL | `*` | `oc:packages/opencode/src/tool/webfetch.ts:40` «permission: "webfetch",» |
| `websearch` | `websearch` | dotaz | `*` | `oc:packages/opencode/src/tool/websearch.ts:120` «permission: "websearch",» |
| `task` | `task` | `subagent_type` | `*` | `oc:packages/opencode/src/tool/task.ts:121` «permission: id,» |
| `skill` | `skill` | jméno skillu | jméno skillu | `oc:packages/opencode/src/tool/skill.ts:28` «permission: "skill",» |
| `todowrite` | `todowrite` | `*` | `*` | `oc:packages/opencode/src/tool/todo.ts:25` «permission: "todowrite",» |
| `question` | žádný dotaz na oprávnění; pravidlo `deny` jen skryje nástroj | — | — | `oc:packages/opencode/src/tool/question.ts:24` «const answers = yield* question.ask({» |
| `doom_loop` | `doom_loop` | jméno nástroje | jméno nástroje | `oc:packages/opencode/src/session/processor.ts:373` «permission: "doom_loop",» |

Zvláštní případy:

- Bash rozděluje příkaz přes tree-sitter (kapitola 6.3), takže ptá na každý příkaz zvlášť.
- `doom_loop`: pokud jsou poslední 3 části zprávy (`DOOM_LOOP_THRESHOLD`, `oc:packages/opencode/src/session/processor.ts:29` «const DOOM_LOOP_THRESHOLD = 3») volání téhož nástroje se stejným vstupem (JSON), zeptá se agenta na `doom_loop` (`oc:packages/opencode/src/session/processor.ts:356` «parts.slice(-DOOM_LOOP_THRESHOLD)»).

### 4.4 Výchozí pravidla agentů (`oc:packages/opencode/src/agent/agent.ts`)

Základ `defaults` (`oc:packages/opencode/src/agent/agent.ts:119` «const defaults = Permission.fromConfig({»):

- `"*": "allow"`, `doom_loop: "ask"`, `question: "deny"`, `plan_enter` a `plan_exit` `deny`;
- `external_directory`: `"*": "ask"`, plus `allow` pro `Truncate.GLOB` (`<tool-output>/*`), dočasný adresář, adresáře skillů a referencí;
- `read`: `"*": "allow"`, `"*.env": "ask"`, `"*.env.*": "ask"`, `"*.env.example": "allow"` (`oc:packages/opencode/src/agent/agent.ts:132` «"*.env": "ask",»).

Agent `build` (výchozí primární): základ plus `question: allow`, `plan_enter: allow`. Agent `plan`: `question: allow`, `plan_exit: allow`, edit `"*": deny` s výjimkou `.opencode/plans/*.md` a `<data>/plans/*.md`, `task.general: deny`. Agent `explore`: `"*": deny`, povoleny `grep`, `glob`, `list`, `bash`, `webfetch`, `websearch`, `read`. Agenti `general` (subagent: `todowrite: deny`), `compaction`, `title`, `summary` (`*: deny`). Uživatelské `permission` se přidá až za pravidla agenta (`oc:packages/opencode/src/agent/agent.ts:138` «const user = Permission.fromConfig(cfg.permission ?? {})»).

## 5. `read` (čtení souboru nebo adresáře)

Schéma (`oc:packages/opencode/src/tool/read.ts:29` «The absolute path to the file or directory to read»):

| Pole | Typ | Význam |
|---|---|---|
| `filePath` | string | absolutní cesta; relativní se řeší proti adresáři instance |
| `offset` | nezáporné celé číslo, volitelné | první řádek, 1-indexovaný |
| `limit` | nezáporné celé číslo, volitelné | počet řádků, výchozí 2000 (`oc:packages/opencode/src/tool/read.ts:34` «The maximum number of lines to read (defaults to 2000)») |

Postup (`oc:packages/opencode/src/tool/read.ts:229` «const run = Effect.fn("ReadTool.execute")»):

1. Cesta se normalizuje (na Windows `FSUtil.normalizePath`). `title` je cesta relativně k worktree.
2. `stat`; chyba NotFound dává `undefined`.
3. Kontrola externího adresáře (`assertExternalDirectoryEffect`, `kind` podle typu). Vypnutelné `ctx.extra.bypassCwdCheck`.
4. `ctx.ask` s `permission: "read"`.
5. Neexistuje → `miss`: výpis adresáře, vezmou se jména, která obsahují název souboru nebo jsou jeho částí (bez ohledu na velikost písmen), nejvýš 3 (`oc:packages/opencode/src/tool/read.ts:87` «.slice(0, 3),»). Chyba: `File not found: <cesta>` a pokud něco nalezeno, dále řádek `Did you mean one of these?` a výpisy (`oc:packages/opencode/src/tool/read.ts:94` «Did you mean one of these?»).
6. Adresář → výpis položek seřazený `localeCompare`; podadresáře mají `/`; symlink se zjišťuje `stat`em. Výstup: `<path>…</path>`, `<type>directory</type>`, `<entries>`, položky, pak `(Showing N of M entries. Use 'offset' parameter to read beyond entry K)` nebo `(M entries)`.
7. Soubor: načtou se instrukce (`instruction.resolve`, soubory typu AGENTS.md; kapitola Nejasné). Čte se vzorek 4096 bajtů (`oc:packages/opencode/src/tool/read.ts:18` «const SAMPLE_BYTES = 4096»), zjistí se MIME.
8. Obrázek (`image/jpeg`, `image/png`, `image/gif`, `image/webp`) nebo PDF: celý soubor se pošle jako příloha `data:<mime>;base64,…`; text výsledku je `Image read successfully`, resp. `PDF read successfully` (`oc:packages/opencode/src/tool/read.ts:308` «const msg = isPdfAttachment(mime)»).
9. Binární soubor → `Cannot read binary file: <cesta>`. Binární je: přípona `.zip .tar .gz .exe .dll .so .class .jar .war .7z .doc .docx .xls .xlsx .ppt .pptx .odt .ods .odp .bin .dat .obj .o .a .lib .wasm .pyc .pyo`; nebo vzorek obsahuje bajt `0`; nebo více než 30 % bajtů je netisknutelných (`oc:packages/opencode/src/tool/read.ts:226` «return nonPrintableCount / bytes.length > 0.3»; netisknutelné: `< 9` nebo `13 < b < 32`, `oc:packages/opencode/src/tool/read.ts:221` «bytes[i] < 9 || (bytes[i] > 13»).
10. Čtení po řádcích (`lines`): přeskočí `offset-1` řádků; bere nejvýš `limit` řádků; řádek delší než 2000 znaků se zkrátí na 2000 a připojí se `... (line truncated to 2000 chars)` (`oc:packages/opencode/src/tool/read.ts:15` «(line truncated to ${MAX_LINE_LENGTH} chars)»); součet bajtů řádků (s `\n`) nesmí přesáhnout 50 KiB, jinak čtení skončí s `cut`.
11. `offset` za koncem souboru → `Offset <N> is out of range for this file (<M> lines)`, pokud `M < offset` a není to prázdný soubor s offsetem 1 (`oc:packages/opencode/src/tool/read.ts:334` «is out of range for this file»).
12. Výstup: `<path>…</path>`, `<type>file</type>`, `<content>`, řádky ve tvaru `<číslo>: <text>`, pak patička:
    - `cut` → `(Output capped at 50 KB. Showing lines a-b. Use offset=c to continue.)`;
    - `more` → `(Showing lines a-b of N. Use offset=c to continue.)`;
    - jinak `(End of file - total N lines)`;
    - a nakonec `</content>`.
13. Na pozadí se spustí LSP `touchFile` bez čekání na diagnostiku (`oc:packages/opencode/src/tool/read.ts:119` «lsp.touchFile(filepath).pipe(Effect.ignoreCause»).
14. Pokud existují načtené instrukce, připojí se blok `<system-reminder>…</system-reminder>` (`oc:packages/opencode/src/tool/read.ts:356` «<system-reminder>»).

Další chování:

- `offset: 0` i chybějící `offset` znamenají 1 (`oc:packages/opencode/src/tool/read.ts:267` «const offset = params.offset \|\| 1»). U adresáře offset za koncem není chyba, vrátí se prázdný seznam.
- Délka řádku se měří ve znacích JavaScriptu; přípona zkrácení je `... (line truncated to 2000 chars)`.
- Instrukce (`instruction.resolve`): od adresáře čteného souboru se jde nahoru, dokud cesta začíná adresářem instance a není mu rovna. V každém adresáři se vezme první z `AGENTS.md`, `CLAUDE.md` (ne při vypnutém Claude promptu), `CONTEXT.md`. Přeskočí se samotný čtený soubor, soubory už v systémovém promptu, soubory zapsané v `metadata.loaded` dřívějších nezhuštěných čtení a soubory už přidané v této zprávě asistenta. Každý blok má tvar `Instructions from: <cesta>` a obsah (`oc:packages/opencode/src/session/instruction.ts:193` «while (current.startsWith(root) && current !== root)», `oc:packages/opencode/src/session/instruction.ts:213` «Instructions from:»).
- Tyto instrukce se připojují za `</content>` a nepočítají se do limitu 50 KiB.

Ukládá se `metadata`: `preview` (prvních 20 řádků), `truncated`, `loaded`, `display` (typ, cesta, text, rozsah řádků, celkový počet řádků).

## 6. `write` (přepsání celého souboru)

Schéma: `content` (`oc:packages/opencode/src/tool/write.ts:21` «The content to write to the file») a `filePath` (`oc:packages/opencode/src/tool/write.ts:23` «must be absolute, not relative»; relativní se řeší proti adresáři instance).

Postup (`oc:packages/opencode/src/tool/write.ts:39`):

1. Cesta, kontrola externího adresáře.
2. `exists` (`existsSafe`). Zdroj se čte přes `Bom.readFile` (BOM se zachová); nový soubor má prázdný text.
3. Nový obsah se rozdělí na BOM a text. Výsledný BOM je BOM zdroje, nebo BOM nového obsahu.
4. Diff: `trimDiff(createTwoFilesPatch(…))`. `ctx.ask` s `permission: "edit"` a `metadata: { filepath, diff }`.
5. Zápis `writeWithDirs` (vytvoří chybějící rodičovské adresáře). Pak `format.file` (kapitola 15); pokud formátoval, znovu se synchronizuje BOM.
6. Publikují se události `FileSystem.Event.Edited` a `Watcher.Event.Updated` (`change` nebo `add`).
7. Výstup: `Wrote file successfully.` a LSP diagnostika (kapitola 16): chyby aktuálního souboru pod `LSP errors detected in this file, please fix:`, u dalších souborů pod `LSP errors detected in other files:`, nejvýš 5 dalších souborů (`oc:packages/opencode/src/tool/write.ts:18` «const MAX_PROJECT_DIAGNOSTICS_FILES = 5»).

Popis nástroje (`tool/write.txt`, krátký, bez limitů): přepisuje existující soubor; existující soubor se má nejdřív přečíst nástrojem Read; upřednostňuje úpravu; nevytváří dokumentaci bez žádosti; emoji jen na přání. Popis obsahuje větu `This tool will fail if you did not read the file first.` (`oc:packages/opencode/src/tool/write.txt:5` «This tool will fail if you did not read the file»); kód žádnou takovou kontrolu nemá. `write` nepoužívá zámek na soubor jako `edit`.

## 7. `edit` (náhrada textu)

Schéma (`oc:packages/opencode/src/tool/edit.ts:47`):

| Pole | Popis v kódu |
|---|---|
| `filePath` | `The absolute path to the file to modify` |
| `oldString` | `The text to replace` |
| `newString` | `must be different from oldString` |
| `replaceAll` | `Replace all occurrences of oldString (default false)` |

Postup (`oc:packages/opencode/src/tool/edit.ts:70`):

1. Prázdný `filePath` → `filePath is required`. `oldString === newString` → `No changes to apply: oldString and newString are identical.` (`oc:packages/opencode/src/tool/edit.ts:76`).
2. Cesta (relativní proti instanci), kontrola externího adresáře.
3. Zámek na cestu: `Semaphore(1)` v mapě `locks` podle normalizované cesty (`oc:packages/opencode/src/tool/edit.ts:42` «const next = Semaphore.makeUnsafe(1)»). Souběžné úpravy stejného souboru běží po jedné.
4. `oldString === ""`:
   - soubor existuje → `oldString cannot be empty when editing an existing file. Provide the exact text…` (`oc:packages/opencode/src/tool/edit.ts:94`);
   - jinak se vytvoří nový soubor s `newString`, `ask` na `edit`, zápis, formát, události `add`.
5. Soubor neexistuje → `File <cesta> not found`; adresář → `Path is a directory, not a file: <cesta>` (`oc:packages/opencode/src/tool/edit.ts:125`).
6. Čtení s BOM. Konce řádků: `detectLineEnding` (CRLF, pokud obsah obsahuje `\r\n`, jinak LF; `oc:packages/opencode/src/tool/edit.ts:27`). `oldString` i `newString` se nejdřív převedou na `\n` a pak na konec řádku souboru.
7. `replace(obsah, old, new, replaceAll)` (kapitola 7.1). Výsledek se rozdělí na BOM a text.
8. Diff (`createTwoFilesPatch` nad texty s LF), `ctx.ask` s `permission: "edit"`, `metadata: { filepath, diff }`.
9. Zápis, formát (kapitola 15), události `FileSystem.Event.Edited` a `Watcher.Event.Updated` `change`, přepočet diffu po formátu.
10. `ctx.metadata` s `diff`, `filediff` (`file`, `patch`, `additions`, `deletions` z `diffLines`).
11. Výstup: `Edit applied successfully.` a při chybách LSP v tomto souboru blok `LSP errors detected in this file, please fix:` (kapitola 16).

`trimDiff` odstraní z řádků diffu (`+`, `-`, mezera; ne `---`/`+++`) společné nejmenší odsazení neprázdných řádků (`oc:packages/opencode/src/tool/edit.ts:646` «export function trimDiff(diff: string): string»). Diff jde do dotazu na oprávnění a do metadat, ne do výstupu pro model.

### 7.1 Hledání místa náhrady

`replace` (`oc:packages/opencode/src/tool/edit.ts:682` «export function replace(content: string, oldString») zkouší tyto strategie v tomto pořadí (`oc:packages/opencode/src/tool/edit.ts:694` «for (const replacer of [»):

1. `SimpleReplacer` – přesná shoda.
2. `LineTrimmedReplacer` – shoda řádek po řádku po `trim()`.
3. `BlockAnchorReplacer` – blok o aspoň 3 řádcích: první a poslední řádek se shodují po `trim()`; délka se smí lišit nejvýš o `max(1, floor(délka*0.25))`; podobnost prostředních řádků (Levenshtein, `1 - d/max`) musí dosáhnout `0.65` (jediný kandidát: průměr s předčasným ukončením; více kandidátů: nejlepší průměr).
4. `WhitespaceNormalizedReplacer` – shoda po sloučení bílých znaků na jednu mezeru.
5. `IndentationFlexibleReplacer` – shoda po odebrání společného odsazení.
6. `EscapeNormalizedReplacer` – rozbalí `\n`, `\t`, `\r`, `\'`, `\"`, `` \` ``, `\\`, `\$` a porovnává.
7. `TrimmedBoundaryReplacer` – shoda po `trim()` celého `oldString`.
8. `ContextAwareReplacer` – aspoň 3 řádky; první a poslední řádek se shodují po `trim()`; alespoň 50 % neprázdných prostředních řádků se shoduje přesně po `trim()` (`oc:packages/opencode/src/tool/edit.ts:635` «matchingLines / totalNonEmptyLines >= 0.5»).
9. `MultiOccurrenceReplacer` – všechny přesné výskyty.

Pro každý nalezený `search` platí:

- `indexOf` < 0 → další;
- `isDisproportionate(search, oldString)` → `Refusing replacement because the matched span is much larger than oldString. Re-read the file and provide the full exact oldString for the intended replacement.` Podmínka: počet řádků `search` ≥ `max(oldLines + 3, oldLines * 2)`, nebo (u více řádků `oldString`) délka `search.trim()` > `max(old.trim()+500, old.trim()*4)` (`oc:packages/opencode/src/tool/edit.ts:734` «if (searchLines >= Math.max(oldLines + 3»);
- `replaceAll` → `content.replaceAll(search, newString)` (`oc:packages/opencode/src/tool/edit.ts:715` «return content.replaceAll(search, newString)»); `newString` je tu náhradní řetězec JavaScriptu, takže `$$`, `$&`, `` $` `` a `$'` se vyhodnotí; při jedné náhradě se text vkládá doslova;
- jinak výskyt musí být jediný (`lastIndexOf` se shoduje), jinak se zkouší další strategie.

Když žádná strategie nic nenajde: `Could not find oldString in the file. It must match exactly, including whitespace, indentation, and line endings.` (`oc:packages/opencode/src/tool/edit.ts:725`). Když něco našla, ale není jednoznačné: `Found multiple matches for oldString. Provide more surrounding context to make the match unique.` (`oc:packages/opencode/src/tool/edit.ts:728`).

Podmínky jednotlivých strategií: `LineTrimmedReplacer` a `BlockAnchorReplacer` zahodí prázdný poslední řádek hledaného textu; `BlockAnchorReplacer` bere pro každý první řádek jen nejbližší shodný poslední řádek o aspoň 2 řádky níž a bez prostředních řádků má podobnost 1,0; `WhitespaceNormalizedReplacer` zkouší i část jednoho řádku (slova spojená `\s+`) a víceřádkové bloky; `TrimmedBoundaryReplacer` běží jen když se `oldString.trim()` liší od `oldString`; `ContextAwareReplacer` vyžaduje blok se stejným počtem řádků.

Popis (`tool/edit.txt`): „Performs exact string replacements in files.“ a „Use `replaceAll` for replacing and renaming strings across the file.“. Popis uvádí, že úprava selže bez předchozího čtení a že chybová hláška je `oldString not found in content`; kód ani hlášku nemá (kapitola Nejasné a Podezření).

## 8. `apply_patch` (jen modely `gpt-`)

Schéma: `patchText` (`oc:packages/opencode/src/tool/apply_patch.ts:19` «The full patch text that describes all changes to be made»).

Formát: obálka `*** Begin Patch` … `*** End Patch`; hlavičky `*** Add File: <cesta>`, `*** Delete File: <cesta>`, `*** Update File: <cesta>` s volitelným `*** Move to: <cesta>`. Řádky `+` jsou nový obsah; u aktualizace se `@@ <kontext>` otevírá blok, řádky ` ` (mezera) = kontext, `-` = odebrat, `+` = přidat, `*** End of File` kotví na konec souboru (`oc:packages/opencode/src/patch/index.ts:108` «if (lines[i].startsWith("@@")) {»; `oc:packages/opencode/src/patch/index.ts:121` «changeLine === "*** End of File"»). Před parsováním se odstraní obal heredoc (`stripHeredoc`).

Postup (`oc:packages/opencode/src/tool/apply_patch.ts:30`):

1. Prázdný `patchText` → `patchText is required`. Chyba parseru → `apply_patch verification failed: <chyba>`. Bez hunků: `patch rejected: empty patch` (jen obálka), jinak `apply_patch verification failed: no hunks found`.
2. Ověření všech hunků **před** zápisem: pro každou cestu `assertExternalDirectoryEffect`; `add` vytvoří obsah (přidá `\n` na konec, pokud chybí); `update` vyžaduje existující soubor (`Failed to read file to update: <cesta>`) a spočítá nový obsah z kontextů; `delete` vyžaduje čitelný soubor.
3. Jeden `ctx.ask` s `permission: "edit"` a seznamem všech cest.
4. Zápisy po jednom: add/update zápis, move = zápis nové cesty a smazání staré, delete = smazání. Po každém formátování (kapitola 15) a události.
5. LSP: `touchFile` s režimem `document` pro každý nesmazaný soubor, pak diagnostika (kapitola 16).
6. Výstup: `Success. Updated the following files:` a řádky `A <cesta>` (přidáno), `D <cesta>` (smazáno), `M <cesta>` (změněno, u přesunu cílová cesta); pak bloky `LSP errors detected in <cesta>, please fix:`.

Parser: chybějící značky → `Invalid patch format: missing Begin/End markers` (`oc:packages/opencode/src/patch/index.ts:199` «missing Begin/End markers»). Řádky mimo hlavičky se přeskakují. U `Add File` se berou jen řádky začínající `+`. U `Update File` se řádky mimo blok `@@` zahazují a blok končí dalším `@@` nebo řádkem začínajícím `***`. Heredoc obal odpovídá `^(?:cat\s+)?<<['"]?(\w+)['"]?\s*\n([\s\S]*?)\n\1\s*$`.

Skládání obsahu: kontext za `@@` se hledá od aktuální pozice a pozice se posune za něj. Blok bez odebíraných a kontextových řádků (jen `+`) se vloží na **konec souboru**, i když má `@@` kontext (`oc:packages/opencode/src/patch/index.ts:361` «if (chunk.old_lines.length === 0) {»). Výsledek vždy končí `\n`.

Více hunků pro tentýž soubor se ověřuje každý proti obsahu na disku (zapisuje se až potom), takže poslední zápis přepíše dřívější. `Move to:` se stejnou cestou soubor zapíše a hned smaže (`oc:packages/opencode/src/tool/apply_patch.ts:240` «yield* afs.remove(change.filePath)»). `title` výsledku je celý text výstupu.

Hledání kontextu v souboru (`oc:packages/opencode/src/patch/index.ts:460` «function seekSequence(lines»): čtyři průchody v pořadí přesně → `trimEnd` → `trim` → normalizace Unicode interpunkce (uvozovky, pomlčky, tři tečky, nezlomitelná mezera). Při `is_end_of_file` se nejdřív hledá od konce souboru. Pokud pattern končí prázdným řádkem a nenalezne se, zkusí se bez něj.

Chybové texty: `Failed to find context '<kontext>' in <cesta>` (`oc:packages/opencode/src/patch/index.ts:355`), `Failed to find expected lines in <cesta>:` s přehledem očekávaných řádků (`oc:packages/opencode/src/patch/index.ts:388`).

## 9. `glob`

Schéma: `pattern` (glob), `path` (adresář; volitelný; výchozí adresář instance). Popis `glob.txt`: rychlé vyhledání podle vzoru; pro otevřené hledání nástroj `Task`. V czek-ai je tento vestavěný nástroj při běžícím czek-guard nahrazen vlastním (kapitola 23.5).

Postup (`oc:packages/opencode/src/tool/glob.ts:25` «execute: (params: { pattern: string; path?: string }»): `ctx.ask` na `glob`; `path` relativně k instanci; je-li to soubor → `glob path must be a directory: <cesta>`; kontrola externího adresáře; `ripgrep.glob({ cwd, pattern, limit: 100 })` (`oc:packages/opencode/src/tool/glob.ts:49` «const limit = 100»). Ripgrep běží jako `rg --no-config --files --glob=<pattern> --glob=!**/.git/** .` (`oc:packages/core/src/ripgrep.ts:162` «"--files",»): bez `--hidden` (skryté soubory se nevypisují), s respektováním ignorovacích souborů a bez řazení. Výstup: absolutní cesty po řádcích; prázdný výsledek `No files found`; při 100 výsledcích (i když jich je přesně 100) přidá `(Results are truncated: showing first 100 results. Consider using a more specific path or pattern.)`. `metadata`: `count`, `truncated`.

## 10. `grep` (hledání v obsahu)

Schéma: `pattern` (regulární výraz, `oc:packages/opencode/src/tool/grep.ts:11` «The regex pattern to search for in file contents»), `path` (adresář nebo soubor), `include` (např. `*.{ts,tsx}`). V czek-ai je při běžícím czek-guard nahrazen vlastním (kapitola 23.5).

Postup (`oc:packages/opencode/src/tool/grep.ts:35` «if (!params.pattern) {»): prázdný `pattern` → `pattern is required`; `ctx.ask` na `grep`; cesta (výchozí instance) se kontroluje jako externí adresář; u souboru je `cwd` jeho rodič; `ripgrep.grep({ cwd, pattern, include, limit: 100 })` (`oc:packages/opencode/src/tool/grep.ts:63` «const result = yield* ripgrep.grep({»). Jméno souboru se ripgrepu nepředává (vstup `file` zůstane prázdný), takže při `path` ukazujícím na soubor se prohledá celý jeho adresář včetně podadresářů.

Ripgrep: `rg --no-config --json --hidden --no-messages [--glob=<include>] --glob=!**/.git/** -- <pattern> .` (`oc:packages/core/src/ripgrep.ts:222` «"--no-config",»). Text řádku delší než 2000 znaků se zkrátí na 2000 a připojí se `...` (`oc:packages/core/src/ripgrep.ts:268` «match.lines.text.length > 2_000»). Záznam JSON větší než 64 KiB ukončí celé hledání chybou `Ripgrep JSON record exceeded 65536 bytes` (`oc:packages/core/src/ripgrep.ts:234` «Ripgrep JSON record exceeded»). Neplatný regulární výraz (kód 2 a `regex parse error`) vrátí jako chybu text `stderr`.

Výstup: `Found N matches` (při 100 výsledcích ` (more matches available)`), pak pro každý soubor `<cesta>:` a řádky `  Line <č>: <text>`, mezi soubory prázdný řádek; při 100 výsledcích navíc `(Results truncated. Consider using a more specific path or pattern.)`. Bez výsledků `No files found`. `metadata`: `matches`, `truncated`; protože klíč `truncated` existuje, obecné zkrácení se nepoužije.

Popis `grep.txt`: regex podle ripgrepu; pro počty doporučuje `rg` přes bash.

## 11. `bash` (příkazový shell)

Id je `bash` (`oc:packages/opencode/src/tool/shell/id.ts:16` «export const ToolID = "bash"»); nástroj se v kódu jmenuje `ShellTool`, soubor `tool/shell.ts`.

### 11.1 Schéma

| Pole | Popis v kódu |
|---|---|
| `command` | `The command to execute` |
| `timeout` | `Optional timeout in milliseconds` (kladné celé číslo, `PositiveInt`) |
| `workdir` | `Use this instead of 'cd' commands.` (adresář spuštění; výchozí adresář instance) |

### 11.2 Popis pro model

Šablona `tool/shell/shell.txt` se skládá z úvodní věty (`${intro}`), řádku `Be aware: OS: ${os}, Shell: ${shell}`, odstavce o `workdir`, věty o dočasném adresáři `<tmp>/opencode`, věty `IMPORTANT: This tool is for terminal operations…`, sekce příkazů podle shellu z `tool/shell/prompt.ts` a oddílu `# Git and GitHub`. Má přes 700 znaků. První věta pro bash: `Executes a given bash command in a persistent shell session with optional timeout, ensuring proper handling and security measures.` (`oc:packages/opencode/src/tool/shell/prompt.ts:259` «Executes a given bash command in a persistent»). Poslední řádek šablony: `- Use \`gh\` for GitHub tasks, including PRs, issues, checks, and releases; return the PR URL when done.` (`oc:packages/opencode/src/tool/shell/shell.txt:21` «for GitHub tasks, including PRs»). Do sekce se dosazuje výchozí timeout (`oc:packages/opencode/src/tool/shell/prompt.ts:97` «commands will time out after ${defaultTimeoutMs}ms»), limity výstupu a rada k řetězení příkazů (`;` s `if ($?)` pro Windows PowerShell 5.1, `&&` jinak). Úvod pro `cmd`, `pwsh` a `powershell` je `Executes a given <jméno> command with optional timeout, …`. Skutečné spouštění není trvalá relace: každé volání startuje nový proces.

Výběr shellu (`Shell.acceptable`, `oc:packages/core/src/shell.ts:214` «export function acceptable(configShell?: string)»): nastavený `shell` z konfigurace, jinak proměnná `SHELL`; `fish` a `nu` se odmítnou; když nic nevyjde, na Windows první z `pwsh`, `powershell`, Git Bash, `COMSPEC` (`oc:packages/core/src/shell.ts:101` «which("pwsh"), which("powershell"), gitbash()»), na macOS `/bin/zsh`, jinde `bash` nebo `/bin/sh`. Jméno shellu je jméno souboru bez přípony malými písmeny. Výsledek výchozí volby se pamatuje v procesu. czek-ai na Windows bez `SHELL` nastaví serveru OpenCode `SHELL` na Git Bash, pokud ho najde (`src/opencodeServer.js:49` «if (IS_WIN && !env.SHELL) { const b = findGitBash»).

### 11.3 Postup spuštění

1. `cwd` = `workdir` (přes `resolvePath`: na Windows u POSIX shellu se cesta `/c/...` převede přes `cygpath -w`, jinak `path.resolve`), jinak adresář instance (`oc:packages/opencode/src/tool/shell.ts:612`).
2. `timeout` musí podle schématu být kladné celé číslo, takže `0` a záporné hodnoty skončí chybou argumentů; větev `Invalid timeout value: …` v kódu je tím nedosažitelná. Horní mez timeoutu není. Výchozí timeout: `flags.bashDefaultTimeoutMs ?? 2 * 60 * 1000` (`oc:packages/opencode/src/tool/shell.ts:347` «flags.bashDefaultTimeoutMs ?? 2 * 60 * 1000»; proměnná `OPENCODE_EXPERIMENTAL_BASH_DEFAULT_TIMEOUT_MS`, `oc:packages/opencode/src/effect/runtime-flags.ts:53`).
3. Parsování příkazu tree-sitter (gramatika bash nebo PowerShell podle shellu; `oc:packages/opencode/src/tool/shell.ts:311` «const parser = lazy(async () => {»). Chyba parseru: `Failed to parse command`.
4. Sběr oprávnění (`collect`, kapitola 11.4), přidání `cwd` mimo projekt, `ask`.
5. Spuštění `run` (kapitola 11.5).

### 11.4 Co se pod bashem ptá

Pro každý příkaz ve stromu (`descendantsOfType("command")`):

- Příkazy z množiny `FILES` (`cd`, `chdir`, `popd`, `pushd`, `push-location`, `set-location`, `rm`, `cp`, `mv`, `mkdir`, `touch`, `chmod`, `chown`, `cat`, `get-content`, `set-content`, `add-content`, `copy-item`, `move-item`, `remove-item`, `new-item`, `rename-item`; `oc:packages/opencode/src/tool/shell.ts:29` «const FILES = new Set([») a v `cmd` i `CMD_FILES` (`copy`, `del`, `dir`, `erase`, `md`, `mkdir`, `move`, `rd`, `ren`, `rename`, `rmdir`, `type`) berou argumenty jako cesty. Jméno se v PowerShellu a `cmd` porovnává malými písmeny.
  - Mimo PowerShell se přeskočí argumenty začínající `-`, v `cmd` i `/`, u `chmod` i `+`. Cesta se jen zbaví uvozovek a rozbalí `~`.
  - V PowerShellu se po parametru `-destination`, `-literalpath` nebo `-path` bere následující argument; přepínače `-confirm`, `-debug`, `-force`, `-nonewline`, `-recurse`, `-verbose`, `-whatif` a ostatní parametry se přeskočí. Rozbalí se `${env:X}`, `$env:X`, `$HOME`, `$PWD`, `$PSHOME` a `~`.
  - Cesta se uřízne před prvním `*`, `?` nebo `[` (začíná-li jím, ignoruje se). Dynamická cesta se ignoruje: začíná `(` nebo `@(`, obsahuje `$(`, `${`, zpětný apostrof, nebo `$` (v PowerShellu kromě `$env:`). V PowerShellu se odstraní prefix `filesystem::`; jiný prefix `jméno:` delší než jedno písmeno cestu vyřadí.
  - Cíle přesměrování (`>`, `>>`) se nekontrolují.
  - Cesta mimo projekt přidá do `external_directory` svůj adresář (u souboru rodiče) se vzorem `<adresář>/*`. „Projekt“ je adresář instance nebo worktree; worktree `/` (projekt bez gitu) se nepočítá (`oc:packages/opencode/src/project/instance-context.ts:22` «if (ctx.worktree === "/") return false»).
- Ostatní příkazy (nejen `cd`, `pushd` a spol.): `source` příkazu (text uzlu) jde do `bash` jako `patterns`, `always` = `BashArity.prefix(tokens) + " *"`. Pro `cd` a spol. se `bash` neptá (`oc:packages/opencode/src/tool/shell.ts:407` «if (tokens.length && (!cmd || !CWD.has(cmd)))»).
- `BashArity.prefix`: nejdelší prefix z tabulky `ARITY` (počet tokenů pro příkaz, např. `git` 2, `npm run` 3); když nic nesedí, první token (`oc:packages/opencode/src/permission/arity.ts:4` «const arity = ARITY[prefix]»).

Pokud `cwd` není v projektu, přidá se do `external_directory` (`oc:packages/opencode/src/tool/shell.ts:626` «if (!containsPath(cwd, instanceCtx)) scan.dirs.add(cwd)»).

### 11.5 Běh

- Prostředí: `process.env` a přes něj proměnné z hooku `shell.env` (`oc:packages/opencode/src/tool/shell.ts:418` «"shell.env",»).

- Buffer výstupu: držet se má nejvýš `keep = 2 * maxBytes` (`oc:packages/opencode/src/tool/shell.ts:439` «const keep = limits.maxBytes * 2»); starší části se zahodí. Celý text se drží v paměti, dokud má méně než `maxBytes` (`oc:packages/opencode/src/tool/shell.ts:504` «if (Buffer.byteLength(full, "utf-8") > limits.maxBytes)»). Pak se celý dosavadní text zapíše do souboru v truncation adresáři a další data jdou přímo do něj.
- Živý náhled: `metadata.output` = posledních až 30 000 znaků (`MAX_METADATA_LENGTH`, `oc:packages/opencode/src/tool/shell.ts:27`), průběžně přes `ctx.metadata`.
- Běh proces: Windows + PowerShell → `powershell -NoLogo -NoProfile -NonInteractive -Command <příkaz>`; jinak `shell` s příkazem, na Windows bez odpojení, jinak `detached` (`oc:packages/opencode/src/tool/shell.ts:294`). `stdin` je `ignore`.
- Závod: výstup procesu, `abort` ze signálu, nebo časovač `timeout + 100 ms`. Abort: zabíjení s `forceKillAfter: "3 seconds"` (`oc:packages/opencode/src/tool/shell.ts:550`). Timeout: stejné zabíjení a příznak `expired`.
- Zkrácení konečného výstupu: `tail(raw, maxLines, maxBytes)` (od konce; když první řádek nevejde, vezme se jeho konec podle bajtů); je-li zkráceno a soubor ještě není, celý výstup se uloží do souboru.
- Text výsledku: `(no output)`, když je prázdný. Při zkrácení na začátku `...output truncated...`, `Full output saved to: <soubor>`. Za výstupem blok `<shell_metadata>` s řádky `shell tool terminated command after exceeding timeout <N> ms. If this command is expected to take longer and is not waiting for interactive input, retry with a larger timeout value in milliseconds.` nebo `User aborted the command` (`oc:packages/opencode/src/tool/shell.ts:564` «shell tool terminated command after exceeding timeout»).
- `metadata`: `output` (náhled), `exit` (kód, `null` při zabití), `truncated`, `outputPath` (když je soubor).

## 12. `webfetch`

Schéma: `url` (`The URL to fetch content from`), `format` (`text`, `markdown`, `html`; výchozí `markdown`), `timeout` (sekundy, nejvýš 120).

Postup (`oc:packages/opencode/src/tool/webfetch.ts:35`): URL musí začínat `http://` nebo `https://`, jinak `URL must start with http:// or https://`. `ctx.ask` na `webfetch`. Timeout: `min(timeout nebo 30 s, 120 s)` (`oc:packages/opencode/src/tool/webfetch.ts:9`–`11`). Hlavičky: `User-Agent` prohlížeče Chrome 143 na Windows, `Accept` podle formátu, `Accept-Language: en-US,en;q=0.9`. Při 403 s `cf-mitigated: challenge` se požadavek zopakuje s `User-Agent: opencode`. Velikost přes 5 MB (`Content-Length` nebo skutečná) → `Response too large (exceeds 5MB limit)`. Obrázek se vrátí jako příloha `data:` s textem `Image fetched successfully`. Text: `markdown` převede HTML přes Turndown (`atx`, `---`, `-`, fenced, `*`; odstraní `script`, `style`, `meta`, `link`); `text` vynechá obsah `script`, `style`, `noscript`, `iframe`, `object`, `embed`; `html` vrací surový text. Jiné typy než HTML se vrací beze změny. Výsledek nese `title` = `<url> (<content-type>)`. Vypršení: `Request timed out`.

Upřesnění: `timeout` se nekontroluje na zápornou hodnotu; časový limit kryje jen získání odpovědi (hlaviček), čtení těla pod ním není (`oc:packages/opencode/src/tool/webfetch.ts:92` «Effect.timeoutOrElse({ duration: timeout»). Stav mimo 2xx je chyba (`filterStatusOk`). Hlavička `Accept` je pro `markdown` `text/markdown;q=1.0, text/x-markdown;q=0.9, text/plain;q=0.8, text/html;q=0.7, */*;q=0.1`, pro `text` `text/plain;q=1.0, text/markdown;q=0.9, text/html;q=0.8, */*;q=0.1`, pro `html` `text/html;q=1.0, application/xhtml+xml;q=0.9, text/plain;q=0.8, text/markdown;q=0.7, */*;q=0.1`. Převod HTML se dělá jen když `Content-Type` obsahuje `text/html`. Metadata jsou prázdná, takže platí obecné zkrácení (kapitola 3).

Popis `webfetch.txt`: uvádí automatické zvýšení `http` na `https` a možné shrnutí dlouhého obsahu; kód obojí nedělá (kapitola Podezření).

## 13. `websearch`

Schéma: `query`, `numResults` (výchozí 8), `livecrawl` (`fallback` výchozí, `preferred`), `type` (`auto` výchozí, `fast`, `deep`), `contextMaxCharacters` (popis uvádí výchozích 10 000, kód žádnou výchozí hodnotu neposílá).

Výběr providera (`oc:packages/opencode/src/tool/websearch.ts:31` «const override = process.env.OPENCODE_WEBSEARCH_PROVIDER»): 1. proměnná `OPENCODE_WEBSEARCH_PROVIDER` (`exa`/`parallel`); 2. flag parallel; 3. flag exa; 4. jinak podle `checksum(sessionID)` v základu 36: sudé → `exa`, liché → `parallel`.

Volání je jediný HTTP POST JSON-RPC `tools/call` (`id: 1`) s `Accept: application/json, text/event-stream`; z odpovědi (přímý JSON nebo řádky `data: `) se vezme první neprázdný `result.content[].text`. Vypršení: `<jméno vzdáleného nástroje> request timed out`. U `parallel` se posílá i `session_id` a `model_name` (id modelu, nejvýš 100 znaků) a `User-Agent: opencode/<verze>`; `numResults`, `type`, `livecrawl` se tam neposílají. `EXA_API_KEY` se přidává do URL jako `exaApiKey` a čte se jednou při načtení modulu.

Volání: `parallel` → MCP `web_search` na `https://search.parallel.ai/mcp` s `objective` a `search_queries` = dotaz (`oc:packages/opencode/src/tool/mcp-websearch.ts:7` «export const PARALLEL_URL»), hlavička `Authorization` jen s `PARALLEL_API_KEY`. `exa` → MCP `web_search_exa` na adrese z `EXA_API_KEY` (`oc:packages/opencode/src/tool/mcp-websearch.ts:4` «export const EXA_URL = process.env.EXA_API_KEY»). Oba požadavky mají timeout 25 s (`oc:packages/opencode/src/tool/websearch.ts:78`). Prázdný výsledek: `No search results found. Please try a different query.`. Popis: rok se dosazuje do `{{year}}` (`oc:packages/opencode/src/tool/websearch.ts:107`).

Nástroj se nezařadí, pokud registr vyhodnotí `webSearchEnabled` jako nepravdu (kapitola 2.2).

## 14. `task` (podřízený agent)

Schéma: `description` (`A short (3-5 words) description of the task`), `prompt`, `subagent_type`, `task_id` (pokračovat ve starší relaci podřízeného agenta), `command` (volitelné), `background` (jen s `OPENCODE_EXPERIMENTAL_BACKGROUND_SUBAGENTS`).

Postup (`oc:packages/opencode/src/tool/task.ts:92`):

1. `background: true` bez experimentálního flagu → `Background subagents require OPENCODE_EXPERIMENTAL_BACKGROUND_SUBAGENTS=true`.
2. Hloubka relací: projde `parentID`; když `depth >= subagent_depth` (výchozí 1), chyba `Subagent depth limit reached (<N>). Increase "subagent_depth" to allow nested subagents.`. Podřízený agent tedy nemůže spouštět další podřízené, pokud to konfigurace nepovolí.
3. `ctx.ask` na `task` se vzorem `subagent_type` (vynechá se, když `extra.bypassAgentCheck`).
4. Neznámý agent → `Unknown agent type: <typ> is not a valid agent type`.
5. Nová relace (nebo `task_id`): oprávnění `deriveSubagentSessionPermission(parent, subagent)` a navíc `deny` pro `todowrite` (pokud agent nemá vlastní pravidlo), pro `task` (pokud nemá vlastní) a pro `experimental.primary_tools`. Název relace: `<description> (@<agent> subagent)`.
6. Model podřízeného agenta: jeho vlastní, jinak model rodičovské zprávy; `variant` se přebírá jen bez vlastního modelu.
7. Prompt se spustí v nové relaci (`ops.prompt`) s `agent` = jméno podřízeného agenta. Chyba zprávy → `Subagent failed (task_id: <id>): <zpráva>`; chyba nástroje ve výsledku → stejný tvar s chybou nástroje. Výstup = poslední text.
8. Výstup v tagu: `<task id="<sessionID>" state="completed|running|error">`, `<summary>` (u pozadí), `<task_result>` nebo `<task_error>`, `</task>`.
9. Zrušení (abort rodiče) → zrušení podřízené relace.

Podrobnosti:

- `task_id`, který neexistuje, se tiše ignoruje a založí se nová relace (`oc:packages/opencode/src/tool/task.ts:137` «Effect.catchCause(() => Effect.succeed(undefined))»).
- Oprávnění potomka: z pravidel rodičovské relace jen `external_directory` a všechna `deny`, plus `deny` pro `todowrite` a `task`, pokud je potomek sám neuvádí (`oc:packages/opencode/src/agent/subagent-permissions.ts:22` «rule.permission === "external_directory"»).
- Běh jde vždy přes `BackgroundJob` s id podřízené relace. Když úloha s tímto id ještě běží, prompt se k ní přidá (`extend`) a nástroj hned vrátí stav `running` se souhrnem `Background task updated`. Popředí čeká na dokončení nebo na povýšení do pozadí; `error` → chyba úlohy nebo `Task failed`, `cancelled` → `Task cancelled`.
- Výsledek pozadí se vloží do rodičovské relace jako syntetická textová zpráva se stejným tagem `<task>` a souhrnem `Background task completed: <description>` nebo `Background task failed: <description>`.
- Text pro stav `running` po startu začíná `The task is working in the background. You will be notified automatically when it finishes.` (`oc:packages/opencode/src/tool/task.ts:32` «The task is working in the background»).

Popis nástroje doplňuje seznam agentů (kapitola 2.2). Schéma pro model je `BaseParameters` bez `background`, když experimentální pozadí není zapnuto (`oc:packages/opencode/src/tool/task.ts:366` «ToolJsonSchema.fromSchema(BaseParameters)»).

## 15. `skill`

Schéma: `name` (`The name of the skill from available_skills`).

Postup (`oc:packages/opencode/src/tool/skill.ts:22`): `skill.require(name)`; neznámý skill skončí chybou `Skill "<jméno>" not found. Available skills: <seznam nebo none>` (`oc:packages/opencode/src/tool/skill.ts:25` «Effect.catchTag("Skill.NotFoundError"»). `ctx.ask` na `skill`. Výpis souborů skillu přes ripgrep: `!**/SKILL.md`, skryté soubory, `follow: false`, limit 10. Výstup: `<skill_content name="…">` s `# Skill: <jméno>`, obsahem `SKILL.md`, řádkem `Base directory for this skill: <adresář>`, poznámkou `Relative paths in this skill (e.g., scripts/, reference/) are relative to this base directory.`, `Note: file list is sampled.` a seznamem `<file>` v `<skill_files>`.

## 16. `todowrite`

Schéma: `todos` (pole položek `Todo.Info`, `The updated todo list`). `ctx.ask` na `todowrite`; zápis do `Todo` relace; výstup = JSON pole položek s odsazením 2 (každá položka má tři řetězce `content`, `status`, `priority`; hodnoty schéma neomezuje, `oc:packages/schema/src/session-todo.ts:7` «export const Info = Schema.Struct({»); `title` = počet nedokončených (`status !== "completed"`) + ` todos`. Popis `todowrite.txt` (stavy `pending`, `in_progress`, `completed`, `cancelled`; právě jeden `in_progress`).

## 17. `question` a `plan_exit`

- `question`: schéma `questions` = pole `{ question, header, options: [{ label, description }], multiple? }` (`oc:packages/schema/src/v1/question.ts:31` «export const Prompt = Schema.Struct(base)»). Pole `custom` v tomto schématu není, přestože ho popis nástroje zmiňuje (`oc:packages/opencode/src/tool/question.txt:8` «When `custom` is enabled»). Služba uloží žádost do mapy `pending`, publikuje událost a čeká bez časového limitu; odpověď ji splní, odmítnutí nebo ukončení instance ji shodí s `The user dismissed this question`. Výstup `User has answered your questions: "<otázka>"="<odpovědi spojené čárkou>", … You can now continue with the user's answers in mind.`; bez odpovědi `Unanswered`. Titul `Asked N question(s)`. Klient OpenCode má bez proměnné `OPENCODE_CLIENT` hodnotu `cli` (`oc:packages/opencode/src/effect/runtime-flags.ts:56` «Config.withDefault("cli")») a czek-ai ji nenastavuje, takže `question` je v czek-ai zařazen. Agenti `build` a `plan` mají `question: allow`; ostatní výchozí `deny` (kapitola 4.4).
- `plan_exit` (`oc:packages/opencode/src/tool/plan.ts:15`): zeptá se `Plan at <cesta> is complete. Would you like to switch to the build agent and start implementing?` s volbami `Yes` a `No`. `No` → `RejectedError`. `Yes` → do relace se vloží uživatelská zpráva s agentem `build`, modelem posledního uživatelského kroku (jinak výchozí) a textem `The plan at <cesta> has been approved, you can now edit files. Execute the plan` (`synthetic: true`). Výstup `User approved switching to build agent. Wait for further instructions.`

## 18. `invalid`

Nástroj pro nevalidní volání: schéma `tool` + `error`; výstup `The arguments provided to the tool are invalid: <error>` (`oc:packages/opencode/src/tool/invalid.ts:17`), titul `Invalid Tool`. Popis: `Do not use`.

## 19. `lsp` (jen s `OPENCODE_EXPERIMENTAL_LSP_TOOL`)

Schéma: `operation` (`goToDefinition`, `findReferences`, `hover`, `documentSymbol`, `workspaceSymbol`, `goToImplementation`, `prepareCallHierarchy`, `incomingCalls`, `outgoingCalls`), `filePath`, `line` a `character` (celá čísla od 1, povinná i tam, kde se nepoužijí), `query`. Chyby: `File not found: <cesta>`, `No LSP server available for this file type.`; výstup `No results found for <operace>` nebo JSON s odsazením 2. Kontroluje externí adresář.

Ptá se oprávnění `lsp` (`oc:packages/opencode/src/tool/lsp.ts:57` «permission: "lsp",»), volá `touchFile(file, "document")` a pak zvolený dotaz (řádek a sloupec se převádějí na indexy od 0).

## 19a. Nástroje MCP

`resolveTools` přidá za nástroje registru ještě MCP nástroje (jen bez `OPENCODE_EXPERIMENTAL_CODE_MODE`, `oc:packages/opencode/src/session/tools.ts:388` «if (flags.experimentalCodeMode) return tools»).

- Id: `<server>_<nástroj>`, znaky mimo `a-zA-Z0-9_-` nahrazeny `_` (`oc:packages/opencode/src/mcp/catalog.ts:119` «export const toolName = (clientName: string»). Jen servery ve stavu `connected`.
- Popis je popis ze serveru; schéma je vstupní schéma serveru s vynuceným `type: "object"` a `additionalProperties: false`. Hook `tool.definition` se na ně nevztahuje.
- Pořadí: hook `before`, `ctx.ask({ permission: <id>, patterns: ["*"], always: ["*"] })`, `callTool`, hook `after` (dostane surový výsledek MCP).
- Timeout: `timeout` serveru, jinak `experimental.mcp_timeout`; průběžné hlášení postupu limit obnovuje (`oc:packages/opencode/src/mcp/catalog.ts:61` «resetTimeoutOnProgress: true»).
- `isError` → chyba s textovými částmi spojenými prázdným řádkem, jinak `MCP tool returned an error`. Prázdný obsah se `structuredContent` → JSON.
- Text = textové části a textové zdroje spojené `\n\n`, pak obecné zkrácení. Obrázky jsou přílohy. Binární zdroj jiného typu než PDF, GIF, JPEG, PNG, WebP nebo větší než 10 MiB se nahradí poznámkou `[Binary MCP resource omitted: …]`. `title` je prázdný.

Nabízí-li některý server zdroje, přibudou nástroje `list_mcp_resources`, `list_mcp_resource_templates` (volitelný `server`) a `read_mcp_resource` (`server`, `uri`). Ptají se oprávnění `read` se vzory `mcp:<server>:*`, resp. `mcp:<server>:<uri>`. Seznamy vracejí JSON seřazený podle serveru, jména a URI (`oc:packages/opencode/src/session/tools.ts:140` «tools[MCP_RESOURCE_TOOLS.list] = tool({»). Chyby: `MCP server "<s>" is not connected`, `MCP server "<s>" does not support resources`, `Failed to read MCP resource: <s>/<uri>`.

## 20. Snímky (`snapshot/index.ts`)

Účel: pro každý krok relace se mění stav souborů. OpenCode vede **samostatný git repozitář** pouze pro snímky:

- Adresář: `<Global.Path.data>/snapshot/<project.id>/<Hash.fast(worktree)>` (`oc:packages/opencode/src/snapshot/index.ts:71` «gitdir: path.join(Global.Path.data, "snapshot"»). Příkazy jdou s `--git-dir <gitdir> --work-tree <worktree>`.
- Zapnuto jen pro projekt pod gitem (`state.vcs === "git"`) a když konfigurace `snapshot !== false` (`oc:packages/opencode/src/snapshot/index.ts:169` «return (yield* config.get()).snapshot !== false»).
- `track()` volá zpracovatel relace na začátku kroku a na konci (`oc:packages/opencode/src/session/processor.ts:102` «const initialSnapshot = yield* snapshot.track()», `oc:packages/opencode/src/session/processor.ts:436` «const completedSnapshot = yield* snapshot.track()»). Vrací strom (`write-tree`) po `git add --all --sparse` nad kandidáty.
- Nesledované soubory větší než 2 MiB (`2 * 1024 * 1024`, `oc:packages/opencode/src/snapshot/index.ts:24`) se do snímku nepřidají (`oc:packages/opencode/src/snapshot/index.ts:287` «return size > limit ? item : undefined»).
- Úklid: každou hodinu, první běh 1 minutu po startu, `git gc --prune=7.days` (`oc:packages/opencode/src/snapshot/index.ts:23` «const prune = "7.days"»).
- Založení repozitáře: `git init`, pak `core.autocrlf=false`, `core.longpaths=true`, `core.symlinks=true`, `core.fsmonitor=false`, `feature.manyFiles=true`, `index.version=4`, `index.threads=true`, `core.untrackedCache=true` (`oc:packages/opencode/src/snapshot/index.ts:328` «"core.autocrlf", "false"»). Poté `seed`: do `objects/info/alternates` zapíše cesty objektových databází projektu a zkopíruje jeho index (`oc:packages/opencode/src/snapshot/index.ts:231` «fs.copyFile(sourceIndex»).
- `add`: do `info/exclude` snímkového repozitáře zkopíruje `info/exclude` projektu; kandidáti jsou `diff-files --name-only -z` a `ls-files --full-name --others --exclude-standard -z` pod adresářem instance; cesty ignorované projektem (`check-ignore --no-index`) se ze snímkového indexu odstraní; velké nesledované soubory se přidají do exclude; zbytek `git add --all --sparse`.
- Všechny operace nad jedním snímkovým repozitářem drží zámek (`Semaphore(1)`).
- `patch(hash)`: `add`, pak `diff --cached --name-only <hash>`; vrací absolutní cesty změněných souborů bez ignorovaných. Zpracovatel ji volá po kroku a ukládá jako část zprávy (`oc:packages/opencode/src/session/processor.ts:472` «const patch = yield* snapshot.patch(ctx.snapshot)»).
- `restore(hash)`: `read-tree <hash>` a `checkout-index -a -f`; chyba se jen zaloguje.
- `revert(patches)`: každý soubor jen jednou (první patch vyhrává); sousední soubory se stejným hashem bez vzájemného vnoření cest se zpracují po dávkách nejvýš 100 přes `ls-tree` a `checkout`. Soubor, který ve snímku nebyl, se smaže; když `checkout` selže a soubor ve snímku je, ponechá se (`oc:packages/opencode/src/snapshot/index.ts:452` «run.length < 100»).
- `diff(hash)`: `add` a text `diff --cached <hash>`.
- `diffFull(from, to)`: `diff --name-status` a `--numstat` (obojí `--no-renames`), obsahy po 100 souborech přes `cat-file --batch` (při selhání `show`), patch s neomezeným kontextem; binární soubor má prázdný patch. Používá ho souhrn změn (`oc:packages/opencode/src/session/summary.ts:98` «if (from && to) return yield* snapshot.diffFull(from, to)»).

Úpravy nástrojů `write`, `edit` a `apply_patch` snímky nevolají; snímek zachytí změny až zpracovatel relace.

czek-ai snímky vypíná, když je domovská složka (nebo něco nad ní) git repozitář, když projekt obsahuje vnořené repozitáře (do hloubky 2), nebo když má víc než 8000 neuložených souborů (`src/guard/big-dir.cjs:13` «const MAX_FILES = 8000;»). Dělá to zápisem `snapshot: false` do konfigurace (`src/opencode.js:1019` «applySnapshot(cfg, o.snapshotOff») a hookem `config` v czek-guard pro každou otevřenou složku (`src/guard/index.mjs:586` «config: async (cfg) => { allowOwnDirs(cfg); try { if (noSnapshot»).

## 21. Formátování po úpravě (`format/`)

Formátování je ve výchozím stavu **vypnuté**: bez klíče `formatter` v konfiguraci (nebo s `false`) se žádný formátor nezaregistruje (`oc:packages/opencode/src/format/index.ts:120` «if (!cfg.formatter) {»). czek-ai klíč `formatter` nenastavuje, takže formátuje jen s uživatelskou konfigurací (`formatter: true` nebo objekt).

Služba `Format.file(path)` (`oc:packages/opencode/src/format/index.ts:188` «const file = Effect.fn("Format.file")»):

1. Vybere formátory, jejichž přípony obsahují příponu souboru (`path.extname`). Každý formátor má `enabled(context)`, která vrací příkaz jako pole, nebo `false`.
2. Všechny vyhovující formátory běží po sobě. Zapnutí s výsledkem `false` se vyhodnocuje při každém volání znovu, úspěšný příkaz se pamatuje. Příkaz se spustí s `$FILE` nahrazeným cestou, `cwd` = adresář instance, `stdout`/`stderr` = `ignore`, `stdin` = `ignore`, bez timeoutu. Chyba spuštění nebo nenulový kód se jen zaloguje.
3. Vrací `true`, pokud alespoň jeden formátor běžel.

Vestavění formátory (`oc:packages/opencode/src/format/formatter.ts:18` «export const gofmt: Info»): `gofmt` `.go`; `mix` `.ex .exs …`; `prettier` (přípony JS, TS, HTML, CSS, JSON, YAML, TOML, XML, MD, GraphQL…); `oxfmt` (JS/TS, jen za flagem); `biome`; `zig`; `clang` (C/C++); `ktlint` `.kt`; `ruff` a `uvformat` `.py`; `rlang`; `rubocop` a `standardrb` `.rb`; `htmlbeautifier`; `dart`; `ocamlformat`; `terraform`; `latexindent`; `gleam`; `shfmt` `.sh .bash`; `nixfmt`; `rustfmt` `.rs`; `pint` `.php`; `ormolu`; `cljfmt`; `dfmt`.

Prettier se zapne jen tehdy, když nejbližší `package.json` (nahoru až ke kořeni worktree) má závislost `prettier` (`dependencies` i `devDependencies`) a `Npm.which("prettier")` najde binárku (`oc:packages/opencode/src/format/formatter.ts:46`-`80`; nejdřív `json.dependencies?.prettier`). Konfigurace `formatter` může formátory vypnout (`disabled`), přidat `command` a `extensions`. Pokud je `formatter` vypnuté celé, formátor se nespustí. Ruff a uv se vypínají společně (`oc:packages/opencode/src/format/index.ts:139` «if (["ruff", "uv"].includes(name)»).

Podmínky zapnutí (`$FILE` se nahradí cestou):

| Formátor | Podmínka | Příkaz |
|---|---|---|
| `gofmt`, `mix`, `zig`, `ktlint`, `rubocop`, `standardrb`, `htmlbeautifier`, `dart`, `terraform`, `latexindent`, `gleam`, `shfmt`, `nixfmt`, `rustfmt`, `ormolu`, `cljfmt`, `dfmt` | binárka v `PATH` | `-w`, `format`, `fmt`, `-F`, `--autocorrect`, `--fix`, `-i`, `fix --quiet` nebo bez přepínače podle nástroje |
| `prettier` | `package.json` (nahoru po worktree) má `prettier` v `dependencies` nebo `devDependencies` a `Npm.which` ho najde | `prettier --write` |
| `oxfmt` | `OPENCODE_EXPERIMENTAL_OXFMT` a `oxfmt` v `package.json` | `oxfmt` |
| `biome` | nalezený konfigurační soubor Biome | `biome format --write` |
| `clang-format` | nalezený `.clang-format` a binárka | `clang-format -i` |
| `ruff` | binárka a nastavení nebo závislost `ruff` v souborech projektu | `ruff format` |
| `uv` | `ruff` zapnutý není, `uv` v `PATH` a jeho zkušební volání uspěje | `uv format --` |
| `air` | `air` v `PATH` a jeho nápověda ho označí za formátor R | `air format` |
| `ocamlformat` | binárka a `.ocamlformat` | `ocamlformat -i` |
| `pint` | `laravel/pint` v `composer.json` | `./vendor/bin/pint` |

## 22. Diagnostika po úpravě (LSP)

LSP je ve výchozím stavu **vypnuté**: bez klíče `lsp` v konfiguraci se nezaregistruje žádný server (`oc:packages/opencode/src/lsp/lsp.ts:151` «if (!cfg.lsp) {»), `touchFile` nic neudělá a výstupy nástrojů žádné chyby neobsahují. czek-ai klíč `lsp` nenastavuje (`lsp: 'allow'` ve `FULL_AUTO` je jen oprávnění); kontrolu po úpravě dělá czek-guard (kapitola 23.4). Následující platí s uživatelským `lsp: true` nebo objektem.

- Server se vybere podle přípony a kořene projektu; soubor mimo projekt se neobsluhuje. Server, který se nepodaří spustit, se do konce instance nezkouší (`broken`).

- Po `write`, `edit` a `apply_patch` se volá `touchFile(path, "document")`: klient pošle `didOpen` (`client.notify.open`) a čeká na nový push diagnostiky od verze dokumentu. Čekání: nejvýš 5 000 ms (`oc:packages/opencode/src/lsp/client.ts:14` «const DIAGNOSTICS_DOCUMENT_WAIT_TIMEOUT_MS = 5_000»), debounce 150 ms (`oc:packages/opencode/src/lsp/client.ts:13` «const DIAGNOSTICS_DEBOUNCE_MS = 150»). Režim `full` čeká 10 000 ms (`oc:packages/opencode/src/lsp/client.ts:15`), ten nástroje nepoužívají.
- `read` volá `touchFile` bez režimu, tedy bez čekání.
- Hlásí se jen chyby (`severity === 1`), nejvýš 20 na soubor, zbytek `... and N more` (`oc:packages/opencode/src/lsp/diagnostic.ts:23` «const limited = errors.slice(0, MAX_PER_FILE)»; `oc:packages/opencode/src/lsp/diagnostic.ts:3` «const MAX_PER_FILE = 20»). Řádek: `ERROR [řádek:sloupec] zpráva`, obaleno tagem `<diagnostics file="…">`.
- Servery a jejich spouštění (`lsp/server.ts`, `lsp/language.ts`) nebyly čteny celé.

## 23. Úpravy v czek-ai

### 23.1 Plný automatický režim (`FULL_AUTO`)

`src/opencode.js:405` «const FULL_AUTO = {» (text komentáře nad ním: `Plný automatický režim: agent se na nic neptá.`). Obsahuje:

- `read`: `*`, `*.env` a `*.env.*` jsou `allow` (`src/opencode.js:406` «read: { '*': 'allow', '*.env': 'allow'»). Výchozí OpenCode u `.env` ptá (kapitola 4.4).
- `external_directory: { '*': 'allow' }` (`src/opencode.js:352`).
- `bash`, `glob`, `grep`, `list`, `task`, `lsp`, `skill`: `allow` (`src/opencode.js:353`–`359`).
- `webfetch`, `websearch`, `doom_loop`: `allow` (`src/opencode.js:361`–`363`).
- `list: 'allow'`, `todowrite` podle volby `todo` (`src/opencode.js:465` «todowrite: todo ? 'allow' : 'deny'»).

Zapíná se `applyFullAuto(cfg, !!o.fullAuto, o.todo === true)` (`src/opencode.js:931`). Původní `permission` uživatele se odloží do `opencode.zdarma-permission.json` a při vypnutí vrátí. Pravidlo `"*"` se záměrně nepoužívá, protože uživatelská pravidla se slučují až za pravidla agenta a `"*": "allow"` by přebilo zákaz úprav v režimu plánu (`src/opencode.js:403` «Úmyslně ne "*" ani edit»).

### 23.2 Seznam úkolů a nástroje vypnuté v konfiguraci

- `todowrite`: `applyTodo` nastaví `tools.todowrite = false`, pokud není `o.todo === true` (`src/opencode.js:672` «function applyTodo(cfg, on)», `src/opencode.js:674` «else t.todowrite = false;»). Klíč `tools` se převede na oprávnění `deny` (kapitola 2.3), takže se nástroj do požadavku na model neposílá.
- `omniroute_sync_models: false` (`src/opencode.js:980` «omniroute_sync_models: false»). Nástroj z pluginu OmniRoute se tím vypne.

### 23.3 Kontroloví subagenti

`reviewerAgents` (`src/opencode.js:684` «function reviewerAgents(strong, alt)») vytvoří `reviewer` a `reviewer-alt` s režimem `subagent`, `steps: 12` a oprávněními `edit: deny`, `write: deny`, `bash: allow` (`src/opencode.js:687` «const permission = { edit: 'deny', write: 'deny'»). Prompt začíná `You are a strict, independent code reviewer.` a výsledek má být `PASS`, nebo `FAIL` s číslovaným seznamem. Zapíná se, pokud `o.reviewer !== false` (`src/opencode.js:979` «applyReviewers(cfg, o.reviewer !== false»); modely: výchozí a `opencode-omniroute/zdarma-high`.

### 23.4 Hooky czek-guard

Plugin `CzekGuard` (`src/guard/index.mjs:102` «export const CzekGuard = async (ctx, options) => {») se do OpenCode zapisuje jako plugin ze složky `plugins/czek-guard` (`src/opencode.js:578` «const GUARD_DIR = () => path.join(CONFIG_DIR()»). Obsluhuje `tool.definition`, `tool.execute.before` a `tool.execute.after`. Podrobný popis je v `08-guard-nastroje.md`; zde jen to, co mění nástroje:

- `before`: opraví argumenty podle aliasů a typů (`fixArgs`, `src/guard/args.mjs:21` «export function fixArgs(tool, args)»); zablokuje `bash` s prohledáním celého disku (`wholeDisk`) a příkazy, které by ukončily všechny procesy daného typu (`wideKill`); u `bash` s příkazem odpovídajícím `BUILD` nastaví timeout `BUILD_TIMEOUT` = 600 000 ms (`src/guard/index.mjs:116` «const BUILD_TIMEOUT = 600000;»); blokuje zástupný komentář místo kódu (`lazy.mjs`, dvakrát, potřetí se pustí); u `edit` opraví `oldString` podle souboru (`fixEdit`, `src/guard/edit-fix.mjs:10` «const LIMIT = 0.1;»); u `write` na cizí soubor, který model neviděl, vytvoří zálohu (`blind-write`).
- `after`: zkrátí výstup (`g.shrink`), u `bash` tvarování výpisu (`shapeShell`, `src/guard/shape.mjs:13` «const LIMIT = 12000, VIEW_LIMIT = 24000, LINE = 1500;»), u `edit`/`multiedit` přidá `editResult` (čísla řádků po úpravě, nejvýš 1100 znaků; `src/guard/shape.mjs:54`), po úpravě spustí kontrolu kompilátoru (`autoCheck`) a u HTML audit stránky, připomíná `read_many` a jednotné úpravy (každá třetí série čtení; každá druhá úprava série, `src/guard/index.mjs:1109` «if (streak && streak % 3 === 0)»).

Kromě popsaných úprav přesouvá `applyCodeMode` (`src/opencode.js:776` «function applyCodeMode(cfg, on)») MCP servery z konfigurace OpenCode do czek-guard, který je nabízí jako dva nástroje `mcp_search` a `mcp_execute` (`src/guard/codemode.mjs:187` «mcp_search: plug.tool({»).

### 23.5 Další nástroje z pluginů czek-guard

Přidávají se do `tools` v `src/guard/index.mjs:489` (`...(Object.keys(tools).length ? { tool: tools } : {})`). Každý nástroj je zapnutý, pokud není vypnut vlastním přepínačem nebo proměnnou prostředí; podmínky jsou v `src/guard/index.mjs:399`–`470`:

| Nástroj | Podmínka | Zdroj |
|---|---|---|
| `glob`, `grep` (náhrady, `searchTools`) | `opts.search !== false` | `src/guard/index.mjs:482` «const tools = opts.search === false» |
| `read_many` | `opts.readMany !== false` a `CZEK_READ_MANY !== '0'` | `src/guard/index.mjs:488` «const many = opts.readMany !== false» |
| `css_inspect`, `css_find`, `css_conditions` | `opts.css !== false` | `src/guard/index.mjs:496` «if (opts.css !== false && ctx.directory)» |
| `look` | jen Windows, `opts.look !== false` | `src/guard/index.mjs:517` «if (opts.look !== false && process.platform === 'win32')» |
| `design` | `CZEK_DESIGN_URL` nebo `opts.designUrl` | `src/guard/index.mjs:522` «process.env.CZEK_DESIGN_URL || opts.designUrl» |
| `photos`, `game_start`, `site_start` | `opts.photos !== false` | `src/guard/index.mjs:527` «if (opts.photos !== false) {» |
| `browser`, `browser_js` | `CZEK_BROWSER_URL` nebo `opts.browserUrl` | `src/guard/index.mjs:546` «process.env.CZEK_BROWSER_URL || opts.browserUrl» |
| `brainstorm` | `CZEK_BRAINSTORM_URL` nebo `opts.brainstormUrl` | `src/guard/index.mjs:533` «opts.brainstorm !== false && (process.env.CZEK_BRA» |
| `clone_site` | `opts.cloneSite !== false` | `src/guard/index.mjs:539` «if (opts.cloneSite !== false) {» |
| `web_ai` | `CZEK_WEBAIL_URL` nebo `opts.webaiUrl`; výchozí stav vypnuto | `src/guard/index.mjs:555` «Výchozí stav VYPNUTO» |

Při volání `task` nebo `web_ai` na modelu `czek-local` se volání zablokuje textem `This tool uses another AI model. Continue with the selected local model and the available tools.` (`src/guard/index.mjs:758`).

### 23.6 Textový protokol pro modely bez nativních nástrojů

Proxy `src/proxy.js` a závod `src/race.js` dávají modelům bez nativního volání nástrojů textový protokol. Instrukce (`textToolPrompt`, `src/proxy.js:147` «function textToolPrompt(tools) {») začíná větou `This model has no native function calling.` a žádá blok `<tool_call>{"name": "TOOL_NAME", "arguments": {…}}</tool_call>` (`src/proxy.js:150` «<tool_call>{"name": "TOOL_NAME"»). Seznam nástrojů se vkládá jako `- <jméno>: <popis, nejvýš 800 znaků>` a JSON schéma parametrů. Končí větou `When you need no more tools, answer normally without any block.`. Historie se převádí na `<tool_result>` (`toTextProtocol`, `src/proxy.js:153`). V závodu se odpověď, která vypadá jako text volání nástroje (`src/race.js:361` «/^<\s*(?:tool_call|tool|function|invoke»), zahodí jako špatný formát, a odpověď ve formátu `TOOL: {json}` se převede na `tool_calls` (`src/race.js:892` «tool_calls: [{ index»). Podrobnosti závodu jsou mimo tuto kapitolu.

## 24. Konstanty

| Jméno | Hodnota | Jednotka | Význam | Kotva |
|---|---|---|---|---|
| MAX_LINES (obecné zkrácení) | 2000 | řádků | limit řádků výstupu nástroje | `oc:packages/opencode/src/tool/truncate.ts:14` «export const MAX_LINES = 2000» |
| MAX_BYTES (obecné zkrácení) | 51 200 (50 KiB) | bajtů | limit bajtů výstupu nástroje | `oc:packages/opencode/src/tool/truncate.ts:15` «export const MAX_BYTES = 50 * 1024» |
| RETENTION (výstupy) | 7 | dnů | doba uchování souborů `tool_*` | `oc:packages/opencode/src/tool/truncate.ts:12` «const RETENTION = Duration.days(7)» |
| úklid výstupů | 1 | hodina (perioda), 1 minuta (první běh) | četnost úklidu | `oc:packages/opencode/src/tool/truncate.ts:145` «Effect.repeat(Schedule.spaced(Duration.hours(1)))» |
| DEFAULT_READ_LIMIT | 2000 | řádků | výchozí počet řádků `read` | `oc:packages/opencode/src/tool/read.ts:13` «const DEFAULT_READ_LIMIT = 2000» |
| MAX_LINE_LENGTH | 2000 | znaků | zkrácení jednoho řádku v `read` | `oc:packages/opencode/src/tool/read.ts:14` «const MAX_LINE_LENGTH = 2000» |
| MAX_BYTES (read) | 51 200 | bajtů | limit bajtů jednoho čtení | `oc:packages/opencode/src/tool/read.ts:16` «const MAX_BYTES = 50 * 1024» |
| SAMPLE_BYTES | 4096 | bajtů | vzorek pro detekci binárního souboru a MIME | `oc:packages/opencode/src/tool/read.ts:18` «const SAMPLE_BYTES = 4096» |
| podíl netisknutelných bajtů | 0,3 | podíl | nad tímto je soubor binární | `oc:packages/opencode/src/tool/read.ts:226` «return nonPrintableCount / bytes.length > 0.3» |
| limit glob | 100 | souborů | počet výsledků `glob` | `oc:packages/opencode/src/tool/glob.ts:49` «const limit = 100» |
| limit grep | 100 | výsledků | počet výsledků `grep` | `oc:packages/opencode/src/tool/grep.ts:80` «const limit = 100» |
| MAX_METADATA_LENGTH | 30 000 | znaků | náhled výstupu `bash` v metadatech | `oc:packages/opencode/src/tool/shell.ts:27` «const MAX_METADATA_LENGTH = 30_000» |
| výchozí timeout bash | 120 000 | ms | timeout příkazu, pokud není `timeout` ani flag | `oc:packages/opencode/src/tool/shell.ts:347` «flags.bashDefaultTimeoutMs ?? 2 * 60 * 1000» |
| zabíjení po timeoutu/abortu | 3 | sekundy | čas mezi SIGTERM a vynuceným zabitím | `oc:packages/opencode/src/tool/shell.ts:550` «forceKillAfter: "3 seconds"» |
| tolerance timeoutu | 100 | ms | časovač závodu je `timeout + 100` | `oc:packages/opencode/src/tool/shell.ts:540` «input.timeout + 100} millis» |
| webfetch: max. odpověď | 5 MiB | bajtů | nad tímto chyba | `oc:packages/opencode/src/tool/webfetch.ts:9` «const MAX_RESPONSE_SIZE = 5 * 1024 * 1024» |
| webfetch: výchozí timeout | 30 | sekundy | timeout dotazu | `oc:packages/opencode/src/tool/webfetch.ts:10` «const DEFAULT_TIMEOUT = 30 * 1000» |
| webfetch: max. timeout | 120 | sekundy | horní mez parametru `timeout` | `oc:packages/opencode/src/tool/webfetch.ts:11` «const MAX_TIMEOUT = 120 * 1000» |
| websearch: timeout | 25 | sekundy | timeout MCP volání | `oc:packages/opencode/src/tool/websearch.ts:78` «"25 seconds",» |
| websearch: výchozí počet | 8 | výsledků | `numResults` | `oc:packages/opencode/src/tool/websearch.ts:91` «numResults: params.numResults || 8,» |
| DOOM_LOOP_THRESHOLD | 3 | volání | shodných po sobě | `oc:packages/opencode/src/session/processor.ts:29` «const DOOM_LOOP_THRESHOLD = 3» |
| LSP čekání na diagnostiku | 5 000 | ms | `document` režim | `oc:packages/opencode/src/lsp/client.ts:14` «const DIAGNOSTICS_DOCUMENT_WAIT_TIMEOUT_MS = 5_000» |
| LSP debounce | 150 | ms | ustálení push diagnostiky | `oc:packages/opencode/src/lsp/client.ts:13` «const DIAGNOSTICS_DEBOUNCE_MS = 150» |
| LSP max. chyb na soubor | 20 | chyb | zbytek se shrne | `oc:packages/opencode/src/lsp/diagnostic.ts:3` «const MAX_PER_FILE = 20» |
| write: max. další soubory s LSP | 5 | souborů | u `write` | `oc:packages/opencode/src/tool/write.ts:18` «const MAX_PROJECT_DIAGNOSTICS_FILES = 5» |
| edit: práh podobnosti (jeden kandidát) | 0,65 | podíl | BlockAnchor | `oc:packages/opencode/src/tool/edit.ts:220` «SINGLE_CANDIDATE_SIMILARITY_THRESHOLD = 0.65» |
| edit: práh podobnosti (více kandidátů) | 0,65 | podíl | BlockAnchor | `oc:packages/opencode/src/tool/edit.ts:221` «MULTIPLE_CANDIDATES_SIMILARITY_THRESHOLD = 0.65» |
| edit: min. řádků bloku | 3 | řádků | BlockAnchor a ContextAware | `oc:packages/opencode/src/tool/edit.ts:292` «if (searchLines.length < 3) {» |
| edit: podíl shody kontextu | 0,5 | podíl | ContextAware | `oc:packages/opencode/src/tool/edit.ts:635` «matchingLines / totalNonEmptyLines >= 0.5» |
| snapshot: prune | 7 | dnů | `git gc --prune=7.days` | `oc:packages/opencode/src/snapshot/index.ts:23` «const prune = "7.days"» |
| snapshot: limit nesledovaného souboru | 2 097 152 | bajtů | větší se do snímku nepřidá | `oc:packages/opencode/src/snapshot/index.ts:24` «const limit = 2 * 1024 * 1024» |
| grep: délka řádku | 2000 | znaků | zkrácení textu shody | `oc:packages/core/src/ripgrep.ts:268` «match.lines.text.length > 2_000» |
| MAX_RECORD_BYTES | 65 536 | bajtů | větší JSON záznam ripgrepu je chyba | `oc:packages/core/src/ripgrep.ts:19` «const MAX_RECORD_BYTES = 64 * 1024» |
| MAX_MCP_RESOURCE_BLOB_BYTES | 10 485 760 | bajtů | větší binární MCP zdroj se vynechá | `oc:packages/opencode/src/session/tools.ts:32` «const MAX_MCP_RESOURCE_BLOB_BYTES» |
| skill: soubory | 10 | souborů | výpis souborů skillu | `oc:packages/opencode/src/tool/skill.ts:42` «limit: 10,» |
| LSP požadavek diagnostiky | 3 000 | ms | jeden pull dotaz | `oc:packages/opencode/src/lsp/client.ts:16` «const DIAGNOSTICS_REQUEST_TIMEOUT_MS = 3_000» |
| revert: dávka | 100 | souborů | jeden `checkout` | `oc:packages/opencode/src/snapshot/index.ts:452` «run.length < 100» |
| MAX_FILES (czek-ai) | 8000 | souborů | nad tím bez snímků | `src/guard/big-dir.cjs:13` «const MAX_FILES = 8000;» |
| BUILD_TIMEOUT (czek-guard) | 600 000 | ms | timeout pro build příkazy | `src/guard/index.mjs:116` «const BUILD_TIMEOUT = 600000;» |
| shape LIMIT / VIEW_LIMIT / LINE | 12 000 / 24 000 / 1500 | znaků | tvarování výpisu bash | `src/guard/shape.mjs:13` «const LIMIT = 12000, VIEW_LIMIT = 24000, LINE = 1500;» |
| editResult max | 1100 | znaků | výpis změněných řádků po edit | `src/guard/shape.mjs:54` «export function editResult(diff, file, max = 1100)» |
| fixEdit LIMIT | 0,1 | podíl znaků | nejvýš 10 % znaků může být jinak | `src/guard/edit-fix.mjs:10` «const LIMIT = 0.1;» |
| fixEdit MAX_FILE | 1 048 576 | bajtů | větší soubor se neopravuje | `src/guard/edit-fix.mjs:14` «const MAX_FILE = 1024 * 1024;» |
| search LIMIT | 100 | výsledků | náhradní glob/grep | `src/guard/search.mjs:15` «const LIMIT = 100;» |
| search TIME_BUDGET_MS | 15 000 | ms | strop běžného hledání | `src/guard/search.mjs:16` «const TIME_BUDGET_MS = 15000;» |
| search HUGE_BUDGET_MS | 8 000 | ms | strop velkých kořenů | `src/guard/search.mjs:17` «const HUGE_BUDGET_MS = 8000;» |
| TRANSIENT (chyba limitu) | regulární výraz | — | `request too large`, `tokens per minute`, `(tpm)`, `retry_after` | `src/guard/index.mjs:192` «const TRANSIENT = /request too large» |
| WRITES (zápisové nástroje) | regulární výraz | — | `write`, `edit`, `multiedit`, `apply_patch`, `patch`, `site_start`, `game_start`, `clone_site`, `design` | `src/guard/index.mjs:315` «const WRITES = /^(?:write|edit|multiedit» |
| read_many: připomínka série | každé 3. | čtení v řadě | `STREAK_NOTE` | `src/guard/readmany.mjs:128` «export const STREAK_NOTE = (n, readList» |
| úpravy: připomínka série | každá 2., 5., 8. | úprav v řadě | `EDIT_STREAK_NOTE` | `src/guard/index.mjs:1112` «if (edits % 3 === 2)» |
| omission: počet zablokování | 2 | pokusů | třetí pokus se pustí | `src/guard/index.mjs:956` «if (n <= 2) {» |
| MAX_ROUNDS (webcheck) | 3 | kol | kontrola webu | `src/guard/webcheck.mjs:15` «export const MAX_ROUNDS = 3;» |

## 25. Vypínače

| Proměnná nebo volba | Výchozí | Co vypne nebo zapne | Kotva |
|---|---|---|---|
| `OPENCODE_ENABLE_QUESTION_TOOL` | vypnuto | zapne `question` mimo klienty app, cli, desktop | `oc:packages/opencode/src/effect/runtime-flags.ts:41` «enableQuestionTool: bool("OPENCODE_ENABLE_QUESTION_TOOL")» |
| `OPENCODE_ENABLE_EXA` / `OPENCODE_EXPERIMENTAL_EXA` | vypnuto | zapne `websearch` pro libovolného providera (Exa) | `oc:packages/opencode/src/effect/runtime-flags.ts:33` «enabled: bool("OPENCODE_ENABLE_EXA")» |
| `OPENCODE_ENABLE_PARALLEL` / `OPENCODE_EXPERIMENTAL_PARALLEL` | vypnuto | zapne `websearch` (Parallel) | `oc:packages/opencode/src/effect/runtime-flags.ts:37` «enabled: bool("OPENCODE_ENABLE_PARALLEL")» |
| `OPENCODE_WEBSEARCH_PROVIDER` | nenastaveno | vynutí `exa` nebo `parallel` | `oc:packages/opencode/src/tool/websearch.ts:31` «const override = process.env.OPENCODE_WEBSEARCH_PROVIDER» |
| `OPENCODE_EXPERIMENTAL_BACKGROUND_SUBAGENTS` | vypnuto | `background` u `task` | `oc:packages/opencode/src/effect/runtime-flags.ts:43` «experimentalBackgroundSubagents: enabledByExperime» |
| `OPENCODE_EXPERIMENTAL_LSP_TOOL` | vypnuto | nástroj `lsp` | `oc:packages/opencode/src/effect/runtime-flags.ts:45` «experimentalLspTool: enabledByExperimental("OPENCO» |
| `OPENCODE_EXPERIMENTAL_PLAN_MODE` | vypnuto | nástroj `plan_exit` (jen klient cli) | `oc:packages/opencode/src/effect/runtime-flags.ts:47` «experimentalPlanMode: enabledByExperimental("OPENC» |
| `OPENCODE_EXPERIMENTAL_CODE_MODE` | vypnuto | nástroj `execute` | `oc:packages/opencode/src/effect/runtime-flags.ts:48` «experimentalCodeMode: enabledByExperimental("OPENC» |
| `OPENCODE_EXPERIMENTAL_BASH_DEFAULT_TIMEOUT_MS` | 120 000 ms | výchozí timeout `bash` | `oc:packages/opencode/src/effect/runtime-flags.ts:53` «"OPENCODE_EXPERIMENTAL_BASH_DEFAULT_TIMEOUT_MS"» |
| `OPENCODE_EXPERIMENTAL_OXFMT` | vypnuto | formátor `oxfmt` pro JS/TS | `oc:packages/opencode/src/effect/runtime-flags.ts:46` «"OPENCODE_EXPERIMENTAL_OXFMT"» |
| `OPENCODE_EXPERIMENTAL` | vypnuto | výchozí hodnota všech `enabledByExperimental` | `oc:packages/opencode/src/effect/runtime-flags.ts:10` «const experimental = bool("OPENCODE_EXPERIMENTAL")» |
| `formatter` v konfiguraci | vypnuto | `true` nebo objekt zapne formátory | `oc:packages/opencode/src/format/index.ts:120` «if (!cfg.formatter) {» |
| `lsp` v konfiguraci | vypnuto | `true` nebo objekt zapne LSP servery a diagnostiku | `oc:packages/opencode/src/lsp/lsp.ts:151` «if (!cfg.lsp) {» |
| `OPENCODE_CLIENT` | `cli` | klient; mimo `app`, `cli`, `desktop` vypne `question` | `oc:packages/opencode/src/effect/runtime-flags.ts:56` «Config.string("OPENCODE_CLIENT")» |
| `SHELL` | czek-ai na Windows doplní Git Bash | shell nástroje `bash` | `src/opencodeServer.js:49` «if (IS_WIN && !env.SHELL)» |
| `shell` v konfiguraci | nenastaveno | přednost před `SHELL` | `oc:packages/core/src/shell.ts:215` «if (configShell) return select(configShell» |
| `experimental.continue_loop_on_deny` | vypnuto | po odmítnutí pokračovat ve smyčce | `oc:packages/opencode/src/session/processor.ts:647` «continue_loop_on_deny !== true» |
| `snapshot: false` v konfiguraci | zapnuto | vypne snímky | `oc:packages/opencode/src/snapshot/index.ts:169` «.snapshot !== false» |
| `tool_output.max_lines` / `max_bytes` | 2000 / 51 200 | limity obecného zkrácení | `oc:packages/opencode/src/tool/truncate.ts:80` «cfg?.tool_output?.max_lines ?? MAX_LINES» |
| `tools.<id>: false` v konfiguraci | nenastaveno | převede se na `deny`, nástroj se modelu nepošle | `oc:packages/opencode/src/config/config.ts:567` «if (result.tools) {» |
| `subagent_depth` | 1 | hloubka vnořených podřízených relací | `oc:packages/opencode/src/tool/task.ts:111` «if (depth >= (cfg.subagent_depth ?? 1)) {» |
| `CZEK_READ_MANY=0` | zapnuto | vypne `read_many` (czek-guard) | `src/guard/index.mjs:488` «process.env.CZEK_READ_MANY !== '0'» |
| `CZEK_EDIT_FIX=0` | zapnuto | vypne opravu `oldString` (czek-guard) | `src/guard/index.mjs:905` «process.env.CZEK_EDIT_FIX !== '0'» |
| `CZEK_SAME_OUTPUT=0` | zapnuto | vypne zkrácení opakovaného výstupu | `src/guard/index.mjs:484` «process.env.CZEK_SAME_OUTPUT !== '0'» |
| `CZEK_BLIND_WRITE=0` | zapnuto | vypne hlídání zápisů do neviděných souborů | `src/guard/index.mjs:485` «process.env.CZEK_BLIND_WRITE !== '0'» |
| `ZDARMA_TOOL_DESC=0` | zapnuto | vypne zkrácené popisy nástrojů | `src/guard/tooldesc.mjs:135` «ZDARMA_TOOL_DESC === '0'» |
| `ZDARMA_TOOL_SCHEMA=0` | zapnuto | vypne odstranění schématu | `src/guard/tooldesc.mjs:134` «ZDARMA_TOOL_SCHEMA !== '0'» |
| `CZEK_DESIGN_URL` | nenastaveno | zapne nástroj `design` | `src/guard/index.mjs:522` «opts.design !== false && (process.env.CZEK_DESIGN_URL» |
| `CZEK_BROWSER_URL` | nenastaveno | zapne `browser` a `browser_js` | `src/guard/index.mjs:546` «opts.browser !== false && (process.env.CZEK_BROWSER_URL» |
| `CZEK_WEBAIL_URL` | nenastaveno | zapne `web_ai` | `src/guard/index.mjs:558` «opts.webai !== false && (process.env.CZEK_WEBAIL_URL» |

## Nejasné

- `lsp/server.ts` a `lsp/language.ts`: seznam vestavěných LSP serverů a jejich spouštění tu není.
- Seznam skillů v systémovém promptu a jejich vyhledávání na disku (`skill/index.ts`, `skill/discovery.ts`) patří k sestavení promptu a není tu rozepsán.
- Zda čtení výstupu procesu v `bash` vždy dočte konec proudu před vrácením výsledku (čtecí fiber se po skončení procesu přeruší se zavřením scope), z kódu nelze určit.
- Výchozí timeout volání MCP bez nastaveného `timeout` určuje knihovna MCP SDK, ne OpenCode.
- Moduly czek-guard (`search.mjs`, `autocheck.mjs`, `blind-write.mjs`, `same-output.mjs`, `lazy.mjs`, `browser.mjs`, `look.mjs` a další) jsou popsány v `08-guard-nastroje.md`.

