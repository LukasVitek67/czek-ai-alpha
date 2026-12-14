// loop-czek-vykon IT 1 – TASK A1: mrtvé modely dál v závodě. Modely s téměř nulovou úspěšností (u uživatele
// openrouter/nvidia/nemotron-3-ultra:free 0/58 odpovědí, groq gpt-oss-120b 0/33) se vracely každých 60–180 s
// donekonečna a po restartu appky od začátku znovu závodí (cool mapa závodu je jen v paměti). Nová paměť
// (src/race.js + o.memoFile z main.js): každé další selhání za sebou pauzu zdvojnásobí (60 s → 120 s → … →
// strop 48 h = „hodiny až dny"), čítač přežije restart a výhra ho vynuluje.
//
// Měření s falešným poskytovatelem a falešnými hodinami (0 API volání): 1 mrtvý model (vždy 500) + 2 zdraví
// (odpovídoi hned), simulace 24 h práce agenta – krok každých 60 s. Počítá se, kolik requestů skutečně dorazí
// na mrtvý model. RED (starý src/race.js): pauza 60 s vyprší mezi kroky → ~1400 requestů za den a po restartu
// nový request hned. GREEN: ~11 requestů za den a po restartu 0 nových.
// Fáze se liší jen proměnnými prostředí: DEADMEM_PHASE=before|after, DEADMEM_RACE_FILE=<race.js>, DEADMEM_ARCHIVE_DIR=<kam archiv>.
'use strict';
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createRaceProxy } = require(process.env.DEADMEM_RACE_FILE || path.join(__dirname, '..', 'src', 'race.js'));

// Výsledek běhu do docs/research/…/results (auditovatelnost; klíče zamaskované).
const SECRET = /(sk-[A-Za-z0-9_-]{8,}|gsk_[A-Za-z0-9]{8,}|AIza[A-Za-z0-9_-]{8,}|nvapi-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{8,}|hf_[A-Za-z0-9_-]{8,})/g;
const RESULTS_DIR = process.env.DEADMEM_ARCHIVE_DIR ? path.resolve(process.env.DEADMEM_ARCHIVE_DIR) : path.join(__dirname, '..', 'docs/research/loop-czek-vykon/results');
const PHASE = process.env.DEADMEM_PHASE || 'after';
function archiveRun(name, payload) {
  try {
    const ts = new Date().toISOString().replace(/:/g, '-').slice(0, 19);
    fs.mkdirSync(RESULTS_DIR, { recursive: true });
    fs.writeFileSync(path.join(RESULTS_DIR, `${name}-${ts}.json`), JSON.stringify(payload, null, 1).replace(SECRET, '***'));
  } catch { /* archiv je best-effort – kvůli FS ať test nepadá */ }
}
const audit = { at: new Date().toISOString(), test: 'race-deadmem', phase: PHASE, raceFile: process.env.DEADMEM_RACE_FILE || 'src/race.js', pass: false };
const t0 = Date.now();
process.on('uncaughtException', (e) => { if (!audit.pass && !audit.error) audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} process.exit(1); });
process.on('exit', (code) => { audit.ms = Date.now() - t0; if (!audit.pass && !audit.error) audit.error = `test neskončil success markerem (exit code ${code})`; archiveRun(`race-deadmem-${PHASE}`, audit); });

const DEAD = 'openrouter/nvidia/nemotron-3-ultra:free'; // log uživatele: 0/58 odpovědí
const ALIVE = ['huggingface/Qwen/Qwen3-Coder-30B-A3B-Instruct', 'openrouter/meta-llama/llama-3.3-70b-instruct:free'];
const CANDS = [DEAD, ...ALIVE];
const sse = (o) => `data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`;

// Falešné hodiny: Date.now() + offset. Závod kontroluje cooling() přes Date.now(); skutečné setTimeout (odpovědi,
// debounce paměti) beží na reálném čase – kroky trají řádově ms.
const realNow = Date.now.bind(Date);
let offset = 0;
Date.now = () => realNow() + offset;

const hits = new Map(); // model → kolik requestů falšný poskytovatel obdržel
const timeline = [];
const logMsgs = [];
const memoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-deadmem-'));
const memoFile = path.join(memoDir, 'race-memo.json');

