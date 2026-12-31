// CELÁ appka ze zdrojáků (skrytě, dočasný profil i projekt): plátno czek-ai = FigCraft v panelu okna OpenCode.
//  1) webové vydání FigCraftu (FIGCRAFT_WEB = rozbalená složka, jinak se stáhne a ověří SHA-256) se servíruje appkou;
//  2) API nástroje design (jako z guardu): new (šablona), run node.create, batch, inspect, screenshot (PNG), status;
//     panel se sám otevře v okně OpenCode (iframe vedle chatu, ne nové okno), dokument se uloží do <projekt>/design;
//  3) Ctrl+S v editoru (uložení uživatelem) → soubor v projektu; znovuotevření okna otevře návrh projektu.
// Snímky jdou do dočasného profilu (aby test nepřepisoval sledované důkazy); pro evidence: FIGCRAFT_SHOT_OUT=<adresář>.
//   OPENCODE_BIN=<opencode> [FIGCRAFT_WEB=<rozbalené figcraft-web-0.19.0>] [FIGCRAFT_SHOT_OUT=<adresář>] node test/app-design.js
'use strict';
if (process.env.APP_EXE === 'none') delete process.env.APP_EXE; // „none“ = ze zdrojáků, jako u ostatních testů
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const cdp = require('./app-cdp');

const { draftFrames } = require('../src/designMain');
const partial = draftFrames([{ as: 'desktop' }, {}, { as: 'mobile' }], [null, { id: 21 }, { id: 0 }]);
assert.equal(partial.length, 2);
assert.equal(partial[0].board, 'desktop');
assert.match(partial[0].error, /frame ID/);
assert.deepStrictEqual(partial[1], { board: 'mobile', id: 0 });

const OC_PORT = Number(process.env.DESIGN_OC_PORT) || 4461;
const CDP = Number(process.env.DESIGN_CDP_PORT) || require('./app-replica').ownPort(39367);
const root = path.join(__dirname, '..');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-appdesign-'));
const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
const ud = x('userdata');
const proj = fs.realpathSync.native(x('proj'));
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ router: 'zdarma', lang: 'cs', providers: {}, wizardDone: true, lastCwd: proj }));
if (process.env.FIGCRAFT_WEB) fs.cpSync(process.env.FIGCRAFT_WEB, path.join(ud, 'figcraft-web', require('../src/figcraft').VERSION), { recursive: true });
const env = { ...process.env, ZDARMA_USER_DATA: ud, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'),
  ZDARMA_OC_PORT: String(OC_PORT), ZDARMA_HIDDEN: '1', ZDARMA_DEBUG: '1' };
