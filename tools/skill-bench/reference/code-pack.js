function pack(W, items) {
  const t0 = performance.now(), n = items.length; let best = null, bh = Infinity, seed = 1; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const place = (ord) => { // nejlepší usazení na obrys
    const sky = new Int32Array(W), out = new Array(n); let H = 0; const left = ord.slice();
    while (left.length) {
      let lo = Infinity, x = 0; for (let i = 0; i < W; i++) if (sky[i] < lo) { lo = sky[i]; x = i; } let g = 0; while (x + g < W && sky[x + g] === lo) g++;
      const a = x ? sky[x - 1] : 1e9, b = x + g < W ? sky[x + g] : 1e9; let pick = -1, rot = false, sc = -1;
      for (let q = 0; q < left.length; q++) { const [w, h] = items[left[q]]; for (const r of [false, true]) { const ww = r ? h : w, hh = r ? w : h; if (ww > g) continue; let s = (ww === g ? 4 : 0) + (lo + hh === a ? 2 : 0) + (lo + hh === b ? 2 : 0) + ww / g + hh / 1e3 - q * 0.02; if (s > sc) { sc = s; pick = q; rot = r; } } }
      if (pick < 0) { const up = Math.min(a, b); for (let i = x; i < x + g; i++) sky[i] = up; continue; }
      const id = left.splice(pick, 1)[0], [w, h] = items[id], ww = rot ? h : w, hh = rot ? w : h, px = a >= b ? x : x + g - ww; out[id] = [px, lo, rot]; for (let i = px; i < px + ww; i++) sky[i] = lo + hh; H = Math.max(H, lo + hh); if (H >= bh + 3) return [H, out];
    }
    return [H, out];
  };
  let ord = items.map((_, i) => i).sort((a, b) => Math.max(...items[b]) - Math.max(...items[a])), cur = ord, ch = Infinity;
  while (performance.now() - t0 < 1750) { const c = cur.slice(); if (ch < Infinity) for (let k = 0; k < 1 + rnd() * 3; k++) { const i = Math.floor(rnd() * n), j = Math.floor(rnd() * n); [c[i], c[j]] = [c[j], c[i]]; } const [h, o] = place(c); if (h <= ch) { ch = h; cur = c; } if (h < bh) { bh = h; best = o; } }
  return best;
}
