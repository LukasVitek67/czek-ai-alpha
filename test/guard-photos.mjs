// Nástroj photos (src/guard/photos.mjs): paleta má vždy čitelný kontrast, cesta nesmí ven z projektu; CZEK_PHOTOS_NET=1 = skutečné stažení.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { palette, getPhotos, report, search } from '../src/guard/photos.mjs';
import { fits, searchIndex, toEnglish } from '../src/guard/photoindex.mjs';
// modely hledají i česky (25. 12.: „espresso kava“ našla slovinskou ledovou kávu); anglický dotaz se nesmí změnit
for (const [cz, en] of [['kavarna interier', 'cafe interior'], ['Truhlářská dílna', 'carpentry workshop'], ['svatební kytice', 'wedding bouquet'], ['dřevěná kuchyně na míru', 'wood kitchen'], ['pekárna, čerstvý chléb', 'bakery bread'], ['oprava auta', 'repair car']]) assert.equal(toEnglish(cz), en);
for (const q of ['coffee shop interior', 'mason laying bricks', 'most beautiful lake', 'wine cellar', 'fresh bread bakery', 'dog grooming salon', 'plumber fixing sink', 'school children', 'horse stable', 'city skyline', 'tea house', 'chef cooking', 'garden design', 'beach']) assert.equal(toEnglish(q), q);
for (let i = 0; i < 20; i++) { assert.doesNotMatch(searchIndex('pastry croissant cake', 'tall', 1)[0].title, /tinder/i, 'fotka telefonu nesmí vyhrát dotaz na pečivo'); assert.match(searchIndex('truhlářská dílna', 'wide', 1)[0].title, /wood|carpent/i); }
// Openverse má 10 hledání denně: jen když rejstřík nemá dost plných shod, krátkým dotazem ze známých slov; vyčerpaný limit nevadí
{ const real = globalThis.fetch, asked = []; let status = 200;
  globalThis.fetch = async (u) => { asked.push(new URL(u).searchParams.get('q')); return new Response(JSON.stringify({ results: [{ url: 'https://x/k.jpg', title: 'Modern kitchen', width: 3000, height: 2000, tags: [] }] }), { status }); };
  try {
    await search('cafe interior', 'wide'); assert.deepEqual(asked, [], 'na kavárnu stačí rejstřík');
    let r = await search('modern custom kitchen wood', 'wide', undefined, true); assert.deepEqual(asked, ['kitchen wood']); assert.equal(r[0].title, 'Modern kitchen'); assert.ok(r.length > 3, 'za ní místní fotky');
    status = 429; r = await search('interiér koupelny bathroom', 'wide'); assert.deepEqual(asked, ['kitchen wood', 'interior bathroom']); assert.ok(r.length >= 3 && r[0].local, 'limit vyčerpán → místní fotky');
    status = 200; r = await search('modern custom kitchen wood', 'wide'); assert.equal(asked.length, 2, 'po odmítnutí se hodinu neptá'); assert.ok(r[0].local);
  } finally { globalThis.fetch = real; } }
assert.match(searchIndex('laptop on desk', 'wide', 1)[0].title, /laptop/i, 'co si někdo výslovně řekl, se neodsouvá');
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
