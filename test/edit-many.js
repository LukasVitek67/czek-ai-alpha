// edit_many (src/editMany.js): proxy nabídne modelu nástroj na víc úprav najednou a jeho volání rozepíše na edit/write.
//   node test/edit-many.js
'use strict';
const assert = require('assert'); const http = require('http'); const { NAME, withEditMany, toCalls, Expander, expandResponse } = require('../src/editMany');
const edit = { type: 'function', function: { name: 'edit', parameters: { type: 'object', properties: { filePath: {}, oldString: {}, newString: {} } } } }, write = { type: 'function', function: { name: 'write', parameters: { type: 'object', properties: { filePath: {}, content: {} } } } }, bash = { type: 'function', function: { name: 'bash', parameters: {} } };
const names = (t) => t.map((x) => x.function.name).join();

// nabídka: hned za edit, jednou, ne modelům, které to umí samy, ne bez edit, vypínač
assert.strictEqual(names(withEditMany([bash, edit, write], 'gemini/x')), 'bash,edit,edit_many,write'); const once = withEditMany([edit, write], 'x'); assert.strictEqual(withEditMany(once, 'x'), once);
for (const m of ['anthropic/claude-opus-5-6', 'openai/gpt-5.1', 'cx/codex-mini']) { const t = [edit, write]; assert.strictEqual(withEditMany(t, m), t, m); } assert.strictEqual(names(withEditMany([edit, write], 'groq/openai/gpt-oss-120b')), 'edit,edit_many,write');
for (const nic of [[bash], [edit, bash]]) assert.strictEqual(withEditMany(nic, 'x'), nic); process.env.CZEK_EDIT_MANY = '0'; assert.strictEqual(names(withEditMany([edit, write], 'x')), 'edit,write'); delete process.env.CZEK_EDIT_MANY;

// argumenty tak, jak je modely posílají
const E = (n, o = {}) => ({ filePath: `f${n}.js`, oldString: `a${n}`, newString: `b${n}`, ...o }), J = JSON.stringify;
assert.deepStrictEqual(toCalls(J({ edits: [E(1), E(2, { replaceAll: true }), { filePath: 'n.js', content: 'x' }] })).map((c) => [c.name, c.args.filePath, !!c.args.replaceAll]), [['edit', 'f1.js', false], ['edit', 'f2.js', true], ['write', 'n.js', false]]);
assert.strictEqual(toCalls(J({ edits: [{ file_path: 'a', old_string: 'x', new_string: '' }] }))[0].args.newString, ''); assert.strictEqual(toCalls(J({ edits: J([E(1), E(2)]) })).length, 2, 'pole jako text'); assert.strictEqual(toCalls(J(E(1))).length, 1, 'jedna úprava bez pole'); assert.strictEqual(toCalls(J([E(1)])).length, 1);
assert.strictEqual(toCalls(J({ edits: [E(1, { newString: '} "]{' }), E(2), E(3)] }).slice(0, -30)).length, 2, 'useknuté volání → celé úpravy'); assert.deepStrictEqual(toCalls('nesmysl'), []); assert.deepStrictEqual(toCalls(J({ edits: [{ filePath: 'x' }, { oldString: 'a' }, null] })), []);

