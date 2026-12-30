'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { validText, failure, scrub } = require('./sessions');

function next(schedule, now) {
  switch (schedule?.kind) {
    case 'manual': return 0;
    case 'once': return Number.isSafeInteger(schedule.at) && schedule.at > now ? schedule.at : 0;
    case 'interval': {
      if (!Number.isInteger(schedule.minutes) || schedule.minutes < 15 || schedule.minutes > 10080) throw new Error('schedule');
      return now + schedule.minutes * 60000;
    }
    case 'weekdays':
    case 'daily': {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(schedule.time)) throw new Error('schedule');
      const [h, m] = schedule.time.split(':').map(Number);
      const date = new Date(now);
      date.setHours(h, m, 0, 0);
      if (+date <= now) date.setDate(date.getDate() + 1);
      if (schedule.kind === 'weekdays') while ([0, 6].includes(date.getDay())) date.setDate(date.getDate() + 1);
      return +date;
    }
    default: throw new Error('schedule');
  }
}

// Workflows can include private project notes. Never fall back to unencrypted prompts.
function vault(file, storage) {
  const available = !!storage?.isEncryptionAvailable?.() && storage.getSelectedStorageBackend?.() !== 'basic_text';
  let locked = !available;
  let state = { tasks: [], jobs: [] };
  if (available && fs.existsSync(file)) {
    try {
      const loaded = JSON.parse(storage.decryptString(fs.readFileSync(file)));
      if (!Array.isArray(loaded.tasks) || !Array.isArray(loaded.jobs)) throw new Error('storage');
      state = loaded;
    } catch { locked = true; }
  }
  function save() {
    if (locked) throw new Error('storage');
    const temp = file + '.' + randomUUID() + '.tmp';
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(temp, storage.encryptString(JSON.stringify(state)), { mode: 0o600, flag: 'wx', flush: true });
      fs.renameSync(temp, file);
    } catch { try { fs.unlinkSync(temp); } catch {} throw new Error('storage'); }
  }
  return { state, save, locked };
}

