// Úprava ohlášená programem → rozdíl pro kartu v okně (src/agents/change.js) a přesměrování kroků (src/stepCards.js).   node test/agent-change.js
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'); const { changeOf, claudeChange, codexChange } = require('../src/agents/change'), { patchSteps, czekStep } = require('../src/stepCards');
assert.deepStrictEqual(claudeChange('Edit', { file_path: 'C:\\p\\a.js', old_string: 'a\nb\nc', new_string: 'a\nX\nY\nc' }), { file: 'C:/p/a.js', before: 'a\nb\nc', after: 'a\nX\nY\nc', additions: 2, deletions: 1 });
const d = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-chg-')); fs.writeFileSync(path.join(d, 'x.txt'), 'staré\n');
assert.deepStrictEqual([claudeChange('Write', { file_path: 'x.txt', content: 'nové\n' }, d), claudeChange('Write', { file_path: 'n.txt', content: 'a\nb\n' }, d)].map((c) => [c.before, c.additions, c.deletions]), [['staré\n', 1, 1], ['', 2, 0]]); fs.rmSync(d, { recursive: true });
assert.strictEqual(claudeChange('MultiEdit', { file_path: 'a', edits: [{ old_string: '1', new_string: '2' }, { old_string: '3', new_string: '4' }] }).additions, 2); assert.strictEqual(claudeChange('Read', { file_path: 'a' }), null);
const p = codexChange([{ path: 'a.js', kind: { type: 'update' }, diff: '@@ -1,2 +1,2 @@\n x\n-y\n+z\n' }]); assert.deepStrictEqual([p.additions, p.deletions, /^--- a\.js\n\+\+\+ a\.js\n@@/.test(p.patch)], [1, 1, true]);
assert.deepStrictEqual([codexChange([{ path: 'n', kind: { type: 'add' }, diff: 'a\n' }]).after, codexChange([{ path: 'n', kind: { type: 'delete' }, diff: 'a\n' }]).deletions, codexChange([{ path: 'a', diff: 'x' }, { path: 'b', diff: 'y' }])], ['a\n', 1, null]);
assert.strictEqual(changeOf({ file: 'a', before: 'x'.repeat(70000), after: '' }), null, 'obří rozdíl se neukládá'); assert.strictEqual(changeOf({ file: 'a', before: 'x', after: 'x' }), null);
// přesměrování: jedno místo, bez něj beze změny
const src = 'const r=E(()=>Is.render(i().tool)??yUe)', out = patchSteps(src); assert.ok(out !== src && !/undefined/.test(out.slice(0, 40))); assert.strictEqual(patchSteps('nic'), 'nic'); assert.strictEqual(patchSteps(src + src), src + src);
global.window = {}; const reg = { render: (n) => ({ bash: (q) => ['bash', q.tool, q.input.command, q.metadata.x, q.output], edit: (q) => q.metadata })[n] }, step = (tool, kind) => czekStep({ tool, state: { input: { kind } } }, reg);
assert.deepStrictEqual(step('codex', 'bash')({ tool: 'codex', input: { command: 'ls' }, output: 'o' }), ['bash', 'bash', 'ls', undefined, 'o']); assert.strictEqual(step('codex', 'bash'), step('antigravity', 'bash'), 'stejná komponenta, karta se nestaví znovu');
assert.strictEqual(step('codex', undefined), undefined); assert.strictEqual(step('bash', 'bash'), undefined, 'běžných nástrojů se to netýká'); assert.strictEqual(step('codex', 'web'), undefined, 'bez karty zůstane obecný krok');
const run = new Function('E', 'Is', 'i', 'yUe', out + ';return r'); assert.strictEqual(typeof run((f) => f(), reg, () => ({ tool: 'codex', state: { input: { kind: 'bash' } } }), 'G'), 'function'); assert.strictEqual(run((f) => f(), reg, () => ({ tool: 'photos', state: {} }), 'G'), 'G');
console.log('agent-change OK');
