# czek-ai: pokyny pro AI asistenty (Claude Code apod.) – ALPHA

Desktopová aplikace (Electron, Windows) = **OpenCode + OmniRoute**. czek-ai obojí nainstaluje, spustí a nastaví (klíče,
tierlisty, skills, pojistky proti smyčkám). Agent je OpenCode, směrování modelů je OmniRoute. Vlastní kód jen tam, kde
hotový software něco nedělá. Projekt je **alpha** a vyvíjí ho třída společně – pracuj po malých krocích s pull requestem.

**Než začneš:** přečti `README.md`, `CONTRIBUTING.md` a `docs/SCORECARD.md` (co je ověřené a co chybí).
Jak agent přesně funguje, od Enteru po konec: `docs/agent/00-prehled.md` a 19 kapitol za ním. Po změně kódu spusť
`node tools/agent-doc.mjs --oprav`; co vypíše jako špatné, je popis, který už neplatí → přepiš ho ve stejném PR.

## Tvrdá pravidla

- **Klíče nikdy do repozitáře** – ne do zdrojáků, testů, dokumentace, issue, PR ani sestavené appky. Repo je VEŘEJNÉ.
  Před commitem: `grep -rE "(sk-or-v1-|nvapi-|gsk_|hf_|ghp_|github_pat_|AIza)[A-Za-z0-9_-]{16,}" src test docs share site`
  musí být prázdné. Testy se skutečnými klíči čtou `private/keys.json` – ten si vytvoř jen u sebe (je v `.gitignore`).
- **Testy nikdy na skutečném profilu.** Vždy dočasné `ZDARMA_USER_DATA`, `XDG_CONFIG_HOME`, `XDG_DATA_HOME`,
  `XDG_STATE_HOME`, `XDG_CACHE_HOME`, vlastní porty (`ZDARMA_OC_PORT`) a `ZDARMA_HIDDEN=1`. Nikdy junction/symlink do
  skutečných dat.
- **Žádná okna a dialogy**, na které by musel někdo klikat. Testovací Electron jen skrytě.
- Nepoužívat uniklé klíče, nevydávat se za oficiální klienty (OAuth předplatných přes proxy ne).
- Zásahy do OpenCode **pluginem** (`src/guard/`), ne patchováním binárky.
- JS neupravovat přes `node -e "…"` v shellu; použij editor nebo patch soubor.
- **Měř před a po.** Bez čísel netvrď, že změna pomohla (benchmark: `docs/research/2026-11-22-claude-e2e/bench-czek.js`).
  Skóre v `docs/SCORECARD.md` se mění jen s důkazem.
- Po změně `src/main.js` appku opravdu spusť (např. `test/app-omni-start.js`): `node --check` nechytí chybu při startu.
- Komunikace a texty v appce česky (i18n v `src/i18n.js`, angličtina vedle).

## Build a testy

