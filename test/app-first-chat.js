// CELÁ appka u nového uživatele: hned po otevření okna je kam psát (nový chat ve složce Dokumenty\czek-ai). Dřív OpenCode bez
// projektu ukázalo jen „Nedávné projekty“ a tlačítko „Otevřete projekt“. Kdo už projekt otevřený má, toho appka nikam nepřesměruje.
//   OPENCODE_BIN=<opencode> node test/app-first-chat.js
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), { spawn, execFileSync } = require('child_process');
const cdp = require('./app-cdp'), root = path.join(__dirname, '..'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const free = () => Number(execFileSync(process.execPath, ['-e', 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'], { encoding: 'utf8' }));
const CDP = free(), PORT = free(), base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-first-'))), x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; }, ud = x('userdata'), docs = x('Dokumenty'), OC = `127.0.0.1:${PORT}`;
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ router: 'zdarma', lang: 'cs', providers: {}, wizardDone: true }));
const env = { ...process.env, ZDARMA_USER_DATA: ud, ZDARMA_DOCS: docs, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'), ZDARMA_OC_PORT: String(PORT), ZDARMA_BRIDGE_PORT: String(free()), ZDARMA_HIDDEN: '1', ZDARMA_SKIP_NET: '1', CZEK_NO_AUTO_UPDATE: '1', CZEK_KEYS_FILE: path.join(base, 'k.json') }; delete env.OPENCODE_CONFIG_DIR;
const ev = (js) => cdp.evaluate(CDP, OC, js), until = async (js, why, s = 60) => { for (const t = Date.now(); Date.now() - t < s * 1000; await wait(250)) { const v = await ev(js).catch(() => null); if (v) return v; } throw new Error('nedočkal jsem se: ' + why); };
const dirOf = (p) => Buffer.from(p.split('/')[1] || '', 'base64url').toString('utf8'), BOX = `(()=>{const p=document.querySelector('[data-component="prompt-input"],form [contenteditable=true]');return !!p&&p.getClientRects().length>0})()`;
(async () => {
  const t0 = Date.now(), args = ['--password-store=basic', `--remote-debugging-port=${CDP}`], exe = process.env.APP_EXE && process.env.APP_EXE !== 'none' ? process.env.APP_EXE : '';
  const child = spawn(exe || require('electron'), exe ? args : require('./electron-args').srcArgs(['.', ...args]), { cwd: root, env, stdio: 'ignore' });
  try {
    await until(BOX, 'pole pro zprávu bez jediného kliknutí', 90); const s = ((Date.now() - t0) / 1000).toFixed(1), at = await ev('location.pathname');
    assert.strictEqual(fs.realpathSync.native(dirOf(at)), path.join(docs, 'czek-ai'), 'nový chat ve vlastní složce, ne v celých Dokumentech'); assert.match(at, /\/session$/);
    await until('/Co má být hotové\\?/.test(document.body.innerText)', 'nadpis prázdného chatu', 15); if (process.env.FIRST_SHOT) await cdp.shot(CDP, OC, process.env.FIRST_SHOT);
    // zpráva odeslaná hned, dřív než jsou modely: žádné „Vyberte agenta a model“, odešle se sama
    const early = !(await ev(`!!document.querySelector('[data-action="prompt-model"]')`));
    await ev(`(()=>{const b=document.querySelector('[data-component="prompt-input"],form [contenteditable=true]');b.focus();document.execCommand('insertText',false,'Napiš jen slovo ahoj.')})()`); await wait(250);
    await ev(`document.querySelector('[data-component="prompt-input"],form [contenteditable=true]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))`); await wait(400);
    if (early) { const now = await ev('document.body.innerText'); assert.match(now, /Připravuji modely, zpráva se odešle sama/); assert.ok(!/(?:Vyber|Vyberte) agenta a model/.test(now), 'bez hlášky, která nejde splnit'); if (process.env.WAIT_SHOT) await cdp.shot(CDP, OC, process.env.WAIT_SHOT); }
    await until('/\\/session\\/ses/.test(location.pathname)', 'zpráva se odeslala sama a vznikl chat', 90); const sentAfter = ((Date.now() - t0) / 1000).toFixed(1); assert.match(await ev('document.body.innerText'), /Napiš jen slovo ahoj/); await until('!/New session/.test(document.body.innerText)', 'chat bez jména se nejmenuje anglicky', 8);
    // uložený projekt = uživatel, který appku už používá: úvodní stránka patří OpenCode, výchozí složku mu appka nevnucuje
    const own = x('muj-projekt'); await ev(`(()=>{localStorage.setItem('opencode.global.dat:server', ${JSON.stringify(JSON.stringify({ list: [], projects: { local: [{ worktree: own, expanded: true }] }, lastProject: { local: own }, recentlyClosed: {} }))}); location.href='/'; return 1})()`);
    await wait(1500); await until('location.pathname !== "/" || /Nedávné projekty/.test(document.body.innerText)', 'okno s projektem', 40); const after = dirOf(await ev('location.pathname'));
    assert.notStrictEqual(after && fs.existsSync(after) ? fs.realpathSync.native(after) : after, path.join(docs, 'czek-ai'), 'uživatele s projektem appka nepřesměruje do výchozí složky');
    console.log(`app-first-chat OK (kam psát za ${s} s od spuštění; zpráva odeslaná ${early ? 'před načtením modelů' : 'po načtení modelů'} odešla sama v ${sentAfter} s; s vlastním projektem → ${after ? path.basename(after) : 'seznam projektů'})`);
  } finally { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { child.kill('SIGKILL'); } await wait(1500); try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 3 }); } catch { /* zamčené */ } }
  process.exit(0);
})().catch((e) => { console.error('app-first-chat FAILED:', e.message); process.exit(1); });
