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
const ASSERT = /\b(?:assert\w*|expect|should|(?:not)?(?:deep)?(?:strict)?equals?|toBe|toEqual|toStrictEqual|toContain|toMatch|is_eq|assert_eq)\b/i, LIT = /(?:[rbfu]{0,2})(["'`])((?:\\.|(?!\1)[^\\\n])*)\1|(?<![\w.])-?\d+(?:[._]\d+)*(?!\w)/g;
/** Očekávaná hodnota v testu, který tu byl už před zadáním, se změnila: [{ file, from, to }]. 2. 1. 2027 (PROJEKT=sklad): agent přidal do domluveného výpisu
 *  sloupec „(slíbeno 0)“, dva starší testy spadly a on přepsal testy místo kódu. Hodnota, kterou jmenuje samo zadání, se nehlásí. */
export function retested(changes, request = '') {
  const out = [], bare = (l) => l.replace(LIT, '□').replace(/\s+/g, ''), lits = (l) => [...l.matchAll(LIT)].map((m) => m[2] ?? m[0]), req = plain(request);
  for (const c of changes) { if (!c.old || !c.now || !TEST.test(c.file) || /\.(?:json|snap|md|txt|csv)$/i.test(c.file)) continue;
    const d = lineDiff(c.old, c.now, 0).split('\n'), minus = d.filter((l) => l[0] === '-' && ASSERT.test(l)).map((l) => l.slice(1).trim()), plus = d.filter((l) => l[0] === '+' && ASSERT.test(l)).map((l) => l.slice(1).trim());
    for (const m of minus) { if (plus.includes(m) || String(c.now).includes(m)) continue; const i = plus.findIndex((p) => bare(p) === bare(m)); if (i < 0) continue; const p = plus.splice(i, 1)[0], a = lits(m), b = lits(p), neu = b.filter((x, k) => x !== a[k]); if (!neu.length || neu.every((x) => plain(x) && req.includes(plain(x)))) continue; out.push({ file: c.file, from: m.slice(0, 200), to: p.slice(0, 200) }); } }
  return out.slice(0, 4);
}
/** Domluva chce ke každé změně řádek do souboru, ale žádný nepřibyl, jen se přepsal starý. */
export function rewritten(changes, rules = '') {
  const n = (t) => String(t).split('\n').filter((l) => l.trim()).length;
  return changes.filter((c) => c.old && c.now && /\.(?:md|txt)$/i.test(c.file) && c.old !== c.now && n(c.now) <= n(c.old) && rules.split('\n').some((l) => l.includes(c.file) && /[rř][aá]de?k|z[aá]znam|\bline\b|\bentry\b/iu.test(l) && /ka[žz]d|v[žz]dy|\bevery\b|\beach\b|\balways\b/iu.test(l))).map((c) => c.file);
}
/** Soubory změněné od poslední zprávy uživatele. before = Map(cesta → původní obsah nebo null). */
export function turnChanges(before, dir, read) { const out = []; for (const [p, old] of before || []) { const file = path.relative(dir, p).replace(/\\/g, '/'); if (file.startsWith('..')) continue; let now = null; try { now = read(p); } catch { /* smazaný */ } out.push({ file, old, now }); } return out; }
const WORD = /^(?:if|for|while|switch|catch|function|return|constructor|async|await|with|do|else|try|new|typeof|super)$/;
/** Funkce v souboru: { name, params: [jména], body }. Bez parseru, stačí názvy a závorky. */
export function functionsIn(text) {
  const s = String(text || ''), out = [], re = /(?:^|[\s;{},(=])(?:async\s+)?(?:function\s*\*?\s*)?(?:([A-Za-z_$][\w$]*)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)\s*(?::\s*[\w<>[\]|\s.]+)?\{|(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(([^()]*(?:\([^()]*\)[^()]*)*)\)\s*(?::\s*[\w<>[\]|\s.]+)?=>\s*\{)/g;
  for (let m; (m = re.exec(s));) { const name = m[1] || m[3]; re.lastIndex = m.index + m[0].length - 1; if (WORD.test(name)) continue; let i = m.index + m[0].length, d = 1; for (; i < s.length && d; i++) if (s[i] === '{') d++; else if (s[i] === '}') d--;
    out.push({ name, params: [...new Set((m[2] ?? m[4] ?? '').replace(/=[^,}]*/g, '').match(/[A-Za-z_$][\w$]*/g) || [])], body: s.slice(m.index + m[0].length, i - 1) }); }
  return out;
}
const word = (s, w) => new RegExp(`(?<![\\w$])${w.replace(/\$/g, '\\$')}(?![\\w$])`).test(s), calls = (body, f) => new RegExp(`(?<![\\w$])${f.replace(/\$/g, '\\$')}\\s*\\(`).test(body);
const PLAIN = /^(?:req|res|request|response|next|ctx|context|event|data|body|extra|opts?|options|args?|params?|props|state|key|keys|value|values|val|title|label|text|name|type|kind|item|items|list|arr|obj|index|url|path|file|files|dir|cb|callback|done|err|error|log|root|node|el|html|css|config|cfg|settings|result|results)$/i; // obecná jména o stejných údajích nic neříkají
/** Opravená kontrola, kterou jiná funkce téhož souboru nad stejnými údaji nevolá. 1. 1. 2027: model opravil `obsazeno({ kurt, zacatek, delka })`, kterou
 *  volá jen `pridej`, a nevšiml si, že `uprav` přepisuje tytéž údaje bez ní (5 z 8 běhů). → [{ file, fn, callers, missing, shared }] */
export function uncalled(changes) {
  const out = []; for (const c of changes) { if (!c.old || !c.now || !/\.[cm]?[jt]sx?$/i.test(c.file) || TEST.test(c.file) || c.now.length > 200_000) continue;
    const was = new Map(functionsIn(c.old).map((f) => [f.name, f.body])), fns = functionsIn(c.now);
    for (const f of fns) { if (!was.has(f.name) || was.get(f.name) === f.body || f.params.filter((p) => p.length > 2 && !PLAIN.test(p)).length < 2 || !/\breturn\b/.test(f.body) || /(?<![=!<>])=(?![=>])[^;]*;?\s*$|\.push\(|Object\.assign\(/.test(f.body.replace(/(?:const|let|var)\s[^;\n]*/g, ''))) continue; // jen funkce, která odpovídá, nic nezapisuje
      const callers = fns.filter((g) => g !== f && calls(g.body, f.name)); if (!callers.length || callers.length > 4) continue;
      const missing = fns.filter((g) => g !== f && !callers.includes(g) && !calls(f.body, g.name) && /Object\.assign\(|\.push\(|\[\w+\]\s*=(?!=)|\.\w+\s*=(?!=)/.test(g.body)).map((g) => ({ name: g.name, shared: f.params.filter((p) => p.length > 2 && !PLAIN.test(p) && word(g.body, p)) })).filter((g) => g.shared.length >= 2 && g.shared.length >= Math.ceil(f.params.filter((p) => p.length > 2 && !PLAIN.test(p)).length * 0.6));
      if (missing.length && missing.length <= 2) out.push({ file: c.file, fn: f.name, callers: callers.map((g) => g.name), missing: missing.map((g) => g.name), shared: missing[0].shared.slice(0, 4) }); } }
  return out.slice(0, 2);
}
