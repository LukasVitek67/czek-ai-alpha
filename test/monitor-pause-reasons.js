'use strict';
// IT 73 (soustřeďení soudce IT 72, body 2+3): end-to-end ověření důvodů pauz z kontroly zdraví ve
// výstupu monitoru. Dosavadní testy důvody ověřovaly jen z polovičky: omni-probe-400/429 u engine
// (eng.paused.get(key).reason) a test/monitor.js nad ručně složenou fake paused Mapou. Nic nedokázalo,
// že reálná kontrola (skutečný OmniRoute engine + mock poskytovatel) → syncCooldowns() →
// Monitor.snapshot() → models[].pausedReason, omniPaused alert (params.reason), alertText() (úplný log)
// a monitor-now.json (lehký snapshot bez omniEngine, jak ho píše main.js) skutečně doručí uživateli
// „model zmizel z katalogu“ (gone, IT 72), „denní free kvóta“, „upstream limit“ (F24), „N. po sobě“
// (eskalace F23 pro 429 i 529). Pouze falešný poskytovatel (žádná síť, žádná kvóta): 7 modelů, po jednom
// důvodu; eskalaci 429/529 simuluje ruční vypršení pauzy (until do minulosti). RED kontrola: odebrání gone
// přípony z šablony důvodu v syncCooldowns musí tento test rozbít (archivy results/monitor-pause-reasons-*).
// Použití: node test/monitor-pause-reasons.js
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { OmniRoute } = require('../src/omniroute');
const { nextUtcMidnight } = require('../src/race');
const { Monitor, alertText } = require('../src/monitor');

// Smlouva IT 55/57: výsledek běhu do results/ pod timestampovým názvem, na startu leftover tmp složky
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
sweepStaleTmp('zd-monpause-');
delete process.env.ZDARMA_PROBE_FREE_PAUSE; // výchozí chování: free-quota třída zapnutá
delete process.env.ZDARMA_PROBE_429_ESCALATE; // výchozí chování: eskalace řady 429 zapnutá

const audit = { at: new Date().toISOString(), test: 'monitor-pause-reasons', pass: false };
const t0 = Date.now();
// IT 97: totéž co IT 96, jen pro testy archivující přes .finally – při neošetřené výjimce process umírá
// dřív, než .finally doběhne, a archiv nevznikne vůbec (podnět soudce IT 96, bod 2). Handler zapíše text
// selhání do archivu synchroně; stack míří na stderr, exit code 1 platí.
process.on('uncaughtException', (e) => { if (!audit.pass && !audit.error) audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} if (!audit.pass) { audit.ms = Date.now() - t0; archiveRun('monitor-pause-reasons', audit); } process.exit(1); });
const MIN = 60 * 1000;

// Těla chyb skutečná z produkce (stejná jako v test/omni-probe-400.js, omni-probe-429.js, omni-probe-free-quota.js)
const OVERLOAD_BODY = { error: { code: '1305', message: 'The service may be temporarily overloaded, please try again later' } }; // F23 zai glm-4.7-flash
const UPSTREAM_BODY = { error: { message: 'Provider returned error', code: 429, metadata: { raw: 'google/gemma-4-31b-it:free is temporarily rate-limited upstream. Please retry shortly, or add your own provider key to use your own limits: https://openrouter.ai/workspaces/default/byok', provider_name: 'Google AI Studio', is_byok: false, provider_error_code: '429', limit_source: 'upstream_provider_shared_pool', remedy_hint: 'Add your own provider key or retry shortly' } } }; // F24 OpenRouter
const FREE_BODY = { error: { message: 'Rate limit exceeded: free-models-per-day. Add 10 credits to unlock 1000 free model requests per day', type: 'rate_limit_error' } }; // denní limit celého OpenRouter účtu

const MODELS = {
  gone: () => [400, { error: { message: "Model 'nvidia/gone' is not available in the active live catalog for provider 'nvidia'.", type: 'invalid_request_error' } }],
  always400: () => [400, { error: { message: 'unknown field thinking_budget' } }],
  overload: () => [429, OVERLOAD_BODY],
  u529: () => [529, OVERLOAD_BODY], // F23: zai vrací přetížení i jako 529 (code 1305 „temporarily overloaded")
  u429: () => [429, UPSTREAM_BODY],
  'gemma-4-31b-it:free': () => [429, FREE_BODY],
  'llama-3.3-70b:free': () => [429, FREE_BODY],
};
const hits = {}; // id modelu → kolik dotazů dostal (měří se, že kontrola poskytovatel nepřetěžuje)
const mock = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    let b = {};
    try { b = JSON.parse(raw || '{}'); } catch { /* neovlivňuje výsledek */ }
    const id = String(b.model || '').split('/').pop();
    const fn = MODELS[id];
    hits[id] = (hits[id] || 0) + 1;
    const [status, body] = fn ? fn(b) : [404, { error: { message: 'unknown model' } }];
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  });
});

