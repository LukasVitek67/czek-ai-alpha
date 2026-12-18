'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');
const { createRaceProxy } = require('../src/race');
const modelStatus = require('../src/modelStatus');

const combo = 'zdarma-max';
const pool = ['synthetic-a', 'synthetic-b'];
const tool = { index: 0, id: 'check-1', type: 'function', function: { name: 'check', arguments: '{}' } };
const data = (choice) => 'data: ' + JSON.stringify({ choices: [choice] });
const frames = [data({ delta: { tool_calls: [tool] } }), data({ delta: {}, finish_reason: 'tool_calls' }), 'data: [DONE]'];
const listen = (server) => new Promise(resolve => server.listen(0, '127.0.0.1', resolve));

async function run(sep) {
  const wire = frames.join(sep) + sep;
  const hits = [];
  const up = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { model } = JSON.parse(Buffer.concat(chunks));
    hits.push(model);
    if (!pool.includes(model)) {
      res.writeHead(500, { 'content-type': 'application/json' });
      return res.end('{"error":{"message":"unexpected rescue"}}');
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(wire);
  });
  await listen(up);
  const proxy = createRaceProxy({
    target: () => 'http://127.0.0.1:' + up.address().port,
    candidates: model => model === combo ? Object.assign(pool.slice(), { racers: 2 }) : [],
    n: () => 2, hedgeMs: 0, graceMs: 0, firstOutputMs: 1000, escalateMs: 0,
  });
  try {
    const url = await proxy.listen(0);
    const res = await fetch(url + '/v1/chat/completions', {
      method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' },
      body: JSON.stringify({ model: combo, stream: true, messages: [{ role: 'user', content: 'fixture' }],
        tools: [{ type: 'function', function: { name: 'check', parameters: { type: 'object' } } }] }),
      signal: AbortSignal.timeout(3500),
    });
    const text = await res.text();
    assert.equal(res.status, 200, text);
    assert.ok(pool.includes(res.headers.get('x-czek-race-winner')), 'real race winner required: ' + JSON.stringify(sep));
    assert.ok(hits.length && hits.every(m => pool.includes(m)), 'ordinary combo fallback not needed');
    assert.equal(text, wire, 'one complete tool event with original framing plus finish/DONE');
  } finally {
    await proxy.close();
    up.closeAllConnections();
    await new Promise(resolve => up.close(resolve));
  }
}

async function finishAfterReceived({ name, tail = '', cut, interrupted }) {
  const sep = '\r\n\r\n';
  const sid = 'race-finish-' + name;
  const wire = data({ delta: { content: 'Začátek odpovědi.' } }) + sep + tail;
  let winner;
  const hits = [];
  const records = [];
  const view = modelStatus();
  view.recordProxy({ session: sid, model: 'previous-success', at: 1, ok: true });
  const up = http.createServer(async (req, res) => {
    const chunks = [];
    try { for await (const chunk of req) chunks.push(chunk); }
    catch { return; } // A pending loser may be canceled.
    const { model } = JSON.parse(Buffer.concat(chunks));
    hits.push(model);
    if (model === pool[1]) return;
    if (model !== pool[0]) { res.writeHead(500).end(); return; }
    winner = res;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(wire);
  });
  await listen(up);
  const proxy = createRaceProxy({
    target: () => 'http://127.0.0.1:' + up.address().port,
    candidates: model => model === combo ? Object.assign(pool.slice(), { racers: 2 }) : [],
    n: () => 2, hedgeMs: 0, graceMs: 0, firstOutputMs: 5000, escalateMs: 0, wave2N: 0,
    onCall: rec => { records.push(rec); view.record(rec); },
  });
  try {
    const url = await proxy.listen(0);
    const res = await fetch(url + '/v1/chat/completions', {
      method: 'POST', headers: { 'content-type': 'application/json', connection: 'close', 'x-czek-session': sid },
      body: JSON.stringify({ model: combo, stream: true, messages: [{ role: 'user', content: 'fixture' }],
        tools: [{ type: 'function', function: { name: 'check', parameters: { type: 'object' } } }] }),
      signal: AbortSignal.timeout(7000),
    });
    assert.equal(res.status, 200, name + ': real stream');
    assert.equal(res.headers.get('x-czek-race-winner'), pool[0], name + ': real winner');
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    // End the owned upstream only after the client observes the committed bytes.
    while (text.length < wire.length) {
      const part = await reader.read();
      assert.equal(part.done, false, name + ': ended before the fixture closed upstream');
      text += decoder.decode(part.value, { stream: true });
    }
    assert.equal(text, wire, name + ': exact prefix and any terminal event');
    if (cut) winner.destroy(); else winner.end();
    assert.equal((await reader.read()).done, true, name + ': no injected event or fallback');
    assert.ok(hits.includes(pool[0]) && hits.every(m => pool.includes(m)), name + ': no combo rescue');
    assert.equal(records.length, 1, name + ': one completed trace');
    assert.equal(records[0].race.winner, pool[0]);
    assert.deepEqual(records[0].upstream, { status: 200, model: pool[0] }, name + ': unchanged upstream data');
    assert.equal(records[0].error, interrupted ? 'spojení přerušeno' : undefined, name + ': trace outcome');
    assert.equal(view.read(sid, null, []).last.model, interrupted ? 'previous-success' : pool[0], name + ': last successful model');
  } finally {
    up.closeAllConnections();
    proxy.server.closeAllConnections();
    await proxy.close();
    await new Promise(resolve => up.close(resolve));
  }
}

async function disconnects() {
  const sep = '\r\n\r\n';
  await finishAfterReceived({ name: 'clean-without-terminal' });
  await finishAfterReceived({ name: 'cut-after-literal-done', tail: 'data: [DONE]' + sep, cut: true });
  await finishAfterReceived({ name: 'cut-after-content', cut: true, interrupted: true });
  await finishAfterReceived({ name: 'cut-after-done-property', tail: 'data: {"done":true}' + sep, cut: true, interrupted: true });
  await finishAfterReceived({ name: 'cut-after-finish-reason', tail: data({ delta: {}, finish_reason: 'stop' }) + sep, cut: true, interrupted: true });
  await finishAfterReceived({ name: 'cut-after-done-in-text', tail: data({ delta: { content: '[DONE]' } }) + sep, cut: true, interrupted: true });
}

function fragmentation() {
  const source = fs.readFileSync(path.join(__dirname, '../src/race.js'), 'utf8');
  const split = vm.runInNewContext(source.slice(source.indexOf('function splitEvents('), source.indexOf('function parseData(')) + '\nsplitEvents');
  for (const sep of ['\n\n', '\r\n\r\n', '\r\n\n', '\n\r\n']) {
    const complete = frames.map(frame => frame + sep);
    const wire = complete.join('');
    for (let i = 0; i <= wire.length; i++) {
      const first = split(wire.slice(0, i));
      const last = split(first.rest + wire.slice(i));
      assert.deepEqual([...first.events, ...last.events], complete, 'raw SSE at cut ' + i);
      assert.equal(last.rest, '');
    }
  }
}

(async () => {
  for (const sep of ['\n\n', '\r\n\r\n', '\r\n\n', '\n\r\n']) await run(sep);
  fragmentation();
  await disconnects();
  console.log('race-sse-framing OK');
})().catch(err => { console.error(err); process.exitCode = 1; });
