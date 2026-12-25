// Nástroj design na SKUTEČNÉM FigCraftu ve skrytém okně (bez OpenCode, ~40 s): HTML → vrstvy, chyby se neztrácejí,
// časté zápisy modelů projdou.
//   FIGCRAFT_WEB=<rozbalené figcraft-web-0.19.0> node_modules/electron/dist/electron.exe test/design-html.js
'use strict';
const { app, BrowserWindow } = require('electron');
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-designhtml-')), root = path.join(__dirname, '..'), proj = path.join(D, 'proj');
app.setPath('userData', path.join(D, 'ud')); fs.mkdirSync(proj, { recursive: true });
fs.cpSync(process.env.FIGCRAFT_WEB, path.join(D, 'data/figcraft-web', require('../src/figcraft').VERSION), { recursive: true });
fs.copyFileSync(path.join(__dirname, 'fixtures/design-page.html'), path.join(proj, 'index.html'));
setTimeout(() => { console.log('test/design-html.js: ČAS'); app.exit(1); }, 110000);
app.whenReady().then(async () => {
  let code = 1;
  try {
    const w = new BrowserWindow({ show: false, width: 1600, height: 1000, webPreferences: { backgroundThrottling: false } });
    const d = require('../src/designMain').initDesign({ dataDir: path.join(D, 'data'), settings: () => ({ lastCwd: proj }), log: () => {}, ocWin: () => w });
    await d.start(); await w.loadURL('data:text/html,<iframe id=f style="width:1500px;height:900px"></iframe>');
    await w.webContents.executeJavaScript(`document.getElementById('f').src=${JSON.stringify(d.url())}`);
    const call = async (a, b = {}) => (await d.api(a, { dir: proj, ...b })).text, fails = (a, b, re) => assert.rejects(call(a, b), (e) => { assert(re.test(e.message), `${a}: ${e.message}`); return true; });
    await call('new', { name: 'zkouska' });
    const docs = async () => JSON.parse(await call('status')).openDocuments; assert.strictEqual((await docs()).length, 1, 'první návrh použije prázdný dokument, žádná karta Untitled navíc');
    await call('batch', { commands: [{ command: 'node.create', type: 'FRAME', name: 'Něco', width: 100, height: 100 }] }); await call('new', { name: 'druhy' }); assert.strictEqual((await docs()).length, 2, 'dokument, kde už něco je, se nepřepíše');
    // chyba FigCraftu musí dojít celá (dřív undefined → „ok“)
    await fails('run', { command: 'node.create', params: { type: 'frame', props: { nesmysl: 1 } } }, /nesmysl/);
    await fails('raw', { method: 'document.deleteLayersByIds', params: {} }, /edit\.delete/);
    await fails('new', { template: 'document.newFromTemplate' }, /landing-page/);
    // chyba i přes HTTP (takhle ji dostane nástroj v OpenCode)
    const { callDesign } = await import(require('url').pathToFileURL(path.join(root, 'src/guard/design.mjs')).href);
    await assert.rejects(callDesign(process.env.CZEK_DESIGN_URL, 'run', { dir: proj, command: 'node.create', params: { type: 'frame', props: { nesmysl: 1 } } }), /nesmysl/);
    // dávka psaná tak, jak ji modely píšou
    const b = await call('batch', { commands: [{ command: 'node.create', as: 'box', type: 'FRAME', name: 'Box', width: 300, height: 200, props: { layout: { mode: 'vertical', gap: 8, padding: 16 }, fill: { r: 1, g: 0.5, b: 0 } } }, { command: 'node.create', params: { type: 'TEXT', parent: 'box', text: 'Ahoj', fontSize: 20 } }] });
    const id = JSON.parse(b.split('\n')[0]); assert(JSON.stringify(id).includes('"id"'), b);
    await call('batch', { commands: [{ command: 'node.set', ids: ['box'], props: { name: 'Krabice' } }] }); // jméno z minulé dávky
    assert(/Krabice/.test(await call('inspect', { depth: 2 })));
    // HTML → vrstvy
    const r = JSON.parse((await call('html', { path: 'index.html', name: 'Pekárna' })).split('\n')[0]);
    assert.deepStrictEqual(r.drawn.map((x) => x.width), [1440, 390]); assert(r.drawn.every((x) => x.layers > 20)); assert(r.images >= 2);
    const t = await call('raw', { method: 'engine.execute', params: { command: 'inspect.code', params: { id: r.drawn[0].id, language: 'html' }, agent: 'test' } });
    for (const x of ['Pekárna U Lípy', 'českého žita', 'RYCHLÁ OBJEDNÁVKA', 'Vaše jméno']) assert(t.includes(x), 'chybí text ' + x);
    const png = /absolute: (.*?\.png)/.exec(await call('screenshot', { ids: [r.drawn[0].id] }))[1]; assert(fs.statSync(png).size > 20000);
    await fails('html', { html: '' }, /complete HTML/); await fails('html', { path: '../mimo.html' }, /inside the project/);
    assert(!fs.existsSync(path.join(proj, '.czek')) || !fs.readdirSync(path.join(proj, '.czek')).some((n) => /^design-.*html$/.test(n)), 'dočasné HTML uklizené');
    assert(fs.readdirSync(path.join(proj, 'design')).some((n) => /zkouska/.test(n)));
    console.log('test/design-html.js: OK'); code = 0;
  } catch (e) { console.log('test/design-html.js: SELHAL', e.stack); }
  app.exit(code);
});
