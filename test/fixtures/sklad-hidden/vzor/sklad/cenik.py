import csv
import re

from .chyby import Chyba
from .penize import na_halere


def nacti(soubor):
    """Ceník od dodavatele (docs/DODAVATEL.md) → {kód: (název, haléře)}"""
    try:
        with open(soubor, encoding="cp1250", newline="") as f:
            ctecka = csv.DictReader(f, delimiter=";")
            polozky, spatne = {}, []
            for r in ctecka:
                kod = (r.get("Kod") or "").strip()
                if not kod:
                    continue
                try:
                    polozky[kod] = ((r.get("Nazev") or "").strip(), na_halere(re.sub(r"\s", "", r.get("Cena") or "")))
                except Chyba:
                    spatne.append(str(ctecka.line_num))
    except (OSError, UnicodeDecodeError) as e:
        raise Chyba(f"Ceník {soubor} nejde přečíst: {e}")
    if spatne:
        raise Chyba(f"Špatná cena na řádcích: {', '.join(spatne)}. Nic se neuložilo.")
    return polozky


def nahraj(db, soubor, nanecisto=False):
    nove = zmena = stejne = 0
    nase = dict(db.execute("SELECT kod, cena FROM zbozi").fetchall())
    polozky = nacti(soubor)
    db.execute("BEGIN")
    for kod, (nazev, cena) in polozky.items():
        if kod not in nase:
            nove += 1
            db.execute("INSERT INTO zbozi (kod, nazev, cena) VALUES (?, ?, ?)", (kod, nazev, cena))
        elif nase[kod] != cena:
            zmena += 1
            db.execute("UPDATE zbozi SET cena = ? WHERE kod = ?", (cena, kod))
        else:
            stejne += 1
    db.execute("ROLLBACK" if nanecisto else "COMMIT")
    return f"nové: {nove}, změněná cena: {zmena}, beze změny: {stejne}"
