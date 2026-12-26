// Ověřené modely z měření (src/evidence.js): klíče, co se počítá, vypršení, pořadí, soubor v repu.
'use strict';
const assert = require('assert');
const E = require('../src/evidence');

{
  const time = Date.UTC(2026, 11, 25);
  const sample = (n) => E.matcher({ example: Array.from({ length: n }, (_, i) => ({
    kind: 'solo', fixture: 'task-' + i, at: new Date(time - i * 1000).toISOString(), ok: i === 2, wallS: 15,
  })) }, time, E.QUALITY);
  assert.strictEqual(sample(1).weak('example'), false, 'jediný výpadek není důkaz');
  assert.strictEqual(sample(3).weak('example'), true, 'jeden úspěch ze tří pokusů');
  assert.strictEqual(sample(3).weak('unknown'), false);
}

{
  const path = require('node:path');
  const { artifactSource } = require('../tools/model-evidence');
  const r = { model: 'synthetic-test', fixture: 'feature', at: '2026-12-01T00:00:00Z', success: true, wallS: 8 };
  const windows = artifactSource('C:/repo', 'C:/repo/docs/research/Run.json', path.win32);
  const posix = artifactSource('/repo', '/repo/docs/research/Run.json', path.posix);
  assert.strictEqual(windows, 'docs/research/Run.json');
  assert.strictEqual(posix, windows);
  const runs = (...sources) => E.summarize(sources.flatMap((s) => E.recordsFrom(r, s)))['synthetic-test'].length;
  assert.strictEqual(runs(windows, posix), 1);
  assert.strictEqual(runs(windows, artifactSource('/repo', '/repo/docs/research/run.json', path.posix),
    artifactSource('/repo', '/repo/docs/research/Other/Run.json', path.posix)), 3);
  const literal = String.raw`/repo/docs/research/sub\Run.json`;
  assert.strictEqual(artifactSource('/repo', literal, path.posix), String.raw`docs/research/sub\Run.json`);
  assert.strictEqual(artifactSource('C:/repo', 'C:/repo/docs/notes.txt', path.win32), String.raw`docs\notes.txt`);
  assert.strictEqual(artifactSource('C:/repo', 'C:/other/docs/research/Run.json', path.win32),
    String.raw`..\other\docs\research\Run.json`);
  assert.strictEqual(artifactSource('C:/repo', 'D:/docs/research/Run.json', path.win32),
    String.raw`D:\docs\research\Run.json`);
}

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
// glm-4.7-flash (IT 79): táž sanitizace F22 — archiv IT46-run2 (529 overloaded) napsal pomlčkové id,
// chyba v archivu sama jmenuje zai/glm-4.7-flash → jeden klíč, jinak by F23 patřil smyšlenému modelu
assert.strictEqual(E.modelKey('glm-4-7-flash'), 'glm-4.7-flash');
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
// IT 79: vyloučení „≤ 2 kroky a chyba“ se vyjímá jen z timeoutů přetíženého poskytovatele PO částečné
// progressi agenta (passed testy / úspěšné tool cally) — to je skutečný neúspěch, měřeno:
// e2e-bugfix-omni-glm-4-5-flash-IT79-run5 (combo_target_timeout 504, 2/8 testů, 1 tool call, 2 kroky).
// Chyby protokolu (400 thought_signature, 413) se nepočítají ani s progressem — nic neříkají o modelu.
assert.strictEqual(E.recordsFrom({ model: 'glm-4-5-flash', fixture: 'bugfix', at: '2026-12-09T00:32:45Z', steps: 2, errors: ['{"message":"Model zai/glm-4.5-flash timed out (HTTP 504)","code":"combo_target_timeout"}'], testsPass: 2, finishes: { 'tool-calls': 1 }, success: false })[0].ok, false, 'timeout po částečné progressu se počítá jako neúspěch');
assert.deepStrictEqual(E.recordsFrom({ model: 'gemini-3.8-flash', fixture: 'bugfix', at: '2026-12-05T08:55:40Z', steps: 2, errors: ['{"message":"Bad Request: 400 Function call is missing a thought_signature"}'], testsPass: 2, finishes: { stop: 1, ERR: 1 }, success: false }), [], '400 protokolu ani s progressem (měřeno: e2e-bugfix-gemini-gemini-3.8-flash)');
assert.deepStrictEqual(E.recordsFrom({ model: 'groq/qwen3.8-27b', fixture: 'bugfix', at: '2026-12-05T10:27:35Z', steps: 1, errors: ['[413]: Request too large for model'], testsPass: 2, finishes: { ERR: 1 }, success: false }), [], '413 bez timeoutu zůstává vyloučeno');
assert.strictEqual(E.recordsFrom({ model: 'glm-4.5-flash', fixture: 'feature', at: '2026-11-22T00:00:00Z', steps: 20, errors: [], success: false })[0].ok, false);
// bench-czek: výsledek nese model, který vyhrál většinu kroků; profil bez klíčů se nepočítá
// neúspěch kvůli limitu se nepočítá (týdenní přeměření na sdílených kvótách), skutečný neúspěch ano
assert.deepStrictEqual(E.recordsFrom({ model: 'x/fast', fixture: 'bugfix', at: '2026-11-22T00:00:00Z', steps: 9, success: false, errors: ['{"name":"APIError","data":{"message":"Provider returned error","statusCode":429}}'] }), []);
assert.deepStrictEqual(E.recordsFrom({ fixture: 'feature', at: '2026-11-22T00:00:00Z', steps: 9, success: false, timedOut: true, errors: [], raceFailures: ['závod: a vypadl (HTTP 429 All credentials for model a are cooling down)'], raceWinners: { 'z-kilo/a': 9 } }), []);
assert.strictEqual(E.recordsFrom({ model: 'x/weak', fixture: 'bugfix', at: '2026-11-22T00:00:00Z', steps: 30, success: false, errors: [] })[0].ok, false, 'a real failure still counts');
const splitRun = { fixture: 'session', at: '2026-11-22T13:54:11Z', success: true, steps: 4 };
assert.deepStrictEqual(E.recordsFrom({ ...splitRun, raceWinners: { 'p/a': 2, 'q/b': 2 } }), [], 'a tied race is not a solo success for either model');
assert.deepStrictEqual(E.recordsFrom({ ...splitRun, raceWinners: { 'p/a': 3, 'q/b': 2 } }).map(x => x.key), ['a']);
assert.deepStrictEqual(E.recordsFrom({ ...splitRun, model: 'p/a' }).map(x => x.key), ['a']);
const czek = { fixture: 'project', at: '2026-11-22T13:54:11Z', success: true, wallS: 110, steps: 9, raceWinners: { 'z-kilo/nvidia/nemotron-3-ultra-550b-a55b:free': 8, 'openrouter/particle-ai/particle-1:free': 1 } };
assert.deepStrictEqual(E.recordsFrom(czek).map((r) => r.key), ['nemotron-3-ultra-550b-a55b']);
assert.deepStrictEqual(E.recordsFrom({ ...czek, noKeys: true }), []);

