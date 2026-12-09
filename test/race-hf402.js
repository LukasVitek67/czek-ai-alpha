// IT 94 – ověření IT 93 proti logu uživatele 5. 12. (~/.config/czek-ai/logs/2026-12-05.jsonl): 4 HuggingFace modely
// daly v jednom kole 402 „Purchase pre-paid credits…“ (12:53:26–28, ~20 s po startu appky). Do IT 93 mělo 402 v závodě
// generických 60 s → závod by každou minutu zkoušel mrtvý model znovu (kredit se sám neobnoví). IT 93 dala 402/kredity
// 72 h pauzu (stejné okno jako CREDIT_WINDOW_MS v omniroute.js).
//
// Tahle test měří CELU cestu s falešným poskytovatelem a falešnými hodinami (0 API volání): kolik requestů skutečně
// dorazí na HF modely přes dalších K kroků agenta napříč simulovanými hodinami. Scénář je záměrně nejhorší případ –
// candidates() vrací všechny 4 HF modely i po 402 (data o mrtvých poskytovatelích v OmniRoute mohou být zastaralá,
// např. 20 s po startu; cool mapa závodu je poslední linie obrany).
//
// REDRun (před IT 93): src/race.js z commitu 9aba6b2 ve stromě /tmp → selže na „+1 min: 0 nových HF requestů“
// (stará 60s pauza vyprší → +4 requesty každou minutu). GREEN run (HEAD): archivy results/race-hf402-*.json.
// Fáze se liší jen proměnnými prostředí: HF402_PHASE=before|after, HF402_ARCHIVE_DIR=<kam archiv>.
'use strict';
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { createRaceProxy } = require('../src/race');

// IT 59: výsledek běhu se archivuje do docs/research/…/results/ (auditovatelnost v read-only reviu).
const SECRET = /(sk-[A-Za-z0-9_-]{8,}|gsk_[A-Za-z0-9]{8,}|AIza[A-Za-z0-9_-]{8,}|nvapi-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{8,}|hf_[A-Za-z0-9_-]{8,})/g;
const RESULTS_DIR = process.env.HF402_ARCHIVE_DIR ? path.resolve(process.env.HF402_ARCHIVE_DIR) : path.join(__dirname, '..', 'docs/research/loop-czek-perf-qwen4/results');
const PHASE = process.env.HF402_PHASE || 'after';
function archiveRun(name, payload) {
  try {
    const ts = new Date().toISOString().replace(/:/g, '-').slice(0, 19);
    fs.mkdirSync(RESULTS_DIR, { recursive: true });
    fs.writeFileSync(path.join(RESULTS_DIR, `${name}-${ts}.json`), JSON.stringify(payload, null, 1).replace(SECRET, '***'));
  } catch { /* archiv je best-effort – kvůli FS ať test nepadá */ }
}
const audit = { at: new Date().toISOString(), test: 'race-hf402', phase: PHASE, pass: false };
const t0 = Date.now();
// IT 96: sync selhání (uncaught exception, např. assert) se zapíše do archivu jako text – dřív v archivu
// zůstal jen „test neskončil success markerem (exit code 1)" bez textu assertionu (podnět soudce IT 93).
// Stack dál míří na stderr (synchroní zápis na fd 2, ať process.exit(1) nesrazí output v rourě), exit code 1 platí.
process.on('uncaughtException', (e) => { if (!audit.pass && !audit.error) audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} process.exit(1); });
process.on('exit', (code) => { audit.ms = Date.now() - t0; if (!audit.pass && !audit.error) audit.error = `test neskončil success markerem (exit code ${code})`; archiveRun(`race-hf402-${PHASE}`, audit); });

// 4 modely z logu 5. 12. (jediný burst 402, 12:53:26–28) + přesné tělo chyby z logu
const HF_MODELS = [
  'huggingface/Qwen/Qwen3-Coder-30B-A3B-Instruct',
  'huggingface/Qwen/Qwen3-Next-80B-A3B-Instruct',
  'huggingface/Qwen/Qwen3-32B',
  'huggingface/Qwen/Qwen3-30B-A3B-Instruct-2507',
];
const HF_402 = JSON.stringify({ error: { message: 'Purchase pre-paid credits to continue using Inference Providers. Alternatively, subscribe to PRO to get monthly included credits.' } });

// Falešné hodiny: Date.now() + offset. Závod kontroluje cooling() přes Date.now() (kdy se pauza vyprší);
// skutečné setTimeout (hedge, grace) beží na reálném čase a faktuální doba odpovědí je řádově ms.
const realNow = Date.now.bind(Date);
let offset = 0;
Date.now = () => realNow() + offset;

const hits = new Map(); // model → kolik requestů na něj falšný poskytovatel obdržel
const timeline = [];

