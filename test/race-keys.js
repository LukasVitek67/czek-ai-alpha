// Paměť vyřazených modelů a klíče (src/race.js checkKeys): model se špatným klíčem dostane pauzu; po opravě klíče
// se musí zkusit hned (dřív až za 48 h, i po restartu). Souběžná selhání se počítají jako jedno. Falešný upstream.
// RACE_FILE=<jiný race.js> = srovnání se starým kódem.
'use strict';
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createRaceProxy } = require(process.env.RACE_FILE || path.join(__dirname, '..', 'src', 'race.js'));

const BAD = 'groq/openai/gpt-oss-120b'; // špatný klíč → vždy 401
const GOOD = 'openrouter/meta-llama/llama-3.3-70b-instruct:free';
const sse = (o) => `data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`;

(async () => {
  let badHits = 0;
  const up = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const m = JSON.parse(Buffer.concat(chunks).toString('utf8')).model;
      if (m === BAD) { badHits++; res.writeHead(401, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: 'Invalid API Key' } })); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      setTimeout(() => { res.write(sse({ choices: [{ delta: { content: 'ok' } }] })); res.write(sse({ choices: [{ finish_reason: 'stop' }] })); res.end(sse('[DONE]')); }, 150);
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-racekeys-'));
  const memoFile = path.join(dir, 'race-memo.json');
  let key = 'spatny';
  const start = async () => {
    const proxy = createRaceProxy({ target: () => `http://127.0.0.1:${up.address().port}`, candidates: () => [BAD, GOOD], n: () => 2, keyedCount: () => 1, graceMs: 20, hedgeMs: 0, memoFile, keysSig: () => key, log: () => {} });
    return { proxy, url: await proxy.listen(0) };
  };
  const step = async (url) => {
    const r = await fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' }, body: JSON.stringify({ model: 'zdarma-max', stream: true, messages: [{ role: 'user', content: 'ahoj' }], tools: [{ type: 'function', function: { name: 'read', parameters: { type: 'object' } } }] }) });
    assert.strictEqual(r.status, 200);
    assert.match(await r.text(), /"ok"/);
  };
  const flush = () => new Promise((r) => setTimeout(r, 700));
  const stop = async (p) => { await flush(); p.server.closeAllConnections?.(); await p.close(); };

  let { proxy, url } = await start();
  await Promise.all([step(url), step(url), step(url)]);
  assert.strictEqual(badHits, 3);
  assert.strictEqual(proxy.cool.get(BAD).n, 1, `3 souběžná selhání = jedno, ne ${proxy.cool.get(BAD).n}`);
  console.log('ok  souběžná selhání se počítají jako jedno');

  await step(url);
  assert.strictEqual(badHits, 3, 'v pauze se nezkouší');
  await stop(proxy);

  ({ proxy, url } = await start()); // restart se stejným klíčem
  await step(url);
  assert.strictEqual(badHits, 3, 'po restartu se stejným klíčem pauza platí dál');
  console.log('ok  pauza platí i po restartu');

  key = 'opraveny'; // uživatel opravil klíč za běhu
  await step(url);
  assert.strictEqual(badHits, 4, 'po změně klíče se model zkusí hned');
  console.log('ok  po změně klíče se model zkusí hned');
  await stop(proxy);

  key = 'dalsi'; // klíč změněný, zatímco appka neběžela
  ({ proxy, url } = await start());
  await step(url);
  assert.strictEqual(badHits, 5, 'změna klíče se pozná i po restartu');
  console.log('ok  změna klíče se pozná i po restartu');
  await stop(proxy);

  up.closeAllConnections?.(); up.close();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('race-keys OK');
})().catch((e) => { console.error(e.message); process.exit(1); });
