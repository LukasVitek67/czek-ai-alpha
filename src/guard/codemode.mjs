// czek-guard: Code Mode pro MCP servery (podle Cloudflare „Code Mode“, blog.cloudflare.com/code-mode-mcp, 2026).
// Místo jednoho nástroje OpenCode na každý nástroj MCP serveru (popis + JSON schéma každého v KAŽDÉM kroku agenta)
// dostane model dva nástroje: mcp_search (JS nad seznamem nástrojů a jejich schémat) a mcp_execute (JS, který volá
// nástroje přes mcp.call a výsledky filtruje/řetězí sám, mezivýsledky do kontextu nejdou). czek-ai přesune MCP
// servery z konfigurace OpenCode do codemode.json vedle pluginu (src/opencode.js applyCodeMode) a v OpenCode je vypne.
// Kód modelu běží v node:vm kontextu jen s mcp/tools/console (bez require, process, fs, fetch). Není to bezpečnostní
// hranice (agent má i tak bash), jde o rozsah a o to, aby velká data nešla do kontextu.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PROTOCOL = '2025-06-18';
const CLIENT = { name: 'czek-ai-codemode', version: '1' };
export const OUT_MAX = 24000;
export const RUN_MS = 60000;

// ------------------------------------------------------------------ MCP klient (stdio + Streamable HTTP)
class StdioClient {
  constructor(name, def) { this.name = name; this.def = def; this.id = 0; this.wait = new Map(); this.buf = ''; this.err = ''; }
  start(timeoutMs) {
    const cmd = Array.isArray(this.def.command) ? this.def.command : [this.def.command];
    this.p = spawn(cmd[0], cmd.slice(1), { env: { ...process.env, ...(this.def.environment || {}) }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: process.platform === 'win32' && !/\.(exe|com)$/i.test(cmd[0]) });
    this.p.stdout.setEncoding('utf8');
    this.p.stdout.on('data', (d) => {
      this.buf += d;
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1);
        if (!line) continue;
        let m; try { m = JSON.parse(line); } catch { continue; }
        const w = m.id != null && this.wait.get(m.id);
        if (w) { this.wait.delete(m.id); m.error ? w.no(new Error(m.error.message || JSON.stringify(m.error))) : w.ok(m.result); }
      }
    });
    this.p.stderr.on('data', (d) => { this.err = (this.err + d).slice(-2000); });
    const dead = (why) => { for (const w of this.wait.values()) w.no(new Error(`${this.name}: ${why}${this.err ? ' – ' + this.err.trim().split('\n').pop() : ''}`)); this.wait.clear(); this.closed = true; };
    this.p.on('error', (e) => dead(e.message));
    this.p.on('exit', (c) => dead(`process exited (${c})`));
    return this.init(timeoutMs);
  }
  send(method, params, timeoutMs = 30000) {
    if (this.closed) return Promise.reject(new Error(`${this.name}: not running`));
    const id = ++this.id;
    return new Promise((ok, no) => {
      const t = setTimeout(() => { this.wait.delete(id); no(new Error(`${this.name}: ${method} timed out after ${timeoutMs} ms`)); }, timeoutMs);
      this.wait.set(id, { ok: (v) => { clearTimeout(t); ok(v); }, no: (e) => { clearTimeout(t); no(e); } });
      this.p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }
  notify(method, params) { try { this.p.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n'); } catch {} }
  async init(timeoutMs) {
    const r = await this.send('initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: CLIENT }, timeoutMs);
    this.notify('notifications/initialized', {});
    return r;
  }
  close() { try { this.p.kill(); } catch {} }
}

class HttpClient {
  constructor(name, def) { this.name = name; this.def = def; this.id = 0; this.session = null; }
  async send(method, params, timeoutMs = 30000, notify = false) {
    const id = notify ? undefined : ++this.id;
    const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': PROTOCOL, ...(this.def.headers || {}) };
    if (this.session) headers['mcp-session-id'] = this.session;
    const r = await fetch(this.def.url, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', ...(notify ? {} : { id }), method, params }), signal: AbortSignal.timeout(timeoutMs) });
    const sid = r.headers.get('mcp-session-id'); if (sid) this.session = sid;
    if (notify) return null;
    if (r.status === 401 || r.status === 403) throw new Error(`${this.name}: HTTP ${r.status} – the server needs sign-in (OAuth). Add an Authorization header to its entry in the OpenCode config, or turn Code Mode off for it.`);
    const text = await r.text();
    if (!r.ok) throw new Error(`${this.name}: HTTP ${r.status} ${text.slice(0, 300)}`);
    const msgs = (r.headers.get('content-type') || '').includes('text/event-stream')
      ? text.split(/\r?\n\r?\n/).map((ev) => ev.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n')).filter(Boolean)
      : [text];
    for (const s of msgs) {
      let m; try { m = JSON.parse(s); } catch { continue; }
      for (const x of Array.isArray(m) ? m : [m]) if (x.id === id) { if (x.error) throw new Error(x.error.message || JSON.stringify(x.error)); return x.result; }
    }
    throw new Error(`${this.name}: no response to ${method}`);
  }
  async start(timeoutMs) {
    const r = await this.send('initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: CLIENT }, timeoutMs);
    await this.send('notifications/initialized', {}, timeoutMs, true).catch(() => {});
    return r;
  }
  close() { if (this.session) fetch(this.def.url, { method: 'DELETE', headers: { 'mcp-session-id': this.session, ...(this.def.headers || {}) } }).catch(() => {}); }
}

/** Připojení ke všem serverům z codemode.json (líně, jednou); chybu serveru si pamatuje a vrátí ji modelu. */
export class Hub {
  constructor(servers, { connectMs = 20000 } = {}) { this.defs = servers || {}; this.connectMs = connectMs; this.clients = new Map(); this.tools = null; this.errors = {}; }
  get names() { return Object.keys(this.defs); }
  async ready() {
    if (this.tools) return this.tools;
    if (!this.loading) this.loading = (async () => {
      const all = [];
      await Promise.all(this.names.map(async (name) => {
        const def = this.defs[name];
        const c = def.type === 'remote' || def.url ? new HttpClient(name, def) : new StdioClient(name, def);
        try {
          await c.start(def.timeout || this.connectMs);
          const list = []; let cursor;
          do { const r = await c.send('tools/list', cursor ? { cursor } : {}, this.connectMs); list.push(...(r.tools || [])); cursor = r.nextCursor; } while (cursor);
          this.clients.set(name, c);
          for (const t of list) all.push({ server: name, name: t.name, description: t.description || '', inputSchema: t.inputSchema || {}, ...(t.outputSchema ? { outputSchema: t.outputSchema } : {}) });
        } catch (e) { this.errors[name] = e.message; c.close(); }
      }));
      this.tools = all;
      return all;
    })();
    return this.loading;
  }
  async call(server, tool, args = {}) {
    await this.ready();
    const c = this.clients.get(server);
    if (!c) throw new Error(this.errors[server] ? `server ${server} is not available: ${this.errors[server]}` : `unknown server "${server}" (servers: ${this.names.join(', ')})`);
    if (!this.tools.some((t) => t.server === server && t.name === tool)) throw new Error(`server ${server} has no tool "${tool}" – find it with mcp_search`);
    const r = await c.send('tools/call', { name: tool, arguments: args || {} }, this.defs[server].timeout || RUN_MS);
    const text = (r.content || []).filter((x) => x.type === 'text').map((x) => x.text).join('\n');
    if (r.isError) throw new Error(`${server}.${tool}: ${text || 'error'}`);
    if (r.structuredContent !== undefined) return r.structuredContent;
    const other = (r.content || []).filter((x) => x.type !== 'text');
    if (!other.length) { try { return JSON.parse(text); } catch { return text; } }
    return { text, content: other.map((x) => (x.type === 'image' ? { type: 'image', mimeType: x.mimeType, bytes: Math.round((x.data || '').length * 0.75) } : x)) };
  }
  close() { for (const c of this.clients.values()) c.close(); this.clients.clear(); }
}

// ------------------------------------------------------------------ běh kódu modelu
const BASE = { JSON, Math, Date, Array, Object, String, Number, Boolean, Promise, Error, TypeError, RegExp, Map, Set, Symbol, parseInt, parseFloat, isNaN, isFinite, encodeURIComponent, decodeURIComponent, structuredClone };

/** Spustí `code` (async arrow funkce nebo tělo funkce) s danými globály; vrátí { value, logs }. */
export async function runCode(code, globals, timeoutMs = RUN_MS) {
  const logs = [];
  const log = (...a) => { if (logs.length < 200) logs.push(a.map((x) => (typeof x === 'string' ? x : safeJson(x))).join(' ')); };
  const sandbox = vm.createContext({ ...BASE, ...globals, console: { log, info: log, warn: log, error: log } }, { codeGeneration: { strings: false, wasm: false } });
  const src = String(code || '').trim();
  let fn;
  for (const wrap of [`(${src})`, `(async () => {\n${src}\n})`]) {
    try { const v = vm.runInContext(wrap, sandbox, { timeout: 5000 }); if (typeof v === 'function') { fn = v; break; } } catch (e) { if (e?.name !== 'SyntaxError') throw e; } // chyba z jiného realmu → instanceof nefunguje
  }
  if (!fn) throw new SyntaxError('code must be an async arrow function, e.g. async () => { const r = await mcp.call("server", "tool", {…}); return r; }');
  sandbox.__fn = fn;
  let timer;
  const value = await Promise.race([
    Promise.resolve(vm.runInContext('__fn()', sandbox, { timeout: 5000 })),
    new Promise((_, no) => { timer = setTimeout(() => no(new Error(`code timed out after ${timeoutMs} ms`)), timeoutMs); }),
  ]).finally(() => clearTimeout(timer));
  return { value, logs };
}

export function safeJson(v) {
  try { return JSON.stringify(v, (k, x) => (typeof x === 'bigint' ? String(x) : x), 1) ?? 'undefined'; } catch (e) { return `[unserializable: ${e.message}]`; }
}
export function formatResult({ value, logs }) {
  let out = value === undefined ? '(no return value – return the data you need)' : typeof value === 'string' ? value : safeJson(value);
  if (logs.length) out = `console:\n${logs.join('\n')}\n\nresult:\n${out}`;
  if (out.length > OUT_MAX) out = out.slice(0, OUT_MAX) + `\n…[cut at ${OUT_MAX} of ${out.length} characters: filter or map inside the code and return only what you need]`;
  return out;
}

// Stejné proměnné jako konfigurace OpenCode: {env:NAME} a {file:cesta} (~ = domov, relativní k souboru konfigurace)
export function resolveVars(v, dir = process.cwd()) {
  if (typeof v === 'string') return v.replace(/\{env:([^}]+)\}/g, (_, n) => process.env[n] || '').replace(/\{file:([^}]+)\}/g, (_, p) => {
    const f = p.startsWith('~/') ? path.join(process.env.USERPROFILE || process.env.HOME || '', p.slice(2)) : path.resolve(dir, p);
    try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; }
  });
  if (Array.isArray(v)) return v.map((x) => resolveVars(x, dir));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolveVars(x, dir)]));
  return v;
}
export const loadServers = (file, configDir) => { try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); return j && typeof j.servers === 'object' ? resolveVars(j.servers, configDir || j.configDir) : {}; } catch { return {}; } };
export const defaultFile = () => path.join(path.dirname(fileURLToPath(import.meta.url)), 'codemode.json');

