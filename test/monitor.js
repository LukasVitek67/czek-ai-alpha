// Monitor (src/monitor.js): z volání OmniRoute, úplného záznamu volání, stavu závodu a OmniRoute, událostí relací
// OpenCode a logu guardu složí stav modelů (funguje / mrtvý / limit / nespolehlivý / pomalý / pauza / odsunutý,
// úspěšnost, medián, čas do první odpovědi, tokeny/s) a upozornění (OmniRoute neběží, většina pokusů selhává, model
// opakovaně selhává, dlouhý krok, záloha závodu, zmlklý vítěz, relace opakuje / chyba / stojí, zásahy guardu).
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Monitor, alertText, buildComponents } = require('../src/monitor');

const now = Date.now();
const ago = (min) => new Date(now - min * 60000).toISOString();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-monitor-'));
const m = new Monitor({ logDir: () => dir });

// falešné OmniRoute: combo se třemi modely, stav modelů
const omniEngine = {
  baseLists: new Map([['zdarma-max', [
    { ref: 'z-kilo/nemotron:free', provider: 'kilo', id: 'nemotron:free' },
    { ref: 'gemini/gemini-3-flash', provider: 'gemini', id: 'gemini-3-flash' },
    { ref: 'nvidia/kimi-k3.1-pro', provider: 'nvidia', id: 'kimi-k3.1-pro' },
    { ref: 'huggingface/x', provider: 'huggingface', id: 'x' },
    // modely jen se stavem z historie volání, bez volání za poslední hodinu (okno řádků monitoru je 1 h,
    // okno 429 limitu 2 h, okno mrtvých 6 h) – tabulka je musí přesto vidět (nález IT 77)
    { ref: 'kilo/codestral', provider: 'kilo', id: 'codestral' },
    { ref: 'gemini/gemini-2.5-pro', provider: 'gemini', id: 'gemini-2.5-pro' },
    { ref: 'zai/glm-4.7-flash', provider: 'zai', id: 'glm-4.7-flash' },
  ]]]),
  nodeToProvider: new Map([['n-kilo', 'kilo']]),
  deadProviders: new Set(['huggingface']), deadModels: new Set(['zai/glm-4.7-flash']), limited: new Set(['gemini/gemini-3-flash', 'kilo/codestral']), flaky: new Set(['gemini/gemini-2.5-pro']), slow: new Set(['nvidia/kimi-k3.1-pro']),
};
let id = 0;
const row = (requested, status, min, duration = 3000, error = '') => ({ id: 'r' + (++id), timestamp: ago(min), provider: 'p', model: requested.split('/').pop(), requestedModel: requested, status, duration, error, path: '/v1/chat/completions' });
m.addOmniRows([
  ...[1, 2, 3, 4, 5, 6].map((x) => row('z-kilo/nemotron:free', 200, x, 2500)),
  row('z-kilo/nemotron:free', 499, 1, 900), // poražený v závodě – ne selhání
  ...[1, 2, 3, 4].map((x) => row('gemini/gemini-3-flash', 429, x, 200, 'All credentials cooling down')),
  row('nvidia/kimi-k3.1-pro', 499, 2, 45000), // visel do limitu – selhání
  { id: 'tk1', timestamp: ago(1), provider: 'p', model: 'claude-opus-5-6', requestedModel: 'z-venus/claude-opus-5-6', status: 200, duration: 2000, path: '/v1/chat/completions', tokens: { in: 1000, out: 250, cacheRead: 9000, cacheWrite: 500 } },
  row('huggingface/x', 402, 70), // starší než hodina – v tabulce ne
  { id: 'sync', timestamp: ago(1), model: 'model-sync', status: 200 }, // interní – ven
  { id: 'ctest', timestamp: ago(1), provider: 'zai', model: 'connection-test', requestedModel: null, status: 500, path: '/v1/chat/completions' }, // test připojení bez requestedModel – ven
  { id: 'old', timestamp: ago(200), requestedModel: 'z-kilo/nemotron:free', status: 200 }, // > 2 h – zahozeno
]);
assert.ok(!m.omniRows.has('old') && !m.omniRows.has('sync') && !m.omniRows.has('ctest'));

