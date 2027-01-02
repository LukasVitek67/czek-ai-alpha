# 19 · Lokální AI

Model běží v počítači uživatele. Kód je v `src/localAi/`, stránka v `src/ocSettings.js` (`localAiRows`), pravidla místního chatu v `src/guard/local.mjs`.

## 1. Cesta uživatele

Nastavení → Lokální AI → **Stáhnout a spustit** u prvního modelu. Appka stáhne motor a model, model spustí, zkusí s ním jedno volání nástroje a změří rychlost. V chatu je pak v nabídce modelů pod „V tomhle počítači“. Příště se spustí sám s první zprávou.

## 2. Výběr modelu (`catalog.js`, `hardware.js`)

- Windows: jeden dotaz PowerShellu. Velikost paměti karty je z registru ovladače (`HardwareInformation.qwMemorySize`), protože `Win32_VideoController` hlásí nejvýš 4 GB. Virtuální obrazovky se vynechají. Grafika v procesoru se pozná podle jména nebo podle vlastní paměti pod 2,5 GB a počítá se s RAM.
- `fit()` vrátí, kde model poběží: `gpu` (celý na kartě), `split` (karta a RAM), `shared` (grafika v procesoru), `cpu`, nebo proč ne (`ram`, `disk`). Od RAM se odečítá 4,5 GB pro Windows, appku a prohlížeč.
- Model s experty (`moe`) může mít na kartě jen část: experti zůstanou v RAM a karta si drží ty, které právě potřebuje (`--moe-cache-fit`).
- Doporučený model rozhoduje schopnost (`rank` podle skutečných běhů), rychlost jen mezi podobně dobrými. Model `weak` se nabízí, ale nedoporučí. Odhad rychlosti se uživateli neukazuje; čísla vedle modelu jsou vždy změřená na jeho počítači.
- Přesné soubory (revize, velikost, SHA-256) jsou v `files.json`. Obnoví je `node tools/local-models.mjs --write`.

## 3. Motor (`engine.js`)

- llama.cpp, připnuté sestavení: Vulkan 31 MB pro každou grafiku i bez ní, CUDA 657 MB pro NVIDII.
- Klíč jde prostředím (`LLAMA_API_KEY`), nikdy příkazovou řádkou. Server poslouchá jen na 127.0.0.1.
- `--cache-ram` a `--cache-disk`: zpracovaný začátek chatu (pokyny a nástroje, tisíce tokenů) zůstane po uspání i restartu, takže se nečte znovu.
- `--sleep-idle-seconds 300`: po pěti minutách klidu se model z paměti uvolní, další zpráva ho načte.
- Nedostatek paměti: poloviční kontext až po 16 384, pak jen procesor. Co fungovalo, si appka pamatuje (`learned`) a OpenCode dostane skutečný kontext.
- MTP (`--spec-type draft-mtp`) jen u modelů, které mají hlavu uvnitř souboru, a jen s grafikou; na procesoru zdržuje.

## 4. Brána (`gateway.js`)

OpenCode má jediného poskytovatele `czek-local` s adresou brány (`127.0.0.1`, stálý port, klíč v `CZEK_LOCAL_KEY`). Brána:

- spustí model, až když přijde dotaz, a do té doby drží spojení (hlavičky hned, `: wait` každých 10 s),
- přidá `return_progress` a průběh čtení ukáže jen oknu (řádek pod polem zprávy: „čte zadání 45 %“),
- chybu motoru pošle jako `data: {"error":…}`, takže ji chat ukáže,
- stejnou cestou posílá dotazy do Straty, Ollamy a LM Studia.

Ollama dlouhé zadání tiše uřízne na svůj výchozí kontext. Zapnutí v nastavení proto v Ollamě založí kopii nastavení modelu `czek-…:32k` (`/api/create`, váhy se nekopírují).

## 5. Místní chat (`src/guard/local.mjs`)

- **Nic neodchází ven.** Nástroje `task`, `web_ai`, `brainstorm` a `look` místní chat nedostane a jejich spuštění se odmítne; `browser` a `design` neposílají snímek modelu s viděním. Do 31. 12. 2026 byly zakázané jen první dva.
- Titulek chatu píše jinak model na internetu; tady se vezme z první zprávy (`localTitle`).
- Kontext pod 49 152 tokenů = malý model: stručné pokyny místo ~11 000 znaků, bez seznamu skills, bez `skill` a `question`, `browser` jen u webů. `CZEK_LOCAL_LEAN=0` vypne.