const now = Date.parse('2026-11-22T15:00:00Z');
const day = (d) => new Date(now - d * 86400000).toISOString();
const windowed = E.proven(E.summarize([
  { key: 'future', ok: true, wallS: 10, fixture: 'feature', at: day(-1) },
  { key: 'valid', ok: true, wallS: 10, fixture: 'feature', at: day(E.MAX_AGE_DAYS) },
  { key: 'valid', ok: true, wallS: 10, fixture: 'feature', at: day(0) },
  { key: 'valid', ok: false, wallS: 10, fixture: 'feature', at: new Date(now + 1).toISOString() },
]), now);
assert.deepStrictEqual(Object.keys(windowed), ['valid'], 'future successes do not qualify a model');
assert.strictEqual(windowed.valid.runs, 2, 'both endpoints count, future failures do not');
assert.strictEqual(windowed.valid.ok, 2);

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
// Regrese IT 47→53: glm-4.5-flash vypadl z ověřených (2 neúspěchy + úspěch 795,8 s > strop SLOW_S → 1/4 = 0,25),
// dva rychlé běhy přes zai ho vrátily (3/6 = MIN_RATE přesně). Celý scénář musí dávat dohromady sloučení
// aliasů + strop + práh — model, který se přes přeměření vrátí do formy, se nesmí ztratit znovu.
{
  const now53 = Date.parse('2026-12-07T03:00:00Z');
  // záznamy jak je vypisuje bench (pomlčkový id) i starší prameny (tečkovaný) → ingest je sjednotí aliasy
  const benchRecs = [
    { model: 'glm-4-5-flash', success: false, wallS: 484.6, fixture: 'feature', at: '2026-11-19T00:00:00Z', steps: 12, errors: [] },
    { model: 'glm-4.5-flash', success: false, wallS: 120.4, fixture: 'bugfix', at: '2026-11-22T00:00:00Z', steps: 15, errors: [] },
    { model: 'glm-4.5-flash', success: true, wallS: 795.8, fixture: 'session', at: '2026-11-25T00:00:00Z', steps: 11, errors: [] },
    { model: 'glm-4-5-flash', success: true, wallS: 150.8, fixture: 'bugfix', at: '2026-12-06T15:09:00Z', steps: 23, errors: [] },
    { model: 'glm-4-5-flash', success: true, wallS: 50.6, fixture: 'bugfix', at: '2026-12-07T02:43:00Z', steps: 11, errors: [] },
    { model: 'glm-4.5-flash', success: true, wallS: 45.8, fixture: 'bugfix', at: '2026-12-07T02:52:00Z', steps: 14, errors: [] },
  ];
  const runs = E.summarize(benchRecs.flatMap((r) => E.recordsFrom(r, 'test-it53')));
  assert.strictEqual(runs['glm-4.5-flash'].length, 6, 'tečkovaný i pomlčkový zápis se sloučí do všech šesti běhů');
  const p53 = E.proven(runs, now53);
  assert.ok(p53['glm-4.5-flash'], 'dva rychlé běhy vrátí model mezi ověřené (3/6 = MIN_RATE)');
  assert.strictEqual(p53['glm-4.5-flash'].ok, 3);
  assert.strictEqual(p53['glm-4.5-flash'].runs, 6);
  assert.strictEqual(p53['glm-4.5-flash'].medianS, 50.6, 'medián jen z kvalifikovaných úspěchů (< strop)');
}
// IT 56: úspěch pomalejší než SLOW_S se ukládá jako neúspěch (ok:false, slow:true) — počet ok:true v souboru
// musí sedět s tím, co počítá proven(). Report IT 55 přepsal glm-4.5-flash na 4/6 = 0,67 podle ok:true ve
// souboru, přitom kvalifikovaných bylo 3/6 = 0,50 (běh 795,8 s proven() vylučoval, soubor z něj měl úspěch).
{
  const at = '2026-12-07T00:00:00Z';
  const slow = E.recordsFrom({ model: 'slow-ok', success: true, wallS: 700, fixture: 'bugfix', at, steps: 10, errors: [] })[0];
  assert.strictEqual(slow.ok, false, 'úspěch nad stropem se nepočítá jako ověření');
  assert.strictEqual(slow.slow, true, 'záznam je označen jako pomalý');
  const fast = E.recordsFrom({ model: 'fast-ok', success: true, wallS: 100, fixture: 'bugfix', at, steps: 10, errors: [] })[0];
  assert.strictEqual(fast.ok, true);
  assert.strictEqual(fast.slow, undefined, 'rychlý úspěch se neoznačuje');
  const sum = E.summarize(E.recordsFrom({ model: 'slow-ok', success: true, wallS: 700, fixture: 'bugfix', at, steps: 10, errors: [] }));
  assert.strictEqual(sum['slow-ok'][0].slow, true, 'summarize marker nese dál');
  // integrita souboru v repu: žádný ok:true nad SLOW_S (před fixem jich bylo 2: 795,8 s + 780,8 s)
  const bad = Object.values(E.load()).flat().filter((r) => r.ok && r.wallS != null && r.wallS > E.SLOW_S);
  assert.deepStrictEqual(bad.map((r) => r.source), [], 'žádný ok:true záznam nad SLOW_S v model-evidence.json');
}

