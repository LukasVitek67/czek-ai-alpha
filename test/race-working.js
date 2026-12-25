// Vedoucí model přemýšlí a píše velký soubor (Gemini pošle volání nástroje až celé): závod na něj počká, další model mezitím
// nespouští a rozdělanou práci nezahodí. Když zmlkne nebo píše moc dlouho, vyhraje ten, kdo má odpověď hotovou.
//   node test/race-working.js
'use strict';
const assert = require('assert'); const http = require('http'); const { createRaceProxy } = require('../src/race');
const sse = (o) => `data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const delta = (d, f = null) => sse({ choices: [{ index: 0, delta: d, finish_reason: f }] });
// plán modelu: { think: jak dlouho posílá úvahy (kus co 100 ms), quiet: ticho po nich, args: délka volání }; číslo = za kolik ms odpoví textem
async function lab(plan, opts = {}) {
  let started = []; const logs = [];
  const up = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c; const { model } = JSON.parse(raw), p = plan[model]; started.push([model, Date.now()]); let open = true; res.on('close', () => { open = false; });
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (typeof p === 'number') { await wait(p); if (open) res.end(delta({ content: 'hotovo' }, 'stop') + sse('[DONE]')); return; }
    for (const end = Date.now() + p.think; open && Date.now() < end; await wait(100)) res.write(delta({ reasoning_content: 'píšu ' }));
    await wait(p.quiet || 0); if (!open || p.args == null) return;
    res.end(delta({ tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'write', arguments: JSON.stringify({ filePath: 'a.js', content: 'x'.repeat(p.args) }) } }] }) + delta({}, 'tool_calls') + sse('[DONE]'));
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const pool = Object.keys(plan);
  const px = createRaceProxy({ target: () => 'http://127.0.0.1:' + up.address().port, candidates: () => Object.assign([...pool], { racers: 2 }), n: () => 2, escalateMs: 300, graceMs: 40, firstOutputMs: 8000, qualityFirst: () => true, qualityHeadStartMs: 100,
    provenAgent: (m) => m.startsWith('silny'), workGapMs: 700, workMaxMs: 1800, workWeakMs: 3000, workBackupMs: 1200, log: (...a) => logs.push(a), ...opts });
  const url = await px.listen(0);
  const step = async (user = 'a') => {
    started = []; const t = Date.now(); const r = await fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' }, body: JSON.stringify({ model: 'zdarma-max', stream: true, tools: [{ type: 'function', function: { name: 'write', parameters: { type: 'object', properties: {} } } }], messages: [{ role: 'user', content: user }] }) });
    const text = await r.text(); return { winner: r.headers.get('x-czek-race-winner'), ms: Date.now() - t, text, started: started.map(([m, at]) => [m, at - t]) };
  };
  return { step, logs, px, end: async () => { up.closeAllConnections(); up.close(); await px.close(); } };
}
(async () => {
  // píše 0,9 s: nikdo další se nespustí a jeho volání dojde celé
  let l = await lab({ 'silny/pise': { think: 900, args: 6000 }, 'slaby/hned': 20 }), r = await l.step();
  assert.strictEqual(r.winner, 'silny/pise'); assert.deepStrictEqual(r.started.map(([m]) => m), ['silny/pise'], 'další model se nespustil'); assert.ok(r.text.includes('x'.repeat(6000))); await l.end();
  // píše dlouho: po workBackupMs se spustí záloha, její hotová odpověď ale čeká
  l = await lab({ 'silny/pise': { think: 2000, args: 9000 }, 'slaby/hned': 20 }); r = await l.step();
  assert.strictEqual(r.winner, 'silny/pise'); const b = r.started.find(([m]) => m === 'slaby/hned'); assert.ok(b && b[1] >= 1150, 'záloha až po chvíli: ' + JSON.stringify(r.started)); await l.end();
  // zmlkne uprostřed: po workGapMs vyhraje záloha; píše přes workWeakMs: taky, a je-li záloha stejně ověřená, už po workMaxMs
  l = await lab({ 'silny/zmlkne': { think: 400 }, 'slaby/hned': 20 }); r = await l.step(); assert.strictEqual(r.winner, 'slaby/hned'); assert.ok(r.ms > 1000 && r.ms < 2600, r.ms + ' ms'); await l.end();
  l = await lab({ 'silny/vecne': { think: 7000, args: 10 }, 'slaby/hned': 20 }); r = await l.step(); assert.strictEqual(r.winner, 'slaby/hned'); assert.ok(r.ms > 2900 && r.ms < 4200, r.ms + ' ms'); await l.end();
  l = await lab({ 'silny/vecne': { think: 7000, args: 10 }, 'silny/hned': 20 }); r = await l.step(); assert.strictEqual(r.winner, 'silny/hned'); assert.ok(r.ms > 1700 && r.ms < 2700, r.ms + ' ms'); await l.end();
  // kdo na úlohách agenta vždycky selhal, je v Max jen záchrana, i když ho pořadí tieru má první
  l = await lab({ 'jiny/selhal': 20, 'jiny/novy': 60 }, { failedAgent: (m) => m === 'jiny/selhal' }); r = await l.step(); assert.deepStrictEqual([r.winner, r.started[0][0]], ['jiny/novy', 'jiny/novy']); await l.end();
  // neověřený model přednost nemá, vypínač vrátí staré chování
  l = await lab({ 'jiny/pise': { think: 900, args: 6000 }, 'slaby/hned': 20 }); assert.strictEqual((await l.step()).winner, 'slaby/hned'); await l.end();
  process.env.ZDARMA_RACE_WORKING = '0'; l = await lab({ 'silny/pise': { think: 900, args: 6000 }, 'slaby/hned': 20 }); assert.strictEqual((await l.step()).winner, 'slaby/hned'); await l.end(); delete process.env.ZDARMA_RACE_WORKING;
  // psaní není čekání: pět velkých souborů po sobě vedoucího nesesadí
  l = await lab({ 'silny/pise': { think: 800, args: 60000 }, 'silny/rychly': 60 }, { effort: () => 1 }); const lead = []; for (let i = 0; i < 5; i++) lead.push((await l.step('soubor ' + i)).started[0][0]);
  assert.deepStrictEqual(lead, Array(5).fill('silny/pise')); await l.end();
  console.log('race-working OK');
})().catch((e) => { console.error(e); process.exit(1); });
