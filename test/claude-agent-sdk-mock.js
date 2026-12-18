'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readMockTextTurn } = require('./fixtures/claude-text-sdk');

// Projected schema, not an installed dependency: SDK 0.3.280 / bundled CLI 2.1.280.
// https://github.com/anthropics/claude-agent-sdk-typescript/releases/tag/v0.3.280
const userId = '516c52e6-ca0a-4454-ae65-65a9c5884f0e';
const session = '52398b3b-2e6a-4aeb-8773-1edbf77953ee';
const otherId = '23964282-00a5-4526-a203-947018126957';
const otherSession = 'c11a82ed-c5de-4e84-adb8-2eb9441019c1';
const selectedModel = 'fixture-claude-concrete-v1';
const alternateModel = 'fixture-claude-unselected-v1';
const prompt = '  /doslova @nečíst 🧪\n';
const answer = 'MĚŘ-07: 36 Kč 🧪';
const frames = () => [
  { type: 'system', subtype: 'init', uuid: 'b6f70195-6a80-4b37-ae82-ded0a415f1cd',
    session_id: session, model: selectedModel, tools: [], mcp_servers: [] },
  { type: 'assistant', uuid: '73e842c3-fdf6-46e9-a362-a4af361e411b', session_id: session,
    parent_tool_use_id: null, user_message_uuid: userId, user_message_uuids: [userId],
    message: { role: 'assistant', model: selectedModel, content: [{ type: 'text', text: 'MĚŘ-07: ' }, { type: 'text', text: '36 Kč 🧪' }] } },
  { type: 'result', subtype: 'success', uuid: '8de6bd08-f073-4e58-8249-0f6665c4db21', session_id: session,
    user_message_uuid: userId, user_message_uuids: [userId], num_turns: 1, is_error: false,
    stop_reason: 'end_turn', terminal_reason: 'completed', result: answer },
];

function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}

function fake(events) {
  const calls = [];
  let reads = 0, closed = 0;
  return {
    calls, get reads() { return reads; }, get closed() { return closed; },
    openFixture(...args) {
      calls.push(args);
      const iterator = {
        [Symbol.asyncIterator]() { return this; },
        async next() {
          const index = reads++;
          if (index >= events.length) return { done: true };
          const event = events[index];
          return { done: false, value: typeof event === 'function' ? await event() : event };
        },
        async return() { closed++; return { done: true }; },
      };
      return iterator;
    },
  };
}

function setup(events = frames()) {
  const fixture = fake(events);
  const controller = new AbortController();
  const ticket = {};
  let current = ticket;
  return {
    fixture, controller,
    select(next) { current = next; },
    play(input = {}) {
      return readMockTextTurn({
        openFixture: fixture.openFixture, userId, text: prompt, expectedModel: selectedModel,
        ticket, isCurrent: t => t === current, signal: controller.signal, ...input,
      });
    },
  };
}

test('one literal request, one confirmed answer, and no other arguments', { timeout: 3000 }, async () => {
  const run = setup();
  assert.deepEqual(await run.play(), { state: 'complete', text: answer });
  assert.equal(run.fixture.reads, 4, 'consumer must read through EOF');
  assert.equal(run.fixture.closed, 0);
  assert.deepEqual(run.fixture.calls, [[{
    type: 'user', uuid: userId, parent_tool_use_id: null, client_composed: true,
    message: { role: 'user', content: prompt },
  }]]);
});

test('explicit human origin and empty permission denials are also accepted', { timeout: 3000 }, async () => {
  const events = frames();
  events[2].origin = { kind: 'human' };
  events[2].permission_denials = [];
  assert.deepEqual(await setup(events).play(), { state: 'complete', text: answer });
});

test('a new caller UUID cannot receive a fully replayed previous turn', { timeout: 3000 }, async () => {
  const run = setup();
  assert.deepEqual(await run.play({ userId: otherId }), { state: 'invalid' });
  assert.equal(run.fixture.calls[0][0].uuid, otherId);
  assert.equal(run.fixture.calls.length, 1);
});

test('matching reports of the same unselected model do not confirm a text turn', { timeout: 3000 }, async () => {
  const events = frames();
  events[0].model = events[1].message.model = alternateModel;
  const run = setup(events);
  assert.deepEqual(await run.play(), { state: 'invalid' });
  assert.equal(run.fixture.reads, 1, 'stop at the unselected initialization, before any answer or result');
  assert.equal(run.fixture.closed, 1, 'the opened iterator is still closed once');
  assert.deepEqual(run.fixture.calls, [[{
    type: 'user', uuid: userId, parent_tool_use_id: null, client_composed: true,
    message: { role: 'user', content: prompt },
  }]], 'one exact user message, no transport options, fallback, or retry');
});