// Structurally invalid JSON evidence must not hide valid measured models.
{
  const at = new Date(now - 86400000).toISOString();
  const measured = { ok: true, wallS: 25, fixture: 'bugfix', at };
  assert.deepStrictEqual(E.proven({ missing: null, wrongBucket: {}, good: [measured] }, now), E.proven({ good: [measured] }, now));
  const corrupt = [null, 42, [], {}, { ...measured, at: [at] }, { ...measured, ok: 'false' }, { ...measured, at: { toString: true } }];
  assert.deepStrictEqual(E.proven({ good: [...corrupt, measured], bad: corrupt }, now), E.proven({ good: [measured] }, now));
}


{
  const originalNow = Date.now;
  const warm = Date.parse('2026-12-07T12:00:00Z');
  const expiry = warm + 100;
  const future = warm + 200;
  const age = E.MAX_AGE_DAYS * 86400000;
  const row = (at, ok = true) => ({ at: new Date(at).toISOString(), ok, wallS: 25, fixture: 'offline' });
  const data = {
    expiring: [row(expiry - age - 1)],
    arriving: [row(future)],
    rate: [row(warm), row(future + 3 - age - 1, false), row(future + 2, false)],
    corrupt: [null, { ...row(warm + 20), ok: 'true' }, { ...row(warm + 30), at: 'not a date' }],
    invalid: { ...row(warm + 40) },
  };
  let clock = warm, samples = 0;
  try {
    Date.now = () => { samples++; return clock; };
    const live = E.matcher(data, undefined);
    const fixed = E.matcher(data, warm);
    const atWarm = live.list();
    assert.deepStrictEqual(atWarm, E.proven(data, warm));
    clock = warm + 40;
    assert.strictEqual(live.list(), atWarm, 'invalid rows and buckets do not invalidate the shared memo');
    clock = expiry - 1;
    assert.ok(live.test('vendor/expiring:free'), 'the 45-day boundary is inclusive');
    assert.strictEqual(live.list(), atWarm);
    clock = expiry;
    assert.strictEqual(live.test('vendor/expiring:free'), false, 'a retained matcher expires measurements after one more millisecond');
    assert.strictEqual(live.rank('expiring'), Infinity);
    assert.deepStrictEqual(live.list(), E.proven(data, clock));
    const beforeArrival = live.list();
    clock = future - 1;
    assert.strictEqual(live.list(), beforeArrival);
    assert.strictEqual(live.test('arriving'), false);
    clock = future;
    assert.ok(Number.isFinite(live.rank('vendor/arriving:free')), 'a successful future row becomes eligible at its exact timestamp');
    assert.strictEqual(live.list().rate.rate, 0.5);
    clock = future + 2;
    assert.strictEqual(live.test('rate'), false, 'a future failed row can lower the success rate below the minimum');
    clock = future + 3;
    assert.ok(live.test('rate'), 'the exact expiry of an older failed row restores eligibility');
    assert.strictEqual(live.list().rate.runs, 2);
    assert.deepStrictEqual(live.list(), E.proven(data, clock));
    clock = warm;
    assert.ok(!live.test('arriving') && live.test('expiring'), 'backward clock recomputes the original window in the same matcher');
    assert.deepStrictEqual(live.list(), atWarm);
    clock = expiry;
    for (const read of [() => live.test('expiring'), () => live.rank('expiring'), () => live.list()]) {
      const before = samples;
      read();
      assert.strictEqual(samples, before + 1, 'each live accessor samples the clock exactly once');
    }
    const beforeFixed = samples;
    assert.ok(fixed.test('expiring') && !fixed.test('arriving'));
    assert.ok(Number.isFinite(fixed.rank('expiring')));
    assert.deepStrictEqual(fixed.list(), atWarm);
    assert.strictEqual(samples, beforeFixed, 'an explicit as-of matcher never consults the live clock');
  } finally { Date.now = originalNow; }
}