// úplný záznam volání (souhrny z src/callLog.js)
const calls = [
  { id: 'c1', t: now - 60000, kind: 'agent', combo: 'zdarma-max', model: 'z-kilo/nemotron:free', ttftMs: 2100, totalMs: 6000, outTokens: 300, tokPerS: 77, finish: 'tool_calls', tools: ['edit'], race: { n: 3, winner: 'z-kilo/nemotron:free', rank: 0, fallback: false, stalled: false, failed: [] } },
  { id: 'c2', t: now - 50000, kind: 'agent', combo: 'zdarma-max', model: 'z-kilo/nemotron:free', ttftMs: 2900, totalMs: 150000, outTokens: 9000, tokPerS: 61, finish: 'stop', tools: [], race: { n: 3, winner: 'z-kilo/nemotron:free', rank: 0 } },
  { id: 'c3', t: now - 40000, kind: 'agent', combo: 'zdarma-max', model: 'zdarma-max', ttftMs: 9000, totalMs: 20000, tools: [], race: { n: 3, winner: null, fallback: true } },
  { id: 'c4', t: now - 30000, kind: 'agent', combo: 'zdarma-max', model: 'nvidia/kimi-k3.1-pro', ttftMs: 1000, totalMs: 91000, tools: [], error: 'czek-ai: model přestal odpovídat', race: { n: 3, winner: 'nvidia/kimi-k3.1-pro', stalled: true } },
  { id: 'c5', t: now - 20000, kind: 'bez nástrojů', combo: 'zdarma-low', model: 'zdarma-low', error: 'zrušeno klientem (OpenCode)', tools: [] },
];

// události relací OpenCode
const ev = (type, properties, directory = 'C:\\proj') => ({ directory, payload: { type, properties } });
m.onOcEvent(ev('session.status', { sessionID: 's1', status: { type: 'busy' } }), now - 600000);
m.onOcEvent(ev('message.part.updated', { part: { id: 'p1', sessionID: 's1', type: 'step-finish', tokens: { input: 40000, output: 300 } } }), now - 420000);
m.onOcEvent(ev('message.part.updated', { part: { id: 'p1', sessionID: 's1', type: 'step-finish', tokens: { input: 40000, output: 300 } } }), now - 420000); // stejný díl znovu
m.onOcEvent(ev('message.updated', { info: { id: 'm1', sessionID: 's1', role: 'assistant', providerID: 'opencode-omniroute', modelID: 'zdarma-max' } }), now - 420000);
m.onOcEvent(ev('session.status', { sessionID: 's2', status: { type: 'retry', attempt: 2, message: 'Rate limit exceeded' } }));
m.onOcEvent(ev('session.error', { sessionID: 's3', error: { name: 'UnknownError', data: { message: 'stream_stalled' } } }));
const s1 = m.sessions.get('s1');
assert.strictEqual(s1.steps, 1, 'krok se počítá jednou');
assert.strictEqual(s1.tokensIn, 40000);
assert.strictEqual(s1.dir, 'C:\\proj');

// log guardu (czek-guard v OpenCode)
fs.writeFileSync(path.join(dir, 'guard.jsonl'), [
  { t: ago(1), kind: 'retry-abort', msg: 'relace s2: pokus 3 – zastavuji', session: 's2' },
  { t: ago(2), kind: 'note', msg: 'běžná poznámka' },
  { t: ago(3), kind: 'continue', msg: 'projekt nejde přeložit → pokračování', why: 'broken', session: 's1' },
].map((x) => JSON.stringify(x)).join('\n') + '\n');

