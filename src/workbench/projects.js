'use strict';

// Read project manifests on demand. A project can describe an action, never authorize one.
// A run requires a native confirmation for this exact command and a fresh manifest match.
const path = require('node:path');
const fs = require('node:fs/promises');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { WIN, OS_ENV, cleanEnv, killTree } = require('../agents/proc');
const { findGitBash } = require('../opencodeServer');
const files = require('./files');
const { scrub } = require('./sessions');
const executable = value => typeof value === 'string' && value.trim() && value.length < 4000 &&
  !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value);
const own = (value, key) => value && typeof value === 'object' && Object.hasOwn(value, key);
function localPreview(value) {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
        !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || !url.port) return '';
    return url.href;
  } catch { return ''; }
}
async function config(dir) {
  const issues = [];
  async function manifest(name) {
    try {
      const file = await files.read(dir, name);
      const data = JSON.parse(file.text.replace(/^\uFEFF/, ''));
      if (!data || Array.isArray(data) || typeof data !== 'object') throw new Error('format');
      return { data, version: file.version };
    } catch (e) {
      if (e.code !== 'ENOENT') issues.push(name);
      return { data: {}, version: '' };
    }
  }
  const [t3, pkg] = await Promise.all([manifest('t3.json'), manifest('package.json')]);
  const actions = [];
  const append = (source, version, name, command, summary, preview) => {
    if (!executable(name) || name.length > 120 || !executable(command) || actions.length >= 100) return;
    const token = files.version(JSON.stringify([source, version, name, command]));
    if (!actions.some(a => a.token === token)) actions.push({ source, name, command, summary: scrub(summary), preview, token });
  };
  if (Array.isArray(t3.data.scripts)) {
    for (const s of t3.data.scripts) {
      if (s && executable(s.command)) append('t3.json', t3.version, s.name, s.command, s.command, localPreview(s.previewUrl));
    }
  }
  const manager = /^(pnpm|yarn|bun|npm)@/.exec(pkg.data.packageManager || '')?.[1] || 'npm';
  if (typeof pkg.data.scripts === 'object' && pkg.data.scripts) {
    for (const [name, script] of Object.entries(pkg.data.scripts)) {
      if (!/^[\w][\w:.-]{0,80}$/.test(name) || !executable(script)) continue;
      const scripts = ['pre' + name, name, 'post' + name].filter(s => own(pkg.data.scripts, s)).map(s => pkg.data.scripts[s]);
      if (!scripts.every(executable)) continue;
      append('package.json', pkg.version, name, manager + ' run ' + name, scripts.join(' → '), '');
    }
  }
  const ignored = Array.isArray(t3.data.ignoreRepositories) ? t3.data.ignoreRepositories.filter(files.safe) : [];
  return { actions, issues, ignored, isolate: t3.data.defaultThreadEnvMode === 'worktree' };
}
async function repository(dir, rel) {
  if (rel && !files.safe(rel)) throw new Error('path');
  const nested = rel ? await files.resolve(dir, rel) : dir;
  const dot = await fs.lstat(path.join(nested, '.git'));
  if (!dot.isDirectory() && !dot.isFile()) throw new Error('repo');
  return nested;
}
async function discover(dir, ignored) {
  const folders = [''], repos = [];
  let i = 0;
  for (; i < Math.min(folders.length, 100) && repos.length < 32; i++) {
    const prefix = folders[i];
    if (await repository(dir, prefix).catch(() => null)) repos.push(prefix);
    if (prefix.split('/').filter(Boolean).length >= 2) continue;
    const { items } = await files.list(dir, prefix).catch(() => ({ items: [] }));
    for (const item of items) {
      if (!item.folder || /^(?:\.|build$|dist$|vendor$|out$)/.test(item.name) || ignored.includes(item.path)) continue;
      folders.push(item.path);
    }
  }
  return { repos, clipped: i < folders.length };
}

function createProjects({ launch = spawn, terminate = killTree, shell = findGitBash, allowed, current }) {
  const sessions = new Map(), starting = new Set();
  const max = 120000;
  function rows(dir) {
    return [...sessions.values()].filter(r => r.dir === dir).map(({ child, ...row }) => ({ ...row, output: scrub(row.output) })).reverse();
  }
  function stop(dir, id) {
    const row = sessions.get(id);
    if (!row || row.dir !== dir || row.ended) throw new Error('missing');
    row.stopping = true; terminate(row.child);
    return { rows: rows(dir) };
  }
  async function start(dir, token, confirm) {
    const item = (await config(dir)).actions.find(a => a.token === token);
    if (!item || current() !== dir) throw new Error('moved');
    const key = dir + ':' + token;
    if (starting.has(key) || rows(dir).some(r => r.token === token && !r.ended)) throw new Error('busy');
    starting.add(key);
    try {
      const description = [item.source + ' · ' + item.name, item.command, item.command === item.summary ? '' : item.summary].filter(Boolean).join('\n\n');
      if (!await confirm('script', description)) throw new Error('cancelled');
      if (!allowed(dir) || current() !== dir || !(await config(dir)).actions.some(a => a.token === token)) throw new Error('moved');
      if ([...sessions.values()].filter(s => !s.ended).length >= 8) throw new Error('limit');
      const bash = WIN ? shell() : '/bin/sh';
      const command = bash || path.join(OS_ENV.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
      if (!path.isAbsolute(command)) throw new Error('shell');
      const args = bash ? ['-c', item.command] : ['/d', '/s', '/c', item.command];
      const env = cleanEnv({ PWD: dir, NO_COLOR: '1', GIT_TERMINAL_PROMPT: '0' });
      for (const k of Object.keys(env)) if (/^(?:CZEK_|ZDARMA_|ELECTRON_|NODE_OPTIONS|BASH_ENV)/i.test(k)) delete env[k];
      const child = launch(command, args, { cwd: dir, env, shell: false, windowsHide: true, detached: !WIN, stdio: ['ignore', 'pipe', 'pipe'] });
      const job = { id: randomUUID(), token, dir, name: item.name, started: Date.now(), output: '', child };
      sessions.set(job.id, job);
      for (const [id, r] of sessions) if (sessions.size > 24 && r.ended) sessions.delete(id);
      const receive = text => {
        job.output = (job.output + text.replace(/\x1b\[[\d;?]*[ -/]*[@-~]/g, '').replace(/\r(?!\n)/g, '\n')).slice(-max);
      };
      for (const stream of [child.stdout, child.stderr]) stream?.setEncoding('utf8').on('data', receive);
      const end = code => {
        if (job.ended) return;
        job.ended = Date.now(); job.exit = Number.isInteger(code) ? code : -1;
        job.child = null;
      };
      child.once('error', () => end(-1));
      child.once('close', end);
      return { rows: rows(dir) };
    } finally { starting.delete(key); }
  }
  return { start, stop, rows, close: () => { for (const job of sessions.values()) if (!job.ended) terminate(job.child); } };
}
module.exports = { createProjects, config, discover, repository, localPreview };
