'use strict';
// Lokální AI: vybere model podle počítače, stáhne motor (llama.cpp) i model, vyzkouší ho a nabídne v chatu. Model se spouští sám,
// až když ho chat potřebuje, a po pěti minutách klidu uvolní paměť. Popis: docs/agent/19-lokalni-ai.md
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { execFile } = require('node:child_process');
const catalog = require('./catalog');
const hardware = require('./hardware');
const { fetchFile } = require('./fetchFile');
const { startServer, killTree } = require('./engine');
const { createGateway } = require('./gateway');
const { findServers, readServer, prepareOllama, NEED } = require('./servers');
const { createResearch } = require('./research');

const PROVIDER = 'czek-local', KEY_ENV = 'CZEK_LOCAL_KEY';
const say = (message, en, code) => Object.assign(new Error(message), { en, code });
const unpack = (file, dir) => new Promise((resolve, reject) => execFile(process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar', ['-xf', file, '-C', dir], { windowsHide: true, timeout: 300000 }, (e) => (e ? reject(e) : resolve())));

/** „unsloth/Qwen3.5-9B-GGUF:Q4_K_M“, celý odkaz na Hugging Face nebo odkaz na soubor → { repo, quant } */
function parseRepo(text) {
  const t = String(text || '').trim().replace(/[?#].*$/, '').replace(/^(?:https?:\/\/)?(?:www\.)?(?:huggingface\.co|hf\.co)\//i, '');
  const m = /^([\w.-]+\/[\w.-]+?)(?::([\w.-]+)|\/(?:blob|resolve|tree)\/[\w.-]+(?:\/(.+))?)?\/?$/.exec(t);
  return m && !m[1].includes('..') ? { repo: m[1], quant: m[2] || m[3] || null } : null;
}

/** Z výpisu souborů vybere jednu variantu modelu (i rozdělenou na díly). */
function chooseFiles(rows, quant) {
  const all = rows.filter((f) => /\.gguf$/i.test(f.path) && f.lfs?.oid && !/mmproj|(?:^|\/)(?:mtp|dflash|eagle3|dspark|imatrix)[-_./]/i.test(f.path)), groups = new Map();
  for (const f of all) { const k = f.path.replace(/-\d{5}-of-\d{5}(?=\.gguf$)/i, ''); groups.set(k, [...(groups.get(k) || []), f]); }
  const has = (q) => [...groups].filter(([k]) => k.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a[0].length - b[0].length)[0]?.[1];
  const pick = quant ? has(quant.replace(/-\d{5}-of-\d{5}(?=\.gguf$)/i, '')) : ['UD-Q4_K_XL', 'Q4_K_M', 'IQ4_XS', 'Q4_0', 'Q4', 'Q5', 'Q8', 'MXFP4'].map(has).find(Boolean) || [...groups.values()][0];
  return pick ? pick.sort((a, b) => a.path.localeCompare(b.path)).map((f) => ({ path: f.path, size: f.size, sha256: f.lfs.oid })) : null;
}

function createLocalAi({ data, web = null, log = () => {}, logDir = () => path.join(data(), 'logs'), onChange = () => {}, onActivity = () => {}, strata = null, fetchFn = fetch, detect = hardware.detect, spawnFn, serverBase, unpackFn = unpack, idle, testModel = null } = {}) {
  const root = () => path.join(data(), 'local-ai'), stateFile = () => path.join(root(), 'state.json'), modelDir = (m) => path.join(root(), 'models', m.id.replace(/[^\w.-]/g, '_')), engineDir = (kind) => path.join(root(), 'engine', `${catalog.FILES.engine.tag}-${kind}`), cacheDir = () => path.join(root(), 'cache');
  const fileOf = (m, f) => path.join(modelDir(m), path.basename(f.path)), have = (m) => !!m?.files?.length && m.files.every((f) => { try { return fs.statSync(fileOf(m, f)).size === f.size && fs.existsSync(fileOf(m, f) + '.ok'); } catch { return false; } });
  let st = null, hw = null, job = null, engine = null, starting = null, error = null, gatewayPort = 0, activity = { phase: 'idle' }, servers = [], strataInfo = null;
  const state = () => { if (!st) { try { st = JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch { st = {}; } st.options ||= {}; st.custom ||= []; st.stats ||= {}; st.learned ||= {}; st.servers ||= {}; if (!/^[a-f0-9]{64}$/.test(st.key || '')) st.key = randomBytes(32).toString('hex'); } return st; };
  const save = () => { try { fs.mkdirSync(root(), { recursive: true }); const t = stateFile() + '.tmp'; fs.writeFileSync(t, JSON.stringify(state(), null, 1), { mode: 0o600 }); fs.renameSync(t, stateFile()); } catch (e) { log('[lokální AI] stav se neuložil: ' + e.message); } };
  const all = () => [...catalog.list(), ...state().custom.map((m) => ({ rank: 0, kv: 48, max: 32768, active: m.size, ...m })), ...(testModel ? [testModel] : [])], find = (id) => all().find((m) => m.id === id);
  const hwNow = async () => (hw ||= await detect(root())), device = () => state().options.device || 'auto';
  const exeOf = (kind) => { const d = engineDir(kind), n = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server'; if (!fs.existsSync(path.join(d, '.ok'))) return null; for (const p of [d, ...(() => { try { return fs.readdirSync(d).map((x) => path.join(d, x)); } catch { return []; } })()]) if (fs.existsSync(path.join(p, n))) return path.join(p, n); return null; };
  const contextOf = (m, h) => { const f = catalog.fit(m, h, { have: true, device: device() }); return Math.min(state().learned[m.id]?.context || Infinity, state().options.context || f.context, m.max || Infinity); };

  async function installEngine(signal, progress) {
    const e = catalog.engineFor(await hwNow(), device());
    if (!e?.parts.every(Boolean)) throw say('Lokální AI zatím běží jen na Windows a Linuxu s procesorem x64.', 'Local AI runs on Windows and Linux x64 only.', 'platform');
    const ready = exeOf(e.kind); if (ready) return ready;
    const dir = engineDir(e.kind), stage = dir + '.new'; let before = 0;
    await fsp.rm(stage, { recursive: true, force: true }); await fsp.mkdir(stage, { recursive: true });
    for (const p of e.parts) { const f = path.join(root(), 'download', p.name); await fetchFile(p, f, { signal, fetchFn, onProgress: (n) => progress(before + n) }); before += p.size; await unpackFn(f, stage); await fsp.rm(f, { force: true }); await fsp.rm(f + '.ok', { force: true }); }
    await fsp.writeFile(path.join(stage, '.ok'), ''); await fsp.rm(dir, { recursive: true, force: true }); await fsp.rename(stage, dir);
    for (const d of await fsp.readdir(path.join(root(), 'engine')).catch(() => [])) if (!d.startsWith(catalog.FILES.engine.tag)) await fsp.rm(path.join(root(), 'engine', d), { recursive: true, force: true }).catch(() => {}); // starší motory pryč
    const exe = exeOf(e.kind); if (!exe) throw say('Stažený motor je neúplný.', 'The downloaded engine is incomplete.', 'engine');
    return exe;
  }

  async function stopEngine() { const e = engine; engine = null; if (e) { delete state().run; await e.stop(); save(); } }

  /** Spustí model (nebo vrátí běžící). Když se nevejde: poloviční kontext, pak jen procesor; co fungovalo, si pamatuje. */
  async function ensure(id, signal) {
    const m = find(id); if (!m || !have(m)) throw say('Tenhle model v počítači není. Stáhni ho v Nastavení → Lokální AI.', 'This model is not on this computer. Download it in Settings → Local AI.', 'missing');
    if (engine?.id === id && engine.alive()) return engine;
    if (starting) { if (starting.id === id) return starting.p; await starting.p.catch(() => {}); return ensure(id, signal); }
    const p = (async () => {
      await stopEngine(); const h = await hwNow(), exe = await installEngine(signal, () => {}); let context = contextOf(m, h), dev = state().learned[id]?.device || device();
      fs.mkdirSync(cacheDir(), { recursive: true });
      for (;;) {
        const t0 = Date.now(), fit = catalog.fit(m, h, { have: true, device: dev });
        try {
          const s = await startServer({ exe, key: state().key, spawnFn, fetchFn, logFile: path.join(logDir(), 'local-ai.log'), args: (port) => catalog.serverArgs(m, h, { ...state().options, idle: idle ?? state().options.idle, context, device: dev, fit }, { model: fileOf(m, m.files[0]), adapter: m.files.find((f) => /adapter/i.test(f.path)) ? fileOf(m, m.files.find((f) => /adapter/i.test(f.path))) : null, cache: cacheDir() }, port), onExit: (code) => { if (engine === s) { engine = null; log(`[lokální AI] ${id} skončil (kód ${code})`); } } });
          Object.assign(s, { id, context, where: dev === 'cpu' ? 'cpu' : fit.where || 'cpu', loadMs: Date.now() - t0 }); engine = s;
          const real = (await s.props())?.default_generation_settings?.n_ctx; if (real >= 4096) s.context = real;
          state().run = { pid: s.pid, port: s.port }; const was = state().learned[id]?.context; if (s.context < contextOf(m, h) || dev !== device()) state().learned[id] = { context: s.context, device: dev }; save();
          log(`[lokální AI] ${id} běží za ${Math.round(s.loadMs / 100) / 10} s, kontext ${s.context}, ${s.where}`); if (was !== state().learned[id]?.context) onChange('context');
          return s;
        } catch (e) {
          log(`[lokální AI] ${id} se nespustil (${e.code}): ${e.message}`);
          if (e.code === 'memory' && context > 16384) { context = Math.max(16384, Math.floor(context / 2)); continue; }
          if (e.code === 'memory' && dev !== 'cpu' && (m.main || m.size) + 2 < h.ramGb) { dev = 'cpu'; context = Math.min(32768, m.max || 32768); continue; }
          throw e;
        }
      }
    })();
    starting = { id, p }; try { return await p; } finally { starting = null; }
  }

  /** Krátká zkouška: zavolá model nástroj správně? A jak rychle píše. */
  async function tryModel(id, signal) {
    const s = await ensure(id, signal), r = await fetchFn(`http://127.0.0.1:${s.port}/v1/chat/completions`, { method: 'POST', redirect: 'error', signal: AbortSignal.any([AbortSignal.timeout(5 * 60000), ...(signal ? [signal] : [])]), headers: { 'content-type': 'application/json', authorization: `Bearer ${state().key}` }, body: JSON.stringify({ model: id, max_tokens: 700, messages: [{ role: 'system', content: 'You are a coding agent. Use the tools.' }, { role: 'user', content: 'Read the file package.json.' }], tools: [{ type: 'function', function: { name: 'read', description: 'Read a file', parameters: { type: 'object', properties: { filePath: { type: 'string' } }, required: ['filePath'] } } }] }) });
    const j = await r.json(), call = j.choices?.[0]?.message?.tool_calls?.[0]?.function; let file = null; try { file = JSON.parse(call.arguments).filePath; } catch {}
    noteTimings(id, j.timings); state().stats[id] = { ...state().stats[id], tools: call?.name === 'read' && /package\.json/.test(file || ''), at: Date.now() }; save();
    return state().stats[id];
  }
  function noteTimings(id, t) {
    if (!t) return; const s = (state().stats[id] ||= {}), mix = (a, b) => Math.round((a ? a * 0.5 + b * 0.5 : b) * 10) / 10;
    if (t.predicted_n >= 20 && t.predicted_per_second > 0) s.tps = mix(s.tps, t.predicted_per_second);
    if (t.prompt_n >= 200 && t.prompt_per_second > 0) s.read = Math.round(mix(s.read, t.prompt_per_second));
    save();
  }

  async function getModel(m) {
    const signal = job.abort.signal, h = await hwNow(), e = catalog.engineFor(h, device()), step = (name, total) => Object.assign(job, { step: name, got: 0, total, speed: 0, at: Date.now(), from: null });
    const progress = (n) => { const now = Date.now(); if (job.from === null || job.from === undefined) { job.from = n; job.at = now; } job.got = n; if (now - job.at > 1500) { job.speed = (n - job.from) / ((now - job.at) / 1000); if (now - job.at > 20000) { job.from = n; job.at = now; } } };
    const free = hardware.diskFree(root()), missing = m.files.filter((f) => !fs.existsSync(fileOf(m, f) + '.ok')).reduce((n, f) => n + f.size, 0);
    if (free !== null && missing > 0 && free < missing + 2e9) throw say(`Na disku chybí místo: model chce ${Math.ceil((missing + 2e9) / 1e9)} GB, volných je ${Math.floor(free / 1e9)} GB.`, `Not enough disk space: the model needs ${Math.ceil((missing + 2e9) / 1e9)} GB, ${Math.floor(free / 1e9)} GB is free.`, 'disk');
    step('engine', e?.parts.reduce((n, p) => n + (p?.size || 0), 0) || 0); await installEngine(signal, progress);
    const total = m.files.reduce((n, f) => n + f.size, 0); step('model', total); let before = 0;
    for (const f of m.files) { await fetchFile({ url: `https://huggingface.co/${m.repo}/resolve/${m.rev}/${f.path.split('/').map(encodeURIComponent).join('/')}`, size: f.size, sha256: f.sha256 }, fileOf(m, f), { signal, fetchFn, onProgress: (n) => progress(before + n), onCheck: () => { job.step = 'check'; } }); before += f.size; job.step = 'model'; }
    step('start', 0); await ensure(m.id, signal); step('test', 0); await tryModel(m.id, signal); if (!m.helper) state().model = m.id; save(); onChange('model');
  }

  async function addCustom(text) {
    const p = parseRepo(text); if (!p) throw say('Napiš model jako autor/název, třeba unsloth/Qwen3.5-9B-GGUF:Q4_K_M.', 'Write the model as author/name, e.g. unsloth/Qwen3.5-9B-GGUF:Q4_K_M.', 'repo');
    const api = async (u) => { const r = await fetchFn('https://huggingface.co/api/models/' + u, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw say(r.status === 401 || r.status === 404 ? `${p.repo} na Hugging Face není, nebo je jen po přihlášení.` : `Hugging Face odpověděl ${r.status}.`, r.status === 401 || r.status === 404 ? `${p.repo} is not on Hugging Face or needs sign-in.` : `Hugging Face answered ${r.status}.`, 'repo'); return r.json(); };
    const info = await api(p.repo), files = chooseFiles(await api(`${p.repo}/tree/${info.sha}?recursive=true`), p.quant);
    if (!files) throw say(`V ${p.repo} není soubor .gguf${p.quant ? ' s variantou ' + p.quant : ''}.`, `${p.repo} has no .gguf file${p.quant ? ' for ' + p.quant : ''}.`, 'repo');
    const name = path.basename(files[0].path).replace(/-\d{5}-of-\d{5}(?=\.gguf$)/i, '').replace(/\.gguf$/i, ''), m = { id: 'hf-' + name.toLowerCase().replace(/[^a-z0-9.]+/g, '-'), name, custom: true, repo: p.repo, rev: info.sha, files, size: catalog.sizeOf(files) };
    const s = state(); s.custom = [...s.custom.filter((x) => x.id !== m.id), m].slice(-12); save(); return m;
  }

  /** Dlouhá práce běží na pozadí, okno se ptá na stav. */
  function background(op, id, work) {
    if (job) throw say('Už se něco připravuje.', 'Something is already being prepared.', 'busy');
    error = null; job = { op, id, step: 'engine', got: 0, total: 0, speed: 0, abort: new AbortController() };
    job.done = work().catch((e) => { if (!job?.abort.signal.aborted) { error = { id, message: e.message, en: e.en || e.message, code: e.code || null }; log(`[lokální AI] ${op} ${id}: ${e.message}`); } }).finally(() => { job = null; });
  }

  const actions = {
    get: ({ id }) => { const m = find(id); if (!m) throw say('Neznámý model.', 'Unknown model.'); background('get', id, () => getModel(m)); },
    start: ({ id }) => background('start', id, async () => { job.step = 'start'; await ensure(id, job.abort.signal); if (!state().stats[id]?.at) { job.step = 'test'; await tryModel(id, job.abort.signal); } state().model = id; save(); }),
    stop: () => stopEngine(),
    cancel: async () => { const j = job; j?.abort.abort(new Error('zrušeno')); await j?.done; },
    remove: async ({ id }) => { const m = find(id); if (!m) return; if (engine?.id === id) await stopEngine(); await fsp.rm(modelDir(m), { recursive: true, force: true }); const s = state(); s.custom = s.custom.filter((x) => x.id !== id); delete s.stats[id]; delete s.learned[id]; if (s.model === id) delete s.model; save(); onChange('model'); },
    custom: async ({ text }) => { const m = await addCustom(text); return { added: m.id }; },
    options: async (o) => { const s = state(), ok = { context: [0, 16384, 32768, 65536, 131072, 262144], think: ['full', 'short', 'off'], device: ['auto', 'cpu'], idle: [0, 300, 1800, 7200], research: [true, false] }; for (const [k, v] of Object.entries(o || {})) if (ok[k]?.includes(v)) s.options[k] = v; if (o && Object.keys(o).every((k) => k === 'research')) { save(); return onChange('research'); } s.learned = {}; save(); await stopEngine(); onChange('options'); },
    connect: async ({ address, key }) => { const x = await readServer(String(address || ''), String(key || '').trim(), { fetchFn }).catch(() => ({ status: 0 })); if (!x) throw say('Napiš adresu serveru, třeba 192.168.1.20:8080.', 'Write the server address, e.g. 192.168.1.20:8080.', 'address'); if (!x.models) throw x.status === 401 || x.status === 403 ? say('Server chce klíč, nebo ten zadaný neuznal.', 'The server needs a key, or did not accept this one.', 'key') : say('Na téhle adrese žádný server s modely neodpovídá.', 'No model server answers at this address.', 'address'); if (!x.models.length) throw say('Server běží, ale nemá načtený žádný model.', 'The server runs but has no model loaded.', 'address'); const s = state(); (s.net ||= {})[x.id] = x; save(); onChange('servers'); return { added: x.id }; },
    disconnect: ({ id }) => { const s = state(); if (s.net) delete s.net[id]; save(); onChange('servers'); },
    server: async ({ id, on }) => { const s = state(); if (on && id === 'ollama') { servers = await findServers({ fetchFn, base: serverBase }); const list = servers.find((x) => x.id === 'ollama')?.models.filter((m) => !m.use).map((m) => m.id) || [], bad = await prepareOllama(list, { fetchFn, base: serverBase }); if (bad.length && bad.length === list.length) throw say('Ollama modely nepřipravila. Aktualizuj ji a zkus to znovu.', 'Ollama did not prepare the models. Update it and try again.', 'ollama'); } if (on) s.servers[id] = true; else delete s.servers[id]; servers = await findServers({ fetchFn, base: serverBase }); s.known = Object.fromEntries(servers.map((x) => [x.id, x])); save(); onChange('servers'); },
  };

  async function status({ refresh = false } = {}) {
    const h = refresh ? (hw = await detect(root())) : await hwNow(), s = state();
    if (refresh || !servers.checked) {
      servers = await findServers({ fetchFn, base: serverBase }); servers.checked = true;
      const enabled = servers.filter((x) => s.servers[x.id]);
      if (enabled.length) {
        const nextKnown = { ...(s.known || {}), ...Object.fromEntries(enabled.map((x) => [x.id, x])) };
        if (JSON.stringify(nextKnown) !== JSON.stringify(s.known || {})) { s.known = nextKnown; save(); onChange('servers'); }
      }
    }
    const p = catalog.plan(h, { have: (id) => have(find(id)), device: device() }), row = (m, f) => ({ id: m.id, name: m.name, gb: Math.round(m.size * 1.0737 * 10) / 10, ready: have(find(m.id)), custom: !!m.custom, helper: !!m.helper, repo: m.repo, license: m.license || null, weak: !!m.weak, fit: f, stats: s.stats[m.id] || null });
    return {
      supported: !!catalog.engineFor(h), hw: h, pick: p.pick, model: s.model || null, options: s.options, contexts: catalog.CONTEXTS,
      models: [...p.rows.map((m) => row(m, m.fit)), ...all().filter((m) => m.custom).map((m) => row(m, catalog.fit(m, h, { have: have(m), device: device() })))],
      research: { on: s.options.research !== false, by: researcher()?.name || null }, running: engine ? { id: engine.id, context: engine.context, where: engine.where } : null, activity,
      job: job && { op: job.op, id: job.id, step: job.step, got: job.got, total: job.total, speed: Math.round(job.speed), left: job.speed > 0 ? Math.round((job.total - job.got) / job.speed) : null }, error,
      net: Object.values(s.net || {}).map((x) => ({ id: x.id, name: x.name, models: x.models.map((m) => m.name), context: x.models[0]?.context || null, key: !!x.key })),
      servers: servers.map((x) => ({ id: x.id, name: x.name, on: !!s.servers[x.id], count: x.models.length, short: x.models.filter((m) => m.context && m.context < NEED).length })),
    };
  }

  async function operation(op, input) {
    if (op === 'status') return status(input);
    if (!Object.hasOwn(actions, op)) throw new Error('Unknown local AI operation.');
    const extra = await actions[op](input || {}); return { ...await status(), ...(extra || {}) };
  }

  const outside = () => [...Object.values(state().known || {}), ...Object.values(state().net || {})];
  /** Modely pro chat: stažené, z připojených programů a Strata. */
  function offered() {
    const s = state(), out = all().filter(have).map((m) => ({ id: m.id, name: m.name, context: hw ? contextOf(m, hw) : Math.min(32768, m.max || 32768), out: 8192 }));
    for (const x of outside()) if (x.net || s.servers[x.id]) for (const m of x.models) if (m.use) out.push({ id: `${x.id}/${m.use}`, name: `${m.name} · ${x.name}`, context: m.context || NEED });
    if (strataInfo) out.push(strataInfo.model);
    return out;
  }
  async function resolve(id, signal) {
    if (strataInfo && id === strataInfo.model.id) return { url: strataInfo.url, key: strataInfo.key };
    const ext = outside().find((x) => String(id).startsWith(x.id + '/')); if (ext) return { url: ext.url + '/v1', key: ext.key || undefined, model: id.slice(ext.id.length + 1) };
    const e = await ensure(id, signal); return { url: `http://127.0.0.1:${e.port}/v1`, key: state().key, own: true };
  }
  /** Ajax pro výzkum: stažený tady, nebo na připojeném počítači či v Ollamě (pozná se podle jména). Na vlastní kartě jinde bývá rychlejší, proto má přednost. */
  function researcher() { const l = offered().filter((m) => /(?:^|[-_./:\s])ajax(?:[-_.:\s]|$)/i.test(m.id) || /(?:^|[-_./:\s])ajax(?:[-_.:\s]|$)/i.test(m.name)); return l.find((m) => m.id.includes('/')) || l[0] || null; }
  const research = createResearch({ log, ...(web ? { web } : {}), model: () => { const m = researcher(); return m && gatewayPort ? { id: m.id, context: m.context, rps: state().stats[m.id]?.read, url: `http://127.0.0.1:${gatewayPort}/v1`, key: state().key } : null; } }); let line = Promise.resolve();
  /** Otázky jdou po jedné: motor počítá jen jednu odpověď naráz. */
  const askAjax = (q, o) => { if (state().options.research === false) return Promise.reject(new Error('the user turned research off')); // vypnutí platí hned, nástroj zmizí až s dalším spuštěním OpenCode
    const p = line.then(() => { o?.signal?.throwIfAborted(); return research.ask(q, o); }); line = p.catch(() => {}); return p; };
  const gateway = createGateway({ research: askAjax, key: () => state().key, models: () => offered().map((m) => ({ id: m.id, object: 'model', context_length: m.context })), resolve, onActivity: (a) => { if (/^research/.test(a.phase)) onActivity(a); else if (a.phase === 'done') noteTimings(a.model, a.timings); else { activity = a; onActivity(a); } } });

  return {
    status, operation, tryModel, ensure, stop: stopEngine, askAjax,
    /** Adresa pro nástroj research v hlídači, nebo null, když Ajax není nebo je výzkum vypnutý. */
    researchUrl: () => (gatewayPort && state().options.research !== false && researcher() ? `http://127.0.0.1:${gatewayPort}/czek/research` : null),
    nameOf: (id) => offered().find((m) => m.id === id)?.name || id, speedOf: (id) => state().stats[id]?.tps || null,
    /** Před zápisem konfigurace OpenCode: brána na stejném portu jako minule, zbytek po minulém pádu pryč. */
    async listen() {
      if (gatewayPort) return gatewayPort; const s = state();
      if (s.run?.pid && s.run.pid !== engine?.pid) { try { const r = await fetchFn(`http://127.0.0.1:${s.run.port}/props`, { headers: { authorization: `Bearer ${s.key}` }, signal: AbortSignal.timeout(1500) }); if (r.ok) { await killTree(s.run.pid); log('[lokální AI] ukončen motor, který zůstal po minulém běhu'); } } catch {} delete s.run; } // vlastní běžící motor ne: brána se poprvé otevírá až po stažení prvního modelu
      gatewayPort = await gateway.listen(s.port || 0); gateway.server.unref?.(); if (s.port !== gatewayPort) { s.port = gatewayPort; } save(); return gatewayPort;
    },
    /** { key, config } pro OpenCode, nebo null, když tu žádný model není. */
    async provider() {
      const x = strata ? await strata.provider().catch(() => null) : null;
      strataInfo = x ? { url: x.config.options.baseURL, key: x.key, model: { id: Object.keys(x.config.models)[0], name: Object.values(x.config.models)[0].name, ...(({ context, output }) => ({ context, out: output }))(Object.values(x.config.models)[0].limit), image: Object.values(x.config.models)[0].attachment } } : null;
      if (all().some(have)) await hwNow();
      const list = offered(); if (!list.length) return null; await this.listen();
      return { key: state().key, config: { name: 'Lokální AI', npm: '@ai-sdk/openai-compatible', options: { baseURL: `http://127.0.0.1:${gatewayPort}/v1`, apiKey: `{env:${KEY_ENV}}`, timeout: 30 * 60000 },
        models: Object.fromEntries(list.map((m) => [m.id, { name: m.name, tool_call: true, attachment: !!m.image, modalities: { input: m.image ? ['text', 'image'] : ['text'], output: ['text'] }, limit: { context: m.context, output: Math.min(m.out || 8192, Math.floor(m.context / 4)) } }])) } };
    },
    async close() { job?.abort.abort(new Error('konec')); await stopEngine(); await gateway.close(); gatewayPort = 0; },
  };
}

module.exports = { createLocalAi, parseRepo, chooseFiles, PROVIDER, KEY_ENV };
