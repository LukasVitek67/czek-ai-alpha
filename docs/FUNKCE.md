# Funkce czek-ai a jejich ověření

Vytváří `node tools/funkce.mjs` ze seznamu `tools/funkce/seznam.mjs` a výsledků `tools/funkce/vysledky.json`. Verze 0.15.141, 2026-12-26 01:19.

**205 funkcí:** ok 143, omezeně 9, zčásti 1, nelze 46, neověřeno 6. „Omezeně“ = funguje, ale služba dává jen část (limit, jiná cena), „zčásti“ = chybí část zkoušek, „nelze“ = bez účtu nebo klíče se nedá ověřit.

## A. Instalace, start a aktualizace

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| A1 | Instalátor setup.exe a přenosná verze | ok | 0.15.139 sestavena, obsah bez klíčů, okno i monitor ze sestavené exe, SHA-256 na GitHubu sedí | 2026-12-25 14:52 |
| A2 | Úvodní okno a stažení OpenCode při prvním startu | ok | 2/2 testů | 2026-12-25 22:08 |
| A3 | První spuštění: hned kam psát, vlastní složka Dokumenty\czek-ai | ok | 1/1 testů | 2026-12-26 00:10 |
| A4 | „Začít hned“: psát ještě během instalace a prvního startu OmniRoute | ok | 1/1 testů | 2026-12-26 00:17 |
| A5 | Instalace Gitu, Node.js a OmniRoute na pozadí | ok | 2/2 testů | 2026-12-25 21:37 |
| A6 | Nástroj ripgrep pro hledání v projektu | ok | 2/2 testů | 2026-12-25 21:37 |
| A7 | Najití a oprava OpenCode, čistý profil | ok | 4/4 testů | 2026-12-25 21:37 |
| A8 | Server OpenCode: spuštění, vlastnictví, ukončení | ok | 8/8 testů | 2026-12-25 21:37 |
| A9 | Rychlý start okna bez čekání na modely | ok | 3/3 testů | 2026-12-25 22:05 |
| A10 | Složka pro třídu (instalace bez internetu) | ok | 1/1 testů; na skutečném PC 0.15.132 → 133 → 134, SHA-256 ověřen, tichá instalace | 2026-12-25 21:37 |
| A11 | Přechod na novější exe z plochy | ok | 1/1 testů | 2026-12-25 21:37 |
| A12 | Sama nabídne a stáhne novou verzi z GitHubu | ok | 2/2 testů | 2026-12-25 21:57 |
| A13 | Dev verze, která se aktualizuje z repozitáře | ok | 2/2 testů | 2026-12-25 21:38 |
| A14 | Úklid starých rozbalených kopií, zámků a profilů prohlížeče | ok | 2/2 testů | 2026-12-25 21:37 |
| A15 | O aplikaci, ukončení, otevření složky s daty | ok | 2/2 testů | 2026-12-25 21:45 |

