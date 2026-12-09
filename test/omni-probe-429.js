'use strict';
// Kontrola zdraví čela tierů (OmniRoute.probeHeads) na poskytovateli, který trvale vrací 429 – reálný scénář F23:
// zai glm-4.7-flash vracel 429/code 1305 „temporarily overloaded“ bez retry-after 5× po sobě (7. 12. 05:58–09:23 UTC,
// >3,5 h). Ověřuje, že appka takového modela zpracovává bez zátěže poskytovatele a bez ztráty pauzy:
//   1) 429 se neopakuje (druhý pokus s max_tokens 64 existuje jen pro 400) → přesně 1 dotaz na kontrolní kolo,
//   2) 1. 429 = 20min pauza (PROBE_PAUSE_MS[429]), ne výchozích 5 min,
//   3) syncCooldowns() zkopíruje pauzu z kontroly do `paused` (důvod „kontrola čela (429)“) a isPaused drží,
//   4) ESKALACE ŘADY (IT 61, F23): 2. 429 po sobě → 2 h, 3. a dál → 12 h (strop). Přetěžovanému providerovi tak
//      nevzniká ~48 dotazů denně (kolo 30 min, pauza 20 min) a model se každou hodinu nevrací do závodu,
//   5) řadu drží overloadMemo v zdarma-sync.json – přežije restart (jinak by každé restartu appky vracelo 20 min),
//   6) skutečný úspěch (200) řadu přeruší → další 429 od 20 min,
//   7) ZDARMA_PROBE_429_ESCALATE=0 eskalaci vypne (A/B) a pauzy zůstávají 20min,
//   8) 529 „přetížen“ (F23 rodina: zai vrací přetížení jako 429 i 529, code 1305; v logu uživatele 102× 529
//      vs 25× 429) eskaluje stejně jako 429; accountový 429 free-models-per-day zůstává mimo řadu (vyřazení
//      FREE_QUOTA_RE – limit účtu, ne přetížení modelu).
//   9) řada eskalace je i v důvodu pauzy („kontrola čela (529, 3. po sobě)“): monitor a úplný log rozliší
//      první 20min pauzu od 3. dvanáctihodinové (soudce IT 62 – kontrola pauz „kontrola čela (529)“).
//  10) F24 (IT 68): 429 „temporarily rate-limited upstream“ (gemma-4-31b-it:free na OpenRouter, limit_source
//      upstream_provider_shared_pool = sdílený pool Google AI Studio) není přetížení modelu (F23) ani kvóta
//      účtu – model může být zdravý. Pauza nese příznak upstream → monitor ukáže důvod „kontrola čela
//      (429, upstream limit)“, eskalace řady platí stejně, free-quota třída se nespouští, příznak přežije restart.
// Žádná síť, žádná kvóta, nikdy nesahá na profil uživatele. Použití: node test/omni-probe-429.js
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { OmniRoute } = require('../src/omniroute');

// IT 55/57/58 smlouva: výsledek běhu (pass/error/ms + klíčová čísla) do docs/research/…/results/,
// na startu promazat leftover tmp složky starší než 2 h.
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
sweepStaleTmp('zd-probe429-');

const audit = { at: new Date().toISOString(), test: 'omni-probe-429', pass: false };
const t0 = Date.now();
// IT 97: totéž co IT 96, jen pro testy archivující přes .finally – při neošetřené výjimce process umírá
// dřív, než .finally doběhne, a archiv nevznikne vůbec (podnět soudce IT 96, bod 2). Handler zapíše text
// selhání do archivu synchroně; stack míří na stderr, exit code 1 platí.
process.on('uncaughtException', (e) => { if (!audit.pass && !audit.error) audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} if (!audit.pass) { audit.ms = Date.now() - t0; archiveRun('omni-probe-429', audit); } process.exit(1); });

