'use strict';
// „Logovat úplně všechno“ v procesu appky. Zapisovač, klíče, síť, programy a soubory má src/guard/trace.cjs (stejný modul běží i v OpenCode
// a v OmniRoute); tady je to, co vidí jen appka: okna, kliknutí, co je opravdu na obrazovce, snímky, provoz okna a výkon.
// Čtení záznamu: src/traceRead.js a tools/zaznam.mjs.
const fs = require('fs'), path = require('path');
const { Trace, tapNode, tapSpawn, tapFiles, FLAG } = require('./guard/trace.cjs');
const KEEP_DAYS = 7, MAX_BYTES = 5e9, SHOT_GAP = 20000, WORLD = 997;
const T = new Trace({ name: 'app' }), wins = new Map(), undo = [];
let logs = '', on = false, lastShot = 0, el = null;
tapSpawn(T); tapFiles(T, (p) => !!logs && (path.resolve(p).toLowerCase().startsWith(logs) || p.endsWith('zdarma.log'))); // vlastní logy ne
tapNode(T, { skip: (u) => /\/global\/event/.test(u) }); // události OpenCode zapisuje event() po jedné

/** Běží ve vlastním světě stránky (stránka ho nevidí): kliknutí, klávesy bez napsaného textu, posun, schránka, zadrhnutí a co je vidět v chatu. */
function pageTap() {
  if (window.__czekVse) return; const out = (window.__czekVse = []), add = (kind, msg, d) => { if (out.length < 5000) out.push({ t: Date.now(), kind, msg, d }); };
  const secret = (e) => e?.matches?.('input[type=password],[autocomplete*=password],[data-key-input],[name*=key i],[placeholder*=key i],[placeholder*=klíč i]'), cut = (s, n = 120) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const name = (e) => { if (!e?.tagName) return '?'; const b = e.closest?.('button,a,[role=button],[role=tab],[role=menuitem],[role=option],summary,input,select,textarea,[contenteditable=true]') || e, attr = [...b.attributes].filter((a) => /^(?:data-(?:component|slot|action|czek|wb)|role|type|id)/.test(a.name)).slice(0, 4).map((a) => `[${a.name}${a.value ? '=' + cut(a.value, 40) : ''}]`).join(''); return b.tagName.toLowerCase() + attr + (secret(b) ? '' : ` „${cut(b.getAttribute('aria-label') || b.title || (b.matches('input,textarea,[contenteditable=true]') ? '' : b.innerText), 80)}“`); };
  const ev = (type, f) => addEventListener(type, (e) => { try { f(e); } catch { /* nic */ } }, { capture: true, passive: true });
  for (const k of ['click', 'dblclick', 'contextmenu', 'auxclick']) ev(k, (e) => add(k, `${k} ${name(e.target)}`, { x: Math.round(e.clientX), y: Math.round(e.clientY), trusted: e.isTrusted }));
  ev('keydown', (e) => { if (e.key.length > 1 || e.ctrlKey || e.metaKey || e.altKey) add('key', `klávesa ${[e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.key].filter(Boolean).join('+')} v ${name(e.target)}`, { repeat: e.repeat || undefined }); });
  let typing = 0; ev('input', (e) => { const n = Date.now(); if (n - typing < 1000) return; typing = n; const v = e.target.value ?? e.target.innerText; add('input', `psaní do ${name(e.target)}`, { delka: secret(e.target) ? undefined : String(v || '').length, zpusob: e.inputType }); });
  ev('change', (e) => add('change', `změna ${name(e.target)}`, secret(e.target) || !e.target.matches?.('select,input[type=checkbox],input[type=radio],input[type=range]') ? undefined : { hodnota: e.target.type === 'checkbox' ? e.target.checked : cut(e.target.value) }));
  for (const k of ['submit', 'copy', 'cut', 'paste', 'drop', 'dragstart', 'focusin', 'toggle']) ev(k, (e) => add(k, `${k} ${name(e.target)}`, k === 'paste' ? { typy: [...(e.clipboardData?.types || [])], znaku: secret(e.target) ? undefined : e.clipboardData?.getData('text').length } : undefined));
  let sc = 0; ev('scroll', (e) => { const n = Date.now(); if (n - sc < 500) return; sc = n; const s = e.target === document ? document.scrollingElement : e.target; add('scroll', `posun ${name(s)}`, { top: Math.round(s.scrollTop), vyska: s.clientHeight, celkem: s.scrollHeight }); });
  addEventListener('resize', () => add('resize', `velikost ${innerWidth}×${innerHeight}`)); document.addEventListener('visibilitychange', () => add('visible', document.visibilityState)); for (const k of ['online', 'offline', 'pagehide']) addEventListener(k, () => add(k, k));
  const seen = (type, f) => { try { new PerformanceObserver((l) => { for (const x of l.getEntries()) try { f(x); } catch { /* nic */ } }).observe({ type, buffered: true, ...(type === 'event' ? { durationThreshold: 100 } : {}) }); } catch { /* neumí */ } };
  seen('longtask', (x) => add('longtask', `okno stálo ${Math.round(x.duration)} ms`)); seen('layout-shift', (x) => { if (x.value > 0.01) add('shift', `obsah poskočil (${x.value.toFixed(3)})`, { pred_klikem: x.hadRecentInput, prvky: (x.sources || []).slice(0, 4).map((s) => ({ prvek: name(s.node), z: Math.round(s.previousRect.y), na: Math.round(s.currentRect.y) })) }); }); seen('event', (x) => add('slow', `${x.name} se projevilo až za ${Math.round(x.duration)} ms`, { prvek: name(x.target), zpracovani: Math.round(x.processingEnd - x.processingStart) }));
  // co je vidět: viditelné řádky chatu s polohou a začátkem textu. Zapíše se jen při změně, nejvýš jednou za sekundu.
  let was = ''; const look = () => { try {
    const rows = [...document.querySelectorAll('[data-timeline-row]')], box = (e) => e.getBoundingClientRect(); if (!rows.length) { const s = cut(document.body?.innerText, 1500); if (s !== was) { was = s; add('screen', 'na obrazovce', { adresa: location.pathname, text: s }); } return; }
    const list = rows.map((r) => { const b = box(r); return b.bottom < 0 || b.top > innerHeight || /spacer/.test(r.dataset.timelineRow) ? null : { r: r.dataset.timelineRow, y: Math.round(b.top), v: Math.round(b.height), t: cut(r.innerText, 400) }; }).filter(Boolean).sort((a, b) => a.y - b.y), gaps = []; for (let i = 1; i < list.length; i++) { const g = list[i].y - list[i - 1].y - list[i - 1].v; if (g > 60) gaps.push({ po: list[i - 1].t.slice(0, 60), px: g }); } const empty = list.filter((x) => x.v > 60 && !x.t).length;
    const extra = [...document.querySelectorAll('[role=dialog],[role=alert],[role=status],[data-component=toast]')].filter((e) => box(e).height).map((e) => cut(e.innerText, 200)).filter(Boolean), s = JSON.stringify([list.map((x) => [x.r, x.v, x.t]), extra]); if (s === was) return; was = s;
    add('screen', `v chatu vidět ${list.length} řádků${gaps.length ? `, ${gaps.length} mezer` : ''}${empty ? `, ${empty} prázdných` : ''}`, { adresa: location.pathname, radky: list, mezery: gaps.length ? gaps : undefined, oznameni: extra.length ? extra : undefined });
  } catch { /* nic */ } }; window.__czekVseT = setInterval(look, 1000); look();
}
const START = `(${pageTap})()`, READ = 'window.__czekVse ? window.__czekVse.splice(0) : null', STOP = 'clearInterval(window.__czekVseT)';
const own = (url) => /^(?:file:|http:\/\/(?:127\.0\.0\.1|localhost)(?::|\/))/.test(url);
const run = (wc, code) => wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]);

