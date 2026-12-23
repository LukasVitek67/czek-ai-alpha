// Nástroje podle chatu (src/guard/toolgate.mjs): kdo programuje v Rustu, neplatí v každém kroku za 25 nástrojů Frameru.
//   node test/guard-toolgate.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { groupsFor, toolsOff, toolGate, GROUPS } from '../src/guard/toolgate.mjs';
const g = (t, x) => [...groupsFor(t, x)].sort().join();
assert.equal(g('oprav chybu v lib.rs, cargo check padá', { kind: 'bugfix' }), '', 'oprava kódu: jen základ');
assert.equal(g('oprav to tlačítko na webu', { kind: 'bugfix' }), 'web');
assert.equal(g('udělej appku na počasí', { kind: 'app', presetId: 'web-app' }), 'web');
assert.equal(g('pojď něco vymyslet', { kind: null }), 'web', 'nejasné zadání: web pro jistotu zapnutý');
assert.equal(g('udělej hru had', { kind: 'game', presetId: 'game-3d' }), 'game,web');
assert.equal(g('uprav můj projekt ve Frameru', { kind: null }), 'framer,web');
assert.equal(g('pokračuj', { have: ['game'], fresh: false }), 'game', 'co chat má, zůstává');
assert.equal(g('a teď k tomu landing page', { have: [], kind: 'web' }), 'web', 'další skupina se přidá');
assert.equal(g('napiš REST API v Go', { kind: 'backend' }), '');
const off = toolsOff(new Set(['web']), { bash: true, web_ai: true });
assert.equal(off.framer_exec, false); assert.equal(off.web_ai, true, 'výslovné zapnutí se nepřepíše'); assert.equal(off.design, undefined); assert.equal(off.bash, true); assert.equal(GROUPS.framer.tools.length, 28);
const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-gate-')), 'x', 'toolgate.json'); let gate = toolGate(f), m = {};
assert.deepEqual(gate.apply('s1', m, 'oprav padající test', { kind: 'bugfix' }), []); assert.equal(m.tools.design, false); assert.equal(m.tools.edit, undefined);
m = {}; assert.equal(gate.apply('s1', m, 'pokračuj', { fresh: false }), null); assert.equal(m.tools.design, false, 'pokračování nic nezapne');
gate = toolGate(f); m = {}; assert.deepEqual(gate.apply('s1', m, 'teď předělej vzhled'), ['web']); assert.equal(m.tools.design, undefined, 'po restartu ví, co chat má');
process.env.CZEK_TOOLGATE = '0'; m = {}; assert.equal(gate.apply('s2', m, 'x'), null); assert.equal(m.tools, undefined);
console.log('guard-toolgate OK');
