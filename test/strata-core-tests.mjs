// IT 87: seznam core testů drivera (tools/strata-loop/core-tests.mjs + test/core-tests.json).
// Regresní past IT 86: běhající driver měl v načteném loop.mjs jen 5 ze 8 core testů a runCoreTests tiché
// `continue` na chybějícím souboru → tests.json se zmenšilo bez stopy a soudce o 3 jádrových testech nevěděl.
// Ošetření: seznam řídí repozitář a chybějící soubor se plánuje jako MISSING. Test je offline, ~10 ms.
import assert from 'node:assert';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CORE_TESTS, loadCoreTests, planCoreTests } from '../tools/strata-loop/core-tests.mjs';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');

// 1) Komitovaný seznam: exists, je to neprázdný seznam řetězců, každá položka ukazuje na existující soubor
//    (ochrana proti překlepům v json – driver by jinak hlásil MISSING na vlastní test).
const committed = loadCoreTests(repo);
assert.strictEqual(committed.source, join(repo, 'test', 'core-tests.json'), 'commitnutý json má být zdroj');
assert.ok(committed.list.length >= DEFAULT_CORE_TESTS.length, 'json musí mít aspoň tolik testů jako fallback');

// 2) Regrese proti IT 86: žádný z 8 původních core testů nesmí z json zmizet (tiché ubývání).
for (const t of DEFAULT_CORE_TESTS) assert.ok(committed.list.includes(t), `core test ${t} musí být v test/core-tests.json`);

// 3) Plán: soubor chybí → missing:true (driver zapíše MISSING), existuje → missing:false.
const tmp = mkdtempSync(join(tmpdir(), 'strata-core-'));
try {
  mkdirSync(join(tmp, 'test'));
  writeFileSync(join(tmp, 'test/core-tests.json'), JSON.stringify({ tests: ['test/a.js', 'test/b.js'] }));
  writeFileSync(join(tmp, 'test/a.js'), '// x');
  const plan = planCoreTests(tmp);
  assert.deepStrictEqual(plan, [{ t: 'test/a.js', missing: false }, { t: 'test/b.js', missing: true }],
    'chybějící soubor musí být v plánu označen missing, ne zahazen');
} finally { rmSync(tmp, { recursive: true, force: true }); }

// 4) Fallback: bez json (částečný checkout) → DEFAULT_CORE_TESTS; poškozený json → také fallback, bez padu.
const tmp2 = mkdtempSync(join(tmpdir(), 'strata-core2-'));
try {
  const noJson = loadCoreTests(tmp2);
  assert.deepStrictEqual(noJson.list, DEFAULT_CORE_TESTS, 'bez json fallback na default');
  mkdirSync(join(tmp2, 'test'));
  writeFileSync(join(tmp2, 'test/core-tests.json'), '{ rozbité');
  assert.deepStrictEqual(loadCoreTests(tmp2).list, DEFAULT_CORE_TESTS, 'poškozený json nesmí shodit drivera');
  // prázdný seznam v json = fallback (driver by jinak neměl co měřit)
  writeFileSync(join(tmp2, 'test/core-tests.json'), JSON.stringify({ tests: [] }));
  assert.strictEqual(loadCoreTests(tmp2).source, 'default', 'prázdný json → default');
} finally { rmSync(tmp2, { recursive: true, force: true }); }

console.log('strata-core-tests OK: json platný, všech 8 původních core testů pokryto, chybějící soubor = MISSING, fallback funguje');