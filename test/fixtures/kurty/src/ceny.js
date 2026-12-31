'use strict';
const { vikend, konec } = require('./cas');

// Haléře za hodinu.
const VSEDNI = 22500;
const VIKEND = 28000;
const OSVETLENI = 4000; // přirážka za hodinu po 18:00

function minutPo18(zacatek, delka) {
  let n = 0;
  for (let i = 0; i < delka; i += 15) if (konec(zacatek, i).slice(11) >= '18:00') n += 15;
  return n;
}

function cena({ zacatek, delka }) {
  const zaklad = vikend(zacatek) ? VIKEND : VSEDNI;
  return Math.round((zaklad * delka) / 60 + (OSVETLENI * minutPo18(zacatek, delka)) / 60);
}

module.exports = { cena };
