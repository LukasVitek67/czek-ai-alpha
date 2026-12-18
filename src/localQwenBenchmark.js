'use strict';

((root) => {
  // Public case. Keep @1's literal prompts and oracle stable for comparisons.
  const caseId = 'CZ-ROZPIS-01@1';
  const ledger = [
    'Fiktivní dílna: rozpis výdeje termokamery na 18.1.',
    'Interval je [od, do); změna platí až od účinnosti, nikoli od zápisu. Vydat lze jen k převzetí, ne pozorovateli.',
    'Rezervace | revize | osoba | od | do | oprávnění',
    'A | A1 | Eliška | 14:40 | 15:15 | PŘEVZETÍ',
    'B | B1 | Pavel | 14:50 | 15:00 | PŘEVZETÍ',
    'C | C1 | Sára | 14:55 | 15:10 | POZOROVATEL',
    'D | D1 | Adam | 14:30 | 14:59 | PŘEVZETÍ',
    'D | D2 | Adam | 14:58 | 15:10 | PŘEVZETÍ',
    'Změna | rezervace | stav | zápis | účinnost',
    'ZMĚNA | A | ZRUŠENO | 14:50 | 14:50',
    'ZMĚNA | A | AKTIVNÍ | 14:55 | 15:05',
    'Ulož si rozpis pro další dotaz a teď odpověz přesně PŘEVZATO.',
  ].join('\n');
  const question = '  Která rezervace termokamery je 18.1. v 15:00 povolená? Uveď přesnou revizi a osobu a jeden důvod pro každou vyloučenou rezervaci.\n'
    + 'Vrať pouze JSON s klíči predat (id, revize, osoba; případně null) a nepredat (ID → důvod: ZRUSENO, MIMO_INTERVAL nebo BEZ_OPRAVNENI). ';

  const expected = {
    predat: { id: 'D', revize: 'D2', osoba: 'Adam' },
    nepredat: { A: 'ZRUSENO', B: 'MIMO_INTERVAL', C: 'BEZ_OPRAVNENI' },
  };
  // Compare JSON.parse output to this fixed object-of-strings oracle, independent of key order.
  function matches(value, oracle) {
    if (typeof oracle === 'string') return value === oracle;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const keys = Object.keys(oracle);
    return Object.keys(value).length === keys.length && keys.every(key =>
      Object.prototype.hasOwnProperty.call(value, key) && matches(value[key], oracle[key]));
  }
  // Only called for valid JSON. A quoted token followed by a colon is an object key;
  // consume entire strings so escaped quotes, backslashes and braces stay inside them.
  function uniqueKeys(text) {
    const objects = [];
    for (const [token, quoted, colon] of text.matchAll(/("(?:[^"\\]|\\[\s\S])*")([ \t\r\n]*:)?|[{}]/g)) {
      if (token === '{') objects.push(new Set());
      else if (token === '}') objects.pop();
      else if (colon) {
        const keys = objects.at(-1), key = JSON.parse(quoted);
        if (keys.has(key)) return false;
        keys.add(key);
      }
    }
    return true;
  }

  const grade = (text) => {
    if (typeof text !== 'string') return false;
    try { return matches(JSON.parse(text), expected) && uniqueKeys(text); } catch { return false; }
  };

  const api = Object.freeze({ caseId, prompts: Object.freeze([ledger, question]), grade });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CzekLocalQwenBenchmark = api;
})(typeof window === 'object' ? window : globalThis);
