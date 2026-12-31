# Domluvené funkce

Tvar API je domluvený s klubem, prosím neměnit.

## Opakované rezervace

`POST /api/rezervace` přijme navíc `opakovat`: počet týdnů včetně prvního, celé číslo 2 až 52. Vznikne tolik rezervací ve stejný den a hodinu.

- Úspěch: 201 a `{ "serie": "<id>", "rezervace": [ … ] }`. Každá rezervace nese `serie` (stejné id).
- Když některý týden nejde, nevznikne **žádná**: 409 a `{ "chyba": "…", "kolize": ["2027-03-02T18:00", …] }` se začátky všech obsazených týdnů.
- `DELETE /api/serie/:id` zruší jen ty, které ještě nezačaly, a vrátí `{ "zruseno": <počet> }`. Neznámá série 404.
- Ve formuláři na stránce přibude pole `opakovat`.

## Storno poplatek

Zrušení méně než 24 hodin před začátkem stojí polovinu ceny, na celé koruny nahoru. Přesně 24 hodin a víc je zdarma.

- Zrušená rezervace nese `storno` v haléřích (zdarma = 0). Platí to i pro rušení celé série.

## Měsíční přehled

`GET /api/prehled?mesic=2027-02` → `{ "mesic": "2027-02", "rezervaci": <počet nezrušených>, "trzba": <haléře> }`. Měsíc se bere podle začátku rezervace. Tržba = ceny nezrušených + storna. Špatný měsíc 400.
