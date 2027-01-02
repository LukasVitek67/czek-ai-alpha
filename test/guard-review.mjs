// Kontrola proti zadání (src/guard/review.mjs): kdy se pošle a co v ní je.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { REVIEW_PREFIX, specNamed, reviewDue, reviewText, specFiles, claimsTests, wantsTests } from '../src/guard/review.mjs';
import { isInternalPrompt, taskKind } from '../src/guard/task-kind.mjs';
const S = (n) => new Set(Array.from({ length: n }, (_, i) => 'c' + i)), done = { action: true, wrote: true, writes: S(2), calls: S(3) };
assert.ok(reviewDue(done)); assert.ok(reviewDue({ ...done, writes: S(1), calls: S(9) }), 'hodně práce s jednou úpravou');
for (const [k, v] of [['action', false], ['wrote', false], ['plan', true], ['reviewed', {}], ['writes', S(1)]]) assert.ok(!reviewDue({ ...done, [k]: v }), k); assert.ok(!reviewDue(undefined));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-rev-')); fs.mkdirSync(path.join(dir, 'docs')); fs.writeFileSync(path.join(dir, 'docs/ISSUE-42.md'), 'x'); fs.writeFileSync(path.join(dir, 'zadání úkolu.md'), 'x');
assert.deepEqual(specFiles('udělej prosím issue docs/ISSUE-42.md a ať projdou testy', dir), ['docs/ISSUE-42.md']); assert.deepEqual(specFiles('podle `docs/ISSUE-42.md`, díky. Taky neni.md a /etc/x.md', dir), ['docs/ISSUE-42.md']);
assert.ok(reviewDue({ ...done, writes: S(1), calls: S(2), spec: true }), 'jediný soubor podle dokumentu'); assert.ok(!reviewDue({ ...done, writes: S(1), calls: S(2), spec: true, reviewed: { writes: 1 } }), 'jen jednou');
fs.writeFileSync(path.join(dir, 'data.csv'), 'x'); assert.equal(specNamed('napiš program podle docs/ISSUE-42.md', dir), true); assert.equal(specNamed('sečti data.csv', dir), false, 'data nejsou zadání'); assert.equal(specNamed('změň barvu', dir), false);
assert.deepEqual(specFiles('udělej web', dir), []); assert.deepEqual(specFiles('docs/ISSUE-42.md', ''), []);
const t = reviewText({ request: 'udělej A a B', files: ['docs/ISSUE-42.md'] }); assert.ok(t.startsWith(REVIEW_PREFIX) && t.includes('udělej A a B') && /docs\/ISSUE-42\.md: read it again/.test(t) && /After your last change run the real thing/.test(t));
assert.ok(reviewText({ request: 'x', see: 'Open it with browser open app="." and click.' }).includes('3. Open it with browser'), 'okno appky v téže zprávě'); assert.ok(reviewText({ request: 'a'.repeat(9000) }).length < 3800, 'dlouhé zadání zkrácené');
assert.ok(isInternalPrompt(t), 'zpráva guardu, ne uživatele'); assert.equal(taskKind(reviewText({ request: 'udělej web pro kavárnu' })), null, 'nemění postup ani model');
{ const { sameWanted } = await import('../src/guard/review.mjs'); for (const x of ['inventura trvá skoro minutu. zrychli ji, ale výpis musí být úplně stejný', 'přepiš to na async, ať výsledek zůstane beze změny', 'refactor this, output must stay the same', 'Make export faster; the results must be byte-for-byte identical']) assert.ok(sameWanted(x), x);
  for (const x of ['zrychli inventuru', 'udělej stejnou stránku jako minule', 'dej tam stejný font', 'proč je výsledek stejný?', 'make it faster', 'same button on every page']) assert.ok(!sameWanted(x), x); assert.match(reviewText({ request: 'zrychli to, výstup musí být přesně stejný' }), /compare the two outputs with `diff`/); assert.doesNotMatch(reviewText({ request: 'zrychli to' }), /two outputs/); }
