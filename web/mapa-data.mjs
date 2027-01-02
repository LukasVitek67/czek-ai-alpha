// Obsah mapy (web/mapa.mjs). Každý řádek je jeden uzel a je skutečný: funkce má kód z docs/FUNKCE.md, z něj se berou zdrojáky a testy.
//   # oblast | česky | anglicky | věta česky | věta anglicky | na které oblasti navazuje
//   uzel | kód funkce (kód@verze = na webu až od vydání téhle verze) | česky | anglicky | věta česky | věta anglicky | na které uzly navazuje
//   + uzel | adresa   = cizí projekt, který je uvnitř nebo ze kterého vychází postup
//   - uzel | –        = co v běžné práci nahradí; v názvu druh nástroje, příklad až ve větě
// Poskytovatelé (src/providers.js) a dovednosti (skills/catalog.json) se doplní samy.
export default String.raw`
# start | Instalace a start | Install and start | Od stažení po první zprávu, bez práv správce. | From download to the first message, no administrator rights. | okno
instalator | A1 | Instalátor | Installer | Jeden soubor, instaluje se jen pro tvůj účet. | One file, installed for your account only. | aktualizace
splash | A2 | Stažení OpenCode | OpenCode download | Při prvním startu stáhne přesnou verzi a ověří její otisk. | The first start downloads an exact version and verifies its checksum. | opencode
zacithned | A4 | Začít hned | Start right away | Psát můžeš ještě během instalace, zpráva počká na první model. | You can type during the installation, the message waits for the first model. | splash,prvnichat
nastrojepc | A5 | Git, Node.js, OmniRoute | Git, Node.js, OmniRoute | Co v počítači chybí, doinstaluje na pozadí bez dotazů. | Whatever is missing is installed in the background, without questions. | omniroute
prvnichat | A3 | První chat | First chat | Připraví složku v Dokumentech, takže se dá rovnou zadat úkol. | Prepares a folder in Documents so you can give a task at once. | slozka
server | A8 | Server OpenCode | OpenCode server | Spustí ho, pozná cizí i rozbitý, vymění ho a po zavření appky uklidí. | Starts it, recognises a foreign or broken one, replaces it and cleans up on exit. | opencode
rychlystart | A9 | Rychlý start | Fast start | Seznam modelů z minula stačí na první zprávu, čerstvý se načte potom. | Last time’s model list is enough for the first message, a fresh one loads later. | server,omnistart
pozadi | A16@0.15.163 | Běh na pozadí | Runs in the background | Zavřeš okno a agent dopracuje. Appka čeká u hodin. | Close the window and the agent finishes. The app waits next to the clock. | prvnichat
aktualizace | A12 | Aktualizace | Updates | Nové vydání najde na GitHubu, ověří SHA-256 a tiše ho nainstaluje. | Finds a new release on GitHub, verifies SHA-256 and installs it silently. |
trida | A10 | Třída bez internetu | A class without internet | Jeden počítač připraví složku, ostatní se z ní nainstalují. | One computer prepares a folder, the others install from it. | splash,nastrojepc
uklid | A14 | Úklid po sobě | Cleaning up after itself | Maže staré rozbalené kopie, mrtvé zámky a profily prohlížeče. | Removes old unpacked copies, dead locks and browser profiles. |
+ electron | https://github.com/electron/electron | Electron | Electron | Okno, ve kterém to celé běží. | The window everything runs in. |

# okno | Okno a chat | Window and chat | Místo, kam píšeš a kde vidíš, co agent dělá. | Where you type and see what the agent does. | agent,projekt
+ opencode | https://github.com/anomalyco/opencode | OpenCode | OpenCode | Jádro agenta a chatu. czek-ai ho rozšiřuje pluginem, binárku neupravuje. | The core of the agent and the chat. czek-ai extends it with a plugin and never patches the binary. | nastrojezaklad
chaty | B3 | Chaty podle dní | Chats by day | Vlevo je vidět, který pracuje, který čeká na tebe a co je nepřečtené. | The left side shows which one works, which waits for you and what is unread. | hledani
hledani | B29 | Ctrl+K na všechno | Ctrl+K for everything | Chaty i příkazy na jednom místě, Ctrl+Tab skočí do dalšího chatu. | Chats and commands in one place, Ctrl+Tab jumps to the next chat. |
slozka | B6 | Složka projektu | Project folder | Připnuté a nedávné projekty, cizí se dají zapomenout. | Pinned and recent projects, others can be forgotten. | duvera
duvera | B7 | Cizí složka | Unknown folders | Projekt s vlastními pluginy nebo programy se bez souhlasu neotevře. | A project with its own plugins or programs does not open without your consent. |
vyberu | B13 | Výběr modelu | Model picker | Skupiny, předplatné i místní modely v jedné nabídce, s hledáním. | Groups, subscriptions and local models in one menu, with search. | tiermax,claudecode,motor,zen
effort | B16 | Auto effort | Auto effort | Míru přemýšlení zvolí podle toho, jak těžký úkol je. | Chooses how hard to think by how hard the task is. | druhprace
postupprace | B30 | Postup práce | Live task list | Seznam kroků se odškrtává, jak agent postupuje. | The list of steps is ticked off as the agent moves on. | claudecode
stavprace | B10 | Co agent právě dělá | What the agent is doing | Čte, upravuje, ověřuje. Hotová skupina kroků se sbalí do jedné věty. | Reading, editing, checking. A finished group folds into one sentence. |
ktery | B12 | Který model odpověděl | Which model answered | U pole vidíš model, zbývající limit i důvod poslední chyby. | Next to the field you see the model, the remaining limit and the last error. | limity
otazky | B19 | Otázky a povolení | Permissions | Agent se zeptá, než sáhne mimo projekt. Jde povolit jednou i napořád. | The agent asks before touching anything outside the project. Allow once or always. | povolitvse
fronta | B35 | Fronta zpráv | Message queue | Další zprávy počkají, dají se přeskládat, pozastavit nebo poslat hned. | More messages wait and can be reordered, paused or sent at once. |
vraceni | B26 | Vrátit zpět | Undo | Každá zpráva má otisk složky, takže jde vrátit i práce příkazů. | Every message has a snapshot of the folder, so even the work of commands can be undone. | snimky
snimky | B26 | Otisky složky na pozadí | Background snapshots | Složka se fotí jednou za zprávu: 2,4 s mezi kroky kleslo na 0,08 s. | The folder is captured once per message: 2.4 s between steps went down to 0.08 s. |
vysledek | B8 | Výsledek nad polem | Result with one click | Web otevře, appku spustí, u testů řekne, kolik jich prošlo. | Opens the website, runs the app, says how many tests passed. | prohlizec,testrun
upozorneni | B11 | Upozornění | Notifications | Ozve se, až když agent opravdu skončil nebo se ptá. | It speaks up only when the agent has really finished or asks. |
obnova | B21 | Oprava prázdného okna | Blank window repair | Hlídač pozná zaseknutou stránku a načte ji znovu. | A watchdog recognises a stuck page and loads it again. | server
cestina | B33 | Česky a anglicky | Czech and English | 475 opravených textů místo strojového překladu. | 475 corrected texts instead of a machine translation. |
- zapisnik | – | Poznámky s prompty | Notes with prompts | Zadání, která píšeš dokola, jsou uložená přímo u pole. | Prompts you type again and again are saved right next to the field. | zadani
- prepinani | – | Karty s AI chaty | Tabs with AI chats | Claude, ChatGPT, Gemini i open modely jsou v jednom okně nad stejným projektem. | Claude, ChatGPT, Gemini and open models share one window and one project. | vyberu,claudecode,codex

# projekt | Projekt vedle chatu | The project next to the chat | Panely vpravo, aby se kvůli drobnosti nemuselo jinam. | Panels on the right, so that a small thing does not send you elsewhere. | agent,zalohy
soubory | B39 | Soubory a editor | Files and editor | Hledání v názvech i obsahu, úprava a uložení přes Ctrl+S. | Search by name and content, edit and save with Ctrl+S. |
konflikty | B39 | Obnova a konflikty | Recovery and conflicts | Když soubor mezitím změní agent, ukáže obě verze. | If the agent changes the file meanwhile, it shows both versions. | soubory
zmeny | B36 | Změny řádek po řádku | Changes line by line | Poznámka k řádku jde rovnou agentovi. | A note on a line goes straight to the agent. | git
git | B40 | Git bez příkazů | Git without commands | Výběr souborů, commit i s návrhem zprávy, historie a větve. | Choosing files, commits with a suggested message, history and branches. |
pr | B40 | Odeslání a pull request | Push and pull request | Z panelu rovnou na GitHub. | From the panel straight to GitHub. | git
worktree | B37 | Kopie projektu | Project copies | Každý agent má vlastní větev ve vlastní složce, nepřepíšou si práci. | Each agent has its own branch in its own folder, so they do not overwrite each other. | git,agenti
agenti | B38 | Víc agentů najednou | Several agents at once | Stejné zadání dostane třeba Claude i Codex a výsledky porovnáš. | Claude and Codex can get the same task and you compare the results. | worktree,claudecode,codex
prevzeti | B40 | Převzetí výsledku | Taking over a result | Z kopie vybereš soubory, které chceš, zbytek zahodíš. | Pick the files you want from a copy and discard the rest. | agenti,git
vetveni | B36 | Větvení chatu | Branching a chat | Od kterékoli odpovědi jde zkusit jinou cestu. | From any answer you can try a different way. |
ulohy | B41 | Plánované úlohy | Scheduled tasks | Víc zadání za sebou, i každý den v určený čas. | Several prompts in a row, even every day at a set time. | zadani
akce | B42 | Příkazy projektu | Project commands | Skripty z package.json jedním kliknutím. | Scripts from package.json with one click. | terminal
terminal | B20 | Terminál | Terminal | Obyčejný terminál ve složce projektu. | A plain terminal in the project folder. |
zadani | B44 | Uložená zadání | Saved prompts | Text s proměnnými, který pošleš do chatu i souběžného běhu. | Text with variables you can send to a chat or a parallel run. |
sdileni | B45 | Dočasné sdílení | Temporary sharing | Jeden odkaz pro jednoho čtenáře, po čase přestane platit. | One link for one reader, it expires after a while. |
- gitklient | – | Git klient | A Git client | V běžné práci stačí místo samostatné appky, třeba GitHub Desktop. | Enough for everyday work instead of a separate app such as GitHub Desktop. | git,pr
- editor | – | Editor na drobnosti | An editor for bits | Kvůli jednomu řádku nemusíš otevírat VS Code. | No need to open VS Code for a single line. | soubory
- planovac | – | Plánovač skriptů | A script scheduler | Opakovaná zadání běží samy, bez cronu a vlastních skriptů. | Repeated prompts run by themselves, without cron and your own scripts. | ulohy

# agent | Náš harness | Our harness | Vede model od zadání k hotové práci. | Leads the model from the task to finished work. | pojistky,nastroje,postupy,zavod
filelist | J13 | Seznam souborů | List of files | Model dostane seznam souborů a nemusí si ho nejdřív vypisovat. | The model gets the list of files and does not have to print it first. |
kratky | J15 | Menší zadání | A smaller prompt | Posílají se jen nástroje, které chat potřebuje: z 52 třeba 15. | Only the tools the chat needs are sent: 15 of 52, for example. | nastrojezaklad
trim | J15 | Krácení starých výstupů | Trimming old output | Krátí se po dávkách, aby poskytovatel nepočítal začátek znovu. | Trimmed in batches, so the provider does not process the start again. |
shrnuti | H22 | Shrnutí chatu | Chat summaries | Dlouhý chat se zkrátí hned a zadání v něm zůstane. | A long chat is shortened at once and the task stays in it. | trim,prani
prani | J14 | Přání platí dál | Lasting wishes | „Bez knihoven“ z první zprávy platí i po zkrácení historie. | “No libraries” from the first message still applies after the history is shortened. |
stiznost | J14 | „Stále to nejde“ | “It still does not work” | Agent nejdřív hledá příčinu, místo aby zkoušel totéž. | The agent looks for the cause first instead of trying the same again. |
zacinej | J12 | Žádné „mám začít?“ | No “shall I start?” | Zbytečnou otázku si odpoví sám a pracuje. | It answers the needless question itself and gets to work. |
pokracuj | J5 | Nedokončená odpověď | Unfinished answers | Useknutou odpověď nebo slib bez činu nechá dokončit. | A cut answer or a promise without action gets finished. |
uvahy | H20 | Úvahy se neztrácejí | Reasoning is not lost | Model dostane zpět, co si myslel v minulém kroku. | The model gets back what it thought in the previous step. | proud
editmany | H18 | Víc úprav naráz | Many edits at once | Místo pěti kroků jeden. | One step instead of five. | paramfix
poradi | I5 | Pořadí v jednom kroku | Order within one step | Test počká na úpravu, kterou model poslal před ním. | A test waits for the edit the model sent before it. |
konec | J3 | Konec práce | Finishing | Model, který má hotovo a neumí skončit, appka zastaví. | A model that is done but cannot stop is stopped by the app. | zadanikontrola
druhy | J17 | Druhý model kontroluje | A second model reviews | Práci zkontroluje jiný model, než který ji dělal. | A different model checks the work than the one that did it. | tiermax
pouceni | H21 | Poučení z chyb | Lessons from mistakes | Pravidla z chyb, které modely opravdu dělaly. | Rules from mistakes the models really made. |
+ oppi | https://github.com/huggingface/oppi | Oppi | Oppi | Odtud je zkracování výstupů a zacházení s úvahami. | The source of output shaping and the handling of reasoning. | kratky,uvahy
+ pi | https://github.com/earendil-works/pi | Pi | Pi | Převod znaků při úpravě, která nesedí přesně. | Character mapping for an edit that does not match exactly. | paramfix
+ zcode | https://github.com/zai-org/ZCode | ZCode | ZCode | Hledání místa pro nepřesnou úpravu. | Finding the place for an inexact edit. | paramfix
+ geminicli | https://github.com/google-gemini/gemini-cli | Gemini CLI | Gemini CLI | Další krok při opravě nepřesných úprav. | Another step in fixing inexact edits. | paramfix
+ qwencode | https://github.com/QwenLM/qwen-code | Qwen Code | Qwen Code | Stejný výstup se podruhé neposílá celý. | The same output is not sent in full twice. | smycky
+ agyfast | https://github.com/INK-Q/agy-fast | agy-fast | agy-fast | Čtení víc souborů jedním voláním. | Reading several files in one call. | readmany
+ fx | https://github.com/vercel-labs/fx | fx | fx | Části souborů a hledání ve společném stropu. | File parts and searches under one shared limit. | readmany
+ dsharness | https://github.com/deepseek-ai/deepseek-harness | DeepSeek Harness | DeepSeek Harness | Zásada „nejdřív číst, potom zapisovat“. | The rule “read first, write later”. | naslepo
+ deerflow | https://github.com/bytedance/deer-flow | deer-flow | deer-flow | Stejná zásada pro zápis přes cizí soubor. | The same rule for writing over someone’s file. | naslepo

# pojistky | Pojistky | Safeguards | Kontrolují práci, než ji dostaneš. | They check the work before you get it. | nastroje
smycky | J4 | Zastavení smyček | Stopping loops | Opakované kroky skončí do 29 volání. Čisté OpenCode jich udělalo přes 150. | Repeated steps end within 29 calls. Plain OpenCode made over 150. |
autocheck | J2 | Kontrola po úpravě | Check after an edit | Chyba překladu se vrátí modelu v tomtéž kroku. | A compile error goes back to the model in the same step. |
webcheck | J1 | Web se sám proklikne | A website tests itself | Zakryté tlačítko nebo chyba v konzoli se vrátí k opravě. | A covered button or a console error goes back for a fix. | prohlizec
zadanikontrola | J3 | Porovnání se zadáním | Check with the task | Před koncem projde model zadání bod po bodu. | Before finishing, the model goes through the task point by point. |
testrun | J3 | Testy musí projít | Tests must pass | Výsledek testů čte z výstupu, modelu se na slovo nevěří. | Test results are read from the output, the model is not taken at its word. | zadanikontrola
ramce | I6 | Řádky, kde to spadlo | The lines where it broke | K pádu přiloží kód, na který chyba míří. | Attaches the code the error points to. | autocheck
testypevne | I7 | Testy se neohnou | Tests stay as they are | Když řekneš „testy neměň“, model je nepřepíše ani příkazem. | If you say “do not change the tests”, the model cannot, not even with a command. | testrun
lazy | J6 | Žádné „// zbytek kódu“ | No “// rest of the code” | Zástupný komentář místo kódu se vrátí k dopsání. | A placeholder comment instead of code is sent back to be written. |
paramfix | J8 | Oprava úprav | Repairing edits | Špatné odsazení, cesta z Windows nebo jiný název parametru projdou. | Wrong indentation, a Windows path or another parameter name still work. |
naslepo | J9 | Nepřepíše naslepo | No blind overwrites | Soubor, který model neotevřel, napoprvé nepřepíše. | A file the model has not opened is not overwritten at the first try. |
zachrana | J7 | Stránka jen v chatu | A page left in the chat | Uloží se jako soubor a zkontroluje jako každá jiná. | It is saved as a file and checked like any other. | webcheck
mazani | J10 | Ochrana před mazáním | Deletion guard | Smazání domovské složky nebo disku se neprovede. | Deleting the home folder or a drive does not happen. |
zabiti | J11 | Cizí programy | Other programs | Agent neukončí všechna okna prohlížeče ani tvůj Node. | The agent does not end all browser windows or your Node. |
pomalybuild | I8 | Pomalé sestavení | Slow builds | Po druhém dlouhém buildu poradí rychlejší kontrolu. | After the second long build it suggests a faster check. | autocheck
timeout | I4 | Výpis po vypršení času | Output after a time-out | Co příkaz stihl napsat, se neztratí. | Whatever the command managed to print is not lost. |
nespusteno | J18@0.15.160 | Nic bez vyzkoušení | Nothing untested | Nový program, který model nikdy nespustil, se vrátí ke spuštění. | A new program the model never ran goes back to be run. | testrun
neuklidi | J19@0.15.160 | Výsledek zůstane | The result stays | Agent po sobě nesmaže soubor, který sis vyžádal. | The agent does not clean up the file you asked for. | mazani
prejmenovane | J20@0.15.162 | Nic navíc | Nothing extra | Přejmenovaný sloupec nebo popisek, o který sis neřekl, agent vrátí. | A renamed column or label you did not ask for goes back. | zadanikontrola

# nastroje | Nástroje agenta | Agent tools | Čím agent opravdu pracuje. | What the agent really works with. | projekt
nastrojezaklad | I1 | Čtení, zápis, příkazy | Read, write, commands | Základ z OpenCode s lepšími popisy a hláškami. | The OpenCode basics with better descriptions and messages. | paramfix
readmany | I3 | Víc souborů najednou | Many files at once | Soubory, jejich části i hledání v jednom volání. | Files, their parts and searches in one call. |
grep | I2 | Rychlé hledání | Fast search | Má časový strop a neprochází celý disk. | It has a time limit and does not crawl the whole disk. | ripgrep
+ ripgrep | https://github.com/BurntSushi/ripgrep | ripgrep | ripgrep | Hledání v obsahu souborů. | Search in file contents. |
pozadi | I9 | Servery na pozadí | Background servers | Dev server běží dál a agent pokračuje po 15 s místo 120 s. | The dev server keeps running and the agent goes on after 15 s instead of 120 s. | port
port | I10 | Bezpečný náhled | Safe preview | Server nejde na cizí port ani do sítě a skončí s appkou. | The server takes no foreign port, stays off the network and ends with the app. |
prohlizec | I18 | Společný prohlížeč | A shared browser | Agent kliká, píše a čte stránku, ty ho můžeš převzít. | The agent clicks, types and reads the page, you can take over. | devtools
websearch | J24@0.15.170 | Hledání na webu | Web search | Každý model zdarma si najde dnešní verze, ceny a změny, bez klíče. | Every free model looks up today's versions, prices and changes, no key needed.
dokumenty | J25@0.15.170 | PDF, Word a Excel | PDF, Word and Excel | Zadání přetáhneš do zprávy a přečte ho každý model. | Drop a document into the message and any model can read it.
devtools | I19 | Ladění stránky | Page debugging | Konzole, síť, hledání ve skriptech a zastavení na řádku. | Console, network, search in scripts and breakpoints. |
nahled | I21 | Telefon a tablet | Phone and tablet | Prvek na stránce vybereš a pošleš do zprávy. | Pick an element on the page and send it to the message. | prohlizec
deskapp | I20 | Desktopové appky | Desktop apps | Klikne i v Electronu a Tauri, které agent právě sestavil. | It clicks even in Electron and Tauri apps the agent has just built. | look
look | I12 | Snímek okna | Window picture | Agent se podívá, jak jeho práce vypadá. | The agent looks at what its work looks like. | videni
platno | I22 | Plátno na návrhy | Design canvas | Agent kreslí obrazovky do vrstev, které můžeš sám upravit. | The agent draws screens into layers you can edit yourself. | figcraft
+ figcraft | https://github.com/storytold/figcraft | FigCraft | FigCraft | Open source editor návrhů, který běží vedle chatu. | An open source design editor running next to the chat. |
sitestart | I14 | Základ webu | Website base | Barvy s dostatečným kontrastem, písma a hotové komponenty. | Colours with enough contrast, fonts and ready components. | fotky
fotky | I13 | Volné fotky | Free photos | Vybírá z Wikimedia Commons, do projektu uloží i autora. | Picks from Wikimedia Commons and saves the author into the project too. |
gamestart | I15 | Základ hry | Game base | Hotový engine pro hru z vlastních očí, shora nebo z boku. | A finished engine for a first-person, top-down or side view game. |
klon | I16 | Převzetí podoby webu | Recreating a website | Stáhne stránku i se styly jako předlohu pro práci. | Downloads a page with its styles as a reference for the work. | css
css | I17 | Rozbor CSS | CSS analysis | Řekne, které pravidlo prvek opravdu mění. | Tells which rule really changes an element. |
mcp | I23 | MCP servery | MCP servers | Model nedostane stovky popisů, hledá v nich podle potřeby. | The model does not get hundreds of descriptions, it searches them when needed. |
framer | I24 | Framer | Framer | Přihlášení a stavba podle šablony. | Sign-in and building from a template. | mcp
studio | B27 | Webové studio | Web studio | Zadání webu složíš z pár voleb a šablony. | Put the brief for a website together from a few choices and a template. | sitestart,framer
rea | I26 | Zpětná analýza | Reverse engineering | Rozbor cizího programu do architektury a datových toků. | Breaks a program down into architecture and data flows. |
agentbrowser | I25 | agent-browser | agent-browser | Prohlížeč z příkazové řádky pro testy. | A command-line browser for tests. |
kodkonce | I27@0.15.160 | Jak příkaz dopadl | How a command ended | Model vidí kód chyby a dobu běhu, tichý pád nevypadá jako úspěch. | The model sees the error code and the duration, a silent crash does not look like success. | ramce
znaky | I28@0.15.160 | Neviditelné znaky | Invisible characters | Řekne modelu o pevných mezerách a pomlčkách, které ve výpisu nepozná. | Tells the model about no-break spaces and dashes it cannot see in the output. | nastrojezaklad
ukazka | I29@0.15.161 | Výstup podle ukázky | Output matches the example | Názvy a typy ve výstupu programu porovná s ukázkou v zadání. | Compares names and types in a program's output with the example in the request. | ramce
syntaxe | I30@0.15.161 | Syntaxe hned | Syntax at once | Chybu v JavaScriptu, TypeScriptu, JSON a Pythonu ukáže rovnou u úpravy. | Shows an error in JavaScript, TypeScript, JSON and Python right at the edit. | ramce
zmenacasu | J21@0.15.163 | Hodina po změně času | Clock change | Pozná výpočet, po kterém by se trénink v 18:00 posunul na 19:00. | Spots a calculation that would move an 18:00 class to 19:00. | ramce
domluvyprojektu | J21@0.15.163 | Domluvy projektu | Project rules | Řekne hned, když agent použije něco, co pravidla projektu zakazují. | Says at once when the agent uses something the project rules forbid. | ramce
stejnyvystup | J22@0.15.164 | Stejný výstup | Same output | Po zrychlení nebo přepsání agent porovná výstup se starou verzí programu. | After a speed-up or a rewrite the agent compares the output with the old version. | ramce
obejiti | J23@0.15.164 | Oprava všude | Fixed everywhere | Najde cestu, která opravenou kontrolu obchází, i v jiném souboru. | Finds a path that goes around the fixed check, also in another file. | ramce
kodovani | I31@0.15.165 | Staré kódování | Old encodings | Soubory z Excelu a starých programů čte správně a při úpravě nezničí háčky. | Reads files from Excel and old programs correctly and keeps their accents when editing. | nastrojezaklad
- devnastroje | – | Chyby z konzole ručně | Console errors by hand | Agent si konzoli a síť přečte sám. | The agent reads the console and the network by itself. | devtools,webcheck
- navrhy | – | Nástroj na návrhy | A design tool | Na rychlý návrh stačí místo samostatné appky, třeba Figmy. | Enough for a quick design instead of a separate app such as Figma. | platno
- stavitel | – | Generátor webů | A website generator | Web vznikne u tebe ve složce jako obyčejné soubory. | The website is made in your folder as plain files. | studio,sitestart,webcheck
- fotobanka | – | Hledání ve fotobankách | Searching photo banks | Fotka přijde rovnou do projektu i s licencí. | The photo lands in the project with its licence. | fotky

# postupy | Postupy a příkazy | Workflows and commands | Zkušenost převedená do kroků. | Experience turned into steps. | dovednosti
automat | K12 | Postup podle zprávy | Workflow by message | Z textu pozná opravu, web nebo hru a zvolí správný plán. | Recognises a bug fix, a website or a game and picks the right plan. | druhprace
pweb | K1 | Web design | Web design | Jeden směr, skutečné fotky a až potom kód. | One direction, real photos and only then code. | sitestart,webcheck
pnavrh | K2 | Návrh na plátně | Design on the canvas | Varianty obrazovek před programováním. | Variants of screens before coding. | platno
papp | K3 | Webová aplikace | Web application | Formuláře, data, přihlášení. | Forms, data, sign-in. |
pbackend | K4 | Backend a API | Backend and API | Server, databáze a testy rozhraní. | Server, database and interface tests. |
poprava | K5 | Oprava chyby | Bug fix | Nejdřív chybu zopakovat, pak najít příčinu a opravit ji. | Reproduce it first, then find the cause and fix it. | ramce,testrun
phra | K6 | Hra a 3D | Game and 3D | Od ovládání po výhru a prohru. | From controls to winning and losing. | gamestart
pskola | K7 | Školní projekt | School project | Jednoduchý kód s vysvětlením, aby se dal obhájit. | Simple code with explanations, so you can defend it. |
puklid | K8 | Úklid a zrychlení | Clean-up and speed | Menší kroky, chování zůstane stejné. | Small steps, the behaviour stays the same. | testrun
panalyza | K9 | Zpětná analýza | Reverse analysis | Jak cizí projekt funguje, s diagramy. | How someone else’s project works, with diagrams. | rea
vlastni | K11 | Vlastní postup | Your own workflow | Popíšeš ho větou a plán napíše model. | Describe it in a sentence and a model writes the plan. |
ralph | K17 | /ralph | /ralph | Opakuje úkol, dokud neplatí podmínka konce. | Repeats the task until the finish condition holds. | smycky
unlazy | K18 | /unlazy a další | /unlazy and more | Hotové postupy za lomítkem. | Ready workflows behind a slash. |
vkolech | K19@0.15.167 | Práce v kolech | Work in rounds | Po „vylepšuj dál“ si agent dá další kolo sám, dokud je co dělat. | After “keep improving” the agent starts the next round by itself while there is work. | ralph
strucne | K16 | Stručné odpovědi | Terse replies | Méně textu, víc práce ze stejného limitu. | Less text, more work from the same limit. | limity

# zavod | Výběr modelů | Choosing models | Kdo udělá další krok a co když nemůže. | Who takes the next step, and what if it cannot. | sluzby,predplatne,mistni,rada
tiermax | H1 | Max | Max | Nejschopnější modely, které jsou právě volné. | The most capable models free right now. | race
tiercode | H2 | Code | Code | Modely, které v měření dokončily nejvíc programátorských úkolů. | Models that finished the most coding tasks in our tests. | race
tiercontext | H3 | Context | Context | Modely pro dlouhé projekty. | Models for long projects. | race
tierfast | H4 | Fast | Fast | Rychlé odpovědi na drobnosti. | Quick answers to small things. | race
tierreserve | H5 | Reserve | Reserve | Záloha, když ostatním dojde limit. | A backup when the others run out. | race
race | H7 | Závod modelů | Model race | Krok dostane víc modelů a platí první dobrá odpověď. | Several models get the step and the first good answer counts. | vernost,nahradnik
vernost | H8 | Věrnost vítězi | Sticking with the winner | Kdo krok vyhrál, vede i další, takže neztrácí rozjetou práci. | Whoever won a step leads the next one and keeps its train of thought. |
nahradnik | H8 | Náhradník | A substitute | Když model umlkne uprostřed věty, pokračuje jiný. | When a model goes silent mid-sentence, another one continues. | pamet
pamet | H9 | Paměť výpadků | Memory of failures | Model s chybou nebo limitem se nezkouší pořád dokola. | A model with an error or a limit is not tried over and over. | limity
zdravi | H11 | Kontrola zdraví | Health checks | Mrtvé, pomalé a nespolehlivé modely jdou na konec. | Dead, slow and unreliable models go to the end. | pamet
druhprace | H13 | Podle druhu práce | By kind of work | Na web jde napřed jiný model než na opravu chyby. | A website starts with a different model than a bug fix. | mereni1
reklama | H15 | Reklama místo odpovědi | Ads as answers | Pozná ji a odpoví další model. | It is recognised and the next model answers. | nahradnik
omnistart | H10 | Napojení na OmniRoute | OmniRoute connection | Klíče, pořadí i nové modely se do něj zapíšou samy. | Keys, order and new models are written into it automatically. | omniroute
+ omniroute | https://github.com/diegosouzapw/OmniRoute | OmniRoute | OmniRoute | Směruje volání na desítky služeb. | Routes calls to dozens of services. |
proud | H12 | Proud odpovědí | Response streams | Rozbité odpovědi poskytovatelů převede do správného tvaru. | Broken provider responses are put into the right shape. | omniroute
zaloha | H16 | Záložní proxy | Backup proxy | Když OmniRoute spadne, práce pokračuje bez něj. | If OmniRoute goes down, the work continues without it. | race
zen | H17 | Modely bez účtu | Without an account | OpenCode Zen funguje hned po instalaci. | OpenCode Zen works right after the installation. | opencode
gemini | H19 | Historie pro Gemini | History for Gemini | Předělá ji tak, aby Gemini neodmítalo starší kroky. | Rewrites it so that Gemini does not reject older steps. | proud
videni | H23 | Obrázky pro všechny | Images for every model | Obrázek popíše model, který vidí. | A model that can see describes the picture. | race
- router | – | Vlastní router klíčů | Your own key router | Nemusíš psát skript, který po limitu přepne na jinou službu. | No need for a script that switches services after a limit. | race,pamet,limity

# sluzby | AI služby | AI services | Každá se připojí vlastním klíčem, většina má něco zdarma. | Each connects with your own key, most offer something for free. |

# predplatne | Tvoje předplatné | Your subscription | Původní programy na limity plánu, nikdy na placené API. | The original programs on your plan’s limits, never the paid API. | projekt
claudecode | C4 | Claude v chatu | Claude in the chat | Kroky, oprávnění, Stop i vrácení zpět jako u ostatních modelů. | Steps, permissions, Stop and undo, just like other models. | claudeprog
codex | C4 | ChatGPT v chatu | ChatGPT in the chat | Pracuje přes Codex a ukazuje zbytek plánu. | Works through Codex and shows what is left of the plan. | codexprog
antigravity | C4 | Gemini v chatu | Gemini in the chat | Pracuje přes Antigravity, i s plánem zdarma. | Works through Antigravity, even on the free plan. | agyprog
+ claudeprog | https://code.claude.com | Claude Code | Claude Code | Původní program od Anthropicu. | The original program by Anthropic. |
+ codexprog | https://github.com/openai/codex | Codex | Codex | Původní program od OpenAI. | The original program by OpenAI. |
+ agyprog | https://antigravity.google | Antigravity | Antigravity | Původní program od Googlu. | The original program by Google. |
prihlaseni | C5 | Instalace a přihlášení | Install and sign-in | Oficiální instalátor a přihlášení na stránce služby. Heslo ani token nevidíme. | The official installer and sign-in on the service’s page. We never see a password or token. | claudeprog,codexprog,agyprog
artifacts | C6 | Claude artifacts | Claude artifacts | Skutečné stránky na claude.ai, i 3D modely k tisku. | Real pages on claude.ai, even 3D models for printing. | claudecode
karty | B34 | Kroky jako karty | Steps as cards | Příkaz s výstupem, úprava s rozdílem. | A command with its output, an edit with its diff. | claudecode,codex,antigravity
copilot | F2 | GitHub Copilot | GitHub Copilot | Přihlášení přes OpenCode. | Sign-in through OpenCode. | opencode
supergrok | F3 | SuperGrok | SuperGrok | Přihlášení přes OpenCode. | Sign-in through OpenCode. | opencode
poe | F4 | Poe | Poe | Přihlášení přes OpenCode. | Sign-in through OpenCode. | opencode
gitlab | F5 | GitLab Duo | GitLab Duo | Přihlášení přes OpenCode. | Sign-in through OpenCode. | opencode
acp | B43 | Agenti přes ACP | Agents over ACP | Vlastní místní agent se přidá do nabídky modelů. | Your own local agent joins the model menu. | vyberu

# mistni | Local AI | Local AI | Model ve tvém počítači. Z chatu nic neodchází ven. | A model on your computer. Nothing leaves the chat. |
hw | H24 | Model podle počítače | Model for your PC | Zjistí grafiku a paměť a doporučí, co se vejde. | Checks the graphics card and memory and recommends what fits. |
stahovani | H24 | Stažení, které naváže | Downloads that resume | Přerušené stahování pokračuje a otisk se ověří. | An interrupted download continues and the checksum is verified. | hw
motor | H24 | Spustí se sám | Starts by itself | Po pěti minutách klidu uvolní paměť. | Frees the memory after five quiet minutes. | llamacpp,stahovani
brana | H24 | Průběh čtení zadání | Reading progress | Vidíš, jak daleko je model se čtením. | You see how far the model has read. | motor
soukromi | H25 | Nic neodchází ven | Nothing leaves the PC | Nástroje, které se ptají modelů na internetu, v místním chatu nejsou. | Tools that ask models on the internet are not in a local chat. |
malymodel | H25 | Kratší pokyny | Shorter instructions | První dotaz má 3 318 tokenů místo 9 583. | The first request has 3,318 tokens instead of 9,583. | kratky
+ llamacpp | https://github.com/ggml-org/llama.cpp | llama.cpp | llama.cpp | Motor pro grafiku i procesor. | The engine for graphics cards and processors. |
strata | H26 | Strata | Strata | Velký Qwen4 35B na běžné grafice. | The large Qwen4 35B on an ordinary graphics card. | motor
ollama | H24 | Ollama a LM Studio | Ollama and LM Studio | Běžící server se najde sám i s modely. | A running server is found automatically with its models. |
sit | H24 | Jiný počítač v síti | Another PC at home | Model na domácím PC s grafikou, chat na notebooku. | The model on a home PC with a graphics card, the chat on a laptop. |
ajax | H28@0.15.169 | Ajax hledá pro ostatní | Ajax researches for others | Model v chatu se zeptá, Ajax na počítači najde odpověď se zdroji. | The model in the chat asks, Ajax on the PC finds the answer with sources. | motor
- lokapp | – | Appka na modely | An app for models | Model stáhne i spustí sama, LM Studio k tomu nepotřebuješ. | It downloads and runs the model itself, LM Studio is not needed. | motor,hw

# rada | Druhý názor | A second opinion | Když jeden model nestačí. | When one model is not enough. |
brainstorm | G6 | Brainstorm | Brainstorm | Silný model navrhne postup, slabší ho provede. | A strong model suggests the approach, a weaker one carries it out. | tiermax
webai | G5 | AI chaty na webu | AI chats on the web | ChatGPT, DeepSeek a Kimi přes tvé přihlášení v prohlížeči. Ve výchozím stavu vypnuté. | ChatGPT, DeepSeek and Kimi through your browser sign-in. Off by default. | prohlizec
webfronta | G4 | Jeden dotaz po druhém | One question at a time | Hlídá limit a ztrátu přihlášení. CAPTCHA neobchází. | Watches the limit and a lost sign-in. Does not bypass CAPTCHA. | webai

# nastaveni | Nastavení a nápověda | Settings and help | Aby to šlo i bez návodu na YouTube. | So that you do not need a YouTube tutorial. | okno,sluzby
pruvodce | C9 | Krok za krokem | Step by step | Šest kroků, které jde kdykoli přerušit. | Six steps you can leave at any time. | klice
klice | C2 | Průvodce klíči | Key guide | Odkaz na správnou stránku a co tam zmáčknout. | A link to the right page and what to press there. | zkouska
zkouska | D1 | Zkouška klíče | Key test | Hned řekne, jestli funguje, a pozná klíč jiné služby. | Says at once whether it works and recognises a key of another service. | sifra
hledaninast | C1 | Hledání v nastavení | Search in settings | Slovo stačí, řádek se otevře a označí. | One word is enough, the row opens and is marked. |
napoveda | C7 | Nápověda s obrázky | Help with pictures | F1, 41 stránek a 152 snímků skutečné appky. | F1, 41 pages and 152 pictures of the real app. | helpchat
helpchat | C8 | Help chat | Help chat | Odpoví na otázku a ukáže, kam kliknout. | Answers the question and shows where to click. |
limity | C10 | Kniha limitů | The book of limits | Ví, kolik komu dnes zbývá, a novou práci pošle jinam. | Knows how much is left today and sends new work elsewhere. |
vyuziti | C11 | Přehled využití | Usage overview | Dnešní odpovědi, zbytek plánu a kdy se limit obnoví. | Today’s answers, what is left of the plan and when a limit resets. | limity
tiery | C12 | Kdo jede a kdo čeká | Who runs, who waits | Minulý, aktuální a další model každé skupiny. | The previous, current and next model of each group. | limity,race
knihovna | C15 | Knihovna modelů | Model library | Pořadí ve skupinách si můžeš přeskládat. | You can rearrange the order in the groups. | tiermax
vlastniposk | C14 | Vlastní poskytovatel | Your own provider | Stačí adresa a klíč. | An address and a key are enough. |
povolitvse | C16 | Povolit vše | Allow everything | Pro toho, kdo nechce nic potvrzovat. | For those who do not want to confirm anything. |
- tabulka | – | Tabulka s limity | A spreadsheet of limits | Kolik kde zbývá, počítá appka. | The app counts what is left and where. | limity,vyuziti

# zalohy | Zálohy a klíče | Backups and keys | Tvoje data zůstávají u tebe. | Your data stays yours. |
sifra | D2 | Šifrované klíče | Encrypted keys | Zamčené tvým účtem Windows. | Locked with your Windows account. |
trezor | D3 | Klíče na víc počítačů | Keys on more PCs | Přenese je jeden kód, server vidí jen zašifrovaný balík. | One code transfers them, the server sees only an encrypted package. | sifra
sync | D4 | Synchronizace chatů | Chat sync | Přes tvůj soukromý GitHub. | Through your private GitHub. |
zalohaprojektu | D5 | Záloha projektů | Project backup | Každý projekt má vlastní soukromý repozitář, .env se nenahraje. | Each project has its own private repository, .env is never uploaded. | git
- rucnizaloha | – | Kopírování mezi PC | Copying between PCs | Chaty i projekty jsou na druhém počítači samy. | Chats and projects appear on the other computer by themselves. | sync,zalohaprojektu

# mereni | Měření a provoz | Measuring and running | Aby se nehádalo, co funguje. | So that nobody has to guess what works. | zavod
monitor | L1 | Monitor modelů | Model monitor | Stav, rychlost a chyby každého modelu živě. | The state, speed and errors of every model, live. | zdravi
zaznam | L2 | Úplný záznam | Full log | Každé volání jde dohledat, klíče jsou zamaskované. | Every call can be traced, keys are masked. |
logovse | L5@0.15.166 | Logovat vše | Log everything | Každý klik, volání i síťový provoz. Přehled řekne, co selhalo a co zdržovalo. | Every click, call and network request. The overview says what failed and what was slow. | zaznam
report | L3 | Zpráva o výkonu | Performance report | Řekne, jestli zdržuje síť, model, nebo appka. | Tells whether the network, the model or the app is slow. | zaznam
mereni1 | H14 | Ověřené modely | Verified models | Pořadí podle skutečných úloh, starý výsledek po 45 dnech neplatí. | Ranked by real tasks, an old result expires after 45 days. |
zebricek | L4 | Veřejný žebříček | Public leaderboard | Anonymně sdílí, které modely fungují. Jde vypnout. | Anonymously shares which models work. It can be turned off. | mereni1
vscode | M1 | Rozšíření pro VS Code | VS Code extension | Modely a chat z czek-ai i v editoru. | Models and chat from czek-ai in the editor. | race
benchmark | M2 | Vlastní testy agenta | Our own agent tests | Skutečné úlohy s ověřením, před změnou i po ní. | Real tasks with verification, before a change and after it. | mereni1

# dovednosti | Dovednosti | Skills | Návody, které si agent otevře, až když je potřebuje. | Know-how the agent opens only when it needs it. |
`;
