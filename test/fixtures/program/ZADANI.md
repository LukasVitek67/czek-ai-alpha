# Souhrn faktur

Program `souhrn.mjs` (Node.js, bez knihoven) přečte export z účetnictví a vypíše souhrn po měsících a kategoriích.

    node souhrn.mjs faktury.csv

Na výstup napíše jen JSON:

```json
{
  "mesice": [
    { "mesic": "2026-11", "celkem": 100.5, "kategorie": { "Služby": 80, "Zboží": 20.5 } }
  ],
  "celkem": 100.5,
  "pocet": 3
}
```

- Měsíce jsou seřazené od nejstaršího, částky jsou čísla v Kč zaokrouhlená na haléře.
- Řádek bez kategorie patří do `Ostatní`.
- `pocet` je počet faktur.
- Když soubor neexistuje, program napíše chybu na stderr a skončí s kódem 1.