// domluvy projektu: vezmou se z README, „pravidla hry“ ne; co chtějí ke každé změně a nezměnilo se, se řekne jmenovitě
{ const { projectRules, untouched } = await import('../src/guard/review.mjs'), d = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-rules-')), w = (f, t) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); }, old = new Date(Date.now() - 60000);
  w('README.md', '# X\n\n## Pravidla hry\n\nKaždé kolo hodíš kostkou, viz `src/a.js`.\n'); w('src/a.js', '1'); assert.equal(projectRules(d), null, 'pravidla hry nejsou domluvy');
  w('README.md', '# X\n\n## Domluvy\n\n- Peníze jsou v haléřích (`src/a.js`).\n- Ke každé změně patří test do `test/` a řádek do `CHANGELOG.md`, ne do `neni.md`.\n\n## Dál\n\nnic\n'); w('test/a.test.js', '1'); w('CHANGELOG.md', '# Z\n');
  const r = projectRules(d); assert.equal(r.file, 'README.md'); assert.ok(r.text.includes('haléřích') && !r.text.includes('nic')); for (const f of ['test/a.test.js', 'CHANGELOG.md']) fs.utimesSync(path.join(d, f), old, old);
  const since = Date.now() - 20000; assert.deepEqual(untouched(d, r, since), ['test/', 'CHANGELOG.md']); w('test/b.test.js', '1'); assert.deepEqual(untouched(d, r, since), ['CHANGELOG.md']); w('CHANGELOG.md', '# Z\n- x\n'); assert.deepEqual(untouched(d, r, since), []); assert.deepEqual(untouched(d, null, since), []);
  // test bez cesty v uvozovkách
  const T = { text: '- Každá změna chování má test a řádek nahoře v `CHANGELOG.md`.' }, later = Date.now() + 60000; assert.deepEqual(untouched(d, T, later), ['any test', 'CHANGELOG.md']); assert.deepEqual(untouched(d, T, since), []);
  for (const text of ['- Před každou změnou spusť testy.', '- Run the tests before every commit.', '- Every change must pass the tests.', '- Testy jsou v `test/`.']) assert.ok(!untouched(d, { text }, later).includes('any test'), text); assert.deepEqual(untouched(d, { text: 'Add tests with every change.' }, later), ['any test']);
  assert.match(reviewText({ request: 'x', missed: ['any test'] }), /AGENTS\.md or CLAUDE\.md\) ask for a change in any test/);
  const t2 = reviewText({ request: 'x', rules: r, missed: ['CHANGELOG.md'] }); assert.match(t2, /rules of this project \(README\.md\)/); assert.match(t2, /not changed CHANGELOG\.md yet/); fs.rmSync(d, { recursive: true, force: true }); }
{ const { langOf, finalForm } = await import('../src/guard/lang.mjs');
  for (const [t, l] of [['klientka si stěžuje že jí to pustilo na kurt, oprav to', 'Czech'], ['jo a to zaokrouhlení jsem popletl', 'Czech'], ['udelej to znova', 'Czech'], ['urob mi web pre kaviareň', 'Slovak'], ['please add a filter', 'English'], ['fix `přidej()` in app.js', 'English'], ['index.html', '']]) assert.equal(langOf(t), l, t);
  assert.match(finalForm('oprav to'), /in Czech/); assert.match(reviewText({ request: 'přidej filtr' }), /Write it in Czech/); assert.match(reviewText({ request: '#1' }), /in the user's language/); }
for (const t of ['Hotovo. Všechny testy (npm test) procházejí.', 'All tests pass now.', 'Testy prošly: 15/15.', 'npm test is green.', 'Opravil jsem chybu a všechny testy jsou zelené.', '8 passing tests.']) assert.equal(claimsTests(t), true, t);
for (const t of ['Testy jsem nespustil.', 'Dva testy neprošly.', 'Tests do not pass yet.', 'Uprav kód, ať testy projdou.', 'Spusť npm test.', 'Hotovo, tlačítko je modré.', 'The tests failed.', 'Run it until the tests pass.']) assert.equal(claimsTests(t), false, t);
for (const t of ['Dokonči tenhle projekt podle README.md, ať projdou všechny testy (npm test).', 'udělej prosím issue a ať testy projdou', 'fix it so that all tests pass', 'make the tests pass']) assert.equal(wantsTests(t), true, t);
for (const t of ['napiš testy', 'změň barvu tlačítka', 'proč testy neprošly?']) assert.equal(wantsTests(t), false, t);
{ const a = { action: true, wrote: true, writes: new Set(['1']), calls: new Set(['1']) }; assert.equal(reviewDue(a), false); assert.equal(reviewDue({ ...a, unproven: true }), true, 'malá práce s neověřeným tvrzením'); assert.equal(reviewDue({ ...a, unproven: true, reviewed: { writes: 1 } }), false, 'po kontrole nic nezměnil'); assert.equal(reviewDue({ ...a, unproven: true, reviewed: { writes: 0 } }), true); assert.equal(reviewDue({ ...a, unproven: true, reviewed: { writes: 0 }, again: true }), false, 'nejvýš dvakrát'); assert.match(reviewText({ request: 'x', unproven: true }), /have not been run since your last change/); }
console.log('guard-review OK');

// zadání, které celé dokazují prošlé testy, kontrolu nepotřebuje; nic nového, dokument ani seznam bodů ale prošlé testy nedokážou
{
  const { onlyTests, reviewText } = await import('../src/guard/review.mjs');
  for (const t of ['Testy padají (npm test). Najdi chyby v src a oprav je, testy neměň.', 'oprav testy', 'tests are failing, fix them', 'npm test selhává na 3 místech, sprav to']) assert.ok(onlyTests(t), t);
  for (const t of ['Dokonči tenhle projekt podle README.md, ať projdou všechny testy.', 'udělej issue docs/ISSUE-42.md a ať projdou testy', 'přidej tlačítko a oprav testy', 'testy padají, oprav:\n- filtr\n- řazení', 'napiš testy', 'oprav menu']) assert.ok(!onlyTests(t), t);
  assert.match(reviewText({ request: 'x', test: { state: 'ok', what: 'npm test', n: 8 } }), /3\. `npm test` already passed after your last change \(8 tests\): do not run it again/);
  assert.match(reviewText({ request: 'x' }), /3\. After your last change run the real thing/);
}

// dokument se zadáním jde do kontroly celý, ať ho model nemusí číst znovu; dlouhý, netextový nebo chybějící si přečte sám
{
  const { specTexts, reviewText } = await import('../src/guard/review.mjs'), fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cz-spec-')); fs.writeFileSync(path.join(d, 'ISSUE.md'), '# Export\r\n- sloupec `rok`\r\n'); fs.writeFileSync(path.join(d, 'velky.md'), 'x'.repeat(9001)); fs.writeFileSync(path.join(d, 'plan.pdf'), '%PDF');
  const texts = specTexts(['ISSUE.md'], d), t = reviewText({ request: 'udělej ISSUE.md', files: ['ISSUE.md'], texts });
  assert.match(t, /the whole ISSUE\.md as it is now \(no need to read it again;[^)]*\):\n"""\n# Export\n- sloupec `rok`\n"""/); assert.doesNotMatch(t, /again now/);
  for (const f of [['velky.md'], ['plan.pdf'], ['neni.md'], ['ISSUE.md', 'velky.md']]) assert.deepEqual(specTexts(f, d), {}, f.join());
  assert.match(reviewText({ request: 'x', files: ['velky.md'], texts: {} }), /The requirements are in velky\.md: read it again now\./);
  fs.rmSync(d, { recursive: true, force: true });
}