function createTasks({ store, sessions, confirm, allowed, online, now = Date.now, changed = () => {} }) {
  const { state } = store;
  const inflight = new Set(), pending = new Set();
  const jobs = dir => state.jobs.filter(job => job.owner === dir || job.dir === dir);
  function forget(owner, folder) { state.jobs = state.jobs.filter(job => job.owner !== owner || job.dir !== folder); store.save(); }
  function remember(owner, job) {
    state.jobs.unshift({ ...job, owner });
    state.jobs.length = Math.min(300, state.jobs.length);
    if (!store.locked) {
      try { store.save(); } catch { /* The OpenCode session is still available in the sidebar. */ }
    }
    changed(owner);
  }
  function get(dir, id) {
    const item = state.tasks.find(t => t.id === id && t.dir === dir);
    if (!item) throw new Error('missing');
    return item;
  }
  function list(dir) {
    return { tasks: state.tasks.filter(t => t.dir === dir), locked: store.locked };
  }
  function persist(dir, apply) {
    const old = structuredClone(state.tasks);
    apply();
    try { store.save(); } catch (e) { state.tasks = old; throw e; }
    changed(dir);
  }
  async function update(dir, req) {
    if (store.locked) throw new Error('storage');
    if (pending.has(dir)) throw new Error('busy');
    pending.add(dir);
    try {
      const item = req.id ? get(dir, req.id) : null;
      if (item?.run || (item && inflight.has(item.id))) throw new Error('busy');
      if (req.action === 'remove' && item) {
        if (!await confirm('remove', item.title)) throw new Error('cancelled');
        if (item.run || inflight.has(item.id)) throw new Error('busy');
        persist(dir, () => { state.tasks = state.tasks.filter(t => t.id !== item.id); });
      } else if (req.action === 'pause' && item) {
        persist(dir, () => { item.enabled = false; item.next = 0; });
      } else if (req.action === 'save' || (item && req.action === 'enable')) {
        const input = req.action === 'save' ? req : item;
        if (!item && state.tasks.length >= 100) throw new Error('limit');
        const title = scrub(validText(input.title, 100));
        if (!Array.isArray(input.steps) || !input.steps.length || input.steps.length > 12) throw new Error('input');
        const steps = input.steps.map(s => validText(s, 10000));
        const selection = sessions.validate(input, await sessions.models(dir));
        const { kind, at, time, minutes } = input.schedule || {};
        const schedule = { kind, at, time, minutes };
        const due = next(schedule, now());
        if (!due && kind !== 'manual') throw new Error('schedule');
        if (due && !await confirm('schedule', [title, selection.agent + ' · ' + selection.model,
          kind + ' · ' + (time || minutes || new Date(at).toLocaleString()), ...steps].join('\n\n'))) throw new Error('cancelled');
        if (item?.run || (item && inflight.has(item.id))) throw new Error('busy');
        const data = { ...selection, title, steps, schedule, enabled: !!due, next: due };
        persist(dir, () => {
          if (item) Object.assign(item, data);
          else state.tasks.unshift({ ...data, id: randomUUID(), dir, history: [] });
        });
      } else throw new Error('input');
      return list(dir);
    } finally { pending.delete(dir); }
  }
  function finish(item, status, error = '') {
    if (!item.run) return;
    item.history.unshift({ ...item.run, status, error, ended: now() });
    item.history = item.history.slice(0, 25);
    item.run = null;
    // A broken model or revoked trust must not schedule an endless stream of failing runs.
    if (status === 'error') { item.enabled = false; item.next = 0; }
    store.save();
    changed(item.dir);
  }
  async function dispatch(item) {
    const run = item.run;
    if (!allowed(item.dir)) throw new Error('trust');
    run.sent = now();
    // Checkpoint before issuing a turn. Recovery observes the session, never replays a prompt.
    store.save();
    await sessions.send(item.dir, run.id, item, item.steps[run.step]);
    changed(item.dir);
  }
  async function start(item, scheduled) {
    if (item.run || inflight.has(item.id) || pending.has(item.dir)) throw new Error('busy');
    inflight.add(item.id);
    try {
      if (scheduled) {
        item.next = next(item.schedule, now());
        item.enabled = !!item.next;
      }
      item.run = { started: now(), step: 0, scheduled };
      store.save();
      if (!allowed(item.dir)) throw new Error('trust');
      sessions.validate(item, await sessions.models(item.dir));
      item.run.id = await sessions.open(item.dir, item.title);
      remember(item.dir, { dir: item.dir, id: item.run.id, title: item.title, created: now(), model: item.model, agent: item.agent,
        group: item.id, workflow: true, index: 1, total: 1 });
      await dispatch(item);
    } catch (e) {
      finish(item, 'error', failure(e));
      throw e;
    } finally { inflight.delete(item.id); }
    return list(item.dir);
  }
  async function advance(item) {
    if (inflight.has(item.id) || !item.run) return;
    inflight.add(item.id);
    const run = item.run;
    try {
      if (!run.id || !run.sent) return finish(item, 'error', 'interrupted');
      if (!allowed(item.dir)) return finish(item, 'error', 'trust');
      if (now() - run.sent > 24 * 3600000) return finish(item, 'error', 'timeout');
      const { view, user, text } = await sessions.inspect(item.dir, run.id);
      if (run.cancelled) return;
      if (!user || user === run.previous) {
        if (now() - run.sent > 180000) finish(item, 'error', 'timeout');
        return;
      }
      if (text?.trim() !== item.steps[run.step]) return finish(item, 'error', 'interrupted');
      if (view.state === 'running') return;
      if (view.state !== 'done') {
        if (view.state === 'error' || now() - run.sent > 180000) finish(item, 'error', 'interrupted');
        return;
      }
      if (run.step + 1 >= item.steps.length) return finish(item, 'done');
      run.previous = user;
      run.step++;
      await dispatch(item);
    } catch (e) {
      if (!run.cancelled && !['offline', 'timeout'].includes(failure(e))) finish(item, 'error', failure(e));
    } finally { inflight.delete(item.id); }
  }
  async function stop(item) {
    const run = item.run;
    if (!run?.id) throw new Error('busy');
    run.cancelled = true;
    store.save();
    try { await sessions.stop(item.dir, run.id); }
    finally { finish(item, 'stopped'); }
    return list(item.dir);
  }
  async function tick() {
    if (store.locked || !online()) return;
    let active = state.tasks.filter(t => t.run).length;
    const checks = [];
    for (const item of state.tasks) {
      if (item.run?.cancelled) finish(item, 'stopped');
      else if (item.run) checks.push(advance(item));
      else if (active < 4 && item.enabled && item.next && item.next <= now() && !pending.has(item.dir)) {
        // Do not run two scheduled writers in the same project.
        if (state.tasks.some(t => t.dir === item.dir && t.run)) continue;
        active++;
        checks.push(start(item, true));
      }
    }
    await Promise.allSettled(checks);
  }
  async function perform(dir, req) {
    if (req.action === 'run') return start(get(dir, req.id), false);
    if (req.action === 'stop') return stop(get(dir, req.id));
    return update(dir, req);
  }
  return { remember, forget, jobs, list, perform, tick, busy: () => state.tasks.some(t => t.run) || inflight.size > 0 };
}
module.exports = { vault, next, createTasks };
