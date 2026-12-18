// IT 16 (TASK A5): studený vedoucí (pod 3 měření TTFT = první krok nové relace / nový model v čele) nastartuje
// závodníky PARALELNě místo čekání 3 s sám (HEDGE_DEFAULT_MS). Odstup se vyplatí jen když je vedoucí rychlý
// (ušetří kvótu 1 dotaz); bez historie to nevíme a první krok relace je nejpomalejší (TASK: 10 % kroků nad 30 s
// = 61 % času modelů, medián TTFT 8,1 s → cíl ≤ 3 s). Kill switch ZDARMA_RACE_COLDPAR=0 = staré chování.
//
// Falešný poskytovatel (0 API volání):
// 1) studený vedoucí pomalý (1200 ms) + rychlý závodník (100 ms) → souběžný start, rychlý vyhraje ~300 ms (2 dotazy);
//    starý kód: vedoucí odpoví dřív než 3s odstup → vyhraje sám ~1200 ms (1 dotaz). RED: tento scénář padá.
// 2) regrese: teplý vedoucí (3+ měření) dál hedguje (~2000 ms spodní mez) – žádná regrese natrvalo-souběžně.
// 3) kill switch COLDPAR=0: studený vedoucí mlčí přes 3 s → druhý závodník startuje po ~3000 ms (staré chování).
// Výsledek běhu do docs/research/…/results (auditovatelnost; klíče zamaskované).
'use strict';
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { createRaceProxy } = require('../src/race');

const SECRET = /(sk-[A-Za-z0-9_-]{8,}|gsk_[A-Za-z0-9]{8,}|AIza[A-Za-z0-9_-]{8,}|nvapi-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{8,}|hf_[A-Za-z0-9_-]{8,})/g;
const RESULTS_DIR = process.env.COLDPAR_ARCHIVE_DIR ? path.resolve(process.env.COLDPAR_ARCHIVE_DIR) : path.join(__dirname, '..', 'docs/research/loop-czek-vykon/results');
function archiveRun(name, payload) {
  try {
    const ts = new Date().toISOString().replace(/:/g, '-').slice(0, 19);
    fs.mkdirSync(RESULTS_DIR, { recursive: true });
    fs.writeFileSync(path.join(RESULTS_DIR, `${name}-${ts}.json`), JSON.stringify(payload, null, 1).replace(SECRET, '***'));
  } catch { /* archiv je best-effort – kvůli FS ať test nepadá */ }
}
const audit = { at: new Date().toISOString(), test: 'race-coldpar', pass: false };
const t0 = Date.now();
process.on('uncaughtException', (e) => { if (!audit.pass && !audit.error) audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} process.exit(1); });
process.on('exit', (code) => { audit.ms = Date.now() - t0; if (!audit.pass && !audit.error) audit.error = `test neskončil success markerem (exit code ${code})`; archiveRun('race-coldpar', audit); });

const sse = (o) => `data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`;
let delays = {};
let hits = [];
const up = http.createServer((req, res) => {
  let raw = ''; req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    const b = JSON.parse(raw || '{}');
    hits.push({ model: b.model, at: Date.now() });
    const d = delays[b.model];
    if (d === 'fail') { res.writeHead(429, { 'content-type': 'application/json' }); res.end('{"error":{"message":"rate limit"}}'); return; }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(sse({ choices: [{ index: 0, delta: { role: 'assistant', content: '' } }] }));
    const t = setTimeout(() => {
      res.write(sse({ choices: [{ index: 0, delta: { content: 'od ' + b.model } }] }));
      res.write(sse({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })); res.end(sse('[DONE]'));
    }, d ?? 50);
    res.on('close', () => clearTimeout(t));
  });
});

