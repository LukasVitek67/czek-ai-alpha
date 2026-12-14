// loop-czek-vykon IT 14 – TASK C12: slabý model napíše volání nástroje jako text → OpenCode z toho nemá
// tool_calls a krok se zahodí (u uživatele 59 kroků bez textu i nástroje = 7 % času modelů; guard teprve PO
// kroku pošle výzvu – krok je pryč). Nový kód (src/race.js): odpověď, která ZACÍNA voláním nástroje napsaným
// jako text (XML marker <tool_call> nebo JSON tvar {"name":…,"arguments":…}), se nevezme jako vítěz – runner
// vypadne na konci streamu, DEADMEM paměť selhání z 'jako text' pauzu graduje, závod pokračuje na další
// modely. ZDARMA_RACE_TOOLTEXT=0 = přesně staré chování (A/B níže).
//
// Měření s falešným poskytovatelem (0 API volání): tt1 vrátí XML marker rozdělený do TŘÍ delta (kontrola,
// že flagovaný runner nescommittne ani druhý kus), tt2 JSON tvar v jednom kusu, ok1 obyčejný text,
// px1 proza + JSON uvnitř (nesmí se zablokovat – přesnost, rule 7).
// RED (starý src/race.js, TOOLTEXT_PHASE=before): tt1 vyhraje, klient dostane holé JSON/XML → OpenCode
// zahodí krok. GREEN: ok1 vyhraje, v těle žádný tool text, stats.textTool=2, memo: why 'volání nástroje
// jako text' + čítač selhání. Kill switch ZDARMA_RACE_TOOLTEXT=0 = staré chování (tt1 vyhraje).
// Fáze se liší jen proměnnými prostředí: TOOLTEXT_PHASE=before|after, TOOLTEXT_RACE_FILE=<race.js>,
// TOOLTEXT_ARCHIVE_DIR=<kam archiv>.
'use strict';
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createRaceProxy } = require(process.env.TOOLTEXT_RACE_FILE || path.join(__dirname, '..', 'src', 'race.js'));

// Výsledek běhu do docs/research/…/results (auditovatelnost; klíče zamaskované).
const SECRET = /(sk-[A-Za-z0-9_-]{8,}|gsk_[A-Za-z0-9]{8,}|AIza[A-Za-z0-9_-]{8,}|nvapi-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{8,}|hf_[A-Za-z0-9_-]{8,})/g;
const RESULTS_DIR = process.env.TOOLTEXT_ARCHIVE_DIR ? path.resolve(process.env.TOOLTEXT_ARCHIVE_DIR) : path.join(__dirname, '..', 'docs/research/loop-czek-vykon/results');
const PHASE = process.env.TOOLTEXT_PHASE || 'after';
function archiveRun(name, payload) {
  try {
    const ts = new Date().toISOString().replace(/:/g, '-').slice(0, 19);
    fs.mkdirSync(RESULTS_DIR, { recursive: true });
    fs.writeFileSync(path.join(RESULTS_DIR, `${name}-${ts}.json`), JSON.stringify(payload, null, 1).replace(SECRET, '***'));
  } catch { /* archiv je best-effort – kvůli FS ať test nepadá */ }
}
const audit = { at: new Date().toISOString(), test: 'race-tooltext', phase: PHASE, raceFile: process.env.TOOLTEXT_RACE_FILE || 'src/race.js', pass: false };
const t0 = Date.now();
process.on('uncaughtException', (e) => { if (!audit.pass && !audit.error) audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} process.exit(1); });
process.on('exit', (code) => { audit.ms = Date.now() - t0; if (!audit.pass && !audit.error) audit.error = `test neskončil success markerem (exit code ${code})`; archiveRun(`race-tooltext-${PHASE}`, audit); });

const COMBO = 'zdarma-max';
const TT1 = 'tt1'; // XML marker volání jako text, rozdělený do tří delta
const TT2 = 'tt2'; // JSON tvar volání jako text, jeden kus
const OK1 = 'ok1'; // obyčejná odpověď
const PX1 = 'px1'; // proza + JSON uvnitř → nesmí být flagován (přesnost)
const POOL = [TT1, TT2, OK1];
const sse = (o) => `data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`;
const TOOLTEXT_BODY = /"(?:name|arguments)"\s*:|<tool_call|<\/?arg_key|proxy_(?:read|edit|write|bash)/;

