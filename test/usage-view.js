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
// Volání mimo OmniRoute (start, vlastní směrování): počítají se, přes OmniRoute se nepočítají dvakrát.
const { withDirect } = require('../src/usageView'), { Usage } = require('../src/usage'), u = new Usage(null);
const rec = (o) => u.record({ provider: 'kilo', providerName: 'Kilo', model: 'kilo/glyph', ok: true, usage: { prompt_tokens: 100, completion_tokens: 20 }, ...o });
rec({ direct: true }); rec({ direct: true, ok: false, kind: 'quota', usage: null }); rec({}); // poslední šlo přes OmniRoute, je v jeho záznamech
const w = usageView(withDirect(null, u.direct()), null);
assert.deepEqual([w.calls, w.ok, w.tokens, w.rows.map((r) => r.id)], [2, 1, 120, ['kilo']]);
assert.deepEqual(withDirect({ calls: 3, models: [{ key: 'kilo/glyph', calls: 3, ok: 3, tokens: 5 }] }, u.direct()).models.map((m) => [m.calls, m.ok, m.tokens]), [[5, 4, 125]]);
assert.equal(withDirect(null, []), null);
console.log('usage-view OK');
