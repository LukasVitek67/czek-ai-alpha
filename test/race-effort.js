// Max a Code: vede ten, kdo úkol nejspíš dokončí dřív = kolik kroků na úkoly potřebuje (src/evidence.js efforts) × jak
// rychle teď odpovídá. Neměřený model drží své místo; plný zdroj („Provider returned error“) nemá pauzu na hodiny.
//   node test/race-effort.js
'use strict';
const assert = require('assert'); const http = require('http'); const E = require('../src/evidence'); const { createRaceProxy } = require('../src/race');
const sse = (o) => `data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`, wait = (ms) => new Promise((r) => setTimeout(r, ms));

{ // poměr kroků: každá úloha vůči svému mediánu, jen úspěšné běhy jednoho modelu, úloha s míň než 3 modely se nepočítá
  const at = new Date(Date.now() - 86400000).toISOString(), run = (steps, fixture = 'repo', o = {}) => ({ ok: true, steps, fixture, at, kind: 'solo', wallS: 100, ...o });
  const m = { bystry: [run(8), run(4, 'feature')], bezny: [run(20), run(8, 'feature')], pomaly: [run(40), run(16, 'feature')], jenjeden: [run(5, 'bugfix')], neuspech: [run(9, 'repo', { ok: false })], zavod: [run(9, 'repo', { kind: 'routed' })], stary: [run(9, 'repo', { at: '2026-01-01T00:00:00Z' })] };
  assert.deepStrictEqual(E.efforts(m), { bystry: 0.45, bezny: 1, pomaly: 2 });
  const x = E.matcher(m, Date.now()); assert.strictEqual(x.effort('z-kilo/firma/bystry:free'), 0.45); assert.strictEqual(x.effort('neznámý'), null);
  // kdo sám vždycky selhal: stačí jeden čerstvý běh, úspěch, starý běh nebo závod se nepočítá, pomalý úspěch není selhání
  const f = E.matcher({ vzdy: [run(9, 'repo', { ok: false })], obcas: [run(9, 'repo', { ok: false }), run(9)], davno: [run(9, 'repo', { ok: false, at: new Date(Date.now() - 60 * 86400000).toISOString() })], zavod: [run(9, 'repo', { ok: false, kind: 'routed' })], loudavy: [run(9, 'repo', { wallS: 9999 })] }, Date.now()); assert.deepStrictEqual(['x/vzdy:free', 'obcas', 'davno', 'zavod', 'loudavy', 'neznámý'].map(f.failed), [true, false, false, false, false, false]);
  // pořadí ověřených: rychlost na stejné úloze má přednost před tím, že někdo má o běh víc (dřív rozhodoval jen počet běhů)
  const t = (wallS, fixture) => ({ ok: true, wallS, steps: 10, fixture, at, kind: 'solo' }), q = { svizny: [t(100, 'repo'), t(40, 'feature'), t(50, 'repo')], volny: [t(300, 'repo'), t(120, 'feature'), t(300, 'repo'), t(290, 'repo')], stred: [t(200, 'repo'), t(80, 'feature'), t(200, 'repo')] };
  assert.deepStrictEqual(Object.keys(E.proven(q, Date.now(), E.QUALITY)), ['svizny', 'stred', 'volny']);
  assert.strictEqual(E.recordsFrom({ model: 'a/b', fixture: 'repo', at, success: true, wallS: 90, steps: 12 })[0].steps, 12);
  assert.deepStrictEqual(Object.keys(E.summarize([{ key: 'b', ...run(12), source: 's' }]).b[0]).includes('steps'), true);
}

