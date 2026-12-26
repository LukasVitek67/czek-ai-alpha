'use strict';
// Recent agent-task results qualify models for quality-based tier promotion.
// Individual model runs and multi-model routing runs are recorded separately.

const MAX_AGE_DAYS = 45;
const DAY_MS = 86400000;
const QUOTA = /\b429\b|cooling down|rate.?limit|quota|too many requests|insufficient (credit|balance|quota)|credits? (exhausted|required)|exhausted|sign up for free|payment required|pre-?paid credits/i;
const MIN_RATE = 0.5;
const QUALITY = { minRuns: 3, minFixtures: 2, solo: true };
const BROAD = 3;
// Úspěch pomalejší než SLOW_S se do ověření nepočítá (běh zůstává, jen jako neúspěšný). Týdenní přeměření 25. 11.:
// GLM 5.3 Flash zvládl bugfix za 780 s (ERNIE 25 s) a jen díky úspěchu by se stal ověřeným modelem na 2. místě
// tieru Max → každý krok by čekal na 13minutový model. Nejdelší dobré běhy (repo, dlouhá relace) mají ~100–320 s.
const SLOW_S = 600;

// Tentýž model různě zapsaný → jeden klíč (jinak by ingest věděl dva záznamy jednoho modelu a rank by ho vynásobil).
// ernie: OmniRoute/kilo slug `ernie-5-5-flash-preview` (tečky v slugu nejsou) = `ernie-5.5-flash-preview` z plných id
// (IT 38: rank 1 26/27 + rank 11 1/1 ze stejného modelu → po normalizaci jeden záznam 27/28).
// ultra: slug `nemotron-3-ultra-550b` = `nemotron-3-ultra-550b-a55b` — v OmniRoute (kilo-ref snapshot 15:26 UTC,
// 433 id) je jediné 550b id a v katalogu kilo (14:50 UTC) jediné 550b id `nvidia/nemotron-3-ultra-550b-a55b:free`
// (dva/* jsou cizí provider). Alias jen pro doložené dvojice.
// glm: OmniRoute v /v1/models sanitizuje tečky na pomlčky (F22, IT 46) — tečková id se routuje na cizího providera
// (401 bigmodel), pomlčkové 200 na zai; registr zai i listopadové běhy mají tečkované id, bench skrz OmniRoute
// pomlčkové → tentýž model (probe-zai-route.js: zai/glm-4.5-flash 200/455 ms, glm-4-5-flash 200/1 778 ms).
const ALIASES = {
  'ernie-5-5-flash-preview': 'ernie-5.5-flash-preview',
  'nemotron-3-ultra-550b': 'nemotron-3-ultra-550b-a55b',
  'glm-4-5-flash': 'glm-4.5-flash',
  // IT 79: táž sanitizace i u 4.7 — archiv IT46-run2 napsal pomlčkové id, jeho vlastní chyba jmenuje
  // zai/glm-4.7-flash (tečkované) → tentýž model, jinak by timeout F23 připisoval smyšlený klíč
  'glm-4-7-flash': 'glm-4.7-flash',
  // 25. 12. 2026: OpenRouter popisuje nemotron-3.5-lightning jako 30B model se 3B aktivními = nemotron-3.5-lightning-30b-a3b
  // u NVIDIE a Requesty; pomlčkové id je zase jen přepis OmniRoute. Dřív tři záznamy jednoho modelu, žádný neměl dost běhů.
  'nemotron-3-5-lightning': 'nemotron-3.5-lightning',
  'nemotron-3.5-lightning-30b-a3b': 'nemotron-3.5-lightning',
  'nemotron-3-5-lightning-30b-a3b': 'nemotron-3.5-lightning',
  'nemotron-3-5-super-vl': 'nemotron-3.5-super-vl',
  'nemotron-3.5-super-vl-120b-a12b': 'nemotron-3.5-super-vl',
  // volný DeepSeek přímo v OpenCode je sestavení z 14. 12. (seznam awesome-free-ai-coding, 24. 12. 2026)
  'deepseek-v4.1-flash-1214': 'deepseek-v4.1-flash-free',
  'deepseek-v4.1-flash-1214-free': 'deepseek-v4.1-flash-free',
  // Google vrací u obou jmen modelVersion druhého z nich (ověřeno 25. 12. 2026)
  'gemini-4-helium': 'gemini-helium',
  'gemini-3.5-flash': 'gemini-3.6-flash',
};

