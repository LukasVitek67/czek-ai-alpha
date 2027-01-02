from .chyby import Chyba


def najdi(db, kod):
    radek = db.execute("SELECT * FROM zbozi WHERE kod = ?", (kod,)).fetchone()
    if not radek:
        raise Chyba(f"Zboží {kod} neznám.")
    return radek


def pridej(db, kod, nazev, cena):
    if db.execute("SELECT 1 FROM zbozi WHERE kod = ?", (kod,)).fetchone():
        raise Chyba(f"Zboží {kod} už existuje.")
    db.execute("INSERT INTO zbozi (kod, nazev, cena) VALUES (?, ?, ?)", (kod, nazev, cena))


def hledej(db, text):
    return db.execute(
        "SELECT * FROM zbozi WHERE nazev LIKE ? OR kod LIKE ? ORDER BY kod",
        (f"%{text}%", f"%{text}%"),
    ).fetchall()
