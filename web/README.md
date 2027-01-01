# Web czek-ai (GitHub Pages)

Produktová stránka na <https://lukasvitek67.github.io/czek-ai-alpha/>, česky a anglicky (`/en/`). Bez knihoven; jediný cizí dotaz je na GitHub kvůli nejnovější verzi.

```bash
node web/serve.mjs                       # náhled na http://127.0.0.1:4880, po obnovení se sestaví znovu
node web/build.mjs                       # sestaví web/dist
node web/publish.mjs                     # sestaví a nahraje na větev gh-pages
```

- **Texty a stavba:** `build.mjs` (funkce `t(česky, anglicky)`), vzhled `style.css`, graf propojení `app.js`. Počty funkcí, testů, pojistek a dovedností se berou z repozitáře při sestavení.
- **Commity:** `node web/stats.mjs <složka se zrcadly> <místní klon>` → `data.json` (postup v hlavičce skriptu). Všechny větve czek-ai, czek-ai-alpha, czek-ai-model-coaching a czek-ai-loop-czek-win, každý commit jednou. Ukládá se jen den a kdo ho psal; nepodepsané z hlavních větví dělí `build.mjs` napůl mezi ChatGPT a Antigravity (určil autor).
- **Mapa** (`/mapa/`, `/en/map/`): obsah `web/mapa-data.mjs` (jeden řádek = jeden uzel s kódem z `docs/FUNKCE.md`), služby a dovednosti se doplní samy, rozložení a ovládání `web/mapa.js`. Neznámý kód nebo vazba sestavení zastaví. Nová funkce appky = nový řádek.
- **Podrobné srovnání** (`/srovnani/`, `/en/comparison/`): `web/srovnani.mjs`. Políčka tabulky harnessů mají doklad v `docs/research/2026-12-31-harness-open/README.md`, stejná data plní i tabulku na úvodní stránce. Modely: `node web/modely.mjs <složka s běhy>` → `modely.json`, postup `docs/research/2027-01-01-modely`. Bez změřených modelů se ta část neukáže. Časy v potížích: `OPENCODE_BIN=… node test/bench-situace.js --out web/situace.json` (obě strany, ~20 min), smyčky `smycky.json`, trénink `pravidla.json`. Stránka je záměrně jedna dlouhá a u každého grafu říká proč.
- **Návod** (`/navod/`, `/en/guide/`): `web/navod.mjs` bere texty, obrázky a značky z nápovědy v appce (`src/help`). Nic se nepíše dvakrát, kromě úvodní stránky „Co je czek-ai“, ta je jen na webu. Tmavý motiv (třída `tmava`).
- **Nevydané funkce** mají v mapě kód s verzí (`J18@0.15.160`) a objeví se až s vydáním.
- **Snímky:** `node tools/help-shots.js --scenes web/scenes.js --size 1120x700 --raw <složka> --theme dark`, pak `python web/shots.py <složka>`. Fotka kavárny v ukázce je volná (CC0).
- **Verze ke stažení:** `release.json` je záloha, stránka si nejnovější vydání načte sama.
- **Značky:** ikony služeb jsou z OpenCode (MIT) a Simple Icons (CC0), OmniRoute a FigCraft z jejich repozitářů. **Logo T3 Code sem nepatří:** jejich pravidla dovolují jen pravdivou zmínku textem a jasné „není součástí“.
- **Tvrzení:** každé číslo a každý řádek srovnání musí jít doložit (měření `docs/research`, dokumentace projektů). Co jsme nenašli, tak se i jmenuje.
