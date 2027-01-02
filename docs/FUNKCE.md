# Funkce czek-ai a jejich ověření

Vytváří `node tools/funkce.mjs` ze seznamu `tools/funkce/seznam.mjs` a výsledků `tools/funkce/vysledky.json`. Verze 0.15.169, 2027-01-02 17:51.

**271 funkcí:** ok 206, omezeně 8, zčásti 2, nelze 55. „Omezeně“ = funguje, ale služba dává jen část (limit, jiná cena), „zčásti“ = chybí část zkoušek, „nelze“ = bez účtu nebo klíče se nedá ověřit.

## A. Instalace, start a aktualizace

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| A1 | Instalátor setup.exe a přenosná verze | ok | 0.15.139 sestavena, obsah bez klíčů, okno i monitor ze sestavené exe, SHA-256 na GitHubu sedí | 2026-12-25 14:52 |
| A2 | Úvodní okno a stažení OpenCode při prvním startu | ok | 2/2 testů | 2027-01-02 15:41 |
| A3 | První spuštění: hned kam psát, vlastní složka Dokumenty\czek-ai | ok | 1/1 testů | 2027-01-02 16:58 |
| A4 | „Začít hned“: psát ještě během instalace a prvního startu OmniRoute | ok | 1/1 testů | 2027-01-01 07:49 |
| A5 | Instalace Gitu, Node.js a OmniRoute na pozadí | ok | 2/2 testů | 2027-01-02 16:08 |
| A6 | Nástroj ripgrep pro hledání v projektu | ok | 2/2 testů | 2027-01-02 15:45 |
| A7 | Najití a oprava OpenCode, čistý profil | ok | 5/5 testů | 2027-01-02 15:44 |
| A8 | Server OpenCode: spuštění, vlastnictví, ukončení | ok | 8/8 testů | 2027-01-02 15:44 |
| A9 | Rychlý start okna bez čekání na modely | ok | 4/4 testů | 2027-01-02 15:44 |
| A10 | Složka pro třídu (instalace bez internetu) | ok | 1/1 testů; na skutečném PC 0.15.132 → 133 → 134, SHA-256 ověřen, tichá instalace | 2027-01-02 15:43 |
| A11 | Přechod na novější exe z plochy | ok | 1/1 testů | 2027-01-02 15:42 |
| A12 | Sama nabídne a stáhne novou verzi z GitHubu | ok | 2/2 testů | 2027-01-02 15:42 |
| A13 | Dev verze, která se aktualizuje z repozitáře | ok | 2/2 testů | 2027-01-02 15:50 |
| A14 | Úklid starých rozbalených kopií, zámků a profilů prohlížeče | ok | 2/2 testů | 2027-01-02 15:43 |
| A15 | O aplikaci, ukončení, otevření složky s daty | ok | 2/2 testů | 2027-01-02 08:44 |
| A16 | Běh na pozadí po zavření okna, start po přihlášení do Windows | ok | 2/2 testů | 2027-01-02 15:44 |

