from .penize import na_text
from .pohyby import rezervovano, stav


def inventura(db):
    """Řádky výpisu: kód, název, kusy, hodnota, poslední pohyb; na konci součet."""
    radky, celkem = [], 0
    stavy = dict(db.execute("SELECT kod, SUM(kusy) FROM pohyby GROUP BY kod").fetchall())
    posledni_pohyby = {r["kod"]: r for r in db.execute("SELECT kod, cas, duvod FROM pohyby ORDER BY cas, id")}
    for z in db.execute("SELECT * FROM zbozi ORDER BY nazev, kod").fetchall():
        kusy = stavy.get(z["kod"], 0)
        posledni = posledni_pohyby.get(z["kod"])
        kdy = f"{posledni['cas'][:10]} {posledni['duvod']}" if posledni else "bez pohybu"
        celkem += kusy * z["cena"]
        radky.append(f"{z['kod']}\t{z['nazev']}\t{kusy}\t{na_text(kusy * z['cena'])}\t{kdy}")
    radky.append(f"Celkem\t{na_text(celkem)}")
    return radky


def dochazi(db):
    radky = []
    for z in db.execute("SELECT * FROM zbozi WHERE minimum > 0").fetchall():
        volne = stav(db, z["kod"]) - rezervovano(db, z["kod"])
        if volne < z["minimum"]:
            radky.append((volne - z["minimum"], z["kod"], f"{z['kod']}\t{z['nazev']}\t{volne}\t{z['minimum']}\t{z['minimum'] - volne}"))
    return [r[2] for r in sorted(radky)]
