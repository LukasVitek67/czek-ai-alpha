import re
from decimal import Decimal

from .chyby import Chyba


def na_halere(text: str) -> int:
    """'49,90' → 4990"""
    if not re.fullmatch(r"\d+([.,]\d{1,2})?", text.strip()):
        raise Chyba(f"Cena „{text}“ není v pořádku, zapiš ji třeba jako 49,90.")
    return int(Decimal(text.strip().replace(",", ".")) * 100)


def na_text(halere: int) -> str:
    return f"{halere // 100},{halere % 100:02d}"
