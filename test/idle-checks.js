// Kontroly na pozadí jen při práci (src/idleChecks.js).   node test/idle-checks.js
'use strict';
const assert = require('assert/strict'), { createIdleChecks, spare } = require('../src/idleChecks');
let t = Date.parse('2026-12-31T08:00:00Z'), saves = 0; const M = 60000, H = 60 * M, store = {}, c = createIdleChecks({ store, save: () => saves++, clock: () => t });
assert.equal(c.boot(), true, 'první start: zkontrolovat'); c.probed();
// den bez modelů zdarma: 48 půlhodinových kol, žádné volání
let rounds = 0, keys = 0; t += 40 * M; for (let i = 0; i < 48; i++) { if (c.round()) rounds++; t += 30 * M; } assert.equal(rounds, 0);
t += 25 * H; assert.equal(c.boot(), false, 'po 2 dnech bez použití ani po startu'); assert.equal(c.keys(), false);
// uživatel začne pracovat → jedna kontrola hned, pak normální kola
assert.equal(c.used(), true); c.probed(); t += M; assert.equal(c.used(), false); t += 20 * M; assert.equal(c.round(), true); assert.equal(c.boot(), true);
for (let i = 0; i < 48; i++) { c.used(); if (c.keys()) { keys++; c.keysTested(); } t += 30 * M; } assert.equal(keys, 4, 'klíče 4× za den práce místo 48×'); assert.ok(saves < 80);
const s2 = createIdleChecks({ store: JSON.parse(JSON.stringify(store)), clock: () => t }); assert.equal(s2.boot(), true, 'přežije restart'); assert.equal(s2.keys(), false);
assert.equal(spare(null), false); assert.equal(spare({ reqOf: 50, low: false, out: false }), true); assert.equal(spare({ reqOf: 10000 }), false); assert.equal(spare({ reqOf: 500, low: true }), true);
console.log('idle-checks OK');
