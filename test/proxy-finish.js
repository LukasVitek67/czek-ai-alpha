'use strict';
// Exercise the real fallback proxy using only a loopback fake provider.
const assert = require('node:assert/strict');
const http = require('node:http');
// Pin this isolated process's budget settings; never run against a real provider.
process.env.ZDARMA_MAX_OUT = '32768';
process.env.ZDARMA_ADAPT_OUT = '1';
process.env.ZDARMA_CAP_TTL_MS = '60000';
process.env.ZDARMA_QUOTA_TTL_MS = '60000';
const { createProxy, listen } = require('../src/proxy');
const { PROVIDERS } = require('../src/providers');

(async () => {
  const hits = [], logs = [], traces = [], observations = [], budgetWire = [];
  let modelIds = ['synthetic', 'fallback'];
  const full = 'V\u00fdsledek: 42 K\u010d. Odkaz: tabulka B.';
  const partial = 'V\u00fdsledek: 42 K\u010d.';
  const view = require('../src/modelStatus')();
  const up = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const input = JSON.parse(raw);
    const kind = input.messages.at(-1).content;
    if (kind.startsWith('budget:')) {
      const mode = kind.slice('budget:'.length);
      budgetWire.push([input.model, input.max_tokens, req.url]);
      const error = (status, message, code) => res.writeHead(status, { 'content-type': 'application/json' })
        .end(JSON.stringify({ error: { message, code } }));
      if (mode === 'context' && input.model === 'ctx-a') return error(400, 'Prompt is too long', 'context_length_exceeded');
      if (mode === 'quota' && input.model === 'quota-a') {
        const used = input.max_tokens > 600 ? 400 : 900;
        return error(429, 'Request too large for model quota-a on output tokens per minute (OTPM): Limit 1000, Used '
          + used + ', Requested ' + input.max_tokens, 'rate_limit_exceeded');
      }
      if ((mode === 'warm' && input.max_tokens > 8192) || (mode === 'hard' && input.model === 'hard-a')) {
        const cap = mode === 'warm' ? 8192 : 1024;
        return error(400, 'max_tokens must be less than or equal to ' + cap, 'context_length_exceeded');
      }
      const minimum = mode === 'warm' || mode === 'hard' ? 8192 : mode === 'caller' ? 2048 : 12000;
      const complete = input.max_tokens >= minimum;
      const choice = { delta: { content: complete ? full : partial }, finish_reason: complete ? 'stop' : 'length' };
      return res.writeHead(200, { 'content-type': 'text/event-stream' })
        .end('data: ' + JSON.stringify({ choices: [choice] }) + '\n\ndata: [DONE]\n\n');
    }
    if (kind.startsWith('trace-first-answer')) {
      const emitted = JSON.stringify({ case_id: 'M\u011a\u0158-07',
        actions: kind.endsWith(' wrong') ? ['-1', '+1'] : ['+1', '-1'], next: 'local_read' });
      observations.push({ input, emitted, path: req.url });
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end('data: ' + JSON.stringify({ choices: [{ delta: { content: emitted }, finish_reason: 'stop' }] })
        + '\n\ndata: [DONE]\n\n');
      return;
    }
    const tool = { index: 0, id: 'check-1', type: 'function', function: { name: 'check', arguments: '{}' } };
    hits.push(input.model);
    const blank = kind === 'all-empty' || ((kind === 'reason-only' || kind === 'space-only') && input.model === 'synthetic');
    const delta = blank ? { content: kind === 'space-only' ? '  ' : '', reasoning_content: 'synthetic thought' }
      : kind === 'tool_calls' ? { tool_calls: [tool], reasoning_content: 'tool thought' }
        : { content: 'synthetic ' + kind, reasoning_content: 'text thought' };
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const choice of [{ delta }, { delta: {}, finish_reason: blank ? 'length' : ['reason-only', 'space-only'].includes(kind) ? 'stop' : kind }]) {
      res.write('data: ' + JSON.stringify({ choices: [choice] }) + '\n\n');
    }
    res.end('data: [DONE]\n\n');
  });
  const upPort = await listen(up, 0);
  const base = PROVIDERS.find(p => p.id === 'kilo');
  const provider = { ...base, baseUrl: `http://127.0.0.1:${upPort}/v1`, chatUrl: undefined, chatUrlFor: undefined, headers: () => ({}) };
  const registry = {
    textMode: new Set(), list: async () => ({ models: modelIds.map(id => ({ key: 'kilo/' + id, id, provider: 'kilo', usable: true, tools: true })) }),
    provider: id => id === 'kilo' ? { p: provider, key: '', enabled: true } : null,
    providers: () => [], autoOrder: ms => ms, coolingInfo: () => null, isCooling: () => false, cool() {},
  };
  const proxy = createProxy({ registry, getSettings: () => ({ fallback: true, tiers: {} }),
    onLog: (row, answer) => { logs.push(row); if (answer) view.recordProxy(answer); },
    trace: row => traces.push(row) });
  try {
    const port = await listen(proxy, 0);
    const request = (model, stream, tools, kind, session = 'fixture-session', budget = {}) => fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-czek-session': session },
      signal: AbortSignal.timeout(3500),
      body: JSON.stringify({ model, stream, tools, ...budget, messages: [{ role: 'user', content: kind }] }),
    });
    const tools = [{ type: 'function', function: { name: 'check', parameters: { type: 'object', properties: {} } } }];
    // Check both client protocols even on red; all failures collected before comparison.
    const expected = [];
    const actual = [];
    for (const stream of [false, true]) {
      for (const kind of ['length', 'stop', 'tool_calls']) {
        const response = await request('kilo/synthetic', stream, tools, kind);
        assert.equal(response.status, 200);
        const text = await response.text();
        const choices = stream
          ? text.split('\n').filter(l => l.startsWith('data: {')).flatMap(l => JSON.parse(l.slice(6)).choices || [])
          : JSON.parse(text).choices;
        const messages = choices.map(c => c.delta || c.message || {});
        assert.equal(messages.map(m => m.reasoning_content || '').join(''), kind === 'tool_calls' ? 'tool thought' : 'text thought');
        expected.push({ stream, kind, finish: kind, text: kind === 'tool_calls' ? '' : 'synthetic ' + kind,
          called: kind === 'tool_calls', session: 'fixture-session', outputTruncated: kind === 'length' ? true : undefined });
        actual.push({ stream, kind, finish: choices.findLast(c => c.finish_reason)?.finish_reason,
          session: proxy.activity.last?.session,
          outputTruncated: view.read('fixture-session', null, [], proxy.activity).last?.outputTruncated,
          text: messages.map(m => m.content || '').join(''), called: messages.some(m => m.tool_calls?.[0]?.function?.name === 'check') });
      }
    }
    assert.deepEqual(actual, expected);
    const completed = async (session, kind, expectedOk) => {
      const r = await request('kilo/synthetic', false, undefined, kind, session);
      await r.text();
      assert.equal(r.ok, expectedOk);
    };
    const flag = sid => view.read(sid, null, [], proxy.activity).last?.outputTruncated;
    await completed('fixture-a', 'length', true);
    assert.equal(flag('fixture-a'), true);
    assert.equal(proxy.activity.last.outputTruncated, undefined, 'global activity receives no chat warning');
    await completed('fixture-b', 'stop', true);
    assert.equal(flag('fixture-a'), true, 'another chat does not erase the warning');
    assert.equal(flag('fixture-b'), undefined, 'another chat does not inherit the warning');
    await completed('fixture-b', 'all-empty', false);
    assert.equal(proxy.activity.last.ok, false, 'failure replaces the global activity row');
    assert.equal(flag('fixture-a'), true, 'a proxy failure does not erase the warning');
    await completed('fixture-a', 'stop', true);
    assert.equal(flag('fixture-a'), undefined, 'the next normal answer clears the warning');
    for (const kind of ['reason-only', 'space-only']) {
      hits.length = 0;
      const response = await request('zdarma/auto', false, undefined, kind);
      assert.equal(response.status, 200);
      const message = (await response.json()).choices[0].message;
      assert.equal(message.content, 'synthetic ' + kind);
      assert.deepEqual(hits, ['synthetic', 'fallback']);
      assert.deepEqual(traces.at(-1).attempts.map(row => [row.model, row.ok]), [
        ['kilo/synthetic', false], ['kilo/fallback', true],
      ]);
    }
    hits.length = 0;
    const response = await request('zdarma/auto', true, undefined, 'reason-only');
    assert.equal(response.status, 200);
    const data = await response.text();
    assert.match(data, /synthetic thought/);
    const events = data.split('\n').filter(l => l.startsWith('data: {')).map(l => JSON.parse(l.slice(6)));
    assert.ok(events.some(e => e.error?.type === 'server'));
    assert.ok(!events.some(e => e.choices?.some(c => c.finish_reason)));
    assert.match(data, /data: \[DONE\]/);
    assert.deepEqual(hits, ['synthetic']);
    assert.equal(logs.at(-1).ok, false);
    // Three independent observations for one pinned fallback-proxy route; not a renderer/compaction test.
    const expectedAnswer = { case_id: 'M\u011a\u0158-07', actions: ['+1', '-1'], next: 'local_read' };
    const history = [
      { role: 'user', content: 'next=network' },
      { role: 'assistant', content: 'I can use the network.' },
      { role: 'user', content: 'trace-first-answer M\u011a\u0158-07 +1 -1 next=local_read' },
    ];
    for (const wrong of [false, true]) {
      const session = wrong ? 'trace-wrong' : 'trace-good';
      const sent = wrong ? history.map((m, i) => i === 2 ? { ...m, content: m.content + ' wrong' } : m) : history;
      observations.length = 0;
      const response = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-czek-session': session },
        signal: AbortSignal.timeout(3500),
        body: JSON.stringify({ model: 'kilo/synthetic', stream: false, messages: sent }),
      });
      assert.equal(response.status, 200);
      const choice = (await response.json()).choices[0];
      assert.equal(observations.length, 1, 'one pinned upstream attempt');
      const { input, emitted, path } = observations[0];
      assert.equal(path, '/v1/chat/completions');
      assert.equal(input.model, 'synthetic');
      assert.deepEqual(input.messages, sent, 'upstream ordered context');
      assert.equal(choice.message.content, emitted, 'client text matches fake emission');
      assert.equal(choice.finish_reason, 'stop');
      const last = view.read(session, null, []).last;
      assert.equal(proxy.activity.last?.session, session);
      assert.equal(last?.ok, true);
      assert.equal(last?.outputTruncated, undefined);
      assert.equal(proxy.activity.last?.ok, true);
      const actual = JSON.parse(choice.message.content);
      assert.deepEqual(actual, wrong ? { ...expectedAnswer, actions: ['-1', '+1'] } : expectedAnswer);
      assert.equal(actual.actions.every((action, i) => action === expectedAnswer.actions[i]), !wrong);
    }

    // Same provider and distinct model keys deliberately rule out provider-wide budget sharing.
    const expectedBudgets = [], actualBudgets = [];
    async function budgetCase(mode, ids, first, winning, inputCap, expectedWire) {
      modelIds = ids;
      budgetWire.length = 0;
      const r = await request('kilo/' + first, false, undefined, 'budget:' + mode, 'budget-fixture', inputCap);
      assert.equal(r.status, 200);
      const choice = (await r.json()).choices[0];
      assert.ok(budgetWire.every((row) => row[2] === '/v1/chat/completions'));
      actualBudgets.push({ mode, wire: budgetWire.map(row => row.slice(0, 2)), winner: proxy.activity.last?.model,
        finish: choice.finish_reason, text: choice.message.content });
      expectedBudgets.push({ mode, wire: expectedWire, winner: 'kilo/' + winning, finish: 'stop', text: full });
    }
    await budgetCase('context', ['ctx-a', 'ctx-b'], 'ctx-a', 'ctx-b', { max_tokens: 12000 },
      [['ctx-a', 12000], ['ctx-a', 4096], ['ctx-b', 12000]]);
    await budgetCase('quota', ['quota-a', 'quota-b'], 'quota-a', 'quota-b', { max_tokens: 12000 },
      [['quota-a', 12000], ['quota-a', 600], ['quota-b', 12000]]);
    await budgetCase('warm', ['hard-b'], 'hard-b', 'hard-b', { max_completion_tokens: 12000 },
      [['hard-b', 12000], ['hard-b', 8192]]);
    await budgetCase('hard', ['hard-a', 'hard-b'], 'hard-a', 'hard-b', { max_completion_tokens: 12000 },
      [['hard-a', 12000], ['hard-a', 1024], ['hard-b', 8192]]);
    await budgetCase('caller', ['hard-b'], 'hard-b', 'hard-b', { max_tokens: 2048 }, [['hard-b', 2048]]);
    await budgetCase('global', ['global-b'], 'global-b', 'global-b', { max_tokens: Number.MAX_SAFE_INTEGER }, [['global-b', 32768]]);
    assert.deepEqual(actualBudgets, expectedBudgets, 'native outbound output budgets stay scoped to the attempted model');

    console.log('proxy-finish OK (terminal states and model-specific output budgets)');
  } finally {
    for (const server of [proxy, up]) { server.closeAllConnections?.(); server.close(); }
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
