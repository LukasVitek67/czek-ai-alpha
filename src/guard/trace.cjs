'use strict';
// Záznam úplně všeho (uživatel 2. 1. 2027: „logovat absolutně 100 % … akcí, trafiky … proč a co nefunguje“). Jeden modul pro tři procesy: appku
// (src/trace.js), plugin v OpenCode (src/guard/index.mjs) a OmniRoute (`node --require trace.cjs`). Bez závislostí, v Nodu i v Bunu.
// Zapnuto = existuje soubor VSE ve složce záznamu, takže přepnutí platí hned a nic se kvůli němu nerestartuje. Vypnuté nestojí nic: na síť se
// nepřipojuje vůbec.
//   <logs>/vse/<den>T<hodina>.<proces>.jsonl       { t, p, src, kind, msg, d }   řádek = jedna událost
//   <logs>/vse/<den>T<hodina>.<proces>.text.jsonl  { h, s } nebo { h, j }        dlouhý text nebo část dat, každá jednou za hodinu (soubor je úplný sám o sobě); v d je jen { $: otisk, n } / { $j: otisk }
// Proč otisky: každý krok agenta posílá znovu celou konverzaci přes čtyři vrstvy. Bez nich by hodina práce měla gigabajty.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const FLAG = 'VSE', LONG = 1000, PART = 800, STREAM_MS = 1000, STREAM_BYTES = 32768, BIG = 16000, BODY_MAX = 40e6;

