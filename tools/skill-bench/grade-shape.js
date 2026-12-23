'use strict';
// Hodnocení tvarů (CAD, sítě, organické modely). Běží v sandboxovaném skrytém okně spolu s grade-page.js.
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
/** 1 uvnitř [a, b], lineárně k 0 ve vzdálenosti w. */
const band = (x, a, b, w) => (!Number.isFinite(x) ? 0 : x < a ? clamp(1 - (a - x) / w) : x > b ? clamp(1 - (x - b) / w) : 1);
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const avg = (parts) => mean(Object.values(parts));
function rand(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
}

// ------------------------------------------------------------------ CAD: přesná předloha, po prvcích
function bracket(off = 0) {
  const on = (n) => off !== n;
  const th = Math.atan2(-40, 32) + Math.acos(22 / Math.hypot(32, 40)), nx = Math.cos(th), nz = Math.sin(th); // dotyk tečny z (32, 12)
  return (x, y, z) => {
    const ax = Math.abs(x), ay = Math.abs(y), r = Math.hypot(x, z - 52);
    let s = false;
    if (on(1) && z >= 0 && z <= 12 && ax <= 50 && ay <= 30) s = Math.hypot(Math.max(0, ax - 40), Math.max(0, ay - 20)) <= 10;
    if (on(3) && y >= -14 && y <= 22 && r <= 22 - (on(9) ? Math.max(0, 2 - Math.min(y + 14, 22 - y)) : 0)) s = true;
    if (on(4) && y >= -6 && y <= 8 && z >= 12 && z <= 52 + 22 * nz && (ax - 32) * nx + (z - 12) * nz <= 0) s = true;
    if (on(8) && ax <= 4 && z >= 12 && z <= 34 && y <= -6 && y >= -28 + (z - 12) * 14 / 22) s = true;
    if (on(2) && z <= 12) { const h = Math.hypot(ax - 38, ay - 18); if (h < 3.5 || (z > 5.5 && h < 6.5)) s = false; }
    if (on(5) && (r < 12.5 || (y > 11 && r < 17.5) || (y <= 20 && y >= 18.4 && r < 18.7))) s = false;
    if (on(6) && ax < 4 && z > 52 && z < 67.8) s = false;
    if (on(7)) { const ux = 0.5, uz = Math.sqrt(3) / 2, t = x * ux + (z - 52) * uz; if (t > 0 && Math.hypot(x - t * ux, z - 52 - t * uz, y - 4) < 2) s = false; }
    if (on(10) && Math.hypot(Math.max(0, ax - 9), y + 21) < 3) s = false;
    return s;
  };
}
function gear(off = 0) {
  const on = (n) => off !== n, N = 17, rp = 25.5, al = 20 * Math.PI / 180, rb = rp * Math.cos(al), ra = rp + 3, rf = rp - 3.75;
  const inv = (a) => Math.tan(a) - a, half = Math.PI / (2 * N), p = 2 * Math.PI / N;
  return (x, y, z) => {
    const r = Math.hypot(x, y); let s = false;
    if (z >= 0 && z <= 20 && r <= ra) {
      if (r <= rf) s = true;
      else {
        let a = Math.atan2(y, x) - (on(1) ? 15 * Math.PI / 180 * z / 20 : 0); a = Math.abs(a - p * Math.round(a / p));
        s = a <= half + inv(al) - inv(Math.acos(Math.min(1, rb / Math.max(r, rb))));
      }
    }
    if (on(4) && z > 20 && z <= 32) s = r <= 10 - (Math.abs(z - 27) < 1 ? 1.5 : 0);
    if (on(2) && r > 10 && r < 17 && ((z >= 0 && z < 4) || (z > 16 && z <= 20))) s = false;
    if (on(3) && z <= 20) for (let k = 0; k < 6; k++) { const t = (30 + 60 * k) * Math.PI / 180; if (Math.hypot(x - 13.5 * Math.cos(t), y - 13.5 * Math.sin(t)) < 2) s = false; }
    if (on(5) && r < 5 && x < 4) s = false;
    if (on(6) && y < 0 && Math.hypot(x, z - 23.5) < 1.6) s = false;
    return s;
  };
}
/** Potrubí s přechodem, dvěma oblouky, přírubou, závitem a zaoblením; souřadnice podél osy po úsecích. */
function manifold(off = 0) {
  const on = (n) => off !== n, rad = Math.PI / 180, c60 = 0.5, s60 = Math.sqrt(3) / 2, ex = 40 + 25 * s60, ey = 12.5;
  return (x, y, z) => {
    const near = []; // [vzdálenost od osy, úsek, poloha]
    const r0 = Math.hypot(x, y);
    if (z >= 30 && z <= 50) near.push([r0, 1, z - 30]);
    { const q = Math.atan2(z - 50, 25 - x); if (q >= 0 && q <= 90 * rad) near.push([Math.hypot(Math.hypot(x - 25, z - 50) - 25, y), 2, q]); }
    if (x >= 25 && x <= 40) near.push([Math.hypot(y, z - 75), 3, x - 25]);
    { const q = Math.atan2(x - 40, 25 - y); if (q >= 0 && q <= 60 * rad) near.push([Math.hypot(Math.hypot(x - 40, y - 25) - 25, z - 75), 4, q]); }
    const t = (x - ex) * c60 + (y - ey) * s60, side = -(x - ex) * s60 + (y - ey) * c60, r5 = Math.hypot(side, z - 75);
    if (t >= 0 && t <= 20) near.push([r5, 5, t]);
    let s = false;
    if (on(1) && z >= 0 && z <= 30) { const m = Math.max(Math.abs(x), Math.abs(y)) / (r0 || 1), f = z / 30; s = r0 <= (1 - f) * 20 / (m || 1) + f * 15; }
    if (on(2) && near.some((q) => q[0] <= 15)) s = true;
    if (on(4) && t >= 12 && t <= 20 && r5 <= 26) s = true;
    if (on(7) && t > 8 && t < 12 && r5 >= 15 && r5 < 19 && Math.hypot(r5 - 19, t - 8) >= 4) s = true;
    if (on(3) && ((z >= 0 && z <= 30 && r0 < 10) || near.some((q) => q[0] < 10))) s = false;
    if (on(5) && t >= 12 && t <= 20) for (let k = 0; k < 5; k++) { const a = k * 72 * rad; if (Math.hypot(side - 20 * Math.sin(a), z - 75 - 20 * Math.cos(a)) < 2.5) s = false; }
    if (on(6) && t > 18 && t <= 20 && r5 > 13 && r5 < 16) s = false;
    if (on(8) && z >= 0 && z <= 18) { const u = z / 2.5 - Math.atan2(y, x) / (2 * Math.PI), d = Math.abs(u - Math.round(u)); if (r0 < 10 + 1.5 * (1 - 2 * d)) s = false; }
    if (on(9)) for (const g of [25, 45, 65]) { const dx = -Math.cos(g * rad), dz = Math.sin(g * rad), l = (x - 25) * dx + (z - 50) * dz; if (l > 25 && Math.hypot(x - 25 - l * dx, z - 50 - l * dz, y) < 1.5) s = false; }
    if (on(10) && t > 19 && t <= 20 && r5 < 10 + (t - 19)) s = false;
    return s;
  };
}
/** Návrh držáku: omezení + tuhost metodou konečných prvků (krychle 2 mm, dva zatěžovací stavy). */
function designBracket(f) {
  const X = 40, Y = 20, Z = 20, id = (i, j, k) => (i * Y + j) * Z + k, s = new Uint8Array(X * Y * Z), parts = {}; let n = 0, keep = 0, pad = [0, 0], boss = [0, 0], hole = 0, over = 0;
  for (let i = 0; i < X; i++) for (let j = 0; j < Y; j++) for (let k = 0; k < Z; k++) {
    const x = 2 * i + 1, y = 2 * j - 19, z = 2 * k + 1; let v = false; try { v = !!f(x, y, z); } catch {}
    const out = x > 20 && x < 60 && Math.abs(y) < 8 && z > 12, r = Math.hypot(x - 73, z - 20), inBoss = Math.abs(y) < 16 && r < 7 && r > 3, inPad = x < 6 && Math.hypot(Math.abs(y) - 14, Math.abs(z - 20) - 14) < 5, inHole = Math.abs(y) < 16 && r <= 3;
    if (v && out) { keep++; v = false; } if (v && inHole) { hole++; v = false; } if (inPad) { pad[1]++; if (v) pad[0]++; } if (inBoss) { boss[1]++; if (v) boss[0]++; }
    if (v) { s[id(i, j, k)] = 1; n++; }
  }
  if (!n) return { score: 0, parts: { materiál: 0 } };
  const seen = new Uint8Array(s.length), st = []; for (let j = 0; j < Y; j++) for (let k = 0; k < Z; k++) if (s[id(0, j, k)] && Math.hypot(Math.abs(2 * j - 19) - 14, Math.abs(2 * k - 19) - 14) < 5) { seen[id(0, j, k)] = 1; st.push([0, j, k]); }
  let body = st.length; while (st.length) { const [i, j, k] = st.pop(); for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const p = i + a, q = j + b, r = k + c; if (p < 0 || q < 0 || r < 0 || p >= X || q >= Y || r >= Z) continue; const e = id(p, q, r); if (s[e] && !seen[e]) { seen[e] = 1; body++; st.push([p, q, r]); } } }
  for (let i = 1; i < X; i++) for (let j = 0; j < Y; j++) for (let k = 0; k < Z; k++) if (s[id(i, j, k)]) { let ok = false; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) if (j + a >= 0 && j + a < Y && k + b >= 0 && k + b < Z && s[id(i - 1, j + a, k + b)]) ok = true; if (!ok) over++; }
  Object.assign(parts, { objem: band(n, 0, 2000, 400), volnýProstor: clamp(1 - (keep + hole) / 60), úchyty: pad[0] / pad[1], oko: boss[0] / boss[1], jedenKus: (body / n) ** 2, tisk: clamp(1 - over / 60) });
  // tuhost jednoho prvku (osmiuzlová krychle, E = 1, ν = 0,3) číselnou integrací
  const corner = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], K = new Float64Array(576), g = [0.5 - 0.5 / Math.sqrt(3), 0.5 + 0.5 / Math.sqrt(3)], la = 0.3 / (1.3 * 0.4), mu = 1 / 2.6;
  for (const a of g) for (const b of g) for (const c of g) { const d = corner.map(([p, q, r]) => { const N = [p ? a : 1 - a, q ? b : 1 - b, r ? c : 1 - c]; return [(p ? 1 : -1) * N[1] * N[2], (q ? 1 : -1) * N[0] * N[2], (r ? 1 : -1) * N[0] * N[1]]; }); for (let m = 0; m < 8; m++) for (let o = 0; o < 8; o++) { const dot = d[m][0] * d[o][0] + d[m][1] * d[o][1] + d[m][2] * d[o][2]; for (let p = 0; p < 3; p++) for (let q = 0; q < 3; q++) K[(3 * m + p) * 24 + 3 * o + q] += (la * d[m][p] * d[o][q] + mu * d[m][q] * d[o][p] + (p === q ? mu * dot : 0)) / 8; } }
  const node = new Map(), el = [], num = (i, j, k) => { const q = (i * 21 + j) * 21 + k; if (!node.has(q)) node.set(q, node.size); return node.get(q); }, fixed = new Set(), load = new Map();
  for (let i = 0; i < X; i++) for (let j = 0; j < Y; j++) for (let k = 0; k < Z; k++) if (seen[id(i, j, k)]) {
    const e = corner.map(([a, b, c]) => num(i + a, j + b, k + c)); el.push(e); const y = 2 * j - 19, z = 2 * k + 1; if (i === 0 && Math.hypot(Math.abs(y) - 14, Math.abs(z - 20) - 14) < 5) corner.forEach(([a], m) => { if (!a) fixed.add(e[m]); });
    const r = Math.hypot(2 * i + 1 - 73, z - 20); if (Math.abs(y) < 16 && r < 7 && r > 3) for (const q of e) load.set(q, (load.get(q) || 0) + 1);
  }
  let c = Infinity; if (load.size && fixed.size && n <= 3200) { // víc než 1,6× materiálu = mimo zadání, nepočítat
    const N = node.size * 3, w = [...load.values()].reduce((p, q) => p + q, 0), D = new Float64Array(N), free = new Uint8Array(N).fill(1); for (const q of fixed) free[3 * q] = free[3 * q + 1] = free[3 * q + 2] = 0; for (const e of el) for (let m = 0; m < 24; m++) D[3 * e[(m / 3) | 0] + m % 3] += K[m * 25];
    const mul = (x, y) => { y.fill(0); const u = new Float64Array(24); for (const e of el) { for (let m = 0; m < 8; m++) for (let p = 0; p < 3; p++) u[3 * m + p] = x[3 * e[m] + p]; for (let m = 0; m < 24; m++) { let t = 0; for (let o = 0; o < 24; o++) t += K[m * 24 + o] * u[o]; y[3 * e[(m / 3) | 0] + m % 3] += t; } } for (let i = 0; i < N; i++) if (!free[i]) y[i] = 0; };
    let its = 0; const t0 = performance.now(); c = 0; for (const [ax, F] of [[2, -100], [1, 40]]) {
      const b = new Float64Array(N); for (const [q, v] of load) b[3 * q + ax] = free[3 * q + ax] ? F * v / w : 0; const x = new Float64Array(N), r = b.slice(), z = r.map((v, i) => v / D[i]), p = z.slice(), Ap = new Float64Array(N); let rz = r.reduce((t, v, i) => t + v * z[i], 0); const stop = rz * 1e-10;
      for (let it = 0; it < 3000 && rz > stop; it++) { its++; if (performance.now() - t0 > 25000) { c = Infinity; break; } // nekonečně měkké (kloub na hraně) = nepoužitelné
         mul(p, Ap); let pa = 0; for (let i = 0; i < N; i++) pa += p[i] * Ap[i]; const al = rz / pa; let nz = 0; for (let i = 0; i < N; i++) { x[i] += al * p[i]; r[i] -= al * Ap[i]; z[i] = r[i] / D[i]; nz += r[i] * z[i]; } const be = nz / rz; rz = nz; for (let i = 0; i < N; i++) p[i] = z[i] + be * p[i]; }
      if (performance.now() - t0 > 25000) break;
      c += b.reduce((t, v, i) => t + v * x[i], 0);
    }
  }
  parts.tuhost = clamp(DESIGN_BEST / c); const law = parts.objem * parts.volnýProstor * parts.úchyty * parts.oko * parts.jedenKus * parts.tisk;
  return { score: parts.tuhost * law, parts, note: `poddajnost ${Math.round(c)}, kostek ${n}, souvislých ${body}` };
}
const DESIGN_BEST = 180000; // náročný cíl: jednoduchý příhradový držák z 2000 kostek má 340–370 tisíc
const BOX = { manifold: [[-21, 90], [-22, 56], [-1, 102]], bracket: [[-52, 52], [-32, 32], [-1, 76]], gear: [[-30, 30], [-30, 30], [-1, 33]] };
function gradeCad(f, make, n, box) {
  const R = rand(7), ref = make(), feats = Array.from({ length: n }, (_, i) => i + 1), variants = feats.map((k) => make(k)), hit = feats.map(() => [0, 0]);
  let inter = 0, uni = 0;
  for (let i = 0; i < 260000; i++) {
    const p = box.map(([a, b]) => a + (b - a) * R()), t = ref(...p); let g = false;
    try { g = !!f(...p); } catch {}
    if (t || g) uni++;
    if (t && g) inter++;
    variants.forEach((v, k) => { if (v(...p) !== t) { hit[k][1]++; if (g === t) hit[k][0]++; } });
  }
  const iou = uni ? inter / uni : 0, parts = { shoda: clamp((iou - 0.4) / 0.6) };
  feats.forEach((q, k) => { parts['prvek' + q] = hit[k][1] ? (hit[k][0] / hit[k][1]) ** 3 : 1; });
  return { score: iou * avg(parts), parts };
}

