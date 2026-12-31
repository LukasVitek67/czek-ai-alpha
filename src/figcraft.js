'use strict';
// FigCraft (storytold/figcraft, MIT OR Apache-2.0) = plátno czek-ai. Uživatel 2. 12.: „ekvivalent Claude Design přímo
// v appce, který agent perfektně ovládá“ a „funkční jádro z existující funkční appky, integrované v appce, ne další okno“.
// Webové vydání FigCraftu (celý editor ve WebAssembly) czek-ai stáhne (připnutá verze + SHA-256 z SHA256SUMS.txt
// vydání), rozbalí do <data>/figcraft-web/<verze> a servíruje z 127.0.0.1; okno OpenCode ho ukazuje v panelu vedle chatu.
// Agent ho ovládá oficiálním API webového vydání `window.figcraft` (?control, docs/control-protocol.md FigCraftu) –
// stejné příkazy jako MCP server FigCraftu.
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn } = require('child_process');

const VERSION = '0.19.0';
const ZIP = `figcraft-web-${VERSION}.zip`;
const URL_ZIP = `https://github.com/storytold/figcraft/releases/download/v${VERSION}/${ZIP}`;
const SHA256 = 'db0ac66af79f44a65d6f797d9687b82f0318f1d8d0e82f0ed6902d4874658302'; // ze SHA256SUMS.txt vydání v0.19.0

const webDir = (root) => path.join(root, VERSION);
const ready = (root) => fs.existsSync(path.join(webDir(root), 'index.html'));

