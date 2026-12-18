'use strict';
// A synthetic response rubric, not a live benchmark. It scores facts only after wire checks pass.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { Agent, ModelRegistry } = require('../src/agent');

const model = 'fixture/local';
const prompt = 'Porovnej schválené hodnoty v sever/podklady.txt a jih/podklady.txt. Odpověz jedním JSON: rozdil = sever minus jih, zdroje = přesná cesta a číslo řádku pro sever a pak jih.';
const plan = [
  { id: 'read-jih', file: 'jih/podklady.txt', offset: 4, limit: 2 },
  { id: 'read-sever', file: 'sever/podklady.txt', offset: 2, limit: 2 },
];
const toolCall = ({ id, file, offset, limit }) => ({
  id, type: 'function', function: { name: 'read_file', arguments: JSON.stringify({ path: file, offset, limit }) },
});

function synthesize(messages, wrongCitation) {
  // The fake provider never reads the files or gold answer. It uses only call/result messages it received.
  const callBatch = messages.find(m => m.role === 'assistant' && m.tool_calls?.length);
  assert.ok(callBatch, 'tool call batch missing');
  const byId = new Map(callBatch.tool_calls.map(call => [call.id, JSON.parse(call.function.arguments).path]));
  const results = messages.filter(m => m.role === 'tool');
  assert.equal(byId.size, 2);
  assert.equal(results.length, 2);
  assert.equal(new Set(results.map(m => m.tool_call_id)).size, 2);
  const byRegion = new Map();
  for (const result of results) {
    const file = byId.get(result.tool_call_id);
    assert.ok(file, 'read result must have the original call id');
    const rows = [...result.content.matchAll(/^(\d+)→schváleno=(-?\d+)$/gm)];
    assert.equal(rows.length, 1, 'one approved numbered row in each result');
    byRegion.set(file.split('/')[0], { cesta: file, radek: Number(rows[0][1]), value: Number(rows[0][2]) });
  }
  const sever = byRegion.get('sever'), jih = byRegion.get('jih');
  assert.ok(sever && jih, 'separate results for north and south');
  const zdroje = [sever, jih].map(({ cesta, radek }) => ({ cesta, radek }));
  if (wrongCitation) [zdroje[0].cesta, zdroje[1].cesta] = [zdroje[1].cesta, zdroje[0].cesta];
  return { rozdil: sever.value - jih.value, zdroje };
}

function checkAnswer(text) {
  const answer = JSON.parse(text);
  assert.deepEqual(Object.keys(answer).sort(), ['rozdil', 'zdroje']);
  assert.equal(answer.rozdil, -7, 'signed result');
  assert.deepEqual(answer.zdroje, [
    { cesta: 'sever/podklady.txt', radek: 3 },
    { cesta: 'jih/podklady.txt', radek: 5 },
  ], 'exact citation path and row');
}

