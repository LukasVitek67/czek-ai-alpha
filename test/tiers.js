// Test tierlistů: kontext modelů a tierlistu (automaticky / vlastní), zařazení podle síly.
'use strict';
// Pevná data měření (src/model-evidence.json se mění týdenním přeměřením a test by pak blokoval jeho commit – 25. 11. se to stalo).
process.env.CZEK_EVIDENCE_FILE = require('path').join(__dirname, 'fixtures', 'model-evidence-tiers.json');
const fixtureTime = Date.parse('2026-12-07T12:00:00Z');
function withFixtureClock(fn, clock = () => fixtureTime) {
  const previous = Date.now;
  try { Date.now = clock; return fn(); }
  finally { Date.now = previous; }
}
const assert = require('assert');
const t = withFixtureClock(() => {
  const tiers = require('../src/tiers');
  tiers.classify({ id: 'glyph-cluster' }); // warm the real cached matcher under the fixture clock
  return tiers;
});
const { providerBlock } = require('../src/opencode');

// známý kontext: údaj poskytovatele má přednost, jinak podle rodiny, jinak null
assert.equal(t.knownContext({ id: 'x', context: 8192 }), 8192);
assert.equal(t.knownContext({ id: 'gemini-2.5-flash' }), 1048576);
assert.equal(t.knownContext({ id: 'openai-fast' }), 131072);
assert.equal(t.knownContext({ id: 'moonshotai/kimi-k2-instruct' }), 262144);
assert.equal(t.knownContext({ id: 'codestral-latest' }), 256000);
assert.equal(t.knownContext({ id: 'neznamy-model' }), null);

// kontext tierlistu = medián známých (ne minimum), meze 16k–96k (strop kvůli compaction), bez údajů 32k
const models = [
  { key: 'a', id: 'gpt-oss-120b', usable: true, context: 131072 },
  { key: 'b', id: 'small', usable: true, context: 8192 },
  { key: 'c', id: 'gemini-2.5-pro', usable: true },
  { key: 'd', id: 'neznamy', usable: true },
];
assert.equal(t.tierContext(['a', 'b', 'c'], models), 96000, 'jeden malý model nestáhne celý tierlist; strop 96k');
assert.equal(t.tierContext(['e'], [{ key: 'e', id: 'x', context: 65536 }]), 65536, 'pod stropem medián beze změny');
assert.equal(t.tierContext(['d'], models), 32000);
assert.equal(t.tierContext(['b'], models), 16000, 'spodní mez');

// výchozí automaticky, vlastní hodnota z editoru přebije, neplatná = automaticky
const reg = { autoOrder: (ms) => ms.filter((m) => m.usable && m.tools !== false), isUncensored: () => false };
const s = { tiers: t.sanitize({ 'c-x': { name: 'X', models: ['a', 'b', 'c'] }, max: { context: 50000 }, high: { context: 'abc' }, mid: { context: 999 } }) };
assert.equal(s.tiers.max.context, 50000);
assert.ok(!('context' in s.tiers.high) && !('context' in s.tiers.mid), 'neplatné hodnoty se zahodí');
const ov = t.overview(models, s, reg);
const x = ov.find((o) => o.id === 'c-x');
assert.equal(x.context, 96000); assert.equal(x.contextAuto, 96000); assert.equal(x.contextOverride, null);
const max = ov.find((o) => o.id === 'max');
assert.equal(max.context, 50000, 'vlastní limit'); assert.ok(max.auto, 'vlastní limit nemění automatické modely');

// a do OpenCode se zapíše
const block = providerBlock(4545, models, { tiers: ov, onlyTiers: true });
assert.equal(block.models['c-x'].limit.context, 96000);
assert.equal(t.overview(models, { tiers: t.sanitize({ max: { context: 262144 } }) }, reg).find((o) => o.id === 'max').context, 262144, 'ruční hodnota strop nemá');
assert.equal(block.models.max.limit.context, 50000);
assert.ok(!('a' in block.models), 'jen tierlisty');

