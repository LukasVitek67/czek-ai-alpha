// loop-czek-vykon IT 4 – TASK A4: závodníky v čele pořádat podle naměřeného času do první odpovědi.
// Dřív: v čele stál zai (p50 7,3 s), i když jsou modely s 2–5 s (TASK, měření 9.–10. 12.: kilo 2,4 s,
// glyph-cluster 5,4 s). GRACE nechá pomalejší čelo vyhrát, když odpoví do 2,5 s dřív odpovědi rychlejšího
// (uživatel čeká commit, ne první token). Nový kód (src/race.js): čelo seřadí podle mediánu ttftHist
// (posledních 10 odpovědí, včetně poražených) a paměť přežije restart (o.ttftFile). Bez měření zůstává
// pořadí tieru (stabilně). ZDARMA_RACE_TTFT=0 = přesně staré chování.
//
// Měření s falešným poskytovatelem (0 API volání): 3 závodníci – 'slow-front' (čelo tieru) odpoví do 700 ms,
// 'fast' do 200 ms, 'mid' do 900 ms; seed paměti reálnými měřeními (slow-front 7000, fast 2000, mid 7700 ms –
// poměr z TASK 9.–10. 12.; test měří v zkráceném čase, podstatný je poměr a pořadí, ne absolutní ms).
// RED (starý src/race.js z HEAD): fast odpoví jako první (200 ms), ale čelo (rank 0) má GRACE → slow-front
// vyhraje v ~700 ms (commit až když slow-front odpovědí, nebo po GRACE).
// GREEN: řazení podle TTFT dá fast do čela → vyhraje okamžitě v ~200 ms; kill switch = staré chování;
// čerstvá instalace (bez paměti) = pořadí tieru; paměť přežije „restart“ nového proxy.
// Fáze se liší jen proměnnými prostředí: TTFT_PHASE=before|after, TTFT_RACE_FILE=<race.js>, TTFT_ARCHIVE_DIR=<kam archiv>.
'use strict';
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createRaceProxy } = require(process.env.TTFT_RACE_FILE || path.join(__dirname, '..', 'src', 'race.js'));

// Výsledek běhu do docs/research/…/results (auditovatelnost; klíče zamaskované).
const SECRET = /(sk-[A-Za-z0-9_-]{8,}|gsk_[A-Za-z0-9]{8,}|AIza[A-Za-z0-9_-]{8,}|nvapi-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{8,}|hf_[A-Za-z0-9_-]{8,})/g;
const RESULTS_DIR = process.env.TTFT_ARCHIVE_DIR ? path.resolve(process.env.TTFT_ARCHIVE_DIR) : path.join(__dirname, '..', 'docs/research/loop-czek-vykon/results');
const PHASE = process.env.TTFT_PHASE || 'after';
function archiveRun(name, payload) {
  try {
    const ts = new Date().toISOString().replace(/:/g, '-').slice(0, 19);
    fs.mkdirSync(RESULTS_DIR, { recursive: true });
    fs.writeFileSync(path.join(RESULTS_DIR, `${name}-${ts}.json`), JSON.stringify(payload, null, 1).replace(SECRET, '***'));
  } catch { /* archiv je best-effort – kvůli FS ať test nepadá */ }
}
const audit = { at: new Date().toISOString(), test: 'race-ttft', phase: PHASE, raceFile: process.env.TTFT_RACE_FILE || 'src/race.js', pass: false };
const t0 = Date.now();
process.on('uncaughtException', (e) => { if (!audit.pass && !audit.error) audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} process.exit(1); });
process.on('exit', (code) => { audit.ms = Date.now() - t0; if (!audit.pass && !audit.error) audit.error = `test neskončil success markerem (exit code ${code})`; archiveRun(`race-ttft-${PHASE}`, audit); });

const COMBO = 'zdarma-max';
const SLOW = 'slow-front'; // čelo tieru (jako zai): pomalé, ale rank 0
const FAST = 'fast';       //rychlý model (jako kilo): TTFT 200 ms v testu, reálně 2,4 s
const MID = 'mid';
const ALL = [SLOW, FAST, MID];
const DELAY = { [SLOW]: 700, [FAST]: 200, [MID]: 900 }; // testová škála (reálný poměr 7,3 / 2,4 / 7,7 s z TASK)
const GRACE = 600; // zkrácená GRACE (reálně 2500): starý kód při první odpovědi fast čeká čelo do 800 ms,
// slow-front odpoví v 700 ms → vyhraje; GREEN fast v čele → commit okamžitě
const SEED_TTFT = { [SLOW]: [7000, 6900, 7100], [FAST]: [2000, 1900, 2100], [MID]: [7700, 7800, 7600] }; // reálná měření z TASK
const sse = (o) => `data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`;

// candidates() jako skutečný OmniRoute.raceCandidates: tady všichni závodí (racers = 3 z celku 3).
const candidates = () => { const x = ALL.slice(); x.racers = 3; return x; };