## B. Okno a chat

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| B1 | Okno bez horní lišty Windows, tlačítka okna | ok | 3/3 testů | 2026-12-26 00:13 |
| B2 | Vzhled „tužka“, světlý a tmavý motiv, logo | ok | 3/3 testů | 2026-12-25 23:57 |
| B3 | Chaty vlevo: složky, hledání, řazení, stav práce | ok | 6/6 testů | 2026-12-25 23:52 |
| B4 | Názvy chatů | ok | 1/1 testů | 2026-12-25 21:37 |
| B5 | Jméno a fotka profilu | ok | 2/2 testů | 2026-12-25 23:52 |
| B6 | Výběr složky projektu (připnuté, nedávné, zapomenout) | ok | 3/3 testů | 2026-12-25 21:37 |
| B7 | Dotaz, jestli věříš cizí složce | ok | 2/2 testů | 2026-12-25 21:56 |
| B8 | Výsledek nad polem: otevřít web, appku, dokument; výsledek testů | ok | 2/2 testů | 2026-12-25 21:54 |
| B9 | Automatické zprávy agentovi jako jeden řádek | ok | 2/2 testů | 2026-12-25 23:57 |
| B10 | Co agent právě dělá (Pracuji, Upravuji soubory…) | ok | 2/2 testů | 2026-12-25 23:57 |
| B11 | Upozornění, že je hotovo nebo se agent ptá | ok | 2/2 testů | 2026-12-25 21:37 |
| B12 | Který model pracuje, kolik zbývá, poslední chyba | ok | 3/3 testů | 2026-12-25 21:37 |
| B13 | Vlastní výběr modelu a agenta u zprávy | ok | 4/4 testů | 2026-12-26 00:12 |
| B14 | Otázky a povolení od agenta | ok | 2/2 testů | 2026-12-25 21:37 |
| B15 | Přehrávač videa vedle chatu | ok | 2/2 testů | 2026-12-25 23:57 |
| B16 | Terminál v okně | ok | 1/1 testů | 2026-12-25 23:57 |
| B17 | Prázdné okno se samo obnoví | ok | 8/8 testů | 2026-12-25 21:38 |
| B18 | Hlídání, že chat má modely | ok | 4/4 testů | 2026-12-25 23:32 |
| B19 | Úpravy webového rozhraní OpenCode a proudy událostí | ok | 4/4 testů | 2026-12-25 21:38 |
| B20 | Čeština a angličtina | ok | 2/2 testů | 2026-12-25 23:51 |
| B21 | Nabídka appky, zvětšení, celá obrazovka | ok | 1/1 testů | 2026-12-25 21:47 |
| B22 | Vrácení a obnovení změn | ok | 3/3 testů | 2026-12-25 21:38 |
| B23 | Webové studio: zadání webu a šablony | ok | 4/4 testů | 2026-12-25 23:10 |
| B24 | Starší okno se seznamem relací a vlastním agentem | ok | 6/6 testů | 2026-12-25 21:38 |

## C. Nastavení a průvodce

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| C1 | Nastavení přes celé okno: všechny stránky, přepínače a tlačítka | ok | 3/3 testů | 2026-12-26 00:13 |
| C2 | Průvodce klíči | ok | 7/7 testů | 2026-12-25 21:47 |
| C3 | Vyzkoušet klíč a stav klíčů | ok | 1/1 testů | 2026-12-25 21:38 |
| C4 | Přehled využití (dnes, po limitu) | ok | 3/3 testů | 2026-12-26 00:13 |
| C5 | Využití → Tiery: minulý, aktuální a další model, celý seznam po rozkliknutí | neověřeno | 0/2 testů; nespuštěno: tier-view, app-tiers-view |  |
| C6 | Placený kredit u poskytovatelů | ok | 1/1 testů | 2026-12-25 21:38 |
| C7 | Vlastní poskytovatel (adresa a klíč) | ok | 2/2 testů | 2026-12-25 21:38 |
| C8 | Knihovna modelů a pořadí v tierech | ok | 4/4 testů | 2026-12-25 21:38 |
| C9 | Povolit vše bez ptaní | ok | 3/3 testů | 2026-12-25 21:38 |

