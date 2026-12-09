'use strict';
// Kontrola zdraví a poskytovatelé bez klíče (limit na IP: Kilo, OVH, LLM7, Pollinations). Ve třídě sdílí jednu IP 30 instalací:
// 26. 11. kontrola posílala až 7 dotazů na Kilo za kolo → 30 × 7 = 210 > ~200/h a limit by vyčerpaly kontroly samy.
// Ověřuje: nejvýš 2 dotazy na takového poskytovatele za kolo (i s opakovanými pokusy u modelů v limitu), poskytovatelé s klíčem
// bez omezení, ZDARMA_PROBE_SHARED_MAX mění strop. Bez sítě. node test/omni-probe-shared.js
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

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
sweepStaleTmp('zd-shared-');

const audit = { at: new Date().toISOString(), test: 'omni-probe-shared', pass: false };
const t0 = Date.now();
// IT 97: totéž co IT 96, jen pro testy archivující přes .finally – při neošetřené výjimce process umírá
// dřív, než .finally doběhne, a archiv nevznikne vůbec (podnět soudce IT 96, bod 2). Handler zapíše text
// selhání do archivu synchroně; stack míří na stderr, exit code 1 platí.
process.on('uncaughtException', (e) => { if (!audit.pass && !audit.error) audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} if (!audit.pass) { audit.ms = Date.now() - t0; archiveRun('omni-probe-shared', audit); } process.exit(1); });

async function run(env) {
  for (const [k, v] of Object.entries(env)) { if (v == null) delete process.env[k]; else process.env[k] = v; }
  delete require.cache[require.resolve('../src/omniroute')];
  const { OmniRoute } = require('../src/omniroute');
  const hits = {}; const ids = [];
  const mock = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const ref = String(JSON.parse(raw || '{}').model || ''); const prov = ref.split('/')[0].replace(/^z-/, '');
      hits[prov] = (hits[prov] || 0) + 1; ids.push(ref);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'OK' } }] }));
    });
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-shared-'));
  try {
    const o = new OmniRoute({ dataDir: dir, log: () => {} });
    const m = (provider, id) => ({ ref: `${provider === 'nvidia' ? '' : 'z-'}${provider}/${id}`, provider, id });
    const base = [m('kilo', 'ernie'), m('kilo', 'nemo'), m('nvidia', 'ultra'), m('kilo', 'particle'), m('kilo', 'glyph'), m('ovh', 'qwen'), m('nvidia', 'kimi'), m('kilo', 'beam'), m('kilo', 'auto')];
    o.baseLists = new Map([['zdarma-max', base]]);
    // dva modely Kilo „v limitu“ se starým 429 → opakovaný pokus by je jinak přidal navíc
    o.limited = new Set(['kilo/beam', 'kilo/auto']);
    o.limitedAt = new Map([['kilo/beam', Date.now() - 3600e3], ['kilo/auto', Date.now() - 3600e3]]);
    o.ready = true; o.port = mock.address().port; o.apiKey = 'k'.repeat(32); o.syncCooldowns = async () => {};
    const r = await o.probeHeads({ combos: ['zdarma-max'], k: 20, timeoutMs: 2000, slowTimeoutMs: 0, concurrency: 8, force: true });
    return { hits, ids, probed: r.probed };
  } finally { mock.closeAllConnections?.(); await new Promise((r) => mock.close(r)); fs.rmSync(dir, { recursive: true, force: true }); }
}

(async () => {
  const a = await run({ ZDARMA_PROBE_SHARED_MAX: null });
  assert.strictEqual(a.hits.kilo, 2, 'Kilo nejvýš 2 dotazy za kolo (včetně modelů v limitu): ' + JSON.stringify(a.hits));
  assert.deepStrictEqual(a.ids.filter((x) => x.startsWith('z-kilo/')).sort(), ['z-kilo/auto', 'z-kilo/beam'], 'strop dostanou přednostně modely v limitu (návrat špičky): ' + a.ids.join(','));
  assert.strictEqual(a.hits.ovh, 1, 'OVH jeho jediný model');
  assert.strictEqual(a.hits.nvidia, 2, 'poskytovatel s klíčem bez omezení');
  const b = await run({ ZDARMA_PROBE_SHARED_MAX: '5' });
  assert.strictEqual(b.hits.kilo, 5, 'strop jde změnit');
  delete process.env.ZDARMA_PROBE_SHARED_MAX;
  audit.pass = true;
  audit.nums = { a: { hits: a.hits, probed: a.probed }, b: { hits: b.hits, probed: b.probed } };
  console.log(`omni-probe-shared OK (Kilo ${a.hits.kilo} dotazy místo 7 z 7 modelů, OVH ${a.hits.ovh}, NVIDIA ${a.hits.nvidia}; strop 5 → ${b.hits.kilo})`);
})().catch((e) => { audit.error = String((e && e.message) || e); console.error(e); process.exitCode = 1; })
  .finally(() => { audit.ms = Date.now() - t0; archiveRun('omni-probe-shared', audit); });
