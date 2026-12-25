// OpenCode si první načtení globálního nastavení pamatuje navždy, i když ho zrušený dotaz přerušil: pak vrací na všechno 499 (prázdné okno,
// žádné modely; 25. 12. 2026). Skutečný OpenCode: 1) chyba opravdu nastane, 2) start appky ji pozná a server vymění, i když mu do toho
// někdo pořád sahá, 3) busy() u takového serveru neříká „agent pracuje“.  OPENCODE_BIN=<opencode> node test/oc-poison.js
'use strict';
const assert = require('assert'), fs = require('fs'), net = require('net'), os = require('os'), path = require('path');
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-499-'))), x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
Object.assign(process.env, { XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache') }); delete process.env.OPENCODE_CONFIG_DIR;
const cp = require('child_process'), { OpencodeServer, serverStatus, findOpencode, serveEnv } = require('../src/opencodeServer'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const free = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
// velké nastavení = načítá se desítky ms, ať se do něj dá trefit
fs.mkdirSync(path.join(base, 'config/opencode'), { recursive: true }); fs.writeFileSync(path.join(base, 'config/opencode/config.json'), JSON.stringify({ command: Object.fromEntries(Array.from({ length: 12000 }, (_, i) => ['p' + i, { template: 'x'.repeat(200) }])) }));
const poke = (port, ms) => fetch(`http://127.0.0.1:${port}/global/config`, { signal: AbortSignal.timeout(ms) }).then((r) => r.status, () => 0);
const kill = (c) => { try { if (process.platform === 'win32') cp.execFileSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { stdio: 'ignore' }); else c.kill('SIGKILL'); } catch { /* už skončil */ } };
(async () => {
  // 1) bez ochrany: hledá se okamžik, kdy zrušení server pokazí
  let broken = null; for (const ms of [60, 40, 90, 25, 120, 70, 50]) {
    const port = await free(), c = cp.spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: x('domov'), env: serveEnv(), windowsHide: true, stdio: 'ignore' });
    for (let i = 0; i < 100 && !(await fetch(`http://127.0.0.1:${port}/`).then((r) => r.ok, () => false)); i++) await wait(100);
    await poke(port, ms); await wait(400); if (await serverStatus(port) === 499) { broken = { port, c, ms }; break; } kill(c);
  }
  if (!broken) { console.log('oc-poison: chyba OpenCode se nepodařila vyvolat (rychlý počítač, nebo ji nová verze opravila)'); process.exit(0); }
  console.log(`zrušený první dotaz po ${broken.ms} ms → server vrací 499 na všechno`);
  try {
    const s = new OpencodeServer(); s.port = broken.port; assert.strictEqual(await s.busy(), false, '499 není pracující agent'); s.port = null;
    await s.start(broken.port, x('domov')); assert.notStrictEqual(s.port, broken.port, 'pokažený cizí server se nepřevezme'); assert.strictEqual(await serverStatus(s.port), 200); s.stop();
  } finally { kill(broken.c); }
  // 2) první dva servery někdo pokazí rušenými dotazy hned po naběhnutí → start je vymění a skončí s funkčním na stejném portu
  const s = new OpencodeServer(), port = await free(); let stop = false, hits = 0, spoiled = 0;
  const pest = (async () => { while (!stop && spoiled < 2) { for (const ms of [25, 60, 40, 90]) { await poke(port, ms); hits++; } if (await serverStatus(port, 300) === 499) { spoiled++; while (!stop && await serverStatus(port, 300) === 499) await wait(50); } } })();
  try { const t0 = Date.now(); await s.start(port, x('domov')); stop = true; await pest; assert.strictEqual(await serverStatus(s.port), 200, 'po startu server odpovídá'); console.log(`start pod palbou ${hits} rušených dotazů: ${((Date.now() - t0) / 1000).toFixed(1)} s, pokaženo ${spoiled}×, server v pořádku`); assert.strictEqual(s.port, port, 'na stejném portu'); } finally { stop = true; s.stop(); }
  console.log('oc-poison OK');
})().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