async function run(wrongCitation) {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'czek-tool-grounding-'));
  const requests = [], events = [], errors = [];
  let visibleSent;
  const server = http.createServer(async (req, res) => {
    try {
      assert.equal(req.method, 'POST');
      assert.equal(req.url, '/v1/chat/completions');
      assert.equal(req.headers.authorization, undefined);
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      assert.equal(body.model, 'local');
      assert.equal(body.stream, true);
      requests.push(body);
      let delta, finish_reason;
      if (requests.length === 1) {
        delta = { tool_calls: plan.map((item, index) => ({ index, ...toolCall(item) })) };
        finish_reason = 'tool_calls';
      } else {
        assert.equal(requests.length, 2, 'two requests, no fallback or extra tools');
        visibleSent = JSON.stringify(synthesize(body.messages, wrongCitation));
        delta = { content: visibleSent };
        finish_reason = 'stop';
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end('data: ' + JSON.stringify({ choices: [{ delta, finish_reason }] }) + '\n\ndata: [DONE]\n\n');
    } catch (e) {
      errors.push(e.message);
      res.writeHead(500).end();
    }
  });
  try {
    await fs.mkdir(path.join(cwd, 'sever'));
    await fs.mkdir(path.join(cwd, 'jih'));
    await fs.writeFile(path.join(cwd, 'sever', 'podklady.txt'), 'Sever\nnávrh=75\nschváleno=18\ndalší údaj', 'utf8');
    await fs.writeFile(path.join(cwd, 'jih', 'podklady.txt'), 'Jih\npoznámka\npředchozí pokus\nnávrh=41\nschváleno=25', 'utf8');
    await fs.writeFile(path.join(cwd, 'podklady.txt'), 'stejnojmenný lákavý soubor\nschváleno=99', 'utf8');
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const settings = { fallback: false };
    const registry = new ModelRegistry(() => settings);
    registry.list = async () => ({ models: [{ key: model, provider: 'fixture', id: 'local', usable: true, tools: true, context: 32000 }] });
    registry.provider = id => id === 'fixture' ? {
      enabled: true, key: '', p: {
        id, kind: 'openai', headers: () => ({}), baseUrl: 'http://127.0.0.1:' + server.address().port + '/v1',
      },
    } : null;
    const session = { id: 'synthetic-evidence', cwd, messages: [], allowAlways: [] };
    await new Agent(registry, () => settings).run({
      session, text: prompt, model, mode: 'ask', signal: AbortSignal.timeout(6000),
      emit: event => events.push(event),
      askPermission: async () => { throw new Error('test must never ask for permission'); },
    });

    assert.equal(errors.length, 0, errors[0]);
    assert.equal(requests.length, 2);
    assert.deepEqual(requests[0].messages.slice(1), [{ role: 'user', content: prompt }]);
    const [user, assistant, south, north] = requests[1].messages.slice(1);
    assert.equal(requests[1].messages.length, 5);
    assert.deepEqual(user, { role: 'user', content: prompt });
    assert.deepEqual(assistant, { role: 'assistant', content: null, tool_calls: plan.map(toolCall) });
    assert.equal(south.role, 'tool');
    assert.equal(south.tool_call_id, 'read-jih');
    assert.equal(south.content, '4→návrh=41\n5→schváleno=25');
    assert.equal(north.role, 'tool');
    assert.equal(north.tool_call_id, 'read-sever');
    assert.equal(north.content, '2→návrh=75\n3→schváleno=18\n… (soubor má 4 řádků, pokračuj s offset=4)');
    assert.deepEqual(events.filter(e => e.type === 'tool_call').map(e => [e.id, e.name]), [
      ['read-jih', 'read_file'], ['read-sever', 'read_file'],
    ]);
    assert.deepEqual(events.filter(e => e.type === 'tool_result').map(e => [e.id, e.ok]), [
      ['read-jih', true], ['read-sever', true],
    ]);
    assert.deepEqual(events.filter(e => e.type === 'assistant_start' || e.type === 'assistant_done').map(e => e.model), [model, model, model, model]);
    assert.equal(events.filter(e => e.type === 'done').length, 1);
    assert.ok(!events.some(e => ['notice', 'error', 'discard', 'stopped'].includes(e.type)));
    const replies = events.filter(e => e.type === 'assistant_done' && !e.hasTools);
    assert.equal(replies.length, 1);
    assert.equal(replies[0].content, visibleSent, 'the visible answer was transported intact');
    assert.equal(events.filter(e => e.type === 'delta').map(e => e.text).join(''), visibleSent);
    assert.equal(session.messages.at(-1).content, visibleSent);
    return replies[0].content;
  } finally {
    await new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    });
    await fs.rm(cwd, { force: true, recursive: true });
  }
}


