// Nástroj photos (src/guard/photos.mjs): paleta má vždy čitelný kontrast, cesta nesmí ven z projektu; CZEK_PHOTOS_NET=1 = skutečné stažení.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { palette, getPhotos, report } from '../src/guard/photos.mjs';
import { fits } from '../src/guard/photoindex.mjs';
const lum = (c) => { const [L, C, h] = c.split(' ').map(Number), a = C * Math.cos(h * Math.PI / 180), b = C * Math.sin(h * Math.PI / 180), l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.291485548 * b) ** 3, k = (x) => Math.min(1, Math.max(0, x));
  return .2126 * k(4.0767416621 * l - 3.3077115913 * m + .2309699292 * s) + .7152 * k(-1.2684380046 * l + 2.6097574011 * m - .3413193965 * s) + .0722 * k(-.0041960863 * l - .7034186147 * m + 1.707614701 * s); };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
for (let hue = 0; hue < 360; hue += 10) for (const set of Object.values(palette([{ hue, bins: [[hue, 5, .1]] }]))) {
  const t = Object.fromEntries([...set.matchAll(/--([\w-]+): oklch\(([^)]+)\)/g)].map((m) => [m[1], m[2]]));
  for (const [a, b] of [['ink', 'bg'], ['ink', 'surface'], ['muted', 'bg'], ['muted', 'surface'], ['on-accent', 'accent'], ['accent', 'bg'], ['accent', 'surface']]) assert.ok(ratio(t[a], t[b]) >= 4.5, `${a}/${b} odstín ${hue}: ${ratio(t[a], t[b]).toFixed(2)}`);
}
assert.ok(!/ 300\)/.test(palette([{ hue: 300, bins: [[300, 9, .2], [140, 1, .1]] }]).light.match(/--accent: [^;]+/)[0]), 'fialová není akcent');
for (const f of ['cdp.mjs', 'photos.mjs', 'sitebase.mjs', 'fontpairs.mjs', 'game.mjs', 'gamebase.js', 'photoindex.mjs', 'photo-index.json.gz']) assert.equal(fs.readFileSync(new URL('../skills/czek-look/scripts/' + f, import.meta.url), 'utf8').replace(/\r/g, ''), fs.readFileSync(new URL('../src/guard/' + f, import.meta.url), 'utf8').replace(/\r/g, ''), f + ' ve skillu je stejný jako v src/guard');
// stejné tvary fotek pro místní rejstřík i hledání na síti
assert.ok(fits.square(1) && !fits.square(1.5) && !fits.square(0.7));
const d = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-ph-'));
try {
  await assert.rejects(getPhotos(d, [{ query: 'x' }], { folder: '../ven' }), /inside the project|Chrome or Edge/);
  if (process.env.CZEK_PHOTOS_NET === '1') { fs.mkdirSync(path.join(d, 'images')); fs.writeFileSync(path.join(d, 'images/bakery-bread.jpg'), 'moje'); const r = await getPhotos(d, [{ query: 'bakery bread', count: 2 }]); assert.equal(r.photos.length, 2); assert.equal(fs.readFileSync(path.join(d, 'images/bakery-bread.jpg'), 'utf8'), 'moje', 'nepřepsat'); for (const x of r.photos) assert.ok(fs.statSync(path.join(d, x.file)).size > 20000 && /cc0|pdm/.test(x.license)); console.log(report(r).split('\n').slice(0, 2).join('\n')); }
  console.log('guard-photos OK (kontrast palety pro 36 odstínů, fialová ven, cesta v projektu, kopie ve skillu shodná)');
} finally { fs.rmSync(d, { recursive: true, force: true }); }
