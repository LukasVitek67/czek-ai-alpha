// Stejný výstup nástroje, který má model v dotazu ještě celý, se neposílá podruhé (src/guard/same-output.mjs).
import assert from 'node:assert/strict';
import { SameOutput } from '../src/guard/same-output.mjs';
const text = Array.from({ length: 200 }, (_, i) => `${i + 1}: const x${i} = ${i};`).join('\n'), part = (tool, output, input = {}, extra = {}) => ({ type: 'tool', tool, state: { status: 'completed', input, output, ...extra } }), msg = (...parts) => ({ info: { role: 'assistant' }, parts });
const s = new SameOutput();
assert.equal(s.check('A', 'read', text), null, 'bez historie nic');
s.see('A', [msg(part('read', text, { filePath: 'src/a.js' }))]);
assert.match(s.check('A', 'read', text), /identical.*"read src\/a\.js"/);
assert.equal(s.check('A', 'read', text), null, 'podruhé celé'); assert.match(s.check('A', 'read', text), /identical/);
assert.equal(s.check('B', 'read', text), null, 'jiná relace'); assert.equal(s.check('A', 'read', text + '!'), null, 'změněný soubor');
assert.equal(s.check('A', 'edit', text), null); assert.equal(s.check('A', 'read', 'krátké'), null);
// dřívější výstup s poznámkou hlídače na konci
s.see('C', [msg(part('bash', text + '\n\n<system-reminder>\npozn.\n</system-reminder>', { command: 'cat a.js' }))]); assert.match(s.check('C', 'bash', text), /"bash cat a\.js"/);
s.see('D', [msg(part('bash', text + '\nještě něco'))]); assert.equal(s.check('D', 'bash', text), null, 'jen začátek není totéž');
// zkrácený nebo zahozený dřívější výstup se nepočítá
s.see('E', [msg(part('read', '[omitted]', { filePath: 'a.js' }))]); assert.equal(s.check('E', 'read', text), null);
s.see('F', [msg(part('read', text, {}, { time: { compacted: 1 } }))]); assert.equal(s.check('F', 'read', text), null);
console.log('guard-same-output OK');
