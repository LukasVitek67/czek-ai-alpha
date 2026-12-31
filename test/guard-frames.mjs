// Řádky kódu, na které ukazuje selhaný příkaz (src/guard/frames.mjs).   node test/guard-frames.mjs
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { frames, Frames } from '../src/guard/frames.mjs';
const d = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'czek frames-'))), w = (f, t) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); };
try {
  w('src/q.js', 'exports.jump = (id) => id;\n'); w('test/q.test.js', "const test = require('node:test'), assert = require('assert');\nconst { jump } = require('../src/q');\ntest('skok', () => {\n  const seznam = [1, 2, 3, 4, 5];\n  const x = jump(4);\n  assert.strictEqual(x, 5);\n});\n"); w('node_modules/x/i.js', 'a\nb\n');
  const r = spawnSync(process.execPath, ['--test'], { cwd: d, encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined } }), out = r.stdout + r.stderr; assert.notEqual(r.status, 0);
  const h = frames(out, d); assert.equal(h.length, 1, JSON.stringify(h)); assert.equal(h[0].file, 'test/q.test.js'); assert.match(h[0].code, /> 6: {3}assert\.strictEqual\(x, 5\)/); assert.match(h[0].code, / {2}5: {3}const x = jump\(4\)/);
  const f = new Frames(); assert.match(f.note('s', out, d, 1), /^The code this output points to:\ntest\/q\.test\.js/); assert.ok(!/survived/.test(f.note('s', out, d, 1)), 'bez úpravy se nepočítá'); assert.ok(!/survived/.test(f.note('s', out, d, 2))); assert.match(f.note('s', out, d, 3), /survived 2 changes/); assert.ok(!/survived/.test(f.note('jiná', out, d, 9)));
  assert.equal(frames(`x at ${path.join(d, 'node_modules/x/i.js')}:1:1\nnode:internal/a.js:3:1\nC:/Windows/x.js:1:1\nneni.js:4:2\nsrc/q.js:99:1`, d).length, 0); assert.equal(frames('src/q.js:1:5 error\n> 1 | exports.jump = (id) => id;', d).length, 0, 'řádek už ve výpisu je');
  w('a.py', 'x = 1\ndef f():\n  return y\nf()\n'); assert.deepEqual(frames('Traceback\n  File "a.py", line 3, in f\nNameError: y', d).map((x) => [x.file, x.line]), [['a.py', 3]]); assert.equal(frames('', d).length, 0);
  console.log('guard-frames OK');
} finally { fs.rmSync(d, { recursive: true, force: true }); }