async function scenario({ seed = true, ttftOff = false, memoFile = null, keepMemo = false } = {}) {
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
  if (!memoFile) memoFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'czek-ttft-')), 'race-ttft.json');
  if (seed && !fs.existsSync(memoFile)) fs.writeFileSync(memoFile, JSON.stringify({ at: Date.now(), ttft: SEED_TTFT }));
  if (ttftOff) process.env.ZDARMA_RACE_TTFT = '0';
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
  if (ttftOff) delete process.env.ZDARMA_RACE_TTFT;
  // debounced zápis TTFT (500 ms) flushnout před čtením paměti
  await new Promise((r2) => setTimeout(r2, 700));
  try { out.memoAfter = JSON.parse(fs.readFileSync(memoFile, 'utf8')); } catch {}
  await proxy.close();
  up.closeAllConnections?.();
  up.close();
  try { if (!keepMemo) fs.rmSync(path.dirname(memoFile), { recursive: true, force: true }); } catch {}
  return out;
}

(async () => {
  // 1) hlavní scénář: seed paměti (reálná měření) → GREEN řadí fast do čela, RED nechává čelo (slow-front)
  const m1 = await scenario();
  // 2) kill switch ZDARMA_RACE_TTFT=0 (nový race.js) → přesně staré chování i se seed paměti
  const m2 = await scenario({ ttftOff: true });
  // 3) čerstvá instalace (žádná paměť) → pořadí tieru jako dřív (žádná změna chování bez měření)
  const m3 = await scenario({ seed: false });
  // 4) paměť přežije restart: seed = měření z předchozích běhů (řazení potřebuje ≥3 měření – rozehřátí jako
  // hedgeFor); běh zapíše live měření do souboru, „restart" (nový proxy se stejným souborem) ho načte a
  // pořád řadí rychlejšího
  const memoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-ttft-restart-'));
  const memoFile = path.join(memoDir, 'race-ttft.json');
  const m4a = await scenario({ memoFile, seed: true, keepMemo: true }); // seed + live měření se zapíše
  const m4 = await scenario({ memoFile, seed: true, keepMemo: true }); // restart → načte paměť → rychlejší v čele
  audit.measured = { main: m1, killSwitch: m2, freshInstall: m3, restartFirst: m4a, restart: m4 };
  try { fs.rmSync(memoDir, { recursive: true, force: true }); } catch {}

  // GREEN expectations (RED run tady padá s Numbers v hlášce – archiv má skutečné časy)
  assert.strictEqual(m1.status, 200, `krok odpověděl (status ${m1.status})`);
  assert.strictEqual(m1.winner, FAST, `rychlý model vyhraje (starý kód: winner=${m1.winner} – čelo tieru i s pamětí 7 s vs 2 s; GREEN: ${FAST} podle naměřeného TTFT)`);
  assert.ok(m1.elapsedMs < 500, `odpověď do ${m1.elapsedMs} ms (starý kód: commit až po čele v ~700 ms; reálně zai 7,3 s vs kilo 2,4 s)`);
  assert.ok((m1.hits[FAST] || 0) >= 1 && (m1.hits[SLOW] || 0) >= 1, `oba závodníci v závodě (hits=${JSON.stringify(m1.hits)})`);

  assert.strictEqual(m2.winner, SLOW, `kill switch ZDARMA_RACE_TTFT=0 = staré chování i se seed paměti (winner=${m2.winner})`);
  assert.ok(m2.elapsedMs >= 550 && m2.elapsedMs < 1400, `kill switch: commit po čele v ~700 ms (${m2.elapsedMs} ms)`);

  assert.strictEqual(m3.winner, SLOW, `bez měření pořadí tieru jako dřív (winner=${m3.winner})`);
  assert.ok(m3.elapsedMs >= 550 && m3.elapsedMs < 1400, `bez měření: commit po čele v ~700 ms (${m3.elapsedMs} ms)`);

  assert.ok(m4a.memoAfter && m4a.memoAfter.ttft && Array.isArray(m4a.memoAfter.ttft[FAST]) && m4a.memoAfter.ttft[FAST].some((x) => x < 500),
    `live měření zapsáno do paměti (ttft[${FAST}]=${JSON.stringify(m4a.memoAfter && m4a.memoAfter.ttft && m4a.memoAfter.ttft[FAST])})`);
  assert.strictEqual(m4.winner, FAST, `paměť přežije restart – nový proxy pořád řadí rychlejšího (winner=${m4.winner})`);
  assert.ok(m4.elapsedMs < 500, `restart: odpověď do ${m4.elapsedMs} ms`);

  audit.pass = true;
  console.log(`race-ttft OK (${PHASE}): main winner=${m1.winner} za ${m1.elapsedMs} ms (starý kód: ${SLOW} v ~700 ms); kill switch winner=${m2.winner}; fresh=${m3.winner}; restart winner=${m4.winner}`);
})().catch((e) => { audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} process.exit(1); });