const run = (cmd, args, cwd, ms) => new Promise((resolve) => {
  let err = '';
  const p = spawn(cmd, args, { cwd, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  const t = setTimeout(() => { try { p.kill(); } catch {} }, ms);
  p.stderr.on('data', (d) => { err += d; if (err.length > 4000) err = err.slice(-4000); });
  p.on('error', (e) => { clearTimeout(t); resolve({ ok: false, err: e.message }); });
  p.on('close', (code) => { clearTimeout(t); resolve({ ok: code === 0, err: err.trim().split('\n').pop() || `exit ${code}` }); });
});

/** Rozbalení zipu: Windows tar.exe (bsdtar) umí zip; jinde unzip, nebo bsdtar. */
async function unzip(file, dir) {
  if (process.platform === 'win32') {
    const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    return run(fs.existsSync(tar) ? tar : 'tar', ['-xf', file, '-C', dir], dir, 5 * 60e3);
  }
  const u = await run('unzip', ['-q', '-o', file, '-d', dir], dir, 5 * 60e3);
  return u.ok ? u : run('bsdtar', ['-xf', file, '-C', dir], dir, 5 * 60e3);
}

/**
 * Stáhne a rozbalí webové vydání (když ještě není). → { ok, dir, skipped?, error?, ms }
 * @param {{ log?: Function, url?: string, sha256?: string }} o  url/sha256 jen pro testy
 */
async function ensureWeb(root, o = {}) {
  const log = o.log || (() => {});
  const t0 = Date.now();
  if (ready(root)) return { ok: true, dir: webDir(root), skipped: true, ms: 0 };
  fs.mkdirSync(root, { recursive: true });
  const work = fs.mkdtempSync(path.join(root, '.dl-'));
  try {
    const r = await fetch(o.url || URL_ZIP, { signal: AbortSignal.timeout(10 * 60e3) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    const sum = crypto.createHash('sha256').update(buf).digest('hex');
    if (sum !== (o.sha256 || SHA256)) throw new Error(`kontrolní součet nesedí (${sum.slice(0, 12)}…) – soubor se nepoužije`);
    const file = path.join(work, 'web.zip');
    fs.writeFileSync(file, buf);
    const x = await unzip(file, work);
    if (!x.ok) throw new Error('rozbalení: ' + x.err);
    const top = fs.readdirSync(work, { withFileTypes: true }).find((e) => e.isDirectory() && fs.existsSync(path.join(work, e.name, 'index.html')));
    if (!top) throw new Error('v archivu chybí index.html');
    const dst = webDir(root);
    fs.rmSync(dst, { recursive: true, force: true });
    fs.renameSync(path.join(work, top.name), dst);
    for (const e of fs.readdirSync(root, { withFileTypes: true })) { // starší verze pryč
      if (e.isDirectory() && /^\d+\.\d+\.\d+$/.test(e.name) && e.name !== VERSION) fs.rmSync(path.join(root, e.name), { recursive: true, force: true });
    }
    log('[plátno] FigCraft', VERSION, 'stažen a ověřen', `${Date.now() - t0} ms`);
    return { ok: true, dir: dst, ms: Date.now() - t0 };
  } catch (e) {
    log('[plátno] stažení FigCraftu selhalo', e.message);
    return { ok: false, error: e.message, ms: Date.now() - t0 };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8' };

/**
 * Server jen na 127.0.0.1 s tokenem: /fc/<token>/… = webové vydání FigCraftu, POST /api/<token>/<akce> = nástroj design.
 * @param {{ webRoot: () => string|null, api: (action: string, body: object) => Promise<object> }} o
 */
function createServer(o) {
  const token = o.token || crypto.randomBytes(18).toString('hex');
  const tokOk = (t) => { const a = Buffer.from(String(t || '')), b = Buffer.from(token); return a.length === b.length && crypto.timingSafeEqual(a, b); };
  const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', connection: 'close' }); res.end(JSON.stringify(body)); };
  // Ladění: CZEK_FC_REQLOG=<soubor> = záznam každé požadavku (kdo přišel, co vyšlo, kde stah stihl)
  const reqLog = process.env.CZEK_FC_REQLOG ? (m) => { try { fs.appendFileSync(process.env.CZEK_FC_REQLOG, new Date().toISOString() + ' ' + m + '\n'); } catch {} } : () => {};
  const srv = http.createServer(async (req, res) => {
    try {
      reqLog('REQ ' + req.method + ' ' + req.url);
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(String(req.headers.host || ''))) return json(res, 403, { error: 'host' });
      const u = new URL(req.url, 'http://x');
      const seg = u.pathname.split('/');
      if (seg[1] === 'fc' && tokOk(seg[2])) {
        const root = o.webRoot();
        if (!root) return json(res, 503, { error: 'FigCraft is not downloaded yet' });
        const rel = decodeURIComponent(seg.slice(3).join('/')) || 'index.html';
        const file = path.resolve(root, rel);
        if (!file.startsWith(path.resolve(root) + path.sep)) return json(res, 403, { error: 'path' });
        let st; try { st = fs.statSync(file); } catch { return json(res, 404, { error: 'not found' }); }
        if (!st.isFile()) return json(res, 404, { error: 'not a file' });
        const ext = path.extname(file).toLowerCase();
        res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'content-length': st.size, 'x-content-type-options': 'nosniff',
          'cache-control': /\.(wasm|js)$/.test(ext) ? 'public, max-age=31536000, immutable' : 'no-cache' });
        return fs.createReadStream(file).pipe(res);
      }
      if (seg[1] === 'api' && tokOk(seg[2]) && req.method === 'POST') {
        let b = '';
        for await (const c of req) { b += c; if (b.length > 40_000_000) return json(res, 413, { error: 'too big' }); }
        let body; try { body = JSON.parse(b || '{}'); } catch { return json(res, 400, { error: 'json' }); }
        if (typeof body.dir !== 'string' || !path.isAbsolute(body.dir)) return json(res, 400, { error: 'dir (absolute project directory) required' });
        try { return json(res, 200, await o.api(seg[3] || '', body)); } catch (e) { return json(res, 200, { error: e.message }); }
      }
      return json(res, 404, { error: 'not found' });
    } catch (e) { try { json(res, 500, { error: e.message }); } catch {} }
  });
  return {
    token,
    listen: (port = 0) => new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(port, '127.0.0.1', () => resolve(srv.address().port)); }),
    get port() { return srv.address()?.port; },
    appUrl(author) { return `http://127.0.0.1:${srv.address().port}/fc/${token}/index.html?control${author ? '&author=' + encodeURIComponent(author) : ''}`; },
    appBase() { return `http://127.0.0.1:${srv.address().port}/fc/${token}/`; },
    apiUrl() { return `http://127.0.0.1:${srv.address().port}/api/${token}`; },
    close: () => new Promise((r) => srv.close(() => r())),
  };
}

module.exports = { VERSION, URL_ZIP, SHA256, webDir, ready, ensureWeb, createServer, unzip };
