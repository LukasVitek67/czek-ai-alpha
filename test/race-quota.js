// Závod (src/race.js): když všichni závodníci i celé combo narazí na limit („cooling down“, 429), dostane OpenCode
// srozumitelnou českou hlášku s odkazem na Nastavení krok za krokem (status zůstává). Jiné chyby jdou dál beze změny.
'use strict';
const assert = require('assert');
const http = require('http');
const { createRaceProxy, friendlyNoQuota, coolSpec } = require('../src/race');
const I18N = require('../src/i18n');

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
const audit = { at: new Date().toISOString(), test: 'race-quota', pass: false };
const t0 = Date.now();
// IT 96: sync selhání (uncaught exception, např. assert) se zapíše do archivu jako text – dřív v archivu
// zůstal jen „test neskončil success markerem (exit code 1)" bez textu assertionu (podnět soudce IT 93).
// Stack dál míří na stderr (synchroní zápis na fd 2, ať process.exit(1) nesrazí output v rourě), exit code 1 platí.
process.on('uncaughtException', (e) => { if (!audit.pass && !audit.error) audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} process.exit(1); });
process.on('exit', (code) => { audit.ms = Date.now() - t0; if (!audit.pass && !audit.error) audit.error = `test neskončil success markerem (exit code ${code})`; archiveRun('race-quota', audit); });

const t = (k, v) => I18N.t(k, v);
// jednotkově
const cool = JSON.stringify({ error: { message: 'All credentials for model zdarma-max are cooling down', type: 'rate_limit_error', reset_seconds: 150 } });
const a = JSON.parse(friendlyNoQuota(429, cool, 'zdarma-max', 2, t));
assert.match(a.error.message, /vyčerpaný limit/);
assert.match(a.error.message, /Nastavení krok za krokem/);
assert.match(a.error.message, /asi za 3 min/);
assert.strictEqual(a.error.type, 'czek_no_free_quota');
const b = JSON.parse(friendlyNoQuota(429, cool, 'zdarma-max', 0, t));
assert.match(b.error.message, /celá třída/, 'no keys → explains the shared IP limit');
assert.strictEqual(friendlyNoQuota(400, JSON.stringify({ error: { message: 'messages: invalid tool schema' } }), 'zdarma-max', 1, t), null, 'other errors unchanged');
assert.ok(friendlyNoQuota(402, '{"error":{"message":"Insufficient credits"}}', 'zdarma-high', 1, t), '402 counts');

// IT 92/93: 402 / došlé kredity (HuggingFace „Purchase pre-paid credits“, OpenRouter „Insufficient credits“) = účet
// poskytovatele bez kreditů → 72 h ven z závodu (stejné okno jako CREDIT_WINDOW_MS v omniroute.js), ne generických 60 s.
// Kredit se sám neobnoví (na rozdíl od denního limitu 429). Dřív 402 padalo do COOL_ERROR_MS 60 s → závod každou
// minutu znovu zkoušel mrtvý model (log uživatele 5. 12.: 4 HF modely daly 402 v jednom kole).
assert.strictEqual(coolSpec('HTTP 402 {"error":{"message":"Insufficient credits"}}').ms, 72 * 3600000, '402 → 72 h pauza');
assert.strictEqual(coolSpec('HTTP 402 {"error":{"message":"Insufficient credits"}}').why, 'došly kredity poskytovatele');
assert.strictEqual(coolSpec('HTTP 402 {"error":{"message":"Purchase pre-paid credits to use this model"}}').why, 'došly kredity poskytovatele', 'HF pre-paid credits varianta');
assert.strictEqual(coolSpec('HTTP 400 {"error":{"message":"You are out of credits"}}').ms, 72 * 3600000, 'out of credits i bez 402');
// Pozor: upsell OpenRouter free-models-per-day (429, „Add 10 credits to unlock“) je denní limit, ne kredity → 90 s.
const upsell = coolSpec('HTTP 429 {"error":{"message":"Rate limit exceeded: free-models-per-day. Add 10 credits to unlock 1000 free model requests per day"}}');
assert.strictEqual(upsell.ms, 90000, 'free-models-per-day upsell ≠ kredity → denní limit 90 s');
assert.strictEqual(upsell.why, 'limit poskytovatele');

