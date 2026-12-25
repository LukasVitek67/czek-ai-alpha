// CELÁ appka: okno se otevřelo dřív, než měl OpenCode modely z OmniRoute → ve výběru jsou jen výchozí modely OpenCode a žádné tiery
// (uživatel 25. 12. 2026). Jakmile je server má, musí je dostat i okno: samo, bez nového načtení a bez ztráty rozepsané zprávy.
//   OPENCODE_BIN=<opencode> ZDARMA_OMNIROUTE_ROOT=<omniroute> node test/app-tiers-back.js      (APP_EXE=<sestavená appka> = srovnání)
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), { spawn, execFileSync } = require('child_process');
const cdp = require('./app-cdp'), root = path.join(__dirname, '..'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const free = () => Number(execFileSync(process.execPath, ['-e', 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'], { encoding: 'utf8' }));
const CDP = free(), PORT = free(), base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-tiery-'))), x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; }, ud = x('userdata'), docs = x('Dokumenty'), OC = `127.0.0.1:${PORT}`;
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ router: 'omniroute', lang: 'cs', providers: {}, wizardDone: true }));
const log = () => { try { return fs.readFileSync(path.join(ud, 'zdarma.log'), 'utf8'); } catch { return ''; } };
const ev = (js) => cdp.evaluate(CDP, OC, js), until = async (fn, why, s) => { for (const t = Date.now(); Date.now() - t < s * 1000; await wait(500)) { const v = await Promise.resolve(fn()).catch(() => null); if (v) return v; } throw new Error('nedočkal jsem se: ' + why); };
const BOX = `document.querySelector('[data-component="prompt-input"],form [contenteditable=true]')`;
// otevře výběr modelu jako uživatel, přečte ho a zavře
const PICKER = `(async()=>{const b=document.querySelector('[data-action="prompt-model"]');if(!b)return null;const t=b.matches('button')?b:b.querySelector('button')||b;for(const e of ['pointerdown','mousedown','pointerup','mouseup','click'])t.dispatchEvent(new MouseEvent(e,{bubbles:true,cancelable:true,view:window}));await new Promise(r=>setTimeout(r,1200));const p=document.querySelector('[data-slot="model-selector-scroll"],[data-section="free-models"]')||document.querySelector('[role="dialog"]');const s=p?p.innerText:'';for(const n of [document.activeElement,document])n?.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await new Promise(r=>setTimeout(r,400));return{tlacitko:b.innerText.trim().slice(0,60),tiery:/Tier ·|\\bMax\\b.*(?:model|·)/.test(s)||/Tier ·|Max ·/.test(b.innerText),polozek:s.split('\\n').filter(Boolean).length}})()`;
const serverHas = async () => { const j = await (await fetch(`http://${OC}/config/providers?directory=${encodeURIComponent(path.join(docs, 'czek-ai'))}`)).json(); return Object.keys((j.providers || []).find((p) => p.id === 'opencode-omniroute')?.models || {}).length; };
(async () => {
  // plugin OmniRoute ↔ proxy testu: nejdřív 503 (OmniRoute ještě neodpovídá), pak dotazy přepouští
  let up = false; const target = () => [...log().matchAll(/\[závod\] proxy (http:\/\/127\.0\.0\.1:\d+)/g)].pop()?.[1];
  const srv = http.createServer((req, res) => { const t = target(); if (!up || !t) { res.writeHead(503, { 'content-type': 'application/json' }); return res.end('{"error":{"message":"starting"}}'); } const q = http.request(new URL(req.url, t), { method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); q.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(q); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const env = { ...process.env, ZDARMA_USER_DATA: ud, ZDARMA_DOCS: docs, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'), ZDARMA_OC_PORT: String(PORT), ZDARMA_BRIDGE_PORT: String(free()), ZDARMA_HIDDEN: '1', CZEK_NO_AUTO_UPDATE: '1', CZEK_KEYS_FILE: path.join(base, 'k.json'), ZDARMA_TEST_PLUGIN_URL: `http://127.0.0.1:${srv.address().port}` };
  delete env.OPENCODE_CONFIG_DIR; delete env.OPENCODE_DATA_DIR; delete env.ELECTRON_RUN_AS_NODE;
  const t0 = Date.now(), at = () => Math.round((Date.now() - t0) / 1000), exe = process.env.APP_EXE && process.env.APP_EXE !== 'none' ? process.env.APP_EXE : '', args = ['--password-store=basic', `--remote-debugging-port=${CDP}`];
  const child = spawn(exe || require('electron'), exe ? args : require('./electron-args').srcArgs(['.', ...args]), { cwd: root, env, stdio: 'ignore' });
  try {
    await until(() => ev(`${BOX}?.getClientRects().length>0`), 'pole pro zprávu', 240);
    // starší verze otevírala bez projektu jen úvodní stránku → nový chat ve stejné složce
    if (!/\/session/.test(await ev('location.pathname'))) { fs.mkdirSync(path.join(docs, 'czek-ai'), { recursive: true }); await ev(`location.href='/${Buffer.from(path.join(docs, 'czek-ai')).toString('base64url')}/session'`); await wait(3000); }
    const before = await until(() => ev(PICKER).then((p) => (p && p.polozek ? p : null)), 'výběr modelu', 90); const open = at();
    assert.ok(!before.tiery, 'reprodukce: ve výběru jsou jen výchozí modely OpenCode ' + JSON.stringify(before)); assert.strictEqual(await serverHas(), 0, 'server modely z OmniRoute zatím nemá');
    await ev(`(()=>{window.__stejna=1;const b=${BOX};b.focus();document.execCommand('insertText',false,'rozepsaná zpráva')})()`);
    up = true; const back = Date.now(), n = await until(serverHas, 'modely na serveru', 150), srvS = Math.round((Date.now() - back) / 1000);
    const after = await until(() => ev(PICKER).then((p) => (p?.tiery ? p : null)), 'tiery ve výběru modelu v okně (server je má)', 60), winS = Math.round((Date.now() - back) / 1000);
    assert.match(await ev(`${BOX}.innerText`), /rozepsaná zpráva/, 'rozepsaná zpráva zůstala'); const same = await ev('window.__stejna===1'); assert.ok(same, 'okno se nenačetlo znovu');
    console.log(`app-tiers-back OK (okno ${open} s: „${before.tlacitko}“ bez tierů → server ${n} modelů za ${srvS} s → okno „${after.tlacitko}“ za ${winS} s, stejná stránka, text zůstal)`);
  } catch (e) { console.error(log().split('\n').filter((l) => /hlídač \(|catalog|restart|499|start\]/.test(l)).slice(-8).map((l) => l.slice(11, 200)).join('\n')); try { console.error('okno:', JSON.stringify(await ev(PICKER))); } catch { /* okno je pryč */ } throw e; } finally { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { child.kill('SIGKILL'); } srv.close(); srv.closeAllConnections(); await wait(1500); try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 3 }); } catch { /* uklidí se příště */ } }
  process.exit(0);
})().catch((e) => { console.error('app-tiers-back FAILED:', e.message); process.exit(1); });
