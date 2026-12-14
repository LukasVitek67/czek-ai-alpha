// Eskalace závodu (nikdo neodpovídá → další model) a oživení připojení shozeného modelem s přihlášením.
// Falešný server, 0 skutečných dotazů. node test/race-escalate.js
'use strict';
const assert = require('assert');
const http = require('http');
const { createRaceProxy } = require('../src/race');
const { OmniRoute } = require('../src/omniroute');

(async () => {
  const seen = [];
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
        if (b.status) { res.writeHead(b.status, { 'content-type': 'application/json' }); return res.end('{"error":{"message":"Request too large"}}'); }
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.end(`data: {"choices":[{"index":0,"delta":{"content":"od ${body.model}"}}]}\n\ndata: [DONE]\n\n`);
      }, b.delay || 10);
      res.on('close', () => clearTimeout(t));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const target = 'http://127.0.0.1:' + server.address().port;
  const mk = (extra) => createRaceProxy({ target: () => target, candidates: () => Object.assign(['m/a', 'm/b', 'm/c', 'm/d'], { racers: 2 }), n: () => 2, graceMs: 100, firstOutputMs: 5000, hedgeMs: 100, sticky: false, ...extra });
  const ask = async (url, text) => {
    const t0 = Date.now();
    const t = await (await fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'zdarma-max', stream: true, tools: [{ type: 'function', function: { name: 'read', parameters: { type: 'object' } } }], messages: [{ role: 'user', content: text }] }) })).text();
    return { winner: (/od (m\/[a-d])/.exec(t) || [])[1], ms: Date.now() - t0 };
  };

  // 1) oba závodníci mlčí → po 300 ms nastoupí náhradník, nečeká se 5 s na limit
  const p1 = mk({ escalateMs: 300 });
  behave = { 'm/a': { hang: true }, 'm/b': { hang: true }, 'm/c': { delay: 50 } };
  let r = await ask(await p1.listen(0), 'a');
  assert.strictEqual(r.winner, 'm/c');
  assert.ok(r.ms < 1500, 'bez čekání na limit: ' + r.ms);
  assert.strictEqual(p1.stats.escalated, 1);

  // 2) vedoucí odpoví včas → žádný dotaz navíc
  const p2 = mk({ escalateMs: 300 });
  behave = { 'm/a': { delay: 20 } }; seen.length = 0;
  r = await ask(await p2.listen(0), 'b');
  assert.strictEqual(r.winner, 'm/a');
  await new Promise((x) => setTimeout(x, 450));
  assert.deepStrictEqual(seen, ['m/a'], 'jen jeden dotaz: ' + seen);

  // 3) 413 u dlouhého dotazu → modelu se dlouhé dotazy dál neposílají (i po vypršení pauzy), krátké ano
  const p3 = mk({ escalateMs: 0 });
  const url = await p3.listen(0);
  behave = { 'm/a': { status: 413, delay: 5 }, 'm/b': { delay: 150 } }; seen.length = 0;
  await ask(url, 'x'.repeat(50000));
  p3.cool.clear(); seen.length = 0;
  await ask(url, 'x'.repeat(60000));
  assert.ok(!seen.includes('m/a'), 'dlouhý dotaz modelu nejde: ' + seen);
  behave['m/a'] = { delay: 5 }; p3.cool.clear(); seen.length = 0;
  await ask(url, 'krátký');
  assert.ok(seen.includes('m/a'), 'krátký ano');

  // 4) připojení „expired“ kvůli modelu s přihlášením → model do pauzy, připojení znovu otestované (ne častěji než 1×/min)
  const o = new OmniRoute({ dataDir: '.' });
  o.log = () => {}; o.saveHashes = () => {};
  o.nodeToProvider = new Map([['node-kilo', 'kilo']]);
  const posts = [];
  let status = 'expired';
  o.api = async (method, url_) => {
    if (method === 'POST') { posts.push(url_); status = 'active'; return { valid: true }; }
    if (url_.startsWith('/api/providers')) return { connections: [
      { id: 'c1', testStatus: status, lastError: '[401]: You need to sign in to use this model.' },
      { id: 'c2', testStatus: 'expired', lastError: '[401]: invalid api key' },
    ] };
    return [{ connectionId: 'c1', status: 401, provider: 'node-kilo', model: 'recursive/flint-v1.1', error: '[401]: You need to sign in to use this model.' }];
  };
  const h = await o.healExpired();
  assert.deepStrictEqual(h, { healed: 1, paused: ['kilo/recursive/flint-v1.1'] });
  assert.deepStrictEqual(posts, ['/api/providers/c1/test'], 'neplatný klíč se netestuje');
  assert.ok(o.isPaused({ provider: 'kilo', id: 'recursive/flint-v1.1' }));
  status = 'expired';
  assert.strictEqual((await o.healExpired()).healed, 0, 'ne častěji než 1×/min');

  console.log('race-escalate: ok');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
