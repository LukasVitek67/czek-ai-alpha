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

Zdroj `web/modely.json`. Čísla jsou splněné testy, čas a kroky; `*` = vypršelo 8 minut. Čtyři modely NVIDIA mají dvě kola, Codestral jedno (jeho čas zkresluje čekání na limit). Dvě dvojice na úlohu jsou málo na to, aby rozdíl u jednoho modelu něco dokázal.

| Model | Úloha | OpenCode | czek-ai |
|---|---|---|---|
| Qwen4 35B | program | 6/6, 95 s, 5 | 6/6, 85 s, 4 |
| Qwen4 35B | bugfix | 8/8, 84 s, 7 | 8/8, 55 s, 6 |
| Qwen4 35B | feature | 15/15, 276 s, 7 | 15/15, 216 s, 6 |
| Qwen4 35B | repo | 29/29, 246 s, 16 | 29/29, 278 s, 17 |
| Qwen4 35B | program | 6/6, 132 s, 7 | 6/6, 165 s, 4 |
| Qwen4 35B | bugfix | 8/8, 85 s, 8 | 8/8, 77 s, 5 |
| Qwen4 35B | feature | 15/15, 229 s, 5 | 15/15, 200 s, 5 |
| Qwen4 35B | repo | 29/29, 427 s, 26 | 29/29, 285 s, 9 |
| Nemotron 3.5 Lightning | program | 6/6, 448 s, 47 | 5/6, 236 s, 24 |
| Nemotron 3.5 Lightning | bugfix | 8/8, 249 s, 24 | 8/8, 67 s, 11 |
| Nemotron 3.5 Lightning | feature | 14/15, 481 s, 18* | 15/15, 321 s, 26 |
| Nemotron 3.5 Lightning | repo | 24/29, 481 s, 34* | 26/29, 448 s, 70 |
| Nemotron 3.5 Lightning | program | 6/6, 134 s, 16 | 5/6, 119 s, 24 |
| Nemotron 3.5 Lightning | bugfix | 8/8, 124 s, 11 | 8/8, 85 s, 11 |
| Nemotron 3.5 Lightning | feature | 11/15, 482 s, 27* | 15/15, 415 s, 30 |
| Nemotron 3.5 Lightning | repo | 25/29, 326 s, 34 | 27/29, 256 s, 10 |
| Nemotron 3.5 Super VL | program | 6/6, 86 s, 8 | 6/6, 63 s, 5 |
| Nemotron 3.5 Super VL | bugfix | 8/8, 165 s, 7 | 8/8, 152 s, 7 |
| Nemotron 3.5 Super VL | feature | 15/15, 123 s, 6 | 15/15, 124 s, 7 |
| Nemotron 3.5 Super VL | repo | 28/29, 302 s, 26 | 29/29, 123 s, 14 |
| Nemotron 3.5 Super VL | program | 6/6, 82 s, 5 | 6/6, 65 s, 5 |
| Nemotron 3.5 Super VL | bugfix | 8/8, 64 s, 8 | 8/8, 44 s, 6 |
| Nemotron 3.5 Super VL | feature | 15/15, 158 s, 8 | 15/15, 111 s, 7 |
| Nemotron 3.5 Super VL | repo | 29/29, 134 s, 20 | 29/29, 149 s, 16 |
| Nemotron 3 Ultra | program | 6/6, 99 s, 14 | 6/6, 73 s, 10 |
| Nemotron 3 Ultra | bugfix | 8/8, 108 s, 14 | 8/8, 53 s, 11 |
| Nemotron 3 Ultra | feature | 15/15, 159 s, 20 | 15/15, 109 s, 14 |
| Nemotron 3 Ultra | repo | 29/29, 338 s, 42 | 29/29, 113 s, 20 |
| Nemotron 3 Ultra | program | 6/6, 84 s, 13 | 3/6, 32 s, 6 |
| Nemotron 3 Ultra | bugfix | 8/8, 84 s, 12 | 8/8, 36 s, 9 |
| Nemotron 3 Ultra | feature | 15/15, 171 s, 21 | 15/15, 73 s, 14 |
| Nemotron 3 Ultra | repo | 29/29, 173 s, 21 | 29/29, 91 s, 20 |
| Codestral | program | 1/6, 181 s, 2 | 2/6, 298 s, 7 |
| Codestral | bugfix | 3/8, 231 s, 5 | 7/8, 341 s, 6 |
| Codestral | feature | 2/15, 481 s, 9* | 9/15, 481 s, 6* |
| Codestral | repo | 18/29, 480 s, 13* | 20/29, 87 s, 2 |

Nepočítá se: Qwen4 `feature`, první pokus (služba 287 s mlčela u obou) a dva běhy přerušené v 6:22 kvůli opravě brány (přetížená služba vracela 529).

**Prohra v druhém kole:** Nemotron 3 Ultra, `program`, 3 ze 6 proti 6 ze 6. Program po prvním spuštění vypsal špatný výsledek a model s ním skončil; závěrečná kontrola se nespustila, protože šlo o jediný zápis. Co přesně vypsal, zápis neuchoval. Od té doby se kontrola pošle vždy, když zadání odkazuje na dokument (`specNamed` v `src/guard/review.mjs`). Čísla v tabulce jsou z verze bez této opravy a opakované pokusy po ní se do nich nepočítají.

**Slabší model, `program`:** Nemotron 3.5 Lightning měl v obou kolech 5/6 proti 6/6. Pět dalších běhů s verzí 0.15.160 a celým přepisem: 6, 6, 5, 6 a 6 ze 6. Ztracený test byl v přepisu vidět: dokument chce ve výstupu klíč `kategorie`, program vypsal `kategori` a kontrola si toho nevšimla ani na třetí pohled (v závěrečné zprávě model napsal správný název, který program nevypisoval). Skryté testy, které neprošly, teď `test/bench-real/repo.mjs` zapisuje (`spadlo`).

**Cena opravy:** 6 dvojic starého a nového czek-ai (`program`, Qwen4 35B a Nemotron 3.5 Super VL po třech), všech 12 běhů 6/6. Kontrola trvala 9 až 15 s, jeden krok navíc a nic nezměnila. Dřív přišla ve 2 ze 6 běhů, teď v 6 ze 6.
