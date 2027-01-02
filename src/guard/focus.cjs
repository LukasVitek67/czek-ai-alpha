'use strict';
// Z dlouhého textu jen to, co se týká hledaného. Používá čtení stránek v hlídači (web.mjs) i Ajax (src/localAi/webRead.js, research.js).
const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), STOP = new Set('the and for with from that this what when which who how are was were did does has have jaky jaka jake kdy kdo kolik ktery ktera ktere proc nebo jsou byla bylo byl pro jako jeho'.split(' '));
const words = (q) => [...new Set(plain(q).split(/[^\p{L}\p{N}.+#-]+/u).filter((w) => w.length > 2 && !STOP.has(w)))].slice(0, 24);
/** Z dlouhého textu začátek a odstavce, kde se mluví o tom, co se hledá. */
function focus(text, query, max) {
  const first = text.search(/^(?!- )[^\n]{120,}/m); if (first > 400 && first < 20000) text = text.slice(0, 120).split('\n')[0] + '\n' + text.slice(first); // seznam jazyků nebo obsah na začátku stránky
  if (text.length <= max) return text; const q = words(query), head = Math.min(900, Math.floor(max * 0.15)), parts = []; let at = 0; for (const p of text.split(/\n(?=\n|#|- )/)) { for (let i = 0; i < p.length; i += 1200) parts.push({ at: at + i, s: p.slice(i, i + 1200) }); at += p.length + 1; }
  if (!q.length) return text.slice(0, max) + '\n[… cut]'; const seen = new Map(); for (const w of q) seen.set(w, parts.filter((p) => plain(p.s).includes(w)).length);
  for (const p of parts) { const t = plain(p.s); p.w = q.reduce((n, w) => n + (t.includes(w) ? 1 + Math.log((parts.length + 1) / (1 + seen.get(w))) : 0), 0) / Math.sqrt(1 + p.s.length / 600); }
  const pick = new Set(), top = Math.max(...parts.map((p) => p.w)); let n = head; for (const p of [...parts].sort((a, b) => b.w - a.w)) { if (p.w <= top * 0.3 || n + p.s.length > max) continue; pick.add(p); n += p.s.length + 6; }
  const out = [text.slice(0, head)]; let last = head; for (const p of parts) if (pick.has(p) && p.at + p.s.length > head) { out.push((p.at > last + 2 ? '[…]\n' : '') + p.s.trim()); last = p.at + p.s.length; } return out.join('\n') + (last < text.length ? '\n[…]' : '');
}
module.exports = { focus, words, plain };