async function lab(answer, pool, opts) {
  let started = []; const logs = [];
  const up = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c; const { model } = JSON.parse(raw); started.push(model); const a = answer[model];
    if (typeof a === 'string') { res.writeHead(429, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: a } })); return; }
    res.writeHead(200, { 'content-type': 'text/event-stream' }); const t = setTimeout(() => res.end(sse({ choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }] }) + sse('[DONE]')), a); res.on('close', () => clearTimeout(t));
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const px = createRaceProxy({ target: () => 'http://127.0.0.1:' + up.address().port, candidates: () => Object.assign([...pool], { racers: 2 }), n: () => 2, escalateMs: 5000, graceMs: 40, firstOutputMs: 8000, qualityFirst: () => true, qualityHeadStartMs: 300, log: (m, d) => logs.push([m, d]), ...opts });
  const url = await px.listen(0);
  const step = async (user) => { started = []; const r = await fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' }, body: JSON.stringify({ model: 'zdarma-max', stream: true, tools: [{ type: 'function', function: { name: 'read', parameters: {} } }], messages: [{ role: 'user', content: user }] }) }); await r.text(); return { lead: started[0], started: [...started] }; };
  return { step, logs, end: async () => { up.closeAllConnections(); up.close(); await px.close(); } };
}
(async () => {
  const realNow = Date.now; let shift = 0;
  const effort = (m) => ({ 'm/dlouhy': 1.3, 'm/bystry': 0.3 })[m] ?? null;
  let l = await lab({ 'm/dlouhy': 20, 'm/bystry': 20 }, ['m/dlouhy', 'm/bystry'], { effort }); assert.strictEqual((await l.step('a')).lead, 'm/bystry', 'míň kroků vede'); await l.end();
  l = await lab({ 'm/dlouhy': 20, 'm/bystry': 20 }, ['m/dlouhy', 'm/bystry'], { effort, qualityFirst: () => false, hedgeMs: 300 }); assert.strictEqual((await l.step('a')).lead, 'm/dlouhy', 'jen v Max a Code'); await l.end();
  l = await lab({ 'm/x': 20, 'm/bystry': 20, 'm/dlouhy': 20 }, ['m/dlouhy', 'm/x', 'm/bystry'], { effort, candidates: () => Object.assign(['m/dlouhy', 'm/x', 'm/bystry'], { racers: 3 }), n: () => 3 }); assert.strictEqual((await l.step('a')).lead, 'm/bystry'); await l.end();
  // jinak stejně dobří: vede ten, kdo teď odpovídá rychleji, a malý rozdíl vedoucího konverzace nesesadí
  const same = () => 1, speed = { 'm/a': 900, 'm/b': 30 };
  l = await lab(speed, ['m/a', 'm/b'], { effort: same, qualityHeadStartMs: 20 }); for (let i = 0; i < 4; i++) await l.step('x' + i); // obě mají měření (b vyhrává, a se ruší → měří jen výherce)
  assert.strictEqual((await l.step('y')).lead, 'm/b', 'rychlejší vede'); await l.end();
  // bystrý, který se teď neozývá včas: vede jen, dokud se to vyplatí, pak ho vystřídá pohotový (měří se i zrušené starty)
  l = await lab({ 'm/bystry': 4000, 'm/dlouhy': 20 }, ['m/bystry', 'm/dlouhy'], { effort }); const leads = []; for (let i = 0; i < 7; i++) leads.push((await l.step('v' + i)).lead);
  assert.strictEqual(leads[0], 'm/bystry'); assert.strictEqual(leads.at(-1), 'm/dlouhy', leads.join()); await l.end();
  // jeden chat vede jeden model: podobně rychlí se nestřídají, výpadek vedení předá a návrat ho nebere zpátky
  { const speed2 = { 'm/a': 60, 'm/b': 60, 'm/c': 60 }, three = ['m/a', 'm/b', 'm/c']; l = await lab(speed2, three, { effort: same, qualityHeadStartMs: 100, candidates: () => Object.assign([...three], { racers: 3 }) }); const lead = [], chat = async () => { const s = await l.step('pořád tenhle úkol'); lead.push(s.lead + '/' + s.started.length); };
    for (let i = 0; i < 3; i++) await chat(); speed2['m/a'] = 'Rate limit exceeded'; await chat(); speed2['m/a'] = 5; shift += 120000; for (let i = 0; i < 3; i++) await chat();
    assert.deepStrictEqual(lead.slice(0, 3), ['m/a/1', 'm/a/1', 'm/a/1'], lead.join()); assert.match(lead[3], /^m\/a\//); const next = lead[4]; assert.match(next, /^m\/[bc]\/1$/, lead.join()); assert.deepStrictEqual(lead.slice(4), [next, next, next], lead.join()); await l.end(); }
  // plný zdroj: i po mnoha odmítnutích za sebou nejvýš 10 min; opravdový limit roste dál
  Date.now = () => realNow() + shift;
  for (const [text, max] of [['[429]: Provider returned error', 10], ['Rate limit exceeded', 1e9]]) {
    l = await lab({ 'm/plny': text, 'm/ok': 5 }, ['m/plny', 'm/ok'], { effort: () => null }); for (let i = 0; i < 7; i++) { await l.step('z' + i); shift += 3 * 3600000; }
    const longest = Math.max(0, ...l.logs.map(([, d]) => (d?.model === 'm/plny' && d.ms) || 0)) / 60000; if (max === 10) assert.ok(longest <= 10 && longest > 2, `pauza ${longest} min`); else assert.ok(longest > 60, `skutečný limit roste: ${longest} min`); await l.end();
  }
  Date.now = realNow; console.log('race-effort OK');
})().catch((e) => { console.error(e); process.exit(1); });