async function poll(wc, x) {
  if (!T.on || x.busy || wc.isDestroyed() || !own(wc.getURL())) return; x.busy = true; const t = Date.now();
  try { let list = await run(wc, READ); if (list === null) { await run(wc, START); list = []; } const ms = Date.now() - t; if (ms > 500) T.write(x.name, 'hang', `okno ${x.name} odpovědělo až za ${ms} ms`, { ms }); for (const e of list) T.write(x.name, e.kind, e.msg, e.d, e.t); } catch { /* okno se načítá */ } finally { x.busy = false; }
}
/** Snímek okna chatu: po dopracování a po chybě. Otevřené nastavení se nefotí, může v něm být klíč. */
async function shot(why) {
  const x = [...wins.values()].find((w) => w.name === 'opencode'); if (!T.on || !x || Date.now() - lastShot < SHOT_GAP) return; const wc = x.wc;
  try { if (wc.isDestroyed() || !el.BrowserWindow.fromWebContents(wc)?.isVisible() || (await run(wc, "!!document.querySelector('[data-czek-settings],input[type=password]')"))) return; lastShot = Date.now(); const img = await wc.capturePage(), file = path.join(T.dir, 'snimky', `${new Date().toISOString().replace(/[:.]/g, '-')}.jpg`); if (img.isEmpty()) return; fs.mkdirSync(path.dirname(file), { recursive: true }); await fs.promises.writeFile(file, img.toJPEG(70)); T.write('opencode', 'shot', `snímek okna (${why})`, { file }); } catch (e) { T.write('app', 'error', 'snímek okna se nepovedl: ' + e.message); }
}

