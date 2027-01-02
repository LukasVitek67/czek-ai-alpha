from .chyby import Chyba
from .hodiny import ted
from .pohyby import zapis
from .zbozi import najdi


def vytvor(db, polozky):
    """polozky = [(kod, kusy), …] → číslo objednávky"""
    for kod, kusy in polozky:
        najdi(db, kod)
        if kusy < 1:
            raise Chyba("Počet kusů musí být aspoň 1.")
    cislo = db.execute("INSERT INTO objednavky (vytvorena) VALUES (?)", (ted().isoformat(timespec="seconds"),)).lastrowid
    for kod, kusy in polozky:
        db.execute("INSERT INTO polozky (objednavka, kod, kusy) VALUES (?, ?, ?)", (cislo, kod, kusy))
    return cislo


def odesli(db, cislo):
    objednavka = db.execute("SELECT * FROM objednavky WHERE id = ?", (cislo,)).fetchone()
    if not objednavka:
        raise Chyba(f"Objednávku {cislo} neznám.")
    if objednavka["odeslana"]:
        raise Chyba(f"Objednávka {cislo} už odešla.")
    for polozka in db.execute("SELECT kod, kusy FROM polozky WHERE objednavka = ?", (cislo,)).fetchall():
        zapis(db, polozka["kod"], -polozka["kusy"], f"objednávka {cislo}")
    db.execute("UPDATE objednavky SET odeslana = ? WHERE id = ?", (ted().isoformat(timespec="seconds"), cislo))
