// Nespolehlivý model (za posledních 30 min ≥ 6 pokusů a ≥ 25 % z nich bez odpovědi) jde za spolehlivé, ale před
// modely s vyčerpaným limitem a pomalé. Živě 14. 11. (tier Unlimited): GLM 4.7 Flash první v 85 ze 105 kroků
// s úspěšností 63 % (529 přetížení, visení 45 s, 429) → na krok odpovídalo 6 různých modelů.
'use strict';
const assert = require('assert');
const { OmniRoute } = require('../src/omniroute');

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
const audit = { at: new Date().toISOString(), test: 'omni-flaky', pass: false };
const t0 = Date.now();
// IT 96: sync selhání (uncaught exception, např. assert) se zapíše do archivu jako text – dřív v archivu
// zůstal jen „test neskončil success markerem (exit code 1)" bez textu assertionu (podnět soudce IT 93).
// Stack dál míří na stderr (synchroní zápis na fd 2, ať process.exit(1) nesrazí output v rourě), exit code 1 platí.
process.on('uncaughtException', (e) => { if (!audit.pass && !audit.error) audit.error = String((e && e.message) || e).slice(0, 400); try { fs.writeSync(2, (e && e.stack ? e.stack : String(e)) + '\n'); } catch {} process.exit(1); });
process.on('exit', (code) => { audit.ms = Date.now() - t0; if (!audit.pass && !audit.error) audit.error = `test neskončil success markerem (exit code ${code})`; archiveRun('omni-flaky', audit); });

const base = [
  { ref: 'zai/glm-4.7-flash', provider: 'zai', id: 'glm-4.7-flash' },
  { ref: 'zai/glm-4.5-flash', provider: 'zai', id: 'glm-4.5-flash' },
  { ref: 'z-kilo/nemotron', provider: 'kilo', id: 'nemotron' },
  { ref: 'openrouter/nemotron:free', provider: 'openrouter', id: 'nemotron:free' },
];
const mk = () => {
  const o = new OmniRoute({ dataDir: 'x' });
  o.nodeToProvider = new Map([['zai', 'zai'], ['n-kilo', 'kilo'], ['openrouter', 'openrouter']]);
  o.baseLists = new Map([['zdarma-unlimited', base]]);
  return o;
};
const now = Date.now();
let seq = 0;
const row = (provider, model, status, minAgo, duration = 6000) => ({ id: 'r' + (seq++), timestamp: new Date(now - minAgo * 60000).toISOString(), provider, model, status, duration, path: '/chat/completions' });
const order = async (rows) => { const o = mk(); o.api = async () => rows; await o.loadSpeed(); return { o, order: o.arrange(base).map((x) => x.ref) }; };