/** Událost z OpenCode. Díl zprávy chodí znovu celý při každém přírůstku, proto se zapíše jen to, co přibylo. */
const grown = new Map();
function event(o) {
  const pl = o?.payload; if (!pl?.type || /heartbeat/.test(pl.type)) return; let p = pl.properties || {}; const sid = p.sessionID || p.part?.sessionID || p.info?.sessionID || (/^session/.test(pl.type) ? p.info?.id : undefined), part = p.part;
  if (part?.id) { const plus = (k, v) => { if (typeof v !== 'string' || v.length < 200) return v; const key = part.id + k, old = grown.get(key) || ''; grown.set(key, v); if (grown.size > 2000) grown.delete(grown.keys().next().value); return old && v.startsWith(old) ? { od: old.length, pribylo: v.slice(old.length) } : v; }; const st = part.state; p = { ...p, part: { ...part, text: plus('t', part.text), ...(st ? { state: { ...st, output: plus('o', st.output), metadata: st.metadata ? { ...st.metadata, output: plus('m', st.metadata.output) } : undefined } } : {}) } }; }
  T.write('chat', pl.type, `${pl.type}${part ? ` ${part.type}${part.tool ? ' ' + part.tool : ''}${part.state?.status ? ' ' + part.state.status : ''}` : p.status?.type ? ' ' + p.status.type : p.delta ? ` +${String(p.delta).length}` : ''}`, { sid, dir: o.directory, ev: p });
  if (pl.type === 'session.status' && p.status?.type === 'idle') setTimeout(shot, 1500, 'agent skončil'); else if (/error|permission\.asked|question\.asked/.test(pl.type)) setTimeout(shot, 800, pl.type);
}
/** Provoz mezi oknem a OpenCode přes ladicí rozhraní, které už appka na okno připojené má. */
function cdp(wc) {
  const d = wc.debugger, live = new Map(), { Body, heads } = require('./guard/trace.cjs'); let enabled = false;
  const net = (v) => { if (v === enabled || wc.isDestroyed() || !d.isAttached()) return; enabled = v; d.sendCommand(v ? 'Network.enable' : 'Network.disable', v ? { maxTotalBufferSize: 50e6, maxResourceBufferSize: 10e6, maxPostDataSize: 5e6 } : {}).catch(() => {}); };
  const json = (type, s) => { const b = new Body(T, 'window', '', 'in', type); b.stream = false; b.add(s); return b.end(); };
  const f = async (_e, m, p) => {
    if (!T.on || !m.startsWith('Network.')) return; try {
      if (m === 'Network.requestWillBeSent') { const q = p.request; if (/^(?:data|blob):/.test(q.url)) return; const h = heads(T, q.headers); live.set(p.requestId, { url: q.url, method: q.method, t: Date.now(), type: p.type }); if (live.size > 3000) live.delete(live.keys().next().value); T.write('window', 'request', `→ ${q.method} ${q.url}`, { id: 'okno-' + p.requestId, type: p.type, headers: h, body: q.postData ? json(h['content-type'], q.postData) : undefined }); return; }
      const x = live.get(p.requestId); if (!x) return; const id = 'okno-' + p.requestId, ms = Date.now() - x.t;
      if (m === 'Network.responseReceived') { x.status = p.response.status; x.mime = p.response.mimeType; T.write('window', 'headers', `← ${x.status} ${x.url} (${ms} ms)`, { id, status: x.status, headers: heads(T, p.response.headers), ms }); }
      else if (m === 'Network.loadingFailed') { live.delete(p.requestId); T.write('window', p.canceled ? 'aborted' : 'error', `${p.canceled ? 'zrušeno' : 'CHYBA ' + p.errorText} ${x.method} ${x.url} (${ms} ms)`, { id, status: x.status, ms, error: p.errorText }); }
      else if (m === 'Network.loadingFinished') { live.delete(p.requestId); let body; if (/^(?:XHR|Fetch)$/.test(x.type)) { const r = await d.sendCommand('Network.getResponseBody', { requestId: p.requestId }).catch(() => null); if (r) body = r.base64Encoded ? { bytes: Math.round(r.body.length * 0.75), type: x.mime } : json(x.mime, r.body); } T.write('window', 'response', `← ${x.status} ${x.method} ${x.url} (${ms} ms, ${p.encodedDataLength} B)`, { id, status: x.status, ms, body }); }
    } catch { /* nic */ } };
  d.on('message', f); return net;
}

