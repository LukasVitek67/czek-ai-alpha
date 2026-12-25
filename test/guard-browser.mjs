// Brzda smyček prohlížeče (src/guard/browser.mjs BrowserBudget) + nástroje proti falešnému HTTP serveru czek-ai.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe } from '../src/guard/look.mjs';
import { BrowserBudget, browserTools, chain } from '../src/guard/browser.mjs';

let ok = 0;
const t = (name, fn) => { fn(); ok++; console.log('OK  ', name); };

t('same call with same result 3× → block, different result → allowed', () => {
  const b = new BrowserBudget();
  const k = 'browser:{"action":"snapshot"}';
  assert.equal(b.before('s', k).block, undefined); b.after('s', k, 'same');
  assert.equal(b.before('s', k).block, undefined); b.after('s', k, 'same');
  assert.match(b.before('s', k).block, /already ran 2 times in a row/);
  const b2 = new BrowserBudget();
  const k2 = 'browser:{"action":"act","do":"click","ref":"@e9"}';
  for (let i = 0; i < 5; i++) { assert.equal(b2.before('s', k2).block, undefined); b2.after('s', k2, 'page ' + i); } // stránkování: výsledek se mění
});

t('timings do not make results different', () => {
  const b = new BrowserBudget(); const k = 'k';
  b.after('s', k, 'Opened x 120 ms'); b.after('s', k, 'Opened x 340 ms');
  assert.match(b.before('s', k).block, /already ran/);
});

t('budget: note at 30, block at 50, reset on user message', () => {
  const b = new BrowserBudget(); let note = '';
  for (let i = 0; i < 30; i++) { assert.equal(b.before('s', 'k' + i).block, undefined); note = b.after('s', 'k' + i, 'r' + i); }
  assert.match(note, /30 browser calls/);
  for (let i = 30; i < 50; i++) b.after('s', 'k' + i, 'r' + i);
  assert.match(b.before('s', 'new').block, /50 browser calls/);
  assert.match(b.before('s', 'other').block, /browser calls/);
  b.userTurn('s');
  assert.equal(b.before('s', 'new').block, undefined);
  assert.equal(b.before('t', 'x').block, undefined); // jiná relace nezávisle
});

t('same host blocked twice → stop note', () => {
  const b = new BrowserBudget();
  assert.equal(b.after('s', 'a', 'Opened shop.example/ – HTTP 403\nBLOCKED: cloudflare-challenge'), '');
  assert.match(b.after('s', 'b', 'Opened shop.example/x – HTTP 403\nBLOCKED: cloudflare-challenge'), /shop\.example blocked you 2×.*handoff/);
});

