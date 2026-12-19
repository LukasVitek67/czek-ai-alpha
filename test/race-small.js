// Malý model v tieru Max/Code je jen záchrana (src/race.js, SMALL_RE): neusadí se v čele konverzace a silnému dá náskok.
'use strict';
const assert = require('assert'); const http = require('http');
const { createRaceProxy, isSmall } = require('../src/race');
const sse = (o) => `data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`; let delays = {};
const up = http.createServer((req, res) => { let raw = ''; req.on('data', (c) => { raw += c; }); req.on('end', () => {
  const b = JSON.parse(raw || '{}'), d = delays[b.model];
  if (d === 'fail') { res.writeHead(500, { 'content-type': 'application/json' }); res.end('{"error":{"message":"x"}}'); return; }
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const t = setTimeout(() => { res.write(sse({ choices: [{ index: 0, delta: { role: 'assistant', content: 'od ' + b.model } }] })); res.write(sse({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })); res.end(sse('[DONE]')); }, d ?? 30);
  res.on('close', () => clearTimeout(t)); }); });
(async () => {
  for (const m of ['gemini/gemini-3.1-flash-lite', 'z-pollinations/openai-fast', 'openrouter/scaledown/toolcall:free', 'ovh/nemotron3-nano-30b', 'x/qwen3-8b', 'openai/gpt-5-mini']) assert.ok(isSmall(m), m);
  for (const m of ['openrouter/nvidia/nemotron-3-ultra-550b-a55b:free', 'gemini/gemini-3-flash-preview', 'groq/openai/gpt-oss-120b', 'groq/qwen/qwen3.8-27b', 'z-ai/glm-5.3:free', 'minimax/minimax-m3']) assert.ok(!isSmall(m), m);
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const S = 'a/strong-550b', L = 'g/gemini-flash-lite', target = `http://127.0.0.1:${up.address().port}`;
  const make = async () => { const p = createRaceProxy({ target: () => target, candidates: () => [L, S, 'b/strong-120b'], n: () => 2, graceMs: 60, graceSmallMs: 700, firstOutputMs: 3000, hedgeMs: 0 }); return p.listen(0); };
  const ask = async (url, model, first, step) => { const r = await fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, stream: true, tools: [{ type: 'function', function: { name: 'read', parameters: { type: 'object' } } }], messages: [{ role: 'user', content: first }, ...Array.from({ length: step }, (_, i) => ({ role: 'assistant', content: 'k' + i }))] }) }); return (/od ([\w./-]+)/.exec(await r.text()) || [])[1]; };
  delays = { [L]: 20, [S]: 400, 'b/strong-120b': 600 };
  let u = await make(); assert.strictEqual(await ask(u, 'zdarma-max', 'A', 0), S, 'Max: silný vyhraje i když je pomalejší');
  assert.strictEqual(await ask(u, 'zdarma-max', 'A', 1), S);
  delays = { [L]: 20, [S]: 'fail', 'b/strong-120b': 'fail' };
  u = await make(); assert.strictEqual(await ask(u, 'zdarma-max', 'B', 0), L, 'silné vypadly → malý zachrání krok');
  delays = { [L]: 20, [S]: 400 };
  u = await make(); assert.strictEqual(await ask(u, 'zdarma-low', 'C', 0), L, 'Fast: malé modely beze změny');
  process.env.ZDARMA_RACE_SMALL = '0'; u = await make(); assert.strictEqual(await ask(u, 'zdarma-max', 'D', 0), L, 'vypínač = staré chování');
  console.log('race-small OK (Max: silný před malým, malý jen jako záchrana, Fast beze změny, vypínač)'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
