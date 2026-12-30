'use strict';

const path = require('node:path');
const files = require('./files');
const source = require('./source');
const results = require('./results');
const projects = require('./projects');
const history = require('./history');
const { createSessions, failure, validText } = require('./sessions');
const { randomUUID } = require('node:crypto');
const { createTasks, vault } = require('./tasks');
const { createCompanion } = require('./companion');

function createWorkbench(opts) {
  const { root, storage, allowed, current, confirm, notify, preferred } = opts;
  const sessions = createSessions(opts);
  const companion = createCompanion({ ...opts, sessions });
  const project = projects.createProjects(opts);
  const store = vault(path.join(root, 'tasks.bin'), storage);
  const drafts = require('./recovery').recovery(root, storage);
  const tasks = createTasks({ ...opts, store, sessions, changed: notify });
  let search = 0;
  let checking = false;
  const timer = setInterval(async () => {
    if (checking) return;
    checking = true;
    try { await tasks.tick(); } catch { /* No new dispatch without a durable checkpoint. */ }
    finally { checking = false; }
  }, 4000);
  timer.unref();
  const editing = new Set();
  const links = new Map();
  function link(dir, id, target) {
    if (dir === target) return;
    links.set(dir + ':' + id, target);
    if (links.size > 200) links.delete(links.keys().next().value);
  }
  function prompts(dir) {
    const items = (store.state.prompts || []).filter(p => p.shared || p.dir === dir);
    return { items: items.map(({ dir, ...p }) => p), locked: store.locked };
  }
  async function prompt(dir, req, confirm) {
    if (store.locked) throw new Error('storage');
    const item = req.id ? prompts(dir).items.find(p => p.id === req.id) : null;
    if (req.id && !item) throw new Error('missing');
    if (item && req.action === 'remove' && !await confirm('removePrompt', item.title)) throw new Error('cancelled');
    const old = store.state.prompts || [];
    const owner = old.find(p => p.id === item?.id);
    if (item && owner?.updated !== item.updated) throw new Error('moved');
    const rest = old.filter(p => p !== owner);
    if (req.action === 'save') {
      if (rest.length >= 150) throw new Error('limit');
      const text = validText(req.text, 40000);
      const title = req.title?.trim() ? validText(req.title, 95) : text.split('\n')[0].slice(0, 95);
      rest.unshift({ id: item?.id || randomUUID(), dir, shared: req.shared === true, updated: Date.now(), title, text });
    } else if (req.action !== 'remove' || !item) throw new Error('input');
    store.state.prompts = rest;
    try { store.save(); } catch (e) { store.state.prompts = old; throw e; }
    return { ok: true };
  }

  async function handle(dir, op, req) {
    if (!dir || !allowed(dir) || dir !== current() || !req || req.dir !== dir) return { error: 'moved' };
    try {
      let repo = dir;
      if (req.repoPath) {
        repo = await projects.repository(dir, req.repoPath);
        if (!allowed(repo)) throw new Error('trust');
      }
      const again = async (action, detail) => await confirm(action, (repo === dir ? '' : repo + '\n\n') + detail) &&
        current() === dir && allowed(dir) && allowed(repo);
      switch (op) {
        case 'files': return await files.list(dir, req.path);
        case 'create': return await files.create(dir, req.path, req.folder === true);
        case 'drafts': return drafts.list(dir);
        case 'draft': return drafts.change(dir, req);
        case 'read': return await files.read(dir, req.path);
        case 'search': {
          const key = ++search;
          return await files.search(dir, req, () => key === search);
        }
        case 'save': {
          const key = path.resolve(dir, typeof req.path === 'string' ? req.path : '').toLowerCase();
          if (editing.has(key)) throw new Error('busy');
          editing.add(key);
          try {
            const result = await files.save(dir, req);
            try { drafts.change(dir, { path: req.path, clear: true }); } catch { result.backup = false; }
            return result;
          } finally { editing.delete(key); }
        }
        case 'status': return await source.status(repo);
        case 'setup': return await source.setup(repo, req, again);
        case 'log': return await source.log(repo);
        case 'patch': return await source.diff(repo, req);
        case 'git': return await source.change(repo, req, again);
        case 'github': return await source.github(repo, req, again);
        case 'branches': return await require('../worktrees').inspect(repo);
        case 'project': {
          const conf = await projects.config(dir);
          const { repos, clipped } = await projects.discover(dir, conf.ignored);
          return { repos, clipped, issues: conf.issues, actions: conf.actions.map(({ command, ...item }) => item), rows: project.rows(dir) };
        }
        case 'scripts': return { rows: project.rows(dir) };
        case 'run': return await project.start(dir, req.token, again);
        case 'halt': return project.stop(dir, req.id);
        case 'models': {
          const target = req.id ? (tasks.jobs(dir).find(j => j.id === req.id)?.dir || links.get(dir + ':' + req.id)) : '';
          return { ...await sessions.models(target || dir), preferred: preferred(), isolate: (await projects.config(target || dir)).isolate };
        }
        case 'beside': {
          const other = await sessions.recent(dir, req.id);
          if (!allowed(other)) throw new Error('trust');
          await sessions.info(other, req.id);
          link(dir, req.id, other);
          return { ok: true };
        }
        case 'start': return await sessions.start(dir, req, job => tasks.remember(dir, job));
        case 'jobs': return { jobs: tasks.jobs(dir), previous: history.available(root) };
        case 'removeTree':
        case 'result':
        case 'take': {
          const job = tasks.jobs(dir).find(j => j.owner === dir && j.id === req.id && j.base);
          if (!job || req.repoPath || !allowed(job.dir)) throw new Error('missing');
          if (op === 'result') {
            return req.path ? await results.preview(dir, job, req.path) : await results.list(dir, job);
          }
          if (op === 'removeTree') {
            if ((await sessions.inspect(job.dir, job.id)).view.state === 'running') throw new Error('busy');
            const done = await results.remove(dir, job, again, async () => {
              opts.release?.(job.dir);
              await sessions.retire(job.dir, job.id);
              await new Promise(resolve => setTimeout(resolve, 900));
            });
            tasks.forget(dir, job.dir);
            return done;
          }
          const key = path.resolve(dir, typeof req.path === 'string' ? req.path : '').toLowerCase();
          if (editing.has(key)) throw new Error('busy');
          if (drafts.list(dir).items.some(file => file.path === req.path)) throw new Error('draft');
          editing.add(key);
          try {
            return await results.take(dir, job, req, async (...args) => await again(...args) && allowed(job.dir));
          } finally { editing.delete(key); }
        }
        case 'previous': return history.recover(root, req.id, opts.en());
        case 'inspect':
        case 'permit':
        case 'stop':
        case 'reply': {
          const job = tasks.jobs(dir).find(j => j.id === req.id);
          const target = job?.dir || links.get(dir + ':' + req.id) || dir;
          if (op === 'inspect') {
            const { view } = await sessions.inspect(target, req.id);
            for (const child of view.children) link(dir, child.id, target);
            for (const m of view.messages) {
              if (m.role === 'assistant') m.nodes = require('./markdown').parts(m.text);
            }
            return view;
          }
          if (op === 'permit') return await sessions.permit(target, req.id, req);
          const task = store.state.tasks.find(t => t.run?.id === req.id && t.dir === target);
          if (task && op === 'stop') return await tasks.perform(target, { action: 'stop', id: task.id });
          if (task) throw new Error('busy');
          if (op === 'stop') return await sessions.stop(target, req.id);
          return await sessions.reply(target, req.id, req);
        }
        case 'tasks': return tasks.list(dir);
        case 'device': {
          const { url, ...state } = companion.status(dir);
          return state;
        }
        case 'share': {
          if (req.action === 'start') return await companion.create(dir, req.id, req.minutes, again);
          if (req.action === 'reveal') return companion.status(dir);
          if (req.action === 'consume') return companion.consume(dir, req.key);
          if (req.action !== 'stop') throw new Error('action');
          companion.stop();
          return { on: false };
        }
        case 'prompts': return prompts(dir);
        case 'prompt': return await prompt(dir, req, again);
        case 'task': return await tasks.perform(dir, req);
        case 'connections': return { profiles: opts.localAgents.list() };
        case 'connection': {
          if (req.action === 'add') {
            const bin = await opts.pickAgent();
            if (!bin || current() !== dir) throw new Error('cancelled');
            const profile = require('../agents/acp').profile(bin, req);
            if (!await again('connect', [profile.name, profile.bin, ...profile.args].join('\n'))) throw new Error('cancelled');
            opts.localAgents.add(profile.bin, profile);
          } else {
            const chosen = opts.localAgents.list().find(p => p.id === req.id);
            if (!chosen) throw new Error('input');
            if (req.action !== 'disable' && !await again(req.action === 'remove' ? 'disconnect' : 'connect', chosen.name + '\n' + chosen.file)) throw new Error('cancelled');
            opts.localAgents.update(req.id, req.action);
          }
          await opts.onAgents();
          return { profiles: opts.localAgents.list() };
        }
        default: throw new Error('action');
      }
    } catch (e) { return { error: failure(e) }; }
  }
  return { handle, busy: tasks.busy, revoke: companion.stop,
    close: () => { clearInterval(timer); search++; project.close(); companion.stop(); } };
}