/** Každé nové okno a vložená stránka. */
function contents(wc) {
  const win = el.BrowserWindow.fromWebContents(wc), x = { wc, name: wc.getType() === 'window' ? 'okno' : wc.getType() }; wins.set(wc.id, x);
  const w = (kind, msg, d) => T.write(x.name, kind, msg, d);
  wc.on('did-start-navigation', (e) => { if (e.isMainFrame) w('navigate', `načítá ${e.url}`, { sameDocument: e.isSameDocument }); }); wc.on('did-finish-load', () => w('loaded', `načteno ${wc.getURL()}`)); wc.on('did-fail-load', (_e, code, desc, url) => w('error', `nenačteno ${url}: ${desc} (${code})`)); wc.on('render-process-gone', (_e, d) => w('crash', `okno spadlo: ${d.reason}`, d)); wc.on('preload-error', (_e, p, err) => w('error', `preload ${p}: ${err.message}`, { error: err }));
  wc.on('console-message', (e) => w('console', `konzole (${e.level}): ${e.message}`, { level: e.level, radek: e.lineNumber, zdroj: e.sourceId, text: String(e.message).length > 1900 ? e.message : undefined })); wc.on('dom-ready', () => { poll(wc, x); }); wc.once('destroyed', () => { wins.delete(wc.id); w('closed', 'zavřeno'); });
  if (win) { for (const k of ['show', 'hide', 'focus', 'blur', 'minimize', 'maximize', 'unmaximize', 'restore', 'enter-full-screen', 'leave-full-screen', 'unresponsive', 'responsive', 'moved', 'resized', 'close']) win.on(k, () => w('window', `${k}`, /moved|resized|show|restore|maximize/.test(k) && !win.isDestroyed() ? win.getBounds() : undefined)); }
}
/** Pojmenuje okno podle toho, jak ho zná main.js. */
function watch(w, name) { const x = wins.get(w.webContents.id); if (x) x.name = name; if (name === 'opencode' && x) { const net = cdp(w.webContents); undo.push(net); w.webContents.on('dom-ready', () => net(T.on)); setTimeout(() => net(T.on), 1500); } }

/** Co appka volá v Electronu a ve Windows. */
function calls(o, name, keys) { for (const k of keys) { const was = o?.[k]; if (typeof was !== 'function') continue; try { o[k] = function (...a) { if (!T.on) return was.apply(this, a); const t = Date.now(), done = (r, e) => T.write('system', e ? 'error' : 'call', `${name}.${k} (${Date.now() - t} ms)${e ? ' CHYBA ' + e.message : ''}`, { args: a.map((v) => (v && typeof v === 'object' && v.webContents ? '[okno]' : v)), result: r, error: e }); let r; try { r = was.apply(this, a); } catch (e) { done(undefined, e); throw e; } if (r?.then) r.then((v) => done(v), (e) => done(undefined, e)); else done(r); return r; }; } catch { /* nejde přepsat */ } } }

