'use strict';
// Ikony czek-ai z kresby v src/logo.js, bez závislostí.
// Spuštění: node tools/make-icon.js → build/icon.png, build/icon.ico, src/renderer/icon.png, vscode/czek-ai/media/icon.{png,svg}
// (potom python tools/make-portable-splash.py)
const zlib = require('node:zlib'), fs = require('node:fs'), path = require('node:path');
const { shape, paths, BIG, SMALL, YELLOW, GRAPHITE } = require('../src/logo');

function crc32(b) {
  let r = 0xffffffff;
  for (const x of b) { r ^= x; for (let k = 0; k < 8; k++) r = r & 1 ? 0xedb88320 ^ (r >>> 1) : r >>> 1; }
  return (r ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const l = Buffer.alloc(4); l.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td));
  return Buffer.concat([l, td, c]);
}
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const inPoly = (pts, x, y) => {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
/** PNG N × N; g = kresba, hladké hrany převzorkováním. */
function png(N, g = N <= 40 ? SMALL : BIG) {
  const SS = N >= 128 ? 6 : 12, s = shape(g), a = s.arc, k = 64 / N, T = rgb(YELLOW), M = rgb(GRAPHITE);
  const inTile = (x, y) => { const q = Math.max(Math.abs(x - 32) - (32 - g.tile), 0), v = Math.max(Math.abs(y - 32) - (32 - g.tile), 0); return Math.hypot(q, v) <= g.tile; };
  const inMark = (x, y) => {
    const dx = x - a.x, dy = y - a.y;
    return (Math.abs(Math.hypot(dx, dy) - a.r) <= a.w / 2 && !(dx > 0 && Math.abs(dy) < dx)) || inPoly(s.tick, x, y);
  };
  const raw = Buffer.alloc((N * 4 + 1) * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let tile = 0, mark = 0;
    for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) {
      const u = (x + (i + 0.5) / SS) * k, v = (y + (j + 0.5) / SS) * k;
      if (inTile(u, v)) { tile++; if (inMark(u, v)) mark++; }
    }
    const at = y * (N * 4 + 1) + 1 + x * 4, m = tile ? mark / tile : 0;
    for (let c = 0; c < 3; c++) raw[at + c] = Math.round(T[c] + (M[c] - T[c]) * m);
    raw[at + 3] = Math.round((255 * tile) / (SS * SS));
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(N, 0); head.writeUInt32BE(N, 4); head[8] = 8; head[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
/** ICO s vlastní kresbou pro každou velikost (Windows jinak zmenšuje velkou a tahy slije). */
function ico(sizes) {
  const imgs = sizes.map((n) => png(n)), head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
  let at = head.length;
  sizes.forEach((n, i) => {
    const e = 6 + 16 * i;
    head[e] = head[e + 1] = n >= 256 ? 0 : n;
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(imgs[i].length, e + 8); head.writeUInt32LE(at, e + 12);
    at += imgs[i].length;
  });
  return Buffer.concat([head, ...imgs]);
}

if (require.main === module) {
  const root = path.join(__dirname, '..');
  const put = (p, data) => { fs.writeFileSync(path.join(root, p), data); console.log(p, Buffer.byteLength(data), 'B'); };
  put('build/icon.png', png(512));
  put('build/icon.ico', ico([16, 20, 24, 32, 40, 48, 64, 128, 256]));
  put('src/renderer/icon.png', png(256));
  put('vscode/czek-ai/media/icon.png', png(128));
  const p = paths(SMALL);
  put('vscode/czek-ai/media/icon.svg', `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="6 4 52 52" fill="currentColor"><path d="${p.letter}"/><path d="${p.tick}"/></svg>\n`);
}
module.exports = { png, ico };
