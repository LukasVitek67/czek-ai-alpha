// Benchmark závodu modelů na skutečných časech: z úplného záznamu volání (<userData>/logs/calls/<den>.jsonl) vezme
// pro každý model, co opravdu dělal (za jak dlouho odpověděl / jak a za jak dlouho selhal / mlčel), a přehraje stejné
// kroky starým a novým src/race.js proti falešnému serveru, 20× zrychleně. Obě verze dostanou pro každý krok stejné
// chování modelů (stejný seed). Žádné skutečné dotazy.
//   node test/bench-race.js <steps.json> <starý race.js> [počet kroků]
// steps.json = [{ pool, n, total, fallback, runners:[{ m, start, ttft, end, why }] }] (docs/research/…/ex.mjs)
// BENCH_TTFT_MEMO=1 (A4, IT 4): paměť TTFT přes kroky (o.ttftFile) → řazení čela podle měření se v průběhu běhu
// nakupuje; starý race.js ignoruje → čisté před/po. Paměť selhání zůstává čerstvá na každý krok (bez BENCH_DEADMEM).
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const os = require('os');

const [, , stepsFile, oldRace, countArg] = process.argv;
if (!stepsFile || !oldRace) { console.error('použití: node test/bench-race.js <steps.json> <starý race.js> [počet]'); process.exit(2); }
const K = 20; // zrychlení
const steps = JSON.parse(fs.readFileSync(stepsFile, 'utf8'));
let seed = 12345;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const pickOne = (a) => a[Math.floor(rnd() * a.length)];
const TOOLCALL = /\/toolcall(:free)?$/i; // z kandidátů vyřazené už před touto změnou

// co který model opravdu dělal (zrušené závodníky nepočítat: nevíme, jak by dopadli)
const dist = new Map();
const comboMs = [];
for (const s of steps) {
  for (const r of s.runners) {
    let b = null;
    if (r.ttft != null) b = { ok: true, ms: r.ttft - r.start };
    else if (r.why && /^bez odpovědi/.test(r.why)) b = { hang: true };
    else if (r.why && r.end != null) b = { fail: Number((/^HTTP (\d{3})/.exec(r.why) || [])[1]) || 0, ms: r.end - r.start };
    if (b) { if (!dist.has(r.m)) dist.set(r.m, []); dist.get(r.m).push(b); }
  }
  if (s.fallback && s.total) { const lastEnd = Math.max(...s.runners.map((r) => r.end || 0)); if (s.total > lastEnd) comboMs.push(s.total - lastEnd); }
}
const usable = steps.map((s) => ({ ...s, pool: s.pool.filter((m) => !TOOLCALL.test(m) && dist.has(m)) })).filter((s) => s.pool.length >= 2);
const count = Math.min(Number(countArg) || 400, 2000);
const plan = Array.from({ length: count }, () => {
  const s = pickOne(usable);
  return { pool: s.pool, n: Math.min(s.n || 2, s.pool.length), beh: Object.fromEntries(s.pool.map((m) => [m, pickOne(dist.get(m))])), combo: pickOne(comboMs) || 90000 };
});

const server = http.createServer((req, res) => {
  const ps = [];
  req.on('data', (c) => ps.push(c));
  req.on('end', () => {
    const body = JSON.parse(Buffer.concat(ps).toString());
    const p = plan[Number(body.messages[0].content.split(' ')[1])];
    const b = p.beh[body.model] || { ok: true, ms: p.combo }; // celé combo po selhání všech závodníků
    if (b.hang) return; // mlčí; závod ho po limitu sám ukončí
    const t = setTimeout(() => {
      if (b.fail) { res.writeHead(b.fail, { 'content-type': 'application/json' }); return res.end('{"error":{"message":"x"}}'); }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (!b.ok) return res.end('data: {"error":{"message":"stream error"}}\n\n');
      res.end('data: {"choices":[{"index":0,"delta":{"content":"ok"}}]}\n\ndata: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
    }, (b.ms || 0) / K);
    res.on('close', () => clearTimeout(t));
  });
});

const TTFT_MEMO = process.env.BENCH_TTFT_MEMO === '1'; // A4: paměť TTFT přes kroky jen pro nový race.js
async function run(file, label) {
  const { createRaceProxy } = require(path.resolve(file));
  const times = new Array(plan.length);
  let fallbacks = 0; let requests = 0; let next = 0;
  // každý běh má vlastní TTFT soubor (jiný než race-memo.json) → 'před' ho nezapísal, 'po' začíná čistý
  const ttftFile = TTFT_MEMO ? path.join(os.tmpdir(), 'bench-ttft-' + label.replace(/\W+/g, '') + '.json') : undefined;
  if (ttftFile) { try { fs.unlinkSync(ttftFile); } catch {} }
  const worker = async () => {
    while (next < plan.length) {
      const i = next++; const p = plan[i];
      // nový závod na každý krok: paměť selhání má skutečné (nezrychlené) doby, krok by ovlivnila 20× déle
      const proxy = createRaceProxy({ target: () => target, candidates: () => Object.assign(p.pool.slice(), { racers: p.n }), n: () => 2, graceMs: 2500 / K, firstOutputMs: 45000 / K, hedgeMs: 3000 / K, escalateMs: 7000 / K, sticky: false, log: () => {}, ttftFile });
      const url = await proxy.listen(0);
      const t0 = Date.now();
      await (await fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'zdarma-max', stream: true, tools: [{ type: 'function', function: { name: 'read', parameters: { type: 'object' } } }], messages: [{ role: 'user', content: 'step ' + i }] }) })).text();
      times[i] = ((Date.now() - t0) * K) / 1000;
      fallbacks += proxy.stats.fallbacks; requests += proxy.stats.calls + proxy.stats.fallbacks;
      proxy.close?.();
    }
  };
  await Promise.all(Array.from({ length: 12 }, worker));
  const a = times.slice().sort((x, y) => x - y);
  const q = (f) => +a[Math.min(a.length - 1, Math.floor(a.length * f))].toFixed(1);
  const sum = a.reduce((x, y) => x + y, 0);
  return { label, steps: a.length, meanS: +(sum / a.length).toFixed(1), p50: q(0.5), p90: q(0.9), p95: q(0.95), p99: q(0.99), over30s: a.filter((x) => x > 30).length, over60s: a.filter((x) => x > 60).length, fallbacks, requestsPerStep: +(requests / a.length).toFixed(2), totalMin: +(sum / 60).toFixed(1) };
}

let target;
server.listen(0, '127.0.0.1', async () => {
  target = 'http://127.0.0.1:' + server.address().port;
  const before = await run(oldRace, 'před');
  const after = await run(path.join(__dirname, '..', 'src', 'race.js'), 'po');
  console.log(JSON.stringify(before));
  console.log(JSON.stringify(after));
  // scénář: připojení Kilo žije (OmniRoute.healExpired) → jeho model je v závodě jako náhradník u každého kroku
  const ALIVE = 'z-kilo/reflection/beam-contributor';
  if (dist.has(ALIVE)) {
    for (const p of plan) if (!p.pool.includes(ALIVE)) { p.pool = [...p.pool, ALIVE]; p.beh[ALIVE] = pickOne(dist.get(ALIVE)); }
    console.log(JSON.stringify(await run(path.join(__dirname, '..', 'src', 'race.js'), 'po + Kilo žije')));
  }
  process.exit(0);
});
