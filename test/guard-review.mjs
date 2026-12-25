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
console.log('guard-review OK');
