'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { internal } = require('../src/guard/task-kind.cjs');
const core = require('../src/workspaceCore')(internal);
const { chatsScript } = require('../src/ocChats');

test('split view keeps context lines, insertions and orphaned deletions in the right columns', () => {
  const { rows } = core.parsePatch('@@ -2,4 +5,3 @@\n zero\n-one\n-two\n+replacement\n three\n@@ -9,0 +21 @@\n+later');
  const pairs = core.splitPatch(rows);
  assert.deepEqual(pairs.map(r => [r.kind, r.left?.old, r.right?.line]), [
    ['@', undefined, undefined], [undefined, 2, 5], [undefined, 3, 6], [undefined, 4, undefined],
    [undefined, 5, 7], ['@', undefined, undefined], [undefined, undefined, 21],
  ]);
});

test('both language variants and their helpers serialize into one valid page script', () => {
  for (const lang of ['en', 'cs']) new vm.Script(chatsScript(lang));
});

test('literal multi-word search works across title and path, accented Czech and code', () => {
  const chats = [
    { id: '1', title: 'Review', directory: 'C:\\Dev\\Ráno' },
    { id: '2', title: 'Příliš žluťoučký kůň', directory: 'C:\\Dev\\Max [1]' },
    { id: '3', title: 'Review code', directory: 'C:\\Dev\\Příliš' },
  ];
  const find = q => core.findChats(chats, q, new Set(['2']), id => id === '3').map(x => x.id);
  assert.deepEqual(find(''), ['2', '3', '1']);
  assert.deepEqual(find('KUN [1]'), ['2']);
  assert.deepEqual(find('PRILIS'), ['2', '3']);
  assert.deepEqual(find('Review'), ['1', '3']);
  assert.deepEqual(find('.*'), []);
  assert.equal(core.contains('Číslo faktury 123', '123 cislo'), true);
});

test('line coordinates honor hunk offsets, empty ranges, context, CRLF and no-newline markers', () => {
  const patch = ['diff --git a/x b/x', '--- a/x', '+++ b/x', '@@ -4,3 +4,2 @@ fn',
    ' same', '---removed', '-x', '+++added', '\\ No newline at end of file', '@@ -17 +16,0 @@', '-last',
    '@@ -21,0 +21 @@', '+tail'].join('\r\n');
  const { rows, clipped } = core.parsePatch(patch);
  assert.equal(clipped, false);
  assert.deepEqual(rows.filter(r => r.kind !== '@'), [
    { kind: ' ', old: 4, line: 4, text: 'same' },
    { kind: '-', old: 5, text: '--removed' }, { kind: '-', old: 6, text: 'x' },
    { kind: '+', line: 5, text: '++added' }, { kind: '-', old: 17, text: 'last' },
    { kind: '+', line: 21, text: 'tail' },
  ]);
  assert.equal(core.parsePatch('@@ -1,0 +1,2 @@\n+one\n+two\n', 2).clipped, true);
  assert.deepEqual(core.parsePatch('Binary files a/test and b/test differ').rows, []);
  assert.deepEqual(core.parsePatch('--- a/x\n+++ b/x\n+not a hunk').rows, []);
});

test('history follows parent IDs, coalesces retries and skips hidden prompt, secret tool data and duplicates', () => {
  const text = s => ({ type: 'text', text: s });
  const msg = (role, id, parts, extras) => ({ info: { role, id, ...extras }, parts });
  const rows = [
    msg('assistant', 'partial', [text('older')], { parentID: 'outside' }),
    msg('user', 'u1', [text('Test this'), { ...text('secret'), synthetic: true }]),
    msg('user', 'retry', [text('czek-ai: before you finish, check your work once against the request.')]),
    msg('assistant', 'a', [{ type: 'tool', output: 'secret' }, { type: 'reasoning', text: 'secret' }, text('actual answer')], { parentID: 'retry' }),
    msg('user', 'u2', [text('another')]),
    msg('assistant', 'late', [text('first')], { parentID: 'u1' }),
    msg('assistant', 'late', [text('secret')], { parentID: 'u1' }),
    msg('assistant', 'sum', [text('secret')], { parentID: 'u2', summary: true }),
  ];
  const page = core.historyPage(rows);
  assert.doesNotMatch(JSON.stringify(page), /"output"|reasoning|"synthetic"/);
  const turns = core.history(page);
  assert.equal(turns.length, 2);
  assert.deepEqual(turns[0].steps.map(s => s.id), ['u1', 'retry']);
  assert.deepEqual(turns[0].messages.map(s => s.text), ['Test this', 'actual answer', 'first']);
  assert.ok(!JSON.stringify(turns).includes('secret'));
});

test('comment handoff includes location and words only, labels removed lines in both languages', () => {
  const [file] = core.files([null, {}, { path: 'a/b\n\u202e.js', patch: 'secret', deletions: -1 }]);
  assert.equal(file.deletions, 0);
  assert.equal(file.file, 'a/b .js');
  const notes = [{ ...file, line: 5, removed: true, text: 'Handle null' }, { file: 'b.md', text: 'Document' }];
  const en = core.feedback(notes, a => a);
  assert.match(en, /1\. a\/b \.js:5 \(removed line\) — Handle null\n2\. b\.md — Document/);
  assert.doesNotMatch(en, /secret/);
  assert.match(core.feedback(notes, (_, b) => b), /smazaný řádek/);
});
