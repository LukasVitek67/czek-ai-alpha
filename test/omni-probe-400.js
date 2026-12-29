'use strict';
// Kontrola zdraví čela tierů (OmniRoute.probeHeads) na lokálním mocku: 400 na drobný dotaz nesmí hned znamenat
// „mrtvý model“ – reasoning modely odmítají max_tokens 1, přitom v relaci normálně odpovídají. Ověřuje:
//   1) model, který 400 vrací jen na max_tokens 1, se po druhém pokusu (max_tokens 64) bere jako funkční a nedostane pauzu,
//   2) model, který 400 vrací pořád, pauzu dostane a log ukáže tělo chyby (jinak se příčina nedá zjistit),
//   3) zdravý model se zkouší jen jednou,
//   4) model, který na max_tokens 1 mlčí (OpenRouter přes OmniRoute, 25. 11.), odpoví hned na první pokus (kontrola
//      posílá max_tokens 16),
//   5) kontrola streamuje a stačí jí první token: model, který pošle první token hned a pak spojení drží, je funkční
//      (kontrola na celou odpověď by vypršela); stream bez obsahu se pozná (firstToken false).
//   6) gone model (400 „not available in the active live catalog“) má v syncCooldowns důvod pauzy s zmínkou
//      katalogu (monitor rozliší 12h pauzu mrtvého modelu od přechodného 400) a příznak přežije restart.
// Žádná síť, žádná kvóta, nikdy nesahá na profil uživatele. Použití: node test/omni-probe-400.js
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { OmniRoute } = require('../src/omniroute');

// IT 58: smlouva IT 55/57 – výsledek běhu (pass/error/ms + klíčová čísla) se archivuje do
// docs/research/…/results/ pod timestampovým názvem (auditovatelnost v read-only reviu) a na startu
// se promažou leftover tmp složky starší než 2 h (zabité běhy je nestihly smazat).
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
sweepStaleTmp('zd-probe400-');

const audit = { at: new Date().toISOString(), test: 'omni-probe-400', pass: false };
const t0 = Date.now();
// IT 97: totéž co IT 96, jen pro testy archivující přes .finally – při neošetřené výjimce process umírá
// dřív, než .finally doběhne, a archiv nevznikne vůbec (podnět soudce IT 96, bod 2). Handler zapíše text
// selhání do archivu synchroně; stack míří na stderr, exit code 1 platí.
process.on('uncaughtException', (e) => { if (!audit.pass && !audit.error) audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} if (!audit.pass) { audit.ms = Date.now() - t0; archiveRun('omni-probe-400', audit); } process.exit(1); });

const MODELS = {
  reasoner: (b) => (Number(b.max_tokens) < 32
    ? [400, { error: { message: 'max_tokens must be at least 32 for reasoning models' } }]
    : [200, { choices: [{ message: { role: 'assistant', content: 'OK' } }] }]),
  always400: () => [400, { error: { message: 'unknown field thinking_budget' } }],
  healthy: () => [200, { choices: [{ message: { role: 'assistant', content: 'OK' } }] }],
  silentAt1: (b) => (Number(b.max_tokens) <= 1 ? null : [200, { choices: [{ message: { role: 'assistant', content: 'OK' } }] }]),
  slowTail: 'sse-first-token-then-hold',
  // model u poskytovatele už není (skutečné tělo z OmniRoute, 6. 12.)
  gone: () => [400, { error: { message: "Model 'nvidia/gone' is not available in the active live catalog for provider 'nvidia'.", type: 'invalid_request_error' } }],
  gone404: () => [404, { detail: "Function 'nvidia/nemotron-3-ultra-550b-a55b': Not found for account 'acct'" }],
  gone400func: () => [400, { error: { message: "Function 'nvidia/nemotron-3-ultra-550b-a55b': Not found for account 'acct'" } }],
};
const maxTokensSeen = [];
const streamSeen = [];

const hits = {}; // id modelu → kolik dotazů dostal
const mock = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    let b = {};
    try { b = JSON.parse(raw || '{}'); } catch {}
    const id = String(b.model || '').split('/').pop();
    const fn = MODELS[id];
    hits[id] = (hits[id] || 0) + 1;
    maxTokensSeen.push(Number(b.max_tokens));
    streamSeen.push(b.stream === true);
    if (fn === 'sse-first-token-then-hold') { // první token hned, pak 10 s nic (celá odpověď by přišla pozdě)
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('data: ' + JSON.stringify({ choices: [{ delta: { role: 'assistant' } }] }) + '\n\n');
      setTimeout(() => res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'OK' } }] }) + '\n\n'), 50);
      setTimeout(() => { try { res.end('data: [DONE]\n\n'); } catch {} }, 10000);
      return;
    }
    const out = fn ? fn(b) : [404, { error: { message: 'unknown model' } }];
    if (!out) return; // mlčí (spojení visí do timeoutu kontroly)
    const [status, body] = out;
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  });
});

