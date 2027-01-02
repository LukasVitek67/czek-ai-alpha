# 17 · Programy s předplatným: Claude Code, Codex, Antigravity

Uživatel má ve výběru modelu ikony **Claude**, **ChatGPT** a **Gemini** (programy Claude Code, Codex a Antigravity; `src/ocModels.js`). Když z nich vybere, celou práci udělá oficiální
program z jeho počítače, vlastními nástroji a na jeho plán (Claude Pro/Max, ChatGPT Plus/Pro, účet Google). czek-ai je okno: ukazuje
text a kroky, ptá se na oprávnění, umí zastavit a vrátit změny. Do tierů ani do závodu tyhle programy nepatří.

## 1. Co dovolují podmínky (ověřeno 26. 12. 2026)

| Program | Pravidlo | Co z toho plyne pro kód |
|---|---|---|
| Claude Code | neupravený program, přihlášení uživatele jeho vlastním postupem Anthropic, appka nesmí sbírat ani ukládat tokeny ([legal-and-compliance](https://code.claude.com/docs/en/legal-and-compliance)); `claude -p` čerpá limity plánu ([help center](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan)) | spouští se `claude -p` tak, jak ho uživatel nainstaloval; jeho soubory s přihlášením czek-ai nečte |
| Codex | `codex app-server` s přihlášením přes ChatGPT je dovolený pro místní a open-source appky, pro komerční a hostované ne; OpenAI doporučuje přejít na Sign in with ChatGPT ([app-server](https://learn.chatgpt.com/docs/app-server)) | czek-ai je místní, zdarma a MIT; při každé změně toho statusu se musí napojení přehodnotit |
| Antigravity | §6 výslovně dovoluje vlastní okno přes Agent Client Protocol i režim bez okna; zakazuje brát si jeho přihlášení a dělat z něj jen bránu k modelu ([terms](https://antigravity.google/terms)) | používá se `agy acp` a celou práci dělá Antigravity samo |

Názvy programů se píšou jen textem, loga se nepoužívají.

**Jen plán, ne placené API.** Než czek-ai cokoli pošle, zkontroluje, čím by se platilo: Claude `auth status` a odpověď na `initialize`
(`apiKeySource`), Codex `account/read` (`type: chatgpt`) a `modelProvider: openai`, Antigravity `login --status` (OAuth, i při otevření relace). Jinak se úkol
neodešle a chat řekne proč. Klíče uživatele se nikde nemažou ani neobcházejí. Zapnuté placené dokupování nad limit (Claude „usage
credits“, AI credits u Google) je volba v účtu u služby, czek-ai ji nemění.

**Gemini CLI se nepoužívá.** Google ho pro osobní účty (zdarma, AI Pro, Ultra) 18. 6. 2026 nahradil Antigravity
([README](https://github.com/google-gemini/gemini-cli)) a jeho podmínky zakazují jiným programům brát si jeho přihlášení
([tos-privacy](https://geminicli.com/docs/resources/tos-privacy/)). Předplatné Gemini proto v czek-ai obsluhuje Antigravity.

## 1a. Instalace a přihlášení (Nastavení → Předplatné)

`src/agents/setup.js`, stránka `plans` v `src/ocSettings.js`, operace `agentInstall`, `agentLogin`, `agentCode`, `agentUpdate`, `agentLogout`, `agentCancel`.
Vždy běží instalátor výrobce a vlastní příkaz programu (`claude auth login`, `codex login`, `agy login`). czek-ai z jeho výstupu bere jen odkaz na
přihlašovací stránku (jen domény Anthropic, OpenAI a Google) a u Clauda mu na vstup předá jednorázový kód ze stránky. Kód ani e-mail se nezapisují do logu.
Po instalaci pokračuje přihlášení samo, po přihlášení se program zapne. Odhlášení platí pro celý počítač, proto se appka ptá. Stejný postup má T3 Code.

## 1b. Původní program a artifacts

Tlačítko se jménem programu v hlavičce (`initProgram` v `src/ocPreload.js`) otevře původní okno programu v terminálu OpenCode. Terminál založí OpenCode
svým `POST /pty`, hlavní proces do požadavku dosadí program (`programTerminal` v `src/main.js`): stejná konverzace (`--resume`, `resume`,
`--conversation`), stejný model a prostředí uživatele bez klíčů appky (`undoEnv` v `src/agents/proc.js`). Chat a původní okno konverzaci nikdy
nedrží najednou; dokud program v chatu pracuje, okno se neotevře.

**Artifacts na claude.ai** umí jen původní okno: v režimu `-p` je Anthropic vypíná a zapnout nejdou ani nastavením `enableArtifact` (ověřeno 30. 12. 2026
na 2.1.358, [dokumentace](https://code.claude.com/docs/en/artifacts)). Potřebují Claude Code aspoň 2.1.281 a placený plán. Proto:

1. Claude v chatu dostane přes `--mcp-config` jediný nástroj `claude_artifact` (malý MCP server na `/mcp` v `src/agents/index.js`). Klíč k němu jde
   prostředím procesu, v souboru není.
2. Když ho zavolá, po skončení odpovědi se otevře původní okno se stejnou konverzací a zadáním. V nové složce se Claude Code jednou zeptá na důvěru.
3. Háček `PostToolUse` (`--settings`) pošle po vytvoření artifactu jeho adresu na `/artifact` a czek-ai ji otevře v panelu Prohlížeč. V panelu je potřeba se
   jednou přihlásit do claude.ai, artifact vidí jen jeho majitel.

Vlastní napodobenina artifactů v appce není (uživatel ji 30. 12. 2026 výslovně odmítl).

## 2. Cesta jedné zprávy

1. OpenCode pošle `POST /<program>/v1/chat/completions` na místní server (`src/agents/index.js`, jen 127.0.0.1, náhodný port a klíč
   v `CZEK_AGENTS_KEY`). Hlavičky `x-czek-session`, `x-czek-dir`, `x-czek-agent` přidá plugin (`src/guard/agents.mjs`).
2. `Run.begin()` najde nebo otevře konverzaci programu. Id konverzací jsou v `<userData>/agents.json`. Co program neviděl (část chatu
   vedl jiný model), dostane v `<conversation_so_far>`, nejvýš 24 000 znaků od konce.
3. Program posílá události, adaptér je převede na společný tvar: `text`, `think`, `tool`, `ask`, `toolEnd`, `usage`, `limit`, `end`.
4. Krok programu ukončí odpověď voláním nástroje `claude_code`, `codex` nebo `antigravity`. Nástroj v pluginu nic nedělá, jen čeká
   (`POST /step`) na výsledek, který program sám vyrobí. Čtení za sebou se ukáže jako jeden krok.
5. Když program chce svolení, `/step` vrátí `ask`, plugin zavolá `ctx.ask` a platí stejná pravidla jako pro ostatní modely. Soubor mimo
   složku projektu je `external_directory`. Příkaz, který by smazal domovskou složku nebo ukončil cizí programy, se zamítne rovnou.
6. OpenCode se zeptá na pokračování a server pošle, co se mezitím stalo.

Stop v okně zavře spojení → `interrupt` / `turn/interrupt` / `session/cancel`; když se program do 5 s nezastaví, ukončí se. Po 5 minutách
klidu se proces zavře, další zpráva konverzaci znovu otevře.

## 3. Co se u těchto chatů vypíná

Výjimka je jen krátká poznámka Claudovi o nástroji `claude_artifact`. `wrapAgents()` obchází všechny pojistky a výzvy pluginu (kontrola proti zadání, výzvy k pokračování, zkracování výstupů, naše pokyny
v systémovém promptu). Program má vlastní a výzvy by jen ubíraly z limitu plánu. Zůstávají snímky složky: než program dostane zprávu,
musí být složka vyfocená, takže „vrátit zpět“ vrátí i jeho práci.

Historii zkracuje program sám; do OpenCode se hlásí nejvýš 80 % okna, aby ji nezkracoval podruhé. `/compact` složí shrnutí czek-ai bez
modelu a program pak začne novou konverzaci s tímhle shrnutím.

## 3a. Seznam úkolů

Každý program si vede vlastní seznam, czek-ai ho jen ukáže nad polem zprávy (kapitola 03 §10.4) a mezi kroky ho nepíše.

| Program | Odkud | Kdy ho vede |
|---|---|---|
| Claude Code | nástroje `TaskCreate` a `TaskUpdate`, ve starších verzích `TodoWrite` | od 2.1.268 ho sám nabízí jen starším modelům; czek-ai nastavuje `CLAUDE_CODE_ENABLE_TODO_TOOLS=1`, takže ho mají i nové ([dokumentace](https://code.claude.com/docs/en/agent-sdk/todo-tracking)) |
| Codex | událost `turn/plan/updated` (nástroj `update_plan`) | nástroj je v 0.180.0 vypnutý, czek-ai ho zapíná jen pro svou konverzaci (`config: {'tools.update_plan': {enabled: true}}` u `thread/start` a `thread/resume`, při odmítnutí znovu bez něj); pak podle uvážení modelu, nejvýš jeden krok rozdělaný |
| Antigravity | volání nástroje `update_steps` (`steps[].title`, `status` `pending`/`in_progress`/`done`), ne `plan` z ACP | podle uvážení modelu |
| další programy přes ACP | `session/update` s `plan` | podle programu |

## 3b. Karty kroků

Krok programu je volání nástroje pluginu, takže ho OpenCode kreslilo jako „Voláno `codex`“ bez výstupu. `src/stepCards.js` (`patchSteps`, úprava rozhraní při načtení) ho podle `input.kind` přesměruje na vlastní karty OpenCode: `bash` příkaz s výstupem, `edit` úprava s rozdílem, `read` čtení, `web` stránka. Druh, příkaz a soubor posílá `shape()` v `src/agents/index.js`, rozdíl `src/agents/change.js` jako `metadata.filediff` (Claude z `old_string`/`new_string`, u `Write` proti souboru na disku; Codex z `changes[].diff`; Antigravity z `content` typu `diff`, se zálohou z parametrů `edit_file`/`write_file`). Rozdíl nad 60 000 znaků a víc souborů v jednom kroku zůstanou bez rozdílu. Starší kroky bez druhu se kreslí postaru.

V řádku kroku je u příkazu krátký popis (`src/agents/shortCommand.js`): nápis, který si agent sám vypisuje (`=== Testy ===`), jinak první skutečný příkaz bez nastavování proměnných a složek. Celý příkaz je po rozbalení. První věta úvahy jde jako nadpis (`src/agents/thought.js`), okno ji ukáže vedle „Přemýšlí“.

Kroky sbaluje `initActivities` v `src/ocPreload.js`: běžící skupina ukazuje, co právě dělá, a počet. Sbalený krok má nulovou výšku (dřív 2 px, u 54 kroků díra přes půl okna) a tlačítko skupiny nesmí být prvním prvkem obalu kroku, OpenCode ho při překreslení nahradí a starý krok zůstane podruhé. Pod polem zprávy je čas od odeslání zprávy, čas kroku je v nápovědě po najetí.

Popis příkazu, který program pošle sám (`toolSummary` u Antigravity, `description` u Claude Code), má přednost před `shortCommand`.

## 3d. Oprávnění u příkazů

Program se na svoje kroky ptá a `permissionFor` (`src/guard/agents.mjs`) z toho udělá dotaz OpenCode. V projektu je OpenCode bez „Povolovat vše“ povoluje samo, mimo projekt se zeptá uživatele. U příkazu to do 2. 1. 2027 neplatilo: `rm` mimo projekt prošlo bez dotazu. `outsidePath` (`src/guard/outside.mjs`) proto hledá soubory mimo projekt u příkazů, které soubory čtou, píší nebo mažou (stejný seznam jako `shell.ts` v OpenCode), a u přesměrování `>`. Dočasná složka se neptá; cesta v neznámé proměnné se nepozná.

## 3c. Obnova seznamu modelů

30 s po startu a při novější verzi programu se seznam modelů načte znovu (`look` v `src/agents/index.js`). `changed` pak dostane `{ name, added }`: konfigurace se jen zapíše a okno se kvůli přidaným modelům restartuje, až v něm aspoň minutu nikdo není (`src/quietRestart.js`: okno bez fokusu, nic rozepsaného, agent nepracuje, nastavení zavřené). Po přihlášení, zapnutí nebo aktualizaci tlačítkem (`changed` bez údaje) se restartuje hned, jak agent nepracuje: na výsledek uživatel čeká. Dřív se okno 30 s po startu načetlo podruhé i uprostřed psaní. Test `test/app-quiet-start.js`.

## 4. Pasti

- **Krok svítil jako „Failed“, i když program pracoval dál** (31. 12. 2026): spojení pluginu s appkou se přerušilo. Server teď používá spojení na jedno použití a plugin se na krok zeptá znovu; teprve po 8 s ticha appka program zastaví. Zastavení uživatelem hlásí plugin sám (`/stop`) a krok pak není chyba, ale „Stopped by the user.“.
- **Chat stál 10 hodin** (31. 12. 2026): Antigravity u `update_steps` neposlala konec, OpenCode čekalo na krok a Antigravity na svolení, které se nemohlo ukázat. `moved()` v `src/agents/index.js` proto uzavře krok bez konce, když program zjevně pokračuje: 10 s, u příkazu 30 s a jen když začal další krok. Test: `ztracený konec` v `test/oc-agents.js`.
- **Agent zastavil sám sebe:** skript, kterým Antigravity zkoušela okenní appku, poslal Esc do okna czek-ai. Esc v poli zprávy proto zastavuje až napodruhé do 3 s (`src/ocQueue.js`), čtvereček hned.

- **Appka spuštěná z Claude Code** zdědí jeho proměnné; `src/agents/proc.js` je odstraní. Klíče, které czek-ai přidává do svého
  prostředí pro poskytovatele, se k programům nedostanou (`OS_ENV` se uloží jako první věc v `src/main.js`).
- **Codex z Microsoft Store** (`…\WindowsApps\OpenAI.Codex_…\app\resources\codex.exe`) jde spustit přímo, ale zápisy do AppData mu Windows
  přesměrují do jeho balíčku. Projekt proto nesmí ležet v AppData.
- **Sandbox Codexu** se neposílá, platí nastavení uživatele. Na jednom Windows 11 sandbox `elevated` visel u každého příkazu.
- `forced_login_method="chatgpt"` Codexu nenastavovat: přihlášeného přes API klíč by odhlásil.
- `claude --resume` s neznámým id pošle nejdřív `result` s chybou a teprve pak skončí; chyba při startu proto patří `begin()`.
- V testech celé appky (`ZDARMA_HIDDEN`) se skutečné programy nikdy nehledají, jen `CZEK_CLAUDE_BIN`, `CZEK_CODEX_BIN`, `CZEK_AGY_BIN`.

## 5. Zkoušky

`test/oc-agents.js` (skutečný OpenCode, napodobeniny programů; `REAL=1` = skutečný program a malý úkol), `test/app-agents.js` a `test/app-plans.js` (celá appka).

| Skutečný program, 26. 12. 2026 | Model | Soubor + příkaz + věta | Navazující otázka |
|---|---|---|---|
| Claude Code 2.1.183, Claude Pro | Haiku 4.5 | 20,4 s | 3,9 s |
| Codex 0.180, ChatGPT Plus | GPT-6 Luna, low | 18,9 s | 8,4 s |
| Antigravity 1.5.30, účet Google | Gemini Hydrogen, low | 14,4 s | 6,1 s |
