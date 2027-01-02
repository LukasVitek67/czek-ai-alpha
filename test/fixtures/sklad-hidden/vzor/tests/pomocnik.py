import tempfile
import unittest
from pathlib import Path

from sklad.__main__ import spust


class SkladTest(unittest.TestCase):
    def setUp(self):
        self._slozka = tempfile.TemporaryDirectory()
        self.addCleanup(self._slozka.cleanup)
        self.cesta = str(Path(self._slozka.name) / "sklad.db")

    def sklad(self, *argv):
        """Spustí příkaz a vrátí vypsané řádky."""
        ven = []
        spust(["--db", self.cesta, *argv], ven=lambda x: ven.append(str(x)))
        return ven
