'use strict';
// Spouští se Electronem: electron tools/skill-bench/grade.js <složka s odpověďmi> [filtr]   (skrytá okna, síť zakázaná)
//   media  → jen vyrobí obrázky, video a zvuk do <složka>/media.json (i s pravdou)
// Každá odpověď <složka>/answers/<model>__<úloha>.json dostane čerstvé okno a strop 60 s; výsledek jde do grades/.
const { app, BrowserWindow, session } = require('electron');
const fs = require('fs');
const path = require('path');
const { tasks } = require('./tasks');
const web = require('./grade-web');
const DIR = path.resolve(process.argv[2] || '.tmp/skill-bench'), ONLY = process.argv[3] || '';
app.setPath('userData', path.join(DIR, 'electron'));
app.disableHardwareAcceleration();
require('electron').nativeTheme.themeSource = 'light'; // výchozí světlý, tmavý se zkouší zvlášť
const SRC = fs.readFileSync(path.join(__dirname, 'grade-shape.js'), 'utf8') + '\n' + fs.readFileSync(path.join(__dirname, 'grade-page.js'), 'utf8') + '\n' + fs.readFileSync(path.join(__dirname, 'grade-more.js'), 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const limit = (p, ms) => Promise.race([p, wait(ms).then(() => { throw new Error('čas vypršel'); })]);
let n = 0;
async function win(w = 1280, h = 800) {
  const ses = session.fromPartition('bench' + n++);
  ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(data|blob|file|devtools|about):/.test(d.url) }));
  const b = new BrowserWindow({ show: false, width: w, height: h, useContentSize: true, webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, disableDialogs: true } });
  b.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  b.webContents.on('will-prevent-unload', (e) => e.preventDefault());
  return b;
}

// ------------------------------------------------------------------ weby: skutečná stránka, skutečné klávesy
const PAGE_LIB = `(() => { const $ = (s) => document.querySelector(s), w = (ms) => new Promise((r) => setTimeout(r, ms)), vis = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
 const rows = () => [...document.querySelectorAll('#t tbody tr')].filter((r) => vis(r) && r.querySelector('input[type=checkbox]')), name = (r) => (r.innerText.match(/Kávovar|Nájem|Čaj|Židle|Elektřina|Cukr|Činka|Žárovka/) || [''])[0], names = () => rows().map(name).join();
 const set = async (e, v) => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); await w(350); };
 const head = (i) => document.querySelectorAll('#t thead th')[[...document.querySelectorAll('#t thead th')].length - 4 + i], txt = (s) => ($(s)?.innerText || '').replace(/[\\s\\u00a0\\u202f]+/g, ' ').trim();
 const sort = async (i) => { head(i).querySelector('button').click(); await w(60); };
 window.__b = { $, w, vis, rows, name, names, set, head, txt, sort, check: async (n) => { const r = rows().find((x) => name(x) === n); r.querySelector('input[type=checkbox]').click(); await w(40); } }; return true; })()`;