## B. Okno a chat

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| B1 | Okno bez horní lišty Windows, tlačítka okna | ok | 3/3 testů | 2027-01-02 15:44 |
| B2 | Vzhled „tužka“, světlý a tmavý motiv, logo | ok | 3/3 testů | 2027-01-02 16:58 |
| B3 | Chaty vlevo: složky, hledání, řazení, stav práce | ok | 6/6 testů | 2027-01-02 16:58 |
| B4 | Názvy chatů | ok | 1/1 testů | 2027-01-02 15:44 |
| B5 | Jméno a fotka profilu | ok | 2/2 testů | 2027-01-02 16:58 |
| B6 | Výběr složky projektu (připnuté, nedávné, zapomenout) | ok | 3/3 testů | 2027-01-02 15:45 |
| B7 | Dotaz, jestli věříš cizí složce | ok | 2/2 testů | 2027-01-02 15:44 |
| B8 | Výsledek nad polem: otevřít web, appku, dokument; výsledek testů | ok | 2/2 testů | 2027-01-02 15:44 |
| B9 | Automatické zprávy agentovi jako jeden řádek | ok | 2/2 testů | 2027-01-02 16:08 |
| B10 | Co agent právě dělá (Pracuji, Upravuji soubory…) | ok | 3/3 testů | 2027-01-02 16:55 |
| B11 | Upozornění, že je hotovo nebo se agent ptá | ok | 2/2 testů | 2027-01-02 15:43 |
| B12 | Který model pracuje, kolik zbývá, poslední chyba | ok | 3/3 testů | 2027-01-02 15:44 |
| B13 | Výběr modelu: ikony služeb, tiery a podrobný výběr, effort, hledání, zapnutí předplatného | ok | 1/1 testů | 2027-01-01 07:55 |
| B14 | Plynulost okna: levné styly OpenCode i naše, jeden hlídač změn stránky | ok | 2/2 testů | 2027-01-01 08:12 |
| B15 | Modely Claude včetně starších, tlačítko na aktualizaci starého programu | ok | 2/2 testů | 2027-01-02 15:44 |
| B16 | Effort Auto podle úkolu, u Opus 5 a novějších vždy medium | ok | 3/3 testů | 2027-01-02 15:44 |
| B17 | Rychlé načtení modelů: malý seznam služeb místo celého katalogu | ok | 1/1 testů | 2027-01-01 07:33 |
| B18 | Vlastní výběr modelu a agenta u zprávy | ok | 4/4 testů | 2027-01-02 15:44 |
| B19 | Otázky a povolení od agenta | ok | 2/2 testů | 2027-01-02 15:44 |
| B20 | Terminál v okně | ok | 1/1 testů | 2027-01-02 16:08 |
| B21 | Prázdné okno se samo obnoví | ok | 8/8 testů | 2027-01-02 15:44 |
| B22 | Hlídání, že chat má modely | ok | 5/5 testů | 2027-01-02 17:01 |
| B23 | Úpravy webového rozhraní OpenCode a proudy událostí | ok | 4/4 testů | 2027-01-02 15:44 |
| B24 | Čeština a angličtina | ok | 2/2 testů | 2027-01-02 17:22 |
| B25 | Nabídka appky, zvětšení, celá obrazovka | ok | 1/1 testů | 2027-01-02 05:34 |
| B26 | Vrácení a obnovení změn | ok | 3/3 testů | 2027-01-02 16:55 |
| B27 | Webové studio: zadání webu a šablony | ok | 4/4 testů | 2027-01-02 15:44 |
| B28 | Starší okno se seznamem relací a vlastním agentem | ok | 6/6 testů | 2027-01-02 15:44 |
| B29 | Rychlé přepnutí chatu a příkazy (Ctrl+K, Ctrl+Tab, připnuté chaty, stav napříč složkami) | ok | 3/3 testů | 2027-01-02 16:58 |
| B30 | Postup práce: seznam úkolů nad polem zprávy (vlastní seznam Claude Code, Codexu a Antigravity, u ostatních modelů parametry plan a step) | ok | 5/5 testů | 2027-01-02 17:25 |
| B31 | Kontroly modelů a klíčů na pozadí jen při práci s modely zdarma | ok | 2/2 testů | 2027-01-02 16:09 |
| B32 | Nové modely předplatného načíst, až v okně nikdo není | ok | 2/2 testů | 2027-01-02 15:44 |
| B33 | Čeština okna OpenCode: opravené texty místo strojového překladu | ok | 2/2 testů | 2027-01-02 17:25 |
| B34 | Kroky programů s předplatným jako karty OpenCode: příkaz s výstupem, úprava s rozdílem | ok | 2/2 testů | 2027-01-02 17:25 |
| B35 | Fronta zpráv za běžící úkol (pořadí, pozastavení, okamžité odeslání) | ok | 2/2 testů | 2027-01-02 17:25 |
| B36 | Kontrola změn s připomínkami na řádek, hledání v chatu a větvení chatů (Ctrl+Alt+R, Ctrl+F) | ok | 2/2 testů | 2027-01-02 16:58 |
| B37 | Pracovní kopie Gitu (worktrees): souběžná práce na více větvích ve vedlejších složkách | ok | 2/2 testů | 2027-01-02 15:42 |
| B38 | Souběžné úlohy v chatech, porovnání, vedlejší chat, přenos kontextu a filtry (Ctrl+Shift+J) | ok | 3/3 testů | 2027-01-02 15:40 |
| B39 | Soubory projektu, hledání v obsahu, editor, statický náhled HTML a SVG, obnova změn a konflikty (Ctrl+Alt+E) | ok | 2/2 testů | 2027-01-02 15:40 |
| B40 | Git, historie, větve, příprava souborů, převzetí výsledků, odeslání a GitHub (Ctrl+Alt+G) | ok | 3/3 testů | 2027-01-02 15:51 |
| B41 | Uložené postupy a plánované úlohy (Ctrl+Alt+T) | ok | 2/2 testů | 2027-01-02 15:40 |
| B42 | Akce projektu, vnořené repozitáře a příkazy z t3.json a package.json (Ctrl+Alt+P) | ok | 2/2 testů | 2027-01-02 15:40 |
| B43 | Místní programy ACP v1 v nabídce modelů | ok | 2/2 testů | 2027-01-02 17:25 |
| B44 | Uložená zadání, citace, přenos do konceptu nebo souběžného běhu (Ctrl+Alt+S) | ok | 2/2 testů | 2027-01-02 16:58 |
| B45 | Dočasné čtení jednoho chatu a návrhy zpráv z připojeného zařízení | ok | 2/2 testů | 2027-01-02 15:44 |

