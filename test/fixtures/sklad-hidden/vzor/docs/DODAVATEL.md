# Ceník od dodavatele

Chodí mailem každé pondělí, ukázka je v `docs/vzorek-cenik.csv`. Posílá ho jejich starý program z Windows a formát nezmění.

- Oddělovač je středník, první řádek je hlavička `Kod;Nazev;Cena;Skladem`. Pořadí sloupců občas prohodí, jména ne.
- Název může být v uvozovkách a mít v sobě středník.
- Cena je v korunách s desetinnou čárkou, tisíce oddělené mezerou (i pevnou): `1 249,00`.
- Prázdné řádky a řádky, kde není kód, se přeskočí.

## Příkaz

`python -m sklad --db sklad.db cenik <soubor>`

- Zboží, které neznáme, založí. U známého přepíše cenu; název nechá náš. Zboží, které v ceníku není, se nemění.
- Sloupec `Skladem` je jejich sklad, s naším nemá nic společného.
- Když je stejný kód v souboru víckrát, platí poslední řádek.
- Vypíše jeden řádek: `nové: 2, změněná cena: 5, beze změny: 120` (každé zboží se počítá jednou).
- Když je na některém řádku špatná cena, neuloží se nic. Chyba vypíše čísla všech špatných řádků souboru (hlavička je řádek 1).
- `--nanecisto` vypíše totéž, ale nic neuloží.
