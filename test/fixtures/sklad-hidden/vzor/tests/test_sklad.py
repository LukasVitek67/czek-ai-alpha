from sklad.chyby import Chyba

from .pomocnik import SkladTest


class Zaklad(SkladTest):
    def setUp(self):
        super().setUp()
        self.sklad("pridej", "ZAR", "Žárovka E27", "49,90")
        self.sklad("pridej", "KAB", "Kabel 3x1,5", "12")
        self.sklad("prijem", "ZAR", "10")

    def test_inventura(self):
        self.sklad("vydej", "ZAR", "3")
        radky = self.sklad("inventura")
        self.assertTrue(radky[0].startswith("KAB\tKabel 3x1,5\t0\t0,00\tbez pohybu"))
        self.assertTrue(radky[1].startswith("ZAR\tŽárovka E27\t7\t349,30\t"))
        self.assertEqual(radky[-1], "Celkem\t349,30")

    def test_objednavka(self):
        self.assertEqual(self.sklad("objednavka", "ZAR:2"), ["1"])
        self.sklad("odesli", "1")
        self.assertIn("\t8\t", self.sklad("inventura")[1])
        with self.assertRaises(Chyba):
            self.sklad("odesli", "1")

    def test_neni_skladem(self):
        with self.assertRaises(Chyba):
            self.sklad("vydej", "KAB", "1")

    def test_hledej(self):
        self.assertEqual(self.sklad("hledej", "Kabel"), ["KAB\tKabel 3x1,5\t12,00"])
