'use strict';
// Model v „limitu“ (většina 429 za 2 h) se sám vrátí do čela, když se mu limit obnoví (src/omniroute.js speedStats +
// probeHeads). 26. 11.: Kilo ERNIE odpovídal 200 za 0,85 s a czek-ai ho držela v limitu na 14. místě – kontrola zdraví
// zkouší jen čelo, takže úspěch, který by limit zrušil, neměl odkud přijít. Ověřuje:
//  1) novější úspěch než poslední 429 → už ne limit (speedStats),
//  2) kontrola zdraví zkusí model v limitu, jehož poslední 429 je starší než 10 min, i když není v čele; 200 → limit pryč,
//     model zpět na své místo v čele,
//  3) model s čerstvým 429 (< 10 min) kontrola nezkouší (nepálí kvótu dokola).
// Bez sítě, lokální mock. node test/omni-limit-recover.js
const assert = require('assert');
const http = require('http');
const fs = require('fs');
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
sweepStaleTmp('zd-limrec-');

const audit = { at: new Date().toISOString(), test: 'omni-limit-recover', pass: false };
const t0 = Date.now();
// IT 97: totéž co IT 96, jen pro testy archivující přes .finally – při neošetřené výjimce process umírá
// dřív, než .finally doběhne, a archiv nevznikne vůbec (podnět soudce IT 96, bod 2). Handler zapíše text
// selhání do archivu synchroně; stack míří na stderr, exit code 1 platí.
process.on('uncaughtException', (e) => { if (!audit.pass && !audit.error) audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} if (!audit.pass) { audit.ms = Date.now() - t0; archiveRun('omni-limit-recover', audit); } process.exit(1); });

const hits = {};
const mock = http.createServer((req, res) => {
  let raw = ''; req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    const b = JSON.parse(raw || '{}'); const id = String(b.model || '').split('/').pop();
    hits[id] = (hits[id] || 0) + 1;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'OK' } }] }));
  });
});

(async () => {
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-limrec-'));
  try {
    const now = Date.now();
    const rows = [];
    const add = (provider, model, status, n, agoMs) => { for (let i = 0; i < n; i++) rows.push({ timestamp: new Date(now - agoMs - i * 1000).toISOString(), provider, model, status, duration: 900 }); };
    add('n-or', 'ernie', 429, 6, 30 * 60e3);   // limit vyčerpán před půl hodinou
    add('n-gm', 'gemma', 429, 6, 2 * 60e3);    // limit vyčerpán před 2 min
    add('n-mi', 'codestral', 429, 6, 40 * 60e3); add('n-mi', 'codestral', 200, 1, 5 * 60e3); // pak zase odpověděl
    add('n-kilo', 'auto', 200, 5, 60e3);

    const o = new OmniRoute({ dataDir: dir, log: () => {} });
    o.nodeToProvider = new Map([['n-or', 'openrouter'], ['n-gm', 'gemini'], ['n-mi', 'mistral'], ['n-kilo', 'kilo']]);
    const base = [
      { ref: 'z-openrouter/ernie', provider: 'openrouter', id: 'ernie' },
      { ref: 'z-gemini/gemma', provider: 'gemini', id: 'gemma' },
      { ref: 'z-mistral/codestral', provider: 'mistral', id: 'codestral' },
      { ref: 'z-kilo/auto', provider: 'kilo', id: 'auto' },
    ];
    o.baseLists = new Map([['zdarma-max', base]]);
    o.api = async () => rows;
    await o.speedStats(now);

    // 1) codestral má novější 200 než poslední 429 → není v limitu
    assert.deepStrictEqual([...o.limited].sort(), ['gemini/gemma', 'openrouter/ernie'], [...o.limited].join(','));
    assert.deepStrictEqual(o.arrange(base).map((x) => x.id), ['codestral', 'auto', 'ernie', 'gemma'], 'limit za fungující');

    // 2) + 3) kontrola zdraví jen čela (k=1): ernie (429 před 30 min) se zkusí navíc, gemma (před 2 min) ne
    o.ready = true; o.port = mock.address().port; o.apiKey = 'k'.repeat(32);
    o.syncCooldowns = async () => {};
    const r = await o.probeHeads({ combos: ['zdarma-max'], k: 1, timeoutMs: 2000, slowTimeoutMs: 0, concurrency: 4, force: true });
    assert.strictEqual(r.results['z-openrouter/ernie'], 200, 'model v limitu s 429 starším než 10 min se zkusil');
    assert.ok(!('z-gemini/gemma' in r.results), 'čerstvý limit se nezkouší');
    assert.ok(!hits.gemma, 'gemma bez dotazu');
    assert.ok(!o.limited.has('openrouter/ernie'), 'úspěch kontroly zrušil limit');
    assert.deepStrictEqual(o.arrange(base).map((x) => x.id), ['ernie', 'codestral', 'auto', 'gemma'], 'ernie zpět na svém místě v čele');

    // 4) další statistika z logů (OmniRoute zapíše úspěch kontroly) limit znovu nezapne
    rows.push({ timestamp: new Date().toISOString(), provider: 'n-or', model: 'ernie', status: 200, duration: 800 });
    await o.speedStats(Date.now());
    assert.ok(!o.limited.has('openrouter/ernie'), 'po novém úspěchu v logu zůstává mimo limit');
    assert.ok(o.limited.has('gemini/gemma'), 'gemma dál v limitu');
    audit.pass = true;
    audit.nums = { probed: r.probed, hits: { ...hits }, limited: [...o.limited].sort() };
    console.log('omni-limit-recover OK (obnovený limit: model zpět v čele hned po úspěchu kontroly; čerstvý limit se nezkouší)');
  } finally {
    mock.closeAllConnections?.(); await new Promise((r) => mock.close(r)); fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((e) => { audit.error = String((e && e.message) || e); console.error(e); process.exitCode = 1; })
  .finally(() => { audit.ms = Date.now() - t0; archiveRun('omni-limit-recover', audit); });