// IT 83 (F23 zai): „temporarily overloaded“ (429/529, kód 1305) je dočasná přetíženost poskytovatele, ne limit účtu –
// navrhovat klíče by byla špatná rada a syrová anglická hláška nesrozumitelná. Dřív: 529 → null (syrá chyba), 429 → kvóta.
const ovl = JSON.stringify({ error: { code: '1305', message: 'The service may be temporarily overloaded, please try again later' } });
const o529 = JSON.parse(friendlyNoQuota(529, ovl, 'zdarma-max', 1, t));
assert.match(o529.error.message, /přetížený/, '529 overload → česká hláška o přetížení');
assert.strictEqual(o529.error.type, 'czek_provider_overloaded');
assert.strictEqual(o529.error.code, 529);
assert.ok(!/Nastavení krok za krokem/.test(o529.error.message), 'overload ≠ kvóta → nenavrhovat klíče');
const o429 = JSON.parse(friendlyNoQuota(429, ovl, 'zdarma-max', 1, t));
assert.match(o429.error.message, /přetížený/, 'zai vrací overload i jako 429 (kód 1305)');
assert.ok(!/Nastavení krok za krokem/.test(o429.error.message), '429 overload nesmí dostat kvóto hlášku (špatná rada)');

// IT 84 (F24 přes kilo): gemma :free přes kilo vrací 429 „temporarily rate-limited upstream“ (sdílený pool Google AI
// Studio přes OpenRouter; živý archiv results/kilo-gemma-probe-2026-12-09T05-31-54*). Detail je v metadata.raw, ne v
// error.message – tvářit se to jako limit účtu a navrhovat klíče by byla špatná rada (kilo je bez klíče, pool je sdílený).
const kilo = JSON.stringify({ error: { message: 'Provider returned error', code: 429, metadata: { raw: 'google/gemma-4-31b-it:free is temporarily rate-limited upstream. Please retry shortly, or add your own provider key to use your own limits: https://openrouter.ai/workspaces/default/byok', provider_name: 'Google AI Studio', limit_source: 'upstream_provider_shared_pool' } } });
const u429 = JSON.parse(friendlyNoQuota(429, kilo, 'zdarma-max', 0, t));
assert.match(u429.error.message, /sdílený zdroj/, '429 upstream → česká hláška o dočasném limitu sdíleného zdroje');
assert.strictEqual(u429.error.type, 'czek_provider_upstream');
assert.ok(!/Nastavení krok za krokem/.test(u429.error.message), 'upstream limit ≠ kvóta účtu → nenavrhovat klíče');
assert.ok(!/vyčerpaný limit/.test(u429.error.message), 'nejde o vyčerpaný limit');
assert.match(u429.error.original, /rate-limited upstream/, 'detail z metadata.raw se zachová v original');

// 403 placený API účet (NewAPI/Venus, včetně fullwidth ＄): nesmí se tvářit jako „free modely“
const paid403Raw = JSON.stringify({ error: { message: '[openai-compatible-chat-x/claude-opus-5-6] [403]: token quota is not enough, token remain quota: \uFF040.656774, need quota: \uFF041.385352' } });
const p403 = JSON.parse(friendlyNoQuota(403, paid403Raw, 'claude-opus-5-6', 1, t));
assert.strictEqual(p403.error.type, 'czek_paid_balance');
assert.strictEqual(p403.error.code, 403);
assert.strictEqual(p403.error.remaining, 0.656774);
assert.strictEqual(p403.error.needed, 1.385352);
assert.match(p403.error.message, /zůstatek|balance/i);
assert.ok(!/Nastavení krok za krokem|Step-by-step setup|free models/i.test(p403.error.message), '403 placený limit ≠ free modely');

