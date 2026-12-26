// Nástroje podle chatu (src/guard/toolgate.mjs): kdo programuje v Rustu, neplatí v každém kroku za 25 nástrojů Frameru.
//   node test/guard-toolgate.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { groupsFor, toolsOff, toolGate, GROUPS, webFolder, dropUnused, dropClaudeRules } from '../src/guard/toolgate.mjs';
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
// nejasné zadání: rozhodne složka (příkazový program × web × nová složka)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-gate-proj-')), W = (n) => { fs.mkdirSync(path.dirname(path.join(dir, n)), { recursive: true }); fs.writeFileSync(path.join(dir, n), 'x'); };
assert.equal(webFolder(dir), true, 'prázdná složka: web v ní teprve může vzniknout'); for (const n of ['package.json', 'README.md', 'src/cli.js', 'src/loans.js', 'test/cli.test.js', 'node_modules/x/index.html']) W(n);
assert.equal(webFolder(dir), false); assert.equal(g('udělej prosím issue docs/ISSUE-42.md', { dir }), ''); assert.equal(g('udělej prosím issue docs/ISSUE-42.md'), 'web', 'neznámá složka jako dřív'); assert.equal(g('a teď k tomu udělej web', { dir }), 'web'); assert.equal(g('udělej appku', { dir, kind: 'app' }), 'web', 'známý obor rozhoduje sám');
W('gui/index.html'); assert.equal(webFolder(dir), true); assert.equal(g('udělej prosím issue docs/ISSUE-42.md', { dir }), 'web'); assert.equal(webFolder(path.join(dir, 'neexistuje')), true);
assert.equal(toolsOff(new Set(), {}).browser_js, false); assert.equal(toolsOff(new Set(['web']), {}).browser_js, undefined); assert.equal(toolsOff(groupsFor('koukni do konzole prohlížeče', { kind: 'bugfix' }), {}).browser_js, undefined);
// po zkrácení historie: zpráva od OpenCode bez seznamu → doplní se, jen jednou a jen u známého chatu
gate = toolGate(f); m = {}; assert.equal(gate.keep('s1', m), true); assert.deepEqual([m.tools.framer_exec, m.tools.web_ai, m.tools.design, m.tools.edit], [false, false, undefined, undefined]);
assert.equal(gate.keep('s1', m), false); m = {}; assert.equal(gate.keep('neznamy', m), false); assert.equal(m.tools, undefined); m = { tools: { bash: false } }; assert.equal(gate.keep('s1', m), true); assert.equal(m.tools.bash, false, 'co zpráva vypnula, zůstává');
// Framer se vezme, když ho nové zadání nezmiňuje a model ho nepoužil
m = {}; gate.apply('s3', m, 'uprav můj Framer web', { fresh: true, kind: 'web' }); assert.equal(m.tools.framer_exec, undefined);
m = {}; gate.apply('s3', m, 'pokračuj', { fresh: false }); assert.equal(m.tools.framer_exec, undefined, 'pokračování nic nebere'); gate.used('s3', 'framer_exec');
m = {}; gate.apply('s3', m, 'oprav padající test', { fresh: true, kind: 'bugfix' }); assert.equal(m.tools.framer_exec, undefined, 'používá se → zůstává');
m = {}; assert.deepEqual(gate.apply('s3', m, 'oprav další test', { fresh: true, kind: 'bugfix' }), ['web']); assert.equal(m.tools.framer_exec, false); assert.deepEqual(toolGate(f).groups('s3'), ['web']);
const sys = 'A\n\nFor CSS or responsive work, use css_inspect to read x.\nB\n<mcp_instructions>\n  <server name="framer">\n    x\n  </server>\n</mcp_instructions>\nC';
assert.equal(dropUnused(sys, ['web']), 'A\n\nFor CSS or responsive work, use css_inspect to read x.\nB\nC'); assert.equal(dropUnused(sys, []), 'A\nB\nC'); assert.equal(dropUnused(sys, ['framer', 'web']), sys); assert.equal(dropUnused(sys, null), sys);
const h = path.join('X:', 'u'), own = 'Instructions from: ' + path.join(h, '.claude', 'CLAUDE.md') + '\n# moje\nx', pr = 'Instructions from: ' + path.join(h, 'p', 'CLAUDE.md') + '\n# projekt';
assert.equal(dropClaudeRules(`A\n${own}\n${pr}\nB`, h), `A\n${pr}\nB`, 'jen osobní pravidla, projekt zůstane'); assert.equal(dropClaudeRules(`A\n${pr}`, h), `A\n${pr}`); assert.equal(dropClaudeRules(`A\n${own}\nB`, h), `A\n${own}\nB`, 'neznámý konec → nic nemazat');
process.env.CZEK_TOOLGATE = '0'; m = {}; assert.equal(gate.apply('s2', m, 'x'), null); assert.equal(m.tools, undefined);
console.log('guard-toolgate OK');
