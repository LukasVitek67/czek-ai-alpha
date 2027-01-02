'use strict';

// Local ACP v1 programs join the existing provider/permission bridge. Only an explicit
// desktop file picker can register an executable. No package runner, shell or auto-install.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { talk, rpc, WIN } = require('./proc');
const { statusOf } = require('../planTracker');

const ALLOWED = { execute: 'bash', edit: 'edit', delete: 'edit', move: 'edit', read: 'read', search: 'read', fetch: 'web' };
const safe = (s, max) => typeof s === 'string' && s.trim() && s.length <= max && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(s);
function profile(bin, input) {
  if (!path.isAbsolute(bin) || !safe(bin, 2000) || !safe(input.name, 50)) throw new Error('input');
  if (WIN && (!/\.exe$/i.test(bin) || bin.startsWith('\\\\'))) throw new Error('input');
  if (!Array.isArray(input.args) || input.args.length > 30 || input.args.some(a => !safe(a, 500))) throw new Error('input');
  if (!Array.isArray(input.models) || input.models.length > 50 || input.models.some(a => !safe(a, 180))) throw new Error('input');
  const args = input.args;
  if (args.some(s => /(?:api[_-]?key|token|password|secret|authorization|^--?env\b)/i.test(s))) throw new Error('secret');
  const ids = [...new Set(input.models.map(x => x.trim()))];
  return { id: randomUUID().slice(0, 12).replace('-', ''), bin: fs.realpathSync(bin), name: input.name.trim(), args,
    models: ids.length ? ids : [''], enabled: true };
}
function choices(items) {
  return items.filter(p => p.enabled).flatMap(p => p.models.map((id, i) => ({
    id: p.id + '-' + i, name: [p.name, id].filter(Boolean).join(' · '), context: 128000, efforts: [],
  })));
}
function connection({ profile, cwd, resume, model, plan, onEvent, onExit, transport = talk }) {
  let line, session, over = false, active = false, used = 0, size = 128000, canImage = false;
  const asks = new Map(), calls = new Map();
  const r = rpc(() => line, m => ({ jsonrpc: '2.0', ...m }));
  const cancel = id => r.reply(id, { outcome: { outcome: 'cancelled' } });
  const clean = value => String(value || '').slice(0, 4000);
  function tool(c) {
    const id = clean(c.toolCallId);
    if (!id) return;
    if (calls.has(id)) return calls.get(id);
    const a = c.rawInput || {}, command = clean(Array.isArray(a.command) ? a.command.join(' ') : a.command || a.cmd);
    const file = clean(c.locations?.[0]?.path || a.file_path || a.path || a.filePath || a.file);
    const input = { command, file_path: file, url: clean(a.url) };
    const kind = Object.hasOwn(ALLOWED, c.kind) ? ALLOWED[c.kind] : 'other';
    const item = { id, kind, input, title: command || file || clean(c.title) || kind };
    calls.set(id, item);
    onEvent({ ...item, t: 'tool' });
    return item;
  }
  function message(m) {
    if (!m || typeof m !== 'object' || r.got(m)) return;
    const p = m.params || {}, u = p.update || {};
    const live = active && session === p.sessionId;
    if (m.method === 'session/request_permission' && m.id != null) {
      if (!live || !Array.isArray(p.options)) return cancel(m.id);
      const item = tool(p.toolCall || {});
      if (!item || (plan && !['read', 'web'].includes(item.kind))) return cancel(m.id);
      const key = String(m.id);
      asks.set(key, { id: m.id, options: p.options });
      return onEvent({ ...item, t: 'ask', key });
    }
    if (m.id != null && m.method) return line.send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Unsupported method' } });
    if (m.method !== 'session/update' || !live) return;
    if (u.sessionUpdate === 'agent_message_chunk' && u.content?.type === 'text' && typeof u.content.text === 'string') {
      onEvent({ t: 'text', delta: u.content.text, part: u.messageId });
    } else if (u.sessionUpdate === 'tool_call' || u.sessionUpdate === 'tool_call_update') {
      const item = tool(u);
      if (item && ['completed', 'failed'].includes(u.status)) {
        const output = (Array.isArray(u.content) ? u.content : []).map(c => clean(c?.content?.text || c?.path)).filter(Boolean).join('\n');
        onEvent({ t: 'toolEnd', id: item.id, ok: u.status === 'completed', output: output.slice(0, 12000) });
      }
    } else if (u.sessionUpdate === 'plan') {
      onEvent({ t: 'plan', items: (Array.isArray(u.entries) ? u.entries : []).map(x => ({ text: clean(x?.content), status: statusOf(x?.status) })).filter(x => x.text && x.status) });
    } else if (u.sessionUpdate === 'usage_update') {
      if (Number.isFinite(u.used)) used = u.used;
      if (Number.isFinite(u.size)) size = u.size;
      onEvent({ t: 'usage', used, size });
    }
  }
  line = transport(profile.bin, profile.args, { cwd, onMessage: message, onExit: c => {
    over = true; r.fail(new Error('ACP disconnected')); onExit(c, 'ACP disconnected');
  } });
  const started = (async () => {
    const hello = await r.call('initialize', { protocolVersion: 1, clientInfo: { name: 'czek-ai', version: '1' },
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } }, 30000);
    if (hello?.protocolVersion !== 1) throw new Error('ACP v1 required');
    canImage = !!hello?.agentCapabilities?.promptCapabilities?.image;
    let setup;
    const prior = resume?.startsWith(profile.id + ':') ? resume.slice(profile.id.length + 1) : '';
    if (prior && hello.agentCapabilities?.loadSession) {
      setup = await r.call('session/load', { sessionId: prior, cwd, mcpServers: [] }, 60000);
      session = prior;
    } else {
      setup = await r.call('session/new', { cwd, mcpServers: [] }, 60000);
      session = setup?.sessionId;
    }
    if (!safe(session, 1000)) throw new Error('Invalid ACP session');
    if (model) {
      const opt = setup?.configOptions?.find(o => o.category === 'model');
      if (opt) await r.call('session/set_config_option', { sessionId: session, configId: opt.id, value: model });
      else if (setup?.models?.currentModelId !== model) await r.call('session/set_model', { sessionId: session, modelId: model });
    }
    if (plan) {
      const option = setup?.modes?.availableModes?.find(m => /^(plan|read-only|readonly)$/i.test(m.id));
      if (!option) throw new Error('This ACP agent does not offer Plan mode.');
      await r.call('session/set_mode', { sessionId: session, modeId: option.id });
    }
    onEvent({ t: 'session', id: profile.id + ':' + session, lost: !!resume && !prior || !!prior && !hello.agentCapabilities?.loadSession });
  })();
  started.catch(() => { line.kill(); });
  function clear() { for (const a of asks.values()) cancel(a.id); asks.clear(); }
  return {
    started, get over() { return over; }, get id() { return session; },
    async turn(text, images = []) {
      await started; calls.clear(); active = true;
      const end = evt => { active = false; clear(); onEvent({ t: 'end', used, size, ...evt }); };
      const prompt = [...(canImage ? images.map(x => ({ type: 'image', mimeType: x.mime, data: x.data })) : []), { type: 'text', text }];
      r.call('session/prompt', { sessionId: session, prompt }, 0)
        .then(x => end({ ok: x?.stopReason === 'end_turn', error: x?.stopReason === 'end_turn' ? '' : clean(x?.stopReason), out: x?.usage?.outputTokens || 0 }),
          () => end({ ok: false, error: 'ACP request failed' }));
    },
    answer(key, yes) {
      const a = asks.get(key);
      if (!a) return;
      asks.delete(key);
      // A one-time approval must never be silently escalated to "always allow".
      const choice = a.options.find(o => o.kind === (yes ? 'allow_once' : 'reject_once'));
      if (!choice) return cancel(a.id);
      r.reply(a.id, { outcome: { outcome: 'selected', optionId: choice.optionId } });
    },
    interrupt() { clear(); if (session) r.note('session/cancel', { sessionId: session }); },
    steer() { return false; }, close() { active = false; clear(); line.kill(); },
  };
}