// celá cesta: falešný OmniRoute vrací 429 na všechno
(async () => {
  const up = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => { res.writeHead(429, { 'content-type': 'application/json' }); res.end(cool); });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const target = `http://127.0.0.1:${up.address().port}`;
  const proxy = createRaceProxy({ target: () => target, candidates: () => ['m1', 'm2', 'm3'], n: () => 2, keyedCount: () => 0, graceMs: 50, firstOutputMs: 2000 });
  const url = await proxy.listen(0);
  const body = JSON.stringify({ model: 'zdarma-max', stream: true, messages: [{ role: 'user', content: 'ahoj' }], tools: [{ type: 'function', function: { name: 'read', parameters: { type: 'object' } } }] });
  const r = await fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  const j = await r.json();
  assert.strictEqual(r.status, 429, 'status kept (OpenCode/guard still see a rate limit)');
  assert.match(j.error.message, /Nastavení krok za krokem/);
  assert.match(j.error.message, /celá třída/);
  // dotaz mimo chat (např. /v1/models) jde dál beze změny
  const m = await fetch(url + '/v1/models');
  assert.strictEqual(m.status, 429);
  assert.match(await m.text(), /cooling down/);
  // Windows: `process.exit()` během zavírání socketů spadl na libuv asertaci (UV_HANDLE_CLOSING) → test hlásil
  // 127 až po „OK“. Zavřít spojení a nechat proces dojet (undici pustí keep-alive sockety sám).
  up.closeAllConnections?.();
  await proxy.close();
  up.close();

  // IT 92/93 celá cesta s falešným poskytovatelem: 402 „Insufficient credits“ na všechno → všichni závodníci
  // 72 h ven z závodu s důvodem „došly kredity poskytovatele“ (dřív generických 60 s → mrtvý model znovu každou minutu).
  const CRED_BODY = JSON.stringify({ error: { message: 'Insufficient credits' } });
  const up2 = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => { res.writeHead(402, { 'content-type': 'application/json' }); res.end(CRED_BODY); });
  });
  await new Promise((r) => up2.listen(0, '127.0.0.1', r));
  const target2 = `http://127.0.0.1:${up2.address().port}`;
  const proxy2 = createRaceProxy({ target: () => target2, candidates: () => ['m1', 'm2', 'm3'], n: () => 2, keyedCount: () => 0, graceMs: 50, firstOutputMs: 2000 });
  const url2 = await proxy2.listen(0);
  const r2 = await fetch(url2 + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  assert.strictEqual(r2.status, 402, '402 status zachován (OpenCode/guard vidí platební stav)');
  const T72 = 72 * 3600000;
  for (const m of ['m1', 'm2', 'm3']) {
    const c = proxy2.cool.get(m);
    assert.ok(c, `${m} v cool mapě (72 h pauza po 402)`);
    const left = c.until - Date.now();
    assert.ok(left > T72 - 60000 && left <= T72, `${m} pauza ~72 h (je ${Math.round(left / 3600000)} h)`);
    assert.strictEqual(c.why, 'došly kredity poskytovatele', `${m} důvod = došly kredity`);
  }
  up2.closeAllConnections?.();
  await proxy2.close();
  up2.close();
  { const f = require('../src/race').friendlyNoQuota, I = require('../src/i18n'), raw = (m) => JSON.stringify({ error: { message: `Unable to determine provider for model '${m}'. Use a provider/model prefix (e.g. openai/${m})` } });
    assert.match(JSON.parse(f(400, raw('zdarma-unfiltered'), 'zdarma-unfiltered', 1, I.t)).error.message, /Necenzurované modely teď žádná|None of the connected services/, 'prázdný tier Unfiltered → rada');
    assert.match(JSON.parse(f(400, raw('zdarma-mid'), 'zdarma-mid', 1, I.t)).error.message, /nemá žádný model|has no model/); assert.strictEqual(f(400, raw('nejaky-model'), 'nejaky-model', 1, I.t), null, 'cizí model beze změny'); }
  audit.pass = true;
  console.log('race-quota OK (hláška s průvodcem klíči, status 429/402 zachován, 402 → 72 h pauza kreditů, free-models-per-day ≠ kredity, jiné chyby beze změny)');
})().catch((e) => { audit.error = String((e && e.message) || e); console.error('race-quota FAILED:', e.message); process.exit(1); });
