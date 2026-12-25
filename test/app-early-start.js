// CELÁ appka: OmniRoute poprvé nabíhá (nebo se instaluje) → v úvodním okně „Začít hned“ → okno s polem pro zprávu hned, odpovídá záložní
// směrování. Až je OmniRoute připravený, OpenCode na něj přejde sám, ale ne pod rukama: rozepsaná zpráva přechod odloží a chat zůstane.
//   OPENCODE_BIN=<opencode> ZDARMA_OMNIROUTE_ROOT=<omniroute> node test/app-early-start.js     (INSTALL=1 = OmniRoute se opravdu instaluje, ~10 min)
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), { spawn, execFileSync } = require('child_process');
const cdp = require('./app-cdp'), root = path.join(__dirname, '..'), wait = (ms) => new Promise((r) => setTimeout(r, ms)), INSTALL = process.env.INSTALL === '1';
const free = () => Number(execFileSync(process.execPath, ['-e', 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'], { encoding: 'utf8' }));
const CDP = free(), PORT = free(), base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-hned-'))), x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; }, ud = x('userdata'), docs = x('Dokumenty'), OC = `127.0.0.1:${PORT}`;
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ router: 'omniroute', lang: 'cs', providers: {}, wizardDone: true }));
const env = { ...process.env, ZDARMA_USER_DATA: ud, ZDARMA_DOCS: docs, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'), ZDARMA_OC_PORT: String(PORT), ZDARMA_BRIDGE_PORT: String(free()), ZDARMA_HIDDEN: '1', CZEK_NO_AUTO_UPDATE: '1', CZEK_KEYS_FILE: path.join(base, 'k.json'), CZEK_RESTART_POLL_MS: '700', ELECTRON_RUN_AS_NODE: '' };
delete env.OPENCODE_CONFIG_DIR; delete env.ELECTRON_RUN_AS_NODE; if (INSTALL) env.ZDARMA_OMNIROUTE_ROOT = path.join(base, 'neni');
const ev = (js, where = OC) => cdp.evaluate(CDP, where, js), until = async (js, why, s, where) => { for (const t = Date.now(); Date.now() - t < s * 1000; await wait(250)) { const v = await ev(js, where).catch(() => null); if (v) return v; } throw new Error('nedočkal jsem se: ' + why); };
const log = () => { try { return fs.readFileSync(path.join(ud, 'zdarma.log'), 'utf8'); } catch { return ''; } }, inLog = async (re, why, s) => { for (const t = Date.now(); Date.now() - t < s * 1000; await wait(400)) if (re.test(log())) return; throw new Error('v logu není: ' + why); };
const box = `document.querySelector('[data-component="prompt-input"],form [contenteditable=true]')`, type = (t) => ev(`(()=>{const b=${box};b.focus();document.execCommand('insertText',false,${JSON.stringify(t)})})()`), enter = () => ev(`${box}.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))`);
const cfg = () => JSON.parse(fs.readFileSync(path.join(env.XDG_CONFIG_HOME, 'opencode', 'opencode.json'), 'utf8')), viaOmni = () => (cfg().plugin || []).some((p) => Array.isArray(p) && p[1]?.providerId === 'omniroute');
(async () => {
  const t0 = Date.now(), at = () => ((Date.now() - t0) / 1000).toFixed(0), exe = process.env.APP_EXE && process.env.APP_EXE !== 'none' ? process.env.APP_EXE : '', args = ['--password-store=basic', `--remote-debugging-port=${CDP}`];
  const child = spawn(exe || require('electron'), exe ? args : require('./electron-args').srcArgs(['.', ...args]), { cwd: root, env, stdio: 'ignore' });
  try {
    await until(`!document.getElementById('early').hidden && document.getElementById('earlyGo').textContent==='Začít hned'`, 'tlačítko Začít hned v úvodním okně', 60, 'splash.html');
    if (process.env.EARLY_SHOT) await cdp.shot(CDP, 'splash.html', process.env.EARLY_SHOT);
    const offered = at(); await ev(`document.getElementById('earlyGo').click()`, 'splash.html');
    await until(`${box}?.getClientRects().length>0`, 'pole pro zprávu', 60); const open = at(); assert.ok(!viaOmni(), 'zatím záložní směrování');
    assert.ok(!(await cdp.targets(CDP)).some((t) => t.url.includes('splash.html')), 'úvodní okno je zavřené');
    await type('Napiš jen slovo ahoj.'); await enter(); await until('/\\/session\\/ses/.test(location.pathname)', 'odeslaná zpráva', 60); const sent = at(), chat = await ev('location.pathname');
    if (INSTALL) { await until(`/Dokončuji instalaci na pozadí/.test(document.body.innerText)`, 'pod polem je vidět, že instalace běží', 60); if (process.env.NOTE_SHOT) await cdp.shot(CDP, OC, process.env.NOTE_SHOT); }
    await until(`!document.querySelector('[data-action="prompt-submit"]')?.matches('[aria-label*="astavit"],[data-state=stop]')`, 'konec odpovědi', 90); await type('rozepsaná věta');
    await inLog(/katalog pro OpenCode připraven|OmniRoute 3\.[\d.]+ běží/, 'OmniRoute běží', INSTALL ? 1100 : 150); await wait(6000);
    assert.ok(!/OpenCode přešel na OmniRoute/.test(log()), 'rozepsaná zpráva přechod odloží'); assert.match(await ev(`${box}.innerText`), /rozepsaná věta/);
    await ev(`(()=>{const b=${box};b.focus();document.execCommand('selectAll');document.execCommand('delete')})()`);
    await inLog(/OpenCode přešel na OmniRoute/, 'přechod po vyprázdnění pole', 150); const moved = at(); assert.ok(viaOmni(), 'OpenCode jede přes OmniRoute');
    await until(`${box}?.getClientRects().length>0`, 'okno po přechodu', 60); assert.strictEqual(await ev('location.pathname'), chat, 'stejný chat i po přechodu'); await until(`document.body.innerText.includes('Napiš jen slovo ahoj.')`, 'zpráva v chatu zůstala', 40);
    await until(`!!document.querySelector('[data-action="prompt-model"]')`, 'modely po přechodu', 60);
    console.log(`app-early-start OK (nabídka v ${offered} s, okno s polem ${open} s, zpráva odeslaná ${sent} s, OmniRoute převzal v ${moved} s, chat i rozepsaný text zůstaly)`);
  } catch (e) { console.error(log().split('\n').slice(-12).map((l) => l.slice(11, 220)).join('\n')); throw e; } finally { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { child.kill('SIGKILL'); } await wait(1500); try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 3 }); } catch { /* uklidí se příště */ } }
  process.exit(0);
})().catch((e) => { console.error('app-early-start FAILED:', e.message); process.exit(1); });