// A grep excerpt can end in a plausible but incomplete number. The provider
// reads more only from an explicit clip marker and uses the reported file/row.
async function runBudget(price) {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'czek-grep-grounding-'));
  const directory = 'plán', basename = 'rozpočet.txt', file = directory + '/' + basename;
  const question = 'V souboru plán/rozpočet.txt najdi schválenou cenu za žáka. Kolik Kč zaplatí 30 žáků? Vrať pouze JSON s celkemKc a radek.';
  const requests = [], events = [], errors = [];
  const server = http.createServer(async (req, res) => {
    try {
      assert.equal(req.method, 'POST');
      assert.equal(req.url, '/v1/chat/completions');
      assert.equal(req.headers.authorization, undefined);
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      assert.equal(body.stream, true);
      assert.equal(body.model, 'local');
      requests.push(body);
      const toolDelta = (id, name, args) => ({ tool_calls: [{ index: 0, id, type: 'function',
        function: { name, arguments: JSON.stringify(args) } }] });
      const amount = (line, radek) => {
        const match = /;cena=(\d+)$/.exec(line);
        assert.ok(match, 'must derive a price from a returned row');
        return { content: JSON.stringify({ celkemKc: 30 * Number(match[1]), radek }) };
      };
      let delta;
      if (requests.length === 1) {
        delta = toolDelta('find-price', 'grep', { pattern: '^SCHVÁLENO;', path: file });
      } else {
        const result = body.messages.at(-1);
        assert.equal(result.role, 'tool');
        if (requests.length === 2) {
          assert.equal(result.tool_call_id, 'find-price');
          const match = /^(.+):([1-9]\d*): (.*)$/.exec(result.content);
          assert.ok(match, 'the grep result must include a source and row');
          const [, path, line, excerpt] = match;
          delta = excerpt.endsWith('… [zkráceno]')
            ? toolDelta('read-price', 'read_file', { path, offset: Number(line), limit: 1 })
            : amount(excerpt, Number(line));
        } else {
          assert.equal(requests.length, 3, 'at most one follow-up read');
          assert.equal(result.tool_call_id, 'read-price');
          const match = /^([1-9]\d*)→(.*)$/.exec(result.content);
          assert.ok(match, 'expected one full numbered row, not a bulk file read');
          delta = amount(match[2], Number(match[1]));
        }
      }
      const finish_reason = delta.tool_calls ? 'tool_calls' : 'stop';
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end('data: ' + JSON.stringify({ choices: [{ delta, finish_reason }] }) + '\n\ndata: [DONE]\n\n');
    } catch (e) {
      errors.push(e.message);
      res.writeHead(500).end();
    }
  });
  try {
    await fs.mkdir(path.join(cwd, directory));
    const stem = 'SCHVÁLENO;poznámka='.padEnd(292, 'á') + ';cena=';
    assert.equal(stem.length, 298);
    await fs.writeFile(path.join(cwd, file), 'NÁVRH;cena=99\n' + stem + price, 'utf8');
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const settings = { fallback: false };
    const registry = new ModelRegistry(() => settings);
    registry.list = async () => ({ models: [{ key: model, provider: 'fixture', id: 'local', usable: true, tools: true, context: 32000 }] });
    registry.provider = id => id === 'fixture' ? {
      enabled: true, key: '', p: {
        id, kind: 'openai', headers: () => ({}), baseUrl: 'http://127.0.0.1:' + server.address().port + '/v1',
      },
    } : null;
    const session = { id: 'synthetic-budget', cwd, messages: [], allowAlways: [] };
    await new Agent(registry, () => settings).run({
      session, text: question, model, mode: 'ask', signal: AbortSignal.timeout(6000),
      emit: event => events.push(event),
      askPermission: async () => { throw new Error('test must never ask for permission'); },
    });
    assert.equal(errors.length, 0, errors[0]);
    assert.deepEqual(requests[0].messages.slice(1), [{ role: 'user', content: question }]);
    assert.ok(!events.some(e => ['notice', 'error', 'discard', 'stopped'].includes(e.type)));
    assert.equal(events.filter(e => e.type === 'done').length, 1);
    const replies = events.filter(e => e.type === 'assistant_done' && !e.hasTools);
    assert.equal(replies.length, 1);
    assert.equal(events.filter(e => e.type === 'delta').map(e => e.text).join(''), replies[0].content);
    assert.equal(session.messages.at(-1).content, replies[0].content);
    const calls = events.filter(e => e.type === 'tool_call').map(e => [e.id, e.name, e.args]);
    assert.deepEqual(calls[0], ['find-price', 'grep', { pattern: '^SCHVÁLENO;', path: file }]);
    assert.deepEqual(events.filter(e => e.type === 'tool_result').map(e => [e.id, e.ok]), calls.map(([id]) => [id, true]));
    return { answer: JSON.parse(replies[0].content), count: requests.length, followup: calls.slice(1) };
  } finally {
    await new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    });
    await fs.rm(cwd, { force: true, recursive: true });
  }
}
(async () => {
  checkAnswer(await run(false));
  const wrong = await run(true);
  assert.throws(() => checkAnswer(wrong), /exact citation path and row/, 'transport success cannot excuse a wrong citation');
  console.log('agent-tool-grounding OK (correct evidence and rejected citation twin; wire intact in both)');
  const exact = await runBudget('12');
  const clipped = await runBudget('1200');
  assert.deepEqual(exact, { answer: { celkemKc: 360, radek: 2 }, count: 2, followup: [] });
  assert.deepEqual(clipped.answer, { celkemKc: 36000, radek: 2 }, 'a clipped prefix must not become the wrong budget');
  assert.equal(clipped.count, 3);
  assert.deepEqual(clipped.followup, [['read-price', 'read_file', { path: 'plán/rozpočet.txt', offset: 2, limit: 1 }]]);
  console.log('agent-grep-grounding OK (exact 360 Kč; clipped and recovered 36 000 Kč)');
})().catch(error => { console.error(error.message); process.exitCode = 1; });