// dvě jména jednoho modelu: v seznamu od Googlu jen jedno, zvolený model se převede a nezdvojí
{ const P = require('../src/providers'), g = P.PROVIDERS.find((p) => p.id === 'gemini'), real = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ data: ['gemini-4-helium', 'gemini-helium', 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-flash-latest'].map((id) => ({ id: 'models/' + id })) }), { status: 200, headers: { 'content-type': 'application/json' } });
  g.listModels('k').then((l) => { assert.deepStrictEqual(l.map((m) => m.id).sort(), ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-flash-latest', 'gemini-helium']); }).finally(() => { globalThis.fetch = real; }).catch((e) => { console.error(e); process.exit(1); });
  const s = P.renameChosen({ tiers: { moje: { models: ['gemini/gemini-4-helium', 'x/y', 'gemini/gemini-helium'] }, max: {} }, favorites: ['gemini/gemini-3.5-flash', 'gemini/gemini-3.5-flash-lite'] });
  assert.deepStrictEqual(s.tiers.moje.models, ['gemini/gemini-helium', 'x/y']); assert.deepStrictEqual(s.favorites, ['gemini/gemini-3.6-flash', 'gemini/gemini-3.5-flash-lite']); assert.deepStrictEqual(P.renameChosen({}), {}); }
console.log(`evidence OK (${Object.keys(E.proven(repo)).length} ověřených modelů v src/model-evidence.json)`);

{
  const fresh = new Date(now - 2000).toISOString();
  const task = { at: fresh, wallS: 45 };
  const make = (key, kind, fixtures, success = true) => fixtures.map((fixture, i) =>
    ({ key, ...task, ok: success, fixture, kind, source: 'run-' + i }));
  const dataset = E.summarize([
    ...make('ranked', 'solo', ['bugfix', 'feature', 'project']),
    ...make('one-win', 'solo', ['bugfix']),
    ...make('same-fixture', 'solo', ['bugfix', 'bugfix', 'bugfix']),
    ...make('shared-race', 'routed', ['bugfix', 'feature', 'project']),
    ...make('always-fails', 'solo', ['bugfix', 'feature', 'project'], false),
  ]);
  assert.deepStrictEqual(Object.keys(E.proven(dataset, now, E.QUALITY)), ['ranked']);
  const report = E.qualityReport(dataset, now);
  assert.strictEqual(report.models[0].rank, 0);
  assert.equal(report.models.find(r => r.key === 'always-fails').ok, 0);
  assert.ok(report.models.filter(r => r.key !== 'ranked').every(r => r.rank === null));
  assert.ok(!report.models.some(r => r.key === 'shared-race'));
}
