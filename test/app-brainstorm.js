// CELÁ appka (ze zdrojů, skrytě, dočasný profil): brainstorm přes webový chat. Proxy czek-ai (/czek/brainstorm/web) dostane zadání
// → zadání do „schránky“ (soubor, CZEK_BRAINSTORM_FAKE_CLIP: schránka uživatele ani prohlížeč se nedotknou) → karta v okně OpenCode
// čeká → „zkopírovaná“ odpověď → karta ukáže náhled → klik „Použít odpověď“ → proxy vrátí odpověď agentovi (uloženou v projektu).
// Pak zrušení tlačítkem. Bez klíčů a bez modelů (api varianta je v test/oc-brainstorm.js).
//   OPENCODE_BIN=<opencode> node test/app-brainstorm.js
'use strict';
const assert = require('assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { spawn, execFileSync } = require('child_process');
const cdp = require('./app-cdp');

const CDP = 9384, OC_PORT = 4478;
const root = path.join(__dirname, '..');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-appbrain-'));
const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
const ud = x('userdata'); const proj = x('proj');
const clipFile = path.join(base, 'clipboard.txt');
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ router: 'omniroute', lang: 'cs', providers: {}, wizardDone: true, lastCwd: proj }));
const P = `127.0.0.1:${OC_PORT}`;
const ev = (js) => Promise.race([cdp.evaluate(CDP, P, js), wait(6000).then(() => null)]).catch(() => null);
const readLog = () => { const p = path.join(ud, 'zdarma.log'); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : ''; };
const CARD = `(() => { const c = document.querySelector('[data-czek-brainstorm]'); if (!c) return null;
  return { title: c.querySelector('.cb-title')?.textContent, sub: c.querySelector('.cb-sub')?.textContent, prev: c.querySelector('.cb-prev')?.hidden ? '' : c.querySelector('.cb-prev')?.textContent,
    useDisabled: c.querySelector('.cb-use')?.disabled, buttons: [...c.querySelectorAll('button')].map((b) => b.textContent) }; })()`;
const until = async (fn, ms = 90000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await wait(700); } };

