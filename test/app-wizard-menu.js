// CELÁ appka ze zdrojáků (skrytě, dočasný profil): menu okna OpenCode → „Nastavení krok za krokem“ otevře průvodce přímo v okně
// chatu; druhý klik ho neotevře dvakrát, po zavření se otevře znovu. Hlavní proces běží dál, žádné chyby v logu.
//   OPENCODE_BIN=<opencode> node test/app-wizard-menu.js      (ROUTER=omniroute + ZDARMA_OMNIROUTE_ROOT = s OmniRoute)
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const cdp = require('./app-cdp');
const CDP = Number(process.env.WIZMENU_CDP_PORT) || require('./app-replica').ownPort(39363);

const root = path.join(__dirname, '..');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-wizmenu-'));
const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
const ud = x('userdata');
// bez klíčů a s hotovým průvodcem (jinak by se průvodce otevřel sám a menu bychom netestovali)
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ router: process.env.ROUTER || 'zdarma', lang: 'cs', providers: {}, wizardDone: true }));
const env = { ...process.env, ZDARMA_USER_DATA: ud, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'),
  ZDARMA_OC_PORT: String(Number(process.env.WIZMENU_OC_PORT) || 4447), ZDARMA_HIDDEN: '1', ZDARMA_DEBUG: '1',
  ZDARMA_DEBUG_OPEN: 'wizardmenu', ZDARMA_DEBUG_OPEN_MS: '3000' };
delete env.OPENCODE_CONFIG_DIR;

const logFile = () => { for (const f of ['zdarma.log', 'czek-ai.log']) { const p = path.join(ud, f); if (fs.existsSync(p)) return p; } return null; };
const readLog = () => { const f = logFile(); return f ? fs.readFileSync(f, 'utf8') : ''; };
const OC = `127.0.0.1:${env.ZDARMA_OC_PORT}`, guides = () => cdp.evaluate(CDP, OC, `document.querySelectorAll('[data-czek-setup] h1').length`).catch(() => null);

(async () => {
  const child = spawn(require('electron'), require('./electron-args').srcArgs(['.', '--password-store=basic', `--remote-debugging-port=${CDP}`]), { cwd: root, env, stdio: 'ignore', detached: process.platform !== 'win32' });
  let exited = null;
  child.on('exit', (c, s) => { exited = { c, s }; });
  try {
    let log = '';
    for (let i = 0; i < 240 && !/\[debug\] menu průvodce 1/.test(log); i++) { await wait(1000); log = readLog(); if (exited) break; }
    console.log('menu:', (/\[debug\] menu průvodce 1 (.*)/.exec(log) || [])[1] || 'nenalezeno', '| proces:', exited ? JSON.stringify(exited) : 'běží');
    assert.ok(/\[debug\] menu průvodce 1 Nastavení krok za krokem/.test(log), 'menu item clicked in the OpenCode window');
    const until = async (f, why, s = 20) => { for (let i = 0; i < s * 4; i++) { if (await f()) return; await wait(250); } throw new Error(why); };
    await until(async () => (await guides()) === 1, 'průvodce po 1. kliknutí');
    await until(async () => /menu průvodce 2/.test(readLog()), '2. klik'); await wait(1000); assert.strictEqual(await guides(), 1, 'druhý klik ho neotevře dvakrát');
    await cdp.evaluate(CDP, OC, `document.querySelector('[data-sg-later]').click()`); await wait(500); assert.strictEqual(await guides(), 0, 'zavřený');
    await until(async () => /menu průvodce 3/.test(readLog()), '3. klik'); await until(async () => (await guides()) === 1, 'průvodce po zavření znovu'); assert.ok(!exited, 'app still running');
    const errs = readLog().split('\n').filter((l) => /renderer gone|renderer skončil|nezachycen|uncaught|unhandled|preload-error|console\((3|error)\)|TypeError|ReferenceError/i.test(l));
    console.log('chyby v logu:', errs.length); for (const e of errs.slice(0, 8)) console.log('  ', e.slice(0, 300));
    assert.deepStrictEqual(errs, [], 'no errors in the log');
    console.log('app-wizard-menu OK');
  } finally {
    try { if (process.platform === 'win32') child.kill(); else process.kill(-child.pid, 'SIGTERM'); } catch {}
    await wait(2500);
    try { if (process.platform !== 'win32') process.kill(-child.pid, 'SIGKILL'); } catch {}
  }
  process.exit(0);
})().catch((e) => { console.error('app-wizard-menu FAILED:', e.message); try { console.error(readLog().split('\n').slice(-25).join('\n').slice(0, 4000)); } catch {} process.exit(1); });
