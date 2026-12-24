'use strict';
// Okno desktopové appky (Tauri/WebView2, Electron) pro nástroj browser: agent v něm kliká, táhne, píše a fotí stejně
// jako na webu. Chat uživatele 20.–23. 12. 2026: „záložky stále nejdou přesouvat“ 3×, protože model okno appky nikdy
// nevyzkoušel – posílal umělé události vlastním skriptem, nebo psal nástroji look „klikni na…“ (ten jen fotí). A kvůli
// každé změně vzhledu sestavoval celou appku (30 sestavení, 157 minut za 14 dní).
//
// Appka se kvůli tomu nijak neupravuje: ladicí port dostane jen toto jedno spuštění (proměnné WebView2, přepínače
// Electronu), port 0 = volný, skutečný je v souboru DevToolsActivePort. Webová data (localStorage, cookies; u Electronu
// celá složka userData) jsou v dočasné složce, takže se spuštění nepotká s kopií, kterou má uživatel otevřenou, a začíná
// jako poprvé. Soubory, které si Tauri appka píše sama z Rustu, oddělit nejde (složku bere z Windows, ne z prostředí). Ověřeno 24. 12. 2026 na skutečné Tauri appce.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { EventEmitter } = require('events');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };
const isDir = (f) => { try { return fs.statSync(f).isDirectory(); } catch { return false; } };
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } };
const FLAGS = '--disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-features=CalculateNativeWinOcclusion';

/** Složka s tauri.conf.json (projekt sám, nebo jeho src-tauri). */
function tauriDir(d) { return [path.join(d, 'src-tauri'), d].find((x) => ['tauri.conf.json', 'tauri.conf.json5', 'Tauri.toml'].some((f) => isFile(path.join(x, f)))) || null; }
function electronPkg(d) { const p = readJson(path.join(d, 'package.json')); return p && { ...p.dependencies, ...p.devDependencies }.electron ? p : null; }
const electronBin = (d) => {
  for (let x = d; ; x = path.dirname(x)) {
    const m = path.join(x, 'node_modules', 'electron');
    try { const f = path.join(m, 'dist', fs.readFileSync(path.join(m, 'path.txt'), 'utf8').trim()); if (isFile(f)) return f; } catch {}
    if (path.dirname(x) === x) return null;
  }
};

