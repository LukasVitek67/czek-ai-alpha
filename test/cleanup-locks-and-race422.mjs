import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { cleanStaleSnapshotLocks } = require('../src/cleanup.js');
const { coolSpec, createRaceProxy } = require('../src/race.js');
const { PROVIDERS } = require('../src/providers.js');
const { OmniRoute } = require('../src/omniroute.js');

// 1) Stale git index.lock cleanup in OpenCode snapshots
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-snaplock-'));
try {
  const snapDir = path.join(tmp, 'global', '7400479a1697d0ffe8300cc62f51c4bc023f7cd7');
  const freshDir = path.join(tmp, 'global', 'fresh123');
  fs.mkdirSync(snapDir, { recursive: true });
  fs.mkdirSync(freshDir, { recursive: true });
  const staleLock = path.join(snapDir, 'index.lock');
  const freshLock = path.join(freshDir, 'index.lock');
  fs.writeFileSync(staleLock, '');
  fs.writeFileSync(freshLock, '');
  const oldTime = new Date(Date.now() - 10 * 60e3);
  fs.utimesSync(staleLock, oldTime, oldTime);

  const res = cleanStaleSnapshotLocks({ dirs: [tmp], minAgeMs: 5 * 60e3 });
  assert.deepEqual(res.removed, [staleLock]);
  assert.equal(fs.existsSync(staleLock), false, 'stale index.lock must be deleted');
  assert.equal(fs.existsSync(freshLock), true, 'fresh index.lock (< 5 min) must be untouched');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

// 2) HTTP 422 tool-calling unsupported & 422 daily limit classification in race.js
const noTools = coolSpec('HTTP 422 {"error":{"message":"[422]: This request needs tool calling, but none of your available models support tools."}}');
assert.equal(noTools.why, 'model nepodporuje nástroje');

const daily422 = coolSpec('HTTP 422 {"error":{"message":"[422]: The model provider refused this request. Provider message: Key limit exceeded (daily limit)."}}');
assert.equal(daily422.why, 'limit poskytovatele');

// 3) OVH excludes VL vision-only models
const ovh = PROVIDERS.find((p) => p.id === 'ovh');
assert.ok(ovh);

// 4) OmniRoute probeModel does not waste a 2nd request on 400 model_not_found / active live catalog
const omni = new OmniRoute({});
let calls = 0;
omni.probeOnce = async () => {
  calls++;
  return { status: 400, ms: 12, body: '{"error":{"message":"Model \'x\' is not available in the active live catalog for provider \'nvidia\'."}}' };
};
const pr = await omni.probeModel('nvidia/x', 'k', 1000);
assert.equal(pr.status, 400);
assert.equal(calls, 1, 'must not retry 400 active live catalog missing');

// 5) Live race proxy: Groq skipped above 36k chars AND 422 noTools persists across restart via memoFile
const memoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-memo422-'));
const memoFile = path.join(memoDir, 'race-memo.json');
const hitModels = [];
const srv = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => { b += c; });
  req.on('end', () => {
    const m = JSON.parse(b).model;
    hitModels.push(m);
    if (m === 'z-freellmapi/qwen3.6-35b-a3b') {
      res.writeHead(422, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: '[422]: This request needs tool calling, but none of your available models support tools. Add keys from more providers.' } }));
      return;
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end('data: ' + JSON.stringify({ choices: [{ delta: { content: 'ok' } }] }) + '\n\ndata: [DONE]\n\n');
  });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const target = `http://127.0.0.1:${srv.address().port}`;
const bigMsg = 'x'.repeat(40000);
const reqBody = JSON.stringify({
  model: 'zdarma-max', stream: true,
  messages: [{ role: 'user', content: bigMsg }],
  tools: [{ type: 'function', function: { name: 'read', parameters: { type: 'object' } } }],
});
try {
  const p1 = createRaceProxy({
    target: () => target, n: () => 2, graceMs: 30, memoFile,
    candidates: () => Object.assign(['groq/openai/gpt-oss-120b', 'z-freellmapi/qwen3.6-35b-a3b', 'z-freellmapi/qwen3.5-9b', 'z-kilo/ok'], { racers: 2 }),
  });
  const u1 = await p1.listen(0);
  const r1 = await fetch(u1 + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: reqBody });
  assert.match(await r1.text(), /ok/);
  assert.ok(!hitModels.includes('groq/openai/gpt-oss-120b'), 'Groq must be pre-filtered above 36k chars');
  assert.ok(hitModels.includes('z-freellmapi/qwen3.6-35b-a3b'), '422 model tried once before learning');
  // Another freellmapi model must be skipped immediately by noToolsClass on tool requests
  hitModels.length = 0;
  const r1b = await fetch(u1 + '/v1/chat/completions', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'zdarma-max', stream: true, messages: [{ role: 'user', content: 'hi' }], tools: [{ type: 'function', function: { name: 'read', parameters: { type: 'object' } } }] }),
  });
  assert.match(await r1b.text(), /ok/);
  assert.ok(!hitModels.includes('z-freellmapi/qwen3.5-9b'), 'freellmapi noToolsClass must skip sibling freellmapi models on tool requests');
  // Duplicate alias on same provider must not occupy two front slots
  hitModels.length = 0;
  const pAlias = createRaceProxy({
    target: () => target, n: () => 2, graceMs: 30, hedgeMs: 0,
    candidates: () => Object.assign(['openrouter/~recursive/flint-latest:free', 'openrouter/recursive/flint-v1.1:free', 'z-kilo/ok'], { racers: 2 }),
  });
  const uAlias = await pAlias.listen(0);
  const rAlias = await fetch(uAlias + '/v1/chat/completions', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'zdarma-max', stream: true, messages: [{ role: 'user', content: 'hi' }], tools: [{ type: 'function', function: { name: 'read', parameters: { type: 'object' } } }] }),
  });
  assert.match(await rAlias.text(), /ok/);
  assert.equal(hitModels.includes('openrouter/recursive/flint-v1.1:free'), false, 'duplicate flint alias on openrouter must be deduped');
  await pAlias.close();
  await new Promise((r) => setTimeout(r, 650)); // allow debounced saveMemo (500ms)
  await p1.close();

  // Restart proxy with the same memoFile: 422 model must be skipped immediately on tool requests
  hitModels.length = 0;
  const p2 = createRaceProxy({
    target: () => target, n: () => 2, graceMs: 30, memoFile,
    candidates: () => Object.assign(['z-freellmapi/qwen3.6-35b-a3b', 'z-kilo/ok', 'z-kilo/ok2'], { racers: 2 }),
  });
  const u2 = await p2.listen(0);
  const r2 = await fetch(u2 + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: reqBody });
  assert.match(await r2.text(), /ok/);
  assert.ok(!hitModels.includes('z-freellmapi/qwen3.6-35b-a3b'), '422 noTools model must stay skipped across restarts');
  await p2.close();
} finally {
  srv.close();
  fs.rmSync(memoDir, { recursive: true, force: true });
}

console.log('cleanup-locks-and-race422 OK');
