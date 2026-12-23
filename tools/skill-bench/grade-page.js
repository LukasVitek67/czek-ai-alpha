// Druhá část hodnocení (psaní, kreslení, programování, hra, odpovědi v JSON). Načítá se za grade-shape.js do
// sandboxovaného skrytého okna bez sítě. grade(úloha, odpověď, pravda) → { score 0–1, parts }.
function extract(text, kind) {
  const t = String(text || ''), blocks = [...t.matchAll(/```[ \t]*([\w+-]*)[^\n]*\n([\s\S]*?)```/g)].map((m) => m[2]);
  if (!blocks.length) { const open = /```[ \t]*[\w+-]*[^\n]*\n([\s\S]*)$/.exec(t); if (open) blocks.push(open[1]); }
  if (kind === 'svg') return (blocks.join('\n') + t).match(/<svg[\s\S]*?<\/svg>/i)?.[0] || '';
  if (kind === 'html') { const is = (b) => /<(html|body|!doctype|main|table)/i.test(b); return blocks.filter(is).sort((a, b) => b.length - a.length)[0] || (is(t) ? t.slice(t.search(/<(!doctype|html)/i) < 0 ? 0 : t.search(/<(!doctype|html)/i)).replace(/(<\/html>)[\s\S]*$/i, '$1') : ''); }
  if (kind === 'json') { for (const b of [...blocks.reverse(), t.slice(Math.max(0, t.search(/[[{]/)))]) { try { return JSON.parse(b); } catch {} } return null; }
  if (kind === 'js') return blocks.sort((a, b) => b.length - a.length)[0] || t;
  return blocks.at(-1) ?? t;
}
const load = (code, fn) => (0, eval)(`(() => { ${code}\n;return typeof ${fn} === 'function' ? ${fn} : null; })()`);

// ------------------------------------------------------------------ psaní
const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const wordsOf = (s) => s.match(/\p{L}+/gu) || [];
/** Počet slabik [nejméně, nejvíc]: „ou/au/eu“ jde číst oběma způsoby. */
function syllables(line) {
  let lo = 0, hi = 0;
  for (const w of wordsOf(line.toLowerCase())) {
    const v = (w.match(/[aeiouyáéěíóúůý]/g) || []).length, di = (w.match(/ou|au|eu/g) || []).length;
    const syl = (w.match(/(?<=[^aeiouyáéěíóúůýrl])[rl](?![aeiouyáéěíóúůýrl])/g) || []).length, n = v + (v || w.length > 2 ? syl : 0);
    hi += n; lo += n - di;
  }
  return [lo, hi];
}
const sound = (w) => fold(w).replace(/y/g, 'i').replace(/d$/, 't').replace(/z$/, 's').replace(/b$/, 'p').replace(/v$/, 'f').replace(/([^c])h$/, '$1ch');
function rhyme(a, b) {
  const x = wordsOf(a || '').at(-1), y = wordsOf(b || '').at(-1);
  if (!x || !y || fold(x) === fold(y)) return 0;
  const end = (w, k) => { const s = sound(w), v = [...s.matchAll(/[aeiou]/g)]; return v.length >= k ? s.slice(v.at(-k).index) : s; };
  return (end(x, 1) === end(y, 1) ? 0.5 : 0) + (end(x, 2) === end(y, 2) ? 0.5 : 0);
}
function gradeSonnet(t) {
  const st = t.trim().split(/\n\s*\n/).map((s) => s.split('\n').map((l) => l.trim()).filter(Boolean)), L = st.flat(), parts = {};
  if (L.length < 8) return { score: 0, parts: { verše: 0 } };
  parts.stavba = st.map((s) => s.length).join() === '4,4,3,3' ? 1 : L.length === 14 ? 0.4 : 0;
  parts.slabiky = mean(Array.from({ length: 14 }, (_, i) => { const [a, b] = syllables(L[i] || ''); return a <= 11 && b >= 11 ? 1 : a <= 12 && b >= 10 ? 0.3 : 0; })) ** 1.5;
  parts.rýmy = mean([[0, 3], [4, 7], [0, 4], [1, 2], [5, 6], [1, 5], [8, 10], [10, 12], [9, 11], [11, 13]].map(([a, b]) => rhyme(L[a], L[b])));
  parts.akrostich = mean([...'tichopadasnehu'].map((c, i) => (fold(L[i] || '')[0] === c ? 1 : 0))) ** 2;
  const w = wordsOf(t.toLowerCase()).filter((x) => x.length > 3);
  parts.bezOpakování = clamp(1 - (w.length - new Set(w).size) / 4); parts.bezZakázaných = /\b(snih|snehu?\b|snez|mraz|hvezd|tm[aeuy]\b|tmou|tich|srdc|srdec)/.test(fold(t)) ? 0 : 1;
  parts.bohatost = clamp((new Set(w.map((x) => fold(x).slice(0, 4))).size / Math.max(1, w.length) - 0.7) / 0.3); parts.česky = clamp(((t.match(/[ěščřžýáíéúů]/gi) || []).length / t.length - 0.06) / 0.06);
  return { score: avg(parts) * (0.4 + 0.6 * parts.rýmy), parts };
}
function gradeStory(t) {
  const S = (t.replace(/\s+/g, ' ').match(/[^.!?…]+[.!?…]+["“”»]*/g) || []).map((s) => s.trim()).filter((s) => wordsOf(s).length), parts = {};
  if (S.length < 4) return { score: 0, parts: { věty: 0 } };
  const count = S.map((s) => wordsOf(s).length), W = wordsOf(t.toLowerCase()), end = W.slice(-3).reverse(), w = W.slice(3, -3).filter((x) => x.length > 4);
  parts.početVět = band(S.length, 9, 9, 3); parts.délky = mean([3, 5, 8, 13, 21, 13, 8, 5, 3].map((n, i) => (count[i] === n ? 1 : Math.abs(count[i] - n) === 1 ? 0.25 : 0))) ** 1.5;
  parts.bezK = clamp(1 - (t.match(/k/gi) || []).length / 4); parts.začátky = mean(S.slice(1).map((s, i) => (fold(wordsOf(s)[0])[0] !== fold(wordsOf(S[i])[0])[0] ? 1 : 0))) ** 3;
  parts.zrcadlo = mean(W.slice(0, 3).map((x, i) => (x === end[i] ? 1 : 0))); parts.čárky = (S[4]?.match(/,/g) || []).length === 3 ? 1 : 0;
  parts.bezOpakování = clamp(1 - (w.length - new Set(w).size) / 3); parts.bezČíslic = /\d/.test(t) ? 0 : 1; parts.česky = clamp(((t.match(/[ěščřžýáíéúů]/gi) || []).length / t.length - 0.06) / 0.06);
  return { score: avg(parts) * (0.4 + 0.6 * parts.délky), parts };
}

// ------------------------------------------------------------------ kreslení: proti přesné předloze
function refEmblem(c) {
  c.fillStyle = '#fff'; c.fillRect(0, 0, 400, 400); c.lineWidth = 8;
  const K = { b: ['#0081C8', 110, 80], k: ['#000000', 186, 80], r: ['#EE334E', 262, 80], y: ['#FCB131', 148, 114], g: ['#00A651', 224, 114] };
  const ring = (n) => { const [col, x, y] = K[n]; c.strokeStyle = col; c.beginPath(); c.arc(x, y, 34, 0, 7); c.stroke(); };
  [...'bkryg'].forEach(ring);
  const cross = (p, q) => {
    const [, x1, y1] = K[p], [, x2, y2] = K[q], d = Math.hypot(x2 - x1, y2 - y1), h = Math.sqrt(34 * 34 - d * d / 4), mx = (x1 + x2) / 2, my = (y1 + y2) / 2, ux = (y2 - y1) / d, uy = -(x2 - x1) / d;
    return [[mx + ux * h, my + uy * h], [mx - ux * h, my - uy * h]].sort((a, b) => a[1] - b[1]);
  };
  for (const [p, q, up, low] of [['b', 'y', 'y', 'b'], ['k', 'y', 'k', 'y'], ['k', 'g', 'g', 'k'], ['r', 'g', 'r', 'g']]) {
    const X = cross(p, q);
    [up, low].forEach((n, i) => { c.save(); c.beginPath(); c.arc(X[i][0], X[i][1], 9, 0, 7); c.clip(); ring(n); c.restore(); });
  }
  c.fillStyle = '#7A2E8E'; c.beginPath();
  for (let i = 0; i < 7; i++) { const a = -Math.PI / 2 + i * 6 * Math.PI / 7; c.lineTo(110 + 70 * Math.cos(a), 290 + 70 * Math.sin(a)); }
  c.closePath(); c.fill('evenodd');
  c.fillStyle = '#F2E6CE'; c.strokeStyle = '#333333'; c.lineWidth = 4; c.beginPath(); c.arc(290, 290, 70, 0, 7); c.fill(); c.stroke();
  const line = (turn, r0, r1, w, col) => { const a = turn * 2 * Math.PI; c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(290 + r0 * Math.sin(a), 290 - r0 * Math.cos(a)); c.lineTo(290 + r1 * Math.sin(a), 290 - r1 * Math.cos(a)); c.stroke(); };
  for (let i = 0; i < 12; i++) line(i / 12, 56, 66, 4, '#333333');
  const min = 38 + 17 / 60, hr = 4 + min / 60;
  line(hr / 12, 0, 36, 8, '#333333'); line(min / 60, 0, 54, 5, '#333333'); line(17 / 60, 0, 60, 2, '#D22222');
}
function refPerspective(c) {
  c.fillStyle = '#BFD9EA'; c.fillRect(0, 0, 400, 160); c.fillStyle = '#E9E2D0'; c.fillRect(0, 160, 400, 240); c.fillStyle = '#F2B632'; c.beginPath(); c.arc(320, 60, 22, 0, 7); c.fill();
  const P = (x, y, z) => [200 + 300 * x / z, 160 - 300 * (y - 1.6) / z], poly = (col, pts) => { c.fillStyle = col; c.beginPath(); pts.forEach((p) => c.lineTo(...P(...p))); c.closePath(); c.fill(); };
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { const x = -2 + i / 2, z = 3 + j / 2; poly((i + j) % 2 ? '#F5F5F5' : '#222222', [[x, 0, z], [x + 0.5, 0, z], [x + 0.5, 0, z + 0.5], [x, 0, z + 0.5]]); }
  const mul = (h, k) => '#' + [1, 3, 5].map((i) => Math.min(255, Math.round(parseInt(h.slice(i, i + 2), 16) * k)).toString(16).padStart(2, '0')).join('');
  for (const [x0, x1, z0, z1, h, col] of [[-0.25, 0.75, 5.5, 6.5, 2.4, '#3C8D53'], [-1.5, -0.5, 4, 5, 1.2, '#C8452F'], [0.5, 1.5, 3.5, 4.5, 0.5, '#2F6FB5']]) {
    if (h < 1.6) poly(mul(col, 1.25), [[x0, h, z0], [x1, h, z0], [x1, h, z1], [x0, h, z1]]);
    const side = x0 > 0 ? x0 : x1 < 0 ? x1 : null; if (side !== null) poly(mul(col, 0.6), [[side, 0, z0], [side, h, z0], [side, h, z1], [side, 0, z1]]);
    poly(col, [[x0, 0, z0], [x1, 0, z0], [x1, h, z0], [x0, h, z0]]);
  }
}
async function gradeDraw(svg, ref, regions) {
  const mk = () => { const e = document.createElement('canvas'); e.width = e.height = 400; return e.getContext('2d', { willReadFrequently: true }); }, a = mk(), b = mk(), parts = {};
  ref(a); b.fillStyle = '#fff'; b.fillRect(0, 0, 400, 400);
  svg = svg.replace(/<svg([^>]*)>/i, (m, q) => '<svg' + (/xmlns=/.test(q) ? '' : ' xmlns="http://www.w3.org/2000/svg"') + q.replace(/\s(width|height)="[^"]*"/gi, '') + ' width="400" height="400">');
  const img = new Image(), ok = await new Promise((r) => { img.onload = () => r(true); img.onerror = () => r(false); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); setTimeout(() => r(false), 5000); });
  if (!ok) return { score: 0, parts: { platné: 0 } };
  b.drawImage(img, 0, 0, 400, 400);
  const A = a.getImageData(0, 0, 400, 400).data, B = b.getImageData(0, 0, 400, 400).data;
  for (const [name, x0, y0, x1, y1, bg] of regions) {
    let u = 0, i = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const k = (y * 400 + x) * 4, isBg = (D) => bg.some((c) => Math.abs(D[k] - c[0]) + Math.abs(D[k + 1] - c[1]) + Math.abs(D[k + 2] - c[2]) < 18);
      if (isBg(A) && isBg(B)) continue;
      u++; if (Math.abs(A[k] - B[k]) + Math.abs(A[k + 1] - B[k + 1]) + Math.abs(A[k + 2] - B[k + 2]) < 60) i++;
    }
    parts[name] = u ? clamp((i / u - 0.3) / 0.7) ** 1.5 : 1;
  }
  return { score: avg(parts), parts };
}

// ------------------------------------------------------------------ programování
function tests(list) {
  const parts = {}; let s = 0, w = 0;
  for (const [name, weight, fn] of list) { let ok = 0; try { ok = Number(fn()) || 0; } catch {} parts[name] = ok; s += ok * weight; w += weight; }
  return { score: s / w, parts };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function gradeInterp(run) {
  const eq = (src, out) => () => same(run(src), out), err = (src, line) => () => { try { run(src); } catch (e) { return [].concat(line).some((l) => String(e.message).startsWith(l + ':')) ? 1 : 0.3; } return 0; };
  return tests([
    ['priorita', 1, eq('print -2 ** 2\nprint 2 ** 3 ** 2\nprint 2 + 3 * 4 % 5', ['-4', '512', '4'])],
    ['dělení', 1, eq('print -7 / 2; print -7 % 3; print 7 % -3; print 7 / -2', ['-4', '2', '-2', '-4'])],
    ['přetečení', 2, eq('let x = 9223372036854775807\nprint x + 1\nprint x * x', ['-9223372036854775808', '1'])],
    ['zkratky', 1, eq('print nil or 0 or 5\nprint 1 and nil and x\nprint not 0', ['0', 'nil', 'false'])],
    ['řetězené', 2, err('print 1\nprint 1 < 2 < 3', 2)],
    ['rovnost', 1, eq('print [1,[2,"a"]] == [1,[2,"a"]]\nprint [1] == [2]\nprint "1" == 1', ['true', 'false', 'false'])],
    ['uzávěr', 1, eq('let mk = fn(n) { let c = n; return fn() { c = c + 1; return c } }\nlet a = mk(5); let b = mk(1)\na(); print a(); print b()', ['7', '2'])],
    ['rozsah', 1, eq('let x = 1\nif true { let x = 2; print x; x = 3 }\nprint x', ['2', '1'])],
    ['neznámá', 1, err('let a = 1\n\n# pozn\ny = 2', 4)],
    ['hloubka', 3, eq('let f = fn(n) { if n == 0 { return 0 } return 1 + f(n - 1) }\nprint f(5000)', ['5000'])],
    ['indexy', 1, eq('let l = [1, 2, 3]; l[-1] = [9]; print l; print l[7]; print "abc"[-2]; print len(l)', ['[1, 2, [9]]', 'nil', 'b', '3'])],
    ['tisk', 2, eq('print ["a\\"b\\n", nil, true, "\\\\"]; print "a\\"b"', ['["a\\"b\\n", nil, true, "\\\\"]', 'a"b'])],
    ['spojení', 1, eq('print "n" + 5 + nil + [1, "x"]', ['n5nil[1, "x"]'])],
    ['závorky', 1, eq('print (1 +\n 2\n)\nlet l = [\n 1,\n 2 ]\nprint l', ['3', '[1, 2]'])],
    ['elseif', 1, eq('let i = 0\nwhile i < 4 { if i == 1 { print "a" } else if i == 2 { print "b" } else { print i }; i = i + 1 }', ['0', 'a', 'b', '3'])],
    ['argumenty', 1, eq('let f = fn(a, b) { return b }\nprint f(1); print f(1, 2, 3); print (fn() {})()', ['nil', '2', 'nil'])],
    ['nula', 1, err('let z = 0\nlet a = 5\nprint a / z', 3)], ['exponent', 1, err('print 2 ** -1', 1)],
    ['chybaVeVýrazu', 2, err('print 1\nprint (1 +\n 2 *\n nil)', [3, 4])],
    ['push', 1, eq('let l = []; push(l, 1); push(l, l == [1]); print l', ['[1, true]'])],
    // těžší skrytá část: první verze testů měla model se 100 %
    ['vzájemnáRekurze', 3, eq('let o = nil\nlet e = fn(n) { if n == 0 { return true } else { return o(n - 1) } }\no = fn(n) { if n == 0 { return false } else { return e(n - 1) } }\nprint e(4999)', ['false'])],
    ['hlubokýVýraz', 3, eq('let f = fn(n) { if n == 0 { return [] } return [n, f(n - 1)][1] or 1 }\nlet g = fn(n) { if n == 0 { return 0 } return (1 + (2 * (g(n - 1) - 0)) % 1000003) }\nprint g(4900)\nprint f(3)', [String((() => { let x = 0; for (let i = 0; i < 4900; i++) x = 1 + (2 * x) % 1000003; return x; })()), '[]'])],
    ['rychlost', 3, () => { const t = performance.now(), r = run('let i = 0\nlet s = 0\nwhile i < 300000 { s = s + i % 7 * 3; i = i + 1 }\nprint s'); const d = performance.now() - t; return same(r, ['2699991']) ? (d < 1500 ? 1 : 0.3) : 0; }],
    ['návratZCyklu', 2, eq('let f = fn() { let i = 0; while true { let j = i * i; if j > 50 { return [i, j] }; i = i + 1 } }\nprint f()', ['[8, 64]'])],
    ['uzávěrVCyklu', 2, eq('let fs = []; let i = 0\nwhile i < 3 { let k = i; push(fs, fn() { k = k + 10; return k }); i = i + 1 }\nfs[0](); print fs[0](); print fs[1](); print fs[-1]()', ['20', '11', '12'])],
    ['zástupJména', 2, eq('let len = fn(x) { return "moje" }\nprint len([1])\nlet x = 1\nlet f = fn() { return x }\nif true { let x = 2; print f() }', ['moje', '1'])],
    ['nejmenší', 2, eq('let m = -9223372036854775807 - 1\nprint m\nprint m / -1\nprint m % -1\nprint -m\nprint 2 ** 63\nprint 3 ** 41', ['-9223372036854775808', '-9223372036854775808', '0', '-9223372036854775808', '-9223372036854775808', String(BigInt.asIntN(64, 3n ** 41n))])],
    ['záporMocnina', 2, eq('print 2 * -3 ** 2\nprint 10 - -2 ** 2\nprint --5\nprint not nil == nil\nprint not not 1', ['-18', '14', '5', 'false', 'true'])],
    ['neníVolatelné', 2, err('let a = 5\n\nprint 1\na(1)', 4)], ['chybaVeFunkci', 2, err('let f = fn(a) {\n  let b = 1\n  return a / (b - 1)\n}\n\nprint f(1)', 3)],
    ['neuzavřené', 2, err('print 1\nif true {\n print 2\n', [2, 4, 5])], ['rovnítkoDoNiceho', 1, err('print 1\n1 + 2 = 3', 2)], ['seznamSdílený', 1, eq('let a = [1]; let b = a; push(b, [a == b]); print a; print len(a)', ['[1, [true]]', '2'])],
    ['komentář', 1, eq('print "#ne" # ano\n;;\nprint 2', ['#ne', '2'])], ['typy', 1, err('print 1\nprint 1 < "a"', 2)],
  ]);
}
const SHY = '\u00AD';
const widthAt = (widths, k) => widths[Math.min(k, widths.length - 1)];
/** Cena hotových řádků; null = neodpovídají slovům nebo se nevejdou. */
function breakCost(words, widths, pen, lines) {
  if (!Array.isArray(lines)) return null;
  let i = 0, rest = null, c = 0, prev = false;
  for (let k = 0; k < lines.length; k++) {
    const w = widthAt(widths, k), toks = String(lines[k]).split(' '); let split = false;
    if (lines[k].length > w) return null;
    for (let t = 0; t < toks.length; t++) {
      const full = rest ?? words[i]; if (full === undefined) return null;
      if (toks[t] === full.split(SHY).join('')) { rest = null; i++; continue; }
      if (t !== toks.length - 1 || !toks[t].endsWith('-')) return null;
      const head = toks[t].slice(0, -1), bits = full.split(SHY); let n = 0, acc = '';
      while (n < bits.length && acc.length < head.length) acc += bits[n++];
      if (acc !== head || n >= bits.length) return null;
      rest = bits.slice(n).join(SHY); split = true;
    }
    if (k < lines.length - 1) c += (w - lines[k].length) ** 3;
    if (split) c += pen + (prev ? 2 * pen : 0);
    prev = split;
  }
  return i === words.length && rest === null ? c : null;
}
const lex = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };
/** Nejlepší řešení hrubou silou (jen krátké vstupy). */
function breakBest(words, widths, pen) {
  const bits = words.map((w) => w.split(SHY)); let best = null;
  const go = (i, b, k, c, prev, lens) => {
    const w = widthAt(widths, k), opts = []; let len = -1, j = i, p = b;
    while (j < words.length) {
      let l = len + 1;
      for (let q = p; q < bits[j].length - 1; q++) { l += bits[j][q].length; if (l + 1 <= w) opts.push([j, q + 1, l + 1, true]); }
      l += bits[j].at(-1).length; if (l > w) break;
      len = l; j++; p = 0; opts.push([j, 0, l, false]);
    }
    for (const [a, q, l, sp] of opts) {
      const last = a === words.length, cc = c + (last ? 0 : (w - l) ** 3) + (sp ? pen + (prev ? 2 * pen : 0) : 0), L = [...lens, l];
      if (last) { if (!best || cc < best.c || (cc === best.c && (L.length < best.L.length || (L.length === best.L.length && lex(L, best.L) < 0)))) best = { c: cc, L }; } else if (!best || cc <= best.c) go(a, q, k + 1, cc, sp, L);
    }
  };
  go(0, 0, 0, 0, false, []); return best;
}
function gradeBreak(f) {
  const R = rand(21), list = [], gen = (n) => Array.from({ length: n }, () => { const l = 1 + Math.floor(R() * 9); let s = ''; for (let i = 0; i < l; i++) s += (i > 1 && i < l - 1 && R() < 0.3 ? SHY : '') + 'abcdefgh'[Math.floor(R() * 8)]; return s; });
  for (let t = 0; t < 14; t++) {
    const w = gen(5 + t % 6), wd = t % 3 ? [8 + t % 5] : [6 + t % 4, 12, 9], pen = [0, 5, 30, 200][t % 4], b = breakBest(w, wd, pen);
    list.push(['náhodný' + t, 1, () => { const g = f(w.slice(), wd.slice(), pen); if (!b) return g === null; return breakCost(w, wd, pen, g) === b.c ? (same(g.map((x) => x.length), b.L) ? 1 : 0.6) : 0; }]);
  }
  list.push(['nejde', 1, () => f(['abcdefghij'], [5], 1) === null], ['prázdné', 1, () => same(f([], [5], 1), [])], ['rozdělení', 1, () => same(f(['ab' + SHY + 'cdefg'], [5], 1), ['ab-', 'cdefg'])]);
  const big = gen(4000); list.push(['rychlost', 4, () => { const t = performance.now(), g = f(big, [60, 40, 72], 50), d = performance.now() - t; return breakCost(big, [60, 40, 72], 50, g) === null ? 0 : d < 1500 ? 1 : d < 6000 ? 0.3 : 0; }]);
  return tests(list);
}

/** Balení do pásu: otevřená úloha, boduje se zaplnění (90 % = 0, 100 % = 1, čehož nejde dosáhnout). */
function gradePack(pack) {
  const R = rand(5), n = (a, b) => a + Math.floor(R() * (b - a + 1)), parts = {};
  const sets = [['malé', 60, 40, () => [n(4, 22), n(4, 22)]], ['dlouhé', 100, 120, () => (R() < 0.5 ? [n(2, 8), n(20, 70)] : [n(10, 40), n(5, 20)])], ['mnoho', 200, 180, () => [n(8, 60), n(8, 60)]], ['velké', 75, 50, () => [n(15, 45), n(10, 40)]]];
  for (const [name, W, count, gen] of sets) {
    const items = Array.from({ length: count }, gen), area = items.reduce((s, [w, h]) => s + w * h, 0); let eff = 0;
    try {
      const t = performance.now(), r = pack(W, items.map((x) => x.slice())), d = performance.now() - t;
      if (d < 2600 && Array.isArray(r) && r.length === count) {
        const b = r.map(([x, y, rot], i) => [x, y, rot ? items[i][1] : items[i][0], rot ? items[i][0] : items[i][1]]);
        const fit = b.every(([x, y, w]) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x + w <= W), apart = b.every((p, i) => b.every((q, k) => k <= i || p[0] + p[2] <= q[0] || q[0] + q[2] <= p[0] || p[1] + p[3] <= q[1] || q[1] + q[3] <= p[1]));
        if (fit && apart) eff = area / (W * Math.max(...b.map((p) => p[1] + p[3])));
      }
    } catch {}
    parts[name] = clamp((eff - 0.9) / 0.1) ** 2;
  }
  return { score: avg(parts), parts };
}

// ------------------------------------------------------------------ hra
function gradeGame(create) {
  const room = ['..........', '..........', '..........', '..........', '.S........', '##########'], I = (o = {}) => ({ left: false, right: false, jump: false, down: false, ...o }), near = (a, b, e) => band(a, b - e, b + e, e * 4), R = { right: true }, J = { jump: true };
  const play = (map, seq, dt = 1 / 60) => { const g = create(map); for (const [t, inp] of seq) for (let left = t; left > 1e-9;) { const d = Math.min(dt, left); g.step(d, I(inp)); left -= d; } return g.state; };
  const top = (map, inp) => { const g = create(map); let m = 1e9; g.step(1 / 60, I()); for (let i = 0; i < 90; i++) { g.step(1 / 60, I(inp(i))); m = Math.min(m, g.state.y); } return m; };
  return tests([
    ['start', 1, () => { const s = create(room).state; return near(s.x, 1.5, 0.01) * near(s.y, 5, 0.01); }],
    ['stojí', 1, () => { const s = play(room, [[0.5, {}]]); return s.grounded && near(s.y, 5, 1e-6) && s.vy === 0; }],
    ['běh', 1, () => near(play(room, [[0.5, R]]).x, 1.5 + 3.5 - 49 / 120, 0.04)],
    ['zastavení', 1, () => { const s = play(room, [[0.5, R], [0.5, {}]]); return s.vx === 0 && near(s.x, 5 - 49 / 120 + 0.35, 0.06); }],
    ['zeď', 1, () => { const s = play(room, [[3, { left: true }]]); return near(s.x, 0.3, 1e-4) * (s.vx === 0 ? 1 : 0); }],
    ['výškaSkoku', 1, () => near(top(room, () => J), 2.5, 0.06)],
    ['nízkýSkok', 2, () => near(top(room, (i) => ({ jump: i < 3 })), 5 - (15 * 0.05 - 22.5 * 0.0025) - 36 / 90, 0.08)],
    ['neopakuje', 1, () => { const s = play(room, [[0.1, {}], [0.9, J]]); return s.grounded && near(s.y, 5, 1e-4); }],
    ['stiskPředDopadem', 2, () => { const g = create(room), h = 1 / 240; g.step(0.1, I()); g.step(h, I(J)); for (let i = 0; i < 700 && !(g.state.vy > 0 && g.state.y > 4.75); i++) g.step(h, I()); let up = false; for (let i = 0; i < 60; i++) { g.step(h, I(J)); if (g.state.vy < -5) up = true; } return up; }],
    ['kojot', 2, () => { const m = ['........', '........', 'S.......', '##......', '........', '........', '........', '########'], go = (w) => { const g = create(m); g.step(0.05, I()); for (let i = 0; g.state.grounded && i < 2000; i++) g.step(1 / 240, I(R)); g.step(w, I(R)); g.step(1 / 120, I({ ...R, ...J })); return g.state.vy < -5; }; return go(0.07) ? (go(0.14) ? 0.5 : 1) : 0; }],
    ['nepropadne', 2, () => { const s = play(['S.........', ...Array(30).fill('..........'), '##########'], [[4, {}]], 0.25); return near(s.y, 31, 1e-4) && s.grounded && !s.dead; }],
    ['nezávislost', 3, () => { const q = [[0.3, R], [0.2, { ...R, ...J }], [0.5, { left: true }], [0.15, J], [0.25, {}]], a = play(room, q, 0.25), b = play(room, q, 1 / 144), c = play(room, q, 0.05); return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.x - c.x), Math.abs(a.y - c.y)) < 0.03 && a.x !== 1.5; }],
    ['plošina', 2, () => { const s = play(['......', '......', '......', '======', '..S...', '######'], [[0.1, {}], [0.8, J]]); return s.grounded && near(s.y, 3, 1e-4); }],
    ['propad', 2, () => near(play(['......', '..S...', '======', '......', '......', '######'], [[0.2, {}], [0.1, { down: true, jump: true }], [0.6, {}]]).y, 5, 1e-4)],
    ['ostny', 1, () => { const s = play(['......', 'S.^...', '######'], [[1, R]]); return s.dead && near(s.x, 1.7, 0.08); }],
    ['nadOstny', 1, () => !play(['......', '.S....', '..^...', '######'], [[0.02, {}]]).dead],
    ['mince', 1, () => play(['......', 'So.o..', '######'], [[1, R]]).coins === 2],
    ['východ', 2, () => { const m = ['......', 'S.E.o.', '######']; return (play(m, [[0.5, R]]).won ? 0 : 0.5) + (play(m, [[0.9, R], [0.9, { left: true }]]).won ? 0.5 : 0); }],
    ['pád', 1, () => play(['S..', '...'], [[1, {}]]).dead], ['čas', 1, () => near(play(room, [[1.3, {}]]).time, 1.3, 0.006)],
    ['konec', 1, () => { const g = create(['S..', '...']); for (let i = 0; i < 60; i++) g.step(1 / 60, I()); const t = g.state.time, y = g.state.y; g.step(0.2, I()); return t > 0 && g.state.time === t && g.state.y === y; }],
    ['strop', 1, () => near(top(['######', '......', '.S....', '######'], () => J), 1.9, 0.02)],
    ['rychlostPádu', 1, () => { const g = create(['S', ...Array(60).fill('.'), '#']); g.step(1.5, I()); return g.state.vy === 22; }],
  ]);
}

/** 2048: průměrné skóre 6 her, log2(skóre / 2000) / 7 → 1 až u 256 000, což v tomhle čase nedosáhne nikdo. */
function grade2048(createBot) {
  const R = rand(77), parts = {}, t00 = performance.now();
  const step = (b, d) => { // 0 nahoru, 1 vpravo, 2 dolů, 3 vlevo
    const n = b.slice(); let gain = 0, moved = false;
    for (let i = 0; i < 4; i++) { const ix = [0, 1, 2, 3].map((k) => (d === 0 ? k * 4 + i : d === 2 ? (3 - k) * 4 + i : d === 3 ? i * 4 + k : i * 4 + 3 - k)), v = ix.map((q) => b[q]).filter(Boolean), o = []; for (let k = 0; k < v.length; k++) if (v[k] === v[k + 1]) { o.push(v[k] * 2); gain += v[k] * 2; k++; } else o.push(v[k]); ix.forEach((q, k) => { const x = o[k] || 0; if (n[q] !== x) moved = true; n[q] = x; }); }
    return moved ? { n, gain } : null;
  };
  const add = (b) => { const e = b.map((v, i) => (v ? -1 : i)).filter((i) => i >= 0); b[e[Math.floor(R() * e.length)]] = R() < 0.9 ? 2 : 4; };
  for (let g = 0; g < 6; g++) {
    const move = createBot(); let b = Array(16).fill(0), score = 0, n = 0; add(b); add(b); const t0 = performance.now();
    while (n < 20000) { if (![0, 1, 2, 3].some((d) => step(b, d))) break; const r = step(b, move(b.slice())); if (!r) break; b = r.n; score += r.gain; add(b); n++; if (n > 50 && performance.now() - t0 > n * 6 + 500) break; if (performance.now() - t00 > 50000) break; }
    parts['hra' + (g + 1)] = clamp(Math.log2(Math.max(1, score) / 2000) / 7);
  }
  return { score: avg(parts), parts };
}

// ------------------------------------------------------------------ odpovědi v JSON
const num = (a, b, tol) => (typeof a === 'number' ? band(a, b, b, tol) : 0);
function gradeJson(task, j, truth) {
  const parts = {}; if (!j || !truth) return { score: 0, parts: { odpověď: 0 } };
  if (task.id === 'reverse-vm') {
    truth.forEach((t, i) => { const g = Array.isArray(j[i]) ? j[i] : []; parts['P' + (i + 1)] = mean(t.map((x, k) => (g[k] === x ? 1 : 0))) * (g.length === t.length ? 1 : 0.5); });
    const w = [1, 2, 2, 3, 4, 5]; return { score: Object.values(parts).reduce((s, x, i) => s + x * w[i], 0) / 17, parts };
  }
  if (task.id === 'reverse-cipher') { const w = [1, 2, 3, 4, 5, 6]; truth.forEach((t, i) => { parts['blok' + (i + 1)] = String(j.blocks?.[i] || '').toUpperCase() === t ? 1 : 0; }); return { score: Object.values(parts).reduce((s, x, i) => s + x * w[i], 0) / 21, parts }; }
  if (task.id === 'reverse-format') {
    const fields = truth.flatMap((t, i) => Object.keys(t).map((k) => { const ok = same(j.records?.[i]?.[k], t[k]) ? 1 : 0; parts[k + (i + 1)] = ok; return ok; }));
    const a = String(j.hex || '').toLowerCase().trim().split(/\s+/), b = task.hexTruth.split(' ');
    parts.zápis = a.length === b.length ? mean(b.map((x, i) => (a[i] === x ? 1 : 0))) ** 2 : 0; parts.součet = a.at(-1) === b.at(-1) ? 1 : 0;
    return { score: (mean(fields) * 12 + parts.zápis * 3 + parts.součet * 4) / 19, parts };
  }
  if (task.id === 'see-scene') {
    const c = String(j.code || '').toUpperCase().replace(/\s/g, '');
    Object.assign(parts, { kruhy: num(j.circles, truth.circles, 2), trojúhelníky: num(j.triangles, truth.triangles, 2), hodiny: j.clock === truth.clock ? 1 : 0, kód: c.length === truth.code.length ? mean([...truth.code].map((x, i) => (c[i] === x ? 1 : 0))) ** 2 : 0,
      graf: mean(truth.bars.map((x, i) => num(j.bars?.[i], x, 4))), hvězda: String(j.biggest || '').toLowerCase().includes(truth.biggest) ? 1 : 0, uvnitř: num(j.inside, truth.inside, 2) });
  }
  if (task.id === 'see-maze') { parts.čáry = mean(Object.keys(truth.map).map((k) => (j.map?.[k] === truth.map[k] ? 1 : 0))); parts.mřížka = mean(truth.grid.map((x, i) => num(j.grid?.[i], x, 1.5))); }
  if (task.id === 'see-video') Object.assign(parts, { míček: j.ball === truth.ball ? 1 : 0, výměny: num(j.swaps, truth.swaps, 1.5), auto: num(j.turn, truth.turn, 1.5), světla: mean(truth.lights.map((x, i) => (String(j.lights?.[i] || '').toLowerCase() === x ? 1 : 0))), ptáci: num(j.birds, truth.birds, 1.5) });
  if (task.id === 'hear-melody') {
    const n = Array.isArray(j.notes) ? j.notes.map((x) => String(x).replace('♯', '#')) : [], T = truth.notes, d = Array.from({ length: n.length + 1 }, (_, i) => [i]);
    for (let k = 0; k <= T.length; k++) d[0][k] = k;
    for (let a = 1; a <= n.length; a++) for (let b = 1; b <= T.length; b++) d[a][b] = Math.min(d[a - 1][b] + 1, d[a][b - 1] + 1, d[a - 1][b - 1] + (n[a - 1] === T[b - 1] ? 0 : 1));
    Object.assign(parts, { noty: clamp(1 - d[n.length][T.length] / T.length) ** 1.5, tempo: num(j.bpm, truth.bpm, 12), tónina: String(j.key || '').toLowerCase() === truth.key.toLowerCase() ? 1 : 0, kliky: num(j.clicks, truth.clicks, 2), sklouznutí: j.second === truth.second ? 0.5 : 0 });
  }
  return { score: avg(parts), parts };
}

async function grade(task, text, truth) {
  const x = extract(text, task.kind), W = [255, 255, 255];
  if (!x) return { score: 0, parts: { odpověď: 0 } };
  if (task.kind === 'json') return gradeJson(task, x, task.truth || truth);
  if (task.id === 'write-sonet') return gradeSonnet(x);
  if (task.id === 'write-story') return gradeStory(x);
  if (task.id === 'draw-emblem') return gradeDraw(x, refEmblem, [['kruhy', 60, 30, 310, 155, [W]], ['hvězda', 30, 210, 190, 370, [W]], ['hodiny', 210, 210, 370, 370, [W, [242, 230, 206]]]]);
  if (task.id === 'draw-perspective') return gradeDraw(x, refPerspective, [['nahoře', 0, 0, 400, 160, [[191, 217, 234]]], ['vlevo', 0, 160, 200, 400, [[233, 226, 208]]], ['vpravo', 200, 160, 400, 400, [[233, 226, 208]]]]);
  let f; try { f = load(x, task.fn); } catch (e) { return { score: 0, parts: { kód: 0 }, note: String(e.message).slice(0, 120) }; }
  if (!f) return { score: 0, parts: { kód: 0 }, note: 'chybí funkce ' + task.fn };
  if (MORE[task.id]) return MORE[task.id](f, task);
  return { 'cad-bracket': () => gradeCad(f, bracket, 10, BOX.bracket), 'cad-design': () => designBracket(f), 'cad-manifold': () => gradeCad(f, manifold, 10, BOX.manifold), 'cad-gear': () => gradeCad(f, gear, 6, BOX.gear), 'mesh-mug': () => gradeMug(f()), 'mesh-knot': () => gradeKnot(f()), 'mesh-cross': () => gradeCross(f()), 'organic-hand': () => gradeHand(f), 'organic-elephant': () => gradeElephant(f),
    'code-interp': () => gradeInterp(f), 'game-2048': () => grade2048(f), 'code-break': () => gradeBreak(f), 'code-pack': () => gradePack(f), 'game-step': () => gradeGame(f) }[task.id]();
}
