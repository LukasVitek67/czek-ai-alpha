function sdf(x, y, z) {
  const V = Math.hypot, cl = (t) => Math.max(0, Math.min(1, t)), mx = (a, b, t) => a + (b - a) * t, smin = (a, b, k) => { const h = cl(0.5 + 0.5 * (b - a) / k); return mx(b, a, h) - k * h * (1 - h); };
  const cap = (a, b, r1, r2) => { const d = b.map((v, i) => v - a[i]), p = [x - a[0], y - a[1], z - a[2]], t = cl((p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2)); return V(p[0] - t * d[0], p[1] - t * d[1], p[2] - t * d[2]) - mx(r1, r2, t); };
  const ell = (c, r) => { const p = [x - c[0], y - c[1], z - c[2]], k0 = V(...p.map((v, i) => v / r[i])), k1 = V(...p.map((v, i) => v / r[i] / r[i])); return k1 ? k0 * (k0 - 1) / k1 : -Math.min(...r); };
  let d = ell([0, 5.6, 0], [4.5, 5.2, 1.35]); d = smin(d, ell([0, -0.4, 0], [2.95, 3.2, 1.9]), 1.2); d = smin(d, ell([-2.6, 4, -0.6], [1.6, 2.6, 1.2]), 0.7); d = smin(d, ell([3, 4.4, -0.45], [1.2, 2.8, 1.1]), 0.7);
  // ukazovák, prostředník, prsteník, malíček: kořen, směr, délka, poloměr
  for (const [bx, by, dx, L, r] of [[-3, 9.4, -0.1, 7.6, 0.92], [-0.85, 9.8, -0.02, 8.5, 0.95], [1.3, 9.4, 0.05, 7.9, 0.9], [3.2, 8.5, 0.13, 6.3, 0.76]]) {
    const at = (t) => [bx + dx * L * t, by + L * t * 0.99, 0.15 - 1.5 * t * t], c = [0, 0.46, 0.75, 0.93].map(at); let f = cap(at(-0.25), c[1], r, r * 0.88); f = smin(f, cap(c[1], c[2], r * 0.88, r * 0.8), 0.15); f = smin(f, cap(c[2], c[3], r * 0.8, r * 0.64), 0.15);
    f = smin(f, ell(c[1], [r * 1.08, r * 0.8, r * 1.06]), 0.2); f = smin(f, ell(c[2], [r * 0.96, r * 0.65, r * 0.94]), 0.2); d = smin(d, f, 0.35);
  }
  let t = cap([-2.6, 4, -0.5], [-5, 7.6, -0.9], 1.35, 1.1); t = smin(t, cap([-5, 7.6, -0.9], [-6.6, 10.6, -1.1], 1.08, 0.75), 0.3); d = smin(d, t, 0.6);
  d = -smin(-d, ell([0.3, 5.4, -2.6], [1.9, 2.8, 1.9]), 0.6);
  return Math.max(d, -y);
}
