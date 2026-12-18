'use strict';
const assert = require('node:assert/strict');
const http = require('node:http');
const { test } = require('node:test');
const { createProxy, listen } = require('../src/proxy');

test('Omni stream errors terminate the turn without delivering partial tool calls', async () => {
  const err = { error: { message: 'Fixture upstream failure', type: 'server', code: 'fixture' } };
  const frame = (delta) => ({ id: 'fixture', model: 'gpt-oss-120b', choices: [{ index: 0, delta, finish_reason: null }] });
  const sse = (o) => 'data: ' + (typeof o === 'string' ? o : JSON.stringify(o)) + '\n\n';
  let withDone = false;
  let requests = 0;
  const up = http.createServer((req, res) => {
    requests++;
    req.resume();
    req.once('end', () => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(sse(frame({ role: 'assistant', tool_calls: [{ index: 0, id: 'pending', function: { name: 'lookup', arguments: '{' } }] }))
        + sse(err) + (withDone ? sse(err) + sse(frame({ content: 'must not leak' })) + sse('[DONE]') : ''));
    });
  });
  const traces = [];
  const records = [];
  const registry = { textMode: new Set(), list: async () => ({ models: [] }), provider: () => null, providers: () => [], autoOrder: () => [], isCooling: () => false, coolingInfo: () => null, cool: () => {} };
  let proxy;
  try {
    const upPort = await listen(up, 0);
    const eng = { url: 'http://127.0.0.1:' + upPort, comboFor: () => 'zdarma-max', modelKeyFrom: () => null, keyForModel: () => 'fixture/gpt-oss-120b' };
    proxy = createProxy({ registry, getSettings: () => ({ tiers: {} }), omni: () => eng, trace: (e) => traces.push(e), usage: { record: (e) => records.push(e) } });
    const port = await listen(proxy, 0);
    for (const upstreamDone of [false, true]) {
      withDone = upstreamDone;
      const response = await fetch('http://127.0.0.1:' + port + '/v1/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: AbortSignal.timeout(5000),
        body: JSON.stringify({ model: 'zdarma/max', stream: true, messages: [{ role: 'user', content: 'fixture' }], tools: [{ type: 'function', function: { name: 'lookup', parameters: { type: 'object' } } }] }),
      });
      assert.equal(response.status, 200);
      const events = (await response.text()).split('\n\n').filter((e) => e.startsWith('data: ')).map((e) => e.slice(6));
      const done = events.filter((e) => e === '[DONE]');
      assert.equal(done.length, 1);
      const objects = events.filter((e) => e !== '[DONE]').map(JSON.parse);
      assert.deepEqual(objects.filter((o) => o.error), [err]);
      assert.deepEqual(objects.flatMap((o) => o.choices || []).filter((c) => c.finish_reason || c.delta?.tool_calls || c.delta?.content), []);
      assert.equal(events.at(-1), '[DONE]');
    }
    assert.equal(requests, 2, 'no second provider request after streaming starts');
    assert.deepEqual(traces.map(({ ok, error }) => [ok, error]), [[false, 'OmniRoute stream error'], [false, 'OmniRoute stream error']]);
    assert.deepEqual(records.map(({ ok }) => ok), [false, false]);
    assert.ok(!JSON.stringify({ traces, records }).includes(err.error.message), 'upstream text is only sent to the client');
  } finally {
    for (const server of [proxy, up]) {
      if (server?.listening) await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
    }
  }
});
