// Edit, jehož oldString v souboru není doslova, ale je jasné, které místo model myslel: opsal i čísla řádků z read,
// rovné uvozovky místo typografických, nebo si text pamatuje o pár znaků jinak. OpenCode takový edit odmítne a krok
// (~54k vstupu, 5–13 s) přijde vniveč. Odsazení a mezery umí OpenCode sám, ty se tu neřeší.
// Postupy: opsaná čísla řádků a uvozovky podle ZCode (Apache-2.0, edit-matchers.ts), znaky podle Pi (MIT,
// edit-diff.ts), podobnost s váhou mezer podle Gemini CLI (Apache-2.0, tools/edit.ts). Navíc proti nim: řádky, které
// model nemění, zůstanou, jak jsou v souboru (jinak by se tiše přepsaly tím, co si model pamatuje špatně).
import fs from 'node:fs';
import path from 'node:path';

const LIMIT = 0.1; // nejvýš 10 % znaků jinak (Gemini CLI)
const SPACE = 0.1; // rozdíl jen v mezerách váží desetinu
const MIN = 10; // kratší text se neodhaduje
const WORK = 60e6; // strop výpočtu (řádky × délka²), ~0,3 s
const MAX_FILE = 1024 * 1024;

const CHARS = [[/[\u2018\u2019\u201A\u201B]/g, "'"], [/[\u201C\u201D\u201E\u201F]/g, '"'], [/[\u2010-\u2015\u2212]/g, '-'], [/[\u00A0\u2002-\u200A\u202F\u205F\u3000]/g, ' ']];
const plain = (s) => CHARS.reduce((a, [re, c]) => a.replace(re, c), s); // znak za znak → pozice sedí
const lf = (s) => s.replace(/\r\n/g, '\n');
const noNum = (s) => { const L = s.split('\n'), out = L.map((l) => /^\s*\d+(?:: ?|\t|\| ?|→)(.*)$/.exec(l)); return L.length && out.every((m, i) => m || (i === L.length - 1 && !L[i])) ? out.map((m) => (m ? m[1] : '')).join('\n') : null; };
const count = (h, n) => { let c = 0; for (let i = h.indexOf(n); i >= 0 && c < 2; i = h.indexOf(n, i + 1)) c++; return c; };

/** Levenshteinova vzdálenost; nad `max` vrátí max + 1. */
export function distance(a, b, max = Infinity) {
  if (a === b) return 0;
  let s = 0; let e = 0; // stejný začátek a konec se nepočítá
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  a = a.slice(s, a.length - e); b = b.slice(s, b.length - e);
  if (!a.length || !b.length) return Math.max(a.length, b.length);
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let low = i;
    for (let j = 1; j <= b.length; j++) { const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); cur.push(v); if (v < low) low = v; }
    if (low > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}
const score = (a, b) => { const max = Math.ceil(b.length * LIMIT / SPACE), raw = distance(a, b, max); if (!raw) return 0; const x = a.replace(/\s+/g, ''), y = b.replace(/\s+/g, ''), core = distance(x, y, Math.ceil(b.length * LIMIT)); return (core + Math.max(0, raw - core) * SPACE) / b.length; };

/** Změna old → new přenesená na skutečné řádky: co model nemění, zůstane podle souboru. null = nejde jednoznačně. */
function carry(real, old, next) {
  let s = 0; let e = 0;
  while (s < old.length && s < next.length && old[s] === next[s]) s++;
  while (e < old.length - s && e < next.length - s && old[old.length - 1 - e] === next[next.length - 1 - e]) e++;
  const mid = next.slice(s, next.length - e), oldMid = old.slice(s, old.length - e), realMid = real.slice(s, real.length - e);
  // v měněné části se soubor liší a model tu odlišnost sám nenahrazuje → řádky stejné ve staré i nové verzi vrátit podle souboru
  const keep = new Map(oldMid.map((l, i) => [l, realMid[i]]).filter(([l, r]) => l !== r && l.trim()));
  return [...real.slice(0, s), ...mid.map((l) => (keep.has(l) ? keep.get(l) : l)), ...real.slice(real.length - e)];
}

