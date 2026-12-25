// Řada visení přežije restart appky i vypadnutí řádků z 500 posledních volání OmniRoute (soubor zdarma-sync.json):
// chronicky visící model se nevrací po 24 h ani po restartu; návrat po uplynutí stupně stojí jedno visení, ne dvě.
// Živě 15. 11.: NVIDIA DeepSeek V4.1 Flash (103 visení, 0 odpovědí) byl po 26 h zase záloha a 2× visel po 45 s.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { OmniRoute } = require('../src/omniroute');

// IT 58: smlouva IT 55/57 – výsledek běhu (pass/error/ms) se archivuje do docs/research/…/results/ pod
// timestampovým názvem (auditovatelnost v read-only reviu) a na startu se promažou leftover tmp složky
// starší než 2 h (zabité běhy je nestihly smazat).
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
sweepStaleTmp('zd-hangmemo-');

const audit = { at: new Date().toISOString(), test: 'omni-hang-memo', pass: false };
const t0 = Date.now();
// IT 97: totéž co IT 96, jen pro testy archivující přes .finally – při neošetřené výjimce process umírá
// dřív, než .finally doběhne, a archiv nevznikne vůbec (podnět soudce IT 96, bod 2). Handler zapíše text
// selhání do archivu synchroně; stack míří na stderr, exit code 1 platí.
process.on('uncaughtException', (e) => { if (!audit.pass && !audit.error) audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} if (!audit.pass) { audit.ms = Date.now() - t0; archiveRun('omni-hang-memo', audit); } process.exit(1); });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-hangmemo-'));
const H = 3600e3;
const KEY = 'nvidia/deepseek';
const mk = () => {
  const o = new OmniRoute({ dataDir: dir });
  o.nodeToProvider = new Map([['nvidia', 'nvidia'], ['zai', 'zai']]);
  o.baseLists = new Map([['zdarma-unlimited', [{ ref: 'nvidia/deepseek', provider: 'nvidia', id: 'deepseek' }, { ref: 'zai/glm', provider: 'zai', id: 'glm' }]]]);
  return o;
};
let seq = 0;
const row = (t, status, duration = 45000) => ({ id: 'r' + (seq++), timestamp: new Date(t).toISOString(), provider: 'nvidia', model: 'deepseek', status, duration, path: '/chat/completions' });
const dead = async (o, rows, now) => { o.api = async () => rows; await o.speedStats(now); return o.deadModels.has(KEY); };

(async () => {
  try {
    const t0 = Date.now();
    // 5× po sobě visel (poslední před hodinou) → venku; řada se zapíše na disk
    const hangs = [5, 4, 3, 2, 1].map((h) => row(t0 - h * H, 499));
    assert.strictEqual(await dead(mk(), hangs, t0), true);
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'zdarma-sync.json'), 'utf8'));
    assert.strictEqual(saved.hangs[KEY].n, 5, 'streak persisted');

    // restart appky o 30 h později, OmniRoute už ty řádky nevrací → pořád venku (5× = 3 dny)
    assert.strictEqual(await dead(mk(), [], t0 + 30 * H), true, 'still out after restart and after its rows left the window');
    // tytéž řádky znovu (ještě v okně API) se nezapočítají podruhé
    const again = mk();
    await dead(again, hangs, t0 + 2 * H);
    assert.strictEqual(again.hangMemo.get(KEY).n, 5, 'rows already counted in the memo are not counted twice');

    // po 4 dnech se zkusí znovu; JEDNO další visení ho hned zase vyřadí (6× = 7 dní)
    const t4 = t0 + 4 * 24 * H;
    assert.strictEqual(await dead(mk(), [], t4), false, 'probed again after its step ran out');
    assert.strictEqual(await dead(mk(), [row(t4 + 60e3, 499)], t4 + 120e3), true, 'a single new hang puts it out again');
    assert.strictEqual(await dead(mk(), [], t4 + 5 * 24 * H), true, '6 hangs = out for 7 days');

    // úspěch řadu smaže (i na disku)
    const healed = mk();
    assert.strictEqual(await dead(healed, [row(t4 + 3600e3, 200, 4000)], t4 + 2 * H), false);
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'zdarma-sync.json'), 'utf8')).hangs[KEY], undefined, 'success clears the memo');
    // 402 (bez kreditu) platí 3 dny i po restartu, kdy řádek z API i z paměti dávno vypadl
    const t9 = t0 + 30 * 24 * H;
    const noCredit = { id: 'c1', timestamp: new Date(t9).toISOString(), provider: 'zai', model: 'glm', status: 402, duration: 300, path: '/chat/completions' };
    const gone = async (rows, at, o = mk()) => { o.api = async () => rows; await o.speedStats(at); return o.deadProviders.has('zai'); };
    assert.strictEqual(await gone([noCredit], t9 + 60e3), true);
    assert.strictEqual(await gone([], t9 + 30 * H), true, '402 survives restart');
    assert.strictEqual(await gone([], t9 + 73 * H), false, '402 expires after 72 h');
    assert.strictEqual(await gone([noCredit], t9 + 60e3), true);
    const renewed = mk(); renewed.keyChangedAt.set('zai', t9 + H);
    assert.strictEqual(await gone([], t9 + 2 * H, renewed), false, 'new key clears the remembered 402');
    assert.strictEqual(await gone([], t9 + 3 * H), false, 'and stays cleared after restart');
    assert.strictEqual(await gone([noCredit], t9 + 60e3), true);
    assert.strictEqual(await gone([{ ...noCredit, id: 'c2', timestamp: new Date(t9 + H).toISOString(), status: 200 }], t9 + 2 * H), false, 'success clears it');
    assert.strictEqual(await gone([], t9 + 3 * H), false);
    audit.pass = true;
    console.log('omni-hang-memo OK');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
})().catch((e) => { audit.error = String((e && e.message) || e); console.error(e); process.exitCode = 1; })
  .finally(() => { audit.ms = Date.now() - t0; archiveRun('omni-hang-memo', audit); });
