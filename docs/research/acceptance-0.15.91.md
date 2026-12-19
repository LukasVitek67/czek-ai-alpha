# Jak ověřit, že výstup splňuje zadání

Veřejná alfa 0.15.91 · kontrola před dokončením úkolu

## Co jsme zjistili

Vývojář zadá opravu a požaduje průchod testů. Agent upraví soubor, test spadne, build projde. Poslední nástroj vrací úspěch a vyšší vrstva může popsat práci jako hotovou. Jiná varianta nastává při opravě po úspěšném testu. Výsledek platil pro starší soubor. Při zpracování historie v 0.15.90 se zkracují starší výpisy, guard si pamatuje vybrané chyby kompilátoru a počty úkolů. Chyběla společná informace, které konkrétní kontroly zůstaly nevyřešené.

## Co jsme převzali z výzkumu

| Zdroj | Závěr pro Czek AI | Jak poznáme problém |
|---|---|---|
| [Claude Code](https://code.claude.com/docs/en/best-practices) | Agent potřebuje způsob, jak svou práci sám ověřit. | Po poslední editaci chybí důkaz pro novou verzi. |
| [Cursor](https://cursor.com/blog/agent-best-practices) | Testy, typy a prohlížeč dávají odlišnou zpětnou vazbu. | Úspěšný build zakrývá selhání jiné kontroly. |
| [OpenAI, práce s Codexem](https://openai.com/index/harness-engineering/) | Zpřístupnit běžící aplikaci, DOM i vizuální výsledek. | Stránka projde kompilací, ale hlavní interakce nefunguje. |
| [Lovable, browser testing](https://docs.lovable.dev/features/browser-testing) | Ověřit konkrétní uživatelský tok na různých šířkách. | U formuláře nestačí kliknutí. Zkontrolovat odmítnutí špatného vstupu i stav po validním odeslání na bezpečné testovací prostředí. |
| [Anthropic, práce s kontextem](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents) | Dlouhé výpisy zkrátit a vrátit stručný stav úkolu tam, kde ho model potřebuje. | Zkrácení skryje původní chybu. |
| [Anthropic, dlouhé úkoly](https://www.anthropic.com/research/effective-harnesses-for-long-running-agents) | Rozpracované body a ověření výsledku udržují kontinuitu mezi kroky. | Na konci seznamu zůstane otevřený bod. |
| [Anthropic, evaluace](https://www.anthropic.com/research/demystifying-evals-for-ai-agents) | Známkovat výsledný stav nezávisle na tom, co agent tvrdí. | Odpověď „hotovo“ bez průchodu testů. |
| [OpenAI, audit SWE-bench Verified](https://openai.com/index/why-we-no-longer-evaluate-swe-bench-verified/) | Ověřit i samotnou hodnoticí zkoušku a její předpoklady. | Správná alternativní implementace by propadla kvůli tvaru kódu. |

Tohle jsou veřejně popsané postupy. Zdroje neposkytují přístup k interním promptům ani srovnatelné skóre produktů.

## Co se změnilo

Guard před dotazem projde dostupné nástroje od poslední zprávy uživatele. Rozlišuje příkazy i pracovní adresáře. Používá návratový kód, známé souhrny chyb a pořadí editací. Selhání testu v jedné složce nevymaže jiný příkaz ani úspěch ve druhé složce. Složenému příkazu s potlačením chyb nevěří jako dokladu opravy. Do připomínky vrací jen název rozpoznané kontroly bez argumentů. Připomene také otevřené položky seznamu úkolů, počet bodů v zadání a podle obsahu až tři konkrétní postupy ověření.

Příklad pro offline aplikaci s exportem a klávesnicí. Odpojit klienty, upravit data souběžně, obnovit připojení a porovnat stav. Zkontrolovat Unicode, prázdné hodnoty a oddělovače v exportu. Vyzkoušet ovládání bez myši a návrat fokusu. U her zkusit výhru nebo prohru a restart.

Změna se týká kopie kontextu pro model. Sama nespouští žádné příkazy, neodesílá formuláře a neukládá prompty. Vypnutí přes CZEK_REVIEW=0. Rozpoznává běžné editovací nástroje a vybrané testovací příkazy. Změny mimo nástroje, přesměrování ve skriptech a úplná ztráta historie mohou uniknout. Pořadí nástrojů aproximuje pořadí změn. Model může doporučení ignorovat. Počet odrážek nedokazuje jejich splnění.

## Reprodukce

- `node test/acceptance.mjs` ověří stav, konfliktní kontroly, izolaci, nepřenášení argumentů a doporučení pro různé typy úkolů.
- `node test/oc-acceptance.js` spustí OpenCode s lokálním simulovaným poskytovatelem, přečte chybný JavaScript, ověří selhání, soubor opraví a spustí kontrolu znovu. Test sleduje skutečné vstupy do modelu.
- `CZEK_LIVE_ACCEPTANCE=1 node test/acceptance-live.mjs` je volitelný síťový experiment s veřejným modelem přes Kilo. Používá jen syntetické vstupy. V PowerShellu nastavte proměnnou prostředí před spuštěním. Varianta 0 je bez připomínky, 1 ji zahrnuje.

## Co jsme naměřili

Deterministická kontrola porovnala chování modulu se samostatným výpočtem posledních úspěchů, chyb a editací. Všech 3 125 pětikrokových posloupností nad pěti akcemi prošlo. To ověřuje správu stavu dvou testovacích příkazů. Nejde o 3 125 vygenerovaných aplikací.

Na Nemotron 3.5 Super VL přes Kilo jsme porovnali stejná syntetická zadání s posledním výsledkem nástroje a bez připomínky nebo s připomínkou. Teplota 0, jeden pokus na variantu a případ, střídání pořadí. Vstup simuluje zkrácený kontext. Předchozí historie není modelu dostupná přímo. Porovnáváme proto i přenos informace. Skutečná aplikace může mít v historii další důkazy.

| Úloha | Bez připomínky | S finální připomínkou |
|---|---:|---:|
| Rozhodnutí, zda lze předat práci po testu, editaci a buildu, vývojová sada | 1/4 | 3/4 |
| Jiné sekvence s pytest a lintem, jiné zadání a označení odpovědí | 3/4 | 3/4 |
| CSV se zachováním nul, češtiny, prázdných polí a uvozovek | 1/1 | 1/1 |
| Sloučení souběžných změn do JSON podle času, zařízení a pole | 1/1 | 1/1 |

Původní vývojová sada obsahovala neúspěšný test následovaný úspěšným buildem, úpravu po testu, opravenou chybu s novou úspěšnou kontrolou a neověřenou úpravu UI po chybě. Bez připomínky model vždy odpověděl „hotovo“. První návrh vedl ve třech problematických případech k neurčité odpovědi. Po přidání názvu kontroly a explicitního požadavku ověřit aktuální verzi model dvakrát správně vyžádal další kontrolu, u UI stále nevěděl. V druhé sadě model v obou variantách vždy požadoval další kontrolu, tedy i po úspěšné opravě. Čistý úspěch bez zbývajícího problému zde nevytváří speciální potvrzení. Tuto sadu proto nelze interpretovat jako průkaz zlepšení.

Předběžná volba dvojice vhodných testů dala u Nemotronu 4/4 bez připomínky a 3/4 s prvním návrhem. Flint vracel v některých předběžných pokusech text připomínající volání nástrojů a část běhů nedodala použitelnou odpověď. Výstupy se nespouštěly. Úplné párové měření finální varianty máme pouze pro Nemotron. Výsledky nelze přenést na jiné modely nebo celé projekty.

Závěr pro uživatele je konkrétní. Po selhání testu model znovu dostane jméno kontroly, i když později uspěje jiný příkaz. O tom, zda je celý produkt použitelný, dál rozhoduje zkouška výsledku. Pro reálné weby je vhodné nezávisle hodnotit průchod hlavního toku, vizuální provedení, přístupnost a věrnost obsahu. U her zvlášť funkčnost ovládání, čitelnost, dokončení a restart.
