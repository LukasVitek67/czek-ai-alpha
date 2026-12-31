// Lokální AI (src/localAi): výběr modelu podle počítače, stažení s navázáním, start motoru, ústup při nedostatku paměti, brána pro chat,
// vlastní model z Hugging Face, Ollama. Motor i server se soubory jsou napodobeniny; skutečný motor a model: test/local-ai-live.js.
'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), crypto = require('node:crypto'), { spawn } = require('node:child_process');
const catalog = require('../src/localAi/catalog'), { gpusFrom } = require('../src/localAi/hardware'), { fetchFile } = require('../src/localAi/fetchFile'), { createLocalAi, parseRepo, chooseFiles } = require('../src/localAi');
const { whyFailed } = require('../src/localAi/engine'), GB = 1024 ** 3, sha = (b) => crypto.createHash('sha256').update(b).digest('hex'), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, what, ms = 15000) => { for (const e = Date.now() + ms; Date.now() < e; await sleep(40)) { const v = await f(); if (v) return v; } throw new Error('nedočkal jsem se: ' + what); };
(async () => {
  // ---- počítač → model
  const pc = (ramGb, gpus = [], more) => ({ platform: 'win32', arch: 'x64', ramGb, gpus, diskGb: 500, ...more }), nv = (gb) => [{ name: 'RTX', vendor: 'nvidia', gb, shared: false }], own = [{ name: 'Radeon 760M', vendor: 'amd', gb: 8, shared: true }];
  const row = (hw, id) => catalog.plan(hw).rows.find((r) => r.id === id).fit;
  assert.equal(catalog.plan(pc(32, nv(12))).pick, 'qwen4-35b'); assert.equal(row(pc(32, nv(12)), 'qwen4-35b').where, 'split'); assert.equal(row(pc(64, nv(24)), 'qwen4-35b').where, 'gpu');
  assert.deepEqual([row(pc(16, nv(12)), 'qwen4-35b').ok, row(pc(16, nv(12)), 'qwen4-35b').why], [false, 'ram']); assert.equal(row(pc(15.3, own), 'ornith-9b').where, 'shared'); assert.ok(row(pc(16, nv(8)), 'ornith-9b').context >= 32768);
  assert.equal(catalog.plan(pc(7.7)).pick, null); assert.equal(row(pc(32, nv(12), { diskGb: 5 }), 'qwen4-35b').why, 'disk');
  assert.equal(catalog.engineFor(pc(32, nv(12))).kind, 'cuda'); assert.equal(catalog.engineFor(pc(16, own)).kind, 'vulkan'); assert.equal(catalog.engineFor(pc(32, nv(12)), 'cpu').kind, 'vulkan'); assert.equal(catalog.engineFor(pc(16, own, { platform: 'darwin' })), null);
  const g = gpusFrom([{ name: 'AMD Radeon(TM) Graphics', mem: String(0.5 * GB) }, { name: 'NVIDIA GeForce RTX 3060', mem: String(12 * GB) }, { name: 'Microsoft Basic Display Adapter', mem: '0' }, { name: 'Parsec Virtual Display Adapter', mem: '0' }], 32);
  assert.deepEqual(g.map((x) => [x.name, x.vendor, x.gb, x.shared]), [['NVIDIA GeForce RTX 3060', 'nvidia', 12, false], ['AMD Radeon Graphics', 'amd', 16, true]]);
  for (const m of catalog.list()) for (const f of m.files) assert.match(f.sha256, /^[a-f0-9]{64}$/); for (const f of Object.values(catalog.FILES.engine.files)) assert.match(f.sha256, /^[a-f0-9]{64}$/);
  const args = (hw, id, o = {}) => catalog.serverArgs(catalog.list().find((m) => m.id === id), hw, o, { model: 'm.gguf', cache: 'c' }, 1).join(' ');
  assert.match(args(pc(32, nv(12)), 'qwen4-35b'), /--moe-cache-fit .*--spec-type draft-mtp --spec-draft-n-max 2 -bs/); assert.ok(!/moe-cache|-bs|--device/.test(args(pc(16, own), 'ornith-9b'))); assert.match(args(pc(32), 'ornith-9b', { think: 'short' }), /--device none .*--reasoning-budget 1024/); assert.match(args(pc(16, own), 'ornith-9b'), /--host 127\.0\.0\.1 .*--sleep-idle-seconds 300/);
  // ---- odkazy a varianty z Hugging Face
  assert.deepEqual(parseRepo('unsloth/Qwen3.5-9B-GGUF:Q4_K_M'), { repo: 'unsloth/Qwen3.5-9B-GGUF', quant: 'Q4_K_M' }); assert.deepEqual(parseRepo('https://huggingface.co/unsloth/Qwen3.5-9B-GGUF'), { repo: 'unsloth/Qwen3.5-9B-GGUF', quant: null });
  assert.equal(parseRepo('https://huggingface.co/a/b/blob/main/x/m-Q8_0.gguf?download=true').quant, 'x/m-Q8_0.gguf'); for (const bad of ['', 'qwen', '../x/y', 'a/b c', 'https://evil.com/a/b']) assert.equal(parseRepo(bad), null, bad);
  const f = (p) => ({ path: p, size: 1, lfs: { oid: 'a' } }), rows = [f('m-Q8_0.gguf'), f('m-Q4_K_M.gguf'), f('mmproj-F16.gguf'), f('MTP/mtp-m-Q4_K.gguf'), f('UD/m-UD-IQ4_XS-00002-of-00002.gguf'), f('UD/m-UD-IQ4_XS-00001-of-00002.gguf')];
  assert.deepEqual(chooseFiles(rows, null).map((x) => x.path), ['m-Q4_K_M.gguf']); assert.deepEqual(chooseFiles(rows, 'iq4_xs').map((x) => x.path.slice(-19)), ['XS-00001-of-00002.gguf'.slice(-19), 'XS-00002-of-00002.gguf'.slice(-19)]); assert.equal(chooseFiles(rows, 'Q2_K'), null);
  assert.equal(whyFailed(3221225781, '').code, 'dll'); assert.equal(whyFailed(1, 'x ErrorOutOfDeviceMemory').code, 'memory'); assert.match(whyFailed(1, '0.1 E unknown model architecture: foo').message, /unknown model architecture/);

  // ---- soubory: server, který uprostřed spadne a umí Range
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-lai-')), big = crypto.randomBytes(300000), zip = Buffer.from('motor'); let cuts = 1, ranges = 0, created = [];
  const web = http.createServer((q, s) => { let b = ''; q.on('data', (c) => { b += c; }); q.on('end', () => {
    const js = (o, c = 200) => { s.writeHead(c, { 'content-type': 'application/json' }); s.end(JSON.stringify(o)); };
    if (q.url === '/api/tags') return js({ models: [{ name: 'qwen3.5:9b', size: 6.6e9 }, { name: 'nomic-embed-text:latest', size: 1e8 }, { name: 'glm:cloud', size: 0 }, ...created.map((n) => ({ name: n, size: 6.6e9 }))] });
    if (q.url === '/api/create') { const j = JSON.parse(b); assert.equal(j.parameters.num_ctx, 32768); created.push(j.model); return js({ status: 'success' }); }
    if (q.url.endsWith('/api/models/autor/muj')) return js({ sha: 'abc' }); if (q.url.includes('/api/models/autor/muj/tree/abc')) return js([{ path: 'muj-Q4_K_M.gguf', size: big.length, lfs: { oid: sha(big) } }]);
    if (q.url === '/v1/chat/completions') { const j = JSON.parse(b); return js({ choices: [{ message: { content: 'z ollamy ' + j.model } }] }); }
    if (q.url.includes('spatny')) { s.writeHead(200); return s.end(crypto.randomBytes(300000)); } if (!/\.(?:gguf|zip)$/.test(q.url)) return js({}, 404);
    const all = q.url.endsWith('.zip') ? zip : big, from = Number(/bytes=(\d+)-/.exec(q.headers.range || '')?.[1] || 0); if (from) ranges++;
    s.writeHead(from ? 206 : 200); if (cuts > 0 && all === big) { cuts--; s.write(all.subarray(from, from + 120000)); return setTimeout(() => s.destroy(), 30); } s.end(all.subarray(from));
  }); });
  await new Promise((r) => web.listen(0, '127.0.0.1', r)); const W = `http://127.0.0.1:${web.address().port}`, item = { url: W + '/m.gguf', size: big.length, sha256: sha(big) };
  const seen = [], t1 = path.join(base, 'a', 'm.gguf'); await fetchFile(item, t1, { waitMs: 10, onProgress: (n) => seen.push(n) }); assert.equal(sha(fs.readFileSync(t1)), item.sha256); assert.equal(ranges, 1, 'po přerušení navázal'); assert.equal(seen.at(-1), big.length); assert.ok(seen.every((n, i) => !i || n >= seen[i - 1]), 'průběh se nevrací');
  await assert.rejects(fetchFile({ ...item, url: W + '/spatny.gguf' }, path.join(base, 'b.gguf'), { waitMs: 10 }), /poškozený/); assert.ok(!fs.existsSync(path.join(base, 'b.gguf')) && !fs.existsSync(path.join(base, 'b.gguf.part'))); await assert.rejects(fetchFile({ ...item, url: W + '/neni' }, path.join(base, 'c.gguf'), { waitMs: 10 }), /404/);

  // ---- celá cesta s napodobeninou motoru
  process.env.FAKE_ARGS = path.join(base, 'args.jsonl'); const engineArgs = () => fs.readFileSync(process.env.FAKE_ARGS, 'utf8').trim().split('\n').map((l) => JSON.parse(l)); const hw = pc(15.3, own, { platform: process.platform === 'win32' ? 'win32' : 'linux', arch: 'x64' }), acts = []; let changes = [];
  const viaWeb = (u, o) => { const s = String(u); return fetch(/^http:\/\/127\.0\.0\.1:(?:11434|1234|8080)/.test(s) ? s.replace(/^http:\/\/127\.0\.0\.1:\d+/, W) : /^https:\/\/github/.test(s) ? W + '/e.zip' : s.replace('https://huggingface.co', W), o); };
  for (const e of Object.values(catalog.FILES.engine.files)) Object.assign(e, { size: zip.length, sha256: sha(zip) });
  const test = { id: 'zkouska', name: 'Zkouška', rank: 1, kv: 24, max: 131072, active: 1, size: 0.001, repo: 'x/y', rev: 'r', files: [{ path: 'zk.gguf', size: big.length, sha256: sha(big) }] };
  const make = () => createLocalAi({ data: () => base, fetchFn: viaWeb, detect: async () => hw, testModel: test, serverBase: { ollama: W, lmstudio: 'http://127.0.0.1:9', llamacpp: 'http://127.0.0.1:9' }, onChange: (w) => changes.push(w), onActivity: (a) => acts.push(a), spawnFn: (exe, a, o) => spawn(process.execPath, [path.join(__dirname, 'fixtures', 'llama-fake.js'), ...a], { ...o, env: { ...o.env, FAKE_ARGS: process.env.FAKE_ARGS, FAKE_MAXCTX: process.env.FAKE_MAXCTX || '' } }), unpackFn: async (file, dir) => { assert.equal(fs.readFileSync(file, 'utf8'), 'motor'); fs.writeFileSync(path.join(dir, process.platform === 'win32' ? 'llama-server.exe' : 'llama-server'), 'x'); } });
  let url = null; let ai = make(); const idleNow = () => until(async () => { const s = await ai.status(); return !s.job && s; }, 'konec práce');
  let s = await ai.status(); assert.ok(s.supported && s.models.length >= 3 && !s.running && !s.model); assert.equal(await ai.provider(), null, 'bez modelu nic do chatu'); assert.deepEqual(s.servers.map((x) => [x.id, x.count, x.on]), [['ollama', 1, false]]);
  s = await ai.operation('get', { id: 'zkouska' }); assert.equal(s.job.id, 'zkouska'); await assert.rejects(ai.operation('get', { id: 'zkouska' }), /připravuje/); s = await idleNow();
  assert.equal(s.error, null, JSON.stringify(s.error)); assert.equal(s.running.id, 'zkouska'); assert.equal(s.model, 'zkouska'); assert.deepEqual([s.stats, s.models.find((m) => m.id === 'zkouska')], [undefined, undefined]); assert.ok(changes.includes('model'));
  const p = await ai.provider(), key = p.key, ask = (body, k = key) => fetch(url + '/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + k }, body: JSON.stringify({ model: 'zkouska', ...body }) });
  url = p.config.options.baseURL; assert.ok(!JSON.stringify(p.config).includes(key) && !engineArgs().flat().includes(key), 'klíč není v konfiguraci ani v příkazové řádce'); assert.deepEqual(p.config.models.zkouska.limit, { context: 32768, output: 8192 }); assert.equal((await ask({ messages: [] }, 'x')).status, 401); assert.equal((await fetch(url + '/models')).status, 401);
  const hi = { stream: true, messages: [{ role: 'user', content: 'ahoj' }] }; acts.length = 0; let text = await (await ask(hi)).text();
  assert.match(text, /Ahoj /); assert.match(text, /světe[\s\S]*\[DONE\]/); assert.ok(!/prompt_progress/.test(text), 'průběh jen pro okno'); assert.deepEqual([...new Set(acts.map((a) => a.phase))], ['loading', 'reading', 'writing', 'idle']); assert.ok(acts.some((a) => a.pct === 38));
  text = await (await ask({ ...hi, messages: [{ role: 'user', content: 'CHYBA' }] })).text(); assert.match(text, /"error":\{"message":"the request exceeds/);
  // pád motoru uprostřed: chat dostane chybu, další dotaz ho spustí znovu
  text = await (await ask({ ...hi, messages: [{ role: 'user', content: 'SPADNI' }] })).text(); assert.match(text, /"error"/); await until(async () => !(await ai.status()).running, 'motor pryč'); assert.match(await (await ask(hi)).text(), /světe/); assert.ok((await ai.status()).running);
  // málo paměti: 65536 → 32768 → 16384, appka si to pamatuje a řekne chatu skutečný kontext
  process.env.FAKE_MAXCTX = '16384'; changes = []; await ai.operation('options', { context: 65536, think: 'short', nesmysl: 1 }); assert.equal((await ai.status()).options.nesmysl, undefined); fs.writeFileSync(process.env.FAKE_ARGS, ''); assert.match(await (await ask(hi)).text(), /světe/);
  assert.deepEqual(engineArgs().map((a) => a[a.indexOf('-c') + 1]), ['65536', '32768', '16384']); assert.equal((await ai.provider()).config.models.zkouska.limit.context, 16384); assert.ok(changes.includes('context')); process.env.FAKE_MAXCTX = '';
  // vlastní model z Hugging Face
  await assert.rejects(ai.operation('custom', { text: 'nesmysl' }), /autor\/název/); await assert.rejects(ai.operation('custom', { text: 'autor/jiny' }), /není/); s = await ai.operation('custom', { text: 'autor/muj' }); assert.equal(s.added, 'hf-muj-q4-k-m'.replace('q4-k-m', 'q4-k-m')); await ai.operation('get', { id: s.added }); s = await idleNow(); assert.equal(s.error, null, JSON.stringify(s.error)); assert.equal(s.running.id, 'hf-muj-q4-k-m');
  // Ollama: do chatu až po zapnutí, s kontextem 32K
  assert.ok(!Object.keys((await ai.provider()).config.models).some((m) => m.startsWith('ollama/'))); s = await ai.operation('server', { id: 'ollama', on: true }); assert.deepEqual(created, ['czek-qwen3.5-9b:32k']); assert.equal(s.servers[0].on, true); const om = (await ai.provider()).config.models; assert.equal(om['ollama/czek-qwen3.5-9b:32k'].limit.context, 32768); assert.equal((await (await ask({ model: 'ollama/czek-qwen3.5-9b:32k', messages: [] })).json()).choices[0].message.content, 'z ollamy czek-qwen3.5-9b:32k');
  // druhé spuštění appky: motor po pádu appky se ukončí, modely zůstaly, port je stejný
  const oldPid = JSON.parse(fs.readFileSync(path.join(base, 'local-ai', 'state.json'), 'utf8')).run.pid;
  const second = make(); await second.listen(); await until(() => { try { process.kill(oldPid, 0); return false; } catch { return true; } }, 'starý motor ukončen'); await second.close(); await until(async () => !(await ai.status()).running, 'první o motor přišel');
  await ai.close(); const port = String(JSON.parse(fs.readFileSync(path.join(base, 'local-ai', 'state.json'), 'utf8')).port); ai = make(); url = (await ai.provider()).config.options.baseURL; assert.equal(new URL(url).port, port, 'port z minula'); assert.match(await (await ask({ ...hi, model: 'hf-muj-q4-k-m' })).text(), /světe/, 'model se spustí až dotazem');
  s = await ai.operation('remove', { id: 'hf-muj-q4-k-m' }); assert.ok(!s.running && !s.models.some((m) => m.custom)); assert.match(await (await ask({ ...hi, model: 'hf-muj-q4-k-m' })).text(), /v počítači není/); const st = await (await ask({ model: 'zkouska', messages: [] })).json(); assert.equal(st.choices[0].finish_reason, 'tool_calls');
  await ai.close(); web.close(); await sleep(200); fs.rmSync(base, { recursive: true, force: true }); console.log('local-ai OK'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
