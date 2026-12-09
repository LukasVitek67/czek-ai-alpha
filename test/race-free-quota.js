// Závod (src/race.js): OpenRouter „free-models-per-day“ je 429 na celý účet (50 free requestů/den, reset 00:00 UTC),
// ne na konkrétní model. Dřív se chill 90 s pauzou jen jeden :free model a závod šel na další – log uživatele
// 5. 12.: 34× takový 429, particle-1 / ernie-5.5 / nemotron-3-ultra každý 10× za den. Po opravě první takový 429
// pauzuje VŠECHNY openrouter :free modely do resetu (00:00 UTC).
// Měří se A/B na falešném poskytovateli (žádná síť, žádná kvóta): ZDARMA_RACE_FREE_PAUSE=0 = staré chování.
// Použití: node test/race-free-quota.js
'use strict';
const assert = require('assert');
const http = require('http');
const { createRaceProxy, nextUtcMidnight } = require('../src/race');

// IT 59: smlouva IT 55/57/58 – výsledek běhu (pass/error/ms + klíčová čísla) se archivuje do
// docs/research/…/results/ pod timestampovým názvem (auditovatelnost v read-only reviu). Archivuje
// se přes process.on('exit') na KAŽDÉ cestě ukončení – pokrývá i process.exit(0)/exit(1) a selhání
// symetricky; chybí-li success marker, v archivu je pass:false + error.
const fs = require('fs');
const path = require('path');
const SECRET = /(sk-[A-Za-z0-9_-]{8,}|gsk_[A-Za-z0-9]{8,}|AIza[A-Za-z0-9_-]{8,}|nvapi-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{8,}|hf_[A-Za-z0-9_-]{8,})/g;
const RESULTS_DIR = path.join(__dirname, '..', 'docs/research/loop-czek-perf-qwen4/results');
function archiveRun(name, payload) {
  try {
    const ts = new Date().toISOString().replace(/:/g, '-').slice(0, 19);
    fs.mkdirSync(RESULTS_DIR, { recursive: true });
    fs.writeFileSync(path.join(RESULTS_DIR, `${name}-${ts}.json`), JSON.stringify(payload, null, 1).replace(SECRET, '***'));
  } catch { /* archiv je best-effort – kvůli FS ať test nepadá */ }
}
const audit = { at: new Date().toISOString(), test: 'race-free-quota', pass: false };
const t0 = Date.now();
// IT 96: sync selhání (uncaught exception, např. assert) se zapíše do archivu jako text – dřív v archivu
// zůstal jen „test neskončil success markerem (exit code 1)" bez textu assertionu (podnět soudce IT 93).
// Stack dál míří na stderr (synchroní zápis na fd 2, ať process.exit(1) nesrazí output v rourě), exit code 1 platí.
process.on('uncaughtException', (e) => { if (!audit.pass && !audit.error) audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} process.exit(1); });
process.on('exit', (code) => { audit.ms = Date.now() - t0; if (!audit.pass && !audit.error) audit.error = `test neskončil success markerem (exit code ${code})`; archiveRun('race-free-quota', audit); });

// jednotkově: reset = další 00:00 UTC
assert.strictEqual(nextUtcMidnight(Date.parse('2026-12-06T23:59:59Z')), Date.parse('2026-12-07T00:00:00Z'));
assert.strictEqual(nextUtcMidnight(Date.parse('2026-12-07T00:00:01Z')), Date.parse('2026-12-08T00:00:00Z'));
assert.strictEqual(nextUtcMidnight(Date.parse('2026-12-07T12:00:00Z')), Date.parse('2026-12-08T00:00:00Z'));

const FREE = ['openrouter/google/gemma-4-31b-it:free', 'openrouter/baidu/ernie-5.5-flash-preview:free'];
const OK = 'kilo/z-ai/glm-4.7-flash'; // ne-openrouter → falešný upstream odpoví 200
const COMBO = 'zdarma-max';
// Přesné tělo 429 z produkce (8. 12. 2026): free-models-per-day + upsell odkaz na kredity.
const FREE_BODY = JSON.stringify({ error: { message: 'Rate limit exceeded: free-models-per-day. Add 10 credits to unlock 1000 free model requests per day: https://openrouter.ai/settings/credits?utm_source=api&utm_campaign=free_daily_limit', type: 'rate_limit_error' } });