(async () => {
  const up = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let m = '?';
      try { m = String(JSON.parse(Buffer.concat(chunks).toString('utf8')).model || '?'); } catch {}
      hits.set(m, (hits.get(m) || 0) + 1);
      res.writeHead(402, { 'content-type': 'application/json' });
      res.end(HF_402);
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const target = `http://127.0.0.1:${up.address().port}`;
  const proxy = createRaceProxy({ target: () => target, candidates: () => HF_MODELS.slice(), n: () => 2, keyedCount: () => 0, graceMs: 50, firstOutputMs: 2000, hedgeMs: 0 });
  const url = await proxy.listen(0);

  const T72 = 72 * 3600000;
  const hfHits = () => HF_MODELS.reduce((s, m) => s + (hits.get(m) || 0), 0);
  const mark = (label) => timeline.push({ label, offsetMin: Math.round(offset / 60000), hfHits: hfHits(), allHits: [...hits].map(([m, n]) => `${m}=${n}`) });

  // jeden krok agenta: stream + tools → cesta závodu; nové spojení (agent:false), aby skok hodin neovlivnil keep-alive
  const step = () => new Promise((resolve, reject) => {
    const body = JSON.stringify({ model: 'zdarma-max', stream: true, messages: [{ role: 'user', content: 'ahoj' }], tools: [{ type: 'function', function: { name: 'read', parameters: { type: 'object' } } }] });
    const rq = http.request(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' }, agent: false }, (rs) => {
      rs.resume();
      rs.on('end', () => resolve(rs.statusCode));
    });
    rq.on('error', reject);
    rq.end(body);
  });

  // krok 1 (t=0): všech 4 HF modelů závodí (2 závodníci + 2 náhradníci), všechna 402 → pauza každý
  assert.strictEqual(await step(), 402, 'klient vidí 402 (status zachován)');
  assert.strictEqual(hfHits(), 4, 'krok 1: 4 HF modely → 4 requesty');
  mark('t=0 (krok 1)');

  // +1 min: PŘED IT 93 vypršela pauza (60 s) → závod zkoušel všechny 4 mrtvé modely znovu; PO IT 93 jde jen combo.
  // Tohle je rozhodující měření „každominutového opakování“ – RED run tady padá (8 requestů po +1 min).
  offset += 61000;
  assert.strictEqual(await step(), 402, 'klient i po +1 min dostane odpověď (combo dál funguje)');
  mark('+1 min');
  assert.strictEqual(hfHits(), 4, 'po +1 min: 0 nových HF requestů (před IT 93: pauza 60 s → +4 requesty každou minutu)');

  // cool mapa: 72 h pauza + důvod (až po měření opakování, ať RED nejdřív ukáže opakování; tolerance 5 min = drift+61 s)
  for (const m of HF_MODELS) {
    const c = proxy.cool.get(m);
    assert.ok(c, `${m} v cool mapě`);
    const left = c.until - Date.now();
    assert.ok(left > T72 - 300000 && left <= T72, `${m} pauza ~72 h (je ${Math.round(left / 3600000)} h)`);
    assert.strictEqual(c.why, 'došly kredity poskytovatele', `${m} důvod pauzy`);
  }

  // simulace 6 minut práce agenta (starý kód by opakuval každou minutu: +61, +121, … s)
  for (let i = 0; i < 5; i++) { offset += 60000; await step(); }
  mark('+6 min');
  assert.strictEqual(hfHits(), 4, 'po +6 min: stále 0 nových HF requestů');

  // +73 h: pauza vyprší → HF modely zase závodí (pauza je přesně 72 h, ne trvalá)
  offset += 73 * 3600000;
  assert.strictEqual(await step(), 402);
  mark('+73 h');
  assert.strictEqual(hfHits(), 8, 'po +73 h: HF modely zkoušeny znovu (72 h pauza, ne navždy)');

  // a po dalším 402 opět 72 h pauza (ne 60 s)
  offset += 61000;
  await step();
  mark('+73 h +1 min');
  assert.strictEqual(hfHits(), 8, 'po dalším 402: opět 72 h pauza');

  Date.now = realNow; // audit.ms má reální uplynulou dobu
  audit.measured = timeline;
  audit.pass = true;
  up.closeAllConnections?.();
  await proxy.close();
  up.close();
  console.log(`race-hf402 OK (${PHASE}): 4× HF 402 → 72 h pauza každý model; 0 opakování přes 6 min; po +73 h zkoušeno znovu a opět 72 h`);
})().catch((e) => {
  audit.error = String((e && e.message) || e);
  audit.measured = timeline;
  console.error('race-hf402 FAILED:', e.message, '\nTIMELINE:', JSON.stringify(timeline, null, 1));
  process.exit(1);
});