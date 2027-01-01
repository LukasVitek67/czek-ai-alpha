// Cesty z Windows bez uvozovek v příkazu pro bash (src/guard/winpath.mjs): co opravit a na co nesahat; opravené příkazy ověří skutečný Git Bash.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process';
import { fixWinPaths } from '../src/guard/winpath.mjs';
const fix = (c, d) => fixWinPaths(c, d);
assert.equal(fix('cd C:\\Users\\x\\app && npm test 2>&1'), 'cd C:/Users/x/app && npm test 2>&1');
assert.equal(fix('cat -A C:\\a\\b.js | head -5'), 'cat -A C:/a/b.js | head -5');
assert.equal(fix('grep -n "id=\\"x\\"\\|O mně" C:\\a\\index.html'), 'grep -n "id=\\"x\\"\\|O mně" C:/a/index.html');
assert.equal(fix('OUT=C:\\tmp\\a node x.js'), 'OUT=C:/tmp/a node x.js');
for (const c of ['cd "C:\\Users\\x y" && ls', "cat 'C:\\a\\b.js'", 'grep -rn foo\\.bar src', 'grep a\\|b soubor', 'find . -name \\*.js', 'echo a\\ b', 'sed -i s/a\\/b/c/ x', 'npm test', 'find . -type f -exec wc -l {} \\;', 'cat C:\\\\a\\\\b.js', 'printf "a\\n"', "cat > a.txt <<'E'\nC:\\Users\\x\nE", 'ls src \\\n  test']) assert.equal(fix(c), null, c);
const d = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cz-win-'))); fs.mkdirSync(path.join(d, 'muj projekt/src'), { recursive: true }); fs.writeFileSync(path.join(d, 'muj projekt/src/a.js'), 'obsah\n');
try {
  const p = path.join(d, 'muj projekt');
  assert.equal(fix('cat src\\a.js', p), 'cat src/a.js'); assert.equal(fix('cat src\\neni.js', p), null, 'jen cesta, která existuje');
  const cd = fix(`cd ${p} && cat src/a.js`); assert.ok(cd.startsWith('cd "'), cd); assert.equal(fix(`cd ${d}\\neni tam && ls`), `cd ${(d + '\\neni').replace(/\\/g, '/')} tam && ls`);
  const catSpaced = fix(`cat ${path.join(p, 'src', 'a.js')} | head -1`); assert.ok(catSpaced.includes('"') && catSpaced.endsWith('| head -1'), catSpaced);
  const sh = 'C:\\Program Files\\Git\\bin\\bash.exe'; if (fs.existsSync(sh)) { const run = (c, cwd) => spawnSync(sh, ['-c', c], { cwd, encoding: 'utf8' }); assert.equal(run(cd).stdout, 'obsah\n'); assert.equal(run(catSpaced).stdout, 'obsah\n'); assert.notEqual(run(`cd ${p} && cat src/a.js`).status, 0, 'bez opravy propadne'); assert.equal(run(fix('cat src\\a.js', p), p).stdout, 'obsah\n'); }
} finally { fs.rmSync(d, { recursive: true, force: true }); }
console.log('guard-winpath OK');
