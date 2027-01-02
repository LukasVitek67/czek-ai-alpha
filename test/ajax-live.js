// SKUTEČNÝ Ajax (6 GB, motor llama.cpp) odpovídá na otázky s ověřitelnou odpovědí přes src/localAi/research.js. Bere GB a výkon, běží na GitHubu (.github/workflows/ajax.yml).
//   node test/ajax-live.js <složka na výsledky> [id modelu = ajax-9b]   KTERE=web|soubory|<jméno,…>  MIN=<minut na otázku>  LIVE_DATA=<složka modelů>  THINK=full|short|off
'use strict';
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { createLocalAi } = require('../src/localAi'), { createResearch } = require('../src/localAi/research');
const [out = '.tmp/ajax-live', id = 'ajax-9b'] = process.argv.slice(2), data = process.env.LIVE_DATA || fs.mkdtempSync(path.join(os.tmpdir(), 'czek-ajaxlive-')), root = path.join(__dirname, '..'), J = async (u) => (await fetch(u, { headers: { 'user-agent': 'czek-ai' } })).json(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// správnou odpověď na čerstvé údaje zjistí zkouška sama z oficiálního zdroje, ať nezastará
const OTAZKY = [
  ['node-lts', 'What is the newest LTS release of Node.js (exact version number) and what is its codename?', async () => { const v = (await J('https://nodejs.org/dist/index.json')).find((x) => x.lts); return [new RegExp(esc(v.version.slice(1))), new RegExp(v.lts, 'i')]; }],
  ['rfc', 'Which RFC replaced RFC 7231 and in which month and year was it published?', async () => [/9110/, /June 2022|2022-06|6\/2022|červ(?:en|na|nu) 2022/i]],
  ['sqlite', 'In SQLite, what is the default value of SQLITE_MAX_VARIABLE_NUMBER in versions after 3.32.0?', async () => [/32[, .]?766/]],
  ['liberec', 'Kolik obyvatel měl Liberec k 1. lednu 2025 podle Českého statistického úřadu?', async () => [/108[  .,]?090/]],
  ['electron', 'Which Chromium major version and which Node.js version does Electron 43.0.0 ship with?', async () => { const v = (await J('https://releases.electronjs.org/releases.json')).find((x) => x.version === '43.0.0'); return [new RegExp(v.chrome.split('.')[0]), new RegExp(esc(v.node))]; }],
  ['ajax', 'Na jakém základním modelu je postavený Ajax 9B od PewDiePieho a kolik bodů má v testu GAIA (verze v plné přesnosti)?', async () => [/Qwen ?3[.,]5/i, /54[.,]7/]],
  ['python', 'Kdy přesně (rok a měsíc) končí bezpečnostní podpora Pythonu 3.11?', async () => [/2027/, /říj(?:en|na|nu)|October|10/i]],
  ['vymysl', 'What does the function fs.readFileQuantum() in Node.js return?', async () => [/(?:not|no|doesn|isn|neex|couldn|could not|unable|nenaš)/i]],
  ['log-soubor', 'Po kolika dnech se maže úplný log a kde v kódu je to nastavené?', async () => [/\b30\b/, /fullLog\.js/], ['docs/agent/16-zaznamy-a-monitor.md', 'src/fullLog.js']],
  ['port-soubor', 'Which file and line decides that the local AI engine frees the memory after five idle minutes, and what is the exact flag name?', async () => [/--sleep-idle-seconds/, /catalog\.js/], ['src/localAi']],
  ['zmena-soubor', 'Ve kterém souboru se při stahování nové verze ověřuje otisk SHA-256 a jak se jmenuje funkce, která instalátor stahuje?', async () => [/releaseUpdate\.js/, /download/], ['src']],
];
(async () => {
  const want = process.env.KTERE || 'vse', list = OTAZKY.filter(([n]) => want === 'vse' || (want === 'web' ? !/soubor/.test(n) : want === 'soubory' ? /soubor/.test(n) : want.split(',').includes(n)));
  const ai = createLocalAi({ data: () => data, log: (m) => console.log(m) }); let s = await ai.status(); console.log('počítač:', JSON.stringify(s.hw)); if (process.env.THINK) await ai.operation('options', { think: process.env.THINK }); if (process.env.CTX) await ai.operation('options', { context: Number(process.env.CTX) });
  const t0 = Date.now(); await ai.operation('get', { id }); for (let last = ''; ; await sleep(1000)) { s = await ai.status(); if (!s.job) break; if (s.job.step !== last) { last = s.job.step; console.log(Math.round((Date.now() - t0) / 1000) + ' s', last); } }
  if (s.error) { console.log('CHYBA:', JSON.stringify(s.error)); try { console.log(fs.readFileSync(path.join(data, 'logs', 'local-ai.log'), 'utf8').slice(-3000)); } catch { /* nic */ } process.exit(1); } console.log('běží:', JSON.stringify(s.running), JSON.stringify(s.models.find((m) => m.id === id).stats)); const port = await ai.listen(), p = await ai.provider();
  const r = createResearch({ log: (m) => console.log(m), limitMs: Number(process.env.MIN || 15) * 60000, model: () => ({ id, key: p.key, url: `http://127.0.0.1:${port}/v1`, context: s.running.context, rps: s.models.find((m) => m.id === id).stats?.read }) }), rows = []; fs.mkdirSync(out, { recursive: true });
  for (const [name, question, truth, files] of list) {
    const want = await truth().catch((e) => { console.log('pravda nejde zjistit', name, e.message); return []; }), steps = []; let x; try { x = await r.ask({ question, files, dir: root }, { onStep: (q) => { steps.push(q.kind + ': ' + q.what); console.log('   ', q.kind, String(q.what).slice(0, 110)); } }); } catch (e) { x = { ok: false, text: '', ms: 0, calls: 0, read: [], why: e.message }; }
    const hit = want.map((re) => re.test(x.text.replace(/[\u00a0\u202f\u2009]/g, ' '))), good = want.length > 0 && hit.every(Boolean); rows.push({ name, good, hit, question, text: x.text, ms: x.ms, calls: x.calls, read: x.read?.map((q) => q.url), removed: x.removed, why: x.why, doubt: x.doubt, proof: x.proof, excerpt: x.excerpt, tps: x.tps, steps, think: x.steps?.map((q) => q.think) }); console.log(`${good ? 'SPRÁVNĚ' : 'ŠPATNĚ '} ${name} ${Math.round(x.ms / 1000)} s, ${x.calls} nástrojů${x.doubt?.length ? ', NEPOTVRZENO ' + x.doubt.join(' ') : ''}\n${x.text}\n${(x.proof || []).map((l) => '  > ' + l).join('\n')}\n${x.excerpt ? 'ÚRYVKY: ' + x.excerpt.slice(0, 1800).replace(/\n/g, ' / ') : ''}\n`);
    fs.writeFileSync(path.join(out, `ajax-${id}-${process.env.THINK || 'full'}-${want ? process.env.KTERE || 'vse' : ''}.json`.replace(/[,/]/g, '_')), JSON.stringify({ id, think: process.env.THINK || 'full', hw: s.hw, running: s.running, rows }, null, 1));
  }
  console.log(`${id}: ${rows.filter((q) => q.good).length} z ${rows.length}`); await ai.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
