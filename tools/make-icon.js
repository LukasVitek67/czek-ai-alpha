// Vygeneruje moderní ikonu czek-ai (PNG 256×256, 6×6 supersampling SDF):
// hluboký obsidiánový squircle se skleněnou horní hranou, čistým geometrickým „Č“
// (zářivý zlatý jantar → živá korálově oranžová) a 4-cípou AI jiskrou v otevřeném oblouku.
const zlib = require('zlib'), fs = require('fs'), path = require('path');
const N = 256, SS = 6;
const px = Buffer.alloc(N * N * 4);

function crc32(b) {
  let c, t = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  let r = 0xffffffff;
  for (const x of b) r = t[(r ^ x) & 255] ^ (r >>> 8);
  return (r ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const l = Buffer.alloc(4); l.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td));
  return Buffer.concat([l, td, c]);
}
const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const mix = (a, b, t) => a + (b - a) * t;
const mix3 = (c1, c2, t) => [mix(c1[0], c2[0], t), mix(c1[1], c2[1], t), mix(c1[2], c2[2], t)];

function sdRoundBox(x, y, cx, cy, half, r) {
  const qx = Math.abs(x - cx) - (half - r);
  const qy = Math.abs(y - cy) - (half - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function distSeg(x, y, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
  const t = clamp(((x - x1) * dx + (y - y1) * dy) / l2);
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
}

// SDF pro 4-cípou AI hvězdu / jiskru (záporné = uvnitř)
function sdSpark(x, y, cx, cy, size) {
  const u = Math.abs(x - cx) / size;
  const v = Math.abs(y - cy) / size;
  // konkávní astroida u^0.62 + v^0.62 <= 1, převedená na přibližnou pixelovou vzdálenost
  const f = Math.pow(u + 1e-6, 0.62) + Math.pow(v + 1e-6, 0.62) - 1;
  return f * size * 0.68;
}

// SDF pro moderní geometrické „Č“ + AI jiskru
function sdCzek(x, y) {
  // 1) Oblouk C s čistým otevřením vpravo
  const cx = 123, cy = 149, rm = 45, th = 12.2;
  const openA = 0.68;
  const dx = x - cx, dy = y - cy;
  const ang = Math.atan2(dy, dx);
  let dArc;
  if (Math.abs(ang) >= openA) {
    dArc = Math.abs(Math.hypot(dx, dy) - rm) - th;
  } else {
    const d1 = Math.hypot(x - (cx + rm * Math.cos(openA)), y - (cy + rm * Math.sin(openA))) - th;
    const d2 = Math.hypot(x - (cx + rm * Math.cos(-openA)), y - (cy + rm * Math.sin(-openA))) - th;
    dArc = Math.min(d1, d2);
  }
  // 2) Háček nad C — čistá 11px mezera nad obloukem
  const vx = 123, vy = 72;
  const dH1 = distSeg(x, y, 100, 50, vx, vy) - 8.8;
  const dH2 = distSeg(x, y, 146, 50, vx, vy) - 8.8;
  // 3) 4-cípá AI jiskra v otevřeném ústí C
  const dSp = sdSpark(x, y, 175, 149, 17.5);
  return Math.min(dArc, dH1, dH2, dSp);
}

function bgColor(x, y, dBox) {
  const nx = x / N, ny = y / N;
  // Hluboký grafitově-obsidiánový podklad (vysoký kontrast)
  let c = mix3([24, 24, 31], [13, 13, 17], clamp(ny * 0.88 + nx * 0.18));
  // Jemná teplá ambientní záře pod znakem
  const glow = Math.exp(-(((x - 132) ** 2) / (2 * 84 ** 2) + ((y - 162) ** 2) / (2 * 74 ** 2)));
  c = mix3(c, [84, 34, 22], glow * 0.38);
  // Ostrá skleněná vnitřní obruba
  const rim = clamp(1 - Math.abs(dBox + 1.5) / 1.35);
  if (rim > 0) {
    const topBias = clamp(1.18 - ny * 1.15);
    const rimCol = mix3([255, 128, 76], [255, 248, 240], topBias * 0.78);
    c = mix3(c, rimCol, rim * (0.11 + 0.25 * topBias));
  }
  return c;
}

function fgColor(x, y, dGlyph) {
  const t = clamp((y - 44) / 162);
  // Jiskra napravo dostane lehce jasnější zlatobílý akcent
  const sparkBoost = Math.exp(-(((x - 175) ** 2 + (y - 149) ** 2) / (2 * 18 ** 2)));
  const cTop = [255, 214, 102];  // #ffd666 zářivý jantar
  const cMid = [255, 114, 54];   // #ff7236 živá korálově oranžová
  const cBot = [235, 64, 38];    // #eb4026 sytý ember
  let c = t < 0.45 ? mix3(cTop, cMid, t / 0.45) : mix3(cMid, cBot, (t - 0.45) / 0.55);
  c = mix3(c, [255, 226, 138], sparkBoost * 0.55);
  const innerRim = clamp(1 - Math.abs(dGlyph + 1.2) / 1.8) * clamp(1.05 - t * 0.65);
  c = mix3(c, [255, 248, 228], innerRim * 0.24);
  return c;
}

for (let y = 0; y < N; y++) {
  for (let x = 0; x < N; x++) {
    let rAcc = 0, gAcc = 0, bAcc = 0, aAcc = 0;
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const X = x + (sx + 0.5) / SS, Y = y + (sy + 0.5) / SS;
        const dBox = sdRoundBox(X, Y, 128, 128, 120, 54);
        if (dBox > 0) continue;
        const dG = sdCzek(X, Y);
        let col = bgColor(X, Y, dBox);
        if (dG > 0 && dG < 16) {
          const halo = Math.exp(-(dG * dG) / (2 * 6.0 * 6.0));
          col = mix3(col, [255, 110, 52], halo * 0.24);
        }
        if (dG <= 0) col = fgColor(X, Y, dG);
        aAcc += 1;
        rAcc += col[0]; gAcc += col[1]; bAcc += col[2];
      }
    }
    const i = (y * N + x) * 4;
    if (aAcc > 0) {
      px[i] = Math.round(clamp(rAcc / aAcc, 0, 255));
      px[i + 1] = Math.round(clamp(gAcc / aAcc, 0, 255));
      px[i + 2] = Math.round(clamp(bAcc / aAcc, 0, 255));
      px[i + 3] = Math.round((aAcc / (SS * SS)) * 255);
    }
  }
}

const raw = Buffer.alloc((N * 4 + 1) * N);
for (let y = 0; y < N; y++) {
  raw[y * (N * 4 + 1)] = 0;
  px.copy(raw, y * (N * 4 + 1) + 1, y * N * 4, (y + 1) * N * 4);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
for (const p of ['build/icon.png', 'src/renderer/icon.png']) {
  fs.writeFileSync(path.join(__dirname, '..', p), png);
}
console.log('ikona', png.length, 'B');
