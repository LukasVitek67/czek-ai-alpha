// CELÁ appka (ze zdrojáků, skrytě, dočasný profil): kontrola aktualizací a karta o nové verzi v okně OpenCode (ne oznámení
// Windows – uživatel 6. 12.: „notifikace mela byt in app“) proti falešnému GitHub API (CZEK_UPDATE_API).
// 1) přenosná exe (CZEK_UPDATE_KIND=portable): vydání 9.9.9 → karta „Nová czek-ai 9.9.9“, „Vyšla nová verze“, hlavní body
//    z poznámek, Stáhnout (neklikáme – otevřelo by prohlížeč); „Teď ne“ kartu schová a po minutě se nevrátí.
// 2) nainstalovaná (setup): vydání 9.9.10 → stáhne setup.exe (SHA-256), karta „Stažená a připravená“ + Restartovat.
// 3) restart: známá novější verze → kontrola hned (ne až za 6 h), karta znovu; zápis „karta v okně“ jen jednou za verzi.
//   OPENCODE_BIN=<opencode> node test/app-update-notify.js
'use strict';
if (process.env.APP_EXE === 'none') delete process.env.APP_EXE; // „none“ = ze zdrojáků, jako u ostatních testů
const assert = require('assert');
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http'); const crypto = require('crypto'); const net = require('net');
const { spawn, execFileSync } = require('child_process');
const cdp = require('./app-cdp');

// Vlastní porty (pravidlo „vlastní porty“): dřív 4477/9383 držel pozůstalý cizí opencode → appka ho přebrala,
// CDP appky nevázl a test visel ~17 min bez jediného hlášení.
const CDP = 9393, OC_PORT = 4493;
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
const NOTES = '> [!WARNING]\n> alpha\n\n## Co je nového v 9.9.9\n\n- **Rychlejší start.** Okno je tu za 2 s.\n  - podbod se nepočítá\n- **Karta s novou verzí:** přímo v okně.\n\n## Stažení\n\n- **soubor.exe** nepatří sem\n';
const rel = (v, port) => ({
  tag_name: `v${v}-alpha`, draft: false, prerelease: false, html_url: `https://github.com/LukasVitek67/czek-ai-alpha/releases/tag/v${v}-alpha`, body: NOTES,
  assets: [
    { name: `czek-ai-${v}-portable.exe`, browser_download_url: `http://127.0.0.1:${port}/portable.exe`, size: 1 },
    { name: `czek-ai-${v}-setup.exe`, browser_download_url: `http://127.0.0.1:${port}/setup.exe`, size: setupBody.length, digest: 'sha256:' + crypto.createHash('sha256').update(setupBody).digest('hex') },
  ],
});

async function runApp(kind, until, delay = '1500') {
  const env = { ...process.env, ZDARMA_USER_DATA: ud, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'), ZDARMA_OC_PORT: String(OC_PORT), ZDARMA_BRIDGE_PORT: '4478', ZDARMA_HIDDEN: '1',
    CZEK_UPDATE_KIND: kind, CZEK_UPDATE_API: `http://127.0.0.1:${gh.address().port}/api`, CZEK_UPDATE_WEB: 'http://127.0.0.1:9', CZEK_UPDATE_DELAY_MS: delay, TEMP: tmp, TMP: tmp, CZEK_DESKTOP_DIR: x('desk') };
  delete env.OPENCODE_CONFIG_DIR; delete env.CZEK_NO_AUTO_UPDATE;
  // detached: vlastní procesní skupina, ať kill(-pid) na Linuxu zabije celý strom (main + zygote/GPU + opencode);
  // bez toho sirotící opencode zdědil sokety mainu a držel je i po zabití (stejný pattern jako app-vault, IT 12)
  const args = ['--password-store=basic', `--remote-debugging-port=${CDP}`]; // APP_EXE = sestavená appka místo zdrojáků
  const app = spawn(process.env.APP_EXE || require('electron'), process.env.APP_EXE ? args : require('./electron-args').srcArgs(['.', ...args]), { cwd: root, env, stdio: 'ignore', detached: process.platform === 'linux' });
  try { return await until(); } finally {
    try { execFileSync('taskkill', ['/pid', String(app.pid), '/T', '/F'], { stdio: 'ignore' }); }
    catch { try { if (process.platform === 'linux') process.kill(-app.pid, 'SIGKILL'); else app.kill('SIGKILL'); } catch {} }
    await wait(2500);
  }
}
// poloha až po vstupní animaci karty (jinak posun o 8 px – měřeno uprostřed translateY)
const CARD = `(() => { const c = document.querySelector('[data-czek-upgrade]'); if (!c) return null; if (c.getAnimations().some((a) => a.playState === 'running')) return { title: '' }; const r = c.getBoundingClientRect(); const cs = getComputedStyle(c);
  return { title: c.querySelector('.cu-title')?.textContent, sub: c.querySelector('.cu-sub')?.textContent, items: [...c.querySelectorAll('li')].map((l) => l.textContent),
    go: c.querySelector('.cu-go')?.textContent, later: c.querySelector('.cu-later')?.textContent, pos: cs.position, right: Math.round(innerWidth - r.right), top: Math.round(r.top), w: Math.round(r.width) }; })()`;
const card = async (re) => { let t = null; for (let i = 0; i < 150; i++) { t = await ev(CARD); if (t && re.test(t.title || '')) return t; await wait(1000); } return t; };

