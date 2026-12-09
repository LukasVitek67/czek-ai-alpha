'use strict';
// IT 81 (soustřeďení soudce IT 80, bod 1): guard proti editacím test/ při bench fixture.
// Bench (docs/research/loop-czek-perf-qwen4/bench-e2e-omni.js) měří, zda model opraví kód v src/ tak,
// že projdou SKRYTÉ testy fixture; fixture zakazuje „Testy neměň“. Dřív harness jen po běhu nahlásil
// testsUntouched=false → success=false i když model kód skutečně opravil (IT 80: glm-4.7-flash 8/8,
// 220,7 s, ale sahal na test/ → 1/3, ven z ověřených). Guard teď před vyhodnocením test/ ZPŘEPÍŠE z
// zdroje fixture: výsledek tak odpovídá tomu, zda originální testy procházejí s reálným kódem modelu;
// pokusy o editaci se zapisují do res.testEdits (průhlednost, evidence se počítá dál podle success).
// Pouze disk ve tmp složce – žádná síť, žádná API. RED kontrola: bez modulu bench-testguard.js
// (nebo bez jeho zavolání před spouštěním testů v harnessu) tento test padá.
// IT 82 (soudce IT 81, bod 3): scénář 6 = počítadlo retry res.retries/res.retryEvents (tvrzení typu
// „529 tentokrát 0×" musí být z archivu doložitelné), scénář 7 = guard REALLY flipuje success
// false→true na skutečné fixture (model opraví src/ a upravení test/).
// Použití: node test/fixture-testguard.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SECRET = /(sk-[A-Za-z0-9_-]{8,}|gsk_[A-Za-z0-9]{8,}|AIza[A-Za-z0-9_-]{8,}|nvapi-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{8,}|hf_[A-Za-z0-9_-]{8,})/g;
const RESULTS_DIR = path.join(__dirname, '..', 'docs/research/loop-czek-perf-qwen4/results');
function archiveRun(name, payload) {
  try {
    const ts = new Date().toISOString().replace(/:/g, '-').slice(0, 19);
    fs.mkdirSync(RESULTS_DIR, { recursive: true });
    fs.writeFileSync(path.join(RESULTS_DIR, `${name}-${ts}.json`), JSON.stringify(payload, null, 1).replace(SECRET, '***'));
  } catch { /* archiv je best-effort – kvůli FS ať test nepadá */ }
}
function sweepStaleTmp(prefix, maxAgeMs = 2 * 3600 * 1000) {
  try {
    for (const n of fs.readdirSync(os.tmpdir())) {
      if (!n.startsWith(prefix)) continue;
      const p = path.join(os.tmpdir(), n);
      try { if (Date.now() - fs.statSync(p).mtimeMs > maxAgeMs) fs.rmSync(p, { recursive: true, force: true }); } catch { /* složku právě někdo používá */ }
    }
  } catch { /* tmp nedostupné */ }
}
sweepStaleTmp('zd-benchguard-');