## C. Nastavení a průvodce

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| C1 | Nastavení přes celé okno: všechny stránky, přepínače a tlačítka | ok | 3/3 testů | 2027-01-02 12:54 |
| C2 | Průvodce klíči | ok | 7/7 testů | 2027-01-02 15:44 |
| C3 | Vyzkoušet klíč a stav klíčů | ok | 1/1 testů | 2027-01-02 15:43 |
| C4 | Claude Code, Codex a Antigravity přímo v chatu na vlastní předplatné (kroky, oprávnění, Stop, vrátit zpět, zbytek plánu) | ok | 3/3 testů | 2027-01-02 17:25 |
| C5 | Stránka Předplatné: instalace oficiálním instalátorem, přihlášení i kódem, aktualizace, odhlášení (Claude, ChatGPT, Gemini) | ok | 1/1 testů | 2027-01-01 08:07 |
| C6 | Původní program v terminálu okna se stejnou konverzací a skutečné Claude artifacts na claude.ai (i 3D Builds) z přání v chatu | ok | 1/1 testů | 2027-01-01 08:07 |
| C7 | Nápověda s obrázky a číslovanými kroky (F1): přehled, hledání, skok na místo v appce; obrázky fotí tools/help-shots.js | ok | 2/2 testů | 2027-01-02 16:57 |
| C8 | Help chat: levný model odpoví podle podrobné verze nápovědy, ukáže fotku a odkaz; bez modelu poradí sám | ok | 2/2 testů | 2027-01-02 16:57 |
| C9 | Nastavení appky krok za krokem a připomínka v chatu, dokud není hotové | ok | 2/2 testů | 2027-01-02 15:44 |
| C10 | Kniha limitů: kolik komu dnes zbývá, dochází-li limit, nová práce jde jinam | ok | 1/1 testů | 2027-01-02 15:43 |
| C11 | Přehled využití (dnes, po limitu) | ok | 4/4 testů | 2027-01-02 15:44 |
| C12 | Využití → Tiery: minulý, aktuální a další model, celý seznam po rozkliknutí | ok | 2/2 testů | 2027-01-02 15:44 |
| C13 | Placený kredit u poskytovatelů | ok | 1/1 testů | 2027-01-02 15:44 |
| C14 | Vlastní poskytovatel (adresa a klíč) | ok | 2/2 testů | 2027-01-02 15:44 |
| C15 | Knihovna modelů a pořadí v tierech | ok | 4/4 testů | 2027-01-02 15:44 |
| C16 | Povolit vše bez ptaní | ok | 3/3 testů | 2027-01-02 15:44 |

## D. Klíče, synchronizace a zálohy

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| D1 | Zkouška klíče hned po vložení, výsledek lidsky | ok | 3/3 testů | 2027-01-02 15:44 |
| D2 | Klíče šifrované účtem Windows, soubor s klíči | ok | 1/1 testů | 2027-01-02 15:43 |
| D3 | Stejné klíče na víc počítačích přes kód | ok | 2/2 testů | 2027-01-02 15:43 |
| D4 | Synchronizace chatů přes soukromý GitHub | ok | 2/2 testů | 2027-01-02 15:40 |
| D5 | Záloha projektů do soukromých repozitářů | ok | 1/1 testů | 2027-01-02 15:41 |

