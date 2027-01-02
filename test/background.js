// Běh na pozadí: rozhodování a nabídka ikony (src/background.js) s napodobeným Electronem.   node test/background.js
'use strict';
const assert = require('assert'), { EventEmitter } = require('events'), { createBackground } = require('../src/background');
function lab({ settings = {}, platform = 'win32', argv = [], packaged = true, env = {}, hidden = false, openSettings, openMonitor, status } = {}) {
  const r = { quit: 0, opened: 0, told: 0, login: [], trays: [], quitting: false, linuxMenus: 0 }; class Tray extends EventEmitter { constructor() { super(); this.alive = true; r.trays.push(this); } setToolTip(t) { this.tip = t; } popUpContextMenu() {} setContextMenu(m) { this.ctxMenu = m; r.linuxMenus++; } destroy() { this.alive = false; } }
  class Notification extends EventEmitter { constructor(o) { super(); r.told++; r.note = o; } show() {} } Notification.isSupported = () => true;
  const img = { resize: () => ({ toPNG: () => Buffer.alloc(1) }), addRepresentation() {} }, state = { on: false };
  const electron = { Tray, Notification, Menu: { buildFromTemplate: (x) => x }, nativeImage: { createFromPath: () => img, createEmpty: () => img }, app: { isPackaged: packaged, getLoginItemSettings: (o) => { r.asked = o; return { openAtLogin: state.on, executableWillLaunchAtLogin: state.on }; }, setLoginItemSettings: (o) => { r.login.push(o); state.on = o.openAtLogin; } } };
  const w = new EventEmitter(); Object.assign(w, { shown: !hidden, hide() { w.shown = false; }, show() { w.shown = true; }, focus() { w.focused = true; }, isVisible: () => w.shown, isMinimized: () => !!w.min, restore() { w.min = false; }, isDestroyed: () => !!w.gone });
  const b = createBackground({ electron, settings: () => settings, save: () => { r.saved = true; }, t: (k) => k, iconFile: 'x', win: () => (r.noWin ? null : w), open: async () => { r.opened++; }, openSettings, openMonitor, quit: () => { r.quit++; }, quitting: () => r.quitting, status, platform, argv, env }); b.attach(w);
  const close = () => { let stopped = false; w.emit('close', { preventDefault: () => { stopped = true; } }); return stopped; }; return { b, r, w, close, settings };
}
(async () => {
  let x = lab(); assert.ok(x.close(), 'zavření jen schová'); assert.ok(!x.w.shown); assert.strictEqual(x.r.told, 1); assert.strictEqual(x.settings.backgroundTold, true); x.r.trays[0].emit('click'); assert.ok(x.w.shown && x.w.focused); x.close(); assert.strictEqual(x.r.told, 1, 'kam appka zmizela se říká jednou');
  x.r.quitting = true; assert.ok(!x.close(), 'při ukončování appky okno zavření nebrání'); x.r.quitting = false;
  x.b.tip('Pracuje GLM'); assert.strictEqual(x.r.trays[0].tip, 'Pracuje GLM'); const m = x.b.menu(); assert.deepStrictEqual(m.map((i) => i.label || '-'), ['tray.open', 'tray.idle', '-', 'menu.startup', 'tray.quit']); m.at(-1).click(); assert.strictEqual(x.r.quit, 1); assert.ok(!x.w.shown && !x.r.trays[0].alive, 'po Ukončit ikona hned zmizí');
  x = lab(); x.close(); x.b.set(false); assert.ok(x.w.shown, 'vypnutí schované okno ukáže, jinak by ho nešlo najít'); assert.ok(!x.r.trays[0].alive); assert.ok(!x.close(), 'vypnuto = zavření appku ukončí'); x.b.set(true); assert.ok(x.close()); assert.strictEqual(x.r.trays.length, 2);
  assert.ok(!lab({ settings: { background: false } }).close()); x = lab({ platform: 'linux' }); assert.ok(!x.close(), 'Linux: jen když si to uživatel zapne'); assert.ok(lab({ platform: 'linux', settings: { background: true } }).close());
  x = lab({ env: { ZDARMA_HIDDEN: '1' } }); assert.ok(!x.close(), 'v ostatních testech vypnuté'); assert.strictEqual(x.r.trays.length, 0);
  // spuštění po přihlášení: přenosná verze svým původním souborem, ve zdrojácích a na Linuxu nic
  x = lab({ env: { PORTABLE_EXECUTABLE_FILE: 'D:\\czek-ai.exe' } }); assert.strictEqual(x.b.atLogin(), false); x.b.setAtLogin(true); assert.deepStrictEqual(x.r.login[0], { openAtLogin: true, enabled: true, name: 'czek-ai', path: 'D:\\czek-ai.exe', args: ['--background'] }); assert.strictEqual(x.b.atLogin(), true); assert.deepStrictEqual(x.r.asked, { path: '"D:\\czek-ai.exe"', args: ['--background'] }, 'čte se s uvozovkami: cesta s mezerou');
  x = lab({ env: { ZDARMA_HIDDEN: '1' } }); x.b.setAtLogin(true); assert.strictEqual(x.r.login.length, 0, 'testy do Windows nezapisují'); assert.strictEqual(x.b.atLogin(), true);
  for (const o of [{ packaged: false }, { platform: 'linux', settings: { background: true } }]) { x = lab(o); x.b.setAtLogin(true); assert.strictEqual(x.r.login.length, 0); assert.ok(!x.b.canLogin()); }
  x = lab({ argv: ['--background'], hidden: true }); assert.ok(x.b.hiddenStart()); await x.b.show(); assert.ok(x.w.shown && !x.b.hiddenStart(), 'po otevření se další okno ukazuje normálně'); assert.ok(!lab({ argv: ['--background'], settings: { background: false } }).b.hiddenStart(), 'vypnutá volba: start s oknem');
  x.r.noWin = true; await x.b.show(); assert.strictEqual(x.r.opened, 1, 'okno už není → otevřít nové');
  // rychlé akce v nabídce a obnova nabídky na Linuxu při změně stavu
  let hitSet = 0, hitMon = 0, curStatus = null;
  x = lab({ settings: { background: true }, platform: 'linux', openSettings: () => { hitSet++; }, openMonitor: () => { hitMon++; }, status: () => curStatus });
  x.close(); const ml = x.b.menu(); assert.deepStrictEqual(ml.map((i) => i.label || '-'), ['tray.open', 'tray.idle', '-', 'menu.settings', 'menu.monitor', '-', 'tray.quit']);
  await ml[3].click(); assert.ok(x.w.shown && hitSet === 1, 'Nastavení ukáže okno a otevře sekci'); ml[4].click(); assert.strictEqual(hitMon, 1);
  curStatus = 'Agent pracuje · Gemini'; x.b.tip('pracuje'); assert.strictEqual(x.r.linuxMenus, 2, 'Linux nabídka u hodin se obnoví'); assert.strictEqual(x.r.trays[0].ctxMenu[1].label, 'Agent pracuje · Gemini');
  console.log('background OK');
})().catch((e) => { console.error(e); process.exit(1); });
