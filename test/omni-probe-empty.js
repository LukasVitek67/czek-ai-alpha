// Proud, který skončí bez obsahu, není funkční model (kontrola i druhé kolo hodnotí stav). Výjimka: finish_reason
// „length“ – skryté uvažování spotřebovalo celý strop kontroly.  node test/omni-probe-empty.js  (bez sítě)
'use strict';
const assert = require('node:assert/strict');
const { OmniRoute } = require('../src/omniroute');

(async () => {
  const sse = (finish) => async () => new Response('data: ' + JSON.stringify({ choices: [{ delta: {}, finish_reason: finish }] }) + '\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
  const o = new OmniRoute({ dataDir: null });
  o.ready = true; o.port = 1; o.apiKey = 'k';
  global.fetch = sse('stop');
  assert.equal((await o.probeOnce('p/m', 'k', 1000)).status, 502);
  o.baseLists.set('zdarma-max', [{ ref: 'p/m', provider: 'p', id: 'm' }]);
  await o.probeHeads({ combos: ['zdarma-max'], force: true, slowTimeoutMs: 0 });
  assert.ok(!o.okAt.has('p/m') && o.probePaused.has('p/m'), 'empty answer: no okAt, model paused');
  global.fetch = sse('length');
  assert.equal((await o.probeOnce('p/m', 'k', 1000)).status, 200);
  console.log('omni-probe-empty OK');
})().catch((e) => { console.error(e); process.exitCode = 1; });