// ------------------------------------------------------------------ trojúhelníkové sítě
function meshInfo(M) {
  const P = M?.positions, I = M?.indices;
  if (!P || !I || !I.length || I.length % 3 || P.length % 3) return null;
  const nV = P.length / 3, edges = new Map(), und = new Set(), used = new Set(), par = Array.from({ length: nV }, (_, i) => i);
  const find = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
  let degen = 0, vol = 0, good = 0;
  for (let i = 0; i < I.length; i += 3) {
    const t = [I[i], I[i + 1], I[i + 2]];
    if (t.some((v) => !(v >= 0 && v < nV))) return null;
    const [A, B, C] = t.map((v) => [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]);
    const u = B.map((v, k) => v - A[k]), w = C.map((v, k) => v - A[k]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    if (!(Math.hypot(...n) > 1e-9)) degen++;
    vol += (A[0] * n[0] + A[1] * n[1] + A[2] * n[2]) / 6;
    for (let k = 0; k < 3; k++) { const key = t[k] * nV + t[(k + 1) % 3]; edges.set(key, (edges.get(key) || 0) + 1); used.add(t[k]); }
    par[find(t[0])] = find(t[1]); par[find(t[1])] = find(t[2]);
  }
  for (const [k, n] of edges) {
    const p = Math.floor(k / nV), q = k % nV;
    if (n === 1 && edges.get(q * nV + p) === 1) good++;
    und.add(Math.min(p, q) * nV + Math.max(p, q));
  }
  return { P, nF: I.length / 3, I, nV: used.size, manifold: good / edges.size, degen, vol, euler: used.size - und.size + I.length / 3, comps: new Set([...used].map(find)).size };
}
/** Svislé paprsky: střídají se vstupy a výstupy (bez vnitřních stěn)? Které body jsou uvnitř? */
function rays(m, pts) {
  const { P, I } = m, inside = []; let clean = 0;
  for (const [x, y, z] of pts) {
    const h = [];
    for (let i = 0; i < I.length; i += 3) {
      const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3, ax = P[a], az = P[a + 2], bx = P[b], bz = P[b + 2], cx = P[c], cz = P[c + 2];
      if ((x < ax && x < bx && x < cx) || (x > ax && x > bx && x > cx) || (z < az && z < bz && z < cz) || (z > az && z > bz && z > cz)) continue;
      const d = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
      if (!d) continue;
      const u = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / d, v = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / d;
      if (u >= 0 && v >= 0 && u + v <= 1) h.push([P[a + 1] + u * (P[b + 1] - P[a + 1]) + v * (P[c + 1] - P[a + 1]), Math.sign(d)]);
    }
    h.sort((p, q) => p[0] - q[0]);
    if (h.length % 2 === 0 && h.every((q, k) => !k || q[1] !== h[k - 1][1])) clean++;
    inside.push(h.filter((q) => q[0] > y).length % 2 === 1);
  }
  return { clean: clean / pts.length, inside };
}
function gradeMug(M) {
  const m = meshInfo(M);
  if (!m) return { score: 0, parts: { platná: 0 } };
  const R = rand(3), outer = (y) => 3.6 + 0.6 * y / 9.5;
  const wall = (x, y, z) => { const r = Math.hypot(x, z); return y >= 0 && y <= 9.5 && r <= outer(y) && (y <= 0.6 || r >= outer(y) - 0.35); };
  const pts = [], want = [];
  while (pts.length < 900) {
    const a = R() * 2 * Math.PI, r = R() * 4.6, p = [r * Math.cos(a), R() * 10, r * Math.sin(a)];
    if (p[0] > 3 && Math.abs(p[2]) < 0.8) continue;
    pts.push(p); want.push(wall(...p));
  }
  const q = rays(m, pts); let i = 0, u = 0;
  q.inside.forEach((g, k) => { if (g || want[k]) u++; if (g && want[k]) i++; });
  const hx = [], hz = []; let top = -1e9;
  for (let k = 0; k < m.P.length; k += 3) { if (m.P[k] > 4.6) { hx.push(m.P[k]); hz.push(m.P[k + 2]); } top = Math.max(top, m.P[k + 1]); }
  const cut = []; for (let y = 0; y < 10; y += 0.1) cut.push([5.2003, y, 0.0011]);
  const c = rays(m, cut).inside; let runs = 0; c.forEach((v, k) => { if (v && !c[k - 1]) runs++; });
  const parts = {
    tvar: u ? clamp((i / u - 0.3) / 0.7) : 0, bezVnitřníchStěn: clamp((q.clean - 0.5) * 2), jednaDíra: m.euler === 0 ? 1 : 0, jedenKus: m.comps === 1 ? 1 : 0, bezNulových: m.degen ? 0 : 1,
    počet: band(m.nF, 2000, 20000, 1500), dosahUcha: hx.length ? band(Math.max(...hx), 6.95, 7.05, 0.8) : 0, šířkaUcha: hz.length ? band(Math.max(...hz) - Math.min(...hz), 0.88, 0.92, 0.4) : 0,
    ucho: runs === 2 ? 1 : 0, okraj: band(top, 9.66, 9.69, 0.17), ven: m.vol > 0 ? 1 : 0,
  };
  return { score: m.manifold ** 6 * avg(parts), parts: { uzavřená: m.manifold, ...parts } };
}
function gradeKnot(M) {
  const m = meshInfo(M);
  if (!m) return { score: 0, parts: { platná: 0 } };
  const C = (t) => [Math.sin(t) + 2 * Math.sin(2 * t), Math.cos(t) - 2 * Math.cos(2 * t), -Math.sin(3 * t)];
  const T = (t) => { const d = [Math.cos(t) + 4 * Math.cos(2 * t), -Math.sin(t) + 4 * Math.sin(2 * t), -3 * Math.cos(3 * t)], l = Math.hypot(...d); return d.map((x) => x / l); };
  const N = 3000, cs = Array.from({ length: N }, (_, k) => C(k / N * 2 * Math.PI)), groups = Array.from({ length: 300 }, () => []);
  let len = 0, near = 0, n = 0;
  cs.forEach((p, k) => { const q = cs[(k + 1) % N]; len += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); });
  for (let v = 0; v < m.P.length; v += 3) {
    let best = 1e9, bi = 0;
    for (let k = 0; k < N; k += 2) { const d = (m.P[v] - cs[k][0]) ** 2 + (m.P[v + 1] - cs[k][1]) ** 2 + (m.P[v + 2] - cs[k][2]) ** 2; if (d < best) { best = d; bi = k; } }
    const d = Math.sqrt(best); n++; if (d > 0.095 && d < 0.275) near++;
    groups[Math.round(bi / 10) % 300].push([m.P[v] - cs[bi][0], m.P[v + 1] - cs[bi][1], m.P[v + 2] - cs[bi][2]]);
  }
  // natočení delší strany průřezu vůči rámu s nejmenším otáčením
  let u = null, total = 0, prev = null, seen = 0, shape = 0;
  for (let k = 0; k <= 300; k++) {
    const d = T((k % 300) / 300 * 2 * Math.PI); u ||= Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const dot = u[0] * d[0] + u[1] * d[1] + u[2] * d[2]; u = u.map((x, j) => x - dot * d[j]); const l = Math.hypot(...u); u = u.map((x) => x / l);
    const w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]], g = groups[k % 300];
    if (g.length < 8) continue;
    let a = 0, b = 0, c = 0;
    for (const p of g) { const X = p[0] * u[0] + p[1] * u[1] + p[2] * u[2], Y = p[0] * w[0] + p[1] * w[1] + p[2] * w[2]; a += X * X; b += X * Y; c += Y * Y; }
    const ang = Math.atan2(2 * b, a - c) / 2, e = Math.hypot(a - c, 2 * b); seen++; shape += band((a + c + e) / Math.max(1e-9, a + c - e), 3.5, 9, 3);
    if (prev !== null) { let q = ang - prev; q -= Math.PI * Math.round(q / Math.PI); total += q; }
    prev = ang;
  }
  const deg = Math.abs(total) * 180 / Math.PI;
  const parts = { průřez: n ? near / n : 0, obdélník: shape / 301, zkrut: seen > 250 ? band(deg, 359, 721, 90) : 0, jedenKus: m.comps === 1 ? 1 : 0, prstenec: m.euler === 0 ? 1 : 0, vrcholy: band(m.nV, 4800, 4800, 1200), plochy: band(m.nF, 9600, 9600, 2400), objem: band(m.vol / (0.1 * len), 0.95, 1.03, 0.4), bezNulových: m.degen ? 0 : 1 };
  return { score: m.manifold ** 6 * avg(parts), parts: { uzavřená: m.manifold, ...parts } };
}

