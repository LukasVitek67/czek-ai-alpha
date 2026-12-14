// loop-czek-vykon IT 23 – GRACE přednost jen pro neměřené (rozehřáté) odpovědi.
// Dřív: když odpoví model, který není v čele (rank > 0), decide() nechá GRACE ms běžet a vyčká na výš postaveného
// závodníka – klient čeká COMMIT, ne první token, takže připravená odpověď zůstává v bufferu o GRACE ms déle.
// S TTFTORD (čelo = naměřená rychlost, ne síla tieru) je čekání na čelo, které je v tomhle kroku pomalejší, čistá
// sázka: medián říká rychlejší, tentokrát mlčí. Měřený odpovědětel (≥3 TTFT) je v pořadí podle měření a jeho
// odpověď je tady → commit hned. Neměřený odpovědětel (<3 měření = rozehřátí, pořadí tieru) si GRACE nechá jako dřív.
// Nový kód (src/race.js): v decide() se commitne hned, když TTFTORD && GRACEWARM && ttftMedian(vyhrávajúho) < ∞.
// ZDARMA_RACE_GRACEWARM=0 = přesně staré chování (GRACE pro každého). ZDARMA_RACE_TTFT=0 staré chování celé.
//
// Měření s falešným poskytovatelem (0 API volání): 3 závodníci – 'front-warm' (čelo po seřazení, reálně pomalé:
// 900 ms), 'mid-warm' (rank 1, reálně rychlé: 200 ms), 'tail-warm' (rank 2, 950 ms). Seed paměti dá čelu nejmenší
// medián (2000 < 2500 < 3000) → TTFTORD ho postaví do čela, i když v tomhle kroku mlčí nejdéle.
// RED (starý src/race.js): mid-warm odpoví v 200 ms, ale čelo má GRACE (600 ms zkráceno) → commit až v ~800 ms.
// GREEN: mid-warm je naměřený → commit okamžitě v ~200 ms; kill switch ZDARMA_RACE_GRACEWARM=0 = staré chování
// (~800 ms); rozehřátí (bez paměti) si GRACE nechá i v novém kódu (~800 ms).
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
const audit = { at: new Date().toISOString(), test: 'race-gracewarm', phase: PHASE, raceFile: process.env.GW_RACE_FILE || 'src/race.js', pass: false };
const t0 = Date.now();
process.on('uncaughtException', (e) => { if (!audit.pass && !audit.error) audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} process.exit(1); });
process.on('exit', (code) => { audit.ms = Date.now() - t0; if (!audit.pass && !audit.error) audit.error = `test neskončil success markerem (exit code ${code})`; archiveRun(`race-gracewarm-${PHASE}`, audit); });

const COMBO = 'zdarma-max';
const FRONT = 'front-warm'; // čelo po TTFTORD (nejmenší medián), ale v kroku pomalé
const MID = 'mid-warm';     // rank 1, v kroku rychlé – připravená odpověď, o kterou dřív GRACE přichází
const TAIL = 'tail-warm';   // rank 2
const ALL = [FRONT, MID, TAIL];
const DELAY = { [FRONT]: 900, [MID]: 200, [TAIL]: 950 }; // mediány v seedu na opak: čelo mediánem nejrychlejší, krok obrácený
const GRACE = 600; // zkrácená GRACE (reálně 2500): MID odpoví v 200 ms → starý kód commitne v 800 ms (GRACE vyprší dřív, než FRONT v 900 ms)
// Seed: mediánem dává FRONT do čela (2000 < 2500 < 3000) – TTFTORD ho tam postaví i s pamětí
const SEED_TTFT = { [FRONT]: [2000, 1900, 2100], [MID]: [2500, 2400, 2600], [TAIL]: [3000, 2900, 3100] };
const sse = (o) => `data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`;

// candidates() jako skutečný OmniRoute.raceCandidates: tady všichni závodí (racers = 3 z celku 3).
const candidates = () => { const x = ALL.slice(); x.racers = 3; return x; };

async function scenario({ seed = true, graceWarmOff = false, memoFile = null, keepMemo = false } = {}) {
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
  if (!memoFile) memoFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'czek-gw-')), 'race-gracewarm.json');
  if (seed && !fs.existsSync(memoFile)) fs.writeFileSync(memoFile, JSON.stringify({ at: Date.now(), ttft: SEED_TTFT }));
  if (graceWarmOff) process.env.ZDARMA_RACE_GRACEWARM = '0';
  const proxy = createRaceProxy({
    target: () => target, candidates, n: () => 3,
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
    fallbacks: proxy.stats.fallbacks,
    calls: proxy.stats.calls,
  };
  if (graceWarmOff) delete process.env.ZDARMA_RACE_GRACEWARM;
  await new Promise((r2) => setTimeout(r2, 700)); // debounced zápis TTFT flushnout
  try { out.memoAfter = JSON.parse(fs.readFileSync(memoFile, 'utf8')); } catch {}
  await proxy.close();
  up.closeAllConnections?.();
  up.close();
  try { if (!keepMemo) fs.rmSync(path.dirname(memoFile), { recursive: true, force: true }); } catch {}
  return out;
}

(async () => {
  // 1) hlavní scénář: seed paměti (všichni naměření) → GREEN commit okamžitě (~200 ms), RED GRACE (~800 ms)
  const m1 = await scenario();
  // 2) kill switch ZDARMA_RACE_GRACEWARM=0 (nový race.js) → přesně staré chování: GRACE i pro naměřené (~800 ms)
  const m2 = await scenario({ graceWarmOff: true });
  // 3) rozehřátí (bez paměti, nikdo neměření) → GRACE přednost platí i v novém kódu (~800 ms) = staré chování
  const m3 = await scenario({ seed: false });
  audit.measured = { main: m1, killSwitch: m2, warmup: m3 };

  // GREEN expectations (RED run tady padá s Numbers v hlášce – archiv má skutečné časy)
  assert.strictEqual(m1.status, 200, `krok odpověděl (status ${m1.status})`);
  assert.strictEqual(m1.winner, MID, `vyhrál připravený odpovědětel (starý kód: winner=${m1.winner} po GRACE v ~800 ms; GREEN: ${MID} commit hned v ~200 ms)`);
  assert.ok(m1.elapsedMs < 500, `odpověď do ${m1.elapsedMs} ms (starý kód: commit až po GRACE v ~800 ms – připravená odpověď čela čeká marně)`);
  assert.ok((m1.hits[MID] || 0) >= 1 && (m1.hits[FRONT] || 0) >= 1, `oba závodníci v závodě (hits=${JSON.stringify(m1.hits)})`);

  assert.strictEqual(m2.winner, MID, `kill switch ZDARMA_RACE_GRACEWARM=0 = staré chování i s naměřeným odpovědětlem (winner=${m2.winner})`);
  assert.ok(m2.elapsedMs >= 550 && m2.elapsedMs < 1400, `kill switch: commit po GRACE v ~800 ms (${m2.elapsedMs} ms)`);

  assert.strictEqual(m3.winner, MID, `rozehřátí (bez měření):GRACE přednost platí i v novém kódu (winner=${m3.winner})`);
  assert.ok(m3.elapsedMs >= 550 && m3.elapsedMs < 1400, `rozehřátí: commit po GRACE v ~800 ms (${m3.elapsedMs} ms)`);

  audit.pass = true;
  console.log(`race-gracewarm OK (${PHASE}): main winner=${m1.winner} za ${m1.elapsedMs} ms (starý kód: ~800 ms); kill switch ${m2.elapsedMs} ms; warmup ${m3.elapsedMs} ms`);
})().catch((e) => { audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} process.exit(1); });