```bash
npm run dist:desktop      # build portable exe + na plochu jako czek-ai.exe
npm run dist:setup        # instalátor bez práv správce dist/czek-ai-<verze>-setup.exe (start 2 s místo ~24 s); test: docs/research/2026-11-23-win2-install/setup-test.ps1
node tools/funkce.mjs     # seznam všech funkcí a stav jejich zkoušek → docs/FUNKCE.md; selže, když nový soubor, volání okna nebo test nepatří k žádné funkci
node tools/funkce/spust.mjs <oblast A–M | test… | --chybi | --neproslo>  # spustí testy se vším, co potřebují, a výsledek zapíše (OPENCODE_BIN, ZDARMA_OMNIROUTE_ROOT, FIGCRAFT_WEB, CZEK_TEST_KEYS); app-* ze zdrojáků = APP_EXE=none
CZEK_TEST_KEYS=<keys.json> node tools/funkce/poskytovatele.mjs [id,…]  # každý poskytovatel naživo: adresa, odkaz na klíč, seznam modelů, jedna krátká odpověď
OPENCODE_BIN=<opencode> node test/app-klik.js && node test/app-okna.js  # CELÁ appka: zmáčkne všechno v nastavení a ostatních oknech, česky i anglicky; ven nic neotevře
node test/background.js && OPENCODE_BIN=<opencode> node test/app-background.js  # běh na pozadí: zavření okna ho jen schová, agent dopracuje, druhé spuštění okno ukáže, vypnutá volba appku ukončí, start s --background bez okna (src/background.js)
node test/key-test.js     # výsledek zkoušky klíče lidsky; všichni poskytovatelé proti podvrženým odpovědím, klíč jen na adresy své služby
OPENCODE_BIN=<opencode> node test/oc-poison.js && node test/oc-restart-port.js && node test/oc-fetch-hold.js  # server, který vrací na všechno 499, se vymění; souběžné restarty jeden po druhém na stejném portu; stránka během restartu počká
node test/guard.mjs       # jádro hlídače smyček
node test/oc-guard.js     # hlídač na skutečném OpenCode s falešným modelem
OPENCODE_BIN=<opencode> node test/oc-loop-compare.js  # zacyklený model: po kolika voláních ho zastaví čisté OpenCode a po kolika czek-ai (4 vzory ze skutečných hlášení); ARM=czek-ai|OpenCode, VZOR=stejne|stridave|git|zpet
node test/oc-guard-fail.js  # nepovedené edity + todowrite smyčka na skutečném OpenCode
node test/oc-guard-retry.js # 529 dokola → guard zastaví opakování po 3 pokusech (seznam úkolů zmizí)
node test/oc-guard-widen.js # `… | head -5` u kontroly → guard příkaz rozšíří, model vidí všechny chyby
node test/oc-autocheck.js   # cargo check sám po editu, todowrite vypnutý, přímí poskytovatelé přes OmniRoute
node test/fullauto.js
node test/oc-overflow.js    # „Prompt exceeds max length“ (Z.ai) → guard zkrátí kontext a OpenCode pokračuje
node test/oc-watch.js       # instance OpenCode bez modelů (OmniRoute startoval) → hlídač ji znovu načte
node test/oc-auto-context.js # auto/coding hlásí 1 050 000 → czek-ai strop 96 000, OpenCode po 90k tokenech sám zkrátí
node test/oc-reasoning.js   # přes OmniRoute reasoning_effort medium (jinak GLM bez uvažování), bez omniroute_sync_models
node test/oc-system.js      # oddíl o počítači a uživateli (OS, Git Bash, žádný nástroj ls, účet, složky) v systémovém promptu
node test/oc-search.js      # glob/grep z czek-guard bez node_modules (rg si najde a zkopíruje sám), časový strop, velký kořen
node test/omni-native-models.js                       # modely, které klíč umí, ale OmniRoute je nezná, se zapíší (Gemini 4 Helium, Codestral…); CZEK_NATIVE_MODELS=0 vypne
node test/design-fix.js && node --test test/figcraft-draft-text.cjs test/figcraft-panel-ready.cjs  # plátno: opravy parametrů, texty, jedno otevření panelu
FIGCRAFT_WEB=<rozbalené figcraft-web> node_modules/electron/dist/electron.exe test/design-html.js  # plátno na skutečném FigCraftu: HTML → vrstvy, chyby se neztrácejí (~40 s)
node test/model-skills.js                             # pořadí modelů podle oboru (src/skill-scores.json)
# Benchmark modelů podle oborů (čerpá denní limity klíčů): run.js sbírá, grade.js (electron) známkuje, scores.js --write zapíše src/skill-scores.json
node tools/skill-bench/run.js <složka> auto:16 && node_modules/electron/dist/electron.exe tools/skill-bench/grade.js <složka> && node tools/skill-bench/scores.js <složka> --write
node test/oc-reviewer.js    # kontrolní subagenti reviewer/reviewer-alt v konfiguraci (vzájemná kontrola přes task)
node test/self-report.js    # sebe-audit: report o výkonu z logů (síť vs mrtvý model, start, maskování klíčů)
node test/oc-recover.js     # matcher auto-zotavení okna OpenCode po pádu markdown workeru
node test/oc-length.js                                # useknutý krok (finish=length) nebo volání nástroje napsané jako text → guard sám pošle výzvu, max 2× za 10 min
node test/omni-sync-skip.js                           # start: sync přeskočí combo, která už v OmniRoute jsou (0 zápisů při 2. startu)
node test/oc-lean.js                                  # čistý profil: plugin OmniRoute bez závislosti na @opencode-ai/plugin, výstup combo 16 000, jen povolené skills v promptu
node test/omni-flaky.js                               # nespolehlivý model (≥ 25 % pokusů bez odpovědi za 30 min) jde za spolehlivé
node test/omni-hang-memo.js                           # řada visení přežije restart (zdarma-sync.json): chronicky visící model venku až 7 dní
node test/guard-launch.mjs                            # které příkazy jsou appka / dev server (26 skutečných z relace) a jak je guard spustí na pozadí
node test/oc-launch.js                                # appka/dev server na pozadí za ~15 s místo 120 s, běží dál, před cp/buildem ukončena; build dostane limit 10 min
node test/omni-pause-persist.js                       # pauzy/odsunutí z kontroly zdraví přežijí restart (zdarma-sync.json)
node test/race-scarce.js                              # poskytovatelé s malým denním limitem startují v závodě později a po jednom, web AI jen mimo kroky s nástroji (ZDARMA_RACE_SCARCE=0 vypne)
node test/guard-toolgate.mjs && node test/oc-toolgate.js  # model dostane jen skupiny nástrojů, které chat potřebuje (52 → 15 u opravy v Rustu); CZEK_TOOLGATE=0 vypne
node test/reasoning-back.js && ZDARMA_OMNIROUTE_ROOT=<omniroute> node test/omni-reasoning-live.js  # model dostane zpátky své předchozí úvahy, které OmniRoute cestou maže (druhý test: skutečné OmniRoute + falešný poskytovatel, ~40 s); CZEK_REASONING_BACK=0 vypne
node test/guard-savings.mjs                           # staré výstupy a uvažování se krátí po dávkách, ať poskytovatel nemusí počítat začátek znovu (CZEK_TRIM_BATCH=0 = posuvné okno), hledání po celém disku zastaveno (CZEK_WHOLEDISK=0 vypne)
node test/guard-shape.mjs                             # dlouhý výstup příkazu: ⅓ začátku + ⅔ konce, celý v <tmp>/czek-out; po editu výsledné řádky (CZEK_SHAPE=0 vypne)
node test/guard-readmany.mjs && node test/guard-edit-fix.mjs && node test/guard-same-output.mjs && node test/guard-blind-write.mjs && node test/edit-hint.mjs  # víc čtení jedním voláním, oprava editu, který nesedí doslova, stejný výstup jen jednou, soubor, který model neotevřel, se nepřepíše naslepo, tip k nepovedenému editu (CZEK_READ_MANY, CZEK_EDIT_FIX, CZEK_SAME_OUTPUT, CZEK_BLIND_WRITE, CZEK_EDIT_HINT=0 vypnou)
OPENCODE_BIN=<opencode> node test/oc-harness.js       # totéž na skutečném OpenCode s falešným modelem + kolik textu poskytovatel počítá znovu; PRED=1 = staré chování
node test/bench-real/repo.mjs . opencode/deepseek-v4.1-flash-free <složka>  # skutečný zdarma model opraví úkol v hotovém projektu: kroky, tokeny, skryté testy; TAG, LIMIT_MIN; srovnání = vypínače výše
OPENCODE_BIN=<opencode> node test/oc-accounts.js      # přihlášení k předplatnému přes vlastní přihlášení OpenCode (ChatGPT, Copilot, SuperGrok, Poe, GitLab)
OPENCODE_BIN=<opencode> node test/oc-providers.js     # krátký seznam poskytovatelů v konfiguraci → /provider 1,2 s → 0,4 s (CZEK_LEAN_CATALOG=0 vypne)
node test/guard-signals.mjs && OPENCODE_BIN=<opencode> node test/oc-signals.js  # zpráva a obrázky přežijí zkrácení historie, „…nebo jedu?“ → práce, „stále to nejde“ → nejdřív najít proč; PART=1|2|3 jen část, PRED=1 = staré chování (CZEK_KEEP_REQUEST=0, CZEK_COMPLAINTS=0 vypnou)
node test/guard-args.mjs && node test/guard-winpath.mjs && node test/guard-loosejson.mjs && OPENCODE_BIN=<opencode> node test/oc-args.js  # čísla poslaná jako text a jiné názvy argumentů projdou; velká složka nebo složka cizích repozitářů bez snímků (CZEK_BIGDIR=0 vypne)
node test/guard-snapshots.mjs && OPENCODE_BIN=<opencode> node test/oc-snapshots.js  # složka se fotí jednou za zprávu na pozadí (src/guard/snapshots.mjs): mezi kroky 2,4 s → 0,08 s, „vrátit zpět“ i seznam změn stejné jako od OpenCode (CZEK_LAZY_SNAP=0 vypne)
node test/oc-fallback.js                              # výpadek OmniRoute a zpět: záložní režim má použitelný model a stejné pokyny; úpravy kopie pluginu OmniRoute se v nové verzi všechny našly
node test/race-rescue.js && node test/race-nalezy.js  # záchranář z minulého kroku startuje hned s ostatními (ZDARMA_RACE_RESCUE=0 vypne); drobné opravy závodu
node test/guard-search.mjs && node test/guard-fixes.mjs && node test/browser-queue.js  # hledání s chybným vzorem hlásí chybu, .env se nehledá; $ v editu s replaceAll; akce prohlížeče po vypršení se neprovede
node test/omni-async-spawn.js && node test/omni-probe-empty.js  # start OmniRoute nezastaví hlavní proces; model s prázdnou odpovědí není funkční
node tools/agent-trace/step.mjs . dnes                # vlastní režie jednoho kroku agenta (skutečný OpenCode, falešný model); record.cjs + breakdown.mjs + timeline.mjs = záznam skutečného běhu
node test/result.js && OPENCODE_BIN=<opencode> node test/app-result.js  # co z chatu vzešlo (src/result.js) → řádek nad polem promptu: Spustit/Otevřít, složka, cesta; CZEK_DCP=0 = testy bez stahování pluginu z npm
OPENCODE_BIN=<opencode> node test/oc-agents.js && node test/app-agents.js  # Claude Code, Codex a Antigravity v chatu na předplatné uživatele (src/agents, src/guard/agents.mjs), s napodobeninami programů; REAL=1 [MODEL=<id>] node test/oc-agents.js codex = malý úkol pro skutečný program (čerpá plán!); podmínky služeb: docs/agent/17-programy-s-predplatnym.md
node test/workbench-core.js && node test/workbench-results.js && node test/workbench-companion.js && node test/workbench-acp.js  # panel s nástroji projektu (src/workbench): soubory, Git, úlohy, převzetí a mazání kopií agentů, sdílení chatu, vlastní programy ACP; návod docs/WORKBENCH.md
OPENCODE_BIN=<opencode> node test/app-workbench.js && node test/app-agents-side.js  # CELÁ appka: panel vedle chatu (WORKSPACE_LANG=en, SHOTS=<složka>); Claude Code, Codex a Antigravity vedle sebe s povolováním v porovnání (napodobeniny)
node test/setup.js && OPENCODE_BIN=<opencode> node test/app-setup.js  # nastavení appky krok za krokem (src/setup.js, src/setupGuide.js): samo se otevře, 6 kroků, připomínka nad polem zprávy, dokud není hotovo; v ostatních testech vypnuté, CZEK_SETUP=1 zapne
node test/tier-view.js && OPENCODE_BIN=<opencode> node test/app-tiers-view.js  # Využití → Tiery: minulý, aktuální a další model, celý seznam po rozkliknutí
node test/quota.js                                    # kniha limitů (src/quota.js): kolik komu dnes zbývá, dochází-li limit, nová práce jde jinam; zálohy ověřeného vedoucího po jedné (CZEK_QUOTA=0, ZDARMA_RACE_ONEBYONE=0 vypnou)
node test/race-voice.js                                # kandidáti tieru: mlčící, s pauzou a s krátkým stropem nezabírají místo (ZDARMA_RACE_VOICE=0 vypne)
node test/usage-view.js                               # Nastavení → Využití: dnešní odpovědi podle poskytovatele, kdo má po limitu a do kdy, zůstatek kreditu
node test/race-sticky.js                              # věrnost vítězi: vítěz kroku vede další krok téže konverzace, po výpadku přejde (ZDARMA_RACE_STICKY=0 vypne)
node test/race-quota.js                               # combo bez volného limitu (cooling down/429/402) → česká hláška s Průvodcem klíči, status zachován
node test/race.js                                     # závod modelů (src/race.js): krok agenta na 3 modely najednou, vyhraje první odpovídající (silnější do 2,5 s má přednost), náhradníci za vypadlé, paměť selhání, odsunutí mlčících, hlídač zmlklého vítěze, záloha combo; výběr z prvních 6 a různých modelů
node test/oc-race.js                                  # závod na skutečném OpenCode + pluginu OmniRoute: relace se 2 kroky s pomalým modelem v čele ~20 s → ~9 s; zmlklý vítěz → guard pokračuje
node test/guard-autocheck.mjs                         # kontrola po editu: plné hlášky rustc (help/note) pro první chyby, poznámka „změň přístup“ po 4 stejných kontrolách
node test/oc-autocheck.js                             # (rozšířený) plná hláška rustc u editu; agent skončí s rozbitým buildem → guard sám pošle pokračování
node test/call-log.js                                 # úplný záznam volání (src/callLog.js + odbočka v race.js): dotaz i odpověď celé, zprávy jednou za den, klíče zamaskované, čtení zpět
node test/monitor.js                                  # monitor (src/monitor.js): stav modelů (funguje/mrtvý/limit/…, úspěšnost, časy, tokeny/s) a 13 druhů upozornění
node test/omni-cooldowns.js                           # pauzy modelů v OmniRoute (syncCooldowns): mimo závod i vidění, monitor „pauza OmniRoute do …“, smazání po 30 min, reset_seconds v závodě
node test/omni-pause-live.js                          # skutečný OmniRoute (dočasná složka) + OVH: 429 → pauza ~41 dní → czek-ai ji vidí, po reprobeMs znovu závodí (OVH_MODEL = model s vyčerpaným ročním limitem)
APP_EXE=none OVH_PAUSE_MODEL=nemotron3-nano-30b node test/app-monitor.js  # + v celé appce: 429 od OVH → okno Monitor ukáže pauzu OmniRoute do 1. 1.
node test/app-monitor.js                              # CELÁ appka: skutečný dotaz, okno Monitor (součásti, modely, volání), detail volání s dotazem a odpovědí, logs/calls bez klíčů, monitor-now.json (APP_EXE=none = ze zdrojáků)
node test/vision.js                                   # obrázek od uživatele → soubor v projektu (.czek/obrazky) + popis od modelu s viděním; proxy: modely bez obrázků; /czek/vision
node test/browser-app.js                              # nástroj browser v okně desktopové appky (open app=…, src/browserApp.js): skutečný klik, tažení, psaní, konzole, snímek, pád při startu, úklid; TAURI_EXE=<kopie .exe> = i okno WebView2
node test/guard-desktop.mjs && OPENCODE_BIN=<opencode> node test/oc-desktop.js  # projekty Tauri/Electron: přetahování HTML5, které v Tauri nefunguje, ladicí port v appce, dlouhá sestavení, neprohlédnuté okno, look neumí klikat; PRED=1 = staré chování (CZEK_DESKTOP=0 vypne)
node test/guard-example.mjs && OPENCODE_BIN=<opencode> node test/guard-syntax.mjs  # výstup programu proti ukázce JSON ze zadání; syntaxe souboru hned po úpravě (parser Bunu v OpenCode) (CZEK_EXAMPLE, CZEK_SYNTAX=0 vypnou)
node test/guard-outcome.mjs && node test/guard-lookalike.mjs && node test/guard-unrun.mjs && node test/guard-keepresult.mjs  # kód konce u výpisu, neviditelné znaky v datech, nespuštěný program, výsledek se neuklízí (CZEK_EXIT_CODE, CZEK_LOOKALIKE, CZEK_UNRUN, CZEK_KEEP_RESULT=0 vypnou)
node test/guard-widekill.mjs                          # `taskkill /IM node.exe|electron.exe|chrome.exe` a podobně by ukončilo i programy uživatele → neprovede se, pokud si o to neřekl (CZEK_WIDEKILL=0 vypne)
node test/guard-widedelete.mjs                        # `rm -rf ~`, `rd /s /q C:\\` a podobně se neprovede; mazání v projektu a dočasných složkách ano (CZEK_WIDEDELETE=0 vypne)
node test/guard-stray-install.mjs                     # `npm install` bez package.json by šlo do domovské složky → projekt dostane vlastní (src/guard/stray-install.mjs; CZEK_STRAY_INSTALL=0 vypne); NPM=1 i se skutečným npm
node test/guard-python.mjs                            # `python3` a `pip3` ve Windows spustí Python, který v počítači je (src/guard/python.mjs; CZEK_PYTHON3=0 vypne)
node test/guard-outputs.mjs && node test/guard-survive.mjs  # soubor, který zadání jmenuje, na konci musí být (src/guard/outputs.mjs; CZEK_OUTPUTS=0 vypne); chyba v pojistce nevypne nástroje (src/guard/survive.mjs)
node test/guard-ask.mjs                               # co je úkol a co otázka (src/guard/ask.mjs) a výsledek testů z výstupu (testrun.mjs): s neprošlými testy agent neskončí
node test/guard-review.mjs && OPENCODE_BIN=<opencode> node test/oc-review.js  # než agent po větší práci skončí, dostane jednou zpátky zadání a zkontroluje ho bod po bodu (src/guard/review.mjs; CZEK_FINISH_REVIEW=0 vypne)
node test/guard-ongoing.mjs                           # „vylepšuj dál“: agent jede další kola sám, dokud je co dělat (src/guard/ongoing.mjs; CZEK_ONGOING=0 vypne)
node test/omni-fast.js                                # OmniRoute čte číslo počítače z registru jen jednou (src/omniFast.cjs); dřív kvůli tomu stál 15 s z každé minuty
node test/guard-codefacts.mjs                         # dny přičtené v milisekundách k místnímu času a věci, které domluvy projektu zakazují, hned u úpravy (src/guard/codefacts.mjs; CZEK_CODE_FACTS=0 vypne)
node test/guard-encoding.mjs                          # soubory v cp1250, ISO 8859-2, cp1252 a UTF-16: model vidí správný text, úprava zachová kódování (src/guard/encoding.mjs; CZEK_ENCODING=0 vypne)
node test/guard-bypass.mjs                            # opravená pojistka, kterou jiná funkce obchází, protože zapisuje rovnou (src/guard/bypass.mjs; CZEK_DIFF_FACTS=0 vypne)
PROJEKT=sklad node test/bench-real/kurty.mjs . <model> <složka>  # šest zadání po sobě v Pythonu se SQLite (bez PROJEKT = kurty v JavaScriptu); skryté zkoušky po každém zadání i ke všem dřívějším
node test/guard-difffacts.mjs                         # co je z rozdílu v kódu vidět bez modelu: přejmenovaný text, přepsaný řádek v CHANGELOG (src/guard/difffacts.mjs; CZEK_DIFF_FACTS=0 vypne)
node test/guard-finish.mjs && OPENCODE_BIN=<opencode> node test/oc-finish.js  # model, který má hotovo a neumí skončit (echo „Task complete“, nástroj finish, tytéž testy): poznámka a pak závěrečná zpráva bez nástrojů (src/guard/finish.mjs; CZEK_FINISH=0 vypne)
node test/guard-filelist.mjs                          # soubory projektu na začátku chatu (src/guard/filelist.mjs): malý projekt celý, velká složka první úroveň; CZEK_FILELIST=0 vypne
node test/local-ai.js && node test/guard-local.mjs && OPENCODE_BIN=<opencode> node test/app-local-ai.js  # lokální AI (src/localAi, docs/agent/19-lokalni-ai.md): výběr modelu, stažení, motor, brána, místní chat nic neposílá ven; skutečný motor a model: .github/workflows/local-ai.yml (test/local-ai-live.js), soubory připíná node tools/local-models.mjs --write
node test/guard-web.mjs && OPENCODE_BIN=<opencode> node test/oc-web.js  # hledání na webu pro každý model a z dlouhé stránky jen podstatné (src/guard/web.mjs; CZEK_WEB=0 vypne); CZEK_TEST_KEYS=<keys.json> node test/bench-real/web.mjs [model] [kolikrát] = správnost se skutečným modelem
node test/guard-docs.mjs && OPENCODE_BIN=<opencode> node test/app-office.js  # PDF, Word, Excel, PowerPoint jako text (src/guard/docs.mjs; CZEK_DOCS=0 vypne), i přetažené do zprávy; se skutečným modelem: test/bench-real/soubory.mjs
OPENCODE_BIN=<opencode> node test/app-quiet.js        # CELÁ appka: v klidu se okno na nic neptá, nový chat je v seznamu do pár vteřin
node test/ajax-research.js && OPENCODE_BIN=<opencode> node test/oc-research.js && node test/app-ajax.js  # Ajax (src/localAi/research.js) hledá na webu a v dlouhých souborech pro ostatní modely; skutečný Ajax: .github/workflows/ajax.yml (test/ajax-live.js)
node test/folder-trust.js && OPENCODE_BIN=<opencode> node test/app-folder-trust.js  # CELÁ appka: složka s vlastními pluginy, MCP nebo programy se bez souhlasu neotevře a nic nespustí (src/folderTrust.js)
node test/race-mute.js && node test/race-effort.js    # závod: mlčící modely ven, hotová odpověď nečeká na mlčící, v Max/Code vede ten, kdo úkol nejspíš dokončí dřív (kroky z měření × rychlost)
node test/race-working.js && node test/race-spare.js   # závod: na vedoucího, který píše velký soubor, se počká (ZDARMA_RACE_WORKING=0 vypne); zbude-li jen mlčící model, zkusí se krátce odložené
node test/doomloop.mjs                                # smyčky v odpovědi: krátké opakování i dlouhý blok (src/race.js repeatedBlock)
node test/gemini-history.js                           # historie pro model: rozepsané úpravy zpět do jednoho edit_many, u Gemini poznámky k voláním bez podpisu (src/geminiHistory.js; CZEK_GEMINI_HISTORY=0 vypne)
node test/edit-many.js                                # edit_many: proxy nabídne modelu víc úprav jedním voláním a rozepíše je na edit/write (src/editMany.js; CZEK_EDIT_MANY=0 vypne)
node test/done-notice.js                              # upozornění na konec práce až když agent sám nepokračuje (src/doneNotice.js)
node test/bench-real/run.mjs . <kavarna|truhlar|fotografka|festival|penzion|bludiste|kalkulacka> [model] <složka>  # skutečné zadání webu nebo hry v celé appce
node test/bench-real/vzhled.mjs <složka webu> …      # vzhled hotového webu v 18 měřitelných bodech (zakrytý nadpis, kód v textu, kontrast, dvě hlavní tlačítka, mobil); u webů je součástí run.mjs, BENCH_LOOK=0 vypne
BENCH_FIXTURE=repo|feature|bugfix node test/bench-real/repo.mjs . <model> <výstup>  # jeden model na stejné úloze; výsledky z …/results načte tools/model-evidence.js ingest
node test/bench-real/desk.mjs . <model> <složka>      # skutečný model opraví chybu viditelnou jen v okně appky (test/fixtures/deskapp), posoudí skutečný klik a tažení; model nvidia:<id> + CZEK_TEST_KEYS, první argument = jiná kopie czek-ai pro srovnání
node test/guard-look.mjs                              # nástroj look: snímek okna (i mimo obrazovku) přes PrintWindow, popis přes /czek/vision, bez titulků cizích oken
node test/oc-vision.js                                # skutečné OpenCode + plugin: tier combo přijme obrázek (dřív „Cannot read image“), model dostane cestu + popis; agent má look
APP_EXE=none node test/app-vision.js                  # CELÁ appka, skuteční modelové: obrázek s nápisem → model s viděním → tier Max odpoví, co na něm je
# Ladění: <userData>/logs/monitor-now.json (stav každých 15 s), logs/calls/<den>.jsonl + .msgs.jsonl (celé dotazy a odpovědi), logs/<den>.jsonl (úplný log)
BENCH_TASK=feature node docs/research/2026-11-19-audit/scripts/bench-ab.js czek <out> zdarma-max  # těžší úloha (15 testů) v celé appce s daným modelem
# CELÁ APPKA na kopii tvého stavu (jen čte tvůj profil; tvoje appka musí být zavřená):
node test/app-replica.js    # spustí sestavenou appku skrytě s CDP 9341 (APP_EXE=none = ze zdrojáků); ovládání: node test/app-cdp.js 9341 eval|shot …; REPLICA_CDP_PORT=9342, když 9341 drží mrtvá zásuvka
APP_EXE=none node test/app-models.js                  # výběr modelu očima uživatele, časová osa
APP_EXE=none INDUCE=startup node test/app-models.js   # OmniRoute při startu neodpovídá pluginu → prázdný výběr → měří zotavení
APP_EXE=none node test/app-models-restart.js          # 2. start bez OmniRoute → modely z diskové cache pluginu
node test/app-fulllog.js                              # úplný log v celé appce se skutečným dotazem (12 kontrol, 0 klíčů) + skrytý seznam úkolů
node test/fulllog.js                                  # jádro úplného logu
node test/trace.js && OPENCODE_BIN=<opencode> node test/app-log-all.js  # „Logovat úplně všechno“ (src/trace.js, src/guard/trace.cjs): síť, akce, programy, soubory, obrazovka; klíče nikdy, po vypnutí nic
node tools/zaznam.mjs [--logs <logs>] [--min 60]      # čtení takového záznamu: co selhalo, co stálo, síť, chaty, co bylo vidět; --radky --kind error, --hledej <regex>, --id <dotaz>, --chat <ses_…>, --cele
APP_EXE=none node test/app-ui.js                      # skrytý seznam úkolů, lišta nové verze
node test/upgrade.js                                  # přechod na novější czek-ai-X.Y.Z.exe z plochy (zamčená exe; i když běží czek-ai-X.Y.Z.exe)
node test/oc-caveman.js                               # skill caveman trvale zapnutý: pravidla v systémovém promptu každého dotazu
node test/omni-dead.js && node test/omni-limited.js && node test/omni-rebalance.js  # mrtvé/visící modely ven z combo (visí dál → 20 min/2 h/12 h)
node test/oc-config-repair.js
node test/installer.js    # automatická instalace OpenCode (ZDARMA_SKIP_NET=1 bez stahování)
node test/app-splash.js   # celá appka skrytě: úvodní okno + stažení OpenCode (APP_EXE=dist/win-unpacked/czek-ai.exe)
PLUG=1 node test/app-splash.js  # čistý PC: i Git, Node.js, OmniRoute na pozadí a přepnutí na něj (~5–15 min)
node test/installer-tools.js    # skutečná instalace Node/Git/OmniRoute do dočasné složky a start OmniRoute
node test/keysync.js      # klíče v private/keys.json (i průchod šifrovaným nastavením appky)
node test/oc-agent-config.js
# Bez globálního OpenCode: npm i --prefix <tmp> opencode-ai@1.19.5 a OPENCODE_BIN=<tmp>/node_modules/opencode-windows-x64/bin/opencode.exe
OPENCODE_BIN=<opencode> ZDARMA_OMNIROUTE_ROOT=<omniroute> node test/app-omni-start.js  # CELÁ appka: start s OmniRoute až po kontrolu zdraví (>0 modelů, 0 chyb z main.js) + „Vyzkoušet, že appka funguje“ z průvodce přes OmniRoute + závod; CZEK_TEST_KEYS=<keys.json> = klíče odjinud než z private/
node test/omni-probe-pause.js && node test/omni-probe-slowpass.js  # pauzy z kontroly zdraví vydrží, pomalé modely na konec (mock)
node test/omni-probe-400.js    # kontrola zdraví: 400 na drobný dotaz (max_tokens 1) → druhý pokus, pauza až po trvalém 400, tělo chyby v logu
node test/evidence.js                                 # ověřené modely z měření (src/evidence.js, src/model-evidence.json): vypršení 45 dní, pořadí, chyby protokolu se nepočítají
node tools/model-evidence.js ingest && node tools/model-evidence.js show  # po každém benchmarku: výsledky → src/model-evidence.json (týdně sám: czek-model-evidence.timer)
node test/wizard.js                                   # průvodce klíči: kroky = poskytovatelé s klíčem, texty cs/en, kdy se otevře sám
node test/wizard-paste.js                             # co student vloží: Bearer/uvozovky/NAZEV= pryč, cizí klíč podle prefixu ke správné službě, odkaz/e-mail odmítnut
node test/class-cache.js                              # složka pro třídu: jen s manifestem, poškozený soubor se nepoužije (CLASS=<složka> + OpenCode bez internetu)
PLUG=1 CLASS=<…/czek-ai-cache> node test/app-splash.js  # čistý PC bez internetu (npm přes mrtvý proxy): vše ze složky pro třídu (czek-ai.exe --priprav-tridu), OmniRoute 355 s
DIACRITIC=1 CLASS=<…/czek-ai-cache> node test/app-splash.js  # profil „účet Šimon Novák“ + systémový Node 24.12 (fs.cpSync padá s diakritikou) → přenosný Node, OmniRoute nainstalován
node test/public-tier.js                              # veřejný tierlist (src/publicTier.js): souhrn volání, „dav jen shazuje“, testy nikdy na produkci, odsunutí v combo
node site/dev-server.js 4870                          # lokální náhled webu tierlistu + API proti Supabase (site/.env.local, není v gitu)
node test/wizard-links.js                             # odkazy „Otevřít stránku“ všech kroků průvodce jdou otevřít (síť)
PLUG=1 WIZ=1 node test/app-splash.js                  # čistý PC bez klíčů: průvodce se otevře během instalace OmniRoute (Windows: 49 s, okno agenta 449 s)
OFFLINE_MS=25000 OMNI_ROOT=<…/node_modules/omniroute> node test/app-splash.js  # první start bez internetu: česká hláška v úvodním okně, opakování, OpenCode se stáhne po návratu sítě
OPENCODE_BIN=<opencode> WIZ_REAL=1 node test/app-wizard.js  # CELÁ appka (Linux i Windows): průvodce se otevře sám, falešný klíč → 403, skutečný NVIDIA → funguje, zkouška appky přes záložní proxy, Hotovo → wizardDone
node test/logo.js                                    # logo a ikony = tvar ze src/logo.js (jinak node tools/make-icon.js), kontrast barev v obou motivech
node test/oc-stream-leak.js                          # okno OpenCode nezamrzne po pár načteních: dotazy opuštěné stránky se zruší (PRED=1 = staré chování)
node test/tiers.js && node test/i18n.js
```

Build selže s EBUSY na `default_app.asar`, když běží Bionic (LM Studio) – uživatel ho musí zavřít.
Sdílení pro učitele: `share/` (`Instalace.cmd`, `PRECTI.txt`), zip na plochu `czek-ai-sdileni.zip`.
