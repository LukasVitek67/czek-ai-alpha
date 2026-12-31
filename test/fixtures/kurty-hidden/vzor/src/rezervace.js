'use strict';
const { randomUUID } = require('node:crypto');
const { cena, storno } = require('./ceny');
const { konec, minut, naText, plusTydny } = require('./cas');
const { chybaVstupu } = require('./validace');

class Chyba extends Error {
  constructor(stav, text, navic = {}) { super(text); this.stav = stav; this.navic = navic; }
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

  obsazeno({ kurt, zacatek, delka }, krome) {
    const do_ = konec(zacatek, delka);
    return this.db.data.rezervace.some((r) => r.id !== krome && r.stav !== 'zrusena' && r.kurt === kurt && r.zacatek < do_ && zacatek < r.konec);
  }

  pridej(vstup) {
    const v = { typ: 'dospely', delka: 60, poznamka: '', ...vstup };
    const chyba = chybaVstupu(v);
    if (chyba) throw new Chyba(400, chyba);
    if ('opakovat' in vstup) return this.pridejSerii(v);
    if (this.obsazeno(v)) throw new Chyba(409, 'Kurt je v tu dobu obsazený.');
    const r = this.zaloz(v);
    this.db.uloz();
    return r;
  }

  zaloz(v) {
    const r = {
      id: randomUUID(), kurt: v.kurt, zacatek: v.zacatek, konec: konec(v.zacatek, v.delka), delka: v.delka,
      jmeno: v.jmeno.trim(), typ: v.typ, poznamka: String(v.poznamka), cena: cena(v), stav: 'aktivni', ...(v.serie && { serie: v.serie }),
    };
    this.db.data.rezervace.push(r);
    return r;
  }

  pridejSerii({ opakovat, ...v }) {
    if (!Number.isInteger(opakovat) || opakovat < 2 || opakovat > 52) throw new Chyba(400, 'Opakovat jde 2 až 52 týdnů.');
    const serie = randomUUID();
    const vse = Array.from({ length: opakovat }, (_, i) => ({ ...v, serie, zacatek: plusTydny(v.zacatek, i) }));
    const kolize = vse.filter((x) => this.obsazeno(x)).map((x) => x.zacatek);
    if (kolize.length) throw new Chyba(409, 'Kurt je v některých týdnech obsazený.', { kolize });
    const rezervace = vse.map((x) => this.zaloz(x));
    this.db.uloz();
    return { serie, rezervace };
  }

  zrusSerii(serie) {
    const vse = this.db.data.rezervace.filter((r) => r.serie === serie);
    if (!vse.length) throw new Chyba(404, 'Taková série neexistuje.');
    const dalsi = vse.filter((r) => r.stav !== 'zrusena' && r.zacatek > naText(this.ted()));
    for (const r of dalsi) this.oznacZrusenou(r);
    this.db.uloz();
    return { zruseno: dalsi.length };
  }

  oznacZrusenou(r) {
    r.stav = 'zrusena';
    r.storno = minut(naText(this.ted()), r.zacatek) < 24 * 60 ? storno(r.cena) : 0;
  }

  prehled(mesic) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mesic || '')) throw new Chyba(400, 'Měsíc musí být ve tvaru RRRR-MM.');
    const vse = this.db.data.rezervace.filter((r) => r.zacatek.startsWith(mesic));
    const aktivni = vse.filter((r) => r.stav !== 'zrusena');
    return { mesic, rezervaci: aktivni.length, trzba: vse.reduce((s, r) => s + (r.stav === 'zrusena' ? r.storno || 0 : r.cena), 0) };
  }

  uprav(id, zmeny) {
    const r = this.najdi(id);
    if (r.stav === 'zrusena') throw new Chyba(409, 'Zrušená rezervace se nedá upravit.');
    const v = { ...r };
    for (const k of ['kurt', 'zacatek', 'delka', 'jmeno', 'typ', 'poznamka']) if (k in zmeny) v[k] = zmeny[k];
    const chyba = chybaVstupu(v);
    if (chyba) throw new Chyba(400, chyba);
    if (this.obsazeno(v, id)) throw new Chyba(409, 'Kurt je v tu dobu obsazený.');
    Object.assign(r, v, { konec: konec(v.zacatek, v.delka) });
    if (['kurt', 'zacatek', 'delka', 'typ'].some((k) => k in zmeny)) r.cena = cena(r);
    this.db.uloz();
    return r;
  }

  zrus(id) {
    const r = this.najdi(id);
    if (r.stav === 'zrusena') throw new Chyba(409, 'Rezervace už je zrušená.');
    this.oznacZrusenou(r);
    this.db.uloz();
    return r;
  }
}

module.exports = { Rezervace, Chyba };
