// Pauzy a odsunutí z kontroly zdraví (probePaused / probeSlow, src/omniroute.js) přežijí restart appky:
// zapisují se do zdarma-sync.json, po startu se načtou jen ty, které ještě neskončily.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { OmniRoute } = require('../src/omniroute');

// IT 58: smlouva IT 55/57 – výsledek běhu (pass/error/ms) se archivuje do docs/research/…/results/ pod
// timestampovým názvem (auditovatelnost v read-only reviu) a na startu se promažou leftover tmp složky
// starší než 2 h (zabité běhy je nestihly smazat; dřív úklid při selhání assertu vůbec nepřišel).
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
sweepStaleTmp('zd-pause-');

const audit = { at: new Date().toISOString(), test: 'omni-pause-persist', pass: false };
const t0 = Date.now();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-pause-'));
try {
  const now = Date.now();
  const a = new OmniRoute({ dataDir: dir, log: () => {} });
  a.probePaused.set('kilo/dead-model', { until: now + 20 * 60000, status: 429, ref: 'z-kilo/dead-model', since: now });
  a.probePaused.set('kilo/old-pause', { until: now - 1000, status: 429, ref: 'z-kilo/old-pause', since: now - 99999 });
  a.probeSlow.set('nvidia/slow-model', { until: now + 30 * 60000, ms: 18000 });
  a.keyHashesDirty = true;
  a.saveHashes();
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'zdarma-sync.json'), 'utf8'));
  assert.deepStrictEqual(Object.keys(saved.probePaused), ['kilo/dead-model'], 'expired pause not written');

  const b = new OmniRoute({ dataDir: dir, log: () => {} });
  b.loadHashes();
  assert.ok(b.isPaused({ provider: 'kilo', id: 'dead-model' }), 'pause survives restart');
  assert.ok(!b.isPaused({ provider: 'kilo', id: 'old-pause' }), 'expired pause gone');
  assert.ok(b.isSlow({ provider: 'nvidia', id: 'slow-model' }), 'demotion survives restart');
  audit.pass = true;
  console.log('omni-pause-persist OK (pauza i odsunutí z kontroly zdraví přežijí restart, prošlé se nenačtou)');
} catch (e) {
  audit.error = String((e && e.message) || e);
  console.error(e);
  process.exitCode = 1;
} finally {
  audit.ms = Date.now() - t0;
  archiveRun('omni-pause-persist', audit);
  fs.rmSync(dir, { recursive: true, force: true });
}
