// Ověřené modely z měření (src/evidence.js): klíče, co se počítá, vypršení, pořadí, soubor v repu.
'use strict';
const assert = require('assert');
const E = require('../src/evidence');

assert.strictEqual(E.modelKey('z-kilo/nvidia/nemotron-3-ultra-550b-a55b:free'), 'nemotron-3-ultra-550b-a55b');
assert.strictEqual(E.modelKey('nvidia/nemotron-3-ultra-550b-a55b'), 'nemotron-3-ultra-550b-a55b');
assert.strictEqual(E.modelKey('reflection/beam-free'), 'beam-free');
// tentýž model dvěma hláskami (IT 38): kilo/OmniRoute slug s pomlčkami = plné id s tečkami → jeden klíč,
// ingest (i klíče z hotového souboru) je sjednocuje; alias jen pro doložené dvojice
assert.strictEqual(E.modelKey('ernie-5-5-flash-preview'), 'ernie-5.5-flash-preview');
assert.strictEqual(E.modelKey('z-kilo/baidu/ernie-5.5-flash-preview:free'), 'ernie-5.5-flash-preview');
assert.strictEqual(E.modelKey('ernie-5.5-flash-preview'), 'ernie-5.5-flash-preview');
// ultra-550b: slug = jediné 550b id v OmniRoute i v katalogu kilo (IT 39)
assert.strictEqual(E.modelKey('nemotron-3-ultra-550b'), 'nemotron-3-ultra-550b-a55b');
// glm-4.5-flash (IT 46/47): OmniRoute sanitizuje tečky na pomlčky v /v1/models → bench zapíše pomlčkové id,
// registr zai tečkované; probe-zai-route.js ukázal oba tvary 200 na zai → jeden klíč
assert.strictEqual(E.modelKey('glm-4-5-flash'), 'glm-4.5-flash');
assert.strictEqual(E.modelKey('zai/glm-4.5-flash'), 'glm-4.5-flash');
{
  const merged = E.summarize([
    { key: E.modelKey('glm-4.5-flash'), ok: false, wallS: 120.4, fixture: 'feature', at: '2026-11-22T00:48:01Z', source: 'a' },
    { key: E.modelKey('glm-4-5-flash'), ok: true, wallS: 150.8, fixture: 'bugfix', at: '2026-12-06T15:09:22Z', source: 'b' },
  ]);
  assert.strictEqual(merged['glm-4.5-flash'].length, 2, 'dotted and dashed spellings merge into one model');
  assert.strictEqual(merged['glm-4-5-flash'], undefined, 'no separate record for the dashed spelling');
}
{
  const merged = E.summarize([
    { key: E.modelKey('baidu/ernie-5.5-flash-preview:free'), ok: true, wallS: 45, fixture: 'bugfix', at: '2026-11-22T10:00:00Z', source: 'a' },
    { key: E.modelKey('ernie-5-5-flash-preview'), ok: true, wallS: 145.7, fixture: 'bugfix', at: '2026-12-05T16:36:00Z', source: 'b' },
  ]);
  assert.strictEqual(merged['ernie-5.5-flash-preview'].length, 2, 'slugs under both spellings merge into one model');
  assert.strictEqual(merged['ernie-5-5-flash-preview'], undefined, 'no separate record for the slug spelling');
}

// bench-e2e: jeden model; chyba protokolu po ≤ 2 krocích se nepočítá (nic neříká o modelu)
assert.deepStrictEqual(E.recordsFrom({ model: 'gemini-3-flash-preview', fixture: 'feature', at: '2026-11-22T00:00:00Z', steps: 2, errors: ['400 Function call is missing'], success: false }), []);
assert.strictEqual(E.recordsFrom({ model: 'glm-4.5-flash', fixture: 'feature', at: '2026-11-22T00:00:00Z', steps: 20, errors: [], success: false })[0].ok, false);
// bench-czek: výsledek nese model, který vyhrál většinu kroků; profil bez klíčů se nepočítá
// neúspěch kvůli limitu se nepočítá (týdenní přeměření na sdílených kvótách), skutečný neúspěch ano
assert.deepStrictEqual(E.recordsFrom({ model: 'x/fast', fixture: 'bugfix', at: '2026-11-22T00:00:00Z', steps: 9, success: false, errors: ['{"name":"APIError","data":{"message":"Provider returned error","statusCode":429}}'] }), []);
assert.deepStrictEqual(E.recordsFrom({ fixture: 'feature', at: '2026-11-22T00:00:00Z', steps: 9, success: false, timedOut: true, errors: [], raceFailures: ['závod: a vypadl (HTTP 429 All credentials for model a are cooling down)'], raceWinners: { 'z-kilo/a': 9 } }), []);
assert.strictEqual(E.recordsFrom({ model: 'x/weak', fixture: 'bugfix', at: '2026-11-22T00:00:00Z', steps: 30, success: false, errors: [] })[0].ok, false, 'a real failure still counts');
const czek = { fixture: 'project', at: '2026-11-22T13:54:11Z', success: true, wallS: 110, steps: 9, raceWinners: { 'z-kilo/nvidia/nemotron-3-ultra-550b-a55b:free': 8, 'openrouter/particle-ai/particle-1:free': 1 } };
assert.deepStrictEqual(E.recordsFrom(czek).map((r) => r.key), ['nemotron-3-ultra-550b-a55b']);
assert.deepStrictEqual(E.recordsFrom({ ...czek, noKeys: true }), []);

