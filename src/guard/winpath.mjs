// Cesta z Windows bez uvozovek v příkazu pro bash: `cd C:\Users\x\projekt && npm test`. Bash zpětná lomítka spolkne, z cesty je
// `C:Usersxprojekt` a krok propadne pokaždé. Rodina Nemotron takhle začínala 7 % příkazů (31. 12. 2026: 17 z 233). Mění se jen to, co
// by v bashi nefungovalo nikdy: slovo mimo uvozovky s písmenem disku, nebo relativní cesta, která po převodu opravdu existuje.
// CZEK_WINPATH=0 vypne.
import fs from 'node:fs';
import os from 'node:os';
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

// `/tmp` je v Git Bashi na Windows složka TEMP uživatele. Jako argument programu ji bash přeloží, uvnitř kódu (`python -c "…open('/tmp/a.db')"`) ne, a tam
// znamená C:\\tmp: dva různé soubory stejného jména. Nemotron Ultra nad tím 2. 1. 2027 strávil přes 40 kroků ze 183; v chatech uživatele 34 takových příkazů.
let temp; const TEMP = () => (temp ??= (() => { let t = os.tmpdir(); try { t = fs.realpathSync.native(t); } catch { /* zůstane krátká */ } return t.replace(/\\/g, '/').replace(/\/$/, ''); })());
const LANG = String.raw`(?:python[\d.]*|py|node|bun|deno|ruby|perl|php)(?:\.exe)?["']?`, INLINE = new RegExp(String.raw`(?<![\w.-])${LANG}(?:\s+-[\w=.-]+(?:\s+[\w.:/=]+)?)*?\s+(?:-c|-e|-p|-r|--eval|--print|eval)\s+(?=["'])`, 'g'), HERE = new RegExp(String.raw`(?<![\w.-])${LANG}(?:\s+-[\w=.-]*)*\s*<<-?\s*(["']?)(\w+)\1[^\n]*\n`, 'g');
const AWAY = /(?<![\w./-])(?:ssh|docker|podman|wsl|kubectl|adb|vagrant)(?:\.exe)?\s/, IN_CODE = /(?<![\w.:/\\~-])\/tmp(?=\/|["'`\\]|$)/gm;
/** `/tmp` uvnitř kódu, který příkaz rovnou spouští. Obsah zapisovaných souborů (`cat > x <<EOF`) a příkazy pro jiný počítač se nemění. */
export function fixTmpInCode(command, dir = TEMP()) {
  const c = String(command ?? ''); if (!c.includes('/tmp') || AWAY.test(c)) return null; const spans = [];
  for (const m of c.matchAll(INLINE)) { const q = m.index + m[0].length; let e = q + 1; while (e < c.length && c[e] !== c[q]) e += c[q] === '"' && c[e] === '\\' ? 2 : 1; spans.push([q + 1, e]); }
  for (const m of c.matchAll(HERE)) { const a = m.index + m[0].length, e = c.slice(a).search(new RegExp(`^\\s*${m[2]}\\s*$`, 'm')); spans.push([a, e < 0 ? c.length : a + e]); }
  let out = '', at = 0, changed = false; for (const [a, e] of spans.sort((x, y) => x[0] - y[0])) { if (a < at) continue; const code = c.slice(a, e); out += c.slice(at, a); at = e; if (/#!\//.test(code)) { out += code; continue; } const n = code.replace(IN_CODE, dir); changed ||= n !== code; out += n; }
  return changed ? out + c.slice(at) : null;
}
// `cd /Users/jmeno/projekt`: disk chybí, v Git Bashi taková složka není (11 z 63 měřených běhů tak začínalo a krok propadl)
const USERS = /^\/Users\/[^/\\]/, drive = (cwd) => /^[A-Za-z]:/.exec(path.resolve(cwd))?.[0] || process.env.SystemDrive || 'C:';
const withDrive = (w, cwd) => (USERS.test(w) && exists(drive(cwd) + w.replace(/\\/g, '/').split('/').slice(0, 3).join('/')) ? drive(cwd) + w : null);
/** Příkaz s opravenými cestami, nebo null, když není co opravit. */
export function fixWinPaths(command, cwd = process.cwd()) {
  if (process.env.CZEK_WINPATH === '0') return null; const code = fixTmpInCode(command), words = fixWords(code ?? command, cwd); return words ?? code;
}
function fixWords(command, cwd) {
  const c = String(command ?? ''); if (!c.includes('\\') && !c.includes('/Users/')) return null;
  const stop = c.search(/<<-?\s*['"]?\w/), limit = stop < 0 ? c.length : stop; // obsah heredocu se nemění
  let out = '', i = 0, changed = false;
  while (i < limit) {
    const ch = c[i];
    if (ch === "'") { const e = c.indexOf("'", i + 1), to = e < 0 ? limit : e + 1; out += c.slice(i, to); i = to; continue; }
    if (ch === '"') { let e = i + 1; while (e < limit && c[e] !== '"') e += c[e] === '\\' ? 2 : 1; const str = c.slice(i + 1, e), abs = /\s/.test(c[i - 1] || ' ') && withDrive(str, cwd); if (abs) changed = true; out += abs ? `"${abs}"` : c.slice(i, e + 1); i = e + 1; continue; }
    if (END.test(ch)) { out += ch; i++; continue; }
    let e = i; while (e < limit && !END.test(c[e]) && c[e] !== '"' && c[e] !== "'") e++;
    let word = c.slice(i, e); const joined = c[e] === '"' || c[e] === "'"; // slovo pokračuje v uvozovkách → nechat
    const eq = /^[\w-]+=/.exec(word)?.[0] || '', w = word.slice(eq.length);
    if (!joined && !w.includes('\\\\') && DRIVE.test(w)) {
      let full = w; // cesta s mezerou v jakémkoli příkazu (`cd`, `node`, `cat`, `git -C`…), jen když opravdu existuje
      const wide = expandSpacedPath(c.slice(i + eq.length, limit), w);
      if (wide) { full = wide; e = i + eq.length + wide.length; }
      word = eq + quote(full.replace(/\\/g, '/')); changed = true;
    } else if (!joined && /^[A-Za-z]:\/[^\\]*\\/.test(w) && !w.includes('\\\\')) { word = eq + quote(w.replace(/\\/g, '/')); changed = true; // C:/Users/x\AppData/…
    } else if (!joined && withDrive(w, cwd)) { word = eq + quote(withDrive(w, cwd).replace(/\\/g, '/')); changed = true;
    } else if (!joined && REL.test(w) && exists(path.resolve(cwd, w.replace(/\\/g, '/')))) { word = eq + quote(w.replace(/\\/g, '/')); changed = true; }
    out += word; i = Math.max(e, i + 1);
  }
  return changed ? out + c.slice(limit) : null;
}
