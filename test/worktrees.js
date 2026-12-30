'use strict';
// A synthetic commit object in an isolated temp repository. No user config, hooks, remotes or credentials.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { inspect, create, parseList, ref } = require('../src/worktrees');
const root = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'czek-tree-'));
const cwd = path.join(root, 'Projekt č. 1');
fs.mkdirSync(cwd);
const git = (args, input, dir = cwd) => execFileSync('git', args, {
  cwd: dir, input, encoding: 'utf8', windowsHide: true, env: { ...process.env, GIT_CONFIG_GLOBAL: path.join(root, 'empty'), GIT_CONFIG_NOSYSTEM: '1' },
}).trim();
(async () => {
  for (const name of ['', '--foo', '../outside', 'x/', 'a.lock/b', '.x', 'w dot', 'x&&y', 'a\\b', 'x//y', 'x:ab', 'xx\n', '-b', 'a@{1}'])
    assert.equal(ref(name), false, name);
  assert.ok(ref('oprava/příliš-žluťoučký_2'));
  assert.equal(parseList('worktree a b\0branch refs/heads/foo\0locked why\0\0')[0].branch, 'foo');
  await assert.rejects(inspect(cwd), /repo/);
  git(['init', '-q', '-b', 'main']);
  assert.equal((await inspect(cwd)).head, '');
  const tree = git(['mktree'], '');
  const head = git(['hash-object', '-t', 'commit', '-w', '--stdin'],
    'tree ' + tree + '\nauthor Test <test@example.invalid> 1000000000 +0000\ncommitter Test <test@example.invalid> 1000000000 +0000\n\nfixture\n');
  git(['update-ref', 'refs/heads/main', head]);
  git(['update-ref', 'refs/heads/another', head]);
  const hook = path.join(cwd, '.git', 'hooks', 'post-checkout');
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, '#!/bin/sh\ntouch hook-ran\n', { mode: 0o755 });
  fs.writeFileSync(path.join(cwd, 'unsaved.md'), 'do not change');
  const repo = await inspect(cwd);
  assert.equal(repo.changed, 1);
  assert.equal(repo.trees[0].branch, 'main');
  assert.equal(repo.trees[0].current, true);
  const arg = { head, branch: 'feat/český', base: '' };
  for (const [extra, expected] of [[{ branch: '-a' }, /name/], [{ branch: 'main' }, /exists/], [{ head: 'a'.repeat(40) }, /moved/], [{ base: 'unknown' }, /moved/]])
    await assert.rejects(create(cwd, { ...arg, ...extra }), expected);
  const { dir } = await create(cwd, arg);
  assert.equal(path.dirname(dir), root);
  assert.equal(git(['branch', '--show-current'], undefined, dir), arg.branch);
  assert.equal(git(['branch', '--show-current']), 'main');
  assert.ok(!fs.existsSync(path.join(dir, 'hook-ran')));
  assert.ok(!fs.existsSync(path.join(dir, 'unsaved.md')));
  assert.equal(fs.readFileSync(path.join(cwd, 'unsaved.md'), 'utf8'), 'do not change');
  const other = await inspect(dir);
  assert.equal(other.trees.length, 2);
  assert.equal(other.trees.find(t => t.current).branch, arg.branch);
  assert.equal(other.changed, 0);
  await assert.rejects(create(cwd, arg), /exists/);
  const next = await create(dir, { head, branch: 'abc', base: 'another' });
  assert.equal(path.dirname(next.dir), root);
  console.log('worktrees OK — empty, dirty, named base, no hooks, no overwrite, stale head, unicode, sibling checkout');
})().finally(() => fs.rmSync(root, { force: true, recursive: true, maxRetries: 3 }));