(async () => {
  // Obsazený CDP/OC port → appka by visela bez hlášení (převzala by cizí opencode, vlastní CDP by nevázl) → raději hned padnout.
  const taken = (port) => new Promise((r) => { const s = net.createServer(); s.once('error', () => r(true)); s.listen(port, '127.0.0.1', () => s.close(() => r(false))); });
  for (const p of [CDP, OC_PORT]) if (await taken(p)) { console.error(`port ${p} je obsazený – uvolni ho nebo v testu změň port (jinak test visí)`); try { fs.rmSync(base, { recursive: true, force: true }); } catch {} process.exit(1); }
  await new Promise((r) => gh.listen(0, '127.0.0.1', r));
  const port = gh.address().port;
  try {
    // 1) přenosná exe → karta se Stáhnout, Teď ne ji schová
    release = rel('9.9.9', port);
    await runApp('portable', async () => {
      for (let i = 0; i < 80 && !await ev('typeof window.__czekOpenSettings === "function"'); i++) await wait(500);
      await ev('void window.__czekOpenSettings("general")');
      const button = `[...document.querySelectorAll('[data-czek-settings] button')].find(b => b.textContent === 'Zkontrolovat aktualizace')`;
      for (let i = 0; i < 80 && !await ev('!!' + button); i++) await wait(500);
      assert.ok(await ev('!!' + button), 'update is visible under General');
      const before = apiHits;
      await cdp.click(CDP, P, '[data-czek-settings] [data-main] [data-row] button');
      for (let i = 0; i < 30 && apiHits === before; i++) await wait(200);
      assert.equal(apiHits, before + 1, 'manual check makes an immediate request');
    }, '900000');
    const saved = settings();
    delete saved.updateAvail;
    delete saved.updateCheckedAt;
    fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify(saved));
    await runApp('portable', async () => {
      const c = await card(/9\.9\.9/);
      console.log('karta (portable):', JSON.stringify(c));
      assert.strictEqual(c?.title, 'Nová czek-ai 9.9.9');
      assert.match(c.sub, /^Vyšla nová verze · teď běží [\d.]+$/);
      assert.deepStrictEqual(c.items, ['Rychlejší start', 'Karta s novou verzí'], 'hlavní body z poznámek (bez podbodů a oddílu Stažení)');
      assert.deepStrictEqual([c.go, c.later], ['Stáhnout', 'Teď ne']);
      assert.deepStrictEqual([c.pos, c.right, c.top, c.w], ['fixed', 16, 52, 320], 'vpravo nahoře pod lištou, 320 px (dole zakrývala Odeslat)');
      if (process.env.SHOT) { await wait(400); await cdp.shot(CDP, P, process.env.SHOT).catch((e) => console.log('snímek nevyšel:', e.message)); console.log('snímek:', process.env.SHOT); }
      await ev(`document.querySelector('[data-czek-upgrade] .cu-later').click(); 1`);
      await wait(65000); // kontrola v okně běží každou minutu → karta se nesmí vrátit
      assert.strictEqual(await ev(`!!document.querySelector('[data-czek-upgrade]')`), false, 'Teď ne: karta zmizí a nevrátí se');
    });
    assert.match(readLog(), /\[update\] karta v okně: nová czek-ai 9\.9\.9 \| body: Rychlejší start · Karta s novou verzí/);
    assert.match(readLog(), /jen upozornit, stránka https:\/\/github\.com\/LukasVitek67\/czek-ai-alpha\/releases\/tag\/v9\.9\.9-alpha/);
    assert.doesNotMatch(readLog(), /oznámení/, 'žádné oznámení Windows');
    assert.strictEqual(settings().updateAvail.version, '9.9.9');
    console.log('ok 1: přenosná exe – karta vpravo nahoře, body z poznámek, Stáhnout; Teď ne ji schová');

    // 2)+3) nainstalovaná (setup.exe) – jen Windows: na Linuxu je druh sestavení „linux“ a appka jen upozorní (scénář 1),
    // instalátor nestahuje (src/releaseUpdate.js ASSET) → dřív tu test na Linuxu padal na „karta (setup): null“.
    if (process.platform !== 'win32') console.log('2)+3) přeskočeno: instalátor setup.exe je jen pro Windows');
    else {
    // 2) nainstalovaná → stáhne a nabídne restart
    release = rel('9.9.10', port);
    const c2 = await runApp('setup', () => card(/9\.9\.10/));
    console.log('karta (setup):', JSON.stringify(c2));
    assert.strictEqual(c2?.title, 'Nová czek-ai 9.9.10');
    assert.match(c2.sub, /^Stažená a připravená · teď běží/);
    assert.strictEqual(c2.go, 'Restartovat do nové verze');
    assert.match(readLog(), /instalátor připraven .*czek-ai-9\.9\.10-setup\.exe SHA-256 OK/);
    console.log('ok 2: nainstalovaná – stažení + SHA-256, karta s Restartovat');

    // 3) restart: updateCheckedAt je čerstvý, ale novější verze je známá → kontrola hned, karta znovu
    const hits = apiHits;
    const c3 = await runApp('setup', () => card(/9\.9\.10/));
    assert.strictEqual(c3?.title, 'Nová czek-ai 9.9.10');
    assert.ok(apiHits > hits, 'po restartu se podívala hned');
    assert.strictEqual((readLog().match(/karta v okně: nová czek-ai 9\.9\.10/g) || []).length, 1, 'zápis jen jednou za verzi');
    console.log('ok 3: po restartu karta hned, zápis jednou za verzi');
    }
    console.log('app-update-notify OK');
  } finally {
    gh.close();
    try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
  }
})().catch((e) => { console.error(e); console.error(readLog().split('\n').filter((l) => /update|chyba|error/i.test(l)).slice(-15).join('\n')); process.exitCode = 1; }).finally(() => setTimeout(() => process.exit(), 300));
