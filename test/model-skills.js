// Pořadí modelů podle toho, co uživatel právě dělá (src/modelSkills.js): rozpoznání oboru z konverzace, přeřazení
// tieru podle naměřených skóre, výběr závodníků v OmniRoute a čekání závodu na model, který je v oboru lepší.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const file = path.join(os.tmpdir(), `czek-skill-${process.pid}.json`);
fs.writeFileSync(file, JSON.stringify({ skills: { web: { models: { weber: 0.6, mid: 0.4, coder: 0.2 } }, code: { models: { coder: 0.7, mid: 0.5, weber: 0.1 } } } }));
process.env.CZEK_SKILL_FILE = file;
process.on('exit', () => fs.rmSync(file, { force: true }));
const S = require('../src/modelSkills');
{ // „code“: kdo dokončil skutečné úlohy agenta, je v první skupině, i když v jednorázových testech propadl; jinde platí skóre oboru
  fs.writeFileSync(file + '.a', JSON.stringify({ skills: { web: { models: { big: 0.7, 'gemini-3.5-flash-lite': 0.1 } }, code: { models: { big: 0.6, 'gemini-3.5-flash-lite': 0.1, slaby: 0.1 } } } })); S.load(file + '.a'); fs.rmSync(file + '.a');
  const P = require('../src/providers').PROVEN, was = P.test; P.test = (id) => /flash-lite/.test(id);
  assert.deepStrictEqual(S.order(['x/slaby', 'x/nezmereny', 'gemini/gemini-3.5-flash-lite', 'x/big'], 'code', (x) => x), ['gemini/gemini-3.5-flash-lite', 'x/big', 'x/nezmereny', 'x/slaby']); assert.ok(S.proven('gemini/gemini-3.5-flash-lite', 'code') && !S.proven('gemini/gemini-3.5-flash-lite', 'web'));
  assert.strictEqual(S.order(['gemini/gemini-3.5-flash-lite', 'x/big'], 'web', (x) => x)[0], 'x/big'); P.test = was; S.load(file); process.env.CZEK_AGENT_PROVEN = '0'; // zbytek testu jen podle skóre
}
const { createRaceProxy } = require('../src/race');
const u = (content) => ({ role: 'user', content });

// obor z konverzace: nejnovější poznatelné zadání, krátké „pokračuj“ ho nemění
assert.strictEqual(S.skill([u('Udělej web pro kavárnu')]), 'web');
assert.strictEqual(S.skill([u('Udělej web pro kavárnu'), { role: 'assistant', content: 'ok' }, u('pokračuj')]), 'web');
assert.strictEqual(S.skill([u('Udělej web pro kavárnu'), u('Oprav chybu v přihlášení')]), 'code');
assert.strictEqual(S.skill([u([{ type: 'text', text: 'Napiš báseň o zimě' }])]), 'writing');
assert.strictEqual(S.skill([u('ahoj')]), null);
assert.strictEqual(S.skill([{ role: 'system', content: 'This chat uses the "Web design" playbook. ' }, u('ahoj')]), 'web');
assert.strictEqual(S.skill(null), null);

// řazení: prokázaně dobrý dopředu, neměřený hned za něj, slabý dozadu; bez měření beze změny
const L = ['x/coder', 'x/nový', 'x/mid', 'x/weber:free'].map((id) => ({ id }));
assert.deepStrictEqual(S.order(L, 'web').map((x) => x.id), ['x/weber:free', 'x/nový', 'x/mid', 'x/coder']);
assert.deepStrictEqual(S.order(L, 'code').map((x) => x.id), ['x/coder', 'x/nový', 'x/mid', 'x/weber:free']);
assert.strictEqual(S.order(L, 'cad'), L);
assert.strictEqual(S.order(L, null), L);
process.env.CZEK_SKILL_ORDER = '0'; assert.strictEqual(S.order(L, 'web'), L); assert.strictEqual(S.skill([u('Udělej web')]), null); delete process.env.CZEK_SKILL_ORDER;

// raceCandidates: i model z hloubky tieru se dostane mezi závodníky; vyřazené (pauza) zůstávají venku
const { OmniRoute } = require('../src/omniroute');
const o = Object.create(OmniRoute.prototype);
const base = ['a/m1', 'b/m2', 'c/m3', 'd/m4', 'e/m5', 'f/m6', 'g/m7', 'h/weber'].map((ref) => ({ ref, provider: ref.split('/')[0], id: ref.split('/')[1] }));
Object.assign(o, { baseLists: new Map([['zdarma-max', base]]), arrange: (b) => b, isPaused: (x) => x.id === 'm1', isSlow: () => false });
assert.ok(!o.raceCandidates('zdarma-max', 3, 3).includes('h/weber'));
assert.strictEqual(o.raceCandidates('zdarma-max', 3, 3, 0, 'web')[0], 'h/weber');
assert.ok(!o.raceCandidates('zdarma-max', 8, 3, 0, 'web').includes('a/m1'));

