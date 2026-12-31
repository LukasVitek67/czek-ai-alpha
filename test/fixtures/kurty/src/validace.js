'use strict';
const { platny } = require('./cas');

const KURTU = 4;
const TYPY = ['dospely', 'student'];

// Vrátí českou větu o první chybě, nebo null.
function chybaVstupu(v) {
  if (!Number.isInteger(v.kurt) || v.kurt < 1 || v.kurt > KURTU) return `Kurt musí být číslo 1 až ${KURTU}.`;
  if (typeof v.zacatek !== 'string' || !platny(v.zacatek)) return 'Začátek musí být ve tvaru RRRR-MM-DDTHH:MM.';
  if (Number(v.zacatek.slice(14)) % 15) return 'Začátek musí být po čtvrthodinách.';
  if (!Number.isInteger(v.delka) || v.delka < 15 || v.delka > 240 || v.delka % 15) return 'Délka je 15 až 240 minut po čtvrthodinách.';
  if (typeof v.jmeno !== 'string' || !v.jmeno.trim()) return 'Chybí jméno.';
  if (!TYPY.includes(v.typ)) return 'Typ je dospely nebo student.';
  return null;
}

module.exports = { chybaVstupu, KURTU };
