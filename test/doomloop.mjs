import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { isDoomLoop, repeatedBlock, BLOCK_TEXT, BLOCK_ARGS, createRaceProxy } = require('../src/race.js');

// 1) Unit checks: exact screenshot degeneration MUST trigger; tables/indentation/prose MUST NOT
assert.equal(isDoomLoop('grep. Execute. GO. bash '.repeat(6)), true, 'screenshot doomloop must be caught');
assert.equal(isDoomLoop('prefix text ' + 'repeat-me-now '.repeat(8)), true, 'trailing doomloop must be caught');
assert.equal(isDoomLoop('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |'), false, 'markdown table divider must not trigger');
assert.equal(isDoomLoop(' '.repeat(200)), false, 'whitespace must not trigger');
assert.equal(isDoomLoop('normal code output with functions and tests '.repeat(3)), false, 'normal text must not trigger');

// dlouhý blok dokola (codestral 25. 12. 2026: tytéž ukázky kódu 160 s) ano; opakované řádky tabulky ve volání nástroje a skoro stejné bloky ne
const block = '```js\nfunction sample() {\n' + Array.from({ length: 24 }, (_, i) => `  lib.addBook({ isbn: ${i * 7919}, title: 'Kniha ${i}' });\n`).join('') + '}\n```\n';
assert.equal(repeatedBlock('Teď to funguje:\n' + block.repeat(4), BLOCK_TEXT), block.length);
assert.equal(repeatedBlock('Teď to funguje:\n' + block.repeat(4) + block.slice(0, 700), BLOCK_TEXT), block.length, 'i uprostřed bloku');
assert.equal(repeatedBlock(block.repeat(2), BLOCK_TEXT), 0); assert.equal(repeatedBlock(block.repeat(5), BLOCK_ARGS), 0); assert.equal(repeatedBlock(block.repeat(12), BLOCK_ARGS), block.length);
assert.equal(repeatedBlock('<table>' + '<tr><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>\n'.repeat(60), BLOCK_ARGS), 0, 'mřížka v souboru je v pořádku');
assert.equal(repeatedBlock(Array.from({ length: 12 }, (_, i) => block.replace('sample', 'sample' + i)).join(''), BLOCK_TEXT), 0);

// 2) Live streaming abort + cooldown via race proxy
let aborted = false; let piece = 'grep. Execute. GO. bash ', wrap = (content) => ({ content });
const srv = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const chunk = piece;
  let i = 0;
  const iv = setInterval(() => {
    if (res.writableEnded || res.destroyed) { clearInterval(iv); return; }
    res.write('data: ' + JSON.stringify({ choices: [{ delta: wrap(chunk, i) }] }) + '\n\n');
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
  // dlouhý blok v textu i ve volání nástroje: ukončí se dřív, než dojde na konec (30 kusů po bloku)
  for (const [name, w, max] of [['text', (c) => ({ content: c }), 8], ['volání', (c, i) => ({ tool_calls: [{ index: 0, ...(i ? {} : { id: 'c', type: 'function' }), function: { ...(i ? {} : { name: 'write' }), arguments: c } }] }), 20]]) {
    piece = block; wrap = w;
    const p2 = createRaceProxy({ target: () => target, n: () => 2, graceMs: 20, hedgeMs: 0, candidates: () => Object.assign(['z-kilo/' + (max === 8 ? 'a' : 'b'), 'z-kilo/ok'], { racers: 1 }) }), u2 = await p2.listen(0);
    const t2 = await (await fetch(u2 + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'zdarma-max', stream: true, messages: [{ role: 'user', content: 'blok ' + name }], tools: [{ type: 'function', function: { name: 'write', parameters: { type: 'object' } } }] }) })).text();
    assert.match(t2, /doom_loop/, name); assert.ok(t2.split('Kniha 23').length - 1 <= max, `${name}: ${t2.split('Kniha 23').length - 1} bloků`); await p2.close();
  }
} finally {
  srv.close();
}

console.log('doomloop OK (unit + live SSE abort + 10m cooldown)');
