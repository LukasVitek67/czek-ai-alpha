# Práce s projektem v jednom okně

Otevři v czek-ai složku projektu. Tlačítko **Agenti** nahoře nebo **Ctrl+Shift+J** zobrazí pravý panel vedle běžného chatu. Zůstaneš ve stejné aplikaci, se stejnými modely, oprávněními a rozepsanou zprávou. Šířku panelu upravíš tažením za okraj. V úzkém okně se panel rozbalí přes chat. Zavři ho křížkem nebo klávesou **Esc**.

V angličtině hledej **Agents → New run**, **Activity** a **Connections**. Příkazy najdeš přes **Ctrl+K**. Pro zobrazení samotných příkazů začni hledání znakem `>`.

## Dva pohledy na stejný problém

1. V **Agenti → Nový běh** napiš společné zadání a vyber model. **Přidat agenta** přidá další řádek. Spustit lze až 4 chaty. Každý může mít jiný model a vlastní doplňující instrukci.
   Máš v Nastavení → Předplatné zapnuté aspoň dva z programů Claude Code, Codex a Antigravity? **Porovnat moje předplatné** je připraví jedním kliknutím. Každý čerpá limity svého plánu.
2. Pro porovnání návrhů vyber **Plán**. Při souběžných úpravách použij **Tvorbu**. Aplikace vynutí oddělené pracovní kopie Gitu, pokud aspoň jeden agent může upravovat soubory.
3. Pro oddělené kopie vyber výchozí větev. Repozitář musí obsahovat aspoň jeden commit. Nové složky vzniknou vedle hlavní pracovní kopie. Nezapsané místní změny v nich nebudou.
4. Výsledky čti na kartě **Porovnat**. Přidej do zprávy odpověď, blok kódu nebo výběr více odpovědí. Do každého chatu můžeš pokračovat samostatně přes **Vedlejší chat**. **Ctrl+Enter** v něm odešle další zprávu. Když některý agent potřebuje svolení, **Povolit jednou** a **Zamítnout** najdeš přímo u jeho odpovědi. Příliš dlouhý příkaz jde povolit jen v otevřeném chatu, kde ho uvidíš celý.
5. U izolovaného běhu zvol **Zkontrolovat změny v kopii**. Rozdíly vycházejí z počátečního commitu a zahrnují i místní úpravy agenta. Vyber soubor a zkontroluj změny. **Převzít soubor** po potvrzení vytvoří nebo upraví jeden textový soubor v původním projektu. Aplikace sama nevytvoří commit ani jej neodešle.
6. Kopii, kterou už nepotřebuješ, smaž košem u odpovědi nebo v **Aktivitě**. Potvrzovací okno ukáže složku a počet změněných souborů, které zmizí. Projekt se nezmění. Pokud agent v kopii vytvořil commity, zůstanou ve své větvi.

Převzetí funguje z kořene repozitáře. Aplikace je zablokuje při místních změnách stejného souboru, u smazání, konfliktů, chráněných cest, binárních dat a zkráceného náhledu. Po změně zdroje nebo cíle během potvrzení otevři porovnání znovu. Pro složitější sloučení máš k dispozici terminál a původní větev agenta.

**Aktivita** vrací ke spuštěným úlohám, vedlejším chatům a porovnání. V levém seznamu chatů lze filtrovat podle projektu, pozornosti, nepřečtených zpráv a dalších stavů. Nabídka chatu umožňuje otevření vedle hlavního chatu, odložení i označení za vyřízený.

## Klávesnice

| Zkratka | Co otevře nebo provede |
| --- | --- |
| Ctrl+K | Chaty, složky a příkazy |
| Ctrl+Tab | Další chat |
| Ctrl+Shift+J | Agenti |
| Ctrl+Alt+E | Soubory a editor |
| Ctrl+Alt+G | Správa verzí |
| Ctrl+Alt+R | Změny a připomínky na řádcích |
| Ctrl+F | Hledání v chatu nebo v aktivním editoru |
| Ctrl+G, Ctrl+S | Přechod na řádek a uložení v editoru |
| Ctrl+Alt+P | Akce projektu |
| Ctrl+Alt+T | Úlohy |
| Ctrl+Alt+S | Uložená zadání |

## Soubory a kontrola změn

