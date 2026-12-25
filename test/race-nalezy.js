// Drobné chyby závodu (src/race.js): pauza web AI podle stavu, důvod u dlouhého volání nástroje jako text, příznak
// limitu po nevyužité šanci a zkrácení běžícího čekání na silnější model.
//   node test/race-nalezy.js
'use strict';
const assert = require('assert');
const http = require('http');
const { createRaceProxy, coolSpec } = require('../src/race');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const sse = (o) => `data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`;
const piece = (content) => sse({ choices: [{ index: 0, delta: { content } }] });
const end = sse({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + sse('[DONE]');

async function rig(behave, opts, pool) {
  let hits = [];
  const up = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    const { model } = JSON.parse(raw); hits.push([model, Date.now()]);
    behave(model, res);
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const px = createRaceProxy({ target: () => 'http://127.0.0.1:' + up.address().port, candidates: () => Object.assign([...pool], { racers: pool.length }), escalateMs: 0, ...opts });
  const url = await px.listen(0);
  return {
    px,
    async turn() {
      hits = [];
      const t0 = Date.now();
      const r = await fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' },
        body: JSON.stringify({ model: 'zdarma-max', stream: true, messages: [{ role: 'user', content: 'úloha' }], tools: [{ type: 'function', function: { name: 'read', parameters: {} } }] }) });
      await r.text();
      return { winner: r.headers.get('x-czek-race-winner'), ms: Date.now() - t0, hits };
    },
    async close() { up.closeAllConnections(); up.close(); await px.close(); },
  };
}
const answer = (res, model, delay) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const t = setTimeout(() => res.end(piece('od ' + model) + end), delay);
  res.on('close', () => clearTimeout(t));
};

(async () => {
  // 83: text služby za stavem nesmí přebít pravidlo web AI
  assert.strictEqual(coolSpec('webai login-required: rate limit exceeded, sign in').ms, 30 * 60000, 'web AI přihlášení = 30 min');
  assert.match(coolSpec('webai limit: You have reached your daily limit').why, /web AI/, 'limit web AI = do resetu');

  // 84: volání nástroje jako text a stream delší než limit první odpovědi
  let x = await rig((m, res) => {
    if (m !== 'a/text') return answer(res, m, 700);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(piece('<tool_call>'));
    const t = setInterval(() => res.write(piece('x')), 50);
    res.on('close', () => clearInterval(t));
  }, { n: () => 2, hedgeMs: 0, firstOutputMs: 400, maxReasoningMs: 2000, graceMs: 20, wave2N: 0 }, ['a/text', 'b/slow']);
  await x.turn();
  assert.strictEqual(x.px.cool.get('a/text').why, 'volání nástroje jako text');
  await x.close();

  // 86: model po 429 dostane po pauze jednu šanci v čele; když ji nevyužije, režim přednosti skončí
  let limited = true;
  x = await rig((m, res) => {
    if (m === 'a/primary' && limited) { res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '1' }); return res.end('{"error":{"message":"rate limit"}}'); }
    answer(res, m, m === 'a/primary' ? 1500 : 20);
  }, { n: () => 2, hedgeMs: 0, qualityHeadStartMs: 150, graceMs: 30, firstOutputMs: 3000 }, ['a/primary', 'b/fast']);
  await x.turn();
  limited = false;
  await wait(1100);
  let s = await x.turn();
  assert.strictEqual(s.winner, 'b/fast');
  assert.ok(s.hits[1][1] - s.hits[0][1] >= 100, 'po pauze má čelo náskok');
  s = await x.turn();
  assert.ok(Math.abs(s.hits[1][1] - s.hits[0][1]) < 100, 'nevyužitá šance → zase souběžný start: ' + (s.hits[1][1] - s.hits[0][1]) + ' ms');
  await x.close();

  // 88: po malém modelu (dlouhé čekání) se ozve silný, před kterým čeká výš postavený → jen krátká přednost
  const pool = ['a/strong-550b', 'b/strong-120b', 'g/gemini-flash-lite'];
  x = await rig((m, res) => { if (m !== 'a/strong-550b') answer(res, m, m === 'b/strong-120b' ? 150 : 20); else res.writeHead(200, { 'content-type': 'text/event-stream' }); },
    { n: () => 3, hedgeMs: 0, graceMs: 80, graceSmallMs: 2500, firstOutputMs: 5000 }, pool);
  s = await x.turn();
  assert.strictEqual(s.winner, 'b/strong-120b');
  assert.ok(s.ms < 1200, 'silný nečeká do konce okna pro malý: ' + s.ms + ' ms');
  await x.close();
  console.log('race-nalezy OK');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
