// loop-czek-vykon IT 22 – TASK C16: model odpověděl jen uvažováním (reasoning_content/reasoning deltas) a obsah
// ani volání nástroje nikdy nepřišlo → starý kód ho vzal za vítěze na prvním delta uvažování a OpenCode z toho
// měl krok bez textu i nástroje (u uživatele 59 takových kroků = 7 % času modelů; IT 21: kilo lightning na
// krátký dotaz „jen reasoning/0 obsahu"). Nový kód (src/race.js): delta jen z uvažování se nekommituje, runner
// zůstává živý (FIRST timer se resetuje uvažováním), deltas se bufferují; obsah/volání nástroje commitne jako
// dřív (uvažování se klientovi pošle před ním); stream končící bez obsahu → vypadl (pauza + DEADMEM čítač),
// závod pokračuje. ZDARMA_RACE_NOREASON=0 = přesně staré chování (A/B níže).
//
// Měření s falešným poskytovatelem (0 API volání): rn1 jen uvažování a konec (nic jiného), rc1 uvažování→obsah,
// ok1 obyčejný text.
// RED (kill switch = staré chování): rn1 vyhraje na prvním uvažování, klient dostane SSE bez obsahu (holý krok).
// GREEN: ok1 vyhraje s obsahem, rn1 vypadl s „jen uvažování" + čítač; rc1 (uvažování→obsah) vyhraje s obsahem
// (přesnost – fix nesmí zlomit modely, co po uvažování odpověď došlou).
// Fáze se liší jen proměnnými prostředí: NOREASON_PHASE=before|after, NOREASON_RACE_FILE=<race.js>,
// NOREASON_ARCHIVE_DIR=<kam archiv>.
'use strict';
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createRaceProxy } = require(process.env.NOREASON_RACE_FILE || path.join(__dirname, '..', 'src', 'race.js'));

// Výsledek běhu do docs/research/…/results (auditovatelnost; klíče zamaskované).
const SECRET = /(sk-[A-Za-z0-9_-]{8,}|gsk_[A-Za-z0-9]{8,}|AIza[A-Za-z0-9_-]{8,}|nvapi-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{8,}|hf_[A-Za-z0-9_-]{8,})/g;
const RESULTS_DIR = process.env.NOREASON_ARCHIVE_DIR ? path.resolve(process.env.NOREASON_ARCHIVE_DIR) : path.join(__dirname, '..', 'docs/research/loop-czek-vykon/results');
const PHASE = process.env.NOREASON_PHASE || 'after';
function archiveRun(name, payload) {
  try {
    const ts = new Date().toISOString().replace(/:/g, '-').slice(0, 19);
    fs.mkdirSync(RESULTS_DIR, { recursive: true });
    fs.writeFileSync(path.join(RESULTS_DIR, `${name}-${ts}.json`), JSON.stringify(payload, null, 1).replace(SECRET, '***'));
  } catch { /* archiv je best-effort – kvůli FS ať test nepadá */ }
}
const audit = { at: new Date().toISOString(), test: 'race-noreason', phase: PHASE, raceFile: process.env.NOREASON_RACE_FILE || 'src/race.js', pass: false };
const t0 = Date.now();
process.on('uncaughtException', (e) => { if (!audit.pass && !audit.error) audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} process.exit(1); });
process.on('exit', (code) => { audit.ms = Date.now() - t0; if (!audit.pass && !audit.error) audit.error = `test neskončil success markerem (exit code ${code})`; archiveRun(`race-noreason-${PHASE}`, audit); });

const COMBO = 'zdarma-max';
const RN1 = 'rn1'; // jen uvažování (reasoning_content deltas), obsah nikdy, stream končí
const RC1 = 'rc1'; // uvažování → obsah (přesnost: po fixu musí vyhrát s obsahem)
const OK1 = 'ok1'; // obyčejná odpověď
const POOL = [RN1, OK1];
const sse = (o) => `data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`;

