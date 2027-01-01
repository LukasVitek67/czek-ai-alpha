// Volání jedno po druhém (src/serial.js).   node test/serial.js
'use strict';
const assert = require('assert'), { serial } = require('../src/serial'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  // starší pomalý zápis nesmí přepsat novější: takhle se ztrácel právě stažený místní model
  let stav = 'bez modelu', soubor = ''; const zapis = async (ms) => { const s = stav; await wait(ms); soubor = s; return s; };
  const a0 = zapis(60); stav = 's modelem'; await Promise.all([a0, zapis(5)]); assert.strictEqual(soubor, 'bez modelu', 'bez řazení se novější ztratí');
  stav = 'bez modelu'; const z = serial(zapis), a = z(60); await wait(5); stav = 's modelem'; const b = z(5); assert.deepStrictEqual(await Promise.all([a, b]), ['bez modelu', 's modelem']); assert.strictEqual(soubor, 's modelem');
  // chyba se vrátí jen tomu, kdo volal, a další volání běží; zaseklé volání ostatní nedrží
  let n = 0; const f = serial(async (x) => { n++; if (x === 'chyba') throw new Error('x'); if (x === 'visí') await new Promise(() => {}); return x; }, { maxMs: 80 });
  const e = f('chyba'), ok = f('dál'); await assert.rejects(e); assert.strictEqual(await ok, 'dál'); f('visí'); const t = Date.now(); assert.strictEqual(await f('po zaseklém'), 'po zaseklém'); assert.ok(Date.now() - t >= 60 && Date.now() - t < 1500); assert.strictEqual(n, 4);
  const poradi = []; const g = serial(async (x) => { await wait(10 - x); poradi.push(x); }); await Promise.all([1, 2, 3, 4].map((x) => g(x))); assert.deepStrictEqual(poradi, [1, 2, 3, 4]);
  console.log('serial OK');
})().catch((e) => { console.error(e); process.exit(1); });
