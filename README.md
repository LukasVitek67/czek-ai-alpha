# czek-ai · ALPHA

> [!WARNING]
> **Tohle je ALPHA verze. Není hotová, není stabilní a bude se dál měnit.**
> - Může padat, chovat se nečekaně nebo přestat fungovat po aktualizaci poskytovatelů modelů.
> - Rozhraní, nastavení i formát dat se mohou změnit bez upozornění a bez převodu starých dat.
> - Nepoužívej ji na nic důležitého bez zálohy. Agent upravuje soubory ve složce, kterou mu dáš.
> - Free modely mají limity, které se mění ze dne na den; občas prostě nic neodpoví.
> - Chyby a nápady hlas v [Issues](../../issues) – přesně kvůli tomu je repo veřejné.

**[Web s ukázkou a stažením](https://lukasvitek67.github.io/czek-ai-alpha/)**

**czek-ai** je desktopový kódovací agent (podobně jako Claude Code nebo Codex) nad **free modely** z mnoha
poskytovatelů. Vznikl pro naši třídu, když jsme přišli o placené AI nástroje. Cílem je, aby měl každý spolužák zdarma
agenta, který umí opravdu pracovat na kódu – a aby ho celá třída mohla společně vylepšovat.

## Jak to funguje

- **Agent** je [OpenCode](https://opencode.ai), **směrování mezi modely** dělá [OmniRoute](https://github.com/diegosouzapw/OmniRoute).
  czek-ai oboje samo nainstaluje, nastaví a spustí (Windows).
- **Tierlisty** (Max, High, …) skládají free modely podle síly. Pořadí se řídí **měřením na skutečných úlohách**
  (`src/evidence.js`, `src/model-evidence.json`), ne názvem modelu.
- **Závod modelů** (`src/race.js`): krok agenta jde nejdřív vedoucímu modelu; když mlčí nebo vypadne, hned nastoupí další.
- **Kontrola zdraví**: modely, které zrovna nefungují (vyčerpaný limit, výpadek), jdou z čela pořadí pryč dřív, než na
  ně agent narazí.
- **Claude Code, Codex a Antigravity v jednom chatu**: máš-li Claude Pro/Max, ChatGPT Plus/Pro nebo účet Google, přihlásíš se v Nastavení → Předplatné (program se umí i nainstalovat)
  a vybereš u zprávy. Pracuje oficiální program z tvého počítače na limity tvého plánu, ne na placené API. Uprostřed chatu jde přejít k jinému.
  Tlačítko s jeho jménem nahoře otevře původní program dole v okně a pokračuje ve stejné konverzaci. Řekneš-li si Claudovi o artifact, otevře se samo a
  udělá skutečný artifact na claude.ai, i 3D model; jeho stránka se ukáže vedle chatu.
- **Výběr modelu**: vlevo ikony služeb (czek-ai, Claude, ChatGPT, Gemini), vedle jen hlavní modely a jejich effort (Auto ho volí podle úkolu). U czek-ai jsou jen tiery,
  jednotlivé modely ukáže Podrobný výběr. Nepřipojené předplatné zapneš rovnou odsud.
- **Nápověda s obrázky a help chat** (F1): krátké návody s číslovanými kroky přímo na snímcích appky. Napiš, co potřebuješ, a levný model
  poradí, ukáže fotku a odkáže na správnou stránku. Tlačítko **Ukázat v appce** tě tam rovnou přenese.
- **Nastavení krok za krokem**: při prvním spuštění projdeš jazyk, klíče k modelům zdarma (Gemini, OpenRouter, NVIDIA, Z.ai),
  předplatné, oprávnění agenta, zálohu a zkoušku. Dokud není hotové, připomíná se nad polem zprávy.
- **Pojistky proti smyčkám** v OpenCode jsou plugin `src/guard/`.

## Klíče – přečti si, než začneš

- **Každý si zakládá vlastní free klíče.** Služby bez klíče mají limit na IP adresu a ve škole ho sdílí celá třída,
  takže bez vlastních klíčů appka skoro nefunguje.
- **Klíče nikdy nesdílej a nikdy je nedávej do repozitáře, issue, screenshotu ani chatu.** Appka je ukládá šifrovaně
  u tebe v počítači.
- Když klíč omylem unikne: **hned ho u poskytovatele zruš a vytvoř nový.** Smazání z gitu nestačí.

## Stažení (Windows)

**[⬇ Stáhnout instalátor z Releases](https://github.com/LukasVitek67/czek-ai-alpha/releases/latest)** – `czek-ai-…-setup.exe`
(doporučeno, bez práv správce) nebo přenosné `…-portable.exe`. Je to ALPHA a exe není podepsané, takže SmartScreen:
*Další informace → Přesto spustit*.

## Práce s chaty

- **Ctrl+K** vyhledá chat, složku nebo příkaz. Pro příkazy začni znakem `>`. Připnuté chaty zůstanou nahoře. **Ctrl+Tab** přepne na další chat.
- **Fronta** během práce agenta zařadí další zprávy k aktuálnímu chatu. Můžeš změnit pořadí, zprávu upravit nebo odebrat a frontu pozastavit. Tlačítko **Fronta** přepíná na okamžité odesílání. Automatické odesílání pokračuje v otevřeném chatu.
- **Ctrl+F** prohledá historii chatu. U konkrétního zadání vyber **Vytvořit větev chatu**. Nový chat převezme historii po vybranou odpověď. Oba chaty pracují se stejnými soubory.
- **Ctrl+Alt+R** otevře změny za celý chat, zadání nebo pracovní složku. Klikni na řádek, ulož připomínku a zvol **Vložit do zprávy**. Zprávu odešleš až po kontrole.
- V **Prohlížeči** vyber telefon, tablet nebo počítač. Náhled můžeš otočit. **Vybrat prvek** vloží po potvrzení do rozepsané zprávy CSS selektor, rozměry a polohu.
- **Pracovní kopie Gitu (worktrees)** u tlačítka nového chatu vytvoří vedle projektu samostatnou složku pro novou větev, takže víc agentů může pracovat souběžně bez přepisování rozdělaných souborů.
- **Agenti (Ctrl+Shift+J)** spustí 1 až 4 běžné chaty přímo vedle tvé zprávy. Každý může mít jiný model a instrukce. Pro souběžné úpravy dostane každý vlastní větev a pracovní složku. Výsledky porovnáš vedle zadání a vybrané části přidáš do konceptu. Připojit můžeš i vlastní program ACP v1.
- **Soubory (Ctrl+Alt+E)** umí hledat v názvech i obsahu, otevřít několik textových souborů, předat výběr do chatu a uložit změny přes Ctrl+S. Při souběžné úpravě se nejdřív zobrazí verze na disku.
- **Správa verzí (Ctrl+Alt+G)** ukazuje rozdíly, připravené soubory, historii a větve. U GitHubu lze přes přihlášené GitHub CLI pracovat s úkoly a pull requesty. Odeslání a sloučení vyžadují potvrzení.
- **Úlohy (Ctrl+Alt+T)** uloží posloupnost zadání. Spouští se ručně, jednou, v pracovní dny, každý den nebo po intervalu při otevřené aplikaci. Každý běh dostane samostatný chat. Plány a zadání chrání systémová klíčenka.
- **Akce projektu (Ctrl+Alt+P)** zobrazí vnořené repozitáře a příkazy z `package.json` a `t3.json`. Příkazy se spouštějí po potvrzení.
- **Uložená zadání (Ctrl+Alt+S)** vloží uložený text do zprávy nebo do zadání pro více agentů.
- **Sdílet chat** na spodním konci pravé lišty dočasně zpřístupní jeden chat jednomu čtenáři přes místní odkaz. Návrhy zpráv zkontroluješ před vložením do konceptu.

[Práce v jednom okně, obnova souborů, převzetí změn a omezení](docs/WORKBENCH.md)

## Stažení (Linux x64, od 0.15.42)

Z [Releases](https://github.com/LukasVitek67/czek-ai-alpha/releases) (nejnovější linuxové balíčky: [v0.15.47-alpha](https://github.com/LukasVitek67/czek-ai-alpha/releases/tag/v0.15.47-alpha)):

- **Ubuntu / Debian:** `czek-ai-…-linux-amd64.deb` → `sudo apt install ./czek-ai-…-linux-amd64.deb`, pak czek-ai v menu aplikací.
- **Jakékoli distro bez instalace:** `czek-ai-…-linux-x64.tar.gz` → rozbal a spusť `./czek-ai`.
- **AppImage:** `czek-ai-…-linux-x86_64.AppImage` → `chmod +x` a spusť. Od 0.15.44 nepotřebuje `libfuse2` (starší AppImage na
  Ubuntu 24.04+ bez něj nenaběhly).

První start si sám stáhne Node.js, OpenCode a OmniRoute do tvého profilu (bez sudo, ~2–3 min). Bash a git bere ze systému.

## Ze zdrojáků (Windows)

Potřebuješ [Node.js](https://nodejs.org) 22+ a [Git](https://git-scm.com).

```bash
git clone https://github.com/LukasVitek67/czek-ai-alpha.git
cd czek-ai-alpha
npm ci
npm start              # spustí appku ze zdrojáků
npm run dist           # sestaví přenosné czek-ai.exe do dist/
npm run dist:setup     # instalátor bez práv správce
```

Při prvním spuštění si appka stáhne OpenCode, Git Bash a OmniRoute (několik minut, OmniRoute má ~2,6 GB). Pro celou
třídu jde připravit jedno stažení: `czek-ai.exe --priprav-tridu` (viz `share/PRECTI.txt`).

## Jak se zapojit

Vylepšovat appku můžeš ty, já i učitel – klidně s pomocí AI asistenta. Jak na to, je v
**[CONTRIBUTING.md](CONTRIBUTING.md)**; pravidla pro AI asistenty (Claude Code apod.) v [CLAUDE.md](CLAUDE.md).

## Stav projektu

- Poctivé hodnocení po oblastech s čísly z měření: [docs/SCORECARD.md](docs/SCORECARD.md).
- Technický přehled všech funkcí: [docs/TECHNICKY-PREHLED.md](docs/TECHNICKY-PREHLED.md).
- Ověřeno hlavně na Windows (cílová platforma). Linux: sestavené balíčky ověřené na čistém Ubuntu 26.04 (první start, instalace, okno agenta), skutečné používání zatím málo. Mac neověřen.

### Známé problémy alpha verze

- První start na čistém PC trvá minuty (instalace OmniRoute); další starty jsou rychlé.
- Nabídka free modelů u poskytovatelů se mění; měření se proto pravidelně opakují.
- Některé texty a hlášky jsou zatím jen česky.
- Console často hlásí error, ale není to vždy pravda

## Licence

MIT (viz [LICENSE](LICENSE)). Skills ve složce `skills/` mají vlastní licence. OpenCode a OmniRoute se stahují z jejich
oficiálních zdrojů a mají svoje licence.

Převzaté postupy a jejich licence: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
