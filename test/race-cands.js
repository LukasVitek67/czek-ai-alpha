// loop-czek-vykon IT 3 – TASK A3: závod often has only 2–3 models. Why, and the fix.
// Real data (docs/research/2026-12-10-rychlost/zavod-steps.json, 971 real agent steps from the user's PC,
// 9.–10. 12.): pool size == number of providers with a live model (raceCandidates takes ONE model per provider);
// in 66 % of races only 2–3 models race. The top-up in raceCandidates() caps at min(n, 3) and skips unreliable
// models, so the pool never grows past the provider count → when those 2–3 fail, the whole combo (150–200 s).
// Fix (A3, deep reserves): top-up up to the requested total, up to TWO extra models per provider, unreliable /
// limited allowed (arrange() already dropped dead and paused). Z.ai stays out (1 concurrent request).
// Kill switch ZDARMA_RACE_DEEPRES=0 = old behaviour (cap 3, reliable only, one extra per provider).
//
// Measurement with a fake OmniRoute state (0 API calls): degraded combo = 3 live providers (Z.ai, NVIDIA, Kilo),
// the rest dead / paused / limited. RED (old code): pool 3. GREEN: pool 6 (≥ 5 usable substitutes).
// Phases differ only by env: RACECANDS_PHASE=before|after, RACECANDS_ARCHIVE_DIR=<kam archiv>.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { OmniRoute } = require(path.join(__dirname, '..', 'src', 'omniroute.js'));

// Výsledek běhu do docs/research/…/results (auditovatelnost; klíče zamaskované).
const SECRET = /(sk-[A-Za-z0-9_-]{8,}|gsk_[A-Za-z0-9]{8,}|AIza[A-Za-z0-9_-]{8,}|nvapi-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{8,}|hf_[A-Za-z0-9_-]{8,})/g;
const RESULTS_DIR = process.env.RACECANDS_ARCHIVE_DIR ? path.resolve(process.env.RACECANDS_ARCHIVE_DIR) : path.join(__dirname, '..', 'docs/research/loop-czek-vykon/results');
const PHASE = process.env.RACECANDS_PHASE || 'after';
function archiveRun(name, payload) {
  try {
    const ts = new Date().toISOString().replace(/:/g, '-').slice(0, 19);
    fs.mkdirSync(RESULTS_DIR, { recursive: true });
    fs.writeFileSync(path.join(RESULTS_DIR, `${name}-${ts}.json`), JSON.stringify(payload, null, 1).replace(SECRET, '***'));
  } catch {}
}

{ // Gemini má limity na model: oba Flash-Lite smějí závodit spolu, jinak platí jeden model na poskytovatele
  const o = new OmniRoute({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'czek-racecands-')), log: () => {} }); const M = (provider, id) => ({ ref: `${provider}/${id}`, provider, id });
  o.baseLists.set('zdarma-max', [M('gemini', 'gemini-3.5-flash-lite'), M('gemini', 'gemini-3.6-flash'), M('gemini', 'gemini-3.1-flash-lite'), M('nvidia', 'qwen/qwen4-35b-a3b'), M('nvidia', 'nvidia/nemotron-3.5-super-vl-120b-a12b'), M('z-kilo', 'particle-ai/particle-1:free')]);
  const c = o.raceCandidates('zdarma-max', 4, 3); assert.deepStrictEqual(c.slice(0, 4), ['gemini/gemini-3.5-flash-lite', 'gemini/gemini-3.1-flash-lite', 'nvidia/qwen/qwen4-35b-a3b', 'z-kilo/particle-ai/particle-1:free']); assert.ok(c.racers >= 3);
}

// Degraded combo built from the 26 models that really raced (zavod-steps.json) + states from the TASK table.
// Only 3 providers stay live (Z.ai, NVIDIA, Kilo) – the rest dead / paused / limited, like 66 % of real races.
function buildOmni() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-racecands-'));
  const o = new OmniRoute({ dataDir: tmp, log: () => {} });
  o.flaky = new Set(); o.crowd = new Set(); o.limited = new Set(); o.slow = new Set();
  o.deadProviders = new Set(); o.deadModels = new Set();
  o.paused = new Map(); o.probePaused = new Map(); o.probeSlow = new Map();
  const M = (provider, id) => ({ ref: `${provider}/${id}`, provider, id });
  const base = [
    M('nvidia', 'moonshotai/kimi-k3.1-pro'),            // slow, p50 ~32 s
    M('zai', 'glm-4.5-flash'),                          // healthy
    M('zai', 'glm-4.7-flash'),                          // flaky (44/72 fail)
    M('nvidia', 'nvidia/nemotron-3-ultra-550b-a55b'),   // healthy
    M('nvidia', 'mistralai/mistral-large-4-1t-a52b'),   // slow
    M('z-kilo', 'stealth/glyph-cluster'),               // healthy fast
    M('z-kilo', 'reflection/beam-contributor'),         // healthy fast (p50 2.4 s)
    M('z-kilo', 'particle-ai/particle-1:free'),         // healthy
    M('z-kilo', 'nvidia/nemotron-3-ultra-550b-a55b:free'), // healthy
    M('groq', 'openai/gpt-oss-120b'),                   // paused (429 cooldown)
    M('z-ovh', 'Qwen3.5-397B-A17B'),                    // paused (OmniRoute cooldown)
    M('openrouter', 'nvidia/nemotron-3-ultra-550b-a55b:free'), // dead model (404)
    M('openrouter', 'particle-ai/particle-1:free'),     // dead model (404)
    M('opencode-zen', 'deepseek-v4.1-flash-free'),      // dead provider (account)
    M('gemini', 'gemini-3-flash-preview'),              // dead model (404)
  ];
  o.baseLists.set('zdarma-max', base);
  o.slow.add('nvidia/moonshotai/kimi-k3.1-pro');
  o.slow.add('nvidia/mistralai/mistral-large-4-1t-a52b');
  o.flaky.add('zai/glm-4.7-flash');
  o.paused.set('groq/openai/gpt-oss-120b', { until: Date.now() + 3600e3 });
  o.paused.set('z-ovh/Qwen3.5-397B-A17B', { until: Date.now() + 3600e3 });
  o.deadProviders.add('opencode-zen');
  o.deadModels.add('openrouter/nvidia/nemotron-3-ultra-550b-a55b:free');
  o.deadModels.add('openrouter/particle-ai/particle-1:free');
  o.deadModels.add('gemini/gemini-3-flash-preview');
  o._tmp = tmp;
  return o;
}

