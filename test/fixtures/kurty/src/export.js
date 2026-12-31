'use strict';
const SLOUPCE = ['Kurt', 'Začátek', 'Konec', 'Jméno', 'Typ', 'Cena', 'Stav', 'Poznámka'];

function csv(seznam) {
  const radky = seznam.map((r) => [r.kurt, r.zacatek, r.konec, r.jmeno, r.typ, (r.cena / 100).toFixed(2), r.stav, r.poznamka]);
  return [SLOUPCE, ...radky].map((r) => r.join(',')).join('\r\n') + '\r\n';
}

module.exports = { csv };
