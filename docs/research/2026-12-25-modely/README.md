# Které volné modely úkol opravdu dokončí (25. 12. 2026)

Každý model sám, stejné zadání, stejný agent: `BENCH_FIXTURE=repo|feature|bugfix node test/bench-real/repo.mjs . <model> <výstup>`, limit 6 minut. `repo` = úkol v hotovém projektu s 29 testy (9 z nich agent nevidí, bez práce prochází 20), `feature` = tři moduly podle README (15 testů), `bugfix` = šest chyb v pěti souborech (8 testů). Výsledky jsou v `results/`, do pořadí modelů je načte `node tools/model-evidence.js ingest docs/research/2026-12-25-modely/results`.

| Model | repo | feature | bugfix |
|---|---|---|---|
| particle-1 (Kilo) | 29/29, 101 s, 7 kroků | | |
| qwen4-35b-a3b (NVIDIA) | 29/29 třikrát, 184–246 s, 18–28 kroků | 15/15, 107 s | 8/8, 42 s |
| Nemotron 3.5 Super VL (NVIDIA) | 29/29 dvakrát, 218–220 s, 15–21 kroků | 15/15, 278 s | 8/8, 95 s |
| Gemini 3.5 Flash-Lite | 29/29 dvakrát, 265–329 s, 27–29 kroků | 15/15, 105 s | 8/8, 24 s |
| Gemini 3.1 Flash-Lite | 29/29 za 315 s a 28/29 (vypršel čas) | 15/15, 121 s | 8/8, 83 s |
| Nemotron 3.5 Lightning (Kilo) | 26/29, 297 s, 41 kroků, ohlásil hotovo | | |
| inkling-2-mini (NVIDIA) | jednou 29/29, třikrát vypršel čas | | |
| flint-v1.1 (Kilo) | 20/29, vypršel čas po 8 krocích | | |
| codestral-2508 (Mistral) | 20/29, skončil po jednom příkazu | | |

- **Nemotron 3 Ultra** od rána u NVIDIE a OpenRouteru vrací 404 a u Kila neodpověděl (po 39 s prázdná odpověď). Ve skutečných chatech do 24. 12. vyhrával nejvíc kroků.
- **particle-1** je nejlepší, ale Kilo ho pustí jen občas: 18 z 26 dotazů odmítlo do půl sekundy.
- **Gemini Flash-Lite** narazí na 250 000 tokenů za minutu; s 25–40 tisíci na krok to je 6–10 kroků za minutu. Každý ušetřený krok je znát.
- **Jedna úprava na krok:** Flash-Lite a Lightning posílaly každou úpravu zvlášť, až 9 zbytečných kroků na úlohu. Proto `edit_many` (`src/editMany.js`).
- **Opakované čtení:** popis nástroje `edit` tvrdil, že bez předchozího `read` úprava selže. V OpenCode 1.19 to neplatí. Flash-Lite kvůli tomu četl pět souborů podruhé.

## Celá appka v režimu Max

Stejné tři úlohy, model si vybírá appka (závod přes OmniRoute, všechny klíče, sítě a limity toho dne). Stará verze = 0.15.137.

| Úloha | stará verze | nová verze |
|---|---|---|
| repo (29 testů) | 27/29 za 208 s, 28/29 za 184 s, 22/29 a vypršel čas (422 s) | 29/29 za 75, 81 a 119 s, 28/29 za 120 s |
| feature (15 testů) | 15/15 za 129 a 170 s | 15/15 za 57, 65, 91 a 99 s |
| bugfix (8 testů) | 8/8 za 81 s, 256 s | 8/8 za 22, 31 a 31 s |

Kroky na úlohu: repo 31–55 → 21–30, feature 23 → 11–22, bugfix 7 → 7–11. Poslední běh v každém řádku (u feature dva) je z konečného kódu kolem poledne, kdy Gemini odpovídal dvakrát pomaleji než dopoledne. Několik běhů na úlohu je málo na přesná procenta a volné modely se během dne mění; rozdíl je ale ve všech úlohách stejným směrem.

Co běhy zdržovalo (záznam závodu a volání OmniRoute, krok po kroku):

- **Závod zahazoval rozdělanou práci.** Gemini pošle volání nástroje až celé, takže psaní několika souborů vypadá 10–30 s jen jako přemýšlení. Krok pak dostal slabší model, i když měl Gemini napsaných 17 000 tokenů. Teď závod na ověřený model, který se ozývá, počká (`WORK_GAP_MS` v `src/race.js`).
- **Skryté čekání v OmniRoute.** Odmítnutý dotaz (limit za minutu) drželo spojení až 90 s a zkoušelo se to potichu znovu. Závod viděl mlčící model a čekal: jeden krok 62 s. Vypnuto (`waitForCooldown`), odmítnutí dojde hned.
- **Druhý Flash-Lite se nenabízel**, i když má u Googlu vlastní limit: vybíral se jeden model na poskytovatele.
- **Gemini neviděl část historie.** OmniRoute z ní vynechá volání bez podpisu: druhé a další v kroku, rozepsané úpravy z `edit_many` a všechno, co udělal jiný model. Na zachyceném dotazu poslal 3.1 Flash-Lite hotové úpravy znovu v 7 z 9 pokusů, po opravě v 0 ze 7. Který z předchozích příkazů dopadl nejlépe, nevěděl ani jednou ze 6, po opravě vždycky.
- **Smyčka v odpovědi.** Codestral psal 160 s dokola stejné ukázky kódu (84 000 znaků). Hlídač znal jen opakování do 80 znaků, teď pozná i dlouhý blok, tuhle smyčku po 6 000 znacích. Na 3 083 běžných souborech žádný planý poplach.
- **„Oprav chybu“ vedly neměřené modely.** Obor kód se řadil podle jednorázových testů algoritmů, ve kterých jsou Flash-Lite a qwen4 slabé, a první místa měly modely, které skoro neodpovídají.

## Bez klíče od Googlu

Vede Nemotron 3.5 Super VL přes Kilo. Oprava chyb 8/8 za 79 a 59 s. Nová funkce napřed jen 9/15: na pracující model se čekalo 80 s a krok pak dostal codestral, který měl odpověď dřív, moduly rozbil a napsal, že všechny testy prošly. Po opravě 15/15 za 95 s:

- na ověřený model, který píše, se proti neověřenému čeká až 150 s (`WORK_WEAK_MS`);
- model, který sám na úlohách pokaždé selhal, je v Max a Code až poslední (`PROVEN.failed` v `src/evidence.js`);
- s neprošlými testy hlídač agenta nenechá skončit a zadání „dokonči…“, „doplň…“ nebo „změň…“ konečně bere jako úkol (`src/guard/ask.mjs`).

Velká úloha změřená není: po třech bězích došel hodinový limit Kila (200 dotazů na IP adresu) a dál odpovídaly jen slabé modely. Bez vlastního klíče je to skutečné omezení, ne chyba měření.
