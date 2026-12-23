'use strict';
// Logo: jedna kresba na všech místech (tools/make-icon.js) a barvy vzhledu, na kterých jde číst.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const icon = require('../src/logo');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p));

const big = icon.paths(icon.BIG), small = icon.paths(icon.SMALL);
const preload = read('src/ocPreload.js').toString('utf8');
assert.ok(preload.includes(big.letter) && preload.includes(big.tick), 'značka v appce = generátor');
const svg = read('vscode/czek-ai/media/icon.svg').toString('utf8');
assert.ok(svg.includes(small.letter) && svg.includes(small.tick), 'ikona rozšíření = generátor');
for (const [p, n] of [['build/icon.png', 512], ['src/renderer/icon.png', 256], ['vscode/czek-ai/media/icon.png', 128]]) {
  const b = read(p);
  assert.strictEqual(b.readUInt32BE(16), n, `${p} šířka`); assert.strictEqual(b.readUInt32BE(20), n, `${p} výška`);
}
const ico = read('build/icon.ico'), sizes = [];
for (let i = 0; i < ico.readUInt16LE(4); i++) {
  const e = 6 + 16 * i, at = ico.readUInt32LE(e + 12);
  assert.strictEqual(ico.readUInt32BE(at + 16), ico[e] || 256, 'velikost v hlavičce = v obrázku');
  sizes.push(ico[e] || 256);
}
assert.ok([16, 24, 32, 48, 256].every((n) => sizes.includes(n)), `velikosti v ico: ${sizes}`);

// kontrast (WCAG): text ≥ 4,5 : 1, čáry a ikony v akcentu ≥ 3 : 1, v obou motivech
const { LOOK_CSS } = require('../src/ocLook');
const lum = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const theme = (name) => { const i = LOOK_CSS.indexOf(`:root[data-color-scheme="${name}"]`), t = LOOK_CSS.slice(i, LOOK_CSS.indexOf('}', i)); return (v) => { const m = t.match(new RegExp(`--${v}: (#[0-9a-f]{6})`)); assert.ok(m, `${name} --${v}`); return m[1]; }; };
let low = 99;
for (const name of ['dark', 'light']) {
  const c = theme(name);
  for (const bg of ['background-base', 'v2-background-bg-deep', 'surface-raised-base', 'czek-ask']) {
    for (const [fg, min] of [['text-strong', 7], ['text-base', 7], ['text-weak', 4.5], ['text-interactive-base', 4.5], ['markdown-text', 7], ['czek-accent', 3]]) {
      const r = ratio(c(fg), c(bg)); low = Math.min(low, r / min);
      assert.ok(r >= min, `${name}: --${fg} na --${bg} = ${r.toFixed(2)}, chce ${min}`);
    }
  }
  assert.ok(ratio(c('czek-on-accent'), c('czek-accent-strong')) >= 7 && ratio(c('czek-on-accent'), c('czek-accent-hover')) >= 7, `${name}: text na žluté`);
}
assert.strictEqual((LOOK_CSS.match(/@font-face/g) || []).length, 2, 'písmo je v CSS');
console.log(`logo OK (4 soubory, ico ${sizes.join('/')}; kontrast obou motivů, nejtěsnější ${low.toFixed(2)}× nad mezí)`);