// IT 89: pauza závodu nese vedle doby i důvod vypadnutí (cool { until, why }) – monitor ho musí ukázat
const coolMap = new Map([['gemini/gemini-3-flash', { until: now + 60000, why: 'limit poskytovatele' }]]);
const lagMap = new Map([['nvidia/kimi-k3.1-pro', { n: 0, until: now + 300000 }]]);
const x = {
  version: '0.15.22',
  omni: { ready: false, starting: false, error: 'port obsazený' },
  omniEngine,
  opencode: { url: 'http://127.0.0.1:4096/', running: true, expected: true },
  race: { url: 'http://127.0.0.1:20139', n: 3, stats: { races: 10, fallbacks: 1, stalls: 1, lastMs: [2000, 3000], won: { 'z-kilo/nemotron:free': 9 } }, cool: coolMap, lag: lagMap, active: [{ id: 'a1', combo: 'zdarma-max', kind: 'agent', ms: 1200, runners: [] }] },
  fullLog: { on: true, file: 'x.jsonl' }, callLog: { on: true, todayBytes: 123456, dir: 'calls' },
  calls, keyHealth: { at: now, items: [{ provider: 'ovh', ok: false }, { provider: 'zai', ok: true }] }, diskFree: 1.5 * 1024 ** 3,
};
const snap = m.snapshot(x, now);
assert.strictEqual(snap.usage.tokensIn, 1000, 'reads r.tokens.in from OmniRoute');
assert.strictEqual(snap.usage.tokensOut, 250, 'reads r.tokens.out from OmniRoute');
assert.strictEqual(snap.usage.cacheRead, 9000, 'reads r.tokens.cacheRead from OmniRoute');
assert.strictEqual(snap.usage.cacheWrite, 500, 'reads r.tokens.cacheWrite from OmniRoute');
assert.strictEqual(snap.usage.cacheHitPct, 90, 'computes cacheHitPct');

// modely
const mod = (ref) => snap.models.find((y) => y.model === ref);
const kilo = mod('z-kilo/nemotron:free');
assert.deepStrictEqual(kilo.states, [], 'Nemotron funguje');
assert.strictEqual(kilo.calls, 7); assert.strictEqual(kilo.ok, 6); assert.strictEqual(kilo.aborted, 1); assert.strictEqual(kilo.okPct, 100, 'zrušení poražení se do úspěšnosti nepočítají');
assert.strictEqual(kilo.medianMs, 2500); assert.strictEqual(kilo.ttftMs, 2100); assert.strictEqual(kilo.tokPerS, 61); assert.strictEqual(kilo.winsTotal, 9);
const gem = mod('gemini/gemini-3-flash');
assert.deepStrictEqual(gem.states, ['limited', 'cooling']); assert.strictEqual(gem.okPct, 0); assert.strictEqual(gem.lastErr.status, 429);
assert.strictEqual(gem.coolUntil, now + 60000); assert.strictEqual(gem.coolWhy, 'limit poskytovatele', 'důvod pauzy závodu musí být v monitoru vidět (IT 89)');
assert.deepStrictEqual(mod('nvidia/kimi-k3.1-pro').states, ['slow', 'lagging']);
assert.strictEqual(mod('nvidia/kimi-k3.1-pro').fail, 1, 'visení 45 s je selhání');
const hf = mod('huggingface/x');
assert.ok(hf, 'mrtvý poskytovatel má řádek i bez čerstvých volání (402 byl před 70 min, okno mrtvých je 6 h)');
assert.deepStrictEqual(hf.states, ['dead'], 'mrtvý poskytovatel → stav dead');
assert.strictEqual(hf.calls, 0, 'volání starší než hodina se do řádku nepočítá');
// stavy z historie volání s delším oknem než řádky monitoru (1 h): limit 429 2 h, mrtví 6 h, nespolehlivý 30 min.
// Model, o který appka combos přesunula jen z tohoto důvodu, v tabulce nesmí úplně zmizet (nález IT 77).
const cod = mod('kilo/codestral');
assert.ok(cod && cod.states.includes('limited'), 'model v limitu bez volání za poslední hodinu má řádek se stavem limited');
assert.strictEqual(cod?.calls, 0, 'řádek z limitu bez volání');
const fl = mod('gemini/gemini-2.5-pro');
assert.ok(fl && fl.states.includes('flaky'), 'nespolehlivý model bez volání za poslední hodinu má řádek se stavem flaky');
const glm = mod('zai/glm-4.7-flash');
assert.ok(glm && glm.states.includes('dead'), 'mrtvý model (deadModels) bez volání za poslední hodinu má řádek se stavem dead');
assert.strictEqual(snap.models[0].model, 'z-kilo/nemotron:free', 'řazeno podle počtu pokusů');

