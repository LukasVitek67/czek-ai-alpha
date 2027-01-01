// Znaky, které model ve výpisu nerozezná: pevná mezera v „12 500,00“, pomlčka místo minusu, neviditelné znaky, značka BOM a konce CRLF.
// 1. 1. 2027, úloha „program“ (test/bench-real/repo.mjs): Nemotron Lightning na ně přišel až po 14 krocích zkoušení z 35. Účetní a bankovní
// exporty je mají běžně. Poznámka přijde jednou ke každému souboru. CZEK_LOOKALIKE=0 vypne.
import fs from 'node:fs'; import path from 'node:path';
const DATA = /\.(?:csv|tsv|tab|txt|json|jsonl|ndjson|xml|ya?ml|ini|log|srt|vtt|dat|sql|env|properties)$/i, CODE = /\.(?:[cm]?[jt]sx?|py|rb|go|rs|java|cs|c|cc|cpp|h|hpp|php|sh|ps1|lua|kt|swift|r|css|scss)$/i;
const SPACES = { '\u00a0': 'no-break space U+00A0', '\u202f': 'narrow no-break space U+202F', '\u2009': 'thin space U+2009', '\u2007': 'figure space U+2007' }, HIDDEN = { '\u200b': 'zero-width space U+200B', '\u200c': 'zero-width non-joiner U+200C', '\u200d': 'zero-width joiner U+200D', '\u2060': 'word joiner U+2060', '\u00ad': 'soft hyphen U+00AD' }, DASH = { '\u2013': 'en dash U+2013', '\u2212': 'minus sign U+2212', '\u2011': 'non-breaking hyphen U+2011', '\u2014': 'em dash U+2014' };
const lines = (l) => `line${l.length > 1 ? 's' : ''} ${l.slice(0, 4).join(', ')}${l.length > 4 ? ' …' : ''}`;
/** Nálezy v textu souboru; code = zdrojový kód, tam vadí jen neviditelné znaky a pevné mezery mimo řetězce. */
export function lookalikes(text, code = false) {
  const at = new Map(), add = (k, n) => { const l = at.get(k) || at.set(k, []).get(k); if (l.at(-1) !== n) l.push(n); };
  const t = String(text || ''), rows = t.replace(/^\ufeff/, '').split('\n');
  rows.forEach((r, i) => {
    if (!/[\u00a0\u00ad\u2007\u2009\u200b-\u200d\u2011-\u2014\u202f\u2060\u2212\ufeff]/.test(r)) return; const n = i + 1;
    for (const c of Object.keys(HIDDEN)) if (r.includes(c) && !(c === '\u200d' && /\p{Extended_Pictographic}\u200d/u.test(r))) add(HIDDEN[c], n); // spojka uvnitř emoji je v pořádku
    if (code) { for (const c of Object.keys(SPACES)) if (r.replace(/(["'`]).*?\1/g, '').replace(/(?:\/\/|#|\*).*$/, '').includes(c)) add(`${SPACES[c]} in the code`, n); return; }
    for (const c of Object.keys(SPACES)) if (new RegExp(`\\d${c}\\d`).test(r)) add(`${SPACES[c]} between digits`, n); else if (r.includes(c)) add(SPACES[c], n);
    for (const c of Object.keys(DASH)) if (new RegExp(`(?:^|[;,|\\t:"'(=\\s])${c}\\s?\\d`).test(r) && !new RegExp(`\\d\\s*${c}\\s?\\d`).test(r)) add(`${DASH[c]} used as a minus`, n); // „8–20“ je rozsah
  });
  const out = [...at].map(([k, l]) => `${k} (${lines(l)})`); if (!out.length) return [];
  if (!code) { if (t.startsWith('\ufeff')) out.push('a byte order mark U+FEFF at the very start'); if (/\r\n/.test(t)) out.push('CRLF line ends'); }
  return out;
}
export class Lookalike {
  constructor() { this.seen = new Map(); }
  /** Poznámka k souboru, který model právě dostal, nebo ''. Každý soubor v chatu jednou. */
  note(sid, file) {
    if (!file || !(DATA.test(file) || CODE.test(file))) return ''; const k = path.resolve(file).toLowerCase(), had = this.seen.get(sid) || this.seen.set(sid, new Set()).get(sid); if (this.seen.size > 200) this.seen.delete(this.seen.keys().next().value); if (had.has(k)) return '';
    let text; try { const s = fs.statSync(file); if (!s.isFile() || s.size > 3_000_000) return ''; text = fs.readFileSync(file, 'utf8'); } catch { return ''; }
    had.add(k); const l = lookalikes(text, CODE.test(file)); if (!l.length) return '';
    return `czek-ai: ${path.basename(file)} contains characters you cannot tell from ordinary ones in the text above: ${l.join('; ')}. ${CODE.test(file) ? 'In code they usually cause errors.' : 'Any code that reads this file must handle them (a plain space or "-" does not match).'}`;
  }
}
/** Soubory, které vypsal jednoduchý příkaz (`cat x.csv`, `head -5 x.csv`, `sed -n 1,5p x.csv`). */
export const shownFiles = (command) => { const out = []; for (const p of String(command || '').split(/&&|\|\||[;\n|]/)) { const m = /^\s*(?:cat|head|tail|sed|less|more|awk|type|Get-Content|gc)\b(.*)$/i.exec(p); if (m) for (const w of m[1].matchAll(/"([^"]+)"|'([^']+)'|([^\s"'<>]+)/g)) { const f = w[1] ?? w[2] ?? w[3]; if (DATA.test(f)) out.push(f); } } return [...new Set(out)].slice(0, 3); };