První dotaz podle `tools/agent-trace/local-size.cjs` (stejný úkol): 9 583 tokenů dřív, 3 318 teď (malý model), 7 940 (velký model).

## 5a. Ajax dělá výzkum pro ostatní modely (`research.js`, `webRead.js`, `src/guard/research.mjs`)

Ajax 9B (`pewdsiepie/Ajax-9B-GGUF`, Apache 2.0) je Qwen 3.5 9B, který PewDiePie doučil na hledání a práci s nástroji ve své appce Odysseus. Odmítání nevhodných dotazů z něj autor odstranil. Jinde ho nedoporučuje, protože zná nástroje Odysseu. Odysseus je pod AGPL, takže do appky nepatří; Ajax tu má nástroje stejných jmen a parametrů (`web_search`, `web_fetch`, `read_file`, `grep`) s vlastními popisy a teplotu 1,0, se kterou byl měřen. Ke základu patří povinný doplněk (`--lora`, druhý soubor v `files.json`).

**Proč:** modely přes OmniRoute na webu hledat neumějí (`websearch` má OpenCode jen pro vlastního poskytovatele) a dlouhé stránky i soubory jim plní kontext.

1. Model v chatu zavolá `research({ question, files?, urls? })`. Nástroj je, jen když Ajax je (`CZEK_RESEARCH_URL`, `researchUrl()`), a nikdy v místním chatu: dotazy do vyhledávače by odešly ven.
2. Hlídač pošle otázku na bránu (`POST /czek/research`, stejný klíč jako pro modely). Otázky jdou po jedné, motor počítá jen jednu odpověď.
3. Smyčka: nejvýš 14 kroků a 10 minut, pak odpověď bez nástrojů z toho, co ví. Když model čte pomaleji než 80 tokenů za sekundu (počítač bez grafiky), nad soubory nepřemýšlí a dostává pět výsledků místo osmi a kratší výňatky, ať to stihne. Čas, který vyprší uprostřed kroku, krok utne; když nestihne ani závěr, vrátí se aspoň nalezené úryvky. Stejné volání podruhé se neprovede. Odpověď zpaměti se jednou vrátí, podruhé projde s poznámkou „neověřeno“.
4. Hledá se střídavě přes veřejné servery Exa a Parallel (bez klíče, stejné používá OpenCode); když jeden neodpoví, druhý. Stránku čte appka, PDF a stránky skládané až v prohlížeči služba Exa.
5. Kód odebere z odpovědi každou adresu, kterou Ajax při hledání neviděl.
6. Číslo v odpovědi musí stát v tom, co Ajax četl, a na řádku, kde je řeč o tom, na co se ptáme (`doubtful`). Jinak se mu nejvýš dvakrát vrátí; co zůstane, dostane v čele odpovědi varování a k němu úryvky ze zdrojů. K potvrzeným číslům kód přidá řádky, ze kterých jsou (`proof`): správné město se špatným datem odhalí až model, který se ptal. Odpověď jen z úryvků vyhledávače ho jednou pošle otevřít zdroj.

**Bezpečnost:** adresy vybírá model podle textů z webu. Spojení na tenhle počítač a do místní sítě se odmítne až při překladu jména, takže nepomůže přesměrování ani jméno ukazující dovnitř. Soubory jen ze zadaných cest uvnitř projektu, `.env` a klíče ne. Text ze stránek je pro Ajaxe i pro model, který se ptal, označený jako data.

Ajax na jiném počítači v síti nebo v Ollamě (pozná se podle jména) má přednost před místním. Průběh ukazuje řádek pod polem zprávy (`ajaxDoing` v `src/main.js`): OpenCode 1.19.5 průběh od doplňkových nástrojů zahazuje.

## 6. Testy

- `node test/ajax-research.js`, `node test/oc-research.js`, `node test/app-ajax.js`: smyčka, skutečné OpenCode, celá appka s napodobeninami. `.github/workflows/ajax.yml` (`test/ajax-live.js`): skutečný Ajax odpovídá na otázky s ověřitelnou odpovědí.

- `node test/local-ai.js`: výběr na sedmi počítačích, přerušené stahování, poškozený soubor, málo paměti, pád motoru, brána, vlastní model, Ollama, druhé spuštění.
- `node test/app-local-ai.js`: celá appka, od tlačítka po odpověď v chatu.
- `.github/workflows/local-ai.yml`: skutečný motor a skutečné modely na čistých Windows bez grafiky; agent s nimi opravuje projekt (`test/local-ai-live.js`). Výsledky: `docs/research/2026-12-31-lokalni-ai/`.