// součásti
const comp = (cid) => snap.components.find((c) => c.id === cid);
assert.strictEqual(comp('omniroute').state, 'down');
assert.strictEqual(comp('race').state, 'ok'); assert.strictEqual(comp('race').detail.firstMs, 2000);
assert.strictEqual(comp('keys').state, 'warn');
assert.strictEqual(comp('disk').state, 'warn');
assert.strictEqual(snap.active.length, 1);

// upozornění
const codes = snap.alerts.map((a) => a.code);
for (const c of ['omniDown', 'badKeys', 'disk', 'modelFails', 'slowCall', 'fallback', 'stalled', 'retry', 'sessionError', 'stuck', 'guard_retryabort', 'guardContinue']) assert.ok(codes.includes(c), 'chybí upozornění ' + c + ': ' + codes.join(','));
assert.ok(!codes.includes('callError') || !snap.alerts.some((a) => a.code === 'callError' && /zrušeno klientem/.test(a.params.error)), 'zrušení klientem není chyba');
assert.ok(!snap.alerts.some((a) => a.code === 'modelFails' && a.params.model.includes('nemotron')), 'Nemotron bez upozornění');
assert.strictEqual(snap.alerts[0].level, 'error', 'chyby první');
assert.strictEqual(snap.ok, false);
assert.ok(!snap.guard.some((g) => g.kind === 'note'), 'běžné poznámky guardu ne');
// většina pokusů selhává
const m2 = new Monitor({});
m2.addOmniRows([1, 2, 3, 4, 5].map((k) => row('gemini/gemini-3-flash', 503, k)).concat([row('z-kilo/nemotron:free', 200, 1)]));
assert.ok(m2.snapshot({ omni: { ready: true }, opencode: { running: true } }, now).alerts.some((a) => a.code === 'mostFail' && a.params.bad === 5 && a.params.all === 6));

// jeden dotaz se stejným correlationId (2 vnitřní pokusy + souhrn) = 1 selhání, ne 3 (žádný falešný mostFail „3 z 5“)
// a 499 Client disconnected po 35 s = zrušeno klientem (aborted), ne selhání modelu
const mCorr = new Monitor({});
mCorr.addOmniRows([
  ...[1, 2, 3].map((k) => ({ ...row('gemini/gemini-3-flash', 503, 1, 400, 'high demand'), id: 'corr-' + k, correlationId: 'req-same-1' })),
  ...[1, 2, 3, 4].map((k) => row('z-kilo/nemotron:free', 200, k, 1800)),
  { ...row('z-kilo/nemotron:free', 499, 1, 35000, 'Client disconnected: request_signal_aborted'), id: 'disc-35s' },
]);
const snapCorr = mCorr.snapshot({ omni: { ready: true }, opencode: { running: true } }, now);
assert.ok(!snapCorr.alerts.some((a) => a.code === 'mostFail' || a.code === 'modelFails'), '1 selhaný dotaz se 3 řádky correlationId nesmí vyvolat mostFail ani modelFails');
assert.strictEqual(snapCorr.models.find((y) => y.model === 'gemini/gemini-3-flash')?.fail, 1, 'correlationId se počítá jako 1 selhání');
assert.strictEqual(snapCorr.models.find((y) => y.model === 'z-kilo/nemotron:free')?.aborted, 1, 'Client disconnected po 35 s je aborted, ne fail');
assert.strictEqual(snapCorr.models.find((y) => y.model === 'z-kilo/nemotron:free')?.fail, 0);

// řádky bez requestedModel: id uzlu OmniRoute v upozornění → skutečný poskytovatel (stejné mapování jako tabulka modelů)
const m3 = new Monitor({});
m3.addOmniRows([1, 2, 3].map((k) => ({ id: 'n' + k, timestamp: ago(k), provider: 'n-kilo', model: 'nemotron:free', status: 503, duration: 500, error: 'upstream', path: '/v1/chat/completions' })));
const snap3 = m3.snapshot({ omni: { ready: true }, opencode: { running: true }, omniEngine: { nodeToProvider: new Map([['n-kilo', 'kilo']]) } }, now);
const mf3 = snap3.alerts.find((a) => a.code === 'modelFails');
assert.ok(mf3, 'modelFails na řádcích bez requestedModel');
assert.strictEqual(mf3.params.model, 'kilo/nemotron:free', 'upozornění používá skutečného poskytovatele, ne id uzlu OmniRoute');
assert.ok(snap3.models.some((y) => y.model === mf3.params.model), 'upozornění sedí na řádek v tabulce modelů');

