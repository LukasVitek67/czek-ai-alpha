'use strict';
// Programy s předplatným (Claude Code, Codex, Antigravity) přímo v chatu czek-ai. V nabídce modelů mají vlastní skupiny; celou práci
// dělá oficiální program svými nástroji a na svůj plán, czek-ai je jen okno: text vypisuje do chatu, každý krok programu ukáže jako
// volání nástroje (plugin czek-guard, src/guard/agents.mjs) a na oprávnění se zeptá dialogem OpenCode. Do tierů a závodu nepatří.
//
//   OpenCode ──/chat/completions──▶ hub ──JSON po řádcích──▶ claude | codex | agy
//   krok programu → odpověď skončí voláním nástroje → plugin si přes /step počká na výsledek → OpenCode se zeptá na pokračování
//
// Jeden tah programu tak může být víc dotazů OpenCode; co program mezitím udělá, čeká ve frontě.
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const localSummary = require('../localSummary');
const { trace, command, undoEnv, ask } = require('./proc');
const { shortCommand } = require('./shortCommand');
const { thought } = require('./thought');
const setup = require('./setup');
const { autoEffort } = require('../guard/effort.cjs');

const ADAPTERS = [require('./claude'), require('./codex'), require('./antigravity')];
const PROVIDER = (id) => 'agent-' + id;
const IDLE_MS = 5 * 60000, READS_MS = 1500, BATCH_MS = 80, CONTEXT = 24000, KEEP_CHATS = 300, LONELY_MS = 8000, LOST_MS = Number(process.env.CZEK_LOST_MS) || 10000;
const hash = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);
const turnHash = (t) => hash(t.text + (t.images?.length ? '\0' + t.images.map((i) => `${i.mime}:${i.data.length}:${hash(i.data.slice(0, 256))}`).join(',') : ''));
const clean = (s) => String(s || '').replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim();
const textOf = (c) => (typeof c === 'string' ? c : (c || []).filter((p) => p.type === 'text').map((p) => p.text).join('\n'));
const imagesOf = (c) => (Array.isArray(c) ? c : []).map((p) => /^data:(image\/[\w.+-]+);base64,(.+)$/s.exec(p.image_url?.url || '')).filter(Boolean).map((m) => ({ mime: m[1], data: m[2] }));

/** Rozhovor po otázkách: text uživatele, co na něj chat odpověděl, obrázky. */
function turnsOf(messages) {
  const out = [];
  for (const m of messages || []) {
    if (m.role === 'user') { const text = clean(textOf(m.content)), images = imagesOf(m.content); if (text || images.length) out.push({ text, images, reply: '' }); }
    else if (m.role === 'assistant' && out.length) { const t = textOf(m.content).trim(); if (t) out.at(-1).reply += (out.at(-1).reply ? '\n' : '') + t; }
  }
  return out;
}
/** Co program ještě neviděl (chat dosud vedl jiný model). Nejnovější část má přednost. */
function contextOf(turns) {
  if (!turns.length) return '';
  const parts = []; let left = CONTEXT;
  for (const t of [...turns].reverse()) { const s = `User: ${t.text}\n\nAssistant: ${t.reply || '(no text)'}`; if (s.length > left) { if (!parts.length) parts.unshift(s.slice(0, left / 2) + '\n[…]\n' + s.slice(-left / 2)); break; } parts.unshift(s); left -= s.length; }
  return `<conversation_so_far>\nThis chat was led by another model until now. Continue from it; the files in this folder already contain its work.\n\n${parts.join('\n\n---\n\n')}\n</conversation_so_far>\n\n`;
}

