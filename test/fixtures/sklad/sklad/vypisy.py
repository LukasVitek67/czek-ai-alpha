from .penize import na_text
from .pohyby import stav


def inventura(db):
    """Řádky výpisu: kód, název, kusy, hodnota, poslední pohyb; na konci součet."""
    radky, celkem = [], 0
    for z in db.execute("SELECT * FROM zbozi ORDER BY nazev, kod").fetchall():
        kusy = stav(db, z["kod"])
        posledni = db.execute(
            "SELECT cas, duvod FROM pohyby WHERE kod = ? ORDER BY cas DESC, id DESC LIMIT 1", (z["kod"],)
        ).fetchone()
        kdy = f"{posledni['cas'][:10]} {posledni['duvod']}" if posledni else "bez pohybu"
        celkem += kusy * z["cena"]
        radky.append(f"{z['kod']}\t{z['nazev']}\t{kusy}\t{na_text(kusy * z['cena'])}\t{kdy}")
    radky.append(f"Celkem\t{na_text(celkem)}")
    return radky
