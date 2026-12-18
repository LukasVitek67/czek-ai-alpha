'use strict';
// Kontrola zdraví čela tierů (OmniRoute.probeHeads) a limit OpenRouter „free-models-per-day“: 429 s tímto tělem
// je limit celého účtu (50 free requestů/den, reset 00:00 UTC), ne konkrétního modelu. Dřív dostal 20min pauzu
// jen model, který na limit narazil – další kolo kontroly (za 20 min) zkoušelo další :free model, který spadl na
// stejný limit (log uživatele 5. 12.: 34× takový 429 za den). Po opravě (jako coolClass v závodě, src/race.js)
// první takový 429 pauzuje KONTROLU všech openrouter :free modelů do resetu – i ty, které v tomhle kole
// nezakusila. Měří se A/B na falešném poskytovateli (žádná síť, žádná kvóta): ZDARMA_PROBE_FREE_PAUSE=0 = staré
// chování. Nikdy nesahá na profil uživatele. Použití: node test/omni-probe-free-quota.js
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { OmniRoute } = require('../src/omniroute');
const { nextUtcMidnight } = require('../src/race');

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
sweepStaleTmp('zd-probefq-'); // pokrývá dirA/dirB/dirC (zd-probefq-a/b/c-)

const audit = { at: new Date().toISOString(), test: 'omni-probe-free-quota', pass: false };
const t0 = performance.now();
const elapsedMs = () => Math.round(performance.now() - t0);
// IT 97: totéž co IT 96, jen pro testy archivující přes .finally – při neošetřené výjimce process umírá
// dřív, než .finally doběhne, a archiv nevznikne vůbec (podnět soudce IT 96, bod 2). Handler zapíše text
// selhání do archivu synchroně; stack míří na stderr, exit code 1 platí.
process.on('uncaughtException', (e) => { if (!audit.pass && !audit.error) audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} if (!audit.pass) { audit.ms = elapsedMs(); archiveRun('omni-probe-free-quota', audit); } process.exit(1); });

// jednotkově: reset = další 00:00 UTC (stejně jako test/race-free-quota.js)
assert.strictEqual(nextUtcMidnight(Date.parse('2026-12-06T23:59:59Z')), Date.parse('2026-12-07T00:00:00Z'));
assert.strictEqual(nextUtcMidnight(Date.parse('2026-12-07T00:00:01Z')), Date.parse('2026-12-08T00:00:00Z'));

// Přesné tělo 429 z produkce (8. 12. 2026): free-models-per-day + upsell odkaz na kredity.
const FREE_BODY = JSON.stringify({ error: { message: 'Rate limit exceeded: free-models-per-day. Add 10 credits to unlock 1000 free model requests per day: https://openrouter.ai/settings/credits?utm_source=api&utm_campaign=free_daily_limit', type: 'rate_limit_error' } });
// 4× openrouter :free (jako v combo uživatele) + 1 zdravý model jinde; k=3 → kontrola zkouší první tři,
// čtvrtý :free model (llama) a zdravý model v tomhle kole nezakusí
const LIST = [
  { ref: 'openrouter/google/gemma-4-31b-it:free', provider: 'openrouter', id: 'google/gemma-4-31b-it:free' },
  { ref: 'openrouter/baidu/ernie-5.5:free', provider: 'openrouter', id: 'baidu/ernie-5.5:free' },
  { ref: 'openrouter/nvidia/nemotron-3-ultra:free', provider: 'openrouter', id: 'nvidia/nemotron-3-ultra:free' },
  { ref: 'openrouter/meta-llama/llama-3.3-70b:free', provider: 'openrouter', id: 'meta-llama/llama-3.3-70b:free' },
  { ref: 'r/glm-flash', provider: 'r', id: 'glm-flash' },
];
const FREE_IDS = ['gemma-4-31b-it:free', 'ernie-5.5:free', 'nemotron-3-ultra:free', 'llama-3.3-70b:free'];
const PROBED = FREE_IDS.slice(0, 3); // k=3 → první tři :free
const FREE_KEYS = LIST.slice(0, 4).map((x) => `${x.provider}/${x.id}`);

const hits = {};
let hookFree = null; // fáze C: simulace souběžného kola, které mezitím pauzuje tytéž modely
const mock = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    let b = {};
    try { b = JSON.parse(raw || '{}'); } catch {}
    const id = String(b.model || '').split('/').pop();
    hits[id] = (hits[id] || 0) + 1;
    if (FREE_IDS.includes(id)) { if (hookFree) hookFree(id); res.writeHead(429, { 'content-type': 'application/json' }); res.end(FREE_BODY); return; }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'OK' } }] }));
  });
});

