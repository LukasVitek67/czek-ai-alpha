// loop-czek-vykon IT 24 – D17: výměna pomalého čelníka za rychlejšího naměřeného náhradníka (TTFTSWAP).
// Dřív: čelo staví raceCandidates z špičky tieru (jeden model na poskytovatele). Naměřeně pomalý čelník (degradace
// výpadku) v čele zůstává podle tieru a rychlý náhradník startuje až eskalací za 4/8 s → ztráta 4–8 s na každý krok.
// Živá data 11.–12. 12.: kilo Ultra degradovaný na 27–29 s TTFT v čele, glyph (2,1–2,6 s, 31/31) jako náhradník.
// Nový kód (src/race.js): má-li čelník ≥3 měření TTFT a náhradník naměřený aspoň 2× rychleji (medián ≤ půlka),
// náhradník jde do čela a pomalý čelník zpátky mezi náhradníky (eskalace ho může vrátit; po obnově rychlosti se
// medián sníží a výměna sama ustane). Počet závodníků se nemění (jen pořadí) → žádná ztráta kvóty navíc.
// ZDARMA_RACE_TTFTSWAP=0 = přesně staré chování. ZDARMA_RACE_TTFT=0 staré chování celé.
//
// Měření s falešným poskytovatelem (0 API volání): n=2, racers=2 → čelo [SLOW, SECOND], náhradník [FAST].
// Seed paměti: SLOW medián 6000 ms, FAST medián 800 ms (SECOND neměřený). V kroku: SLOW odpoví v 3000 ms,
// FAST v 200 ms, SECOND v 9000 ms (mimo okno). RED (starý src/race.js): SLOW v čele odpoví v ~3000 ms, FAST
// jako náhradník nestartuje (eskalace vypnuta) → odpověď ~3000 ms. GREEN: FAST (800 ≤ 6000/2) se vymění do čela
// → commit v ~200 ms; kill switch ZDARMA_RACE_TTFTSWAP=0 = staré chování (~3000 ms); rozehřátí (bez paměti)
// nevyměňuje (bez měření) → staré chování (~3000 ms).
// Fáze se liší jen proměnnými prostředí: GW_PHASE=before|after, GW_RACE_FILE=<race.js>, GW_ARCHIVE_DIR=<kam archiv>.
'use strict';
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createRaceProxy } = require(process.env.GW_RACE_FILE || path.join(__dirname, '..', 'src', 'race.js'));

// Výsledek běhu do docs/research/…/results (auditovatelnost; klíče zamaskované).
const SECRET = /(sk-[A-Za-z0-9_-]{8,}|gsk_[A-Za-z0-9]{8,}|AIza[A-Za-z0-9_-]{8,}|nvapi-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9_-]{8,}|hf_[A-Za-z0-9_-]{8,})/g;
const RESULTS_DIR = process.env.GW_ARCHIVE_DIR ? path.resolve(process.env.GW_ARCHIVE_DIR) : path.join(__dirname, '..', 'docs/research/loop-czek-vykon/results');
const PHASE = process.env.GW_PHASE || 'after';
function archiveRun(name, payload) {
  try {
    const ts = new Date().toISOString().replace(/:/g, '-').slice(0, 19);
    fs.mkdirSync(RESULTS_DIR, { recursive: true });
    fs.writeFileSync(path.join(RESULTS_DIR, `${name}-${ts}.json`), JSON.stringify(payload, null, 1).replace(SECRET, '***'));
  } catch { /* archiv je best-effort – kvůli FS ať test nepadá */ }
}
const audit = { at: new Date().toISOString(), test: 'race-ttftswap', phase: PHASE, raceFile: process.env.GW_RACE_FILE || 'src/race.js', pass: false };
const t0 = Date.now();
process.on('uncaughtException', (e) => { if (!audit.pass && !audit.error) audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} process.exit(1); });
process.on('exit', (code) => { audit.ms = Date.now() - t0; if (!audit.pass && !audit.error) audit.error = `test neskončil success markerem (exit code ${code})`; archiveRun(`race-ttftswap-${PHASE}`, audit); });

const COMBO = 'zdarma-max';
const SLOW = 'front-slow';   // čelo po TTFTORD (medián 6000), v kroku pomalé: 3000 ms
const SECOND = 'front-second'; // druhý čelník, neměřený, v kroku 9000 ms (mimo okno – nevyhraje)
const FAST = 'fast-reserve';        // náhradník, medián 800, v kroku 200 ms
const ALL = [SLOW, SECOND, FAST];
const DELAY = { [SLOW]: 3000, [SECOND]: 9000, [FAST]: 200 };
const GRACE = 600; // zkrácená GRACE (reálně 2500) – commit i tak jde okamžitě (rank 0)
// Seed: SLOW degradovaný (medián 6000), FAST rychlý (800) → 800*2 ≤ 6000 → výměna. SECOND bez měření.
const SEED_TTFT = { [SLOW]: [6000, 6100, 5900], [FAST]: [800, 750, 850] };
const sse = (o) => `data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`;

// candidates() jako skutečný OmniRoute.raceCandidates: čelo 2 závodníci, FAST je náhradník (racers = 2 z 3).
const candidates = () => { const x = ALL.slice(); x.racers = 2; return x; };