// candidates jako skutečný OmniRoute.raceCandidates: pool POOL, všichni smí závodit (racers 2).
const candidates = (model, pool) => (model === COMBO ? pool.slice() : []);

async function scenario(killSwitch, pool = POOL) {
  const hits = new Map(); // model → počet requestů
  const up = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let m = '?';
      try { m = String(JSON.parse(Buffer.concat(chunks).toString('utf8')).model || '?'); } catch {}
      hits.set(m, (hits.get(m) || 0) + 1);
      // writeHead + role delta po 5 ms, pak parts jako [delayMs, deltaObj]; poslední kus ukončí stream
      const send = (parts) => setTimeout(() => {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write(sse({ choices: [{ delta: { role: 'assistant' } }] })); // role se nepočítá jako odpověď
        for (const [delayMs, delta] of parts) setTimeout(() => {
          res.write(sse({ choices: [{ delta }] }));
          if (delayMs === parts.at(-1)[0]) { res.write(sse({ choices: [{ finish_reason: 'stop' }] })); res.write(sse('[DONE]')); res.end(); }
        }, delayMs);
      }, 5);
      if (m === RN1) return send([[10, { reasoning_content: 'přemýšlím 1' }], [20, { reasoning_content: 'přemýšlím 2' }], [30, { reasoning_content: 'přemýšlím 3' }]]);
      if (m === RC1) return send([[10, { reasoning_content: 'uvaRC' }], [30, { content: 'rc1Obsah' }]]);
      return send([[50, { content: 'ok1Obsah' }]]); // obyčejný model odpovědí rychle
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const target = `http://127.0.0.1:${up.address().port}`;
  const memoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-noreason-'));
  const memoFile = path.join(memoDir, 'race-memo.json');
  if (killSwitch) process.env.ZDARMA_RACE_NOREASON = '0';
  const proxy = createRaceProxy({
    target: () => target, candidates: (model) => candidates(model, pool), n: () => pool.length,
    graceMs: 50, firstOutputMs: 2000, hedgeMs: 0, escalateMs: 0, sticky: false,
    memoFile,
  });
  const url = await proxy.listen(0);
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
    viaOk1: /ok1Obsah/.test(r.body),
    viaRc1: /rc1Obsah/.test(r.body),
    reasoningInBody: /přemýšlím/.test(r.body) || /uvaRC/.test(r.body),
    reasoningOnly: proxy.stats.reasoningOnly || 0,
    fallbacks: proxy.stats.fallbacks,
    hits: Object.fromEntries(hits),
  };
  if (killSwitch) delete process.env.ZDARMA_RACE_NOREASON;
  await proxy.close();
  await new Promise((r2) => setTimeout(r2, 650)); // saveMemo je debounce 500 ms
  try {
    const memo = JSON.parse(fs.readFileSync(memoFile, 'utf8'));
    out.memo = Object.fromEntries(Object.entries(memo.models || {}).map(([m, e]) => [m, { why: e.why, n: e.n || 0 }]));
  } catch { out.memo = null; }
  up.closeAllConnections?.();
  up.close();
  try { fs.rmSync(memoDir, { recursive: true, force: true }); } catch {}
  return out;
}

