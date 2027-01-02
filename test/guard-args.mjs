// Oprava argumentů nástrojů (src/guard/args.mjs) a velké složky (src/guard/big-dir.cjs).   node test/guard-args.mjs
import assert from 'node:assert'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { createRequire } from 'node:module'; import { spawnSync } from 'node:child_process';
import { fixArgs } from '../src/guard/args.mjs'; import { noSnapshot } from '../src/guard/big-dir.mjs';
const { hasManyFiles, dirNeedsNoSnapshot } = createRequire(import.meta.url)('../src/guard/big-dir.cjs');
const fix = (tool, args) => { const n = fixArgs(tool, args).length; return [args, n]; };
// ze skutečných chatů
assert.deepStrictEqual(fix('read', { filePath: 'a', limit: '40', offset: '960' }), [{ filePath: 'a', limit: 40, offset: 960 }, 2]);
assert.deepStrictEqual(fix('bash', { command: 'node x', timeout: '30000' }), [{ command: 'node x', timeout: 30000 }, 1]);
assert.deepStrictEqual(fix('task', { prompt: 'x', task_id: 'review-1' }), [{ prompt: 'x' }, 1]);
assert.deepStrictEqual(fix('task', { prompt: 'x', task_id: 'ses_1' }), [{ prompt: 'x', task_id: 'ses_1' }, 0]);
// jiné názvy, null, ano/ne jako text
assert.deepStrictEqual(fix('edit', { file_path: 'a', old_string: 'x', new_string: '', replace_all: true }), [{ filePath: 'a', oldString: 'x', newString: '', replaceAll: true }, 4]);
assert.deepStrictEqual(fix('edit', { filePath: 'a', oldString: 'x', newString: 'y', replaceAll: 'false' })[0].replaceAll, false);
assert.deepStrictEqual(fix('read', { path: 'a', offset: null, limit: '' })[0], { filePath: 'a' });
// nic nehádat: chybějící newString zůstane chybou, správné argumenty beze změny, text zůstane textem
assert.deepStrictEqual(fix('edit', { filePath: 'a', oldString: 'x' }), [{ filePath: 'a', oldString: 'x' }, 0]);
assert.deepStrictEqual(fix('write', { filePath: 'a', content: '123' }), [{ filePath: 'a', content: '123' }, 0]);
assert.deepStrictEqual(fix('grep', { pattern: '42', path: 'src' }), [{ pattern: '42', path: 'src' }, 0]);
assert.deepStrictEqual(fix('read', { filePath: 'a', path: 'b', offset: '10 řádků' }), [{ filePath: 'a', path: 'b', offset: '10 řádků' }, 0]);
for (const bad of [null, undefined, 'x', []]) assert.deepStrictEqual(fixArgs('read', bad), []);

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-big-'));
try {
  const proj = path.join(base, 'p'); fs.mkdirSync(path.join(proj, 'node_modules'), { recursive: true });
  for (let i = 0; i < 30; i++) fs.writeFileSync(path.join(proj, `f${i}`), ''); for (let i = 0; i < 60; i++) fs.writeFileSync(path.join(proj, 'node_modules', `f${i}`), '');
  assert.strictEqual(hasManyFiles(proj, 20), false, 'bez gitu OpenCode snímky nedělá');
  const git = (...a) => assert.strictEqual(spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: proj, windowsHide: true }).status, 0, a.join(' '));
  git('init', '-q'); fs.writeFileSync(path.join(proj, '.gitignore'), 'node_modules\nstazene\n');
  assert.strictEqual(hasManyFiles(proj, 20), true, 'nic není v commitu'); assert.strictEqual(hasManyFiles(proj, 40), false, 'node_modules se nepočítá');
  // uložené a ignorované soubory první snímek nezdrží → snímky (vrácení změn) zůstanou
  git('add', '.'); git('commit', '-qm', 'x'); assert.strictEqual(hasManyFiles(proj, 20), false, 'soubory v commitu');
  assert.strictEqual(hasManyFiles(proj, 20, -1), false, 'ani když se projití nestihne');
  fs.mkdirSync(path.join(proj, 'stazene')); for (let i = 0; i < 30; i++) fs.writeFileSync(path.join(proj, 'stazene', `s${i}`), '');
  assert.strictEqual(hasManyFiles(proj, 20), false, 'ignorovaná složka');
  fs.mkdirSync(path.join(proj, 'nove')); for (let i = 0; i < 25; i++) fs.writeFileSync(path.join(proj, 'nove', `n${i}`), '');
  assert.strictEqual(hasManyFiles(proj, 20), true, 'hodně neuložených'); fs.rmSync(path.join(proj, 'nove'), { recursive: true });
  const home = path.join(base, 'home'); fs.mkdirSync(home);
  assert.strictEqual(dirNeedsNoSnapshot(proj, home), false);
  let cfg = {}; assert.strictEqual(noSnapshot(cfg, proj), false); assert.deepStrictEqual(cfg, {});
  fs.mkdirSync(path.join(proj, 'cizi', '.git'), { recursive: true });
  assert.strictEqual(noSnapshot(cfg, proj), true); assert.deepStrictEqual(cfg, { snapshot: false });
  cfg = { snapshot: true }; assert.strictEqual(noSnapshot(cfg, proj), false); assert.strictEqual(cfg.snapshot, true, 'volba uživatele platí');
} finally { fs.rmSync(base, { recursive: true, force: true }); }
{ // uvozovky jako součást cesty a lomítko přečtené jako tabulátor nebo nový řádek
  const { fixArgs } = await import('../src/guard/args.mjs');
  for (const [tool, key, bad, good] of [['edit', 'filePath', '"src/sort.js"', 'src/sort.js'], ['read', 'filePath', "'C:\\a b\\c.js'", 'C:\\a b\\c.js'], ['write', 'filePath', 'src\test.js', 'src\\test.js'], ['bash', 'workdir', '`C:/x`', 'C:/x'], ['grep', 'path', 'src\new', 'src\\new']]) { const x = { [key]: bad }; assert.strictEqual(fixArgs(tool, x).length, 1, bad); assert.strictEqual(x[key], good); }
  for (const p of ['src/a.js', "it's.txt", 'C:\\a\\b.js', '"', '']) { const x = { filePath: p }; fixArgs('edit', x); assert.strictEqual(x.filePath, p, p); }
}
// složka projektu opsaná s překlepem se opraví, sousední projekt a existující složka ne
{
  const { fixArgs, respell } = await import('../src/guard/args.mjs'), root = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-respell-')), proj = path.join(root, 'jan.novak', 'kavarna'); fs.mkdirSync(proj, { recursive: true }); fs.mkdirSync(path.join(root, 'jan.novek', 'kavarna'), { recursive: true });
  const typo = (n, rest = '') => path.join(root, n, 'kavarna', rest); for (const n of ['jan.nvak', 'jan.novák', 'jan.novk']) assert.strictEqual(respell(typo(n, 'a.js'), proj), path.join(proj, 'a.js'), n);
  const x = { command: 'node a.js', workdir: typo('jan.nowak') }; fixArgs('bash', x, proj); assert.strictEqual(x.workdir, proj); if (process.platform === 'win32') assert.strictEqual(respell(typo('jan.nvak', 'a.js').replace(/^([A-Z]):/i, (_, d) => '/' + d.toLowerCase()).replace(/\\/g, '/'), proj), path.join(proj, 'a.js'), 'cesta Git Bash');
  for (const p of [typo('jan.novek', 'a.js'), path.join(root, 'jan.novak', 'kavarny', 'a.js'), path.join(root, 'petr.svoboda', 'kavarna'), 'src/a.js', proj, '']) assert.strictEqual(respell(p, proj), null, 'nechat být: ' + p);
  // vynechaná složka projektu: jen když napsaný soubor není a ten v projektu ano
  fs.mkdirSync(path.join(proj, 'docs')); fs.writeFileSync(path.join(proj, 'docs', 'PLAN.md'), 'x'); fs.writeFileSync(path.join(proj, 'README.md'), 'x'); const nad = path.dirname(proj);
  assert.strictEqual(respell(path.join(nad, 'docs', 'PLAN.md'), proj), path.join(proj, 'docs', 'PLAN.md')); assert.strictEqual(respell(path.join(nad, 'README.md'), proj), path.join(proj, 'README.md')); assert.strictEqual(respell(path.join(nad, 'neni.md'), proj), null); assert.strictEqual(respell(path.join(nad, 'docs'), proj), null, 'složka ne');
  const r = { filePath: path.join(nad, 'README.md') }; fixArgs('read', r, proj); assert.strictEqual(r.filePath, path.join(proj, 'README.md')); fs.writeFileSync(path.join(nad, 'README.md'), 'y'); assert.strictEqual(respell(path.join(nad, 'README.md'), proj), null, 'soubor vedle projektu opravdu je'); fs.rmSync(root, { recursive: true, force: true });
}
// další aliasy (cwd, directory, start_line, paths), literal null/undefined a offset 0 → 1
assert.deepStrictEqual(fix('bash', { command: 'npm test', cwd: 'sub', timeout: 'undefined' }), [{ command: 'npm test', workdir: 'sub' }, 2]);
assert.deepStrictEqual(fix('grep', { pattern: 'foo', directory: 'src', include: 'null' }), [{ pattern: 'foo', path: 'src' }, 2]);
assert.deepStrictEqual(fix('glob', { pattern: '*.js', folder: 'src' }), [{ pattern: '*.js', path: 'src' }, 1]);
assert.deepStrictEqual(fix('read', { filePath: 'a.js', start_line: 0, max_lines: 0 }), [{ filePath: 'a.js', offset: 1 }, 4]);
assert.deepStrictEqual(fix('read', { filePath: 'a.js', startLine: '25', num_lines: 80 }), [{ filePath: 'a.js', offset: 25, limit: 80 }, 3]);
assert.deepStrictEqual(fix('read_many', { paths: ['a.js', 'b.js'] }), [{ files: ['a.js', 'b.js'] }, 1]);
console.log('guard-args OK');
{ const { fileOf } = await import('../src/guard/args.mjs'), d = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-fileof-')), w = (n, t) => { const f = path.join(d, n); fs.writeFileSync(f, t); return f; }; try {
  const a = w('a.md', '# Změny\r\n\r\n- první řádek\r\n'), b = w('b.js', 'const x = 12345;\nconst x2 = 1;\nconst x2 = 1;\n'); assert.strictEqual(fileOf('\n- první řádek', [a, b, a, '']), a); assert.strictEqual(fileOf('const x = 12345;', [a, b]), b);
  assert.strictEqual(fileOf('const x2 = 1;', [a, b]), '', 'dvakrát v souboru'); w('c.js', 'const x = 12345;'); assert.strictEqual(fileOf('const x = 12345;', [b, path.join(d, 'c.js')]), '', 've dvou souborech'); assert.strictEqual(fileOf('x = 1', [b]), '', 'moc krátké'); assert.strictEqual(fileOf(undefined, [a]), ''); assert.strictEqual(fileOf('není tu nikde', [a, path.join(d, 'neni')]), '');
} finally { fs.rmSync(d, { recursive: true, force: true }); } console.log('guard-args: doplněný soubor OK'); }
