'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { createRaceProxy } = require('../src/race');

// Evaluate the actual UI-wired callbacks without importing Electron or opening a profile.
const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
function raceCallbacks(settings, omni) {
  const callbacks = {};
  for (const name of ['resolveTier', 'hasCombo', 'qualityFirst']) {
    const line = main.match(new RegExp('^    ' + name + ': (.+),$', 'm'));
    assert.ok(line, 'startRace callback: ' + name);
    callbacks[name] = vm.runInNewContext('(' + line[1] + ')', { settings, omni });
  }
  return callbacks;
}

async function scenario({ qualityFirst = false, mode = 'ok', model = 'zdarma-max', content = 'fixture', n = 2, tools = true, aliases, candidateTiers } = {}) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-quality-'));
  const memo = path.join(temp, 'ttft.json');
  fs.writeFileSync(memo, JSON.stringify({ at: Date.now(), ttft: {
    preferred: [900, 920, 940], fast: [100, 110, 120],
  } }));
  const hits = [];
  const up = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { model: m } = JSON.parse(Buffer.concat(chunks));
    hits.push(m);
    if (m === 'preferred' && mode === 'slow') await new Promise(resolve => setTimeout(resolve, 220));
    if (m === 'preferred' && mode === 'stall') return;
    if (m === 'preferred' && mode === 'fail') {
      res.writeHead(500, { 'content-type': 'application/json' });
      return res.end('{"error":{"message":"fixture failure"}}');
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end('data: ' + JSON.stringify({ model: m, choices: [{ delta: { content: m }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n');
  });
  await new Promise(resolve => up.listen(0, '127.0.0.1', resolve));
  const proxy = createRaceProxy({
    target: () => 'http://127.0.0.1:' + up.address().port,
    candidates: (tier) => {
      if (candidateTiers) candidateTiers.push(tier);
      return Object.assign(['preferred', 'fast'], { racers: 2 });
    },
    ...raceCallbacks(qualityFirst === 'default' ? {} : { raceQualityFirst: qualityFirst }, {
      comboIdName: new Map(aliases), baseLists: new Map([['zdarma-max', []], ['zdarma-high', []]]),
    }),
    n: () => n, qualityHeadStartMs: 200,
    isUnited: name => name === 'concrete', ttftFile: memo,
    hedgeMs: 100, graceMs: 50, firstOutputMs: 1000, escalateMs: 0,
  });
  try {
    const url = await proxy.listen(0);
    const res = await fetch(url + '/v1/chat/completions', {
      method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' },
      body: JSON.stringify({ model, stream: true, messages: [{ role: 'user', content }],
        ...(tools ? { tools: [{ type: 'function', function: { name: 'read', parameters: { type: 'object' } } }] } : {}) }),
      signal: AbortSignal.timeout(3000),
    });
    const data = await res.text();
    assert.equal(res.status, 200, data);
    return { hits, winner: res.headers.get('x-czek-race-winner') };
  } finally {
    await proxy.close();
    up.closeAllConnections();
    await new Promise(resolve => up.close(resolve));
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

(async () => {
  assert.deepEqual(await scenario(), { winner: 'fast', hits: ['fast'] });
  assert.deepEqual(await scenario({ qualityFirst: true }), { winner: 'preferred', hits: ['preferred'] });
  assert.deepEqual(await scenario({ qualityFirst: 'default' }), { winner: 'preferred', hits: ['preferred'] });
  assert.deepEqual(await scenario({ qualityFirst: 'default', mode: 'slow' }), { winner: 'preferred', hits: ['preferred', 'fast'] });
  assert.deepEqual(await scenario({ qualityFirst: true, mode: 'stall', model: 'zdarma-high' }), { winner: 'fast', hits: ['preferred', 'fast'] });
  assert.deepEqual(await scenario({ qualityFirst: true, mode: 'fail' }), { winner: 'fast', hits: ['preferred', 'fast'] });
  assert.deepEqual(await scenario({ qualityFirst: true, n: 0 }), { winner: null, hits: ['zdarma-max'] });
  assert.deepEqual(await scenario({ qualityFirst: true, tools: false }), { winner: null, hits: ['zdarma-max'] });
  assert.deepEqual(await scenario({ qualityFirst: true, model: 'concrete' }), { winner: 'fast', hits: ['fast'] });
  {
    const candidateTiers = [];
    const alias = { model: 'opaque-max-id', aliases: [['opaque-max-id', 'zdarma-max']], candidateTiers };
    assert.deepEqual(await scenario({ ...alias, qualityFirst: true }), { winner: 'preferred', hits: ['preferred'] });
    assert.deepEqual(await scenario(alias), { winner: 'fast', hits: ['fast'] });
    assert.deepEqual(candidateTiers, ['opaque-max-id', 'opaque-max-id']);
  }
  for (const [content, tier] of [['Design a scheduler', 'zdarma-max'], ['Fix failing tests', 'zdarma-high']]) {
    const candidateTiers = [];
    assert.deepEqual(await scenario({ model: 'zdarma-auto', content, qualityFirst: true, candidateTiers }),
      { winner: 'preferred', hits: ['preferred'] });
    assert.deepEqual(candidateTiers, [tier]);
  }
  for (const quality of [true, false]) {
    const hits = [];
    let limited = true;
    const upstream = http.createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const { model } = JSON.parse(Buffer.concat(chunks));
      hits.push(model);
      if (model === 'primary' && limited) {
        res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '1' });
        return res.end('{"error":{"message":"rate limit"}}');
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end('data: ' + JSON.stringify({ model, choices: [{ delta: { content: model }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n');
    });
    await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
    const router = createRaceProxy({
      target: () => 'http://127.0.0.1:' + upstream.address().port,
      candidates: () => Object.assign(['primary', 'reserve', 'backup'], { racers: 3 }),
      qualityFirst: () => quality, n: () => 2, hedgeMs: 200, qualityHeadStartMs: 200, escalateMs: 0,
    });
    try {
      const url = await router.listen(0);
      const turn = async () => {
        const res = await fetch(url + '/v1/chat/completions', {
          method: 'POST', headers: { 'content-type': 'application/json', connection: 'close', 'x-czek-session': 'ses_example' },
          body: JSON.stringify({ model: 'zdarma-max', stream: true, messages: [{ role: 'user', content: 'Keep working on the same task' }],
            tools: [{ type: 'function', function: { name: 'read', parameters: { type: 'object' } } }] }),
          signal: AbortSignal.timeout(3000),
        });
        await res.text();
        assert.equal(res.status, 200);
        return res.headers.get('x-czek-race-winner');
      };
      assert.equal(await turn(), 'reserve');
      assert.equal(hits[0], 'primary');
      assert.ok(hits.includes('reserve'));
      hits.length = 0;
      assert.equal(await turn(), 'reserve');
      assert.ok(!hits.includes('primary'), 'cooldown prevents early retry');
      hits.length = 0;
      await new Promise(resolve => setTimeout(resolve, 1100));
      limited = false;
      assert.equal(await turn(), 'primary', 'same session returns to its top model when quota recovers');
      assert.deepEqual(hits, ['primary']);
    } finally {
      await router.close();
      upstream.closeAllConnections();
      await new Promise(resolve => upstream.close(resolve));
    }
  }
  console.log('race-quality-first OK');
})().catch(err => { console.error(err); process.exitCode = 1; });