// Po jednom modelu na důvod: gone (IT 72), běžné trvalé 400 (5 min → pod 10min práh alertů),
// 429 přetížení (F23, eskalace 20 min → 2 h → 12 h), 529 přetížení z.ai (F23, eskalace), upstream limit
// poolu (F24), denní free kvóta účtu (do resetu 00:00 UTC; gemma spouští třídu, llama je „nezakoušená“ oběť třídy)
const LIST = [
  { ref: 'u/gone', provider: 'u', id: 'gone' },
  { ref: 'q/always400', provider: 'q', id: 'always400' },
  { ref: 'z/overload', provider: 'z', id: 'overload' },
  { ref: 'z/u529', provider: 'z', id: 'u529' },
  { ref: 'z/u429', provider: 'z', id: 'u429' },
  { ref: 'openrouter/google/gemma-4-31b-it:free', provider: 'openrouter', id: 'google/gemma-4-31b-it:free' },
  { ref: 'openrouter/meta-llama/llama-3.3-70b:free', provider: 'openrouter', id: 'meta-llama/llama-3.3-70b:free' },
];
const PAUSE = { combos: ['zdarma-max'], timeoutMs: 3000, slowTimeoutMs: 0, concurrency: 5 };

// Očekávané důvody – přesný tvar z šablony syncCooldowns; monitor je nesmí nicem nepřeložit
const R = {
  gone: 'kontrola čela (400, model zmizel z katalogu)',
  bare400: 'kontrola čela (400)',
  bare429: 'kontrola čela (429)', // over=1 zůstává holý tvar (smlouva startsWith), eskalaci nese až over≥2
  upstream: 'kontrola čela (429, upstream limit)',
  freeQuota: 'kontrola čela (429, denní free kvóta)',
  over2: 'kontrola čela (429, 2. po sobě)',
  over3: 'kontrola čela (429, 3. po sobě)',
  bare529: 'kontrola čela (529)', // F23: 529 přetížení (zai) – over=1 holý tvar, eskalaci nese až over≥2
  over2_529: 'kontrola čela (529, 2. po sobě)',
};

const rowOf = (snap, ref) => snap.models.find((m) => m.model === ref);
const alertOf = (snap, ref) => snap.alerts.find((a) => a.code === 'omniPaused' && a.params.model === ref);
// monitor-now.json píše main.js jako JSON.stringify(light), kde light = snapshot bez omniEngine
const nowPayloadOf = (snap) => { const { omniEngine, ...light } = snap; return JSON.parse(JSON.stringify(light)); };
// pauseMin záznamu pauzy (minuty do konce)
const pauseMin = (p) => Math.round((((p?.until || 0) - Date.now()) / MIN) * 10) / 10;
// Ruční vypršení pauzy (test nemá čekat 20 min/2 h/12 h): záznam zůstává v mapě, jen until jde do minulosti
const expirePause = (eng, key) => {
  const now = Date.now();
  const p = eng.probePaused.get(key); if (p) p.until = now - 1000;
  const c = eng.paused.get(key); if (c) c.until = now - 1000;
};

/** Důvod musí dorazit na všechna čtyři místa, kde na něj uživatel narazí: tabulka modelů, parametry
 * alertu, alertText (úplný log) a monitor-now.json. `alert: false` = krátká pauza (pod 10min práhem
 * monitoru) → alert nesmí vzniknout, tabulka a JSON důvod přesto mít musí. */
function assertReasonEverywhere(snap, nowJson, ref, expected, { alert = true } = {}) {
  const row = rowOf(snap, ref);
  assert.ok(row, `monitor má řádek pro ${ref}`);
  assert.ok(row.states.includes('paused'), `${ref}: stav 'paused' (je: ${JSON.stringify(row.states)})`);
  assert.strictEqual(row.pausedReason, expected, `${ref}: důvod v tabulce modelů`);
  assert.ok(String(row.pausedReason).startsWith('kontrola čela ('), `${ref}: smlouva startsWith('kontrola čela (')`);
  assert.ok(row.pausedUntil > Date.now(), `${ref}: pausedUntil v budoucnosti`);
  const a = alertOf(snap, ref);
  if (alert) {
    assert.ok(a, `${ref}: omniPaused alert exists`);
    assert.strictEqual(a.params.reason, expected, `${ref}: reason v parametrech alertu`);
    const txt = alertText(a);
    assert.ok(txt.includes(expected) && txt.includes(ref), `${ref}: alertText obsahuje důvod i model (${txt})`);
    const na = nowJson.alerts.find((y) => y.code === 'omniPaused' && y.params.model === ref);
    assert.ok(na && na.params.reason === expected, `${ref}: monitor-now.json přenáší reason v alertu`);
  } else {
    assert.ok(!a, `${ref}: krátká pauza (< 10 min) nesmí volat alert`);
  }
  const nrow = nowJson.models.find((m) => m.model === ref);
  assert.ok(nrow && nrow.pausedReason === expected, `${ref}: monitor-now.json přenáší důvod v tabulce modelů`);
}

