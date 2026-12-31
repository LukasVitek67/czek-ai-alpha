'use strict';
const { vikend, konec } = require('./cas');

// Haléře za hodinu.
const VSEDNI = 22500;
const VIKEND = 28000;
const NOVY_CENIK = '2027-02-01'; // od tohoto dne hraní
const VIKEND_NOVY = 32000;
const OSVETLENI = 4000; // přirážka za hodinu po 18:00

function minutPo18(zacatek, delka) {
  let n = 0;
  for (let i = 0; i < delka; i += 15) if (konec(zacatek, i).slice(11) >= '18:00') n += 15;
  return n;
}

const nahoru = (halere, na) => Math.ceil(Math.round(halere * 100) / 100 / na) * na;

function cena({ zacatek, delka, typ }) {
  const novy = zacatek >= NOVY_CENIK;
  const zaklad = vikend(zacatek) ? (novy ? VIKEND_NOVY : VIKEND) : VSEDNI;
  const plna = (zaklad * delka) / 60 + (OSVETLENI * minutPo18(zacatek, delka)) / 60;
  if (!novy) return Math.round(plna);
  return typ === 'student' ? nahoru(plna * 0.8, 1000) : nahoru(plna, 100);
}

const storno = (castka) => nahoru(castka / 2, 100);

module.exports = { cena, storno };