(async () => {
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-probe400-'));
  const logs = [];
  try {
    const eng = new OmniRoute({ dataDir: dir, log: (l) => logs.push(String(l)) });
    eng.ready = true;
    eng.port = mock.address().port;
    eng.apiKey = 'k'.repeat(32);
    eng.baseLists.set('zdarma-max', [
      { ref: 'p/reasoner', provider: 'p', id: 'reasoner' },
      { ref: 'q/always400', provider: 'q', id: 'always400' },
      { ref: 'r/healthy', provider: 'r', id: 'healthy' },
      { ref: 's/silentAt1', provider: 's', id: 'silentAt1' },
      { ref: 't/slowTail', provider: 't', id: 'slowTail' },
      { ref: 'u/gone', provider: 'u', id: 'gone' },
      { ref: 'v/gone404', provider: 'v', id: 'gone404' },
      { ref: 'w/gone400func', provider: 'w', id: 'gone400func' },
    ]);

    const res = await eng.probeHeads({ combos: ['zdarma-max'], timeoutMs: 3000, slowTimeoutMs: 0, concurrency: 5 });
    assert.strictEqual(res.probed, 8, 'prošlo všech osm modelů');
    assert.strictEqual(res.results['t/slowTail'], 200, 'první token hned, zbytek pozdě → funkční (kontrola na celou odpověď by za 3 s vypršela)');
    assert.ok(streamSeen.every(Boolean), 'kontrola streamuje');
    const st = await eng.probeOnce('t/slowTail', 'k'.repeat(32), 3000);
    assert.ok(st.firstToken && st.ms < 1500, `čas do prvního tokenu, ne do konce (${st.ms} ms)`);
    assert.strictEqual(res.results['p/reasoner'], 200, '400 na max_tokens 1 → druhý pokus prošel');
    assert.strictEqual(res.results['q/always400'], 400, 'trvalé 400 zůstává 400');
    assert.strictEqual(res.results['r/healthy'], 200, 'zdravý model 200');
    assert.strictEqual(res.results['s/silentAt1'], 200, 'model mlčící na max_tokens 1 odpoví (kontrola posílá 16)');
    assert.strictEqual(hits.silentAt1, 1, 'silentAt1: jeden pokus');
    assert.ok(maxTokensSeen.every((m) => m >= 16), 'kontrola nikdy neposílá max_tokens pod 16: ' + maxTokensSeen.join(','));
    assert.strictEqual(hits.reasoner, 2, 'reasoner: dva pokusy (max_tokens 16 → 64)');
    assert.strictEqual(hits.always400, 2, 'always400: dva pokusy, pak pauza');
    assert.strictEqual(hits.healthy, 1, 'zdravý model se nezkouší dvakrát');

    const paused = (p, i) => eng.probePaused.has(`${p}/${i}`);
    assert.ok(!paused('p', 'reasoner'), 'model, který 400 vrací jen na drobný dotaz, nedostane pauzu');
    assert.ok(paused('q', 'always400'), 'model s trvalým 400 dostane pauzu');
    assert.ok(!paused('r', 'healthy'), 'zdravý model bez pauzy');
    // „not available in the active live catalog“ = model u poskytovatele není → pauza 12 h (ne 5 min), uložená s gone
    const g = eng.probePaused.get('u/gone'); const q = eng.probePaused.get('q/always400');
    const g404 = eng.probePaused.get('v/gone404'); const gFunc = eng.probePaused.get('w/gone400func');
    assert.ok(g && g.gone === true && g.until - Date.now() > 11.9 * 3600000, 'gone: pauza 12 h: ' + JSON.stringify(g));
    assert.ok(g404 && g404.gone === true && g404.until - Date.now() > 11.9 * 3600000, '404 gone: pauza 12 h místo 30 min');
    assert.ok(gFunc && gFunc.gone === true && hits.gone400func === 1, 'NVIDIA Function Not found v 400: 1 pokus a 12 h gone');
    assert.ok(q && !q.gone && q.until - Date.now() <= 5 * 60 * 1000 + 1000, 'obyčejné trvalé 400 dál 5 min');

    // syncCooldowns() musí propsat důvod gone do důvodu pauzy (monitor): dvanáctihodinová pauza modelu,
    // který u poskytovatele už není, se nesmí ztratit v holém „kontrola čela (400)“ – příznak gone se ukládal,
    // ale nikdy se nezobrazil (u uživatele nemotron-3-ultra 27× v kontrole, 76× v závodě).
    eng.api = async () => ({ items: [] });
    await eng.syncCooldowns();
    const reasonGone = eng.paused.get('u/gone')?.reason || '';
    assert.match(reasonGone, /kontrola čela \(400, model zmizel z katalogu\)/,
      'důvod pauzy gone modelu řekne, že zmizel z katalogu (monitor uvidí proč 12 h): ' + reasonGone);
    assert.match(eng.paused.get('v/gone404')?.reason || '', /kontrola čela \(404, model zmizel z katalogu\)/,
      '404 má v důvodu pauzy model zmizel z katalogu');
    const reason400 = eng.paused.get('q/always400')?.reason || '';
    assert.ok(reason400.startsWith('kontrola čela (400)') && !/zmizel/.test(reason400),
      'obyčejné trvalé 400 si drží holý důvod: ' + reason400);
    // keyHealth: jeden dotaz = jeden výsledek (correlationId) a zrušení poražení závodu (status 0 / 499 < 30 s) nesnižují ok24h/calls24h
    const tsNow = new Date().toISOString();
    eng.nodeToProvider.set('node-nv', 'nvidia');
    eng.api = async (_m, p) => p.startsWith('/api/providers')
      ? { connections: [{ id: 'c1', provider: 'node-nv', authType: 'apikey', name: 'NVIDIA', testStatus: 'ok' }] }
      : [
          { id: '1', timestamp: tsNow, provider: 'node-nv', model: 'm1', status: 200, duration: 1200, correlationId: 'c-ok' },
          { id: '2', timestamp: tsNow, provider: 'node-nv', model: 'm1', status: 503, duration: 300, correlationId: 'c-ok' },
          { id: '3', timestamp: tsNow, provider: 'node-nv', model: 'm2', status: 0, duration: 800, correlationId: 'c-lose1' },
          { id: '4', timestamp: tsNow, provider: 'node-nv', model: 'm2', status: 499, duration: 800, correlationId: 'c-lose1' },
          { id: '5', timestamp: tsNow, provider: 'node-nv', model: 'm1', status: 429, duration: 200, correlationId: 'c-lim' },
          { id: '6', timestamp: tsNow, provider: 'node-nv', model: 'm1', status: 429, duration: 250, correlationId: 'c-lim' },
        ];
    const kh = await eng.keyHealth();
    assert.strictEqual(kh[0].calls24h, 2, 'keyHealth nepočítá poražené v závodě ani duplicitní correlationId');
    assert.strictEqual(kh[0].ok24h, 1);
    assert.strictEqual(kh[0].limited24h, 1);
    // příznak gone musí přežít restart (zdarma-sync.json – saveHashes ukládá celou položku)
    const savedSync = JSON.parse(fs.readFileSync(path.join(dir, 'zdarma-sync.json'), 'utf8'));
    assert.ok(savedSync.probePaused?.['u/gone']?.gone === true, 'příznak gone uložený pro restart');

    const joined = logs.join('\n');
    assert.ok(/400 i po druhém pokusu/.test(joined), 'log vypíše 400 s tělem');
    assert.ok(joined.includes('unknown field thinking_budget'), 'v logu je tělo chyby (důvod se dá zjistit)');
    assert.ok(/nefunkční 4/.test(joined), 'v souhrnu jsou jen skutečně nefunkční modely');
    assert.ok(!joined.includes('k'.repeat(32)), 'klíč se do logu nedostane');

    audit.pass = true;
    audit.nums = { probed: res.probed, hits: { ...hits } };
    console.log('omni-probe-400 OK (max_tokens 16: model mlčící na 1 odpoví; 400 na drobný dotaz → druhý pokus, pauza jen po trvalém 400, tělo chyby v logu)');
  } finally {
    mock.closeAllConnections?.();
    await new Promise((r) => mock.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((e) => { audit.error = String((e && e.message) || e); console.error(e); process.exitCode = 1; })
  .finally(() => { audit.ms = Date.now() - t0; archiveRun('omni-probe-400', audit); });
