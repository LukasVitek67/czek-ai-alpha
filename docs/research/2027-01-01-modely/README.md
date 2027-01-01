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

## Výsledky

Zdroj `web/modely.json`. Čísla jsou splněné testy, čas a kroky; `*` = vypršelo 8 minut. Jedna dvojice na úlohu, takže rozdíl u jednoho modelu nic nedokazuje.

| Model | Úloha | OpenCode | czek-ai |
|---|---|---|---|
| Qwen4 35B | program | 6/6, 95 s, 5 | 6/6, 85 s, 4 |
| Qwen4 35B | bugfix | 8/8, 84 s, 7 | 8/8, 55 s, 6 |
| Qwen4 35B | feature | 15/15, 276 s, 7 | 15/15, 216 s, 6 |
| Qwen4 35B | repo | 29/29, 246 s, 16 | 29/29, 278 s, 17 |
| Nemotron 3.5 Lightning | program | 6/6, 448 s, 47 | 5/6, 236 s, 24 |
| Nemotron 3.5 Lightning | bugfix | 8/8, 249 s, 24 | 8/8, 67 s, 11 |
| Nemotron 3.5 Lightning | feature | 14/15, 481 s, 18* | 15/15, 321 s, 26 |
| Nemotron 3.5 Lightning | repo | 24/29, 481 s, 34* | 26/29, 448 s, 70 |
| Nemotron 3.5 Super VL | program | 6/6, 86 s, 8 | 6/6, 63 s, 5 |
| Nemotron 3.5 Super VL | bugfix | 8/8, 165 s, 7 | 8/8, 152 s, 7 |
| Nemotron 3.5 Super VL | feature | 15/15, 123 s, 6 | 15/15, 124 s, 7 |
| Nemotron 3.5 Super VL | repo | 28/29, 302 s, 26 | 29/29, 123 s, 14 |
| Nemotron 3 Ultra | program | 6/6, 99 s, 14 | 6/6, 73 s, 10 |
| Nemotron 3 Ultra | bugfix | 8/8, 108 s, 14 | 8/8, 53 s, 11 |
| Nemotron 3 Ultra | feature | 15/15, 159 s, 20 | 15/15, 109 s, 14 |
| Nemotron 3 Ultra | repo | 29/29, 338 s, 42 | 29/29, 113 s, 20 |

Nepočítá se: Qwen4 `feature`, první pokus (služba 287 s mlčela u obou) a dva běhy přerušené v 6:22 kvůli opravě brány (přetížená služba vracela 529).
