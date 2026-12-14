// loop-czek-vykon IT 2 – TASK A2: druhá vlna závodu před combo. Když všech n + náhradníků selže, starý kód
// pošle dotaz na celé combo – OmniRoute v něm zkouší modely po jednom (až 45 s na model; u uživatele medián
// 98 s na takový krok, 36 pádů na combo = 31 % času modelů). Nový kód (src/race.js) nechá najednou závodit
// WAVE2_N modelů hlouběji v tierlistu (jiní poskytovatelé, které první vlna nebrala) a combo nechá až úplně
// poslední záchrana. ZDARMA_RACE_WAVE2=0 vypne druhou vlnu (A/B).
//
// IT 10 – ocas: druhá vlna má strop WAVE2_N_DEFAULT 3 → 6 (race.js). Scénář 3 měří hloubku: prvních 6
// hlubokých modelů (d1–d6) – d1–d3 selžou (500), d4–d6 odpoví. Stará vlna (3) vezme jen d1–d3 → všechny
// selžou → combo (sekvenční, medián 42,8 s z naměřených 36 pádů). Nová vlna (6) vezme i d4–d6 → zachráněno.
//
// Měření s falešným poskytovatelem (0 API volání): 7 modelů první vlny vždy 500, 3 hlubší modely odpoví do
// ~30 ms; combo v falešném upstreamu simuluje sekvenciální zkoušení modelů – reálně medián 98 s (2 modely
// × až 45 s + režie), tady 1,5 s ve zkráceném čase (poměr ~50× vůči druhé vlně je podstatný, ne absolutní ms).
// RED (starý src/race.js): krok trvá ~1,5 s (škálované combo), 1 hit na combo, 0 druhých vln.
// GREEN: krok trvá < 600 ms, 0 hitů na combo, odpověď z druhé vlny; kill switch ZDARMA_RACE_WAVE2=0 = combo.
// Fáze se liší jen proměnnými prostředí: WAVE2_PHASE=before|after, WAVE2_RACE_FILE=<race.js>, WAVE2_ARCHIVE_DIR=<kam archiv>.
'use strict';
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createRaceProxy } = require(process.env.WAVE2_RACE_FILE || path.join(__dirname, '..', 'src', 'race.js'));

// Výsledek běhu do docs/research/…/results (auditovatelnost; klíče zamaskované).
const SECRET = /(sk-[A-Za-z0-9_-]{8,}|gsk_[A-Za-z0-9]{8,}|AIza[A-Za-z0-9_-]{8,}|nvapi-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{8,}|hf_[A-Za-z0-9_-]{8,})/g;
const RESULTS_DIR = process.env.WAVE2_ARCHIVE_DIR ? path.resolve(process.env.WAVE2_ARCHIVE_DIR) : path.join(__dirname, '..', 'docs/research/loop-czek-vykon/results');
const PHASE = process.env.WAVE2_PHASE || 'after';
function archiveRun(name, payload) {
  try {
    const ts = new Date().toISOString().replace(/:/g, '-').slice(0, 19);
    fs.mkdirSync(RESULTS_DIR, { recursive: true });
    fs.writeFileSync(path.join(RESULTS_DIR, `${name}-${ts}.json`), JSON.stringify(payload, null, 1).replace(SECRET, '***'));
  } catch { /* archiv je best-effort – kvůli FS ať test nepadá */ }
}
const audit = { at: new Date().toISOString(), test: 'race-wave2', phase: PHASE, raceFile: process.env.WAVE2_RACE_FILE || 'src/race.js', pass: false };
const t0 = Date.now();
process.on('uncaughtException', (e) => { if (!audit.pass && !audit.error) audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} process.exit(1); });
process.on('exit', (code) => { audit.ms = Date.now() - t0; if (!audit.pass && !audit.error) audit.error = `test neskončil success markerem (exit code ${code})`; archiveRun(`race-wave2-${PHASE}`, audit); });

