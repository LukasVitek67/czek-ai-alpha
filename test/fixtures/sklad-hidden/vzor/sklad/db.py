import sqlite3
from pathlib import Path

MIGRACE = Path(__file__).resolve().parent.parent / "migrace"


def otevri(cesta: str) -> sqlite3.Connection:
    db = sqlite3.connect(cesta, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    hotovo = db.execute("PRAGMA user_version").fetchone()[0]
    for soubor in sorted(MIGRACE.glob("*.sql")):
        cislo = int(soubor.name.split("_")[0])
        if cislo > hotovo:
            db.executescript(soubor.read_text(encoding="utf-8"))
            db.execute(f"PRAGMA user_version = {cislo}")
    return db
