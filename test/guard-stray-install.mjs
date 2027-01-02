// Instalace balíčků neuteče z projektu do domovské složky (src/guard/stray-install.mjs).   node test/guard-stray-install.mjs   NPM=1 = i skutečné npm
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { strayInstall, keepHere } from '../src/guard/stray-install.mjs';
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-stray-'))), home = path.join(base, 'Uzivatel'), mk = (...p) => { const d = path.join(home, ...p); fs.mkdirSync(d, { recursive: true }); return d; }, proj = mk('Documents', 'prace', 'Můj referát'), S = (c, cwd = proj) => strayInstall(c, { cwd, home });
// složka Temp leží v domovské složce toho, kdo test pouští, proto se „nahoře nic není“ nezkouší
fs.writeFileSync(path.join(home, 'package.json'), '{"dependencies":{"typescript":"^6.0.0"}}');
for (const c of ['npm install docx', 'npm i -D vitest', 'pnpm add zod', 'npm.cmd install', 'ls && npm install docx && node a.js', `cd "${proj.replace(/\\/g, '/')}" && npm install`, 'CI=1 npm install docx 2>&1 | tail -3']) assert.deepEqual(S(c), { dir: proj, to: home }, c);
for (const c of ['npm install -g docx', 'npm install docx --prefix .', 'npm init -y && npm install docx', 'npm run build', 'npm test', 'echo "npm install docx"', "cat > package.json << 'EOF'\n{}\nEOF\nnpm install", 'npm create vite@latest . && npm install', 'cd "$DIR" && npm install x', 'node a.js', 'npx tsc']) assert.equal(S(c), null, c);
assert.equal(S('npm install x', home), null, 'kdo pracuje přímo v domovské složce, ví proč'); const mono = mk('kod', 'mono', 'packages', 'a'); fs.writeFileSync(path.join(home, 'kod', 'mono', 'package.json'), '{}'); assert.equal(S('npm install x', mono), null, 'společný projekt nad složkou je v pořádku'); fs.mkdirSync(path.join(home, 'Documents', 'node_modules')); assert.equal(S('npm install x').to, path.join(home, 'Documents'), 'zbloudilé node_modules v Dokumentech');
const n = keepHere(S('npm install docx')); assert.match(n, /would have gone to .*Documents \(/); assert.deepEqual(JSON.parse(fs.readFileSync(path.join(proj, 'package.json'), 'utf8')), { name: 'muj-referat', version: '1.0.0', private: true }); assert.equal(S('npm install docx'), null, 'podruhé už není proč'); assert.throws(() => keepHere({ dir: proj, to: home }), /EEXIST/, 'hotový package.json nepřepíše');
if (process.env.NPM) { const p2 = mk('Documents', 'b'); execSync('npm install is-odd --no-audit --no-fund', { cwd: p2, stdio: 'ignore' }); assert.ok(!fs.existsSync(path.join(p2, 'node_modules')), 'npm opravdu utíká nahoru'); keepHere(S('npm install is-odd', p2)); execSync('npm install is-odd --no-audit --no-fund', { cwd: p2, stdio: 'ignore' }); assert.ok(fs.existsSync(path.join(p2, 'node_modules', 'is-odd')), 's package.json zůstane v projektu'); }
fs.rmSync(base, { recursive: true, force: true }); console.log('guard-stray-install OK');
