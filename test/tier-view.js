// Přehled tierů ve Využití (src/tierView.js): minulý → aktuální → další, proč minulý skončil, stav každého modelu, paměť přes restart,
// doplnění ze záznamu volání a kdy je tier tak slabý, že příští zprávu vezme volný model přímo v OpenCode.
//   node test/tier-view.js
'use strict';
const assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path');
const { tierHistory, tierView, seed, split, why } = require('../src/tierView');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-tierview-')), file = path.join(dir, 'tier-history.json'), T0 = Date.parse('2026-12-26T00:00:00Z');
const call = (n, model, o = {}) => ({ kind: 'agent', t: new Date(T0 + n * 60000).toISOString(), combo: 'zdarma-max', totalMs: 4000, ttftMs: 3000, upstream: { status: 200, model }, ...o });
(async () => {
  const h = tierHistory({ file, delay: 0 }); assert.ok(h.empty);
  h.record(call(0, 'gemini/gemini-3-flash')); h.record(call(1, 'gemini/gemini-3-flash'));
  h.record(call(2, 'z-kilo/glyph', { runners: [{ model: 'gemini/gemini-3-flash', why: 'HTTP 429 cooling down' }] }));
  h.record(call(3, 'czek-ai/shrnuti')); h.record(call(3, 'x/y', { kind: 'bez nástrojů' })); h.record(call(3, 'x/y', { combo: 'glm-5-3' })); h.record(call(3, 'x/y', { error: 'pád' })); h.record(call(3, 'x/y', { upstream: { status: 503, model: 'x/y' } }));
  assert.deepEqual(h.of('max').map((p) => [p.model, p.steps, p.left || null]), [['z-kilo/glyph', 1, null], ['gemini/gemini-3-flash', 2, 'limit']], 'jen skutečné odpovědi tieru; kroky téhož modelu jsou jeden záznam');
  assert.deepEqual([why('HTTP 404 no longer available'), why('prompt is longer than the free tier'), why('bad gateway'), why('')], ['gone', 'big', 'error', null]);
  assert.deepEqual(split('z-kilo/stealth/glyph-cluster'), { provider: 'kilo', id: 'stealth/glyph-cluster' });
  h.write(); assert.equal(tierHistory({ file }).of('max').length, 2, 'po restartu je historie zpátky');

  const M = (ref) => ({ ref, ...split(ref) }), until = T0 + 3600e3, st = { 'zai/glm': { state: 'silent' }, 'groq/oss': { state: 'limit', until } };
  const base = { tiers: [{ id: 'max', name: 'Max', desc: '', models: ['z-kilo/glyph', 'zai/glm', 'gemini/gemini-3-flash', 'groq/oss', 'mistral/codestral-2508'].map(M) }, { id: 'high', name: 'Code', desc: '', models: [M('zai/glm')] }], history: h, stateOf: (m) => st[m.ref] || { state: 'ready' }, now: T0 };
  let [v, code] = tierView(base);
  assert.deepEqual([v.prev.ref, v.prev.left, v.now.ref, v.now.live, v.next.ref, v.ready, v.total], ['gemini/gemini-3-flash', 'limit', 'z-kilo/glyph', null, 'gemini/gemini-3-flash', 3, 5]);
  assert.deepEqual(v.models.map((m) => m.state), ['now', 'silent', 'ready', 'limit', 'ready']); assert.equal(v.models[3].until, until); assert.equal(v.models[4].model, 'Codestral');
  assert.deepEqual([code.prev, code.now, code.next, code.ready], [null, null, null, 0], 'nepoužitý tier bez jediného připraveného modelu');
  [v] = tierView({ ...base, nextOf: () => 'mistral/codestral-2508', backup: (t) => (t.id === 'max' ? ['opencode/big-pickle'] : []) });
  assert.equal(v.next.ref, 'mistral/codestral-2508'); assert.equal(v.models[4].next, true); assert.deepEqual(v.backup.map((m) => [m.ref, m.state]), [['opencode/big-pickle', 'backup']]);
  [v] = tierView({ ...base, queueOf: (t, now) => [now, 'mistral/codestral-2508', 'mistral/codestral-2508', 'gemini/gemini-3-flash'] }); assert.deepEqual(v.queue.map((m) => m.model), ['Codestral', v.models[2].model], 'fronta v pořadí, bez aktuálního a bez opakování'); assert.ok(v.queue.length <= 5);
  const run = (winner, state) => [{ combo: 'zdarma-max', t: T0, winner, runners: [{ model: 'zai/glm', state: 'vypadl' }, { model: 'mistral/codestral-2508', state }] }];
  [v] = tierView({ ...base, active: run(null, 'čeká') }); assert.deepEqual([v.now.ref, v.now.live, v.prev.ref], ['mistral/codestral-2508', 'waits', 'z-kilo/glyph'], 'běžící závod: na koho se čeká');
  [v] = tierView({ ...base, active: run('zai/glm') }); assert.deepEqual([v.now.ref, v.now.live], ['zai/glm', 'writes']);
  [, code] = tierView({ ...base, active: [{ combo: 'zdarma-high', kind: 'bez nástrojů', t: T0, winner: 'zai/glm', runners: [] }] });
  assert.equal(code.now, null, 'volání na pozadí bez nástrojů (titulek chatu) nepřepíná živý stav tieru');

  const calls = path.join(dir, 'calls'); fs.mkdirSync(calls); fs.writeFileSync(path.join(calls, '2026-12-25.jsonl'), JSON.stringify(call(0, 'a/b')) + '\n{useknuto\n'); fs.writeFileSync(path.join(calls, '2026-12-25.msgs.jsonl'), 'x');
  const s = tierHistory(); assert.equal(await seed(s, calls), 1); assert.equal(s.of('max')[0].model, 'a/b'); assert.equal(await seed(s, calls), 0, 'jen do prázdné historie'); assert.equal(await seed(tierHistory(), path.join(dir, 'neni')), 0);

  const w = tierHistory(), slow = { kind: 'agent', combo: 'zdarma-max', ttftMs: 25000, upstream: { status: 200 } }, t = 1e12;
  w.pace(slow, t); w.pace(slow, t); assert.equal(w.weak('zdarma-max', t), false); w.pace({ ...slow, ttftMs: null, error: 'nikdo' }, t); assert.equal(w.weak('zdarma-max', t), true, '3× za sebou nestíhal');
  assert.equal(w.weak('zdarma-max', t + 7 * 60000), false, 'po chvíli dostane zase šanci'); assert.equal(w.weak('zdarma-high', t), false); w.pace({ ...slow, ttftMs: 2000 }, t); assert.equal(w.weak('zdarma-max', t), false);
  fs.rmSync(dir, { recursive: true, force: true }); console.log('tier-view OK');
})().catch((e) => { console.error(e); process.exit(1); });
