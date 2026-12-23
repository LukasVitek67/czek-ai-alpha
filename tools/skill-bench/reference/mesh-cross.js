function mesh() {
  const N = 96, K = 4, r = 1.2, P = [], I = [], ids = new Map();
  const v = (p) => { const k = p.map((x) => Math.round(x * 1e6)).join(); if (!ids.has(k)) { ids.set(k, P.length / 3); P.push(...p); } return ids.get(k); };
  const tri = (a, b, c) => { const i = [v(a), v(b), v(c)]; if (new Set(i).size === 3) I.push(...i); };
  const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };
  // osa tunelu = z, pak cyklická záměna os; s = strana (+1/−1), zrcadlení otočí pořadí
  for (let ax = 0; ax < 3; ax++) for (const s of [1, -1]) {
    const put = (x, y, z) => { const q = [x, y, s * z]; return [q[(3 - ax) % 3], q[(4 - ax) % 3], q[(5 - ax) % 3]]; };
    const Q = (a, b, c, d) => (s > 0 ? quad(a, b, c, d) : quad(d, c, b, a));
    for (let i = 0; i < N; i++) {
      const at = (k) => { const t = (k % N) / N * 2 * Math.PI, c = Math.cos(t), n = Math.sin(t), m = Math.max(Math.abs(c), Math.abs(n)); return { c, n, m }; }, A = at(i), B = at(i + 1);
      for (let j = 0; j < K; j++) {
        const w = (q, f) => put(r * q.c, r * q.n, r * q.m + (2 - r * q.m) * f), e = (q, f) => { const R = r + (2 / q.m - r) * f; return put(R * q.c, R * q.n, 2); };
        Q(w(A, j / K), w(A, (j + 1) / K), w(B, (j + 1) / K), w(B, j / K)); Q(e(A, j / K), e(A, (j + 1) / K), e(B, (j + 1) / K), e(B, j / K));
      }
    }
  }
  return { positions: P, indices: I };
}
