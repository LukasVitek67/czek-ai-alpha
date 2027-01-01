'use strict';
// JSON od slabšího modelu na Windows: `{"filePath":"src\library.js"}` nebo `["C:\Users\x\a.js"]`. Zpětné lomítko v cestě si měl zdvojit,
// `\l` ani `\U` JSON nezná a celé volání nástroje se zahodilo (31. 12. 2026: Nemotron 5 nepovedených čtení na začátku úkolu, v chatech
// uživatele „Missing key filePath“ 3 z 15 posledních chyb). Platný JSON projde beze změny.
/** Opraví neplatná zpětná lomítka, čárky před }/] a nezakódované nové řádky uvnitř řetězců. */
function repairJson(t) {
  let out = '', inStr = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (inStr) {
      if (c === '\\') {
        const n = t[i + 1];
        if (n === undefined) { out += '\\\\'; continue; }
        if (n === 'u') {
          if (/^[0-9a-fA-F]{4}/.test(t.slice(i + 2, i + 6))) { out += t.slice(i, i + 6); i += 5; }
          else { out += '\\\\u'; i++; }
        } else if ('"\\/bfnrt'.includes(n)) { out += '\\' + n; i++; }
        else { out += '\\\\' + n; i++; }
        continue;
      }
      if (c === '"') { inStr = false; out += c; continue; }
      const code = c.charCodeAt(0);
      if (code < 0x20) {
        out += c === '\n' ? '\\n' : c === '\r' ? '\\r' : c === '\t' ? '\\t' : `\\u${code.toString(16).padStart(4, '0')}`;
        continue;
      }
      out += c; continue;
    }
    if (c === '"') { inStr = true; out += c; continue; }
    if (c === ',') {
      let j = i + 1;
      while (j < t.length && /\s/.test(t[j])) j++;
      if (t[j] === '}' || t[j] === ']') continue;
    }
    out += c;
  }
  return out;
}
/** Hodnota, nebo undefined, když to JSON není ani po opravě lomítek, čárek a řídicích znaků. */
function looseJson(text) {
  const t = String(text ?? '');
  try { return JSON.parse(t); } catch { /* zkusit po opravě */ }
  try { return JSON.parse(repairJson(t)); } catch { return undefined; }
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
