// Co je z rozdílu v kódu vidět bez modelu: přejmenovaný text, který čtou lidé nebo jiné programy, a přepsaný řádek tam, kde domluvy chtějí nový.
// 1. 1. 2027, dlouhá zkouška (test/bench-real/kurty.mjs): závěrečná kontrola měla větu „vrať, co nikdo nechtěl (přejmenované sloupce…)“, a Nemotron
// Ultra přesto třikrát ze tří nechal „Cena (Kč)“ místo „Cena“ a sám to vypsal mezi úpravami. Když mu kontrola řekne jméno, vrátí ho.
// Zkoušené a zahozené: druhé čtení týmž modelem bez historie (docs/research/2027-01-01-druhy-pohled). CZEK_DIFF_FACTS=0 vypne.
import path from 'node:path';
import { isCode } from './testrun.mjs';
const TEST = /(?:^|[\\/])(?:tests?|__tests__|specs?|e2e)[\\/]|[._-](?:test|spec)\.\w+$|^test_/i;
/** Rozdíl dvou textů po řádcích ve tvaru, který modely znají z Gitu. */
export function lineDiff(a, b, ctx = 5) {
  const x = a == null ? [] : String(a).replace(/\r\n/g, '\n').split('\n'), y = b == null ? [] : String(b).replace(/\r\n/g, '\n').split('\n'); let s = 0, e = 0;
  while (s < x.length && s < y.length && x[s] === y[s]) s++; while (e < x.length - s && e < y.length - s && x[x.length - 1 - e] === y[y.length - 1 - e]) e++;
  const p = x.slice(s, x.length - e), q = y.slice(s, y.length - e), ops = x.slice(0, s).map((l) => [' ', l]); if (!p.length && !q.length) return '';
  if (p.length * q.length > 4_000_000) ops.push(...p.map((l) => ['-', l]), ...q.map((l) => ['+', l]));
  else { const w = q.length + 1, t = new Uint32Array((p.length + 1) * w); for (let i = p.length - 1; i >= 0; i--) for (let j = q.length - 1; j >= 0; j--) t[i * w + j] = p[i] === q[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
    let i = 0, j = 0; while (i < p.length || j < q.length) if (i < p.length && j < q.length && p[i] === q[j]) { ops.push([' ', p[i]]); i++; j++; } else if (j >= q.length || (i < p.length && t[(i + 1) * w + j] >= t[i * w + j + 1])) ops.push(['-', p[i++]]); else ops.push(['+', q[j++]]); }
  ops.push(...y.slice(y.length - e).map((l) => [' ', l])); const keep = new Uint8Array(ops.length); ops.forEach(([k], n) => { if (k !== ' ') for (let m = Math.max(0, n - ctx); m <= Math.min(ops.length - 1, n + ctx); m++) keep[m] = 1; });
  const out = []; ops.forEach(([k, l], n) => { if (keep[n]) out.push(k + l); else if (keep[n - 1] || n === 0) out.push('@@'); }); return out.join('\n').replace(/^@@\n|\n@@$/g, '');
}
const plain = (x) => String(x || '').normalize('NFC').replace(/[\s"'`„“”‚‘’*_|….,;:!?()[\]{}]+/g, ' ').trim().toLowerCase();
/** Texty, které ze změněného kódu zmizely nebo se přejmenovaly (sloupce, popisky, klíče); bez modelu, jen z rozdílu. */
export function lostTexts(changes, request = '') {
  const lits = (t) => [...String(t || '').matchAll(/'((?:\\.|[^'\\\n]){2,60})'|"((?:\\.|[^"\\\n]){2,60})"/g)].map((m) => m[1] ?? m[2]).filter((x) => /\p{L}{2}/u.test(x) && !/^[./@]|[<>{}$=]|^\w+:|^(?:use strict|utf-?8)$/i.test(x)), out = [], req = plain(request);
  for (const c of changes) { if (c.old == null || c.now == null || !isCode(c.file) || TEST.test(c.file) || /\.(?:json|lock|ya?ml|toml|css|scss)$/i.test(c.file)) continue;
    const d = lineDiff(c.old, c.now, 0).split('\n'), minus = lits(d.filter((l) => l[0] === '-').join('\n')), plus = lits(d.filter((l) => l[0] === '+').join('\n'));
    for (const x of new Set(minus)) { if (String(c.now).includes(`'${x}'`) || String(c.now).includes(`"${x}"`) || req.includes(plain(x))) continue; const y = plus.find((p) => p !== x && !minus.includes(p) && (p.startsWith(x) || x.startsWith(p) || p.toLowerCase() === x.toLowerCase())); if (y) out.push({ file: c.file, from: x, to: y }); } }
  return out.slice(0, 5);
}
/** Domluva chce ke každé změně řádek do souboru, ale žádný nepřibyl, jen se přepsal starý. */
export function rewritten(changes, rules = '') {
  const n = (t) => String(t).split('\n').filter((l) => l.trim()).length;
  return changes.filter((c) => c.old && c.now && /\.(?:md|txt)$/i.test(c.file) && c.old !== c.now && n(c.now) <= n(c.old) && rules.split('\n').some((l) => l.includes(c.file) && /[rř][aá]de?k|z[aá]znam|\bline\b|\bentry\b/iu.test(l) && /ka[žz]d|v[žz]dy|\bevery\b|\beach\b|\balways\b/iu.test(l))).map((c) => c.file);
}
/** Soubory změněné od poslední zprávy uživatele. before = Map(cesta → původní obsah nebo null). */
export function turnChanges(before, dir, read) { const out = []; for (const [p, old] of before || []) { const file = path.relative(dir, p).replace(/\\/g, '/'); if (file.startsWith('..')) continue; let now = null; try { now = read(p); } catch { /* smazaný */ } out.push({ file, old, now }); } return out; }