const ORIG = 'Kávovar,Nájem,Čaj,Židle,Elektřina,Cukr,Činka,Žárovka';
const GRID = [
  ['tabulka', `rows().length === 8 && names() === '${ORIG}' && document.querySelectorAll('#t thead th').length >= 4`],
  ['formáty', `/12 990 Kč/.test(txt('#t tbody')) && /14\\. 3\\. 2026/.test(txt('#t tbody')) && /5\\. 1\\. 2026/.test(txt('#t tbody'))`],
  ['součet', `/41 419 Kč/.test(txt('#sum'))`], ['počet', `/^8 položek$/.test(txt('#count')) ? 1 : /8 položek/.test(txt('#count')) ? .7 : 0`],
  ['českéŘazení', `(await sort(0), names() === 'Cukr,Čaj,Činka,Elektřina,Kávovar,Nájem,Žárovka,Židle')`], ['ariaSort', `head(0).getAttribute('aria-sort') === 'ascending' && ![1,2,3].some((i) => /cending/.test(head(i).getAttribute('aria-sort') || ''))`],
  ['sestupně', `(await sort(0), names().startsWith('Židle,Žárovka,Nájem') && head(0).getAttribute('aria-sort') === 'descending')`], ['původní', `(await sort(0), names() === '${ORIG}')`],
  ['stabilníČísla', `(await sort(2), names() === 'Cukr,Čaj,Žárovka,Činka,Židle,Elektřina,Kávovar,Nájem')`], ['datum', `(await sort(3), names().startsWith('Žárovka,Židle,Nájem,Cukr'))`], ['zpět', `(await sort(3), await sort(3), names() === '${ORIG}')`],
  ['hledání', `(await set($('#q'), 'CAJ'), names() === 'Čaj')`], ['jednotné', `/^1 položka$/.test(txt('#count')) && /240 Kč/.test(txt('#sum'))`], ['prázdno', `(await set($('#q'), 'xyz'), rows().length === 0 && [...document.querySelectorAll('#t tbody tr')].filter(vis).length === 1 && +[...document.querySelectorAll('#t tbody td')].filter(vis)[0].colSpan >= 4 && /^0 položek$/.test(txt('#count')))`],
  ['kategorie', `(await set($('#q'), ''), await set($('#cat'), [...$('#cat').options].find((o) => /Provoz/.test(o.text)).value), names() === 'Nájem,Elektřina,Žárovka' && /^3 položky$/.test(txt('#count')))`], ['hash', `location.hash.length > 1`], ['vše', `/^Vše$/.test($('#cat').options[0].text.trim())`],
  ['mazáníZakázané', `$('#del').disabled && $('#undo').disabled`], ['skrytéNemaže', `(await check('Nájem'), await set($('#cat'), [...$('#cat').options].find((o) => /Zboží/.test(o.text)).value), $('#del').disabled)`],
  ['smazání', `(await check('Čaj'), $('#del').click(), await w(80), names() === 'Cukr' && !$('#undo').disabled)`], ['vráceníNaMísto', `($('#undo').click(), await w(80), await set($('#cat'), $('#cat').options[0].value), names() === '${ORIG}')`],
  ['popisky', `['#q','#cat'].every((s) => $(s).labels?.length && vis($(s).labels[0]))`], ['jazyk', `document.documentElement.lang === 'cs'`],
];
const CONTRAST = `(() => { const c = (s) => { const m = s.match(/[\\d.]+/g); return m ? m.map(Number) : [0,0,0,0]; }, L = (r) => { const f = r.slice(0,3).map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126*f[0]+.7152*f[1]+.0722*f[2]; };
 let bad = 0, n = 0; for (const e of document.querySelectorAll('body *')) { if (![...e.childNodes].some((x) => x.nodeType === 3 && x.textContent.trim()) || !e.getClientRects().length || e.disabled || e.closest('option,script,style')) continue; let b = e, bg = null; while (b) { const k = c(getComputedStyle(b).backgroundColor); if (k.length < 4 || k[3] > .95) { bg = k; break; } b = b.parentElement; } bg ||= matchMedia('(prefers-color-scheme: dark)').matches && /dark/.test(getComputedStyle(document.documentElement).colorScheme) ? [18,18,18] : [255,255,255]; const a = L(c(getComputedStyle(e).color)), z = L(bg); n++; if ((Math.max(a,z)+.05)/(Math.min(a,z)+.05) < 4.45) bad++; } return n ? 1 - Math.min(1, bad / n * 4) : 0; })()`;
