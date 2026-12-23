const crc8 = (a) => a.reduce((c, b) => { c ^= b; for (let i = 0; i < 8; i++) c = c & 128 ? ((c << 1) ^ 0x2f) & 255 : (c << 1) & 255; return c; }, 0xff);
function encode(m) {
  const f = (m.battery << 3) | (m.alarm ? 4 : 0) | m.unit, z = (n) => (n << 1) ^ (n >> 31), v = (n) => { const o = []; n >>>= 0; do { o.push((n & 127) | (n > 127 ? 128 : 0)); n >>>= 7; } while (n); return o; };
  const u = [...m.name].map((c) => c.charCodeAt(0)), run = []; for (const s of m.samples.map((x, i, a) => z(i ? x - a[i - 1] : x))) { const l = run[run.length - 1]; if (l && l[1] === s && l[0] < 15) l[0]++; else run.push([1, s]); }
  const body = [f & 255, u.length, ...u.reverse(), m.samples.length, ...run.flatMap(([n, s]) => (n > 1 ? [0xf0 | n, ...v(s)] : s < 0xf0 && s < 128 ? [s] : [0xf0, ...v(s)]))];
  let k = (m.seq * 13 + 0x3d) & 255; const enc = body.map((b) => { const r = b ^ k; k = (k * 5 + b) & 255; return r; });
  const head = [0xaa, m.seq & 255, enc.length, ...enc]; return [...head, crc8(head.slice(1))];
}