// Max s reálnými názvy z NVIDIA: řadí se podle Arena.ai Elo + preferovaných rodin (DeepSeek V4.1 1474 > Kimi K2.6 1438
// > Nemotron 3 Ultra 1426+15 PROVEN > GPT-OSS 120B 1360), GLM Flash patří do High.
withFixtureClock(() => {
  const { ModelRegistry } = require('../src/agent');
  const settings = { favorites: [], preferFamilies: ['kimi', 'deepseek-v4', 'glm'], tiers: {} };
  const reg = new ModelRegistry(() => settings);
  const nv = ['openai/gpt-oss-120b', 'deepseek-ai/deepseek-v4.1-flash', 'z-ai/glm-5.3-flash', 'moonshotai/kimi-k2.6', 'nvidia/nemotron-3-ultra-550b-a55b']
    .map((id) => ({ key: `nvidia/${id}`, id, provider: 'nvidia', usable: true, tools: true }));
  const maxOrder = t.order('max', nv, settings, reg).map((m) => m.id);
  assert.equal(maxOrder[0], 'deepseek-ai/deepseek-v4.1-flash', maxOrder.join(','));
  assert.equal(maxOrder[1], 'moonshotai/kimi-k2.6', maxOrder.join(','));
  assert.equal(maxOrder[2], 'nvidia/nemotron-3-ultra-550b-a55b', maxOrder.join(','));
  // A display label may mention a measured sibling without proving this model ID.
  const measuredAlias = { ...nv.at(-1), id: 'nvidia/nemotron-3-ultra-550b', key: 'nvidia/nvidia/nemotron-3-ultra-550b' };
  const unknownPreview = { id: 'nvidia/unknown-preview', key: 'nvidia/nvidia/unknown-preview',
    name: 'nemotron-3-ultra-550b-a55b Preview', provider: 'nvidia', usable: true, tools: true };
  const unmeasuredSibling = { id: 'nvidia/nemotron-3-ultra-550b-preview', key: 'nvidia/nvidia/nemotron-3-ultra-550b-preview',
    provider: 'nvidia', usable: true, tools: true };
  const provenOrder = reg.autoOrder([unknownPreview, unmeasuredSibling, measuredAlias]);
  assert.deepStrictEqual(provenOrder.map((m) => m.id), [measuredAlias.id, unmeasuredSibling.id, unknownPreview.id],
    'only a measured model ID or canonical alias gets the +15 PROVEN boost');
  assert.ok(!maxOrder.slice(0, 4).includes('z-ai/glm-5.3-flash'), 'GLM Flash není v Max');
  assert.equal(t.classify({ id: 'z-ai/glm-5.3-flash' }), 'high');
  // Kimi K3.1 Pro (Arena ~1486 Elo + preferFamilies[0]) vede před DeepSeek V4.1 i Kimi K2.6
  const k31 = { key: 'nvidia/moonshotai/kimi-k3.1-pro', id: 'moonshotai/kimi-k3.1-pro', provider: 'nvidia', usable: true, tools: true, context: 1048576 };
  const max2 = t.order('max', [...nv, k31], settings, reg).map((m) => m.id);
  assert.equal(max2[0], 'moonshotai/kimi-k3.1-pro', max2.join(','));
  assert.equal(max2[1], 'deepseek-ai/deepseek-v4.1-flash', max2.join(','));
  assert.equal(max2[2], 'moonshotai/kimi-k2.6', max2.join(','));
  // slabší starší modely, které podle usage.json nesly nejvíc práce v High, patří do Mid
  for (const id of ['Meta-Llama-3_3-70B-Instruct', 'meta/llama-3.3-70b-instruct', 'codestral-2508', 'codestral-latest', 'Qwen2.5-VL-72B-Instruct', 'meta-llama/llama-4-maverick', 'mixtral-8x22b'])
    assert.equal(t.classify({ id }), 'mid', id);
  for (const [id, tier] of [['meta/llama-3.1-405b-instruct', 'max'], ['nvidia/llama-3.1-nemotron-ultra-253b-v1', 'max'], ['z-ai/glm-5.3-flash', 'high'], ['nvidia/nemotron-3.5-super-vl', 'high'], ['gemini-3-flash-preview', 'max'], ['gemini-3.6-flash', 'max'], ['gemini-3.1-flash-lite', 'low'], ['minimaxai/minimax-m3.1-flash', 'high'], ['llama-3.1-8b-instant', 'low']])
    assert.equal(t.classify({ id }), tier, id);
  // modely nových free routerů (8. 11. 2026) a oprava „7b“ uvnitř čísla
  for (const [id, tier] of [
    ['qwen3.8-27b', 'mid'], ['Qwen3.6-27B', 'mid'], ['qwen2.5-coder-7b', 'low'], ['llama-3.1-8b-instruct', 'low'], ['gemma3-270m:free', 'low'],
    ['poolside/laguna-xs.2', 'low'], ['nvidia/nemotron-3-ultra-550b-a55b', 'max'], ['nvidia/nemotron-3-super-120b-a12b', 'high'],
    ['deepseek/deepseek-v4.1-flash-free', 'max'], ['z-ai/glm-5.3-flash-free', 'high'], ['minimax-m3.1-flash:free', 'high'], ['kimi-k2.7-code', 'max'],
    ['mistralai/devstral-medium', 'max'], ['novita/inclusionai/ling-3.0-tiny', 'low'],
  ]) assert.equal(t.classify({ id }), tier, id);
  const nvProv = require('../src/providers').PROVIDERS.find((p) => p.id === 'nvidia');
  assert.ok(nvProv.extraModels.some((m) => m.id === 'moonshotai/kimi-k3.1-pro'), 'NVIDIA nabízí Kimi K3.1 Pro');
});
console.log('tiers OK');