test('the same other concrete model is allowed when the caller selects it explicitly', { timeout: 3000 }, async () => {
  const events = frames();
  events[0].model = events[1].message.model = alternateModel;
  const run = setup(events);
  assert.deepEqual(await run.play({ expectedModel: alternateModel }), { state: 'complete', text: answer });
  assert.equal(run.fixture.calls.length, 1);
  assert.equal(run.fixture.reads, 4);
  assert.equal(run.fixture.closed, 0);
});

for (const [field, target, reads] of [['init', events => events[0], 1],
  ['assistant', events => events[1].message, 2]]) {
  for (const [label, value] of [
    ['different', alternateModel], ['missing', undefined], ['null', null], ['wrong type', { id: selectedModel }],
    ['wrong case', selectedModel.toUpperCase()], ['leading space', ' ' + selectedModel], ['blank', '  '],
  ]) {
    test(field + ' model is ' + label + ' while the other frame names the selected model', { timeout: 3000 }, async () => {
      const events = frames();
      if (value === undefined) delete target(events).model;
      else target(events).model = value;
      const run = setup(events);
      assert.deepEqual(await run.play(), { state: 'invalid' });
      assert.equal(run.fixture.calls.length, 1);
      assert.equal(run.fixture.reads, reads);
      assert.equal(run.fixture.closed, 1);
    });
  }
}

test('an unavailable caller model never opens a fixture', { timeout: 3000 }, async () => {
  for (const expectedModel of [undefined, null, 22, { id: selectedModel }, '', ' \t\n ']) {
    const run = setup();
    assert.deepEqual(await run.play({ expectedModel }), { state: 'invalid' });
    assert.deepEqual(run.fixture.calls, []);
    assert.equal(run.fixture.reads, 0);
    assert.equal(run.fixture.closed, 0);
  }
});

const invalid = [
  ['resumed assistant on otherwise complete sequence', e => { e[1].resume_reason = 'interrupted_turn'; }],
  ['resumed result on otherwise complete sequence', e => { e[2].resume_reason = 'interrupted_turn'; }],
  ['foreign channel origin', e => { e[2].origin = { kind: 'channel', server: 'CANARY' }; }],
  ['foreign auto continuation origin', e => { e[2].origin = { kind: 'auto-continuation' }; }],
  ['nonexact human origin', e => { e[2].origin = { kind: 'human', server: 'CANARY' }; }],
  ['assistant subagent annotation', e => { e[1].agent_id = 'CANARY'; }],
  ['aborted assistant on otherwise complete sequence', e => { e[1].aborted = true; }],
  ['assistant error on otherwise complete sequence', e => { e[1].error = 'max_output_tokens'; }],
  ['permission denied on otherwise complete sequence', e => {
    e[2].permission_denials = [{ tool_name: 'Read', tool_use_id: 'toolu_canary', tool_input: {} }];
  }],
  ['malformed permission denial list', e => { e[2].permission_denials = null; }],
  ['deferred payload on otherwise complete sequence', e => {
    e[2].deferred_tool_use = { id: 'toolu_canary', name: 'Read', input: {} };
  }],
  ['local command on otherwise complete sequence', e => { e[2].local_command = 'compact'; }],
  ['foreign assistant turn', e => { e[1].user_message_uuid = otherId; }],
  ['foreign result turn', e => { e[2].user_message_uuid = otherId; }],
  ['result UUID is not a user echo', e => { delete e[2].user_message_uuid; e[2].uuid = userId; }],
  ['plural user echo alone is insufficient', e => { delete e[2].user_message_uuid; }],
  ['missing assistant echo', e => { delete e[1].user_message_uuid; }],
  ['merged turns', e => { e[2].user_message_uuids = [userId, otherId]; }],
  ['duplicate correlation array', e => { e[1].user_message_uuids = [userId, userId]; }],
  ['foreign session', e => { e[2].session_id = otherSession; }],
  ['assistant from foreign session', e => { e[1].session_id = otherSession; }],
  ['missing initialization', e => { e.shift(); }],
  ['missing result', e => { e.pop(); }],
  ['same event ID reused', e => { e[2].uuid = e[1].uuid; }],
  ['duplicate result after success', e => { e.push({ ...e[2] }); }],
  ['empty visible answer', e => { e[1].message.content = [{ type: 'text', text: '  ' }]; e[2].result = '  '; }],
  ['reasoning only', e => { e[1].message.content = [{ type: 'thinking', thinking: 'CANARY' }]; }],
  ['tool use alongside text', e => { e[1].message.content.push({ type: 'tool_use', name: 'CANARY' }); }],
  ['tool advertised by runtime', e => { e[0].tools = ['Read']; }],
  ['MCP server advertised by runtime', e => { e[0].mcp_servers = [{ name: 'CANARY', status: 'connected' }]; }],
  ['deferred tool turn', e => { e[2].stop_reason = 'tool_deferred'; e[2].terminal_reason = 'tool_deferred'; }],
  ['truncated answer', e => { e[2].stop_reason = 'max_tokens'; }],
  ['result/error field not displayed', e => { e[2].subtype = 'error_during_execution'; e[2].errors = ['CANARY']; }],
  ['success marked error', e => { e[2].is_error = true; }],
  ['hook-blocked zero turns', e => { e[2].num_turns = 0; }],
  ['result text cannot override assistant', e => { e[2].result = 'CANARY'; }],
  ['result text alone is insufficient', e => { e.splice(1, 1); }],
  ['visible UTF-8 answer exceeds the bound', e => {
    e[1].message.content = [{ type: 'text', text: '🧪'.repeat(2049) }];
    e[2].result = e[1].message.content[0].text;
  }],
];
for (const [label, change] of invalid) {
  test(label, { timeout: 3000 }, async () => {
    const events = frames();
    change(events);
    const run = setup(events);
    assert.deepEqual(await run.play(), { state: 'invalid' });
    assert.equal(run.fixture.calls.length, 1, 'never retry or service a request');
    assert.ok(run.fixture.reads <= 4);
  });
}