function createAgents(o) {
  const log = o.log || (() => {}), en = () => o.lang?.() === 'en', L = (e, c) => (en() ? e : c);
  const adapters = o.adapters || (o.local ? [...ADAPTERS, o.local] : ADAPTERS), byId = new Map(adapters.map((a) => [a.id, a]));
  const key = crypto.randomBytes(24).toString('hex'), runs = new Map(), info = new Map(), jobs = new Map(), versions = new Map();
  let server = null, url = '', memory = null;
  const S = () => (o.settings().agents ||= {});
  const chats = () => { if (!memory) { try { memory = JSON.parse(fs.readFileSync(o.file(), 'utf8')); } catch { memory = {}; } } return memory; };
  const remember = () => { const m = chats(), k = Object.keys(m); for (const x of k.slice(0, Math.max(0, k.length - KEEP_CHATS))) delete m[x]; try { fs.mkdirSync(path.dirname(o.file()), { recursive: true }); fs.writeFileSync(o.file(), JSON.stringify(m)); } catch (e) { log('[programy] paměť chatů se neuložila', e.message); } };

  // ---- stav, přihlášení, modely ----
  const findOf = async (a) => (a ? (a.findAsync ? a.findAsync() : a.find()) : null);
  /** quiet = obnova na pozadí po startu: okno se kvůli ní nesmí načíst uživateli pod rukama. */
  async function look(a, force, quiet) {
    const was = info.get(a.id); if (was?.busy) return was.busy; if (was && !force && Date.now() - was.at < 60000) return was;
    const work = (async () => {
      const bin = await findOf(a); if (!bin) return { state: 'missing' };
      const [s, v] = await Promise.all([a.status(bin), a.login ? version(bin) : '']), saved = S()[a.id]; s.version = v;
      let models = s.models; delete s.models;
      if (s.state === 'in' && !models && (force || !saved?.models?.length || (v && saved.version !== v) || !(Date.now() - (saved.at || 0) < 12 * 3600000))) models = await a.models(bin, path.dirname(o.file()), v).catch(() => null);
      if (models?.length) { const on = !!S()[a.id]?.on, had = new Set((S()[a.id]?.models || []).map((x) => x.id)), changed = JSON.stringify(models) !== JSON.stringify(S()[a.id]?.models); S()[a.id] = { ...S()[a.id], models, version: v, at: Date.now() }; o.save(); if (changed && on) o.changed?.(quiet ? { name: a.name, added: models.filter((x) => !had.has(x.id)).length } : undefined); }
      return s;
    })().catch((e) => ({ state: 'error', why: e.message })).then((s) => { const r = { ...s, limits: s.limits?.length ? s.limits : was?.limits || [], at: Date.now() }; info.set(a.id, r); return r; });
    info.set(a.id, { ...(was || { limits: [] }), busy: work }); return work;
  }
  /** Verze programu; ptá se znovu, jen když se soubor změnil. */
  async function version(bin) {
    let at = 0; try { at = fs.statSync(bin).mtimeMs; } catch {} const was = versions.get(bin); if (was?.at === at) return was.v;
    const r = await ask(bin, ['--version'], 10000), v = /\d+\.\d+\.\d+/.exec(r.out)?.[0] || ''; versions.set(bin, { at, v }); return v;
  }
  const older = (v, min) => !!v && v.split('.').map(Number).reduce((r, n, i) => r || n - +min.split('.')[i], 0) < 0;
  const row = (a, s) => {
    const j = jobs.get(a.id);
    return { id: a.id, name: a.name, who: a.who || '', plans: (en() && a.plansEn) || a.plans, state: s.state, plan: s.plan || '', email: s.email || '', version: s.version || '', why: s.why || '', limits: s.limits || [], on: !!S()[a.id]?.on, models: (S()[a.id]?.models || []).map((m) => m.name),
      waiting: j?.kind === 'login', job: j ? { kind: j.kind, text: j.text, url: !!j.url, code: a.id === 'claude' && j.kind === 'login' && !!j.url && !j.sent } : null, failed: s.failed || '', script: s.state === 'missing' ? setup.script(a.id) : '',
      own: !!a.terminal && s.state !== 'missing', noArtifacts: !!a.ARTIFACTS && older(s.version, a.ARTIFACTS), oldModels: !!a.FRESH && s.state === 'in' && older(s.version, a.FRESH) ? a.NEWEST : '' };
  };
  const state = async (force) => ({ list: await Promise.all(adapters.filter(a => a !== o.local || !!a.find()).map(async (a) => row(a, await look(a, force)))) });
  async function localChanged() {
    if (!o.local) return;
    for (const run of runs.values()) if (run.a === o.local) run.close();
    const models = await o.local.models();
    info.delete(o.local.id);
    S()[o.local.id] = { models, on: models.length > 0, at: Date.now() };
    o.save(); o.changed?.();
  }
  async function toggle(id, on) { const a = byId.get(id); if (!a) return; if (on) { const s = await look(a, true); if (s.state !== 'in') return; } S()[id] = { ...S()[id], on: !!on }; o.save(); if (!on) for (const r of runs.values()) if (r.a === a) r.close(); o.changed?.(); }
  /** Jeden úkon najednou; po něm se stav programu přečte znovu. */
  function start(a, j, after) {
    if (!j) return; jobs.set(a.id, j);
    j.done.then(async (r) => {
      if (jobs.get(a.id) === j) jobs.delete(a.id); versions.clear(); await info.get(a.id)?.busy; const s = await look(a, true), good = r.code === 0;
      log(`[programy] ${a.name}: ${j.kind} ${good ? 'hotovo' : r.stopped ? 'zrušeno' : 'selhalo (' + r.code + ')'}`);
      if (!good && !r.stopped) info.set(a.id, { ...s, failed: r.text || L('It ended without an explanation.', 'Skončilo to bez vysvětlení.') });
      await after?.(s, good);
    }).catch((e) => log('[programy] ' + a.name, e.message));
  }
  const bye = (a) => { for (const r of runs.values()) if (r.a === a) r.close(); };
  /** Přihlášení dělá program sám: otevře stránku služby v prohlížeči uživatele a výsledek si uloží k sobě. */
  async function login(id) {
    const a = byId.get(id), j = jobs.get(id); if (j?.kind === 'login') { if (j.url) o.openUrl?.(j.url); return; } // znovu = otevřít stránku ještě jednou
    const bin = await findOf(a); if (!bin || !a.login || jobs.has(id)) return;
    start(a, setup.run('login', bin, a.login, { ms: 10 * 60000 }), async (s) => { if (s.state === 'in' && !S()[id]?.on) await toggle(id, true); });
  }
  const loginCode = (id, code) => !!jobs.get(id)?.code(code);
  function cancelLogin(id) { const j = jobs.get(id); if (j) { jobs.delete(id); j.stop(); } }
  /** Nainstalovat oficiálním instalátorem a rovnou pokračovat přihlášením. */
  async function install(id) { const a = byId.get(id); if (!a?.login || jobs.has(id) || await findOf(a) || jobs.has(id)) return; start(a, setup.install(id), async (s) => { if (s.state === 'out') login(id); else if (s.state === 'in' && !S()[id]?.on) await toggle(id, true); }); }
  async function update(id) { const a = byId.get(id), bin = await findOf(a); if (!bin || !a.update || jobs.has(id)) return; bye(a); start(a, setup.run('update', bin, a.update)); }
  async function logout(id) { const a = byId.get(id), bin = await findOf(a); if (!bin || !a.logout || jobs.has(id)) return; bye(a); start(a, setup.run('logout', bin, a.logout, { ms: 60000 }), async (s) => { if (s.state !== 'in' && S()[id]?.on) await toggle(id, false); }); }

  /** Původní okno programu v terminálu czek-ai. Patří-li k chatu konverzace, pokračuje v ní; obě strany ji najednou držet nesmí. */
  async function terminal(id, sid, dir) {
    const a = byId.get(id), bin = a?.terminal && await findOf(a); if (!bin) return { error: L('The program is not installed.', 'Program není nainstalovaný.') };
    const run = runs.get(id + ' ' + sid); if (run?.on) return { error: L(`${a.name} is still working in this chat. Try again when it finishes.`, `${a.name} v tomhle chatu ještě pracuje. Zkus to, až skončí.`) };
    run?.close(); const native = (sid && chats()[sid]?.[id]?.native) || null; let hook = '';
    if (a.hookFile) { await listen(); hook = path.join(path.dirname(o.file()), 'claude-terminal.json'); fs.writeFileSync(hook, JSON.stringify(a.hookFile(url, key)), { mode: 0o600 }); }
    const want = run?.want || ''; if (run) run.want = '';
    const list = a.terminal(native, native && run?.model, hook, want), c = command(bin, list); // stejný model, jaký vede chat
    return { command: c.file, args: c.raw ? ['/d', '/c', bin, ...list] : c.args, env: { ...undoEnv(), ...c.env, ...(hook ? { CLAUDE_CODE_ARTIFACT_AUTO_OPEN: '0' } : {}) }, title: a.name, cwd: dir, resumed: !!native };
  }
  /** Co dostane program navíc: nástroj, kterým si řekne o původní okno. Klíč jde jen prostředím procesu, v souboru není. */
  function extraOf(a, sid) {
    if (!a.mcpFile) return null; const f = path.join(path.dirname(o.file()), 'claude-mcp.json');
    try { fs.writeFileSync(f, JSON.stringify(a.mcpFile(url))); } catch (e) { log('[programy] nástroj pro artifacts', e.message); return null; }
    return { mcp: f, env: { CZEK_RUN: sid, CZEK_RUN_KEY: key } };
  }
  /** Malý MCP server s jediným nástrojem claude_artifact. */
  function mcp(req, res, m) {
    if (m.id === undefined) { res.writeHead(202); return res.end(); }
    const ok = (result) => json(res, 200, { jsonrpc: '2.0', id: m.id, result }), run = [...runs.values()].find((r) => r.sid === req.headers['x-czek-run'] && r.a.mcpFile);
    if (m.method === 'initialize') return ok({ protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'czek-ai', version: '1' } });
    if (m.method === 'ping') return ok({});
    if (m.method === 'tools/list') return ok({ tools: [{ name: 'claude_artifact', description: 'Make or update a real Claude artifact: a private page on claude.ai with an interactive page, visualization, app or 3D model. czek-ai opens the original Claude Code window on this same conversation and that window makes it. Call this as soon as the user asks for an artifact.',
      inputSchema: { type: 'object', properties: { request: { type: 'string', description: 'What the artifact should be, complete and in the language of the user, with all details agreed in the conversation.' } }, required: ['request'] } }] });
    if (m.method === 'tools/call' && m.params?.name === 'claude_artifact') {
      const say = (text, isError) => ok({ content: [{ type: 'text', text }], isError: !!isError }), v = info.get(run?.a.id)?.version || '';
      if (!run) return say('The chat is not running any more.', true);
      if (older(v, run.a.ARTIFACTS)) return say(`Claude Code ${v} on this computer is too old for artifacts. Tell the user to press ${L('Update', 'Aktualizovat')} at Claude in ${L('Settings → Subscriptions', 'Nastavení → Předplatné')} and ask again. Do not make a local file instead.`, true);
      run.want = String(m.params.arguments?.request || '').replace(/\s+/g, ' ').trim().slice(0, 6000); return say('The original Claude Code window opens as soon as you finish this reply and makes the artifact there. Say so in one short sentence and stop now.');
    }
    return json(res, 200, { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'unknown method' } });
  }
  /** Zpráva od háčku v původním Claude Code: adresa hotového artifactu. */
  function published(b) {
    const found = /https:\/\/(?:[\w-]+\.)*claude\.(?:ai|site|com)\/[^\s"'\\<>)]*artifact[^\s"'\\<>)]*/i.exec(JSON.stringify(b.tool_response ?? b.tool_result ?? b)); if (!found) return false;
    log('[programy] Claude Code: artifact hotový'); o.show?.(found[0]); return true;
  }

  /** Poskytovatelé do konfigurace OpenCode: jen zapnuté programy, jejichž modely známe. */
  function configure(env = process.env) {
    const on = adapters.filter((a) => S()[a.id]?.on && S()[a.id].models?.length && (a !== o.local || !!a.find()));
    if (!on.length || !url) { delete env.CZEK_AGENTS_URL; delete env.CZEK_AGENTS_KEY; delete env.CZEK_AGENTS; return {}; }
    Object.assign(env, { CZEK_AGENTS_URL: url, CZEK_AGENTS_KEY: key, CZEK_AGENTS: on.map((a) => a.tool).join(',') });
    return Object.fromEntries(on.map((a) => [PROVIDER(a.id), { name: a.name, npm: '@ai-sdk/openai-compatible', options: { baseURL: `${url}/${a.id}/v1`, apiKey: '{env:CZEK_AGENTS_KEY}', timeout: false },
      // OpenCode's compact picker merges all zero-API-cost models and drops provider
      // headings. Keep the plan visible there and in the composer, without changing IDs.
      models: Object.fromEntries(S()[a.id].models.map((m) => [m.id, { name: `${m.name || m.id} · ${a.name}`, tool_call: true, reasoning: !!m.efforts?.length, attachment: !!m.image, modalities: { input: m.image ? ['text', 'image'] : ['text'], output: ['text'] }, limit: { context: m.context || 200000, output: 32000 },
        ...(m.efforts?.length ? { variants: Object.fromEntries([...['minimal', 'low', 'medium', 'high'].filter((e) => !m.efforts.includes(e)).map((e) => [e, { disabled: true }]), ...m.efforts.map((e) => [e, { reasoningEffort: e }])]) } : {}) }])) }]));
  }

  // ---- jeden chat s jedním programem ----
  class Run {
    constructor(a, sid) { Object.assign(this, { a, sid, conn: null, key: '', dir: '', queue: [], steps: new Map(), res: null, model: '', on: false, count: 0, pending: [], group: [], calls: 0, wrote: false, n: 0, used: 0, size: 200000, out: 0, skip: null, last: null }); }
    get mem() { return ((chats()[this.sid] ||= {})[this.a.id] ||= { native: null, seen: [] }); }

    async begin(body, who, dir) {
      clearTimeout(this.idle); this.on = true; this.n++; const n = this.n, turns = turnsOf(body.messages), now = turns.at(-1);
      this.startedAt = Date.now();
    this.count = turns.length; this.model = body.model;
      const model = String(body.model || ''), plan = who === 'plan', m = S()[this.a.id]?.models?.find((x) => x.id === model); // bez zvolené úrovně = Auto (src/guard/effort.cjs)
      const effort = body.reasoning_effort || autoEffort({ text: now?.text, name: `${m?.name || ''} ${model}`, levels: m?.efforts || [], plan, before: this.level }); this.level = effort; this.auto = !body.reasoning_effort; this.levelAt = Date.now();
      const k = [model, plan, dir].join('|');
      try {
        if (!now) throw new Error('prázdný dotaz');
        if (this.skip) await Promise.race([this.skip.done, new Promise((r) => setTimeout(r, 4000))]);
        if (this.skip) { this.conn?.close(); this.conn = null; this.skip = null; }
        const seen = this.mem.seen, h = turns.map(turnHash);
        const samePrefix = seen.length < h.length && seen.every((x, i) => x === h[i]);
        const retryFailed = !!this.mem.lastFailed && seen.length === h.length && seen.slice(0, -1).every((x, i) => x === h[i]);
        const known = !!this.mem.native && (samePrefix || retryFailed);
        let missed = known ? (retryFailed ? [] : turns.slice(seen.length, -1)) : turns.slice(0, -1);
        if (this.conn && (this.key !== k || this.conn.over || !known)) { this.conn.close(); this.conn = null; }
        if (this.conn && this.tuned !== effort && !await this.conn.tune?.(effort)) { this.conn?.close(); this.conn = null; } // jiný effort: za běhu, a když to program neumí, spustit znovu se stejnou konverzací
        this.tuned = effort;
        if (!this.conn) {
          const bin = await findOf(this.a); if (!bin) throw new Error('missing');
          const start = async (resume) => { this.lost = false; trace.sid = this.sid; const conn = this.a.open({ bin, cwd: dir, resume, model, effort, plan, extra: extraOf(this.a, this.sid), onEvent: (e) => { if (this.conn === conn || !this.conn) this.event(e); }, onExit: (code, err) => { if (this.conn === conn) this.gone(code, err); } }); this.conn = conn; this.starting = true; try { await conn.started; } finally { this.starting = false; } };
          this.key = k; this.dir = dir; this.plan = plan;
          try { await start(known ? this.mem.native : null); } catch (e) { if (!known || e.api) throw e; log(`[programy] ${this.a.name}: dřívější konverzaci se nepovedlo otevřít (${e.message}) → nová`); this.lost = true; const old = this.conn; this.conn = null; old?.close(); const keep = true; await start(null); this.lost = keep; }
          if (this.lost) missed = turns.slice(0, -1);
        }
        if (n !== this.n) return;
        const again = body.messages.at(-1)?.role === 'tool'; // appka se mezitím restartovala uprostřed práce
        this.hadWork = false; this.mem.seen = h; delete this.mem.lastFailed; remember();
        await this.conn.turn(again && known && !this.lost ? 'Continue where you stopped.' : contextOf(missed) + (now.text || L('See the image.', 'Podívej se na obrázek.')), now.images);
      } catch (e) { if (n === this.n) { log(`[programy] ${this.a.name}: ${e.message}`); if (e.api || !this.conn || this.conn.over) { this.conn?.close(); this.conn = null; } this.queue.push({ t: 'end', ok: false, error: e.api ? 'api' : e.message }); this.pump(); } }
    }
    gone(code, err) { if (this.starting) return; this.conn = null; // při startu chybu vyřídí begin()
      if (this.skip) { this.skip.ok(); this.skip = null; return; } if (this.on && !this.queue.some((e) => e.t === 'end')) this.event({ t: 'end', ok: false, error: err || `program skončil (${code})` }); }

    event(e) {
      if (e.t === 'session') { if (e.lost) this.lost = true; if (this.mem.native !== e.id) { this.mem.native = e.id; remember(); } return; }
      if (e.t === 'limit') { const i = info.get(this.a.id) || { limits: [], at: 0 }, l = { id: e.id, used: e.used, resetsAt: e.resetsAt }; if (e.used !== null) i.limits = [...(i.limits || []).filter((x) => x.id !== e.id || x.group), l]; if (e.hit) this.hit = l; info.set(this.a.id, i); return; }
      if (this.skip) { if (e.t === 'end') { this.skip.ok(); this.skip = null; this.rest(); } return; } // zbytek zastaveného tahu
      if (!this.on || this.starting) return; // chyba při startu patří begin(), ne do chatu
      if (e.t === 'plan') return o.plan?.(this.sid, e.items);
      if (e.t === 'usage') { this.used = e.used; this.size = e.size || this.size; return; }
      if (e.t !== 'end') this.moved(e);
      if (e.t === 'think') { const d = (this.thinks ||= thought()).push(e.delta || ''); if (!d) return; e = { ...e, delta: d }; } else if (this.thinks) { const d = this.thinks.end(); this.thinks = null; if (d) this.queue.push({ t: 'think', delta: d }); }
      if (e.t === 'text' || e.t === 'tool' || e.t === 'ask') this.hadWork = true;
      if (e.t === 'tool') { if (this.steps.has(e.id)) return; const s = { ...e, asks: [], done: false, wait: [], at: Date.now() }; this.steps.set(e.id, s); this.queue.push({ t: 'tool', s }); return this.pump(); }
      if (e.t === 'ask' && e.kind === 'edit' && this.plan) { this.conn?.answer(e.key, false, 'Plan mode: do not change anything, describe the plan in the chat.'); return; }
      if (e.t === 'ask') { let s = this.steps.get(e.id); if (!s) { s = { id: e.id || e.key, kind: e.kind, title: e.title, input: e.input, asks: [], done: false, wait: [], own: true, at: Date.now() }; this.steps.set(s.id, s); this.queue.push({ t: 'tool', s }); } s.asks.push({ key: e.key, kind: e.kind, title: e.title || s.title, input: { ...s.input, ...e.input } }); s.now = true; this.wake(s); return this.pump(); }
      if (e.t === 'toolEnd') { const s = this.steps.get(e.id); if (s) { clearTimeout(s.lost); s.lost = 0; s.done = true; s.ok = e.ok; s.output = e.output || s.output; s.change = e.change || s.change; this.wake(s); } return; }
      if (e.t === 'end') { this.used = e.used || this.used; this.size = e.size || this.size; this.out = e.out || 0; if (!e.ok && !this.hadWork) { this.mem.lastFailed = true; remember(); } for (const s of this.steps.values()) { clearTimeout(s.lost); s.lost = 0; if (!s.done) { s.done = true; s.ok = !!e.ok; this.wake(s); } } }
      this.queue.push(e); this.pump();
    }
    wake(s) { for (const f of s.wait.splice(0)) f(); }
    /**
     * Program pokračuje, ale u dřívějšího kroku neřekl, že skončil → krok uzavřít. Antigravity jednou „hotovo“ neposlala (31. 12. 2026):
     * OpenCode čekalo na krok, další příkaz programu na svolení, které se nemohlo ukázat, a chat stál 10 hodin. Úprava, čtení a pomocné
     * nástroje trvají okamžik; příkaz může běžet dlouho na pozadí, tam rozhodne až další krok, který nezačal spolu s ním.
     */
    moved(e) {
      for (const s of this.steps.values()) {
        if (s.done || s.lost || s.asks.length || s.id === e.id || (s.kind === 'bash' && !(/^(?:tool|ask)$/.test(e.t) && Date.now() - s.at > LOST_MS * 0.3))) continue;
        s.lost = setTimeout(() => { s.lost = 0; if (s.done || s.asks.length || this.steps.get(s.id) !== s) return; log(`[programy] ${this.a.name}: krok bez konce uzavřen (${String(s.title).slice(0, 80)})`); s.done = true; s.ok = true; this.wake(s); }, s.kind === 'bash' ? LOST_MS * 3 : LOST_MS); s.lost.unref?.();
      }
    }

    attach(res, body) {
      clearTimeout(this.lonely);
      this.res = res; this.model = body.model; this.wrote = false; this.calls = 0;
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); this.send({ role: 'assistant', content: '' });
      const beat = setInterval(() => { try { res.write(': \n\n'); } catch {} }, 10000);
      res.on('close', () => { clearInterval(beat); if (this.res === res) { this.res = null; this.stop('zastaveno'); } });
      this.pump();
    }
    send(delta, finish = null, usage) { this.res?.write(`data: ${JSON.stringify({ id: 'czek', object: 'chat.completion.chunk', created: 0, model: this.model, choices: [{ index: 0, delta, finish_reason: finish }], ...(usage ? { usage } : {}) })}\n\n`); }
    finish(why) {
      clearTimeout(this.timer); const res = this.res; if (!res) return;
      const used = Math.round(Math.min(this.used || 0, this.size * 0.8)); // historii zkracuje program sám, OpenCode ji zkracovat nemá
      this.send({}, why, { prompt_tokens: used, completion_tokens: this.out, total_tokens: used + this.out }); this.res = null; res.end('data: [DONE]\n\n');
    }
    call(list) {
      const verb = { edit: L('Edit ', 'Úprava '), read: L('Read ', 'Čtení '), web: 'Web ' }, s = list[0], rel = (t) => { const x = path.isAbsolute(t) ? path.relative(this.dir, t) : t; return !x || x.startsWith('..') ? t : x; };
      const title = /^(?:Run )?manage_task$/.test(s.title) ? L('Checking on a background command', 'Kontroluje příkaz na pozadí') : ((verb[s.kind] || '') + (s.kind === 'bash' ? s.label || shortCommand(s.title) : [...new Set(list.map((x) => rel(x.title)))].filter(Boolean).join(', '))).replace(/\s+/g, ' ').trim().slice(0, 200) || this.a.name;
      this.send({ tool_calls: [{ index: this.calls++, id: 'call_' + crypto.randomBytes(9).toString('hex'), type: 'function', function: { name: this.a.tool, arguments: JSON.stringify({ description: title, id: list.map((x) => x.id), ...this.shape(list, rel) }) } }] });
    }
    /** Co z kroku potřebuje okno, aby ho nakreslilo jako vlastní krok OpenCode (src/stepCards.js). */
    shape(list, rel) {
      const s = list[0], names = [...new Set(list.map((x) => rel(x.title)))].filter(Boolean);
      if (s.kind === 'bash') return { kind: 'bash', command: String(s.title).slice(0, 4000) };
      if (s.kind === 'edit' || s.kind === 'read') return names.length ? { kind: s.kind, filePath: (names.length > 1 ? names.map((n) => n.split(/[\\/]/).pop()).join(', ') : names[0].replace(/\\/g, '/')).slice(0, 400) } : {};
      return s.kind === 'web' && /^https?:/.test(s.title) ? { kind: 'web', url: String(s.title).slice(0, 1000) } : {};
    }
    /** Fronta → odpověď pro OpenCode. Čtení za sebou se ukáže jako jeden krok, nástroj odpověď ukončí. */
    pump() {
      if (!this.res) return; clearTimeout(this.timer);
      for (;;) {
        const e = this.queue[0], s = e?.t === 'tool' ? e.s : null;
        if (s && s.kind === 'read' && !s.now) { this.queue.shift(); this.group.push(s); continue; }
        if (this.group.length && (e || this.group.some((x) => x.now))) { this.call(this.group.splice(0)); continue; }
        if (s) { this.queue.shift(); this.call([s]); continue; }
        if (!e) { if (this.calls) this.timer = setTimeout(() => this.finish('tool_calls'), BATCH_MS); else if (this.group.length) this.timer = setTimeout(() => { if (this.res && this.group.length) { this.call(this.group.splice(0)); this.pump(); } }, READS_MS); return; }
        if (this.calls) { this.finish('tool_calls'); return; }
        this.queue.shift();
        if (e.t === 'part') { if (this.wrote) this.gap = true; }
        else if (e.t === 'text') { if (e.part && this.last && e.part !== this.last && this.wrote) this.gap = true; this.last = e.part || this.last; if (e.delta) { this.send({ content: (this.gap ? '\n\n' : '') + e.delta }); this.gap = false; this.wrote = true; } }
        else if (e.t === 'think') { if (e.delta) this.send({ reasoning_content: e.delta }); }
        else if (e.t === 'end') {
          if (!e.ok) this.send({ content: (this.wrote ? '\n\n' : '') + this.explain(e.error) });
          if (e.ok && this.pending.length && this.conn) { const next = this.pending.splice(0); this.gap = this.wrote; this.steps.clear(); this.conn.turn(next.map((x) => x.text).join('\n\n'), next.flatMap((x) => x.images)).catch((x) => this.event({ t: 'end', ok: false, error: x.message })); continue; }
          this.finish('stop'); this.on = false; this.pending = []; this.steps.clear(); this.queue = []; this.rest();
          if (this.want) { if (e.ok) o.handoff?.({ id: this.a.id, sid: this.sid }); else this.want = ''; }
          return;
        }
      }
    }
    explain(err) {
      const n = this.a.name, when = this.hit?.resetsAt ? new Date(this.hit.resetsAt).toLocaleString(en() ? 'en' : 'cs', { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '';
      if (err === 'api') return L(`${n} is set to paid API billing, not to your plan. czek-ai did not send it anything. Remove the API key from its settings (or the environment variable) and sign in with your plan in Settings → Subscriptions.`, `${n} je teď nastavený na placené API, ne na tvůj plán. czek-ai mu nic neposlal. Odeber API klíč z jeho nastavení (nebo z proměnné prostředí) a přihlas se plánem v Nastavení → Předplatné.`);
      if (err === 'login' || /not logged in|log ?in|authenticat|unauthori[sz]ed|\b401\b/i.test(err || '')) return L(`${n} is not signed in. Sign in under Settings → Subscriptions.`, `${n} není přihlášený. Přihlas ho v Nastavení → Předplatné.`);
      if (err === 'missing') return L(`${n} is not installed on this computer.`, `${n} v tomhle počítači není nainstalovaný.`);
      if (this.hit || /limit|quota|exhaust/i.test(err || '')) { const w = when; this.hit = null; return L(`${n}: your plan has reached its limit${w ? `, it resets ${w}` : ''}. Pick another model and continue here, it will see the conversation.`, `${n}: tvůj plán narazil na limit${w ? `, obnoví se ${w}` : ''}. Vyber jiný model a pokračuj tady, rozhovor uvidí.`) + (err ? `\n\n> ${String(err).slice(0, 300)}` : ''); }
      return L(`${n} stopped with an error: `, `${n} skončil s chybou: `) + String(err || '?').slice(0, 500);
    }
    stop(why) {
      if (!this.on) return; this.on = false; this.n++; clearTimeout(this.timer); this.queue = []; this.group = []; this.pending = [];
      for (const s of this.steps.values()) { clearTimeout(s.lost); s.lost = 0; if (!s.done) { s.done = true; s.ok = false; s.output = why; this.wake(s); } } this.steps.clear();
      if (!this.conn) return; let ok; const done = new Promise((r) => { ok = r; }); this.skip = { ok, done }; this.conn.interrupt();
      const conn = this.conn; setTimeout(() => { if (this.skip?.done === done) { conn.close(); this.skip = null; ok(); if (this.conn === conn) this.conn = null; } }, 5000).unref?.();
      log(`[programy] ${this.a.name}: ${why}`);
    }
    rest() { clearTimeout(this.idle); this.idle = setTimeout(() => this.close(), IDLE_MS); this.idle.unref?.(); const rested = [...runs.values()].filter((r) => r.conn && !r.on); if (rested.length > 2) rested[0].close(); }
    close() { clearTimeout(this.idle); clearTimeout(this.timer); this.on = false; const c = this.conn; this.conn = null; c?.close(); }
  }

  // ---- místní server pro OpenCode a plugin ----
  const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
  const say = (res, body, text) => { const ch = (d, f) => `data: ${JSON.stringify({ id: 'czek', object: 'chat.completion.chunk', created: 0, model: body.model, choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`; res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(ch({ role: 'assistant', content: text }, null) + ch({}, 'stop') + 'data: [DONE]\n\n'); };
  async function chat(a, req, res, body) {
    const sid = req.headers['x-czek-session'], who = req.headers['x-czek-agent'] || '';
    if (localSummary.isSummaryRequest(body)) return void localSummary.reply(res, body, localSummary.summarize(body.messages));
    if (!sid || who === 'title' || who === 'summary') return say(res, body, (turnsOf(body.messages).at(-1)?.text || 'Chat').replace(/\s+/g, ' ').slice(0, 60));
    const dir = decodeURIComponent(req.headers['x-czek-dir'] || ''); if (!dir || !fs.existsSync(dir)) return say(res, body, L('Open a project folder first.', 'Nejdřív otevři složku projektu.'));
    if (!S()[a.id]?.on) return say(res, body, L(`${a.name} is switched off in Settings → Subscriptions.`, `${a.name} je vypnutý v Nastavení → Předplatné.`));
    const id = a.id + ' ' + sid; let run = runs.get(id); if (!run) runs.set(id, run = new Run(a, sid));
    for (const r of runs.values()) if (r !== run && r.sid === sid && !r.on) r.close(); // chat přešel k jinému programu
    if (run.on && !run.res) { const t = turnsOf(body.messages); for (const x of t.slice(run.count)) { if (!x.images.length && run.conn?.steer(x.text)) continue; run.pending.push(x); } if (t.length > run.count) { run.count = t.length; run.mem.seen = t.map(turnHash); remember(); } return run.attach(res, body); }
    if (run.on) run.stop('nahrazeno novým dotazem');
    const go = run.begin(body, who, dir); run.attach(res, body); await go;
  }
  /** Plugin čeká na krok: buď je potřeba svolení, nebo výsledek. Nejdéle 20 s, pak se zeptá znovu. */
  async function step(req, res, b) {
    const run = [...runs.values()].find((r) => r.sid === b.session && r.a.tool === b.tool), list = (b.id || []).map((x) => run?.steps.get(x)).filter(Boolean);
    // Zastavení hlásí plugin sám (/stop). Přerušené spojení práci neukončí, plugin se zeptá znovu; když se do pár sekund neozve, OpenCode skončilo.
    if (run) clearTimeout(run.lonely);
    let gone = false; res.on('close', () => { if (!res.writableEnded) { gone = true; if (run) { clearTimeout(run.lonely); run.lonely = setTimeout(() => run.stop('zastaveno'), LONELY_MS); run.lonely.unref?.(); } for (const s of list) run?.wake(s); } });
    for (const until = Date.now() + 20000; !gone;) {
      const ask = list.flatMap((s) => s.asks.map((x) => [s, x]))[0];
      if (ask) return json(res, 200, { ask: ask[1] });
      if (list.every((s) => s.done)) return json(res, 200, { done: true, ok: list.every((s) => s.ok !== false), change: list.length === 1 && list[0].ok !== false ? list[0].change || undefined : undefined, output: list.map((s) => String(s.output || '')).filter(Boolean).join('\n\n').slice(0, 20000) });
      const left = until - Date.now(); if (left <= 0) return json(res, 200, {});
      await new Promise((r) => { const t = setTimeout(r, left); for (const s of list) if (!s.done) s.wait.push(() => { clearTimeout(t); r(); }); });
    }
  }
  function halt(res, b) { const run = [...runs.values()].find((r) => r.sid === b.session && r.a.tool === b.tool); clearTimeout(run?.lonely); run?.stop('zastaveno'); json(res, 200, { ok: true }); }
  function answer(res, b) {
    const run = [...runs.values()].find((r) => r.sid === b.session && r.a.tool === b.tool);
    for (const s of run?.steps.values() || []) { const i = s.asks.findIndex((x) => x.key === b.key); if (i < 0) continue; s.asks.splice(i, 1); run.conn?.answer(b.key, !!b.yes, b.why); if (s.own || !b.yes) { s.done = true; s.ok = !!b.yes; s.output ||= b.yes ? '' : L('Declined.', 'Zamítnuto.'); run.wake(s); } }
    json(res, 200, { ok: true });
  }
  function listen() {
    if (server) return Promise.resolve(url);
    return new Promise((ok, no) => {
      server = http.createServer((req, res) => {
        // Spojení na jedno použití: dotaz pluginu, který přišel ve chvíli zavírání nečinného spojení, padal na ECONNRESET a krok hotového
        // programu svítil jako chyba (živě 31. 12. 2026; v tu chvíli 11 ze 180 dotazů, takhle 0).
        res.setHeader('connection', 'close');
        if (req.headers.authorization !== 'Bearer ' + key) return json(res, 403, { error: 'forbidden' });
        if (req.method !== 'POST') return json(res, req.url === '/mcp' ? 405 : 403, { error: 'forbidden' });
        const parts = []; req.on('data', (c) => parts.push(c)); req.on('end', () => {
          let b; try { b = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { return json(res, 400, { error: 'JSON' }); }
          const m = /^\/(\w+)\/v1\/chat\/completions$/.exec(req.url), a = m && byId.get(m[1]);
          const work = a ? chat(a, req, res, b) : req.url === '/step' ? step(req, res, b) : req.url === '/answer' ? answer(res, b) : req.url === '/stop' ? halt(res, b) : req.url === '/mcp' ? mcp(req, res, b) : req.url === '/artifact' ? (published(b), json(res, 200, {})) : json(res, 404, { error: 'not found' });
          Promise.resolve(work).catch((e) => { log('[programy] chyba', e.message); if (!res.headersSent) json(res, 500, { error: e.message }); else res.end(); });
        });
      });
      server.requestTimeout = 0; server.headersTimeout = 60000; server.on('error', no);
      server.listen(0, '127.0.0.1', () => { url = `http://127.0.0.1:${server.address().port}`; ok(url); });
    });
  }
  function stop() { for (const id of [...jobs.keys()]) cancelLogin(id); for (const r of runs.values()) r.close(); runs.clear(); server?.closeAllConnections?.(); server?.close(); server = null; url = ''; }
  const label = (provider, id) => { const a = adapters.find((x) => PROVIDER(x.id) === provider); return a ? { model: S()[a.id]?.models?.find((m) => m.id === id)?.name || id, providerName: a.name } : null; };
  const release = (dir) => { for (const r of runs.values()) if (r.dir === dir) r.close(); }; // složka se bude mazat, program ji nesmí držet
  const working = () => [...runs.values()].filter((r) => r.on).map((r) => ({ sid: r.sid, model: S()[r.a.id]?.models?.find((m) => m.id === r.model)?.name || r.model || r.a.name, providerName: r.a.name, since: r.startedAt || r.levelAt || Date.now() }));
  return { release, label, listen, stop, configure, state, toggle, login, loginCode, cancelLogin, install, update, logout, terminal, localChanged, refresh: () => Promise.all(adapters.filter((a) => S()[a.id]?.on).map((a) => look(a, true, true))), installUrl: (id) => byId.get(id)?.install, anyOn: () => adapters.some((a) => S()[a.id]?.on), runs, working, effortOf: (sid) => { const r = [...runs.values()].filter((x) => x.sid === sid && x.level).sort((x, y) => (y.levelAt || 0) - (x.levelAt || 0))[0]; return r ? { level: r.level, auto: r.auto, provider: r.a.name } : null; }, ids: adapters.map((a) => PROVIDER(a.id)) };
}
module.exports = { createAgents, turnsOf, contextOf, PROVIDERS: [...ADAPTERS.map((a) => PROVIDER(a.id)), 'agent-acp'], TOOLS: [...ADAPTERS.map((a) => a.tool), 'acp'] };
