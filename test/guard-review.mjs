// Kontrola proti zadání (src/guard/review.mjs): kdy se pošle a co v ní je.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { REVIEW_PREFIX, reviewDue, reviewText, specFiles } from '../src/guard/review.mjs';
import { isInternalPrompt, taskKind } from '../src/guard/task-kind.mjs';
const S = (n) => new Set(Array.from({ length: n }, (_, i) => 'c' + i)), done = { action: true, wrote: true, writes: S(2), calls: S(3) };
assert.ok(reviewDue(done)); assert.ok(reviewDue({ ...done, writes: S(1), calls: S(9) }), 'hodně práce s jednou úpravou');
for (const [k, v] of [['action', false], ['wrote', false], ['plan', true], ['reviewed', {}], ['writes', S(1)]]) assert.ok(!reviewDue({ ...done, [k]: v }), k); assert.ok(!reviewDue(undefined));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-rev-')); fs.mkdirSync(path.join(dir, 'docs')); fs.writeFileSync(path.join(dir, 'docs/ISSUE-42.md'), 'x'); fs.writeFileSync(path.join(dir, 'zadání úkolu.md'), 'x');
assert.deepEqual(specFiles('udělej prosím issue docs/ISSUE-42.md a ať projdou testy', dir), ['docs/ISSUE-42.md']); assert.deepEqual(specFiles('podle `docs/ISSUE-42.md`, díky. Taky neni.md a /etc/x.md', dir), ['docs/ISSUE-42.md']);
assert.deepEqual(specFiles('udělej web', dir), []); assert.deepEqual(specFiles('docs/ISSUE-42.md', ''), []);
const t = reviewText({ request: 'udělej A a B', files: ['docs/ISSUE-42.md'] }); assert.ok(t.startsWith(REVIEW_PREFIX) && t.includes('udělej A a B') && /docs\/ISSUE-42\.md: read it again/.test(t) && /After your last change run the real thing/.test(t));
assert.ok(reviewText({ request: 'x', see: 'Open it with browser open app="." and click.' }).includes('3. Open it with browser'), 'okno appky v téže zprávě'); assert.ok(reviewText({ request: 'a'.repeat(9000) }).length < 3800, 'dlouhé zadání zkrácené');
assert.ok(isInternalPrompt(t), 'zpráva guardu, ne uživatele'); assert.equal(taskKind(reviewText({ request: 'udělej web pro kavárnu' })), null, 'nemění postup ani model');
// domluvy projektu: vezmou se z README, „pravidla hry“ ne; co chtějí ke každé změně a nezměnilo se, se řekne jmenovitě
{ const { projectRules, untouched } = await import('../src/guard/review.mjs'), d = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-rules-')), w = (f, t) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); }, old = new Date(Date.now() - 60000);
  w('README.md', '# X\n\n## Pravidla hry\n\nKaždé kolo hodíš kostkou, viz `src/a.js`.\n'); w('src/a.js', '1'); assert.equal(projectRules(d), null, 'pravidla hry nejsou domluvy');
  w('README.md', '# X\n\n## Domluvy\n\n- Peníze jsou v haléřích (`src/a.js`).\n- Ke každé změně patří test do `test/` a řádek do `CHANGELOG.md`, ne do `neni.md`.\n\n## Dál\n\nnic\n'); w('test/a.test.js', '1'); w('CHANGELOG.md', '# Z\n');
  const r = projectRules(d); assert.equal(r.file, 'README.md'); assert.ok(r.text.includes('haléřích') && !r.text.includes('nic')); for (const f of ['test/a.test.js', 'CHANGELOG.md']) fs.utimesSync(path.join(d, f), old, old);
  const since = Date.now() - 20000; assert.deepEqual(untouched(d, r, since), ['test/', 'CHANGELOG.md']); w('test/b.test.js', '1'); assert.deepEqual(untouched(d, r, since), ['CHANGELOG.md']); w('CHANGELOG.md', '# Z\n- x\n'); assert.deepEqual(untouched(d, r, since), []); assert.deepEqual(untouched(d, null, since), []);
  const t2 = reviewText({ request: 'x', rules: r, missed: ['CHANGELOG.md'] }); assert.match(t2, /rules of this project \(README\.md\)/); assert.match(t2, /not changed CHANGELOG\.md yet/); fs.rmSync(d, { recursive: true, force: true }); }
{ const { langOf, finalForm } = await import('../src/guard/lang.mjs');
  for (const [t, l] of [['klientka si stěžuje že jí to pustilo na kurt, oprav to', 'Czech'], ['jo a to zaokrouhlení jsem popletl', 'Czech'], ['udelej to znova', 'Czech'], ['urob mi web pre kaviareň', 'Slovak'], ['please add a filter', 'English'], ['fix `přidej()` in app.js', 'English'], ['index.html', '']]) assert.equal(langOf(t), l, t);
  assert.match(finalForm('oprav to'), /in Czech/); assert.match(reviewText({ request: 'přidej filtr' }), /Write it in Czech/); assert.match(reviewText({ request: '#1' }), /in the user's language/); }
console.log('guard-review OK');
