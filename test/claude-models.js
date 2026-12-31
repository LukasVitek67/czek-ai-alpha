// Modely Claude pro výběr (src/agents/claude.js): seznam programu + starší modely, které spustí celým jménem.   node test/claude-models.js
'use strict';
const assert = require('assert'), { withOlder, OLDER, FRESH } = require('../src/agents/claude'), M = (id, name) => ({ id, name, efforts: ['low'] }), names = (l) => l.map((m) => m.name);
const now = [M('opus', 'Opus 5.6'), M('fable', 'Fable 5.2'), M('sonnet', 'Sonnet 5.6'), M('haiku', 'Haiku 5.5')], all = withOlder(now, '2.1.358');
assert.deepStrictEqual(names(all), ['Opus 5.6', 'Fable 5.2', 'Sonnet 5.6', 'Haiku 5.5', 'Opus 5.5', 'Opus 5', 'Opus 4.8', 'Opus 4.7', 'Opus 4.6', 'Opus 4.5', 'Sonnet 5.5', 'Sonnet 5', 'Sonnet 4.6', 'Haiku 4.5']);
// starý program: co sám nabízí, není dvakrát, a co ještě nezná, nenabízí
const old = withOlder([M('sonnet', 'Sonnet 4.6'), M('claude-fable-5[1m]', 'Fable 5'), M('opus', 'Opus 4.8'), M('haiku', 'Haiku 4.5')], '2.1.183'); assert.deepStrictEqual(names(old), ['Sonnet 4.6', 'Fable 5', 'Opus 4.8', 'Haiku 4.5', 'Opus 4.7', 'Opus 4.6', 'Opus 4.5']);
assert.ok(!names(withOlder(now, '')).includes('Opus 5.5'), 'neznámá verze = jen to, co jde vždy'); assert.strictEqual(new Set(all.map((m) => m.id)).size, all.length); for (const [id, , , min] of OLDER) assert.ok(/^claude-(opus|sonnet|haiku)-\d(-\d)?$/.test(id) && /^(\d+\.\d+\.\d+)?$/.test(min), id); assert.match(FRESH, /^\d+\.\d+\.\d+$/);
console.log('claude-models OK');