/** { oldString, newString, how, lines:[od, do], real } nebo null (nechat na OpenCode). */
export function repairEdit(content, oldString, newString, replaceAll = false) {
  if (typeof content !== 'string' || typeof oldString !== 'string' || typeof newString !== 'string' || !oldString.trim()) return null;
  const crlf = /\r\n/.test(content), text = lf(content), old = lf(oldString), next = lf(newString);
  if (text.includes(old)) return null;
  const T = text.split('\n'), trimmed = (s) => s.split('\n').map((l) => l.trim()).join('\n');
  if (`\n${trimmed(text)}\n`.includes(`\n${trimmed(old).replace(/^\n+|\n+$/g, '')}\n`)) return null; // jen odsazení → zvládne OpenCode
  const back = (s) => (crlf ? s.replace(/\n/g, '\r\n') : s);
  const lineAt = (i) => text.slice(0, i).split('\n').length;
  const done = (real, neu, how, at) => (real === neu ? null : { oldString: back(real), newString: back(neu), how, lines: [lineAt(at), lineAt(at) + real.replace(/\n$/, '').split('\n').length - 1], real });
  const bare = noNum(old);
  if (bare && bare.trim()) {
    const why = 'line numbers copied from the read output', neu = noNum(next) ?? next;
    if (replaceAll ? text.includes(bare) : count(text, bare) === 1) return done(bare, neu, why, text.indexOf(bare));
    if (text.includes(bare)) return null; // víc míst → rozhodne model
    const more = repairEdit(content, bare, neu, replaceAll); // bez čísel se může lišit ještě něco dalšího
    return more ? { ...more, how: `${why}; ${more.how}` } : null;
  }
  const flat = plain(text), po = plain(old);
  if (flat !== text || po !== old) { // typografické znaky v souboru, obyčejné u modelu (nebo naopak)
    if (count(flat, po) === 1) { const i = flat.indexOf(po), real = text.slice(i, i + po.length); const m = carry(real.split('\n'), old.split('\n'), next.split('\n')); return done(real, m.join('\n'), 'quotes or dashes differed', i); }
  }
  if (replaceAll || old.trim().length < MIN) return null;
  const tail = /\n$/.test(old), L = (tail ? old.slice(0, -1) : old).split('\n').map((l) => l.trimEnd()), n = L.length, block = L.join('\n'), bareL = L.map((l) => l.trim()), dense = block.replace(/\s+/g, '').length;
  let work = 0; const found = [];
  for (let i = 0; i + n <= T.length; i++) {
    if (n > 2 && ![0, n - 1, n >> 1].some((k) => T[i + k].trim() === bareL[k])) continue; // aspoň jeden opěrný řádek doslova
    const win = T.slice(i, i + n).map((l) => l.trimEnd()).join('\n');
    if (Math.abs(win.replace(/\s+/g, '').length - dense) > block.length * LIMIT) continue;
    if ((work += block.length ** 2) > WORK) return null;
    const s = score(win, block); if (s <= LIMIT) found.push({ i, s });
  }
  found.sort((a, b) => a.s - b.s);
  const [best, second] = found;
  if (!best || (second && second.s < Math.max(best.s * 2, best.s + 0.04))) return null; // dvě podobná místa → neuhádnout
  const real = T.slice(best.i, best.i + n), N = (tail && /\n$/.test(next) ? next.slice(0, -1) : next).split('\n');
  const merged = carry(real, L, N.map((l) => l.trimEnd())), end = tail && /\n$/.test(next) ? '\n' : '';
  if (end && best.i + n >= T.length) return null;
  const at = T.slice(0, best.i).join('\n').length + (best.i ? 1 : 0), R = real.join('\n') + (end || (tail ? '\n' : ''));
  if (count(text, R) !== 1) return null;
  return done(R, merged.join('\n') + end, 'text differed slightly', at);
}

/** Opraví args nástroje edit na místě podle souboru na disku. Vrátí poznámku pro model, nebo null. */
export function fixEdit(args, root) {
  try {
    if (!args || typeof args.filePath !== 'string' || typeof args.oldString !== 'string') return null;
    const file = path.resolve(root || '.', args.filePath), st = fs.statSync(file);
    if (!st.isFile() || st.size > MAX_FILE) return null;
    const r = repairEdit(fs.readFileSync(file, 'utf8'), args.oldString, args.newString, args.replaceAll === true);
    if (!r) return null;
    args.oldString = r.oldString; args.newString = r.newString;
    const show = r.real.length > 1200 ? r.real.slice(0, 1200) + '…' : r.real;
    return { how: r.how, lines: r.lines, note: `oldString did not match the file exactly (${r.how}). The edit was applied to lines ${r.lines[0]}-${r.lines[1]}; the text there was:\n${show}\nLines you did not change were kept as they are in the file.` };
  } catch { return null; }
}