/** Co spustit: .exe, nebo složka projektu. → { kind, name, file, args, cwd, tauri? } nebo { error } */
function resolveApp(target, dir) {
  let t = String(target || '').trim().replace(/^["']|["']$/g, '');
  if (process.platform === 'win32') t = t.replace(/^\/([a-z])\//i, '$1:/'); // cesta z Git Bash
  t = path.resolve(dir || process.cwd(), t || '.');
  if (isFile(t)) {
    if (process.platform === 'win32' && !/\.exe$/i.test(t)) return { error: `${t} is not an .exe. Pass the built .exe or the project folder.` };
    const res = path.join(path.dirname(t), 'resources');
    return { kind: 'exe', engine: ['app.asar', 'app', 'default_app.asar'].some((f) => fs.existsSync(path.join(res, f))) ? 'electron' : 'webview2', name: path.basename(t).replace(/\.exe$/i, ''), file: t, args: [], cwd: path.dirname(t) };
  }
  if (!isDir(t)) return { error: `${t} does not exist. Pass the project folder (Tauri or Electron) or the full path of the built .exe.` };
  let root = t;
  const known = (d) => tauriDir(d) || electronPkg(d);
  if (path.basename(root) === 'src-tauri') root = path.dirname(root);
  if (!known(root)) {
    let subs = []; try { subs = fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory() && !/^(node_modules|target|dist|\..*)$/.test(e.name)).map((e) => path.join(root, e.name)).filter(known); } catch {}
    if (subs.length !== 1) return { error: `${root} is not a Tauri or Electron project${subs.length ? `; pass one of: ${subs.slice(0, 8).map((d) => path.basename(d)).join(', ')}` : ''}. Pass the project folder or the full path of the built .exe.` };
    root = subs[0];
  }
  const td = tauriDir(root);
  if (td) {
    if (process.platform !== 'win32') return { error: 'Driving a Tauri window works only on Windows (WebView2). Use look here.' };
    const cli = [root, td].map((d) => path.join(d, 'node_modules', '@tauri-apps', 'cli', 'tauri.js')).find(isFile);
    return { kind: 'dev', engine: 'webview2', name: path.basename(root), tauri: td, cwd: root, ...(cli ? { file: 'node', args: [cli, 'dev'] } : { file: 'cargo', args: ['tauri', 'dev'] }) };
  }
  const pkg = electronPkg(root); const bin = electronBin(root);
  if (pkg.name === 'czek-ai') return { error: 'czek-ai cannot open its own source: the second copy would rewrite the OpenCode configuration of the running one. Use its tests with a temporary profile (CLAUDE.md, node test/app-replica.js).' };
  if (!bin) return { error: `Electron is not installed in ${root}. Run npm install there first.` };
  const main = path.resolve(root, pkg.main || 'index.js');
  if (![main, main + '.js', path.join(main, 'index.js')].some(isFile)) return { error: `${path.relative(root, main)} (package.json main) does not exist yet. Build the main process first (see the scripts in package.json), or pass the built .exe.` };
  return { kind: 'dev', engine: 'electron', name: path.basename(root), file: bin, args: ['.'], cwd: root };
}

/** Je v tauri.conf.json u některého okna povolené přetahování HTML5? */
function htmlDragAllowed(td) { try { return /["']?(?:dragDropEnabled|drag-drop-enabled)["']?\s*[:=]\s*false/.test(['tauri.conf.json', 'tauri.conf.json5', 'Tauri.toml'].map((f) => path.join(td, f)).filter(isFile).map((f) => fs.readFileSync(f, 'utf8')).join('\n')); } catch { return false; } }

function portFile(root, depth = 0) {
  try {
    const list = fs.readdirSync(root, { withFileTypes: true });
    if (list.some((e) => e.name === 'DevToolsActivePort')) return path.join(root, 'DevToolsActivePort');
    if (depth < 2) for (const e of list) if (e.isDirectory()) { const f = portFile(path.join(root, e.name), depth + 1); if (f) return f; }
  } catch {}
  return null;
}
const readPort = (root) => { try { const [p, id] = fs.readFileSync(portFile(root), 'utf8').trim().split('\n'); return id && Number(p) ? { port: Number(p), id } : null; } catch { return null; } };

/** Spuštěná appka: proces, ladicí port, konec. */
class RunningApp {
  constructor(spec, { log = () => {}, hidden = false } = {}) {
    this.spec = spec; this.log = log; this.exit = null;
    this.data = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-app-'));
    this.logFile = path.join(this.data, 'vystup.log');
    const env = { ...process.env };
    for (const k of Object.keys(env)) if (/^(ELECTRON_|ZDARMA_|CZEK_|OPENCODE)/.test(k)) delete env[k]; // appka uživatele nesmí dostat naše přepínače
    const args = [...spec.args];
    if (spec.engine === 'electron') args.push('--remote-debugging-port=0', `--user-data-dir=${this.data}`, ...FLAGS.split(' '));
    else { env.WEBVIEW2_USER_DATA_FOLDER = this.data; env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = `--remote-debugging-port=0 ${FLAGS}`; }
    const fd = fs.openSync(this.logFile, 'a');
    // windowsHide u .exe schová i jeho okno (testy); u vývojového režimu jen konzoli, okno appky je vidět
    this.child = spawn(spec.file, args, { cwd: spec.cwd, env, stdio: ['ignore', fd, fd], windowsHide: hidden || spec.engine !== 'electron' && spec.kind === 'dev' });
    fs.closeSync(fd);
    this.child.on('error', (e) => { this.exit = { code: null, error: e.message }; });
    this.child.on('exit', (code) => { this.exit = this.exit || { code }; });
  }

  tail(n = 25) { try { return fs.readFileSync(this.logFile, 'utf8').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').split(/\r?\n/).filter((l) => l.trim()).slice(-n).join('\n').slice(-3000); } catch { return ''; } }

  /** Počká na port okna. → { port } | { failed } (konec, chyba překladu, žádná webová část, dlouhý překlad) */
  async port({ not = null, ms = this.spec.kind === 'dev' && this.spec.engine === 'webview2' ? 300000 : 25000 } = {}) {
    const from = (() => { try { return fs.statSync(this.logFile).size; } catch { return 0; } })();
    for (const t0 = Date.now(); Date.now() - t0 < ms; await wait(150)) {
      const p = readPort(this.data);
      if (p && p.id !== not) return p;
      if (this.exit) return { failed: this.exit.error ? `could not start: ${this.exit.error}` : `the app exited at once with code ${this.exit.code}${this.exit.code === 0 ? ' (another copy is probably already running and the app allows only one: ask the user to close it)' : ''}` };
      if (this.spec.kind === 'dev' && this.spec.engine === 'webview2') { let s = ''; try { s = fs.readFileSync(this.logFile, 'utf8').slice(not ? from : 0); } catch {} if (/error: could not compile|error(?:\[E\d+\])?: .*\n[\s\S]*aborting due to|\bError\b.*(?:beforeDevCommand|failed to)/.test(s)) return { failed: 'the project does not compile' }; }
    }
    return { failed: this.spec.kind === 'dev' && this.spec.engine === 'webview2' ? 'still compiling' : 'no web page inside this window appeared (a native UI?). Use look for it' };
  }

  kill() {
    if (this.child.pid && !this.exit) { if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(this.child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); else { try { this.child.kill('SIGKILL'); } catch {} } }
    const data = this.data; let n = 0;
    const rm = () => { try { fs.rmSync(data, { recursive: true, force: true }); } catch { if (++n < 20) setTimeout(rm, 300).unref?.(); } };
    rm();
  }
}

/** Okna appky, která ukazují stránku. */
async function listPages(port) {
  const l = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(4000) })).json();
  return l.filter((x) => /^(page|webview)$/.test(x.type) && !/^devtools:/.test(x.url) && x.webSocketDebuggerUrl);
}

/** Tolik z Electron.WebContents, kolik potřebuje BrowserSession, nad ladicím portem cizí appky. */
class AppPage extends EventEmitter {
  constructor(target) {
    super();
    this.target = target; this.url = target.url; this.title = target.url === 'about:blank' || target.title === target.url ? '' : target.title; this.loading = false; this.closed = false; this.main = null;
    this.ids = 0; this.waiting = new Map(); this.bus = new EventEmitter();
    this.debugger = { isAttached: () => !!this.ws, attach: () => {}, detach: () => this.close(), on: (ev, f) => this.bus.on(ev, f), sendCommand: (m, p) => this.command(m, p) };
  }

  async connect() {
    this.ws = new WebSocket(this.target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('the window did not answer')), 8000); this.ws.onopen = () => { clearTimeout(t); res(); }; this.ws.onerror = () => { clearTimeout(t); rej(new Error('could not connect to the window')); }; });
    this.ws.onerror = null;
    this.ws.onclose = () => { this.closed = true; for (const w of this.waiting.values()) w.rej(new Error('the app window was closed')); this.waiting.clear(); this.bus.emit('detach', null, 'closed'); };
    this.ws.onmessage = (e) => {
      const d = JSON.parse(e.data);
      if (d.id) { const w = this.waiting.get(d.id); this.waiting.delete(d.id); if (w) d.error ? w.rej(new Error(d.error.message)) : w.res(d.result); return; }
      this.track(d.method, d.params); this.bus.emit('message', null, d.method, d.params);
    };
    await this.command('Page.enable');
    this.main = (await this.command('Page.getFrameTree')).frameTree.frame.id;
  }

  track(m, p) {
    const say = (level, message, lineNumber, sourceId) => this.emit('console-message', { level, message, lineNumber, sourceId });
    if (m === 'Page.frameNavigated' && !p.frame.parentId) { this.main = p.frame.id; this.url = p.frame.url; }
    else if (m === 'Page.navigatedWithinDocument' && p.frameId === this.main) this.url = p.url;
    else if (m === 'Page.frameStartedLoading' && p.frameId === this.main) this.loading = true;
    else if (m === 'Page.frameStoppedLoading' && p.frameId === this.main) this.loading = false;
    else if (m === 'Page.javascriptDialogOpening') { say('warning', `dialog ${p.type}: ${p.message} (closed automatically)`); this.command('Page.handleJavaScriptDialog', { accept: true, promptText: p.defaultPrompt || '' }).catch(() => {}); }
    else if (m === 'Runtime.consoleAPICalled') { const f = p.stackTrace?.callFrames?.[0]; say({ error: 'error', assert: 'error', warning: 'warning' }[p.type] || 'info', (p.args || []).map((a) => a.value ?? a.description ?? '').join(' '), f ? f.lineNumber + 1 : '', f?.url); }
    else if (m === 'Runtime.exceptionThrown') { const e = p.exceptionDetails; say('error', String(e.exception?.description || e.text).split('\n').slice(0, 2).join(' '), (e.lineNumber ?? 0) + 1, e.url || e.stackTrace?.callFrames?.[0]?.url); }
    else if (m === 'Log.entryAdded') say(p.entry.level, p.entry.text, p.entry.lineNumber ?? '', p.entry.url);
  }

  command(method, params = {}) {
    if (this.closed || !this.ws) return Promise.reject(new Error('the app window was closed'));
    return new Promise((res, rej) => { const id = ++this.ids; this.waiting.set(id, { res, rej }); this.ws.send(JSON.stringify({ id, method, params })); });
  }

  getURL() { return this.url; }
  getTitle() { return this.title; }
  isLoading() { return this.loading; }
  isDestroyed() { return this.closed; }
  invalidate() {}
  async loadURL(url) { const r = await this.command('Page.navigate', { url }); if (r.errorText) throw new Error(r.errorText); }
  close() { try { this.ws?.close(); } catch {} this.closed = true; }
}

module.exports = { resolveApp, htmlDragAllowed, tauriDir, RunningApp, AppPage, listPages, readPort };