/** Klíč modelu: poslední část id bez cesty poskytovatele a bez přípony :free (stejný model u Kilo, OpenRouteru…). */
function modelKey(id) {
  const s = String(id || '').toLowerCase().trim().replace(/:free$/, '');
  const k = s.slice(s.lastIndexOf('/') + 1);
  return ALIASES[k] || k;
}

/**
 * Výsledek benchmarku → záznamy důkazů [{ key, ok, wallS, fixture, at, source }].
 * Běh, který skončil chybou protokolu/nastavení dřív, než agent cokoli udělal (≤ 2 kroky a chyba), se nepočítá:
 * neříká nic o schopnostech modelu (např. Gemini v čistém OpenCode: 400 „Function call is missing a thought_signature“).
 */
function recordsFrom(r, source = '') {
  if (!r || typeof r !== 'object' || !r.at || !r.fixture) return [];
  const errs = Array.isArray(r.errors) ? r.errors.length : (r.error ? 1 : 0);
  // IT 79: vyloučení níže platí i po částečné progressi agenta, kromě timeoutů přetíženého poskytovatele —
  // to je skutečný neúspěch modelu (IT79-run5: glm-4.5-flash combo_target_timeout 504 po 2/8 testů by
  // jinak z evidence zmizel bez stopy). Chyby protokolu (400 thought_signature, 413 request too large)
  // neříkají o modelu nic ani s progressem (archivy gemini-3.8-flash, qwen3.8-27b).
  const errText = [...(Array.isArray(r.errors) ? r.errors : []), r.error || '', r.lastRetry || ''].join(' ');
  const timeoutErr = /timed out|\b504\b|\b529\b|overloaded|combo_target_timeout/i.test(errText);
  const progress = (r.testsPass || 0) > 0 || ((r.finishes || {})['tool-calls'] || 0) > 0;
  if ((r.steps || 0) <= 2 && errs && !(progress && timeoutErr)) return [];
  if (r.noKeys) return []; // profil bez klíčů měří limity poskytovatelů, ne modely
  // Neúspěch kvůli vyčerpanému limitu (429, „cooling down“, kredit) není neúspěch modelu: týdenní přeměření běží na
  // sdílených free kvótách a jinak by dobrý model vyřadilo jen proto, že zrovna došla kvóta (22. 11. večer po dni
  // měření: Kilo i OpenRouter neodpovídaly vůbec).
  if (!r.success) {
    const texts = [...(Array.isArray(r.errors) ? r.errors : []), r.error || '', r.lastRetry || '', ...(r.timedOut ? r.raceFailures || [] : [])].join(' ');
    if (QUOTA.test(texts)) return [];
  }
  // IT 56: úspěch pomalejší než strop se ukládá rovnou jako neúspěch (ok:false + marker slow) — proven() ho
  // počítal jako neúspěch už dřív, ale soubor v něm držel ok:true a kdokoli, kdo sčítal ok:true, dostal jiný
  // počet než ověřené (report IT 55: 4/6 namísto 3/6 u glm-4.5-flash). Běh v souboru zůstává (denominator).
  const wallS = Number(r.wallS) || null;
  const slow = !!r.success && wallS != null && wallS > SLOW_S;
  const base = { ok: !!r.success && !slow, wallS, fixture: r.fixture, at: r.at, source };
  if (slow) base.slow = true;
  if (r.model) return [{ key: modelKey(r.model), ...base, ...(Number(r.steps) > 0 ? { steps: Number(r.steps) } : {}), kind: 'solo' }];
  // bench-czek: model, který vyhrál většinu kroků závodu, nese výsledek celé úlohy
  const w = Object.entries(r.raceWinners || {}).sort((a, b) => b[1] - a[1]);
  const steps = w.reduce((s, [, n]) => s + n, 0);
  return w.filter(([, n]) => n / steps > 0.5).map(([m]) => ({ key: modelKey(m), ...base, kind: 'routed' }));
}

