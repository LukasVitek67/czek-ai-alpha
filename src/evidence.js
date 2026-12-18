'use strict';
// Ověřené modely z MĚŘENÍ místo ručního seznamu (docs/SCORECARD.md, „Údržba“).
//
// src/model-evidence.json drží výsledky skutečných úloh agenta (bench-e2e = čisté OpenCode + jeden model,
// bench-czek = celá cesta appky, kde se počítá model, který vyhrál kroky závodu). Model je „ověřený“, když má
// v posledních MAX_AGE_DAYS aspoň jeden úspěšný běh a úspěšnost ≥ MIN_RATE. Staré měření vyprší samo, takže model,
// který poskytovatel změnil nebo stáhl, z čela tierů vypadne bez ruční úpravy; nový model se tam dostane po
// změření (`node tools/model-evidence.js ingest <složka s výsledky>`, pravidelně `tools/model-evidence-weekly.sh`).
//
// Proč ne regex: PROVEN /gemini-3(\.\d)?-flash/ pouštěl 22. 11. mezi ověřené i gemini-3.7-flash a 3.8-flash,
// které nikdo neměřil, a glyph-cluster z 8. 11. by tam zůstal navždy.

const MAX_AGE_DAYS = 45;
const DAY_MS = 86400000;
const QUOTA = /\b429\b|cooling down|rate.?limit|quota|too many requests|insufficient (credit|balance|quota)|credits? (exhausted|required)|exhausted|sign up for free|payment required|pre-?paid credits/i;
const MIN_RATE = 0.5;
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
// (dva/* jsou cizí provider). Alias jen pro doložené dvojice; nemotron-3-5-lightning vs nemotron-3.5-lightning-30b-a3b
// zatím oddělené (není doloženo, že je to tentýž model — kilo katalog píše jen nemotron-3.5-lightning).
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
  if (r.model) return [{ key: modelKey(r.model), ...base }];
  // bench-czek: model, který vyhrál většinu kroků závodu, nese výsledek celé úlohy
  const w = Object.entries(r.raceWinners || {}).sort((a, b) => b[1] - a[1]);
  const steps = w.reduce((s, [, n]) => s + n, 0);
  return w.filter(([, n]) => n / steps > 0.5).map(([m]) => ({ key: modelKey(m), ...base }));
}

/** Sloučí záznamy do souhrnu po modelech (duplicitní běh = stejný klíč, úloha, čas a zdroj se nepočítá dvakrát). */
function summarize(records) {
  const seen = new Set();
  const models = {};
  for (const x of records) {
    const id = `${x.key}|${x.fixture}|${x.at}|${x.source}`;
    if (seen.has(id)) continue;
    seen.add(id);
    (models[x.key] ||= []).push({ ok: x.ok, wallS: x.wallS, fixture: x.fixture, at: x.at, source: x.source, ...(x.slow ? { slow: true } : {}) });
  }
  for (const k of Object.keys(models)) models[k].sort((a, b) => a.at.localeCompare(b.at));
  return models;
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const measuredAt = (r) => r && typeof r.at === 'string' && typeof r.ok === 'boolean' ? Date.parse(r.at) : NaN;

/**
 * Ověřené modely k datu `now`: { key: { rank, runs, ok, rate, fixtures, medianS, lastOk } }.
 * Pořadí (rank 0 = nejlepší): víc různých úloh zvládnutých (nejvýš BROAD = 3) → kratší očekávaný čas (medián ÷ úspěšnost).
 * Šíře důkazů má přednost před rychlostí: model rychlý na jedné úloze nepředběhne model ověřený na třech, ale model
 * ověřený na 3 úlohách a rychlejší předběhne pomalejší ověřený na 4.
 */
function proven(models, now = Date.now(), { maxAgeDays = MAX_AGE_DAYS, minRate = MIN_RATE, slowS = SLOW_S } = {}) {
  const since = now - maxAgeDays * DAY_MS;
  const out = [];
  for (const [key, runs] of Object.entries(models || {})) {
    // Ignore damaged buckets/rows without discarding other locally measured models.
    if (!Array.isArray(runs)) continue;
    const fresh = runs.filter((r) => {
      const at = measuredAt(r);
      return at >= since && at <= now;
    });
    const ok = fresh.filter((r) => r.ok && !(r.wallS > slowS));
    if (!ok.length || ok.length / fresh.length < minRate) continue;
    out.push({ key, runs: fresh.length, ok: ok.length, rate: ok.length / fresh.length, fixtures: new Set(ok.map((r) => r.fixture)).size,
      medianS: median(ok.map((r) => r.wallS).filter((x) => x != null)), lastOk: ok[ok.length - 1].at });
  }
  // šíře se počítá nejvýš do BROAD úloh: kdo zvládl 3 různé úlohy, je ověřený dost a dál rozhoduje rychlost
  const breadth = (x) => Math.min(x.fixtures, BROAD);
  // pak očekávaný čas do úspěchu = medián ÷ úspěšnost: jeden nepovedený běh rychlý model jen mírně odsune
  // (22. 11.: ERNIE 7/8 za medián 55 s → 63 s je pořád lepší než Nemotron 16/16 za 115 s; dřív rozhodovala
  // úspěšnost jako první a ERNIE kvůli jednomu testu z 38 spadla za 2× pomalejší model)
  const expected = (x) => (x.medianS ?? 1e6) / x.rate;
  out.sort((a, b) => breadth(b) - breadth(a) || expected(a) - expected(b));
  return Object.fromEntries(out.map((x, i) => [x.key, { rank: i, ...x }]));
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
function matcher(models, now) {
  const live = now === undefined;
  let p = live ? null : proven(models, now);
  let seen = -Infinity;
  let next = Infinity;
  const snapshot = () => {
    if (!live) return p;
    const time = Date.now();
    if (!Number.isFinite(time)) return {};
    if (!p || time < seen || time >= next) {
      p = proven(models, time);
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
  };
}

// CZEK_EVIDENCE_FILE = jiný soubor (test/tiers.js: pevná data, aby týdenní přeměření, které oprávněně změní pořadí, nerozbilo test)
function load(file = process.env.CZEK_EVIDENCE_FILE || require('path').join(__dirname, 'model-evidence.json')) {
  try { return JSON.parse(require('fs').readFileSync(file, 'utf8')).models || {}; } catch { return {}; }
}

module.exports = { MAX_AGE_DAYS, MIN_RATE, BROAD, SLOW_S, modelKey, recordsFrom, summarize, proven, matcher, load };