function init(electron) {
  el = electron; const { app, powerMonitor, session, shell, dialog, Menu, clipboard } = el; calls(shell, 'shell', ['openExternal', 'openPath', 'showItemInFolder', 'trashItem']); calls(dialog, 'dialog', ['showMessageBox', 'showMessageBoxSync', 'showOpenDialog', 'showSaveDialog', 'showErrorBox']); void clipboard;
  const build = Menu.buildFromTemplate; Menu.buildFromTemplate = function (list) { const wrap = (l) => (Array.isArray(l) ? l.map((i) => (!i || typeof i !== 'object' || i instanceof el.MenuItem ? i : { ...i, ...(Array.isArray(i.submenu) ? { submenu: wrap(i.submenu) } : {}), ...(i.click ? { click(...a) { T.write('app', 'menu', `menu: ${i.label || i.id || i.role || '?'}`, { checked: a[0]?.checked }); return i.click.apply(this, a); } } : {}) })) : l); return build.call(Menu, wrap(list)); };
  app.on('web-contents-created', (_e, wc) => { try { contents(wc); } catch { /* nic */ } }); app.on('child-process-gone', (_e, d) => T.write('app', 'crash', `podproces skončil: ${d.type} ${d.reason}`, d)); for (const k of ['before-quit', 'will-quit', 'second-instance', 'activate']) app.on(k, () => T.write('app', 'life', k)); app.on('quit', () => T.flushSync());
  process.on('uncaughtExceptionMonitor', (e) => { T.write('app', 'crash', 'nezachycená chyba: ' + (e?.message || e), { error: e }); T.flushSync(); }); process.on('unhandledRejection', (e) => T.write('app', 'error', 'nezachycené odmítnutí: ' + (e?.message || e), { error: e instanceof Error ? e : String(e) })); process.on('warning', (e) => T.write('app', 'warning', e.message, { error: e }));
  app.whenReady().then(() => { for (const k of ['suspend', 'resume', 'on-ac', 'on-battery', 'lock-screen', 'unlock-screen', 'shutdown']) powerMonitor.on(k, () => T.write('system', 'power', k)); sessions.add(session.defaultSession); T.onChange((v) => { for (const s of sessions) tapSession(s, v); }); }); app.on('session-created', (s) => { sessions.add(s); if (T.on) tapSession(s, true); });
}
const sessions = new Set();
/** Provoz ostatních oken a vložených stránek (bez těl). Okno chatu má cdp(), to je úplné. */
function tapSession(s, v) {
  const r = s.webRequest, oc = /[\\/]opencode$/.test(s.storagePath || ''), chat = (d) => (oc && !d.webContentsId) || wins.get(d.webContentsId)?.name === 'opencode', w = (kind, sign, d) => { if (!chat(d)) T.write('web', kind, `${sign} ${d.statusCode || ''} ${d.method} ${d.url}${d.error ? ': ' + d.error : ''}`, { id: 'web-' + d.id, type: d.resourceType, status: d.statusCode, fromCache: d.fromCache || undefined }); };
  try { r.onSendHeaders(v ? (d) => w('request', '→', d) : null); r.onCompleted(v ? (d) => w('response', '←', d) : null); r.onErrorOccurred(v ? (d) => w('error', 'CHYBA', d) : null); } catch { /* relace skončila */ }
}

/** Každých 10 s výkon appky; zaseknutí hlavního procesu hned, jak pomine. */
let timers = [];
function metrics(v) {
  timers.forEach(clearInterval); timers = []; if (!v) return; let cpu = process.cpuUsage(), at = Date.now(), last = Date.now(), worst = 0;
  timers.push(setInterval(() => { const n = Date.now(), late = n - last - 200; last = n; if (late > worst) worst = late; if (late > 150) T.write('app', 'hang', `appka stála ${late} ms`, { ms: late }); }, 200), setInterval(() => { const c = process.cpuUsage(cpu), n = Date.now(); cpu = process.cpuUsage(); const os = require('os'); T.write('app', 'metrics', `výkon: CPU ${Math.round((c.user + c.system) / 10 / (n - at))} %, paměť ${Math.round(process.memoryUsage.rss() / 1e6)} MB, volná ${Math.round(os.freemem() / 1e6)} MB, nejdelší stání ${worst} ms`, { procesy: el.app.getAppMetrics().map((m) => ({ pid: m.pid, typ: m.type, jmeno: m.name, cpu: Math.round(m.cpu.percentCPUUsage * 10) / 10, mb: Math.round(m.memory.workingSetSize / 1024) })), pamet: process.memoryUsage(), zapsano: T.n }); at = n; worst = 0; }, 10000), setInterval(() => { for (const x of wins.values()) poll(x.wc, x); }, 1000), setInterval(prune, 600000)); timers.forEach((t) => t.unref?.());
}