/** Sloučí záznamy do souhrnu po modelech (duplicitní běh = stejný klíč, úloha, čas a zdroj se nepočítá dvakrát). */
function summarize(records) {
  const seen = new Set();
  const models = {};
  for (const x of records) {
    const id = `${x.key}|${x.fixture}|${x.at}|${x.source}`;
    if (seen.has(id)) continue;
    seen.add(id);
    (models[x.key] ||= []).push({ ok: x.ok, wallS: x.wallS, fixture: x.fixture, at: x.at, source: x.source, ...(x.kind ? { kind: x.kind } : {}), ...(x.steps ? { steps: x.steps } : {}), ...(x.slow ? { slow: true } : {}) });
  }
  for (const k of Object.keys(models)) models[k].sort((a, b) => a.at.localeCompare(b.at));
  return models;
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const measuredAt = (r) => r && typeof r.at === 'string' && typeof r.ok === 'boolean' ? Date.parse(r.at) : NaN;

function runKind(r) {
  if (r.kind === 'solo' || r.kind === 'routed') return r.kind;
  // Old artifacts encode the harness in the filename. Unknown provenance cannot qualify a model.
  const source = String(r.source || '').split(/[\\/]/).at(-1);
  if (/^e2e-/i.test(source)) return 'solo';
  if (/^czek-|tier Max/i.test(source)) return 'routed';
  return 'unknown';
}

function evidenceRows(models, now, { maxAgeDays = MAX_AGE_DAYS, slowS = SLOW_S, solo = false } = {}) {
  const since = now - maxAgeDays * DAY_MS;
  const rows = [];
  for (const [key, runs] of Object.entries(models || {})) {
    if (!Array.isArray(runs)) continue;
    const fresh = runs.filter(r => {
      const at = measuredAt(r);
      return at >= since && at <= now && (!solo || runKind(r) === 'solo');
    });
    if (!fresh.length) continue;
    const ok = fresh.filter(r => r.ok && !(r.wallS > slowS));
    const rate = ok.length / fresh.length;
    const lastOk = ok.reduce((latest, r) => !latest || measuredAt(r) > Date.parse(latest) ? r.at : latest, null);
    // Wilson lower bound gives repeated successes more weight than the same raw rate in a tiny sample.
    const z = 1.96, n = fresh.length, zz = z * z;
    const confidence = (rate + zz / (2 * n) - z * Math.sqrt((rate * (1 - rate) + zz / (4 * n)) / n)) / (1 + zz / n);
    rows.push({ key, runs: n, ok: ok.length, rate, confidence, fixtures: new Set(ok.map(r => r.fixture)).size,
      medianS: median(ok.map(r => r.wallS).filter(x => x != null)), lastOk });
  }
  return rows;
}

function proven(models, now = Date.now(), { minRate = MIN_RATE, minRuns = 1, minFixtures = 1, ...options } = {}) {
  const breadth = x => Math.min(x.fixtures, BROAD);
  const expected = x => (x.medianS ?? 1e6) / x.rate;
  // Samostatné běhy: rychlost proti ostatním na STEJNÉ úloze děleno jistotou. Dřív rozhodoval jen počet běhů (6 z 6 před
  // 5 z 5) a medián přes různé úlohy znevýhodnil model, který měl víc běhů té dlouhé.
  const speed = options.solo ? ratios(models, now, 'wallS', options.maxAgeDays) : {};
  const worth = x => (speed[x.key] ?? 1) / x.confidence;
  const rows = evidenceRows(models, now, options).filter(x => x.runs >= minRuns && x.fixtures >= minFixtures && x.rate >= minRate);
  rows.sort((a, b) => breadth(b) - breadth(a)
    || (options.solo ? worth(a) - worth(b) : 0)
    || expected(a) - expected(b) || a.key.localeCompare(b.key));
  return Object.fromEntries(rows.map((x, i) => [x.key, { rank: i, ...x }]));
}

/**
 * Kolik kroků model na úkol potřebuje proti ostatním: { klíč: poměr }, 1 = běžně, 0,3 = třetina. Jen úspěšné běhy
 * jednoho modelu, každá úloha zvlášť vůči svému mediánu. 25. 12. 2026 (stejné zadání, 29 testů): particle-1 7 kroků,
 * qwen4-35b 19, Gemini Flash-Lite 27–33. Závod z toho a z právě naměřené rychlosti odhaduje, kdo úkol dokončí dřív.
 */
const efforts = (models, now = Date.now(), maxAgeDays = MAX_AGE_DAYS) => ratios(models, now, 'steps', maxAgeDays);

/** Poměr pole (steps, wallS) proti mediánu ostatních modelů na téže úloze, průměr přes úlohy: { klíč: poměr }. */
function ratios(models, now, field, maxAgeDays = MAX_AGE_DAYS) {
  const byFixture = new Map(), since = now - maxAgeDays * DAY_MS;
  for (const [key, runs] of Object.entries(models || {})) for (const r of Array.isArray(runs) ? runs : []) {
    const at = measuredAt(r);
    if (!r.ok || !(r[field] > 0) || runKind(r) !== 'solo' || !(at >= since && at <= now)) continue;
    const f = byFixture.get(r.fixture) || byFixture.set(r.fixture, new Map()).get(r.fixture);
    f.set(key, [...(f.get(key) || []), r[field]]);
  }
  const out = {};
  for (const per of byFixture.values()) {
    if (per.size < 3) continue; // z jednoho nebo dvou modelů není proti čemu srovnávat
    const own = [...per].map(([k, a]) => [k, median(a)]), mid = median(own.map(([, v]) => v));
    for (const [k, v] of own) (out[k] ||= []).push(v / mid);
  }
  return Object.fromEntries(Object.entries(out).map(([k, a]) => [k, +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2)]));
}

