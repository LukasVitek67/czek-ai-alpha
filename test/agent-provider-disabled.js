'use strict';
const assert = require('node:assert/strict');
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { PROVIDERS } = require('../src/providers');
const { Agent, ModelRegistry } = require('../src/agent');

const A = 'fixture-a', B = 'fixture-b';
const pinned = A + '/missing-pin';
const preferred = B + '/preferred';
const requests = [];
const scriptedChoices = [];
const headerCalls = [];
const wireMessages = [];
const knownRequests = new Set(['/a/v1/chat/completions', '/b/v1/chat/completions']);

async function test(name, fn) {
  try { await fn(); console.log('OK ' + name); }
  catch (e) { console.error('FAIL ' + name + ': ' + e.message); process.exitCode = 1; }
}

(async () => {
  const srv = http.createServer((req, res) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = JSON.parse(raw);
      requests.push({ path: req.url, model: body.model });
      wireMessages.push(body.messages);
      if (!knownRequests.has(req.url)) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end('data: ' + JSON.stringify({
        choices: [scriptedChoices.shift()?.(body) || { delta: { content: 'Ověřeno.' }, finish_reason: 'stop' }],
      }) + '\n\ndata: [DONE]\n\n');
    });
  });
  await new Promise((resolve, reject) => {
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', resolve);
  });
  try {
    let beforeCatalog = null;
    const fake = (id, letter, models) => ({
      id, name: id, kind: 'openai', needsKey: false,
      baseUrl: 'http://127.0.0.1:' + srv.address().port + '/' + letter + '/v1',
      headers: () => { headerCalls.push(id); return {}; },
      async listModels() {
        if (id === A && beforeCatalog) await beforeCatalog();
        return models.map((m) => ({ id: m, tools: true, context: 32000 }));
      },
    });
    PROVIDERS.splice(0, PROVIDERS.length,
      fake(A, 'a', ['other-a']), fake(B, 'b', ['alternate', 'preferred']));
    const run = async ({ enabled, fallback, stale = false, missingFlag = false }) => {
      requests.length = 0;
      headerCalls.length = 0;
      const settings = { fallback, providers: { [A]: { enabled: stale || enabled } }, favorites: [A + '/other-a', preferred] };
      const reg = new ModelRegistry(() => settings);
      if (stale) {
        let began, release;
        const started = new Promise((r) => { began = r; });
        const pending = new Promise((r) => { release = r; });
        beforeCatalog = async () => { began(); await pending; };
        const inflight = reg.list();
        await started;
        settings.providers[A].enabled = false;
        reg.invalidate();
        release();
        assert.ok((await inflight).models.some((m) => m.key === A + '/other-a'), 'test requires a stale dispatch candidate from A');
        beforeCatalog = null;
      } else {
        const catalog = await reg.list();
        assert.ok(!catalog.models.some((m) => m.key === pinned), 'test requires a missing explicit pin');
        if (!enabled) assert.equal(catalog.status[A].state, 'off');
      }
      if (missingFlag) {
        const actualProvider = reg.provider.bind(reg);
        reg.provider = (id) => {
          const item = actualProvider(id);
          if (!item || id !== A) return item;
          const { enabled: _unused, ...legacy } = item;
          return legacy;
        };
      }
      const session = { id: 'synthetic-selection', cwd: os.tmpdir(), messages: [], allowAlways: [] };
      const events = [];
      await new Agent(reg, () => settings).run({
        session, text: 'MĚŘ-07: Odpověz jednou větou.', model: pinned, mode: 'ask',
        emit: (e) => events.push(e), signal: new AbortController().signal,
        askPermission: async () => { throw new Error('test must never ask for permission'); },
      });
      return { events, messages: session.messages, cooling: reg.cooldown.size };
    };

    await test('disabled missing pinned provider never dispatches when fallback is off', async () => {
      const { events, messages, cooling } = await run({ enabled: false, fallback: false });
      assert.deepStrictEqual(requests, [], 'disabled A received a request');
      assert.deepStrictEqual(headerCalls, []);
      assert.deepStrictEqual(events.map((e) => e.type), ['error']);
      assert.match(events[0].text, /fixture-a\/missing-pin.*vypnut/);
      assert.deepStrictEqual(messages.map((m) => m.role), ['user']);
      assert.equal(cooling, 0);
    });

    for (const stale of [false, true]) {
      await test(stale ? 'fallback skips all stale catalog rows of a disabled provider' : 'disabled missing pin selects eligible fallback with notice', async () => {
        const { events, messages, cooling } = await run({ enabled: false, fallback: true, stale });
        assert.deepStrictEqual(requests, [{ path: '/b/v1/chat/completions', model: 'preferred' }], 'only eligible preferred B was expected');
        assert.deepStrictEqual(headerCalls, [B]);
        assert.deepStrictEqual(events.filter((e) => e.type === 'assistant_start' || e.type === 'assistant_done').map((e) => e.model), [preferred, preferred]);
        const notices = events.filter((e) => e.type === 'notice');
        assert.equal(notices.length, 1);
        assert.match(notices[0].text, /fixture-a\/missing-pin.*vypnut.*fixture-b\/preferred/s);
        assert.ok(events.indexOf(notices[0]) < events.findIndex((e) => e.type === 'assistant_start'));
        assert.ok(!events.some((e) => e.type === 'error'));
        assert.deepStrictEqual(messages.filter((m) => m.role === 'assistant').map((m) => m.model), [preferred]);
        assert.equal(cooling, 0);
      });
    }

    for (const missingFlag of [false, true]) {
      await test(missingFlag ? 'omitted enabled metadata preserves enabled pin compatibility' : 'enabled provider can still try a pinned model absent from its listing', async () => {
        const { events, messages, cooling } = await run({ enabled: true, fallback: false, missingFlag });
        assert.deepStrictEqual(requests, [{ path: '/a/v1/chat/completions', model: 'missing-pin' }]);
        assert.deepStrictEqual(headerCalls, [A]);
        assert.ok(!events.some((e) => e.type === 'notice' || e.type === 'error'));
        assert.deepStrictEqual(messages.filter((m) => m.role === 'assistant').map((m) => m.model), [pinned]);
        assert.equal(cooling, 0);
      });
    }

    const unified = 'kimi-k3';
    const member = 'moonshotai/Kimi-K3';
    const selectionText = 'MĚŘ-07: Jen místní čtení, nejdřív +1, pak -1.';
    const runUnified = async (selected, fallback, { present = false, substitute = true, providerRecord = true } = {}) => {
      PROVIDERS.splice(0, PROVIDERS.length,
        fake(A, 'a', ['other-a']), fake(B, 'b', present ? ['preferred', member] : ['preferred']));
      requests.length = 0;
      headerCalls.length = 0;
      wireMessages.length = 0;
      const settings = { model: selected, fallback, providers: { [A]: { enabled: false }, [B]: { enabled: substitute } }, favorites: [preferred] };
      const reg = new ModelRegistry(() => settings);
      const { models } = await reg.list();
      assert.equal(reg.unitedOrder(unified, models).length, present ? 1 : 0, 'use actual unified resolution');
      if (!providerRecord) {
        const originalProvider = reg.provider.bind(reg);
        reg.provider = id => id === B ? null : originalProvider(id);
      }
      const session = { id: 'synthetic-unified', cwd: os.tmpdir(), messages: [], allowAlways: [] };
      const events = [];
      await new Agent(reg, () => settings).run({
        session, text: selectionText, model: settings.model, mode: 'ask',
        emit: event => events.push(event), signal: AbortSignal.timeout(6000),
        askPermission: async () => { throw new Error('test must never ask for permission'); },
      });
      assert.equal(settings.model, selected, 'a substitute must not change the stored selection');
      assert.equal(reg.cooldown.size, 0, 'catalog absence is not a provider failure');
      return { events, messages: session.messages };
    };
    const noDispatch = ({ events, messages }, selected) => {
      assert.deepStrictEqual(requests, [], 'unresolved selection must not dispatch');
      assert.deepStrictEqual(headerCalls, []);
      assert.deepStrictEqual(events.map((e) => e.type), ['error'], 'no false fallback notice');
      assert.ok(events[0].text.includes(selected) && /dostupn/i.test(events[0].text), 'error names the unavailable selection');
      assert.deepStrictEqual(messages, [{ role: 'user', content: selectionText }]);
    };
    const oneAnswer = ({ events, messages }, id) => {
      assert.deepStrictEqual(requests, [{ path: '/b/v1/chat/completions', model: id }]);
      assert.deepStrictEqual(headerCalls, [B], 'only eligible B is used');
      assert.deepStrictEqual(wireMessages[0].slice(1), [{ role: 'user', content: selectionText }]);
      const target = B + '/' + id;
      assert.deepStrictEqual(events.filter((e) => e.type === 'assistant_start' || e.type === 'assistant_done').map((e) => e.model), [target, target]);
      assert.equal(events.filter((e) => e.type === 'done').length, 1);
      assert.ok(!events.some((e) => e.type === 'error'));
      assert.deepStrictEqual(messages, [{ role: 'user', content: selectionText }, { role: 'assistant', content: 'Ověřeno.', model: target }]);
    };
    for (const [label, selected] of [['bare', unified], ['prefixed', 'united:' + unified]]) {
      await test(label + ' unresolved unified selection with fallback disabled', async () => {
        noDispatch(await runUnified(selected, false), selected);
      });
      await test(label + ' unresolved unified selection announces eligible fallback', async () => {
        const result = await runUnified(selected, true);
        oneAnswer(result, 'preferred');
        const notices = result.events.filter((e) => e.type === 'notice');
        assert.equal(notices.length, 1, 'substitute must be announced');
        assert.ok(notices[0].text.includes(selected) && notices[0].text.includes(preferred));
        assert.ok(result.events.indexOf(notices[0]) < result.events.findIndex((e) => e.type === 'assistant_start'));
      });
    }
    await test('unresolved unified selection without a substitute', async () => {
      noDispatch(await runUnified(unified, true, { substitute: false }), unified);
    });
    await test('unresolved unified selection does not announce a provider without a dispatch record', async () => {
      const result = await runUnified(unified, true, { providerRecord: false });
      assert.deepStrictEqual(requests, []);
      assert.deepStrictEqual(headerCalls, []);
      assert.deepStrictEqual(result.events.map((e) => e.type), ['error']);
    });
    await test('resolved unified selection still uses its own family without fallback', async () => {
      const result = await runUnified('united:' + unified, false, { present: true });
      oneAnswer(result, member);
      assert.ok(!result.events.some((e) => e.type === 'notice'));
    });
    for (const textMode of [false, true]) {
      for (const [seed, finish, expected, withTool = false] of [[A, 'length', A], [A, 'stop', B], [B, 'length', B], [A, 'length', B, true]]) {
        await test('family pin after ' + seed + ', B ' + finish + ' (text mode ' + textMode + ', tool step ' + withTool + ')', async () => {
          PROVIDERS.splice(0, PROVIDERS.length, fake(A, 'a', [member]), fake(B, 'b', [member]));
          const settings = { fallback: false }, reg = new ModelRegistry(() => settings);
          if (textMode) reg.textMode.add(B + '/' + member);
          const ask = async (choice, content, reason, tool = false) => {
            requests.length = headerCalls.length = wireMessages.length = 0;
            let hasTools;
            if (tool) {
              const args = { pattern: 'fixture-missing-*.txt' };
              const delta = textMode
                ? { content: 'Kontrola. <tool_call>' + JSON.stringify({ name: 'glob', arguments: args }) + '</tool_call>' }
                : { content: 'Kontrola.', tool_calls: [{ index: 0, id: 'fx', type: 'function', function: { name: 'glob', arguments: JSON.stringify(args) } }] };
              scriptedChoices.push(() => ({ delta, finish_reason: 'length' }));
            }
            scriptedChoices.push(body => {
              hasTools = Array.isArray(body.tools);
              return { delta: { content }, finish_reason: reason };
            });
            const events = [], session = { id: 'synthetic-family', cwd, messages: [], allowAlways: [] };
            await new Agent(reg, () => settings).run({
              session, text: selectionText, model: choice, mode: 'ask', emit: e => events.push(e),
              signal: AbortSignal.timeout(6000),
              askPermission: async () => { throw new Error('test must never ask for permission'); },
            });
            assert.equal(requests.length, tool ? 2 : 1, 'one POST per step, no retry');
            assert.equal(scriptedChoices.length, 0);
            assert.ok(!events.some(e => ['discard', 'notice', 'error'].includes(e.type)));
            assert.equal(reg.cooldown.size, 0);
            assert.equal(events.filter(e => e.type === 'tool_call').length, tool ? 1 : 0);
            return { hasTools, events, msg: session.messages.at(-1), path: requests[0].path };
          };
          const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-family-pin-'));
          try {
            const seeded = await ask(seed + '/' + member, 'Ověřeno.', 'stop');
            assert.equal(seeded.path, '/' + (seed === A ? 'a' : 'b') + '/v1/chat/completions');
            assert.equal(reg.stickyUnited.get(unified), seed + '/' + member, 'seeded via a real completion');
            const b = await ask(B + '/' + member, 'Rozpracováno:', finish, withTool);
            assert.equal(b.path, '/b/v1/chat/completions');
            assert.equal(b.hasTools, !textMode);
            assert.equal(b.msg.content, 'Rozpracováno:');
            assert.equal(b.msg.model, B + '/' + member);
            const done = b.events.filter(e => e.type === 'assistant_done');
            assert.equal(done.length, withTool ? 2 : 1);
            if (withTool) {
              assert.equal(done[0].hasTools, true);
              assert.equal(done[0].outputTruncated, undefined);
            }
            assert.equal(done.at(-1).content, b.msg.content);
            assert.equal(done.at(-1).hasTools, false);
            assert.equal(done.at(-1).outputTruncated, finish === 'length' ? true : undefined);
            assert.equal(b.msg.outputTruncated, done.at(-1).outputTruncated);
            const next = await ask('united:' + unified, 'Ověřeno.', 'stop');
            assert.equal(next.path, '/' + (expected === A ? 'a' : 'b') + '/v1/chat/completions', 'next family request must use last complete provider');
            assert.equal(next.msg.model, expected + '/' + member);
          } finally { scriptedChoices.length = 0; fs.rmdirSync(cwd); }
        });
      }
    }
    await test('true Auto still chooses an available model without fallback', async () => {
      const result = await runUnified('auto', false);
      oneAnswer(result, 'preferred');
      assert.ok(!result.events.some((e) => e.type === 'notice'));
    });
  } finally {
    srv.close();
    srv.closeAllConnections();
  }
  if (!process.exitCode) console.log('agent-provider-disabled OK');
})().catch((e) => { console.error('agent-provider-disabled FAIL: ' + e.message); process.exitCode = 1; });
