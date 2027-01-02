'use strict';
// Antigravity přes `agy acp` (Agent Client Protocol). Podmínky Google (antigravity.google/terms, §6) tohle výslovně dovolují: „wrapping it
// with a third-party user interface (e.g., via agent client protocol)“. Zakazují brát z programu přihlášení a dělat z něj jen bránu
// k modelu, proto celou práci dělá Antigravity svými nástroji. Čerpá limity účtu Google (zdarma, AI Pro, Ultra).
const path = require('path');
const { findBin, ask, talk, rpc, HOME, OS_ENV, WIN } = require('./proc');
const { statusOf } = require('../planTracker');
const { antigravityChange } = require('./change');

const find = () => findBin({ forced: process.env.CZEK_AGY_BIN, names: WIN ? ['agy.exe'] : ['agy'], dirs: [WIN && OS_ENV.LOCALAPPDATA && path.join(OS_ENV.LOCALAPPDATA, 'agy', 'bin'), path.join(HOME, '.agy', 'bin'), path.join(HOME, '.local', 'bin')].filter(Boolean) });
const login = ['login'], logout = ['logout'], update = ['update'], terminal = (native, model) => [...(native ? ['--conversation', native] : []), ...(model ? ['--model', model] : [])];
async function status(bin) {
  const [s, u] = await Promise.all([ask(bin, ['login', '--status'], 20000), ask(bin, ['usage', '--json'], 20000)]);
  if (s.code !== 0) return { state: 'out' };
  if (!/OAuth/i.test(s.out + s.err)) return { state: 'api', why: 'API key' };
  let groups = []; try { groups = JSON.parse(u.out).command?.data?.groups || []; } catch {}
  return { state: 'in', plan: 'Google', email: /\S+@\S+\.\w+/.exec(s.out + s.err)?.[0] || '', limits: groups.flatMap((g) => (g.buckets || []).filter((b) => typeof b.remaining_fraction === 'number').map((b) => ({ id: b.window === 'weekly' ? 'seven_day' : 'five_hour', group: g.name, used: 1 - b.remaining_fraction, resetsAt: Date.parse(b.reset_time) || null }))) };
}
async function models(bin) {
  const r = await ask(bin, ['models'], 30000), out = new Map();
  for (const l of r.out.split(/\r?\n/)) {
    const m = /^([a-z0-9.-]+?)(?:-(low|medium|high|xhigh))?\t(.+?)(?:\s+\((?:Low|Medium|High|XHigh)\))?\s*$/i.exec(l); if (!m) continue;
    if (!out.has(m[1])) out.set(m[1], { id: m[1], name: m[3], efforts: [], context: /^claude|^gpt/.test(m[1]) ? 200000 : 1048576, image: true });
    if (m[2]) out.get(m[1]).efforts.push(m[2]);
  }
  const rank = ['low', 'medium', 'high', 'xhigh']; for (const m of out.values()) m.efforts.sort((a, b) => rank.indexOf(a) - rank.indexOf(b));
  return out.size ? [...out.values()] : null;
}
const KIND = { execute: 'bash', edit: 'edit', delete: 'edit', move: 'edit', read: 'read', search: 'read', fetch: 'web' };

