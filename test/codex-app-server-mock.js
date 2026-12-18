'use strict';
// Deliberately fake OpenAI Codex app-server v2 JSONL. The fixture never launches
// an SDK/CLI, contacts a model, reads an account, or provides a production route.
// Shape reference: https://github.com/openai/codex/tree/rust-v0.178.0/codex-rs/app-server-protocol/schema/json
const assert = require('node:assert/strict');
const { referenceTextClient } = require('./fixtures/codex-text-jsonl');

const threadId = 'fixture-thread';
const turnId = 'fixture-turn';
const itemId = 'fixture-item';
const prompt = 'Kolik je 47 + 26 − 18?';
const answer = 'Výsledek: 55 🧪';
const where = { threadId, turnId };
const thread = {
  id: threadId, sessionId: threadId, cliVersion: '0.178.0', cwd: '/fixture/work', ephemeral: true,
  createdAt: 1700000000, updatedAt: 1700000000, modelProvider: 'fixture', preview: '', projectId: null,
  source: 'appServer', status: { type: 'idle' }, turns: [],
};
const turn = { id: turnId, status: 'inProgress', items: [], error: null };
const done = (status = 'completed', t = threadId, u = turnId) => ({
  method: 'turn/completed', params: { threadId: t, turn: { ...turn, id: u, status } },
});
const item = (method, text, phase = 'final_answer', location = where) => ({
  method: 'item/' + method,
  params: {
    ...location, [method === 'started' ? 'startedAtMs' : 'completedAtMs']: 1700000000100,
    item: { type: 'agentMessage', id: itemId, phase, text },
  },
});
const delta = (text, location = where) => ({
  method: 'item/agentMessage/delta', params: { ...location, itemId, delta: text },
});
const ack = [
  { id: 0, result: { codexHome: '/fixture/home', platformFamily: 'unix', platformOs: 'linux', userAgent: 'synthetic-fixture/0.0.0' } },
  { id: 1, result: { thread, cwd: thread.cwd, model: 'fixture-model', modelProvider: 'fixture',
    approvalPolicy: 'on-request', approvalsReviewer: 'user', sandbox: { type: 'readOnly', networkAccess: false } } },
  { id: 2, result: { turn } },
];
const expectedRequest = [
  { id: 0, method: 'initialize', params: { clientInfo: { name: 'czek_fixture', title: 'Czek fixture', version: '0.0.0' } } },
  { method: 'initialized', params: {} },
  { id: 1, method: 'thread/start', params: { cwd: '/fixture/work', model: 'fixture-model', sandbox: 'read-only', approvalPolicy: 'on-request', ephemeral: true } },
  { id: 2, method: 'turn/start', params: { threadId, input: [{ type: 'text', text: prompt }] } },
];
function harness() {
  const writes = [], results = [];
  const client = referenceTextClient({ write: line => {
    assert.equal(typeof line, 'string');
    assert.ok(line.endsWith('\n') && !line.slice(0, -1).includes('\n'));
    writes.push(JSON.parse(line));
  }, complete: result => results.push(result) });
  const input = (...frames) => Buffer.from(frames.map(x => JSON.stringify(x)).join('\r\n') + '\r\n');
  const push = (...frames) => client.feed(input(...frames));
  const open = () => { client.start(prompt); push(...ack); };
  return { client, writes, results, open, push, input };
}