(async () => {
  const up = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let m = '?';
      try { m = String(JSON.parse(Buffer.concat(chunks).toString('utf8')).model || '?'); } catch {}
      hits.set(m, (hits.get(m) || 0) + 1);
      if (m === DEAD) { res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: 'upstream connect error' } })); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(sse({ choices: [{ delta: { role: 'assistant' } }] })); // role se nepočítá jako odpověď
      setTimeout(() => {
        res.write(sse({ choices: [{ delta: { content: 'od ' + m } }] }));
        setTimeout(() => { res.write(sse({ choices: [{ finish_reason: 'stop' }] })); res.write(sse('[DONE]')); res.end(); }, 10);
      }, 20);
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const target = `http://127.0.0.1:${up.address().port}`;
  const mkProxy = () => createRaceProxy({
    target: () => target, candidates: () => CANDS.slice(), n: () => 3, keyedCount: () => 1,
    graceMs: 50, hedgeMs: 0, memoFile,
    log: (msg, data) => logMsgs.push({ msg, data }),
  });
  let proxy = await mkProxy();
  let url = await proxy.listen(0);

  // jeden krok agenta: stream + tools → cesta závodu; nové spojení (agent:false), aby skok hodin neovlivnil keep-alive
  const step = (u) => new Promise((resolve, reject) => {
    const body = JSON.stringify({ model: 'zdarma-max', stream: true, messages: [{ role: 'user', content: 'ahoj' }], tools: [{ type: 'function', function: { name: 'read', parameters: { type: 'object' } } }] });
    const rq = http.request(u + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' }, agent: false }, (rs) => {
      let data = '';
      rs.on('data', (c) => { data += c; });
      rs.on('end', () => resolve({ status: rs.statusCode, body: data }));
    });
    rq.on('error', reject);
    rq.end(body);
  });

  const deadHits = () => hits.get(DEAD) || 0;
  const mark = (label) => timeline.push({ label, offsetMin: Math.round(offset / 60000), deadHits: deadHits(), allHits: [...hits].map(([m, n]) => `${m}=${n}`) });

  // 24 h práce agenta: krok každých 60 s (falečné hodiny), zdraví modelové odpovídají vždy (reálně ~30 ms).
  const STEPS = 24 * 60;
  let ok = 0;
  for (let i = 0; i < STEPS; i++) {
    offset += 60000;
    const r = await step(url);
    if (r.status === 200 && /^data: /m.test(r.body)) ok++;
  }
  mark('24 h');
  assert.strictEqual(ok, STEPS, `zdravá cesta: všech ${STEPS} kroků odpovědělo (200 + SSE)`);
  // Rozhodující měření: RED by tady měl ~1440 requestů na mrtvý model (60s pauza vyprší mezi kroky), GREEN ~11.
  assert.ok(deadHits() <= 20, `za 24 h dorazilo na mrtvý model jen ${deadHits()} requestů (starý kód: ~1440 – pauza 60 s vyprší mezi kroky)`);
  assert.ok(logMsgs.some((l) => /vypadl \d+× za sebou/.test(l.msg)), 'log hlásí gradovanou pauzu („vypadl N× za sebou“)');

  // Paměť na disku: čítač selhání + okno, které ještě nevypršelo.
  await new Promise((r) => setTimeout(r, 800)); // flush debounced zápis paměti (reální čas)
  assert.ok(fs.existsSync(memoFile), 'memo soubor existuje (paměť přes restarty)');
  const memo = JSON.parse(fs.readFileSync(memoFile, 'utf8'));
  assert.ok(memo.models[DEAD] && memo.models[DEAD].n >= 5, `memo: čítač selhání mrtvého modelu (n=${memo.models[DEAD] ? memo.models[DEAD].n : 'chybí'})`);
  assert.ok(memo.models[DEAD] && memo.models[DEAD].until > Date.now(), 'memo: mrtvý model na konci dne stále v pauze');
  mark('memo');

  // RESTART: nový proxy se stejným memoFile → mrtvý model se po restartu hned nezávodí (starý kód: prázdná cool
  // mapa → nový request na mrtvý model hned v prvním kroku po restartu).
  const before = deadHits();
  await proxy.close();
  offset += 60000;
  proxy = await mkProxy();
  url = await proxy.listen(0);
  const r2 = await step(url);
  assert.strictEqual(r2.status, 200, 'po restartu: krok odpověděl (závod dál funguje)');
  assert.strictEqual(deadHits(), before, `po restartu: 0 nových requestů na mrtvý model (bylo jich ${deadHits() - before})`);
  mark('restart');

  await proxy.close();
  Date.now = realNow;
  audit.measured = timeline;
  audit.pass = true;
  up.closeAllConnections?.();
  up.close();
  try { fs.rmSync(memoDir, { recursive: true, force: true }); } catch {}
  console.log(`race-deadmem OK (${PHASE}): 24 h / ${STEPS} kroků → ${deadHits()} requestů na mrtvý model (starý kód: ~1440); paměť přežila restart (0 nových); zdraví modelové ${STEPS}/${STEPS} kroků`);
})().catch((e) => { try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} process.exit(1); });