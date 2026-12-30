// Oznámení služby místo odpovědi (src/notice.js): „accounts that have not been recharged can only try 10 times…“ s HTTP 200 (LLM7,
// 30. 12. 2026) appka brala jako hotovou práci. Teď odpoví další model, v závodě i v záložní proxy, a obyčejná odpověď, která
// podobně začíná, projde celá a jen jednou.   node test/notice.js
'use strict';
const assert = require('assert'), http = require('http');
const { maybe, isNotice } = require('../src/notice');
const AD = 'Sorry, to prevent abuse of free resources, accounts that have not been recharged can only try 10 times. You can increase the free quota after recharging; https://console.aihubmix.com/topup';
for (const t of [AD, 'Your free quota has been exceeded. Please upgrade to a paid plan.', '⚠️ Rate limit exceeded: free-models-per-day. Add 10 credits to unlock 1000 free model requests per day', 'Insufficient balance. Please top up your account.',
  'You have reached the daily limit for free requests.', "You've run out of credits. Visit https://example.com/billing", '⚠️ **IMPORTANT NOTICE** ⚠️ The legacy text API is being deprecated for authenticated users. Please migrate to our new service at https://example.com', 'Too many requests, please slow down.'])
  assert.ok(isNotice(t, 'Přidej na web kontakt'), t);
for (const t of ['Sorry, I could not find that file. The project has index.html and style.css.', 'Your menu now shows the prices in CZK.', 'You have two options: a grid or a list.', 'Error handling is now in src/form.js: the limit of 20 characters is checked before sending.', 'Hotovo, sekce Kontakt je pod menu.',
  'The model layer now retries a failed request twice.', 'Free delivery is mentioned in the footer, the limit is 500 Kč.', 'Request validation added. Run npm test to check it.', 'ok', '', 'Limit na počet kusů je teď 10.'])
  assert.ok(!isNotice(t, 'Přidej na web kontakt'), t);
assert.ok(!isNotice('You have reached the daily limit for free requests.', 'co znamená tahle hláška o limitu?'), 'kdo se na limit ptá, dostane odpověď');
assert.ok(maybe('') && maybe('So') && maybe('Sorry, to') && !maybe('Hotovo') && !maybe('Přid') && !maybe('x'.repeat(900)), 'běžný text se nezdržuje');

