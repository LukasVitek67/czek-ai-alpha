import unicodedata

from .chyby import Chyba


def bez_hacku(text):
    return "".join(z for z in unicodedata.normalize("NFD", text) if not unicodedata.combining(z)).casefold()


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
    hledane = bez_hacku(text)
    return [z for z in db.execute("SELECT * FROM zbozi ORDER BY kod") if hledane in bez_hacku(z["nazev"]) or hledane in bez_hacku(z["kod"])]


def minimum(db, kod, kusy):
    najdi(db, kod)
    if kusy < 0:
        raise Chyba("Minimum nemůže být záporné.")
    db.execute("UPDATE zbozi SET minimum = ? WHERE kod = ?", (kusy, kod))
