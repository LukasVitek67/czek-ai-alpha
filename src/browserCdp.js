'use strict';
// Prohlížeč pro agenta (jádro): jedna stránka (Electron WebContentsView, src/browserMain.js) ovládaná přes
// webContents.debugger = Chrome DevTools Protocol. Uživatel 9. 12.: agent se zacyklí, protože web „nevidí“ – chce
// screenshot, cache a reverse engineering JS a aktivních prvků. Každá akce vrací krátký text pro model (shrnutí,
// otisk stavu, data, soubory, další kroky), plná data jdou na disk (<projekt>/.czek/web/<host>/).
// Zásady: refy prvků žijí v izolovaném světě (stránka je nevidí), kliky a psaní jsou skutečné vstupy (Input.*),
// domény Runtime/Debugger se zapnou až při reverse engineeringu, CAPTCHA ani ochrany se neobcházejí – jen hlásí.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const DESIGN = require('./browserDesign');

const PAGE = 60; // prvků na stránku snapshotu
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (a, b) => a + Math.floor(Math.random() * (b - a));
const clip = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n) + '…' : s; };
const kb = (n) => (n == null ? '?' : n < 1024 ? n + 'B' : n < 1048576 ? (n / 1024).toFixed(1) + 'kB' : (n / 1048576).toFixed(1) + 'MB');
const hash = (s) => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 6);
const safe = (s, n = 60) => String(s || '').replace(/^[a-z]+:\/\//i, '').replace(/[?#].*$/, '').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(-n) || 'x';
const shortUrl = (u, base) => {
  try { const x = new URL(u); const b = base ? new URL(base) : null; return (b && x.host === b.host ? '' : x.host) + clip(x.pathname + x.search, 90); } catch { return clip(u, 100); }
};
const stamp = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };

// ---------------------------------------------------------------- skripty ve stránce
// Snapshot: viditelné interaktivní prvky (+ nadpisy a formuláře pro orientaci). Běží v izolovaném světě „czek“.
const SNAP_JS = `(function (rootSel) {
  var W = window, refs = W.__czekRefs || (W.__czekRefs = new Map()), rev = W.__czekRev || (W.__czekRev = new WeakMap());
  var root = rootSel ? document.querySelector(rootSel) : document.body;
  if (!root) return { err: 'selector not found: ' + rootSel };
  var SEL = 'a[href],button,input,select,textarea,summary,details,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=radio],[role=switch],[role=option],[role=combobox],[role=textbox],[role=searchbox],[role=slider],[onclick],[contenteditable=""],[contenteditable=true],[tabindex]:not([tabindex="-1"]),video,audio,iframe,h1,h2,h3,form';
  var set = new Set(root.querySelectorAll(SEL));
  var all = root.getElementsByTagName('*');
  for (var i = 0; i < all.length && i < 8000; i++) {
    var e = all[i]; if (set.has(e)) continue;
    var cs = getComputedStyle(e);
    if (cs.cursor === 'pointer' && !(e.parentElement && getComputedStyle(e.parentElement).cursor === 'pointer')) set.add(e);
  }
  var list = Array.from(set).sort(function (a, b) { return a === b ? 0 : (a.compareDocumentPosition(b) & 2 ? 1 : -1); });
  var vh = innerHeight, vw = innerWidth, out = [], fresh = [], sigs = W.__czekSigs || (W.__czekSigs = new Map());
  var txt = function (s, n) { s = String(s || '').replace(/\\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) + '…' : s; };
  var IMPL = { A: 'link', BUTTON: 'button', SELECT: 'combobox', TEXTAREA: 'textbox', SUMMARY: 'button', DETAILS: 'group', VIDEO: 'video', AUDIO: 'audio', IFRAME: 'iframe' };
  for (var j = 0; j < list.length; j++) {
    var el = list[j], tag = el.tagName, r = el.getBoundingClientRect(), st = getComputedStyle(el);
    if (r.width < 1 || r.height < 1 || st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) === 0) continue;
    var off = r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw;
    if (/^H[123]$/.test(tag)) { out.push({ h: tag[1], t: txt(el.innerText, 90), off: off }); continue; }
    if (tag === 'FORM') { out.push({ form: (el.id ? '#' + el.id : '') + ' ' + (el.getAttribute('method') || 'get').toLowerCase() + ' ' + txt(el.getAttribute('action') || '', 80), off: off }); continue; }
    var ref = rev.get(el);
    var role = el.getAttribute('role') || IMPL[tag] || (tag === 'INPUT' ? ({ checkbox: 'checkbox', radio: 'radio', submit: 'button', button: 'button', range: 'slider', search: 'searchbox' }[el.type] || 'textbox') : (st.cursor === 'pointer' ? 'clickable-' + tag.toLowerCase() : tag.toLowerCase()));
    var lab = el.getAttribute('aria-label') || '';
    if (!lab && el.getAttribute('aria-labelledby')) { var lb = document.getElementById(el.getAttribute('aria-labelledby')); if (lb) lab = lb.innerText; }
    if (!lab && el.labels && el.labels[0]) lab = el.labels[0].innerText;
    if (!lab && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') lab = el.innerText;
    if (!lab) lab = el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('alt') || el.getAttribute('name') || (el.querySelector && el.querySelector('img[alt]') ? el.querySelector('img[alt]').alt : '');
    var x = [];
    if (tag === 'A') x.push('href=' + txt(el.getAttribute('href'), 70));
    if (tag === 'INPUT' && el.type && el.type !== 'text') x.push('type=' + el.type);
    if ((tag === 'INPUT' || tag === 'TEXTAREA') && el.value) x.push('value=' + (el.type === 'password' ? '***' : JSON.stringify(txt(el.value, 40))));
    if (tag === 'SELECT' && el.selectedOptions && el.selectedOptions[0]) x.push('selected=' + JSON.stringify(txt(el.selectedOptions[0].text, 30)) + ' of ' + el.options.length);
    if (tag === 'IFRAME') x.push('src=' + txt(el.src, 70));
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') x.push('disabled');
    if (el.checked || el.getAttribute('aria-checked') === 'true') x.push('checked');
    if (el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-pressed') === 'true' || (el.getAttribute('aria-current') || 'false') !== 'false') x.push('selected');
    if (el.getAttribute('aria-expanded')) x.push('expanded=' + el.getAttribute('aria-expanded'));
    if (el.required) x.push('required');
    if (el.hasAttribute('onclick')) x.push('onclick');
    var item = { ref: ref, role: role, name: txt(lab, 60), box: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], x: x.join(' '), off: off, c: typeof el.className === 'string' ? txt(el.className, 200) : '' };
    out.push(item); var sig = item.name ? [role, item.name, tag === 'A' ? el.getAttribute('href') : ''].join('|') : '';
    if (ref) sigs.set(ref, sig); else fresh.push({ el: el, item: item, sig: sig });
  }
  // Stránka překreslila stejný prvek (React, replaceChildren) → číslo mu zůstane, ale jen když je se svým jménem jediný:
  // u řádků se stejným tlačítkem by staré číslo mohlo ukázat na jiný řádek.
  var had = new Map(), now = new Map();
  if (fresh.length) sigs.forEach(function (s, k) { if (!s) return; var o = refs.get(k) && refs.get(k).deref(), g = had.get(s) || { live: 0, dead: [] }; if (o && o.isConnected) g.live++; else g.dead.push(k); had.set(s, g); });
  fresh.forEach(function (f) { now.set(f.sig, (now.get(f.sig) || 0) + 1); });
  fresh.forEach(function (f) {
    var g = f.sig && had.get(f.sig), k = g && !g.live && g.dead.length === 1 && now.get(f.sig) === 1 ? g.dead[0] : 'e' + (W.__czekNext = (W.__czekNext || 0) + 1);
    f.item.ref = k; rev.set(f.el, k); refs.set(k, new WeakRef(f.el)); sigs.set(k, f.sig);
  });
  return { url: location.href, title: document.title, items: out, sx: scrollX, sy: scrollY, scrollH: document.documentElement.scrollHeight, vh: vh, vw: vw };
})`;

// Ovládá myš na tomto místě okno (Electron -webkit-app-region, Tauri drag region)?
const ZONE_JS = `function zoneAt(hit) {
  if (hit.hasAttribute && hit.hasAttribute('data-tauri-drag-region') && window.__TAURI_INTERNALS__) return 'tauri';
  for (var e = hit; e && e.nodeType === 1; e = e.parentElement) { var v = getComputedStyle(e).webkitAppRegion || getComputedStyle(e).getPropertyValue('-webkit-app-region'); if (v === 'drag') return 'electron'; if (v === 'no-drag') break; }
  return '';
}`;

// Pro akci: prvek z refu → střed na obrazovce, co ho případně zakrývá (cookie lišta, modal).
const LOCATE_JS = `(function (ref) {
  var w = window.__czekRefs && window.__czekRefs.get(ref), el = w && w.deref();
  if (!el || !el.isConnected) return { err: 'stale' };
  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  var r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  var hit = document.elementFromPoint(x, y), cover = '';
  if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) cover = hit.tagName.toLowerCase() + (hit.id ? '#' + hit.id : '') + (typeof hit.className === 'string' && hit.className ? '.' + hit.className.trim().split(/\\s+/).slice(0, 2).join('.') : '') + ' "' + String(hit.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 50) + '"';
  return { x: x, y: y, w: r.width, h: r.height, tag: el.tagName, type: el.type || '', ce: el.isContentEditable, cover: cover, zone: (${ZONE_JS})(hit || el) };
})`;

// Bez posunu stránky (tažení): střed prvku a zóna okna.
const RECT_JS = `(function (ref) {
  var w = window.__czekRefs && window.__czekRefs.get(ref), el = w && w.deref();
  if (!el || !el.isConnected) return { err: 'stale' };
  var r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, hit = document.elementFromPoint(x, y) || el;
  return { x: x, y: y, w: r.width, h: r.height, zone: (${ZONE_JS})(hit) };
})`;

