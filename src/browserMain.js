'use strict';
// Prohlížeč czek-ai (hlavní proces): jedna stránka = Electron WebContentsView s vlastním trvalým profilem
// (persist:czek-browser, odděleně od okna OpenCode a klíčů). Když je panel v okně OpenCode otevřený, view je v něm
// (uživatel vidí a může klikat sám); jinak je ve skrytém okně (ověřeno 9. 12.: odpojený view nekreslí → bez
// screenshotu). Agent ji ovládá nástroji browser/browser_js (src/guard/browser.mjs) přes race proxy
// POST /czek/browser/<akce> → call(). Jádro akcí: src/browserCdp.js.
const { app, BrowserWindow, WebContentsView, session, ipcMain, clipboard } = require('electron');
const { BrowserSession } = require('./browserCdp');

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
  let queue = Promise.resolve();
  let idleTimer = null; let handoff = null; let lastShowAt = 0;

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
    if (target === host) view.setBounds({ x: 0, y: 0, width: 1280, height: 800 });
    else {
      const z = w.webContents.getZoomFactor() || 1; const r = panel.rect;
      view.setBounds({ x: Math.round(r.x * z), y: Math.round(r.y * z), width: Math.max(50, Math.round(r.w * z)), height: Math.max(50, Math.round(r.h * z)) });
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
      wc.on('did-stop-loading', () => { frScan(wc); setTimeout(() => frScan(wc), 2500); }); // Framer dokresluje tlačítka až po hydrataci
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
      log('[prohlížeč] připraven', ua);
      return s;
    })().catch((e) => { ready = null; destroy(); throw e; });
    return ready;
  }

  function destroy() {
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
    panel = { open: !!r?.open, rect: r?.open ? { x: +r.x || 0, y: +r.y || 0, w: +r.w || 0, h: +r.h || 0 } : null };
    placeView();
    // zavřený panel nesmí držet fokus (stránka v něm by dál dostávala klávesy místo promptu OpenCode)
    if (wasOpen && !panel.open && view && !view.webContents.isDestroyed() && view.webContents.isFocused()) w.webContents.focus();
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
  }

  async function doHandoff(body) {
    const reason = String(body.reason || 'Please finish the step on the page (verification, cookie consent or login), then click “Done, continue”.').slice(0, 300);
    const s = await ensure();
    if (!showPanel()) return { text: 'Handoff is not possible: no visible czek-ai window (hidden/test mode). Report the blocker to the user instead.' };
    if (handoff) handoff.done('replaced');
    const outcome = await new Promise((res) => { const t = setTimeout(() => res('timeout'), HANDOFF_MS); handoff = { reason, done: (x) => { clearTimeout(t); res(x); } }; pushState(); });
    handoff = null; pushState();
    if (outcome === 'timeout') return { text: 'The user did not finish within 15 minutes. Stop using the browser for this site and report the blocker.' };
    if (outcome !== 'done') return { text: `Handoff ended (${outcome}).` };
    const prot = await s.protection();
    const snap = await s.snapshot({}).catch((e) => ({ text: 'snapshot failed: ' + e.message }));
    return { text: `The user says the step is done. Now on ${s.wc.getURL()}${prot.blocked ? ` – STILL BLOCKED (${prot.blocked}); report it` : ''}.\n${snap.text}` };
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
      bump();
      if (action === 'close') { destroy(); return { text: 'Browser closed (cookies and logins stay in its profile; browser reset clears them).' }; }
      if (action === 'reset') { destroy(); await ses().clearStorageData(); await ses().clearCache(); return { text: 'Browser reset: cookies, storage and cache cleared.' }; }
      if (action === 'handoff') return doHandoff(body);
      if (action === 'status') return { text: view ? `open: ${state().url} "${state().title}"; panel: ${view.__parent && view.__parent !== host ? 'shown in the czek-ai window' : 'hidden'}` : 'browser not started' };
      const fn = BR[action];
      if (!fn) throw new Error('unknown action ' + action);
      const s = await ensure();
      if (body.dir && !s.dir && action !== 'open') s.setDir(body.dir, s.wc.getURL());
      if (!['open'].includes(action) && /^about:blank/.test(s.wc.getURL()) && !['resume', 'paused'].includes(action)) return { text: 'No page is open. Start with browser open url="https://…".' };
      return fn(s, body);
    };
    const p = queue.then(run, run);
    queue = p.catch(() => {});
    return p;
  }

  return { call, destroy, showPanel, state, ensure, get session() { return sess; } };
}

module.exports = { initBrowser, chromeUA, isGoogleLogin, PARTITION };
