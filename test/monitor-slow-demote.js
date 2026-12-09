'use strict';
// IT 75 (nález IT 74, soudce IT 74 bod 2): model odsunutý 2. roundou kontroly čela (probeSlow) musí být
// vidět v monitoru. Dosavadní pokrytí stálo na polovičách: omni-probe-slowpass.js ověřuje engine (probeSlow,
// isSlow, odsun na konec combo), ale monitor četl stav 'slow' jen z omni.slow (historie volání; monitor.js
// nikdy nečetl omni.probeSlow) a řádky modelů jen z volání < 1 h, závodů, cool/lag a pauz → model, který
// odpověděl až v slowPass a nemá žádná recent volání, v monitoru úplně chyběl – uživatel by neuviděl, že ho
// appka vědomě dává na konec combo. Test žene skutečný OmniRoute
// engine přes mock poskytovatele (žádná síť, žádná kvóta): slowpoke neodpoví do fast stropu (400 ms), ale v
// slowPass (6 s) ano → probeSlow → syncCooldowns → Monitor.snapshot() → tabulka modelů a monitor-now.json
// (lehký snapshot bez omniEngine, jak ho píše main.js) musí model ukázat se stavem 'slow' (ne 'paused' –
// odsun ≠ pauza), po vypršení odsun z monitoru zmizí. RED kontrola: bez řádkového zdroje a stavu z probeSlow
// v monitor.js tento test padá na prvním assertu řádku (archivy results/monitor-slow-demote-*).
// Použití: node test/monitor-slow-demote.js
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { OmniRoute } = require('../src/omniroute');
const { Monitor } = require('../src/monitor');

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
sweepStaleTmp('zd-monslow-');

const audit = { at: new Date().toISOString(), test: 'monitor-slow-demote', pass: false };
const t0 = Date.now();
// IT 97: totéž co IT 96, jen pro testy archivující přes .finally – při neošetřené výjimce process umírá
// dřív, než .finally doběhne, a archiv nevznikne vůbec (podnět soudce IT 96, bod 2). Handler zapíše text
// selhání do archivu synchroně; stack míří na stderr, exit code 1 platí.
process.on('uncaughtException', (e) => { if (!audit.pass && !audit.error) audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} if (!audit.pass) { audit.ms = Date.now() - t0; archiveRun('monitor-slow-demote', audit); } process.exit(1); });
const MIN = 60 * 1000;

const DELAY_SLOWPOKE_MS = 1200; // víc než fast strop (400 ms), míň než slow strop (6000 ms) → odsun, ne mrtvý model
const hits = {}; // id modelu → kolik dotazů dostal (měří se, že slowPass nepřetěžuje poskytovatele)
const mock = http.createServer((req, res) => {
  res.on('error', () => {}); // klient může fast probe stornovat (AbortSignal) dříve, než mock odpoví
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    let b = {};
    try { b = JSON.parse(raw || '{}'); } catch { /* neovlivňuje výsledek */ }
    const id = String(b.model || '').split('/').pop();
    hits[id] = (hits[id] || 0) + 1;
    const reply = () => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'OK' } }] }));
    };
    if (id === 'slowpoke') setTimeout(() => { try { reply(); } catch { /* socket už klient zavřel */ } }, DELAY_SLOWPOKE_MS);
    else reply();
  });
});

// Oba modely v jednom combo: slowpoke (pomalý → odsun), fast (rychlý → nesmí být označen jako pomalý)
const LIST = [
  { ref: 's/slowpoke', provider: 's', id: 'slowpoke' },
  { ref: 's/fast', provider: 's', id: 'fast' },
];

const rowOf = (snap, ref) => snap.models.find((m) => m.model === ref);
// monitor-now.json píše main.js jako JSON.stringify(light), kde light = snapshot bez omniEngine
const nowPayloadOf = (snap) => { const { omniEngine, ...light } = snap; return JSON.parse(JSON.stringify(light)); };
const slowMin = (s) => Math.round((((s?.until || 0) - Date.now()) / MIN) * 10) / 10;

