// Co vidí model ve své historii: rozepsané úpravy zase jako jedno edit_many (src/editMany.js foldCalls) a u Gemini přes
// OmniRoute i volání, která by z historie zmizela, protože nemají podpis (src/geminiHistory.js).
//   node test/gemini-history.js
'use strict';
const assert = require('assert'); const http = require('http');
const { foldCalls, withEditMany } = require('../src/editMany'), { withCallNotes, describe } = require('../src/geminiHistory'), { createRaceProxy } = require('../src/race');
const call = (id, name, args) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }), res = (id, content) => ({ role: 'tool', tool_call_id: id, content });
const G = 'call_3203701613495957431', edit = (f, n) => ({ filePath: f, oldString: 'a' + n, newString: 'b' + n });

{ // tři úpravy z jednoho volání → jedno volání a jeden výsledek; ostatní zprávy i původní pole beze změny
  const msgs = [{ role: 'user', content: 'oprav' }, { role: 'assistant', content: '', tool_calls: [call(G, 'edit', edit('a.js', 1)), call(G + '_1', 'edit', { ...edit('b.js', 2), replaceAll: true }), call(G + '_2', 'write', { filePath: 'c.js', content: 'nový' })] },
    res(G, 'ok a'), res(G + '_1', 'Could not find oldString'), res(G + '_2', 'Wrote file'), { role: 'assistant', content: 'hotovo' }], before = JSON.stringify(msgs), f = foldCalls(msgs);
  assert.strictEqual(JSON.stringify(msgs), before); assert.strictEqual(f.length, 4); assert.strictEqual(f[1].tool_calls.length, 1); assert.strictEqual(f[1].tool_calls[0].id, G, 'id zůstane kvůli podpisu'); assert.strictEqual(f[1].tool_calls[0].function.name, 'edit_many');
  assert.deepStrictEqual(JSON.parse(f[1].tool_calls[0].function.arguments), { edits: [edit('a.js', 1), { ...edit('b.js', 2), replaceAll: true }, { filePath: 'c.js', content: 'nový' }] });
  assert.deepStrictEqual(f[2], res(G, '1. ok a\n2. Could not find oldString\n3. Wrote file'));
}
{ // vedle nich jiné volání, dlouhé id, chybějící výsledek; obyčejná souběžná volání se neskládají
  const long = 'x'.repeat(70), f = foldCalls([{ role: 'assistant', tool_calls: [call('r1', 'read', { filePath: 'a.js' }), call(long, 'edit', edit('a.js', 1)), call(long.slice(0, 56) + '_1', 'edit', edit('a.js', 2)), call('b1', 'bash', { command: 'npm test' })] }, res('r1', 'obsah'), res(long, 'ok'), res('b1', 'pass')]);
  assert.deepStrictEqual(f[0].tool_calls.map((c) => c.function.name), ['read', 'edit_many', 'bash']); assert.deepStrictEqual(f.slice(1).map((m) => [m.tool_call_id, m.content]), [['r1', 'obsah'], [long, '1. ok\n2. no result'], ['b1', 'pass']]);
  const own = [{ role: 'assistant', tool_calls: [call('e1', 'edit', edit('a.js', 1)), call('e2', 'edit', edit('b.js', 2))] }, res('e1', 'ok'), res('e2', 'ok')]; assert.strictEqual(foldCalls(own), own); assert.strictEqual(foldCalls(null), null);
  process.env.CZEK_EDIT_MANY = '0'; const m = [{ role: 'assistant', tool_calls: [call('e', 'edit', edit('a', 1)), call('e_1', 'edit', edit('b', 2))] }]; assert.strictEqual(foldCalls(m), m); delete process.env.CZEK_EDIT_MANY;
}
{ // Gemini: první vlastní volání podpis má, u dalších a u cizích se k výsledku připíše, co ho způsobilo
  const msgs = [{ role: 'assistant', tool_calls: [call(G, 'read', { filePath: 'a.js' }), call('call_991', 'read', { filePath: 'b.js', offset: 20, limit: 5 })] }, res(G, 'A'), res('call_991', 'B'), { role: 'assistant', tool_calls: [call('chatcmpl-tool-1', 'bash', { command: 'npm test' })] }, res('chatcmpl-tool-1', [{ type: 'text', text: 'pass 5' }])];
  const g = withCallNotes(msgs, 'gemini/gemini-3.5-flash-lite'); assert.strictEqual(g[1].content, 'A'); assert.match(g[2].content, /^\(Earlier step: read b\.js from line 20, 5 lines\. Result:\)\nB$/); assert.match(g[4].content[0].text, /bash: npm test/); assert.strictEqual(g[4].content[1].text, 'pass 5'); assert.strictEqual(msgs[2].content, 'B');
  assert.strictEqual(withCallNotes(msgs, 'nvidia/qwen/qwen4-35b-a3b'), msgs); process.env.CZEK_GEMINI_HISTORY = '0'; assert.strictEqual(withCallNotes(msgs, 'gemini/x'), msgs); delete process.env.CZEK_GEMINI_HISTORY;
  assert.strictEqual(describe('edit', edit('a.js', 1)), 'edit a.js: replaced "a1" with "b1"'); assert.strictEqual(describe('write', { filePath: 'a', content: 'x'.repeat(5000) }), 'write a (5000 characters)'); assert.ok(describe('bash', { command: 'x'.repeat(5000) }).length < 420); assert.match(describe('edit_many', { edits: [edit('a', 1), { filePath: 'b', content: '' }] }), /2 changes in one call: edit a, write b/); assert.strictEqual(describe('x', '{'), 'x {');
}
(async () => { // celá cesta: co opravdu dojde modelům v jednom závodě
  const seen = {}; const up = http.createServer(async (req, rs) => { let raw = ''; for await (const c of req) raw += c; const b = JSON.parse(raw); seen[b.model] = b; rs.writeHead(200, { 'content-type': 'text/event-stream' }); setTimeout(() => rs.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`), 300); });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const fn = (name, ...p) => ({ type: 'function', function: { name, parameters: { type: 'object', properties: Object.fromEntries(p.map((k) => [k, { type: 'string' }])) } } }), tools = [fn('edit', 'filePath', 'oldString', 'newString'), fn('write', 'filePath', 'content')]; assert.ok(withEditMany(tools, 'zdarma-max').length === 3);
  const px = createRaceProxy({ target: () => 'http://127.0.0.1:' + up.address().port, candidates: () => Object.assign(['gemini/gemini-3.1-flash-lite', 'nvidia/qwen/qwen4-35b-a3b'], { racers: 2 }), n: () => 2, hedgeMs: 0, graceMs: 20 }), url = await px.listen(0);
  await (await fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'zdarma-mid', stream: true, tools, messages: [{ role: 'user', content: 'oprav' }, { role: 'assistant', content: '', tool_calls: [call('abc', 'edit', edit('a.js', 1)), call('abc_1', 'edit', edit('b.js', 2))] }, res('abc', 'ok'), res('abc_1', 'ok')] }) })).text();
  const g = seen['gemini/gemini-3.1-flash-lite'], q = seen['nvidia/qwen/qwen4-35b-a3b']; for (const b of [g, q]) assert.deepStrictEqual(b.messages.filter((m) => m.tool_calls).map((m) => m.tool_calls.map((c) => c.function.name)), [['edit_many']]);
  assert.strictEqual(q.messages.at(-1).content, '1. ok\n2. ok'); assert.match(g.messages.at(-1).content, /^\(Earlier step: 2 changes in one call: edit a\.js, edit b\.js\. Result:\)\n1\. ok/);
  await px.close(); up.closeAllConnections(); up.close(); console.log('gemini-history OK');
})().catch((e) => { console.error(e); process.exit(1); });
