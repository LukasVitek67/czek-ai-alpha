# Co prozradily veřejné přepisy OpenCode a Oppi (1. 1. 2027)

[Harness Leaderboard](https://huggingface.co/spaces/harness-hub/harness-leaderboard) má na Hugging Face i celé přepisy běhů
(`runs/<běh>/<benchmark>/<úloha>/agent/trajectory.json`, cesty ve sloupci `trial_path` v `results/<harness>/<model>_<effort>/<benchmark>/trials.csv`).
Prošlo jich 522 z Terminal-Benche 2.1 a 216 z DeepSWE: OpenCode a Oppi, oba s GLM-5.3 Flash (high). Jeden přepis ukáže `show.py`, nespuštěný kód počítá `unrun.py`.

## Nálezy

| Nález | Kolik | Co s tím |
|---|---|---|
| Model nevidí kód konce příkazu, OpenCode mu pošle jen výpis | 12 % příkazů Oppi skončilo chybou. Ve skutečných chatech na vývojářském PC 270 z 3 552, z toho 51 bez jediného slova | `outcome.mjs` připíše `[exit code 2, took 4 min 50 s]` |
| Program se nikdy nespustil, jen zkontrolovala syntaxe | 11 z 261 běhů OpenCode, úspěch 55 % proti 77 %. Oppi 9 běhů a 89 %, takže to samo o prohře nerozhoduje | `unrun.mjs` ho před koncem jmenuje |
| Kód změněný po posledních testech | asi 7 ze 108 běhů DeepSWE. Hrubé počítání (i dokumentace a pomocné soubory) dalo 20 běhů a úspěch 40 % proti 68 % | kontrola chce testy znovu |
| Server spuštěný vlastním skriptem drží nástroj do limitu | 1 z 11 našich úloh, 120 s | `runsServer` v `launch.mjs` |
| Vypršel čas úlohy | 29 ze 72 proher OpenCode, 20 ze 60 u Oppi | nic: dlouhé přemýšlení a trénink modelů, v běžné práci limit není |

## Měření pravidel na skutečném modelu

Úloha `BENCH_FIXTURE=program`: jediný nový program nad českým účetním exportem (pevná mezera v částkách, pomlčka místo minusu, středník v uvozovkách,
řádek se součtem). Zadání o zvláštnostech dat mlčí. Zamrzlá kopie harnessu, pravidla vypnutá a zapnutá, střídavě, OpenCode Zen.

| Nemotron 3.5 Lightning | Testy | Kroků | Čas |
|---|---|---|---|
| bez pravidel | 1, 3, 5, 6 a 6 ze 6 (21/30) | 19 až 56, průměr 33 | 133 až 361 s, průměr 282 s |
| s pravidly | 5, 6, 6, 6 a 6 ze 6 (29/30) | 16 až 51, průměr 28 | 110 až 361 s, průměr 229 s |

Pět platných dvojic, šestá narazila na denní limit modelu a nepočítá se. Je to malý vzorek jednoho slabého modelu.

Co rozhodlo: v běhu s 1/6 model hotový program po ověření smazal jako dočasný soubor. V jednom běhu s pravidly to zkusil taky, harness to nepustil a skončilo to 6/6 za 16 kroků.
Ve 3 běžích z prvních 9 opsal složku projektu s překlepem; oprava (`respell`) v téhle kopii ještě nebyla.

Ostatní volné modely (DeepSeek V4.1 Flash, MiMo, Hy4 Flash, Iceman, Nemotron Super VL) mají 6/6 i bez pravidel a za 3 až 8 kroků, tam není co zlepšovat.
Větší úlohy se nezhoršily: DeepSeek repo 29/29 (11 → 9 kroků) a bugfix 8/8 (7 → 6), Hy4 repo 29/29 (19 → 21) a bugfix 8/8 (8 → 6), Super VL repo 28/29 → 29/29 (27 → 15).
Po jednom běhu, rozdíl v krocích proto nic nedokazuje.
