# 17 · Programy s předplatným: Claude Code, Codex, Antigravity

Uživatel má v nabídce modelů skupiny **Claude Code**, **Codex** a **Antigravity**. Když z nich vybere, celou práci udělá oficiální
program z jeho počítače, vlastními nástroji a na jeho plán (Claude Pro/Max, ChatGPT Plus/Pro, účet Google). czek-ai je okno: ukazuje
text a kroky, ptá se na oprávnění, umí zastavit a vrátit změny. Do tierů ani do závodu tyhle programy nepatří.

## 1. Co dovolují podmínky (ověřeno 26. 12. 2026)

| Program | Pravidlo | Co z toho plyne pro kód |
|---|---|---|
| Claude Code | neupravený program, přihlášení uživatele jeho vlastním postupem Anthropic, appka nesmí sbírat ani ukládat tokeny ([legal-and-compliance](https://code.claude.com/docs/en/legal-and-compliance)); `claude -p` čerpá limity plánu ([help center](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan)) | spouští se `claude -p` tak, jak ho uživatel nainstaloval; jeho soubory s přihlášením czek-ai nečte |
| Codex | `codex app-server` s přihlášením přes ChatGPT je dovolený pro místní a open-source appky, pro komerční a hostované ne; OpenAI doporučuje přejít na Sign in with ChatGPT ([app-server](https://learn.chatgpt.com/docs/app-server)) | czek-ai je místní, zdarma a MIT; při každé změně toho statusu se musí napojení přehodnotit |
| Antigravity | §6 výslovně dovoluje vlastní okno přes Agent Client Protocol i režim bez okna; zakazuje brát si jeho přihlášení a dělat z něj jen bránu k modelu ([terms](https://antigravity.google/terms)) | používá se `agy acp` a celou práci dělá Antigravity samo |

Názvy programů se píšou jen textem, loga se nepoužívají.

**Jen plán, ne placené API.** Než czek-ai cokoli pošle, zkontroluje, čím by se platilo: Claude `auth status` a odpověď na `initialize`
(`apiKeySource`), Codex `account/read` (`type: chatgpt`) a `modelProvider: openai`, Antigravity `login --status` (OAuth). Jinak se úkol
neodešle a chat řekne proč. Klíče uživatele se nikde nemažou ani neobcházejí. Zapnuté placené dokupování nad limit (Claude „usage
credits“, AI credits u Google) je volba v účtu u služby, czek-ai ji nemění.

## 2. Cesta jedné zprávy

1. OpenCode pošle `POST /<program>/v1/chat/completions` na místní server (`src/agents/index.js`, jen 127.0.0.1, náhodný port a klíč
   v `CZEK_AGENTS_KEY`). Hlavičky `x-czek-session`, `x-czek-dir`, `x-czek-agent` přidá plugin (`src/guard/agents.mjs`).
2. `Run.begin()` najde nebo otevře konverzaci programu. Id konverzací jsou v `<userData>/agents.json`. Co program neviděl (část chatu
   vedl jiný model), dostane v `<conversation_so_far>`, nejvýš 24 000 znaků od konce.
3. Program posílá události, adaptér je převede na společný tvar: `text`, `think`, `tool`, `ask`, `toolEnd`, `usage`, `limit`, `end`.
4. Krok programu ukončí odpověď voláním nástroje `claude_code`, `codex` nebo `antigravity`. Nástroj v pluginu nic nedělá, jen čeká
   (`POST /step`) na výsledek, který program sám vyrobí. Čtení za sebou se ukáže jako jeden krok.
5. Když program chce svolení, `/step` vrátí `ask`, plugin zavolá `ctx.ask` a platí stejná pravidla jako pro ostatní modely. Soubor mimo
   složku projektu je `external_directory`. Příkaz, který by smazal domovskou složku nebo ukončil cizí programy, se zamítne rovnou.
6. OpenCode se zeptá na pokračování a server pošle, co se mezitím stalo.

Stop v okně zavře spojení → `interrupt` / `turn/interrupt` / `session/cancel`; když se program do 5 s nezastaví, ukončí se. Po 5 minutách
klidu se proces zavře, další zpráva konverzaci znovu otevře.

## 3. Co se u těchto chatů vypíná

`wrapAgents()` obchází všechny pojistky a výzvy pluginu (kontrola proti zadání, výzvy k pokračování, zkracování výstupů, naše pokyny
v systémovém promptu). Program má vlastní a výzvy by jen ubíraly z limitu plánu. Zůstávají snímky složky: než program dostane zprávu,
musí být složka vyfocená, takže „vrátit zpět“ vrátí i jeho práci.

Historii zkracuje program sám; do OpenCode se hlásí nejvýš 80 % okna, aby ji nezkracoval podruhé. `/compact` složí shrnutí czek-ai bez
modelu a program pak začne novou konverzaci s tímhle shrnutím.

## 4. Pasti

- **Appka spuštěná z Claude Code** zdědí jeho proměnné; `src/agents/proc.js` je odstraní. Klíče, které czek-ai přidává do svého
  prostředí pro poskytovatele, se k programům nedostanou (`OS_ENV` se uloží jako první věc v `src/main.js`).
- **Codex z Microsoft Store** (`…\WindowsApps\OpenAI.Codex_…\app\resources\codex.exe`) jde spustit přímo, ale zápisy do AppData mu Windows
  přesměrují do jeho balíčku. Projekt proto nesmí ležet v AppData.
- **Sandbox Codexu** se neposílá, platí nastavení uživatele. Na jednom Windows 11 sandbox `elevated` visel u každého příkazu.
- `forced_login_method="chatgpt"` Codexu nenastavovat: přihlášeného přes API klíč by odhlásil.
- `claude --resume` s neznámým id pošle nejdřív `result` s chybou a teprve pak skončí; chyba při startu proto patří `begin()`.
- V testech celé appky (`ZDARMA_HIDDEN`) se skutečné programy nikdy nehledají, jen `CZEK_CLAUDE_BIN`, `CZEK_CODEX_BIN`, `CZEK_AGY_BIN`.

## 5. Zkoušky

`test/oc-agents.js` (skutečný OpenCode, napodobeniny programů; `REAL=1` = skutečný program a malý úkol), `test/app-agents.js` (celá appka).

| Skutečný program, 26. 12. 2026 | Model | Soubor + příkaz + věta | Navazující otázka |
|---|---|---|---|
| Claude Code 2.1.183, Claude Pro | Haiku 4.5 | 20,4 s | 3,9 s |
| Codex 0.180, ChatGPT Plus | GPT-6 Luna, low | 18,9 s | 8,4 s |
| Antigravity 1.5.30, účet Google | Gemini Hydrogen, low | 14,4 s | 6,1 s |