function confirmation(en, action) {
  const labels = {
    init: ['Initialize a Git repository in this folder', 'Založit v této složce repozitář Gitu'],
    clone: ['Clone this repository into a new subfolder', 'Naklonovat repozitář do nové podsložky'],
    commit: ['Commit staged files', 'Vytvořit commit z připravených souborů'],
    branch: ['Create and switch branch', 'Vytvořit a přepnout větev'],
    switch: ['Switch branch', 'Přepnout větev'],
    take: ['Copy this reviewed file from the agent into your working folder', 'Převzít zkontrolovaný soubor od agenta do tvé pracovní složky'],
    removeTree: ['Delete this agent copy with all its files. Changes you did not take over will be lost', 'Smazat kopii agenta se všemi jejími soubory. Změny, které jsi nepřevzal, zmizí'],
    fetch: ['Fetch from origin', 'Stáhnout informace z origin'],
    pull: ['Fast-forward current branch', 'Aktualizovat větev bez slučování'],
    push: ['Push commits to origin', 'Odeslat commity na origin'],
    pr: ['Publish pull request', 'Zveřejnit pull request'],
    issue: ['Publish issue', 'Zveřejnit úkol'],
    approve: ['Approve pull request', 'Schválit pull request'],
    request: ['Request changes', 'Vyžádat změny'],
    comment: ['Post comment', 'Odeslat komentář'],
    merge: ['Squash and merge on GitHub', 'Sloučit na GitHubu do jednoho commitu'],
    remove: ['Remove workflow and schedule', 'Odebrat postup a jeho plán'],
    removePrompt: ['Remove saved prompt', 'Odebrat uložené zadání'],
    connect: ['Allow this program to run as your user with file and network access, using its own billing', 'Povolit spuštění programu pod tvým účtem s přístupem k souborům, síti a vlastní fakturací'],
    disconnect: ['Remove this ACP connection', 'Odebrat připojení ACP'],
    script: ['Run this project command with your file and network access', 'Spustit příkaz projektu s tvými právy k souborům a síti'],
    share: ['Share recent and upcoming chat text with one viewer via a local link', 'Zpřístupnit poslední a další zprávy tohoto chatu jednomu čtenáři přes místní odkaz'],
    schedule: ['Allow scheduled agent runs while czek-ai is open', 'Povolit plánovaná spuštění agenta, dokud běží czek-ai'],
  };
  return labels[action]?.[en ? 0 : 1] || '';
}
module.exports = { createWorkbench, confirmation };