## D. Klíče, synchronizace a zálohy

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| D1 | Zkouška klíče hned po vložení, výsledek lidsky | ok | 3/3 testů | 2026-12-26 00:13 |
| D2 | Klíče šifrované účtem Windows, soubor s klíči | ok | 1/1 testů | 2026-12-25 21:38 |
| D3 | Stejné klíče na víc počítačích přes kód | ok | 2/2 testů | 2026-12-25 21:38 |
| D4 | Synchronizace chatů přes soukromý GitHub | ok | 2/2 testů | 2026-12-25 21:38 |
| D5 | Záloha projektů do soukromých repozitářů | ok | 1/1 testů | 2026-12-25 21:38 |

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
| E12 | dl.new (dlnew) | neověřeno | naživo zatím ne |  |
| E13 | InferX (inferx) | neověřeno | naživo zatím ne |  |
| E14 | Inferbase (inferbase) | neověřeno | naživo zatím ne |  |
| E15 | Vaaya (vaaya) | neověřeno | naživo zatím ne |  |
| E16 | LLM.kiwi (llmkiwi) | neověřeno | naživo zatím ne |  |
| E17 | cheapllm.shop (cheapllm) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 1 zdarma | 2026-12-25 14:34 |
| E18 | LongCat (Meituan) (longcat) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:33 |
| E19 | AnyAPI (anyapi) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:33 |
| E20 | PowerTokens (powertokens) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:33 |
| E21 | NavyAI (navy) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 0 modelů zdarma | 2026-12-25 15:27 |
| E22 | SEA-LION (AI Singapore) (sealion) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:33 |
| E23 | AMD Radeon Cloud (radeon) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:33 |
| E24 | TokenReply (tokenreply) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:33 |
| E25 | Alibaba Cloud Model Studio (DashScope Intl) (dashscope) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:33 |
| E26 | SiliconFlow (siliconflow) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:33 |
| E27 | OVHcloud AI Endpoints (ovh) | omezeně | 18 modelů, teď je vyčerpaný limit (429): { "message":"API rate limit exceeded", "request_id":"e01b3d559d3e2800cc3a5635cde2a034" } | 2026-12-25 15:27 |
| E28 | LLM7.io (llm7) | omezeně | 4 modelů, teď je vyčerpaný limit (429): {"error":{"message":"Your free token allowance has been reached. Please retry in 60 seconds. To continue with pay-as-you-go, add funds to your account | 2026-12-25 15:27 |
| E29 | Kilo Gateway (kilo) | ok | 15 modelů; nvidia/nemotron-3.5-super-vl:free zavolal nástroj za 1.4 s; předtím particle-ai/particle-1:free 429 | 2026-12-25 14:32 |
| E30 | Z.ai (GLM) (zai) | ok | 3 modelů; glm-4.7-flash zavolal nástroj za 5.1 s | 2026-12-25 14:33 |
| E31 | Cloudflare Workers AI (cloudflare) | nelze | bez klíče neověřeno, služba odpovídá (404) | 2026-12-25 14:33 |
| E32 | Cohere (cohere) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:32 |
| E33 | UnoRouter (unorouter) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 68 zdarma | 2026-12-25 14:34 |
| E34 | Requesty (requesty) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 4 zdarma | 2026-12-25 14:34 |
| E35 | OrcaRouter (orcarouter) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 3 zdarma | 2026-12-25 14:34 |
| E36 | RouteWay (routeway) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 6 zdarma | 2026-12-25 14:34 |
| E37 | BazaarLink (bazaarlink) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 6 zdarma | 2026-12-25 14:34 |
| E38 | Api.Airforce (airforce) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 0 modelů zdarma | 2026-12-25 15:27 |
| E39 | xKiro (xkiro) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 39 zdarma | 2026-12-25 14:34 |
| E40 | Munito AI (munito) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 3 zdarma | 2026-12-25 14:34 |
| E41 | TokenHarbor (tokenharbor) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:33 |
| E42 | NaraRouter (nara) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 8 zdarma | 2026-12-25 14:34 |
| E43 | Agnes AI (agnes) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:34 |
| E44 | Arcee AI (arcee) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:33 |
| E45 | Vercel AI Gateway (vercel) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 4 zdarma | 2026-12-25 14:34 |
| E46 | Together AI (together) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:32 |
| E47 | Fireworks AI (fireworks) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 15:27 |
| E48 | DeepInfra (deepinfra) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 66 zdarma | 2026-12-25 14:34 |
| E49 | Novita AI (novita) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 29 zdarma | 2026-12-25 14:34 |
| E50 | Hyperbolic (hyperbolic) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:33 |
| E51 | AI/ML API (aimlapi) | nelze | bez klíče neověřeno, služba odpovídá (200); veřejný seznam přečten: 125 zdarma | 2026-12-25 14:34 |
| E52 | DeepSeek (vlastní účet) (deepseek) | nelze | bez klíče neověřeno, služba odpovídá (401) | 2026-12-25 14:32 |
| E53 | AI Horde (komunitní) (horde) | ok | 1/1 testů; 36 modelů od dobrovolníků (dotaz čeká ve frontě, měří test horde) | 2026-12-25 21:38 |
| E54 | Ollama (lokálně) (ollama) | nelze | na tomto počítači neběží | 2026-12-25 14:32 |
| E55 | LM Studio (lokálně) (lmstudio) | nelze | na tomto počítači neběží | 2026-12-25 14:32 |
| E56 | FreeLLMAPI (freellmapi) | nelze | 2/2 testů; na tomto počítači neběží | 2026-12-25 21:38 |
| E57 | OmniRoute (lokálně) (omniroute) | nelze | 1/1 testů; na tomto počítači neběží | 2026-12-25 14:47 |

## F. Předplatné a účty v chatu

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| F1 | ChatGPT (openai) | nelze | 1/1 testů; přihlášení ověřené na skutečném OpenCode až po stránku služby; bez předplatného nejde poslat zprávu | 2026-12-25 21:20 |
| F2 | GitHub Copilot (github-copilot) | nelze | 1/1 testů; přihlášení ověřené na skutečném OpenCode až po stránku služby; bez předplatného nejde poslat zprávu | 2026-12-25 21:20 |
| F3 | SuperGrok (xai) | nelze | 1/1 testů; přihlášení ověřené na skutečném OpenCode až po stránku služby; bez předplatného nejde poslat zprávu | 2026-12-25 21:20 |
| F4 | Poe (poe) | nelze | 1/1 testů; přihlášení ověřené na skutečném OpenCode až po stránku služby; bez předplatného nejde poslat zprávu | 2026-12-25 21:20 |
| F5 | GitLab Duo (gitlab) | nelze | 1/1 testů; přihlášení ověřené na skutečném OpenCode až po stránku služby; bez předplatného nejde poslat zprávu | 2026-12-25 21:20 |
| F6 | Puter (czek-puter) | nelze | 1/1 testů; bez účtu Puter; připojení ověřené proti falešné službě | 2026-12-25 21:38 |
| F7 | Free-LLM Router (czek-free-llm-router) | nelze | 1/1 testů; na tomto počítači neběží; připojení ověřené proti falešné službě | 2026-12-25 21:38 |

## G. Web AI (chat na webu místo API)

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| G1 | ChatGPT na webu | omezeně | 2/2 testů; chybějící přihlášení pozná za 1 s (dřív 127 s čekání); odpověď vyžaduje účet uživatele | 2026-12-25 21:39 |
| G2 | DeepSeek na webu | omezeně | 2/2 testů; přihlašovací stránku pozná za 4 s; odpověď vyžaduje účet uživatele | 2026-12-25 21:39 |
| G3 | Kimi na webu | omezeně | 2/2 testů; chybějící přihlášení pozná za 8 s (dřív 131 s čekání); odpověď vyžaduje účet uživatele | 2026-12-25 21:39 |
| G4 | Fronta, přihlášení a vyzkoušení služeb | ok | 3/3 testů | 2026-12-25 21:39 |
| G5 | Nástroj web_ai pro agenta a web AI v závodě modelů | ok | 3/3 testů | 2026-12-25 21:38 |
| G6 | Brainstorm: silný model poradí slabšímu | ok | 3/3 testů | 2026-12-25 21:38 |

## H. Modely: tiery, závod a směrování

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| H1 | Tier Max (max) | ok | 1/1 testů; zavolal nástroj za 8,3 s | 2026-12-25 21:38 |
| H2 | Tier Code (high) | ok | 1/1 testů; zavolal nástroj za 29,1 s | 2026-12-25 21:38 |
| H3 | Tier Context (mid) | ok | 1/1 testů; zavolal nástroj za 7,7 s | 2026-12-25 21:38 |
| H4 | Tier Fast (low) | ok | 1/1 testů; zavolal nástroj za 2,3 s | 2026-12-25 21:38 |
| H5 | Tier Reserve (unlimited) | ok | 1/1 testů; glm-4.5-flash zavolal nástroj za 15,4 s | 2026-12-25 21:38 |
| H6 | Tier Unfiltered (unfiltered) | omezeně | 1/1 testů; žádná připojená služba teď necenzurované modely nenabízí; appka to nově řekne česky a poradí | 2026-12-25 21:38 |
| H7 | Závod modelů: víc modelů na krok, vyhraje první dobrý | zčásti | 16/17 testů; nespuštěno: race-voice | 2026-12-25 23:10 |
| H8 | Věrnost vítězi, záchrana kroku a náhradníci | ok | 6/6 testů | 2026-12-25 21:40 |
| H9 | Paměť vyřazených modelů, limity a kredit | ok | 8/8 testů | 2026-12-25 21:41 |
| H10 | OmniRoute: start, připojení klíčů, pořadí modelů | ok | 10/10 testů | 2026-12-25 23:41 |
| H11 | Kontrola zdraví modelů (mrtvé, pomalé, nespolehlivé, v limitu) | ok | 18/18 testů | 2026-12-25 21:49 |
| H12 | Proud odpovědi a chyby z OmniRoute | ok | 3/3 testů | 2026-12-25 21:49 |
| H13 | Pořadí modelů podle druhu práce | ok | 1/1 testů | 2026-12-25 21:49 |
| H14 | Ověřené modely z měření | ok | 2/2 testů | 2026-12-25 21:49 |
| H15 | Záložní proxy bez OmniRoute | ok | 5/5 testů | 2026-12-25 21:49 |
| H16 | Free modely OpenCode Zen | ok | 2/2 testů | 2026-12-25 21:49 |
| H17 | Víc úprav jedním voláním (edit_many) | ok | 1/1 testů | 2026-12-25 21:49 |
| H18 | Celá historie pro Gemini | ok | 1/1 testů | 2026-12-25 21:49 |
| H19 | Předchozí úvahy a míra přemýšlení | ok | 2/2 testů | 2026-12-25 21:49 |
| H20 | Poučení z chyb pro silné modely | ok | 1/1 testů | 2026-12-25 21:49 |
| H21 | Shrnutí dlouhého chatu bez modelu | ok | 3/3 testů | 2026-12-25 21:49 |
| H22 | Vidění: obrázek popíše model, který ho umí | ok | 4/4 testů | 2026-12-25 21:49 |
| H23 | Strata: místní model s nástroji | ok | 2/2 testů | 2026-12-25 21:49 |
| H24 | Místní Qwen: ověření hardwaru a zkouška | ok | 1/1 testů | 2026-12-25 21:49 |

## I. Nástroje agenta

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| I1 | Základní nástroje OpenCode (read, write, edit, bash) přes czek-ai | ok | 6/6 testů | 2026-12-25 21:49 |
| I2 | glob a grep: rychlé hledání | ok | 3/3 testů | 2026-12-25 21:49 |
| I3 | read_many: víc souborů najednou | ok | 1/1 testů | 2026-12-25 21:49 |
| I4 | bash: servery a appky na pozadí | ok | 2/2 testů | 2026-12-25 21:49 |
| I5 | look: agent vidí okno appky | ok | 1/1 testů | 2026-12-25 21:49 |
| I6 | photos: volné fotky | ok | 1/1 testů | 2026-12-25 21:49 |
| I7 | site_start: základ webu | ok | 2/2 testů | 2026-12-25 21:49 |
| I8 | game_start: základ hry | ok | 1/1 testů | 2026-12-25 21:50 |
| I9 | clone_site: kopie cizího webu | ok | 2/2 testů | 2026-12-25 21:49 |
| I10 | css_find, css_inspect, css_conditions | ok | 3/3 testů | 2026-12-25 21:50 |
| I11 | browser: prohlížeč agenta | ok | 7/7 testů | 2026-12-25 21:52 |
| I12 | browser_js: čtení a ladění kódu stránky | ok | 2/2 testů | 2026-12-25 21:50 |
| I13 | browser app: okna desktopových appek | ok | 3/3 testů | 2026-12-25 21:51 |
| I14 | design: plátno FigCraft | ok | 9/9 testů | 2026-12-25 21:51 |
| I15 | MCP servery přes mcp_search a mcp_execute | ok | 2/2 testů | 2026-12-25 21:51 |
| I16 | Framer: přihlášení a stavba podle šablony | ok | 2/2 testů | 2026-12-25 21:51 |
| I17 | agent-browser (příkazová řádka) | ok | 1/1 testů | 2026-12-25 15:06 |
| I18 | REA: zpětná analýza programů | ok | 1/1 testů | 2026-12-25 21:51 |

## J. Kontroly a pojistky agenta

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| J1 | Hotový web se sám otevře a proklikne | ok | 3/3 testů | 2026-12-25 21:53 |
| J2 | Kontrola po úpravě: překlad a chyby hned | ok | 2/2 testů | 2026-12-25 21:51 |
| J3 | Na konci porovnání se zadáním a s testy | ok | 6/6 testů | 2026-12-25 21:51 |
| J4 | Smyčky: opakování téhož se zastaví | ok | 9/9 testů | 2026-12-25 21:51 |
| J5 | Nedokončená odpověď: agent pokračuje | ok | 4/4 testů | 2026-12-25 21:51 |
| J6 | Zástupný kód místo práce | ok | 1/1 testů | 2026-12-25 21:51 |
| J7 | Stránka vypsaná do chatu se uloží | ok | 1/1 testů | 2026-12-25 21:51 |
| J8 | Oprava špatných parametrů a nepovedených úprav | ok | 5/5 testů | 2026-12-25 21:51 |
| J9 | Zápis naslepo přes cizí soubor | ok | 1/1 testů | 2026-12-25 21:52 |
| J10 | Ochrana před velkým mazáním | ok | 1/1 testů | 2026-12-25 21:52 |
| J11 | Ochrana před ukončením všech programů | ok | 1/1 testů | 2026-12-25 21:52 |
| J12 | Zbytečná otázka „mám začít?“ | ok | 1/1 testů | 2026-12-25 21:52 |
| J13 | Přání, které má platit celý chat, a stížnosti | ok | 2/2 testů | 2026-12-25 21:52 |
| J14 | Zkrácení dlouhých výstupů a menší dotaz | ok | 7/7 testů | 2026-12-25 21:52 |
| J15 | Správný rok v patičce webu | ok | 1/1 testů | 2026-12-25 21:52 |
| J16 | Vzájemná kontrola druhým agentem | ok | 1/1 testů | 2026-12-25 21:29 |

## K. Postupy, dovednosti a příkazy

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| K1 | Postup Web design (web-design) | ok | 3/3 testů; 11/12 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2026-12-25 21:52 |
| K2 | Postup Návrh na plátně (ui-design) | ok | 3/3 testů; 8/9 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2026-12-25 21:52 |
| K3 | Postup Webová aplikace (web-app) | ok | 3/3 testů; 12/12 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2026-12-25 21:52 |
| K4 | Postup Backend a API (backend) | ok | 3/3 testů; 6/6 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2026-12-25 21:52 |
| K5 | Postup Oprava chyby (bugfix) | ok | 3/3 testů; 5/5 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2026-12-25 21:52 |
| K6 | Postup Hra a 3D (game-3d) | ok | 3/3 testů; 7/7 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2026-12-25 21:52 |
| K7 | Postup Školní projekt (school) | ok | 3/3 testů; 4/4 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2026-12-25 21:52 |
| K8 | Postup Úklid a zrychlení (refactor) | ok | 3/3 testů; 5/5 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2026-12-25 21:52 |
| K9 | Postup Zpětná analýza (architecture) | ok | 3/3 testů; 3/3 dovedností v zadání, příkaz, zápis a 3 nástroje CSS prošly na skutečném OpenCode | 2026-12-25 21:52 |
| K10 | Postup Podle zadání (general) | ok | 3/3 testů; bez pevného plánu, postup se vybírá podle zprávy (auto-workflow) | 2026-12-25 21:52 |
| K11 | Výběr postupu v okně, vlastní postup | ok | 1/1 testů | 2026-12-25 23:55 |
| K12 | Postup podle zprávy se zvolí sám | ok | 1/1 testů | 2026-12-25 21:52 |
| K13 | Pravidla učitele (jen soukromá verze, veřejná je skrývá) | ok | 2/2 testů | 2026-12-25 23:55 |
| K14 | Dovednosti přibalené k appce (skills) | ok | 4/4 testů | 2026-12-25 23:10 |
| K15 | Dovednosti stahované na pozadí | ok | 1/1 testů | 2026-12-25 21:52 |
| K16 | Stručný styl (caveman) a pracovní postup (czek-method) | ok | 2/2 testů | 2026-12-25 21:29 |
| K17 | /ralph, /ralph-stop: pracuj do hotova | ok | 1/1 testů | 2026-12-25 21:30 |
| K18 | /unlazy a další příkazy | ok | 1/1 testů | 2026-12-25 21:30 |

## L. Přehled, záznamy a pomoc

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| L1 | Monitor: součásti, modely, volání, upozornění | ok | 5/5 testů | 2026-12-26 00:15 |
| L2 | Úplný záznam volání a log | ok | 6/6 testů | 2026-12-25 21:53 |
| L3 | Diagnostika a zpráva o výkonu | ok | 2/2 testů | 2026-12-25 21:53 |
| L4 | Veřejný žebříček modelů a sdílení statistik | ok | 1/1 testů | 2026-12-25 21:53 |

## M. Propojení s dalšími programy

| č. | funkce | stav | ověření | naposled |
|---|---|---|---|---|
| M1 | Rozšíření pro VS Code a webový most | ok | 2/2 testů | 2026-12-25 21:53 |
| M2 | Měření agenta a celé testy najednou | ok | 2/2 testů; 25. 12.: 7 webů skutečnými modely, vzhled 123 ze 126 bodů | 2026-12-25 21:38 |