// změny upozornění pro úplný log: poprvé všechna nová, podruhé nic, po zmizení „skončilo“
let ch = m.alertChanges(snap.alerts, now);
assert.strictEqual(ch.added.length, snap.alerts.length);
ch = m.alertChanges(snap.alerts, now);
assert.strictEqual(ch.added.length + ch.ended.length, 0);
ch = m.alertChanges(snap.alerts.filter((a) => a.code !== 'omniDown'), now);
assert.deepStrictEqual(ch.ended, ['omniDown']);
assert.match(alertText(snap.alerts.find((a) => a.code === 'modelFails')), /gemini\/gemini-3-flash: 4 selhání za 10 min \(poslední 429/);

// vše v pořádku: bez upozornění
const ok = new Monitor({}).snapshot({ omni: { ready: true, url: 'u', providers: 3, combos: 6 }, opencode: { running: true, expected: true }, race: { url: 'r', n: 3, stats: {} }, fullLog: { on: true }, callLog: { on: true }, keyHealth: { at: now, items: [{ ok: true }] }, diskFree: 50 * 1024 ** 3 }, now);
assert.deepStrictEqual(ok.alerts, []);
assert.strictEqual(ok.ok, true);

// Pauza z kontroly čela s řadou eskalace (IT 63): monitor musí ukázat důvod v tabulce modelů i v omniPaused
// upozornění – soudce IT 62 chtěl kontrolu pauz „kontrola čela (529)“; řada (2 h / 12 h) je teď v důvodu.
const m4 = new Monitor({});
const omni4 = { ...omniEngine, paused: new Map([['kilo/nemotron:free', { ref: 'z-kilo/nemotron:free', until: now + 12 * 3600000, reason: 'kontrola čela (529, 3. po sobě)', since: now - 3600000, failures: 0, reprobeAt: null }]]) };
const snap4 = m4.snapshot({ omni: { ready: true, url: 'u', providers: 3, combos: 6 }, opencode: { running: true, expected: true }, omniEngine: omni4 }, now);
const pm = snap4.models.find((y) => y.model === 'z-kilo/nemotron:free');
assert.ok(pm && pm.states.includes('paused'), 'model v 12h pauze má stav paused');
assert.strictEqual(pm.pausedReason, 'kontrola čela (529, 3. po sobě)', 'monitor bere důvod pauzy s řadou');
const ap = snap4.alerts.find((a) => a.code === 'omniPaused' && a.params.model === 'z-kilo/nemotron:free');
assert.ok(ap, 'omniPaused upozornění pro pauzu z kontroly čela');
assert.match(alertText(ap), /kontrola čela \(529, 3\. po sobě\)/, 'text upozornění nese řadu eskalace');

// IT 88: race.js pauzuje při účtovém 429 (free-models-per-day) celou třídu openrouter :free do 00:00 UTC
// (coolClass). Modely třídy pak nemají volání a nejsou ani v pauze OmniRoute → bez vlastního zdroje řádků z
// tabulky zmizí (poučení IT 74/77). Monitor je musí ukázat (state classPaused + alert raceClassPaused) a po
// vypršení pauzy třídy mají z tabulky i alertu zmizet.
const m5 = new Monitor({});
const omni5 = { ...omniEngine, baseLists: new Map([['zdarma-max', [
  { ref: 'openrouter/google/gemma-4-31b-it:free', provider: 'openrouter', id: 'google/gemma-4-31b-it:free' },
  { ref: 'openrouter/meta-llama/llama-3.3-70b', provider: 'openrouter', id: 'meta-llama/llama-3.3-70b' },
]]]) };
const raceX = (coolClass) => ({ omni: { ready: true }, opencode: { running: true }, omniEngine: omni5, race: { url: 'r', n: 3, stats: {}, cool: new Map(), lag: new Map(), coolClass } });
const snap5 = m5.snapshot(raceX(new Map([['openrouter:free', now + 6 * 3600000]])), now);
const g5 = snap5.models.find((y) => y.model === 'openrouter/google/gemma-4-31b-it:free');
assert.ok(g5, 'model třídy openrouter :free v pauze závodu má řádek i bez volání za poslední hodinu');
assert.ok(g5.states.includes('classPaused'), 'state classPaused pro pauzu třídy z coolClass');
assert.strictEqual(g5.classUntil, now + 6 * 3600000, 'classUntil nese konec pauzy třídy');
const a5 = snap5.alerts.find((a) => a.code === 'raceClassPaused' && a.params.model === 'openrouter/google/gemma-4-31b-it:free');
assert.ok(a5, 'raceClassPaused alert pro pauzu třídy delší než 10 min');
assert.match(alertText(a5), /denní free kvóta/, 'text upozornění zmiňuje denní free kvótu účtu');
assert.ok(!snap5.alerts.some((a) => a.code === 'omniPaused' && a.params.model === 'openrouter/google/gemma-4-31b-it:free'), 'pauza třídy z závodu není pauza OmniRoute');
assert.ok(!snap5.models.some((y) => y.model === 'openrouter/meta-llama/llama-3.3-70b'), 'openrouter modely mimo :free třídou pauzy dotčené nejsou');
const snap5b = m5.snapshot(raceX(new Map([['openrouter:free', now - 1000]])), now);
assert.ok(!snap5b.models.some((y) => y.model === 'openrouter/google/gemma-4-31b-it:free'), 'vypršelá pauza třídy řádek nevytvoří');
assert.ok(!snap5b.alerts.some((a) => a.code === 'raceClassPaused'), 'vypršelá pauza třídy alert nevytvoří');

// Web AI (fáze 4): součást v Monitoru. Výchozí stav VYPNUTÉ → stav „off" a žádný provoz/alert. Zapnuto + služba
// v pořádku → „ok". Zapnuto + služba s problém (limit / zastaralé výběry / přihlášení / CAPTCHA) → „warn" + alert.
const m6 = new Monitor({});
const webaiOff = m6.snapshot({ omni: { ready: true }, opencode: { running: true }, webai: { enabled: false } }, now);
const wOff = webaiOff.components.find((c) => c.id === 'webai');
assert.ok(wOff && wOff.state === 'off' && wOff.ok, 'Web AI vypnuto (výchozí) = součást off, ok');
assert.ok(!webaiOff.alerts.some((a) => a.code === 'webaiAttention'), 'vypnuté Web AI nevytváří upozornění');
const webaiOk = m6.snapshot({ omni: { ready: true }, opencode: { running: true }, webai: { enabled: true, services: [{ id: 'deepseek', name: 'DeepSeek', status: 'ok', ms: 8000, st: { attempts: 3, ok: 2 } }, { id: 'kimi', name: 'Kimi', status: 'ok', ms: 5000, st: { attempts: 1, ok: 1 } }] } }, now);
const wOk = webaiOk.components.find((c) => c.id === 'webai');
assert.ok(wOk && wOk.state === 'ok', 'Web AI zapnuto, služba v pořádku = součást ok');
assert.ok(!webaiOk.alerts.some((a) => a.code === 'webaiAttention'), 'Web AI v pořádku nevytváří upozornění');
// Success-rate (fáze 4): pokusy/úspěchy ze statistik control → součet pro renderer („úspěšnost 3/4").
assert.strictEqual(wOk.detail.calls, 4, 'Monitor sečte pokusy Web AI přes služby (success-rate)');
assert.strictEqual(wOk.detail.ok, 3, 'Monitor sečte úspěchy Web AI přes služby');
const webaiNoSt = m6.snapshot({ omni: { ready: true }, opencode: { running: true }, webai: { enabled: true, services: [{ id: 'deepseek', name: 'DeepSeek', status: 'ok', ms: 8000 }] } }, now);
assert.strictEqual(webaiNoSt.components.find((c) => c.id === 'webai').detail.calls, 0, 'služba bez statistik = 0 pokusů (renderer success-rate nezobrazí)');
const webaiWarn = m6.snapshot({ omni: { ready: true }, opencode: { running: true }, webai: { enabled: true, services: [{ id: 'deepseek', name: 'DeepSeek chat', status: 'stale-selectors', ms: 1200 }, { id: 'kimi', name: 'Kimi', status: 'limit' }] } }, now);
const wWarn = webaiWarn.components.find((c) => c.id === 'webai');
assert.ok(wWarn && wWarn.state === 'warn' && !wWarn.ok, 'Web AI se problémovou službou = součást warn');
const aw = webaiWarn.alerts.find((a) => a.code === 'webaiAttention');
assert.ok(aw, 'Web AI s problémovou službou vytvoří upozornění webaiAttention');
assert.match(alertText(aw), /DeepSeek chat/, 'text upozornění jmenuje službu se zastaralými výběry');
assert.match(alertText(aw), /Kimi/, 'text upozornění jmenuje i službu v limitu');

// A concurrent append can split a line, even in the middle of a UTF-8 character.
const guardPath = path.join(dir, 'guard.jsonl');
const rowBytes = (msg) => Buffer.from(JSON.stringify({ t: ago(1), kind: 'continue', msg }) + '\n');
const complete = rowBytes('prefix');
const partial = rowBytes('p\u0159\u00edli\u0161');
const cut = partial.indexOf(Buffer.from('\u0159')) + 1;
const splitMonitor = new Monitor({ logDir: () => dir });
fs.writeFileSync(guardPath, Buffer.concat([complete, partial.subarray(0, cut)]));
splitMonitor.readGuard();
splitMonitor.readGuard();
assert.deepStrictEqual(splitMonitor.guard.map((e) => e.msg), ['prefix']);
fs.appendFileSync(guardPath, Buffer.concat([partial.subarray(cut), Buffer.from('not json\n'), rowBytes('next')]));
splitMonitor.readGuard();
splitMonitor.readGuard();
assert.deepStrictEqual(splitMonitor.guard.map((e) => e.msg), ['prefix', 'p\u0159\u00edli\u0161', 'next']);
fs.writeFileSync(guardPath, rowBytes('rotated'));
splitMonitor.readGuard();
assert.deepStrictEqual(splitMonitor.guard.map((e) => e.msg), ['prefix', 'p\u0159\u00edli\u0161', 'next', 'rotated']);

// stuck alert: návrat do relace po dlouhé pauze nesmí falešně hlásit zásek; visení hned v 1. kroku (bez lastStepAt) ano
{
  const ms = new Monitor({});
  ms.onOcEvent(ev('session.status', { sessionID: 'resumed', status: { type: 'busy' } }), now - 25 * 60000);
  ms.onOcEvent(ev('message.part.updated', { part: { id: 'p-old', sessionID: 'resumed', type: 'step-finish', tokens: { input: 10, output: 5 } } }), now - 20 * 60000);
  ms.onOcEvent(ev('session.status', { sessionID: 'resumed', status: { type: 'idle' } }), now - 20 * 60000);
  ms.onOcEvent(ev('session.status', { sessionID: 'resumed', status: { type: 'busy' } }), now - 10000);
  ms.onOcEvent(ev('session.status', { sessionID: 'first-hang', status: { type: 'busy' } }), now - 7 * 60000);
  const a = ms.snapshot({ omni: { ready: true }, opencode: { running: true } }, now).alerts;
  assert.ok(!a.some((x) => x.code === 'stuck' && x.params.session === 'resumed'), 'čerstvě pokračující relace po pauze není zaseklá');
  assert.ok(a.some((x) => x.code === 'stuck' && x.params.session === 'first-hang' && x.params.min === 7), 'visení hned v prvním kroku se nahlásí');
}

console.log(`monitor OK (${snap.models.length} modely se stavem a rychlostí, ${snap.alerts.length} upozornění ze 13 druhů, pauza z kontroly čela s řadou v tabulce i upozornění, pauza třídy openrouter :free z coolClass závodu v tabulce + alertu, relace, guard, změny pro log, Web AI součást off/ok/warn + alert)`);
