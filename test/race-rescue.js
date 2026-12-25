// Záchranář hned (src/race.js): vyhrál-li krok model spuštěný až eskalací a ostatní mlčeli, v dalším kroku téže
// konverzace startuje s ostatními čekajícími. ZDARMA_RACE_RESCUE=0 = zase až po eskalaci.
//   node test/race-rescue.js
'use strict';
const assert = require('assert');
const http = require('http');
const { createRaceProxy } = require('../src/race');

const sse = (o) => `data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`;
const HEDGE = 150, ESCALATE = 900;

async function run() {
  const up = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    const { model } = JSON.parse(raw);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (model !== 'm/c') return; // první dva mlčí
    const t = setTimeout(() => res.end(sse({ choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }] }) + sse('[DONE]')), 30);
    res.on('close', () => clearTimeout(t));
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const px = createRaceProxy({ target: () => 'http://127.0.0.1:' + up.address().port, candidates: () => Object.assign(['m/a', 'm/b', 'm/c'], { racers: 2 }), // třetí je jen náhradník (věrnost vítězi ho dopředu nepřesune)
    n: () => 2, hedgeMs: HEDGE, escalateMs: ESCALATE, graceMs: 50, firstOutputMs: 5000 });
  const url = await px.listen(0);
  const ms = [];
  for (let step = 0; step < 3; step++) {
    const t0 = Date.now();
    const r = await fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' },
      body: JSON.stringify({ model: 'zdarma-max', stream: true, tools: [{ type: 'function', function: { name: 'read', parameters: {} } }],
        messages: [{ role: 'user', content: 'úloha' }, ...Array.from({ length: step }, (_, i) => ({ role: 'assistant', content: 'k' + i }))] }) });
    await r.text();
    assert.strictEqual(r.headers.get('x-czek-race-winner'), 'm/c');
    ms.push(Date.now() - t0);
  }
  up.closeAllConnections(); up.close(); await px.close();
  return ms;
}

// Skutečný běh 25. 12.: vedoucí střídavě mlčí a odpovídá, zachraňuje model s malým denním limitem, jednou jako náhrada za vypadlého
async function flapping() {
  const LEAD = ['ticho', 'ticho', 'ok', 'ticho', 'ok', 'ok', 'ok', 'ticho'], calls = []; let step = 0;
  const up = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    const { model } = JSON.parse(raw); calls.push([step, model]);
    if (model === 'm/b' && step === 0) { res.writeHead(400, { 'content-type': 'application/json' }); setTimeout(() => res.end('{"error":{"message":"bad"}}'), 700); return; }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (model === 'm/b' || (model === 'm/a' && LEAD[step] === 'ticho')) return;
    const t = setTimeout(() => res.end(sse({ choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }] }) + sse('[DONE]')), 30); res.on('close', () => clearTimeout(t));
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const px = createRaceProxy({ target: () => 'http://127.0.0.1:' + up.address().port, candidates: () => Object.assign(['m/a', 'm/b', 'gemini/c'], { racers: 2 }), n: () => 2, hedgeMs: HEDGE, escalateMs: ESCALATE, graceMs: 50, firstOutputMs: 5000, rescueScarceMs: 400, qualityFirst: () => true, qualityHeadStartMs: HEDGE });
  const url = await px.listen(0), ms = [], win = [];
  for (; step < LEAD.length; step++) {
    const t0 = Date.now(), r = await fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' }, body: JSON.stringify({ model: 'zdarma-max', stream: true, tools: [{ type: 'function', function: { name: 'read', parameters: {} } }], messages: [{ role: 'user', content: 'jiná úloha' }, ...Array.from({ length: step }, (_, i) => ({ role: 'assistant', content: 'k' + i }))] }) });
    await r.text(); win.push(r.headers.get('x-czek-race-winner')); ms.push(Date.now() - t0);
  }
  up.closeAllConnections(); up.close(); await px.close();
  assert.deepStrictEqual(win, LEAD.map((x) => (x === 'ok' ? 'm/a' : 'gemini/c')));
  const g = (k) => calls.some(([s, m]) => s === k && m === 'gemini/c');
  assert.ok(ms[1] >= 380 && ms[1] < ESCALATE - 100, 'náhrada za vypadlého se pamatuje, vzácný model počká kratší dobu: ' + ms);
  assert.ok(!g(2) && !g(4), 'krok, který vedoucí stihne sám, vzácný model nečerpá');
  assert.ok(ms[3] < ESCALATE - 100, 'jeden dobrý krok vedoucího paměť nesmaže: ' + ms);
  assert.ok(ms[7] >= ESCALATE - 50, 'po třech dobrých krocích se zapomene: ' + ms);
}

(async () => {
  await flapping();
  const on = await run();
  process.env.ZDARMA_RACE_RESCUE = '0';
  const off = await run();
  assert.ok(on[0] >= ESCALATE, 'první krok čeká na eskalaci: ' + on);
  assert.ok(off[1] >= ESCALATE, 'vypínač = zase čekání na eskalaci: ' + off);
  assert.ok(on[1] < ESCALATE - 200, 'záchranář startuje hned po odstupu: ' + on);
  assert.ok(on[2] < ESCALATE - 200, 'a drží se i ve třetím kroku: ' + on);
  console.log(`race-rescue OK (2. krok ${on[1]} ms, s vypínačem ${off[1]} ms)`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