(async () => {
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-monslow-'));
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

    // --- kontrola čela: fast strop 400 ms (slowpoke se do něj nevměstná), slow strop 6 s pro 2. roundu
    const r1 = await eng.probeHeads({ combos: ['zdarma-max'], timeoutMs: 400, slowTimeoutMs: 6000, concurrency: 5 });
    assert.strictEqual(r1.probed, 2, 'oba modely čela zkoušeny');
    await eng.slowPassing; // 2. rounda rozhodne: slowpoke odpověděl až po fast stropu → odsun, ne pauza

    // engine strana (ověřuje i test omni-probe-slowpass; tady jen pojistka, že mock dělá co má)
    const ps = eng.probeSlow.get('s/slowpoke');
    assert.ok(ps, 'slowPass označil slowpoke jako pomalý (probeSlow)');
    const psMin = slowMin(ps);
    assert.ok(psMin > 110 && psMin < 121, `odsun trvá PROBE_SLOW_MS 2 h (je ${psMin} min)`);
    assert.ok(!eng.probePaused.has('s/slowpoke'), 'timeout pauza po odpovědi v slowPass smazána (odsun ≠ pauza)');
    assert.ok(eng.slowSeen.has('s/slowpoke'), 'slowSeen zaznamenán (paměť „už dokázaně pomalý")');
    assert.ok(!eng.probeSlow.has('s/fast'), 'rychlý model odsunut není');
    await eng.syncCooldowns();

    // --- monitor: odsunutý model musí mít řádek se stavem 'slow' (RED: před opravou monitor.js jej nevidí)
    const mon = new Monitor({ logDir: () => path.join(dir, 'logs') });
    const monInput = () => ({
      version: 'test-monslow', omni: { ready: true, url: `http://127.0.0.1:${eng.port}`, providers: 1, combos: 1 },
      omniEngine: eng, opencode: { running: true, url: 'http://127.0.0.1:4096', restarts: 0 },
      race: { n: 0, stats: {} }, calls: [],
      fullLog: { on: true, file: 'logs/test.jsonl' }, callLog: { on: true, todayBytes: 0, dir: 'logs/calls' },
      keyHealth: { at: Date.now(), items: [{ provider: 's', ok: true }] }, diskFree: 50 * 1024 ** 3,
    });
    const snap = mon.snapshot(monInput());
    const row = rowOf(snap, 's/slowpoke');
    assert.ok(row, 'monitor má řádek pro odsunutý model s/slowpoke (jen probeSlow, žádná volání za poslední hodinu)');
    assert.ok(row.states.includes('slow'), `stav 'slow' z probeSlow (je: ${JSON.stringify(row.states)})`);
    assert.ok(!row.states.includes('paused'), 'odsun z 2. roundy není pauza');
    assert.strictEqual(row.pausedUntil, null, 'odsun nemá pausedUntil');
    assert.ok(row.slowUntil > Date.now(), `slowUntil v budoucnosti (je ${row.slowUntil})`);
    const frow = rowOf(snap, 's/fast');
    assert.ok(!frow || !frow.states.includes('slow'), 'rychlý model označen jako pomalý není');
    assert.ok(snap.ok, 'snapshot bez error alertů (odsun je info)');

    // monitor-now.json (lehký snapshot bez omniEngine) musí odsun nést stejně jako tabulka
    const nowJson = nowPayloadOf(snap);
    const nrow = nowJson.models.find((mm) => mm.model === 's/slowpoke');
    assert.ok(nrow && nrow.states.includes('slow'), 'monitor-now.json přenáší odsun (stav i řádek)');
    const slowUntilMinAtSnap = slowMin({ until: row.slowUntil }); // archivní číslo před ručním vypršením níže

    // --- po vypršení odsun z monitoru zmizí (strop PROBE_SLOW_MS uplynul; ručně do minulosti, test nečeká 2 h)
    eng.probeSlow.get('s/slowpoke').until = Date.now() - 1000;
    const snap2 = mon.snapshot(monInput());
    const row2 = rowOf(snap2, 's/slowpoke');
    assert.ok(!row2 || !row2.states.includes('slow'), `po vypršení odsun v monitoru nezůstal (řádek: ${JSON.stringify(row2 && row2.states)})`);

    audit.pass = true;
    audit.nums = {
      hits: { ...hits }, probed: r1.probed, slowpokeDelayMs: DELAY_SLOWPOKE_MS,
      demoteMin: psMin, slowUntilMinAtSnap, states: { slowpoke: row.states, fast: frow ? frow.states : [] },
    };
    console.log(`monitor-slow-demote OK (odsun probeSlow → monitor: row s/slowpoke se stavy ${JSON.stringify(row.states)}, slowUntil za ${slowUntilMinAtSnap} min, monitor-now.json přenáší, po vypršení zmizí; dotazy: ${JSON.stringify(hits)})`);
  } finally {
    mock.closeAllConnections?.();
    await new Promise((r) => mock.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((e) => { audit.error = String((e && e.message) || e); console.error(e); process.exitCode = 1; })
  .finally(() => { audit.ms = Date.now() - t0; archiveRun('monitor-slow-demote', audit); });