const hits = {};
const up = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => { b += c; });
  req.on('end', () => {
    let body = {}; try { body = JSON.parse(b); } catch {}
    const model = String(body.model || '');
    hits[model] = (hits[model] || 0) + 1;
    if (/^openrouter\/.*:free$/.test(model)) {
      res.writeHead(429, { 'content-type': 'application/json' });
      res.end(FREE_BODY);
      return;
    }
    setTimeout(() => {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      res.write(`data: ${JSON.stringify({ model, choices: [{ delta: { role: 'assistant', content: 'ahoj' } }] })}\n\n`);
      res.end('data: [DONE]\n\n');
    }, 30);
  });
});

const reqBody = () => JSON.stringify({ model: COMBO, stream: true, messages: [{ role: 'user', content: 'ahoj' }], tools: [{ type: 'function', function: { name: 'read', parameters: { type: 'object' } } }] });
const oneCall = async (url) => { const r = await fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: reqBody() }); await r.text(); return r.status; };

(async () => {
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const target = `http://127.0.0.1:${up.address().port}`;
  const mk = () => createRaceProxy({ target: () => target, candidates: () => [...FREE, OK], n: () => 2, keyedCount: () => 0, graceMs: 50, firstOutputMs: 2000, hedgeMs: 0, sticky: false });

  // --- A: staré chování (ZDARMA_RACE_FREE_PAUSE=0) – po vypršení 90s pauzy se :free modely znovu zkoušejí
  process.env.ZDARMA_RACE_FREE_PAUSE = '0';
  const pa = mk();
  const urlA = await pa.listen(0);
  await oneCall(urlA); // první závod: :free → 429 free-models-per-day
  assert.ok(!pa.coolClass.get('openrouter:free'), 'flag off → žádná pauza třídy');
  const a1 = FREE.map((m) => hits[m] || 0);
  pa.cool.clear(); // simulace: 90s pauza na modelech vypršela
  await oneCall(urlA); // druhý závod
  const a2 = FREE.map((m) => hits[m] || 0);
  await pa.close();
  assert.ok(a1.every((v) => v >= 1), 'staré: první závod :free modely aspoň zkusil');
  assert.ok(a2.some((v, i) => v > a1[i]), 'staré chování: po pauze se :free modely znovu zkoušejí (plýtvání kvótou)');

  // --- B: nové chování – první 429 free-models-per-day pauzuje všechny openrouter :free do resetu
  delete process.env.ZDARMA_RACE_FREE_PAUSE;
  const pb = mk();
  const urlB = await pb.listen(0);
  await oneCall(urlB);
  const until = pb.coolClass.get('openrouter:free') || 0;
  assert.ok(until > Date.now(), 'pauza třídy nastala');
  assert.ok(Math.abs(until - nextUtcMidnight()) < 5000, `pauza do resetu 00:00 UTC (je ${new Date(until).toISOString()})`);
  const b1 = FREE.map((m) => hits[m] || 0);
  const combo1 = hits[COMBO] || 0;
  pb.cool.clear(); // i po 90s: třída je v pauze do resetu
  await oneCall(urlB);
  const b2 = FREE.map((m) => hits[m] || 0);
  await pb.close();
  assert.ok(b2.every((v, i) => v === b1[i]), 'nové: po prvním free-models-per-day 429 se :free modely NEZKOUŠEJÍ (0 pokusů navíc)');
  assert.ok((hits[COMBO] || 0) > combo1, 'dotaz se stejně vyřídil (combo fallback)');

  up.closeAllConnections?.();
  up.close();
  audit.pass = true;
  audit.nums = { hits };
  console.log('race-free-quota OK (free-models-per-day → openrouter :free do pauzy do 00:00 UTC; A/B: staré chování modely znovu zkouší)');
})().catch((e) => { audit.error = String((e && e.message) || e); console.error('race-free-quota FAILED:', e.message); process.exit(1); });