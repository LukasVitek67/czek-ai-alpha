# Domluvené funkce

## Minimální zásoba

Ke každému zboží půjde nastavit, kolik kusů má být vždycky skladem.

- `python -m sklad --db sklad.db minimum ZAR-E27 20` nastaví minimum. 0 = nehlídat (tak je na tom všechno, dokud se minimum nenastaví). Záporné číslo je chyba.
- `python -m sklad --db sklad.db dochazi` vypíše zboží, kterého je **méně** než minimum, seřazené podle toho, kolik chybí (nejvíc nahoře), při shodě podle kódu. Řádek: `kód<tab>název<tab>skladem<tab>minimum<tab>chybí`.
- Když nic nedochází, nevypíše nic.
- Databáze v provozu se musí převést sama a o nic nepřijít.