// ---- soubory záznamu
const list = () => { const out = [], walk = (d) => { let l = []; try { l = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of l) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (e.name !== FLAG) try { const s = fs.statSync(f); out.push({ f, size: s.size, t: s.mtimeMs }); } catch { /* zmizel */ } } }; if (T.dir) walk(T.dir); return out; };
function prune(days = KEEP_DAYS, max = MAX_BYTES) { const all = list().sort((a, b) => a.t - b.t); let sum = all.reduce((n, x) => n + x.size, 0); for (const x of all) { if (Date.now() - x.t > days * 864e5 || (sum > max && Date.now() - x.t > 600000)) try { fs.rmSync(x.f); sum -= x.size; } catch { /* drží ho jiný proces */ } } return sum; }
const info = () => { const all = list(); return { on, dir: T.dir, bytes: all.reduce((n, x) => n + x.size, 0), since: all.length ? Math.min(...all.map((x) => x.t)) : 0 }; };
function clear() { T.flushSync(); T.forget(); for (const x of list()) try { if (x.f.endsWith('.jsonl') && Date.now() - x.t < 3600e3 && on) fs.truncateSync(x.f); else fs.rmSync(x.f); } catch { /* drží ho jiný proces */ } }

/** logDir = složka logů appky. Ostatní procesy se řídí souborem VSE ve složce záznamu, takže se kvůli přepnutí nic nerestartuje. */
function setup({ logDir, secrets }) { logs = path.resolve(logDir).toLowerCase(); T.dir = path.join(logDir, 'vse'); T.secrets = secrets; process.env.CZEK_TRACE_DIR = T.dir; T.onChange((v) => { metrics(v); for (const f of undo) f(v); if (!v) for (const x of wins.values()) if (!x.wc.isDestroyed()) run(x.wc, STOP + ';delete window.__czekVse').catch(() => {}); }); }
function set(v, why = '') {
  v = !!v; if (v === on) return; on = v; const flag = path.join(T.dir, FLAG);
  if (v) { fs.mkdirSync(T.dir, { recursive: true }); prune(); fs.writeFileSync(flag, String(process.pid)); T.set(true); T.write('app', 'start', `záznam všeho zapnut${why ? ' (' + why + ')' : ''}`, { verze: el.app.getVersion(), electron: process.versions.electron, node: process.versions.node, system: require('os').version(), jader: require('os').cpus().length, pamet: require('os').totalmem() }); }
  else { T.write('app', 'stop', 'záznam všeho vypnut'); try { fs.rmSync(flag, { force: true }); } catch { /* nic */ } T.set(false); }
}
/** Volání z okna do appky: každé, i opakované, s dobou a výsledkem. */
function ipc(ch, args, ms, result, error) { if (T.on) T.write('ipc', error ? 'error' : 'call', `${ch}${typeof args?.[0] === 'string' && args[0].length < 60 ? ':' + args[0] : ''} (${ms} ms)${error ? ' CHYBA ' + (error.message || error) : ''}`, { args, result, error }); }
/** Co se má načíst v procesu OmniRoute. Kopie mimo balíček appky: Node v OmniRoute z něj číst neumí. */
function nodeOption(dir) { const out = []; for (const src of ['omniFast.cjs', 'guard/trace.cjs']) try { const dst = path.join(dir, path.basename(src)), body = fs.readFileSync(path.join(__dirname, src)); let cur = null; try { cur = fs.readFileSync(dst); } catch { /* ještě není */ } if (!cur?.equals(body)) fs.writeFileSync(dst, body); out.push(`--require "${dst.replace(/\\/g, '/')}"`); } catch { /* bez něj to jde taky */ } return out.join(' '); }
module.exports = { event, init, setup, set, watch, ipc, shot, info, clear, prune, nodeOption, write: (...a) => T.write(...a), T, get on() { return on; } };
