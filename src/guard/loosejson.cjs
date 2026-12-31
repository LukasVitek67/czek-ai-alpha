'use strict';
// JSON od slabšího modelu na Windows: `{"filePath":"src\library.js"}` nebo `["C:\Users\x\a.js"]`. Zpětné lomítko v cestě si měl zdvojit,
// `\l` ani `\U` JSON nezná a celé volání nástroje se zahodilo (31. 12. 2026: Nemotron 5 nepovedených čtení na začátku úkolu, v chatech
// uživatele „Missing key filePath“ 3 z 15 posledních chyb). Platný JSON projde beze změny.
/** Hodnota, nebo undefined, když to JSON není ani po opravě lomítek. */
function looseJson(text) {
  const t = String(text ?? '');
  try { return JSON.parse(t); } catch { /* zkusit s opravenými lomítky */ }
  try { return JSON.parse(t.replace(/\\\\|\\(?:u(?![0-9a-fA-F]{4})|(?!["\\/bfnrtu]))/g, (m) => (m === '\\\\' ? m : '\\' + m))); } catch { return undefined; }
}
const BACK = { '\b': '\\b', '\f': '\\f', '\n': '\\n', '\r': '\\r', '\t': '\\t' };
/** Cesta, ve které JSON přečetl `\t` nebo `\n` jako tabulátor a nový řádek (`C:\temp\new.js`), zpátky. */
const pathBack = (p) => (typeof p === 'string' ? p.replace(/[\b\f\n\r\t]/g, (c) => BACK[c]) : p);
/** Seznam cest poslaný jako text: platný i skoro platný JSON, `[a.js, b.js]` bez uvozovek i obyčejný výčet. null = není to pole v hranatých závorkách. */
function looseList(text) {
  const t = String(text ?? '').trim(); if (!t.startsWith('[')) return null;
  const j = looseJson(t); if (Array.isArray(j)) return j.map(pathBack);
  return t.slice(1).replace(/\]\s*$/, '').split(/,\s*(?=["'`]|[A-Za-z]:[\\/]|[\w.@\\/-]+\.\w)|\r?\n/).map((s) => s.trim().replace(/^["'`]+|["'`,]+$/g, '').trim()).filter(Boolean);
}
module.exports = { looseJson, looseList, pathBack };
