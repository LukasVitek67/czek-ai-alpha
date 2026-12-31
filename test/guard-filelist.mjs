// Soubory projektu na začátku chatu (src/guard/filelist.mjs): malý projekt celý, velká složka první úroveň, nic tajného a nic z domovské složky.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileList } from '../src/guard/filelist.mjs';
const d = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cz-list-'))), put = (f) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), 'x'); };
try {
  assert.match(fileList(d), /It is empty\./); fs.mkdirSync(path.join(d, 'node_modules')); assert.match(fileList(d), /nothing but generated/);
  for (const f of ['package.json', 'README.md', 'src/queue.js', 'src/util/time.js', 'test/queue.test.js', 'node_modules/x/i.js', '.env', 'klic.pem', '.git/HEAD']) put(f);
  const t = fileList(d); assert.match(t, /every file/); assert.match(t, /package\.json · README\.md|README\.md · package\.json/); assert.match(t, /src\/: queue\.js\nsrc\/util\/: time\.js\ntest\/: queue\.test\.js/); assert.doesNotMatch(t, /node_modules|\.env|klic|HEAD/);
  assert.equal(fileList(d), t, 'stejný stav = stejný text');
  for (let i = 0; i < 90; i++) put(`data/f${i}.csv`); const big = fileList(d); assert.match(big, /top level only/); assert.match(big, /data\/ · src\/ · test\//); assert.doesNotMatch(big, /f12\.csv|queue/);
  for (let i = 0; i < 120; i++) put(`s${i}/a.js`); const wide = fileList(d); assert.match(wide, /… \d+ more/); assert.ok(wide.length < 3700);
  assert.equal(fileList(os.homedir()), ''); assert.equal(fileList(path.parse(d).root), ''); assert.equal(fileList(path.join(d, 'neni')), '');
  const t0 = Date.now(); for (let i = 0; i < 20; i++) fileList(d); assert.ok(Date.now() - t0 < 2000, 'rychlé');
} finally { fs.rmSync(d, { recursive: true, force: true }); }
console.log('guard-filelist OK');