// nástroje: schéma přes jednoduchý shim (jako bez @opencode-ai/plugin), HTTP na falešný server
const zs = new Proxy({}, { get: () => (...a) => { const o = { optional: () => o, describe: () => o, a }; return o; } });
const plug = { tool: Object.assign((d) => d, { schema: zs }) };
const seen = [];
const srv = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const a = req.url.split('/').pop(); const b = JSON.parse(body); seen.push({ a, b });
    res.writeHead(200, { 'content-type': 'application/json' });
    if (a === 'open') return res.end(JSON.stringify({ text: 'Opened example.com/ – HTTP 200\nstate: abc123 (changed)' }));
    if (a === 'js_eval') return res.end(JSON.stringify({ text: 'result: 42' }));
    res.end(JSON.stringify({ error: 'boom' }));
  });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${srv.address().port}/czek/browser`;
const { tools } = browserTools(plug, { directory: '/proj' }, { browserUrl: () => url });
const ctx = { sessionID: 'S1', directory: 'C:/proj' };
let r = await tools.browser.execute({ action: 'open', url: 'https://example.com' }, ctx);
assert.match(r, /HTTP 200/); assert.equal(seen[0].b.dir, 'C:/proj'); assert.equal(seen[0].b.url, 'https://example.com'); ok++; console.log('OK   tool → HTTP with project dir');
r = await tools.browser_js.execute({ action: 'eval', js: '6*7' }, ctx);
assert.equal(seen[1].a, 'js_eval'); assert.match(r, /42/); ok++; console.log('OK   browser_js eval → js_eval');
r = await tools.browser.execute({ action: 'snapshot' }, ctx);
assert.match(r, /browser snapshot failed: boom/); ok++; console.log('OK   error text for the model');
await tools.browser.execute({ action: 'snapshot' }, ctx);
r = await tools.browser.execute({ action: 'snapshot' }, ctx);
assert.match(r, /Blocked by czek-guard: this exact browser call/); assert.equal(seen.length, 4); ok++; console.log('OK   3rd identical failing call blocked without HTTP');
// then: víc akcí jedním voláním, zastaví se na první chybě
const c2 = { sessionID: 'S2', directory: 'C:/proj' }; let from = seen.length;
r = await tools.browser.execute({ action: 'open', url: 'http://localhost:1', then: JSON.stringify([{ action: 'open', url: 'http://localhost:2' }, { action: 'console', level: 'error' }, { action: 'shot' }]) }, c2);
assert.deepEqual(seen.slice(from).map((x) => x.a), ['open', 'open', 'console']); assert.ok(!('then' in seen[from].b)); assert.equal(seen[from + 2].b.level, 'error');
assert.match(r, /^\[1\] open\nOpened/); assert.match(r, /\[3\] console\nbrowser console failed: boom\n\n\[stopped – not run: shot\]/); ok++; console.log('OK   then: several actions in one call, stops at the first failure');
assert.deepEqual(chain('shot Je text čitelný?; console error'), [{ action: 'shot', question: 'Je text čitelný?' }, { action: 'console', level: 'error' }]); assert.deepEqual(chain([{ action: 'shot' }]), [{ action: 'shot' }]); assert.equal(chain('[{oops').error.slice(0, 4), 'then'); assert.deepEqual(chain(undefined), []);
r = await tools.browser.execute({ action: 'open', url: 'x', then: 'neznama' }, c2); assert.match(r, /neznama failed: unknown action/); ok++; console.log('OK   then: short form, invalid JSON, unknown action');
// desktopová appka: cesta a cíl tažení dojdou do czek-ai, opakované otevření po změně brzda nepočítá, .exe se před buildem uvolní
{ const bt = browserTools(plug, { directory: '/proj' }, { browserUrl: () => url }); const c3 = { sessionID: 'S3', directory: 'C:/proj' }; from = seen.length;
  for (let i = 0; i < 4; i++) assert.match(await bt.tools.browser.execute({ action: 'open', app: 'gui' }, c3), /^Opened/);
  assert.equal(seen.length - from, 4); assert.equal(seen[from].b.app, 'gui'); assert.equal(await bt.releaseApp('S3'), false); // vývojová verze nic nezamyká
  await bt.tools.browser.execute({ action: 'open', app: 'C:/x/a.exe' }, c3); from = seen.length; await bt.releaseApp('S3'); assert.equal(seen[from].a, 'app_release'); assert.equal(await bt.releaseApp('S3'), false); assert.equal(seen.length, from + 1);
  ok++; console.log('OK   desktop app: open app=, repeated open allowed, .exe released before a build'); }
const { tools: none } = browserTools(plug, {}, { browserUrl: () => '' });
assert.match(await none.browser.execute({ action: 'open', url: 'x' }, ctx), /not available/); ok++; console.log('OK   outside czek-ai → explanation');
srv.close();
{ const s2 = http.createServer((q, w) => { w.end(JSON.stringify({ error: 'connect ECONNREFUSED 127.0.0.1:3000' })); }); await new Promise((d) => s2.listen(0, '127.0.0.1', d)); const adr = `http://127.0.0.1:${s2.address().port}`, bt = browserTools(plug, {}, { browserUrl: () => adr, retryMs: 50 });
  assert.match(await bt.tools.browser.execute({ action: 'open', url: 'http://localhost:3000' }, { sessionID: 'R1' }), /failed: connect ECONNREFUSED 127\.0\.0\.1:3000/); // neběží stránka
  await new Promise((d) => { s2.close(d); s2.closeAllConnections?.(); }); assert.match(await bt.tools.browser.execute({ action: 'open', url: 'x' }, { sessionID: 'R2' }), /czek-ai's browser is not running right now.*not caused by your page/); // neběží czek-ai
  setTimeout(() => http.createServer((q, w) => w.end('{"text":"Opened x"}')).listen(Number(new URL(adr).port), '127.0.0.1').unref(), 60); const b2 = browserTools(plug, {}, { browserUrl: () => adr, retryMs: 500 }); assert.match(await b2.tools.browser.execute({ action: 'open', url: 'x' }, { sessionID: 'R3' }), /^Opened x/); // mezitím naběhl
  ok++; console.log('OK   czek-ai not reachable → one retry, then a plain explanation'); }
