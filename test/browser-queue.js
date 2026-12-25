'use strict';
// Prohlížeč bez Electronu: fronta akcí (src/browserMain.js) s falešnou appkou, a relace (src/browserCdp.js) nad falešnou
// stránkou – akce po neotevřené appce, vypršelý volající, adresy bez schématu, nesplněné čekání, zóna okna z LOCATE_JS.
const assert = require('assert');
const vm = require('vm');
const Module = require('module');

const electron = { app: { on() {}, getLocale: () => 'cs' }, ipcMain: { on() {}, handle() {} }, BrowserWindow: class { constructor() { throw new Error('web page opened'); } static getAllWindows() { return []; } }, session: { fromPartition: () => ({ __czekInit: true }) } };
let badSpec = false;
let compiling = 0; // ms, po které se falešná appka „sestavuje“
const browserApp = { resolveApp: () => (badSpec ? { error: 'no such folder' } : { kind: 'dev', engine: 'webview2', name: 'gui', cwd: 'x' }), RunningApp: class { constructor(spec) { this.spec = spec; } async port() { await new Promise((r) => setTimeout(r, compiling)); return { failed: 'still compiling' }; } tail() { return ''; } kill() {} } };
const load = Module._load;
Module._load = function (req, ...rest) { return req === 'electron' ? electron : req === './browserApp' ? browserApp : load.call(this, req, ...rest); };
const { initBrowser } = require('../src/browserMain');
const { BrowserSession } = require('../src/browserCdp');
Module._load = load;

(async () => {
  const ctl = initBrowser({ settings: () => ({}), ocWin: () => null });
  let r = await ctl.call('open', { app: '.' });
  assert.match(r.text, /still compiling/); assert.strictEqual(r.failed, true);
  r = await ctl.call('snapshot', {}).catch((e) => ({ text: 'web: ' + e.message }));
  assert.match(r.text, /snapshot NOT done: the desktop app gui has no open window yet/); assert.strictEqual(r.failed, true);
  badSpec = true; r = await ctl.call('open', { app: 'typo' }); badSpec = false;
  assert.strictEqual(r.kept, true, 'špatná cesta dřívější appku nezavřela');
  compiling = 300; // fronta stojí, volající druhé akce to mezitím vzdal
  const slow = ctl.call('open', { app: '.' });
  r = await ctl.call('close', { deadline: Date.now() + 50 });
  assert.match(r.text, /close not run/); await slow;
  assert.match((await ctl.call('close', { deadline: Date.now() + 5000 })).text, /Desktop app gui closed/, 'appku vypršelá akce nezavřela');

  const loads = [];
  const s = new BrowserSession({ wc: { getURL: () => 'about:blank', loadURL: async (u) => { loads.push(u); } } });
  Object.assign(s, { send: async () => ({}), restoreEmu: async () => {}, settle: async () => 'idle', poll: async () => false, setDir() {}, overview: async (head) => ({ text: head({ title: 't' }) }) });
  for (const [url, want] of [['localhost:3000', 'http://localhost:3000'], ['localhost', 'http://localhost'], ['127.0.0.1:8080/a', 'http://127.0.0.1:8080/a'], ['[::1]:5173', 'http://[::1]:5173'], ['example.com:8080', 'http://example.com:8080'], ['example.com/x', 'https://example.com/x']]) { await s.open({ url }); assert.strictEqual(loads.pop(), want, url); }
  await assert.rejects(() => s.open({ url: 'file:///c:/x' }), /only http/);
  assert.match((await s.open({ url: 'localhost', wait: 'selector', selector: '#x' })).text, /selector #x did NOT appear/);
  assert.match((await s.open({ url: 'localhost', wait: 'js', js: 'window.ready' })).text, /js window\.ready did NOT appear/);

  // skutečný LOCATE_JS nad falešným DOM: zónu okna vrací sám, druhé měření není potřeba
  const el = { isConnected: true, tagName: 'BUTTON', nodeType: 1, parentElement: null, scrollIntoView() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 10, height: 10 }), contains: () => false };
  const page = vm.createContext({ window: { __czekRefs: new Map([['e1', { deref: () => el }]]) }, document: { elementFromPoint: () => el }, getComputedStyle: () => ({ webkitAppRegion: 'drag', getPropertyValue: () => '' }) });
  let evals = 0;
  Object.assign(s, { app: true, lastItems: ['x'], iso: async (code) => { evals++; return vm.runInContext(code, page); } });
  r = await s.act({ ref: '@e1', do: 'click' });
  assert.match(r.text, /NOT done: this spot is inside -webkit-app-region/); assert.strictEqual(r.failed, true);
  assert.strictEqual(evals, 1, 'jedno měření na akci');
  s.iso = async () => ({ err: 'stale' }); s.snap = async () => ({});
  assert.strictEqual((await s.act({ ref: '@e9' })).failed, true, 'neplatný ref zastaví řetěz');
  console.log('browser-queue OK (neotevřená appka, vypršelý volající, adresy bez schématu, nesplněné čekání, zóna okna jedním měřením)');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
