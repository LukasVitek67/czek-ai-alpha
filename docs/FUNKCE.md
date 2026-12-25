# Funkce czek-ai a jejich ověření

Vytváří `node tools/funkce.mjs` ze seznamu `tools/funkce/seznam.mjs` a výsledků `tools/funkce/vysledky.json`. Verze 0.15.139, 2026-12-25 15:26.

**196 funkcí:** ok 74, omezeně 6, zčásti 58, chyba 7, nelze 37, neověřeno 14. „Omezeně“ = funguje, ale služba dává jen část (limit, jiná cena), „zčásti“ = chybí část zkoušek, „nelze“ = bez účtu nebo klíče se nedá ověřit.

## A. Instalace, start a aktualizace

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| A1 | Instalátor setup.exe a přenosná verze | ok | 0.15.139 sestavena, obsah bez klíčů, okno i monitor ze sestavené exe, SHA-256 na GitHubu sedí | 2026-12-25 14:52 |
| A2 | Úvodní okno a stažení OpenCode při prvním startu | zčásti | 1/2 testů; nespuštěno: app-splash | 2026-12-25 14:45 |
| A3 | Instalace Gitu, Node.js a OmniRoute na pozadí | ok | 2/2 testů | 2026-12-25 15:16 |
| A4 | Nástroj ripgrep pro hledání v projektu | ok | 2/2 testů | 2026-12-25 14:45 |
| A5 | Najití a oprava OpenCode, čistý profil | ok | 4/4 testů | 2026-12-25 15:17 |
| A6 | Server OpenCode: spuštění, vlastnictví, ukončení | ok | 6/6 testů | 2026-12-25 15:24 |
| A7 | Rychlý start okna bez čekání na modely | zčásti | 1/3 testů; nespuštěno: app-fast-start, app-start-time | 2026-12-25 14:38 |
| A8 | Složka pro třídu (instalace bez internetu) | ok | 1/1 testů | 2026-12-25 14:45 |
| A9 | Přechod na novější exe z plochy | ok | 1/1 testů | 2026-12-25 14:44 |
| A10 | Sama nabídne a stáhne novou verzi z GitHubu | zčásti | 1/2 testů; nespuštěno: app-update-notify; na skutečném PC 0.15.132 → 133 → 134, SHA-256 ověřen, tichá instalace | 2026-12-25 14:52 |
| A11 | Dev verze, která se aktualizuje z repozitáře | zčásti | 1/2 testů; nespuštěno: app-dev-update | 2026-12-25 14:38 |
| A12 | Úklid starých rozbalených kopií, zámků a profilů prohlížeče | ok | 2/2 testů | 2026-12-25 14:45 |
| A13 | O aplikaci, ukončení, otevření složky s daty | neověřeno | naživo zatím ne |  |