- Znak **+** v panelu **Soubory** vytvoří textový soubor nebo složku. Zadej relativní cestu. Chybějící podsložky vzniknou společně se souborem. Už existující soubor se tímto příkazem nepřepíše.
- Vyhledávej podle názvu nebo přepni na obsah. Otevři více záložek. **Přidat do zprávy** přenese cestu, čísla řádků a případný výběr. Před odesláním text vždy zkontroluj.
- Editor čte běžné textové soubory UTF-8 do 2 MiB. Přeskakuje odkazy, chráněné názvy jako `.env` a vybrané adresáře nástrojů. Tato omezení editoru neurčují oprávnění agenta ani terminálu.
- Neuložené úpravy se po krátké pauze zálohují se systémovým šifrováním. Po opětovném otevření projektu vyber **Soubory**. Obnovené záložky mají značku změny. Při změně na disku se nejprve zobrazí konflikt. **Ponechat mé změny** zachová rozepsanou verzi v editoru. Až **Uložit** ji zapíše na disk.
- Jeden projekt může mít 24 záloh v celkové velikosti do 6 MiB. Bez funkční systémové klíčenky se zálohy nezapisují. Než aplikaci zavřeš, důležitou práci vždy ulož.
- V **Změnách** lze přepnout jednotný a rozdělený pohled. Připomínky na řádcích patří do konceptu, odkud je odešleš po kontrole.

## Git a GitHub

**Správa verzí** zobrazí místní změny, historii, větve a pracovní kopie. Pokud složka nemá Git, můžeš v ní založit repozitář nebo naklonovat repozitář přes HTTPS do nové podsložky. V existujícím repozitáři najdeš klonování pod názvem větve. Adresu zadávej bez hesel a tokenů.

Připrav soubory nebo jednotlivé části běžných textových změn. Zkontroluj obsah, napiš zprávu a potvrď commit. **Pull** povoluje pouze fast-forward. Vzdálené akce používají nastavené přihlášení Gitu a vzdálený repozitář `origin`. U commitu a push se mohou spustit Git hooky.

Pokud `origin` vede na GitHub, další karty využívají přihlášené GitHub CLI (`gh`). V nich lze procházet úkoly a pull requesty, sledovat kontroly, komentovat, publikovat, hodnotit a slučovat. Zkontroluj cílový repozitář i obsah potvrzovacího okna. Bez přihlášení k GitHubu fungují místní nástroje dál.

## Příkazy, úlohy a modely

- **Akce projektu** nabízejí vnořené repozitáře, terminál a příkazy z `package.json` a [formátu t3.json](https://github.com/pingdotgg/t3code/blob/86e4c5f6/docs/user/t3-json.md). Z něj se načítají `scripts` s názvem, příkazem a případnou místní adresou náhledu, `ignoreRepositories` a `defaultThreadEnvMode`. Spuštění příkazu vyžaduje potvrzení. Automatické spouštění při vytvoření kopie nebo vyřízení chatu se nepřebírá.
- **Úlohy** provedou 1 až 12 zadání postupně v jednom novém chatu. Spouští se ručně, jednou, v pracovní dny, denně nebo každých 15 až 10 080 minut. Plánování vyžaduje spuštěnou aplikaci a dostupný model. Platí oprávnění a případné náklady daného modelu. Po chybě zkontroluj výsledek před opětovným povolením plánu.
- **Uložená zadání** uchovávají text pro jeden projekt nebo všechny projekty. Vložením do konceptu se nic neodesílá. Přílohy zůstávají v původním chatu.
- V **Agenti → Připojení** lze přidat vlastní nainstalovaný program s [ACP v1](https://agentclientprotocol.com/protocol/session-setup). Přihlas se v něm předem. Vyber pouze program, kterému důvěřuješ. Spustí se pod tvým účtem s přístupem k souborům a síti. Do argumentů nepatří žádná hesla ani klíče.

## Sdílení jednoho chatu

Sdílení je ve výchozím stavu vypnuté. V otevřeném chatu vyber dole vpravo **Sdílet chat** a dobu 15 minut, 1 hodinu nebo 4 hodiny. Po potvrzení získáš jednorázový odkaz pro jednoho čtenáře. Ten může číst nejvýše 12 posledních viditelných zpráv a nové odpovědi. Před sdílením zkontroluj jejich obsah. I běžný text může obsahovat citlivé údaje.

Posluchač je vázán na `127.0.0.1`. Pro jiné zařízení použij soukromé [místní přesměrování SSH](https://man.openbsd.org/ssh.1#L) na stejný port. Odkaz nepublikuj. Nepovoluj přístup z internetu. Čtenář může navrhnout text do konceptu. Nemá přístup k terminálu, souborům ani spouštění agentů. **Ukončit přístup** odpojí čtenáře a zruší odkaz.

## Přechod z 0.15.148

Verze 0.15.149 spouští práci v existujícím okně czek-ai. Nestahuje ani nespouští klienta či server T3 Code. Pokud je přítomná čitelná databáze staršího Studia, **Agenti → Aktivita → Dřívější historie Studia** dovoluje na vyžádání přečíst starší texty a převést vybraný kontext do konceptu. Původní databáze zůstává beze změny. Probíhající relace jiného programu se tím nepřenáší.

Rozhraní používá vlastní místní služby czek-ai. Neobsahuje hostovanou službu T3 Connect, její mobilní push oznámení ani samostatnou službu pro běh při vypnuté aplikaci.
