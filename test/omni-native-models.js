// Modely, které klíč umí, ale OmniRoute je ve svém krátkém seznamu (importFreeModelsOnly) nemá: czek-ai je zapíše jako
// vlastní a dá do pořadí. Bez toho odmítal „not available in the active live catalog“ (Gemini 4 Helium, Codestral…).
//   node test/omni-native-models.js
'use strict';
const assert = require('node:assert/strict');
const { OmniRoute, nativeCatalogIndex, catalogSupportsNative, missingNative } = require('../src/omniroute');
const m = (provider, id, x = {}) => ({ provider, id, usable: true, tools: true, ...x });
const models = [m('gemini', 'gemini-3.1-flash-lite'), m('gemini', 'gemini-4-helium', { context: 1048576 }), m('gemini', 'gemini-placeny', { usable: false }), m('gemini', 'gemini-bez-nastroju', { tools: false }), m('gemini', 'gemini-nezmereny'), m('gemini', 'gemini-vybrany'), m('mistral', 'codestral-2508'), m('opencode', 'x-free')];
const live = () => nativeCatalogIndex({ data: [{ id: 'gemini/gemini-3.1-flash-lite' }, { id: 'opencode-zen/jiny' }] }, new Set(['gemini', 'mistral', 'opencode-zen']));
const want = new Map([['gemini', { prov: { p: { id: 'gemini' } }, ref: 'gemini', native: 'gemini' }], ['mistral', { prov: { p: { id: 'mistral' } }, ref: 'mistral', native: 'mistral' }], ['opencode', { prov: { p: { id: 'opencode' } }, ref: 'opencode-zen', native: 'opencode-zen' }]]);
(async () => {
  const eng = new OmniRoute({ dataDir: require('node:os').tmpdir(), log: () => {} }); eng.dashboard = 'http://127.0.0.1:1';
  const posts = []; let refuse = false;
  eng.api = async (method, path, body) => { if (method === 'GET') return { models: [] }; if (refuse) throw new Error('odmítnuto'); posts.push(body); return {}; };
  let index = live();
  assert.equal(catalogSupportsNative(index, 'gemini', 'gemini/gemini-4-helium'), false, 'před opravou je model vyřazený');
  refuse = true; await eng.addMissingNative(index, want, models);
  assert.equal(catalogSupportsNative(index, 'gemini', 'gemini/gemini-4-helium'), false, 'co se nezapsalo, se nenabízí');
  refuse = false; await eng.addMissingNative(index, want, models);
  assert.deepEqual(posts.map((b) => [b.provider, b.modelId, b.max_output_tokens]), [['gemini', 'gemini-4-helium', 65536]], 'jen použitelný chybějící model; poskytovatel bez seznamu (mistral) a Zen beze změny');
  assert.equal(catalogSupportsNative(index, 'gemini', 'gemini/gemini-4-helium'), true);
  index = live(); await eng.addMissingNative(index, want, models);
  assert.equal(posts.length, 1, 'podruhé se nic neposílá'); assert.equal(catalogSupportsNative(index, 'gemini', 'gemini/gemini-4-helium'), true, 'ale model zůstává nabízený');
  process.env.CZEK_NATIVE_MODELS = '0'; index = live(); await eng.addMissingNative(index, want, models); assert.equal(catalogSupportsNative(index, 'gemini', 'gemini/gemini-4-helium'), false, 'vypínač');
  assert.equal(missingNative(new Set(), 'mistral', 'mistral', models)[0].maxLen, 16384);
  assert.deepEqual(missingNative(new Set(['gemini/gemini-3.1-flash-lite']), 'gemini', 'gemini', models, new Set(['gemini/gemini-vybrany'])).map((x) => x.id), ['gemini-4-helium', 'gemini-vybrany'], 'neměřený model jen na přání uživatele');
  console.log('omni-native-models OK');
})().catch((e) => { console.error(e); process.exit(1); });
