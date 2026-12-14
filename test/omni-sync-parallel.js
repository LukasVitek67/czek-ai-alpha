'use strict';
const assert = require('node:assert/strict');
const { OmniRoute, nativeCatalogIndex, catalogSupportsNative } = require('../src/omniroute');

async function run() {
  const prefixes = new Set(['nvidia', 'groq']);
  const live = nativeCatalogIndex({ data: [
    { id: 'nvidia/meta/current', owned_by: 'nvidia' },
    { id: 'nvidia/retired', owned_by: 'combo' },
    { id: 'groq' },
    { id: 'z-custom/own-model' },
  ] }, prefixes);
  assert.equal(catalogSupportsNative(live, 'nvidia', 'nvidia/meta/current'), true);
  assert.equal(catalogSupportsNative(live, 'nvidia', 'nvidia/retired'), false);
  assert.equal(catalogSupportsNative(live, 'groq', 'groq/warming-up'), true);
  assert.equal(catalogSupportsNative(nativeCatalogIndex(null, prefixes), 'nvidia', 'nvidia/when-offline'), true);
  const omni = new OmniRoute({});
  omni.ready = true;
  let active = 0;
  let peak = 0;
  omni.syncInner = async (id) => {
    active++;
    peak = Math.max(active, peak);
    await new Promise((resolve) => setImmediate(resolve));
    active--;
    if (id === 2) throw new Error('test failure');
    return id;
  };
  const results = await Promise.allSettled([1, 2, 3].map((id) => omni.sync(id)));
  assert.equal(results[0].value, 1);
  assert.equal(results[1].reason.message, 'test failure');
  assert.equal(results[2].value, 3);
  assert.equal(peak, 1);
  console.log('OmniRoute sync OK');
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