// proud po kouscích
const ev = (delta, finish = null, o = {}) => `data: ${J({ id: 'c', model: 'm', ...o, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`, tc = (index, id, name, args, extra = {}) => ({ tool_calls: [{ index, ...(id ? { id, type: 'function' } : {}), function: { ...(name ? { name } : {}), arguments: args }, ...extra }] });
/** Složí odpověď jako klient: [[jméno, argumenty, id, další pole], …] + text + konec */
const read = (text) => { const calls = []; let said = '', finish = null; for (const l of text.split('\n')) { if (!l.startsWith('data: {')) continue; const c = JSON.parse(l.slice(6)).choices[0]; if (c.delta.content) said += c.delta.content; if (c.finish_reason) finish = c.finish_reason; for (const t of c.delta.tool_calls || []) { const k = calls[t.index] ||= { args: '' }; if (t.id) k.id = t.id; if (t.function?.name) k.name = t.function.name; k.args += t.function?.arguments || ''; if (t.extra_content) k.extra = t.extra_content; } } return { calls: calls.map((k) => [k.name, JSON.parse(k.args), k.id, k.extra]), said, finish }; };
const run = (events) => { const x = new Expander(); return read(events.map((e) => x.feed(e)).join('')); };
const body = J({ edits: [E(1), E(2), { filePath: 'novy.js', content: 'ř' }] }), cut = [body.slice(0, 17), body.slice(17, 60), body.slice(60)];
{
  const r = run([ev({ role: 'assistant', content: 'Upravím to.' }), ev(tc(0, 'call_1', NAME, '', { extra_content: { google: { thought_signature: 'S' } } })), ...cut.map((c) => ev(tc(0, null, null, c))), ev({}, 'tool_calls'), 'data: [DONE]\n\n']);
  assert.deepStrictEqual(r.calls.map((c) => [c[0], c[1].filePath, c[2]]), [['edit', 'f1.js', 'call_1'], ['edit', 'f2.js', 'call_1_1'], ['write', 'novy.js', 'call_1_2']]); assert.strictEqual(r.said, 'Upravím to.'); assert.strictEqual(r.finish, 'tool_calls');
  assert.strictEqual(r.calls[0][3].google.thought_signature, 'S', 'podpis Gemini zůstal u prvního volání'); assert.strictEqual(r.calls[1][3], undefined);
}
{ // jiné volání před i po, dvě edit_many v jedné zprávě, čísla volání na sebe navazují
  const r = run([ev(tc(0, 'a', 'read', '{"filePath":"x"}')), ev(tc(1, 'b', NAME, body)), ev(tc(2, 'c', 'bash', '{"command":')), ev(tc(2, null, null, '"npm test"}')), ev(tc(3, 'd', NAME, J({ edits: [E(9)] })), 'tool_calls')]);
  assert.deepStrictEqual(r.calls.map((c) => c[0]), ['read', 'edit', 'edit', 'write', 'bash', 'edit']); assert.strictEqual(r.calls[4][1].command, 'npm test'); assert.strictEqual(new Set(r.calls.map((c) => c[2])).size, 6, 'každé volání má vlastní id');
}
{ // edit s polem úprav (popletený nástroj) se rozepíše, obyčejný edit po kouscích zůstane jedním voláním se stejnými argumenty
  const r = run([ev(tc(0, 'a', 'edit', body)), ev({}, 'tool_calls')]); assert.deepStrictEqual(r.calls.map((c) => c[0]), ['edit', 'edit', 'write']);
  const one = J(E(5)), p = run([ev(tc(0, 'z', 'edit', '')), ev(tc(0, null, null, one.slice(0, 9))), ev(tc(0, null, null, one.slice(9))), ev(tc(1, 'y', 'bash', '{"command":"ls"}')), ev({}, 'tool_calls')]); assert.deepStrictEqual(p.calls.map((c) => [c[0], c[2]]), [['edit', 'z'], ['bash', 'y']]); assert.deepStrictEqual(p.calls[0][1], E(5));
  assert.deepStrictEqual(toCalls(J({ file_path: 'x.js', edits: [{ old_string: 'a', new_string: 'b' }, { old_string: 'c', new_string: 'd' }] })).map((c) => c.args.filePath), ['x.js', 'x.js'], 'tvar MultiEdit');
}
assert.deepStrictEqual(run([ev(tc(0, 'a', NAME, body)), 'data: [DONE]\n\n']).calls.length, 3, 'proud bez finish_reason'); assert.strictEqual(run([ev(tc(0, 'a', NAME, '{"edits":[]}')), ev({}, 'tool_calls')]).calls[0][0], 'edit', 'nic použitelného → OpenCode ohlásí chybu');
{ const x = new Expander(), keep = [ev({ content: 'ahoj' }), ev(tc(0, 'a', 'bash', '{}')), ': ping\n\n', ev({}, 'stop'), 'data: [DONE]\n\n']; for (const e of keep) assert.strictEqual(x.feed(e), e, 'co se netýká edit_many, projde beze změny'); }

(async () => { // skutečné spojení: kousky dat rozseknou znak i událost; chyba (JSON) projde
  const all = Buffer.from(ev({ content: 'žluťoučký' }) + ev(tc(0, 'q', NAME, body)) + ev({}, 'tool_calls') + 'data: [DONE]\n\n'); let n = 0;
  const srv = http.createServer((req, res) => { expandResponse(res, (k) => { n = k; }); if (req.url === '/chyba') { res.writeHead(429, { 'content-type': 'application/json' }); res.end('{"error":{"message":"tool_calls"}}'); return; } res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' }); for (let i = 0; i < all.length; i += 7) res.write(all.subarray(i, i + 7)); res.end(); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const u = `http://127.0.0.1:${srv.address().port}`;
  const r = read(await (await fetch(u + '/')).text()); assert.strictEqual(r.said, 'žluťoučký'); assert.deepStrictEqual(r.calls.map((c) => c[0]), ['edit', 'edit', 'write']); assert.strictEqual(r.calls[2][1].content, 'ř'); assert.strictEqual(n, 3);
  assert.strictEqual(await (await fetch(u + '/chyba')).text(), '{"error":{"message":"tool_calls"}}'); srv.close(); console.log('edit-many OK');
})().catch((e) => { console.error(e); process.exit(1); });