// ---- klíče a hesla se nikdy nezapisují
const KEY_RES = [
  /sk-or-v1-[A-Za-z0-9]{20,}/g, /sk-ant-[A-Za-z0-9_-]{20,}/g, /sk-[A-Za-z0-9_-]{20,}/g, /nvapi-[A-Za-z0-9_-]{20,}/g,
  /gsk_[A-Za-z0-9]{20,}/g, /AIza[A-Za-z0-9_-]{30,}/g, /hf_[A-Za-z0-9]{20,}/g, /gh[pousr]_[A-Za-z0-9]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g, /xai-[A-Za-z0-9]{20,}/g, /csk-[A-Za-z0-9]{20,}/g,
  // přihlašovací údaje v URL (ftp://uživatel:heslo@…) → „ftp://***“ (27. 11. heslo k FTP z příkazu agenta)
  /[a-z][a-z0-9+.-]*:\/\/[^\s:/@"'<>]+:[^\s@/"'<>]+@/gi,
];
const SECRET_NAME = /^(?:authorization|proxy-authorization|cookie|set-cookie|.*(?:api[-_]?key|[-_]key|secret|password|passwd|passphrase|credential).*|(?:.*[-_])?token|.*(?:access|refresh|auth|id|session|bearer|csrf)[-_]?token|accesstoken|refreshtoken|idtoken|code_verifier|code_challenge|otp|pin|jwt|heslo|klic|apikey)$/i;
const IN_TEXT = /((?:\\*["'])(?:[\w-]*(?:api[-_]?key|secret|password|passwd|(?:access|refresh|auth|id|session|bearer)[-_]?token)|token|code_verifier|authorization|cookie)(?:\\*["'])\s*:\s*\\*["'])([^"'\\]{6,})/gi;
const IN_KEY = /((?:\\*["'])(?:key|secret)(?:\\*["'])\s*:\s*\\*["'])(?=[^"'\\]*\d)([^\s"'\\]{16,})/gi;
const IN_URL = /([?&](?:key|token|access_token|refresh_token|id_token|api_key|apikey|code|client_secret|sig|signature|password|auth)=)[^&#\s"'<>\\]{4,}/gi, BEARER = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/g;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), day = (t = Date.now()) => new Date(t).toISOString().slice(0, 13), sha = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);

class Trace {
  constructor({ dir, name = 'app', secrets = () => [] } = {}) {
    Object.assign(this, { dir, name, secrets, on: false, queue: [], texts: [], seen: new Map(), bodies: new Map(), learned: new Set(), re: null, reAt: 0, reSize: -1, busy: null, n: 0, id: 0, watchers: [], stamp: day(), run: Date.now().toString(36).slice(-5) });
    for (const [k, v] of Object.entries(process.env)) if (/KEY|TOKEN|SECRET|PASSWORD/i.test(k) && v && /^[^\s/\\]{12,}$/.test(v)) this.learned.add(v); // klíče poskytovatelů z prostředí
  }
  /** Chyba samotného záznamu: nesmí nic rozbít, ale musí být vidět, jinak by v záznamu něco chybělo potichu. */
  oops(where, e) { this.failed ||= new Set(); const k = where + e?.message; if (this.failed.has(k)) return; this.failed.add(k); this.write('trace', 'error', `záznam: ${where} selhal: ${e?.message}`, { error: e }); }
  nid(c) { return `${this.name}-${this.run}-${c}${++this.id}`; }
  forget() { this.seen.clear(); this.bodies.clear(); this.queue = []; this.texts = []; }
  flag() { return path.join(this.dir, FLAG); }
  /** Zapnout nebo vypnout podle souboru VSE. Hlavní proces soubor vytváří, ostatní ho sledují. */
  set(on) { if (!this.dir || on === this.on) return; this.on = on; if (on) { try { fs.mkdirSync(this.dir, { recursive: true }); } catch { /* ohlásí zápis */ } } for (const f of this.watchers) try { f(on); } catch (e) { this.oops('zapnutí', e); } if (!on) this.flushSync(); }
  watch(ms = 1500) { const look = () => { let on = false; try { on = fs.existsSync(this.flag()); } catch { /* ne */ } this.set(on); }; look(); const t = setInterval(look, ms); t.unref?.(); process.once?.('exit', () => this.flushSync()); return this; }
  onChange(f) { this.watchers.push(f); if (this.on) f(true); }
  /** Hodnota z hlavičky s klíčem: od té chvíle se maskuje všude, i když jeho tvar neznáme. */
  learn(v) { const k = String(v || '').replace(/^(?:Bearer|Basic)\s+/i, '').trim(); if (k.length >= 12 && this.learned.size < 200) this.learned.add(k); }
  mask(text) {
    let s = String(text); for (const re of KEY_RES) s = s.replace(re, (m) => m.slice(0, 6) + '***');
    s = s.replace(BEARER, '$1 ***').replace(IN_URL, '$1***').replace(IN_TEXT, '$1***').replace(IN_KEY, '$1***');
    if (Date.now() - this.reAt > 20000 || this.learned.size !== this.reSize) { this.reAt = Date.now(); this.reSize = this.learned.size; let l = []; try { l = [...this.learned, ...(this.secrets() || [])].filter((x) => typeof x === 'string' && x.length >= 8); } catch { /* jen tvary */ } this.re = l.length ? new RegExp([...new Set(l)].sort((a, b) => b.length - a.length).map(esc).join('|'), 'g') : null; }
    return this.re ? s.replace(this.re, '***klíč***') : s;
  }
  store(raw, json) { // dlouhý text jednou za soubor; otisk z původního znění, maskuje se jen při prvním zápisu
    const h = sha(raw); if (this.seen.has(h)) return h;
    if (this.seen.size > 300000) this.seen.clear(); this.seen.set(h, 1); const s = this.mask(raw); this.texts.push(json ? `{"h":"${h}","j":${s}}` : JSON.stringify({ h, s })); this.kick(); return h;
  }
  pack(v, key = '', depth = 0) {
    if (typeof v === 'string') return key && v.length > 3 && (SECRET_NAME.test(key) || (/^(?:key|secret)$/i.test(key) && /^(?=.*\d)\S{16,}$/.test(v))) ? '***' : v.length > LONG ? { $: this.store(v), n: v.length } : this.mask(v);
    if (typeof v === 'bigint') return String(v); if (typeof v === 'function') return '[funkce]'; if (v === null || typeof v !== 'object') return v;
    if (v instanceof Error) return { name: v.name, message: this.mask(v.message), stack: this.mask(String(v.stack || '').slice(0, 4000)), code: v.code, cause: v.cause ? this.mask(String(v.cause?.message || v.cause)) : undefined };
    if (ArrayBuffer.isView(v) || v instanceof ArrayBuffer) return { bytes: v.byteLength }; if (depth > 12) return '[hluboko]'; if (v instanceof Map || v instanceof Set) v = [...v];
    if (v instanceof Date) return v.toISOString(); if (typeof v.toJSON === 'function') try { v = v.toJSON(); } catch { return '[nejde převést]'; }
    if (v === null || typeof v !== 'object') return v;
    const big = (x) => { if (!x || typeof x !== 'object' || x.$ || x.$j) return x; const s = JSON.stringify(x); return s && s.length > PART ? { $j: this.store(s, true) } : x; };
    if (Array.isArray(v)) return v.map((x) => big(this.pack(x, '', depth + 1)));
    const o = {}; for (const k of Object.keys(v)) { let x; try { x = v[k]; } catch { continue; } if (x !== undefined) o[k] = this.pack(x, k, depth + 1); } return o;
  }
  /** Velké části dat stranou po jedné: id a časy kolem nich se liší pokaždé, obsah bývá stejný. */
  squeeze(d) { if (!d || typeof d !== 'object' || d.$ || d.$j) return d; for (const k of Object.keys(d)) { const v = d[k]; if (!v || typeof v !== 'object' || v.$ || v.$j) continue; if (k === 'body') { this.squeeze(v); continue; } const s = JSON.stringify(v); if (s && s.length > 4000) d[k] = { $j: this.store(s, true) }; } return d; }
  /** Velký text rozebere jiné vlákno: 2. 1. 2027 appka stála 4,2 s nad odpovědí s jedním starým chatem (9,6 MB). Tady zůstane jen otisk. */
  aside(s, json) {
    const h = sha(s); if (this.seen.has(h)) return h; if (this.helper === undefined) try { const { Worker } = require('worker_threads'), w = (this.helper = new Worker(fs.readFileSync(__filename, 'utf8'), { eval: true, workerData: { czekTrace: { dir: this.dir, name: this.name + '-v' } } })); this.waiting = 0; w.on('message', (n) => { this.waiting -= n; }); w.on('error', (e) => { this.helper = null; this.oops('vlákno', e); }); w.unref(); } catch (e) { this.helper = null; this.oops('vlákno', e); }
    if (!this.helper) return null; if (this.waiting + s.length > 2e8) return ''; this.seen.set(h, 1); this.waiting += s.length; let keys = []; try { keys = [...this.learned, ...(this.secrets() || [])]; } catch { keys = [...this.learned]; } this.helper.postMessage({ h, s, json, stamp: this.stamp, keys }); return h;
  }
  /** Stejné tělo podruhé (dotaz dokola, totéž v okně i v appce) se znovu nerozebírá. */
  body(s) { if (s.length > BIG) { const a = this.aside(s, true); if (a !== null) return a ? { $j: a } : { vynecháno: s.length }; } const h = sha(s); let r = this.bodies.get(h); if (!r) { const v = this.pack(JSON.parse(s)), x = JSON.stringify(v); r = x.length > 4000 ? { $j: this.store(x, true) } : v; if (this.bodies.size > 5000) this.bodies.clear(); this.bodies.set(h, r); } return r; }
  write(src, kind, msg, data, t = Date.now()) {
    if (!this.on) return; const now = day(); if (now !== this.stamp) { this.flushSync(); this.stamp = now; this.seen.clear(); this.bodies.clear(); } try { const r = { t: new Date(t).toISOString(), p: this.name, src, kind, msg: this.mask(String(msg ?? '')).slice(0, 2000) }; if (data !== undefined) { let d; try { d = this.pack(data); } catch (e) { d = { nezapsáno: this.mask(e.message) }; } r.d = this.squeeze(d); }
      this.queue.push(JSON.stringify(r)); this.n++; this.kick(); } catch { /* záznam nesmí shodit appku */ }
  }
  files(d = this.stamp) { return [path.join(this.dir, `${d}.${this.name}.jsonl`), path.join(this.dir, `${d}.${this.name}.text.jsonl`)]; }
  kick() { if (this.timer) return; this.timer = setTimeout(() => { this.timer = null; this.flush(); }, 250); this.timer.unref?.(); }
  take() { const a = this.queue, b = this.texts; this.queue = []; this.texts = []; return [a.length ? a.join('\n') + '\n' : '', b.length ? b.join('\n') + '\n' : '']; }
  flush() { if (this.busy) return this.busy; const [f, g] = this.files(), [a, b] = this.take(); if (!a && !b) return Promise.resolve(); const raw = RAW; this.busy = (async () => { try { if (b) await raw.append(g, b); if (a) await raw.append(f, a); } catch { /* plný disk */ } finally { this.busy = null; if (this.queue.length || this.texts.length) this.kick(); } })(); return this.busy; }
  flushSync() { try { const [f, g] = this.files(), [a, b] = this.take(); if (b) RAW.appendSync(g, b); if (a) RAW.appendSync(f, a); } catch { /* nic */ } }
}
const RAW = { append: fs.promises.appendFile.bind(fs.promises), appendSync: fs.appendFileSync.bind(fs) }; // původní funkce: zápis záznamu se sám nezaznamenává

// ---- síť
const heads = (T, h) => { const o = {}; const put = (k, v) => { k = String(k); if (/^(?:authorization|proxy-authorization|x-api-key|api-key|x-goog-api-key)$/i.test(k)) T.learn(v); o[k.toLowerCase()] = SECRET_NAME.test(k) ? '***' : T.mask(Array.isArray(v) ? v.join(', ') : String(v)); };
  if (Array.isArray(h)) for (let i = 0; i + 1 < h.length; i += 2) put(h[i], h[i + 1]); else if (h && typeof h.forEach === 'function' && !(h instanceof Map && !h.size)) h.forEach((v, k) => put(k, v)); else for (const [k, v] of Object.entries(h || {})) put(k, v); return o; };
const unzip = (buf, enc) => { const z = require('zlib'); try { return /br/.test(enc) ? z.brotliDecompressSync(buf) : /zstd/.test(enc) && z.zstdDecompressSync ? z.zstdDecompressSync(buf) : /gzip/.test(enc) ? z.gunzipSync(buf) : z.inflateSync(buf); } catch { return null; } };
const readable = (type, buf) => /json|text|xml|javascript|x-www-form|event-stream|graphql/i.test(type || '') || (!/image|audio|video|font|octet|zip|pdf|wasm/i.test(type || '') && !buf.subarray(0, 512).includes(0));
/** Sbírá tělo po kouskách. Proud (SSE) zapisuje průběžně, takže je vidět, kdy která část přišla; obyčejné tělo najednou na konci. */
class Body {
  constructor(T, src, id, side, type = '', enc = '') { Object.assign(this, { T, src, id, side, type, enc, list: [], size: 0, total: 0, part: 0, at: 0, first: 0, stream: /event-stream|ndjson/i.test(type) }); }
  add(c, e) { if (c == null || c === '') return; let b; try { b = typeof c === 'string' ? Buffer.from(c, typeof e === 'string' ? e : 'utf8') : Buffer.from(c.buffer ? c.buffer : c, c.byteOffset || 0, c.byteLength ?? c.length); } catch { return; }
    this.first ||= Date.now(); this.total += b.length; if (this.size < BODY_MAX) { this.list.push(Buffer.from(b)); this.size += b.length; } if (this.stream && !this.enc && (this.size > STREAM_BYTES || (this.at && Date.now() - this.at > STREAM_MS))) this.piece(); this.at ||= Date.now(); }
  piece() { if (!this.list.length) return; const s = Buffer.concat(this.list).toString('utf8'); this.list = []; this.size = 0; this.at = Date.now(); this.T.write(this.src, 'stream', `${this.side === 'in' ? '←' : '→'} část ${++this.part} (${s.length} znaků)`, { id: this.id, side: this.side, text: s }); }
  end() { if (this.stream && !this.enc) { this.piece(); return { bytes: this.total, parts: this.part, firstAt: this.first || undefined }; } if (!this.total) return undefined; let b = Buffer.concat(this.list); this.list = []; if (this.enc && !/identity/.test(this.enc)) b = unzip(b, this.enc) || b; if (!readable(this.type, b)) return { bytes: this.total, type: this.type };
    const s = b.toString('utf8'); if (s.length > LONG && /^\s*[{[]/.test(s)) try { return { bytes: this.total, json: this.T.body(s) }; } catch { /* není celý JSON */ } if (s.length > BIG) { const a = this.T.aside(s, false); if (a) return { bytes: this.total, text: { $: a, n: s.length } }; } return { bytes: this.total, text: s }; }
}
const short = (u) => String(u || '').replace(/\?.*$/, (q) => (q.length > 60 ? q.slice(0, 60) + '…' : q));
/** Node (appka, OmniRoute): hlášení samotného Nodu, do spojení se nezasahuje. skip(url) = co nezapisovat. */
function tapNode(T, { skip = () => false } = {}) {
  let dc; try { dc = require('diagnostics_channel'); } catch { return; } const live = new WeakMap(), subs = [], on = (name, f) => subs.push([name, (m) => { try { if (T.on) f(m); } catch (e) { T.oops(name, e); } }]);
  // fetch (undici)
  on('undici:request:create', ({ request: r }) => { const url = String(r.origin || '') + r.path; if (skip(url)) return; const h = heads(T, Array.isArray(r.headers) ? r.headers : String(r.headers || '').split('\r\n').flatMap((l) => { const i = l.indexOf(':'); return i > 0 ? [l.slice(0, i), l.slice(i + 1).trim()] : []; })), id = T.nid('f'), x = { id, url, t: Date.now(), method: r.method, out: new Body(T, 'net', id, 'out', h['content-type']) }; live.set(r, x); x.head = h; if (typeof r.body === 'string' || ArrayBuffer.isView(r.body)) { x.whole = true; x.out.add(r.body); } });
  on('undici:request:bodyChunkSent', ({ request: r, chunk }) => { const x = live.get(r); if (x && !x.whole) x.out.add(chunk); });
  const sent = (x) => { if (x.told) return; x.told = true; T.write('net', 'request', `→ ${x.method} ${short(x.url)}`, { id: x.id, method: x.method, url: x.url, headers: x.head, body: x.out.end() }, x.t); };
  on('undici:request:bodySent', ({ request: r }) => { const x = live.get(r); if (x) sent(x); });
  on('undici:request:headers', ({ request: r, response: s }) => { const x = live.get(r); if (!x) return; sent(x); const h = heads(T, Array.isArray(s.headers) ? s.headers.map((b) => b.toString()) : s.headers); x.status = s.statusCode; x.in = new Body(T, 'net', x.id, 'in', h['content-type'], h['content-encoding']); T.write('net', 'headers', `← ${s.statusCode} ${short(x.url)} (${Date.now() - x.t} ms)`, { id: x.id, status: s.statusCode, headers: h, ms: Date.now() - x.t }); });
  on('undici:request:bodyChunkReceived', ({ request: r, chunk }) => live.get(r)?.in?.add(chunk));
  const over = (r, error) => { const x = live.get(r); if (!x) return; live.delete(r); sent(x); T.write('net', error ? 'error' : 'response', `${error ? 'CHYBA' : '←'} ${x.status || ''} ${x.method} ${short(x.url)} (${Date.now() - x.t} ms)${error ? ': ' + (error.message || error) : ''}`, { id: x.id, status: x.status, ms: Date.now() - x.t, body: x.in?.end(), error: error || undefined }); };
  on('undici:request:trailers', ({ request: r }) => over(r)); on('undici:request:error', ({ request: r, error }) => over(r, error));
  // http a https: klient
  on('http.client.request.created', ({ request: q }) => { const url = `${q.protocol || 'http:'}//${q.getHeader?.('host') || q.host || ''}${q.path}`; if (skip(url)) return; const id = T.nid('h'), x = { id, url, t: Date.now(), method: q.method, out: new Body(T, 'net', id, 'out', String(q.getHeader?.('content-type') || '')) }; live.set(q, x); wrapOut(q, x.out, () => { x.head = heads(T, q.getHeaders?.()); x.out.type = x.head['content-type'] || ''; sent(x); }); q.once('error', (e) => { if (!x.done) { x.done = true; sent(x); T.write('net', 'error', `CHYBA ${x.method} ${short(url)}: ${e.message}`, { id, ms: Date.now() - x.t, error: e }); } }); });
  on('http.client.response.finish', ({ request: q, response: s }) => { const x = live.get(q); if (!x || x.in) return; sent(x); const h = heads(T, s.headers); x.in = new Body(T, 'net', x.id, 'in', h['content-type'], h['content-encoding']); T.write('net', 'headers', `← ${s.statusCode} ${short(x.url)} (${Date.now() - x.t} ms)`, { id: x.id, status: s.statusCode, headers: h, ms: Date.now() - x.t });
    wrapIn(s, x.in, () => { if (x.done) return; x.done = true; T.write('net', 'response', `← ${s.statusCode} ${x.method} ${short(x.url)} (${Date.now() - x.t} ms)`, { id: x.id, status: s.statusCode, ms: Date.now() - x.t, complete: s.complete, body: x.in.end() }); }); });
  // http: naše servery (závod modelů, brány, hlídač…)
  on('http.server.request.start', ({ request: q, response: s, server }) => { const port = q.socket?.localPort || server?.address?.()?.port, url = `http://127.0.0.1:${port}${q.url}`; if (skip(url)) return; const id = T.nid('s'), t = Date.now(), h = heads(T, q.headers), a = new Body(T, 'server', id, 'in', h['content-type'], h['content-encoding']); let b = null, told = false, wh = null;
    const got = () => { if (told) return; told = true; T.write('server', 'request', `⇒ ${q.method} ${short(url)}`, { id, method: q.method, url, headers: h, body: a.end() }, t); }; wrapIn(q, a, got); if (q.method === 'GET' || q.method === 'HEAD') got();
    const wasWH = s.writeHead; s.writeHead = function (_code, msg, hdr) { const x = typeof msg === 'string' ? hdr : msg; if (x && typeof x === 'object') wh = x; return wasWH.apply(this, arguments); };
    const open = () => { if (b) return b; got(); const o = { ...heads(T, s.getHeaders()), ...(wh ? heads(T, wh) : null) }; b = new Body(T, 'server', id, 'out', o['content-type'], o['content-encoding']); T.write('server', 'headers', `⇐ ${s.statusCode} ${short(url)} (${Date.now() - t} ms)`, { id, status: s.statusCode, headers: o, ms: Date.now() - t }); return b; };
    for (const k of ['write', 'end']) { const was = s[k]; s[k] = function (c, e, f) { const r = was.apply(this, arguments); try { const box = open(); if (typeof c !== 'function') box.add(c, e); } catch { /* nic */ } return r; }; }
    s.once('close', () => { try { const body = open().end(); T.write('server', s.writableFinished ? 'response' : 'aborted', `⇐ ${s.statusCode} ${q.method} ${short(url)} (${Date.now() - t} ms)${s.writableFinished ? '' : ' přerušeno'}`, { id, status: s.statusCode, ms: Date.now() - t, body }); } catch { /* nic */ } }); });
  T.onChange((v) => { for (const [n, f] of subs) v ? dc.subscribe(n, f) : dc.unsubscribe(n, f); });
}
function wrapOut(q, box, done) { for (const k of ['write', 'end']) { const was = q[k]; q[k] = function (c, e) { try { if (typeof c !== 'function') box.add(c, e); } catch { /* nic */ } const r = was.apply(this, arguments); if (k === 'end') done(); return r; }; } }
/** Tělo příchozí zprávy: push() volá Node sám, takže čtení programem se nijak nemění. */
function wrapIn(m, box, done) { const was = m.push; m.push = function (c) { try { if (c === null) done(); else box.add(c, arguments[1]); } catch { /* nic */ } return was.apply(this, arguments); }; m.once('close', () => { try { done(); } catch { /* nic */ } }); }

/** Bun (OpenCode): hlášení Nodu tam nejsou, obalí se fetch. Odpověď se předává po stejných kouskách a zrušení čtení projde až ke zdroji. */
function tapFetch(T, { skip = () => false } = {}) {
  const real = globalThis.fetch; if (!real || real.czekTrace) return;
  const wrapped = async function (input, init) {
    if (!T.on) return real.apply(this, arguments); let x; try { const url = String(input?.url || input), m = String(init?.method || input?.method || 'GET').toUpperCase(); if (skip(url)) return real.apply(this, arguments); const id = T.nid('f'), h = heads(T, init?.headers instanceof Headers ? init.headers : init?.headers ? new Headers(init.headers) : input?.headers), b = new Body(T, 'net', id, 'out', h['content-type']), raw = init?.body; if (typeof raw === 'string' || ArrayBuffer.isView(raw)) b.add(raw); x = { id, url, m, t: Date.now() }; T.write('net', 'request', `→ ${m} ${short(url)}`, { id, method: m, url, headers: h, body: b.end() ?? (raw ? { note: 'tělo jako proud' } : undefined) }, x.t); } catch { return real.apply(this, arguments); }
    let r; try { r = await real.apply(this, arguments); } catch (e) { T.write('net', 'error', `CHYBA ${x.m} ${short(x.url)} (${Date.now() - x.t} ms): ${e?.message || e}`, { id: x.id, ms: Date.now() - x.t, error: e }); throw e; }
    try {
      const h = heads(T, r.headers); T.write('net', 'headers', `← ${r.status} ${short(x.url)} (${Date.now() - x.t} ms)`, { id: x.id, status: r.status, headers: h, ms: Date.now() - x.t }); const box = new Body(T, 'net', x.id, 'in', h['content-type']); let over = false;
      const end = (error, stop) => { if (over) return; over = true; T.write('net', error ? 'error' : stop ? 'aborted' : 'response', `${error ? 'CHYBA' : '←'} ${r.status} ${x.m} ${short(x.url)} (${Date.now() - x.t} ms)${stop ? ' zrušeno' : ''}`, { id: x.id, status: r.status, ms: Date.now() - x.t, body: box.end(), error: error || undefined }); };
      if (!r.body) { end(); return r; } const rd = r.body.getReader(); const body = new ReadableStream({ async pull(c) { try { const { done, value } = await rd.read(); if (done) { end(); c.close(); return; } box.add(value); c.enqueue(value); } catch (e) { end(e); c.error(e); } }, cancel(why) { end(null, true); return rd.cancel(why); } });
      const out = new Response(body, { status: r.status, statusText: r.statusText, headers: r.headers }); for (const k of ['url', 'redirected', 'type']) try { Object.defineProperty(out, k, { value: r[k] }); } catch { /* nejde */ } return out;
    } catch (e) { T.write('net', 'error', 'odpověď se nepovedlo zaznamenat: ' + e.message, { id: x.id }); return r; }
  };
  wrapped.czekTrace = true; for (const k of Object.keys(real)) try { wrapped[k] = real[k]; } catch { /* jen pro čtení */ } globalThis.fetch = wrapped;
}

/** Spouštěné programy: co, s čím, jak dlouho, jak skončily. */
function tapSpawn(T) {
  const cp = require('child_process'), P = cp.ChildProcess?.prototype; if (!P || P.czekTrace) return; const was = P.spawn; P.czekTrace = true;
  P.spawn = function (o) { const t = Date.now(), r = was.apply(this, arguments); if (T.on) try { const cmd = (o.args || []).join(' ').slice(0, 300), pid = this.pid; T.write('process', 'spawn', `spuštěn ${path.basename(String(o.file || ''))} (${pid ?? 'nejde'}): ${cmd}`, { pid, file: o.file, args: o.args, cwd: o.cwd, code: r || undefined }); this.once('exit', (code, signal) => T.write('process', 'exit', `skončil ${path.basename(String(o.file || ''))} (${pid}) kód ${code ?? signal} po ${Date.now() - t} ms`, { pid, code, signal, ms: Date.now() - t })); this.once('error', (e) => T.write('process', 'error', `nespustil se ${o.file}: ${e.message}`, { file: o.file, error: e })); } catch { /* nic */ } return r; };
  for (const k of ['spawnSync', 'execFileSync', 'execSync']) { const f = cp[k]; cp[k] = function (file, a) { if (!T.on) return f.apply(this, arguments); const t = Date.now(); let err; try { const r = f.apply(this, arguments); err = r?.error; return r; } catch (e) { err = e; throw e; } finally { T.write('process', 'sync', `${k} ${String(file).slice(0, 120)} (${Date.now() - t} ms, appka mezitím stála)`, { file, args: Array.isArray(a) ? a : undefined, ms: Date.now() - t, error: err || undefined }); } }; }
}
/** Zápisy, přejmenování a mazání souborů. Obsah se nezapisuje, jen cesta a velikost. */
function tapFiles(T, skip = () => false) {
  if (fs.czekTrace) return; try { Object.defineProperty(fs, 'czekTrace', { value: true }); } catch { return; }
  const note = (k, a, t, err) => { const p = String(a[0]); if (skip(p)) return; const two = /^(?:rename|copyFile|cp|link|symlink)/.test(k), size = /^(?:write|append)/.test(k) ? (typeof a[1] === 'string' ? Buffer.byteLength(a[1]) : a[1]?.byteLength) : undefined; T.write('files', k.replace(/Sync$/, ''), `${k} ${p}${two ? ' → ' + a[1] : ''}${size !== undefined ? ` (${size} B)` : ''}${err ? ' CHYBA ' + (err.code || err.message) : ''}`, { path: p, to: two ? String(a[1]) : undefined, bytes: size, ms: Date.now() - t, error: err ? err.code || err.message : undefined }); };
  let inside = false; // appendFileSync volá uvnitř writeFileSync: zapíše se jednou
  const ops = ['writeFile', 'appendFile', 'rename', 'unlink', 'rm', 'rmdir', 'mkdir', 'copyFile', 'cp', 'symlink'];
  for (const k of ops) {
    const sync = fs[k + 'Sync']; if (sync) fs[k + 'Sync'] = function (...a) { if (!T.on || inside) return sync.apply(this, a); inside = true; const t = Date.now(); let err; try { return sync.apply(this, a); } catch (e) { err = e; throw e; } finally { inside = false; try { note(k + 'Sync', a, t, err); } catch { /* nic */ } } };
    const cb = fs[k]; if (cb) fs[k] = function (...a) { const f = a.at(-1); if (!T.on || typeof f !== 'function') return cb.apply(this, a); const t = Date.now(); a[a.length - 1] = function (e) { try { note(k, a, t, e); } catch { /* nic */ } return f.apply(this, arguments); }; return cb.apply(this, a); };
    const pr = fs.promises[k]; if (pr) fs.promises[k] = async function (...a) { if (!T.on) return pr.apply(this, a); const t = Date.now(); let err; try { return await pr.apply(this, a); } catch (e) { err = e; throw e; } finally { try { note(k, a, t, err); } catch { /* nic */ } } };
  }
}

/** Háčky pluginu: co do něj přišlo, co změnil a jak dlouho to trvalo. */
function tapHooks(T, hooks) {
  const last = new Map();
  for (const name of Object.keys(hooks)) { const was = hooks[name]; if (typeof was !== 'function' || name === 'event') continue;
    hooks[name] = async function (input, output) {
      if (!T.on) return was.apply(this, arguments); const t = Date.now(), list = Array.isArray(output?.messages) ? output.messages : null, snap = (v) => { try { return JSON.stringify(v); } catch { return ''; } }; let a = list ? list.map(snap) : snap(output), err;
      try { return await was.apply(this, arguments); } catch (e) { err = e; throw e; } finally {
        try {
          const ms = Date.now() - t, sid = input?.sessionID || list?.find((m) => m?.info?.sessionID)?.info.sessionID, who = input?.tool || input?.toolID || ''; let d;
          if (list) { const now = output.messages, b = now.map(snap), had = new Set(a), changed = []; b.forEach((x, i) => { if (!had.has(x)) changed.push({ i, id: now[i]?.info?.id, role: now[i]?.info?.role, before: a[i] && a[i] !== x && now[i]?.info?.id && a[i].includes(now[i].info.id) ? JSON.parse(a[i]) : undefined, after: now[i] }); }); d = { zpráv: now.length, znaků: b.reduce((n, x) => n + x.length, 0), předtím: a.reduce((n, x) => n + x.length, 0), změněné: changed }; }
          else { const b = snap(output); d = { input, ...(a === b ? { output } : { před: a ? JSON.parse(a) : undefined, po: output }) }; }
          const key = name + '|' + who, sig = sha(snap(d)); if (!err && ms < 50 && last.get(key) === sig) T.write('guard', 'hook', `${name} ${who} beze změny od minula (${ms} ms)`, { sid, ms }); else T.write('guard', err ? 'hook-error' : 'hook', `${name}${who ? ' ' + who : ''} (${ms} ms)${err ? ' ZASTAVENO: ' + err.message : ''}`, { sid, ms, ...d, error: err || undefined }); last.set(key, sig); if (last.size > 500) last.delete(last.keys().next().value);
        } catch { /* nic */ }
      }
    }; }
  return hooks;
}

module.exports = { Body, heads, Trace, tapNode, tapFetch, tapSpawn, tapFiles, tapHooks, KEY_RES, SECRET_NAME, FLAG, day };

// Druhé vlákno zapisovače (aside): rozebere, zamaskuje a zapíše velký text pod otiskem, který už v záznamu je.
{ let wt = null; try { wt = require('worker_threads'); } catch { /* nejsou */ }
  if (wt && !wt.isMainThread && wt.workerData?.czekTrace) { const T = new Trace(wt.workerData.czekTrace); T.on = true;
    wt.parentPort.on('message', ({ h, s, json, stamp, keys }) => { try { if (T.stamp !== stamp) { T.flushSync(); T.stamp = stamp; T.seen.clear(); } for (const k of keys) T.learned.add(k); let v; try { v = json ? T.pack(JSON.parse(s)) : undefined; } catch { /* není celý JSON */ } T.texts.push(JSON.stringify(v === undefined ? { h, s: T.mask(s) } : { h, j: v })); T.kick(); } catch { /* záznam nesmí nic shodit */ } wt.parentPort.postMessage(s.length); }); } }

// OmniRoute: node --require trace.cjs (složku dává appka v CZEK_TRACE_DIR)
if (process.env.CZEK_TRACE_PROC && process.env.CZEK_TRACE_DIR && !globalThis.__czekTrace) {
  const T = (globalThis.__czekTrace = new Trace({ dir: process.env.CZEK_TRACE_DIR, name: process.env.CZEK_TRACE_PROC })); T.watch(); tapNode(T); tapSpawn(T);
  process.on('uncaughtExceptionMonitor', (e) => { T.write('process', 'crash', 'nezachycená chyba: ' + e.message, { error: e }); T.flushSync(); });
}
