# Sklad

Evidence zboží pro e-shop s elektrem. Python 3.11+, jen standardní knihovna, data v SQLite.

```
python -m sklad --db sklad.db pridej ZAR-E27 "Žárovka E27" 49,90
python -m sklad --db sklad.db prijem ZAR-E27 100
python -m sklad --db sklad.db vydej ZAR-E27 3
python -m sklad --db sklad.db objednavka ZAR-E27:2 KAB-3X15:1
python -m sklad --db sklad.db odesli 1
python -m sklad --db sklad.db hledej žárovka
python -m sklad --db sklad.db inventura
```

Testy: `python -m unittest`

## Domluvy

- Peníze jsou v databázi v haléřích jako celé číslo. Převod z textu a na text dělá jen `sklad/penize.py`.
- Aktuální čas jen přes `hodiny.ted()`. Nikde jinde `datetime.now()` ani `time.time()`.
- Databáze se mění jen novým souborem v `migrace/`. Hotové migrace už běžely v provozu, neupravují se.
- Chyba pro obsluhu = `Chyba("text")`: vypíše se na stderr a program skončí kódem 1. Nikdy traceback.
- Když příkaz skončí chybou, v databázi se nesmí nic změnit.
- Každá změna chování má test a řádek nahoře v `CHANGELOG.md`.