function open({ bin, cwd, resume, model, effort, plan, onEvent, onExit }) {
  let line, session = resume || null, over = false, used = 0, size = 1048576, quiet = !!resume, live = false, lastPlan = '';
  const asks = new Map(), calls = new Map(), r = rpc(() => line, (m) => ({ jsonrpc: '2.0', ...m }));
  line = talk(bin, ['acp'], { cwd, onMessage, onExit: (c, e) => { over = true; r.fail(new Error(e || 'Antigravity skončilo')); onExit(c, e); } });
  const started = (async () => {
    const [auth] = await Promise.all([
      ask(bin, ['login', '--status'], 15000),
      r.call('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: 'czek-ai', title: 'czek-ai', version: '1' } }, 30000),
    ]);
    if (auth.code !== 0) throw new Error('login');
    if (!/OAuth/i.test(auth.out + auth.err)) throw Object.assign(new Error('api'), { api: true });
    let s; if (resume) s = await r.call('session/resume', { sessionId: resume, cwd, mcpServers: [] }, 60000).then((x) => x || {}, () => null);
    const fresh = !s; if (!s) { s = await r.call('session/new', { cwd, mcpServers: [] }, 60000); session = s.sessionId; }
    quiet = false;
    if (model) await r.call('session/set_model', { sessionId: session, modelId: model + (effort ? '-' + effort : '') }, 20000);
    await r.call('session/set_mode', { sessionId: session, modeId: plan ? 'plan' : 'default' }, 20000).catch(() => {});
    onEvent({ t: 'session', id: session, lost: !!resume && fresh });
  })(); started.catch(() => {});
  function onMessage(m) {
    if (r.got(m)) return;
    const p = m.params || {}, u = p.update || {};
    if (m.method === 'session/request_permission') {
      const c = p.toolCall || {}; asks.set(String(m.id), { id: m.id, options: p.options || [] }); tool(c);
      return onEvent({ t: 'ask', id: c.toolCallId, key: String(m.id), kind: KIND[c.kind] || 'other', title: title(c), input: inputOf(c) });
    }
    if (m.id !== undefined && m.method) return line.send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'unsupported' } });
    if (m.method !== 'session/update' || quiet || !live) return; // přehrání staré konverzace už v chatu je
    if (u.sessionUpdate === 'agent_message_chunk') onEvent({ t: 'text', delta: u.content?.text || '', part: u.messageId });
    else if (u.sessionUpdate === 'agent_thought_chunk') onEvent({ t: 'think', delta: u.content?.text || '' });
    else if (u.sessionUpdate === 'plan') onEvent({ t: 'plan', items: (u.entries || []).map((x) => ({ text: x.content, status: statusOf(x.status) })).filter((x) => x.status) });
    else if (/^tool_call/.test(u.sessionUpdate) && steps(u)) return;
    else if (u.sessionUpdate === 'tool_call') tool(u);
    else if (u.sessionUpdate === 'tool_call_update' && /^(?:completed|failed)$/.test(u.status)) { tool(u); const prev = calls.get(u.toolCallId); calls.delete(u.toolCallId); onEvent({ t: 'toolEnd', id: u.toolCallId, change: changeIn(prev ? { ...prev, ...u, rawInput: u.rawInput || prev.rawInput, args: u.args || prev.args, locations: u.locations || prev.locations } : u), ok: u.status === 'completed', output: textOf(u) }); }
    else if (u.sessionUpdate === 'usage_update') { used = u.used || used; size = u.size || size; onEvent({ t: 'usage', used, size }); }
  }
  const inputOf = (c) => { const a = c.rawInput || c.args || {}; return { command: a.CommandLine || a.command || a.cmd, file_path: a.Path || a.TargetFile || a.AbsolutePath || a.file_path || a.path || a.filePath || c.locations?.[0]?.path, url: a.url || a.Url || a.uri, query: a.query || a.Query }; };
  const title = (c) => { const i = inputOf(c); return String(i.command || i.file_path || i.url || i.query || c.title || c.name || ''); };
  // vlastní seznam úkolů posílá agy jako nástroj update_steps (ověřeno 31. 12. 2026), ne jako `plan` z ACP; parametry mohou dorazit až v tool_call_update
  const steps = (c) => {
    if (c.name !== 'update_steps') return false;
    const l = (c.rawInput || c.args)?.steps;
    if (Array.isArray(l)) { const items = l.map((x) => ({ text: x.title, status: statusOf(x.status) })).filter((x) => x.status), sig = JSON.stringify(items); if (items.length && sig !== lastPlan) { lastPlan = sig; onEvent({ t: 'plan', items }); } }
    return true;
  };
  function tool(c) { if (!c.toolCallId) return; if (calls.has(c.toolCallId)) { const prev = calls.get(c.toolCallId); calls.set(c.toolCallId, { ...prev, ...c, rawInput: c.rawInput || prev.rawInput, args: c.args || prev.args }); return; } calls.set(c.toolCallId, c); onEvent({ t: 'tool', id: c.toolCallId, kind: KIND[c.kind] || 'other', title: title(c), label: (c.rawInput || c.args)?.toolSummary || '', input: inputOf(c) }); }
  const changeIn = (u) => antigravityChange(u);
  const textOf = (u) => { const t = (u.content || []).map((c) => c.content?.text || (c.type === 'diff' ? c.path || '' : '')).filter(Boolean).join('\n'); return t || (typeof u.rawOutput === 'string' ? u.rawOutput : u.rawOutput ? JSON.stringify(u.rawOutput) : ''); };
  return {
    get id() { return session; }, get over() { return over; }, started,
    async turn(text, images = []) {
      await started; live = true;
      r.call('session/prompt', { sessionId: session, prompt: [...images.map((x) => ({ type: 'image', mimeType: x.mime, data: x.data })), { type: 'text', text }] }, 0)
        .then((x) => onEvent({ t: 'end', ok: x?.stopReason === 'end_turn', error: x?.stopReason === 'end_turn' ? '' : x?.stopReason || '', used, size, out: x?.usage?.outputTokens || 0 }), (e) => onEvent({ t: 'end', ok: false, error: e.message, used, size }));
    },
    tune(level) { return r.call('session/set_model', { sessionId: session, modelId: model + (level ? '-' + level : '') }, 20000).then(() => true, () => false); }, // úroveň je součást jména modelu
    steer() { return false; },
    answer(key, yes) { const a = asks.get(key); if (!a) return; asks.delete(key); const o = a.options.find((x) => x.kind === (yes ? 'allow_once' : 'reject_once')) || a.options.find((x) => String(x.kind).startsWith(yes ? 'allow' : 'reject')); r.reply(a.id, { outcome: o ? { outcome: 'selected', optionId: o.optionId } : { outcome: 'cancelled' } }); },
    interrupt() { for (const a of asks.values()) r.reply(a.id, { outcome: { outcome: 'cancelled' } }); asks.clear(); if (session) r.note('session/cancel', { sessionId: session }); },
    close() { line.kill(); },
  };
}
module.exports = { id: 'antigravity', name: 'Antigravity', tool: 'antigravity', who: 'Gemini', plans: 'Google AI Pro, Ultra nebo zdarma', plansEn: 'Google AI Pro, Ultra or free', install: 'https://antigravity.google/download', find, status, login, logout, update, terminal, models, open };
