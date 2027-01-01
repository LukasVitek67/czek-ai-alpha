# Lokální AI: co šlo zlepšit a co je změřené (31. 12. 2026 a 1. 1. 2027)

## Co bylo špatně

| Zjištění | Doklad |
|---|---|
| Jediná cesta byla Strata s modelem za 27 GB. Počítač bez karty NVIDIA nebo silné AMD neměl nic. | `strata launch --plan` na Radeonu 760M: nepodporováno |
| Nápověda slibovala, že z místního chatu nic neodchází. `brainstorm`, `look` a snímky z `browser` a `design` přitom šly modelům na internetu. | `src/guard/index.mjs` zakazoval jen `task` a `web_ai`; teď `test/oc-local.js` = 0 dotazů ven |
| První dotaz pro místní model měl 9 583 tokenů. | `tools/agent-trace/local-size.cjs`; teď 3 318 (malý model) a 7 940 (velký) |
| Chat neměl jméno, protože titulek píše model na internetu. | tamtéž |

## Skutečné modely na čistých Windows

`.github/workflows/local-ai.yml`: 4 vlákna procesoru, 16 GB RAM, žádná grafika. Appka sama stáhne motor a model, spustí ho a agent opraví projekt se šesti chybami (`bugfix`, 8 testů, limit 40 minut).

| Model | Přemýšlení | Testy | Čas | Kroků | Píše | Čte |
|---|---|---|---|---|---|---|
| gpt-oss-20b (12,1 GB) | celé | **8/8** | 1195 s | 13 | 4,8 t/s | 14 t/s |
| gpt-oss-20b (12,1 GB) | krátké | **8/8** | 1026 s | 16 | 6 t/s | 22 t/s |
| MiniCPM5 15B (9,1 GB) | celé | **8/8** | 1142 s | 9 | 5,2 t/s | 25 t/s |
| MiniCPM5 15B (9,1 GB) | krátké | **8/8** | 1310 s | 7 | 4,7 t/s | 14 t/s |
| Ornith 1.5 9B (5,8 GB) | celé | **8/8** | 2026 s | 12 | 2,5 t/s | 23 t/s |
| Ornith 1.5 9B (5,8 GB) | krátké | **8/8** | 1543 s | 7 | 2,6 t/s | 27 t/s |
| Qwen3.5 4B (2,8 GB), s MTP | celé | 5/8 (vypršel čas) | 2400 s | 26 | 2,2 t/s | 16 t/s |
| Qwen3.5 4B (2,8 GB), s MTP | krátké | 6/8 (vypršel čas) | 2401 s | 15 | 1,8 t/s | 17 t/s |
| Qwen3.5 4B (2,8 GB), bez MTP | celé | 5/8 (vypršel čas) | 2400 s | 30 | – | – |
| Qwen3.5 4B (2,8 GB), bez MTP | krátké | 7/8 (vypršel čas) | 2401 s | 30 | 2,6 t/s | 24 t/s |
| Nemotron 3.5 Bolt E4B (5,1 GB) | celé | 7/8 | 1250 s | 10 | 5,3 t/s | 79 t/s |
| Nemotron 3.5 Bolt E4B (5,1 GB) | krátké | 5/8 | 1328 s | 13 | 5,1 t/s | 70 t/s |

- **Na opravu projektu stačí** MiniCPM5 15B, Ornith 1.5 9B a gpt-oss-20b, každý 2 z 2. MiniCPM5 je z nich nejrychlejší a vejde se do 16 GB, proto ho appka doporučí tam, kde není samostatná karta.
- **Nestačí** Nemotron Bolt E4B (v seznamu není) a Qwen3.5 4B (v seznamu zůstal s poznámkou „na otázky“).
- **MTP na procesoru zdržuje:** Qwen3.5 4B psal 2,2 tokenu/s, dvakrát větší Ornith bez MTP 2,6. Bez grafiky se teď nezapíná: s krátkým přemýšlením píše 2,6 místo 1,8 tokenu/s a za stejný čas stihl 30 kroků místo 15. Na opravu projektu to pořád nestačí.
- **Krátké přemýšlení** úspěšnost nezměnilo a čas zkrátilo jen někdy.
- Zkouška našla i chybu: otevření brány po prvním stažení ukončilo právě spuštěný motor (`src/localAi/index.js`, `listen`).

Rychlost je tady nejnižší možná: čtyři vlákna sdíleného procesoru bez grafiky.

## Qwen4 35B v našem harnessu

Stejný model přes NVIDIA (free), `test/bench-real/repo.mjs`, `nvidia.json`:

| Úloha | Běhy |
|---|---|
| oprava chyb | 8/8 za 65 s a 6 kroků, 8/8 za 63 s a 5 kroků |
| úkol s dokumentem | 29/29 za 176 s a 11 kroků, 29/29 za 388 s a 15 kroků |

Je to nejlepší výsledek ze všech modelů, které se vejdou do domácího počítače, proto je v seznamu první.

## Co je převzaté z [sudoingX/qwen4-35b-mtp](https://github.com/sudoingX/qwen4-35b-mtp) (Apache-2.0)

Z repozitáře jsou změřená nastavení, ne kód.

| Zjištění odtamtud | U nás |
|---|---|
| Hlava MTP je už v souboru od Unslothu a zapne ji `--spec-type draft-mtp`: 68 → 108 tokenů/s na RTX 3060, 122 → 178 na RTX 3090 | zapnuté u modelů, které ji mají |
| Slov dopředu: 2 s celým modelem na kartě, 4 s experty v RAM | `serverArgs` vybírá podle toho, kde model leží |
| `-bs` na CUDA přidá 5 až 6 %, na Vulkanu nic | jen s motorem CUDA |
| `--moe-cache-fit` je stejně rychlé jako ruční nastavení (107,6 proti 108,1) a dlouhé zadání čte rychleji (1 740 proti 694 tokenům/s) | zapnuté, když se experti nevejdou na kartu |
| 12GB karta chce 32 GB RAM | podmínka v `catalog.js` |

**Co převzít nešlo:** jeho upravená llama.cpp (170 tokenů/s na RTX 3060) nemá hotové sestavení, chce CUDA toolkit a 13 až 25 minut překladu a autor ji zkoušel jen na Linuxu. Na domácím Ubuntu s RTX 3060 se dá spustit podle jeho návodu (`rtx-3060/build.sh`, `download.sh`, `serve.sh 256k --host 0.0.0.0`) a do appky připojit přes Nastavení → Lokální AI → Jiný počítač v síti.

## Neověřeno

- Běh na skutečné grafice (Vulkan na Radeonu 760M, CUDA na NVIDII): na GitHubu žádná není.
- Skutečné LM Studio: jen napodobenina podle dokumentace. Skutečná Ollama 0.40.26 ověřená (`test/local-ollama-live.js`): zadání o 7 735 tokenech přečetla celé a heslo z jeho začátku našla.
