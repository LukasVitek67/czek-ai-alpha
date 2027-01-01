// Jádro spouštění na pozadí (src/guard/launch.mjs): které příkazy jsou dlouho běžící (appka, dev server) a co z nich guard
// udělá. Příkazy jsou skutečné z relace uživatele 15.–17. 11. (musicbee clone).
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isLongRunning, backgroundize, releaseLocks, runsServer } from '../src/guard/launch.mjs';

const LONG = [
  'cd "/c/Users/student/Documents/Claude code/musicbee clone" && npm run dev &',
  'cd "/c/Users/student/Documents/Claude code/musicbee clone" && npm run dev > dev.log 2>&1 &',
  'cd "/c/Users/student/Documents/Claude code/musicbee clone" && cargo run --release',
  "cd /c/Users/student/Documents/Claude\\ code/musicbee\\ clone && cargo run --release -- 'C:\\Users\\student\\Music'",
  'cd /c/Users/student/Documents/Claude\\ code/musicbee\\ clone && cargo run 2>&1 &\nsleep 3\nps aux | grep music',
  'cd "/c/Users/student/Desktop" && ./musicbee_clone.exe',
  'cd /c/Users/student/Desktop && ./FurryBee.exe 2>&1 &\nsleep 3\ntasklist | findstr FurryBee',
  "cd /c/Users/student/Desktop && powershell -Command \"& .\\FurryBee.exe 'C:\\Users\\student\\Music\\hudba' 2>&1\"",
  'timeout 60 cargo run --release',
  'npx tauri dev',
  'npm run tauri dev',
  'npm start',
  'npx vite',
  'python -m http.server 8000',
  '"C:/Users/x/Documents/app/target/release/app.exe"',
];
const SHORT = [
  'cd "/c/Users/student/Documents/Claude code/musicbee clone" && cargo build --release',
  'cargo check --message-format=short 2>&1 | head -200',
  'npm run build',
  'npx tauri build --ci',
  'npm install',
  './target/release/app.exe --version',
  'C:/Program Files/Git/bin/bash.exe -c "echo hi"',
  'cp target/release/app.exe /c/Users/student/Desktop/',
  'tail -n 50 dev.log',
  'node app.js',
  'ls -la',
];
// Živě 20. 11. večer (FurryBee, 0.15.23), doslova z guard.jsonl: kopírování a výpis .exe šly „na pozadí“ (5×),
// spuštění s kontrolou `ps aux | grep` naopak viselo do limitu 120 s (4×)
LONG.push(
  '"C:/Users/student/Desktop/FurryBee.exe" 2>&1 &\nsleep 3\nps aux | grep -i furrybee',
  'cd "C:/Users/student/Desktop" && ./FurryBee.exe 2>&1 &\nsleep 3\nps aux | grep -i furrybee',
  'cd /c/Users/student/Desktop && ./FurryBee.exe &\nsleep 3\nps aux | grep -i furrybee',
  'cd /c/Users/student/Desktop && ./FurryBee.exe > furrybee.log 2>&1 &\nsleep 8\ncat furrybee.log',
  '"C:/Users/student/Desktop/FurryBee.exe" 2>&1 &\nsleep 3\njobs',
  'cd "C:\\Users\\student\\Documents\\Claude code\\musicbee clone" && ./target/release/musicbee-clone.exe',
  'start "" "C:/Users/student/Desktop/FurryBee.exe"',
  'cmd //c start FurryBee.exe',
  'powershell -Command "Start-Process -FilePath .\\FurryBee.exe"',
);
SHORT.push(
  'cp target/release/musicbee_clone.exe "C:\\Users\\student\\Desktop\\FurryBee.exe"',
  'ls -la "C:/Users/student/Desktop/FurryBee.exe"',
  'cp "C:/Users/student/Documents/Claude code/musicbee clone/target/release/musicbee_clone.exe" "C:/Users/student/Desktop/FurryBee.exe"\nls -la "C:/Users/student/Desktop/FurryBee.exe"',
  'tasklist | grep -i furrybee',
  'taskkill //F //IM FurryBee.exe',
  'where FurryBee.exe',
  'rm -f target/release/FurryBee.exe',
  'file "C:/Users/student/Desktop/FurryBee.exe"',
  'ps aux | grep -i "FurryBee.exe"',
  'cd "C:/Users/student/Documents/Claude code/ddg-rs" && cargo run --quiet -- "rust programming language" -n 5 2>&1 | tail -25',
  'cargo run -- --help',
  'cargo run --release -- -q "test" | head -n 20',
);
// PID a záznamy appek jen do vlastní dočasné složky
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-launch-test-'));
process.env.TEMP = process.env.TMP = process.env.TMPDIR = tmp;
for (const c of LONG) assert.ok(isLongRunning(c), 'má být na pozadí: ' + c);
for (const c of SHORT) assert.ok(!isLongRunning(c), 'nemá být na pozadí: ' + c);
// server ve vlastním souboru se pozná podle obsahu
{
  const d = path.join(tmp, 'vlastni server').replace(/\\/g, '/'), w = (f, t) => fs.writeFileSync(path.join(d, f), t); fs.mkdirSync(d, { recursive: true });
  w('server.js', "require('http').createServer((q, r) => r.end('ok')).listen(3000);"); w('app.py', "from flask import Flask\napp = Flask(__name__)\napp.run(port=5000)\n"); w('spust.sh', '#!/bin/sh\nwhile :; do\n  python3 -m http.server 8080\n  sleep 1\ndone\n');
  w('api.test.js', "app.listen(0)"); w('zkouska.js', "const s = http.createServer().listen(0, () => s.close());"); w('build.js', "console.log('hotovo')"); w('bg.sh', 'npm run dev > dev.log 2>&1 &\nsleep 2\ncurl localhost:3000\n');
  for (const c of ['node server.js', 'PORT=3000 node server.js', 'node server.js > out.log 2>&1 &', 'node server.js 3000', 'python app.py', 'python3 -u app.py', 'sh spust.sh', './spust.sh', 'chmod +x spust.sh && ./spust.sh', `cd "${d}" && node server.js`, `node "${d}/server.js"`]) assert.ok(runsServer(c, d), 'vlastní server na pozadí: ' + c);
  for (const c of ['node build.js', 'node api.test.js', 'node zkouska.js', 'sh bg.sh', 'node --check server.js', 'node --test server.js', 'timeout 5 node server.js', 'node server.js & sleep 1; curl localhost:3000; kill %1', 'cat server.js', 'node server.js | head -5', 'node neni.js', 'python -m pytest app.py', 'git add server.js', 'bash -c "ls spust.sh"']) assert.ok(!runsServer(c, d), 'nechat být: ' + c);
  assert.ok(/czek_i -lt 15/.test(backgroundize('node server.js', { session: 'ses_srv', cwd: d }).command)); process.env.CZEK_SCRIPT_SERVER = '0'; assert.ok(!runsServer('node server.js', d)); delete process.env.CZEK_SCRIPT_SERVER; fs.rmSync(d, { recursive: true, force: true });
}
// appka na pozadí jen do svého spuštění: modelova kontrola `& sleep 3; ps aux | grep` / `jobs` / `cat log` pryč
// (podshell by po ní skončil a appku by pak guard před dalším buildem nemohl ukončit)
const body = (cmd) => /\( ([\s\S]*?)\n\) > '/.exec(backgroundize(cmd, { session: 'ses_body' }).command)[1];
assert.strictEqual(body('"C:/Users/student/Desktop/FurryBee.exe" 2>&1 &\nsleep 3\nps aux | grep -i furrybee'), '"C:/Users/student/Desktop/FurryBee.exe" 2>&1');
assert.strictEqual(body('cd "C:/Users/student/Desktop" && ./FurryBee.exe 2>&1 &\nsleep 3\nps aux | grep -i furrybee'), 'cd "C:/Users/student/Desktop" && ./FurryBee.exe 2>&1');
assert.strictEqual(body('( "C:/x/FurryBee.exe" & sleep 3; tasklist | findstr Furry )'), '"C:/x/FurryBee.exe"');
assert.strictEqual(body('cd /c/Users/student/Desktop && ./FurryBee.exe > furrybee.log 2>&1 &\nsleep 8\ncat furrybee.log'), 'cd /c/Users/student/Desktop && ./FurryBee.exe > furrybee.log 2>&1');
assert.ok(/czek_i -lt 6 ]/.test(backgroundize(LONG.at(-9), { session: 'ses_body' }).command), 'appka: čeká 6 s');