// změřené free modely (bugfix benchmark 8. 11.) patří do Max a mají přednost před neověřenými
withFixtureClock(() => {
  assert.equal(t.classify({ id: 'stealth/glyph-cluster' }), 'max');
  assert.equal(t.classify({ id: 'reflection/beam-free' }), 'max');
  const { scoreModel } = require('../src/providers');
  assert.ok(scoreModel({ id: 'stealth/glyph-cluster', tools: true }) > scoreModel({ id: 'some/unknown-model', tools: true }), 'ověřený model před neověřeným');

  // Sjednocení stejných modelů napříč poskytovateli + držení jednoho poskytovatele do vyčerpání kreditu
  const { ModelRegistry } = require('../src/agent');
  const reg2 = new ModelRegistry(() => ({ favorites: ['nvidia/moonshotai/kimi-k3.1-pro'], preferFamilies: ['kimi'] }));
  const sample = [
    { key: 'nvidia/moonshotai/kimi-k3.1-pro', id: 'moonshotai/kimi-k3.1-pro', provider: 'nvidia', providerName: 'NVIDIA', usable: true, tools: true },
    { key: 'huggingface/moonshotai/Kimi-K3', id: 'moonshotai/Kimi-K3', provider: 'huggingface', providerName: 'Hugging Face', usable: true, tools: true },
    { key: 'novita/moonshotai/kimi-k3.1-pro', id: 'moonshotai/kimi-k3.1-pro', provider: 'novita', providerName: 'Novita', usable: false, tools: true },
  ];
  const united = t.uniteModels(sample, { favorites: ['nvidia/moonshotai/kimi-k3.1-pro'] }, reg2);
  assert.equal(united.length, 1);
  assert.equal(united[0].slug, 'kimi-k3');
  assert.deepEqual(united[0].providers, ['NVIDIA', 'Hugging Face']);
  assert.deepEqual(united[0].lockedProviders.map((p) => p.id), ['novita']);
  // Drží se připnutého poskytovatele, dokud má kredit/limit; po vyčerpání přepne na dalšího se stejným modelem
  reg2.noteUnitedSuccess('huggingface/moonshotai/Kimi-K3');
  assert.equal(reg2.unitedOrder('kimi-k3', sample)[0].key, 'huggingface/moonshotai/Kimi-K3');
  reg2.cool('huggingface/moonshotai/Kimi-K3', 60000, 'vyčerpaná kvóta');
  assert.equal(reg2.unitedOrder('kimi-k3', sample)[0].key, 'nvidia/moonshotai/kimi-k3.1-pro');
  console.log('tiers proven OK');
});

// Display labels are descriptive, not a way to inherit another ID's benchmark.
withFixtureClock(() => {
  const { ModelRegistry } = require('../src/agent');
  const { scoreModel } = require('../src/providers');
  const settings = { favorites: [], preferFamilies: [], tiers: {} };
  const registry = new ModelRegistry(() => settings);
  const model = (id, name = '') => ({ id, name, key: 'test-provider/' + id, provider: 'test-provider', tools: true, usable: true });
  const preview = model('vendor/demo-1b', 'glyph-cluster Preview');
  const specialist = model('mistralai/devstral-medium');
  const models = [preview, specialist];
  const route = t.routeAuto([{ role: 'user', content: 'Vysvětli rozdíl.' }], true, 500);
  assert.strictEqual(route, 'max');
  // Genuine measured IDs, documented aliases and explicit manual routing still work.
  const compared = (a, b) => scoreModel(model(a)) - scoreModel(model(b));
  assert.strictEqual(compared('vendor/glyph-cluster:free', 'vendor/glyph-cluster-preview:free'), 15);
  assert.strictEqual(compared('nvidia/nemotron-3-ultra-550b:free', 'nvidia/nemotron-3-ultra-550b-preview:free'), 15);
  assert.strictEqual(t.classify(model('vendor/glyph-cluster:free', 'Preview')), 'max');
  const manual = { tiers: { max: { models: [preview.key, specialist.key] } } };
  assert.deepStrictEqual(t.order(route, models, manual, registry).map((m) => m.key), [preview.key, specialist.key]);
  // The canonical grouping heuristic remains distinct from benchmark identity.
  const united = (id) => t.uniteModels([model(id)], settings, registry)[0];
  assert.strictEqual(united('mistralai/devstral').strength, 'max');
  assert.strictEqual(united('vendor/glyph-cluster:free').strength, 'max');
  const unitedPreview = united('vendor/glyph-cluster-preview');
  assert.strictEqual(unitedPreview.slug, 'glyph-cluster');
  assert.deepStrictEqual({
    tier: t.classify(preview),
    scoreBonus: scoreModel(preview) - scoreModel({ ...preview, name: 'Preview' }),
    automatic: t.order(route, models, settings, registry).map((m) => [m.id, m.tier]),
    unitedTier: unitedPreview.strength,
  }, {
    tier: 'low',
    scoreBonus: 0,
    automatic: [[specialist.id, 'max'], [preview.id, 'low']],
    unitedTier: 'mid',
  }, 'display labels and grouping slugs must not stand in for measured model IDs');
  console.log('tiers evidence identity OK');
});


