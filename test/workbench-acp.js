'use strict';

// Fake local JSON-RPC agent. No real credentials, installations or provider calls.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { registry, connection, choices, profile } = require('../src/agents/acp');
const { createAgents } = require('../src/agents');
const { setImmediate: next } = require('node:timers/promises');
const tmp = fs.realpathSync.native(os.tmpdir());
const root = fs.mkdtempSync(path.join(tmp, 'czek-acp-'));
const profileFile = path.join(root, 'profiles.bin');
const storage = {
  isEncryptionAvailable: () => true,
  encryptString: string => Buffer.from(Buffer.from(string).toString('base64')),
  decryptString: bytes => Buffer.from(bytes.toString(), 'base64').toString(),
};
(async () => {
  const local = registry({ file: () => profileFile, storage });
  const settings = {};
  const provider = createAgents({ settings: () => settings, save() {}, local: local.adapter,
    file: () => path.join(root, 'agent.json') });
  try {
    assert.equal(local.list().length, 0);
    const input = { name: 'Local agent', models: ['fast', 'large'], args: ['acp', '--stdio'] };
    assert.throws(() => profile('relative', input), /input/);
    assert.throws(() => profile(process.execPath, { ...input, args: ['--api-key', 'fake'] }), /secret/);
    assert.throws(() => profile(process.execPath, { ...input, args: ['one\ntwo'] }), /input/);
    local.add(process.execPath, input);
    const first = local.list()[0];
    assert.equal(first.name, input.name);
    assert.ok(!fs.readFileSync(profileFile).includes('Local agent'));
    await provider.listen(); await provider.localChanged();
    const env = {};
    const configured = provider.configure(env)['agent-acp'];
    assert.equal(env.CZEK_AGENTS, 'acp');
    assert.equal(Object.keys(configured.models).length, 2);
    assert.equal(configured.options.apiKey, '{env:CZEK_AGENTS_KEY}');
    local.update(first.id, 'disable'); await provider.localChanged();
    assert.equal(provider.configure({})['agent-acp'], undefined);
    local.update(first.id, 'enable');
    const inputs = profile(process.execPath, { ...input, models: [] });
    assert.equal(choices([inputs]).length, 1);
    let agent, exited = false;
    const log = [], events = [];
    function transport(bin, args, { onMessage, onExit, cwd }) {
      assert.equal(cwd, root); assert.deepEqual(args, input.args);
      agent = onMessage;
      return {
        send(m) {
          log.push(m);
          if (!m.method || m.method === 'session/prompt' || m.id == null) return;
          const result = m.method === 'initialize' ? { protocolVersion: 1, agentCapabilities: { loadSession: true } }
            : { sessionId: 'native', modes: { availableModes: [{ id: 'plan' }] } };
          queueMicrotask(() => onMessage({ id: m.id, result }));
        },
        kill() { exited = true; onExit(0); },
      };
    }
    const common = { cwd: root, profile: inputs, model: 'fast', plan: false, onEvent: e => events.push(e), onExit() {}, transport };
    const client = connection(common);
    await client.started;
    assert.deepEqual(log.map(m => m.method), ['initialize', 'session/new', 'session/set_model']);
    assert.equal(events[0].id, inputs.id + ':native');
    await client.turn('test');
    const request = log.at(-1);
    assert.equal(request.method, 'session/prompt');
    const update = u => agent({ method: 'session/update', params: { sessionId: 'native', update: u } });
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'answer' } });
    update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'ignore' } });
    const ask = (id, kind, options) => agent({ method: 'session/request_permission', id,
      params: { sessionId: 'native', toolCall: { kind, toolCallId: 'call-' + id, rawInput: { path: 'input.txt' } }, options } });
    const once = { kind: 'allow_once', optionId: 'once' };
    const always = { kind: 'allow_always', optionId: 'forever' };
    ask(201, 'read', [always, once]);
    assert.equal(events.at(-1).kind, 'read');
    client.answer('201', true);
    assert.equal(log.at(-1).result.outcome.optionId, 'once');
    ask(202, 'edit', [always]); client.answer('202', true);
    assert.equal(log.at(-1).result.outcome.outcome, 'cancelled');
    agent({ id: request.id, result: { stopReason: 'end_turn' } });
    await next();
    assert.ok(events.at(-1).ok);
    assert.ok(events.some(e => e.delta === 'answer') && !events.some(e => e.delta === 'ignore'));
    client.close(); assert.ok(exited);
    const planned = connection({ ...common, resume: events[0].id, plan: true });
    await planned.started;
    assert.ok(log.some(m => m.method === 'session/load'));
    assert.equal(log.at(-1).method, 'session/set_mode');
    await planned.turn('test');
    ask(203, 'execute', [once]);
    assert.equal(log.at(-1).result.outcome.outcome, 'cancelled');
    planned.interrupt();
    assert.equal(log.at(-1).method, 'session/cancel');
    planned.close();
    // Image forwarding only when agentCapabilities.promptCapabilities.image is advertised
    const imgLog = [];
    const imgTransport = (withImg) => (_bin, _args, { onMessage, onExit }) => ({
      send(m) {
        imgLog.push(m);
        if (!m.method || m.id == null) return;
        const result = m.method === 'initialize' ? { protocolVersion: 1, agentCapabilities: withImg ? { promptCapabilities: { image: true } } : {} }
          : m.method === 'session/prompt' ? { stopReason: 'end_turn' } : { sessionId: 'img-s' };
        queueMicrotask(() => onMessage({ id: m.id, result }));
      },
      kill() { onExit(0); },
    });
    const png = [{ mime: 'image/png', data: 'AAAA' }];
    const noImgClient = connection({ ...common, model: '', transport: imgTransport(false) });
    await noImgClient.started; await noImgClient.turn('hi', png);
    assert.deepEqual(imgLog.at(-1).params.prompt, [{ type: 'text', text: 'hi' }]);
    noImgClient.close();
    const yesImgClient = connection({ ...common, model: '', transport: imgTransport(true) });
    await yesImgClient.started; await yesImgClient.turn('hi', png);
    assert.deepEqual(imgLog.at(-1).params.prompt, [{ type: 'image', mimeType: 'image/png', data: 'AAAA' }, { type: 'text', text: 'hi' }]);
    yesImgClient.close();
    local.update(first.id, 'remove');
    assert.equal(registry({ file: () => profileFile, storage }).list().length, 0);
    console.log('ACP OK · registration, provider, session, permissions, resume, Plan and cancellation');
  } finally {
    provider.stop();
    if (path.dirname(root) === tmp && path.basename(root).startsWith('czek-acp-')) fs.rmSync(root, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