async function scenario({ seed = true, ttftSwapOff = false, memoFile = null, keepMemo = false } = {}) {
  const hits = new Map(); // model → počet requestů
  const up = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let m = '?';
      try { m = String(JSON.parse(Buffer.concat(chunks).toString('utf8')).model || '?'); } catch {}
      hits.set(m, (hits.get(m) || 0) + 1);
      setTimeout(() => {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write(sse({ choices: [{ delta: { role: 'assistant' } }] })); // role se nepočítá jako odpověď
        res.write(sse({ choices: [{ delta: { content: 'od ' + m } }] }));
        res.write(sse({ choices: [{ finish_reason: 'stop' }] }));
        res.write(sse('[DONE]'));
        res.end();
      }, DELAY[m] || 500);
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const target = `http://127.0.0.1:${up.address().port}`;
  if (!memoFile) memoFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'czek-ts-')), 'race-ttftswap.json');
  if (seed && !fs.existsSync(memoFile)) fs.writeFileSync(memoFile, JSON.stringify({ at: Date.now(), ttft: SEED_TTFT }));
  if (ttftSwapOff) process.env.ZDARMA_RACE_TTFTSWAP = '0';
  const proxy = createRaceProxy({
    target: () => target, candidates, n: () => 2,
    graceMs: GRACE, firstOutputMs: 5000, hedgeMs: 0, escalateMs: 0, sticky: false,
    ttftFile: memoFile,
  });
  const url = await proxy.listen(0);
  // jeden krok agenta: stream + tools → cesta závodu
  const body = JSON.stringify({ model: COMBO, stream: true, messages: [{ role: 'user', content: 'ahoj' }], tools: [{ type: 'function', function: { name: 'read', parameters: { type: 'object' } } }] });
  const t = Date.now();
  const r = await new Promise((resolve, reject) => {
    const rq = http.request(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' }, agent: false }, (rs) => {
      let data = '';
      rs.on('data', (c) => { data += c; });
      rs.on('end', () => resolve({ status: rs.statusCode, headers: rs.headers, body: data }));
    });
    rq.on('error', reject);
    rq.end(body);
  });
  const elapsedMs = Date.now() - t;
  const out = {
    elapsedMs, status: r.status,
    winner: r.headers['x-czek-race-winner'] || null,
    hits: Object.fromEntries(hits),
    swaps: proxy.stats.swaps,
    fallbacks: proxy.stats.fallbacks,
    calls: proxy.stats.calls,
  };
  if (ttftSwapOff) delete process.env.ZDARMA_RACE_TTFTSWAP;
  await new Promise((r2) => setTimeout(r2, 700)); // debounced zápis TTFT flushnout
  try { out.memoAfter = JSON.parse(fs.readFileSync(memoFile, 'utf8')); } catch {}
  await proxy.close();
  up.closeAllConnections?.();
  up.close();
  try { if (!keepMemo) fs.rmSync(path.dirname(memoFile), { recursive: true, force: true }); } catch {}
  return out;
}

(async () => {
  // 1) hlavní scénář: seed paměti → GREEN commit s FAST v ~200 ms (starý kód: SLOW v ~3000 ms)
  const m1 = await scenario();
  // 2) kill switch ZDARMA_RACE_TTFTSWAP=0 (nový race.js) → přesně staré chování: SLOW v ~3000 ms
  const m2 = await scenario({ ttftSwapOff: true });
  // 3) rozehřátí (bez paměti, nikdo neměřen) → výměna neutrhne (bez měření) → staré chování v ~3000 ms
  const m3 = await scenario({ seed: false });
  audit.measured = { main: m1, killSwitch: m2, warmup: m3 };

  // GREEN expectations (RED run tady padá s Numbers v hlášce – archiv má skutečné časy)
  assert.strictEqual(m1.status, 200, `krok odpověděl (status ${m1.status})`);
  assert.strictEqual(m1.winner, FAST, `vyhrál vyměněný náhradník (starý kód: winner=${m1.winner} po ~3000 ms pomalého čela; GREEN: ${FAST} z čela v ~200 ms)`);
  assert.ok(m1.elapsedMs < 600, `odpověď do ${m1.elapsedMs} ms (starý kód: commit až v ~3000 ms – rychlý náhradník čeká na eskalaci)`);
  assert.strictEqual(m1.swaps, 1, `výměna proběhla jednou (swaps=${m1.swaps})`);
  assert.ok((m1.hits[FAST] || 0) >= 1, `rychlý náhradník v závodě z čela (hits=${JSON.stringify(m1.hits)})`);
  assert.strictEqual(m1.hits[SLOW] || 0, 0, `pomalý čelník přesídlil mezi náhradníky a nestartuje (hits=${JSON.stringify(m1.hits)})`);

  assert.strictEqual(m2.winner, SLOW, `kill switch ZDARMA_RACE_TTFTSWAP=0 = staré chování i s naměřeným čelem (winner=${m2.winner})`);
  assert.ok(m2.elapsedMs >= 2500 && m2.elapsedMs < 4500, `kill switch: commit po pomalém čele v ~3000 ms (${m2.elapsedMs} ms)`);
  assert.strictEqual(m2.hits[FAST] || 0, 0, `kill switch: rychlý náhradník nestartuje (hits=${JSON.stringify(m2.hits)})`);

  assert.strictEqual(m3.winner, SLOW, `rozehřátí (bez měření): výměna neutrhne, staré chování (winner=${m3.winner})`);
  assert.ok(m3.elapsedMs >= 2500 && m3.elapsedMs < 4500, `rozehřátí: commit po pomalém čele v ~3000 ms (${m3.elapsedMs} ms)`);
  assert.strictEqual(m3.hits[FAST] || 0, 0, `rozehřátí: rychlý náhradník nestartuje (hits=${JSON.stringify(m3.hits)})`);

  audit.pass = true;
  console.log(`race-ttftswap OK (${PHASE}): main winner=${m1.winner} za ${m1.elapsedMs} ms (starý kód: ~3000 ms); kill switch ${m2.elapsedMs} ms; warmup ${m3.elapsedMs} ms`);
})().catch((e) => { audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} process.exit(1); });