'use strict';

const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { BrowserWindow, WebContentsView, dialog, ipcMain, nativeTheme, shell, session } = require('electron');
const { installed, prepare, release } = require('./runtime');
const { StudioServer, configure, key } = require('./server');
const { chatText, studioText, addToDraft } = require('./transfer');

const page = path.join(__dirname, 'index.html');
const toolbar = pathToFileURL(page).href;
const hidden = !!process.env.ZDARMA_HIDDEN;
const routes = new Map([
  ['pull-requests', '/pull-requests'], ['workflows', '/workflows'],
  ...['providers', 'access', 'scheduled-tasks'].map(name => [name, '/settings/' + name]),
]);
function local(url, origin) {
  try { return new URL(url).origin === origin; } catch { return false; }
}
function outside(url) {
  if (hidden) return;
  try {
    const u = new URL(url);
    if (['https:', 'http:'].includes(u.protocol) && !u.username && !u.password) shell.openExternal(u.href).catch(() => {});
  } catch {}
}
function guardSession(ses, origin) {
  const allows = (wc, permission, url) => local(url, origin) && local(wc?.getURL(), origin) &&
    ['fullscreen', 'clipboard-sanitized-write', 'notifications'].includes(permission);
  ses.setPermissionCheckHandler((wc, permission, url) => allows(wc, permission, url));
  ses.setPermissionRequestHandler((wc, permission, callback, details) => callback(allows(wc, permission, details.requestingUrl)));
  // Cookies are host scoped, not port scoped. Never send the Studio cookie to a project's dev server.
  ses.webRequest.onBeforeSendHeaders((details, done) => {
    const headers = details.requestHeaders;
    if (!local(details.url.replace(/^ws:/, 'http:'), origin)) {
      for (const name of Object.keys(headers)) if (name.toLowerCase() === 'cookie')
        headers[name] = headers[name].split(/;\s*/).filter(x => !/^t3_session_\d+=/.test(x)).join('; ');
    }
    done({ requestHeaders: headers });
  });
}
function threadId(url, envId) {
  try {
    const parts = new URL(url).pathname.split('/').map(decodeURIComponent);
    if (parts[1] === envId && parts.length === 3 && parts[2]) return parts[2];
  } catch {}
  return null;
}

