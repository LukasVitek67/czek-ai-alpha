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

TABULKA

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
- Skutečná Ollama a LM Studio: jen napodobeniny podle jejich dokumentace.