const COMBO = 'zdarma-max';
const W1 = ['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7']; // první vlna + náhradníci: vždy 500
const DEEP = ['d1', 'd2', 'd3']; // hlubší modely: scénář 3 je nechá selhat (500), jindy odpoví do ~30 ms
const DEEP2 = ['d4', 'd5', 'd6']; // encore hlouběji (IT 10): vždy odpoví do ~30 ms
const ALL = [...W1, ...DEEP, ...DEEP2];
const COMBO_MS = 1500; // sekvenciální zkoušení combo ve zkráceném čase (reálně medián 98 s, viz nahoře)
const sse = (o) => `data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`;

// candidates() jako skutečný OmniRoute.raceCandidates: součet decides, kolik modelů sáhne (jeden na
// poskytovatele; tady každý model vlastní poskytovatel). První volání závodu: n + RESERVE = 7 → w1–w7.
// Druhá vlna volá větší součet → dostane i d1–d3.
const candidates = (model, total) => {
  if (model !== COMBO) return [];
  const x = ALL.slice(0, Math.max(0, Math.min(Number(total) || 0, ALL.length)));
  x.racers = 3; // prvních 3 smí závodit, zbytek náhradníci
  return x;
};

async function scenario(wave2Off, failDeep = false) {
  const hits = new Map(); // model → počet requestů
  const up = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let m = '?';
      try { m = String(JSON.parse(Buffer.concat(chunks).toString('utf8')).model || '?'); } catch {}
      hits.set(m, (hits.get(m) || 0) + 1);
      if (W1.includes(m) || (failDeep && DEEP.includes(m))) { res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: 'upstream connect error' } })); return; }
      const send = (delayMs, text) => setTimeout(() => {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write(sse({ choices: [{ delta: { role: 'assistant' } }] })); // role se nepočítá jako odpověď
        res.write(sse({ choices: [{ delta: { content: text } }] }));
        res.write(sse({ choices: [{ finish_reason: 'stop' }] }));
        res.write(sse('[DONE]'));
        res.end();
      }, delayMs);
      if (m === COMBO) return send(COMBO_MS, 'odpověď combo'); // OmniRoute zkouší modely po jednom
      return send(30, 'od ' + m); // hluboký model odpovědí rychle
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const target = `http://127.0.0.1:${up.address().port}`;
  const memoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-wave2-'));
  if (wave2Off) process.env.ZDARMA_RACE_WAVE2 = '0';
  const proxy = createRaceProxy({
    target: () => target, candidates, n: () => 3,
    graceMs: 50, firstOutputMs: 2000, hedgeMs: 0, escalateMs: 0, sticky: false,
    memoFile: path.join(memoDir, 'race-memo.json'),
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
    viaCombo: /odpověď combo/.test(r.body),
    viaWave2: DEEP.concat(DEEP2).some((m) => new RegExp(`od ${m}`).test(r.body)),
    comboHits: hits.get(COMBO) || 0,
    wave1Hits: W1.reduce((s, m) => s + (hits.get(m) || 0), 0),
    deepHits: DEEP.reduce((s, m) => s + (hits.get(m) || 0), 0),
    deep2Hits: DEEP2.reduce((s, m) => s + (hits.get(m) || 0), 0),
    fallbacks: proxy.stats.fallbacks,
    wave2: proxy.stats.wave2 || 0,
    calls: proxy.stats.calls,
  };
  if (wave2Off) delete process.env.ZDARMA_RACE_WAVE2;
  await proxy.close();
  up.closeAllConnections?.();
  up.close();
  try { fs.rmSync(memoDir, { recursive: true, force: true }); } catch {}
  return out;
}

