// Pojistka proti zamrznutí (screenshot 8. 11.: seznam úkolů „0 z 4“ stál, OmniRoute čekal na mlčící model):
// když OmniRoute nezačne odpovídat, nebo uprostřed odpovědi zmlkne, klient (OpenCode) dostane konec s chybou.
'use strict';
process.env.ZDARMA_OMNI_FIRST_MS = '1500';
process.env.ZDARMA_OMNI_IDLE_MS = '1500';
const http = require('http');
const assert = require('assert');
const { createProxy, listen } = require('../src/proxy');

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
const audit = { at: new Date().toISOString(), test: 'omni-timeout', pass: false };
const t0 = Date.now();
// IT 96: sync selhání (uncaught exception, např. assert) se zapíše do archivu jako text – dřív v archivu
// zůstal jen „test neskončil success markerem (exit code 1)" bez textu assertionu (podnět soudce IT 93).
// Stack dál míří na stderr (synchroní zápis na fd 2, ať process.exit(1) nesrazí output v rourě), exit code 1 platí.
process.on('uncaughtException', (e) => { if (!audit.pass && !audit.error) audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} process.exit(1); });
process.on('exit', (code) => { audit.ms = Date.now() - t0; if (!audit.pass && !audit.error) audit.error = `test neskončil success markerem (exit code ${code})`; archiveRun('omni-timeout', audit); });

(async () => {
  let mode = 'silent';
  const up = http.createServer((req, res) => {
    req.resume();
    if (mode === 'silent') return; // nikdy neodpoví
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [{ index: 0, delta: { role: 'assistant', content: 'Začínám' }, finish_reason: null }] })}\n\n`);
    // …a pak ticho
  });
  const upPort = await listen(up, 0);
  const eng = { url: `http://127.0.0.1:${upPort}`, comboFor: () => 'zdarma-max', modelKeyFrom: () => null, keyForModel: () => null };
  const registry = { textMode: new Set(), list: async () => ({ models: [] }), provider: () => null, providers: () => [], autoOrder: () => [], isCooling: () => false, coolingInfo: () => null, cool: () => {} };
  const server = createProxy({ registry, getSettings: () => ({ tiers: {} }), omni: () => eng });
  const port = await listen(server, 0);
  const ask = () => fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'zdarma/max', stream: true, messages: [{ role: 'user', content: 'x' }] }) });

  let t0 = Date.now();
  const r1 = await ask();
  const b1 = await r1.text();
  assert.equal(r1.status, 400, 'nezačal odpovídat → 400 (OpenCode neopakuje)');
  assert.ok(/nezačal odpovídat/.test(b1), b1);
  assert.ok(Date.now() - t0 < 6000, 'skončilo rychle');

  mode = 'stall';
  t0 = Date.now();
  const r2 = await ask();
  assert.equal(r2.status, 200);
  const b2 = await r2.text();
  assert.ok(/Začínám/.test(b2), 'začátek odpovědi prošel');
  assert.ok(/přestal odpovídat/.test(b2) && /\[DONE\]/.test(b2), 'ticho uprostřed → chyba + [DONE]: ' + b2.slice(-200));
  assert.ok(Date.now() - t0 < 6000, 'skončilo rychle');

  server.close(); up.closeAllConnections?.(); up.close();
  audit.pass = true;
  console.log('omni-timeout OK');
  process.exit(0);
})().catch((e) => { audit.error = String((e && e.message) || e); console.error(e); process.exit(1); });