delete env.OPENCODE_CONFIG_DIR;
const OC = `127.0.0.1:${OC_PORT}`;
// Snímky do dočasného profilu (test nesmí přepisovat sledované důkazy v docs/research); pro evidence FIGCRAFT_SHOT_OUT=<adresář>.
const out = process.env.FIGCRAFT_SHOT_OUT ? path.resolve(process.env.FIGCRAFT_SHOT_OUT) : path.join(ud, 'shots');
fs.mkdirSync(out, { recursive: true });
const readLog = () => { for (const f of ['zdarma.log', 'czek-ai.log']) { const p = path.join(ud, f); if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8'); } return ''; };
const evAt = (part, expr) => Promise.race([cdp.evaluate(CDP, part, expr), wait(10000).then(() => ({ err: 'cdp timeout' }))]).catch((e) => ({ err: e.message }));

(async () => {
  const flags = ['--password-store=basic', `--remote-debugging-port=${CDP}`]; // APP_EXE = sestavená appka místo zdrojáků
  const child = spawn(process.env.APP_EXE || require('electron'), process.env.APP_EXE ? flags : require('./electron-args').srcArgs(['.', ...flags]), { cwd: root, env, stdio: 'ignore', detached: process.platform !== 'win32' });
  let exited = null;
  child.on('exit', (c, s) => { exited = { c, s }; });
  try {
    let info = null;
    for (let i = 0; i < 240 && !info; i++) { await wait(500); try { info = JSON.parse(fs.readFileSync(path.join(ud, 'design.json'), 'utf8')); } catch {} if (exited) break; }
    assert.ok(info?.api, 'design.json s adresou API');
    let box = false;
    const toProj = () => evAt(OC, `location.href = '/' + btoa(unescape(encodeURIComponent(${JSON.stringify(proj)}))).split('+').join('-').split('/').join('_').replace(/=+$/, '') + '/session'`);
    for (let i = 0; i < 240 && !box; i++) { await wait(1000); box = await evAt(OC, `!!document.querySelector('[aria-label="Prompt"], form [contenteditable="true"]')`) === true; if (!box && i >= 20 && i % 30 === 20) await toProj(); }
    console.log('okno OpenCode s polem promptu:', box);
    const btn = await evAt(OC, `(() => { const b = document.querySelector('[data-wb-tab="canvas"]'); return b ? { text: b.dataset.tip, shown: b.getBoundingClientRect().width > 0 } : null; })()`);
    console.log('tlačítko Plátno:', JSON.stringify(btn));
    assert.ok(btn?.shown, 'tlačítko Plátno v okně OpenCode');
    const api = async (action, body) => { const t = Date.now(); const r = await (await fetch(`${info.api}/${action}`, { method: 'POST', body: JSON.stringify({ dir: proj, ...body }) })).json(); console.log(`  ${action} ${Date.now() - t} ms: ${String(r.text || r.error).replace(/\s+/g, ' ').slice(0, 220)}`); return r; };

    const mockBoard = width => ({ height: 420, background: '#F6F2E9', layers: [
      { name: 'Colour band', x: 16, y: 120, width: width - 32, height: 240, color: '#113F46' },
      { name: 'Heading', x: 16, y: 32, width: width - 32, height: 54, color: '#113F46', text: 'Northbank Book Exchange', size: 32 },
    ] });
    const draft = await api('draft', { name: 'Northbank', layout: { desktop: mockBoard(1440), mobile: mockBoard(390) } });
    assert.ok(!draft.error, draft.error);
    assert.match(draft.text, /Draft saved to design\/Northbank-/);
    assert.deepEqual(draft.previews.map(p => p.board), ['desktop', 'mobile']);
    for (const preview of draft.previews) {
      const png = fs.readFileSync(path.join(proj, preview.file));
      assert.ok(png.length > 1000 && png.toString('hex', 0, 8) === '89504e470d0a1a0a');
    }
    const draftStatus = await api('inspect', { depth: 4 });
    assert.match(draftStatus.text, /Desktop 1440/);
    assert.match(draftStatus.text, /Phone 390/);
    assert.match(draftStatus.text, /Northbank Book Exchange/);
    const frameIds = JSON.parse(draftStatus.text).pages.flatMap(page =>
      page.children.filter(layer => ['Desktop 1440', 'Phone 390'].includes(layer.name)).map(layer => layer.id));
    assert.equal(frameIds.length, 2);
    for (const id of frameIds) {
      const shot = await api('screenshot', { ids: [id] });
      assert.ok(shot.png && fs.statSync(shot.png).size > 1000, shot.error || 'draft screenshot');
    }

    const n = await api('new', { template: 'landing-page' });
    assert.ok(!n.error, n.error);
    const panel = await evAt(OC, `(() => { const d = document.querySelector('[data-czek-fc]'); const f = d && d.querySelector('iframe'); const r = d && d.getBoundingClientRect(); return { open: document.documentElement.classList.contains('czek-fc-open'), iframe: !!f, src: f && f.src.replace(/fc\\/[0-9a-f]+/, 'fc/<t>'), w: r && Math.round(r.width), vw: innerWidth, bodyW: Math.round(document.querySelector('header + div').getBoundingClientRect().width) }; })()`);
    console.log('panel:', JSON.stringify(panel));
    assert.ok(panel.open && panel.iframe && /index\.html\?control/.test(panel.src), 'FigCraft v panelu okna OpenCode');
    assert.ok(panel.bodyW + panel.w <= panel.vw + 2, 'chat se zúžil, panel ho nepřekrývá');
    assert.match(n.text, /saved to design\/Landing page\.figcraft/);
    const saved = path.join(proj, 'design', 'Landing page.figcraft');
    assert.ok(fs.statSync(saved).size > 5000, 'dokument uložen do projektu');
    const r1 = await api('run', { command: 'node.create', params: { type: 'frame', name: 'Telefon', x: 2000, y: 0, width: 390, height: 844, props: { fill: '#F4F1EA' } } });
    const fid = JSON.parse(r1.text.split('\n')[0]).id;
    assert.ok(Number.isInteger(fid), 'node.create vrátil id');
    const r2 = await api('batch', { label: 'Nadpis', commands: [{ command: 'node.create', as: 't', params: { type: 'text', parent: fid, x: 24, y: 80, text: 'Kavárna U Rohu', props: { fontSize: 40 } } }, { command: 'node.set', params: { ids: [{ $ref: 't' }], props: { name: 'Nadpis' } } }] });
    assert.ok(!r2.error, r2.error);
    const ins = await api('inspect', { id: fid, depth: 2 });
    assert.ok(/"name":"Telefon"/.test(ins.text) && /"name":"Nadpis"/.test(ins.text) && /Kavárna U Rohu/.test(ins.text), 'inspect vidí rám a text');
    const cm = await api('commands', { filter: 'inspect.code' });
    assert.match(cm.text, /inspect\.code/);
    const sh = await api('screenshot', { ids: [fid], scale: 1 });
    const png = sh.png;
    assert.ok(png && fs.statSync(png).size > 3000, 'PNG render rámu');
    fs.copyFileSync(png, path.join(out, 'figcraft-render.png'));
    const st = await api('status', {});
    assert.match(st.text, /design\/Landing page\.figcraft/);
    assert.match(st.text, /"name":"Telefon"/);
    const code = await api('run', { command: 'inspect.code', params: { id: fid, language: 'html' } });
    assert.match(code.text, /Kavárna U Rohu/, 'Developer Mode: HTML z rámu');
    await wait(1200);
    await cdp.shot(CDP, OC, path.join(out, 'figcraft-panel.png')).catch((e) => console.log('snímek:', e.message));
    // uložení uživatelem: Ctrl+S v editoru → soubor v projektu
    const mtime = fs.statSync(saved).mtimeMs;
    await api('raw', { method: 'engine.execute', params: { command: 'node.set', params: { ids: [fid], props: { name: 'Telefon (uživatel)' } } } }); // změna bez automatického uložení (jako ruční úprava)
    await api('raw', { method: 'ui.key', params: { key: 'S', cmd: true } });
    let after = mtime;
    for (let i = 0; i < 20 && after === mtime; i++) { await wait(500); after = fs.statSync(saved).mtimeMs; }
    console.log('Ctrl+S → soubor v projektu:', after !== mtime);
    if (after === mtime) {
      const fr = (await cdp.targets(CDP)).find((tg) => /\/fc\/[0-9a-f]+\/index\.html/.test(tg.url));
      const d = fr && await cdp.call(fr, 'Runtime.evaluate', { expression: 'Promise.all([figcraft.files(), figcraft.uiInspect({}).then((u) => JSON.stringify(u).slice(0, 1500))]).then((x) => JSON.stringify(x))', awaitPromise: true, returnByValue: true });
      console.log('ladění:', fr ? JSON.stringify(d.result?.value || d).slice(0, 1800) : 'rám není cíl CDP');
    }
    assert.notStrictEqual(after, mtime, 'Ctrl+S v editoru uložil do projektu');
    await cdp.click(CDP, OC, '[data-cw-tab="canvas"] .cw-tab-x');
    assert.strictEqual(await evAt(OC, `document.documentElement.classList.contains('czek-fc-open')`), false);
    await cdp.click(CDP, OC, '[data-wb-tab="canvas"]');
    assert.strictEqual(await evAt(OC, `document.documentElement.classList.contains('czek-fc-open')`), true);
    const errs = readLog().split('\n').filter((l) => /renderer gone|renderer skončil|nezachycen|uncaught|unhandled|preload-error|TypeError|ReferenceError/i.test(l));
    console.log('chyby v logu:', errs.length); for (const e of errs.slice(0, 8)) console.log('  ', e.slice(0, 300));
    assert.deepStrictEqual(errs, [], 'žádné chyby v logu');
    console.log('app-design OK');
  } finally {
    try { if (process.platform === 'win32') require('child_process').execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); else process.kill(-child.pid, 'SIGTERM'); } catch {}
    await wait(2500);
    if (!process.env.KEEP_TMP) setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} }, 500);
  }
  process.exit(0);
})().catch((e) => { console.error('app-design FAILED:', e.message); try { console.error(readLog().split('\n').filter((l) => /plátno|fc:|figcraft|design/i.test(l)).slice(-20).join('\n').slice(0, 4000)); } catch {} process.exit(1); });