/** Nástroje mcp_search a mcp_execute; null, když v codemode.json nejsou servery. */
export function codeModeTools(plug, { file = defaultFile(), servers, hub } = {}) {
  const defs = servers || loadServers(file);
  const names = Object.keys(defs);
  if (!names.length) return null;
  const h = hub || new Hub(defs);
  const z = plug.tool.schema;
  const list = names.join(', ');
  return {
    hub: h,
    tools: {
      mcp_search: plug.tool({
        description: [
          `Search the tools of the connected MCP servers (${list}). They are not listed as separate tools: find what you need here, then call it with mcp_execute.`,
          'code: a JavaScript async arrow function. Globals: `tools` = [{server, name, description, inputSchema, outputSchema?}], `servers` = [{name, tools, error?}].',
          'Return only what you need, e.g. async () => tools.filter(t => /issue/i.test(t.name + t.description)).map(t => ({server: t.server, name: t.name, description: t.description}))',
          'then read one schema: async () => tools.find(t => t.server === "github" && t.name === "create_issue").inputSchema',
        ].join('\n'),
        args: { code: z.string().describe('JavaScript async arrow function that filters `tools` and returns the result.') },
        async execute(args) {
          try {
            const tools = await h.ready();
            const servers = h.names.map((n) => ({ name: n, tools: tools.filter((t) => t.server === n).length, ...(h.errors[n] ? { error: h.errors[n] } : {}) }));
            return formatResult(await runCode(args.code, { tools: structuredClone(tools), servers }, 15000));
          } catch (e) { return `mcp_search failed: ${e.message}`; }
        },
      }),
      mcp_execute: plug.tool({
        description: [
          `Run JavaScript that calls MCP server tools (${list}). Find tool names and input schemas with mcp_search first.`,
          'code: a JavaScript async arrow function. `await mcp.call(server, tool, args)` returns the tool result (parsed JSON when possible) and throws on a tool error.',
          'Chain calls, loop, paginate and filter inside the code and return only the final data: intermediate results never enter your context. console.log output is returned too.',
          'No require, fs, process or fetch. Example: async () => { const repos = await mcp.call("github", "search_repositories", {query: "czek"}); return repos.items.slice(0, 5).map(r => r.full_name); }',
        ].join('\n'),
        args: { code: z.string().describe('JavaScript async arrow function using mcp.call(server, tool, args); return the result you need.') },
        async execute(args) {
          try {
            await h.ready();
            const mcp = { call: (s, t, a) => h.call(String(s), String(t), a), servers: h.names };
            return formatResult(await runCode(args.code, { mcp }, RUN_MS));
          } catch (e) { return `mcp_execute failed: ${e.message}`; }
        },
      }),
    },
  };
}
