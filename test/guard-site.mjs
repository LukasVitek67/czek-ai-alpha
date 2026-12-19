// site_start (src/guard/photos.mjs + sitebase.mjs + fontpairs.mjs): základ stylů vznikne i bez fotek, nic nepřepíše, neuteče z projektu, návod zná jen existující třídy.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { siteTool } from '../src/guard/photos.mjs'; import { baseCss, guide, pickCharacter, CHARACTERS } from '../src/guard/sitebase.mjs'; import { PAIRS, pickPair, fontCss } from '../src/guard/fontpairs.mjs';
assert.deepEqual(PAIRS, JSON.parse(fs.readFileSync(new URL('../skills/czek-fonts/fonts.json', import.meta.url), 'utf8')).pairs, 'písma = kopie czek-fonts');
const q = () => ({ describe: q, optional: q }), plug = { tool: Object.assign((x) => x, { schema: { string: q, enum: q } }) };
const d = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-site-'));
try {
  const t = siteTool(plug, { directory: d }, { baseCss, guide, pickPair, fontCss, pickCharacter }), run = (a) => t.execute({ about: 'pražírna kávy', photos: '', ...a });
  for (const about of ['Jednoduchá kalkulačka', 'a calculator web app', 'to-do list']) assert.match(await run({ about }), /this is an app people use/i, about); // nástroj není web: žádné fotky
  assert.equal(fs.existsSync(path.join(d, 'site.css')), false); assert.ok(new Set(['kavárna', 'truhlář', 'hotel', 'fitness', 'květinářství', 'kapela'].map(pickCharacter)).size >= 3, 'weby nemají jednu kostru');
  for (const character of Object.keys(CHARACTERS)) assert.match(baseCss({ colors: '', font: fontCss(pickPair('x')), character }), character === 'split' ? /\.top/ : new RegExp('character: ' + character));
  fs.writeFileSync(path.join(d, 'site.css'), 'moje');
  assert.match(await run({}), /site-2\.css/); assert.equal(fs.readFileSync(path.join(d, 'site.css'), 'utf8'), 'moje', 'nepřepsat');
  const css = fs.readFileSync(path.join(d, 'site-2.css'), 'utf8');
  assert.doesNotMatch(css, /undefined|NaN|\$\{/); assert.equal(css.split('{').length, css.split('}').length);
  const vars = new Set([...css.matchAll(/(--[\w-]+):/g)].map((m) => m[1])); for (const [, v] of css.matchAll(/var\((--[\w-]+)\)/g)) assert.ok(vars.has(v), v);
  for (const [, c] of guide('x.css').matchAll(/class="([^"]+)"/g)) for (const n of c.split(' ')) assert.ok(css.includes('.' + n), 'třída ' + n);
  assert.match(await run({ folder: 'web', theme: 'dark' }), /Written: web\/site\.css \(dark/); assert.match(await run({ folder: '../ven' }), /inside the project/); assert.ok(!fs.existsSync(path.join(d, '../ven')));
  const { unusedPhotos } = await import('../src/guard/webcheck.mjs'), w = path.join(d, 'web'); fs.mkdirSync(path.join(w, 'images')); for (const n of ['a', 'b']) fs.writeFileSync(path.join(w, `images/${n}.jpg`), 'x'); fs.writeFileSync(path.join(w, 'index.html'), '<img src="images/a.jpg">');
  assert.deepEqual(unusedPhotos(w), ['images/b.jpg']); fs.writeFileSync(path.join(w, 'site.css'), 'body{}'); assert.deepEqual(unusedPhotos(w), [], 'cizí web bez hlášení');
  console.log('guard-site OK');
} finally { fs.rmSync(d, { recursive: true, force: true }); }