const cases = [
  ['one Unicode answer after validated terminal, with an early frame before turn ack', () => {
    const { client, writes, results, push, input } = harness();
    client.start(prompt);
    push(ack[0], ack[1], { method: 'thread/started', params: { thread } });
    const chunks = input({ method: 'turn/started', params: { threadId, turn } },
      item('started', ''), delta('Výsledek: '), delta('55 🧪'));
    for (let i = 0; i < chunks.length; i++) client.feed(chunks.subarray(i, i + 1));
    push(ack[2], item('completed', answer));
    assert.deepEqual(results, [], 'partial and completed items are not a successful turn yet');
    push(done(), done(), item('completed', 'late'));
    assert.deepEqual(writes, expectedRequest);
    assert.deepEqual(results, [{ state: 'answer', text: answer }]);
  }],
  ['whole item replaces rather than appends provisional deltas', () => {
    const { open, push, results } = harness();
    open();
    push(item('started', ''), delta('Pracovní návrh.'), item('completed', answer), done());
    assert.deepEqual(results, [{ state: 'answer', text: answer }]);
  }],
  ['foreign threads and turns plus orphan item completions cannot create an answer', () => {
    const { open, push, results } = harness();
    open();
    for (const location of [{ threadId: 'stale-thread', turnId }, { threadId, turnId: 'stale-turn' }]) {
      push(item('started', '', 'final_answer', location), delta('cizí text', location),
        item('completed', 'cizí text', 'final_answer', location), done('completed', location.threadId, location.turnId));
    }
    push(item('completed', 'unstarted'));
    assert.deepEqual(results, []);
    push(done());
    assert.deepEqual(results, [{ state: 'empty' }]);
  }],
  ['wrong reported model, provider or declared sandbox scope cannot start a turn', () => {
    for (const patch of [
      { model: 'not-selected' }, { modelProvider: 'not-selected' },
      { cwd: '/fixture/other' }, { cwd: undefined }, { thread: { ...thread, cwd: '/fixture/other' } },
      { approvalPolicy: 'never' }, { approvalPolicy: undefined },
      { sandbox: { type: 'dangerFullAccess', networkAccess: false } },
      { sandbox: { type: 'readOnly', networkAccess: true } }, { sandbox: { type: 'readOnly' } },
      { sandbox: undefined },
    ]) {
      const { client, push, writes, results } = harness();
      client.start(prompt);
      push(ack[0], { ...ack[1], result: { ...ack[1].result, ...patch } });
      assert.deepEqual(writes, expectedRequest.slice(0, 3));
      assert.deepEqual(results, [{ state: 'protocol' }]);
    }
  }],
  ['commentary and delta-only text do not stand in for the final item', () => {
    const { open, push, results } = harness();
    open();
    push(item('started', '', 'commentary'), delta('Průběh'), item('completed', 'Průběh', 'commentary'),
      { method: 'item/agentMessage/delta', params: { ...where, itemId: 'orphan', delta: 'bez potvrzení' } }, done());
    assert.deepEqual(results, [{ state: 'empty' }]);
  }],
  ['interrupted or failed terminal cannot finish visible draft as success', () => {
    for (const status of ['interrupted', 'failed']) {
      const { open, push, results } = harness();
      open();
      push(item('started', ''), item('completed', answer), done(status), done());
      assert.deepEqual(results, [{ state: status }]);
    }
  }],
  ['unknown server request with colliding ID cannot unblock initialize', () => {
    const { client, push, writes, results } = harness();
    client.start(prompt);
    push({ id: 0, method: 'fixture/unknown', params: { text: 'do not echo' }, result: ack[0].result });
    assert.deepEqual(writes, [expectedRequest[0], { id: 0, error: { code: -32601, message: 'Method not permitted in text fixture' } }]);
    assert.deepEqual(results, []);
    push(...ack);
    assert.deepEqual(writes.slice(2), expectedRequest.slice(1));
  }],
  ['server tool and approval requests only get fixed refusals', () => {
    const { open, push, writes, results } = harness();
    open();
    for (const [id, method] of [[11, 'item/commandExecution/requestApproval'], [12, 'item/fileChange/requestApproval'],
      [13, 'mcpServer/elicitation/request'], [14, 'item/permissions/requestApproval'], [15, 'item/tool/call'],
      [16, 'account/chatgptAuthTokens/refresh']]) {
      push({ id, method, params: { ...where, itemId, reason: 'sensitive fixture detail' } });
    }
    assert.deepEqual(writes.slice(4), [
      { id: 11, result: { decision: 'decline' } },
      { id: 12, result: { decision: 'decline' } },
      { id: 13, result: { action: 'decline', content: null } },
      ...[14, 15, 16].map(id => ({ id, error: { code: -32601, message: 'Method not permitted in text fixture' } })),
    ]);
    assert.deepEqual(results, []);
  }],
  ['active command item aborts, never exposes or interprets a command', () => {
    const { open, push, writes, results } = harness();
    open();
    push({ method: 'item/started', params: { ...where, startedAtMs: 1700000000120,
      item: { id: 'command-item', type: 'commandExecution', command: 'fixture only', commandActions: [], cwd: '/fixture/work', status: 'inProgress' } } });
    assert.deepEqual(writes.at(-1), { id: 3, method: 'turn/interrupt', params: where });
    assert.deepEqual(results, [{ state: 'policy' }]);
  }],
  ['rerouting never becomes a successful answer, even before turn/start replies', () => {
    const reroute = { method: 'model/rerouted', params: {
      ...where, fromModel: 'fixture-model', toModel: 'different-fixture-model', reason: 'highRiskCyberActivity',
    } };
    for (const early of [false, true]) {
      const { client, push, writes, results } = harness();
      client.start(prompt);
      push(ack[0], ack[1]);
      if (!early) push(ack[2], item('started', ''), item('completed', answer));
      push({ ...reroute, params: { ...reroute.params, turnId: 'stale-turn' } });
      assert.deepEqual(results, [], 'an unrelated reroute does not cancel');
      push(reroute);
      if (early) push(ack[2]);
      push(done());
      assert.deepEqual(writes.at(-1), { id: 3, method: 'turn/interrupt', params: where });
      assert.deepEqual(results, [{ state: 'policy' }]);
    }
  }],
  ['moderation hide and block never expose the withheld answer', () => {
    const displays = [
      { mode: 'hide', version: 1, replacement: { kind: 'wellbeingPromptHelpline' } },
      { mode: 'block', version: 1, reason: { kind: 'protection', protectionType: 'fixture' } },
    ];
    for (const display of displays) {
      const { open, push, writes, results } = harness();
      open();
      const withheld = item('completed', answer);
      withheld.params.item.moderation = { moderated: true, display };
      push(item('started', ''), delta(answer), withheld, done());
      assert.deepEqual(writes.at(-1), { id: 3, method: 'turn/interrupt', params: where });
      assert.deepEqual(results, [{ state: 'policy' }]);
    }
  }],
  ['cancel interrupts the exact established turn once and ignores late frames', () => {
    const { open, client, push, writes, results } = harness();
    open();
    client.cancel(); client.cancel();
    push(item('started', ''), item('completed', answer), done());
    assert.deepEqual(writes.slice(4), [{ id: 3, method: 'turn/interrupt', params: where }]);
    assert.deepEqual(results, [{ state: 'cancelled' }]);
    const early = harness();
    early.client.start(prompt); early.client.cancel(); early.push(...ack);
    assert.deepEqual(early.writes, [expectedRequest[0]], 'cannot interrupt an unknown turn or send following requests');
    assert.deepEqual(early.results, [{ state: 'cancelled' }]);
  }],
  ['truncated EOF, malformed JSON, invalid UTF-8 and overlong line fail closed', () => {
    for (const bytes of [null, Buffer.from('{bad}\n'), Buffer.from([0xff, 10]), Buffer.alloc(65537, 120)]) {
      const { open, client, push, results } = harness();
      open(); push(item('started', ''), item('completed', answer));
      if (bytes) client.feed(bytes); else client.eof();
      push(done());
      assert.deepEqual(results, [{ state: bytes ? 'protocol' : 'eof' }]);
    }
  }],
];

let failed = 0;
for (const [label, run] of cases) {
  try { run(); }
  catch (error) { failed++; console.error(label + ': ' + error.message); }
}
assert.equal(failed, 0, failed + '/' + cases.length + ' Codex text fixture scenarios failed');
console.log('codex-app-server-mock OK (' + cases.length + ' in-memory protocol scenarios; no runtime or auth)');
