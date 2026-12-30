'use strict';

const { internal } = require('../guard/task-kind.cjs');
const core = require('../workspaceCore')(internal);
const { ocGet, opened } = require('../ocGet');
const { safe } = require('./files');

// Názvy postupů jako na úvodní stránce; jinak by výběr ukazoval jejich interní označení (game-3d).
const names = Object.fromEntries(require('../presets/presets.json').presets.map(p => [p.agent, p.name]));

function scrub(text) {
  return text.replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/gi, '[…]')
    .replace(/\b(?:sk-|nvapi-|gsk_|hf_|gh[pousr]_|github_pat_|AIza)[\w.-]{12,}/g, '[…]')
    .replace(/((?:api[_-]?key|password|token|secret|heslo|authorization)["']?\s*[:=]\s*["']?|bearer\s+)(?:bearer\s+)?[^\s"',;]+/gi, '$1[…]')
    .replace(/(\w+:\/\/)[^\s/@:]+:[^\s/@]+@/g, '$1[…]@');
}
function excerpt(messages, en) {
  const turns = messages.filter(m => m.text?.trim()).slice(-8);
  let budget = 7400;
  const output = [];
  for (const m of turns.reverse()) {
    if (budget < 180) break;
    const label = m.role === 'user' ? (en ? 'Request' : 'Zadání') : (en ? 'Response' : 'Odpověď');
    const text = scrub(m.text.trim()), limit = Math.min(2800, budget);
    const value = text.length <= limit ? text : text.slice(0, Math.floor(limit / 2)) + '\n[…]\n' + text.slice(-Math.floor(limit / 2));
    output.unshift(label + '\n' + value);
    budget -= value.length + 20;
  }
  return output.join('\n\n');
}


