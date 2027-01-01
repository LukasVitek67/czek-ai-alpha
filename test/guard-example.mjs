// Výstup programu proti ukázce z dokumentu (src/guard/example.mjs).   node test/guard-example.mjs
import assert from 'node:assert'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { Example, compare, jsonIn, samplesIn, near } from '../src/guard/example.mjs'; import { reviewText } from '../src/guard/review.mjs';
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/program'), ex = new Example(), base = { request: 'napiš program souhrn.mjs podle ZADANI.md', dir, files: ['ZADANI.md'], command: 'node souhrn.mjs faktury.csv' };
const good = { mesice: [{ mesic: '2026-11', celkem: 17749.9, kategorie: { 'Služby': 16500, 'Zboží': 1249.9 } }, { mesic: '2026-12', celkem: 9058.5, kategorie: { 'Zboží': 9780, 'Ostatní': 129 } }], celkem: 26808.4, pocet: 7 }, S = (o) => JSON.stringify(o, null, 2), run = (o, more = {}) => ex.check({ ...base, output: typeof o === 'string' ? o : S(o), ...more });
// skutečný případ: kategori místo kategorie
const bad = JSON.parse(S(good).replaceAll('"kategorie"', '"kategori"')), said = run(bad); assert.match(said, /example in ZADANI\.md: in `mesice\[\]` the example has `kategorie`, the output has `kategori` instead/);
assert.equal(run(good), '', 'správný výstup; jiné kategorie v jiném měsíci nejsou chyba'); assert.equal(run({ ...good, mesice: [{ mesic: '2026-11', celkem: 1, kategorie: { Doprava: 1 } }] }), '', 'klíče z dat se neporovnávají');
assert.match(run({ ...good, celkem: '26808.40' }), /`celkem` is a number in the example, a string in the output/); assert.match(run({ mesice: good.mesice, celkem: 1 }), /the top level the example has `pocet`, the output does not/);
assert.match(run({ ...good, mesice: { '2026-11': good.mesice[0] } }), /`mesice` is an array in the example, an object in the output/); assert.equal(run({ ...good, navic: 1 }), '', 'pole navíc nevadí'); assert.equal(run({ ...good, mesice: [] }), '', 'prázdný seznam');
// kdy mlčet
for (const [o, m, why] of [['hotovo', {}, 'obyčejný text'], [{ name: 'x', version: '1' }, {}, 'jiný JSON'], [bad, { command: 'cat vystup.json' }, 'jen výpis souboru'], [bad, { exit: 1 }, 'spadlo'], [bad, { files: [] }, 'bez dokumentu'], [bad, { files: ['neni.md'] }, 'chybějící dokument']]) assert.equal(run(o, m), undefined, why);
process.env.CZEK_EXAMPLE = '0'; assert.equal(run(bad), undefined, 'vypínač'); delete process.env.CZEK_EXAMPLE;
assert.match(ex.check({ request: 'vypiš to takhle:\n```json\n{ "jmeno": "Eva", "vek": 30, ... }\n```', command: 'node a.js', output: '{"jmeno":"Petr","věk":30}' }), /example in the request/, 'ukázka přímo ve zprávě, s třemi tečkami');
// výpis kolem JSON a JSON po řádcích
assert.deepEqual(jsonIn('čtu soubor\n{\n "a": 1\n}\nExit code: 0'), { a: 1 }); assert.deepEqual(jsonIn('{"a":1}\n{"a":2}\n'), { a: 1 }); assert.deepEqual(jsonIn('{\n "a": 1\n}\n---\nSoubor neexistuje\n{\n "b": 1\n}'), { a: 1 }); assert.equal(jsonIn('[1/3] překládám'), undefined); assert.equal(jsonIn(''), undefined);
assert.equal(samplesIn('```json\n{ "a": "http://x", // adresa\n "b": [1, …] }\n```').length, 1); assert.equal(samplesIn('```js\nconst a = 1\n```').length, 0);
assert.ok(near('kategorie', 'kategori') && near('mesic_celkem', 'mesicCelkem') && near('rezervaci', 'rezervace') && !near('jmeno', 'prijmeni') && !near('od', 'do'));
assert.equal(compare({ a: 1, b: 2 }, { x: 1, y: 2 }), null, 'nesouvisí'); assert.deepEqual(compare([{ id: 1, nazev: 'x' }], [{ id: 1, nazev: 'y' }, { id: 2 }]), [], 'nepovinné pole stačí jednou');
assert.match(ex.once('s', said), /^czek-ai: this output/); assert.ok(ex.once('s', said)); assert.equal(ex.once('s', said), '', 'potřetí už ne'); assert.ok(ex.once('jiny', said));
assert.match(reviewText({ request: base.request, example: said }), /The last output of your program is still not right: this output differs/); assert.doesNotMatch(reviewText({ request: base.request }), /still not right/);
assert.match(reviewText({ request: base.request, fits: base.command }), /3\. `node souhrn\.mjs faktury\.csv` already ran after your last change/); assert.match(reviewText({ request: base.request, fits: base.command, example: said }), /3\. After your last change run the real thing/);
console.log('guard-example OK');
