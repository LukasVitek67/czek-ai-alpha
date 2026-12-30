// `python -m http.server` od agenta: jen na tomhle počítači, nikdy na portu cizího programu, a s koncem appky skončí
// (30. 12. 2026 se posadil na port jiného serveru uživatele a běžel dál i po zavření appky).   node test/guard-server-port.mjs
import assert from 'node:assert'; import fs from 'node:fs'; import net from 'node:net'; import os from 'node:os'; import path from 'node:path';
import { spawnSync } from 'node:child_process'; import { createRequire } from 'node:module';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-port-')); process.env.TEMP = process.env.TMP = process.env.TMPDIR = tmp; process.env.CZEK_APP_PID = '4242';
const { backgroundize, safeServer, stopServers } = await import('../src/guard/launch.mjs');
const bash = process.platform === 'win32' ? createRequire(import.meta.url)('../src/opencodeServer.js').findGitBash() : '/bin/bash';

for (const [cmd, port, body] of [
  ['python -m http.server 8765', 8765, 'python -m http.server 8765 --bind 127.0.0.1'],
  ['cd "a b" && python3 -m http.server > x.log 2>&1', 8000, 'cd "a b" && python3 -m http.server --bind 127.0.0.1 > x.log 2>&1'],
  ['py -3 -m http.server --directory web 9000', 9000, 'py -3 -m http.server --directory web 9000 --bind 127.0.0.1'],
  ['python -m http.server 5500 --bind 0.0.0.0', 5500, 'python -m http.server 5500 --bind 0.0.0.0'],
]) { const r = safeServer(cmd); assert.strictEqual(r.body, body); assert.ok(r.guard.includes('/127.0.0.1/' + port + ')'), cmd + ' → ' + r.guard); }
assert.deepStrictEqual(safeServer('npm run dev'), { body: 'npm run dev', guard: '' });

const run = (c) => { const r = spawnSync(bash, ['-c', c], { cwd: tmp, encoding: 'utf8', timeout: 40000 }); return { code: r.status, out: r.stdout + r.stderr }; };
const get = async (p) => { try { return (await fetch(`http://127.0.0.1:${p}/`, { signal: AbortSignal.timeout(3000) })).status; } catch { return 0; } };
const listen = () => new Promise((r) => { const s = net.createServer((c) => c.end()); s.listen(0, '127.0.0.1', () => r(s)); });
const busy = await listen(), taken = busy.address().port, free = await listen(), port = free.address().port; await new Promise((r) => free.close(r));
const python = ['python', 'python3'].find((p) => spawnSync(p, ['--version']).status === 0); assert.ok(python, 'chybí Python');

const no = run(backgroundize(`${python} -m http.server ${taken}`, { session: 's', cwd: tmp }).command);
assert.strictEqual(no.code, 98, no.out); assert.match(no.out, /already used by another/); busy.close();
const yes = run(backgroundize(`${python} -m http.server ${port}`, { session: 's', cwd: tmp }).command);
assert.match(yes.out, /běží na pozadí/, yes.out); assert.strictEqual(await get(port), 200, 'server běží');
assert.strictEqual(stopServers(1), null, 'servery jiné appky nechá být'); assert.strictEqual(await get(port), 200);
const stop = stopServers(4242); assert.ok(stop); run(stop); await new Promise((r) => setTimeout(r, 500));
assert.strictEqual(await get(port), 0, 's koncem appky skončil i server'); assert.strictEqual(stopServers(4242), null);
fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
console.log('guard-server-port OK (obsazený port odmítnut, jen 127.0.0.1, konec s appkou, cizí nechá)');
process.exit(0);