## B. Okno a chat

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| B1 | Okno bez horní lišty Windows, tlačítka okna | neověřeno | 0/1 testů; nespuštěno: app-frame |  |
| B2 | Vzhled „tužka“, světlý a tmavý motiv, logo | zčásti | 1/3 testů; nespuštěno: app-ui, app-sidebar | 2026-12-25 14:45 |
| B3 | Chaty vlevo: složky, hledání, řazení, stav práce | zčásti | 2/3 testů; nespuštěno: app-sidebar | 2026-12-25 15:16 |
| B4 | Názvy chatů | ok | 1/1 testů | 2026-12-25 14:45 |
| B5 | Jméno a fotka profilu | neověřeno | 0/1 testů; nespuštěno: app-sidebar |  |
| B6 | Výběr složky projektu (připnuté, nedávné, zapomenout) | ok | 3/3 testů | 2026-12-25 14:45 |
| B7 | Dotaz, jestli věříš cizí složce | zčásti | 1/2 testů; nespuštěno: app-folder-trust | 2026-12-25 14:45 |
| B8 | Výsledek nad polem: otevřít web, appku, dokument; výsledek testů | zčásti | 1/2 testů; nespuštěno: app-result | 2026-12-25 14:45 |
| B9 | Automatické zprávy agentovi jako jeden řádek | neověřeno | 0/2 testů; nespuštěno: app-ui, app-result |  |
| B10 | Co agent právě dělá (Pracuji, Upravuji soubory…) | zčásti | 1/2 testů; nespuštěno: app-ui | 2026-12-25 14:45 |
| B11 | Upozornění, že je hotovo nebo se agent ptá | ok | 2/2 testů | 2026-12-25 15:16 |
| B12 | Který model pracuje, kolik zbývá, poslední chyba | ok | 3/3 testů | 2026-12-25 14:45 |
| B13 | Vlastní výběr modelu a agenta u zprávy | zčásti | 1/4 testů; nespuštěno: app-models, app-models-restart, app-replica | 2026-12-25 14:44 |
| B14 | Otázky a povolení od agenta | zčásti | 1/2 testů; nespuštěno: app-asks | 2026-12-25 14:45 |
| B15 | Přehrávač videa vedle chatu | neověřeno | 0/2 testů; nespuštěno: app-ui, app-sidebar |  |
| B16 | Terminál v okně | neověřeno | 0/1 testů; nespuštěno: app-ui |  |
| B17 | Prázdné okno se samo obnoví | zčásti | 3/4 testů; nespuštěno: app-blank | 2026-12-25 15:16 |
| B18 | Hlídání, že chat má modely | ok | 3/3 testů | 2026-12-25 15:17 |
| B19 | Úpravy webového rozhraní OpenCode a proudy událostí | ok | 4/4 testů | 2026-12-25 15:17 |
| B20 | Čeština a angličtina | ok | 2/2 testů | 2026-12-25 15:17 |
| B21 | Nabídka appky, zvětšení, celá obrazovka | neověřeno | 0/1 testů; nespuštěno: app-wizard-menu |  |
| B22 | Vrácení a obnovení změn | ok | 3/3 testů | 2026-12-25 15:19 |
| B23 | Webové studio: zadání webu a šablony | chyba | 2/5 testů; neprošlo: html-render, html-festival; nespuštěno: app-studio | 2026-12-25 14:44 |
| B24 | Starší okno se seznamem relací a vlastním agentem | zčásti | 6/9 testů; nespuštěno: run, cdp-console, app-cdp | 2026-12-25 14:46 |

## C. Nastavení a průvodce

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| C1 | Nastavení přes celé okno: všechny stránky, přepínače a tlačítka | neověřeno | 0/3 testů; nespuštěno: app-settings, app-klik, app-okna |  |
| C2 | Průvodce klíči | zčásti | 5/7 testů; nespuštěno: app-wizard, app-wizard-menu | 2026-12-25 14:46 |
| C3 | Vyzkoušet klíč a stav klíčů | ok | 1/1 testů | 2026-12-25 14:46 |
| C4 | Přehled využití (dnes, po limitu) | zčásti | 2/3 testů; nespuštěno: app-settings | 2026-12-25 14:46 |
| C5 | Placený kredit u poskytovatelů | ok | 1/1 testů | 2026-12-25 14:46 |
| C6 | Vlastní poskytovatel (adresa a klíč) | ok | 2/2 testů | 2026-12-25 14:46 |
| C7 | Knihovna modelů a pořadí v tierech | ok | 4/4 testů | 2026-12-25 14:46 |
| C8 | Povolit vše bez ptaní | ok | 3/3 testů | 2026-12-25 15:17 |

## D. Klíče, synchronizace a zálohy

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| D1 | Klíče šifrované účtem Windows, soubor s klíči | ok | 1/1 testů | 2026-12-25 14:46 |
| D2 | Stejné klíče na víc počítačích přes kód | zčásti | 1/2 testů; nespuštěno: app-vault | 2026-12-25 14:46 |
| D3 | Synchronizace chatů přes soukromý GitHub | ok | 2/2 testů | 2026-12-25 15:17 |
| D4 | Záloha projektů do soukromých repozitářů | ok | 1/1 testů | 2026-12-25 14:44 |

