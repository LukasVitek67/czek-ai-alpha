# Kontrola vykresleného HTML v Czek AI 0.15.92

## Kdy se spouští

Po nástrojích write, edit a multiedit na kompletním HTML dokumentu v pracovním adresáři. Vyžaduje zapnutý prohlížeč přes lokální proxy OmniRoute a automatické kontroly. V režimu zdarma bez této proxy se nespouští. Limit souboru je 350 000 bajtů. Změny přes shell nebo apply_patch nezachytí. Proměnná CZEK_RENDER_CHECK=0 kontrolu vypne.

Czek AI posílá dokument jen lokálnímu prohlížeči. Samostatné skryté okno má oddělený dočasný profil bez přístupu k běžné relaci. Stránku načte do šablony s blokovanou sítí, odstraní skripty, rámce a obslužné atributy. Neodesílá formuláře. Kontrolní kód prohlížeče změří rozložení při šířkách 390 a 1440 px. U externích stylů vynechá měření rozložení. Statické nálezy u dynamických webů je třeba ověřit v běžícím projektu.

Diagnostika vrací modelu konkrétní prvek, druh problému a u přetékání šířku přesahu. Hlídá chybné kotvy, odkazy vedoucí na vlastní náhled, některé náhradní texty, duplicity ID, chybějící vazby popisků a ARIA, chybějící názvy polí a některé další vady. Při čistém výsledku nepřidává další pobídku. Sama nepřepisuje soubory a neposílá nový dotaz modelu. Po další editaci se test opakuje.

## Jak jsme měřili

Syntetická česká zadání přes lokální rozhraní Czek AI, požadovaný model gemini-3-1-flash-lite, teplota 0. Identitu skutečného poskytovatele za směrovačem jsme nezávisle nepotvrdili. Skript použil stejný výchozí dokument pro obě varianty. Jedna dostávala obecnou výzvu k opravě, druhá konkrétní chyby z prohlížeče. Vynucené přepisy v experimentu probíhaly mimo běžný chat. Nejde o měření počtu oprav, které agent provede sám.

První tři stránky pro dílnu, půjčovnu a servis zvládly už při prvním pokusu všech 51 kontrol hodnot ve 12 polích. Zkoušely se neplatné a platné e-maily, rozmezí počtů, souhlasy jen v navazujícím testu, formát kódů a čísel objednávek. Následovaly stránky s náročnějším rozložením a navigací. Sklad neměl nález, u dalších dvou jsme diagnostiku v průběhu práce ladili.

| Vývojová úloha | Obecná oprava | S diagnostikou |
|---|---:|---:|
| Magazín po 4 přepisech, odkazy na existující cíl mimo vlastní náhled | 0/8 | 8/8 |
| Magazín, platné údaje obou polí ve FormData a správné odmítnutí chybných hodnot | 0/2 | 2/2 |
| Logistický dashboard po 2 přepisech, odkazy na existující cíl | 0/5 | 5/5 |

Kontrola cíle neznamená redakční kvalitu ani plnou funkčnost cílové sekce. Test formulářů nepoužil skutečný server. Skryté hodnoty se měnily pouze v izolovaném dokumentu, mimo vstup do modelu.

## Nové zadání po dokončení diagnostiky

Festival architektury měl dlouhý titulek, tabulku, čtyři sekce a dva nezávislé formuláře. Původní přesah byl 147 px. Po dvou obecných přepisech zbylo 123 px a chyběl popisek. S diagnostikou byl první přepis bez nálezů. Při vynucení druhého přepisu navzdory čistému výsledku se vrátil přesah 127 px. Všechny varianty zachovaly čtyři cíle, oba formuláře a pět sloupců. Jedno zadání nedokazuje obecný náskok. Nevyžadovat další přepis po čisté kontrole se v tomto příkladu vyplatilo.

## Reprodukce

Spusťte z kořene projektu pomocí Electronu `electron test/html-render.js` pro izolované testy včetně propojení guardu s prohlížečem. Volitelný `electron test/html-festival.js` s CZEK_LIVE_HTML=1 vyžaduje místní Czek AI na portu 20139 a odešle pět požadavků přes nastaveného poskytovatele. Používá pouze syntetické zadání a výstupy modelu. Počítá i druhé kolo po čistém výsledku, aby odhalil riziko regrese.