(async () => {
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-monpause-'));
  const logs = [];
  try {
    const eng = new OmniRoute({ dataDir: dir, log: (l) => logs.push(String(l)) });
    eng.ready = true;
    eng.port = mock.address().port;
    eng.apiKey = 'k'.repeat(32);
    const m = new Map();
    m.set('zdarma-max', LIST.map((x) => ({ ...x })));
    eng.baseLists = m;
    eng.api = async () => ({ items: [] }); // cooldown API OmniRoute bez startu: simulace – žádné cizí pauzy

    // --- kolo 1: všech 7 modelů čela spadne na svůj důvod → syncCooldowns → 7 pauz
    const r1 = await eng.probeHeads(PAUSE);
    assert.strictEqual(r1.probed, 7, 'všech 7 modelů čela zkoušeno');
    await eng.syncCooldowns();
    assert.strictEqual(eng.paused.size, 7, 'po syncCooldowns je v pauze všech 7 modelů');

    const mid = nextUtcMidnight();
    const now1 = Date.now();
    // měření immediately po kole 1 (pozdější kola přepisují záznamy eskalace)
    const dGone = pauseMin(eng.probePaused.get('u/gone'));
    const d400 = pauseMin(eng.probePaused.get('q/always400'));
    const dOver1 = pauseMin(eng.probePaused.get('z/overload'));
    const dOver529_1 = pauseMin(eng.probePaused.get('z/u529')); // F23: první 529 → 20 min (PROBE_PAUSE_MS[529])
    const dUp = pauseMin(eng.probePaused.get('z/u429'));
    const fqMin = Math.round((mid - now1) / MIN);

    const mon = new Monitor({ logDir: () => path.join(dir, 'logs') });
    const monInput = () => ({
      version: 'test-monpause', omni: { ready: true, url: `http://127.0.0.1:${eng.port}`, providers: 4, combos: 1 },
      omniEngine: eng, opencode: { running: true, url: 'http://127.0.0.1:4096', restarts: 0 },
      race: { n: 0, stats: {} }, calls: [],
      fullLog: { on: true, file: 'logs/test.jsonl' }, callLog: { on: true, todayBytes: 0, dir: 'logs/calls' },
      keyHealth: { at: Date.now(), items: [{ provider: 'openrouter', ok: true }] }, diskFree: 50 * 1024 ** 3,
    });
    const snap1 = mon.snapshot(monInput(), now1);
    const nowJson1 = nowPayloadOf(snap1);
    assert.ok(snap1.ok, 'snapshot bez error alertů (pauzy jsou info)');

    // --- důvody 1. kola ve čtyřech výstupech monitoru
    assertReasonEverywhere(snap1, nowJson1, 'u/gone', R.gone); // GOAL IT 72: „model zmizel z katalogu“ u 12h pauzy
    assert.ok(rowOf(snap1, 'u/gone').pausedUntil - now1 > 11.9 * 3600000, `gone: 12h pauza (je ${dGone} min)`);
    assertReasonEverywhere(snap1, nowJson1, 'q/always400', R.bare400, { alert: false }); // 5 min < 10min práh
    assertReasonEverywhere(snap1, nowJson1, 'z/overload', R.bare429); // over=1 holý tvar (smlouva prefixu)
    assertReasonEverywhere(snap1, nowJson1, 'z/u429', R.upstream); // F24: limit poolu, ne přetížení modelu
    assertReasonEverywhere(snap1, nowJson1, 'z/u529', R.bare529); // F23: 529 přetížení z.ai, over=1 holý tvar
    // free kvóta: pauza celého účtu do resetu 00:00 UTC; monitor hlásí jen pauzy ≥ 10 min, takže
    // těsně před samotným resetem alert nespouštíme (tabulka + monitor-now.json musí důvod nést vždy)
    const fqAlert = mid - now1 >= 10 * MIN;
    for (const ref of ['openrouter/google/gemma-4-31b-it:free', 'openrouter/meta-llama/llama-3.3-70b:free']) {
      assertReasonEverywhere(snap1, nowJson1, ref, R.freeQuota, { alert: fqAlert });
      assert.ok(Math.abs(rowOf(snap1, ref).pausedUntil - mid) < 5000, `${ref}: pauza do resetu ${new Date(mid).toISOString()}`);
    }
    const alerts1 = snap1.alerts.filter((a) => a.code === 'omniPaused').length;

    // --- syncCooldowns po kole → nový snapshot (pomocná pro 2. a 3. kolo eskalace)
    const snapAfter = async () => {
      await eng.syncCooldowns();
      const now = Date.now();
      const s = mon.snapshot(monInput(), now);
      return { s, nj: nowPayloadOf(s) };
    };

    // --- kolo 2: pauza přetíženého modelu vyprší, poskytovatel dál vrací 429 → „2. po sobě“ v monitoru
    expirePause(eng, 'z/overload');
    const h1 = hits.overload;
    const r2 = await eng.probeHeads(PAUSE);
    assert.strictEqual(r2.probed, 1, '2. kolo: jen model s vypršenou pauzou');
    assert.strictEqual(hits.overload - h1, 1, '2. kolo: přesně jeden dotaz navíc (poskytovatel se nepřetěžuje)');
    const dOver2 = pauseMin(eng.probePaused.get('z/overload'));
    const { s: snap2, nj: nj2 } = await snapAfter();
    assertReasonEverywhere(snap2, nj2, 'z/overload', R.over2);
    assertReasonEverywhere(snap2, nj2, 'u/gone', R.gone); // přebudování pauz nesmí ztrácet ostatní důvody

    // --- kolo 3: třetí 429 po sobě → strop eskalace 12 h, „3. po sobě“ v monitoru
    expirePause(eng, 'z/overload');
    await eng.probeHeads(PAUSE);
    const dOver3 = pauseMin(eng.probePaused.get('z/overload'));
    const o3 = eng.probePaused.get('z/overload');
    assert.ok(o3 && o3.over === 3, '3. kolo: over=3');
    const { s: snap3, nj: nj3 } = await snapAfter();
    assertReasonEverywhere(snap3, nj3, 'z/overload', R.over3);
    assertReasonEverywhere(snap3, nj3, 'u/gone', R.gone);

    // --- 529 eskalace (F23: z.ai vrací přetížení jako 429 i 529, code 1305): první 529 → holý tvar,
    // po ručním vypršení pauzy a dalším 529 → „2. po sobě“ (2 h). Stejná šablona jako 429, liší se jen status.
    expirePause(eng, 'z/u529');
    const h529 = hits.u529;
    const r529 = await eng.probeHeads(PAUSE);
    assert.strictEqual(r529.probed, 1, '529 kolo: jen model s vypršenou pauzou');
    assert.strictEqual(hits.u529 - h529, 1, '529 kolo: přesně jeden dotaz navíc (poskytovatel se nepřetěžuje)');
    const o529 = eng.probePaused.get('z/u529');
    assert.ok(o529 && o529.over === 2, `529: over=2 (je ${o529 && o529.over})`);
    const dOver529 = pauseMin(o529);
    const { s: snap529, nj: nj529 } = await snapAfter();
    assertReasonEverywhere(snap529, nj529, 'z/u529', R.over2_529);
    assertReasonEverywhere(snap529, nj529, 'z/overload', R.over3); // přebudování pauz nesmí ztrácet ostatní důvody

    audit.pass = true;
    audit.nums = {
      hits: { ...hits }, probed: { kolo1: r1.probed, kolo2: r2.probed, kolo529: r529.probed },
      pauseMin: { gone: dGone, bare400: d400, overload: { over1: dOver1, over2: dOver2, over3: dOver3 }, five29: { over1: dOver529_1, over2: dOver529 }, upstream: dUp, freeQuotaDoResetu: fqMin },
      reasons: { ...R },
      alerts: { snap1: alerts1, freeQuotaAlertGate: fqAlert ? 'hlášen (≥ 10 min do resetu)' : 'přeskočen (< 10 min do resetu UTC)' },
    };
    console.log(`monitor-pause-reasons OK (důvody pauz dorazí do tabulky + alertu + alertText + monitor-now.json: gone ${dGone} min „${R.gone}“, 400 ${d400} min bez alertu, 429 eskalace ${dOver1}→${dOver2}→${dOver3} min, 529 eskalace ${dOver529_1}→${dOver529} min, upstream ${dUp} min, free kvóta do resetu za ${fqMin} min; ${alerts1} omniPaused alertů; dotazy: ${JSON.stringify(hits)})`);
  } finally {
    mock.closeAllConnections?.();
    await new Promise((r) => mock.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((e) => { audit.error = String((e && e.message) || e); console.error(e); process.exitCode = 1; })
  .finally(() => { audit.ms = Date.now() - t0; archiveRun('monitor-pause-reasons', audit); });