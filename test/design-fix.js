// Opravy parametrů pro FigCraft (src/designFix.js): zápisy, které modely opravdu posílaly (historie 10.–19. 12. 2026).
//   node test/design-fix.js
'use strict';
const assert = require('assert');
const f = require('../src/designFix');
const eq = (a, b, m) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b, m);
eq(f.props({ layout: { mode: 'vertical', gap: 20, padding: 64 } }), { gap: 20, padding: 64, layout: 'vertical' }, 'layout s gap a padding uvnitř');
eq(f.props({ layout: 'row', alignItems: 'center', justifyContent: 'space-between' }), { layout: 'horizontal', crossAlign: 'center', mainAlign: 'spaceBetween' }, 'názvy z CSS');
eq(f.props({ fill: { r: 255, g: 0, b: 0 }, stroke: { r: 0, g: 0.5, b: 1, a: 0.5 } }), { fill: '#ff0000', stroke: '#0080ff80' }, 'barva 0–255 i 0–1');
eq(f.props({ fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }] }), { fills: ['#ffffff'] }, 'výplň z Figma API');
eq(f.props({ padding: [10, 20], clipsContent: true }), { padding: [10, 20, 10, 20], clip: true });
eq(f.step({ command: 'node.set', ids: ['skills'], props: { fill: '#fff' } }, 0, new Map([['skills', 7]]), new Set()), { command: 'node.set', params: { ids: [7], props: { fill: '#fff' } } }, 'parametry vedle params + jméno z minulé dávky');
eq(f.step({ command: 'node.create', as: 'a', params: '{"type":"TEXT","parent":"card","text":"x","fontSize":20}' }, 0, new Map(), new Set(['card'])), { command: 'node.create', params: { type: 'text', parent: { $ref: 'card' }, text: 'x', props: { fontSize: 20 } }, as: 'a' });
eq(f.params('node.create', { type: 'frame', children: [{ text: 'A', color: '#111', parent: 3 }] }).children, [{ text: 'A', props: { textFills: '#111' }, type: 'text' }]);
eq(f.params('node.set', { ids: '12', fill: '#000' }), { ids: [12], props: { fill: '#000' } });
assert.throws(() => f.step({ params: {} }, 2, new Map(), new Set()), /step 3/);
assert(f.closest('document.deleteLayersByIds', ['page.delete', 'edit.delete', 'view.zoomIn']).includes('edit.delete'));
assert(f.closest('document.newFromTemplate', ['file.newFromTemplate', 'edit.delete'])[0] === 'file.newFromTemplate');
console.log('test/design-fix.js: OK');
