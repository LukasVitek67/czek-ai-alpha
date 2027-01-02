// read_many: víc souborů, částí a hledání jedním voláním; meze výstupu, soubory mimo projekt a tajemství, řada jednotlivých čtení.   node test/guard-readmany.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { readMany, readManyTool, target, shares, singleReads, readOnly, isEdit, isRun, RUN_STREAK_NOTE } from '../src/guard/readmany.mjs';
import { searchTools, loadPluginApi } from '../src/guard/search.mjs';
const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-many-'))), w = (f, s) => { const p = path.join(root, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
try {
  assert.deepEqual(target('src/a.js:10-80'), { file: 'src/a.js', from: 10, to: 80 }); assert.deepEqual(target('C:\\x\\a.js'), { file: 'C:\\x\\a.js', from: 1, to: 0 }); assert.deepEqual(target('C:/x/a.js:55'), { file: 'C:/x/a.js', from: 35, to: 155 });
  assert.deepEqual(target({ filePath: 'a', offset: '5', limit: 3 }), { file: 'a', from: 5, to: 7 }); assert.deepEqual(shares([10, 1000, 1000], 1010), [10, 500, 500]); assert.deepEqual(shares([10, 20], 1000), [10, 20]);
  w('src/a.js', 'první\r\ndruhý\r\ntřetí\r\n'); w('src/b.js', Array.from({ length: 300 }, (_, i) => `řádek ${i + 1}`).join('\n')); w('lib/deep/c.js', 'export const createUser = 1;\n'); w('.env', 'HESLO=tajne'); w('.env.example', 'HESLO='); w('bin.dat', Buffer.from([1, 0, 2]));
  const r = await readMany({ files: ['src/a.js', 'src/b.js:100-102', 'c.js', '.env', '.env.example', 'bin.dat', '../jinam.txt', 'src', 'src/a.js'] }, { root });
  assert.match(r, /=== src\/a\.js \(3 lines, whole file\) ===\n1: první\n2: druhý\n3: třetí/); assert.match(r, /=== src\/b\.js \(lines 100-102 of 300\) ===\n100: řádek 100\n101: řádek 101\n102: řádek 102\n\n/);
  assert.match(r, /c\.js === not found; did you mean lib\/deep\/c\.js\?/); assert.ok(!/tajne/.test(r) && /\.env === secrets file/.test(r) && /\.env\.example \(1 lines/.test(r)); assert.match(r, /bin\.dat === binary/); assert.match(r, /jinam\.txt === outside the project/); assert.match(r, /=== src\/ \(2 entries\) ===\na\.js\nb\.js/); assert.equal(r.match(/=== src\/a\.js/g).length, 1, 'stejný soubor jen jednou');
  // velké soubory: malý zůstane celý, velké se dělí rovným dílem a řeknou, kde pokračovat; výsledek se vejde do stropu OpenCode
  for (const n of ['v1.txt', 'v2.txt']) w(n, Array.from({ length: 3000 }, (_, i) => `${n} žluťoučký řádek ${i + 1}`).join('\n'));
  const big = await readMany({ files: ['v1.txt', 'src/a.js', 'v2.txt'] }, { root }); assert.ok(Buffer.byteLength(big) < 46000, String(Buffer.byteLength(big))); assert.match(big, /3: třetí/); const cont = /continue with "v2\.txt:(\d+)-(\d+)"/.exec(big); assert.ok(cont); assert.match(await readMany({ files: [`v2.txt:${cont[1]}-${cont[2]}`] }, { root }), new RegExp(`\\n${cont[1]}: v2`));
  assert.match(await readMany({ files: '["src/a.js"]' }, { root }), /whole file/, 'pole poslané jako text'); assert.match(await readMany({}, { root }), /Nothing to read/); assert.match(await readMany({ files: ['src/a.js:99'] }, { root }), /has only 3 lines/);
  const s = await searchTools({ directory: root }), plug = await loadPluginApi(), tool = readManyTool(plug, { directory: root }, { grep: s.grep });
  if (s.grep) { const q = await tool.execute({ files: ['src/a.js'], searches: ['createUser', 'nikde_neni'] }, { directory: root }); assert.match(q, /=== search "createUser" ===\nFound 1 matches\n\nlib[\\/]deep[\\/]c\.js:\n\s+Line 1: export/); assert.match(q, /=== search "nikde_neni" ===\nNo files found/); }
  const m = (...t) => ({ info: { role: 'assistant' }, parts: t.map(([tool, input]) => ({ type: 'tool', tool, state: { input } })) }), u = { info: { role: 'user' }, parts: [] };
  assert.equal(singleReads([u, m(['bash', { command: 'node a.js' }]), m(['bash', { command: 'cd x && node a.js 2' }])], isRun), 2); assert.equal(singleReads([u, m(['bash', { command: 'node a.js' }]), m(['bash', { command: 'cat a.js' }])], isRun), 0); assert.ok(!isRun('bash', { command: 'x' }, { metadata: { exit: 127 } }) && isRun('bash', { command: 'x' }, { metadata: { exit: 1 } })); assert.match(RUN_STREAK_NOTE(3, true), /one command, each with a label[^]*belongs in the tests/); assert.doesNotMatch(RUN_STREAK_NOTE(3), /tests/);
  assert.equal(singleReads([u, m(['read', {}]), m(['edit', {}]), m(['write', {}])], isEdit), 2); assert.equal(singleReads([u, m(['edit', {}], ['edit', {}])], isEdit), 0);
  assert.equal(singleReads([u, m(['read', {}]), m(['bash', { command: 'sed -n 1,5p a' }]), m(['grep', {}])]), 3); assert.equal(singleReads([m(['read', {}]), u, m(['read', {}])]), 1); assert.equal(singleReads([m(['read', {}], ['read', {}])]), 0); assert.equal(singleReads([m(['read', {}]), m(['bash', { command: 'npm test' }])]), 0);
  assert.ok(readOnly('bash', { command: 'cd "a b" && cat x' }) && !readOnly('bash', { command: 'cat > x <<E' }) && !readOnly('edit', {}));
  console.log('guard-readmany OK');
} finally { fs.rmSync(root, { recursive: true, force: true }); }
