// CELÁ appka ze zdrojáků (skrytě, dočasný profil i projekt): prohlížeč pro agenta v panelu okna OpenCode.
//  1) race proxy /czek/browser/open (jako nástroj browser z czek-guard) → stránka se načte a panel se sám otevře,
//     view je v okně OpenCode (ne ve skrytém), adresa v panelu;
//  2) předání uživateli (handoff): pruh s důvodem v panelu → klik Hotovo, pokračuj → nástroj dostane odpověď;
//  3) zavření panelu → view do skrytého okna, screenshot funguje dál; 0 chyb v logu.
//   OPENCODE_BIN=<opencode> ZDARMA_OMNIROUTE_ROOT=<omniroute> node test/app-browser.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const cdp = require('./app-cdp');

// volné porty: na pevném 9369 zůstala po starším běhu mrtvá zásuvka a test 5 minut mluvil do prázdna (31. 12. 2026)
const free = () => Number(require('child_process').execFileSync(process.execPath, ['-e', 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'], { encoding: 'utf8' }));
const OC_PORT = Number(process.env.BROWSER_OC_PORT) || free();
const CDP = Number(process.env.BROWSER_CDP_PORT) || free();
const root = path.join(__dirname, '..');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-appbrowser-'));
const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
const ud = x('userdata');
const proj = fs.realpathSync.native(x('proj'));
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ router: 'omniroute', lang: 'cs', providers: {}, wizardDone: true, lastCwd: proj }));
const env = { ...process.env, ZDARMA_USER_DATA: ud, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'),
  ZDARMA_OC_PORT: String(OC_PORT), ZDARMA_HIDDEN: '1', ZDARMA_DEBUG: '1', CZEK_BROWSER_PANEL: '1' };