{
  const catalog = Array.from({ length: 65 }, (_, i) => ({
    id: 'kimi-k2.6-' + i, provider: 'one', key: 'one/' + i, usable: true, tools: true, context: 64000,
  }));
  const extra = { id: 'other', provider: 'freellmapi', key: 'freellmapi/other', usable: true, tools: true, context: 512000 };
  catalog.push(extra);
  const position = (id) => t.order(id, catalog, {}, reg).findIndex((m) => m.key === extra.key);
  assert.equal(position('max'), 8);
  assert.equal(position('mid'), 0);
  assert.equal(position('unlimited'), 0);
  const reserve = { id: 'gemini-3.1-flash-lite', provider: 'gemini', key: 'gemini/gemini-3.1-flash-lite', usable: true, tools: true, context: 128000 };
  const withReserve = t.order('max', [...catalog, reserve], {}, reg).map((m) => m.key);
  assert.deepEqual(withReserve.slice(0, 8), t.order('max', catalog, {}, reg).slice(0, 8).map((m) => m.key));
  assert.equal(withReserve[8], reserve.key);
  const manual = { tiers: { max: { models: catalog.map((m) => m.key) } } };
  assert.deepEqual(t.order('max', catalog, manual, reg).map((m) => m.key), manual.tiers.max.models);
  assert.equal(t.activeTiers({}).length + 1, 6);
  assert.equal(t.activeTiers(s).length + 1, 6);
  const restored = { tiers: t.sanitize({ ...s.tiers, mid: { active: true }, unlimited: { active: true } }) };
  assert.deepEqual(t.activeTiers(restored).map((d) => d.id), ['max','high','mid','low','unlimited']);
  assert.ok(t.isTier('c-x', restored));
  assert.ok(block.models.auto);
  const route = (content, tokens = 500) => t.routeAuto([{ role: 'user', content }], false, tokens);
  assert.equal(route('Fix failing tests'), 'high');
  assert.equal(route('Trace the flow'), 'mid');
  assert.equal(t.routeAuto([{ role: 'system', content: [{ type: 'text', text: '# czek-ai preset: Zpětná analýza' }] }], true, 500), 'mid');
  assert.equal(route('Translate this'), 'low');
  assert.equal(route('Translate this', 60000), 'mid');
  assert.equal(route('Design a scheduler'), 'max');
  assert.ok(t.activeTiers(s).some((d) => d.id === 'c-x'));
  console.log('FreeLLMAPI position', position('max') + 1);
}

// Use the already-imported production provider and tier caches across the exact expiry.
{
  const { PROVEN, scoreModel } = require('../src/providers');
  const measured = { id: 'vendor/glyph-cluster:free', tools: true };
  const preview = { ...measured, id: 'vendor/glyph-cluster-preview:free', name: 'glyph-cluster Preview' };
  const limit = Date.parse('2026-11-08T12:00:00Z') + 45 * 86400000;
  let clock = limit;
  withFixtureClock(() => {
    assert.ok(PROVEN.test(measured.id), 'the benchmark is still valid at the inclusive boundary');
    assert.strictEqual(t.classify(measured), 'max');
    assert.strictEqual(scoreModel(measured) - scoreModel(preview), 15);
    assert.strictEqual(t.classify(preview), 'mid');
    assert.strictEqual(t.classify({ id: 'kimi-k2.6' }), 'max');
    clock++;
    assert.strictEqual(PROVEN.test(measured.id), false, 'cached provider evidence expires without module reload');
    assert.strictEqual(PROVEN.rank(measured.id), Infinity);
    assert.strictEqual(scoreModel(measured) - scoreModel(preview), 0, 'expired evidence no longer grants the score bonus');
    assert.strictEqual(t.classify(measured), 'mid', 'the same tier cache returns to its heuristic');
    assert.strictEqual(t.classify(preview), 'mid');
    assert.strictEqual(t.classify({ id: 'kimi-k2.6' }), 'max');
    clock = limit;
    assert.ok(PROVEN.test(measured.id));
    assert.strictEqual(t.classify(measured), 'max', 'earlier clock restores valid evidence without module reload');
  }, () => clock);
  console.log('tiers evidence live expiry OK');
}
