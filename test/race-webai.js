'use strict';
// Web AI jako závodní providery (použití 3, kolo 8+9; src/race.js + src/webai/control.js raceServices). Měří:
// textové kroky (bez nástrojů) jdou do závodu i s webai/<služba>; model vyhraje první a web AI se nevolá;
// modely vypadnou → web AI přebere (výsledek jako OpenAI SSE). Kroky s nástroji (kolo 9): web AI se účastní jen
// se striktním formátem – odpověď `TOOL: {json}` → tool_calls výsledek; špatný formát (text, špatné JSON,
// neznámý nástroj) = kandidát zahodit → záloha combo, služba BEZ pauzy. Výchozí VYPNUTO → nic se nemění;
// selhání služby → pauzy (login/CAPTCHA 30 min, limit do 00:00 UTC, blocked-secret/tool-format bez pauzy);
// bez uživatelského textu se služba nevolá; bez modelů závodí jen web AI. Falešný OmniRoute + stub
// o.webai (stejná smlouva jako control.js) – žádná síť ven, žádné Electron, žádné klíče.
const assert = require('assert');
const http = require('http');
const { createRaceProxy, lastUserText, nextUtcMidnight } = require('../src/race');

process.env.ZDARMA_RACE_TTFT = '0'; // pevné pořadí čela jako test/race.js (TTFTORD vypnuto)
process.env.ZDARMA_RACE_WEBAI_TOOLS = '1'; // kroky s nástroji: od 23. 12. vypnuté (test/race-scarce.js), tady se zkouší samotný převod
process.env.ZDARMA_RACE_WAVE2 = '0'; // selhání všech → rovnou combo (jinak by druhá vlna míchala hry)

const results = [];
const ok = (name, cond, info = '') => {
  results.push({ name, ok: !!cond });
  console.log((cond ? 'OK   ' : 'FAIL ') + name + (cond ? '' : '  ' + String(info).slice(0, 300)));
};

const GRACE = 300;
const sse = (o) => `data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`;
const role = { choices: [{ index: 0, delta: { role: 'assistant', content: '' } }] };
const text = (t) => ({ choices: [{ index: 0, delta: { content: t } }] });
const stop = { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] };

// Falešný OmniRoute – stejná mechanika jako test/race.js: chování podle modelu v těle dotazu
let behave = {};
const fake = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    const body = JSON.parse(raw || '{}');
    const b = behave[body.model] || { delay: 50 };
    let done = false;
    const timers = [];
    const later = (ms, fn) => timers.push(setTimeout(fn, ms));
    res.on('close', () => timers.forEach(clearTimeout));
    if (b.status) { later(b.delay || 0, () => { done = true; res.writeHead(b.status, { 'content-type': 'application/json', 'retry-after': '93' }); res.end(JSON.stringify({ error: { message: b.message || 'fake ' + b.status } })); }); return; }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(sse(role));
    later(b.delay, () => {
      res.write(sse(text('od ' + body.model)));
      later(20, () => { res.write(sse(text(' konec'))); res.write(sse(stop)); res.write(sse('[DONE]')); done = true; res.end(); });
    });
  });
});

// Stub o.webai – stejná smlouva jako src/webai/control.js (raceServices + call('ask')), bez Electronu
let webaiEnabled = false;
let webaiServices = [];
let webaiCalls = [];
let webaiBehave = {};
const webaiStub = {
  raceServices: () => (webaiEnabled ? webaiServices.slice() : []),
  call: async (action, body) => {
    webaiCalls.push({ action, service: body.service, prompt: body.prompt });
    const b = webaiBehave[body.service] || { ok: true, text: 'webová odpověď', status: 'ok', ms: 5, mode: 'fake' };
    if (b.delay) await new Promise((r) => setTimeout(r, b.delay));
    return b;
  },
};

let cands = [];
const proxy = createRaceProxy({
  hedgeMs: 0,
  sticky: false,
  resolveTier: (name) => name === 'test-auto-id' ? 'zdarma-auto' : name,
  isUnited: (name) => name === 'nemotron-3-ultra-550b',
  hasCombo: (name) => name === 'zdarma-high' || name === 'zdarma-max',
  target: () => `http://127.0.0.1:${fake.address().port}`,
  candidates: (model, k) => (['zdarma-max', 'zdarma-unlimited', 'nemotron-3-ultra-550b'].includes(model) ? cands.slice(0, Math.min(k, cands.length)) : []),
  n: () => 3,
  webai: () => (webaiEnabled ? webaiStub : null), // jako main.js: vypnuto → null
  log: () => {},
  graceMs: GRACE,
  firstOutputMs: 1500,
  webaiMs: 1200,
  stallMs: 800,
});

