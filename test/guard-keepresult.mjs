// Výsledek ze zadání agent po sobě neuklidí (src/guard/keepresult.mjs).   node test/guard-keepresult.mjs
import assert from 'node:assert'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { Results } from '../src/guard/keepresult.mjs';
const d = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-keep-')), w = (f, t = 'x') => fs.writeFileSync(path.join(d, f), t); w('souhrn.mjs'); w('zkouska.mjs'); w('ZADANI.md', 'Program `souhrn.mjs` vypíše souhrn.\n'); w('stary.js');
const R = new Results(); for (const f of ['souhrn.mjs', 'zkouska.mjs']) R.wrote('s', path.join(d, f)); const lost = (c, said = 'napiš program podle ZADANI.md') => R.lost('s', c, { dir: d, said });
for (const c of ['rm souhrn.mjs', 'rm -f ./souhrn.mjs zkouska.mjs', `rm "${d.replace(/\\/g, '/')}/souhrn.mjs"`, 'node souhrn.mjs a.csv && rm souhrn.mjs', 'powershell -c x; Remove-Item souhrn.mjs']) assert.equal(lost(c), 'souhrn.mjs', c);
assert.equal(lost('rm souhrn.mjs', 'napiš souhrn.mjs, který sečte čísla'), 'souhrn.mjs', 'jméno přímo ve zprávě');
for (const c of ['rm zkouska.mjs', 'rm stary.js', 'rm -rf node_modules', 'rm souhrn.mjs.bak', 'cat souhrn.mjs', 'rm souhrn.mjs; cat > souhrn.mjs <<E\nx\nE', 'echo "rm souhrn.mjs"']) assert.equal(lost(c), '', c);
assert.equal(lost('rm souhrn.mjs', 'smaž souhrn.mjs'), '', 'uživatel to chce'); assert.equal(R.lost('jiny', 'rm souhrn.mjs', { dir: d, said: 'souhrn.mjs' }), '', 'jiný chat'); fs.rmSync(path.join(d, 'souhrn.mjs')); assert.equal(lost('rm souhrn.mjs'), '', 'už neexistuje');
fs.rmSync(d, { recursive: true, force: true }); console.log('guard-keepresult OK');
