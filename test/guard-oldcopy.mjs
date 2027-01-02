// Program z doby před zadáním v .czek/pred (src/guard/oldcopy.mjs).   node test/guard-oldcopy.mjs
import assert from 'node:assert'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { oldCopy, drop } from '../src/guard/oldcopy.mjs';
const d = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-pred-')), P = (f) => path.join(d, ...f.split('/')), W = (f, t) => { fs.mkdirSync(path.dirname(P(f)), { recursive: true }); fs.writeFileSync(P(f), t); }, has = (f) => fs.existsSync(P('.czek/pred/' + f));
try {
  W('a.js', "console.log(require('./lib/b.js'), require('x'));"); W('lib/b.js', "module.exports = 'nova';"); W('lib/novy.js', '1'); W('test/a.test.js', '1'); W('.env', 'K=1'); W('node_modules/x/index.js', "module.exports = 'balik';"); W('data/žluť.csv', 'á'); W('.git/HEAD', 'x');
  const before = new Map([[P('lib/b.js'), "module.exports = 'stara';"], [P('lib/novy.js'), null], [P('lib/smazany.js'), 'pryc'], [P('test/a.test.js'), 'x'], [path.join(os.tmpdir(), 'jinde.js'), 'x']]);
  assert.equal(oldCopy(d, before), '.czek/pred'); const r = spawnSync(process.execPath, ['a.js'], { cwd: P('.czek/pred'), encoding: 'utf8' }); assert.equal(r.stdout.trim(), 'stara balik', r.stderr); // starý kód, balíčky projektu
  assert.ok(has('lib/smazany.js') && has('data/žluť.csv')); for (const f of ['lib/novy.js', 'test/a.test.js', '.env', 'node_modules', '.git', '.czek']) assert.ok(!has(f), f); assert.equal(fs.readFileSync(P('lib/b.js'), 'utf8'), "module.exports = 'nova';", 'projekt beze změny');
  W('.czek/pred/zbytek.txt', 'x'); assert.equal(oldCopy(d, before), '.czek/pred'); assert.ok(!has('zbytek.txt'), 'pokaždé znovu'); drop(d); assert.ok(!fs.existsSync(P('.czek/pred')) && fs.existsSync(P('.czek'))); drop(d);
  assert.equal(oldCopy(d, new Map()), ''); assert.equal(oldCopy(d, new Map([[P('a.js'), '']])), '', 'moc velký soubor'); for (let i = 0; i < 31; i++) W(`velke/${i}.bin`, Buffer.alloc(1e6)); assert.equal(oldCopy(d, before), '', 'velký projekt'); assert.ok(!fs.existsSync(P('.czek/pred')));
  console.log('guard-oldcopy OK');
} finally { fs.rmSync(d, { recursive: true, force: true }); }