const r = backgroundize(LONG[1], { session: 'ses_test', cwd: 'C:/p' });
assert.ok(r && r.log.endsWith('.log'));
assert.ok(/\( cd "\/c\/Users\/student\/Documents\/Claude code\/musicbee clone" && npm run dev > dev\.log 2>&1\n\) > '.+\.log' 2>&1 < \/dev\/null &/.test(r.command), 'celý příkaz v závorce na pozadí, koncový & pryč: ' + r.command);
assert.ok(/winpid/.test(r.command) && /tail -n 60/.test(r.command), 'uloží PID a vrátí konec logu');
assert.ok(/czek_i -lt 15/.test(r.command) && /ready|listening/.test(r.command), 'dev server: čeká max 15 s, skončí dřív při adrese');
const rc = backgroundize(LONG[2], { session: 'ses_test' });
assert.ok(/czek_i -lt 25/.test(rc.command) && /Running `/.test(rc.command), 'cargo run: skončí hned na „Running `" (binárka běží), strop 25 s pro studený překlad – neblokuje a nehrozí 120s kill');
assert.strictEqual(backgroundize(r.command, { session: 'ses_test' }), null, 'už přepsaný příkaz se nepřepisuje znovu');
assert.strictEqual(backgroundize('cargo build --release', { session: 'ses_test' }), null);
// bez spuštěných appek se build nemění
assert.strictEqual(releaseLocks('cargo build --release', { session: 'ses_nic' }), null);
// co se před kterým příkazem ukončí: jen appka, jejíž zamčený soubor příkaz potřebuje
const proj = path.join(tmp, 'proj').replace(/\\/g, '/'), other = path.join(tmp, 'jinde').replace(/\\/g, '/');
for (const d of [proj, other]) fs.mkdirSync(d, { recursive: true });
const pidOf = (cmd) => /czek_pid\)" > '(.+\.pid)'|winpid 2>\/dev\/null\)" > '(.+\.pid)'/.exec(cmd).slice(1).find(Boolean);
const stops = (cmd) => /\nfor f in (.*?); do \[/.exec(cmd)?.[1] || '';
const start = (command, session, cwd) => { const r = backgroundize(command, { session, cwd }); fs.writeFileSync(pidOf(r.command), '1:1'); return { pid: pidOf(r.command), stops: stops(r.command) }; };
const app = start('./target/release/app.exe', 'ses_lock', proj);
const rel = (command, cwd = proj) => releaseLocks(command, { session: 'ses_lock', cwd });
for (const c of ['cp notes.txt notes.bak', 'mv README.md docs/', 'rm -f dev.log', 'npm run lint', 'cp -r src/assets public/']) assert.strictEqual(rel(c), null, 'appka smí běžet dál: ' + c);
assert.strictEqual(rel('cargo build --release', other), null, 'build jiného projektu appku nechá');
assert.strictEqual(rel(`cd "${other}" && cargo build`), null, 'build jiného projektu přes cd');
for (const c of ['cargo build --release', 'cp target/release/app.exe /c/x/Desktop/', 'rm -rf dist', 'mv build/out.bin x && rm lib.dll', 'powershell -Command "Copy-Item .\\app.exe C:\\x"']) assert.ok(rel(c)?.includes(app.pid), 'před příkazem appku ukončit: ' + c);
assert.ok(rel(`cd "${proj}/src-tauri" && cargo build`, other)?.includes(app.pid), 'build podsložky projektu appky');
assert.ok(releaseLocks('cargo build --release', { session: 'ses_lock' })?.includes(app.pid), 'neznámá složka → raději ukončit');
fs.writeFileSync(path.join(proj, 'package.json'), '{"scripts":{"build":"vite build"}}');
assert.strictEqual(rel('npm run build'), null, 'webový build .exe nepotřebuje');
fs.writeFileSync(path.join(proj, 'package.json'), '{"scripts":{"build":"tauri build","dev":"tauri dev"}}');
assert.ok(rel('npm run build')?.includes(app.pid), 'npm skript s tauri appku ukončí');
fs.unlinkSync(path.join(proj, 'package.json'));
// backend a frontend vedle sebe; stejný příkaz ve stejné složce nahradí předchozí
const back = start('npm run dev', 'ses_dev', proj), front = start('npm run dev', 'ses_dev', other);
assert.ok(!front.stops.includes(back.pid), 'jiná složka → první server běží dál: ' + front.stops);
assert.ok(!start('npm start', 'ses_dev', proj).stops.includes(back.pid), 'jiný příkaz → server běží dál');
assert.ok(start('npm run dev > dev.log 2>&1 &', 'ses_dev', proj).stops.includes(back.pid), 'stejný příkaz ve stejné složce nahradí předchozí');
const run = start('cargo run', 'ses_dev', proj);
assert.ok(!run.stops.includes(back.pid) && !run.stops.includes(front.pid), 'spuštění appky dev servery nechá');
assert.ok(!start('npm run preview', 'ses_dev', proj).stops.includes(run.pid), 'dev server appku nechá');
assert.ok(start('cargo run --release', 'ses_dev', proj).stops.includes(run.pid), 'další spuštění appky téhož projektu ukončí předchozí');
for (const d of [path.join(tmp, 'czek-run'), proj, other]) { for (const n of fs.readdirSync(d)) fs.unlinkSync(path.join(d, n)); fs.rmdirSync(d); }
fs.rmdirSync(tmp);
console.log(`guard-launch OK (${LONG.length} dlouho běžících, ${SHORT.length} krátkých příkazů rozpoznáno správně)`);