const sse = (o) => `data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const says = { 'm/reklama': AD, 'm/dobry': 'Your page has the contact section now.', 'm/dobry2': 'Your page has the contact section now.', 'm/kratky': 'Sorry, no.', 'm/kratky2': 'Sorry, no.' };
const hits = [];
const up = http.createServer(async (req, res) => {
  let raw = ''; for await (const c of req) raw += c; const { model } = JSON.parse(raw), id = 'm/' + model.split('/').pop(); hits.push(id);
  res.writeHead(200, { 'content-type': 'text/event-stream' }); if (id.startsWith('m/dobry')) await sleep(500);
  for (const w of says[id].match(/\S+\s*/g)) { res.write(sse({ choices: [{ index: 0, delta: { content: w } }] })); await sleep(2); } // po slovech jako skutečný model
  res.end(sse({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + sse('[DONE]'));
});
const textOf = (raw) => raw.split('\n').filter((l) => l.startsWith('data: {')).map((l) => JSON.parse(l.slice(6)).choices?.[0]?.delta?.content || '').join('');
const ask = async (url, model, user = 'Přidej kontakt') => { const r = await fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' }, body: JSON.stringify({ model, stream: true, tools: [{ type: 'function', function: { name: 'read', parameters: {} } }], messages: [{ role: 'user', content: user }] }) }); return { text: textOf(await r.text()), winner: r.headers.get('x-czek-race-winner') || r.headers.get('x-zdarma-model') }; };
(async () => {
  await new Promise((r) => up.listen(0, '127.0.0.1', r)); const base = 'http://127.0.0.1:' + up.address().port, logs = [];
  // 1) závod
  const { createRaceProxy } = require('../src/race'); const blocked = []; let pool = ['m/reklama', 'm/dobry', 'm/dobry2'];
  const px = createRaceProxy({ target: () => base, candidates: () => Object.assign([...pool], { racers: 2 }), n: () => 2, hedgeMs: 20, escalateMs: 2500, graceMs: 50, firstOutputMs: 8000, quota: { left: () => null, sent: () => null, done() {}, refused() {}, block: (m) => blocked.push(m) }, log: (m) => logs.push(m) }), url = await px.listen(0);
  let a = await ask(url, 'zdarma-max'); assert.strictEqual(a.text, says['m/dobry'], 'odpověděl druhý model, celý a jen jednou'); assert.ok(/^m\/dobry/.test(a.winner), a.winner);
  hits.length = 0; a = await ask(url, 'zdarma-max', 'další'); assert.ok(!hits.includes('m/reklama'), 'služba s oznámením má pauzu'); assert.strictEqual(a.text, says['m/dobry']);
  // „dobij si účet“ platí pro celou službu: po první hlášce se nezkouší ani její další modely
  assert.deepStrictEqual(blocked, ['m/reklama'], 'kniha limitů ví, že účet není dobitý');
  pool = ['m/kratky', 'm/kratky2']; a = await ask(url, 'zdarma-max', 'třetí'); assert.strictEqual(a.text, 'Sorry, no.', 'krátká poctivá odpověď projde'); await px.close();
  // 2) záložní proxy bez OmniRoute
  const { createProxy, listen } = require('../src/proxy'), models = ['reklama', 'dobry'].map((id) => ({ id, key: (id === 'dobry' ? 'zk2/' : 'zk/') + id, provider: id === 'dobry' ? 'zk2' : 'zk', providerName: 'Zkouška', context: 131072, tools: true, usable: true, tier: 'max' }));
  process.env.NOTICE_BASE = base; const cooled = new Map(), prov = { p: { id: 'zk', name: 'Zkouška', kind: 'openai', baseUrl: base + '/v1', headers: () => ({}) }, key: 'x', enabled: true }; Object.assign(prov.p, { ...require('../src/providers').PROVIDERS.find((p) => p.id === 'kilo'), id: 'zk', baseUrl: base + '/v1', chatUrl: undefined, chatUrlFor: undefined, headers: () => ({}) });
  const registry = { textMode: new Set(), list: async () => ({ models }), provider: () => prov, isCooling: (k) => cooled.has(k), coolingInfo: () => null, providers: () => [], autoOrder: (m) => m, cool: (k, ms) => cooled.set(k, ms) };
  const server = createProxy({ registry, getSettings: () => ({ fallback: true, tiers: {} }) }), port = await listen(server, 0);
  let b = await ask('http://127.0.0.1:' + port, 'zk/reklama').catch((e) => ({ text: e.message })); assert.strictEqual(b.text, says['m/dobry'], 'záložní proxy přešla na další model: ' + JSON.stringify(b)); assert.ok(cooled.has('zk/reklama') || cooled.has('provider:zk'), 'a první má pauzu');
  models.splice(0, 2, { ...models[0], id: 'kratky', key: 'zk/kratky' }); cooled.clear(); b = await ask('http://127.0.0.1:' + port, 'zk/kratky'); assert.strictEqual(b.text, 'Sorry, no.');
  // 3) záložní proxy přes OmniRoute (combo): hláška nejde klientovi, odpoví vlastní směrování; obyčejná odpověď projde
  let inner = 'reklama'; models.splice(0, 1, { ...models[0], id: 'dobry', key: 'zk2/dobry', provider: 'zk2' }); cooled.clear();
  const omni = () => ({ url: base, comboFor: (r) => (r === 'max' ? inner : null), modelKeyFrom: () => 'oc/' + inner, keyForModel: (c) => c });
  const s2 = createProxy({ registry, getSettings: () => ({ fallback: true, tiers: {} }), omni }), p2 = await listen(s2, 0), u2 = 'http://127.0.0.1:' + p2;
  b = await ask(u2, 'max'); assert.strictEqual(b.text, says['m/dobry'], 'combo s hláškou → vlastní směrování: ' + JSON.stringify(b)); assert.ok(cooled.has('oc/reklama'));
  inner = 'kratky'; b = await ask(u2, 'max'); assert.strictEqual(b.text, 'Sorry, no.', 'poctivá krátká odpověď z combo projde celá');
  console.log('notice OK (8 oznámení poznáno, 11 běžných odpovědí prošlo; závod i záložní proxy přešly na další model)'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
