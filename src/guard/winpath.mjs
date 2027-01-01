// Cesta z Windows bez uvozovek v příkazu pro bash: `cd C:\Users\x\projekt && npm test`. Bash zpětná lomítka spolkne, z cesty je
// `C:Usersxprojekt` a krok propadne pokaždé. Rodina Nemotron takhle začínala 7 % příkazů (31. 12. 2026: 17 z 233). Mění se jen to, co
// by v bashi nefungovalo nikdy: slovo mimo uvozovky s písmenem disku, nebo relativní cesta, která po převodu opravdu existuje.
// CZEK_WINPATH=0 vypne.
import fs from 'node:fs';
import path from 'node:path';

const DRIVE = /^([A-Za-z]:)\\(?!\\)[^\\]/, REL = /^\.{0,2}[\w.@+-]*(?:\\[\w.@+-]+)+\\?$/, END = /[\s|&;<>()]/;
const quote = (p) => (/^[\w./:@+~-]+$/.test(p) ? p : `"${p}"`);
const exists = (p) => { try { return fs.existsSync(p); } catch { return false; } };

/** Nejdelší existující cesta s mezerami od pozice `from` po konec příkazu (třeba `node C:\muj projekt\a.js --flag`). */
function expandSpacedPath(chunk, base) {
  if (exists(base)) return null;
  const rest = /^[^|&;<>()"'\n]*/.exec(chunk)[0].trimEnd();
  if (rest.length <= base.length) return null;
  for (let cut = rest.length; cut > base.length; cut = rest.lastIndexOf(' ', cut - 1)) {
    const cand = rest.slice(0, cut).trimEnd();
    if (cand.length > base.length && exists(cand)) return cand;
    if (cut <= 0) break;
  }
  return null;
}

/** Příkaz s opravenými cestami, nebo null, když není co opravit. */
export function fixWinPaths(command, cwd = process.cwd()) {
  const c = String(command ?? ''); if (!c.includes('\\') || process.env.CZEK_WINPATH === '0') return null;
  const stop = c.search(/<<-?\s*['"]?\w/), limit = stop < 0 ? c.length : stop; // obsah heredocu se nemění
  let out = '', i = 0, changed = false;
  while (i < limit) {
    const ch = c[i];
    if (ch === "'") { const e = c.indexOf("'", i + 1), to = e < 0 ? limit : e + 1; out += c.slice(i, to); i = to; continue; }
    if (ch === '"') { let e = i + 1; while (e < limit && c[e] !== '"') e += c[e] === '\\' ? 2 : 1; out += c.slice(i, e + 1); i = e + 1; continue; }
    if (END.test(ch)) { out += ch; i++; continue; }
    let e = i; while (e < limit && !END.test(c[e]) && c[e] !== '"' && c[e] !== "'") e++;
    let word = c.slice(i, e); const joined = c[e] === '"' || c[e] === "'"; // slovo pokračuje v uvozovkách → nechat
    const eq = /^[\w-]+=/.exec(word)?.[0] || '', w = word.slice(eq.length);
    if (!joined && !w.includes('\\\\') && DRIVE.test(w)) {
      let full = w; // cesta s mezerou v jakémkoli příkazu (`cd`, `node`, `cat`, `git -C`…), jen když opravdu existuje
      const wide = expandSpacedPath(c.slice(i + eq.length, limit), w);
      if (wide) { full = wide; e = i + eq.length + wide.length; }
      word = eq + quote(full.replace(/\\/g, '/')); changed = true;
    } else if (!joined && REL.test(w) && exists(path.resolve(cwd, w.replace(/\\/g, '/')))) { word = eq + quote(w.replace(/\\/g, '/')); changed = true; }
    out += word; i = Math.max(e, i + 1);
  }
  return changed ? out + c.slice(limit) : null;
}
