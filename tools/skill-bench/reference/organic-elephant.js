function sdf(x, y, z) {
  const V = Math.hypot, Z = Math.abs(z), mx = (a, b, t) => a + (b - a) * t, cl = (t) => Math.max(0, Math.min(1, t));
  const smin = (a, b, k) => { const h = cl(0.5 + 0.5 * (b - a) / k); return mx(b, a, h) - k * h * (1 - h); };
  const ell = (px, py, pz, a, b, c) => { const k0 = V(px / a, py / b, pz / c), k1 = V(px / a / a, py / b / b, pz / c / c); return k1 ? k0 * (k0 - 1) / k1 : -Math.min(a, b, c); };
  const cap = (pz, a, b, r1, r2) => { const d = b.map((v, i) => v - a[i]), p = [x - a[0], y - a[1], pz - a[2]], t = cl((p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2)); return V(p[0] - t * d[0], p[1] - t * d[1], p[2] - t * d[2]) - mx(r1, r2, t); };
  let d = ell(x - 0.1, y - 2.15, z, 1.95, 0.98, 0.85); d = smin(d, ell(x - 1.15, y - 2.45, z, 0.75, 0.78, 0.66), 0.4); d = smin(d, ell(x + 1.15, y - 2.4, z, 0.75, 0.78, 0.66), 0.4);
  for (const lx of [1.15, -1.2]) { let l = cap(Z, [lx, 1.8, 0.45], [lx, 0.45, 0.48], 0.4, 0.25); l = smin(l, ell(x - lx, y - 0.05, Z - 0.48, 0.34, 0.42, 0.34), 0.15); d = smin(d, l, 0.25); }
  let h = ell(x - 2.35, y - 2.95, z, 0.62, 0.72, 0.5); h = smin(h, cap(z, [1.6, 2.6, 0], [2.3, 2.8, 0], 0.5, 0.45), 0.3);
  const T = [[2.75, 2.5, 0.26], [2.98, 1.9, 0.22], [3.05, 1.2, 0.17], [3.1, 0.6, 0.13], [3.35, 0.3, 0.1], [3.65, 0.42, 0.08]]; let t = 9; for (let i = 0; i < 5; i++) t = smin(t, cap(z, [T[i][0], T[i][1], 0], [T[i + 1][0], T[i + 1][1], 0], T[i][2], T[i + 1][2]), 0.06); h = smin(h, t, 0.2);
  h = smin(h, cap(Z, [2.6, 2.35, 0.28], [3.35, 1.85, 0.36], 0.09, 0.04), 0.06);
  // uši: tenký plát odstávající od hlavy
  const q = (Z - 0.42) / 1.0, ex = x - (2.0 - 0.35 * q), ear = Math.max(Math.abs(ex) - 0.055, V((y - 2.55) / 0.78, (Z - 0.9) / 0.62) * 0.6 - 0.6); h = smin(h, ear, 0.07);
  d = smin(d, h, 0.3); d = smin(d, cap(z, [-1.8, 2.5, 0], [-2.3, 1.0, 0], 0.07, 0.04), 0.1);
  return Math.max(d, -y);
}
