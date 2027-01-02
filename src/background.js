'use strict';
// Běh na pozadí (uživatel 1. 1. 2027: „chci, aby běželo czek-ai na pozadí“). Zavření okna ho jen schová: agent pracuje dál, upozornění chodí
// a appka je u hodin. Ukončí ji nabídka ikony, Nastavení nebo Ctrl+Q. Do té doby zavření okna ukončilo appku i rozdělanou práci.
// Na Linuxu je volba vypnutá, dokud ji uživatel nezapne: některá prostředí (GNOME) ikony u hodin neukazují a schované okno by nešlo najít.
const ARG = '--background';

function createBackground({ electron, settings, save, t, iconFile, win, open, openSettings, openMonitor, quit, quitting, status = () => null, log = () => {}, platform = process.platform, env = process.env, argv = process.argv }) {
  const { app, Tray, Menu, nativeImage, Notification } = electron, test = !!env.ZDARMA_HIDDEN; // v testech bez skutečné ikony
  let tray = null, startHidden = argv.includes(ARG), tip = 'czek-ai';
  const allowed = () => !test || env.CZEK_BACKGROUND === '1', wanted = () => (platform === 'linux' ? settings().background === true : settings().background !== false), on = () => allowed() && wanted();
  const icon = () => { const big = nativeImage.createFromPath(iconFile), img = nativeImage.createEmpty(); for (const k of [1, 1.25, 1.5, 2, 3]) img.addRepresentation({ scaleFactor: k, width: 16 * k, height: 16 * k, buffer: big.resize({ width: 16 * k, height: 16 * k, quality: 'best' }).toPNG() }); return img; };

  async function show() {
    startHidden = false; const w = win(); if (!w || w.isDestroyed()) { await open(); return; }
    if (!w.isVisible()) log('[pozadí] okno znovu otevřené'); if (w.isMinimized()) w.restore(); if (test) w.showInactive(); else { w.show(); w.focus(); }
  }
  // ---- spuštění po přihlášení do Windows; přenosná verze se spouští svým původním souborem, ne rozbalenou kopií v TEMPu
  const canLogin = () => platform === 'win32' && app.isPackaged, login = () => ({ path: env.PORTABLE_EXECUTABLE_FILE || process.execPath, args: [ARG] });
  let pretend = false; // testy do spouštění Windows nic nezapisují
  const atLogin = () => { if (!canLogin()) return false; if (test) return pretend; const l = login(), s = app.getLoginItemSettings({ ...l, path: `"${l.path}"` }); /* bez uvozovek Electron cestu s mezerou uřízne a hlásí vypnuto */ return s.executableWillLaunchAtLogin ?? s.openAtLogin; };
  const refreshLinux = () => { if (platform === 'linux' && tray && !test) try { tray.setContextMenu(Menu.buildFromTemplate(menu())); } catch {} };
  const setAtLogin = (v) => { if (!canLogin()) return; if (test) { pretend = !!v; return; } app.setLoginItemSettings({ openAtLogin: !!v, enabled: !!v, name: 'czek-ai', ...login() }); log('[pozadí] spuštění po přihlášení', v ? 'ANO' : 'ne'); refreshLinux(); };
  const menu = () => [
    { label: t('tray.open'), click: () => show() }, { label: status() || t('tray.idle'), enabled: false },
    ...(openSettings || openMonitor ? [{ type: 'separator' }, ...(openSettings ? [{ label: t('menu.settings'), click: () => show().then(() => openSettings()) }] : []), ...(openMonitor ? [{ label: t('menu.monitor'), click: () => openMonitor() }] : [])] : []),
    { type: 'separator' },
    ...(canLogin() ? [{ label: t('menu.startup'), type: 'checkbox', checked: atLogin(), click: (i) => setAtLogin(i.checked) }] : []),
    { label: t('tray.quit'), click: () => { stop(); const w = win(); if (w && !w.isDestroyed()) w.hide(); quit(); } },
  ];
  /** Ikona podle nastavení: vytvořit, nebo uklidit. */
  function sync() {
    if (!on()) { stop(); const w = win(); if (w && !w.isDestroyed() && !w.isVisible() && !startHidden) show(); return; }
    if (tray) return;
    if (test) { tray = { destroy() {}, setToolTip() {} }; return; }
    try { tray = new Tray(icon()); tray.setToolTip(tip); tray.on('click', () => show()); tray.on('right-click', () => tray?.popUpContextMenu(Menu.buildFromTemplate(menu()))); if (platform === 'linux') tray.setContextMenu(Menu.buildFromTemplate(menu())); } catch (e) { tray = null; log('[pozadí] ikona u hodin nejde vytvořit', e.message); }
  }
  const stop = () => { try { tray?.destroy(); } catch {} tray = null; };
  /** Poprvé říct, kam appka zmizela. */
  function tell() {
    if (settings().backgroundTold) return; settings().backgroundTold = true; save(); if (test || !Notification.isSupported()) return;
    const n = new Notification({ title: t('tray.toldTitle'), body: t('tray.told') }); n.on('click', () => show()); n.show(); tell.last = n; // odkaz, ať ho neuklidí garbage collector
  }
  function attach(w) {
    sync();
    w.on('close', (e) => { if (quitting() || !on() || !tray) return; e.preventDefault(); w.hide(); log('[pozadí] okno zavřené, appka běží dál u hodin'); tell(); });
    // okno běží naplno i schované (backgroundThrottling: false v main.js): fronta zpráv se posílá z něj
    if (startHidden && on()) log('[pozadí] start bez okna, appka čeká u hodin');
  }
  return { on, wanted, attach, sync, stop, show, menu, atLogin, setAtLogin, canLogin, hiddenStart: () => startHidden && on(), reveal: () => { startHidden = false; },
    set(v) { settings().background = !!v; save(); log('[pozadí] běh po zavření okna', v ? 'ANO' : 'ne'); sync(); },
    tip(text) { if (text === tip) return; tip = text; try { tray?.setToolTip(String(text).slice(0, 120)); } catch {} refreshLinux(); } };
}
module.exports = { createBackground, ARG };
