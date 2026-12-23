function breakLines(words, widths, penalty) {
  const S = '\u00AD', bits = words.map((w) => w.split(S)), last = widths.length - 1, W = (k) => widths[Math.min(k, last)]; if (!words.length) return [];
  const memo = new Map(), better = (a, b) => { if (!b) return true; if (a.c !== b.c) return a.c < b.c; if (a.n !== b.n) return a.n < b.n; let x = a, y = b; while (x && y) { if (x === y) return false; if (x.len !== y.len) return x.len < y.len; x = x.next; y = y.next; } return false; };
  // stav: slovo, díl, řádek (nejvýš poslední šířka), předchozí končil dělením; počítá se odzadu bez rekurze
  const key = (i, b, k, s) => i + '|' + b + '|' + Math.min(k, last) + '|' + (s ? 1 : 0);
  for (let i = words.length - 1; i >= 0; i--) for (let b = bits[i].length - 1; b >= 0; b--) for (let k = last; k >= 0; k--) for (const s of b ? [1] : [0]) {
    const w = W(k); let best = null, len = -1, text = [], j = i, p = b;
    const take = (nj, nb, l, split, piece) => { const end = nj === words.length, next = end ? null : memo.get(key(nj, nb, k + 1, split)); if (!end && !next) return; const c = (end ? 0 : (w - l) ** 3 + next.c) + (split ? penalty + (s ? 2 * penalty : 0) : 0), n = { c, n: 1 + (next ? next.n : 0), len: l, next, line: null }; if (better(n, best)) { n.line = [...text, piece].join(' '); best = n; } };
    while (j < words.length) { let l = len + 1, part = ''; for (let q = p; q < bits[j].length - 1; q++) { l += bits[j][q].length; part += bits[j][q]; if (l + 1 <= w) take(j, q + 1, l + 1, 1, part + '-'); } l += bits[j].at(-1).length; if (l > w) break; part += bits[j].at(-1); take(j + 1, 0, l, 0, part); text.push(part); len = l; j++; p = 0; }
    memo.set(key(i, b, k, s), best);
  }
  let x = memo.get(key(0, 0, 0, 0)); if (!x) return null; const out = []; while (x) { out.push(x.line); x = x.next; } return out;
}