// Tělo chyby skutečné z F23 (zai glm-4.7-flash, 429/code 1305, bez retry-after).
const OVERLOAD_BODY = { error: { code: '1305', message: 'The service may be temporarily overloaded, please try again later' } };
// 529 je stejný stav přetížení jen s jiným statusem (guard/index.mjs: zai vracel 529 „[1305] temporarily
// overloaded“; v logu uživatele 102× 529 vs 25× 429). Tělo přebírá tvar z guard komentáře.
const OVERLOAD_BODY_529 = { error: { code: '1305', message: '[1305] The service may be temporarily overloaded, please try again later' } };
// Tělo chyby skutečné z F24 (OpenRouter gemma-4-31b-it:free, 429, limit sdíleného poolu Google AI Studio;
// archiv results/openrouter-quota-2026-12-08T00-07-47.json). probeOnce tělo zkracuje na 300 znaků –
// fráze „rate-limited upstream" je v prvních ~140 znacích, regex v appce na ni může spolehlivě sahat.
const UPSTREAM_BODY = { error: { message: 'Provider returned error', code: 429, metadata: { raw: 'google/gemma-4-31b-it:free is temporarily rate-limited upstream. Please retry shortly, or add your own provider key to use your own limits: https://openrouter.ai/workspaces/default/byok', provider_name: 'Google AI Studio', is_byok: false, provider_error_code: '429', limit_source: 'upstream_provider_shared_pool', remedy_hint: 'Add your own provider key or retry shortly' } } };
let overloadMode = '429'; // '429' = přetížený (F23), 'ok' = uzdravený (přerušení řady)
const MODELS = {
  overload: () => overloadMode === '429' ? [429, OVERLOAD_BODY] : [200, { choices: [{ message: { role: 'assistant', content: 'OK' } }] }],
  ok: () => [200, { choices: [{ message: { role: 'assistant', content: 'OK' } }] }],
  o529: () => [529, OVERLOAD_BODY_529],
  fq429: () => [429, { error: { message: 'OpenRouter: free-models-per-day quota exceeded (50/50)' } }],
  u429: () => [429, UPSTREAM_BODY], // F24: limit upstream poolu, ne přetížení modelu
};
const hits = {}; // id modelu → kolik dotazů dostal (1 za kolo = poskytovatel se nepřetěžuje)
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

const MIN = 60 * 1000;
const pauseMin = (p) => Math.round((((p?.until || 0) - Date.now()) / MIN) * 10) / 10;
// Ruční vypršení pauzy (test nemá čekat 20 min/2 h/12 h): záznam zůstává v mapě, jen until jde do minulosti.
const expirePause = (eng, key) => {
  const now = Date.now();
  const p = eng.probePaused.get(key); if (p) p.until = now - 1000;
  const c = eng.paused.get(key); if (c) c.until = now - 1000;
};