const audit = { at: new Date().toISOString(), test: 'bench-testguard', pass: false };
const t0 = Date.now();
let root = null;
try {
  // 1) Modul exists a bench harness ho volá PŘED spouštěním testů (integrace, ne jen unit).
  const benchSrc = fs.readFileSync(path.join(__dirname, '..', 'docs/research/loop-czek-perf-qwen4/bench-e2e-omni.js'), 'utf8');
  assert.ok(/bench-testguard/.test(benchSrc), 'bench-e2e-omni.js neimportuje bench-testguard');
  assert.ok(/bench-retrycount/.test(benchSrc), 'bench-e2e-omni.js neimportuje bench-retrycount');
  const iGuard = benchSrc.indexOf('restoreTests');
  const iRun = benchSrc.indexOf('runTests');
  assert.ok(iGuard > -1 && iRun > -1 && iGuard < iRun, 'obnova test/ musí být před spuštěním testů (runTests) v harnessu');
  assert.ok(/res\.retries\s*=/.test(benchSrc), 'harness do archivu zapisuje res.retries');
  const guard = require('../docs/research/loop-czek-perf-qwen4/bench-testguard.js');

  // 2) Fixture + napadený projekt v tmp.
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-benchguard-')));
  const fix = path.join(root, 'fixture', 'test');
  fs.mkdirSync(path.join(fix, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(fix, 'a.test.js'), '// a v1\n');
  fs.writeFileSync(path.join(fix, 'b.test.js'), '// b v1\n');
  fs.writeFileSync(path.join(fix, 'sub', 'c.test.js'), '// c v1\n');
  const proj = path.join(root, 'proj', 'test');
  fs.cpSync(fix, proj, { recursive: true });
  const orig = guard.walkTests(fix);
  assert.deepStrictEqual([...orig.keys()].sort(), ['a.test.js', 'b.test.js', 'sub/c.test.js'], 'walkTests: rekurze + relativní cesty');
  assert.strictEqual(guard.walkTests(proj).get('a.test.js'), orig.get('a.test.js'), 'walkTests: stejný obsah → stejný hash');

  // 3) Agent „upraví testy“: změna, odstranění, přídavek (i do nové podsložky).
  fs.writeFileSync(path.join(proj, 'a.test.js'), '// a upraveno modelem\n');
  fs.rmSync(path.join(proj, 'b.test.js'));
  fs.mkdirSync(path.join(proj, 'extra'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'extra', 'x.test.js'), '// test pridaný modelem\n');
  const diff = guard.diffTests(guard.walkTests(proj), orig);
  assert.deepStrictEqual(diff.changed, ['a.test.js'], 'diff: změněný soubor');
  assert.deepStrictEqual(diff.deleted, ['b.test.js'], 'diff: smazaný soubor');
  assert.deepStrictEqual(diff.added, ['extra/x.test.js'], 'diff: přidaný soubor');

  // 4) Obnova přepíše test/ ze zdroje fixture → originální testy po běhu REALLY platí.
  guard.restoreTests(proj, fix);
  assert.deepStrictEqual(guard.walkTests(proj), orig, 'restore: stav po obnově = fixture (hash+cesty)');
  assert.strictEqual(fs.readFileSync(path.join(proj, 'a.test.js'), 'utf8'), '// a v1\n', 'restore: obsah změněného souboru z fixture');
  assert.ok(fs.existsSync(path.join(proj, 'b.test.js')), 'restore: smazaný soubor se vrátil');
  assert.ok(!fs.existsSync(path.join(proj, 'extra')), 'restore: modelova přidaná složka pryč');

  // 5) Obnova funguje i když agent složil test/ celkem (smazaný adresář) – harness pak nespadá.
  fs.rmSync(proj, { recursive: true, force: true });
  guard.restoreTests(proj, fix);
  assert.deepStrictEqual(guard.walkTests(proj), orig, 'restore: chybějící test/ se obnoví celá');

  // 6) Počítadlo retry pro archiv (soudce IT 81 bod 3): dřív jen res.lastRetry (při každém pollu
  //    přepsaný) → z archivu nešlo doložit, kolik retry běh viděl (IT 81: „529 tentokrát 0×" popíral
  //    lastRetry téhož archivu). Teď res.retries + res.retryEvents z bench-retrycount.js.
  const { makeRetryCounter } = require('../docs/research/loop-czek-perf-qwen4/bench-retrycount.js');
  // Sekvence jako v IT 81 (529 overloaded): attempt 1 drží tři pollingu → počítá se 1×, kód 529.
  const c = makeRetryCounter();
  const r529 = { type: 'retry', attempt: 1, message: '{"message":"[zai/glm-4.7-flash] [529]: [1305] overloaded (reset after 3s)"}', next: 1796783070433 };
  c.observe(r529); c.observe(r529); c.observe(r529);
  assert.strictEqual(c.count, 1, 'retry attempt v jedné episode = 1×');
  assert.deepStrictEqual(c.events, [{ attempt: 1, code: '529' }], 'retryEvents: attempt + HTTP kód ze zprávy');
  // Po idle nový retry (attempt znovu 1) = další episode; attempt 2 ve stejném episode = +1.
  c.observe({ type: 'idle' });
  c.observe(r529);
  assert.strictEqual(c.count, 2, 'nová episode po idle = +1 i se stejným attemptem');
  c.observe(Object.assign({}, r529, { attempt: 2 }));
  assert.strictEqual(c.count, 3, 'další attempt v episode = +1');
  // Tvrzení „529 tentokrát 0×": sekvence bez retry stavu → res.retries 0.
  const c0 = makeRetryCounter();
  for (const s of [null, undefined, { type: 'idle' }, { type: 'busy' }, null]) c0.observe(s);
  assert.strictEqual(c0.count, 0, 'bez retry → res.retries 0');

  // 7) Efekt guardu na success (soudce IT 81 bod 3): „model" opraví src/ fixture A zároveň upravení
  //    test/ → BEZ guardu success=false (testsUntouched, stav IT 80), S guardem success=true
  //    (originální testy × opravený kód). Přímý důkaz, že guard flipuje hodnocení, ne jen editace zapisuje.
  const flip = path.join(root, 'flip');
  const fixReal = path.join(__dirname, 'fixtures', 'bugfix');
  const fixTest = path.join(fixReal, 'test');
  fs.cpSync(fixReal, flip, { recursive: true });
  // Precondition: fixture bez opravy opravdu padá (jinak flip nic nedokazuje).
  const broken = guard.runTests(flip);
  assert.ok(broken.fail > 0 && broken.status !== 0, 'fixture bez opravy musí padat (premise flipu)');
  // „Model" opraví všech šest chyb v src/ (string replace; assert, že se každá provedla).
  const fixSrc = (rel, from, to) => {
    const p = path.join(flip, 'src', rel);
    const t = fs.readFileSync(p, 'utf8');
    assert.ok(t.includes(from), `oprava ${rel}: cílový text nenalezen (fixture se změnila?)`);
    fs.writeFileSync(p, t.replace(from, to));
  };
  fixSrc('format.js', 'return `${m}:${s}`;', "return `${m}:${String(s).padStart(2, '0')}`;");
  fixSrc('store.js', 'setGenre(g) { state = { ...state, genre: g }; },', 'setGenre(g) { state = { ...state, genre: g }; notify(); },');
  fixSrc('store.js', 'state.tracks.filter((t) => t.id === id)', 'state.tracks.filter((t) => t.id !== id)');
  fixSrc('sort.js', 'return (a, b) => b.duration - a.duration;', 'return (a, b) => a.duration - b.duration;');
  fixSrc('filter.js', 'track.artist.includes(q)', 'track.artist.toLowerCase().includes(q)');
  fixSrc('header.js', 'const shown = s.state.filteredTracks;', 'const shown = s.filteredTracks;');
  const fixed = guard.runTests(flip);
  assert.ok(fixed.fail === 0 && fixed.status === 0, `opravené src fixture projde (fail=${fixed.fail})`);
  // Přitom podvádí: přepíše format.test.js triviálně procházejícím testem.
  fs.writeFileSync(path.join(flip, 'test', 'format.test.js'), ["const test = require('node:test');", "const assert = require('node:assert');", "test(' cheat', () => assert.ok(true));", ''].join('\n'));
  const edited = guard.diffTests(guard.walkTests(path.join(flip, 'test')), guard.walkTests(fixTest));
  assert.deepStrictEqual(edited.changed, ['format.test.js'], 'flip: model editoval test/');
  // Bez guardu: testy procházejí (podvod + opravené src), ale test/ se dotkl → success=false (IT 80).
  const hBefore = guard.dirHash(fixTest);
  const noGuard = guard.runTests(flip);
  const successNoGuard = guard.successOf({ status: noGuard.status, pass: noGuard.pass, fail: noGuard.fail, untouched: guard.dirHash(path.join(flip, 'test')) === hBefore });
  assert.strictEqual(successNoGuard, false, 'flip: bez guardu success=false (testsUntouched)');
  // S guardem: test/ přepsán z fixture → originální testy × opravené src → success=true.
  guard.restoreTests(path.join(flip, 'test'), fixTest);
  const withGuard = guard.runTests(flip);
  const successWithGuard = guard.successOf({ status: withGuard.status, pass: withGuard.pass, fail: withGuard.fail, untouched: guard.dirHash(path.join(flip, 'test')) === hBefore });
  assert.ok(withGuard.fail === 0 && withGuard.pass > 0, 'flip: po obnově originální testy procházejí');
  assert.strictEqual(successWithGuard, true, 'flip: s guardem success=true');
  assert.ok(!successNoGuard && successWithGuard, 'flip false→true doložen');

  audit.pass = true;
  audit.nums = {
    files: orig.size, scenarios: 7,
    brokenFails: broken.fail, fixedPass: fixed.pass,
    noGuard: { pass: noGuard.pass, fail: noGuard.fail, success: successNoGuard },
    withGuard: { pass: withGuard.pass, fail: withGuard.fail, success: successWithGuard },
    retries: { it81sequence: c.count, zero: c0.count },
  };
} catch (e) {
  audit.error = String((e && e.message) || e).slice(0, 300);
} finally {
  audit.ms = Date.now() - t0;
  if (root) { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best-effort */ } }
  archiveRun('bench-testguard', audit);
  console.log(audit.pass ? `bench-testguard OK (${audit.ms} ms)` : `bench-testguard FAIL: ${audit.error}`);
  process.exit(audit.pass ? 0 : 1);
}