// CELÁ appka bez horní lišty Windows: obsah sahá až nahoru, hlavička je tažná, pod systémovými tlačítky nic
// neleží (chat, panel Prohlížeč, nastavení). Falešný profil, žádný skutečný model.
//   OPENCODE_BIN=<opencode> [APP_EXE=<czek-ai.exe>] node test/app-frame.js
'use strict';
const assert = require('assert'); const fs = require('fs'); const os = require('os'); const path = require('path');
const { makeReplica, launch, killTree } = require('./app-replica'); const { evaluate } = require('./app-cdp');
const frame = require('../src/winFrame');

assert.deepEqual(frame.overlayOf('rgb(31, 30, 29)'), { color: '#1f1e1d', symbolColor: '#d6d4cc', height: 40 });
assert.equal(frame.overlayOf('rgb(250, 249, 245)').symbolColor, '#33322f', 'světlé pozadí → tmavé ikony');
for (const bad of ['', null, 'red', 'url(x)', 'javascript:1']) assert.equal(frame.overlayOf(bad), null);
if (process.platform !== 'win32') { assert.deepEqual(frame.frameOptions('rgb(0,0,0)'), {}); console.log('winFrame OK (jen Windows má okno bez lišty)'); process.exit(0); }

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-frame-'));
  const rep = makeReplica({ fakeOmni: true, seedCatalog: true, lastCwd: cwd }), app = launch(rep, process.env.APP_EXE || 'none');
  const ev = (x) => evaluate(rep.cdpPort, String(rep.ocPort), x);
  const until = async (x, what, ms = 40000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(400)) { try { if (await ev(x)) return; } catch {} } throw new Error('nedočkal se: ' + what); };
  const under = `(() => { const x0 = innerWidth - 130; return [...document.querySelectorAll('button,a,input,select')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 4 && r.right > x0 && r.top < 38 && r.bottom > 0 && e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }).map((e) => e.ariaLabel || e.textContent); })()`;
  try {
    await until(`document.readyState === 'complete' && !!document.querySelector('header')`, 'okno OpenCode', 100000);
    await ev(`location.href = '/${Buffer.from(cwd).toString('base64url')}/session'`);
    await until(`!!document.querySelector('[data-czek-hdr] [data-czek-br-btn]') && navigator.windowControlsOverlay?.visible`, 'hlavička s tlačítky');
    const a = await ev(`(() => { const h = document.querySelector('header'), r = h.getBoundingClientRect(); return { top: r.y, drag: getComputedStyle(h).webkitAppRegion, btn: getComputedStyle(h.querySelector('button')).webkitAppRegion, area: navigator.windowControlsOverlay.getTitlebarAreaRect().height, chrome: outerHeight - innerHeight }; })()`);
    assert.ok(a.top <= 1 && a.chrome < 20, 'obsah až nahoru, žádná lišta: ' + JSON.stringify(a));
    assert.equal(a.drag, 'drag'); assert.equal(a.btn, 'no-drag'); assert.ok(Math.abs(a.area - 40) <= 1, 'výška tlačítek ' + a.area);
    assert.deepEqual(await ev(under), [], 'chat: nic pod tlačítky okna');
    await ev(`document.querySelector('[data-czek-br-btn]').click()`); await until(`document.documentElement.classList.contains('czek-br-open')`, 'panel Prohlížeč'); await wait(500);
    assert.deepEqual(await ev(under), [], 'Prohlížeč: nic pod tlačítky okna');
    await ev(`[...document.querySelectorAll('[data-czek-br] .br-bar button')].pop().click()`); await until(`!document.documentElement.classList.contains('czek-br-open')`, 'zavřený Prohlížeč');
    await until(`typeof window.__czekOpenSettings === 'function'`, 'nastavení připravené'); await ev(`window.__czekOpenSettings(); 1`); await until(`!!document.querySelector('[data-czek-settings] [data-main]')`, 'nastavení'); await wait(500);
    assert.deepEqual(await ev(under), [], 'nastavení: nic pod tlačítky okna');
    assert.ok(await ev(`document.querySelector('[data-czek-settings] [data-main]').getBoundingClientRect().top`) >= 40, 'rolovací plocha začíná pod tlačítky');
    console.log('app-frame OK (chat, Prohlížeč, nastavení)');
  } catch (e) { console.error(e); process.exitCode = 1; } finally { killTree(app); rep.catalog?.close(); await wait(1500); for (const d of [rep.base, cwd]) try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); } catch {} process.exit(); }
})();
