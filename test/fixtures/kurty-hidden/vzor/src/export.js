'use strict';
const SLOUPCE = ['Kurt', 'Začátek', 'Konec', 'Jméno', 'Typ', 'Cena', 'Stav', 'Poznámka'];

const pole = (v) => (/[;"\r\n]/.test(v) ? `"${String(v).replaceAll('"', '""')}"` : v);

function csv(seznam) {
  const radky = seznam.map((r) => [r.kurt, r.zacatek, r.konec, r.jmeno, r.typ, (r.cena / 100).toFixed(2).replace('.', ','), r.stav, r.poznamka]);
  return '\uFEFF' + [SLOUPCE, ...radky].map((r) => r.map(pole).join(';')).join('\r\n') + '\r\n';
}

module.exports = { csv };