// Hlavní svět: frameworky a kořeny stavu (jen čtení).
const FRAMEWORK_JS = `(function () {
  var f = [], st = [], W = window, q = function (s) { try { return document.querySelector(s); } catch (e) { return null; } };
  var keysOf = function (o) { try { return Object.keys(o).slice(0, 12).join(', '); } catch (e) { return '?'; } };
  var any = function (re) { var a = document.querySelectorAll('body *'); for (var i = 0; i < a.length && i < 3000; i++) { for (var k in a[i]) { if (re.test(k)) return true; } } return false; };
  if (W.__NEXT_DATA__) { f.push('Next.js (pages router' + (W.__NEXT_DATA__.buildId ? ', build ' + W.__NEXT_DATA__.buildId : '') + ')'); st.push('window.__NEXT_DATA__ {' + keysOf(W.__NEXT_DATA__) + '} props {' + keysOf((W.__NEXT_DATA__.props || {}).pageProps || {}) + '}'); }
  else if (W.__next_f) f.push('Next.js (app router, RSC payload in self.__next_f)');
  if (W.__NUXT__ || W.useNuxtApp) { f.push('Nuxt'); if (W.__NUXT__) st.push('window.__NUXT__ {' + keysOf(W.__NUXT__) + '}'); }
  if (W.__remixContext) { f.push('Remix'); st.push('window.__remixContext {' + keysOf(W.__remixContext) + '}'); }
  if (W.___gatsby) f.push('Gatsby');
  if (q('astro-island')) f.push('Astro (islands)');
  if (W.React && W.React.version) f.push('React ' + W.React.version);
  else if (q('[data-reactroot]') || any(/^__react(Fiber|Container|Props)\\$/)) f.push('React (fiber keys on DOM nodes)');
  var va = q('[data-v-app]') || (function () { var a = document.querySelectorAll('body *'); for (var i = 0; i < a.length && i < 3000; i++) if (a[i].__vue_app__) return a[i]; return null; })();
  if (va && va.__vue_app__) f.push('Vue ' + (va.__vue_app__.version || '3'));
  else if (W.Vue) f.push('Vue ' + (W.Vue.version || ''));
  else if (any(/^__vue/)) f.push('Vue (component keys on DOM nodes)');
  var ng = q('[ng-version]'); if (ng) f.push('Angular ' + ng.getAttribute('ng-version')); else if (W.angular) f.push('AngularJS ' + (W.angular.version && W.angular.version.full));
  if (q('[class*="svelte-"]')) f.push('Svelte');
  if (W.jQuery && W.jQuery.fn) f.push('jQuery ' + W.jQuery.fn.jquery);
  if (W.Alpine) f.push('Alpine.js'); if (W.htmx) f.push('htmx');
  if (W.__APOLLO_STATE__) st.push('window.__APOLLO_STATE__ (' + Object.keys(W.__APOLLO_STATE__).length + ' entries)');
  ['__INITIAL_STATE__', '__PRELOADED_STATE__', '__APP_STATE__', '__STATE__', '__DATA__', 'INITIAL_DATA'].forEach(function (k) { if (W[k]) st.push('window.' + k + ' {' + keysOf(W[k]) + '}'); });
  if (W.__REDUX_STORE__ || W.store && typeof W.store.getState === 'function') st.push('Redux-like store: window.' + (W.__REDUX_STORE__ ? '__REDUX_STORE__' : 'store') + '.getState()');
  if (W.dataLayer) st.push('window.dataLayer (analytics, ' + W.dataLayer.length + ' events)');
  if ('serviceWorker' in navigator && navigator.serviceWorker.controller) st.push('service worker active: ' + navigator.serviceWorker.controller.scriptURL);
  return { f: f, st: st };
})()`;

// Ochrany proti botům: co stránka používá (ne obcházení – jen informace pro agenta a uživatele).
const PROTECT_JS = `(function () {
  var h = document.documentElement.outerHTML.slice(0, 400000), t = document.title, s = [];
  var src = Array.from(document.scripts).map(function (x) { return x.src; }).join(' ') + ' ' + Array.from(document.querySelectorAll('iframe')).map(function (x) { return x.src; }).join(' ');
  return { title: t, text: String(document.body ? document.body.innerText : '').slice(0, 600), src: src,
    challenge: !!document.querySelector('#challenge-form,#challenge-stage,#cf-challenge-running,.cf-browser-verification,#px-captcha,#sec-if-cpt-container'),
    captcha: !!document.querySelector('iframe[src*="recaptcha"],iframe[src*="hcaptcha.com"],iframe[src*="challenges.cloudflare.com"],.g-recaptcha,.h-captcha,.cf-turnstile'),
    password: !!document.querySelector('input[type=password]'), len: h.length };
})()`;

