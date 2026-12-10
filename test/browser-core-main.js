'use strict';
// Electron část testu test/browser-core.js: skrytý prohlížeč czek-ai (src/browserMain.js) proti místní testovací SPA.
const { app } = require('electron');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-browser-'));
app.setPath('userData', path.join(tmp, 'ud'));
const proj = path.join(tmp, 'proj'); fs.mkdirSync(proj, { recursive: true });

const pad = Array.from({ length: 120 }, (_, i) => `var v${i}=function(a){return a*${i}+"${'x'.repeat(20)}"};`).join('');
const APP_JS = `(function(){${pad}window.sign=function(x){return"S"+x*31};document.getElementById("buy").addEventListener("click",function(){var id=7;fetch("/api/cart",{method:"POST",headers:{"content-type":"application/json","x-sig":window.sign(id)},body:JSON.stringify({id:id})}).then(function(r){return r.json()}).then(function(j){var b=document.createElement("button");b.textContent="Checkout "+j.total;document.getElementById("out").appendChild(b)})});console.error("boom from app")})();\n//# sourceMappingURL=/app.js.map`;
const MAP = JSON.stringify({ version: 3, file: 'app.js', sources: ['webpack://shop/src/cart.js', 'webpack://shop/node_modules/x/index.js'], sourcesContent: ['export function sign(x) {\n  return "S" + x * 31;\n}\n', 'module.exports = 1;'], names: [], mappings: '' });
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Test Shop</title></head><body>
<h1>Shop</h1><form id="search" action="/search" method="get"><input id="q" name="q" placeholder="Hledat"></form>
<button id="buy">Buy now</button><div id="out"></div><a href="/page2">Page two</a>
<div style="cursor:pointer" onclick="this.textContent='clicked'">Fake div button</div>
<script>window.__NEXT_DATA__={buildId:"abc",props:{pageProps:{items:[1,2]}}};</script>
<script src="/app.js"></script></body></html>`;
const CF = '<!doctype html><html><head><title>Just a moment...</title></head><body><div id="challenge-form">Checking your browser</div></body></html>';

const server = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  if (u === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE); }
  if (u === '/app.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(APP_JS); }
  if (u === '/app.js.map') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(MAP); }
  if (u === '/api/cart') { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, got: JSON.parse(b || '{}'), items: [{ id: 7, name: 'Hrnek', price: 3 }], total: 3 })); }); return; }
  if (u === '/cf') { res.writeHead(403, { 'content-type': 'text/html', server: 'cloudflare', 'cf-ray': '123-PRG' }); return res.end(CF); }
  res.writeHead(404); res.end('nope');
});

const results = [];
const ok = (name, cond, info = '') => { results.push({ name, ok: !!cond, info: cond ? '' : String(info).slice(0, 1500) }); console.log((cond ? 'OK   ' : 'FAIL ') + name + (cond ? '' : '\n' + String(info).slice(0, 1500))); };

app.whenReady().then(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const { initBrowser } = require('../src/browserMain');
  const logs = [];
  const ctl = initBrowser({ settings: () => ({}), log: (...a) => logs.push(a.join(' ')), ocWin: () => null });
  const call = (a, b = {}) => ctl.call(a, { dir: proj, ...b }).catch((e) => ({ text: 'ERROR ' + e.message }));
  try {
    let r = await call('open', { url: base + '/' });
    ok('open: status, title, framework, refs', /HTTP 200/.test(r.text) && /Test Shop/.test(r.text) && /Next\.js/.test(r.text) && /@e\d+ button "Buy now"/.test(r.text), r.text);
    ok('open: clickable div found by cursor:pointer', /clickable-div "Fake div button"|onclick/.test(r.text), r.text);
    ok('open: form listed', /form #search get \/search/.test(r.text), r.text);
    ok('open: console error counted', /console errors: \d+ \(first: boom from app/.test(r.text), r.text);
    const buy = /@(e\d+) button "Buy now"/.exec(r.text)?.[1];
    const q = /@(e\d+) textbox "Hledat"/.exec(r.text)?.[1];

    r = await call('snapshot');
    ok('snapshot: UNCHANGED after open', /UNCHANGED/.test(r.text), r.text);
    ok('snapshot: file written', fs.existsSync(path.join(proj, '.czek', 'web', `127.0.0.1_${server.address().port}`, 'snapshot.md')), r.text);

    r = await call('act', { ref: '@' + q, do: 'fill', text: 'hrnek' });
    ok('act fill: value shown', /value="hrnek"/.test(r.text), r.text);

    r = await call('act', { ref: '@' + buy, do: 'click' });
    ok('act click: new request + page change', /POST 200 fetch \/api\/cart/.test(r.text) && /\+ @e\d+ button "Checkout 3"/.test(r.text) && /\(changed\)/.test(r.text), r.text);
    ok('act click: initiator is app.js', /← \/app\.js:\d+/.test(r.text), r.text);

    r = await call('network', { type: 'api' });
    const n = /#(\d+) POST 200 fetch \/api\/cart/.exec(r.text)?.[1];
    ok('network api', !!n, r.text);
    r = await call('network', { body: '#' + n });
    ok('network body: request body, auth header, JSON shape', /request body: \{"id":7\}/.test(r.text) && /custom request headers: x-sig: S217/.test(r.text) && /response JSON shape: \{ok: boolean, got: \{id: number\}, items: \[\{id: number, name: string, price: number\}\] \(1\), total: number\}/.test(r.text), r.text);

    r = await call('shot', {});
    const png = /files: (\S+\.png)/.exec(r.text)?.[1];
    ok('shot: png file', png && fs.statSync(path.join(proj, png)).size > 1000, r.text);
    r = await call('shot', { full: true });
    ok('shot full', /full page/.test(r.text), r.text);

    r = await call('console', { level: 'error' });
    ok('console', /boom from app/.test(r.text), r.text);

    r = await call('eval', { js: 'navigator.userAgent + " | " + navigator.webdriver + " | " + document.title' });
    ok('eval + UA without Electron', /result: .*Chrome\/\d+\.0\.0\.0 Safari/.test(r.text) && !/Electron/.test(r.text) && /false \| Test Shop/.test(r.text), r.text);
    r = await call('eval', { js: '(() => { while (true) {} })()' });
    ok('eval infinite loop terminated', /terminated|timed out/.test(r.text), r.text);
    r = await call('eval', { js: '6*7' });
    ok('eval works after termination', /result: 42/.test(r.text), r.text);

    r = await call('storage');
    ok('storage', /localStorage \(0\)/.test(r.text), r.text);

    r = await call('scripts');
    ok('scripts: sourcemap + minified + saved', /\/app\.js .*sourcemap/.test(r.text) && /minified/.test(r.text) && /scripts\//.test(r.text), r.text);
    r = await call('search', { pattern: 'x-sig' });
    const sm = /(s\d+) \/app\.js:1:\d+/.exec(r.text);
    ok('search finds code with script:line:col', !!sm, r.text);
    r = await call('source', { id: sm?.[1], line: 340, lines: 60 });
    ok('source pretty-printed', /pretty-printed/.test(r.text) && /window\.sign = function/.test(r.text), r.text);

    r = await call('listeners', { ref: '@' + buy });
    ok('listeners: click → app.js', /click on button#buy → s\d+ \/app\.js:1:\d+/.test(r.text), r.text);
    r = await call('framework');
    ok('framework', /Next\.js/.test(r.text) && /__NEXT_DATA__/.test(r.text), r.text);

    r = await call('break', { xhr: '/api/cart' });
    ok('break xhr set', /Breakpoint: any XHR/.test(r.text), r.text);
    r = await call('act', { ref: '@' + buy, do: 'click' });
    ok('act → PAUSED with stack + scope', /PAUSED \(XHR/.test(r.text) && /call stack:/.test(r.text) && /scope: .*id=7/.test(r.text), r.text);
    r = await call('js_eval', { js: 'id * 6' });
    ok('eval in paused frame', /result \(in paused frame\): 42/.test(r.text), r.text);
    r = await call('resume');
    ok('resume', /Resumed/.test(r.text), r.text);
    await call('break', { clear: true });
    r = await call('break', { text: 'return"S"+x*31' });
    ok('break by text', /Breakpoint at s\d+ \/app\.js:1:\d+/.test(r.text), r.text);
    r = await call('eval', { js: 'setTimeout(() => window.sign(2), 50), 1' });
    await new Promise((res) => setTimeout(res, 400));
    r = await call('paused');
    ok('text breakpoint hit (sign)', /PAUSED/.test(r.text) && /sign|anonymous/.test(r.text), r.text);
    r = await call('step', {});
    await call('resume'); await call('break', { clear: true });

    r = await call('cache');
    const dirPath = /Cached .* to (\S+)\/ /.exec(r.text)?.[1];
    const abs = dirPath ? path.join(proj, dirPath) : '';
    const need = ['page.html', 'page.mhtml', 'page.png', 'snapshot.md', 'network.json', 'console.json', 'meta.json', path.join('sources', 'shop', 'src', 'cart.js')];
    ok('cache: all files', abs && need.every((f) => fs.existsSync(path.join(abs, f))), r.text + '\nmissing: ' + need.filter((f) => !abs || !fs.existsSync(path.join(abs, f))).join(','));
    ok('cache: node_modules sources skipped', abs && !fs.existsSync(path.join(abs, 'sources', 'shop', 'node_modules')), r.text);

    // design: změřený vzhled pro FigCraft (sekce, typografie, paleta) + JSON a PNG v .czek/web/<host>/
    r = await call('design');
    const dj = /files: (\S+\.json)/.exec(r.text)?.[1];
    ok('design: sections + type scale + palette', /sections\)/.test(r.text) && /type scale/.test(r.text) && /palette: bg #/.test(r.text) && /\n  S1 /.test(r.text), r.text);
    ok('design: json + png saved', dj && fs.existsSync(path.join(proj, dj)) && fs.existsSync(path.join(proj, dj.replace(/\.json$/, '.png'))), r.text);

    ok('design: measured at 1440 (not panel width)', /viewport 1440×/.test(r.text), r.text.split('\n')[0]);
    const vwAfter = await call('eval', { js: 'innerWidth' });
    ok('design: emulation restored after measuring', !/\b1440\b/.test(vwAfter.text), vwAfter.text);
    r = await call('design', { width: 390 });
    ok('design width=390', /viewport 390×/.test(r.text), r.text.split('\n')[0]);
    r = await call('design', { mobile: true });
    ok('design mobile:true = phone (390, 980 bez meta viewport)', /viewport (390|980)×/.test(r.text), r.text.split('\n')[0]);

    r = await call('open', { url: base + '/cf' });
    ok('cloudflare challenge detected', /BLOCKED: cloudflare-challenge/.test(r.text) && /HTTP 403/.test(r.text) && /handoff/.test(r.text), r.text);
    r = await call('handoff', { reason: 'x' });
    ok('handoff without window → not possible', /not possible/.test(r.text), r.text);
    r = await call('open', { url: 'file:///C:/Windows/win.ini' });
    ok('file: blocked', /blocked|only http/.test(r.text), r.text);
    r = await call('close');
    ok('close', /closed/.test(r.text), r.text);
  } catch (e) { ok('no exception', false, e.stack); }
  const fails = results.filter((x) => !x.ok).length;
  console.log(`\n${results.length - fails}/${results.length} OK`);
  fs.writeFileSync(path.join(os.tmpdir(), 'czek-browser-core-result.json'), JSON.stringify({ results, logs: logs.slice(-30) }, null, 1));
  server.close();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  app.exit(fails ? 1 : 0);
});
