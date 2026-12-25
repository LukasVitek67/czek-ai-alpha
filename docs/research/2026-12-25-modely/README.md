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