/** @param {{ title:string, text:string, src:string, challenge:boolean, captcha:boolean, password:boolean }} p @param {{name:string}[]} cookies @param {{status:number, headers:object}|null} doc */
function detectProtection(p, cookies, doc) {
  const names = new Set((cookies || []).map((c) => c.name));
  const hd = Object.fromEntries(Object.entries(doc?.headers || {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
  const vendors = [];
  const has = (re) => re.test(p.src || '');
  if (names.has('__cf_bm') || names.has('cf_clearance') || /cloudflare/i.test(hd.server || '') || hd['cf-ray'] || has(/challenges\.cloudflare\.com|cdn-cgi\/challenge/)) vendors.push('cloudflare');
  if (names.has('datadome') || has(/captcha-delivery\.com|datadome/)) vendors.push('datadome');
  if ([...names].some((n) => /^_px/.test(n)) || has(/perimeterx|px-cdn|px-cloud|human-security/)) vendors.push('perimeterx');
  if (names.has('_abck') || names.has('bm_sz') || names.has('ak_bmsc')) vendors.push('akamai');
  if (Object.keys(hd).some((k) => k.startsWith('x-kpsdk')) || has(/\/ips\.js|kpsdk/)) vendors.push('kasada');
  if (has(/imperva|incapsula|_Incapsula_Resource/) || [...names].some((n) => /^(visid_incap|incap_ses)/.test(n))) vendors.push('imperva');
  const t = `${p.title}\n${p.text}`;
  let blocked = '';
  if (p.challenge || /just a moment|attention required|checking your browser|verify you are human|ověř(te|ujeme), že jste člověk|one more step/i.test(t) || hd['cf-mitigated'] === 'challenge') blocked = (vendors[0] || 'unknown') + '-challenge';
  else if (/access denied|request blocked|you have been blocked|pardon our interruption|unusual traffic/i.test(t) && (doc?.status >= 400 || vendors.length)) blocked = (vendors[0] || 'unknown') + '-block';
  else if (p.captcha) blocked = 'captcha';
  else if (doc && (doc.status === 403 || doc.status === 429) && vendors.length) blocked = vendors[0] + '-http-' + doc.status;
  return { vendors, blocked, login: !!p.password };
}

// JSON → tvar (klíče a typy, bez hodnot): model pozná datový model odpovědi bez výpisu celého těla.
function shape(v, d = 0) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return v.length ? `[${shape(v[0], d + 1)}] (${v.length})` : '[]';
  if (typeof v === 'object') {
    if (d > 3) return '{…}';
    const ks = Object.keys(v);
    return '{' + ks.slice(0, 14).map((k) => `${k}: ${shape(v[k], d + 1)}`).join(', ') + (ks.length > 14 ? `, …+${ks.length - 14}` : '') + '}';
  }
  return typeof v;
}

let beautify = null;
function pretty(src) {
  try { beautify = beautify || require('./vendor/js-beautify/beautify.js').js_beautify; return beautify(src, { indent_size: 2, max_preserve_newlines: 2, wrap_line_length: 0 }); } catch { return src; }
}
const isMinified = (src) => { const lines = src.split('\n'); return src.length > 3000 && src.length / lines.length > 250; };

// pozice v textu → řádek:sloupec (0-based)
function posOf(text, idx) {
  let line = 0; let last = -1;
  for (let i = text.indexOf('\n'); i !== -1 && i < idx; i = text.indexOf('\n', i + 1)) { line++; last = i; }
  return { line, col: idx - last - 1 };
}

// ---------------------------------------------------------------- relace
class BrowserSession {
  /**
   * @param {{ wc: Electron.WebContents, fetchText?: (url:string)=>Promise<string>, cookies?: (url:string)=>Promise<any[]>, log?: Function }} o
   */
  constructor(o) {
    this.wc = o.wc;
    this.fetchText = o.fetchText || (async (u) => { const r = await fetch(u, { signal: AbortSignal.timeout(15000) }); return r.text(); });
    this.cookies = o.cookies || (async () => []);
    this.log = o.log || (() => {});
    this.net = []; this.netById = new Map(); this.inflight = new Set(); this.seq = 0;
    this.consoleLog = [];
    this.scripts = new Map(); this.srcCache = new Map(); this.dbg = false;
    this.paused = null; this.pauseWaiters = []; this.autoResume = null;
    this.lastHash = ''; this.lastItems = []; this.world = null; this.docResp = null; this.mouse = { x: 10, y: 10 };
    this.dir = null; this.host = 'page';
  }

  async attach() {
    const d = this.wc.debugger;
    if (!d.isAttached()) d.attach('1.3');
    d.on('message', (_e, m, p) => this.onEvent(m, p));
    d.on('detach', (_e, why) => this.log('[prohlížeč] debugger odpojen', why));
    this.wc.on('console-message', (e, level, message, line, sourceId) => {
      const lv = e?.level ?? level; const msg = e?.message ?? message;
      this.consoleLog.push({ n: ++this.seq, level: typeof lv === 'number' ? ['debug', 'info', 'warning', 'error'][lv] || 'info' : String(lv), text: clip(msg, 600), src: `${e?.sourceId ?? sourceId ?? ''}:${e?.lineNumber ?? line ?? ''}` });
      if (this.consoleLog.length > 500) this.consoleLog.splice(0, 100);
    });
    await this.send('Page.enable');
    await this.send('Network.enable', { maxTotalBufferSize: 60e6, maxResourceBufferSize: 12e6 });
    await this.send('DOM.enable');
    // skryté okno nemá fokus → stránka ignoruje myš (ověřeno 9. 12.: klik i psaní bez účinku); emulace fokusu to spraví
    await this.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
    try { this.mainFrame = (await this.send('Page.getFrameTree')).frameTree.frame.id; } catch {}
  }

  send(method, params = {}, ms = 20000) {
    return Promise.race([this.wc.debugger.sendCommand(method, params), wait(ms).then(() => { throw new Error(`${method} timed out`); })]);
  }

  onEvent(m, p) {
    if (m === 'Network.requestWillBeSent') {
      const top = p.initiator?.stack?.callFrames?.[0];
      const base = this.wc.getURL(); const ini = top ? `${shortUrl(top.url, base)}:${top.lineNumber + 1}` : p.initiator?.url ? shortUrl(p.initiator.url, base) : p.initiator?.type || '';
      const old = this.netById.get(p.requestId);
      const r = { n: ++this.seq, id: p.requestId, method: p.request.method, url: p.request.url, type: p.type || '', t0: p.timestamp, ini, post: p.request.postData ? clip(p.request.postData, 3000) : '', reqHeaders: p.request.headers, frame: p.frameId };
      if (old && p.redirectResponse) { old.status = p.redirectResponse.status; old.done = true; old.redirect = true; }
      this.net.push(r); this.netById.set(p.requestId, r);
      if (!/WebSocket|EventSource/.test(r.type)) this.inflight.add(p.requestId);
      if (this.net.length > 3000) this.net.splice(0, 500);
    } else if (m === 'Network.responseReceived') {
      const r = this.netById.get(p.requestId); if (!r) return;
      r.status = p.response.status; r.mime = p.response.mimeType; r.headers = p.response.headers; r.type = p.type || r.type;
      if (p.type === 'Document' && (!this.mainFrame || p.frameId === this.mainFrame || p.requestId === p.loaderId && !this.docResp)) this.docResp = { status: p.response.status, headers: p.response.headers, url: p.response.url };
    } else if (m === 'Network.loadingFinished') {
      const r = this.netById.get(p.requestId); if (r) { r.size = p.encodedDataLength; r.ms = Math.round((p.timestamp - r.t0) * 1000); r.done = true; }
      this.inflight.delete(p.requestId);
    } else if (m === 'Network.loadingFailed') {
      const r = this.netById.get(p.requestId); if (r) { r.failed = p.blockedReason || p.errorText; r.done = true; }
      this.inflight.delete(p.requestId);
    } else if (m === 'Network.webSocketCreated') {
      this.net.push({ n: ++this.seq, id: p.requestId, method: 'WS', url: p.url, type: 'WebSocket', frames: [], ini: '' });
      this.netById.set(p.requestId, this.net[this.net.length - 1]);
    } else if (m === 'Network.webSocketFrameSent' || m === 'Network.webSocketFrameReceived') {
      const r = this.netById.get(p.requestId); if (r?.frames && r.frames.length < 30) r.frames.push((m.endsWith('Sent') ? '→ ' : '← ') + clip(p.response?.payloadData, 300));
    } else if (m === 'Page.frameNavigated' && !p.frame.parentId) {
      this.mainFrame = p.frame.id; this.world = null;
    } else if (m === 'Input.dragIntercepted') {
      this.dragData = p.data;
    } else if (m === 'Debugger.scriptParsed') {
      if (!p.url && !p.hasSourceURL && p.length < 200) return; // drobné eval kousky
      this.scripts.set(p.scriptId, { id: p.scriptId, url: p.url, len: p.length, module: p.isModule, map: p.sourceMapURL || '', embed: p.embedderName || '', n: this.scripts.size + 1 });
    } else if (m === 'Debugger.paused') {
      this.paused = p; clearTimeout(this.autoResume);
      this.autoResume = setTimeout(() => { if (this.paused) { this.paused = null; this.send('Debugger.resume').catch(() => {}); this.log('[prohlížeč] debugger sám pokračoval po 90 s'); } }, 90000);
      for (const w of this.pauseWaiters.splice(0)) w(p);
    } else if (m === 'Debugger.resumed') {
      this.paused = null;
    }
  }

  // ------------------------------------------------ pomocné
  async ensureWorld() {
    if (this.world) return this.world;
    const tree = await this.send('Page.getFrameTree');
    this.mainFrame = tree.frameTree.frame.id;
    const w = await this.send('Page.createIsolatedWorld', { frameId: this.mainFrame, worldName: 'czek', grantUniveralAccess: false });
    this.world = w.executionContextId;
    return this.world;
  }

  async iso(expr, { byValue = true } = {}) {
    for (let i = 0; i < 2; i++) {
      const ctx = await this.ensureWorld();
      try {
        const r = await this.send('Runtime.evaluate', { expression: expr, contextId: ctx, returnByValue: byValue, awaitPromise: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return byValue ? r.result.value : r.result;
      } catch (e) { if (/context|Cannot find/i.test(e.message) && i === 0) { this.world = null; continue; } throw e; }
    }
    return null;
  }

  async main(expr, ms = 5000) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, timeout: ms, userGesture: false }, ms + 2000);
    if (r.exceptionDetails) throw new Error(clip(r.exceptionDetails.exception?.description || r.exceptionDetails.text, 600));
    return r.result.value;
  }

  async settle(maxMs = 3000, quietMs = 400) {
    const end = Date.now() + maxMs; let quietSince = Date.now();
    await wait(150);
    while (Date.now() < end) {
      if (this.paused) return 'paused';
      if (this.inflight.size || this.wc.isLoading()) quietSince = Date.now();
      else if (Date.now() - quietSince >= quietMs) return 'idle';
      await wait(100);
    }
    return 'busy';
  }

  setDir(dir, url) {
    let host = 'page'; try { host = new URL(url || this.wc.getURL()).host.replace(/[:]/g, '_') || 'page'; } catch {}
    this.host = host;
    this.dir = dir ? path.join(dir, '.czek', 'web', host) : null;
    return this.dir;
  }
  out(...seg) { if (!this.dir) throw new Error('no project folder'); const f = path.join(this.dir, ...seg); fs.mkdirSync(path.dirname(f), { recursive: true }); return f; }
  rel(f) { return f ? path.relative(path.dirname(path.dirname(path.dirname(this.dir))), f).replace(/\\/g, '/') : ''; }

  fmtItem(it) {
    if (it.h) return `${'#'.repeat(Number(it.h))} ${it.t}${it.off ? ' [below]' : ''}`;
    if (it.form != null) return `form ${it.form.trim()}`;
    return `@${it.ref} ${it.role} ${JSON.stringify(it.name)}${it.x ? ' ' + it.x : ''} [${it.box.join(',')}]${it.off ? ' offscreen' : ''}`;
  }

  async snap(selector) {
    const r = await this.iso(`${SNAP_JS}(${JSON.stringify(selector || '')})`);
    if (!r || r.err) throw new Error(r?.err || 'snapshot failed');
    const lines = r.items.map((it) => this.fmtItem(it));
    const h = hash(r.url + '\n' + r.title + '\n' + lines.map((l) => l.replace(/ \[[\d,-]+\]( offscreen)?$/, '')).join('\n'));
    return { ...r, lines, hash: h };
  }

  /** Co model viděl naposledy: řádky a u čísel prvků místo na stránce a třídy (pro popis změn po akci). */
  remember(s) { this.lastItems = s.lines || []; this.lastSeen = new Map((s.items || []).filter((i) => i.ref).map((i) => [i.ref, { x: i.box[0] + (s.sx || 0), y: i.box[1] + (s.sy || 0), c: i.c || '' }])); }

  /** Tytéž prvky, které se posunuly nebo změnily třídu: přehozené záložky a zvýraznění by jinak vypadaly jako „nic se nestalo“. */
  shifted(s) {
    const cls = [], moved = [];
    for (const i of s.items) {
      const o = i.ref && this.lastSeen?.get(i.ref); if (!o) continue;
      const was = new Set(o.c.split(' ').filter(Boolean)), is = new Set((i.c || '').split(' ').filter(Boolean));
      const d = [...[...is].filter((k) => !was.has(k)).map((k) => '+' + k), ...[...was].filter((k) => !is.has(k)).map((k) => '−' + k)];
      const x = i.box[0] + (s.sx || 0), y = i.box[1] + (s.sy || 0), name = `~ @${i.ref} ${i.role} ${JSON.stringify(clip(i.name, 40))}`;
      if (d.length) cls.push(`${name} class ${clip(d.slice(0, 5).join(' '), 90)}`);
      if (Math.abs(x - o.x) > 3 || Math.abs(y - o.y) > 3) moved.push(`${name} moved ${o.x},${o.y} → ${x},${y}`);
    }
    return [...cls.slice(0, 6), ...(moved.length > 8 ? [`~ ${moved.length} elements moved (layout shift)`] : moved)];
  }

  stateLine(h) {
    const same = h === this.lastHash; this.lastHash = h;
    return `state: ${h}${same ? ' (UNCHANGED since your last observation: repeating the same step will give the same result)' : ' (changed)'}`;
  }

  netLine(r, base) {
    const extra = r.frames ? ` ${r.frames.length} frames` : '';
    return `#${r.n} ${r.method} ${r.failed ? 'FAILED ' + r.failed : r.status ?? '…'} ${r.type.toLowerCase()} ${shortUrl(r.url, base)} (${(r.mime || '').replace(/^application\//, '')} ${kb(r.size)}${r.ms != null ? ' ' + r.ms + 'ms' : ''})${r.ini ? ' ← ' + r.ini : ''}${extra}`;
  }

  // ------------------------------------------------ akce: browser
  async open({ url, wait: how = 'load', selector, js, mobile, dir }) {
    if (!/^(https?:\/\/|about:blank$)/i.test(String(url || ''))) {
      // místní dev server (localhost, loopback nebo adresa s portem) běží po http, veřejná doména po https
      if (/^((localhost|127\.0\.0\.1|\[::1\])(:\d+)?|[\w-]+(\.[\w-]+)*:\d+)([\/?#]|$)/i.test(String(url || ''))) url = 'http://' + url;
      else if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(String(url || ''))) url = 'https://' + url;
      else throw new Error('only http(s) URLs (file:, chrome: and others are blocked)');
    }
    this.setDir(dir, url);
    this.net = []; this.netById.clear(); this.inflight.clear(); this.consoleLog = []; this.docResp = null; this.lastHash = '';
    this.scripts.clear(); this.srcCache.clear();
    // this.emu = trvalá emulace stránky (mobil); shot/design ji po dočasné změně vrátí, ne smažou
    this.emu = mobile ? { width: 390, height: 844, deviceScaleFactor: 3, mobile: true } : null;
    await this.restoreEmu();
    await this.send('Emulation.setTouchEmulationEnabled', { enabled: !!mobile }).catch(() => {});
    const t0 = Date.now(); let navErr = '';
    try { await Promise.race([this.wc.loadURL(url), wait(45000).then(() => { throw new Error('page load timed out after 45 s (continuing with what loaded)'); })]); }
    catch (e) { navErr = /ERR_ABORTED/.test(e.message) ? '' : e.message; }
    let missed = '';
    if (how === 'idle') await this.settle(12000, 600);
    else if (how === 'selector' && selector) { if (!await this.poll(`!!document.querySelector(${JSON.stringify(selector)})`, 15000)) missed = `selector ${selector}`; }
    else if (how === 'js' && js) { if (!await this.poll(`!!(${js})`, 15000, true)) missed = `js ${clip(js, 120)}`; }
    else await this.settle(4000, 400);
    const loadMs = Date.now() - t0;
    this.setDir(dir, this.wc.getURL());
    return this.overview((s) => `Opened ${shortUrl(this.wc.getURL())} – HTTP ${this.docResp?.status ?? '?'}, "${clip(s.title, 80)}", ${loadMs} ms${navErr ? ` (${navErr})` : ''}.${missed ? ` WARNING: the awaited ${missed} did NOT appear within 15 s.` : ''}`);
  }

  /** Okno desktopové appky (src/browserApp.js): stránka už běží, jen ji popsat. */
  async openApp({ dir, name, head }) {
    this.app = true;
    this.setDir(dir, 'http://app-' + safe(name, 40));
    await this.poll('document.readyState === "complete" && document.body && document.body.childElementCount > 0', 15000);
    await this.settle(4000, 500);
    this.net = this.net.slice(-200); this.lastHash = '';
    return this.overview((s) => head.replace(/window "[^"]*"/, () => `window "${clip(s.title, 80)}"`));
  }

  async overview(headOf) {
    const finalUrl = this.wc.getURL();
    const s = await this.snap().catch((e) => ({ err: e.message, lines: [], items: [], hash: '------', title: this.wc.getTitle() }));
    this.remember(s);
    const prot = await this.protection();
    const fw = await this.main(FRAMEWORK_JS).catch(() => ({ f: [], st: [] }));
    const scripts = this.net.filter((r) => r.type === 'Script').length;
    const api = this.net.filter((r) => /XHR|Fetch/.test(r.type));
    const lines = [headOf(s), this.stateLine(s.hash)];
    if (prot.blocked) lines.push(`BLOCKED: ${prot.blocked} (anti-bot vendor: ${prot.vendors.join(', ') || 'unknown'}). Do not try to solve or bypass it.`);
    else if (prot.vendors.length) lines.push(`anti-bot present (passive, page loaded fine): ${prot.vendors.join(', ')}`);
    if (prot.login) lines.push('login form on the page (never type the user\'s real credentials; ask the user to log in via handoff)');
    lines.push(`frameworks: ${fw.f.join(', ') || 'none detected (plain HTML/JS?)'}`);
    if (fw.st.length) lines.push(`state roots: ${fw.st.join(' · ')}`);
    lines.push(`requests: ${this.net.length} (${scripts} scripts, ${api.length} xhr/fetch${api.length ? ': ' + api.slice(0, 4).map((r) => `${r.method} ${shortUrl(r.url, finalUrl)} ${r.status ?? ''}`).join(', ') : ''})`);
    const errs = this.consoleLog.filter((c) => c.level === 'error');
    if (errs.length) lines.push(`console errors: ${errs.length} (first: ${clip(errs[0].text, 160)})`);
    lines.push(`interactive elements (${s.items.filter((i) => i.ref).length}, page 1):`);
    lines.push(...s.lines.slice(0, 40));
    if (s.lines.length > 40) lines.push(`… ${s.lines.length - 40} more: browser snapshot page 1`);
    const next = prot.blocked
      ? ['browser handoff (the user solves the check in the czek-ai browser panel, then you continue)', 'or report it as a blocker and use what is public (static HTML via webfetch, a public API, an archive)']
      : ['browser act ref=@eN do=click (refs above)', api.length ? 'browser network (see the API calls)' : 'browser_js scripts (list and search the JavaScript)', 'browser shot question="…" (see the page)'];
    lines.push('next: ' + next.join(' | '));
    return { text: lines.join('\n'), blocked: prot.blocked || '' };
  }

  async poll(expr, ms, mainWorld) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      try { if (mainWorld ? await this.main(expr, 2000) : await this.iso(expr)) return true; } catch {}
      await wait(250);
    }
    return false;
  }

  async protection() {
    try {
      const p = await this.main(PROTECT_JS);
      const cookies = await this.cookies(this.wc.getURL()).catch(() => []);
      return detectProtection(p, cookies, this.docResp);
    } catch { return { vendors: [], blocked: '', login: false }; }
  }

  async snapshot({ selector, page = 1 }) {
    const s = await this.snap(selector);
    this.remember(s);
    const p = Math.max(1, Number(page) || 1); const from = (p - 1) * PAGE;
    const refs = s.items.filter((i) => i.ref).length;
    const lines = [`${shortUrl(s.url)} "${clip(s.title, 80)}" – ${refs} interactive elements${selector ? ` inside ${selector}` : ''}, page ${p}/${Math.max(1, Math.ceil(s.lines.length / PAGE))}, viewport ${s.vw}x${s.vh}, page height ${s.scrollH}.`, this.stateLine(s.hash)];
    lines.push(...s.lines.slice(from, from + PAGE));
    if (s.lines.length > from + PAGE) lines.push(`… more: browser snapshot page ${p + 1}`);
    if (this.dir) { const f = this.out('snapshot.md'); fs.writeFileSync(f, `# ${s.url}\n${s.title}\n\n` + s.lines.join('\n') + '\n'); lines.push(`files: ${this.rel(f)}`); }
    lines.push('next: browser act ref=@eN do=click|fill|hover … | browser_js listeners ref=@eN (what the element does)');
    return { text: lines.join('\n') };
  }

  async act({ ref, do: what = 'click', text = '', key = '', to = '' }) {
    if (this.paused) return { failed: true, text: 'The page is PAUSED in the debugger. Use browser_js paused / step / resume first.' };
    const r0 = String(ref || '').replace(/^@/, '');
    if (!this.lastItems.length) this.remember(await this.snap().catch(() => ({ lines: [], items: [] })));
    const before = this.lastItems;
    const n0 = this.seq; const url0 = this.wc.getURL(); const h0 = this.lastHash;
    let loc = null;
    if (r0) {
      loc = await this.iso(`${LOCATE_JS}(${JSON.stringify(r0)})`);
      if (!loc || loc.err) { await this.snap().catch(() => {}); loc = await this.iso(`${LOCATE_JS}(${JSON.stringify(r0)})`); } // stránka mezitím stejný prvek překreslila
      if (!loc || loc.err) return { failed: true, text: `@${r0} is stale or unknown (the page changed or navigated). Take a fresh browser snapshot and use the new refs.` };
      await wait(jitter(60, 160));
    } else if (!['press', 'scroll'].includes(what)) throw new Error('ref is required for ' + what);
    const notes = [];
    if (what === 'drag') {
      const t0 = String(to || '').replace(/^@/, ''); const off = /^\s*(-?\d+)\s*[,; ]\s*(-?\d+)\s*$/.exec(String(text));
      if (!t0 && !off) throw new Error('drag needs to=@eN (drop on that element) or text="dx,dy" (pixels)');
      const rect = (k) => this.iso(`${RECT_JS}(${JSON.stringify(k)})`);
      if (t0 && (await rect(t0)).err) await this.snap().catch(() => {}); // i cíl mohla stránka mezitím překreslit
      const a = await rect(r0); const b = t0 ? await rect(t0) : { x: a.x + Number(off[1]), y: a.y + Number(off[2]) };
      if (b.err) return { failed: true, text: `@${t0} is stale or unknown (the page changed or navigated). Take a fresh browser snapshot and use the new refs.` };
      loc = { ...loc, ...a, to: b };
    }
    // místo, kde myš uživatele táhne okno: vstup přes DevTools by prošel, skutečný klik ne
    if (this.app && loc && ['click', 'dblclick', 'drag', 'fill', 'type'].includes(what)) {
      const zone = loc.zone;
      if (zone === 'electron') return { failed: true, text: `${what} @${r0} NOT done: this spot is inside -webkit-app-region: drag, so for the user the mouse moves the window and the element never gets the click. Give the element (or its container) -webkit-app-region: no-drag, then try again.` };
      if (zone === 'tauri') return { failed: true, text: `${what} @${r0} NOT done: the element under the mouse has data-tauri-drag-region, so pressing the mouse there moves the whole window instead. Remove the attribute from this element (keep it only on the empty part of the title bar), then try again.` };
    }
    if (loc?.cover && ['click', 'dblclick', 'drag', 'fill', 'type', 'hover'].includes(what)) notes.push(`note: the element is covered by ${loc.cover} (cookie banner/modal?) – the click lands on that; close it first`);
    const paused = new Promise((res) => this.pauseWaiters.push(res));
    const run = this.input(what, loc, r0, text, key);
    const res = await Promise.race([run.then(() => 'done'), paused.then(() => 'paused'), wait(15000).then(() => 'timeout')]);
    if (res === 'paused' || this.paused) return { failed: true, text: `${what} @${r0} → the page PAUSED on a breakpoint.\n` + (await this.pausedText()) };
    if (what === 'drag') notes.push(this.dragData ? 'drag used HTML5 drag and drop (dragstart/dragover/drop).' + (this.html5DragNote?.() || '') : 'drag used plain mouse/pointer events (mousedown, mousemove, mouseup).');
    const st = await this.settle(3500, 400);
    if (st === 'paused') return { failed: true, text: `${what} @${r0} → the page PAUSED on a breakpoint.\n` + (await this.pausedText()) };
    const s = await this.snap().catch(() => null);
    const url1 = this.wc.getURL();
    const lines = [`${what}${r0 ? ' @' + r0 : ''}${key ? ' ' + key : ''} done${url1 !== url0 ? ` → navigated to ${shortUrl(url1)}` : ''}.`];
    const shift = s && url1 === url0 && what !== 'scroll' ? this.shifted(s) : [];
    if (s) {
      if (shift.length && s.hash === this.lastHash) lines.push(`state: ${s.hash} (same elements, see below)`); else lines.push(this.stateLine(s.hash));
      const b = new Set(before.map((l) => l.replace(/ \[[\d,-]+\]( offscreen)?$/, ''))); const a = new Set(s.lines.map((l) => l.replace(/ \[[\d,-]+\]( offscreen)?$/, '')));
      const add = s.lines.filter((l) => !b.has(l.replace(/ \[[\d,-]+\]( offscreen)?$/, ''))); const del = [...b].filter((l) => !a.has(l));
      if (add.length || del.length) { lines.push(`page changes: +${add.length} −${del.length}`); lines.push(...add.slice(0, 15).map((l) => '+ ' + l)); lines.push(...del.slice(0, 8).map((l) => '− ' + l), ...shift); }
      else if (shift.length) lines.push('page changes:', ...shift);
      else lines.push('page changes: none visible');
      this.remember(s);
    }
    const newNet = this.net.filter((r) => r.n > n0 && r.type !== 'Image' && r.type !== 'Font' && r.type !== 'Stylesheet');
    if (newNet.length) { lines.push(`new requests (${newNet.length}):`); lines.push(...newNet.slice(0, 10).map((r) => this.netLine(r, url1))); }
    const errs = this.consoleLog.filter((c) => c.n > n0 && (c.level === 'error' || c.level === 'warning'));
    if (errs.length) { lines.push('console:'); lines.push(...errs.slice(0, 6).map((c) => `${c.level}: ${clip(c.text, 200)}`)); }
    lines.push(...notes);
    if (s && s.hash === h0 && !shift.length && !newNet.length && url1 === url0) lines.push('next: nothing happened – inspect it: browser_js listeners ref=@' + r0 + ' | browser shot | try another element');
    return { text: lines.join('\n') };
  }

  /**
   * Pohyb myši. Ve skrytém okně ho Chromium odloží, dokud nepřijde další událost, a potvrdí až po 1–5 s (klik pak trval 4 s,
   * tažení 15 s). Na potvrzení se proto čeká nejvýš chvilku: další pohyb nebo stisk ten předchozí hned doručí, pořadí zůstane.
   */
  move(x, y, extra = {}) { return Promise.race([this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, ...extra }).catch(() => {}), wait(20)]); }

  async mouseTo(x, y) {
    const steps = 4; const { x: x0, y: y0 } = this.mouse;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps; const e = t * t * (3 - 2 * t);
      await this.move(x0 + (x - x0) * e + (i < steps ? jitter(-3, 3) : 0), y0 + (y - y0) * e + (i < steps ? jitter(-3, 3) : 0));
      await wait(jitter(8, 25));
    }
    this.mouse = { x, y };
  }

  async click(x, y, count = 1) {
    await this.mouseTo(x, y);
    for (let c = 1; c <= count; c++) {
      await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: c });
      await wait(jitter(40, 110));
      await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: c });
    }
  }

  /** Skutečné tažení: stisk, pohyb, puštění. HTML5 drag se zachytí, jinak by Chromium začalo tažení Windows skutečným kurzorem. */
  async drag(a, b) {
    this.dragData = null;
    await this.mouseTo(a.x, a.y);
    await this.send('Input.setInterceptDrags', { enabled: true }).catch(() => {});
    try {
      const M = (type, x, y, extra) => this.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, ...extra });
      // zachycené tažení HTML5: zpráva o něm může přijít až po pár pohybech, první událost musí být vždy dragEnter
      let inside = false;
      const D = async (x, y, last) => {
        for (const type of [...(inside ? [] : ['dragEnter']), 'dragOver', ...(last ? ['drop'] : [])]) await this.send('Input.dispatchDragEvent', { type, x, y, data: this.dragData });
        inside = true;
      };
      await M('mousePressed', a.x, a.y, { clickCount: 1 }); await wait(120);
      for (let i = 1; i <= 14; i++) {
        const x = a.x + (b.x - a.x) * i / 14, y = a.y + (b.y - a.y) * i / 14;
        if (this.dragData) await D(x, y); else await this.move(x, y, { button: 'left', buttons: 1 });
        await wait(25);
      }
      await wait(150);
      if (this.dragData) await D(b.x, b.y, true);
      await M('mouseReleased', b.x, b.y, { clickCount: 1 });
      this.mouse = { x: b.x, y: b.y };
    } finally { await this.send('Input.setInterceptDrags', { enabled: false }).catch(() => {}); }
  }

  async key(k) {
    const K = { Enter: [13, '\r'], Tab: [9, ''], Escape: [27, ''], Backspace: [8, ''], Delete: [46, ''], ArrowUp: [38, ''], ArrowDown: [40, ''], ArrowLeft: [37, ''], ArrowRight: [39, ''], PageDown: [34, ''], PageUp: [33, ''], Home: [36, ''], End: [35, ''], Space: [32, ' '] };
    const [code, txt] = K[k] || [0, k.length === 1 ? k : ''];
    await this.send('Input.dispatchKeyEvent', { type: txt ? 'keyDown' : 'rawKeyDown', key: k === 'Space' ? ' ' : k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k, windowsVirtualKeyCode: code, text: txt || undefined });
    await wait(jitter(20, 60));
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k === 'Space' ? ' ' : k, windowsVirtualKeyCode: code });
  }

  async input(what, loc, ref, text, key) {
    switch (what) {
      case 'click': return this.click(loc.x, loc.y, 1);
      case 'dblclick': return this.click(loc.x, loc.y, 2);
      case 'hover': await this.mouseTo(loc.x, loc.y); return this.move(loc.x, loc.y); // druhý pohyb na místě doručí ten první
      case 'drag': return this.drag(loc, loc.to);
      case 'fill': case 'type': {
        await this.click(loc.x, loc.y, 1);
        if (what === 'fill') await this.iso(`(function(r){var e=window.__czekRefs.get(r).deref(); if(e.isContentEditable){document.getSelection().selectAllChildren(e);} else if(e.select) e.select();})(${JSON.stringify(ref)})`);
        const s = String(text);
        if (what === 'fill' && !s) return this.key('Backspace');
        if (s.length <= 40) for (const ch of s) { await this.send('Input.insertText', { text: ch }); await wait(jitter(25, 80)); }
        else await this.send('Input.insertText', { text: s });
        return key ? this.key(key) : undefined;
      }
      case 'press': return this.key(key || text || 'Enter');
      case 'select': return this.iso(`(function(r,v){var e=window.__czekRefs.get(r).deref(); var o=Array.from(e.options||[]).find(function(o){return o.value===v||o.text.trim()===v}); if(!o) throw new Error('no option '+v); e.value=o.value; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}));})(${JSON.stringify(ref)},${JSON.stringify(String(text))})`);
      case 'scroll': {
        if (loc) return undefined; // LOCATE_JS už prvek posunul doprostřed
        const dy = /up/i.test(text) ? -700 : 700;
        const at = { x: this.mouse.x || 400, y: this.mouse.y || 300 }; let moved = false;
        // i kolečko se ve skrytém okně doručí až s další událostí; bez toho by zpráva po akci hlásila stránku před posunem
        await this.iso('window.__czekScr = 0; if (!window.__czekScrOn) { window.__czekScrOn = 1; addEventListener("scroll", function () { window.__czekScr++; }, true); }').catch(() => {});
        const wheel = this.send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...at, deltaX: 0, deltaY: dy }).catch(() => {});
        for (let i = 0; i < 12 && !moved; i++) { await Promise.race([wheel, wait(60)]); await this.move(at.x, at.y); await wait(40); moved = !!(await this.iso('window.__czekScr').catch(() => 1)); }
        return wait(300);
      }
      default: throw new Error('unknown act: ' + what);
    }
  }

  async shot({ full, ref, dir }) {
    if (this.paused) throw new Error('page is paused in the debugger (resume first)');
    if (dir && !this.dir) this.setDir(dir);
    let clipBox;
    if (ref) { const l = await this.iso(`${LOCATE_JS}(${JSON.stringify(String(ref).replace(/^@/, ''))})`); if (!l || l.err) throw new Error('stale ref, take a new snapshot'); clipBox = { x: Math.max(0, l.x - l.w / 2), y: Math.max(0, l.y - l.h / 2), width: Math.max(1, l.w), height: Math.max(1, l.h), scale: 1 }; }
    let data; let overridden = false;
    try {
      if (full && !clipBox) {
        const m = await this.send('Page.getLayoutMetrics');
        const vw = Math.round(m.cssLayoutViewport.clientWidth); const h = Math.min(12000, Math.ceil(m.cssContentSize.height));
        await this.send('Emulation.setDeviceMetricsOverride', { width: vw, height: h, deviceScaleFactor: 1, mobile: !!this.emu?.mobile }); overridden = true;
        await wait(300);
      }
      // po přesunu view mezi okny první snímek čeká na nový snímek kompozitoru → krátký pokus, invalidate, znovu
      for (let i = 0; i < 3 && !data; i++) { try { data = (await this.send('Page.captureScreenshot', { format: 'png', ...(clipBox ? { clip: clipBox } : {}) }, [2500, 4000, 8000][i])).data; } catch (e) { if (i === 2) throw e; try { this.wc.invalidate(); } catch {} await wait(300); } }
    } finally { if (overridden) await this.restoreEmu(); }
    const buf = Buffer.from(data, 'base64');
    const f = this.out('shots', `${stamp()}${ref ? '-' + safe(ref) : full ? '-full' : ''}.png`);
    fs.writeFileSync(f, buf);
    return { text: `Screenshot of ${shortUrl(this.wc.getURL())} (${full ? 'full page' : ref ? 'element ' + ref : 'viewport'}, ${kb(buf.length)}).\nfiles: ${this.rel(f)}`, png: f };
  }

  consoleText({ level }) {
    const L = level ? this.consoleLog.filter((c) => c.level === level || (level === 'error' && /error|exception/i.test(c.level))) : this.consoleLog;
    const lines = [`${L.length} console messages${level ? ` (${level})` : ''} on ${shortUrl(this.wc.getURL())}, last 50:`];
    lines.push(...L.slice(-50).map((c) => `${c.level}: ${clip(c.text, 300)}${c.src && c.src !== ':' ? ` (${shortUrl(c.src)})` : ''}`));
    return { text: lines.join('\n') };
  }

  async network({ filter, type, body, dir }) {
    const base = this.wc.getURL();
    if (body != null && body !== '') {
      const n = Number(String(body).replace(/^#/, ''));
      const r = this.net.find((x) => x.n === n);
      if (!r) throw new Error(`no request #${n}`);
      const lines = [this.netLine(r, base)];
      if (r.post) lines.push(`request body: ${clip(r.post, 1500)}`);
      const STD = /^(accept(-.*)?|content-type|content-length|user-agent|referer|origin|host|connection|cache-control|pragma|priority|dnt|upgrade-insecure-requests|sec-.*|if-.*|range)$/i;
      const custom = Object.entries(r.reqHeaders || {}).filter(([k]) => !STD.test(k));
      if (custom.length) lines.push('custom request headers: ' + custom.map(([k, v]) => /^(authorization|cookie|proxy-authorization)$|token|secret|password/i.test(k) ? `${k}: (hidden, ${String(v).length} chars)` : `${k}: ${clip(v, 80)}`).join(' · '));
      if (r.frames) lines.push(...r.frames);
      try {
        const b = await this.send('Network.getResponseBody', { requestId: r.id });
        const txt = b.base64Encoded ? Buffer.from(b.body, 'base64').toString('utf8') : b.body;
        if (dir && !this.dir) this.setDir(dir);
        const f = this.out('bodies', `${r.n}-${safe(r.url, 40)}${/json/.test(r.mime || '') ? '.json' : '.txt'}`);
        fs.writeFileSync(f, b.base64Encoded && !/json|text|javascript|xml/.test(r.mime || '') ? Buffer.from(b.body, 'base64') : txt);
        let j = null; try { j = JSON.parse(txt); } catch {}
        lines.push(j ? `response JSON shape: ${shape(j)}` : `response (${kb(txt.length)}): ${clip(txt, 1200)}`);
        lines.push(`files: ${this.rel(f)}`);
      } catch (e) { lines.push(`response body not available (${e.message}); it may have been evicted – reload and catch it right away`); }
      return { text: lines.join('\n') };
    }
    let L = this.net.filter((r) => !/^data:/.test(r.url));
    if (type) { const t = String(type).toLowerCase(); L = L.filter((r) => (t === 'api' ? /xhr|fetch|websocket|eventsource/ : new RegExp(t)).test(r.type.toLowerCase())); }
    if (filter) { let re; try { re = new RegExp(filter, 'i'); } catch { re = { test: (s) => s.includes(filter) }; } L = L.filter((r) => re.test(r.url) || re.test(r.method)); }
    const hosts = {}; for (const r of this.net) { try { const h = new URL(r.url).host; hosts[h] = (hosts[h] || 0) + 1; } catch {} }
    const lines = [`${L.length} requests${filter || type ? ' matching' : ''} (of ${this.net.length}); hosts: ${Object.entries(hosts).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([h, c]) => `${h} ${c}`).join(', ')}`];
    const shown = L.length > 40 ? [...L.filter((r) => /XHR|Fetch|WebSocket|Document/.test(r.type)).slice(-30), ...L.slice(-10)] : L;
    const seen = new Set(); for (const r of shown.sort((a, b) => a.n - b.n)) { if (seen.has(r.n)) continue; seen.add(r.n); lines.push(this.netLine(r, base)); }
    if (this.dir) { const f = this.out('network.json'); fs.writeFileSync(f, JSON.stringify(this.net.map(({ reqHeaders, headers, ...x }) => x), null, 1)); lines.push(`files: ${this.rel(f)}`); }
    lines.push('next: browser network body=<#n> (request + response shape) | browser_js break xhr="<url part>" (who calls it and with what)');
    return { text: lines.join('\n') };
  }

  async storage() {
    const url = this.wc.getURL();
    const c = await this.cookies(url).catch(() => []);
    const st = await this.main(`(async function(){ var f=function(s){var o=[];try{for(var i=0;i<s.length;i++){var k=s.key(i),v=s.getItem(k)||'';o.push(k+' ('+v.length+'): '+v.slice(0,80).replace(/\\s+/g,' '))}}catch(e){o.push('n/a')}return o}; var db=[]; try{db=(await indexedDB.databases()).map(function(d){return d.name})}catch(e){} return {ls:f(localStorage),ss:f(sessionStorage),db:db}; })()`).catch((e) => ({ ls: ['error ' + e.message], ss: [], db: [] }));
    const lines = [`Storage of ${shortUrl(url)}:`, `cookies (${c.length}): ` + c.map((x) => `${x.name}${x.httpOnly ? ' [HttpOnly]' : '=' + clip(x.value, 30)}`).join('; ')];
    lines.push(`localStorage (${st.ls.length}):`, ...st.ls.slice(0, 30).map((x) => '  ' + x));
    lines.push(`sessionStorage (${st.ss.length}):`, ...st.ss.slice(0, 20).map((x) => '  ' + x));
    lines.push(`IndexedDB: ${st.db.join(', ') || 'none'}`);
    return { text: lines.join('\n') };
  }

  async evaluate({ js: src }) {
    if (this.paused) return this.jsEval({ js: src });
    const js = String(src ?? '').trim().replace(/[;\s]+$/, ''); const n0 = this.seq; // „výraz;“ by v závorkách spadl na Unexpected token ';'
    const stmts = (body) => this.main(`(async () => { ${body}\n })().then(r => typeof r === 'string' ? r : JSON.stringify(r))`, 5000);
    const v = await this.main(`(async () => { const __r = await (async () => (${js}\n))(); try { return typeof __r === 'string' ? __r : JSON.stringify(__r, (k, x) => typeof x === 'function' ? 'ƒ ' + String(x).slice(0, 80) : x instanceof Element ? '<' + x.tagName.toLowerCase() + '>' : x); } catch (e) { return String(__r); } })()`, 5000)
      .catch(async (e) => {
        if (/timed out|Execution was terminated|Internal error/.test(e.message)) { await this.send('Runtime.terminateExecution').catch(() => {}); throw new Error('evaluation timed out after 5 s (infinite loop?) and was terminated'); }
        if (!/SyntaxError/.test(e.message)) throw e;
        // víc příkazů: hodnota posledního výrazu jako v konzoli, jinak jen provést (chyba syntaxe se pozná dřív, než se cokoli spustí)
        const cut = Math.max(js.lastIndexOf(';'), js.lastIndexOf('\n')), tail = js.slice(cut + 1).trim();
        if (cut > 0 && tail && !(js[cut] === '\n' && /^[-+*\/.,?:&|=<>%(\[`]/.test(tail)) && !/^(?:return|const|let|var|if|for|while|do|try|switch|throw|function|class|async function|[})\]])/.test(tail)) { try { return await stmts(`${js.slice(0, cut + 1)} return (${tail})`); } catch (e2) { if (!/SyntaxError/.test(e2.message)) throw e2; } }
        return stmts(js);
      });
    await wait(20); const said = this.consoleLog.filter((c) => c.n > n0).slice(0, 30);
    return { text: `result: ${clip(v ?? 'undefined', 4000)}${said.length ? '\nconsole:\n' + clip(said.map((c) => `${c.level}: ${c.text}`).join('\n'), 3000) : ''}` };
  }

  // ------------------------------------------------ design: změřený vzhled jako podklad pro FigCraft
  async restoreEmu() {
    if (this.emu) await this.send('Emulation.setDeviceMetricsOverride', this.emu).catch(() => {});
    else await this.send('Emulation.clearDeviceMetricsOverride').catch(() => {});
  }

  // Měří na šířce rámu FigCraftu (desktop 1440, po open mobile:true 390), ne na šířce panelu (~600 px):
  // jinak agent dostal tablet/mobilní rozvržení jako „desktop“ (živý test 10. 12.: viewport 666×762).
  async design({ dir, width, mobile }) {
    if (this.paused) throw new Error('page is paused in the debugger (resume first)');
    const url = this.wc.getURL();
    if (dir) this.setDir(dir, url);
    const prev = this.emu;
    // mobile:true měří telefon (390) i bez předchozího open mobile (živý test 10. 12.: naměřil 1440)
    const mob = mobile != null ? !!mobile : !!prev?.mobile;
    const w = Math.max(320, Math.min(2560, Number(width) || (mob ? 390 : 1440)));
    this.emu = { width: w, height: mob ? 844 : 900, deviceScaleFactor: mob ? 3 : 1, mobile: mob };
    const files = [];
    let d;
    try {
      await this.restoreEmu();
      await wait(900); // přepočet rozvržení + lazy obrázky / breakpointy Frameru
      d = await this.main(DESIGN.DESIGN_JS, 12000);
      if (!d || !Array.isArray(d.sections)) throw new Error('could not measure the page');
      if (this.dir) {
        const name = `design-${w}-${stamp()}`;
        const f = this.out(`${name}.json`); fs.writeFileSync(f, JSON.stringify(d, null, 1)); files.push(this.rel(f));
        try { const s = await this.shot({ full: true }); const p = this.out(`${name}.png`); fs.renameSync(s.png, p); files.push(this.rel(p)); } catch {}
      }
    } finally { this.emu = prev; await this.restoreEmu(); if (!prev) await this.poll(`innerWidth !== ${w}`, 1500); }
    return { text: DESIGN.summary(d, files) };
  }

  // ------------------------------------------------ cache: celý balík na disk
  async cache({ dir }) {
    const url = this.wc.getURL();
    this.setDir(dir, url);
    const name = `${stamp()}-${safe(new URL(url).pathname, 30)}`;
    const D = (...s) => this.out(name, ...s);
    const files = [];
    const w = (f, data) => { fs.writeFileSync(f, data); files.push(f); return f; };
    const html = await this.main('document.documentElement.outerHTML', 8000).catch(() => '');
    w(D('page.html'), html);
    try { const m = await this.send('Page.captureSnapshot', { format: 'mhtml' }, 30000); w(D('page.mhtml'), m.data); } catch {}
    try { const s = await this.shot({ full: true }); const f = D('page.png'); fs.renameSync(s.png, f); files.push(f); } catch {}
    const s = await this.snap().catch(() => null); if (s) w(D('snapshot.md'), `# ${s.url}\n${s.title}\n\n${s.lines.join('\n')}\n`);
    w(D('network.json'), JSON.stringify(this.net.map(({ reqHeaders, headers, ...x }) => x), null, 1));
    w(D('console.json'), JSON.stringify(this.consoleLog, null, 1));
    const st = await this.storage().catch(() => null); if (st) w(D('storage.txt'), st.text);
    const fw = await this.main(FRAMEWORK_JS).catch(() => ({ f: [], st: [] }));
    const sc = await this.dumpScripts(D('scripts'));
    const maps = await this.dumpSourceMaps(D('sources'));
    const meta = { url, title: this.wc.getTitle(), at: new Date().toISOString(), status: this.docResp?.status, frameworks: fw.f, state: fw.st, requests: this.net.length, scripts: sc.count, sourceFiles: maps.files, userAgent: this.wc.getUserAgent() };
    w(D('meta.json'), JSON.stringify(meta, null, 1));
    const root = path.dirname(D('meta.json'));
    return { text: [`Cached ${shortUrl(url)} to ${this.rel(root)}/ (offline, read it with normal file tools instead of reloading):`,
      `page.html, page.mhtml, page.png, snapshot.md, network.json (${this.net.length} requests), console.json, storage.txt, meta.json`,
      `scripts/ ${sc.count} scripts (${sc.pretty} pretty-printed *.pretty.js)${maps.files ? `, sources/ ${maps.files} original source files from source maps` : ', no source maps'}`,
      'next: grep in the cache folder (e.g. "fetch(" or "/api/") | read sources/ first when present (original, unminified code) | browser_js break text="…" to watch it run'].join('\n'), dirPath: root };
  }

  // ------------------------------------------------ reverse engineering JS
  async ensureDebugger() {
    if (this.dbg) return;
    await this.send('Debugger.enable', { maxScriptsCacheSize: 100e6 });
    await this.send('DOMDebugger.setXHRBreakpoint', { url: '' }).then(() => this.send('DOMDebugger.removeXHRBreakpoint', { url: '' })).catch(() => {});
    this.dbg = true;
    await wait(300); // scriptParsed pro už načtené skripty
  }

  async source(id) {
    if (this.srcCache.has(id)) return this.srcCache.get(id);
    const r = await this.send('Debugger.getScriptSource', { scriptId: String(id) });
    const src = r.scriptSource || '';
    this.srcCache.set(id, src);
    return src;
  }

  scriptName(s) { const base = this.wc.getURL(); return s.url ? (s.url === base ? '(inline) ' + shortUrl(s.url) : shortUrl(s.url, base)) : s.embed ? '(inline)' : '(eval)'; }

  async dumpScripts(folder) {
    await this.ensureDebugger();
    let count = 0; let pc = 0;
    for (const s of this.scripts.values()) {
      if (count >= 400) break;
      let src; try { src = await this.source(s.id); } catch { continue; }
      if (!src) continue;
      fs.mkdirSync(folder, { recursive: true });
      const nm = `s${s.n}-${safe(s.url ? new URL(s.url).pathname : 'inline', 40)}${/\.m?js$/.test(s.url || '') ? '' : '.js'}`;
      fs.writeFileSync(path.join(folder, nm), src); count++;
      if (isMinified(src)) { fs.writeFileSync(path.join(folder, nm.replace(/\.m?js$/, '') + '.pretty.js'), pretty(src)); pc++; }
      s.file = path.join(folder, nm);
    }
    return { count, pretty: pc };
  }

  async dumpSourceMaps(folder) {
    let files = 0; let bytes = 0;
    for (const s of this.scripts.values()) {
      if (!s.map || files > 3000 || bytes > 40e6) continue;
      try {
        let txt;
        if (s.map.startsWith('data:')) { const i = s.map.indexOf(','); txt = /;base64/.test(s.map.slice(0, i)) ? Buffer.from(s.map.slice(i + 1), 'base64').toString('utf8') : decodeURIComponent(s.map.slice(i + 1)); }
        else txt = await this.fetchText(new URL(s.map, s.url || this.wc.getURL()).href);
        const m = JSON.parse(txt);
        (m.sources || []).forEach((src, i) => {
          const c = m.sourcesContent?.[i]; if (c == null || files > 3000) return;
          const rel = String(src).replace(/^[a-z-]+:\/\/+/i, '').replace(/^\/+/, '').split(/[\\/]/).filter((p) => p && p !== '..' && p !== '.').map((p) => p.replace(/[<>:"|?*]/g, '_')).join('/');
          if (!rel || /node_modules\//.test(rel)) return;
          const f = path.join(folder, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, c); files++; bytes += c.length;
        });
        s.mapOk = true;
      } catch (e) { s.mapErr = e.message; }
    }
    return { files };
  }

  async jsScripts({ dir }) {
    await this.ensureDebugger();
    if (dir) this.setDir(dir, this.wc.getURL());
    const folder = this.dir ? this.out('scripts', 'x').replace(/[\\/]x$/, '') : null;
    if (folder) await this.dumpScripts(folder);
    const list = [...this.scripts.values()];
    const lines = [`${list.length} scripts on ${shortUrl(this.wc.getURL())}${folder ? `, sources saved to ${this.rel(folder)}/ (grep them with your normal tools)` : ''}:`];
    for (const s of list.slice(0, 60)) lines.push(`s${s.n} ${this.scriptName(s)} ${kb(s.len)}${s.module ? ' module' : ''}${s.map ? ' sourcemap' : ''}${s.file && isMinified(this.srcCache.get(s.id) || '') ? ' minified(→ .pretty.js)' : ''}`);
    if (list.length > 60) lines.push(`… ${list.length - 60} more (all are in the folder)`);
    if (list.some((s) => s.map)) lines.push('source maps found: browser cache extracts the original source files (much easier to read)');
    lines.push('next: browser_js search pattern="fetch(|/api/|apiKey" | browser_js source id=sN line=… | browser_js break text="…"');
    return { text: lines.join('\n') };
  }

  sid(id) { const n = Number(String(id).replace(/^s/, '')); const s = [...this.scripts.values()].find((x) => x.n === n || x.id === String(id)); if (!s) throw new Error(`no script ${id} (run browser_js scripts first)`); return s; }

  async jsSource({ id, line = 1, lines: count = 80 }) {
    await this.ensureDebugger();
    const s = this.sid(id); let src = await this.source(s.id);
    const min = isMinified(src); if (min) src = pretty(src);
    const L = src.split('\n'); const from = Math.max(1, Number(line) || 1); const n = Math.min(200, Number(count) || 80);
    const out = [`s${s.n} ${this.scriptName(s)}${min ? ' (minified, shown pretty-printed; line numbers are of the pretty version)' : ''}, lines ${from}-${Math.min(L.length, from + n - 1)} of ${L.length}:`];
    for (let i = from - 1; i < Math.min(L.length, from - 1 + n); i++) out.push(`${i + 1}: ${clip(L[i], 300)}`);
    if (from - 1 + n < L.length) out.push(`… next: browser_js source id=s${s.n} line=${from + n}`);
    return { text: out.join('\n') };
  }

  async jsSearch({ pattern, regex }) {
    await this.ensureDebugger();
    if (!pattern) throw new Error('pattern is required');
    let re; try { re = new RegExp(regex === false ? pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : pattern, 'gi'); } catch { re = new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'); }
    const hits = []; let total = 0;
    for (const s of this.scripts.values()) {
      let src; try { src = await this.source(s.id); } catch { continue; }
      re.lastIndex = 0; let m; let k = 0;
      while ((m = re.exec(src)) && k < 200) {
        k++; total++;
        if (hits.length < 30) { const p = posOf(src, m.index); hits.push(`s${s.n} ${this.scriptName(s)}:${p.line + 1}:${p.col + 1}  …${src.slice(Math.max(0, m.index - 70), m.index + m[0].length + 90).replace(/\s+/g, ' ')}…`); }
        if (!m[0].length) re.lastIndex++;
      }
    }
    return { text: [`${total} matches for /${pattern}/ in ${this.scripts.size} scripts${total > 30 ? ' (first 30)' : ''}:`, ...hits, total ? 'next: browser_js break text="<exact code from a match>" id=sN | browser_js source id=sN line=N' : 'next: try another name, or browser cache (source maps may contain it under its original name)'].join('\n') };
  }

  async nodeOf(ref) {
    const r = await this.iso(`(function(r){var w=window.__czekRefs&&window.__czekRefs.get(r);var e=w&&w.deref();return e&&e.isConnected?e:null})(${JSON.stringify(String(ref).replace(/^@/, ''))})`, { byValue: false });
    if (!r || r.subtype === 'null' || !r.objectId) throw new Error('stale ref, take a new browser snapshot');
    const d = await this.send('DOM.describeNode', { objectId: r.objectId });
    const m = await this.send('DOM.resolveNode', { backendNodeId: d.node.backendNodeId }); // hlavní svět
    return { objectId: m.object.objectId, backend: d.node.backendNodeId };
  }

  async jsListeners({ ref }) {
    await this.ensureDebugger();
    const { objectId } = await this.nodeOf(ref);
    const lines = [`What @${String(ref).replace(/^@/, '')} does:`];
    // framework handlery (React props, Vue 3 invokers) přímo na prvku a předcích
    const fw = await this.send('Runtime.callFunctionOn', { objectId, returnByValue: true, functionDeclaration: `function(){ var out=[], el=this, d=0; while(el && d<6){ for (var k in el){ if(/^__reactProps\\$/.test(k)){ var p=el[k]; for (var n in p) if(/^on[A-Z]/.test(n) && typeof p[n]==='function') out.push('React '+n+' on <'+el.tagName.toLowerCase()+'>'+(d?' (ancestor '+d+')':'')+': '+String(p[n]).slice(0,160).replace(/\\s+/g,' ')); } if(k==='_vei'){ for (var n2 in el._vei) out.push('Vue '+n2+' on <'+el.tagName.toLowerCase()+'>'+(d?' (ancestor '+d+')':'')+': '+String(el._vei[n2].value).slice(0,160).replace(/\\s+/g,' ')); } } el=el.parentElement; d++; } return out; }` }).catch(() => null);
    const fwl = fw?.result?.value || [];
    if (fwl.length) lines.push(...fwl.slice(0, 12));
    // nativní posluchače na prvku, předcích, document a window (delegace)
    const chain = await this.send('Runtime.callFunctionOn', { objectId, functionDeclaration: 'function(){ var a=[], e=this; while(e){ a.push(e); e=e.parentElement; } a.push(document, window); return a; }' });
    const props = await this.send('Runtime.getProperties', { objectId: chain.result.objectId, ownProperties: true });
    let shown = 0;
    for (const p of props.result.filter((x) => /^\d+$/.test(x.name))) {
      if (shown >= 25) break;
      const ls = await this.send('DOMDebugger.getEventListeners', { objectId: p.value.objectId }).catch(() => ({ listeners: [] }));
      const who = p.value.description || p.value.className;
      for (const l of ls.listeners.filter((x) => !/^(pointer|mouse)(move|over|out|enter|leave)$|^(scroll|wheel|resize|load|DOMContentLoaded|visibilitychange|beforeunload|unload|message|error)$/.test(x.type) || Number(p.name) === 0)) {
        if (shown >= 25) break;
        const s = this.scripts.get(l.scriptId);
        let code = '';
        if (l.handler?.objectId) { const t = await this.send('Runtime.callFunctionOn', { objectId: l.handler.objectId, functionDeclaration: 'function(){return String(this).slice(0,140)}', returnByValue: true }).catch(() => null); code = (t?.result?.value || '').replace(/\s+/g, ' '); }
        lines.push(`${l.type} on ${clip(who, 40)}${Number(p.name) ? ` (ancestor ${p.name})` : ''} → ${s ? `s${s.n} ${this.scriptName(s)}` : 'script ' + l.scriptId}:${l.lineNumber + 1}:${l.columnNumber + 1}  ${clip(code, 140)}`);
        shown++;
      }
    }
    if (lines.length === 1) lines.push('no listeners found on it or its ancestors (maybe it is a plain link/form, or the handler is attached by a framework not detected)');
    lines.push('next: browser_js break event=click (pause in the handler on the next click) | browser_js source id=sN line=N');
    return { text: lines.join('\n') };
  }

  async jsFramework() {
    const fw = await this.main(FRAMEWORK_JS);
    return { text: [`frameworks: ${fw.f.join(', ') || 'none detected'}`, ...(fw.st.length ? ['state roots (read them with browser eval js="…"):', ...fw.st.map((x) => '  ' + x)] : ['no global state roots found'])].join('\n') };
  }

  async jsBreak({ text, id, xhr, event, clear }) {
    await this.ensureDebugger();
    if (clear) {
      for (const b of this.bps || []) await this.send('Debugger.removeBreakpoint', { breakpointId: b }).catch(() => {});
      for (const x of this.xhrBps || []) await this.send('DOMDebugger.removeXHRBreakpoint', { url: x }).catch(() => {});
      for (const e of this.evBps || []) await this.send('DOMDebugger.removeEventListenerBreakpoint', { eventName: e }).catch(() => {});
      this.bps = []; this.xhrBps = []; this.evBps = [];
      return { text: 'All breakpoints removed.' };
    }
    if (xhr != null && xhr !== '') { await this.send('DOMDebugger.setXHRBreakpoint', { url: String(xhr) }); (this.xhrBps = this.xhrBps || []).push(String(xhr)); return { text: `Breakpoint: any XHR/fetch whose URL contains "${xhr}" pauses the page before it is sent.\nnext: trigger it (browser act …, or browser open to reload); the result shows the call stack and variables` }; }
    if (event) { await this.send('DOMDebugger.setEventListenerBreakpoint', { eventName: String(event) }); (this.evBps = this.evBps || []).push(String(event)); return { text: `Breakpoint: the next "${event}" event handler pauses the page.\nnext: trigger it with browser act` }; }
    if (!text) throw new Error('give text (exact code to pause at), xhr (URL part) or event (e.g. click)');
    const cands = id ? [this.sid(id)] : [...this.scripts.values()];
    for (const s of cands) {
      let src; try { src = await this.source(s.id); } catch { continue; }
      const i = src.indexOf(text);
      if (i < 0) continue;
      const p = posOf(src, i);
      const b = await this.send('Debugger.setBreakpoint', { location: { scriptId: s.id, lineNumber: p.line, columnNumber: p.col } });
      (this.bps = this.bps || []).push(b.breakpointId);
      return { text: `Breakpoint at s${s.n} ${this.scriptName(s)}:${p.line + 1}:${p.col + 1} (…${src.slice(i, i + 80).replace(/\s+/g, ' ')}…).\nnext: trigger it (browser act / reload with browser open); the result shows the call stack and variables` };
    }
    throw new Error(`"${clip(text, 60)}" not found in any script (copy it exactly from browser_js search output)`);
  }

  async pausedText() {
    const p = this.paused; if (!p) return 'The page is not paused.';
    const lines = [`PAUSED (${p.reason}${p.data?.url ? ' ' + shortUrl(p.data.url) : p.data?.eventName ? ' ' + p.data.eventName : ''}). Auto-resumes after 90 s.`, 'call stack:'];
    for (const f of p.callFrames.slice(0, 8)) {
      const s = this.scripts.get(f.location.scriptId); let code = '';
      try { const src = await this.source(f.location.scriptId); const ln = src.split('\n')[f.location.lineNumber] || ''; const c = f.location.columnNumber || 0; code = ln.slice(Math.max(0, c - 40), c + 80).replace(/\s+/g, ' '); } catch {}
      lines.push(`  ${f.functionName || '(anonymous)'} @ ${s ? `s${s.n} ${this.scriptName(s)}` : f.url || f.location.scriptId}:${f.location.lineNumber + 1}:${(f.location.columnNumber || 0) + 1}  ${clip(code, 120)}`);
    }
    const top = p.callFrames[0];
    for (const sc of (top?.scopeChain || []).filter((x) => x.type === 'local' || x.type === 'closure' || x.type === 'block').slice(0, 3)) {
      const pr = await this.send('Runtime.getProperties', { objectId: sc.object.objectId, ownProperties: true, generatePreview: true }).catch(() => ({ result: [] }));
      const vars = pr.result.filter((v) => v.name !== 'this').slice(0, 25).map((v) => `${v.name}=${clip(v.value?.preview ? v.value.description + ' ' + JSON.stringify(v.value.preview.properties?.map((q) => q.name + ':' + q.value).slice(0, 6)) : v.value?.description ?? v.value?.value ?? (v.value?.type || '?'), 140)}`);
      if (vars.length) lines.push(`${sc.type} scope: ${vars.join(', ')}`);
    }
    lines.push('next: browser_js eval js="<expr>" (evaluated in this paused frame) | browser_js step | browser_js resume');
    return lines.join('\n');
  }

  async jsPaused() { return { text: await this.pausedText() }; }

  async jsStep({ into }) {
    if (!this.paused) return { text: 'The page is not paused.' };
    const pr = new Promise((res) => this.pauseWaiters.push(res));
    await this.send(into === 'out' ? 'Debugger.stepOut' : into ? 'Debugger.stepInto' : 'Debugger.stepOver');
    const r = await Promise.race([pr.then(() => 'p'), wait(3000).then(() => 't')]);
    return { text: r === 'p' ? await this.pausedText() : 'Stepped; the page is running again (no further pause within 3 s).' };
  }

  async jsResume() {
    if (!this.paused) return { text: 'The page is not paused.' };
    clearTimeout(this.autoResume); this.paused = null;
    await this.send('Debugger.resume');
    await this.settle(2500, 400);
    return { text: 'Resumed.' };
  }

  async jsEval({ js }) {
    if (!this.paused) return this.evaluate({ js });
    const r = await this.send('Debugger.evaluateOnCallFrame', { callFrameId: this.paused.callFrames[0].callFrameId, expression: `(() => { try { const v = (${js}); return typeof v === 'string' ? v : JSON.stringify(v); } catch (e) { return 'Error: ' + e.message; } })()`, returnByValue: true, timeout: 4000 });
    return { text: `result (in paused frame): ${clip(r.result?.value ?? r.result?.description ?? 'undefined', 4000)}` };
  }
}

module.exports = { BrowserSession, detectProtection, shape, isMinified, posOf, SNAP_JS };
