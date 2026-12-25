// Kdo se v závodě neozývá, nezabírá v něm místo (src/race.js, heard); na mlčícího se nečeká s hotovou odpovědí;
// Gemini Flash-Lite startuje jako běžný závodník, dokud nevyčerpá denní díl. ZDARMA_RACE_MUTE=0 = dřívější chování.
//   node test/race-mute.js
'use strict';
const assert = require('assert'); const fs = require('fs'); const http = require('http'); const os = require('os'); const path = require('path');
const { createRaceProxy } = require('../src/race');
const sse = (o) => `data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`;
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-mute-')), 'ttft.json');

/** answer: model → ms do odpovědi; chybí = mlčí. Vrátí kroky { started, winner, ms }. */
async function lab(answer, pool, opts = {}) {
  let started = []; const logs = [];
  const up = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    const { model } = JSON.parse(raw); started.push(model);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (answer[model] == null) return;
    const t = setTimeout(() => res.end(sse({ choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }] }) + sse('[DONE]')), answer[model]); res.on('close', () => clearTimeout(t));
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const { racers = 2, ...o } = opts;
  const px = createRaceProxy({ target: () => 'http://127.0.0.1:' + up.address().port, candidates: () => Object.assign([...pool], { racers }), n: () => racers, hedgeMs: 20, escalateMs: 2500, graceMs: 50,
    firstOutputMs: 8000, qualityFirst: () => true, qualityHeadStartMs: 20, mute: { s: 1.2, prior: 0.3, ms: 60000 }, log: (m) => logs.push(m), ...o });
  const url = await px.listen(0);
  const step = async (user = 'úloha') => {
    started = []; const t0 = Date.now();
    const r = await fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' },
      body: JSON.stringify({ model: 'zdarma-max', stream: true, tools: [{ type: 'function', function: { name: 'read', parameters: {} } }], messages: [{ role: 'user', content: user }] }) });
    await r.text(); return { started: [...started], winner: r.headers.get('x-czek-race-winner'), ms: Date.now() - t0 };
  };
  return { step, logs, end: async () => { up.closeAllConnections(); up.close(); await px.close(); } };
}

(async () => {
  // 1) druhý závodník mlčí → po chvíli jeho místo dostane náhradník; paměť přežije restart; vypínač
  const A = { 'm/lead': 400, 'm/next': 300 }, P = ['m/lead', 'm/dumb', 'm/next'];
  let l = await lab(A, P, { ttftFile: file }); const seen = [];
  for (let i = 0; i < 5; i++) seen.push((await l.step('úloha ' + i)).started);
  assert.ok(seen[0].includes('m/dumb') && !seen[0].includes('m/next'), 'napřed závodí podle pořadí: ' + JSON.stringify(seen));
  assert.ok(!seen[4].includes('m/dumb') && seen[4].includes('m/next'), 'mlčící ztratil místo: ' + JSON.stringify(seen));
  assert.ok(l.logs.some((m) => /m\/dumb se neozývá/.test(m)), 'v logu je proč');
  await new Promise((r) => setTimeout(r, 700)); await l.end();
  l = await lab(A, P, { ttftFile: file }); assert.ok(!(await l.step()).started.includes('m/dumb'), 'pamatuje si to i po restartu'); await l.end();
  process.env.ZDARMA_RACE_MUTE = '0';
  l = await lab(A, P, { ttftFile: file }); let k = 0; for (let i = 0; i < 5; i++) if ((await l.step('x' + i)).started.includes('m/dumb')) k++;
  assert.strictEqual(k, 5, 'vypínač = závodí pořád'); await l.end(); delete process.env.ZDARMA_RACE_MUTE;

  // 2) malý odpověděl hned: na silného, který mlčí pořád, se nečeká; na silného, který to obvykle stihne, ano
  l = await lab({ 'm/tiny-3b': 30 }, ['m/strong', 'm/tiny-3b'], { graceSmallMs: 6000 }); const w = []; for (let i = 0; i < 3; i++) w.push((await l.step('y' + i)).ms); await l.end();
  assert.ok(w[2] < 700, 'na mlčícího se nečeká s hotovou odpovědí: ' + w);
  l = await lab({ 'm/tiny-3b': 30, 'm/strong': 500 }, ['m/strong', 'm/tiny-3b'], { graceSmallMs: 6000 }); const s = await l.step(); await l.end();
  assert.strictEqual(s.winner, 'm/strong', 'na silného, který odpovídá, se počká');

  // 3) Flash-Lite není vzácný do denního dílu, potom čeká jako ostatní s malým limitem
  l = await lab({ 'gemini/gemini-3.1-flash-lite': 30 }, ['m/lead', 'gemini/gemini-3.1-flash-lite'], { litePerDay: 1, mute: { s: 99 }, graceSmallMs: 100 });
  const g1 = await l.step('z1'), g2 = await l.step('z2'); await l.end();
  assert.ok(g1.ms < 2200 && g2.ms >= 2400, `v dílu hned, nad ním až po eskalaci: ${g1.ms}, ${g2.ms} ms`);
  console.log(`race-mute OK (mlčící vyřazen po ${seen.findIndex((x) => !x.includes('m/dumb'))} krocích; hotová odpověď čekala ${w[0]} → ${w[2]} ms)`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