function createStudio({ root, chat, target, en, log }) {
  const binRoot = path.join(root, 'bin'), build = release();
  let win, view, server, controller, opening, context, transfer, timer, polling = false;
  let phase = 'offer', error = '', percent = 0, pendingThread, busy = false;
  let rows = [];
  const alive = () => win && !win.isDestroyed();
  const client = () => view && !view.webContents.isDestroyed() ? view.webContents : null;
  const tell = () => {
    if (alive()) win.webContents.send('studio:state', { phase, percent, error, build, en: en(), transfer: !!transfer,
      installed: !!installed(binRoot), project: context?.dir && path.basename(context.dir), dir: context?.dir });
  };
  function render(next, reason = '', progress = 0) {
    phase = next; error = reason; percent = progress;
    if (client()) view.setVisible(phase === 'ready' && !transfer);
    tell();
  }
  function focus(w) {
    if (!w || w.isDestroyed() || hidden) return;
    if (w.isMinimized()) w.restore();
    w.show(); w.focus();
  }
  function back() {
    focus(chat());
    if (alive()) win.hide();
  }
  function shortcut(e, input) {
    if (input.type !== 'keyDown' || !input.control || !input.shift || input.alt || input.code !== 'KeyJ') return;
    e.preventDefault(); back();
  }
  function bounds() {
    if (!alive() || !client()) return;
    const [width, height] = win.getContentSize();
    const top = Math.round(44 * win.webContents.getZoomFactor());
    view.setBounds({ x: 0, y: top, width, height: Math.max(0, height - top) });
  }
  function publish() {
    const w = chat();
    if (w && !w.isDestroyed()) w.webContents.send('oc:studio-threads', rows);
  }
  async function poll() {
    if (!server?.cookie || polling) return;
    polling = true;
    const active = server;
    try {
      const [projects, threads] = await Promise.all([active.projects(), active.threads()]);
      if (active !== server) return;
      const dirs = new Map(projects.map(p => [p.id, p.workspaceRoot]));
      const next = threads.map(t => ({
        id: t.id, title: t.title || 'Studio', directory: t.worktreePath || dirs.get(t.projectId) || '',
        state: t.pendingRuntimeRequest ? 'waiting' : t.activeRunId ? 'running' : t.status === 'failed' ? 'error' : '',
      })).slice(0, 250);
      if (JSON.stringify(next) !== JSON.stringify(rows)) { rows = next; publish(); }
      busy = threads.some(t => t.activeRunId || t.pendingRuntimeRequest);
    } catch { /* a transient API restart must not close a running task */ }
    finally { polling = false; }
  }
  function detach() {
    if (view && alive()) win.contentView.removeChildView(view);
    const wc = client();
    view = null;
    if (wc) wc.close();
  }
  function shutdown() {
    controller?.abort();
    clearInterval(timer); timer = null;
    detach();
    const s = server; server = null;
    s?.stop();
    transfer = null; busy = false; rows = []; publish();
  }
  function close() {
    shutdown();
    if (alive()) win.destroy();
    win = null;
  }
  function createWindow() {
    const w = win = new BrowserWindow({
      width: 1440, height: 940, minWidth: 700, minHeight: 470, show: false, title: 'czek-ai · Studio',
      icon: path.join(__dirname, '..', 'renderer', 'icon.png'),
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#191a1c' : '#fbfbfa',
      webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    });
    w.setMenu(null);
    w.on('resize', bounds);
    w.webContents.on('will-navigate', e => e.preventDefault());
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('before-input-event', shortcut);
    w.webContents.on('zoom-changed', () => setImmediate(bounds));
    w.on('close', e => {
      // The toolbar's back button and X leave any running agents and unsent drafts intact.
      if (server && phase === 'ready' && chat() && !chat().isDestroyed()) { e.preventDefault(); back(); }
    });
    w.on('closed', () => { if (w === win) { win = null; shutdown(); } });
    return w.loadFile(page);
  }
  async function attach(active) {
    const ses = session.fromPartition('persist:czek-studio');
    guardSession(ses, active.origin);
    await active.browserSession(ses);
    if (active !== server || !alive()) return;
    const v = view = new WebContentsView({ webPreferences: {
      session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
      webSecurity: true, allowRunningInsecureContent: false, webviewTag: false,
    } });
    win.contentView.addChildView(v);
    v.setVisible(false);
    bounds();
    const wc = v.webContents;
    wc.on('before-input-event', shortcut);
    wc.on('will-navigate', (event, url) => {
      if (!local(url, active.origin)) { event.preventDefault(); outside(url); }
    });
    wc.on('will-redirect', (event, url) => { if (!local(url, active.origin)) event.preventDefault(); });
    wc.setWindowOpenHandler(({ url }) => {
      if (local(url, active.origin)) wc.loadURL(url).catch(() => {});
      else outside(url);
      return { action: 'deny' };
    });
    wc.on('render-process-gone', () => {
      if (v !== view) return;
      detach(); render('error', 'view');
    });
    wc.on('did-navigate-in-page', () => {
      if (view === v && !transfer) poll();
    });
  }
  async function navigate(url) {
    const wc = client();
    if (!wc || !local(url, server.origin)) throw new Error('view');
    if (wc.getURL() !== url) {
      try { await wc.loadURL(url); }
      catch (e) { if (e.code !== 'ERR_ABORTED' || !local(wc.getURL(), server.origin)) throw new Error('view'); }
    }
    if (wc === client()) { render('ready'); wc.focus(); }
  }
  async function select(active, force) {
    const project = await active.project(context.dir);
    const threads = await active.threads();
    if (server !== active) return;
    const match = pendingThread ? threads.find(t => t.id === pendingThread) : threads.find(t => t.projectId === project.id);
    pendingThread = null;
    if (!client()) await attach(active);
    if (server !== active || !client()) return;
    if (force || !client().getURL()) await navigate(match ? active.url(match.id) : active.origin + '/');
    else { render('ready'); client().focus(); }
    if (!timer) { timer = setInterval(poll, 7500); timer.unref(); }
    poll();
  }
  async function launch(archive) {
    if (opening || !alive()) return;
    if (!context?.dir || !fs.existsSync(context.dir)) return render('error', 'project');
    if (!build) return render('error', 'platform');
    const task = controller = new AbortController();
    const { signal } = task;
    opening = (async () => {
      let unpacking = false;
      try {
        if (!server) {
          unpacking = !installed(binRoot);
          if (unpacking) render('download');
          const bin = await prepare(binRoot, { archive, signal, report: (p, value) => {
            if (!signal.aborted) render(p, '', value);
          } });
          signal.throwIfAborted(); unpacking = false;
          render('boot');
          const active = server = new StudioServer(path.join(root, 'profile'), () => {
            if (server === active) { shutdown(); render('error', 'server'); }
          });
          await active.start(bin, context.dir, context.oc);
        }
        signal.throwIfAborted();
        render('opening');
        await select(server, true);
      } catch (e) {
        if (signal.aborted) return;
        const reason = ['integrity','download','extract','settings','auth','identity','platform','timeout','opencode','offline','view','version'].includes(e.message)
          ? e.message : unpacking ? 'download' : 'server';
        log('[studio]', reason);
        if (!server?.envId) shutdown();
        render('error', reason);
      }
    })();
    try { await opening; } finally { opening = null; }
  }
  async function open(id) {
    if (id && !rows.some(t => t.id === id)) return;
    const selected = await target();
    if (!alive()) {
      context = selected;
      await createWindow();
    }
    if (!alive()) return;
    focus(win);
    if (opening) return;
    if (!selected) return render('error', 'project');
    const same = context?.dir && key(context.dir) === key(selected.dir);
    context = selected;
    if (id) pendingThread = id;
    if (same && !id && client() && phase === 'ready') { tell(); client().focus(); return; }
    transfer = null;
    if (!build) return render('error', 'platform');
    if (!installed(binRoot)) return render('offer');
    await launch();
  }
  async function action(name, value) {
    switch (name) {
      case 'init': tell(); return;
      case 'back': back(); return;
      case 'cancel':
        if (phase === 'opening' && server?.envId) { back(); return; }
        shutdown(); render('offer'); back(); return;
      case 'start':
        if (phase === 'offer' || phase === 'error') await launch();
        return;
      case 'file': {
        if (!build || opening || !['offer', 'error'].includes(phase)) return;
        const archive = hidden ? process.env.CZEK_STUDIO_ARCHIVE : (await dialog.showOpenDialog(win, {
          properties: ['openFile'], filters: [{ name: build.file, extensions: [build.file.split('.').pop()] }],
        })).filePaths[0];
        if (archive) await launch(archive);
        return;
      }
      case 'retry': if (phase === 'error') await open(); return;
    }
    if (phase !== 'ready' || !client() || !server) return false;
    if (name === 'route' && !transfer && routes.has(value)) return navigate(server.origin + routes.get(value));
    if (name === 'transfer' && !transfer) {
      const c = await target();
      if (!c || !client()) return false;
      transfer = { c, url: client().getURL() };
      render('ready'); return true;
    }
    if (!transfer) return false;
    if (name === 'dismiss') { transfer = null; render('ready'); client().focus(); return; }
    if (name === 'context') {
      const { c, url } = transfer;
      if (value === 'toStudio') return { text: await chatText(c, en()) };
      if (value === 'toChat') return { text: await studioText(server, threadId(url, server.envId), en()) };
    }
    if (name === 'insert' && ['toStudio','toChat'].includes(value?.direction)) {
      const snapshot = transfer;
      const dest = value.direction === 'toStudio', wc = dest ? client() : chat()?.webContents;
      const url = dest ? snapshot.url : snapshot.c.url;
      if (dest && !local(url, server.origin)) return false;
      if (dest) view.setVisible(true);
      try {
        const ok = await addToDraft(wc, value.text, dest, url);
        if (!ok || snapshot !== transfer) return false;
        transfer = null;
        render('ready');
        if (!dest) back();
        wc.focus(); return true;
      } finally { if (transfer && view) view.setVisible(false); }
    }
    return false;
  }
  function syncOpencode(oc) {
    if (server && oc) configure(path.join(root, 'profile'), oc, hidden).catch(() => {});
  }
  ipcMain.handle('studio:action', (e, name, value) => {
    if (!alive() || e.sender !== win.webContents || e.senderFrame !== e.sender.mainFrame || e.senderFrame.url !== toolbar) return false;
    return action(name, value).catch(() => false);
  });
  return { open, close, publish, syncOpencode, isBusy: () => busy };
}
module.exports = { createStudio };