(async () => {
  // 1) hlavní scénář: rn1 (jen uvažování) selže → ok1 vyhraje s obsahem; RED (kill switch) tu vyhraje rn1
  //    na prvním uvažování a klient dostane holý krok (bez textu i nástroje → OpenCode krok zahodí).
  const m1 = await scenario(false);
  audit.measured = { main: m1 }; // inkrementálně: i RED run archivuje skutečná čísla
  // 2) kill switch ZDARMA_RACE_NOREASON=0 → přesně staré chování (rn1 vyhraje, reasoning v těle, bez obsahu).
  const m2 = await scenario(true);
  audit.measured.killSwitch = m2;
  // 3) přesnost (rule 7): model, co po uvažování obsah došle, SE MÁ odpovědět (fix nesmí zlomit dobré modely).
  const m3 = await scenario(false, [RC1, OK1]);
  audit.measured.reasoningToContent = m3;
  const m4 = await scenario(true, [RC1, OK1]);
  audit.measured.reasoningToContentKillSwitch = m4;

  // GREEN expectations (RED run tady padá s Numbers v hlášce – archiv má skutečné časy)
  assert.strictEqual(m1.status, 200, `krok odpověděl (status ${m1.status})`);
  assert.strictEqual(m1.winner, OK1, `vítěz model s obsahem, ne reasoning-only (starý kód: vítěz ${m1.winner} = holý krok → OpenCode zahodí; GREEN: ${OK1})`);
  assert.ok(m1.viaOk1, `tělo z ok1 (viaOk1=${m1.viaOk1})`);
  assert.strictEqual(m1.reasoningInBody, false, `reasoning selhání modelu neteče klientovi (starý kód: true; GREEN: false)`);
  assert.strictEqual(m1.reasoningOnly, 1, `reasoning-only selhání započteno (reasoningOnly=${m1.reasoningOnly}; starý kód: 0)`);
  assert.strictEqual(m1.fallbacks, 0, `combo nepotřebné (fallbacks=${m1.fallbacks})`);
  assert.ok(m1.elapsedMs < 1000, `do odpovědi ${m1.elapsedMs} ms`);
  assert.ok(m1.memo && m1.memo[RN1] && /jen z uvažování/.test(m1.memo[RN1].why) && m1.memo[RN1].n >= 1, `DEADMEM pauza z 'jen uvažování' pro rn1 (memo ${JSON.stringify(m1.memo && m1.memo[RN1])})`);

  assert.strictEqual(m2.winner, RN1, `kill switch: reasoning-only model vyhraje jako dřív (winner=${m2.winner}; GREEN: ${OK1})`);
  assert.strictEqual(m2.viaOk1, false, `kill switch: obsah ok1 nedorazí (rn1 commitne dřív a ok1 se zruší)`);
  assert.strictEqual(m2.reasoningInBody, true, `kill switch: reasoning v těle jako dřív (reasoningInBody=${m2.reasoningInBody})`);
  assert.strictEqual(m2.reasoningOnly, 0, `kill switch ZDARMA_RACE_NOREASON=0: detekce vypnuta (reasoningOnly=${m2.reasoningOnly})`);

  assert.strictEqual(m3.status, 200, `reasoning→obsah scénář odpověděl (status ${m3.status})`);
  assert.strictEqual(m3.winner, RC1, `model s uvažováním a obsahem vyhraje (winner=${m3.winner}) – fix nesmí zlomit dobré modely`);
  assert.ok(m3.viaRc1, `obsah v těle (viaRc1=${m3.viaRc1})`);
  assert.strictEqual(m3.reasoningOnly, 0, `reasoning→obsah se nepovažuje za selhání (reasoningOnly=${m3.reasoningOnly})`);
  assert.strictEqual(m4.winner, RC1, `kill switch: reasoning→obsah vyhraje stejně jako dřív (winner=${m4.winner})`);
  assert.ok(m4.viaRc1, `kill switch: obsah dorazí (viaRc1=${m4.viaRc1})`);

  audit.pass = true;
  console.log(`race-noreason OK (${PHASE}): rn1 (jen uvažování) → nebere se za vítěze, ok1 vyhraje s obsahem za ${m1.elapsedMs} ms, reasoningOnly=${m1.reasoningOnly}, memo why 'jen z uvažování' n=${m1.memo[RN1].n}; kill switch: vítěz ${m2.winner} + reasoning v těle bez obsahu; reasoning→obsah: vítěz ${m4.winner}/${m3.winner} s obsahem (přesnost)`);
})().catch((e) => { audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} process.exit(1); });