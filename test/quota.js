// Kniha limitů (src/quota.js) a jak ji používá závod: kdo má po limitu, místo nedostane; komu dochází, nezačíná novou práci;
// na vedoucího s plnou minutou se počká; zálohy ověřeného vedoucího přicházejí po jedné.
//   node test/quota.js
'use strict';
const assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createQuota } = require('../src/quota'), { createRaceProxy } = require('../src/race'), { usageView } = require('../src/usageView');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let now = Date.UTC(2026, 11, 26, 10, 0, 0); const clock = () => now;
const GLM = 'z-aihubmix/coding-glm-5.4-free', M3 = 'z-aihubmix/coding-minimax-m3-free';
{
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'quota-')), 'q.json'), q = createQuota({ file, clock });
  assert.equal(q.left('z-kilo/neco:free'), null, 'neznámý limit = nic se netvrdí');
  assert.deepEqual([q.left(GLM).req, q.left(GLM).tok, q.left(M3).req], [100, 1e6, 500], 'každá trasa má vlastní limit');
  for (let i = 0; i < 5; i++) { q.done(q.sent(GLM, 40000), 50000); now += 1000; }
  let l = q.left(GLM, 50000);
  assert.deepEqual([l.req, l.tok, l.out, l.low, l.tight], [95, 750000, false, false, true], 'skutečné tokeny nahradí odhad');
  assert.equal(l.wait, 55000, 'plná minuta: první dotaz z ní vypadne za 55 s'); assert.equal(q.left(M3).wait, 0);
  now += 60000; assert.equal(q.left(GLM).wait, 0);
  for (let i = 0; i < 12; i++) { q.sent(GLM, 50000); now += 13000; }
  l = q.left(GLM, 50000); assert.ok(l.low && !l.out && l.tok === 150000, 'zbývají tři kroky → nezačínat novou práci');
  assert.ok(q.left(GLM, 200000).out, 'dotaz, který se do zbytku nevejde');
  q.write(); assert.equal(createQuota({ file, clock }).left(GLM).tok, 150000, 'přežije restart');
  now = Date.UTC(2026, 11, 27, 0, 0, 1); assert.equal(q.left(GLM).req, 100, 'nový den, nový příděl');
  // odmítnutý dotaz se nepočítá; neznámý denní limit se naučí
  const G = 'gemini/gemini-3-flash-preview'; now = Date.UTC(2026, 11, 27, 9, 0, 0);
  for (let i = 0; i < 20; i++) q.sent(G, 1000);
  q.refused(q.sent(G, 1000), 'HTTP 429 You exceeded your current quota');
  l = q.left(G); assert.deepEqual([l.reqOf, l.req, l.learned, l.out], [20, 0, true, false], 'naučený limit jen varuje, nezakazuje'); assert.ok(l.low);
  // účet má víc, než služba uvádí → limit pro něj neplatí
  const O = 'openrouter/x:free'; for (let i = 0; i < 60; i++) q.done(q.sent(O, 10), 10); assert.equal(q.left(O).req, null); assert.equal(q.left('openrouter/y:free').req, null, 'limit OpenRouteru je na celý účet');
  assert.ok(q.left('groq/openai/gpt-oss-120b', 47000).out, 'krok delší než minutový příděl Groqu');
  q.step({ kind: 'agent', response: { usage: { prompt_tokens: 1000, prompt_tokens_details: { cached_tokens: 800 } } }, runners: [{ won: true }, { won: false }, { won: false, status: 429 }] });
  const v = q.view([GLM, M3, 'nvidia/a', 'nvidia/b']);
  assert.deepEqual([v.left.aihubmix.reqOf, v.left.aihubmix.models, v.left.nvidia.reqOf], [600, 2, 10000], 'modely se sčítají, limit účtu jen jednou');
  assert.deepEqual([v.today.steps, v.today.tok, v.today.cached, v.today.extra], [1, 1000, 800, 1]);
  // služba chce dobít účet → vynechává se celá, přežije to restart a první odpověď to zruší
  q.block(M3, 24 * 3600000); let p = q.left(GLM, 10); assert.deepEqual([p.out, p.pay, p.req], [true, true, 0], 'platí pro všechny její modely'); assert.equal(q.left('nvidia/a').pay, undefined);
  assert.equal(q.view([GLM, 'nvidia/a']).left.aihubmix.pay, true); q.write(); assert.ok(createQuota({ file, clock }).left(M3).pay); now += 25 * 3600000; assert.ok(!q.left(GLM).pay, 'za den se zkusí znovu');
  q.block(GLM, 3600000); q.done(q.sent(M3, 10), 10); assert.ok(!q.left(GLM).pay, 'odpověděla → účet je dobitý');
  q.block(GLM, 3600000); q.done(q.sent(M3, 10), undefined); assert.ok(!q.left(GLM).pay, 'odpověď bez usage tokenů taky zruší blok účtu');
  process.env.CZEK_QUOTA = '0'; assert.equal(q.left(GLM), null); delete process.env.CZEK_QUOTA;
  assert.ok(Array.isArray(usageView({ models: [] }, null).rows));
}
async function world(delays, quota, extra = {}) {
  const hits = []; let t0 = Date.now();
  const up = http.createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    const { model } = JSON.parse(b), d = delays[model]; hits.push([model, Date.now() - t0]);
    if (d === 'hang') return;
    if (d === 'fail') { res.writeHead(500, { 'content-type': 'application/json' }); return res.end('{"error":{"message":"x"}}'); }
    await wait(d); if (res.destroyed) return;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end('data: ' + JSON.stringify({ model, choices: [{ delta: { content: model }, finish_reason: 'stop' }], usage: { prompt_tokens: 900, completion_tokens: 100, total_tokens: 1000 } }) + '\n\ndata: [DONE]\n\n');
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const list = Object.keys(delays);
  const px = createRaceProxy({ target: () => 'http://127.0.0.1:' + up.address().port, candidates: () => Object.assign([...list], { racers: list.length }), n: () => 3, quota,
    qualityFirst: () => true, resolveTier: (m) => m, hasCombo: () => true, qualityHeadStartMs: 60, hedgeMs: 300, staggerMs: 200, escalateMs: 250, graceMs: 20, graceSkillMs: 20, graceSmallMs: 20, firstOutputMs: 4000, paceMs: 900, ...extra });
  const url = await px.listen(0); let turn = 0; const messages = [{ role: 'user', content: 'Oprav chybu v src/a.js' }];
  return { hits, async ask(fresh) {
    if (fresh) { messages.length = 0; messages.push({ role: 'user', content: 'Jiný úkol ' + ++turn }); }
    hits.length = 0; t0 = Date.now();
    const r = await fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' }, body: JSON.stringify({ model: extra.model || 'zdarma-max', stream: true, tools: [{ type: 'function', function: { name: 'read', parameters: {} } }], messages }) });
    const text = await r.text(), ms = Date.now() - t0; await wait(30);
    messages.push({ role: 'assistant', content: '', tool_calls: [{ id: 'c' + ++turn, type: 'function', function: { name: 'read', arguments: '{"n":' + turn + '}' } }] }, { role: 'tool', tool_call_id: 'c' + turn, content: 'ok ' + turn });
    return { who: /"content":"([^"]+)"/.exec(text)?.[1], ms, hits: hits.map((h) => h[0]), at: Object.fromEntries(hits) };
  }, async close() { up.closeAllConnections(); up.close(); await px.close(); } };
}
(async () => {
  const q = (o) => ({ sent: (m, t) => { (o.sent ||= []).push(m); return { m, t }; }, done: (e, t) => { (o.done ||= []).push([e.m, t]); }, refused: () => {}, left: (m) => o.left?.[m] || null });
  // po limitu → vůbec nestartuje; dochází → nezačíná
  let o = { left: { 'nvidia/a': { out: true, wait: 0 }, 'nvidia/b': { low: true, wait: 0 } } }, w = await world({ 'nvidia/a': 10, 'nvidia/b': 10, 'z-kilo/c': 10 }, q(o)), x = await w.ask();
  assert.deepEqual([x.who, x.hits], ['z-kilo/c', ['z-kilo/c']]); assert.deepEqual(o.done, [['z-kilo/c', 1000]], 'zapíší se skutečné tokeny');
  // vedoucí rozdělané konverzace na uvolnění minuty počká, nová práce ne
  o.left = { 'z-kilo/c': { wait: 500 } }; x = await w.ask(); assert.equal(x.who, 'z-kilo/c'); assert.ok(x.ms >= 480 && x.hits.length === 1, 'počká a nikoho dalšího nevolá: ' + JSON.stringify(x));
  x = await w.ask(true); assert.notEqual(x.who, 'z-kilo/c'); assert.ok(x.ms < 400, 'nová práce nečeká: ' + x.ms);
  o.left = {}; x = await w.ask(true); const lead = x.who; o.left = { [lead]: { wait: 5000 } }; x = await w.ask(); assert.notEqual(x.who, lead, 'na dlouhé čekání se konverzace předá'); await w.close();
  // auto/coding řadí OmniRoute bez závodu a knihy limitů → pracuje jako tier Max
  { const asked = [], w2 = await world({ 'nvidia/a': 10 , 'z-kilo/b': 10 }, q({}), { resolveTier: (m) => (m === 'auto/coding' ? 'zdarma-max' : m), candidates: (m) => { asked.push(m); return m === 'zdarma-max' ? Object.assign(['nvidia/a', 'z-kilo/b'], { racers: 2 }) : []; }, model: 'auto/coding' }); const y = await w2.ask(); assert.equal(y.who, 'nvidia/a'); assert.ok(asked.every((m) => m === 'zdarma-max')); await w2.close(); }
  // zálohy ověřeného vedoucího po jedné, náhrada za pád hned a jen jedna
  const d = { 'nvidia/a': 10, 'z-kilo/b': 'hang', 'z-ovh/c': 'hang' }; w = await world(d, q({})); await w.ask(); await w.ask(); await w.ask();
  d['nvidia/a'] = 430; x = await w.ask(); assert.deepEqual(x.hits, ['nvidia/a', 'z-kilo/b'], 'po odstupu jen jedna záloha: ' + JSON.stringify(x.at));
  d['nvidia/a'] = 'fail'; d['z-kilo/b'] = 40; x = await w.ask(); assert.deepEqual([x.who, x.hits], ['z-kilo/b', ['nvidia/a', 'z-kilo/b']]); assert.ok(x.ms < 250);
  await w.close();
  process.env.ZDARMA_RACE_ONEBYONE = '0'; d['nvidia/a'] = 10; d['z-kilo/b'] = 'hang'; w = await world(d, q({})); await w.ask(); await w.ask(); await w.ask(); d['nvidia/a'] = 430; x = await w.ask(); delete process.env.ZDARMA_RACE_ONEBYONE;
  assert.equal(x.hits.length, 3, 'vypínač = všichni najednou'); await w.close();
  console.log('quota OK'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