function registry({ file, storage }) {
  let items;
  function read() {
    if (items) return items;
    if (!fs.existsSync(file())) return (items = []);
    if (!storage.isEncryptionAvailable()) throw new Error('storage');
    try {
      const value = JSON.parse(storage.decryptString(fs.readFileSync(file())));
      if (!Array.isArray(value)) throw new Error('storage');
      items = value;
      return items;
    } catch { throw new Error('storage'); }
  }
  function save(list) {
    if (!storage.isEncryptionAvailable() || storage.getSelectedStorageBackend?.() === 'basic_text') throw new Error('storage');
    const target = file(), temp = target + '.' + randomUUID();
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(temp, storage.encryptString(JSON.stringify(list)), { mode: 0o600, flag: 'wx', flush: true });
      fs.renameSync(temp, target); items = list;
    } catch { try { fs.unlinkSync(temp); } catch {} throw new Error('storage'); }
  }
  function available() { try { return read().filter(p => p.enabled && fs.existsSync(p.bin)); } catch { return []; } }
  function list() { return read().map(({ id, name, bin, enabled, models }) => ({ id, name, file: path.basename(bin), enabled, models })); }
  const adapter = {
    id: 'acp', name: 'ACP', tool: 'acp', plans: 'Místní programy', plansEn: 'Local programs',
    find: () => available()[0]?.bin,
    status: async () => ({ state: 'in', plan: 'ACP', models: choices(available()) }),
    models: async () => choices(available()),
    open(opts) {
      const [id, index] = String(opts.model).split('-'), p = available().find(x => x.id === id);
      if (!p || !/^\d+$/.test(index) || typeof p.models[index] !== 'string' || opts.model !== id + '-' + index) throw new Error('ACP model unavailable');
      return connection({ ...opts, profile: p, model: p.models[index] });
    },
  };
  return {
    adapter, list,
    add(bin, input) {
      const value = profile(bin, input);
      if (read().length >= 24) throw new Error('limit');
      save([...read(), value]);
    },
    update(id, action) {
      const item = read().find(x => x.id === id);
      if (!item || !['enable', 'disable', 'remove'].includes(action)) throw new Error('input');
      save(action === 'remove' ? read().filter(x => x !== item) : read().map(x => x === item ? { ...x, enabled: action === 'enable' } : x));
    },
  };
}
module.exports = { profile, choices, connection, registry };