// candidates jako skutečný OmniRoute.raceCandidates: pool POOL, všichni smí závodit (racers 3).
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
      const send = (parts) => setTimeout(() => {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write(sse({ choices: [{ delta: { role: 'assistant' } }] })); // role se nepočítá jako odpověď
        for (const [delayMs, text] of parts) setTimeout(() => {
          res.write(sse({ choices: [{ delta: { content: text } }] }));
          if (text === parts.at(-1)[1]) { res.write(sse({ choices: [{ finish_reason: 'stop' }] })); res.write(sse('[DONE]')); res.end(); }
        }, delayMs);
      }, 5);
      if (m === TT1) return send([[0, '<tool_call>'], [8, '<arg_key>path</arg_key>'], [8, 'src/app.js</arg_value>']]);
      if (m === TT2) return send([[0, '{"name": "read", "arguments": {"path": "src/app.js"}}']]);
      if (m === PX1) return send([[0, 'Tady je výsledek:\n{"name": "read", "arguments": {"path": "src/app.js"}}\nSoubor obsahuje hlavní menu.']]);
      return send([[15, 'odpověď ok1']]); // obyčejný model odpovědí rychle
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const target = `http://127.0.0.1:${up.address().port}`;
  const memoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-tooltext-'));
  const memoFile = path.join(memoDir, 'race-memo.json');
  if (killSwitch) process.env.ZDARMA_RACE_TOOLTEXT = '0';
  const proxy = createRaceProxy({
    target: () => target, candidates: (model) => candidates(model, pool), n: () => 3,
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
    viaOk1: /odpověď ok1/.test(r.body),
    viaProse: /Tady je výsledek/.test(r.body),
    toolTextInBody: TOOLTEXT_BODY.test(r.body),
    textTool: proxy.stats.textTool || 0,
    fallbacks: proxy.stats.fallbacks,
    hits: Object.fromEntries(hits),
  };
  if (killSwitch) delete process.env.ZDARMA_RACE_TOOLTEXT;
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
  // 1) hlavní scénář: tt1 (XML multi-delta) + tt2 (JSON) selžou jako tool text → ok1 vyhraje; RED tady
  //    vyhraje tt1/tt2 a klient dostane holé volání jako text (OpenCode krok zahodí).
  const m1 = await scenario(false);
  audit.measured = { main: m1 }; // inkrementálně: i RED run archivuje skutečná čísla
  // 2) kill switch ZDARMA_RACE_TOOLTEXT=0 → přesně staré chování (tt1/tt2 vyhraje, tool text v těle).
  const m2 = await scenario(true);
  audit.measured.killSwitch = m2;
  // 3) přesnost (rule 7): proza začínající odpověď s JSON uvnitř SE MÁ odpovědět (flag jen podle ZACÁTKU).
  const m3 = await scenario(false, [PX1, OK1]);
  audit.measured.prose = m3;

  // GREEN expectations (RED run tady padá s Numbers v hlášce – archiv má skutečné časy)
  assert.strictEqual(m1.status, 200, `krok odpověděl (status ${m1.status})`);
  assert.strictEqual(m1.winner, OK1, `vítěz obyčejný model, ne tool-text (starý kód: vítěz ${m1.winner} = volání jako text → OpenCode krok zahodí; GREEN: ${OK1})`);
  assert.ok(m1.viaOk1, `tělo z ok1 (viaOk1=${m1.viaOk1})`);
  assert.strictEqual(m1.toolTextInBody, false, `žádný tool text v odpovědi klientu (starý kód: toolTextInBody=true → OpenCode zahodí krok; GREEN: false)`);
  assert.strictEqual(m1.textTool, 2, `oba tool-text modely rozpoznány (textTool=${m1.textTool}; starý kód: 0)`);
  assert.strictEqual(m1.fallbacks, 0, `combo nepotřebné (fallbacks=${m1.fallbacks})`);
  assert.ok(m1.elapsedMs < 1000, `do odpovědi ${m1.elapsedMs} ms`);
  assert.ok(m1.memo && m1.memo[TT1] && /jako text/.test(m1.memo[TT1].why) && m1.memo[TT1].n >= 1, `DEADMEM pauza z 'jako text' pro tt1 (memo ${JSON.stringify(m1.memo && m1.memo[TT1])})`);
  assert.ok(m1.memo && m1.memo[TT2] && /jako text/.test(m1.memo[TT2].why), `DEADMEM pauza z 'jako text' pro tt2 (memo ${JSON.stringify(m1.memo && m1.memo[TT2])})`);

  assert.ok([TT1, TT2].includes(m2.winner), `kill switch: tool-text model vyhraje jako dřív (winner=${m2.winner})`);
  assert.strictEqual(m2.toolTextInBody, true, `kill switch: tool text v těle jako dřív (toolTextInBody=${m2.toolTextInBody})`);
  assert.strictEqual(m2.textTool, 0, `kill switch ZDARMA_RACE_TOOLTEXT=0: detekce vypnuta (textTool=${m2.textTool})`);

  assert.strictEqual(m3.status, 200, `proza scénář odpověděl (status ${m3.status})`);
  assert.strictEqual(m3.winner, PX1, `proza+JSON uvnitř se bere jako odpověď (winner=${m3.winner}) – flag jen podle ZACÁTKU`);
  assert.ok(m3.viaProse, `proza v těle (viaProse=${m3.viaProse})`);
  assert.strictEqual(m3.textTool, 0, `proza neodflagována (textTool=${m3.textTool})`);

  audit.pass = true;
  console.log(`race-tooltext OK (${PHASE}): tt1 (XML multi-delta) + tt2 (JSON) jako tool text → nebere se za vítěze, ok1 vyhraje za ${m1.elapsedMs} ms, textTool=${m1.textTool}, memo why 'jako text' n=${m1.memo[TT1].n}; kill switch: vítěz ${m2.winner} + tool text v těle; proza+JSON uvnitř: vítěz ${m3.winner} (nepřeflagováno)`);
})();