// Zbyl jen model, který mlčí: závod po chvíli zkusí i modely v krátké pauze, místo aby čekal do limitu první odpovědi.
// Limit Gemini za minutu a chvilkový nápor (503) mají krátkou pauzu.   node test/race-spare.js
'use strict';
const assert = require('assert'); const http = require('http'); const { createRaceProxy, coolSpec } = require('../src/race');
const sse = (o) => `data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`;
const Q = 'HTTP 429 {"error":{"message":"[429]: You exceeded your current quota, please check your plan"}}';
assert.strictEqual(coolSpec(Q, null, 'gemini/gemini-3.5-flash-lite').ms, 45000); assert.strictEqual(coolSpec(Q, null, 'x/jiny').ms, 90000); assert.strictEqual(coolSpec(Q).ms, 90000);
assert.strictEqual(coolSpec('HTTP 503 [503]: This model is currently experiencing high demand. Please try again later.').ms, 20000); assert.strictEqual(coolSpec('HTTP 503 bad gateway').ms, 60000); assert.strictEqual(coolSpec('HTTP 402 pre-paid credits').ms, 72 * 3600000);
(async () => {
  const run = async (answers, opts = {}) => {
    const n = {}, seen = []; const up = http.createServer(async (req, res) => {
      let raw = ''; for await (const c of req) raw += c; const { model } = JSON.parse(raw); n[model] = (n[model] || 0) + 1; seen.push(model); const a = answers[model]?.[Math.min(n[model], answers[model].length) - 1];
      if (typeof a === 'number') { res.writeHead(a, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: a === 402 ? 'pre-paid credits exhausted' : 'high demand, try again later' } })); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' }); if (a === 'ok') res.end(sse({ choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }] }) + sse('[DONE]'));
    });
    await new Promise((r) => up.listen(0, '127.0.0.1', r)); const pool = Object.keys(answers).filter((m) => m !== 'zdarma-max');
    const px = createRaceProxy({ target: () => 'http://127.0.0.1:' + up.address().port, candidates: () => Object.assign([...pool], { racers: pool.length }), n: () => 2, hedgeMs: 20, qualityHeadStartMs: 20, escalateMs: 120, graceMs: 20, firstOutputMs: 2500, spareAgainMs: 60, qualityFirst: () => true, ...opts });
    const url = await px.listen(0), t0 = Date.now(), r = await fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' }, body: JSON.stringify({ model: 'zdarma-max', stream: true, tools: [{ type: 'function', function: { name: 'read', parameters: {} } }], messages: [{ role: 'user', content: 'x' }] }) });
    await r.text(); const out = { ms: Date.now() - t0, winner: r.headers.get('x-czek-race-winner'), seen }; up.closeAllConnections(); up.close(); await px.close(); return out;
  };
  const a = await run({ 'm/mlci': [null], 'm/napor': [503, 'ok'] }); assert.strictEqual(a.winner, 'm/napor'); assert.ok(a.ms < 1200, 'nečeká na mlčícího: ' + a.ms);
  const b = await run({ 'm/mlci': [null], 'm/bezkreditu': [402, 'ok'], 'zdarma-max': ['ok'] }); assert.strictEqual(b.seen.filter((m) => m === 'm/bezkreditu').length, 1, 'dlouhá pauza platí dál'); assert.ok(b.ms >= 2300);
  console.log(`race-spare OK (odložený model zachránil krok za ${a.ms} ms místo ${b.ms} ms)`);
})().catch((e) => { console.error(e); process.exit(1); });
