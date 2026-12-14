// Doplnění závodníků z náhradníků (IT 20): kandidát v čele s 429 nesmí zúžit závod na 1 závodníka.
// Falešný server, 0 skutečných dotazů. node test/race-backfill.js
'use strict';
const assert = require('assert');
const http = require('http');
const { createRaceProxy } = require('../src/race');

(async () => {
  let seen = [];
  let behave = {};
  const server = http.createServer((req, res) => {
    const ps = [];
    req.on('data', (c) => ps.push(c));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(ps).toString());
      const b = behave[body.model] || {};
      seen.push(body.model);
      if (b.hang) return;
      const t = setTimeout(() => {
        if (b.status) { res.writeHead(b.status, { 'content-type': 'application/json' }); return res.end('{"error":{"message":"rate limited"}}'); }
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.end(`data: {"choices":[{"index":0,"delta":{"content":"od ${body.model}"}}]}\n\ndata: [DONE]\n\n`);
      }, b.delay || 10);
      res.on('close', () => clearTimeout(t));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const target = 'http://127.0.0.1:' + server.address().port;
  // jako ve živém běhu: 3 kandidáti v čele (lead + 2 s 429), 3 rychlí náhradníci za nimi
  const mk = (extra) => createRaceProxy({ target: () => target, candidates: () => Object.assign(['m/lead', 'm/d1', 'm/d2', 'm/f1', 'm/f2', 'm/f3'], { racers: 3 }), n: () => 3, graceMs: 100, firstOutputMs: 5000, escalateMs: 0, sticky: false, ...extra });
  const ask = async (url) => {
    const t0 = Date.now();
    const t = await (await fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'zdarma-max', stream: true, tools: [{ type: 'function', function: { name: 'read', parameters: { type: 'object' } } }], messages: [{ role: 'user', content: 'ano' }] }) })).text();
    return { winner: (/od (m\/\w+)/.exec(t) || [])[1], ms: Date.now() - t0 };
  };

  behave = { 'm/lead': { delay: 2000 }, 'm/d1': { status: 429 }, 'm/d2': { status: 429 }, 'm/f1': { delay: 30 }, 'm/f2': { delay: 60 }, 'm/f3': { delay: 90 } };

  // 1) první krok: d1/d2 hned 429 → nastoupí náhradníci f1/f2 (fungovalo už dřív)
  const p = mk();
  const url = await p.listen(0);
  seen = [];
  let r = await ask(url);
  assert.strictEqual(r.winner, 'm/f1', 'krok 1: ' + r.winner);
  assert.ok(r.ms < 1000, 'krok 1 rychlý: ' + r.ms);
  const ms1 = r.ms;

  // 2) druhý krok: d1/d2 v 90s pauze → čelo = jen lead. Staré: závod o 1 (lead sám, 2 s).
  //    Nové: backfill doplní f1+f2 → závod od t=0, f1 vyhraje ~130 ms.
  seen = [];
  r = await ask(url);
  assert.ok(r.ms < 1000, 'backfill: zpětná vazba ' + r.ms + ' ms (staré chování by čekalo ~2000)');
  assert.strictEqual(r.winner, 'm/f1', 'krok 2 vítěz: ' + r.winner);
  assert.ok(seen.includes('m/f1') && seen.includes('m/lead'), 'závodilo oboje: ' + seen);
  const ms2 = r.ms;

  // 3) kill switch ZDARMA_RACE_BACKFILL=0 → staré chování: závod se zmenší na 1 závodníka
  process.env.ZDARMA_RACE_BACKFILL = '0';
  try {
    const p2 = mk();
    const url2 = await p2.listen(0);
    seen = [];
    await ask(url2); // krok 1: 429 d1/d2 → pauza
    seen = [];
    r = await ask(url2); // krok 2: staré chování
    assert.ok(r.ms > 1500, 'kill switch: lead sám ' + r.ms + ' ms');
    assert.strictEqual(r.winner, 'm/lead', 'kill switch vítěz: ' + r.winner);
    assert.ok(!seen.includes('m/f1'), 'kill switch: žádný backfill: ' + seen);
    var ms3 = r.ms;
  } finally {
    delete process.env.ZDARMA_RACE_BACKFILL;
  }

  server.close();
  console.log(`race-backfill: OK — krok 2 bez backfillu ${ms3 ?? '?'} ms (lead sám), s backfillem ${ms2} ms (krok 1 ${ms1} ms)`);
  process.exit(0); // keep-alive spojení fake serveru by drželo event loop
})().catch((e) => { console.error(e); process.exit(1); });