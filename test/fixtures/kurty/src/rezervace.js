'use strict';
const { randomUUID } = require('node:crypto');
const { cena } = require('./ceny');
const { konec } = require('./cas');
const { chybaVstupu } = require('./validace');

class Chyba extends Error {
  constructor(stav, text) { super(text); this.stav = stav; }
}

class Rezervace {
  constructor(db, ted) { this.db = db; this.ted = ted; }

  seznam({ den }) {
    return this.db.data.rezervace
      .filter((r) => !den || r.zacatek.startsWith(den))
      .sort((a, b) => (a.zacatek < b.zacatek ? -1 : a.zacatek > b.zacatek ? 1 : a.kurt - b.kurt));
  }

  najdi(id) {
    const r = this.db.data.rezervace.find((x) => x.id === id);
    if (!r) throw new Chyba(404, 'Taková rezervace neexistuje.');
    return r;
  }

  obsazeno({ kurt, zacatek }) {
    return this.db.data.rezervace.some((r) => r.kurt === kurt && r.zacatek === zacatek);
  }

  pridej(vstup) {
    const v = { typ: 'dospely', delka: 60, poznamka: '', ...vstup };
    const chyba = chybaVstupu(v);
    if (chyba) throw new Chyba(400, chyba);
    if (this.obsazeno(v)) throw new Chyba(409, 'Kurt je v tu dobu obsazený.');
    const r = {
      id: randomUUID(), kurt: v.kurt, zacatek: v.zacatek, konec: konec(v.zacatek, v.delka), delka: v.delka,
      jmeno: v.jmeno.trim(), typ: v.typ, poznamka: String(v.poznamka), cena: cena(v), stav: 'aktivni',
    };
    this.db.data.rezervace.push(r);
    this.db.uloz();
    return r;
  }

  uprav(id, zmeny) {
    const r = this.najdi(id);
    if (r.stav === 'zrusena') throw new Chyba(409, 'Zrušená rezervace se nedá upravit.');
    const v = { ...r };
    for (const k of ['kurt', 'zacatek', 'delka', 'jmeno', 'typ', 'poznamka']) if (k in zmeny) v[k] = zmeny[k];
    const chyba = chybaVstupu(v);
    if (chyba) throw new Chyba(400, chyba);
    Object.assign(r, v, { konec: konec(v.zacatek, v.delka) });
    if (['kurt', 'zacatek', 'delka', 'typ'].some((k) => k in zmeny)) r.cena = cena(r);
    this.db.uloz();
    return r;
  }

  zrus(id) {
    const r = this.najdi(id);
    if (r.stav === 'zrusena') throw new Chyba(409, 'Rezervace už je zrušená.');
    r.stav = 'zrusena';
    this.db.uloz();
    return r;
  }
}

module.exports = { Rezervace, Chyba };
