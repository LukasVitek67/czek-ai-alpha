// Úprava ohlášená programem → rozdíl pro kartu v okně (src/agents/change.js) a přesměrování kroků (src/stepCards.js).   node test/agent-change.js
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'); const { changeOf, claudeChange, codexChange, antigravityChange } = require('../src/agents/change'), { patchSteps, czekStep } = require('../src/stepCards');
assert.deepStrictEqual(claudeChange('Edit', { file_path: 'C:\\p\\a.js', old_string: 'a\nb\nc', new_string: 'a\nX\nY\nc' }), { file: 'C:/p/a.js', before: 'a\nb\nc', after: 'a\nX\nY\nc', additions: 2, deletions: 1 });
const d = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-chg-')); fs.writeFileSync(path.join(d, 'x.txt'), 'staré\n');
assert.deepStrictEqual([claudeChange('Write', { file_path: 'x.txt', content: 'nové\n' }, d), claudeChange('Write', { file_path: 'n.txt', content: 'a\nb\n' }, d)].map((c) => [c.before, c.additions, c.deletions]), [['staré\n', 1, 1], ['', 2, 0]]); fs.rmSync(d, { recursive: true });
assert.strictEqual(claudeChange('MultiEdit', { file_path: 'a', edits: [{ old_string: '1', new_string: '2' }, { old_string: '3', new_string: '4' }] }).additions, 2); assert.strictEqual(claudeChange('Read', { file_path: 'a' }), null);
const p = codexChange([{ path: 'a.js', kind: { type: 'update' }, diff: '@@ -1,2 +1,2 @@\n x\n-y\n+z\n' }]); assert.deepStrictEqual([p.additions, p.deletions, /^--- a\.js\n\+\+\+ a\.js\n@@/.test(p.patch)], [1, 1, true]);
assert.deepStrictEqual([codexChange([{ path: 'n', kind: { type: 'add' }, diff: 'a\n' }]).after, codexChange([{ path: 'n', kind: { type: 'delete' }, diff: 'a\n' }]).deletions, codexChange([{ path: 'a', diff: 'x' }, { path: 'b', diff: 'y' }])], ['a\n', 1, null]);
// Antigravity: diff v content, záloha edit_file / write_file
assert.deepStrictEqual(antigravityChange({ content: [{ type: 'diff', path: '/C:/p/a.js', oldText: 'x\n', newText: 'x\ny\n' }] }), { file: 'C:/p/a.js', before: 'x\n', after: 'x\ny\n', additions: 1, deletions: 0 });
assert.strictEqual(antigravityChange({ content: [{ type: 'diff', path: 'a', oldText: '', newText: '1' }, { type: 'diff', path: 'b', oldText: '', newText: '2' }] }), null);
assert.deepStrictEqual(antigravityChange({ rawInput: { Path: 'C:\\p\\b.js', Target: 'old', Replacement: 'new' } }), { file: 'C:/p/b.js', before: 'old', after: 'new', additions: 1, deletions: 1 });
assert.strictEqual(antigravityChange({ rawInput: { Path: 'b.js', Edits: [{ Target: 'a', Replacement: 'b' }, { Target: 'c', Replacement: 'd' }] } }).additions, 2);
assert.strictEqual(antigravityChange({ rawInput: { Path: 'n.js', Content: 'hi\n' } }).additions, 1);
assert.strictEqual(antigravityChange({ rawInput: { Path: 'n.js', Content: 'hi\n', Overwrite: true } }), null);
assert.strictEqual(changeOf({ file: 'a', before: 'x'.repeat(70000), after: '' }), null, 'obří rozdíl se neukládá'); assert.strictEqual(changeOf({ file: 'a', before: 'x', after: 'x' }), null);
// přesměrování: jedno místo, bez něj beze změny
const src = 'const r=E(()=>Is.render(i().tool)??yUe)', out = patchSteps(src); assert.ok(out !== src && !/undefined/.test(out.slice(0, 40))); assert.strictEqual(patchSteps('nic'), 'nic'); assert.strictEqual(patchSteps(src + src), src + src);
global.window = {}; const reg = { render: (n) => ({ bash: (q) => ['bash', q.tool, q.input.command, q.metadata.x, q.output], edit: (q) => q.metadata })[n] }, step = (tool, kind) => czekStep({ tool, state: { input: { kind } } }, reg);
assert.deepStrictEqual(step('codex', 'bash')({ tool: 'codex', input: { command: 'ls' }, output: 'o' }), ['bash', 'bash', 'ls', undefined, 'o']); assert.strictEqual(step('codex', 'bash'), step('antigravity', 'bash'), 'stejná komponenta, karta se nestaví znovu');
assert.strictEqual(step('codex', undefined), undefined); assert.strictEqual(step('bash', 'bash'), undefined, 'běžných nástrojů se to netýká'); assert.strictEqual(step('codex', 'web'), undefined, 'bez karty zůstane obecný krok');
const run = new Function('E', 'Is', 'i', 'yUe', out + ';return r'); assert.strictEqual(typeof run((f) => f(), reg, () => ({ tool: 'codex', state: { input: { kind: 'bash' } } }), 'G'), 'function'); assert.strictEqual(run((f) => f(), reg, () => ({ tool: 'photos', state: {} }), 'G'), 'G');
// popis příkazu v řádku kroku: nápis, který si agent vypisuje, jinak první skutečný příkaz
const { shortCommand } = require('../src/agents/shortCommand');
for (const [cmd, text] of [['$wt = "x"\n$env:A = "b"\nWrite-Host "=== Running unit tests ==="\nnode test/a.js', 'Running unit tests'], ['cd /x && npm test', 'npm test'], ['$a = 1\ngit status --short', 'git status --short'], ['echo "--- empty file"; node a.js', 'empty file'], ['FOO=1 node b.js', 'FOO=1 node b.js'], ['node --version', 'node --version'], ['$x = 1', '$x = 1'], ['', ''], ['echo ahoj', 'echo ahoj']]) require('assert').strictEqual(shortCommand(cmd), text, cmd);
// první věta úvahy programu jako nadpis, který okno ukáže místo holého „Thinking“
const { thought } = require('../src/agents/thought'), mysli = (...k) => { const x = thought(); return k.map((d) => x.push(d)).join('') + x.end(); }, rovno = require('assert').strictEqual;
rovno(mysli('Initial valid', 'ation tests pass. Active ', 'polling must be avoided.'), '**Initial validation tests pass**\n\nActive polling must be avoided.'); rovno(mysli('Čtu soubory'), '**Čtu soubory**\n\nČtu soubory'); rovno(mysli('Hotovo.'), '**Hotovo**\n\n');
rovno(mysli('**Plan**\n\nText.'), '**Plan**\n\nText.'); rovno(mysli(''), ''); rovno(mysli('Upravuji src/a.js a v1.2 dál. Pak test.'), '**Upravuji src/a.js a v1.2 dál**\n\nPak test.');
{ const dlouha = 'slovo '.repeat(40).trim() + '. Konec.', r = mysli(dlouha); require('assert').ok(/^\*\*(?:slovo ?)+…\*\*\n\n/.test(r) && r.endsWith(dlouha) && r.split('\n')[0].length < 120, r); }
// proc.js: zkrácení 175 kB available_commands_update i obřích textů v úplném logu; codex.findAsync bez blokování
const { cut, compact } = require('../src/agents/proc'), codex = require('../src/agents/codex');
{
  const bigCmds = { jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'available_commands_update', availableCommands: Array.from({ length: 150 }, (_, i) => ({ name: 'skill-' + i, description: 'x'.repeat(800) })) } } };
  const c = compact(bigCmds);
  assert.strictEqual(c.params.update.availableCommands, '<150 příkazů>', 'available_commands_update zkráceno');
  assert.strictEqual(bigCmds.params.update.availableCommands.length, 150, 'původní zpráva beze změny');
  assert.strictEqual(cut('A'.repeat(25000)), '<25000 znaků base64>');
  const longTxt = 'řádek '.repeat(6000) + 'KONEC';
  const trimmed = cut(longTxt);
  assert.ok(trimmed.length < 12000 && trimmed.includes('zkráceno, celkem') && trimmed.endsWith('KONEC'), 'obří text zkrácen s koncem');
  require('../src/agents/proc').trace.full = () => true; assert.strictEqual(compact(bigCmds), bigCmds, '„Logovat úplně všechno“ nezkracuje nic'); require('../src/agents/proc').trace.full = () => false;
  assert.strictEqual(typeof codex.findAsync, 'function');
}
console.log('agent-change OK');
