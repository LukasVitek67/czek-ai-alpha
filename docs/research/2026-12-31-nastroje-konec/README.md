# Volání nástrojů a konec práce: co stálo kroky a co s tím (31. 12. 2026, po 0.15.158)

Hledalo se ve 130 až 161 dřívějších měřených bězích, v 60 dnech skutečných chatů a v dnešním srovnání s OpenCode. Běhy: `vysledky/behy.json`.

## Co se našlo a opravilo

| Ztráta | Důkaz | Oprava |
|---|---|---|
| Model má hotovo a neumí skončit: `echo "Task complete"`, nástroj `finish`, znovu tytéž testy | Nemotron 3.5 Lightning 22 z 53 kroků; zbytečný konec v 11 ze 161 běhů | `src/guard/finish.mjs`: dvě poznámky, pak výzva k závěrečné zprávě bez nástrojů. `test/oc-finish.js`: 6 volání modelu místo stropu 40 |
| Seznam souborů nebo úprav poslaný jako text s cestou `C:\Users\…`: neplatný JSON, volání se zahodilo | 5 nepovedených čtení na začátku úkolu; „Missing key filePath“ skoro v každém běhu Nemotronu a 3 z 15 posledních chyb v chatech | `src/guard/loosejson.cjs` pro `read`, `read_many` a `edit_many` |
| `cd C:\Users\…` bez uvozovek v bashi | 17 z 233 příkazů rodiny Nemotron, propadne vždycky | `src/guard/winpath.mjs` |
| Celý krok jen na výpis souborů | 0,9 až 1,4 kroku z 8 až 20 | `src/guard/filelist.mjs`: seznam souborů na začátku chatu |
| Kontrola proti zadání, i když ho celé dokazují prošlé testy | po poslední úpravě 35 % kroků u opravy chyb (OpenCode 26 %) | `onlyTests` v `review.mjs`; u ostatních úkolů je v kontrole rovnou text dokumentu |
| Prošlé testy se „zapomněly“ po `npm test \| tail -5` | nalezeno při psaní testu | výsledek ruší jen úprava nebo neúspěch (`index.mjs`, `result.js`) |

## Měření: 0.15.158 proti nové verzi

Oba běhy dvojice současně, stejný model přes NVIDIA, limit 8 minut, `benchkonec.sh`. Měření 1 je bez seznamu souborů a bez opravy JSON, měření 2 se vším.

| Úloha, model | 0.15.158 | nová |
|---|---|---|
| **měření 2** oprava chyb, Nemotron 3.5 Super VL (3 dvojice) | 10, 8, 15 kroků; 77, 57, 81 s | 5, 7, 5 kroků; 44, 40, 42 s |
| **měření 2** oprava chyb, Nemotron 3.5 Lightning (4 dvojice) | 17, 12, 21, 11 kroků; 230, 103, 109, 144 s | 6, 24, 9, 12 kroků; 97, 260, 137, 109 s |
| **měření 2** úkol s dokumentem, Super VL (3 dvojice) | prošel 1 ze 3; 21, 13, 25 kroků | prošly 2 ze 3; 23, 17, 20 kroků |
| **měření 2** úkol s dokumentem, Lightning (1 dvojice) | 25/29 testů, 54 kroků | 27/29 testů, 76 kroků |
| **měření 1** všech 8 dvojic | 126 kroků, 972 s | 107 kroků, 911 s |

- Úlohu `feature` jsem z měření vyřadil po jedné dvojici: Nemotron Lightning ji nestihne ani v jedné verzi (15/15 bez ukončení a 13/15) a rozhoduje náhoda.
- U slabšího Nemotronu Lightning se zrychlení neprokázalo: 51 kroků proti 61, ale 603 s proti 586 s. Prošlo všech 8 běhů v obou verzích.
- V jednom z těch běhů (24 kroků) poslal model cestu i s uvozovkami (`"src/sort.js"`); nástroje si s tím teď poradí (`PATHS` v `src/guard/args.mjs`).
- U úkolu s dokumentem se počet kroků neprokázal, jen o jeden splněný běh víc. Na závěr je to málo.

## Změřeno a zamítnuto

| Nápad | Proč ne |
|---|---|
| Oprava `edit`, kde sedí jen část kolem změny | 56 skutečných nepovedených editů: zachránila by 1 (`inner.mjs`) |
| Další nápověda k nepovedenému editu | už existuje a většina chyb je zastaralý obsah, ne překlep |