## E. Poskytovatelé API (každý zvlášť)

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| E1 | OpenCode Zen (opencode) | omezeně | 8 modelů, teď je vyčerpaný limit (429): {"type":"error","error":{"type":"FreeUsageLimitError","message":"Free usage limit reached. Free models work in OpenCode (https://opencode.ai); subscri | 2026-12-25 14:33 |
| E2 | OpenRouter (openrouter) | omezeně | 14 modelů, teď je vyčerpaný limit (429): {"error":{"message":"Rate limit exceeded: free-models-per-day. Add 10 credits to unlock 1000 free model requests per day: https://openrouter.ai/settin | 2026-12-25 14:33 |
| E3 | Pollinations (pollinations) | ok | 1 modelů; openai-fast zavolal nástroj za 0.1 s | 2026-12-25 14:35 |
| E4 | Groq (groq) | ok | 4 modelů; openai/gpt-oss-120b zavolal nástroj za 0.3 s | 2026-12-25 14:33 |
| E5 | Google Gemini (gemini) | ok | 26 modelů; gemini-3.1-flash-lite zavolal nástroj za 0.7 s | 2026-12-25 14:33 |
| E6 | Cerebras (cerebras) | nelze | bez klíče neověřeno, služba odpovídá (403) | 2026-12-25 14:32 |
| E7 | Mistral (mistral) | ok | 7 modelů; codestral-2508 zavolal nástroj za 0.3 s | 2026-12-25 14:33 |
| E8 | NVIDIA NIM (nvidia) | ok | 14 modelů; qwen/qwen4-35b-a3b zavolal nástroj za 37.3 s | 2026-12-25 14:33 |
| E9 | Hugging Face (huggingface) | omezeně | 107 modelů, účet zdarma nemá kredit (402) | 2026-12-25 14:35 |
| E10 | SambaNova (sambanova) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 4 zdarma | 2026-12-25 14:34 |
| E11 | ModelScope API-Inference (modelscope) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 5 zdarma | 2026-12-25 14:34 |
| E12 | cheapllm.shop (cheapllm) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 1 zdarma | 2026-12-25 14:34 |
| E13 | LongCat (Meituan) (longcat) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:33 |
| E14 | AnyAPI (anyapi) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:33 |
| E15 | PowerTokens (powertokens) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:33 |
| E16 | NavyAI (navy) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 0 modelů zdarma | 2026-12-25 14:35 |
| E17 | SEA-LION (AI Singapore) (sealion) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:33 |
| E18 | AMD Radeon Cloud (radeon) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:33 |
| E19 | TokenReply (tokenreply) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:33 |
| E20 | Alibaba Cloud Model Studio (DashScope Intl) (dashscope) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:33 |
| E21 | SiliconFlow (siliconflow) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:33 |
| E22 | OVHcloud AI Endpoints (ovh) | chyba | 18 modelů, ale žádný z 4 neodpověděl: gpt-oss-120b 429, Qwen3.5-397B-A17B 429, qwen3.6-35b-a3b 429, Qwen3.6-27B 429 – { "message":"API rate limit exceeded", "request_id":"4f842d7fa4d31d64cdd3460f84cb3308" } | 2026-12-25 14:32 |
| E23 | LLM7.io (llm7) | chyba | 4 modelů, ale žádný z 2 neodpověděl: gemma4:31b 429, gpt-oss:20b 429 – {"error":{"message":"Your free token allowance has been reached. Please retry in 60 seconds. To continue with pay-as-you-go, add funds to your account | 2026-12-25 14:32 |
| E24 | Kilo Gateway (kilo) | ok | 15 modelů; nvidia/nemotron-3.5-super-vl:free zavolal nástroj za 1.4 s; předtím particle-ai/particle-1:free 429 | 2026-12-25 14:32 |
| E25 | Z.ai (GLM) (zai) | ok | 3 modelů; glm-4.7-flash zavolal nástroj za 5.1 s | 2026-12-25 14:33 |
| E26 | Cloudflare Workers AI (cloudflare) | nelze | bez klíče neověřeno, služba odpovídá (404) | 2026-12-25 14:33 |
| E27 | Cohere (cohere) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:32 |
| E28 | UnoRouter (unorouter) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 68 zdarma | 2026-12-25 14:34 |
| E29 | Requesty (requesty) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 4 zdarma | 2026-12-25 14:34 |
| E30 | OrcaRouter (orcarouter) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 3 zdarma | 2026-12-25 14:34 |
| E31 | RouteWay (routeway) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 6 zdarma | 2026-12-25 14:34 |
| E32 | BazaarLink (bazaarlink) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 6 zdarma | 2026-12-25 14:34 |
| E33 | Api.Airforce (airforce) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 0 modelů zdarma | 2026-12-25 14:35 |
| E34 | xKiro (xkiro) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 39 zdarma | 2026-12-25 14:34 |
| E35 | Munito AI (munito) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 3 zdarma | 2026-12-25 14:34 |
| E36 | TokenHarbor (tokenharbor) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:33 |
| E37 | NaraRouter (nara) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 8 zdarma | 2026-12-25 14:34 |
| E38 | Agnes AI (agnes) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:34 |
| E39 | Arcee AI (arcee) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:33 |
| E40 | Vercel AI Gateway (vercel) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 4 zdarma | 2026-12-25 14:34 |
| E41 | Together AI (together) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:32 |
| E42 | Fireworks AI (fireworks) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:34 |
| E43 | DeepInfra (deepinfra) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 66 zdarma | 2026-12-25 14:34 |
| E44 | Novita AI (novita) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 29 zdarma | 2026-12-25 14:34 |
| E45 | Hyperbolic (hyperbolic) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:33 |
| E46 | AI/ML API (aimlapi) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 125 zdarma | 2026-12-25 14:34 |
| E47 | DeepSeek (vlastní účet) (deepseek) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:32 |
| E48 | AI Horde (komunitní) (horde) | ok | 1/1 testů; 36 modelů od dobrovolníků (dotaz čeká ve frontě, měří test horde) | 2026-12-25 14:46 |
| E49 | Ollama (lokálně) (ollama) | nelze | na tomto počítači neběží | 2026-12-25 14:32 |
| E50 | LM Studio (lokálně) (lmstudio) | nelze | na tomto počítači neběží | 2026-12-25 14:32 |
| E51 | FreeLLMAPI (freellmapi) | ok | 2/2 testů; na tomto počítači neběží | 2026-12-25 14:46 |
| E52 | OmniRoute (lokálně) (omniroute) | ok | 1/1 testů; na tomto počítači neběží | 2026-12-25 14:47 |

## F. Předplatné a účty v chatu

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| F1 | ChatGPT (openai) | zčásti | 1/1 testů; naživo zatím ne | 2026-12-25 15:18 |
| F2 | GitHub Copilot (github-copilot) | zčásti | 1/1 testů; naživo zatím ne | 2026-12-25 15:18 |
| F3 | SuperGrok (xai) | zčásti | 1/1 testů; naživo zatím ne | 2026-12-25 15:18 |
| F4 | Poe (poe) | zčásti | 1/1 testů; naživo zatím ne | 2026-12-25 15:18 |
| F5 | GitLab Duo (gitlab) | zčásti | 1/1 testů; naživo zatím ne | 2026-12-25 15:18 |
| F6 | Puter (czek-puter) | zčásti | 1/1 testů; naživo zatím ne | 2026-12-25 14:46 |
| F7 | Free-LLM Router (czek-free-llm-router) | zčásti | 1/1 testů; naživo zatím ne | 2026-12-25 14:46 |

## G. Web AI (chat na webu místo API)

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| G1 | ChatGPT na webu | omezeně | 2/2 testů; chybějící přihlášení pozná za 1 s (dřív 127 s čekání); odpověď vyžaduje účet uživatele | 2026-12-25 15:24 |
| G2 | DeepSeek na webu | omezeně | 2/2 testů; přihlašovací stránku pozná za 4 s; odpověď vyžaduje účet uživatele | 2026-12-25 15:24 |
| G3 | Kimi na webu | omezeně | 2/2 testů; chybějící přihlášení pozná za 8 s (dřív 131 s čekání); odpověď vyžaduje účet uživatele | 2026-12-25 15:24 |
| G4 | Fronta, přihlášení a vyzkoušení služeb | zčásti | 2/3 testů; nespuštěno: app-webai | 2026-12-25 15:24 |
| G5 | Nástroj web_ai pro agenta a web AI v závodě modelů | ok | 3/3 testů | 2026-12-25 15:18 |
| G6 | Brainstorm: silný model poradí slabšímu | zčásti | 2/3 testů; nespuštěno: app-brainstorm | 2026-12-25 15:19 |

## H. Modely: tiery, závod a směrování

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| H1 | Tier Max (max) | zčásti | 1/1 testů; naživo zatím ne | 2026-12-25 14:46 |
| H2 | Tier Code (high) | zčásti | 1/1 testů; naživo zatím ne | 2026-12-25 14:46 |
| H3 | Tier Context (mid) | zčásti | 1/1 testů; naživo zatím ne | 2026-12-25 14:46 |
| H4 | Tier Fast (low) | zčásti | 1/1 testů; naživo zatím ne | 2026-12-25 14:46 |
| H5 | Tier Reserve (unlimited) | zčásti | 1/1 testů; naživo zatím ne | 2026-12-25 14:46 |
| H6 | Tier Unfiltered (unfiltered) | zčásti | 1/1 testů; naživo zatím ne | 2026-12-25 14:46 |
| H7 | Závod modelů: víc modelů na krok, vyhraje první dobrý | zčásti | 16/17 testů; nespuštěno: bench-race | 2026-12-25 15:21 |
| H8 | Věrnost vítězi, záchrana kroku a náhradníci | ok | 6/6 testů | 2026-12-25 14:49 |
| H9 | Paměť vyřazených modelů, limity a kredit | ok | 8/8 testů | 2026-12-25 14:50 |
| H10 | OmniRoute: start, připojení klíčů, pořadí modelů | zčásti | 8/10 testů; nespuštěno: app-omni-start, repair-live-combos | 2026-12-25 14:50 |
| H11 | Kontrola zdraví modelů (mrtvé, pomalé, nespolehlivé, v limitu) | chyba | 17/19 testů; neprošlo: omni-probe-gate-safety, omni-probe-restart | 2026-12-25 15:00 |
| H12 | Proud odpovědi a chyby z OmniRoute | ok | 3/3 testů | 2026-12-25 15:03 |
| H13 | Pořadí modelů podle druhu práce | ok | 1/1 testů | 2026-12-25 15:03 |
| H14 | Ověřené modely z měření | ok | 2/2 testů | 2026-12-25 15:03 |
| H15 | Záložní proxy bez OmniRoute | ok | 5/5 testů | 2026-12-25 15:19 |
| H16 | Free modely OpenCode Zen | ok | 2/2 testů | 2026-12-25 15:19 |
| H17 | Víc úprav jedním voláním (edit_many) | ok | 1/1 testů | 2026-12-25 15:03 |
| H18 | Celá historie pro Gemini | ok | 1/1 testů | 2026-12-25 15:03 |
| H19 | Předchozí úvahy a míra přemýšlení | ok | 2/2 testů | 2026-12-25 15:20 |
| H20 | Poučení z chyb pro silné modely | ok | 1/1 testů | 2026-12-25 15:03 |
| H21 | Shrnutí dlouhého chatu bez modelu | zčásti | 3/4 testů; nespuštěno: bench-context | 2026-12-25 15:21 |
| H22 | Vidění: obrázek popíše model, který ho umí | zčásti | 3/4 testů; nespuštěno: app-vision | 2026-12-25 15:21 |
| H23 | Strata: místní model s nástroji | ok | 2/2 testů | 2026-12-25 14:44 |
| H24 | Místní Qwen: ověření hardwaru a zkouška | zčásti | 1/2 testů; nespuštěno: grade-local-qwen | 2026-12-25 14:44 |

## I. Nástroje agenta

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| I1 | Základní nástroje OpenCode (read, write, edit, bash) přes czek-ai | ok | 6/6 testů | 2026-12-25 15:23 |
| I2 | glob a grep: rychlé hledání | ok | 3/3 testů | 2026-12-25 15:24 |
| I3 | read_many: víc souborů najednou | ok | 1/1 testů | 2026-12-25 15:03 |
| I4 | bash: servery a appky na pozadí | ok | 2/2 testů | 2026-12-25 15:25 |
| I5 | look: agent vidí okno appky | ok | 1/1 testů | 2026-12-25 15:04 |
| I6 | photos: volné fotky | ok | 1/1 testů | 2026-12-25 15:04 |
| I7 | site_start: základ webu | ok | 2/2 testů | 2026-12-25 15:04 |
| I8 | game_start: základ hry | ok | 1/1 testů | 2026-12-25 15:04 |
| I9 | clone_site: kopie cizího webu | ok | 2/2 testů | 2026-12-25 15:24 |
| I10 | css_find, css_inspect, css_conditions | ok | 1/1 testů | 2026-12-25 14:38 |
| I11 | browser: prohlížeč agenta | chyba | 3/6 testů; neprošlo: browser-core, browser-google; nespuštěno: app-browser | 2026-12-25 15:25 |
| I12 | browser_js: čtení a ladění kódu stránky | chyba | 1/2 testů; neprošlo: browser-core | 2026-12-25 15:25 |
| I13 | browser app: okna desktopových appek | ok | 3/3 testů | 2026-12-25 15:25 |
| I14 | design: plátno FigCraft | zčásti | 5/6 testů; nespuštěno: app-design | 2026-12-25 15:25 |
| I15 | MCP servery přes mcp_search a mcp_execute | ok | 2/2 testů | 2026-12-25 15:26 |
| I16 | Framer: přihlášení a stavba podle šablony | ok | 2/2 testů | 2026-12-25 15:26 |
| I17 | agent-browser (příkazová řádka) | ok | 1/1 testů | 2026-12-25 15:06 |
| I18 | REA: zpětná analýza programů | ok | 1/1 testů | 2026-12-25 15:06 |

## J. Kontroly a pojistky agenta

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| J1 | Hotový web se sám otevře a proklikne | ok | 3/3 testů | 2026-12-25 15:26 |
| J2 | Kontrola po úpravě: překlad a chyby hned | zčásti | 1/2 testů; nespuštěno: oc-autocheck | 2026-12-25 15:08 |
| J3 | Na konci porovnání se zadáním a s testy | zčásti | 4/7 testů; nespuštěno: oc-review, acceptance-live, oc-acceptance | 2026-12-25 15:08 |
| J4 | Smyčky: opakování téhož se zastaví | zčásti | 3/9 testů | 2026-12-25 15:08 |
| J5 | Nedokončená odpověď: agent pokračuje | zčásti | 2/4 testů; nespuštěno: oc-length, oc-promised | 2026-12-25 15:08 |
| J6 | Zástupný kód místo práce | ok | 1/1 testů | 2026-12-25 15:08 |
| J7 | Stránka vypsaná do chatu se uloží | ok | 1/1 testů | 2026-12-25 15:08 |
| J8 | Oprava špatných parametrů a nepovedených úprav | zčásti | 4/5 testů; nespuštěno: oc-toolval | 2026-12-25 15:08 |
| J9 | Zápis naslepo přes cizí soubor | ok | 1/1 testů | 2026-12-25 15:08 |
| J10 | Ochrana před velkým mazáním | ok | 1/1 testů | 2026-12-25 15:08 |
| J11 | Ochrana před ukončením všech programů | ok | 1/1 testů | 2026-12-25 15:08 |
| J12 | Zbytečná otázka „mám začít?“ | ok | 1/1 testů | 2026-12-25 15:08 |
| J13 | Přání, které má platit celý chat, a stížnosti | zčásti | 1/2 testů; nespuštěno: oc-signals | 2026-12-25 15:08 |
| J14 | Zkrácení dlouhých výstupů a menší dotaz | zčásti | 4/7 testů; nespuštěno: oc-toolgate, oc-system, oc-agent-tips | 2026-12-25 15:08 |
| J15 | Správný rok v patičce webu | ok | 1/1 testů | 2026-12-25 15:08 |
| J16 | Vzájemná kontrola druhým agentem | neověřeno | 0/1 testů; nespuštěno: oc-reviewer |  |

## K. Postupy, dovednosti a příkazy

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| K1 | Postup Web design (web-design) | zčásti | 2/3 testů; nespuštěno: oc-preset; 11/12 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2026-12-25 15:09 |
| K2 | Postup Návrh na plátně (ui-design) | zčásti | 2/3 testů; nespuštěno: oc-preset; 8/9 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2026-12-25 15:09 |
| K3 | Postup Webová aplikace (web-app) | zčásti | 2/3 testů; nespuštěno: oc-preset; 12/12 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2026-12-25 15:09 |
| K4 | Postup Backend a API (backend) | zčásti | 2/3 testů; nespuštěno: oc-preset; 6/6 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2026-12-25 15:09 |
| K5 | Postup Oprava chyby (bugfix) | zčásti | 2/3 testů; nespuštěno: oc-preset; 5/5 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2026-12-25 15:09 |
| K6 | Postup Hra a 3D (game-3d) | zčásti | 2/3 testů; nespuštěno: oc-preset; 7/7 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2026-12-25 15:09 |
| K7 | Postup Školní projekt (school) | zčásti | 2/3 testů; nespuštěno: oc-preset; 4/4 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2026-12-25 15:09 |
| K8 | Postup Úklid a zrychlení (refactor) | zčásti | 2/3 testů; nespuštěno: oc-preset; 5/5 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2026-12-25 15:09 |
| K9 | Postup Zpětná analýza (architecture) | zčásti | 2/3 testů; nespuštěno: oc-preset; 3/3 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2026-12-25 15:09 |
| K10 | Postup Podle zadání (general) | zčásti | 2/3 testů; nespuštěno: oc-preset; bez pevného plánu, postup se vybírá podle zprávy (auto-workflow) | 2026-12-25 15:09 |
| K11 | Výběr postupu v okně, vlastní postup | neověřeno | 0/1 testů; nespuštěno: app-presets |  |
| K12 | Postup podle zprávy se zvolí sám | ok | 1/1 testů | 2026-12-25 15:09 |
| K13 | Pravidla učitele | neověřeno | 0/1 testů; nespuštěno: oc-teacher |  |
| K14 | Dovednosti přibalené k appce (skills) | ok | 4/4 testů | 2026-12-25 15:09 |
| K15 | Dovednosti stahované na pozadí | ok | 1/1 testů | 2026-12-25 15:09 |
| K16 | Stručný styl (caveman) a pracovní postup (czek-method) | neověřeno | 0/2 testů; nespuštěno: oc-caveman, oc-method |  |
| K17 | /ralph, /ralph-stop: pracuj do hotova | neověřeno | 0/1 testů; nespuštěno: oc-ralph |  |
| K18 | /unlazy a další příkazy | neověřeno | 0/1 testů; nespuštěno: oc-ralph |  |

## L. Přehled, záznamy a pomoc

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| L1 | Monitor: součásti, modely, volání, upozornění | zčásti | 4/5 testů; nespuštěno: app-monitor | 2026-12-25 15:09 |
| L2 | Úplný záznam volání a log | zčásti | 4/6 testů; nespuštěno: app-fulllog, oc-busy-root | 2026-12-25 15:09 |
| L3 | Diagnostika a zpráva o výkonu | zčásti | 2/3 testů; nespuštěno: capture-opencode | 2026-12-25 15:09 |
| L4 | Veřejný žebříček modelů a sdílení statistik | ok | 1/1 testů | 2026-12-25 15:09 |

## M. Propojení s dalšími programy

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| M1 | Rozšíření pro VS Code a webový most | zčásti | 1/2 testů; nespuštěno: app-vscode-bridge | 2026-12-25 15:09 |
| M2 | Měření agenta a celé testy najednou | chyba | 1/10 testů; neprošlo: html-render; naživo zatím ne | 2026-12-25 15:09 |
