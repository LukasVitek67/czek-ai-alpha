// Snímky a zálohy agenta (.czek) nejsou ve změnách projektu ani v commitu; .gitignore uživatele se nemění.   node test/guard-gitquiet.mjs
import assert from 'node:assert'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
import { quietGit } from '../src/guard/gitquiet.mjs';
const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-quiet-'))), repo = path.join(tmp, 'Můj web'), sub = path.join(repo, 'app'), wt = path.join(tmp, 'kopie');
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
fs.mkdirSync(path.join(sub, '.czek', 'screenshots'), { recursive: true }); assert.strictEqual(quietGit(sub), false, 'bez Gitu nic');
git(repo, 'init', '-q'); fs.writeFileSync(path.join(sub, 'a.txt'), 'a'); fs.writeFileSync(path.join(sub, '.czek', 'screenshots', 'x.png'), 'x');
const ex = path.join(repo, '.git', 'info', 'exclude'); fs.mkdirSync(path.dirname(ex), { recursive: true }); fs.writeFileSync(ex, 'moje.txt');
assert.ok(quietGit(sub)); assert.strictEqual(fs.readFileSync(ex, 'utf8'), 'moje.txt\n.czek/\n'); assert.strictEqual(quietGit(sub), false, 'podruhé nic nepřidá');
git(repo, 'add', '-A'); assert.strictEqual(git(repo, 'diff', '--cached', '--name-only'), 'app/a.txt'); git(repo, 'commit', '-qm', 'a');
git(repo, 'worktree', 'add', '-q', wt); fs.writeFileSync(ex, ''); assert.ok(quietGit(wt), 'pracovní složka zapíše do společného repozitáře'); assert.match(fs.readFileSync(ex, 'utf8'), /\.czek\//);
assert.ok(!fs.existsSync(path.join(repo, '.gitignore'))); fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
console.log('guard-gitquiet OK');
