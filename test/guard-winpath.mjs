// Cesty z Windows bez uvozovek v příkazu pro bash (src/guard/winpath.mjs): co opravit a na co nesahat; opravené příkazy ověří skutečný Git Bash.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process';
import { fixWinPaths, fixTmpInCode } from '../src/guard/winpath.mjs';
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
// `/tmp` v kódu, který příkaz rovnou spouští, je pro bash i program tatáž složka
const T = (c) => fixTmpInCode(c, 'C:/T');
assert.equal(T(`rm -f /tmp/a.db && python -c "\nimport sqlite3\ndb = sqlite3.connect('/tmp/a.db')\n" && python -m sklad --db /tmp/a.db x`), `rm -f /tmp/a.db && python -c "\nimport sqlite3\ndb = sqlite3.connect('C:/T/a.db')\n" && python -m sklad --db /tmp/a.db x`);
assert.equal(T(`node -e 'fs.writeFileSync("/tmp/x.json", d); console.log("a/tmp/b", "http://h/tmp/c")'`), `node -e 'fs.writeFileSync("C:/T/x.json", d); console.log("a/tmp/b", "http://h/tmp/c")'`);
assert.equal(T(`python3 -X utf8 -c "print(\\"/tmp\\")"; node --input-type=module -e "x('/tmp/a')"`), `python3 -X utf8 -c "print(\\"C:/T\\")"; node --input-type=module -e "x('C:/T/a')"`);
assert.equal(T(`python - <<'EOF'\nopen('/tmp/a')\nEOF\ncat /tmp/a`), `python - <<'EOF'\nopen('C:/T/a')\nEOF\ncat /tmp/a`);
for (const c of ['cat /tmp/a', 'python a.py /tmp/b', `cat > run.sh <<'EOF'\nrm /tmp/a\nEOF`, `cat > a.py <<EOF\nopen('/tmp/a')\nEOF`, `ssh srv "python -c \"open('/tmp/a')\""`, `docker run x python -c "open('/tmp/a')"`, `python -c "open('a.sh','w').write('#!/bin/sh\\nrm /tmp/a')"`, `git commit -m "fix /tmp path"`, `bash -c "ls /tmp"`]) assert.equal(T(c), null, c);
if (process.platform === 'win32') {
  // cesta bez disku a s promíchanými lomítky
  const home = os.homedir(), bez = home.slice(2).replace(/\\/g, '/'), disk = home.slice(0, 2); if (/^\/Users\/[\w.-]+$/.test(bez)) { assert.equal(fix(`cd ${bez}/p && npm test`, home), `cd ${disk}${bez}/p && npm test`); assert.equal(fix(`cd "${bez}/muj projekt" && ls`, home), `cd "${disk}${bez}/muj projekt" && ls`); }
  assert.equal(fix('cd /Users/nikdo-takovy/p && ls'), null); assert.equal(fix('curl http://x/Users/a/b'), null); assert.equal(fix('cd C:/Users/x\\AppData\\Local/Temp/p && ls'), 'cd C:/Users/x/AppData/Local/Temp/p && ls');
  // skutečný Git Bash a skutečný Node: stejný soubor z obou stran
  const sh = 'C:\\Program Files\\Git\\bin\\bash.exe', j = 'czek-tmp-' + process.pid + '.txt'; if (fs.existsSync(sh)) { const r = spawnSync(sh, ['-c', fix(`node -e "require('fs').writeFileSync('/tmp/${j}','ano')"; cat /tmp/${j}; rm -f /tmp/${j}`)], { encoding: 'utf8' }); assert.equal(r.stdout, 'ano', r.stderr); }
  const { fromBash, fixArgs } = await import('../src/guard/args.mjs'), tmp = fs.realpathSync.native(os.tmpdir()).replace(/\\/g, '/'); assert.equal(fromBash('/c/Users/x/a.js'), 'C:/Users/x/a.js'); assert.equal(fromBash('/tmp/a.js'), tmp + '/a.js'); for (const p of ['src/a.js', '/src/a.js', '//server/x', 'C:/a', '/config/a']) assert.equal(fromBash(p), null, p);
  const a = { filePath: '/c/Users/x/a.js', oldString: 'a', newString: 'b' }; fixArgs('edit', a, 'C:\\p'); assert.equal(a.filePath, 'C:/Users/x/a.js');
}
console.log('guard-winpath OK');