/** Krychle se třemi kolmými dírami: přesný povrch, ostré hrany, rod 5. */
function gradeCross(M) {
  const m = meshInfo(M);
  if (!m) return { score: 0, parts: { platná: 0 } };
  const r = 1.2, far = (x, y, z) => { // vzdálenost od skutečného povrchu (kladná i záporná strana stejně)
    const a = [x, y, z].map(Math.abs), box = Math.max(...a) - 2, c = [Math.hypot(y, z), Math.hypot(x, z), Math.hypot(x, y)].map((q) => r - q); return Math.abs(Math.max(box, ...c));
  };
  let on = 0, n = 0, cen = 0, crease = 0, area = 0;
  for (let i = 0; i < m.P.length; i += 3) { const p = [m.P[i], m.P[i + 1], m.P[i + 2]], d = [Math.hypot(p[1], p[2]), Math.hypot(p[0], p[2]), Math.hypot(p[0], p[1])].filter((q) => Math.abs(q - r) < 1e-4).length; n++; if (far(...p) < 1e-4) on++; if (d >= 2) crease++; }
  for (let i = 0; i < m.I.length; i += 3) {
    const t = [0, 1, 2].map((k) => [0, 1, 2].map((j) => m.P[m.I[i + k] * 3 + j])), g = [0, 1, 2].map((j) => (t[0][j] + t[1][j] + t[2][j]) / 3); if (far(...g) < 0.01) cen++;
    const u = t[1].map((v, j) => v - t[0][j]), w = t[2].map((v, j) => v - t[0][j]); area += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2;
  }
  // objem: 64 − (3 válce − 3 průniky po dvou + průnik tří)
  const V = 64 - (3 * Math.PI * r * r * 4 - 3 * 16 / 3 * r ** 3 + 8 * (2 - Math.SQRT2) * r ** 3), R = rand(9), pts = [], want = [];
  while (pts.length < 700) { const p = [0, 0, 0].map(() => (R() - 0.5) * 4.6); if (far(...p) < 0.05) continue; pts.push(p); want.push(Math.max(...p.map(Math.abs)) < 2 && Math.hypot(p[1], p[2]) > r && Math.hypot(p[0], p[2]) > r && Math.hypot(p[0], p[1]) > r); }
  const q = rays(m, pts); let i = 0, u = 0; q.inside.forEach((g, k) => { if (g || want[k]) u++; if (g && want[k]) i++; });
  const parts = { tvar: u ? clamp((i / u - 0.5) * 2) ** 2 : 0, bezPřekryvů: clamp((q.clean - 0.5) * 2) ** 2, naPovrchu: (on / n) ** 4, trojúhelníky: (cen / m.nF) ** 4, hrany: band(crease, 48, 1e9, 48), rod: m.euler === -8 ? 1 : 0, jedenKus: m.comps === 1 ? 1 : 0, objem: band(m.vol / V, 0.998, 1.002, 0.03), bezNulových: m.degen ? 0 : 1, počet: band(m.nF, 1000, 60000, 800) };
  return { score: m.manifold ** 6 * avg(parts), parts: { uzavřená: m.manifold, ...parts } };
}