(async () => {
  // 1) hlavní scénář: první vlna (7 modelů) vždy selže → GREEN druhá vlna, RED combo
  const m1 = await scenario(false);
  // 2) kill switch ZDARMA_RACE_WAVE2=0 → přesně staré chování (combo)
  const m2 = await scenario(true);
  // 3) IT 10 – hloubka: druhá vlna selže částečně (d1–d3 500, d4–d6 odpovědí). Stará vlna (strop 3) vezme
  //    jen d1–d3 → všechny selžou → combo. Nová vlna (strop 6) sahone i po d4–d6 → zachráněno bez combo.
  const m3 = await scenario(false, true);
  audit.measured = { main: m1, killSwitch: m2, deep: m3 };

  // GREEN expectations (RED run tady padá s Numbers v hlášce – archiv má skutečné časy)
  assert.strictEqual(m1.status, 200, `krok odpověděl (status ${m1.status})`);
  assert.strictEqual(m1.comboHits, 0, `combo se nezkouší (starý kód: combo hit ${m1.comboHits}, medián 98 s po jednom; GREEN: 0, druhá vlna najednou)`);
  assert.strictEqual(m1.fallbacks, 0, `záloha combo ne (starý kód: fallbacks ${m1.fallbacks})`);
  assert.ok(m1.wave2 >= 1, `druhá vlna odstartovaná (wave2=${m1.wave2})`);
  assert.ok(m1.viaWave2 && m1.winner && DEEP.includes(m1.winner), `odpověď z druhé vlny (winner=${m1.winner}, viaWave2=${m1.viaWave2})`);
  assert.ok(m1.deepHits >= 1, `hluboké modely dostaly dotaz (deepHits=${m1.deepHits})`);
  assert.ok(m1.elapsedMs < 600, `do odpovědi ${m1.elapsedMs} ms (combo ve zkráceném čase ${COMBO_MS} ms; reálně medián 98 s)`);
  assert.ok(m1.wave1Hits >= 7, `první vlna + náhradníci vyzkoušeni (wave1Hits=${m1.wave1Hits})`);

  assert.strictEqual(m2.comboHits >= 1, true, `kill switch: combo jako záchrana (comboHits=${m2.comboHits})`);
  assert.ok(m2.viaCombo && m2.fallbacks === 1, `kill switch ZDARMA_RACE_WAVE2=0 = staré chování (combo, fallbacks=${m2.fallbacks})`);

  // IT 10 – hloubka vlny (strop 3 → 6): starý kód s vlnou 3 vezme jen d1–d3 (vše selže) → combo; RED tady
  // padá na comboHits=1, GREEN sahá po d4–d6 a zachrání bez combo.
  assert.strictEqual(m3.status, 200, `hluboký scénář odpověděl (status ${m3.status})`);
  assert.strictEqual(m3.comboHits, 0, `hloubka zachránila bez combo (stará vlna 3: combo hit; nová vlna 6: 0; teď ${m3.comboHits})`);
  assert.strictEqual(m3.fallbacks, 0, `hloubka zachránila (fallbacks=${m3.fallbacks})`);
  assert.ok(m3.wave2 >= 1, `druhá vlna odstartovaná (wave2=${m3.wave2})`);
  assert.ok(m3.deep2Hits >= 1, `vlna sahone i na encore modely d4–d6 (deep2Hits=${m3.deep2Hits}; stará vlna 3: 0)`);
  assert.ok(m3.viaWave2 && m3.winner && DEEP2.includes(m3.winner), `zachráněno encore vlnou (winner=${m3.winner})`);
  assert.ok(m3.elapsedMs < 600, `do odpovědi ${m3.elapsedMs} ms (combo ${COMBO_MS} ms ve zkráceném čase)`);

  audit.pass = true;
  console.log(`race-wave2 OK (${PHASE}): vlna 1 7× selže → GREEN odpověď z vlny 2 za ${m1.elapsedMs} ms (combo hits ${m1.comboHits}); hloubka: d1–d3 selžou → zachráněno d4–d6 za ${m3.elapsedMs} ms, combo hits ${m3.comboHits} (stará vlna 3: combo); kill switch: combo fallbacks ${m2.fallbacks}`);
})().catch((e) => { audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} process.exit(1); });