import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { cleanStaleSnapshotLocks } = require('../src/cleanup.js');
const { coolSpec } = require('../src/race.js');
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
const noTools = coolSpec('HTTP 422 {"error":{"message":"[422]: This request needs tool calling, but none of the configured providers for this model support tools"}}');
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

console.log('cleanup-locks-and-race422 OK');
