'use strict';
// Prohlížeč czek-ai (hlavní proces): jedna stránka = Electron WebContentsView s vlastním trvalým profilem
// (persist:czek-browser, odděleně od okna OpenCode a klíčů). Když je panel v okně OpenCode otevřený, view je v něm
// (uživatel vidí a může klikat sám); jinak je ve skrytém okně (ověřeno 9. 12.: odpojený view nekreslí → bez
// screenshotu). Agent ji ovládá nástroji browser/browser_js (src/guard/browser.mjs) přes race proxy
// POST /czek/browser/<akce> → call(). Jádro akcí: src/browserCdp.js.
const path = require('path');
const { app, BrowserWindow, WebContentsView, session, ipcMain, clipboard } = require('electron');
const { BrowserSession } = require('./browserCdp');
const { layout, createPreview } = require('./browserPreview');
const { resolveApp, htmlDragAllowed, tauriDir, RunningApp, AppPage, listPages } = require('./browserApp');

const PARTITION = 'persist:czek-browser';
const IDLE_MS = 30 * 60 * 1000;
const HANDOFF_MS = 15 * 60 * 1000;

// Google přihlášení ve vestavěném prohlížeči odmítá („tento prohlížeč nemá dostatečné zabezpečení“) → patří do
// systémového prohlížeče. UA ani nic jiného neobcházíme.
const isGoogleLogin = (url) => /^https:\/\/accounts\.google\.com\/(o\/oauth2|v3\/signin|signin|AccountChooser|InteractiveLogin)/i.test(String(url));

// UA jako běžné Chromium stejné verze (bez tokenů Electron/ a názvu appky) – stránka vidí, co skutečně je.
function chromeUA() {
  const major = String(process.versions.chrome || '150').split('.')[0];
  const plat = process.platform === 'win32' ? 'Windows NT 10.0; Win64; x64' : process.platform === 'darwin' ? 'Macintosh; Intel Mac OS X 10_15_7' : 'X11; Linux x86_64';
  return { major, ua: `Mozilla/5.0 (${plat}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36` };
}
function uaMetadata(major) {
  return {
    brands: [{ brand: 'Chromium', version: major }, { brand: 'Not.A/Brand', version: '99' }],
    fullVersionList: [{ brand: 'Chromium', version: process.versions.chrome || major + '.0.0.0' }, { brand: 'Not.A/Brand', version: '99.0.0.0' }],
    fullVersion: process.versions.chrome || major + '.0.0.0',
    platform: process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'macOS' : 'Linux',
    platformVersion: process.platform === 'win32' ? '15.0.0' : '', architecture: 'x86', bitness: '64', model: '', mobile: false, wow64: false,
  };
}
function acceptLanguages() {
  const loc = (app.getLocale && app.getLocale()) || 'en-US';
  const base = loc.split('-')[0];
  return [...new Set([loc, base, 'en-US', 'en'])].map((l, i) => (i ? `${l};q=${(1 - i * 0.1).toFixed(1)}` : l)).join(',');
}