delete env.OPENCODE_CONFIG_DIR;
const OC = `127.0.0.1:${OC_PORT}`;
const readLog = () => { for (const f of ['zdarma.log', 'czek-ai.log']) { const p = path.join(ud, f); if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8'); } return ''; };
const evAt = (part, expr) => Promise.race([cdp.evaluate(CDP, part, expr), wait(10000).then(() => ({ err: 'cdp timeout' }))]).catch((e) => ({ err: e.message }));
const PAGE = '<!doctype html><title>Panel test</title><h1>Ahoj z testu</h1><button onclick="fetch(\'/api/x\')">Klik</button>';

(async () => {
  const site = http.createServer((q, r) => { if (q.url.startsWith('/api/')) { r.writeHead(200, { 'content-type': 'application/json' }); return r.end('{"a":1}'); } r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(PAGE); });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const siteUrl = `http://127.0.0.1:${site.address().port}/`;
  const child = spawn(require('electron'), require('./electron-args').srcArgs(['.', '--password-store=basic', `--remote-debugging-port=${CDP}`]), { cwd: root, env, stdio: 'ignore', detached: process.platform !== 'win32' });
  let exited = null;
  child.on('exit', (c, s) => { exited = { c, s }; });
  try {
    let race = null;
    for (let i = 0; i < 600 && !race; i++) { await wait(1000); race = (/\[závod\] proxy (http:\/\/127\.0\.0\.1:\d+)/.exec(readLog()) || [])[1]; if (exited) throw new Error('appka skončila ' + JSON.stringify(exited)); }
    console.log('race proxy:', race);
    let box = false;
    const toProj = () => evAt(OC, `location.href = '/' + btoa(unescape(encodeURIComponent(${JSON.stringify(proj)}))).split('+').join('-').split('/').join('_').replace(/=+$/, '') + '/session'`);
    for (let i = 0; i < 240 && !box; i++) { await wait(1000); box = await evAt(OC, `!!document.querySelector('[aria-label="Prompt"], form [contenteditable="true"]')`) === true; if (!box && i >= 20 && i % 30 === 20) await toProj(); }
    console.log('okno OpenCode s polem promptu:', box);
    const btn = await evAt(OC, `(() => { const b = document.querySelector('[data-wb-tab="browser"]'); return b ? { text: b.dataset.tip.trim(), shown: b.getBoundingClientRect().width > 0 } : null; })()`);
    console.log('tlačítko Prohlížeč:', JSON.stringify(btn));
    assert.ok(btn?.shown && btn.text === 'Prohlížeč', 'tlačítko Prohlížeč v okně OpenCode');
    const api = async (action, body = {}) => { const t = Date.now(); const r = await (await fetch(`${race}/czek/browser/${action}`, { method: 'POST', body: JSON.stringify({ dir: proj, ...body }) })).json(); console.log(`  ${action} ${Date.now() - t} ms: ${(r.text || r.error || '').split('\n')[0].slice(0, 140)}`); return r; };

    const o = await api('open', { url: siteUrl });
    assert.match(o.text || '', /HTTP 200, "Panel test"/);
    await wait(1500);
    const panel = await evAt(OC, `(() => { const d = document.querySelector('[data-czek-br]'); const v = d && d.querySelector('.br-view'); const r = v && v.getBoundingClientRect(); return { open: document.documentElement.classList.contains('czek-br-open'), url: d && d.querySelector('.br-url').value, w: r && Math.round(r.width), h: r && Math.round(r.height), bodyW: document.querySelector('header + div').getBoundingClientRect().width, vw: innerWidth }; })()`);
    console.log('panel:', JSON.stringify(panel));
    assert.ok(panel.open && panel.url === siteUrl && panel.w > 300 && panel.h > 300, 'panel otevřený s adresou stránky');
    assert.ok(panel.bodyW + panel.w <= panel.vw + 2, 'chat se zúžil, panel ho nepřekrývá');
    let st = await api('status');
    assert.match(st.text, /panel: shown in the czek-ai window/, 'view je v okně OpenCode');
    const snap = await api('snapshot');
    const ref = /@(e\d+) button "Klik"/.exec(snap.text)?.[1];
    const act = await api('act', { ref: '@' + ref, do: 'click' });
    assert.match(act.text, /GET 200 fetch \/api\/x/, 'klik v panelu → požadavek');

    // předání uživateli
    const hp = api('handoff', { reason: 'Odklikni cookie lištu' });
    let bar = null;
    for (let i = 0; i < 20 && !bar?.shown; i++) { await wait(500); bar = await evAt(OC, `(() => { const d = document.querySelector('[data-czek-br]'); const h = d.querySelector('.br-hand'); return { shown: d.classList.contains('br-handoff') && h.getBoundingClientRect().height > 0, text: h.textContent }; })()`); }
    console.log('pruh předání:', JSON.stringify(bar));
    assert.ok(bar.shown && /Odklikni cookie lištu/.test(bar.text) && /Hotovo, pokračuj/.test(bar.text), 'pruh s důvodem a tlačítkem');
    await evAt(OC, `document.querySelector('[data-czek-br] .br-done').click()`);
    const h = await Promise.race([hp, wait(15000).then(() => ({ text: 'TIMEOUT' }))]);
    assert.match(h.text, /The user says the step is done/, 'nástroj dostal „hotovo“');
    const barAfter = await evAt(OC, `document.querySelector('[data-czek-br]').classList.contains('br-handoff')`);
    assert.strictEqual(barAfter, false, 'pruh zmizel');

    // zavření panelu → skryté okno, screenshot dál funguje
    await cdp.click(CDP, OC, '[data-cw-hide]');
    await wait(800);
    st = await api('status');
    assert.match(st.text, /panel: hidden/, 'po zavření panelu view ve skrytém okně');
    const shot = await api('shot', {});
    const png = /files: (\S+\.png)/.exec(shot.text)?.[1];
    assert.ok(png && fs.statSync(path.join(proj, png)).size > 1000, 'screenshot se zavřeným panelem');
    // otevření tlačítkem znovu → view zpátky v okně
    await evAt(OC, `document.querySelector('[data-wb-tab="browser"]').click()`);
    await wait(800);
    st = await api('status');
    assert.match(st.text, /panel: shown/, 'tlačítko panel znovu otevře');
    // Web AI v nastavení: agent dostane nástroj web_ai sám po zavření nastavení (dřív až po ručním restartu okna), po vypnutí o něj přijde
    const until = async (fn, why, n = 120) => { for (let i = 0; i < n; i++) { const v = await Promise.resolve(fn()).catch(() => null); if (v && !v.err) return v; await wait(700); } throw new Error('nedočkal jsem se: ' + why); };
    const sw = `document.querySelector('[data-czek-settings] [data-main] [role=switch]')`;
    for (const want of [true, false]) {
      await until(() => evAt(OC, '!!window.__czekOpenSettings'), 'okno'); await evAt(OC, 'window.__czekOpenSettings("webai"); 1'); await until(() => evAt(OC, `!!${sw}`), 'přepínač Web AI');
      if ((await evAt(OC, `${sw}.getAttribute('aria-checked')`)) !== String(want)) await evAt(OC, `${sw}.click()`); await until(() => evAt(OC, `${sw}.getAttribute('aria-checked') === '${want}'`), 'přepnuto');
      await wait(1500); await evAt(OC, `document.querySelector('[data-czek-settings] [data-back]').click()`);
      await until(() => fetch(`http://${OC}/experimental/tool/ids?directory=${encodeURIComponent(proj)}`).then((r) => r.json()).then((l) => l.length > 5 && l.includes('web_ai') === want), want ? 'web_ai u agenta po zavření nastavení' : 'web_ai pryč po vypnutí');
      console.log(want ? 'Web AI zapnuté: agent má web_ai po zavření nastavení' : 'Web AI vypnuté: agent ho nemá');
    }
    const errs = readLog().split('\n').filter((l) => /renderer gone|renderer skončil|nezachycen|uncaught|unhandled|preload-error|TypeError|ReferenceError|initBrowserDock/i.test(l));
    console.log('chyby v logu:', errs.length); for (const e of errs.slice(0, 8)) console.log('  ', e.slice(0, 300));
    assert.deepStrictEqual(errs, [], 'žádné chyby v logu');
    const preErr = await evAt(OC, 'window.__czekErr || ""');
    assert.ok(!preErr, 'preload bez chyb: ' + preErr);
    console.log('app-browser OK');
  } finally {
    try { if (process.platform === 'win32') require('child_process').execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); else process.kill(-child.pid, 'SIGTERM'); } catch {}
    site.close();
    await wait(2500);
    if (!process.env.KEEP_TMP) setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} }, 500);
  }
  process.exit(0);
})().catch((e) => { console.error('app-browser FAILED:', e.message); try { console.error(readLog().split('\n').filter((l) => /prohlížeč|závod|browser|chyba|error/i.test(l)).slice(-25).join('\n').slice(0, 4000)); } catch {} process.exit(1); });
