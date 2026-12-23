// Závod šetří poskytovatele s denním limitem (OpenRouter, OrcaRouter, Gemini) a do kroků s nástroji nepouští web AI.
// Log 20.–23. 12.: 149 zrušených dotazů na OpenRouter proti 62 výhrám, webai 76 startů a 0 výher za 65 minut čekání.
//   node test/race-scarce.js
'use strict';
const assert = require('node:assert/strict');
const http = require('node:http');
const { createRaceProxy } = require('../src/race');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function run(list, delays, { n = 3, webai } = {}) {
  const hits = [], t0 = Date.now();
  const up = http.createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    const { model } = JSON.parse(b), d = delays[model]; hits.push([model, Date.now() - t0]);
    if (d === 'fail') { res.writeHead(500, { 'content-type': 'application/json' }); return res.end('{"error":{"message":"x"}}'); }
    if (d === 'hang') return;
    await wait(d); if (res.destroyed) return;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end('data: ' + JSON.stringify({ model, choices: [{ delta: { content: model }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n');
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const px = createRaceProxy({ target: () => 'http://127.0.0.1:' + up.address().port, candidates: () => Object.assign([...list], { racers: list.length }), n: () => n,
    qualityFirst: () => true, resolveTier: (m) => m, hasCombo: () => true, qualityHeadStartMs: 60, hedgeMs: 300, escalateMs: 200, graceMs: 20, graceSkillMs: 20, graceSmallMs: 20, firstOutputMs: 3000, ...(webai ? { webai: () => webai } : {}) });
  const url = await px.listen(0), t = Date.now();
  const r = await fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' }, body: JSON.stringify({ model: 'zdarma-max', stream: true, messages: [{ role: 'user', content: 'x' }], tools: [{ type: 'function', function: { name: 'read', parameters: {} } }] }) });
  const text = await r.text(), ms = Date.now() - t; await wait(60); up.closeAllConnections(); up.close(); await px.close?.();
  return { hits: hits.map((h) => h[0]), at: Object.fromEntries(hits), text, ms };
}
(async () => {
  const K = 'z-kilo/a', O = 'openrouter/b:free', G = 'gemini/c', N = 'nvidia/d';
  let x = await run([K, O, G], { [K]: 180, [O]: 10, [G]: 10 });
  assert.deepEqual(x.hits, [K], 'vedoucí odpoví v typickém čase → vzácné limity se nedotknou');
  x = await run([K, O, N], { [K]: 'hang', [O]: 10, [N]: 'hang' });
  assert.ok(x.at[N] >= 50 && x.at[N] < 250 && x.at[O] >= 280, 'běžný poskytovatel hned po náskoku, vzácný až po typickém čase vedoucího: ' + JSON.stringify(x.at)); assert.match(x.text, /openrouter/);
  x = await run([K, O, G], { [K]: 'fail', [O]: 120, [G]: 10 });
  assert.deepEqual(x.hits, [K, O], 'po pádu vedoucího nastupuje hned jeden náhradník, ne všichni'); assert.ok(x.ms < 300);
  x = await run([K, O, G], { [K]: 'hang', [O]: 'hang', [G]: 10 });
  assert.deepEqual(x.hits, [K, O, G], 'když mlčí i druhý, přijde třetí'); assert.match(x.text, /gemini/);
  process.env.ZDARMA_RACE_SCARCE = '0'; x = await run([K, O, G], { [K]: 180, [O]: 'hang', [G]: 'hang' }); delete process.env.ZDARMA_RACE_SCARCE;
  assert.equal(x.hits.length, 3, 'vypínač = všichni po náskoku');
  let asked = 0; const webai = { raceServices: () => ['chatgpt'], call: async () => { asked++; await wait(5000); return { ok: false, status: 'timeout' }; } };
  x = await run([K, N], { [K]: 'fail', [N]: 'fail' }, { webai }); assert.equal(asked, 0, 'web AI v kroku s nástroji nezdržuje'); assert.ok(x.ms < 1500, 'hned poslední záchrana: ' + x.ms);
  console.log('race-scarce OK'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
