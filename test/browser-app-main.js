'use strict';
// Electron část testu test/browser-app.js.
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-browser-app-'));
app.setPath('userData', path.join(tmp, 'ud'));
const proj = path.join(tmp, 'moje appka'); fs.mkdirSync(path.join(proj, 'node_modules', 'electron', 'dist'), { recursive: true });
// „nainstalovaný“ Electron projektu = ten, který běží tady (jen cesta, nic se nekopíruje)
fs.writeFileSync(path.join(proj, 'node_modules', 'electron', 'path.txt'), path.relative(path.join(proj, 'node_modules', 'electron', 'dist'), process.execPath));
fs.writeFileSync(path.join(proj, 'package.json'), JSON.stringify({ name: 'zkouska', main: 'main.js', devDependencies: { electron: '*' } }));
// okno mimo obrazovku, bez fokusu a bez tlačítka na liště
fs.writeFileSync(path.join(proj, 'main.js'), `const { app, BrowserWindow, ipcMain } = require('electron');
app.whenReady().then(() => { const w = new BrowserWindow({ x: -4000, y: -4000, width: 900, height: 600, show: false, frame: false, skipTaskbar: true, focusable: false, title: 'Zkouska', webPreferences: { nodeIntegration: true, contextIsolation: false } }); w.loadFile('index.html'); w.once('ready-to-show', () => w.showInactive()); ipcMain.on('znovu', () => { app.relaunch(); app.exit(0); }); });
console.log('ENV', Object.keys(process.env).filter((k) => /^(ZDARMA_|CZEK_|ELECTRON_)/.test(k)).join(',') || 'cisto');`);
const PAGE = (extra = '') => `<!doctype html><html><head><meta charset="utf-8"><title>Zkouska</title><style>body{margin:0;font:14px sans-serif}header{height:40px;-webkit-app-region:drag;background:#ddd}#ok{-webkit-app-region:no-drag}.t{display:inline-block;width:120px;height:30px;border:1px solid #333;cursor:grab;user-select:none}</style></head><body>
<header><button id="zle">V tahle</button> <button id="ok">Mimo tahlo</button></header>
<div id="tabs">${['Jedna', 'Dva', 'Tri'].map((t) => `<div class="t" role="tab" tabindex="0">${t}</div>`).join('')}</div>
<div id="h5">${['A', 'B', 'C'].map((t) => `<div class="t" role="listitem" tabindex="0" draggable="true">H5-${t}</div>`).join('')}</div>
<input id="jmeno" placeholder="Jmeno"><p id="log">nic</p>${extra}
<script>
const log = (s) => { document.getElementById('log').textContent = s; };
document.getElementById('zle').onclick = () => log('klik v tahle'); document.getElementById('ok').onclick = () => { log('klik mimo tahlo'); console.error('zkusebni chyba'); };
const tabs = document.getElementById('tabs'); let drag = null;
tabs.addEventListener('pointerdown', (e) => { drag = e.target.closest('.t'); }); addEventListener('pointermove', (e) => { if (!drag) return; const o = document.elementFromPoint(e.clientX, e.clientY)?.closest('#tabs .t'); if (o && o !== drag) { const r = o.getBoundingClientRect(); o[e.clientX > r.left + r.width / 2 ? 'after' : 'before'](drag); } }); addEventListener('pointerup', () => { drag = null; });
const h5 = document.getElementById('h5'); let src = null;
h5.addEventListener('dragstart', (e) => { src = e.target; e.dataTransfer.setData('text/plain', 'x'); }); h5.addEventListener('dragover', (e) => e.preventDefault()); h5.addEventListener('drop', (e) => { e.preventDefault(); const o = e.target.closest('.t'); if (o && o !== src) o.after(src); log('drop trusted=' + e.isTrusted); });
</script></body></html>`;
fs.writeFileSync(path.join(proj, 'index.html'), PAGE());

