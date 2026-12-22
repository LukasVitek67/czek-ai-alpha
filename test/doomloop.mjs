import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { isDoomLoop, createRaceProxy } = require('../src/race.js');

// 1) Unit checks: exact screenshot degeneration MUST trigger; tables/indentation/prose MUST NOT
assert.equal(isDoomLoop('grep. Execute. GO. bash '.repeat(6)), true, 'screenshot doomloop must be caught');
assert.equal(isDoomLoop('prefix text ' + 'repeat-me-now '.repeat(8)), true, 'trailing doomloop must be caught');
assert.equal(isDoomLoop('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |'), false, 'markdown table divider must not trigger');
assert.equal(isDoomLoop(' '.repeat(200)), false, 'whitespace must not trigger');
assert.equal(isDoomLoop('normal code output with functions and tests '.repeat(3)), false, 'normal text must not trigger');

// 2) Live streaming abort + cooldown via race proxy
let aborted = false;
const srv = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const chunk = 'grep. Execute. GO. bash ';
  let i = 0;
  const iv = setInterval(() => {
    if (res.writableEnded || res.destroyed) { clearInterval(iv); return; }
    res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: chunk } }] }) + '\n\n');
    if (++i >= 30) { clearInterval(iv); res.end('data: [DONE]\n\n'); }
  }, 5);
  req.on('close', () => { aborted = true; clearInterval(iv); });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const target = `http://127.0.0.1:${srv.address().port}`;

try {
  const proxy = createRaceProxy({
    target: () => target, n: () => 2, graceMs: 20, hedgeMs: 0,
    candidates: () => Object.assign(['openrouter/recursive/flint-v1.1:free', 'z-kilo/ok'], { racers: 1 }),
  });
  const url = await proxy.listen(0);
  const r = await fetch(url + '/v1/chat/completions', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'zdarma-max', stream: true, messages: [{ role: 'user', content: 'hi' }], tools: [{ type: 'function', function: { name: 'read', parameters: { type: 'object' } } }] }),
  });
  const txt = await r.text();
  assert.match(txt, /doom_loop/, 'stream must terminate with doom_loop error');
  assert.equal(proxy.stats.doomLoops, 1, 'doomLoops stat incremented');
  const cd = proxy.cool.get('openrouter/recursive/flint-v1.1:free');
  assert.ok(cd && cd.until > Date.now() + 5 * 60000, 'looping model must be cooled down for 10 min');
  await new Promise((r2) => setTimeout(r2, 40));
  assert.equal(aborted, true, 'upstream streaming request must be aborted');
  await proxy.close();
} finally {
  srv.close();
}

console.log('doomloop OK (unit + live SSE abort + 10m cooldown)');