const path = require('node:path');
const { randomUUID } = require('node:crypto');
const sessionID = id => typeof id === 'string' && /^ses_[\w-]{4,150}$/.test(id);
function failure(e) { return /^[a-z]{2,20}$/.test(e?.message) ? e.message : 'unavailable'; }
function validText(value, max) {
  if (typeof value !== 'string' || value.length > max || !value.trim() || value.includes('\0')) throw new Error('input');
  return value.trim();
}
function createSessions({ origin, allowed, createTree, en, request = ocGet }) {
  // OpenCode handles all model credentials, permission prompts, tools and chat persistence.
  async function api(dir, route, body, ms = 45000) {
    if (!allowed(dir)) throw new Error('trust');
    const base = origin();
    if (!base) throw new Error('offline');
    const url = new URL(route, base);
    url.searchParams.set('directory', dir);
    const init = body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
    const response = await request(url.href, ms, init).catch(e => { throw new Error(e.name === 'TimeoutError' ? 'timeout' : 'offline'); });
    if (!response.ok) throw new Error(response.status === 404 ? 'missing' : 'unavailable');
    const data = await response.text();
    return data ? JSON.parse(data) : null;
  }

  async function models(dir) {
    const [config, modes] = await Promise.all([api(dir, '/config/providers'), api(dir, '/agent').catch(() => [])]);
    const options = [];
    // Return names and identifiers only. No provider settings, environment variables or keys.
    for (const p of config?.providers || []) {
      if (!p.id || !p.models) continue;
      for (const [id, m] of Object.entries(p.models)) {
        if (m?.status === 'deprecated' || m?.capabilities?.modalities?.output?.text === false) continue;
        options.push({ id: p.id + '/' + id, name: String(m?.name || id).slice(0, 130), provider: String(p.name || p.id).slice(0, 90) });
      }
    }
    const agents = (Array.isArray(modes) ? modes : []).filter(m => !m.hidden && m.mode !== 'subagent')
      .map(m => m.name).filter(name => typeof name === 'string' && name.length < 80);
    for (const name of ['plan', 'build']) if (!agents.includes(name)) agents.push(name);
    if (!options.length) throw new Error('models');
    return { options, agents, names };
  }
  function validate(selection, choices) {
    if (!choices.options.some(o => o.id === selection?.model) || !choices.agents.includes(selection?.agent)) throw new Error('models');
    return { model: selection.model, agent: selection.agent };
  }
  // Requests of this chat only. A detail that does not fit is marked, so nobody approves a command they cannot read whole.
  function asksOf(pending, id) {
    return (Array.isArray(pending) ? pending : []).filter(p => p?.sessionID === id && /^per_[\w-]{4,150}$/.test(p.id)).slice(0, 5).map(p => {
      const raw = String(p.metadata?.command || p.metadata?.filepath || (p.patterns || []).join('\n')).replace(/[\u0000-\u0008\u000b-\u001f\u202a-\u202e\u2066-\u2069]/g, ' ');
      return { id: p.id, kind: String(p.permission || '').slice(0, 60), text: raw.slice(0, 1500), more: raw.length > 1500 };
    });
  }
  async function permit(dir, id, req) {
    if (!['once', 'reject'].includes(req.reply)) throw new Error('input');
    await info(dir, id);
    const ask = asksOf(await api(dir, '/permission'), id).find(a => a.id === req.ask);
    if (!ask) throw new Error('moved');
    if (ask.more && req.reply === 'once') throw new Error('large');
    await api(dir, '/permission/' + ask.id + '/reply', { reply: req.reply });
    return { ok: true };
  }
  async function info(dir, id) {
    if (!sessionID(id)) throw new Error('missing');
    const meta = await api(dir, '/session/' + id);
    if (meta?.id !== id || meta.time?.archived || !meta.directory || path.relative(dir, meta.directory)) throw new Error('missing');
    return meta;
  }
  async function recent(dir, id) {
    if (!sessionID(id)) throw new Error('missing');
    const rows = await api(dir, '/experimental/session?roots=true&limit=200');
    const chat = rows.find(row => row.id === id && !row.time?.archived && !row.parentID);
    if (!chat?.directory) throw new Error('missing');
    return chat.directory;
  }
  async function inspect(dir, id) {
    await info(dir, id);
    const route = '/session/' + id;
    const [messages, status, children, pending] = await Promise.all([
      api(dir, route + '/message?limit=48'), api(dir, '/session/status'),
      api(dir, route + '/children').catch(() => []), api(dir, '/permission').catch(() => []),
    ]);
    const turns = core.history(messages);
    const visible = turns.flatMap(turn => turn.messages);
    const changes = new Map();
    for (const turn of turns) for (const step of turn.steps) for (const diff of step.diffs) {
      const file = diff.file.replaceAll('\\', '/');
      if (!safe(file)) continue;
      changes.delete(file);
      changes.set(file, { file, status: diff.status, additions: diff.additions, deletions: diff.deletions });
    }
    const user = [...messages].reverse().find(m => m.info?.role === 'user');
    const replies = messages.filter(m => m.info?.role === 'assistant' && m.info.parentID === user?.info.id && !m.info.summary);
    const last = replies.at(-1)?.info;
    const active = status?.[id]?.type;
    const busy = !!active && active !== 'idle';
    const finished = !!last?.time?.completed && !!last.finish && !['tool-calls', 'unknown', 'length', 'content-filter'].includes(last.finish);
    const state = busy ? 'running' : last?.error ? 'error' : finished ? 'done' : 'idle';
    const tools = messages.flatMap(m => (m.parts || []).filter(p => p.type === 'tool').map(p => {
      const time = p.state?.time;
      return { name: scrub(String(p.tool || '')).slice(0, 70), state: String(p.state?.status || '').slice(0, 30),
        title: scrub(String(p.state?.title || '')).slice(0, 120),
        ms: time && Number.isSafeInteger(time.start) && Number.isSafeInteger(time.end) && time.end >= time.start ? time.end - time.start : null };
    })).slice(-15);
    const counts = [last?.tokens?.input, last?.tokens?.output];
    const view = { id, state, model: last?.providerID && last?.modelID ? last.providerID + '/' + last.modelID : '',
      changes: [...changes.values()].slice(-32), usage: counts.every(n => Number.isSafeInteger(n) && n >= 0) ? counts : null,
      asks: asksOf(pending, id), agent: user?.info?.agent, excerpt: excerpt(visible, en()), tools,
      messages: visible.slice(-12).map(m => ({ role: m.role, text: scrub(m.text).slice(0, 16000) })),
      children: (Array.isArray(children) ? children : []).filter(c => sessionID(c?.id) && !c.time?.archived)
        .map(c => ({ id: c.id, title: scrub(String(c.title || '')).slice(0, 150), state: status?.[c.id]?.type || 'idle' })) };
    return { view, user: user?.info?.id, text: user?.parts?.find(p => p.type === 'text' && !p.synthetic && !p.ignored)?.text };
  }
  async function open(dir, title) {
    const result = await api(dir, '/session', { title: scrub(title).replace(/\s+/g, ' ').slice(0, 110) });
    if (!sessionID(result?.id)) throw new Error('missing');
    return result.id;
  }
  async function send(dir, id, selection, text) {
    if (!sessionID(id)) throw new Error('missing');
    const index = selection.model.indexOf('/');
    if (index < 1) throw new Error('models');
    const model = { providerID: selection.model.slice(0, index), modelID: selection.model.slice(index + 1) };
    await api(dir, '/session/' + id + '/prompt_async', { model, agent: selection.agent,
      parts: [{ type: 'text', text: validText(text, 64000) }] }, 90000);
  }
  async function reply(dir, id, req) {
    const [snapshot, choices] = await Promise.all([inspect(dir, id), models(dir)]);
    if (snapshot.view.state === 'running') throw new Error('busy');
    await send(dir, id, validate(req, choices), req.text);
    return { ok: true };
  }
  async function stop(dir, id) {
    await info(dir, id);
    await api(dir, '/session/' + id + '/abort', {});
    return { ok: true };
  }

  /** The copy is about to be deleted: hide its chat and let OpenCode close the folder (its watcher would hold it on Windows). */
  async function retire(dir, id) {
    const base = origin();
    if (!base) throw new Error('offline');
    const at = route => { const url = new URL(route, base); url.searchParams.set('directory', dir); return url.href; };
    const json = { 'Content-Type': 'application/json' };
    await request(at('/session/' + id), 20000, { method: 'PATCH', headers: json, body: JSON.stringify({ time: { archived: Date.now() } }) }).catch(() => {});
    await request(at('/instance/dispose'), 20000, { method: 'POST', headers: json, body: '{}' }).catch(() => {});
    opened.delete(dir); // the busy check would open the folder again
  }
  const launching = new Set();
  async function start(dir, req, remember) {
    if (launching.has(dir)) throw new Error('busy');
    launching.add(dir);
    try {
      const text = validText(req.text, 64000);
      if (!Array.isArray(req.lanes) || !req.lanes.length || req.lanes.length > 4) throw new Error('input');
      const choices = await models(dir);
      const lanes = req.lanes.map(lane => ({ ...validate(lane, choices), note: lane.note ? validText(lane.note, 4000) : '' }));
      if (lanes.length > 1 && lanes.some(s => s.agent !== 'plan') && !req.isolate) throw new Error('isolate');
      const group = randomUUID(), tasks = [];
      const created = Date.now(), title = scrub((req.title ? validText(req.title, 100) : text).split('\n')[0]).slice(0, 85);
      for (const [i, lane] of lanes.entries()) {
        const job = { group, dir, created, title, model: lane.model, agent: lane.agent, index: i + 1, total: lanes.length };
        if (req.isolate) {
          job.branch = 'czek/' + group.slice(0, 8) + '-' + job.index;
          job.base = req.head;
          try {
            const tree = await createTree(dir, { branch: job.branch, head: req.head, base: req.base || '' });
            job.dir = tree.dir;
            if (!allowed(job.dir)) throw new Error('trust');
          } catch (e) { job.error = failure(e); }
        }
        // Git locks are per repository. Prepare one worktree at a time, then dispatch concurrently.
        tasks.push({ job, text: lane.note ? text + '\n\n' + lane.note : text });
      }
      return { results: await Promise.all(tasks.map(async ({ job, text }) => {
        if (!job.error) {
          try {
            job.id = await open(job.dir, job.title + (lanes.length > 1 ? ' · ' + job.index + '/' + lanes.length : ''));
            remember(job);
            await send(job.dir, job.id, job, text);
          } catch (e) { job.error = failure(e); }
        }
        return job;
      })) };
    } finally { launching.delete(dir); }
  }
  return { retire, permit, models, validate, info, recent, inspect, open, send, reply, stop, start };
}
module.exports = { createSessions, excerpt, scrub, failure, validText };
