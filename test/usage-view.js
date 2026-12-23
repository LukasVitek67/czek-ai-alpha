// Přehled „Využití“ (src/usageView.js): dnešní dotazy podle poskytovatele, kdo má po limitu a zůstatek kreditu.
//   node test/usage-view.js
'use strict';
const assert = require('node:assert/strict');
const { usageView } = require('../src/usageView');
const now = 1e12, H = 36e5; // openrouter: 3 odpovědi, pak odmítnutí kvůli kvótě
const today = { calls: 65, models: [
  { key: 'openrouter/nvidia/ultra:free', calls: 40, ok: 3, tokens: 0, okAt: now - 2 * H, quotaAt: now - H },
  { key: 'kilo/nvidia/ultra:free', calls: 20, ok: 18, tokens: 900000 },
  { key: 'kilo/recursive/flint', calls: 4, ok: 1, tokens: 1000 },
  { key: 'zai/glm-4.7-flash', calls: 1, ok: 0, tokens: 0 },
] };
const snap = { balances: [{ id: 'venus', name: 'Venus API', remainingUsd: 0.58, limitUsd: 100 }, { id: 'x', name: 'X', remainingUsd: null }], models: [
  { model: 'openrouter/nvidia/ultra:free', provider: 'openrouter', classUntil: now + 5 * H }, { model: 'openrouter/b:free', provider: 'openrouter', pausedUntil: now + 3 * H },
  { model: 'z-kilo/nvidia/ultra:free', provider: 'kilo' }, { model: 'z-kilo/a', provider: 'kilo', pausedUntil: now + H },
  { model: 'zai/glm-4.7-flash', provider: 'zai', pausedUntil: now - 1 }, { model: 'gemini/x', provider: 'gemini' },
] };
const v = usageView(today, snap, (id) => id.toUpperCase(), now);
assert.deepEqual(v.rows.map((r) => [r.id, r.state]), [['kilo', 'ok'], ['openrouter', 'limit'], ['zai', 'silent']], 'fungující nahoře; kdo dnes nic nedělal, tu není');
assert.equal(v.rows[1].until, now + 3 * H, 'zpět, jakmile se uvolní první model'); assert.equal(v.ok, 22);
assert.deepEqual(v.rows[0].models, ['ultra', 'flint']); assert.equal(v.rows[0].until, null, 'jeden model v pauze není limit celého poskytovatele');
assert.equal(v.tokens, 901000); assert.deepEqual(v.money, [{ id: 'venus', name: 'Venus API', left: 0.58, of: 100 }]);
assert.deepEqual(usageView(null, null), { calls: 0, ok: 0, tokens: 0, rows: [], money: [] }, 'OmniRoute ještě neběží');
const q = (id, okAt, quotaAt) => usageView({ calls: 1, models: [{ key: id + '/m', calls: 1, ok: 1, okAt, quotaAt }] }, { models: [{ model: id + '/m', provider: id }] }, undefined, now).rows[0];
assert.deepEqual([q('openrouter', now - H, now).state, new Date(q('openrouter', now - H, now).until).getUTCHours()], ['limit', 0], 'naposledy odmítl kvůli kvótě → po limitu do půlnoci UTC');
assert.equal(new Date(q('gemini', 1, 2).until).getUTCHours(), 8); assert.equal(q('openrouter', now, now - H).state, 'ok', 'od té doby zase odpověděl'); assert.equal(q('zai', 1, 2).until, null);
console.log('usage-view OK');
