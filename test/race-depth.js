// Bench hloubky kandidátů (IT 12): přehraje skutečné časy zavod-steps.json, ale kandidáti už nejsou jen
// nahraný pool – ke každému kroku se přidá hloubka v tierlistu (deepRes), tj. modely, které raceCandidates
// po selhání první vlny dostane (wave2). Chování hlubokých modelů se losuje z pozorovaných distribucí
// (úspěšnost DEEP_OK %); fallback na combo se počítá z proxy.stats. Cíl: ověřit, zda wave2 (strop 6) snižuje
// combo fallbacky a ocas oproti starému chování (wave2=0). Falešný server, žádné API volání.
//   node test/race-depth.js [počet kroků] [deep success %]
//   ZDARMA_RACE_WAVE2_N=0|6 před po (stejný scénář, stejný seed).
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const os = require('os');

const K = 20; // zrychlení
const count = Number(process.argv[2]) || 200;
const DEEP_OK = Number(process.argv[3]) || 30; // úspěšnost hlubokých modelů v %
const steps = JSON.parse(fs.readFileSync(path.join(__dirname, '../docs/research/2026-12-10-rychlost/zavod-steps.json'), 'utf8'));
const TOOLCALL = /\/toolcall(:free)?$/i; // ven z kandidátů (živý test 10. 12.: ~128 tokenů výstupu, 3/5 e2e)

let seed = 12345;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const pickOne = (a) => a[Math.floor(rnd() * a.length)];

// co který model opravdu dělal (zavod-steps.json): ok ms / hang / fail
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
const okMs = []; for (const v of dist.values()) for (const b of v) if (b.ok) okMs.push(b.ms);
const badBeh = []; for (const v of dist.values()) for (const b of v) if (!b.ok) badBeh.push(b);
const usable = steps.map((s) => ({ ...s, pool: s.pool.filter((m) => !TOOLCALL.test(m) && dist.has(m)) })).filter((s) => s.pool.length >= 2);

// hluboké modely: fiktivní refy deep0..deep5 (jako deepRes v raceCandidates – jiní poskytovatelé)
const DEEP = Array.from({ length: 10 }, (_, i) => 'deep-provider/deep' + i);
const deepBeh = () => (rnd() * 100 < DEEP_OK ? { ok: true, ms: pickOne(okMs) } : pickOne(badBeh));

const plan = Array.from({ length: count }, () => {
  const s = pickOne(usable);
  const beh = Object.fromEntries(s.pool.map((m) => [m, pickOne(dist.get(m))]));
  for (const m of DEEP) beh[m] = deepBeh();
  return { pool: s.pool.slice(), n: Math.min(s.n || 2, s.pool.length), beh, combo: pickOne(comboMs) || 90000 };
});

const server = http.createServer((req, res) => {
  const ps = [];
  req.on('data', (c) => ps.push(c));
  req.on('end', () => {
    const body = JSON.parse(Buffer.concat(ps).toString());
    const p = plan[Number(body.messages[0].content.split(' ')[1])];
    const b = p.beh[body.model] || { ok: true, ms: p.combo }; // combo po selhání všech vln
    if (b.hang) return;
    const t = setTimeout(() => {
      if (b.fail) { res.writeHead(b.fail, { 'content-type': 'application/json' }); return res.end('{"error":{"message":"x"}}'); }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (!b.ok) return res.end('data: {"error":{"message":"stream error"}}\n\n');
      res.end('data: {"choices":[{"index":0,"delta":{"content":"ok"}}]}\n\ndata: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
    }, (b.ms || 0) / K);
    res.on('close', () => clearTimeout(t));
  });
});

async function run(label) {
  const { createRaceProxy } = require(path.resolve(__dirname, '../src/race.js'));
  const times = new Array(plan.length);
  let fallbacks = 0; let requests = 0; let wave2s = 0; let next = 0;
  const target = await new Promise((resolve) => { const s = server.listen(0, '127.0.0.1', () => resolve('http://127.0.0.1:' + s.address().port)); });
  const worker = async () => {
    while (next < plan.length) {
      const i = next++; const p = plan[i];
      // kandidáti = pool + hloubka (jako deepRes), ale součet decides hloubku jako skutečný raceCandidates:
      // první vlna volá n+RESERVE (pool + pár náhradníků), druhá vlna větší součet → teprve pak dostane
      // nezávoděné deep modely. Bez toho by reserve queue sežrala všechny deep už v první vlně
      // (změřeno: druhá vlna 0× ve všech konfiguracích – viz archivy race-depth-wave2-*).
      const ALLP = p.pool.concat(DEEP);
      const candidates = (model, total) => { const x = ALLP.slice(0, Math.max(0, Math.min(Number(total) || 0, ALLP.length))); x.racers = p.n; return x; };
      const proxy = createRaceProxy({ target: () => target, candidates, n: () => 2, graceMs: 2500 / K, firstOutputMs: 45000 / K, hedgeMs: 3000 / K, escalateMs: 7000 / K, sticky: false, log: () => {} });
      const url = await proxy.listen(0);
      const t0 = Date.now();
      await (await fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'zdarma-max', stream: true, tools: [{ type: 'function', function: { name: 'read', parameters: { type: 'object' } } }], messages: [{ role: 'user', content: 'step ' + i }] }) })).text();
      times[i] = ((Date.now() - t0) * K) / 1000;
      fallbacks += proxy.stats.fallbacks; requests += proxy.stats.calls + proxy.stats.fallbacks; wave2s += proxy.stats.wave2 || 0;
      proxy.close?.();
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  const s = (a, p) => { const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.round(p / 100 * b.length))]; };
  const allfail = times.filter((t) => t >= (45000 / K) * 0.9).length; // krok, který dosáhl stropu první vlny
  console.log(`${label}: p50 ${s(times, 50).toFixed(1)}s p90 ${s(times, 90).toFixed(1)}s p99 ${s(times, 99).toFixed(1)}s max ${Math.max(...times).toFixed(1)}s | >30s ${times.filter((t) => t > 30).length} | combo fallbacků ${fallbacks} | druhá vlna ${wave2s} | dotazů ${requests} | ALL-FAIL≈${allfail}`);
  return { times, fallbacks, requests, wave2s };
}

(async () => {
  const w2 = process.env.ZDARMA_RACE_WAVE2_N;
  const label = `wave2=${w2 ?? 6} deepOK=${DEEP_OK}%`;
  await run(label);
  server.close();
  process.exit(0);
})();