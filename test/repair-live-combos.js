'use strict';
const assert = require('node:assert/strict');
const { plan } = require('../tools/repair-live-combos');
const openrouter = 'openrouter/nvidia/nemotron-3-ultra-550b-a55b:free';
const nvidia = 'nvidia/nvidia/nemotron-3-ultra-550b-a55b';
const stale = 'gemini/gemini-3.6-flash';
const limited = 'gemini/gemini-3.1-flash-lite';
const rows = new Map([
  [openrouter, { result: 'ready' }],
  [nvidia, { result: 'timeout' }],
  [stale, { result: 'gone' }],
  [limited, { result: 'limited' }],
]);
const combo = (name, description, models) => ({ name, description, models, strategy: 'lkgp' });
const catalog = [openrouter, limited].map((id) => ({ id, capabilities: { tool_calling: true } }));
const changes = plan([
  combo('nemotron-3-ultra-550b', 'zdarma-united', [nvidia]),
  combo('gemini-3-6-flash', 'zdarma-united', [stale]),
  combo('zdarma-max', 'zdarma-tier', [stale, limited]),
  combo('my-custom', '', [stale]),
], catalog, rows);
assert.equal(changes.length, 3);
assert.deepEqual(changes[0].models, [openrouter, nvidia]);
assert.equal(changes[0].strategy, 'priority');
assert.equal(changes[1].isHidden, true);
assert.deepEqual(changes[2].models, [openrouter, limited]);
assert.ok(!changes.some((c) => c.item.name === 'my-custom'));
console.log('repair-live-combos OK');