/** @param {{ settings: () => object, log?: Function, ocWin: () => Electron.BrowserWindow|null, openExternal?: (url: string) => any }} o */
function initBrowser(o) {
  const log = o.log || (() => {});
  let host = null; let view = null; let sess = null; let ready = null;
  let panel = { open: false, rect: null };
  let preview = null;
  let queue = Promise.resolve();
  let idleTimer = null; let frTimer = null; let handoff = null; let lastShowAt = 0;
  let desk = null; // okno desktopové appky: { run, sess, port, key, dir }; když je, akce bez url jdou do něj

  const ses = () => {
    const s = session.fromPartition(PARTITION);
    if (!s.__czekInit) {
      s.__czekInit = true;
      const { ua } = chromeUA();
      s.setUserAgent(ua, acceptLanguages());
      s.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'clipboard-sanitized-write' || perm === 'fullscreen'));
      s.setPermissionCheckHandler((_wc, perm) => perm === 'clipboard-sanitized-write' || perm === 'fullscreen');
      s.on('will-download', (e, item) => { log('[prohlížeč] stahování zablokováno', item.getURL().slice(0, 160)); e.preventDefault(); });
    }
    return s;
  };

  // Stránka šablony na framer.com/marketplace: odkaz Remix (zdarma), náhled a cena (placená) pro proužek Framer v panelu
  let frInfo = { url: '' };
  const FR_JS = `(() => { const a = [...document.querySelectorAll('a')]; const rem = a.find((x) => /duplicateType=siteTemplate|framer\\.link\\//.test(x.href) && /remix|free|zdarma/i.test(x.textContent)); const pre = a.find((x) => /preview|náhled/i.test(x.textContent) && /^https:/.test(x.href)); const buy = a.concat([...document.querySelectorAll('button')]).find((x) => /\\b(buy|purchase|koupit)\\b/i.test(x.textContent)); const price = buy ? ((buy.textContent.match(/[$€]\\s?\\d+[.,]?\\d*/) || [])[0] || 'paid') : ''; return { remix: rem ? rem.href : '', preview: pre ? pre.href : '', price: rem ? '' : price }; })()`;
  const frScan = async (wc) => {
    if (!wc || wc.isDestroyed()) return;
    const u = wc.getURL();
    if (!/^https:\/\/(www\.)?framer\.com\/marketplace\/templates\/[^/?#]+/i.test(u)) return;
    try { const r = await wc.executeJavaScript(FR_JS, false); frInfo = { url: u, ...r }; pushState(); } catch {}
  };
  const sendOc = (ch, data) => { const w = o.ocWin(); if (w && !w.isDestroyed()) w.webContents.send(ch, data); };
  const state = () => ({ framer: view && !view.webContents.isDestroyed() && frInfo.url === view.webContents.getURL() ? frInfo : null, url: view && !view.webContents.isDestroyed() ? view.webContents.getURL() : '', title: view && !view.webContents.isDestroyed() ? view.webContents.getTitle() : '', loading: !!(view && !view.webContents.isDestroyed() && view.webContents.isLoading()), handoff: handoff ? handoff.reason : null });
  const pushState = () => sendOc('br:state', state());

  function placeView() {
    if (!view) return;
    const w = o.ocWin();
    const target = panel.open && panel.rect && w && !w.isDestroyed() ? w : host;
    if (!target || target.isDestroyed()) return;
    const parentOf = view.__parent;
    if (parentOf !== target) {
      try { if (parentOf && !parentOf.isDestroyed()) parentOf.contentView.removeChildView(view); } catch {}
      target.contentView.addChildView(view);
      view.__parent = target;
    }
    if (target === host) {
      preview?.cancel(); preview?.change(null);
      view.setBounds({ x: 0, y: 0, width: 1280, height: 800 });
    } else {
      const { bounds, metrics } = layout(panel.rect, w.webContents.getZoomFactor() || 1);
      view.setBounds(bounds); preview?.change(metrics);
    }
  }

  // Uživatel v panelu klikl na „přihlásit Googlem“: stránku, ze které šel, otevřeme v jeho prohlížeči (samotná
  // Google adresa je svázaná s cookies panelu, jinde by nedoběhla). Jen s otevřeným panelem – agentovi v pozadí
  // nic neotvíráme.
  let externalAt = 0;
  function googleOut(url) {
    if (!isGoogleLogin(url) || !panel.open || !o.openExternal) return false;
    if (Date.now() - externalAt > 10000) {
      externalAt = Date.now();
      const from = view?.webContents.getURL() || '';
      // Framer: otevřít jeho přihlašovací stránku by panel nepřihlásilo. Rovnou přihlášení účtu, které si appka převezme.
      if (/^https:\/\/([\w-]+\.)?framer\.com\//i.test(from)) {
        log('[prohlížeč] Google přihlášení na Frameru → přihlášení Framer účtu');
        sendOc('br:framer-login');
        return true;
      }
      const target = /^https?:/i.test(from) && !isGoogleLogin(from) ? from : url;
      log('[prohlížeč] Google přihlášení → systémový prohlížeč', target.slice(0, 120));
      o.openExternal(target);
      sendOc('br:external');
    }
    return true;
  }

  async function ensure() {
    if (ready) return ready;
    ready = (async () => {
      host = new BrowserWindow({ show: false, width: 1280, height: 800, skipTaskbar: true, title: 'czek-ai browser', webPreferences: { sandbox: true } });
      host.on('closed', () => { host = null; });
      view = new WebContentsView({ webPreferences: { session: ses(), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, webSecurity: true, spellcheck: false } });
      const wc = view.webContents;
      wc.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url) && !googleOut(url)) setImmediate(() => wc.loadURL(url).catch(() => {})); return { action: 'deny' }; });
      wc.on('will-navigate', (e, url) => { if (!/^(https?:|about:blank|data:)/i.test(url)) { e.preventDefault(); log('[prohlížeč] navigace zablokována', url.slice(0, 120)); } else if (googleOut(url)) e.preventDefault(); });
      wc.on('will-redirect', (e, url, _inPlace, isMainFrame) => { if (!/^https?:/i.test(url) || (isMainFrame && googleOut(url))) e.preventDefault(); });
      for (const ev of ['did-navigate', 'did-navigate-in-page', 'page-title-updated', 'did-stop-loading', 'did-start-loading']) wc.on(ev, pushState);
      wc.on('did-stop-loading', () => { frScan(wc); clearTimeout(frTimer); frTimer = setTimeout(() => frScan(wc), 2500); frTimer.unref?.(); }); // Framer dokresluje tlačítka až po hydrataci
      wc.on('render-process-gone', (_e, d) => { log('[prohlížeč] stránka spadla', d.reason); destroy(); });
      placeView();
      await wc.loadURL('about:blank');
      const s = new BrowserSession({
        wc, log,
        fetchText: async (u) => { const r = await ses().fetch(u, { signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); },
        cookies: (url) => ses().cookies.get({ url }),
      });
      await s.attach();
      const { major, ua } = chromeUA();
      await s.send('Emulation.setUserAgentOverride', { userAgent: ua, acceptLanguage: acceptLanguages(), platform: process.platform === 'win32' ? 'Win32' : process.platform === 'darwin' ? 'MacIntel' : 'Linux x86_64', userAgentMetadata: uaMetadata(major) }).catch((e) => log('[prohlížeč] UA override selhal', e.message));
      sess = s;
      preview = createPreview(s, sendOc);
      placeView();
      log('[prohlížeč] připraven', ua);
      return s;
    })().catch((e) => { ready = null; destroy(); throw e; });
    return ready;
  }

  function destroy() {
    clearTimeout(idleTimer); clearTimeout(frTimer); idleTimer = null; frTimer = null;
    preview?.cancel(); preview = null;
    try { if (view && !view.webContents.isDestroyed()) { try { view.webContents.debugger.detach(); } catch {} view.webContents.close(); } } catch {}
    try { if (host && !host.isDestroyed()) host.destroy(); } catch {}
    view = null; host = null; sess = null; ready = null;
    if (handoff) { handoff.done('closed'); handoff = null; }
    pushState();
  }

  // Skryté okno nesmí držet appku naživu: zůstane-li samo, zavře se (window-all-closed v main.js pak proběhne).
  app.on('browser-window-created', (_e, w) => w.on('closed', () => setImmediate(() => {
    if (!host || host.isDestroyed()) return;
    if (!BrowserWindow.getAllWindows().some((x) => x !== host && !x.isDestroyed())) destroy();
  })));

  function showPanel() {
    const w = o.ocWin();
    if (!w || w.isDestroyed() || process.env.ZDARMA_HIDDEN && process.env.CZEK_BROWSER_PANEL !== '1') return false;
    sendOc('br:show', state());
    lastShowAt = Date.now();
    return true;
  }

  ipcMain.on('br:rect', (e, r) => {
    const w = o.ocWin(); if (!w || e.sender !== w.webContents) return;
    const wasOpen = panel.open;
    panel = { open: !!r?.open, rect: r?.open ? { x: +r.x || 0, y: +r.y || 0, w: +r.w || 0, h: +r.h || 0, device: r.device, rotated: r.rotated === true } : null };
    placeView();
    // zavřený panel nesmí držet fokus (stránka v něm by dál dostávala klávesy místo promptu OpenCode)
    if (wasOpen && !panel.open && view && !view.webContents.isDestroyed() && view.webContents.isFocused()) w.webContents.focus();
  });
  ipcMain.on('br:pick', (e, token) => {
    const w = o.ocWin();
    if (!w || e.sender !== w.webContents || typeof token !== 'string' || token.length > 64) return;
    if (!panel.open || !preview || handoff) { sendOc('br:selection', { token, error: true }); return; }
    preview.pick(token);
  });
  ipcMain.handle('br:state', (e) => { const w = o.ocWin(); return w && e.sender === w.webContents ? state() : null; });
  ipcMain.on('br:done', (e) => { const w = o.ocWin(); if (!w || e.sender !== w.webContents) return; if (handoff) { handoff.done('done'); handoff = null; pushState(); } });
  // „Vložit odkaz z e-mailu“: přihlašovací odkaz z pošty otevřít v panelu (jen na klik uživatele)
  ipcMain.handle('br:paste', async (e) => {
    const w = o.ocWin(); if (!w || e.sender !== w.webContents) return false;
    const u = String((o.readClipboard || (() => clipboard.readText()))() || '').trim();
    if (!/^https:\/\/\S+$/i.test(u)) return false;
    const s = await ensure(); s.wc.loadURL(u).catch((err) => log('[prohlížeč] vložený odkaz', err.message));
    return true;
  });
  ipcMain.on('br:nav', async (e, cmd) => {
    const w = o.ocWin(); if (!w || e.sender !== w.webContents) return;
    try {
      const s = await ensure(); const wc = s.wc;
      if (cmd?.type === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
      else if (cmd?.type === 'reload') wc.reload();
      else if (cmd?.type === 'url' && /^https?:\/\//i.test(String(cmd.url || ''))) await wc.loadURL(String(cmd.url));
    } catch (err) { log('[prohlížeč] navigace z panelu selhala', err.message); }
  });

  function bump() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { if (!panel.open && !handoff) { log('[prohlížeč] nečinnost 30 min → zavřen (cookies zůstávají)'); destroy(); } }, IDLE_MS);
    idleTimer.unref?.();
  }

  async function doHandoff(body) {
    const reason = String(body.reason || 'Please finish the step on the page (verification, cookie consent or login), then click “Done, continue”.').slice(0, 300);
    const s = await ensure();
    if (!showPanel()) return { failed: true, text: 'Handoff is not possible: no visible czek-ai window (hidden/test mode). Report the blocker to the user instead.' };
    preview?.cancel();
    if (handoff) handoff.done('replaced');
    const outcome = await new Promise((res) => { const t = setTimeout(() => res('timeout'), HANDOFF_MS); handoff = { reason, done: (x) => { clearTimeout(t); res(x); } }; pushState(); });
    handoff = null; pushState();
    if (outcome === 'timeout') return { failed: true, text: 'The user did not finish within 15 minutes. Stop using the browser for this site and report the blocker.' };
    if (outcome !== 'done') return { failed: true, text: `Handoff ended (${outcome}).` };
    const prot = await s.protection();
    const snap = await s.snapshot({}).catch((e) => ({ text: 'snapshot failed: ' + e.message }));
    return { text: `The user says the step is done. Now on ${s.wc.getURL()}${prot.blocked ? ` – STILL BLOCKED (${prot.blocked}); report it` : ''}.\n${snap.text}` };
  }

  // ------------------------------------------------ desktopová appka (src/browserApp.js)
  const APP_IDLE_MS = 10 * 60e3; let appTimer = null; let appGone = ''; // zavřeno pro nečinnost → říct to při další akci
  const touchApp = () => { clearTimeout(appTimer); if (desk) { appTimer = setTimeout(() => { const n = closeApp(); if (n) appGone = n; }, APP_IDLE_MS); appTimer.unref?.(); } };
  function closeApp() { clearTimeout(appTimer); appGone = ''; if (!desk) return ''; const n = desk.run.spec.name; const d = desk; desk = null; try { d.sess?.wc.close(); } catch {} d.run.kill(); log('[prohlížeč] appka zavřena', n); return n; }
  app.on('will-quit', closeApp);

  async function attachApp(filter) {
    const { run, dir } = desk;
    let pages = [];
    for (let i = 0; i < 40 && !pages.length; i++) { pages = await listPages(desk.port.port).catch(() => []); if (!pages.length || pages.every((p) => p.url === 'about:blank') && i < 20) { if (i < 39) pages = []; await new Promise((r) => setTimeout(r, 250)); } }
    if (!pages.length) throw new Error('the app runs but shows no window with a page');
    const f = String(filter || '').toLowerCase();
    const t = f ? pages.find((p) => (p.title + ' ' + p.url).toLowerCase().includes(f)) : pages.find((p) => p.url !== 'about:blank') || pages[0];
    if (!t) throw new Error(`no window matches "${filter}". Windows: ${pages.map((p) => `"${p.title}" ${p.url}`).join(' | ')}`);
    try { desk.sess?.wc.close(); } catch {}
    const wc = new AppPage(t); await wc.connect();
    const s = new BrowserSession({ wc, log }); await s.attach();
    await s.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {}); // uživatel mezitím píše jinde
    await s.send('Runtime.enable').catch(() => {}); await s.send('Log.enable').catch(() => {});
    s.html5DragNote = () => {
      const td = run.spec.tauri || (run.spec.engine === 'webview2' && dir && [dir, path.dirname(run.spec.file), path.resolve(run.spec.file, '../../../..')].map(tauriDir).find(Boolean));
      return td && !htmlDragAllowed(td) ? ' WARNING: this does NOT work for the user. Tauri on Windows replaces the WebView2 drop handler, so HTML5 drag and drop never fires with a real mouse unless the window in tauri.conf.json has "dragDropEnabled": false. Set that, or (better for reordering) use pointer events.' : '';
    };
    desk.sess = s;
    return { s, others: pages.filter((p) => p !== t) };
  }

  async function openApp(body) {
    const spec = resolveApp(body.app, body.dir);
    // kept: nic se nezavřelo, dřív otevřená appka běží dál (plugin ji musí před buildem umět uvolnit)
    if (spec.error) return { failed: true, kept: true, text: 'browser open failed: ' + spec.error };
    const key = spec.kind + ':' + (spec.kind === 'exe' ? spec.file : spec.cwd).toLowerCase();
    const again = desk && desk.key === key && !desk.run.exit;
    // znovu spustit i tutéž appku: mezitím mohl vzniknout nový build. Jen `tauri dev` se obnovuje sám; url = přepnout okno.
    if (!again || !(spec.kind === 'dev' && spec.engine === 'webview2') && !body.url) { closeApp(); desk = { run: new RunningApp(spec, { log, hidden: !!process.env.ZDARMA_HIDDEN }), key, dir: body.dir, port: null, sess: null }; }
    const t0 = Date.now(); const { run } = desk;
    if (!desk.port) {
      const p = await run.port();
      if (p.failed) {
        const out = run.tail();
        if (p.failed === 'still compiling') return { failed: true, text: `${spec.name} is still compiling after ${Math.round((Date.now() - t0) / 1000)} s (the first development build takes a few minutes, later ones seconds). It keeps going: call the same browser open again.\noutput:\n${out}` };
        closeApp();
        return { failed: true, text: `browser open failed: ${spec.name}: ${p.failed}.${out ? `\noutput:\n${out}` : ''}` };
      }
      desk.port = p;
    }
    const { s, others } = await attachApp(body.url);
    log('[prohlížeč] napojeno na appku', spec.name, spec.engine, spec.kind, Date.now() - t0 + ' ms');
    const live = spec.kind !== 'dev' ? 'This is the built .exe: after a change rebuild it and open it again. For quick checks pass the project folder instead (no release build needed).'
      : spec.engine === 'webview2' ? 'Development mode: changes in the HTML/CSS/JS show up by themselves within a second and Rust changes recompile and restart the window. Do not make a release build to check a change; build once at the end.'
        : 'Started from the source: after a change call the same browser open again (it restarts the app).';
    touchApp();
    const r = await s.openApp({ dir: body.dir, name: spec.name, head: `Opened the desktop app ${spec.name} (${spec.engine === 'electron' ? 'Electron, own temporary user data, so it starts as if for the first time' : 'WebView2, own temporary localStorage and cookies, so it starts as if for the first time; files that its Rust or native code writes are the real ones of the user'}), window "${s.wc.getTitle()}", ${Date.now() - t0} ms.\n${live}` });
    if (others.length) r.text += `\nother windows: ${others.slice(0, 6).map((p) => `"${p.title}" ${p.url.slice(0, 80)}`).join(' | ')} (switch: browser open app=… url="part of title or address")`;
    return r;
  }

  /** Relace okna appky; po restartu (změna v Rustu, reload Electronu) se napojí znovu. */
  async function appSession() {
    if (!desk.sess.wc.isDestroyed()) return { s: desk.sess, note: '' };
    const p = await desk.run.port({ not: desk.port.id, ms: 120000 });
    if (p.failed) { const out = desk.run.tail(); const n = desk.run.exit ? closeApp() : desk.run.spec.name; throw new Error(`the window of ${n} is gone (${p.failed}). Fix the cause and open it again.${out ? '\noutput:\n' + out : ''}`); }
    desk.port = p;
    const { s } = await attachApp();
    s.app = true; s.setDir(desk.dir, 'http://app-' + desk.run.spec.name.replace(/[^\w.-]+/g, '-'));
    await s.settle(4000, 500);
    return { s, note: 'The app restarted after your change; this is the new window, old refs are gone.\n' };
  }

  const BR = {
    open: (s, b) => { const r = s.open(b); if (o.settings().browserAutoShow !== false && Date.now() - lastShowAt > 60000 && !panel.open) showPanel(); return r; },
    snapshot: (s, b) => s.snapshot(b), act: (s, b) => s.act(b), shot: (s, b) => s.shot(b),
    console: (s, b) => s.consoleText(b), network: (s, b) => s.network(b), storage: (s) => s.storage(),
    eval: (s, b) => s.evaluate(b), cache: (s, b) => s.cache(b), design: (s, b) => s.design(b),
    scripts: (s, b) => s.jsScripts(b), source: (s, b) => s.jsSource(b), search: (s, b) => s.jsSearch(b),
    listeners: (s, b) => s.jsListeners(b), framework: (s) => s.jsFramework(), break: (s, b) => s.jsBreak(b),
    paused: (s) => s.jsPaused(), step: (s, b) => s.jsStep(b), resume: (s) => s.jsResume(), js_eval: (s, b) => s.jsEval(b),
  };

  /** Akce od nástroje (race proxy). Jedna po druhé – stránka je jedna. */
  function call(action, body = {}) {
    if (action === 'render_check') return require('./htmlAudit').audit(body.html);
    const run = async () => {
      // volající mezitím vypršel (fronta stála, např. na handoffu): klik nebo psaní se nesmí provést dodatečně.
      // app_release se provede i pozdě, jinak by .exe zůstal běžet a držel soubor.
      if (body.deadline && Date.now() > body.deadline && action !== 'app_release') return { failed: true, text: `${action} not run: the browser was busy and the caller stopped waiting.` };
      bump();
      if (action === 'app_release') { if (desk?.run.spec.kind === 'exe') closeApp(); return { text: '' }; } // před buildem: běžící .exe by zamklo soubor
      if (action === 'open' && body.app != null) return openApp(body);
      if (action === 'open' && body.url) closeApp();
      if (desk && action === 'close') return { text: `Desktop app ${closeApp()} closed.` };
      if (appGone && !desk && BR[action] && action !== 'open') { const n = appGone; appGone = ''; return { failed: true, text: `The desktop app ${n} was closed after 10 minutes without use. Open it again with browser open app=….` }; }
      // appka se ještě sestavuje nebo okno neotevřela: akce nesmí spadnout na webovou stránku pod ní
      if (desk && !desk.sess && BR[action] && action !== 'open') return { failed: true, text: `${action} NOT done: the desktop app ${desk.run.spec.name} has no open window yet (still compiling?). Call the same browser open app=… again.` };
      if (desk?.sess && BR[action]) { touchApp(); const { s, note } = await appSession(); const r = await BR[action](s, body); return note ? { ...r, text: note + r.text } : r; }
      if (action === 'close') { destroy(); return { text: 'Browser closed (cookies and logins stay in its profile; browser reset clears them).' }; }
      if (action === 'reset') { destroy(); await ses().clearStorageData(); await ses().clearCache(); return { text: 'Browser reset: cookies, storage and cache cleared.' }; }
      if (action === 'handoff') return doHandoff(body);
      if (action === 'status') return { text: view ? `open: ${state().url} "${state().title}"; panel: ${view.__parent && view.__parent !== host ? 'shown in the czek-ai window' : 'hidden'}` : 'browser not started' };
      const fn = BR[action];
      if (!fn) throw new Error('unknown action ' + action);
      const s = await ensure();
      if (body.dir && !s.dir && action !== 'open') s.setDir(body.dir, s.wc.getURL());
      if (!['open'].includes(action) && /^about:blank/.test(s.wc.getURL()) && !['resume', 'paused'].includes(action)) return { failed: true, text: 'No page is open. Start with browser open url="https://…".' };
      if (action === 'open' && panel.rect?.device) {
        // A new agent navigation specifies its own device, including mobile:true.
        panel.rect.device = ''; placeView(); sendOc('br:previewreset');
      }
      return preview ? preview.during(() => fn(s, body)) : fn(s, body);
    };
    const p = queue.then(run, run);
    queue = p.catch(() => {});
    return p;
  }

  return { call, destroy, closeApp, showPanel, state, ensure, get session() { return sess; } };
}

module.exports = { initBrowser, chromeUA, isGoogleLogin, PARTITION };
