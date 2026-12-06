// IT 44: strop výstupu po přetečení kontextu v agentní smyčce (src/agent.js).
// Dřív: po 400 „context“ useklo VŠECHNY další odpovědi v tahu na max_tokens 4096 (import 0.14.4, bez měření) –
// i u modelu se 128k kontextem, přitom proxy jinde posílá DEFAULT_OUT 16 384 a combo COMBO_OUTPUT 16 000.
// Teď: strop = headroom po kompresi (kontext − rozpočet zpráv) s podlahou 4 096 a stropem 16 384.
// Falešný poskytovatel (žádný klíč, žádná síť ven): 1. dotaz 400 „Prompt is too long“ → ctxLevel 1,
// 2. dotaz 200 SSE. Měří se max_tokens na drátě v druhém dotazu.
'use strict';
const os = require('os'), http = require('http'), assert = require('assert');
const { ModelRegistry, Agent } = require('../src/agent');

(async () => {
  const bodies = [];
  let n = 0;
  const srv = http.createServer((req, res) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      bodies.push(JSON.parse(data || '{}'));
      n++;
      if (n === 1) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Prompt is too long: the input exceeds the context' } }));
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'Hotovo.' }, finish_reason: 'stop' }] }) + '\n\n');
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => srv.listen(0, r));
  const port = srv.address().port;

  const run = async (context) => {
    bodies.length = 0; n = 0;
    const reg = new ModelRegistry(() => ({ fallback: false }));
    reg.list = async () => ({ models: [{ key: 'fake/m1', provider: 'fake', providerName: 'fake', id: 'm1', tools: true, context, usable: true }] });
    reg.provider = () => ({ p: { id: 'fake', kind: 'openai', baseUrl: `http://127.0.0.1:${port}/v1`, headers: () => ({}) }, key: '' });
    const agent = new Agent(reg, () => ({ fallback: false }));
    const session = { id: 's', cwd: os.tmpdir(), messages: [], allowAlways: [] };
    const evs = [];
    await agent.run({ session, text: 'Ahoj', model: 'fake/m1', mode: 'ask', emit: (e) => evs.push(e), askPermission: async () => ({ decision: 'always' }), signal: new AbortController().signal });
    assert.ok(evs.some((e) => e.type === 'done'), 'run must finish');
    assert.ok(evs.some((e) => e.type === 'notice' && /zkrac|kontext/i.test(e.text || '')), 'context notice expected');
    return bodies;
  };

  // 128k kontext: headroom po kompresi ~40 900 → strop 16 384 (před change: 4 096)
  let b = await run(128000);
  assert.equal(b.length, 2, 'two requests: 400 + retry');
  assert.equal(b[0].max_tokens, undefined, 'first request sends no max_tokens');
  assert.equal(b[1].max_tokens, 16384, 'big context: cap 16 384, got ' + b[1].max_tokens);

  // 32k kontext: headroom 12 100 → 11 100 (rezerva 1 000)
  b = await run(32000);
  assert.equal(b[1].max_tokens, 11100, 'mid context: cap 11 100, got ' + b[1].max_tokens);

  // 8k kontext: headroom jen ~4 000 → podlaha 4 096 (zachování původního chování pro malé modely)
  b = await run(8000);
  assert.equal(b[1].max_tokens, 4096, 'small context: floor 4 096, got ' + b[1].max_tokens);

  srv.close();
  console.log('agent-outcap OK (4096 → 16 384 u velkého kontextu, podlaha 4 096 pro malé)');
})().catch((e) => { console.error('agent-outcap FAIL:', e.message); process.exit(1); });