## E. Poskytovatelé API (každý zvlášť)

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| E1 | OpenCode Zen (opencode) | omezeně | 9 modelů, teď je vyčerpaný limit (429): {"type":"error","error":{"type":"FreeUsageLimitError","message":"Free usage limit reached. Free models work in OpenCode (https://opencode.ai); subscri | 2026-12-30 20:28 |
| E2 | OpenRouter (openrouter) | ok | 14 modelů; nvidia/nemotron-3-ultra-550b-a55b:free zavolal nástroj za 0.7 s; předtím z-ai/glm-5.3:free 429, google/gemma-4-31b-it:free 429, google/gemma-4-26b-a4b-it:free 429 | 2026-12-30 20:28 |
| E3 | Pollinations (pollinations) | ok | 1 modelů; openai-fast zavolal nástroj za 0.2 s | 2026-12-30 20:28 |
| E4 | Groq (groq) | ok | 4 modelů; openai/gpt-oss-120b zavolal nástroj za 0.2 s | 2026-12-30 20:28 |
| E5 | Google Gemini (gemini) | ok | 26 modelů; gemini-3.1-flash-lite zavolal nástroj za 0.3 s | 2026-12-30 20:28 |
| E6 | Cerebras (cerebras) | nelze | bez klíče neověřeno, služba odpovídá (403) | 2026-12-30 20:28 |
| E7 | Mistral (mistral) | ok | 7 modelů; voxtral-small-2507 zavolal nástroj za 0.5 s; předtím mistral-medium-latest 429 | 2026-12-30 20:28 |
| E8 | NVIDIA NIM (nvidia) | ok | 15 modelů; nvidia/nemotron-3-ultra-550b-a55b zavolal nástroj za 0.7 s; předtím moonshotai/kimi-k3.1-pro TimeoutError, z-ai/glm-5.3-flash TimeoutError | 2026-12-30 20:28 |
| E9 | Hugging Face (huggingface) | omezeně | 107 modelů, účet zdarma nemá kredit (402) | 2026-12-30 20:28 |
| E10 | SambaNova (sambanova) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 4 modelů | 2026-12-30 20:28 |
| E11 | ModelScope API-Inference (modelscope) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 5 modelů | 2026-12-30 20:28 |
| E12 | dl.new (dlnew) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-30 20:28 |
| E13 | AIHubMix (aihubmix) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 8 modelů | 2026-12-30 20:28 |
| E14 | FreeInference (Harvard) (freeinference) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 3 modelů | 2026-12-30 20:28 |
| E15 | Dahl Inference (dahl) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 3 modelů | 2026-12-30 20:28 |
| E16 | Zro (MoonMath) (zro) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-30 20:28 |
| E17 | InferX (inferx) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-30 20:28 |
| E18 | Inferbase (inferbase) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 4 modelů | 2026-12-30 20:28 |
| E19 | Vaaya (vaaya) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 3 modelů | 2026-12-30 20:28 |
| E20 | LLM.kiwi (llmkiwi) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 4 modelů | 2026-12-30 20:28 |
| E21 | cheapllm.shop (cheapllm) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 1 modelů | 2026-12-30 20:28 |
| E22 | LongCat (Meituan) (longcat) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-30 20:28 |
| E23 | AnyAPI (anyapi) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-30 20:28 |
| E24 | PowerTokens (powertokens) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-30 20:28 |
| E25 | NavyAI (navy) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 0 modelů zdarma | 2026-12-30 20:28 |
| E26 | SEA-LION (AI Singapore) (sealion) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-30 20:28 |
| E27 | AMD Radeon Cloud (radeon) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-30 20:28 |
| E28 | TokenReply (tokenreply) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-30 20:28 |
| E29 | Alibaba Cloud Model Studio (DashScope Intl) (dashscope) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-30 20:28 |
| E30 | SiliconFlow (siliconflow) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-30 20:28 |
| E31 | OVHcloud AI Endpoints (ovh) | omezeně | 18 modelů, teď je vyčerpaný limit (429): { "message":"API rate limit exceeded", "request_id":"0c9e666f1a4f92265356f9447f771168" } | 2026-12-30 20:28 |
| E32 | LLM7.io (llm7) | omezeně | 4 modelů, teď je vyčerpaný limit (429): {"error":{"message":"Your free token allowance has been reached. Please retry in 60 seconds. To continue with pay-as-you-go, add funds to your account | 2026-12-30 20:28 |
| E33 | Kilo Gateway (kilo) | ok | 14 modelů; nvidia/nemotron-3.5-super-vl:free zavolal nástroj za 3.2 s | 2026-12-30 20:28 |
| E34 | Z.ai (GLM) (zai) | ok | 3 modelů; glm-4.6v-flash zavolal nástroj za 19.1 s | 2026-12-30 20:28 |
| E35 | Cloudflare Workers AI (cloudflare) | nelze | bez klíče neověřeno, služba odpovídá (404) | 2026-12-30 20:28 |
| E36 | Cohere (cohere) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-30 20:28 |
| E37 | UnoRouter (unorouter) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 61 modelů | 2026-12-30 20:28 |
| E38 | Requesty (requesty) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 4 modelů | 2026-12-30 20:28 |
| E39 | OrcaRouter (orcarouter) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 3 modelů | 2026-12-30 20:28 |
| E40 | RouteWay (routeway) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 6 modelů | 2026-12-30 20:28 |
| E41 | BazaarLink (bazaarlink) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 6 modelů | 2026-12-30 20:28 |
| E42 | Api.Airforce (airforce) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 0 modelů zdarma | 2026-12-30 20:28 |
| E43 | xKiro (xkiro) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 40 modelů | 2026-12-30 20:28 |
| E44 | Munito AI (munito) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 3 modelů | 2026-12-30 20:28 |
| E45 | TokenHarbor (tokenharbor) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-30 20:28 |
| E46 | NaraRouter (nara) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 8 modelů | 2026-12-30 20:28 |
| E47 | Agnes AI (agnes) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-30 20:28 |
| E48 | Arcee AI (arcee) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-30 20:28 |
| E49 | Vercel AI Gateway (vercel) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 4 modelů | 2026-12-30 20:28 |
| E50 | Together AI (together) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-30 20:28 |
| E51 | Fireworks AI (fireworks) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-30 20:28 |
| E52 | DeepInfra (deepinfra) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 64 modelů | 2026-12-30 20:28 |
| E53 | Novita AI (novita) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 29 modelů | 2026-12-30 20:28 |
| E54 | Hyperbolic (hyperbolic) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-30 20:28 |
| E55 | AI/ML API (aimlapi) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 126 modelů | 2026-12-30 20:28 |
| E56 | DeepSeek (vlastní účet) (deepseek) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-30 20:28 |
| E57 | AI Horde (komunitní) (horde) | ok | 1/1 testů; 37 modelů od dobrovolníků (dotaz čeká ve frontě, měří test horde) | 2027-01-02 15:44 |
| E58 | Ollama (lokálně) (ollama) | nelze | na tomto počítači neběží | 2026-12-30 20:28 |
| E59 | LM Studio (lokálně) (lmstudio) | nelze | na tomto počítači neběží | 2026-12-30 20:28 |
| E60 | FreeLLMAPI (freellmapi) | nelze | 2/2 testů; na tomto počítači neběží | 2027-01-02 15:44 |
| E61 | OmniRoute (lokálně) (omniroute) | nelze | 1/1 testů; na tomto počítači neběží | 2027-01-02 15:40 |

## F. Předplatné a účty v chatu

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| F1 | ChatGPT (openai) | nelze | 1/1 testů; přihlášení ověřené na skutečném OpenCode až po stránku služby; bez předplatného nejde poslat zprávu | 2027-01-01 07:12 |
| F2 | GitHub Copilot (github-copilot) | nelze | 1/1 testů; přihlášení ověřené na skutečném OpenCode až po stránku služby; bez předplatného nejde poslat zprávu | 2027-01-01 07:12 |
| F3 | SuperGrok (xai) | nelze | 1/1 testů; přihlášení ověřené na skutečném OpenCode až po stránku služby; bez předplatného nejde poslat zprávu | 2027-01-01 07:12 |
| F4 | Poe (poe) | nelze | 1/1 testů; přihlášení ověřené na skutečném OpenCode až po stránku služby; bez předplatného nejde poslat zprávu | 2027-01-01 07:12 |
| F5 | GitLab Duo (gitlab) | nelze | 1/1 testů; přihlášení ověřené na skutečném OpenCode až po stránku služby; bez předplatného nejde poslat zprávu | 2027-01-01 07:12 |
| F6 | Puter (czek-puter) | nelze | 1/1 testů; bez účtu Puter; připojení ověřené proti falešné službě | 2027-01-02 15:44 |
| F7 | Free-LLM Router (czek-free-llm-router) | nelze | 1/1 testů; na tomto počítači neběží; připojení ověřené proti falešné službě | 2027-01-02 15:44 |

## G. Web AI (chat na webu místo API)

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| G1 | ChatGPT na webu | omezeně | 2/2 testů; chybějící přihlášení pozná za 1 s (dřív 127 s čekání); odpověď vyžaduje účet uživatele | 2027-01-02 15:51 |
| G2 | DeepSeek na webu | omezeně | 2/2 testů; přihlašovací stránku pozná za 4 s; odpověď vyžaduje účet uživatele | 2027-01-02 15:51 |
| G3 | Kimi na webu | omezeně | 2/2 testů; chybějící přihlášení pozná za 8 s (dřív 131 s čekání); odpověď vyžaduje účet uživatele | 2027-01-02 15:51 |
| G4 | Fronta, přihlášení a vyzkoušení služeb | ok | 3/3 testů | 2027-01-02 15:51 |
| G5 | Nástroj web_ai pro agenta a web AI v závodě modelů | ok | 3/3 testů | 2027-01-02 15:44 |
| G6 | Brainstorm: silný model poradí slabšímu | ok | 3/3 testů | 2027-01-02 15:44 |

## H. Modely: tiery, závod a směrování

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| H1 | Tier Max (max) | ok | 1/1 testů; zavolal nástroj za 8,3 s | 2027-01-02 15:44 |
| H2 | Tier Code (high) | ok | 1/1 testů; zavolal nástroj za 29,1 s | 2027-01-02 15:44 |
| H3 | Tier Context (mid) | ok | 1/1 testů; zavolal nástroj za 7,7 s | 2027-01-02 15:44 |
| H4 | Tier Fast (low) | ok | 1/1 testů; zavolal nástroj za 2,3 s | 2027-01-02 15:44 |
| H5 | Tier Reserve (unlimited) | ok | 1/1 testů; glm-4.5-flash zavolal nástroj za 15,4 s | 2027-01-02 15:44 |
| H6 | Tier Unfiltered (unfiltered) | omezeně | 1/1 testů; žádná připojená služba teď necenzurované modely nenabízí; appka to nově řekne česky a poradí | 2027-01-02 15:44 |
| H7 | Závod modelů: víc modelů na krok, vyhraje první dobrý | ok | 17/17 testů | 2027-01-02 16:55 |
| H8 | Věrnost vítězi, záchrana kroku a náhradníci | ok | 6/6 testů | 2027-01-02 15:44 |
| H9 | Paměť vyřazených modelů, limity a kredit | ok | 8/8 testů | 2027-01-02 15:47 |
| H10 | OmniRoute: start, připojení klíčů, pořadí modelů | ok | 10/10 testů | 2027-01-02 16:09 |
| H11 | Kontrola zdraví modelů (mrtvé, pomalé, nespolehlivé, v limitu) | ok | 17/17 testů | 2027-01-02 15:47 |
| H12 | Proud odpovědi a chyby z OmniRoute | ok | 3/3 testů | 2027-01-02 15:56 |
| H13 | Pořadí modelů podle druhu práce | ok | 1/1 testů | 2027-01-02 15:42 |
| H14 | Ověřené modely z měření | ok | 2/2 testů | 2027-01-02 15:45 |
| H15 | Reklama nebo hláška o limitu místo odpovědi: odpoví další model | ok | 1/1 testů | 2027-01-02 15:43 |
| H16 | Záložní proxy bez OmniRoute | ok | 5/5 testů | 2027-01-02 15:45 |
| H17 | Free modely OpenCode Zen | ok | 4/4 testů | 2027-01-02 15:45 |
| H18 | Víc úprav jedním voláním (edit_many) | ok | 1/1 testů | 2027-01-02 15:45 |
| H19 | Celá historie pro Gemini | ok | 1/1 testů | 2027-01-02 15:45 |
| H20 | Předchozí úvahy a míra přemýšlení | ok | 2/2 testů | 2027-01-02 15:45 |
| H21 | Poučení z chyb pro silné modely | ok | 1/1 testů | 2027-01-02 15:42 |
| H22 | Shrnutí dlouhého chatu bez modelu | ok | 3/3 testů | 2027-01-02 15:45 |
| H23 | Vidění: obrázek popíše model, který ho umí | ok | 4/4 testů | 2027-01-02 17:22 |
| H24 | Lokální AI: výběr modelu podle počítače, stažení, motor, brána, Ollama a LM Studio | ok | 2/2 testů | 2027-01-02 15:42 |
| H25 | Místní chat: nic neodchází ven, stručné pokyny pro malý model | ok | 2/2 testů | 2027-01-02 17:22 |
| H26 | Strata: místní model s nástroji | ok | 2/2 testů | 2027-01-02 15:45 |
| H27 | Místní Qwen: ověření hardwaru a zkouška | ok | 1/1 testů | 2027-01-02 15:42 |
| H28 | Ajax: výzkum pro ostatní modely | ok | 3/3 testů | 2027-01-02 17:00 |

## I. Nástroje agenta

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| I1 | Základní nástroje OpenCode (read, write, edit, bash) přes czek-ai | ok | 6/6 testů | 2027-01-02 17:38 |
| I2 | glob a grep: rychlé hledání | ok | 3/3 testů | 2027-01-02 15:44 |
| I3 | read se seznamem: víc souborů a částí jedním voláním | ok | 3/3 testů | 2027-01-02 17:22 |
| I4 | Příkaz, kterému vypršel čas: výpis se neztratí, hledání po složkách má limit 40 s | ok | 2/2 testů | 2027-01-02 15:45 |
| I5 | Pořadí v jednom kroku: příkaz a čtení počkají na úpravy poslané před nimi | ok | 2/2 testů | 2027-01-02 15:45 |
| I6 | Selhaný příkaz ukáže řádky kódu, na které chyba míří; po třetím stejném pádu upozornění | ok | 2/2 testů | 2027-01-02 15:45 |
| I7 | „Testy neměň“: existující testy model nepřepíše, ani příkazem | ok | 2/2 testů | 2027-01-02 15:45 |
| I8 | Dlouhé sestavení: po druhém pomalém release buildu rada na rychlejší kontrolu | ok | 1/1 testů | 2027-01-02 15:45 |
| I9 | bash: servery a appky na pozadí | ok | 2/2 testů | 2027-01-02 17:38 |
| I10 | Náhledový server: ne na cizí port, ne do sítě, konec s appkou | ok | 1/1 testů | 2027-01-02 15:41 |
| I11 | Pracovní soubory agenta mimo změny v Gitu | ok | 1/1 testů | 2027-01-02 15:43 |
| I12 | look: agent vidí okno appky | ok | 1/1 testů | 2027-01-02 15:41 |
| I13 | photos: volné fotky | ok | 1/1 testů | 2027-01-02 15:45 |
| I14 | site_start: základ webu | ok | 2/2 testů | 2027-01-02 15:45 |
| I15 | game_start: základ hry | ok | 1/1 testů | 2027-01-02 15:41 |
| I16 | clone_site: kopie cizího webu | ok | 2/2 testů | 2027-01-02 15:42 |
| I17 | css_find, css_inspect, css_conditions | ok | 3/3 testů | 2027-01-02 15:45 |
| I18 | browser: prohlížeč agenta | ok | 7/7 testů | 2027-01-02 15:50 |
| I19 | browser_js: čtení a ladění kódu stránky | ok | 2/2 testů | 2027-01-02 15:49 |
| I20 | browser app: okna desktopových appek | ok | 3/3 testů | 2027-01-02 15:51 |
| I21 | Náhled webu pro telefon, tablet a počítač, otočení a výběr prvku do zprávy | ok | 2/2 testů | 2027-01-02 15:45 |
| I22 | design: plátno FigCraft | ok | 9/9 testů | 2027-01-02 15:50 |
| I23 | MCP servery přes mcp_search a mcp_execute | ok | 2/2 testů | 2027-01-02 15:41 |
| I24 | Framer: přihlášení a stavba podle šablony | ok | 2/2 testů | 2027-01-02 15:45 |
| I25 | agent-browser (příkazová řádka) | ok | 1/1 testů | 2027-01-02 15:41 |
| I26 | REA: zpětná analýza programů | ok | 1/1 testů | 2027-01-02 15:43 |
| I27 | Jak příkaz dopadl: kód konce a doba běhu u výpisu | ok | 2/2 testů | 2027-01-02 15:45 |
| I28 | Znaky, které model nerozezná: pevná mezera, pomlčka místo minusu, BOM | ok | 1/1 testů | 2027-01-02 15:45 |
| I29 | Výstup programu se porovná s ukázkou z dokumentu | ok | 2/2 testů | 2027-01-02 15:45 |
| I30 | Syntaxe souboru hned po úpravě: JavaScript, TypeScript, JSON, Python | ok | 2/2 testů | 2027-01-02 15:42 |
| I31 | Soubory v cp1250 a jiném starém kódování: správný text a úprava, která nezničí háčky | ok | 2/2 testů | 2027-01-02 17:37 |

## J. Kontroly a pojistky agenta

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| J1 | Hotový web se sám otevře a proklikne | ok | 4/4 testů | 2027-01-02 15:49 |
| J2 | Kontrola po úpravě: překlad a chyby hned | ok | 2/2 testů | 2027-01-02 15:43 |
| J3 | Na konci porovnání se zadáním a s testy | ok | 9/9 testů | 2027-01-02 16:55 |
| J4 | Smyčky: opakování téhož se zastaví | ok | 10/10 testů | 2027-01-02 17:37 |
| J5 | Nedokončená odpověď: agent pokračuje | ok | 4/4 testů | 2027-01-02 16:55 |
| J6 | Zástupný kód místo práce | ok | 1/1 testů | 2027-01-02 15:45 |
| J7 | Stránka vypsaná do chatu se uloží | ok | 1/1 testů | 2027-01-02 15:45 |
| J8 | Oprava špatných parametrů a nepovedených úprav | ok | 7/7 testů | 2027-01-02 16:55 |
| J9 | Zápis naslepo přes cizí soubor | ok | 1/1 testů | 2027-01-02 15:45 |
| J10 | Ochrana před velkým mazáním | ok | 1/1 testů | 2027-01-02 15:45 |
| J11 | Ochrana před ukončením všech programů | ok | 1/1 testů | 2027-01-02 15:45 |
| J12 | Zbytečná otázka „mám začít?“ | ok | 1/1 testů | 2027-01-02 15:45 |
| J13 | Model ví od začátku, jaké soubory v projektu jsou | ok | 2/2 testů | 2027-01-02 15:45 |
| J14 | Přání, které má platit celý chat, a stížnosti | ok | 2/2 testů | 2027-01-02 15:45 |
| J15 | Zkrácení dlouhých výstupů a menší dotaz | ok | 7/7 testů | 2027-01-02 17:22 |
| J16 | Správný rok v patičce webu | ok | 1/1 testů | 2027-01-02 15:45 |
| J17 | Vzájemná kontrola druhým agentem | ok | 1/1 testů | 2027-01-01 22:06 |
| J18 | Napsaný a nikdy nespuštěný program se vrátí ke spuštění | ok | 2/2 testů | 2027-01-02 15:45 |
| J19 | Výsledek ze zadání agent po sobě neuklidí | ok | 2/2 testů | 2027-01-02 15:45 |
| J20 | Přejmenovaný text a přepsaný řádek, o které nikdo nežádal | ok | 2/2 testů | 2027-01-02 15:45 |
| J21 | Hodina po změně času a věci, které domluvy projektu zakazují, hned u úpravy | ok | 2/2 testů | 2027-01-02 15:43 |
| J22 | Stejný výstup jako dřív: stará verze programu ke srovnání | ok | 2/2 testů | 2027-01-02 15:45 |
| J23 | Opravená pojistka, kterou jiná cesta v projektu obchází | ok | 2/2 testů | 2027-01-02 15:45 |
| J24 | Hledání na webu pro každý model a zaměřené čtení stránek | ok | 2/2 testů | 2027-01-02 17:39 |
| J25 | PDF, Word, Excel a PowerPoint jako text, i přetažené do zprávy | ok | 2/2 testů | 2027-01-02 17:25 |
| J26 | Instalace balíčků neuteče z projektu do domovské složky | ok | 2/2 testů | 2027-01-02 17:39 |
| J27 | Chyba v pojistce nevypne nástroje | ok | 1/1 testů | 2027-01-02 17:44 |
| J28 | python3 a pip3 ve Windows | zčásti | 1/2 testů; nespuštěno: guard-python | 2027-01-02 17:39 |
| J29 | Soubor, který zadání jmenuje, na konci musí být | zčásti | 1/2 testů; nespuštěno: guard-outputs | 2027-01-02 13:05 |

## K. Postupy, dovednosti a příkazy

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| K1 | Postup Web design (web-design) | ok | 3/3 testů; 11/12 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2027-01-02 15:45 |
| K2 | Postup Návrh na plátně (ui-design) | ok | 3/3 testů; 8/9 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2027-01-02 15:45 |
| K3 | Postup Webová aplikace (web-app) | ok | 3/3 testů; 12/12 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2027-01-02 15:45 |
| K4 | Postup Backend a API (backend) | ok | 3/3 testů; 6/6 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2027-01-02 15:45 |
| K5 | Postup Oprava chyby (bugfix) | ok | 3/3 testů; 5/5 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2027-01-02 15:45 |
| K6 | Postup Hra a 3D (game-3d) | ok | 3/3 testů; 7/7 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2027-01-02 15:45 |
| K7 | Postup Školní projekt (school) | ok | 3/3 testů; 4/4 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2027-01-02 15:45 |
| K8 | Postup Úklid a zrychlení (refactor) | ok | 3/3 testů; 5/5 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2027-01-02 15:45 |
| K9 | Postup Zpětná analýza (architecture) | ok | 3/3 testů; 3/3 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2027-01-02 15:45 |
| K10 | Postup Podle zadání (general) | ok | 3/3 testů; bez pevného plánu, postup se vybírá podle zprávy (auto-workflow) | 2027-01-02 15:45 |
| K11 | Výběr postupu v okně, vlastní postup | ok | 1/1 testů | 2027-01-01 23:40 |
| K12 | Postup podle zprávy se zvolí sám | ok | 1/1 testů | 2027-01-02 15:44 |
| K13 | Pravidla učitele (jen soukromá verze, veřejná je skrývá) | ok | 2/2 testů | 2027-01-01 23:40 |
| K14 | Dovednosti přibalené k appce (skills) | ok | 4/4 testů | 2027-01-02 15:45 |
| K15 | Dovednosti stahované na pozadí | ok | 1/1 testů | 2027-01-02 15:45 |
| K16 | Stručný styl (caveman) a pracovní postup (czek-method) | ok | 2/2 testů | 2027-01-01 07:22 |
| K17 | /ralph, /ralph-stop: pracuj do hotova | ok | 1/1 testů | 2027-01-02 09:58 |
| K18 | /unlazy a další příkazy | ok | 1/1 testů | 2027-01-02 09:58 |
| K19 | „Vylepšuj dál“: agent jede další kola sám | ok | 2/2 testů | 2027-01-02 17:24 |

## L. Přehled, záznamy a pomoc

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| L1 | Monitor: součásti, modely, volání, upozornění | ok | 5/5 testů | 2027-01-02 15:45 |
| L2 | Úplný záznam volání a log | ok | 6/6 testů | 2027-01-02 15:45 |
| L3 | Diagnostika a zpráva o výkonu | ok | 2/2 testů | 2027-01-02 15:45 |
| L4 | Veřejný žebříček modelů a sdílení statistik | ok | 1/1 testů | 2027-01-02 15:45 |
| L5 | Logovat úplně všechno: akce, síť, obrazovka, přehled chyb | ok | 2/2 testů | 2027-01-02 15:42 |
| L6 | OmniRoute nečte číslo počítače pořád dokola | ok | 1/1 testů | 2027-01-02 15:44 |

## M. Propojení s dalšími programy

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| M1 | Rozšíření pro VS Code a webový most | ok | 2/2 testů | 2027-01-02 15:45 |
| M2 | Měření agenta a celé testy najednou | ok | 2/2 testů; 25. 12.: 7 webů skutečnými modely, vzhled 123 ze 126 bodů | 2027-01-02 15:43 |
