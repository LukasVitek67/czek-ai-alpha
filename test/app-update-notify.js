// CELÁ appka (ze zdrojáků, skrytě, dočasný profil): kontrola aktualizací a oznámení o nové verzi proti falešnému
// GitHub API (CZEK_UPDATE_API). 1) přenosná exe (CZEK_UPDATE_KIND=portable): vydání 9.9.9 → oznámení „Vyšla nová
// verze“ + lišta „Vyšla nová czek-ai 9.9.9“ s tlačítkem Stáhnout (neklikáme – otevřelo by prohlížeč). 2) nainstalovaná
// (setup): vydání 9.9.10 → stáhne setup.exe (SHA-256), oznámení „Je stažená“ + lišta s restartem. 3) znovu setup se
// stejnou verzí → žádné druhé oznámení (settings.updateNotified přežije restart). Skrytý test oznámení jen zaloguje.
//   OPENCODE_BIN=<opencode> node test/app-update-notify.js
'use strict';
const assert = require('assert');
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http'); const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const cdp = require('./app-cdp');

const CDP = 9383, OC_PORT = 4477;
const root = path.join(__dirname, '..');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-updnotify-'));
const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
const ud = x('userdata'); const proj = x('proj'); const tmp = x('tmp');
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ router: 'zdarma', lang: 'cs', providers: {}, wizardDone: true, lastCwd: proj }));
const P = `127.0.0.1:${OC_PORT}`;
const ev = (js) => Promise.race([cdp.evaluate(CDP, P, js), wait(6000).then(() => null)]).catch(() => null);
const readLog = () => { const p = path.join(ud, 'zdarma.log'); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : ''; };
const settings = () => JSON.parse(fs.readFileSync(path.join(ud, 'settings.json'), 'utf8'));

const setupBody = Buffer.from('MZ fake setup ' + 'y'.repeat(4000));
let release = null; let apiHits = 0;
const gh = http.createServer((req, res) => {
  if (req.url === '/setup.exe') { res.writeHead(200, { 'content-type': 'application/octet-stream' }); res.end(setupBody); return; }
  apiHits++;
  res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(release));
});
const rel = (v, port) => ({
  tag_name: `v${v}-alpha`, draft: false, prerelease: false, html_url: `https://github.com/LukasVitek67/czek-ai-alpha/releases/tag/v${v}-alpha`,
  assets: [
    { name: `czek-ai-${v}-portable.exe`, browser_download_url: `http://127.0.0.1:${port}/portable.exe`, size: 1 },
    { name: `czek-ai-${v}-setup.exe`, browser_download_url: `http://127.0.0.1:${port}/setup.exe`, size: setupBody.length, digest: 'sha256:' + crypto.createHash('sha256').update(setupBody).digest('hex') },
  ],
});

async function runApp(kind, until) {
  const env = { ...process.env, ZDARMA_USER_DATA: ud, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'), ZDARMA_OC_PORT: String(OC_PORT), ZDARMA_BRIDGE_PORT: '4478', ZDARMA_HIDDEN: '1',
    CZEK_UPDATE_KIND: kind, CZEK_UPDATE_API: `http://127.0.0.1:${gh.address().port}/api`, CZEK_UPDATE_DELAY_MS: '1500', TEMP: tmp, TMP: tmp, CZEK_DESKTOP_DIR: x('desk') };
  delete env.OPENCODE_CONFIG_DIR; delete env.CZEK_NO_AUTO_UPDATE;
  const app = spawn(require('electron'), ['.', '--password-store=basic', `--remote-debugging-port=${CDP}`], { cwd: root, env, stdio: 'ignore' });
  try { return await until(); } finally {
    try { execFileSync('taskkill', ['/pid', String(app.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
    await wait(2500);
  }
}
const bar = async (re) => { let t = null; for (let i = 0; i < 150; i++) { t = await ev(`document.querySelector('[data-czek-upgrade]')?.innerText || null`); if (t && re.test(t)) return t; await wait(1000); } return t; };

(async () => {
  await new Promise((r) => gh.listen(0, '127.0.0.1', r));
  const port = gh.address().port;
  try {
    // 1) přenosná exe → jen upozornit
    release = rel('9.9.9', port);
    const t1 = await runApp('portable', () => bar(/9\.9\.9/));
    console.log('lišta (portable):', JSON.stringify(t1));
    assert.match(t1 || '', /Vyšla nová czek-ai 9\.9\.9 \(běží [\d.]+\)/);
    assert.match(t1 || '', /Stáhnout/);
    assert.match(readLog(), /\[update\] oznámení: Nová czek-ai 9\.9\.9 \| Vyšla nová verze/);
    assert.match(readLog(), /jen upozornit, stránka https:\/\/github\.com\/LukasVitek67\/czek-ai-alpha\/releases\/tag\/v9\.9\.9-alpha/);
    assert.strictEqual(settings().updateNotified, '9.9.9');
    console.log('ok 1: přenosná exe – oznámení + lišta Stáhnout');

    // 2) nainstalovaná → stáhne a nabídne restart
    release = rel('9.9.10', port);
    const t2 = await runApp('setup', () => bar(/9\.9\.10/));
    console.log('lišta (setup):', JSON.stringify(t2));
    assert.match(t2 || '', /Je stažená nová czek-ai 9\.9\.10/);
    assert.match(t2 || '', /Restartovat do nové verze/);
    assert.match(readLog(), /instalátor připraven .*czek-ai-9\.9\.10-setup\.exe SHA-256 OK/);
    assert.match(readLog(), /\[update\] oznámení: Nová czek-ai 9\.9\.10 \| Je stažená a připravená/);
    console.log('ok 2: nainstalovaná – stažení + SHA-256, oznámení + lišta Restartovat');

    // 3) restart se stejnou verzí → lišta ano, druhé oznámení ne
    const hits = apiHits;
    const t3 = await runApp('setup', () => bar(/9\.9\.10/));
    assert.match(t3 || '', /Je stažená nová czek-ai 9\.9\.10/);
    assert.ok(apiHits > hits, 'znovu se podívala');
    assert.strictEqual((readLog().match(/\[update\] oznámení: Nová czek-ai 9\.9\.10/g) || []).length, 1, 'oznámení jen jednou za verzi');
    console.log('ok 3: po restartu lišta ano, oznámení podruhé ne');
    console.log('app-update-notify OK');
  } finally {
    gh.close();
    try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
  }
})().catch((e) => { console.error(e); console.error(readLog().split('\n').filter((l) => /update|chyba|error/i.test(l)).slice(-15).join('\n')); process.exitCode = 1; }).finally(() => setTimeout(() => process.exit(), 300));
