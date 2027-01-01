# Stejné open modely v OpenCode a v czek-ai (1. 1. 2027)

Podklad pro stránku [Podrobné srovnání](https://lukasvitek67.github.io/czek-ai-alpha/srovnani/).

Pravidla určená předem:
- Čtyři úlohy z `test/bench-real/repo.mjs`: `program` (6 testů), `bugfix` (8), `feature` (15), `repo` (29).
- Čisté OpenCode 1.19.5 a czek-ai běží ve stejnou chvíli, stejný model, limit 8 minut, závod modelů vypnutý.
- Oba jako na čistém počítači: bez osobních skills a pravidel z `~/.claude`.
- Limit služby (429) řeší místní brána `brana.mjs` pro oba stejně. Dvojice, ve které služba odpověděla chybou nebo 90 s mlčela, se opakuje, ať dopadla jakkoli. Všechny ostatní se počítají.

```bash
CZEK_TEST_KEYS=<keys.json> node docs/research/2027-01-01-modely/brana.mjs 4978 &
VYSTUP=<složka> node docs/research/2027-01-01-modely/rada.mjs 1 nvidia:qwen/qwen4-35b-a3b mistral:codestral-2508
node web/modely.mjs <složka>      # → web/modely.json
```