const results = [];
const ok = (name, cond, info = '') => { results.push(!!cond); console.log((cond ? 'OK   ' : 'FAIL ') + name + (cond ? '' : '\n' + String(info).slice(0, 2500))); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const tempDirs = () => fs.readdirSync(os.tmpdir()).filter((f) => /^czek-app-/.test(f));

app.whenReady().then(async () => {
  const { initBrowser } = require('../src/browserMain');
  const ctl = initBrowser({ settings: () => ({}), log: () => {}, ocWin: () => null });
  const call = (a, b = {}) => ctl.call(a, { dir: proj, ...b }).catch((e) => ({ text: 'ERROR ' + e.message }));
  const before = new Set(tempDirs());
  const refOf = (text, re) => new RegExp(`@(e\\d+) [^\\n]*${re}`).exec(text)?.[1];
  try {
    let r = await call('open', { app: 'neexistuje' });
    ok('neznámá cesta → co předat', /does not exist/.test(r.text), r.text);
    r = await call('open', { app: '.' });
    ok('open app=. → okno, prvky, návod na změny', /Opened the desktop app moje appka \(Electron/.test(r.text) && /button "V tahle"/.test(r.text) && /after a change call the same browser open again/.test(r.text), r.text);
    const zle = refOf(r.text, 'V tahle'), dobre = refOf(r.text, 'Mimo tahlo');
    const jedna = refOf(r.text, '"Jedna"'), tri = refOf(r.text, '"Tri"'), a = refOf(r.text, 'H5-A'), c = refOf(r.text, 'H5-C'), jmeno = refOf(r.text, 'Jmeno');
    r = await call('act', { ref: zle, do: 'click' });
    ok('tlačítko v táhle okna: neklikne, řekne proč', /NOT done/.test(r.text) && /app-region: no-drag/.test(r.text), r.text);
    r = await call('eval', { js: 'document.getElementById("log").textContent' });
    ok('… a opravdu neklikl', /nic/.test(r.text), r.text);
    r = await call('act', { ref: dobre, do: 'click' });
    ok('skutečný klik + chyba v konzoli', /klik mimo tahlo/.test(r.text + (await call('eval', { js: 'document.getElementById("log").textContent' })).text) && /zkusebni chyba/.test(r.text), r.text);
    r = await call('act', { ref: jedna, do: 'drag', to: tri });
    let o = await call('eval', { js: '[...document.querySelectorAll("#tabs .t")].map(e=>e.textContent).join()' });
    ok('tažení pointer událostmi přeskládá záložky', /Dva,Tri,Jedna/.test(o.text) && /plain mouse\/pointer events/.test(r.text), o.text + '\n' + r.text);
    r = await call('act', { ref: a, do: 'drag', to: '@' + c });
    o = await call('eval', { js: '[...document.querySelectorAll("#h5 .t")].map(e=>e.textContent).join()+" "+document.getElementById("log").textContent' });
    ok('tažení HTML5 (skutečné události)', /H5-B,H5-C,H5-A drop trusted=true/.test(o.text) && /HTML5 drag and drop/.test(r.text) && !/WARNING/.test(r.text), o.text + '\n' + r.text);
    r = await call('act', { ref: jmeno, do: 'fill', text: 'Žluťoučký kůň' });
    o = await call('eval', { js: 'document.getElementById("jmeno").value' });
    ok('psaní s diakritikou', /Žluťoučký kůň/.test(o.text), o.text + r.text);
    r = await call('act', { ref: jedna, do: 'drag' });
    ok('tažení bez cíle → co chybí', /drag needs to=/.test(r.text), r.text);
    r = await call('shot', {});
    ok('snímek okna', r.png && fs.statSync(r.png).size > 1500, r.text);
    r = await call('console', { level: 'error' });
    ok('konzole appky', /zkusebni chyba/.test(r.text), r.text);

    fs.writeFileSync(path.join(proj, 'index.html'), PAGE('<button>Nove tlacitko</button>'));
    const t0 = Date.now(); r = await call('open', { app: proj });
    ok(`po změně znovu open → nová verze (${Date.now() - t0} ms)`, /Nove tlacitko/.test(r.text), r.text);
    ok('stará dočasná složka je pryč', (await wait(1500), tempDirs().filter((f) => !before.has(f)).length === 1), tempDirs().join());

    fs.writeFileSync(path.join(proj, 'main.js'), 'throw new Error("schvalne spadlo")');
    r = await call('open', { app: proj });
    ok('pád při startu → výstup appky', /browser open failed/.test(r.text) && /schvalne spadlo/.test(r.text), r.text);
    r = await call('snapshot');
    ok('po pádu není viset na čem', !/moje appka/.test(r.text), r.text);

    if (process.env.TAURI_EXE) {
      const dir = path.dirname(process.env.TAURI_EXE);
      r = await call('open', { app: process.env.TAURI_EXE, dir });
      ok('Tauri .exe → okno WebView2', /WebView2/.test(r.text) && /interactive elements/.test(r.text), r.text);
      console.log(r.text.split('\n').slice(0, 24).join('\n'));
      r = await call('close'); ok('close', /closed/.test(r.text), r.text);
    }
  } catch (e) { ok('bez výjimky', false, e.stack); }
  ctl.closeApp(); await wait(2500);
  ok('nic nezůstalo (dočasné složky)', !tempDirs().some((f) => !before.has(f)), tempDirs().join());
  const bad = results.filter((x) => !x).length;
  console.log(`\n${results.length - bad}/${results.length} OK`);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  app.exit(bad ? 1 : 0);
});
