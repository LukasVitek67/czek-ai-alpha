// Restart okna na pozadí jen v klidu (src/quietRestart.js).   node test/quiet-restart.js
'use strict';
const assert = require('assert/strict'), { createQuietRestart } = require('../src/quietRestart');
(async () => {
  let t = 0, q = [], calm = false, n = 0; const step = async (k = 1) => { while (k--) { t += 5000; const w = q; q = []; for (const f of w) await f(); } };
  const r = createQuietRestart({ calm: () => calm, restart: () => { n++; }, clock: () => t, timer: (f) => { q.push(f); return {}; } });
  r.ask('nové modely'); r.ask('nové modely'); assert.equal(q.length, 1, 'jen jedno čekání'); await step(30); assert.equal(n, 0, 'uživatel je v okně');
  calm = true; await step(8); assert.equal(n, 0, 'minutu klidu ještě nemá'); calm = false; await step(1); calm = true; await step(12); assert.equal(n, 0, 'vrátil se → počítá se znovu'); await step(3); assert.equal(n, 1); await step(20); assert.equal(n, 1); assert.equal(q.length, 0);
  r.ask('x'); r.done(); await step(30); assert.equal(n, 1, 'jiný restart ho zruší');
  const bad = createQuietRestart({ calm: () => { throw new Error('okno zavřené'); }, restart: () => { n++; }, clock: () => t, timer: (f) => { q.push(f); return {}; } }); bad.ask('y'); await step(30); assert.equal(n, 1, 'neznámý stav = nerestartovat');
  console.log('quiet-restart OK');
})().catch((e) => { console.error('quiet-restart FAILED:', e.message); process.exit(1); });