/** Dotaz jako plugin OpenCode; vrátí { status, winner, text }. */
function ask(url, body) {
  return new Promise((resolve, reject) => {
    const req = http.request(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer test' } }, (res) => {
      let out = ''; res.setEncoding('utf8');
      res.on('data', (c) => { out += c; });
      res.on('end', () => resolve({ status: res.statusCode, winner: res.headers['x-czek-race-winner'], retryAfter: res.headers['retry-after'], text: out }));
    });
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });
}
const textStep = (extra = {}) => ({ model: 'zdarma-max', stream: true, messages: [{ role: 'user', content: 'ahoj' }], ...extra });
const toolStep = (extra = {}) => ({ ...textStep(extra), tools: [{ type: 'function', function: { name: 'bash', parameters: {} } }] });
const reset = () => { proxy.cool.clear(); webaiCalls = []; webaiBehave = {}; };

async function main() {
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  const url = await proxy.listen(0);
  const allSkipped = { status: 429, message: 'Service temporarily unavailable: all targets were skipped by pre-dispatch filters reset after 1m 33s' };
  const selected = toolStep({ model: 'nemotron-3-ultra-550b' });
  behave = { [selected.model]: allSkipped };
  const recovered = await ask(url, selected);
  ok('Nemotron 429 před odesláním → Max', recovered.status === 200 && recovered.text.includes('od zdarma-max'), recovered.text);
  behave['zdarma-max'] = allSkipped;
  const limited = await ask(url, selected);
  ok('Max také 429 → konec s Retry-After', limited.status === 429 && limited.retryAfter === '93');
  behave = { [selected.model]: { status: 429 } };
  ok('Jiný důvod 429 nevyvolá přepnutí', (await ask(url, selected)).status === 429);

  // 0) lastUserText: poslední zadání, pole částí (obrázky pryč), bez user → ''
  ok('lastUserText: string obsah', lastUserText([{ role: 'user', content: 'ahoj' }]) === 'ahoj');
  ok('lastUserText: hledá posledního usera', lastUserText([{ role: 'system', content: 'x' }, { role: 'user', content: 'dotaz' }, { role: 'assistant', content: 'neo' }]) === 'dotaz');
  ok('lastUserText: pole částí, obrázek vynechán', lastUserText([{ role: 'user', content: [{ type: 'text', text: 'časť' }, { type: 'image_url', image_url: { url: 'x' } }, { type: 'text', text: 'druhý' }] }]) === 'časť\ndruhý');
  ok('lastUserText: bez user → prázdný text', lastUserText([{ role: 'assistant', content: 'neo' }]) === '');
  ok('lastUserText: null/ne pole → prázdný text', lastUserText(null) === '' && lastUserText('ahoj') === '');

  // 1) výchozí VYPNUTO + textový krok → dopředu bez závodu, web AI se nevolá (nulová změna oproti dřív)
  reset();
  webaiEnabled = false; webaiServices = []; cands = [];
  behave = { 'zdarma-max': { delay: 30 } };
  let r = await ask(url, textStep());
  ok('vypnuto: textový krok jde dopředu (bez závodu)', r.winner === undefined, String(r.winner));
  ok('vypnuto: odpověď z combo', r.text.includes('od zdarma-max'), r.text.slice(0, 120));
  ok('vypnuto: 0 volání web AI', webaiCalls.length === 0, String(webaiCalls.length));
  behave = { 'zdarma-high': { delay: 10 } };
  r = await ask(url, textStep({ model: 'test-auto-id', messages: [{ role: 'user', content: 'Fix failing tests' }] }));
  ok('Auto přes ID směruje opravu na Code i bez závodu', r.text.includes('od zdarma-high'));

  reset();
  webaiEnabled = true; webaiServices = ['deepseek'];
  cands = ['kilo/nemotron-3-ultra', 'nvidia/nemotron-3-ultra'];
  behave = { 'kilo/nemotron-3-ultra': { status: 503 }, 'nvidia/nemotron-3-ultra': { delay: 50 } };
  r = await ask(url, textStep({ model: 'nemotron-3-ultra-550b' }));
  ok('Nemotron: textový dotaz přepne na druhého poskytovatele téhož modelu', r.winner === 'nvidia/nemotron-3-ultra', String(r.winner));
  ok('Nemotron: Web AI nenahradí explicitně zvolený model', webaiCalls.length === 0);

  reset();
  webaiEnabled = true; webaiServices = ['deepseek']; cands = ['reserve/a', 'reserve/b'];
  behave = { 'reserve/a': { delay: 500 }, 'reserve/b': { delay: 500 } };
  await ask(url, textStep({ model: 'zdarma-unlimited' }));
  ok('Reserve: povolený web vstoupí do první vlny', webaiCalls.length === 1);

  // 2) web AI zapnuta + krok s nástroji, model vyhraje první → web AI zůstane v záloze a nevolá se
  reset();
  webaiEnabled = true; webaiServices = ['deepseek']; cands = ['t/a', 't/b', 't/c'];
  behave = { 't/a': { delay: 80 }, 't/b': { delay: 2000 }, 't/c': { delay: 2000 } };
  r = await ask(url, toolStep());
  ok('nástrojový krok: závodí jako dřív (vyhrál model)', r.winner === 't/a', String(r.winner));
  ok('nástrojový krok: web AI se nevolá', webaiCalls.length === 0, String(webaiCalls.length));

  // 3) web AI zapnuta + textový krok, model odpoví → model vyhraje, web AI zůstane v záloze (0 volání)
  reset();
  webaiEnabled = true; webaiServices = ['deepseek']; cands = ['w/a', 'w/b', 'w/c'];
  behave = { 'w/a': { delay: 80 }, 'w/b': { delay: 2000 }, 'w/c': { delay: 2000 } };
  r = await ask(url, textStep());
  ok('textový krok: model vyhraje první', r.winner === 'w/a', String(r.winner));
  ok('textový krok: web AI se nevolá (závod vyhrál dřív)', webaiCalls.length === 0, String(webaiCalls.length));

  // 4) modely vypadnou → web AI přebere; odpověď jako OpenAI SSE (obsah + finish_reason + [DONE])
  reset();
  webaiEnabled = true; webaiServices = ['kimi']; cands = ['f/a', 'f/b', 'f/c'];
  behave = { 'f/a': { status: 429, delay: 15 }, 'f/b': { status: 429, delay: 15 }, 'f/c': { status: 429, delay: 15 } };
  webaiBehave = { kimi: { ok: true, text: 'webová zpráva z Kimi', status: 'ok', delay: 60 } };
  r = await ask(url, textStep());
  ok('vypadlé modely: vyhrál webai/kimi', r.winner === 'webai/kimi', String(r.winner));
  ok('vypadlé modely: text odpovědi dorazil', r.text.includes('webová zpráva z Kimi'), r.text.slice(0, 160));
  ok('vypadlé modely: finish_reason + [DONE]', r.text.includes('"finish_reason":"stop"') && r.text.includes('[DONE]'));
  ok('vypadlé modely: prompt = poslední zadání', webaiCalls.length === 1 && webaiCalls[0].prompt === 'ahoj' && webaiCalls[0].service === 'kimi', JSON.stringify(webaiCalls));
  ok('vypadlé modely: stats.won počítá webai', proxy.stats.won['webai/kimi'] === 1, JSON.stringify(proxy.stats.won));

  // 5) blocked-secret (prompt obsahoval tajemství) → pauza service NE (vina není služba), záloha combo
  reset();
  webaiEnabled = true; webaiServices = ['deepseek']; cands = ['s/a', 's/b', 's/c'];
  behave = { 's/a': { status: 429, delay: 15 }, 's/b': { status: 429, delay: 15 }, 's/c': { status: 429, delay: 15 }, 'zdarma-max': { delay: 30 } };
  webaiBehave = { deepseek: { ok: false, status: 'blocked-secret', text: 'prompt obsahuje tajemství', delay: 20 } };
  r = await ask(url, textStep());
  ok('blocked-secret: záloha na combo', r.status === 200 && r.text.includes('od zdarma-max'), r.text.slice(0, 120));
  ok('blocked-secret: služba není v pauze', !proxy.cool.has('webai/deepseek'), JSON.stringify([...proxy.cool.keys()]));

  // 6) login-required → pauza služby 30 min (nutno přihlásit v panelu, neobchází se to)
  reset();
  webaiEnabled = true; webaiServices = ['deepseek']; cands = ['l/a', 'l/b', 'l/c'];
  behave = { 'l/a': { status: 429, delay: 15 }, 'l/b': { status: 429, delay: 15 }, 'l/c': { status: 429, delay: 15 }, 'zdarma-max': { delay: 30 } };
  webaiBehave = { deepseek: { ok: false, status: 'login-required', text: 'Přihlášení vyžadováno', delay: 20 } };
  r = await ask(url, textStep());
  ok('login-required: záloha na combo', r.status === 200 && r.text.includes('od zdarma-max'));
  let e = proxy.cool.get('webai/deepseek');
  ok('login-required: služba v pauze ~30 min', !!e && Math.abs(e.until - Date.now() - 30 * 60000) < 5000, e ? String(e.until - Date.now()) + ' ms' : 'chybí');
  ok('login-required: důvode pauzy', !!e && /potřebuje člověka/.test(e.why), e ? e.why : '');

  // 7) limit služby („zkus to zítra") → pauza do 00:00 UTC (denní limit = obnovení, ne obcházení)
  reset();
  webaiEnabled = true; webaiServices = ['deepseek']; cands = ['q/a', 'q/b', 'q/c'];
  behave = { 'q/a': { status: 429, delay: 15 }, 'q/b': { status: 429, delay: 15 }, 'q/c': { status: 429, delay: 15 }, 'zdarma-max': { delay: 30 } };
  webaiBehave = { deepseek: { ok: false, status: 'limit', text: 'Zkus to zítra', delay: 20 } };
  r = await ask(url, textStep());
  e = proxy.cool.get('webai/deepseek');
  ok('limit: služba v pauze do 00:00 UTC', !!e && Math.abs(e.until - nextUtcMidnight()) < 5000, e ? new Date(e.until).toISOString() : 'chybí');
  ok('limit: důvod pauzy', !!e && /limit služby/.test(e.why), e ? e.why : '');

  // 8) žádný model (kandidáti prázdní) + textový krok → závodí jen web AI (poradí i bez OmniRoute kandidátů)
  reset();
  webaiEnabled = true; webaiServices = ['deepseek']; cands = [];
  behave = { 'zdarma-max': { delay: 30 } };
  webaiBehave = { deepseek: { ok: true, text: 'jen web AI', status: 'ok', delay: 30 } };
  r = await ask(url, textStep());
  ok('bez modelů: závodí jen web AI', r.winner === 'webai/deepseek', String(r.winner));
  ok('bez modelů: text dorazil', r.text.includes('jen web AI'), r.text.slice(0, 120));

  // 9) krok bez uživatelského textu → služba se nevolá (prázdný prompt), záloha combo
  reset();
  webaiEnabled = true; webaiServices = ['deepseek']; cands = ['e/a', 'e/b', 'e/c'];
  behave = { 'e/a': { status: 429, delay: 15 }, 'e/b': { status: 429, delay: 15 }, 'e/c': { status: 429, delay: 15 }, 'zdarma-max': { delay: 30 } };
  webaiBehave = { deepseek: { ok: true, text: 'neměla by se volat', status: 'ok', delay: 20 } };
  r = await ask(url, { model: 'zdarma-max', stream: true, messages: [{ role: 'system', content: 'jsi agent' }] });
  ok('bez user textu: služba se nevolá', webaiCalls.length === 0, JSON.stringify(webaiCalls));
  ok('bez user textu: záloha na combo', r.status === 200 && r.text.includes('od zdarma-max'));
  ok('bez user textu: generická pauza služby', proxy.cool.has('webai/deepseek'));

  // 10) dvě služby: první vypadne (CAPTCHA) → druhá zachrání krok
  reset();
  webaiEnabled = true; webaiServices = ['deepseek', 'kimi']; cands = ['m/a', 'm/b', 'm/c'];
  behave = { 'm/a': { status: 429, delay: 15 }, 'm/b': { status: 429, delay: 15 }, 'm/c': { status: 429, delay: 15 } };
  webaiBehave = {
    deepseek: { ok: false, status: 'captcha', text: 'CAPTCHA vyžadována', delay: 20 },
    kimi: { ok: true, text: 'Kimi zachránil krok', status: 'ok', delay: 40 },
  };
  r = await ask(url, textStep());
  ok('první služba vypadne → druhá vyhraje', r.winner === 'webai/kimi' && r.text.includes('Kimi zachránil krok'), String(r.winner));
  ok('CAPTCHA: pauza první služby', !!proxy.cool.get('webai/deepseek') && /člověka/.test(proxy.cool.get('webai/deepseek').why));
  ok('CAPTCHA: obě služby šly po řadě', webaiCalls.map((c) => c.service).join(',') === 'deepseek,kimi', JSON.stringify(webaiCalls.map((c) => c.service)));

  // 11) striktní formát nástrojů (kolo 9): unit – katalog do promptu + parsing odpovědi web chatu
  const tc = require('../src/webai/toolcalls');
  const tcTools = [
    { type: 'function', function: { name: 'bash', description: 'Spustí příkaz v shellu.', parameters: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'] } } },
    { type: 'function', function: { name: 'read', parameters: { type: 'object', properties: { path: { type: 'string' } } } } },
  ];
  const block = tc.toolBlock(tcTools);
  ok('toolcalls: block obsahuje pokyn + katalog', block.includes('TOOL:') && block.includes('bash') && block.includes('command (string, required)') && block.includes('read'), block.slice(0, 160));
  ok('toolcalls: platný TOOL → ok', tc.parseToolCall('TOOL: {"name":"bash","arguments":{"command":"npm test"}}', tcTools).ok === true);
  ok('toolcalls: fence obal → ok', tc.parseToolCall('```\nTOOL: {"name":"read","arguments":{"path":"/tmp/x"}}\n```', tcTools).ok === true);
  ok('toolcalls: věta před TOOL → zahodit', !tc.parseToolCall('Jasně, zavolám nástroj.\nTOOL: {"name":"bash","arguments":{}}', tcTools).ok);
  ok('toolcalls: špatné JSON → zahodit', !tc.parseToolCall('TOOL: {name: "bash"}', tcTools).ok);
  ok('toolcalls: neznámý nástroj → zahodit', !tc.parseToolCall('TOOL: {"name":"rm","arguments":{}}', tcTools).ok);
  ok('toolcalls: obyčejný text → zahodit', !tc.parseToolCall('Doporučuji spustit testy.', tcTools).ok);
  ok('toolcalls: prázdná odpověď → zahodit', !tc.parseToolCall('   ', tcTools).ok);

  // 12) nástrojový krok + modely vypadnou + web AI vrátí striktní TOOL → tool_calls jako výsledek závodu
  reset();
  webaiEnabled = true; webaiServices = ['kimi']; cands = ['t/a', 't/b', 't/c'];
  behave = { 't/a': { status: 429, delay: 15 }, 't/b': { status: 429, delay: 15 }, 't/c': { status: 429, delay: 15 }, 'zdarma-max': { delay: 30 } };
  webaiBehave = { kimi: { ok: true, text: 'TOOL: {"name":"bash","arguments":{"command":"npm test"}}', status: 'ok', delay: 60 } };
  r = await ask(url, toolStep());
  ok('tool krok: webai vyhraje s tool_calls', r.winner === 'webai/kimi', String(r.winner));
  ok('tool krok: tool_calls v odpovědi', r.text.includes('"tool_calls"') && r.text.includes('"name":"bash"') && r.text.includes('npm test'), r.text.slice(0, 220));
  ok('tool krok: finish_reason tool_calls + [DONE]', r.text.includes('"finish_reason":"tool_calls"') && r.text.includes('[DONE]'));
  ok('tool krok: prompt = zadání + katalog nástrojů', webaiCalls.length === 1 && webaiCalls[0].prompt.includes('ahoj') && webaiCalls[0].prompt.includes('TOOL:') && webaiCalls[0].prompt.includes('bash'), JSON.stringify(webaiCalls).slice(0, 220));

  // 13) špatný formát (obyčejný text) → kandidát zahodit, záloha combo (jiná cesta), služba BEZ pauzy
  reset();
  webaiEnabled = true; webaiServices = ['kimi']; cands = ['t/a', 't/b', 't/c'];
  behave = { 't/a': { status: 429, delay: 15 }, 't/b': { status: 429, delay: 15 }, 't/c': { status: 429, delay: 15 }, 'zdarma-max': { delay: 30 } };
  webaiBehave = { kimi: { ok: true, text: 'Doporučuji spustit testy.', status: 'ok', delay: 40 } };
  r = await ask(url, toolStep());
  ok('špatný formát: záloha combo (jiná cesta)', r.status === 200 && r.text.includes('od zdarma-max'), r.text.slice(0, 120));
  ok('špatný formát: služba není v pauze', !proxy.cool.has('webai/kimi'), JSON.stringify([...proxy.cool.keys()]));
  ok('špatný formát: tool_calls se neposílá', !r.text.includes('"tool_calls"'));

  // 14) neznámý nástroj v TOOL → špatný formát → zahodit, bez pauzy
  reset();
  webaiEnabled = true; webaiServices = ['kimi']; cands = ['t/a', 't/b', 't/c'];
  behave = { 't/a': { status: 429, delay: 15 }, 't/b': { status: 429, delay: 15 }, 't/c': { status: 429, delay: 15 }, 'zdarma-max': { delay: 30 } };
  webaiBehave = { kimi: { ok: true, text: 'TOOL: {"name":"rm-everything","arguments":{}}', status: 'ok', delay: 40 } };
  r = await ask(url, toolStep());
  ok('neznámý nástroj: záloha combo', r.status === 200 && r.text.includes('od zdarma-max'), r.text.slice(0, 120));
  ok('neznámý nástroj: služba není v pauze', !proxy.cool.has('webai/kimi'));

  // 15) bez modelů + nástrojový krok → závodí jen web AI; striktní TOOL → tool_calls
  reset();
  webaiEnabled = true; webaiServices = ['deepseek']; cands = [];
  behave = { 'zdarma-max': { delay: 30 } };
  webaiBehave = { deepseek: { ok: true, text: 'TOOL: {"name":"bash","arguments":{"command":"ls"}}', status: 'ok', delay: 30 } };
  r = await ask(url, toolStep());
  ok('bez modelů + tool krok: webai vyhraje', r.winner === 'webai/deepseek', String(r.winner));
  ok('bez modelů + tool krok: tool_calls dorazily', r.text.includes('"tool_calls"') && r.text.includes('"name":"bash"'), r.text.slice(0, 220));

  // 16) prompt-too-long (služba odmítla délku promptu – HTTP 413/400 s hláškou) → pauza service NE (vina je
  // v promptu, ne ve službě), záloha combo – stejně jako blocked-secret
  reset();
  webaiEnabled = true; webaiServices = ['deepseek']; cands = ['g/a', 'g/b', 'g/c'];
  behave = { 'g/a': { status: 429, delay: 15 }, 'g/b': { status: 429, delay: 15 }, 'g/c': { status: 429, delay: 15 }, 'zdarma-max': { delay: 30 } };
  webaiBehave = { deepseek: { ok: false, status: 'prompt-too-long', text: 'HTTP 413 – služba odmítá tak dlouhý prompt (limit délky)', delay: 20 } };
  r = await ask(url, textStep());
  ok('prompt-too-long: záloha na combo', r.status === 200 && r.text.includes('od zdarma-max'), r.text.slice(0, 120));
  ok('prompt-too-long: služba není v pauze', !proxy.cool.has('webai/deepseek'), JSON.stringify([...proxy.cool.keys()]));

  // log 19. 12.: modely vypadly, web AI visela a závod čekal, dokud dotaz po 5 min nezrušil OpenCode (3× po sobě)
  reset();
  webaiEnabled = true; webaiServices = ['deepseek']; cands = ['v/a', 'v/b'];
  behave = { 'v/a': { status: 503 }, 'v/b': { status: 503 }, 'zdarma-max': { delay: 30 } }; webaiBehave = { deepseek: { ok: true, text: 'pozdě', status: 'ok', delay: 6000 } };
  const t0 = Date.now(); r = await ask(url, textStep());
  ok('visící web AI: závod po stropu převezme combo', r.text.includes('od zdarma-max') && Date.now() - t0 < 4000, (Date.now() - t0) + ' ms ' + r.text.slice(0, 120));

  const failed = results.filter((x) => !x.ok);
  console.log(`\n${results.length - failed.length}/${results.length} OK` + (failed.length ? ' – SELHÁNÍ: ' + failed.map((f) => f.name).join(', ') : ''));
  proxy.server.close();
  fake.close();
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error('FAIL výjimka:', e); process.exit(1); });
