'use strict';
const assert = require('node:assert/strict');
const { OmniRoute } = require('../src/omniroute');

(async () => {
  // 1. Offline / wake-from-sleep guard in probeHeads: 6/6 timeouts must NOT pause any model.
  const omni = new OmniRoute({ dataDir: null, log: () => {} });
  omni.ready = true;
  omni.port = 1;
  omni.apiKey = 'test';
  omni.probeModel = async () => ({ status: 0, ms: 100 });
  const sample = [];
  for (let i = 0; i < 6; i++) sample.push({ ref: `z-p${i}/m${i}`, provider: `p${i}`, id: `m${i}` });
  omni.baseLists.set('zdarma-max', sample);

  const r = await omni.probeHeads({ k: 6, combos: ['zdarma-max'], force: true, timeoutMs: 200 });
  assert.equal(r.offline, true, 'all-timeout probeHeads must flag offline');
  assert.equal(omni.probePaused.size, 0, 'offline probeHeads must not pause any healthy models');

  // 2. Non-array error.details in OmniRoute.api() must NOT crash with `.map is not a function`.
  const origFetch = global.fetch;
  try {
    global.fetch = async () => ({
      ok: false,
      status: 400,
      text: async () => JSON.stringify({ error: { message: 'bad', details: { reason: 'oops' } } }),
    });
    omni.apiKey = 'test';
    await assert.rejects(() => omni.api('GET', '/api/combos'), /HTTP 400 bad/);
  } finally {
    global.fetch = origFetch;
  }

  // 3. Offline sync guard: sudden drop from 13 providers to 1 must preserve existing combos.
  omni.lastSync = { at: Date.now(), providers: 13, combos: 10, united: 150 };
  const kept = await omni.syncInner({
    registry: { providers: () => [{ p: { id: 'zai', name: 'Z.ai' }, enabled: true, key: 'k' }] },
    models: [{ provider: 'zai', id: 'glm-4.7-flash', usable: true }],
    settings: {},
  });
  assert.equal(kept.providers, 13, 'syncInner must preserve previous sync when providers collapse 13 -> 1');

  console.log('omni-offline-wake OK (probeHeads offline guard, non-array error.details, syncInner collapse guard)');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