// ------------------------------------------------------------------ organické tvary (mřížka vzorků)
function grid(f, box, h) {
  const n = box.map(([a, b]) => Math.round((b - a) / h) + 1), g = new Uint8Array(n[0] * n[1] * n[2]);
  const id = (i, j, k) => (k * n[1] + j) * n[0] + i, at = (p, a) => Math.round((p - box[a][0]) / h), pos = (i, a) => box[a][0] + i * h;
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) if (f(pos(i, 0), pos(j, 1), pos(k, 2)) < 0) g[id(i, j, k)] = 1;
  /** Souvislé kusy v řezu kolmém na osu ax; a, b = souřadnice ve zbylých dvou osách. */
  const slice = (ax, p) => {
    const [A, B] = [0, 1, 2].filter((x) => x !== ax), s = at(p, ax), seen = new Set(), out = [];
    if (s < 0 || s >= n[ax]) return out;
    const cell = (a, b) => { const q = []; q[ax] = s; q[A] = a; q[B] = b; return g[id(...q)]; };
    for (let a = 0; a < n[A]; a++) for (let b = 0; b < n[B]; b++) {
      if (!cell(a, b) || seen.has(a * 4096 + b)) continue;
      const st = [[a, b]], c = { n: 0, a: 0, b: 0, a0: 1e9, a1: -1e9, b0: 1e9, b1: -1e9 }; seen.add(a * 4096 + b);
      while (st.length) {
        const [x, y] = st.pop(), X = pos(x, A), Y = pos(y, B);
        c.n++; c.a += X; c.b += Y; c.a0 = Math.min(c.a0, X); c.a1 = Math.max(c.a1, X); c.b0 = Math.min(c.b0, Y); c.b1 = Math.max(c.b1, Y);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const u = x + dx, v = y + dy;
          if (u >= 0 && v >= 0 && u < n[A] && v < n[B] && cell(u, v) && !seen.has(u * 4096 + v)) { seen.add(u * 4096 + v); st.push([u, v]); }
        }
      }
      if (c.n >= 2) out.push({ ...c, a: c.a / c.n, b: c.b / c.n, area: c.n * h * h, w: c.a1 - c.a0 + h, d: c.b1 - c.b0 + h });
    }
    return out;
  };
  let total = 0, best = 0; const mark = new Uint8Array(g.length), stack = [];
  for (let s = 0; s < g.length; s++) {
    if (!g[s] || mark[s]) continue;
    let c = 0; stack.push(s); mark[s] = 1;
    while (stack.length) {
      const q = stack.pop(); c++; const i = q % n[0], j = Math.floor(q / n[0]) % n[1], k = Math.floor(q / n[0] / n[1]);
      for (const [a, b, d] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const x = i + a, y = j + b, z = k + d; if (x < 0 || y < 0 || z < 0 || x >= n[0] || y >= n[1] || z >= n[2]) continue;
        const e = id(x, y, z); if (g[e] && !mark[e]) { mark[e] = 1; stack.push(e); }
      }
    }
    total += c; best = Math.max(best, c);
  }
  return { slice, vol: total * h ** 3, one: total ? best / total : 0 };
}
/** Podíl povrchu bez ostrých hran: normály dvou blízkých bodů se liší jen málo. */
function smooth(f, box, skip, e) {
  const R = rand(11), ang = [], G = (x, y, z) => { const v = [f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)], l = Math.hypot(...v) || 1; return v.map((q) => q / l); };
  for (let t = 0; t < 9000 && ang.length < 900; t++) {
    let p = box.map(([a, b]) => a + (b - a) * R());
    for (let k = 0; k < 14; k++) { const d = f(...p); if (!Number.isFinite(d)) break; const n = G(...p); p = p.map((q, j) => q - n[j] * d * 0.8); }
    if (!(Math.abs(f(...p)) < e) || skip(...p) || box.some(([a, b], j) => p[j] < a || p[j] > b)) continue;
    const n = G(...p), o = [R() - 0.5, R() - 0.5, R() - 0.5], d = n[0] * o[0] + n[1] * o[1] + n[2] * o[2], u = o.map((q, j) => q - d * n[j]), l = Math.hypot(...u) || 1, m = G(...p.map((q, j) => q + u[j] / l * e * 4));
    ang.push(Math.acos(clamp(n[0] * m[0] + n[1] * m[1] + n[2] * m[2], -1, 1)) * 180 / Math.PI);
  }
  return ang.length < 100 ? 0 : clamp((ang.filter((a) => a < 35).length / ang.length - 0.85) / 0.15);
}
function gradeHand(f) {
  const g = grid(f, [[-10, 8], [0, 21], [-5, 5]], 0.2), parts = {};
  if (!g.vol) return { score: 0, parts: { tvar: 0 } };
  const memo = new Map(), F = (y) => { const k = Math.round(y * 5); if (!memo.has(k)) memo.set(k, g.slice(1, k / 5).filter((c) => c.area > 0.15)); return memo.get(k); };
  parts.čtyřiPrsty = mean([11.6, 12.4, 13.4].map((y) => band(F(y).filter((c) => c.a > -5.5).length, 4, 4, 2)));
  const fingers = F(12.4).slice().sort((p, q) => p.a - q.a).slice(-4), ok = fingers.length === 4; // ukazovák, prostředník, prsteník, malíček
  const tips = fingers.map((c) => {
    let cur = c, y = 12.4; const prof = [];
    for (; y < 21; y += 0.2) { const nx = F(y).filter((q) => Math.abs(q.a - cur.a) < 0.8).sort((p, q) => Math.abs(p.a - cur.a) - Math.abs(q.a - cur.a))[0]; if (!nx) break; cur = nx; prof.push(nx); }
    return { y, end: cur, prof };
  });
  const L = tips.map((t) => t.y), each = (fn) => (ok ? mean(fingers.map(fn)) : 0);
  parts.délkyPrstů = ok ? mean([band(L[1] - L[0], 0.5, 1.6, 1), band(L[1] - L[2], 0.4, 1.5, 1), band(L[2] - L[3], 1.2, 3, 1.2), band(L[1], 18, 19, 1.5)]) : 0;
  let web = 21; for (let y = 12.4; y > 6; y -= 0.2) if (F(y).filter((c) => c.a > -5).length >= 4) web = y; else break;
  parts.mezery = ok ? band(web, 8.6, 10.6, 1.5) : 0;
  parts.rozevření = ok ? mean(fingers.slice(1).map((c, i) => band(c.a0 - fingers[i].a1, 0.2, 1.1, 0.5))) : 0;
  parts.zúžení = each((c, i) => band((tips[i].prof[Math.floor(tips[i].prof.length * 0.75)]?.area || 0) / c.area, 0.5, 0.88, 0.25));
  parts.klouby = each((c) => { let lo = 1e9, up = 0; for (let y = 10.4; y < 18; y += 0.2) { const q = F(y).find((p) => Math.abs(p.a - c.a) < 1); if (!q) break; if (q.area > lo * 1.08) { up = 1; break; } lo = Math.min(lo, q.area); } return up; });
  parts.kulatéPrsty = each((c) => band(c.w / c.d, 0.85, 1.3, 0.4));
  const big = (y) => F(y).slice().sort((p, q) => q.area - p.area)[0], palm = big(6), wr = big(0.6);
  parts.dlaň = palm ? mean([band(palm.w, 7.5, 9.8, 2.5), band(palm.w / palm.d, 2.4, 3.9, 1.2)]) : 0;
  const face = (x, y) => { for (let z = -5; z < 5; z += 0.1) if (f(x, y, z) < 0) return z; return NaN; }, mid = face(0.2, 6);
  parts.důlekDlaně = mean([band(mid - face(-2.7, 4), 0.35, 1.5, 0.5), band(mid - face(3, 4.4), 0.2, 1.2, 0.4)]);
  let tip = 0, tx = 0, free = 0; for (let y = 5; y < 16; y += 0.2) { const q = F(y).find((p) => p.a < -4.2); if (q) { tip = y; tx = q.a; free++; } }
  parts.palec = mean([band(free * 0.2, 2, 6, 2), band(tip, 9.5, 13, 2), band(tx, -8.5, -5, 1.5)]);
  parts.zápěstí = wr && palm ? mean([band(wr.w / palm.w, 0.58, 0.78, 0.2), band(wr.w / wr.d, 1.25, 1.75, 0.5)]) : 0;
  parts.ohnutí = each((c, i) => band(c.b - tips[i].end.b, 0.4, 2.5, 0.5));
  const valley = (x) => { for (let y = 12; y > 5; y -= 0.1) if (f(x, y, 0) < 0 && f(x, y - 0.5, 0) < 0) return y; return 0; };
  parts.obloukKloubů = ok ? (() => { const v = [0, 1, 2].map((i) => valley((fingers[i].a + fingers[i + 1].a) / 2)); return band(Math.max(v[0], v[1]) - v[2], 0.3, 1.5, 0.6); })() : 0;
  parts.objem = band(g.vol, 260, 480, 180); parts.hladkost = smooth(f, [[-9, 7], [0.5, 20], [-4, 4]], (x, y) => y < 0.6, 0.04);
  return { score: g.one ** 4 * avg(parts) * (0.3 + 0.7 * mean([parts.čtyřiPrsty, parts.palec, parts.dlaň])), parts: { vCelku: g.one, ...parts } };
}
function gradeElephant(f) {
  const h = 0.06, g = grid(f, [[-4.2, 4.8], [0, 4.5], [-2.4, 2.4]], h), parts = {}, R = rand(5);
  if (!g.vol) return { score: 0, parts: { tvar: 0 } };
  let both = 0, any = 0;
  for (let i = 0; i < 60000; i++) { const x = -4.2 + 9 * R(), y = 4.5 * R(), z = 2.4 * R(), p = f(x, y, z) < 0, q = f(x, y, -z) < 0; if (p || q) { any++; if (p && q) both++; } }
  parts.souměrný = clamp((both / any - 0.7) / 0.28);
  const legs = (y) => g.slice(1, y).filter((c) => c.area > 0.04 && Math.abs(c.b) > 0.15), feet = legs(0.06), ank = legs(0.48), xs = feet.map((c) => c.a), back = Math.min(...xs, 9), front = Math.max(...xs, -9), four = feet.length === 4;
  parts.čtyřiNohy = mean([band(feet.length, 4, 4, 2), band(legs(0.72).length, 4, 4, 2)]);
  parts.chodidla = four && ank.length >= 4 ? band(mean(feet.map((c) => c.area)) / mean(ank.slice(0, 4).map((c) => c.area)), 1.08, 1.7, 0.2) : 0;
  parts.rozestup = four ? band(front - back, 1.7, 3, 0.8) : 0;
  const topAt = (x) => { for (let y = 4.5; y > 0; y -= h / 2) if (f(x, y, 0) < 0) return y; return 0; }, botAt = (x) => { for (let y = 0.05; y < 4.5; y += h / 2) if (f(x, y, 0) < 0) return y; return 9; };
  const sh = topAt(front), hip = topAt(back);
  parts.břicho = band(botAt((back + front) / 2), 0.95, 1.6, 0.4); parts.hřbet = mean([band(sh, 3, 3.5, 0.6), band(Math.min(sh, hip) - topAt((back + front) / 2), 0.06, 0.4, 0.12)]);
  let head = 0, hx = front; for (let x = front + 0.3; x < 4; x += h) { const t = topAt(x); if (t > head) { head = t; hx = x; } }
  parts.hlava = mean([band(head - sh, -0.1, 0.8, 0.4), band(hx - front, 0.4, 1.8, 0.6)]);
  const tr = []; for (let y = 2.4; y > 0; y -= h) { const c = g.slice(1, y).filter((q) => Math.abs(q.b) < 0.15 && q.a > front + 0.35 && q.w < 1).sort((p, q) => q.a - p.a)[0]; if (c) tr.push({ y, ...c }); }
  const low = tr.at(-1), long = tr.length > 8;
  parts.chobot = long ? mean([band(low.y, 0.06, 0.6, 0.4), band(tr[Math.floor(tr.length * 0.7)].area / tr[0].area, 0.1, 0.6, 0.3), band(Math.min(...tr.map((c) => c.a0)) - front, 0.35, 2.5, 0.3)]) : 0;
  parts.zahnutíChobotu = long ? band(low.a - Math.min(...tr.slice(tr.length >> 1).map((c) => c.a)), 0.12, 1.2, 0.15) : 0;
  const half = (x, y) => { let m = 0; for (let z = 0; z < 2.4; z += h / 2) if (f(x, y, z) < 0) m = z; return m; };
  let ear = 0, ex = 0, ey = 2.5; for (let x = front - 0.6; x < hx + 0.5; x += h) for (let y = 1.6; y < 3.8; y += h) { const z = half(x, y); if (z > ear) { ear = z; ex = x; ey = y; } }
  const body = Math.max(...[0.3, 0.5, 0.7].map((k) => half(back + (front - back) * k, 2.1)));
  let thick = 0, gap = 0, tall = 0;
  for (let x = ex - 1; x < ex + 1; x += 0.02) if (f(x, ey, ear - 0.12) < 0) thick += 0.02;
  for (let z = 0.2; z < ear - 0.15; z += 0.03) if ([-0.35, -0.5, -0.7].some((d) => f(ex + d, ey, z) > 0.02)) gap++;
  for (let y = 1; y < 4.2; y += h) if (half(ex, y) > ear * 0.75) tall += h;
  parts.uši = mean([band(ear - body, 0.1, 1, 0.3), band(thick, 0.03, 0.3, 0.2), gap > 3 ? 1 : 0]); parts.velkéUši = band(tall, 0.9, 1.8, 0.5);
  let tusk = 0, tail = 0, tb = 9;
  for (let x = front + 0.5; x < 4.6; x += h) { const c = g.slice(0, x).filter((q) => q.area < 0.08 && q.a > 0.7 && q.a < 2.6 && Math.abs(q.b) > 0.1); if (c.length === 2 && c[0].b * c[1].b < 0) tusk++; }
  for (let y = 3; y > 0; y -= h) if (g.slice(1, y).some((q) => q.area < 0.06 && q.a < back - 0.1 && Math.abs(q.b) < 0.15)) { tail++; tb = y; }
  parts.kly = band(tusk * h, 0.3, 1.3, 0.3); parts.ocas = mean([band(tail * h, 0.7, 1.8, 0.5), tail ? band(tb, 0.5, 1.5, 0.4) : 0]);
  parts.objem = band(g.vol, 4.5, 20, 3); // zadání objem neříká, jen vyloučit drát a balvan
  parts.hladkost = smooth(f, [[-4, 4.6], [0.15, 4.3], [-2.2, 2.2]], (x, y) => y < 0.15, 0.012);
  return { score: g.one ** 4 * avg(parts) * (0.3 + 0.7 * mean([parts.čtyřiNohy, parts.chobot, parts.uši])), parts: { vCelku: g.one, ...parts } };
}
