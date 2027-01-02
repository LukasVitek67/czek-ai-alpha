import os
from datetime import datetime


def ted() -> datetime:
    """Aktuální čas; testy ho nastaví proměnnou SKLAD_TED."""
    nastaveny = os.environ.get("SKLAD_TED")
    return datetime.fromisoformat(nastaveny) if nastaveny else datetime.now()
