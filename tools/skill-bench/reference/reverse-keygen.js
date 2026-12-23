function keygen(i, n) {
  const A = '7KQ2MXW9RTB4HZC8NVF3PJD6YLG5SEUA', h = (s, m) => { let r = m >>> 0; for (const c of s) { r = Math.imul(r ^ c.charCodeAt(0), 0x9E3779B1); r ^= r >>> 13; } return r >>> 0; };
  if (i === 0) { const a = String(h(n, 1) % 9973).padStart(4, '0'); for (let q = 0; q < 10000; q++) { const k = a + String(q).padStart(4, '0'); let s = 0; for (let j = 0; j < 8; j++) s += +k[j] * (j % 3 + 1); if (s % 11 === 4) return k.slice(0, 4) + '-' + k.slice(4); } }
  if (i === 1) {
    const q = [h(n, 7)]; for (let j = 0; j < 12; j++) q.push((Math.imul(q[j], 69069) + j) >>> 0);
    let L = h(n, 3), R = (h(n, 5) ^ 0xC0DEC0DE) >>> 0;
    for (let j = 11; j >= 0; j--) { const r = L, k = q[j + 1]; let t = (Math.imul(r, k | 1) ^ r >>> 7) + k >>> 0; t = (t << 11 | t >>> 21) >>> 0; [L, R] = [(R ^ t) >>> 0, r]; }
    return [L, R].map((x) => x.toString(16).toUpperCase().padStart(8, '0')).join('');
  }
  if (i === 2) {
    const P = 32749, pw = (b, e) => { let r = 1; b %= P; while (e) { if (e & 1) r = r * b % P; b = b * b % P; e >>= 1; } return r; };
    const M = [0, 1, 2, 3].map((r) => [...[0, 1, 2, 3].map((c) => ((r + 2) ** (c + 1) * 7 + r * c) % P), h(n + r, 11) % P]);
    for (let c = 0; c < 4; c++) { const p = M.findIndex((r, k) => k >= c && r[c]); if (p < 0) return null; [M[c], M[p]] = [M[p], M[c]]; const v = pw(M[c][c], P - 2); M[c] = M[c].map((x) => x * v % P); M.forEach((r, k) => { if (k !== c && r[c]) { const m = r[c]; M[k] = r.map((x, z) => (x + (P - m) * M[c][z]) % P); } }); }
    return M.map((r) => A[r[4] >> 10] + A[(r[4] >> 5) & 31] + A[r[4] & 31]).join('');
  }
  const T = h(n, 17) >>> 8, inv = (a) => { let x = a; for (let k = 0; k < 5; k++) x = Math.imul(x, 2 - Math.imul(a, x)); return x; };
  for (let q = 0; q < 1 << 20; q++) {
    const p = A[q >> 15] + A[(q >> 10) & 31] + A[(q >> 5) & 31] + A[q & 31], a = h(p + n, 13); if ((a & 0x3FFF) !== 0x1A5C) continue;
    const v = inv(a | 1); for (let l = 0; l < 256; l++) { const b = Math.imul((T << 8) | l, v) >>> 0; if (b >>> 24 === 1) return p + '-' + (b & 0xffffff).toString(16).padStart(6, '0'); }
  }
}