(async () => {
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const target = `http://127.0.0.1:${up.address().port}`;
  const mk = (extra) => createRaceProxy({ target: () => target, candidates: () => ['m/a', 'm/b', 'm/c'], n: () => 2, graceMs: 200, escalateMs: 0, sticky: false, ...extra });
  const ask = async (url, i) => {
    const body = JSON.stringify({ model: 'zdarma-max', stream: true, tools: [{ type: 'function', function: { name: 'read', parameters: { type: 'object' } } }],
      messages: [{ role: 'user', content: 'úloha ' + i }] });
    const t0 = Date.now();
    const t = await (await fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body })).text();
    return { winner: (/od (m\/[abc])/.exec(t) || [])[1], ms: Date.now() - t0 };
  };
  const settle = () => new Promise((s) => setTimeout(s, 300));
  const gap = () => (hits.length >= 2 ? hits[1].at - hits[0].at : -1);

  // 1) studený vedoucí (žádná historie): souběžný start, rychlý závodník vyhraje
  const p1 = mk({});
  const url1 = await p1.listen(0);
  delays = { 'm/a': 1200, 'm/b': 100 }; hits = [];
  let r = await ask(url1, 1);
  await settle();
  const gapCold = gap(), winCold = r.ms, callsCold = p1.stats.calls;
  assert.strictEqual(r.winner, 'm/b', 'studený vedoucí: rychlejší závodník vyhraje (RED: vyhraje pomalý vedoucí)');
  assert.strictEqual(hits.length, 2, 'studený vedoucí: oba závodníci startují souběžně');
  assert.ok(gapCold >= 0 && gapCold < 500, 'studený vedoucí: souběžný start, odstup ' + gapCold + ' ms (staré: ~3000)');
  assert.ok(winCold < 800, 'studený vedoucí: výhra do 800 ms, naměřeno ' + winCold + ' ms (staré: ~1200+)');

  // 2) regrese: teplý vedoucí A má tři měření a dál hedguje (spodní mez 2 s).
  // Vlastní historie je nutná: stejné prodlevy při rozehřátí v závodě neurčují pořadí podle TTFT.
  const warmDir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'czek-coldpar-'));
  const ttftFile = path.join(warmDir, 'ttft.json');
  fs.writeFileSync(ttftFile, JSON.stringify({ ttft: { 'm/a': [50, 50, 50] } }));
  const p2 = mk({ ttftFile });
  const url2 = await p2.listen(0);
  delays = { 'm/a': 2600, 'm/b': 50 }; hits = [];
  try {
    r = await ask(url2, 13);
  } finally {
    fs.rmSync(warmDir, { recursive: true, force: true });
  }
  await settle();
  const gapWarm = gap();
  assert.deepStrictEqual(hits.map((hit) => hit.model), ['m/a', 'm/b'], 'warm leader starts first, challenger follows');
  assert.strictEqual(r.winner, 'm/b', 'teplý vedoucí: rychlejší závodník vyhraje');
  assert.ok(gapWarm >= 1500 && gapWarm < 2600, 'teplý vedoucí dál hedguje (naučený odstup ~2 s): ' + gapWarm + ' ms');

  // 3) kill switch: COLDPAR=0 → staré chování (studený vedoucí 3 s sám, pak druhý)
  process.env.ZDARMA_RACE_COLDPAR = '0';
  const p3 = mk({});
  const url3 = await p3.listen(0);
  delays = { 'm/a': 4000, 'm/b': 100 }; hits = [];
  r = await ask(url3, 20);
  await settle();
  const gapKill = gap();
  assert.strictEqual(r.winner, 'm/b', 'kill switch: rychlejší závodník vyhraje');
  assert.ok(gapKill >= 2500 && gapKill < 3600, 'kill switch COLDPAR=0: starý odstup 3 s, odstup ' + gapKill + ' ms');
  delete process.env.ZDARMA_RACE_COLDPAR;

  up.closeAllConnections?.(); up.close();
  audit.pass = true;
  audit.nums = { gapColdMs: gapCold, winColdMs: winCold, callsCold, gapWarmMs: gapWarm, gapKillMs: gapKill };
  console.log(`race-coldpar OK (studený vedoucí: souběžný start, výhra ${winCold} ms, odstup ${gapCold} ms; teplý vedoucí: odstup ${gapWarm} ms; kill switch ${gapKill} ms)`);
  process.exit(0);
})().catch((e) => { audit.error = String((e && e.message) || e); console.error('race-coldpar FAILED:', e.message); process.exit(1); });