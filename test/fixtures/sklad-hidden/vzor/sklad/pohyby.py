from .chyby import Chyba
from .hodiny import ted
from .zbozi import najdi


def stav(db, kod):
    return db.execute("SELECT COALESCE(SUM(kusy), 0) FROM pohyby WHERE kod = ?", (kod,)).fetchone()[0]


def rezervovano(db, kod):
    return db.execute(
        "SELECT COALESCE(SUM(p.kusy), 0) FROM polozky p JOIN objednavky o ON o.id = p.objednavka WHERE p.kod = ? AND o.odeslana IS NULL",
        (kod,),
    ).fetchone()[0]


def zapis(db, kod, kusy, duvod):
    db.execute(
        "INSERT INTO pohyby (kod, kusy, cas, duvod) VALUES (?, ?, ?, ?)",
        (kod, kusy, ted().isoformat(timespec="seconds"), duvod),
    )


def prijem(db, kod, kusy):
    najdi(db, kod)
    if kusy < 1:
        raise Chyba("Počet kusů musí být aspoň 1.")
    zapis(db, kod, kusy, "příjem")


def vydej(db, kod, kusy, duvod="výdej"):
    najdi(db, kod)
    if kusy < 1:
        raise Chyba("Počet kusů musí být aspoň 1.")
    volne = stav(db, kod) - rezervovano(db, kod)
    if volne < kusy:
        raise Chyba(f"Zboží {kod}: volných je jen {max(volne, 0)} kusů.")
    zapis(db, kod, -kusy, duvod)
