// Předchozí úvahy modelu dojdou k poskytovateli (src/reasoning.js) – pravidla podle poskytovatele a průchod celou proxy
// závodu proti falešnému OmniRoute.   node test/reasoning-back.js   (naživo: test/omni-reasoning-live.js)
'use strict';
const assert = require('assert'), http = require('http');
const { carryReasoning, wayFor, noteRefusal, _reset } = require('../src/reasoning');
const { createRaceProxy } = require('../src/race');
const T = 'Hodnota je v b.js, proto ho čtu.', call = [{ id: 'c1', type: 'function', function: { name: 'read', arguments: '{}' } }];
const hist = (content = '') => [{ role: 'system', content: 's' }, { role: 'user', content: 'úkol' }, { role: 'assistant', content, reasoning_content: T, tool_calls: call }, { role: 'tool', tool_call_id: 'c1', content: 'x' }];

// kdo co čte
for (const m of ['openrouter/nvidia/nemotron-3-ultra-550b-a55b:free', 'kilo-gateway/nvidia/nemotron-3.5-super-vl:free', 'openrouter/openai/gpt-oss-120b', 'openrouter/z-ai/glm-5.3-flash']) assert.equal(wayFor(m), 'details', m);
for (const m of ['openrouter/anthropic/claude-sonnet-5.5', 'openrouter/openai/gpt-5.5', 'openrouter/google/gemini-3-flash', 'openrouter/deepseek/deepseek-v4.1-flash', 'openrouter/moonshotai/kimi-k3', 'mistral/mistral-medium-latest', 'groq/openai/gpt-oss-120b', 'nvidia/z-ai/glm-5.3-flash', 'gemini/gemini-3.1-flash-lite', 'zdarma-max', '', undefined]) assert.equal(wayFor(m), null, String(m));
let h = hist(), o = carryReasoning(h, 'openrouter/x/y:free');
assert.deepEqual(o[2], { role: 'assistant', content: '', tool_calls: call, reasoning_details: [{ type: 'reasoning.text', text: T, index: 0 }] });
assert.ok(h[2].reasoning_content && o[0] === h[0] && o[3] === h[3], 'původní zprávy beze změny');
assert.equal(carryReasoning(hist('Čtu b.js.'), 'nvidia/nvidia/nemotron-3.5-lightning-30b-a3b')[2].content, `<think>\n${T}\n</think>\nČtu b.js.`);
o = carryReasoning(hist('Čtu b.js.'), 'zai/glm-4.7-flash')[2]; assert.deepEqual(o.content.map((x) => x.type), ['thinking', 'text']); assert.ok(o.content[0].signature && !o.reasoning_content);
h = hist(); assert.equal(carryReasoning(h, 'mistral/m'), h); h[2].reasoning_content = ' '; assert.equal(carryReasoning(h, 'openrouter/x/y'), h, 'prázdná úvaha se neposílá');
process.env.CZEK_REASONING_BACK = '0'; h = hist(); assert.equal(carryReasoning(h, 'openrouter/x/y'), h); delete process.env.CZEK_REASONING_BACK;
// stejný začátek dotazu v každém dalším kroku (mezipaměť poskytovatele)
const a = carryReasoning(hist(), 'openrouter/x/y'), b = carryReasoning([...hist(), { role: 'assistant', content: 'ok' }], 'openrouter/x/y'); assert.equal(JSON.stringify(a), JSON.stringify(b.slice(0, a.length)));
// odmítnutí
assert.equal(noteRefusal('openrouter/x/y', 429, 'reasoning'), false); assert.equal(noteRefusal('openrouter/x/y', 400, 'context too long'), false); assert.equal(noteRefusal('openrouter/x/y', 400, "property 'reasoning_details' is unsupported"), true); assert.equal(wayFor('openrouter/x/y'), null); _reset();

(async () => {
  const seen = [], sse = (r, m) => { r.writeHead(200, { 'content-type': 'text/event-stream' }); r.end(`data: ${JSON.stringify({ model: m, choices: [{ index: 0, delta: { role: 'assistant', content: 'hotovo' } }] })}\n\ndata: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`); };
  const omni = http.createServer((q, r) => { let s = ''; q.on('data', (c) => { s += c; }); q.on('end', () => { const j = JSON.parse(s), as = j.messages.find((m) => m.role === 'assistant'); seen.push({ model: j.model, as });
    if (j.model.includes('odmita') && as.reasoning_details) { r.writeHead(400, { 'content-type': 'application/json' }); return r.end('{"error":{"message":"property \'reasoning_details\' is unsupported"}}'); }
    sse(r, j.model); }); });
  await new Promise((r) => omni.listen(0, '127.0.0.1', r));
  const pool = ['openrouter/nvidia/nemotron-3-ultra-550b-a55b:free', 'zai/glm-4.7-flash', 'mistral/mistral-medium-latest'], logs = [];
  const race = createRaceProxy({ target: () => `http://127.0.0.1:${omni.address().port}`, candidates: (c) => (c === 'zdarma-max' ? pool : []), n: () => 3, log: (m) => logs.push(m) });
  const url = await race.listen(0), send = async (model) => { seen.length = 0; const r = await fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, stream: true, messages: hist(), tools: [{ type: 'function', function: { name: 'read', parameters: { type: 'object' } } }] }) }); return { status: r.status, text: await r.text() }; };
  let r = await send('zdarma-max'); assert.equal(r.status, 200); assert.match(r.text, /hotovo/); await new Promise((x) => setTimeout(x, 150));
  const by = (p) => seen.find((x) => x.model.startsWith(p))?.as; assert.ok(seen.length, 'závod dotazy poslal');
  if (by('openrouter')) assert.equal(by('openrouter').reasoning_details[0].text, T); if (by('zai')) assert.equal(by('zai').content[0].thinking, T); if (by('mistral')) assert.ok(!by('mistral').reasoning_details);
  assert.ok(by('openrouter') || by('zai'), 'aspoň jeden závodník s úvahou');
  // jmenovitě zvolený model (bez závodu)
  r = await send('openrouter/particle-ai/particle-1:free'); assert.match(r.text, /hotovo/); assert.equal(seen.length, 1); assert.equal(seen[0].as.reasoning_details[0].text, T);
  // model pole odmítne → hned znovu bez něj, příště už ho nedostane
  r = await send('openrouter/x/odmita'); assert.equal(r.status, 200, r.text); assert.match(r.text, /hotovo/); assert.deepEqual(seen.map((x) => !!x.as.reasoning_details), [true, false]);
  r = await send('openrouter/x/odmita'); assert.equal(seen.length, 1); assert.ok(!seen[0].as.reasoning_details);
  await race.close(); omni.closeAllConnections(); omni.close(); console.log('reasoning-back OK (závod, jmenovitě zvolený model, odmítnutí → znovu bez pole)');
})().catch((e) => { console.error(e); process.exitCode = 1; setTimeout(() => process.exit(1), 300); });