const now = Date.parse('2026-11-22T15:00:00Z');
const day = (d) => new Date(now - d * 86400000).toISOString();
const models = E.summarize([
  { key: 'wide', ok: true, wallS: 120, fixture: 'feature', at: day(1) },
  { key: 'wide', ok: true, wallS: 100, fixture: 'bugfix', at: day(2) },
  { key: 'wide', ok: true, wallS: 100, fixture: 'bugfix', at: day(2) }, // duplicitní záznam → jednou
  { key: 'fast', ok: true, wallS: 40, fixture: 'feature', at: day(1) },
  { key: 'stale', ok: true, wallS: 30, fixture: 'feature', at: day(60) }, // vypršelo
  { key: 'flaky', ok: true, wallS: 50, fixture: 'feature', at: day(3) },
  { key: 'flaky', ok: false, wallS: 600, fixture: 'feature', at: day(2) },
  { key: 'flaky', ok: false, wallS: 600, fixture: 'feature', at: day(1) }, // úspěšnost 1/3 < 0,5
  { key: 'bad', ok: false, wallS: 600, fixture: 'feature', at: day(1) },
]);
assert.strictEqual(models.wide.length, 2, 'duplicate record counted once');
const p = E.proven(models, now);
assert.deepStrictEqual(Object.keys(p), ['wide', 'fast'], 'breadth of evidence before speed; stale, flaky, bad out');
assert.strictEqual(p.wide.medianS, 100);
const m = E.matcher(models, now);
assert.ok(m.test('openrouter/x/fast:free some name'));
assert.ok(!m.test('stale'));
assert.strictEqual(m.rank('nvidia/wide'), 0);
assert.strictEqual(m.rank('unknown'), Infinity);

// šíře nejvýš 3 úlohy: rychlý model ověřený na 3 úlohách předběhne pomalejší na 4
const broad = E.proven(E.summarize([
  ...['a', 'b', 'c', 'd'].map((f) => ({ key: 'slow4', ok: true, wallS: 120, fixture: f, at: day(1) })),
  ...['a', 'b', 'c'].map((f) => ({ key: 'fast3', ok: true, wallS: 50, fixture: f, at: day(1) })),
  ...['a', 'b'].map((f) => ({ key: 'fast2', ok: true, wallS: 10, fixture: f, at: day(1) })),
]), now);
assert.deepStrictEqual(Object.keys(broad), ['fast3', 'slow4', 'fast2']);

// jeden neúspěch rychlý model jen mírně odsune: 7/8 za 55 s (→ 63 s) před 16/16 za 115 s
const rate = E.proven(E.summarize([
  ...['a', 'b', 'c'].map((f) => ({ key: 'reliable-slow', ok: true, wallS: 115, fixture: f, at: day(1) })),
  ...['a', 'b', 'c', 'a', 'b', 'c', 'a'].map((f, i) => ({ key: 'fast-once-failed', ok: true, wallS: 55, fixture: f, at: day(1 + i / 100) })),
  { key: 'fast-once-failed', ok: false, wallS: 115, fixture: 'a', at: day(2) },
]), now);
assert.deepStrictEqual(Object.keys(rate), ['fast-once-failed', 'reliable-slow']);

// soubor v repu: platný a Nemotron 3 Ultra je ověřený (běhy z 22. 11.)
const repo = E.load();
assert.ok(Object.keys(repo).length >= 5, 'src/model-evidence.json loaded');
assert.ok(E.matcher(repo, now).test('nvidia/nemotron-3-ultra-550b-a55b'), 'Nemotron proven by measurements');
// původní příklad gemini-3.8-flash se mezitím změřil (1/1) a je legitimně ověřený; regex /gemini-3(\.\d)?-flash/
// pouštěl i dosud neměřený gemini-3.9-flash → sáhnu po něm, kontrola „neměřený → neověřený" i regrese platí dál
// (merge z origin/main 5. 12. tam chtěl gemini-2.0-flash-lite — na starý regex nesedí, regresu by nechytal)
assert.ok(!E.matcher(repo, now).test('gemini-3.9-flash'), 'unmeasured model is not proven (the old regex let it in)');
// úspěch za 780 s (GLM 5.3 Flash, týdenní přeměření 25. 11.) není ověření; rychlý úspěch ano
{
  const at = new Date(now - 86400000).toISOString();
  const m = { slow: [{ ok: true, wallS: 780, fixture: 'bugfix', at }], fast: [{ ok: true, wallS: 25, fixture: 'bugfix', at }],
    mixed: [{ ok: true, wallS: 780, fixture: 'bugfix', at }, { ok: true, wallS: 90, fixture: 'feature', at }] };
  const p = E.proven(m, now);
  assert.ok(!p.slow && p.fast, 'a 780 s success does not prove a model');
  assert.ok(p.mixed && p.mixed.fixtures === 1 && p.mixed.rate === 0.5, 'slow success counts as a failed run');
}
assert.ok(!E.matcher(repo, now).test('nvidia/z-ai/glm-5.3-flash'), 'GLM 5.3 Flash (780 s) not proven');
console.log(`evidence OK (${Object.keys(E.proven(repo)).length} ověřených modelů v src/model-evidence.json)`);