(async () => {
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-probe429-'));
  let dir529 = null; // scénář 529 má vlastní dataDir (vlastní overloadMemo), úklid v finally
  const logs = [];
  const baseLists = () => {
    const m = new Map();
    m.set('zdarma-max', [
      { ref: 'z/overload', provider: 'z', id: 'overload' },
      { ref: 'g/ok', provider: 'g', id: 'ok' },
    ]);
    return m;
  };
  const PAUSE = { combos: ['zdarma-max'], timeoutMs: 3000, slowTimeoutMs: 0, concurrency: 5 };
  try {
    const eng = new OmniRoute({ dataDir: dir, log: (l) => logs.push(String(l)) });
    eng.ready = true;
    eng.port = mock.address().port;
    eng.apiKey = 'k'.repeat(32);
    eng.baseLists = baseLists();

    // --- kolo 1: přetěžovaný model dostane 20min pauzu (1. 429), právě jeden dotaz ---
    const r1 = await eng.probeHeads(PAUSE);
    assert.strictEqual(r1.probed, 2, 'prošly oba modely čela');
    assert.strictEqual(r1.results['z/overload'], 429, '429 se počítá jako selhání kontroly');
    assert.strictEqual(hits.overload, 1, '429 se neopakuje (druhý pokus jen pro 400) → 1 dotaz za kolo');
    assert.strictEqual(hits.ok, 1, 'zdravý model: 1 dotaz');
    const p1 = eng.probePaused.get('z/overload');
    assert.ok(p1 && p1.status === 429, '429 model dostane lokální pauzu: ' + JSON.stringify(p1));
    const d1 = pauseMin(p1);
    assert.ok(d1 > 19 && d1 < 21, `1. pauza z 429 je 20 min (PROBE_PAUSE_MS[429]), ne výchozích 5: ${d1} min`);
    assert.ok(!eng.probePaused.has('g/ok'), 'zdravý model bez pauzy');
    assert.ok(!p1.freeQuota, '429 přetížení není denní free quota (jinak by padla openrouter třída)');
    assert.strictEqual(p1.over, 1, 'pauza nese číslo člena řady (over=1)');
    const since1 = p1.since;
    assert.ok(typeof since1 === 'number' && since1 > 0, 'pauza nese začátek řady selhání (since)');
    assert.strictEqual(eng.overloadMemo.get('z/overload')?.n, 1, 'řada 429 zaznamenána (n=1)');

    // --- syncCooldowns: pauza z kontroly musí přežít do `paused` (jinak se model vrátí do čela combo) ---
    eng.api = async () => ({ items: [] }); // OmniRoute cooldown API bez startu: simulace – žádné cizí pauzy
    const co = await eng.syncCooldowns();
    assert.strictEqual(co.fromProbe, 1, 'pauza z kontroly zkopírována do paused');
    assert.strictEqual(eng.paused.get('z/overload')?.reason, 'kontrola čela (429)', 'důvod pauzy v logu/OmniRoute tvaru „kontrola čela (429)“');
    assert.ok(eng.isPaused({ provider: 'z', id: 'overload' }), 'isPaused drží i po syncCooldowns');
    assert.ok(!eng.isPaused({ provider: 'g', id: 'ok' }), 'zdravý model není v pauze');

    // --- kolo 2 (F23): pauza vyprší, poskytovatel dál vrací 429 → ESKALACE na 2 h, jeden dotaz navíc ---
    let h0 = hits.overload;
    expirePause(eng, 'z/overload');
    const r2 = await eng.probeHeads(PAUSE);
    assert.strictEqual(hits.overload - h0, 1, 'druhé kolo: právě 1 dotaz navíc (žádné přetěžování poskytovatele)');
    assert.strictEqual(hits.ok, 1, 'zdravý model má čerstvý doklad odpovědi → v dalším kole gate přeskočí (0 dotazů navíc)');
    const p2 = eng.probePaused.get('z/overload');
    assert.ok(p2 && p2.until > Date.now(), 'po druhém 429 pauza znovu platí');
    const d2 = pauseMin(p2);
    assert.ok(d2 > 119 && d2 < 121, `2. 429 po sobě → pauza 2 h (eskalace řady), ne 20 min: ${d2} min`);
    assert.strictEqual(p2.over, 2, 'pauza nese číslo člena řady (over=2)');
    assert.strictEqual(p2.since, since1, 'since zůstává začátek řady selhání (F23: přetrvávající výpadek, ne jednotlivá odpověď)');
    assert.strictEqual(eng.overloadMemo.get('z/overload')?.n, 2, 'řada v paměti narostla na n=2');

    // --- kolo 3: další 429 → strop 12 h ---
    expirePause(eng, 'z/overload');
    await eng.probeHeads(PAUSE);
    const p3 = eng.probePaused.get('z/overload');
    const d3 = pauseMin(p3);
    assert.ok(d3 > 719 && d3 < 721, `3. 429 po sobě → pauza 12 h (strop eskalace): ${d3} min`);
    assert.strictEqual(p3.over, 3, 'pauza nese číslo člena řady (over=3)');

    // --- kolo 4: dál 429 → strop drží (12 h, ne víc) ---
    expirePause(eng, 'z/overload');
    await eng.probeHeads(PAUSE);
    const p4 = eng.probePaused.get('z/overload');
    const d4 = pauseMin(p4);
    assert.ok(d4 > 719 && d4 < 721, `4. 429 po sobě → pauza dál 12 h (strop): ${d4} min`);
    assert.strictEqual(eng.overloadMemo.get('z/overload')?.n, 4, 'řada pokračuje (n=4), pauza jen od 12 h');

    // --- perzistence (IT 52 + IT 61): pauza i řada v zdarma-sync.json, po „restartu“ obě obnoveny ---
    const sync = JSON.parse(fs.readFileSync(path.join(dir, 'zdarma-sync.json'), 'utf8'));
    const sp = sync.probePaused && sync.probePaused['z/overload'];
    assert.ok(sp && sp.until > Date.now(), 'pauza z 429 uložená do zdarma-sync.json (po restartu appka nepřepadne na přetěžovaný poskytovatel)');
    assert.ok(sync.overload && sync.overload['z/overload'] && sync.overload['z/overload'].n === 4, 'řada 429 (n=4) uložená do zdarma-sync.json');
    const eng2 = new OmniRoute({ dataDir: dir, log: () => {} });
    eng2.loadHashes();
    const restored = eng2.probePaused.get('z/overload');
    assert.ok(restored && restored.until === sp.until, 'pauza obnovená po loadHashes se stejným koncem');
    assert.ok(eng2.isPaused({ provider: 'z', id: 'overload' }), 'isPaused po obnovení drží');
    assert.strictEqual(eng2.overloadMemo.get('z/overload')?.n, 4, 'řada 429 obnovená po loadHashes (restart appku nesmí eskalaci resetovat)');

    // --- restart pokračuje v eskalaci: eng2 (nový engine, načtená řada n=4) → další 429 → opět 12 h ---
    eng2.port = mock.address().port;
    eng2.apiKey = 'k'.repeat(32);
    eng2.ready = true;
    eng2.baseLists = baseLists();
    expirePause(eng2, 'z/overload');
    await eng2.probeHeads(PAUSE);
    const d5 = pauseMin(eng2.probePaused.get('z/overload'));
    assert.ok(d5 > 719 && d5 < 721, `po restartu řada pokračuje (n=5) → opět 12 h, ne znovu 20 min: ${d5} min`);

    // --- uzdravení přeruší řadu: 200 → další 429 od 20 min ---
    overloadMode = 'ok';
    expirePause(eng, 'z/overload');
    h0 = hits.overload;
    await eng.probeHeads(PAUSE);
    assert.strictEqual(hits.overload - h0, 1, 'uzdravený model: 1 dotaz (200)');
    assert.ok(!eng.overloadMemo.has('z/overload'), 'úspěch smazá řadu 429 z paměti');
    overloadMode = '429';
    h0 = hits.overload;
    await eng.probeHeads({ ...PAUSE, force: true }); // force: okAt je čerstvý, gate by model jinak přeskočil
    assert.strictEqual(hits.overload - h0, 1, 'po uzdravení: 1 dotaz');
    const p6 = eng.probePaused.get('z/overload');
    const d6 = pauseMin(p6);
    assert.ok(d6 > 19 && d6 < 21, `úspěch přerušil řadu → další 429 od 20 min: ${d6} min`);
    assert.strictEqual(p6.over, 1, 'řada od nuly (over=1)');

    // --- A/B: ZDARMA_PROBE_429_ESCALATE=0 → pauzy zůstávají 20 min, řada se nepiše ---
    process.env.ZDARMA_PROBE_429_ESCALATE = '0';
    expirePause(eng, 'z/overload');
    await eng.probeHeads({ ...PAUSE, force: true });
    const p7 = eng.probePaused.get('z/overload');
    const d7 = pauseMin(p7);
    assert.ok(d7 > 19 && d7 < 21, `ESCALATE=0 → zpět plochých 20 min: ${d7} min`);
    assert.strictEqual(eng.overloadMemo.get('z/overload')?.n, 1, 'ESCALATE=0 se řady nedotkne (stále n=1 z předchozího kola)');
    delete process.env.ZDARMA_PROBE_429_ESCALATE;

    // --- dopad na dotazy přetěžovanému providerovi (12h okno, kolo 30 min, trvalé 429) ---
    // dřív: pauza 20 min < kolo 30 min → model se kontroluje každé kolo = 24 dotazů/12 h.
    // ted: 20 min → 2 h → 12 h → v prvních 12 h jen 3 dotazy, pak 12h pauza (steady state ~2 dotazů/den).
    const simulate = (schedule) => {
      let t = 0, probes = 0, i = 0;
      while (t < 12 * 60) { probes++; t += Math.max(30, schedule[Math.min(i, schedule.length - 1)]); i++; }
      return probes;
    };
    const probesOld = simulate([20]);
    const probesNew = simulate([20, 120, 720]);
    assert.ok(probesOld >= 20 && probesNew <= 4, `12h okno: dřív ${probesOld} dotazů, ted ${probesNew} (eskalace 8× méně zátěže)`);

    // --- Scénář 8: 529 „přetížen“ (rodina F23). zai vrací přetížení jako 429 i 529 (code 1305); v logu
    // uživatele bylo 102× 529 vs 25× 429, ale appka dávala 529 plochých 5min pauz (PROBE_PAUSE_MS[529] chyběl
    // a eskalace kryla jen 429) → trvalý výpadek 529 znamenal opět ~48 dotazů denně přetěžovanému providerovi
    // a model se každou hodinu vracel do závodu. 529 musí eskalovat stejně jako 429.
    dir529 = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-probe429-529-')); // přiřazení do vnější let (ř. 100), ne const stínící — finally (ř. 367) jinak maže null a adresář unikat
    const eng529 = new OmniRoute({ dataDir: dir529, log: () => {} });
    eng529.ready = true;
    eng529.port = mock.address().port;
    eng529.apiKey = 'k'.repeat(32);
    const m529 = new Map();
    m529.set('zdarma-max', [
      { ref: 'z/o529', provider: 'z', id: 'o529' },
      { ref: 'z/fq429', provider: 'z', id: 'fq429' },
    ]);
    eng529.baseLists = m529;
    const r529 = await eng529.probeHeads(PAUSE);
    assert.strictEqual(r529.results['z/o529'], 529, '529 se počítá jako selhání kontroly');
    assert.strictEqual(hits.o529, 1, '529 se neopakuje → přesně 1 dotaz za kolo');
    const q1 = eng529.probePaused.get('z/o529');
    assert.ok(q1 && q1.status === 529, 'model s 529 dostane lokální pauzu: ' + JSON.stringify(q1));
    const e1 = pauseMin(q1);
    assert.ok(e1 > 19 && e1 < 21, `1. 529 po sobě = 20min pauza (jako 429), ne výchozích 5: ${e1} min`);
    assert.strictEqual(q1.over, 1, '529 řada: over=1');
    // accountový 429 free-models-per-day: mimo řadu (limit účtu, ne přetížení) → plochých 20 min, bez over
    const qfq = eng529.probePaused.get('z/fq429');
    assert.ok(qfq && qfq.status === 429, 'free-quota 429 také dostane pauzu');
    const fqMin = pauseMin(qfq);
    assert.ok(fqMin > 19 && fqMin < 21, `free-quota 429: plochých 20 min: ${fqMin} min`);
    assert.ok(!qfq.over && !eng529.overloadMemo.has('z/fq429'), 'free-models-per-day do overloadMemo řady nepatří (FREE_QUOTA_RE vyřazení)');
    // syncCooldowns: důvod pauzy nese status 529
    eng529.api = async () => ({ items: [] });
    await eng529.syncCooldowns();
    assert.strictEqual(eng529.paused.get('z/o529')?.reason, 'kontrola čela (529)', 'syncCooldowns důvod „kontrola čela (529)“');
    const reasonOver1 = eng529.paused.get('z/o529')?.reason || '';
    // kolo 2: 529 → 2 h
    expirePause(eng529, 'z/o529');
    await eng529.probeHeads(PAUSE);
    const q2 = eng529.probePaused.get('z/o529');
    const e2 = pauseMin(q2);
    assert.ok(e2 > 119 && e2 < 121, `2. 529 po sobě → 2 h (eskalace): ${e2} min`);
    assert.strictEqual(q2.over, 2, '529 řada: over=2');
    // kolo 3: strop 12 h
    expirePause(eng529, 'z/o529');
    await eng529.probeHeads(PAUSE);
    const q3 = eng529.probePaused.get('z/o529');
    const e3 = pauseMin(q3);
    assert.ok(e3 > 719 && e3 < 721, `3. 529 po sobě → 12 h (strop): ${e3} min`);
    assert.strictEqual(q3.over, 3, '529 řada: over=3');
    // Scénář 9 (IT 63): řada eskalace musí být i v důvodu pauzy – monitor a úplný log rozliší první 20min
    // pauzu od 3. dvanáctihodinové (soudce IT 62: kontrola pauz „kontrola čela (529)“ v monitoru).
    // Před fixem: holé „kontrola čela (529)“ – over se do reason nepropisuje.
    await eng529.syncCooldowns();
    const reasonOver3 = eng529.paused.get('z/o529')?.reason || '';
    assert.match(reasonOver3, /kontrola čela \(529, 3\. po sobě\)/, 'důvod 3. 529 po sobě nese řadu (monitor uvidí proč 12 h)');
    // A/B pro 529: ESCALATE=0 → zpět plochých 20 min, řada se nedotkne
    process.env.ZDARMA_PROBE_429_ESCALATE = '0';
    expirePause(eng529, 'z/o529');
    await eng529.probeHeads(PAUSE);
    const e4 = pauseMin(eng529.probePaused.get('z/o529'));
    assert.ok(e4 > 19 && e4 < 21, `ESCALATE=0 pro 529 → plochých 20 min: ${e4} min`);
    assert.strictEqual(eng529.overloadMemo.get('z/o529')?.n, 3, 'ESCALATE=0 se 529 řady nedotkne (n=3)');
    delete process.env.ZDARMA_PROBE_429_ESCALATE;
    // dopad na dotazy (12h okno, kolo 30 min, trvalé 529): dřív plochá 5min pauza → dotaz každé kolo; ted eskalace
    const probes529Old = simulate([5]);
    const probes529New = simulate([20, 120, 720]);
    console.log(`  529 ve 12h okně: dřív ${probes529Old} dotazů, ted ${probes529New}`);
    assert.ok(probes529Old >= 20 && probes529New <= 4, `529 ve 12h okně: čekáno ~24 vs ~3, je ${probes529Old} vs ${probes529New}`);

    // --- Scénář 10 (F24, IT 68): gemma-4-31b-it:free vrací 429 „temporarily rate-limited upstream"
    // (limit_source upstream_provider_shared_pool – sdílený pool Google AI Studio na OpenRouter; 7. 12. 5× za
    // 35 min, kontrolní flint probe ve stejném okně 200 → limit poolu, ne účtu). Není to přetížení modelu
    // (F23) ani denní kvóta: model může být zdravý, limituje upstream pool. Pauza musí nést příznak upstream,
    // aby monitor rozlišel důvod („kontrola čela (429, upstream limit)"), eskalace řady platí stejně a
    // free-quota třída se nespouští. Před fixem IT 68: pauza bez příznaku, holý důvod „kontrola čela (429)".
    const dirU = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-probe429-u-'));
    const engU = new OmniRoute({ dataDir: dirU, log: () => {} });
    engU.ready = true;
    engU.port = mock.address().port;
    engU.apiKey = 'k'.repeat(32);
    const mU = new Map();
    mU.set('zdarma-max', [
      { ref: 'z/u429', provider: 'z', id: 'u429' },
      { ref: 'g/ok', provider: 'g', id: 'ok' },
    ]);
    engU.baseLists = mU;
    const rU = await engU.probeHeads(PAUSE);
    assert.strictEqual(rU.results['z/u429'], 429, 'upstream 429 se počítá jako selhání kontroly');
    assert.strictEqual(hits.u429, 1, 'upstream 429 se neopakuje → přesně 1 dotaz za kolo');
    const u1 = engU.probePaused.get('z/u429');
    assert.ok(u1 && u1.status === 429, 'upstream 429 dostane lokální pauzu: ' + JSON.stringify(u1));
    const uMin = pauseMin(u1);
    assert.ok(uMin > 19 && uMin < 21, `upstream 429: 20min pauza jako ostatní 429: ${uMin} min`);
    assert.ok(u1.upstream === true, 'pauza nese příznak upstream (limit poolu poskytovatele), ne přetížení modelu: ' + JSON.stringify(u1));
    assert.ok(!u1.freeQuota, 'upstream limit není denní free quota účtu (free-quota třída se nespouští)');
    assert.strictEqual(engU.overloadMemo.get('z/u429')?.n, 1, 'upstream 429 eskaluje jako řada (n=1)');
    // syncCooldowns: důvod rozliší limit upstream poolu od přetížení modelu (F23) i kvóty účtu
    engU.api = async () => ({ items: [] });
    await engU.syncCooldowns();
    const reasonU1 = engU.paused.get('z/u429')?.reason || '';
    assert.match(reasonU1, /kontrola čela \(429, upstream limit\)/, 'monitor uvidí „upstream limit" (F24): ' + reasonU1);
    // kolo 2: eskalace na 2 h, příznak přežije
    expirePause(engU, 'z/u429');
    await engU.probeHeads(PAUSE);
    const u2 = engU.probePaused.get('z/u429');
    const uMin2 = pauseMin(u2);
    assert.ok(uMin2 > 119 && uMin2 < 121, `2. upstream 429 po sobě → 2 h (eskalace): ${uMin2} min`);
    assert.strictEqual(u2.over, 2, 'upstream řada: over=2');
    assert.strictEqual(u2.upstream, true, 'příznak upstream přežije eskalaci');
    await engU.syncCooldowns();
    const reasonU2 = engU.paused.get('z/u429')?.reason || '';
    assert.match(reasonU2, /kontrola čela \(429, upstream limit, 2\. po sobě\)/, 'důvod nese i řadu eskalace: ' + reasonU2);
    // perzistence: příznak v zdarma-sync.json a po loadHashes (restart appky)
    const syncU = JSON.parse(fs.readFileSync(path.join(dirU, 'zdarma-sync.json'), 'utf8'));
    assert.ok(syncU.probePaused && syncU.probePaused['z/u429'] && syncU.probePaused['z/u429'].upstream === true, 'příznak upstream uložen do zdarma-sync.json');
    const engU2 = new OmniRoute({ dataDir: dirU, log: () => {} });
    engU2.loadHashes();
    assert.ok(engU2.probePaused.get('z/u429')?.upstream === true, 'příznak upstream obnoven po restartu (loadHashes)');
    fs.rmSync(dirU, { recursive: true, force: true });

    audit.pass = true;
    audit.nums = {
      hits: { ...hits }, pauseMin: { kolo1: d1, kolo2: d2, kolo3: d3, kolo4: d4, poRestartu: d5, poUzdraveni: d6, abOff: d7 },
      over: { kolo1: p1.over, kolo2: p2.over, kolo3: p3.over }, probed1: r1.probed, fromProbe: co.fromProbe,
      dotazy12h: { predEskalaci: probesOld, poEskalaci: probesNew },
      pause529Min: { kolo1: e1, kolo2: e2, kolo3: e3, abOff: e4 }, freeQuota429Min: fqMin,
      reason529: { first: reasonOver1, third: reasonOver3 },
      dotazy12h529: { pred: probes529Old, po: probes529New },
      upstream429Min: { kolo1: uMin, kolo2: uMin2 }, reasonUpstream: { first: reasonU1, second: reasonU2 },
    };
    console.log(`omni-probe-429 OK (429/529/1305: 1 dotaz za kolo; eskalace ${d1}→${d2}→${d3} min, strop ${d4}; 529 stejně ${e1}→${e2}→${e3}; free-quota mimo řadu; upstream limit (F24) ${uMin}→${uMin2} min s důvodem „${reasonU1}“; řada přežije restart; úspěch ji přeruší; 12h okno ${probesOld}→${probesNew} / 529 ${probes529Old}→${probes529New} dotazů)`);
  } finally {
    mock.closeAllConnections?.();
    await new Promise((r) => mock.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
    if (dir529) fs.rmSync(dir529, { recursive: true, force: true });
  }
})().catch((e) => { audit.error = String((e && e.message) || e); console.error(e); process.exitCode = 1; })
  .finally(() => { audit.ms = Date.now() - t0; archiveRun('omni-probe-429', audit); });