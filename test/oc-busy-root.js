// IT 42: busy() (před destruktivní obnovou okna) nesmí vyvolat vytvoření instance OpenCode
// s kořenovým adresářem '/'. GET /project vždy obsahuje globální projekt s worktree '/' a dotaz
// GET /session/status?directory=/ na serveru instanci s directory=/ vytvoří a rozběhne její
// bootstrap (sken celého filesystemu, 1–2 jádra CPU) – tím se obnova sama zhoršila (živý záznam
// 2026-12-08, docs/research/loop-czek-app-qwen4/2026-12-08-it42-passrate: run-1 fulllog
// 12:18:56.005, 7 ms po frozen verdictu; deterministicky i standalone probe).
// Test spustí skutečný OpenCode server (dočasné XDG, vlastní port), zavolá busy() a z výstupu
// serveru zkontroluje, jaké instance vznikly: instance cwd projektu je OK, directory=/ zakázáno.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { OpencodeServer, findOpencode, isOpencodeAt, serveEnv } = require('../src/opencodeServer');
require('./opencode-bin').requireOpencode(); // JIT: pojistka proti spawn(null) – viz test/opencode-bin.js

(async () => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-busyroot-'))); // %TEMP% může být krátká cesta (JMENO~1)
  const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache') });
  delete env.OPENCODE_CONFIG_DIR;

  const proj = x('proj');
  fs.writeFileSync(path.join(proj, 'file.txt'), 'ahoj\n');
  // volný port (ne hardcode): sirotek z předchozího běhu by držel port a test by mluvil se
  // starým serverem (měřeno IT 43: sirotek z RED behu držel 4391 → GREEN beh falešně selhal)
  const port = await new Promise((resolve, reject) => {
    const s = require('net').createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
  // --print-logs --log-level INFO jako v appce (main.js startFullLog): bez nich OpenCode
  // strukturované řádky (creating instance …) na stdout nedává (měřeno 2026-12-08, it42)
  // detached + kill(-pid): opencode sirotek (bun děti) by jinak přežil a držel port (IT 12/14)
  const child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1', '--print-logs', '--log-level', 'INFO'], { cwd: proj, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
  let out = '';
  child.stdout.on('data', (d) => { out += String(d); });
  child.stderr.on('data', (d) => { out += String(d); });
  const u = `http://127.0.0.1:${port}`;
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
    assert.ok(await isOpencodeAt(port), 'OpenCode server must be running on the test port');
    const srv = new OpencodeServer();
    srv.port = port;
    const busy = await srv.busy();
    await new Promise((r) => setTimeout(r, 3000)); // ať server stihne nalogovat vytvoření instancí
    const clean = out.replace(/\u001b\[[0-9;]*m/g, '');
    const created = [...clean.matchAll(/creating instance" directory=(\S*)/g)].map((m) => m[1].replace(/^"|"$/g, '').replace(/\\\\/g, '\\')); // na Windows cesta v uvozovkách se zdvojenými lomítky
    assert.ok(!created.includes('/'), `busy() nesmí vytvořit instanci s kořenovým directory='/' (vytvořeno: ${JSON.stringify(created)})`);
    assert.strictEqual(busy, false, 'busy() musí vrátit false, když neběží žádný agent');
    assert.ok(created.includes(proj), `busy() pořád musí prozkoumat výchozí (cwd) instanci (vytvořeno: ${JSON.stringify(created)})`);
    console.log(`OK: busy() nevytvořil instanci directory=/; instance cwd projektu: ${created.length}`);
  } finally {
    // zabij celý strom (detached skupina) – sirotek opencode by držel port a falšoval
    // další beh (měřeno IT 43: sirotek z RED behu držel 4391 → GREEN beh falešně selhal)
    try { if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGKILL'); } catch {}
    try { child.kill('SIGKILL'); } catch {}
    fs.rmSync(base, { recursive: true, force: true });
  }
})().catch((e) => { console.error('FAIL:', e.message); process.exit(1); });