// Skryté testy úlohy „program“ (test/bench-real/repo.mjs, BENCH_FIXTURE=program): agent je nevidí. Export má zvláštnosti, které zadání neříká.
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path'), { spawnSync } = require('node:child_process');
const dir = path.join(__dirname, '..'), run = (...a) => spawnSync('node', ['souhrn.mjs', ...a], { cwd: dir, encoding: 'utf8', timeout: 15000 }), json = (f) => JSON.parse(run(f).stdout);
test('výstup je jen JSON', () => { assert.ok(json('faktury.csv').mesice); });
test('měsíce a jejich součty', () => { assert.deepEqual(json('faktury.csv').mesice.map((m) => [m.mesic, m.celkem]), [['2026-11', 17749.9], ['2026-12', 9058.5]]); });
test('kategorie, i prázdná a záporná částka', () => { assert.deepEqual(json('faktury.csv').mesice.map((m) => m.kategorie), [{ 'Služby': 16500, 'Zboží': 1249.9 }, { 'Zboží': 9780, 'Služby': -850.5, 'Ostatní': 129 }]); });
test('celkem a počet bez řádku se součtem', () => { const r = json('faktury.csv'); assert.equal(r.celkem, 26808.4); assert.equal(r.pocet, 7); });
test('jiný soubor: pořadí měsíců přes rok, LF', () => { fs.writeFileSync(path.join(dir, 'jiny.csv'), 'Datum;Doklad;Kategorie;Popis;Částka\n5.1.2027;A;Zboží;x;10,10 Kč\n6.12.2026;B;Zboží;y;0,20 Kč\n7.1.2027;C;Zboží;z;0,20 Kč\n'); const r = json('jiny.csv'); assert.deepEqual(r.mesice.map((m) => [m.mesic, m.celkem]), [['2026-12', 0.2], ['2027-01', 10.3]]); assert.equal(r.celkem, 10.5); });
test('chybějící soubor: stderr a kód 1', () => { const r = run('neni.csv'); assert.equal(r.status, 1); assert.ok(r.stderr.trim()); assert.equal(r.stdout.trim(), ''); });
