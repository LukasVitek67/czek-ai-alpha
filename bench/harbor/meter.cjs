// Proxy na hostiteli mezi kontejnery a poskytovatelem: klíč zná jen ona (kontejner dostane jednorázový token), 429 a výpadky počká, spočítá volání.
// Cesta /<varianta>/<běh>/v1/chat/completions; u czek-ai přidá edit_many stejně jako appka (src/editMany.js).
//   KEY_FILE=<keys.json> KEY_ID=nvidia UPSTREAM=<…/chat/completions> UP_MODEL=<model> BENCH_TOKEN=… node meter.cjs <port> <záznam.jsonl>
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), E = require(path.join(__dirname, '../../src/editMany')), [port, log] = process.argv.slice(2);
const K = JSON.parse(fs.readFileSync(process.env.KEY_FILE, 'utf8')).providers[process.env.KEY_ID], KEY = typeof K === 'string' ? K : K.key, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), MAX = Number(process.env.MAX_PARALLEL) || 6; let running = 0, dead = 0; // dead = kolikrát po sobě poskytovatel model nenašel (1. 1. 2027 Qwen4 u NVIDIE uprostřed běhu zmizel)
const slot = async () => { while (running >= MAX) await sleep(100); running++; };
http.createServer((q, r) => { const all = []; q.on('data', (c) => all.push(c)).on('end', async () => {
  const fail = (c, m) => { if (!r.headersSent) r.writeHead(c, { 'content-type': 'application/json' }); r.end(JSON.stringify({ error: { message: m } })); }, m = /^\/(\w+)\/(\w+)\/v1\/chat\/completions/.exec(q.url);
  if (q.headers.authorization !== 'Bearer ' + process.env.BENCH_TOKEN) return fail(401, 'token'); if (!m) { r.writeHead(200, { 'content-type': 'application/json' }); return r.end('{"data":[]}'); }
  let j; try { j = JSON.parse(Buffer.concat(all)); } catch { return fail(400, 'json'); } const [, arm, trial] = m, t0 = Date.now(); j.model = process.env.UP_MODEL; j.stream_options = { include_usage: true }; if (process.env.EFFORT) j.reasoning_effort = process.env.EFFORT;
  if (arm === 'czek') { if (j.tools) j.tools = E.withEditMany(j.tools, j.model); j.messages = E.foldCalls(j.messages); }
  const gone = new AbortController(); r.on('close', () => { if (!r.writableFinished) gone.abort(); }); await slot(); let waits = 0;
  try { for (let i = 0; i < 14; i++) { if (gone.signal.aborted) return; let u; try { u = await fetch(process.env.UPSTREAM, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY }, body: JSON.stringify(j), signal: AbortSignal.any([gone.signal, AbortSignal.timeout(600000)]) }); } catch { waits++; await sleep(2000 + i * 1000); continue; }
    if (u.status === 404) { dead++; fs.appendFileSync(log, JSON.stringify({ arm, trial, status: 404 }) + '\n'); if (dead >= 12) { console.log('model u poskytovatele není, končím'); process.exit(3); } await u.body?.cancel(); await sleep(15000); continue; } dead = 0;
    if (u.status === 429 || u.status >= 500) { waits++; await u.body?.cancel(); await sleep(Math.min(30000, 3000 + i * 3000)); continue; }
    if (!u.ok) { const t = (await u.text()).slice(0, 600); fs.appendFileSync(log, JSON.stringify({ arm, trial, status: u.status, t }) + '\n'); return fail(u.status, t); }
    if (arm === 'czek') E.expandResponse(r); r.writeHead(200, { 'content-type': 'text/event-stream' }); let tail = ''; try { for await (const c of u.body) { tail = (tail + Buffer.from(c).toString('utf8')).slice(-4000); r.write(Buffer.from(c)); } } catch {} r.end();
    let use = null; for (const l of tail.split('\n')) if (l.startsWith('data: {')) { try { use = JSON.parse(l.slice(6)).usage || use; } catch {} }
    fs.appendFileSync(log, JSON.stringify({ arm, trial, at: t0, ms: Date.now() - t0, waits, in: use?.prompt_tokens ?? null, out: use?.completion_tokens ?? null }) + '\n'); return; }
  fail(503, 'upstream limit'); } finally { running--; }
}); }).listen(Number(port), '0.0.0.0', () => console.log('proxy', port));