const mkEng = (dir, logs) => {
  const eng = new OmniRoute({ dataDir: dir, log: (l) => logs.push(String(l)) });
  eng.ready = true;
  eng.port = mock.address().port;
  eng.apiKey = 'k'.repeat(32);
  eng.baseLists.set('zdarma-max', LIST.map((x) => ({ ...x })));
  return eng;
};
const round = (eng) => eng.probeHeads({ combos: ['zdarma-max'], k: 3, timeoutMs: 3000, slowTimeoutMs: 0, concurrency: 5 });

(async () => {
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-probefq-a-'));
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-probefq-b-'));
  const dirC = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-probefq-c-'));
  const logsA = []; const logsB = []; const logsC = [];
  // A/B/C measure the account-wide pause away from UTC rollover. Near midnight an existing
  // 20-minute per-model pause can outlast the quota reset. The HTTP timeout remains real.
  const realNow = Date.now;
  const fixtureNow = Date.parse('2026-12-06T12:00:00.000Z');
  try {
    Date.now = () => fixtureNow;
    // --- A: staré chování (ZDARMA_PROBE_FREE_PAUSE=0) – 20min pauza jen na modelu, který spadl na limit
    process.env.ZDARMA_PROBE_FREE_PAUSE = '0';
    const engA = mkEng(dirA, logsA);
    const a1 = await round(engA);
    assert.strictEqual(a1.probed, 3, 'staré: 3 :free modely zkoušené (k=3)');
    assert.ok(PROBED.every((id) => hits[id] === 1), 'staré: první kolo :free modely zkusilo');
    assert.strictEqual(hits[FREE_IDS[3]], undefined, 'staré: nezakoušený :free model nemá dotaz');
    const pA = engA.probePaused.get(FREE_KEYS[0]);
    assert.ok(pA && pA.until - Date.now() > 0 && pA.until - Date.now() <= 20 * 60 * 1000 + 1000, `staré: pauza jen 20 min (je ${pA && Math.round((pA.until - Date.now()) / 60000)} min)`);
    engA.probePaused.clear(); // simulace: 20min pauza vypršela (další kolo kontroly)
    const a2 = await round(engA);
    assert.strictEqual(a2.probed, 3, 'staré: další kolo znovu zkouší stejné 3 modely');
    assert.ok(PROBED.every((id) => hits[id] === 2), 'staré chování: po pauze se :free modely znovu zkoušejí – každý okruh 3 dotazy na vyčerpaný limit účtu');

    // --- B: nové chování – první 429 free-models-per-day pauzuje kontrolu všech openrouter :free do resetu
    delete process.env.ZDARMA_PROBE_FREE_PAUSE;
    const engB = mkEng(dirB, logsB);
    const base = Object.fromEntries([...FREE_IDS, 'glm-flash'].map((id) => [id, hits[id] || 0])); // hits jsou kumulativní napříč fázemi → měřit delta
    const b1 = await round(engB);
    assert.strictEqual(b1.probed, 3, 'nové: 1. kolo jako dřív (3 dotazy, teprve první 429 odhalí limit)');
    assert.ok(PROBED.every((id) => hits[id] - base[id] === 1), 'nové: 1. kolo :free modely zkusilo');
    assert.strictEqual(hits[FREE_IDS[3]] || 0, base[FREE_IDS[3]], 'nové: nezakoušený :free model nemá dotaz');
    const mid = nextUtcMidnight();
    const untouched = engB.probePaused.get(FREE_KEYS[3]);
    assert.ok(untouched && Math.abs(untouched.until - mid) < 2000, `nové: i nezakoušený :free model v pauze do resetu (je ${untouched && new Date(untouched.until).toISOString()})`);
    assert.strictEqual(untouched.freeQuota, true, 'nové: pauza označená freeQuota');
    for (const kk of FREE_KEYS.slice(0, 3)) {
      const p = engB.probePaused.get(kk);
      assert.ok(p && p.until >= mid - 5000, `nové: ${kk} v pauze alespoň do resetu (je ${p && new Date(p.until).toISOString()})`);
    }
    assert.ok(logsB.join('\n').includes('free-models-per-day'), 'nové: log zmíní limit účtu');
    const b2 = await round(engB);
    assert.strictEqual(b2.probed, 1, 'nové: další kolo kontroly už :free modely nezkouší (jen zdravý model)');
    assert.ok(PROBED.every((id) => hits[id] - base[id] === 1), 'nové: 0 pokusů o :free modely navíc – 3 dotazy v 1. kole, v dalším 0');
    assert.strictEqual(hits[FREE_IDS[3]], undefined, 'nové: nezakoušený :free model zůstal bez dotazu');
    // syncCooldowns() musí v důvodu rozlišit denní free kvótu účtu od přechodného 429 přetížení (monitor)
    engB.api = async () => ({ items: [] });
    await engB.syncCooldowns();
    const syncedFq = engB.paused.get(FREE_KEYS[0]);
    assert.ok(syncedFq && syncedFq.reason.startsWith('kontrola čela') && /free kvót/i.test(syncedFq.reason),
      `synced důvod pauzy rozlišuje free kvótu (je: ${syncedFq && syncedFq.reason})`);
    // pauza třídy přežije restart (zdarma-sync.json)
    const saved = JSON.parse(fs.readFileSync(path.join(dirB, 'zdarma-sync.json'), 'utf8'));
    for (const kk of FREE_KEYS) assert.ok(saved.probePaused?.[kk]?.until > Date.now(), `nové: pauza ${kk} uložená pro restart`);
    assert.ok(!logsB.join('\n').includes('k'.repeat(32)), 'klíč se do logu nedostane');

    // --- C: edge case (soudce IT 51) – třída pauz :free modely, ale v tom kole žádná per-model pauza
    // (per-model smyčka je přeskočí, protože souběžné kolo je mezitím pauzuje na déle než 20 min).
    // Starý kód: saveHashes jen při local||renewed → synchronizační soubor se nepíše a třída pauzy
    // po restartu mizí (kontrola zdraví znovu padá na účetní limit). Nový kód: třída pauzy spustí uložení sama.
    const engC = mkEng(dirC, logsC);
    hookFree = (id) => {
      const i = FREE_IDS.indexOf(id);
      if (i >= 0 && i < 3) engC.probePaused.set(FREE_KEYS[i], { until: Date.now() + 30 * 60 * 1000, status: 429, ref: LIST[i].ref, since: Date.now() });
    };
    const cHitsBase = { ...hits };
    const c1 = await round(engC);
    hookFree = null;
    assert.strictEqual(c1.probed, 3, 'edge: 3 modely probrány');
    assert.strictEqual(c1.probePaused, 0, 'edge: 0 per-model pauz (souběžné kolo je mezitím pauzovalo na déle než 20 min)');
    for (const id of PROBED) assert.ok(hits[id] - (cHitsBase[id] || 0) === 1, `edge: ${id} zkusen 1×`);
    let savedC = null;
    try { savedC = JSON.parse(fs.readFileSync(path.join(dirC, 'zdarma-sync.json'), 'utf8')); } catch {}
    const pc = savedC?.probePaused?.[FREE_KEYS[3]];
    assert.ok(pc && Math.abs(pc.until - nextUtcMidnight()) < 2000 && pc.freeQuota === true,
      `edge: třída pauza nezkoušeného :free modelu uložená pro restart (starý kód bez per-model pauzy neukládá; soubor: ${savedC ? JSON.stringify(savedC.probePaused?.[FREE_KEYS[3]] ?? null) : 'chybí'})`);
    assert.strictEqual(hits[FREE_IDS[3]], undefined, 'edge: nezkoušený :free model zůstal bez dotazu');

    audit.pass = true;
    audit.nums = { probed: { a1: a1.probed, a2: a2.probed, b1: b1.probed, b2: b2.probed, c1: c1.probed }, hits: { ...hits } };
    console.log(`omni-probe-free-quota OK (free-models-per-day → všech ${FREE_KEYS.length} openrouter :free do pauzy do 00:00 UTC; A/B: staré 3 dotazy/kolo navyše, nové 0; edge: třída pauza bez per-model pauzy přežije restart)`);
  } finally {
    Date.now = realNow;
    mock.closeAllConnections?.();
    await new Promise((r) => mock.close(r));
    fs.rmSync(dirA, { recursive: true, force: true });
    fs.rmSync(dirB, { recursive: true, force: true });
    fs.rmSync(dirC, { recursive: true, force: true });
  }
})().catch((e) => { audit.error = String((e && e.message) || e); console.error(e); process.exitCode = 1; })
  .finally(() => { audit.ms = elapsedMs(); archiveRun('omni-probe-free-quota', audit); });