// závod: v oboru lepší model dostane čas, i když slabší odpoví dřív; v jiném oboru vede ten druhý
const sse = (x) => `data: ${typeof x === 'string' ? x : JSON.stringify(x)}\n\n`;
const delay = { 'p/weber': 500, 'q/coder': 20 };
const up = http.createServer((req, res) => { let raw = ''; req.on('data', (c) => { raw += c; }); req.on('end', () => { const b = JSON.parse(raw); res.writeHead(200, { 'content-type': 'text/event-stream' }); setTimeout(() => { res.write(sse({ choices: [{ index: 0, delta: { content: 'od ' + b.model } }] })); res.write(sse({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })); res.end(sse('[DONE]')); }, delay[b.model]); }); });
(async () => {
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const seen = [];
  const proxy = createRaceProxy({ target: () => `http://127.0.0.1:${up.address().port}`, n: () => 2, graceMs: 100, graceSkillMs: 900, hedgeMs: 0, firstOutputMs: 3000,
    candidates: (m, t, r, tok, sk) => { seen.push(sk); return S.order(['q/coder', 'p/weber'], sk, (x) => x); } });
  const url = await proxy.listen(0);
  const ask = async (text) => /od (\S+?)"/.exec(await (await fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'zdarma-max', stream: true, tools: [{ type: 'function', function: { name: 'read', parameters: { type: 'object' } } }], messages: [u(text)] }) })).text())[1];
  assert.strictEqual(await ask('Udělej web pro školu'), 'p/weber', 'počká na lepší v oboru');
  assert.strictEqual(await ask('Oprav chybu v přihlášení'), 'q/coder');
  assert.strictEqual(await ask('ahoj'), 'q/coder', 'bez oboru pořadí tieru');
  for (let i = 0; i < 4; i++) await ask('Udělej web pro školu ' + i); // i s naměřenou rychlostí (coder 25× rychlejší)
  assert.strictEqual(await ask('Udělej web pro knihovnu'), 'p/weber', 'rychlost nepřebije obor');
  delay['p/weber'] = 5000; const t = Date.now();
  assert.strictEqual(await ask('Udělej web pro muzeum'), 'q/coder'); assert.ok(Date.now() - t < 2500, 'čekání má strop');
  assert.deepStrictEqual(seen.slice(0, 3), ['web', 'code', null]);
  // lepší v oboru, který se nikdy nestihne ozvat (weby 25. 12. 2026): čeká se na něj jen, dokud to není poznat
  { const slow = createRaceProxy({ target: () => `http://127.0.0.1:${up.address().port}`, n: () => 2, graceMs: 50, graceSkillMs: 900, skillWaitMs: 3300, hedgeMs: 0, firstOutputMs: 3000, candidates: (m, t, r, tok, sk) => S.order(['q/coder', 'p/weber'], sk, (x) => x) });
    const su = await slow.listen(0), go = async (i) => { const t0 = Date.now(); const m = /od (\S+?)"/.exec(await (await fetch(su + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'zdarma-max', stream: true, tools: [{ type: 'function', function: { name: 'read', parameters: { type: 'object' } } }], messages: [u('Udělej web pro galerii ' + i)] }) })).text())[1]; return [m, Date.now() - t0]; };
    const first = await go(1), second = await go(2); assert.deepStrictEqual([first[0], second[0]], ['q/coder', 'q/coder']); assert.ok(first[1] > 700, 'neznámý dostane šanci: ' + first[1]); assert.ok(second[1] < 500, 'podruhé se nečeká: ' + second[1]);
    slow.close(); }
  // první vlna celá selže → i druhá vlna se ptá podle oboru
  const asked = [], dead = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(500); res.end('{}'); }); });
  await new Promise((r) => dead.listen(0, '127.0.0.1', r));
  const p2 = createRaceProxy({ target: () => `http://127.0.0.1:${dead.address().port}`, n: () => 2, hedgeMs: 0, candidates: (m, t, r, tok, sk) => { asked.push(sk); return ['q/coder', 'p/weber']; } });
  const u2 = await p2.listen(0);
  await (await fetch(u2 + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'zdarma-max', stream: true, tools: [{ type: 'function', function: { name: 'x', parameters: {} } }], messages: [{ role: 'user', content: 'Udělej web pro školu' }] }) })).text();
  assert.ok(asked.length >= 2 && asked.every((x) => x === 'web'), 'obor i ve druhé vlně: ' + asked);
  // měřené hlavně malé modely (medián skoro nula): silný neměřený model nesmí spadnout za slabé
  const low = path.join(os.tmpdir(), 'czek-skill-low-' + process.pid + '.json'); fs.writeFileSync(low, JSON.stringify({ skills: { web: { models: { weber: 0.7, coder: 0.3, a: 0.02, b: 0.02, c: 0.01 } } } }));
  S.load(low); fs.unlinkSync(low); assert.deepStrictEqual(S.order(['q/coder', 'x/silny', 'p/weber'], 'web', (x) => x), ['p/weber', 'x/silny', 'q/coder']);
  // obor, který nikdo neumí (do 20 %), pořadí nemění
  const weak = path.join(os.tmpdir(), 'czek-skill-weak-' + process.pid + '.json'); fs.writeFileSync(weak, JSON.stringify({ skills: { web: { models: { weber: 0.09, coder: 0.02 } } } }));
  S.load(weak); fs.unlinkSync(weak); assert.deepStrictEqual(S.order(['q/coder', 'p/weber'], 'web', (x) => x), ['q/coder', 'p/weber']); assert.deepStrictEqual(S.summary(), []);
  fs.writeFileSync(low, JSON.stringify({ skills: { web: { models: { 'deepseek-v4.1-flash-1017': 0.7, coder: 0.3 } } } })); S.load(low); fs.unlinkSync(low);
  assert.deepStrictEqual(S.order(['q/coder', 'x/neznamy', 'opencode/deepseek-v4.1-flash-free', 'h/DeepSeek-V4.1-Flash-1214'], 'web', (x) => x), ['opencode/deepseek-v4.1-flash-free', 'h/DeepSeek-V4.1-Flash-1214', 'x/neznamy', 'q/coder'], 'sourozenec změřeného modelu');
  // „lite“ jen podle jména: v oboru, kde je změřeně mezi nejlepšími, za malý neplatí a Max ho smí nabídnout
  fs.writeFileSync(low, JSON.stringify({ skills: { web: { models: { 'gemini-3.5-flash-lite': 0.65, big: 0.7 } }, code: { models: { 'gemini-3.5-flash-lite': 0.1, big: 0.5 } } } })); S.load(low); fs.unlinkSync(low);
  assert.ok(S.proven('gemini/gemini-3.5-flash-lite', 'web') && !S.proven('gemini/gemini-3.5-flash-lite', 'code') && S.proven('gemini-3.5-flash-lite') && !S.proven('jiny-lite'));
  const T0 = require('../src/tiers'), mm = (key) => ({ key, provider: key.split('/')[0], id: key.slice(key.indexOf('/') + 1), usable: true, tools: true }), reg = { autoOrder: (l) => l };
  const maxKeys = T0.tierKeys(T0.BUILTIN.find((d) => d.id === 'max'), ['gemini/gemini-3.8-flash', 'gemini/gemini-3.5-flash-lite', 'x/jiny-flash-lite'].map(mm), reg);
  assert.ok(maxKeys.includes('gemini/gemini-3.5-flash-lite') && !maxKeys.includes('x/jiny-flash-lite'), 'Max: změřený ano, nezměřený malý ne');
  delay['g/gemini-3.5-flash-lite'] = 20; delay['h/big'] = 400;
  const p3 = createRaceProxy({ target: () => `http://127.0.0.1:${up.address().port}`, n: () => 2, graceMs: 50, graceSkillMs: 50, graceSmallMs: 3000, hedgeMs: 0, firstOutputMs: 5000, provenAgent: () => false, candidates: () => ['g/gemini-3.5-flash-lite', 'h/big'] }), u3 = await p3.listen(0);
  const ask3 = async (t) => /od (\S+?)"/.exec(await (await fetch(u3 + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'zdarma-max', stream: true, tools: [{ type: 'function', function: { name: 'x', parameters: {} } }], messages: [{ role: 'user', content: t }] }) })).text())[1];
  assert.strictEqual(await ask3('Udělej web pro školu'), 'g/gemini-3.5-flash-lite', 'v oboru silný lite nečeká');
  assert.strictEqual(await ask3('Oprav chybu v přihlášení'), 'h/big', 'jinde dál jen záchrana');
  // poučení z chyb: jen obory, kde pomohla, a jen silným modelům; dojde až k poskytovateli, původní zprávy se nemění
  const { withLessons } = require('../src/lessons'), LJ = require('../src/lessons.json');
  fs.writeFileSync(low, JSON.stringify({ skills: { web: { models: { silny: 0.8, slaby: 0.5 } }, code: { models: { silny: 0.5, slaby: 0.05 } } } })); S.load(low); fs.unlinkSync(low);
  const msgs = [{ role: 'system', content: 'ZÁKLAD' }, { role: 'user', content: 'Udělej web' }], g1 = withLessons(msgs, 'q/silny', 'web')[0].content;
  assert.ok(g1.startsWith('ZÁKLAD') && g1.includes(LJ.skills.web[0]) && msgs[0].content === 'ZÁKLAD');
  for (const [id, sk] of [['p/slaby', 'web'], ['p/nezmereny', 'web'], ['q/silny', 'code'], ['q/silny', null]]) assert.strictEqual(withLessons(msgs, id, sk), msgs, id + ' ' + sk);
  process.env.CZEK_LESSONS = '0'; assert.strictEqual(withLessons(msgs, 'q/silny', 'web'), msgs); delete process.env.CZEK_LESSONS;
  const { effortFor } = require('../src/lessons');
  assert.deepStrictEqual([effortFor('z-ai/glm-5.3-flash-free', 'medium'), effortFor('z-ai/glm-5.3-flash-free'), effortFor('z-ai/glm-5.3-flash-free', 'high'), effortFor('q/silny', 'medium'), effortFor('q/silny')], ['low', 'low', 'high', 'medium', undefined]);
  const got = []; const up2 = http.createServer((req, res) => { let raw = ''; req.on('data', (c) => { raw += c; }); req.on('end', () => { got.push(JSON.parse(raw)); res.writeHead(200, { 'content-type': 'text/event-stream' }); setTimeout(() => res.end('data: ' + JSON.stringify({ choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n'), 150); }); });
  await new Promise((r) => up2.listen(0, '127.0.0.1', r));
  let glmOn = false; const p4 = createRaceProxy({ target: () => `http://127.0.0.1:${up2.address().port}`, n: () => 2, hedgeMs: 0, candidates: () => ['q/silny', 'p/slaby', 'z-ai/glm-5.3-flash'].slice(glmOn ? 1 : 0, glmOn ? 3 : 2) }), u4 = await p4.listen(0);
  const say = async (t) => (await fetch(u4 + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'zdarma-max', stream: true, tools: [{ type: 'function', function: { name: 'x', parameters: {} } }], messages: [msgs[0], { role: 'user', content: t }] }) })).text();
  await say('Udělej web pro školu'); assert.ok(got.some((b) => b.model === 'q/silny') && got.every((b) => (b.model === 'q/silny') === b.messages[0].content.includes(LJ.skills.web[0])));
  got.length = 0; await say('ahoj'); assert.ok(got.length && got.every((b) => b.messages[0].content === 'ZÁKLAD'), 'bez oboru beze změny');
  got.length = 0; glmOn = true; await say('ahoj'); assert.deepStrictEqual(Object.fromEntries(got.map((b) => [b.model, b.reasoning_effort])), { 'p/slaby': undefined, 'z-ai/glm-5.3-flash': 'low' }, 'méně přemýšlení jen tomu, kdo se upřemýšlí');
  // záložní cesta (než naběhne OmniRoute) řadí stejně; záložní tierlisty zůstávají za vlastními modely tieru
  fs.writeFileSync(low, JSON.stringify({ skills: { web: { models: { weber: 0.7, coder: 0.3 } } } })); S.load(low); fs.unlinkSync(low);
  const px = require('../src/proxy'), mk = (key) => ({ key, provider: key.split('/')[0], id: key.split('/')[1], usable: true });
  const models = ['q/coder', 'p/weber', 'z/weber'].map(mk), st = { tierlists: { defs: [] } }, T = require('../src/tiers'), keep = [T.order, T.isTier];
  T.order = () => [{ ...models[0], tier: 'max' }, { ...models[1], tier: 'max' }, { ...models[2], tier: 'mid' }]; T.isTier = () => true;
  const keys = (skill) => px.candidates({ registry: {}, models, requested: 'max', estTok: 10, settings: st, skill }).map((m) => m.key);
  assert.deepStrictEqual(keys('web'), ['p/weber', 'q/coder', 'z/weber']); assert.deepStrictEqual(keys(null), ['q/coder', 'p/weber', 'z/weber']);
  T.order = () => []; assert.deepStrictEqual(keys('web'), []); [T.order, T.isTier] = keep;
  console.log('model-skills OK'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