function qualityReport(models, now = Date.now()) {
  const ranked = proven(models, now, QUALITY);
  const rows = evidenceRows(models, now, QUALITY).map(({ confidence, ...x }) => ({
    ...x, rank: ranked[x.key]?.rank ?? null,
  }));
  rows.sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || b.fixtures - a.fixtures || b.runs - a.runs || a.key.localeCompare(b.key));
  return { asOf: new Date(now).toISOString(), maxAgeDays: MAX_AGE_DAYS, minRate: MIN_RATE, ...QUALITY, models: rows };
}

function nextEvidenceChange(models, now) {
  let next = Infinity;
  for (const runs of Object.values(models || {})) {
    if (!Array.isArray(runs)) continue;
    for (const r of runs) {
      const at = measuredAt(r);
      // Both outcomes enter at their timestamp and expire after the inclusive cutoff.
      const boundary = at > now ? at : at + MAX_AGE_DAYS * DAY_MS + 1;
      if (boundary > now && boundary < next) next = boundary;
    }
  }
  return next;
}

/** Matcher se stejným rozhraním jako dřívější regex PROVEN ('.test(text)') + '.rank(id)' pro pořadí. */
function matcher(models, now, options) {
  const live = now === undefined;
  let p = live ? null : proven(models, now, options);
  let seen = -Infinity;
  let next = Infinity;
  let eff = null, bad = null, weakSet = null;
  const snapshot = () => {
    if (!live) return p;
    const time = Date.now();
    if (!Number.isFinite(time)) return {};
    if (!p || time < seen || time >= next) {
      p = proven(models, time, options); eff = bad = weakSet = null;
      next = nextEvidenceChange(models, time);
    }
    seen = time;
    return p;
  };
  const keyOf = (p, text) => {
    for (const tok of String(text || '').toLowerCase().split(/\s+/)) { const k = modelKey(tok); if (p[k]) return k; }
    return null;
  };
  return {
    test: (text) => keyOf(snapshot(), text) != null,
    rank: (text) => { const p = snapshot(); const k = keyOf(p, text); return k == null ? Infinity : p[k].rank; },
    list: snapshot,
    /** Sám na úlohách agenta vždycky selhal (aspoň jeden čerstvý běh, žádný úspěch). Neměřený model = false. */
    failed: (id) => { snapshot(); bad ||= new Set(evidenceRows(models, live ? Date.now() : now, { solo: true, slowS: Infinity }).filter((x) => !x.ok).map((x) => x.key)); return bad.has(modelKey(id)); },
    /** Na samostatných úlohách agenta prokázaně pod prahem úspěšnosti (< MIN_RATE). Neměřený model = false. */
    weak: (id) => { snapshot(); weakSet ||= new Set(evidenceRows(models, live ? Date.now() : now, { solo: true }).filter((x) => x.runs >= QUALITY.minRuns && x.rate < MIN_RATE).map((x) => x.key)); return weakSet.has(modelKey(id)); },
    /** Poměr počtu kroků proti ostatním (efforts výš), neměřený = null. */
    effort: (id) => { snapshot(); eff ||= efforts(models, live ? Date.now() : now); return eff[modelKey(id)] ?? null; },
  };
}

// CZEK_EVIDENCE_FILE = jiný soubor (test/tiers.js: pevná data, aby týdenní přeměření, které oprávněně změní pořadí, nerozbilo test)
function load(file = process.env.CZEK_EVIDENCE_FILE || require('path').join(__dirname, 'model-evidence.json')) {
  try { return JSON.parse(require('fs').readFileSync(file, 'utf8')).models || {}; } catch { return {}; }
}

module.exports = { efforts, MAX_AGE_DAYS, MIN_RATE, BROAD, SLOW_S, modelKey, recordsFrom, summarize, proven, matcher, load, QUALITY, qualityReport };