(async () => {
  // 1) GLM 4.7: 10 pokusů za 20 min, 6× 200, 2× 529, 2× visel (499 po 45 s) = 40 % bez odpovědi → nespolehlivý
  const glm47 = [...[1, 3, 5, 7, 9, 11].map((m) => row('zai', 'glm-4.7-flash', 200, m)), row('zai', 'glm-4.7-flash', 529, 2, 500), row('zai', 'glm-4.7-flash', 529, 6, 500),
    row('zai', 'glm-4.7-flash', 499, 4, 45000), row('zai', 'glm-4.7-flash', 499, 18, 45000)];
  const good = [...[1, 2, 3, 4, 5, 6, 7].map((m) => row('zai', 'glm-4.5-flash', 200, m, 13000)), ...[1, 2, 3].map((m) => row('n-kilo', 'nemotron', 200, m, 4000))];
  let r = await order([...glm47, ...good]);
  assert.deepStrictEqual([...r.o.flaky], ['zai/glm-4.7-flash']);
  assert.deepStrictEqual(r.order, ['zai/glm-4.5-flash', 'z-kilo/nemotron', 'openrouter/nemotron:free', 'zai/glm-4.7-flash'], r.order.join(','));
  assert.strictEqual(r.o.deadModels.size, 0, '2 visení s úspěchem mezi nimi = ne mrtvý');

  // 1b) jeden dotaz = jeden výsledek (řádky z 25. 12. 2026): OmniRoute píše i vnitřní pokusy a souhrn, dotaz 503+503+503
  // je jedna chyba a 503+200 úspěch. Bez correlationId (starší OmniRoute) se počítá po řádcích jako dřív.
  const call = (id, m, ...st) => st.map((s, i) => ({ ...row('zai', 'glm-4.7-flash', s, m + (st.length - i) / 100, s === 200 ? 4000 : 800), ...(id ? { correlationId: id } : {}) }));
  const day = (id) => [...Array.from({ length: 10 }, (_, i) => call(id && 'ok' + i, i + 1, 200)).flat(), ...call(id && 'a', 3, 503, 200), ...call(id && 'b', 4, 503, 200), ...call(id && 'c', 5, 503, 503, 503)];
  r = await order(day('x')); assert.deepStrictEqual([...r.o.flaky], [], '1 neúspěšný dotaz ze 13 není nespolehlivý model'); assert.strictEqual(r.order[0], 'zai/glm-4.7-flash');
  r = await order(day('')); assert.deepStrictEqual([...r.o.flaky], ['zai/glm-4.7-flash'], 'bez correlationId po řádcích (5 ze 17)');
  r = await order([...call('d', 2, 503, 503, 503), ...[4, 5, 6].map((m) => call('e' + m, m, 200)).flat()]); assert.strictEqual(r.o.flaky.size + r.o.slow.size, 0, 'jeden neúspěch ve 3 řádcích neudělá z modelu pomalý');
  r = await order([...Array.from({ length: 6 }, (_, i) => call('f' + i, i + 1, 200)).flat(), ...Array.from({ length: 4 }, (_, i) => call('g' + i, i + 1, 503, 503)).flat()]); assert.deepStrictEqual([...r.o.flaky], ['zai/glm-4.7-flash'], '4 neúspěšné dotazy z 10 dál rozhodují');

  // 2) málo pokusů (5) → zůstává v čele; 1 chyba z 10 (10 %) → taky
  r = await order([...glm47.slice(0, 3), row('zai', 'glm-4.7-flash', 529, 2, 500), row('zai', 'glm-4.7-flash', 529, 6, 500)]);
  assert.strictEqual(r.o.flaky.size, 0, 'pod 6 pokusů se nerozhoduje');
  r = await order([...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((m) => row('zai', 'glm-4.7-flash', 200, m)), row('zai', 'glm-4.7-flash', 529, 10, 500)]);
  assert.strictEqual(r.o.flaky.size, 0, '10 % chyb je v pořádku');
  assert.strictEqual(r.order[0], 'zai/glm-4.7-flash');

  // 3) chyby dotazu (400/413) a rozpracované řádky (stav 0) se nepočítají
  r = await order([...[1, 2, 3, 4, 5, 6].map((m) => row('zai', 'glm-4.7-flash', 200, m)), ...[1, 2, 3].map((m) => row('zai', 'glm-4.7-flash', 413, m, 200)), ...[1, 2, 3].map((m) => row('zai', 'glm-4.7-flash', 0, m, 0))]);
  assert.strictEqual(r.o.flaky.size, 0, '413 a stav 0 nejsou chyba modelu');

  // 4) po 30 minutách bez dalších chyb se vrací do čela (zkusí se znovu)
  r = await order(glm47.map((x) => ({ ...x, timestamp: new Date(Date.parse(x.timestamp) - 31 * 60000).toISOString() })));
  assert.strictEqual(r.o.flaky.size, 0);
  assert.strictEqual(r.order[0], 'zai/glm-4.7-flash');

  // 5) většina 429 = „limit“ (ne nespolehlivý), pořadí: spolehlivé → nespolehlivé → limit
  const limited = [1, 2, 3, 4, 5, 6, 7, 8].map((m) => row('openrouter', 'nemotron:free', 429, m, 300));
  r = await order([...glm47, ...good, ...limited]);
  assert.deepStrictEqual([...r.o.limited], ['openrouter/nemotron:free']);
  assert.deepStrictEqual(r.order, ['zai/glm-4.5-flash', 'z-kilo/nemotron', 'zai/glm-4.7-flash', 'openrouter/nemotron:free'], r.order.join(','));
  // 6) jen selhání a žádná odpověď → odsunutý hned po prvním (15. 11.: GLM 4.7 Flash 529 a tři poskytovatelé
  //    Nemotronu 503/504 zůstali v čele do pravidelného přepočtu, první dotazy relace ztratily 84 a 126 s)
  r = await order([row('zai', 'glm-4.7-flash', 529, 1, 500)]);
  assert.deepStrictEqual([...r.o.flaky], ['zai/glm-4.7-flash']);
  assert.deepStrictEqual(r.order, ['zai/glm-4.5-flash', 'z-kilo/nemotron', 'openrouter/nemotron:free', 'zai/glm-4.7-flash'], r.order.join(','));
  // jedno selhání, ale i odpověď → zůstává (rozhoduje až podíl z ≥ 6 pokusů)
  r = await order([row('zai', 'glm-4.7-flash', 529, 2, 500), row('zai', 'glm-4.7-flash', 200, 1)]);
  assert.strictEqual(r.o.flaky.size, 0);
  // stejný model pod dvěma jmény upstreamu (Kilo vrací „nemotron“ i „nemotron:free“) se sčítá dohromady
  const o2 = mk();
  o2.baseLists = new Map([['zdarma-unlimited', [{ ref: 'z-kilo/nvidia/nemotron:free', provider: 'kilo', id: 'nvidia/nemotron:free' }]]]);
  o2.api = async () => [row('n-kilo', 'nvidia/nemotron', 200, 2, 3000), row('n-kilo', 'nvidia/nemotron:free', 429, 1, 300)];
  await o2.loadSpeed();
  assert.strictEqual(o2.flaky.size, 0, 'úspěch pod jedním jménem a 429 pod druhým = ne jen selhání');
  audit.pass = true;
  console.log('omni-flaky OK');
})().catch((e) => { audit.error = String((e && e.message) || e); console.error(e); process.exit(1); });