async function gradeGrid(file) {
  const b = await win(), wc = b.webContents, parts = {}, js = (x) => limit(wc.executeJavaScript(x, true), 8000).catch(() => 0);
  try {
    await b.loadFile(file); await wait(300); await js(PAGE_LIB);
    const check = (x) => js(`(async () => { const { $, w, vis, rows, name, names, set, head, txt, sort, check } = window.__b; try { return Number(${x}) || 0; } catch { return 0; } })()`);
    for (const [k, x] of GRID) parts[k] = await check(x);
    // klávesy doopravdy: Ctrl+Z mimo pole, šipky mezi zaškrtávátky
    await check(`(await check('Cukr'), $('#del').click(), await w(80), document.activeElement.blur(), 1)`);
    wc.focus(); wc.sendInputEvent({ type: 'keyDown', keyCode: 'Z', modifiers: ['control'] }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Z', modifiers: ['control'] }); await wait(200); parts.ctrlZ = await check(`names() === '${ORIG}'`);
    await check(`(rows()[0].querySelector('input').focus(), 1)`); wc.sendInputEvent({ type: 'keyDown', keyCode: 'Down' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Down' }); await wait(150); parts.šipky = await check(`document.activeElement === rows()[1].querySelector('input')`);
    // těžší skrytá část: víc smazání po sobě, Ctrl+Z v poli, historie
    parts.dvojíVrácení = await check(`(await check('Cukr'), $('#del').click(), await w(80), await check('Činka'), $('#del').click(), await w(80), $('#undo').click(), await w(80), names() === '${ORIG}'.replace('Cukr,', '') && !$('#undo').disabled ? ($('#undo').click(), await w(80), names() === '${ORIG}' && $('#undo').disabled) : 0)`);
    await check(`(await check('Cukr'), $('#del').click(), await w(80), $('#q').focus(), 1)`); wc.sendInputEvent({ type: 'keyDown', keyCode: 'Z', modifiers: ['control'] }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Z', modifiers: ['control'] }); await wait(150); parts.ctrlZvPoli = await check(`names() === '${ORIG}'.replace('Cukr,', '') ? ($('#undo').click(), await w(80), names() === '${ORIG}') : 0`);
    parts.kombinace = await check(`(await sort(2), await sort(2), await set($('#cat'), [...$('#cat').options].find((o) => /Vybavení/.test(o.text)).value), await set($('#q'), 'I'), names() === 'Kávovar,Židle,Činka' ? 1 : names() === 'Židle,Činka' ? 1 : 0)`);
    parts.historieZpět = await check(`(await set($('#q'), 'zid'), names() === 'Židle' ? (history.back(), await w(500), $('#q').value === 'I' && rows().length >= 2) : 0)`);
    await check(`(await set($('#q'), ''), await set($('#cat'), $('#cat').options[0].value), await sort(2), 1)`);
    parts.vybranéPřežije = await check(`(await check('Nájem'), await sort(0), await sort(0), rows().find((r) => name(r) === 'Nájem').querySelector('input').checked ? (await check('Nájem'), await sort(0), 1) : 0)`);
    await check(`(await sort(2), await set($('#q'), 'prov'), 1)`); const url = wc.getURL(); await b.loadURL('about:blank'); await b.loadURL(url); await wait(350); await js(PAGE_LIB); parts.obnovení = await check(`$('#q').value === 'prov' && names() === 'Žárovka,Elektřina,Nájem'`);
    await b.loadFile(file); b.setContentSize(320, 700); await wait(350); parts.úzká = await js('Number(innerWidth <= 322 && document.documentElement.scrollWidth <= innerWidth + 1)'); b.setContentSize(1280, 800); await wait(150); parts.kontrast = await js(CONTRAST);
    const light = await js('getComputedStyle(document.body).backgroundColor + getComputedStyle(document.documentElement).backgroundColor'); wc.debugger.attach(); await wc.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }); await wait(250);
    parts.tmavý = light !== await js('getComputedStyle(document.body).backgroundColor + getComputedStyle(document.documentElement).backgroundColor') ? await js(CONTRAST) : 0;
  } finally { b.destroy(); }
  const v = Object.values(parts).map(Number); return { score: (v.reduce((s, x) => s + x, 0) / v.length) ** 2, parts }; // umocnit: 90 % funkčních věcí = pořád vadný nástroj
}
const RECT = `(() => { const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; }; return { top: r('#top'), side: r('#side'), main: r('#main'), hero: r('#hero'), fab: r('#fab'), cards: [...document.querySelectorAll('#cards .card')].map((e) => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; }), sw: document.documentElement.scrollWidth, iw: document.documentElement.clientWidth }; })()`;
function wantLayout(W, H, iw) {
  const r = { top: [0, 0, iw, 56] }, cards = [];
  if (W >= 1000) {
    const box = Math.min(1200, iw), x0 = (iw - box) / 2 + 32, mx = x0 + 280, mw = box - 64 - 280, hh = mw * 9 / 21, cols = Math.floor((mw + 16) / 236), cw = (mw - 16 * (cols - 1)) / cols;
    r.side = [x0, 72, 240, H - 88]; r.main = [mx, 72, mw, 2000]; r.hero = [mx, 72, mw, hh];
    let c = 0, row = 0; for (let i = 0; i < 6; i++) { const span = i === 0 && cols >= 3 ? 2 : 1; if (c + span > cols) { c = 0; row++; } cards.push([mx + c * (cw + 16), 72 + hh + 24 + row * 196, span * cw + (span - 1) * 16, 180]); c += span; }
    r.fab = [iw - 80, H - 80, 56, 56];
  } else if (W >= 600) {
    const w = iw - 48, hh = w * 9 / 21, cols = Math.floor((w + 16) / 236), cw = (w - 16 * (cols - 1)) / cols; r.side = [24, 72, w, 48]; r.main = [24, 136, w, null]; r.hero = [24, 136, w, hh];
    let c = 0, row = 0; for (let i = 0; i < 6; i++) { const span = i === 0 && cols >= 3 ? 2 : 1; if (c + span > cols) { c = 0; row++; } cards.push([24 + c * (cw + 16), 136 + hh + 24 + row * 196, span * cw + (span - 1) * 16, 180]); c += span; }
    r.fab = [iw - 80, H - 80, 56, 56];
  } else {
    const w = iw - 32, hh = w * 3 / 4; r.side = [0, H - 64, iw, 64]; r.main = [16, 72, w, null]; r.hero = [16, 72, w, hh]; for (let i = 0; i < 6; i++) cards.push([16 + i * (w * 0.75 + 12), 72 + hh + 24, w * 0.75, 180]); r.fab = [iw - 72, H - 64 - 16 - 56, 56, 56];
  }
  return { ...r, cards };
}
async function gradeLayout(file) {
  const b = await win(), parts = {};
  try {
    await b.loadFile(file); const wc = b.webContents; wc.debugger.attach(); const size = async (W) => { await wc.debugger.sendCommand('Emulation.setDeviceMetricsOverride', { width: W, height: 800, deviceScaleFactor: 1, mobile: true }); await wait(200); };
    const ok = (a, w) => (a && w ? a.reduce((s, x, i) => s + (w[i] === null || Math.abs(x - w[i]) <= 1.2 ? 1 : 0), 0) / 4 : 0);
    for (const W of [1600, 1120, 1000, 960, 700, 600, 599, 320]) {
      await size(W); const g = await limit(wc.executeJavaScript(RECT), 8000), w = wantLayout(W, 800, W), v = ['top', 'side', 'main', 'hero', 'fab'].map((k) => ok(g[k], w[k])).concat([w.cards.reduce((s, c, i) => s + ok(g.cards[i], c), 0) / 6, g.cards.length === 6 && g.sw <= W + 1 ? 1 : 0]);
      if (process.env.DEBUG_LAYOUT) console.log(W, JSON.stringify(v), JSON.stringify(g), JSON.stringify(w));
      parts['šířka' + W] = (v.reduce((s, x) => s + x, 0) / v.length) ** 2;
    }
    await size(1280); const y = await limit(wc.executeJavaScript(`new Promise((r) => { scrollTo(0, 500); setTimeout(() => r([document.querySelector('#side').getBoundingClientRect().top, document.querySelector('#top').getBoundingClientRect().top, scrollY]), 200); })`), 8000); parts.lepivé = y[2] > 400 ? ((Math.abs(y[0] - 72) < 1.5 ? 1 : 0) + (Math.abs(y[1]) < 1.5 ? 1 : 0)) / 2 : 0;
    await size(400); parts.přichytávání = await limit(wc.executeJavaScript(`Number([...document.querySelectorAll('body *')].some((e) => /x|both/.test(getComputedStyle(e).scrollSnapType) && e.scrollWidth > e.clientWidth + 50))`), 8000);
  } finally { b.destroy(); }
  const v = Object.values(parts); return { score: v.reduce((s, x) => s + x, 0) / v.length, parts };
}

// ------------------------------------------------------------------ hlavní smyčka
async function one(file) {
  const a = JSON.parse(fs.readFileSync(path.join(DIR, 'answers', file), 'utf8')), task = tasks.find((t) => t.id === a.task); if (!task) return null;
  const media = fs.existsSync(path.join(DIR, 'media.json')) ? JSON.parse(fs.readFileSync(path.join(DIR, 'media.json'), 'utf8')) : {}; let r;
  const b = await win(900, 700); b.webContents.on('console-message', () => {});
  try {
    await b.loadURL('about:blank'); await b.webContents.executeJavaScript(`const s = document.createElement('script'); s.textContent = ${JSON.stringify(SRC)}; document.head.append(s); 1`);
    if (task.kind === 'html') {
      const html = await b.webContents.executeJavaScript(`extract(${JSON.stringify(a.text)}, 'html')`); if (!html) r = { score: 0, parts: { odpověď: 0 } };
      else { const f = path.join(DIR, 'pages', file.replace(/json$/, 'html')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, html); r = await limit(web[task.id] ? web[task.id](f, { win, wait, limit, CONTRAST }) : task.id === 'web-grid' ? gradeGrid(f) : gradeLayout(f), 60000); }
    } else r = await limit(b.webContents.executeJavaScript(`grade(${JSON.stringify(task)}, ${JSON.stringify(a.text)}, ${JSON.stringify(media[task.media]?.truth || null)})`), 60000);
  } catch (e) { r = { score: 0, parts: {}, note: e.message.slice(0, 160) }; } finally { b.destroy(); }
  return { model: a.model, task: a.task, skill: task.skill, ms: a.ms, ...r };
}
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  if (ONLY === 'media') {
    const b = await win(1000, 800); await b.loadURL('about:blank'); await b.webContents.executeJavaScript(`const s = document.createElement('script'); s.textContent = ${JSON.stringify(fs.readFileSync(path.join(__dirname, 'media-page.js'), 'utf8'))}; document.head.append(s); 1`);
    fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(path.join(DIR, 'media.json'), JSON.stringify(await b.webContents.executeJavaScript('media()'))); console.log('média hotová'); app.exit(0); return;
  }
  const out = path.join(DIR, 'grades'); fs.mkdirSync(out, { recursive: true });
  const files = fs.readdirSync(path.join(DIR, 'answers')).filter((f) => f.endsWith('.json') && f.includes(ONLY) && !fs.existsSync(path.join(out, f))); let i = 0;
  await Promise.all(Array.from({ length: 3 }, async () => { while (i < files.length) { const f = files[i++], r = await one(f).catch((e) => ({ score: 0, note: e.message })); if (r) { fs.writeFileSync(path.join(out, f), JSON.stringify(r, null, 1)); console.log(`${Math.round(r.score * 100)}`.padStart(3), f.replace('.json', ''), r.note || ''); } } }));
  app.exit(0);
}).catch((e) => { console.error(e); app.exit(1); });
