import argparse
import sys

from . import db as databaze
from . import objednavky, pohyby, vypisy, zbozi
from .chyby import Chyba
from .penize import na_halere, na_text


def polozka(text):
    kod, _, kusy = text.rpartition(":")
    if not kod or not kusy.isdigit():
        raise Chyba(f"Položku „{text}“ zapiš jako KÓD:KUSY.")
    return kod, int(kusy)


def parser():
    p = argparse.ArgumentParser(prog="sklad")
    p.add_argument("--db", default="sklad.db")
    s = p.add_subparsers(dest="prikaz", required=True)
    a = s.add_parser("pridej", help="nové zboží")
    a.add_argument("kod"), a.add_argument("nazev"), a.add_argument("cena")
    for jmeno, popis in (("prijem", "příjem na sklad"), ("vydej", "výdej ze skladu")):
        a = s.add_parser(jmeno, help=popis)
        a.add_argument("kod"), a.add_argument("kusy", type=int)
    a = s.add_parser("objednavka", help="nová objednávka")
    a.add_argument("polozky", nargs="+", metavar="KÓD:KUSY")
    a = s.add_parser("odesli", help="odeslat objednávku")
    a.add_argument("cislo", type=int)
    a = s.add_parser("hledej", help="hledat zboží")
    a.add_argument("text")
    s.add_parser("inventura", help="stav skladu")
    return p


def spust(argv, ven=print):
    a = parser().parse_args(argv)
    db = databaze.otevri(a.db)
    try:
        if a.prikaz == "pridej":
            zbozi.pridej(db, a.kod, a.nazev, na_halere(a.cena))
        elif a.prikaz == "prijem":
            pohyby.prijem(db, a.kod, a.kusy)
        elif a.prikaz == "vydej":
            pohyby.vydej(db, a.kod, a.kusy)
        elif a.prikaz == "objednavka":
            ven(objednavky.vytvor(db, [polozka(x) for x in a.polozky]))
        elif a.prikaz == "odesli":
            objednavky.odesli(db, a.cislo)
        elif a.prikaz == "hledej":
            for z in zbozi.hledej(db, a.text):
                ven(f"{z['kod']}\t{z['nazev']}\t{na_text(z['cena'])}")
        elif a.prikaz == "inventura":
            for radek in vypisy.inventura(db):
                ven(radek)
    finally:
        db.close()


def main():
    for proud in (sys.stdout, sys.stderr):
        proud.reconfigure(encoding="utf-8")
    try:
        spust(sys.argv[1:])
    except Chyba as e:
        print(e, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