test('oversized UTF-8 prompt never opens the fixture', { timeout: 3000 }, async () => {
  const run = setup();
  assert.deepEqual(await run.play({ text: '🧪'.repeat(2049) }), { state: 'invalid' });
  assert.deepEqual(run.fixture.calls, []);
});

test('already aborted never opens the fixture', { timeout: 3000 }, async () => {
  const run = setup();
  run.controller.abort();
  assert.deepEqual(await run.play(), { state: 'cancelled' });
  assert.deepEqual(run.fixture.calls, []);
});

test('abort interrupts a pending result; late resolution cannot publish and disposal happens once', { timeout: 3000 }, async () => {
  const events = frames();
  const entered = deferred(), late = deferred();
  const run = setup([events[0], events[1], () => { entered.resolve(); return late.promise; }]);
  const pending = run.play();
  await entered.promise;
  run.controller.abort();
  assert.deepEqual(await pending, { state: 'cancelled' });
  late.resolve(events[2]);
  await Promise.resolve();
  assert.equal(run.fixture.calls.length, 1);
  assert.equal(run.fixture.closed, 1);
  assert.equal(run.fixture.reads, 3);
});

test('A → B → A uses a fresh activation ticket even with identical wire IDs', { timeout: 3000 }, async () => {
  const events = frames();
  const entered = deferred(), late = deferred();
  const current = {};
  let active;
  const run = setup([events[0], events[1], () => { entered.resolve(); return late.promise; }]);
  const old = {};
  active = old;
  const pending = run.play({ ticket: old, isCurrent: ticket => active === ticket });
  await entered.promise;
  active = {};
  active = current;
  assert.deepEqual(await setup().play({ ticket: current, isCurrent: ticket => active === ticket }),
    { state: 'complete', text: answer });
  late.resolve(events[2]);
  assert.deepEqual(await pending, { state: 'stale' });
  assert.equal(run.fixture.closed, 1);
  assert.equal(run.fixture.reads, 3);
});

test('missing EOF is bounded; confirmed result is not visible before complete stream', { timeout: 3000 }, async () => {
  const events = frames();
  const pending = deferred();
  const run = setup([...events, () => pending.promise]);
  assert.deepEqual(await run.play({ timeoutMs: 200 }), { state: 'timeout' });
  pending.resolve();
  assert.equal(run.fixture.closed, 1);
  assert.equal(run.fixture.reads, 4);
});
