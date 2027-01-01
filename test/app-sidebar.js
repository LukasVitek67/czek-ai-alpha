'use strict';
// CELÁ appka: levý panel (pořadí záložek, plus, jméno a fotka profilu).
//   OPENCODE_BIN=<opencode> node test/app-sidebar.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const cdp = require('./app-cdp');

const root = path.join(__dirname, '..');
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-sidebar-')));
const x = (n) => { const d = path.join(base, n); fs.mkdirSync(d, { recursive: true }); return d; };
const ud = x('userdata');
const project = x('projekt');
const shots = process.env.SHOTS || base;
const free = () => Number(require('child_process').execFileSync(process.execPath, ['-e', 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'], { encoding: 'utf8' })); // na pevném portu zůstávala mrtvá zásuvka po starším běhu
const CDP = Number(process.env.SIDEBAR_CDP_PORT) || free();
const OC_PORT = Number(process.env.SIDEBAR_OC_PORT) || free();
const OC = `127.0.0.1:${OC_PORT}`;
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ router: 'zdarma', lang: 'cs', providers: {}, wizardDone: true }));
const env = { ...process.env, ZDARMA_USER_DATA: ud, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'),
  ZDARMA_OC_PORT: String(OC_PORT), ZDARMA_HIDDEN: '1', ZDARMA_SKIP_NET: '1', CZEK_NO_AUTO_UPDATE: '1', CZEK_KEYS_FILE: path.join(base, 'keys.json') };
delete env.OPENCODE_CONFIG_DIR;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = (js) => cdp.evaluate(CDP, OC, js);
const until = async (js, label, tries = 60) => { for (let i = 0; i < tries; i++) { const v = await ev(js).catch(() => null); if (v) return v; await wait(500); } throw new Error('nedočkal jsem se: ' + label); };

(async () => {
  const child = spawn(require('electron'), require('./electron-args').srcArgs(['.', '--password-store=basic', `--remote-debugging-port=${CDP}`]), { cwd: root, env, stdio: 'ignore' });
  try {
    await until('!!window.__czekOpenSettings && !!document.querySelector("[data-czek-profile]")', 'okno OpenCode', 360);
    const tabs = await ev('[...document.querySelectorAll("[data-czek-tabs] button")].slice(0, 2).map((b) => b.textContent)');
    assert.deepStrictEqual(tabs, ['Složky', 'Chaty'], 'pořadí záložek');
    const user = os.userInfo().username;
    await until(`document.querySelector("[data-czek-profile] span").textContent === ${JSON.stringify(user)}`, 'jméno účtu počítače');
    // fotku má jen účet, který si ji nastavil
    const { picture } = await require('../src/profile').profile({});
    if (picture) await until('!!document.querySelector("[data-czek-profile] img")', 'fotka účtu');
    console.log('profil:', user, 'fotka:', !!picture);

    await ev('window.__czekOpenSettings("general")');
    await until('!!document.querySelector("[data-profile-name]")', 'pole pro jméno');
    await ev('(() => { const i = document.querySelector("[data-profile-name]"); i.value = "Testovací Jméno"; i.dispatchEvent(new Event("change", { bubbles: true })); })()');
    await until('document.querySelector("[data-czek-profile] span").textContent === "Testovací Jméno"', 'vlastní jméno');
    await ev('document.querySelector("[data-czek-settings] [data-back]").click()');
    console.log('vlastní jméno se projevilo');

    const made = await fetch(`http://${OC}/session?directory=${encodeURIComponent(project)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Zkouška' }) }).then((r) => r.json());
    await fetch(`http://${OC}/session/${made.id}/message?directory=${encodeURIComponent(project)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ noReply: true, parts: [{ type: 'text', text: 'ahoj' }] }) });
    await ev(`location.href = '/${Buffer.from(project).toString('base64url')}/session/${made.id}'; 1`);
    await wait(3000);
    await cdp.shot(CDP, OC, path.join(shots, 'sidebar.png')).catch(() => {});
    // otevřít levý panel a vyfotit
    // v okně užším než 1024 px (i zvětšení Windows 150 %) otevírá totéž tlačítko mobilní podobu panelu
    const OPEN = `[...document.querySelectorAll('[data-component="sidebar-nav-desktop"][data-czek-open], [data-component="sidebar-nav-mobile"][data-czek-open]')].some((n) => { const r = n.getBoundingClientRect(); return r.width > 150 && r.left >= 0 && getComputedStyle(n).visibility !== 'hidden'; })`;
    if (!(await ev(OPEN))) await ev('document.elementFromPoint(31, 26).closest("button").click()');
    await until(OPEN, 'levý panel', 20);
    await wait(1500);
    await cdp.shot(CDP, OC, path.join(shots, 'sidebar-left.png')).catch(() => {});
    console.log('app-sidebar OK, snímek', path.join(shots, 'sidebar.png'));
  } finally {
    try { execFileSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' }); } catch { child.kill(); }
  }
})().catch((e) => { console.error(e); process.exit(1); });