// neúspěch ohlášený czek-ai ({ failed }): appka se nepovažuje za otevřenou, řetěz then se zastaví, opakované selhání se počítá
{ const got = []; const s3 = http.createServer((q, w) => { let body = ''; q.on('data', (c) => { body += c; }); q.on('end', () => { const a = q.url.split('/').pop(), b = JSON.parse(body); got.push({ a, b });
    w.end(JSON.stringify(b.app === 'typo' ? { failed: true, kept: true, text: 'browser open failed: no such folder' } : b.app === 'slow' ? { failed: true, text: 'slow is still compiling' } : b.app === 'bad' ? { failed: true, text: 'browser open failed: bad: exit 1' } : a === 'act' ? { failed: true, text: '@e1 is stale or unknown' } : { text: 'ok ' + a })); }); });
  await new Promise((d) => s3.listen(0, '127.0.0.1', d)); const bt = browserTools(plug, {}, { browserUrl: () => `http://127.0.0.1:${s3.address().port}` });
  let out = await bt.tools.browser.execute({ action: 'open', app: 'slow', then: '[{"action":"snapshot"}]' }, { sessionID: 'F1' });
  assert.equal(bt.appOpen('F1'), '', 'still compiling: appka není otevřená'); assert.match(out, /stopped – not run: snapshot/);
  out = await bt.tools.browser.execute({ action: 'act', ref: '@e1', then: '[{"action":"shot"}]' }, { sessionID: 'F2' });
  assert.match(out, /stopped – not run: shot/); assert.ok(!got.some((x) => x.a === 'shot'), 'po neprovedeném kliku nic dalšího');
  assert.ok(got[0].b.deadline > Date.now() + 60e3, 'czek-ai ví, do kdy volající čeká');
  await bt.tools.browser.execute({ action: 'open', app: 'C:/x/a.exe' }, { sessionID: 'F4' });
  await bt.tools.browser.execute({ action: 'open', app: 'typo' }, { sessionID: 'F4' });
  assert.equal(bt.appOpen('F4'), 'C:/x/a.exe', 'špatná cesta nic nezavřela → běžící .exe jde dál uvolnit před buildem');
  const from3 = got.length;
  for (let i = 0; i < 2; i++) await bt.tools.browser.execute({ action: 'open', app: 'bad' }, { sessionID: 'F3' });
  assert.match(await bt.tools.browser.execute({ action: 'open', app: 'bad' }, { sessionID: 'F3' }), /Blocked by czek-guard: this exact browser call/); assert.equal(got.length - from3, 2);
  s3.close(); ok++; console.log('OK   failed result: app not open, chain stops, repeated failing open blocked'); }
// popis obrázku: čeká déle než czek-ai (5 modelů × 30 s + seznam modelů 15 s)
{ const real = AbortSignal.timeout.bind(AbortSignal); let waited = 0; AbortSignal.timeout = (ms) => { waited = ms; return real(1000); };
  const f = path.join(os.tmpdir(), `zd-describe-${process.pid}.png`); fs.writeFileSync(f, 'x');
  try { await describe('http://127.0.0.1:1/', f, 'p').catch(() => {}); } finally { AbortSignal.timeout = real; fs.unlinkSync(f); }
  assert.ok(waited > 5 * 30e3 + 15e3, 'describe čeká ' + waited + ' ms'); ok++; console.log('OK   vision description outlasts czek-ai retries'); }
console.log(`\n${ok} OK`);
