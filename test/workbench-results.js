'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const results = require('../src/workbench/results');
const { create } = require('../src/worktrees');
const root = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'czek-result-'));
const cwd = path.join(root, 'Primary project');
fs.mkdirSync(cwd);
const git = (args, input, dir = cwd) => execFileSync('git', args, { cwd: dir, windowsHide: true, input, encoding: 'utf8',
  env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(root, 'empty') } }).trim();
const read = file => fs.readFileSync(path.join(cwd, file), 'utf8');

(async () => {
  git(['init', '-q', '-b', 'main']);
  const blob = git(['hash-object', '-w', '--stdin'], 'old\n');
  const tree = git(['mktree'], ['base.txt', 'remove.txt', 'local.txt'].map(name => '100644 blob ' + blob + '\t' + name + '\n').join(''));
  const base = git(['hash-object', '-t', 'commit', '-w', '--stdin'],
    'tree ' + tree + '\nauthor Test <test@example.invalid> 1000000000 +0000\ncommitter Test <test@example.invalid> 1000000000 +0000\n\nfixture\n');
  git(['update-ref', 'refs/heads/main', base]);
  git(['read-tree', base]);
  git(['checkout-index', '--all']);
  const branch = 'czek/test-1';
  const { dir } = await create(cwd, { head: base, base: '', branch });
  const job = { owner: cwd, dir, id: 'ses_test1', branch, base };
  const write = (file, text) => fs.writeFileSync(path.join(dir, file), text);
  write('base.txt', 'new\n');
  write('local.txt', 'agent edit\n');
  write('file.js', 'export const a = 1;\r\nexport const b = 2;\r\n');
  write('.env', 'VALUE=protected');
  write('picture.png', Buffer.from([0]));
  write('large.txt', 'a'.repeat(360000));
  fs.mkdirSync(path.join(dir, 'nový'));
  write('nový/dvě slova.txt', 'číslo 2');
  fs.unlinkSync(path.join(dir, 'remove.txt'));
  fs.writeFileSync(path.join(cwd, 'local.txt'), 'local\n');
  const items = await results.list(cwd, job);
  assert.ok(items.items.some(i => i.path === 'base.txt' && i.status === 'M'));
  assert.ok(items.items.some(i => i.path === 'remove.txt' && i.status === 'D'));
  assert.ok(!items.items.some(i => i.path === '.env'));
  await assert.rejects(results.list(cwd, { ...job, branch: 'another' }), /moved/);
  await assert.rejects(results.list(cwd, { ...job, owner: dir }), /missing/);
  await assert.rejects(results.preview(cwd, job, '../outside'), /path/);
  await assert.rejects(results.preview(cwd, job, 'picture.png'), /binary/);
  const review = file => results.preview(cwd, job, file);
  const take = (file, confirm = async () => true) => results.take(cwd, job, file, confirm);
  const deleted = await review('remove.txt');
  assert.equal(deleted.kind, 'deletion');
  assert.ok(!deleted.token);
  const changed = await review('local.txt');
  assert.equal(changed.kind, 'conflict');
  await assert.rejects(take(changed), /moved/);
  assert.equal(read('local.txt'), 'local\n');
  const large = await review('large.txt');
  assert.ok(large.more && !large.token);
  const update = await review('base.txt');
  assert.equal(update.kind, 'modify');
  assert.ok(update.text.includes('+new') && update.text.includes('-old'));
  await assert.rejects(take(update, async () => false), /cancelled/);
  await assert.rejects(take(update, async () => { write('base.txt', 'different\n'); return true; }), /moved/);
  assert.equal(read('base.txt').trim(), 'old');
  await take(await review('base.txt'));
  assert.equal(read('base.txt'), 'different\n');
  assert.equal((await review('base.txt')).kind, 'same');
  const createFile = await review('file.js');
  assert.equal(createFile.kind, 'create');
  assert.ok(!createFile.text.includes('\r'), 'untracked CRLF diff has no stray CR');
  await assert.rejects(take(createFile, async () => { fs.writeFileSync(path.join(cwd, 'file.js'), 'local'); return true; }), /moved/);
  assert.equal(read('file.js'), 'local');
  await take(await review('nový/dvě slova.txt'));
  assert.equal(read('nový/dvě slova.txt'), 'číslo 2');
  assert.equal(git(['diff', '--cached', '--name-only']), '');
  assert.equal(read('remove.txt').trim(), 'old');
  // deleting the copy: names what gets lost, asks, never follows a link out and leaves the project alone
  const outside = path.join(root, 'outside');
  fs.mkdirSync(outside); fs.writeFileSync(path.join(outside, 'keep.txt'), 'real data');
  fs.symlinkSync(outside, path.join(dir, 'link'), 'junction');
  let said = '';
  await assert.rejects(results.remove(cwd, job, async (action, text) => { said = action + text; return false; }), /cancelled/);
  assert.ok(said.startsWith('removeTree' + dir) && /\n\d+$/.test(said), said);
  await assert.rejects(results.remove(cwd, job, async () => { write('late.txt', 'x'); return true; }), /moved/);
  assert.ok(fs.existsSync(path.join(dir, 'late.txt')), 'a change during the question stops the deletion');
  await assert.rejects(results.remove(cwd, { ...job, dir: cwd }, async () => true), /missing/);
  await assert.rejects(results.remove(cwd, { ...job, branch: 'main' }, async () => true), /moved|path/);
  const before = read('local.txt'), order = [];
  assert.deepEqual(await results.remove(cwd, job, async () => { order.push('asked'); return true; }, async () => order.push('released')), { ok: true, kept: false });
  assert.deepEqual(order, ['asked', 'released']);
  assert.ok(!fs.existsSync(dir) && !git(['branch', '--list', branch]), 'copy and its empty branch are gone');
  assert.equal(fs.readFileSync(path.join(outside, 'keep.txt'), 'utf8'), 'real data', 'a junction is removed as a link');
  assert.equal(read('local.txt'), before);
  // commits of the agent survive in the branch
  const second = await create(cwd, { head: base, base: '', branch: 'czek/test-2' }), job2 = { ...job, dir: second.dir, id: 'ses_test2', branch: 'czek/test-2' };
  fs.writeFileSync(path.join(second.dir, 'c.txt'), 'c');
  git(['add', 'c.txt'], undefined, second.dir); git(['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'agent'], undefined, second.dir);
  assert.deepEqual(await results.remove(cwd, job2, async () => true), { ok: true, kept: true });
  assert.ok(git(['branch', '--list', 'czek/test-2']) && !fs.existsSync(second.dir));
  console.log('agent result review OK · isolation, confirmed text copies, local changes, stale copies, deletes, protected and large files');
})().catch(e => { console.error(e); process.exitCode = 1; })
  .finally(async () => {
    const dir = fs.realpathSync.native(root);
    if (path.dirname(dir) === fs.realpathSync.native(os.tmpdir()) && /^czek-result-[\w-]+$/.test(path.basename(dir))) {
      await fs.promises.rm(dir, { force: true, recursive: true, maxRetries: 5, retryDelay: 200 });
    }
  });