function measure(o, raceN) {
  const total = raceN + 4; // race.js: candidates(model, raceN + RESERVE, raceN), RESERVE = 4
  const cand = o.raceCandidates('zdarma-max', total, raceN);
  const refs = [...cand];
  const provs = new Set(refs.map((r) => String(r).split('/')[0]));
  return { raceN, requested: total, racers: cand.racers, pool: refs.length, providers: provs.size, models: refs };
}

// Real-data cross-check: pool size == provider count, and how often races had ≤3 models (zavod-steps.json).
function realDataStats() {
  const file = path.join(__dirname, '..', 'docs/research/2026-12-10-rychlost/zavod-steps.json');
  if (!fs.existsSync(file)) return { available: false };
  let steps;
  try { steps = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return { available: false }; }
  const refOf = (p) => (typeof p === 'string' ? p : String(p.ref || p.model || ''));
  const dist = {}; let le3 = 0, providerMatch = 0;
  for (const s of steps) {
    const pool = (s.pool || []).map(refOf).filter(Boolean);
    const len = pool.length;
    dist[len] = (dist[len] || 0) + 1;
    if (len <= 3) le3++;
    if (new Set(pool.map((r) => r.split('/')[0])).size === len) providerMatch++;
  }
  return { available: true, steps: steps.length, poolSizeDist: dist, pctLe3: +(100 * le3 / steps.length).toFixed(1), pctProviderEqPool: +(100 * providerMatch / steps.length).toFixed(1) };
}

const audit = { phase: PHASE, started: new Date().toISOString(), pass: false, node: process.version };
function finish(err) {
  audit.pass = !err;
  if (err) audit.error = String((err && err.message) || err).slice(0, 400);
  archiveRun(`race-cands-${PHASE}`, audit);
  try { fs.rmSync(audit._tmp || '', { recursive: true, force: true }); } catch {}
  if (audit._omni && audit._omni._tmp) { try { fs.rmSync(audit._omni._tmp, { recursive: true, force: true }); } catch {} }
}

(async () => {
  const o = buildOmni();
  audit._omni = o;
  const main2 = measure(o, 2);   // default raceN = 2 → total 6, racers 2
  const main4 = measure(o, 4);   // raceN = 4 → total 8, racers 4
  process.env.ZDARMA_RACE_DEEPRES = '0';
  const kill = measure(o, 2);    // kill switch → old behaviour
  delete process.env.ZDARMA_RACE_DEEPRES;
  audit.measured = { mainRaceN2: main2, mainRaceN4: main4, killSwitchRaceN2: kill };
  audit.realData = realDataStats();

  // GREEN expectations (RED run tady padá s Numbers v hlášce – archiv má skutečné čísla).
  assert.ok(main2.pool >= 5, `pool aspoň 5 kandidátů (starý kód: pool ${main2.pool} = počet poskytovatelů; GREEN: ≥ 5)`);
  assert.strictEqual(main2.racers, kill.racers, `hloubka nemění závodníky (racers ${main2.racers} = staré ${kill.racers}), jen přidá náhradníky`);
  assert.ok(main4.pool >= 5, `i při raceN=4 má pool ≥ 5 (pool=${main4.pool})`);
  assert.strictEqual(kill.pool, 3, `kill switch ZDARMA_RACE_DEEPRES=0 = staré chování (pool ${kill.pool}, ne hloubka)`);
  assert.ok(kill.pool < main2.pool, `kill switch vrátí kratší pool (${kill.pool} < ${main2.pool})`);
  // guard: žádné mrtvé / v pauze / toolcall modely v poolu
  const dead = ['opencode-zen/deepseek-v4.1-flash-free', 'openrouter/nvidia/nemotron-3-ultra-550b-a55b:free', 'openrouter/particle-ai/particle-1:free', 'gemini/gemini-3-flash-preview', 'groq/openai/gpt-oss-120b', 'z-ovh/Qwen3.5-397B-A17B'];
  for (const m of main2.models) assert.ok(!dead.includes(m), `pool neobsahuje mrtvý/v pauze model (${m})`);
  assert.ok(!main2.models.some((m) => /\/toolcall(:free)?$/i.test(m)), `pool neobsahuje toolcall model`);

  finish(null);
  console.log(`race-cands OK (${PHASE}): degraded 3-provider combo – starý kód pool ${kill.pool} (= počet poskytovatelů, 66 % reálních závodů má ≤ 3 modely), GREEN pool ${main2.pool} (raceN=2) / ${main4.pool} (raceN=4), kill switch pool ${kill.pool}; závodníci ${main2.racers}, 0 mrtvých/v pauze v poolu`);
})().catch((e) => { finish(e); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} process.exitCode = 1; });