(async () => {
  const env = { ...process.env, ZDARMA_USER_DATA: ud, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'), ZDARMA_OC_PORT: String(OC_PORT),
    ZDARMA_BRIDGE_PORT: '4479', ZDARMA_HIDDEN: '1', CZEK_BRAINSTORM_FAKE_CLIP: clipFile, CZEK_NO_AUTO_UPDATE: '1', TEMP: x('tmp'), TMP: x('tmp') };
  delete env.OPENCODE_CONFIG_DIR;
  // detached: vlastní procesní skupina, ať kill(-pid) na Linuxu zabije celý strom (main + zygote/GPU + opencode);
  // bez toho sirotící opencode zdědil sokety mainu a držel je i po zabití (stejný pattern jako app-vault, IT 12)
  const app = spawn(require('electron'), require('./electron-args').srcArgs(['.', '--password-store=basic', `--remote-debugging-port=${CDP}`]), { cwd: root, env, stdio: 'ignore', detached: process.platform === 'linux' });
  try {
    // adresa proxy z logu appky
    const proxy = await until(async () => /\[závod\] proxy (http:\/\/127\.0\.0\.1:\d+)/.exec(readLog())?.[1], 300000); // proxy startuje až s OmniRoute (první start čistého profilu)
    assert.ok(proxy, 'proxy závodu běží: ' + readLog().split('\n').slice(-8).join('|'));
    const bs = proxy + '/czek/brainstorm';
    // okno OpenCode načtené (preload s kartou)
    assert.ok(await until(async () => (await ev(`document.readyState === 'complete' && !!document.body`)) === true), 'okno OpenCode');
    await wait(1500);

    const call = async (m, p, b) => { const r = await fetch(bs + p, { method: m, headers: { 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, json: await r.json() }; };
    assert.strictEqual((await call('POST', '/web', { question: 'short', dir: proj })).status, 400, 'krátké zadání odmítnuto');
    assert.strictEqual((await call('POST', '/web', { question: 'Which database for a small notes app?', dir: proj, site: 'https://evil.example' })).status, 409, 'cizí web odmítnut');
    const q = 'Which database should a small offline notes app with 3 tables use? Constraints: one file.';
    const s = await call('POST', '/web', { question: q, dir: proj, site: 'glm' });
    assert.strictEqual(s.status, 200); assert.deepStrictEqual([s.json.site, s.json.siteName], ['glm', 'GLM (Z.ai)']);
    assert.ok(fs.readFileSync(clipFile, 'utf8').includes('small offline notes app'), 'zadání „ve schránce“');
    assert.strictEqual((await call('POST', '/web', { question: q, dir: proj })).status, 409, 'jedna relace naráz');

    // karta čeká
    const c1 = await until(async () => { const c = await ev(CARD); return c && c.title ? c : null; }, 20000);
    console.log('  karta:', JSON.stringify(c1));
    assert.strictEqual(c1.title, 'Brainstorm: GLM (Z.ai)'); assert.match(c1.sub, /Zadání je ve schránce.*Ctrl\+V.*GLM \(Z\.ai\)/);
    assert.strictEqual(c1.useDisabled, true, 'bez odpovědi nejde potvrdit'); assert.deepStrictEqual(c1.buttons, ['Zrušit', 'Otevřít chat znovu', 'Použít odpověď']);
    const w0 = await call('GET', `/web/${s.json.id}?wait=1`); assert.strictEqual(w0.json.status, 'waiting');

    // člověk zkopíruje odpověď → karta ukáže náhled → klik Použít
    fs.writeFileSync(clipFile, 'Recommendation: SQLite in WAL mode.\n1. One file notes.db\n2. Tables users, notes, tags');
    const c2 = await until(async () => { const c = await ev(CARD); return c && /^Zkopírováno \d+ znaků/.test(c.sub) ? c : null; }, 20000);
    console.log('  karta s odpovědí:', JSON.stringify(c2));
    assert.ok(c2 && c2.prev.startsWith('Recommendation: SQLite') && c2.useDisabled === false);
    const waiting = call('GET', `/web/${s.json.id}?wait=25`);
    await ev(`document.querySelector('[data-czek-brainstorm] .cb-use').click(); 1`);
    const done = await waiting;
    assert.strictEqual(done.json.status, 'done'); assert.match(done.json.text, /SQLite in WAL mode/); assert.strictEqual(done.json.who, 'GLM (Z.ai)');
    assert.ok(done.json.file.startsWith(path.join(proj, '.czek', 'brainstorm')) && fs.existsSync(done.json.file), 'odpověď uložená v projektu: ' + done.json.file);
    assert.ok(await until(async () => (await ev(CARD)) === null, 10000), 'karta po převzetí zmizí');

    // druhá relace: zrušení tlačítkem na kartě
    const s2 = await call('POST', '/web', { question: q, dir: proj, site: 'deepseek' });
    assert.strictEqual(s2.status, 200);
    assert.ok(await until(async () => (await ev(CARD))?.title === 'Brainstorm: DeepSeek', 20000), 'karta druhé relace');
    await ev(`document.querySelector('[data-czek-brainstorm] .cb-cancel').click(); 1`);
    const cx = await call('GET', `/web/${s2.json.id}?wait=10`); assert.strictEqual(cx.json.status, 'cancelled');
    assert.ok(await until(async () => (await ev(CARD)) === null, 10000), 'karta po zrušení zmizí');
    assert.ok(!/chyba|error/i.test(readLog().split('\n').filter((l) => /brainstorm/i.test(l)).join('\n')), 'bez chyb v logu');
    console.log('app-brainstorm OK (celá appka: zadání → schránka → karta čeká → odpověď → náhled → Použít → odpověď agentovi + soubor; zrušení; cizí web a krátké zadání odmítnuty)');
  } finally {
    try { execFileSync('taskkill', ['/pid', String(app.pid), '/T', '/F'], { stdio: 'ignore' }); }
    catch { try { if (process.platform === 'linux') process.kill(-app.pid, 'SIGKILL'); else app.kill('SIGKILL'); } catch {} }
    await wait(2000);
    try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
  }
})().catch((e) => { console.error(e); console.error(readLog().split('\n').slice(-12).join('\n')); process.exitCode = 1; }).finally(() => setTimeout(() => process.exit(), 300));
