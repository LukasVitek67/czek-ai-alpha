// Lokální AI se SKUTEČNÝM motorem a modelem: stáhne je do dočasné složky, spustí, vyzkouší volání nástroje a pak s ním nechá agenta
// opravit projekt (test/bench-real/repo.mjs). Bere GB dat a výkon počítače, proto běží na GitHubu (.github/workflows/local-ai.yml).
//   OPENCODE_BIN=<opencode> node test/local-ai-live.js <id modelu | autor/název:varianta> <složka na výsledky>   FIXTURES=bugfix,repo  THINK=full|short|off  LIVE_DATA=<složka modelů>
'use strict';
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawnSync } = require('node:child_process');
const { createLocalAi } = require('../src/localAi');
const [id, out = '.tmp/local-live'] = process.argv.slice(2), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), data = process.env.LIVE_DATA || fs.mkdtempSync(path.join(os.tmpdir(), 'czek-live-'));
(async () => {
  const acts = [], ai = createLocalAi({ data: () => data, log: (m) => console.log(m), onActivity: (a) => { if (a.phase === 'reading' && a.pct) acts.push(a.pct); } }); let s = await ai.status(), model = id;
  console.log('počítač:', JSON.stringify(s.hw), '\ndoporučeno:', s.pick); for (const m of s.models) console.log(' ', m.id, m.gb + ' GB', JSON.stringify(m.fit));
  if (process.env.THINK) await ai.operation('options', { think: process.env.THINK }); if (process.env.CTX) await ai.operation('options', { context: Number(process.env.CTX) });
  if (/\//.test(id)) model = (await ai.operation('custom', { text: id })).added; const t0 = Date.now(); let last = '';
  await ai.operation('get', { id: model }); for (;;) { s = await ai.status(); if (!s.job) break; const line = `${s.job.step} ${Math.round(s.job.got / 1e6)}/${Math.round(s.job.total / 1e6)} MB`; if (s.job.step !== last) { console.log(Math.round((Date.now() - t0) / 1000) + ' s', line); last = s.job.step; } await sleep(1000); }
  if (s.error) { console.log('CHYBA:', JSON.stringify(s.error)); try { console.log(fs.readFileSync(path.join(data, 'logs', 'local-ai.log'), 'utf8').slice(-3000)); } catch {} process.exit(1); }
  const row = s.models.find((m) => m.id === model), res = { model, id, at: new Date().toISOString(), cpu: s.hw.cpu, ram: s.hw.ramGb, gpus: s.hw.gpus, prepareS: Math.round((Date.now() - t0) / 1000), context: s.running.context, where: s.running.where, first: row.stats, think: process.env.THINK || 'full', runs: [] };
  console.log('běží:', JSON.stringify(s.running), 'zkouška:', JSON.stringify(row.stats));
  // druhé spuštění po uspání: začátek chatu se má načíst z disku, ne počítat znovu
  const p = await ai.provider(); fs.mkdirSync(out, { recursive: true });
  for (const f of (process.env.FIXTURES || 'bugfix').split(',').filter(Boolean)) {
    acts.length = 0; const r = await new Promise((resolve) => { const c = require('node:child_process').spawn(process.execPath, [path.join(__dirname, 'bench-real', 'repo.mjs'), path.join(__dirname, '..'), model, out], { env: { ...process.env, BENCH_FIXTURE: f, BENCH_URL: p.config.options.baseURL, BENCH_LOCAL_KEY: p.key, BENCH_CTX: String(p.config.models[model].limit.context), TAG: '-' + (process.env.THINK || 'full') }, stdio: ['ignore', 'pipe', 'inherit'] }); let t = ''; c.stdout.on('data', (d) => { t += d; process.stdout.write(d); }); c.on('exit', () => resolve(t.trim().split('\n').at(-1))); });
    s = await ai.status(); res.runs.push({ fixture: f, line: r, stats: s.models.find((m) => m.id === model).stats });
  }
  fs.writeFileSync(path.join(out, `live-${model.replace(/\W+/g, '_')}-${process.env.THINK || 'full'}.json`), JSON.stringify(res, null, 1)); console.log(JSON.stringify(res, null, 1)); await ai.close();
  try { fs.copyFileSync(path.join(data, 'logs', 'local-ai.log'), path.join(out, `motor-${model.replace(/\W+/g, '_')}.log`)); } catch {} if (!process.env.LIVE_DATA) fs.rmSync(data, { recursive: true, force: true }); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
