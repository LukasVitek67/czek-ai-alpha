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

## 6. Testy

- `node test/local-ai.js`: výběr na sedmi počítačích, přerušené stahování, poškozený soubor, málo paměti, pád motoru, brána, vlastní model, Ollama, druhé spuštění.
- `node test/app-local-ai.js`: celá appka, od tlačítka po odpověď v chatu.
- `.github/workflows/local-ai.yml`: skutečný motor a skutečné modely na čistých Windows bez grafiky; agent s nimi opravuje projekt (`test/local-ai-live.js`). Výsledky: `docs/research/2026-12-31-lokalni-ai/`.
