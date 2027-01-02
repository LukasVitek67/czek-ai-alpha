'use strict';

const { git, ref } = require('../worktrees');
const { safe, read, version, stat } = require('./files');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { findBin, cleanEnv, WIN } = require('../agents/proc');

const oid = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const ghRepo = /^(?:(?:https|ssh):\/\/(?:git@)?github\.com[/:]|git@github\.com:)([a-z0-9][a-z0-9-]*\/[a-z0-9_.-]+?)(?:\.git)?\/?$/i;
const limit = 350000;

function parse(raw, prefix = '') {
  const state = { head: '', branch: '', upstream: '', ahead: 0, behind: 0, files: [], total: 0, staged: 0 };
  const rows = raw.split('\0');
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.startsWith('# branch.oid ')) state.head = oid.test(row.slice(13)) ? row.slice(13) : '';
    else if (row.startsWith('# branch.head ')) state.branch = row.slice(14);
    else if (row.startsWith('# branch.upstream ')) state.upstream = row.slice(18);
    else if (row.startsWith('# branch.ab ')) {
      const match = row.match(/\+(\d+) -(\d+)/);
      if (match) { state.ahead = +match[1]; state.behind = +match[2]; }
    } else if (/^[12u?] /.test(row)) {
      const kind = row[0], cols = { 1: 8, 2: 9, u: 10, '?': 1 }[kind];
      const file = row.split(' ').slice(cols).join(' ');
      const prev = kind === '2' ? rows[++i] : '';
      const x = kind === '?' ? '.' : row[2], y = kind === '?' ? '?' : row[3];
      state.total++;
      if (x !== '.') state.staged++;
      if (!file.startsWith(prefix) || state.files.length >= 1500) continue;
      const path = file.slice(prefix.length), from = prev && prev.startsWith(prefix) ? prev.slice(prefix.length) : '';
      state.files.push({ path, from, x, y, conflict: kind === 'u', blocked: !safe(path) || !!(prev && !safe(from)) });
    }
  }
  state.token = version(raw);
  return state;
}
async function status(dir) {
  const [raw, prefix, origin] = await Promise.all([
    git(dir, ['status', '--porcelain=v2', '--branch', '--untracked-files=all', '--ignore-submodules=all', '-z']),
    git(dir, ['rev-parse', '--show-prefix']),
    git(dir, ['remote', 'get-url', 'origin']).then(s => s.trim()).catch(() => ''),
  ]);
  const result = parse(raw, prefix.replace(/\r?\n$/, ''));
  result.repo = ghRepo.exec(origin)?.[1] || '';
  result.remote = /^(?:https:\/\/[^/@:\s]+(?:\:\d+)?\/|ssh:\/\/(?:git@)?[\w.-]+[/:]|git@[\w.-]+:)/i.test(origin);
  result.root = !prefix.trim();
  result.token = version(result.token + '\0' + origin);
  return result;
}
async function log(dir) {
  const scoped = (await git(dir, ['rev-parse', '--show-prefix'])).trim();
  const raw = await git(dir, ['log', '-n', '60', '--format=%H%x00%at%x00%an%x00%s', '-z', ...(scoped ? ['--', '.'] : [])]);
  const rows = raw.split('\0'), commits = [];
  for (let i = 0; i + 3 < rows.length; i += 4) {
    if (oid.test(rows[i])) commits.push({ id: rows[i], when: Number(rows[i + 1]) * 1000, author: rows[i + 2], subject: rows[i + 3] });
  }
  return { commits };
}
function entry(state, path) {
  const item = state.files.find(f => f.path === path);
  if (!item || item.blocked) throw new Error('path');
  return item;
}
// Build patches only from Git's own current diff. The view receives a digest, never
// authority to supply a patch or to choose paths other than one changed regular file.
function hunks(text) {
  if (!text || text.length > limit || text.includes('\uFFFD') || /^(?:old mode |new mode |new file mode |deleted file mode |rename |copy )/m.test(text)) return [];
  const starts = [...text.matchAll(/^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/gm)].map(m => m.index);
  if (!starts.length || (text.match(/^diff --git /gm) || []).length !== 1) return [];
  const header = text.slice(0, starts[0]);
  if (!/^--- a\//m.test(header) || !/^\+\+\+ b\//m.test(header)) return [];
  return starts.map((start, index) => {
    const patch = header + text.slice(start, starts[index + 1] ?? text.length);
    return { patch, token: version(patch) };
  });
}
async function diff(dir, req) {
  const flags = ['--no-color', '--no-ext-diff', '--no-textconv', '--ignore-submodules=all', '--relative'];
  let text;
  if (req.commit) {
    if (!oid.test(req.commit) || !(await log(dir)).commits.some(c => c.id === req.commit)) throw new Error('moved');
    text = await git(dir, ['show', '--format=', ...flags, req.commit, '--', '.']);
  } else {
    const state = await status(dir);
    const file = entry(state, req.path);
    if (file.y === '?' && !req.staged) {
      const data = await read(dir, file.path);
      text = '+++ ' + file.path + '\n+' + data.text.slice(0, limit + 1).replace(/\r?\n/g, '\n+');
    } else {
      const paths = [file.path];
      if (file.from && req.staged) paths.push(file.from);
      text = await git(dir, ['diff', ...flags, '--src-prefix=a/', '--dst-prefix=b/', ...(req.staged ? ['--cached'] : []), '--', ...paths]);
      if (state.root && !file.conflict && !file.from && (req.staged ? file.x : file.y) === 'M') {
        return { text: text.slice(0, limit), more: text.length > limit, hunks: hunks(text).map(h => h.token) };
      }
    }
  }
  return { text: text.slice(0, limit), more: text.length > limit };
}
function filesFor(state, req) {
  if (!Array.isArray(req.paths) || !req.paths.length || req.paths.length > 200) throw new Error('selection');
  const files = req.paths.map(file => entry(state, file));
  if (files.some(f => f.conflict || (req.action === 'stage' ? f.y : f.x) === '.')) throw new Error('moved');
  return [...new Set(files.flatMap(f => req.action === 'unstage' && f.from ? [f.path, f.from] : [f.path]))];
}
const writing = new Set();
async function setup(dir, req, confirm, invoke = git) {
  if (writing.has(dir)) throw new Error('busy');
  writing.add(dir);
  try {
    const clone = req.action === 'clone';
    const url = typeof req.url === 'string' ? req.url.trim() : '';
    const name = typeof req.name === 'string' ? req.name.trim() : '';
    if (clone) {
      if (!/^https:\/\/[a-z0-9][a-z0-9.-]*(?::[0-9]{1,5})?(?:\/[\w.-]+)+\/?$/i.test(url) ||
          url.length > 2000 || url.split('/').some(s => s === '.' || s === '..') ||
          !safe(name) || !/^[\p{L}\p{N}_][\p{L}\p{N}._ -]{0,99}$/u.test(name)) throw new Error('clone');
      try { if (!new URL(url).hostname) throw new Error(); } catch { throw new Error('clone'); }
    } else if (req.action !== 'init') throw new Error('input');
    const target = clone ? path.join(dir, name) : dir;
    async function check() {
      if (await stat(clone ? target : path.join(dir, '.git'))) throw new Error('exists');
      if (!clone) {
        try { await invoke(dir, ['rev-parse', '--git-dir']); }
        catch (e) { if (e.message === 'repo') return; throw e; }
        throw new Error('exists');
      }
    }
    await check();
    if (!await confirm(req.action, clone ? url + '\n' + target : 'main')) throw new Error('cancelled');
    await check();
    if (clone) {
      await invoke(dir, ['clone', '--no-recurse-submodules', '--', url, name], true, { remote: true, error: 'action' });
    } else await invoke(dir, ['init', '-b', 'main'], true, { error: 'action' });
    return { dir: target };
  } finally { writing.delete(dir); }
}
async function change(dir, req, confirm) {
  if (writing.has(dir)) throw new Error('busy');
  writing.add(dir);
  try {
    const state = await status(dir);
    if (!req.token || req.token !== state.token) throw new Error('moved');
    const { action } = req;
    const run = (args, opts = {}) => git(dir, args, true, { error: 'action', ...opts });
    const check = async detail => {
      if (!await confirm(action, detail)) throw new Error('cancelled');
      if (state.token !== (await status(dir)).token) throw new Error('moved');
    };
    if (action === 'hunk') {
      const { text, hunks: ids } = await diff(dir, req);
      if (!req.hunk || !ids?.includes(req.hunk)) throw new Error('moved');
      const hunk = hunks(text).find(h => h.token === req.hunk);
      if (!hunk) throw new Error('moved');
      await run(['apply', '--cached', '--whitespace=nowarn', ...(req.staged ? ['--reverse'] : []), '-'], { input: hunk.patch });
    } else if (action === 'stage' || action === 'unstage') {
      const paths = filesFor(state, req);
      if (action === 'stage') await run(['add', '--', ...paths]);
      else if (state.head) await run(['restore', '--staged', '--', ...paths]);
      else await run(['rm', '-q', '--cached', '--', ...paths]);
    } else if (action === 'commit') {
      const msg = typeof req.message === 'string' ? req.message.trim() : '';
      const staged = state.files.filter(f => f.x !== '.');
      if (!msg || msg.length > 5000 || msg.includes('\0') || !state.staged || staged.length !== state.staged ||
          staged.some(f => f.blocked || f.conflict)) throw new Error('selection');
      await check([state.branch, msg, staged.map(f => f.path).join('\n')].join('\n\n'));
      await run(['commit', '-m', msg], { hooks: true });
    } else if (action === 'branch' || action === 'switch') {
      if (!ref(req.branch) || !state.head || state.total) throw new Error('clean');
      const refs = (await git(dir, ['for-each-ref', '--format=%(refname:strip=2)', 'refs/heads/'])).split(/\r?\n/);
      if (refs.includes(req.branch) !== (action === 'switch')) throw new Error('name');
      await check(state.branch + ' → ' + req.branch);
      await run(action === 'branch' ? ['switch', '-c', req.branch] : ['switch', '--no-guess', '--', req.branch]);
    } else if (['push', 'pull', 'fetch'].includes(action)) {
      if (!state.remote || !ref(state.branch) || !state.head) throw new Error('remote');
      if (action === 'pull' && (state.total || state.behind && state.ahead)) throw new Error('clean');
      if (state.upstream && state.upstream !== 'origin/' + state.branch && action !== 'fetch') throw new Error('remote');
      const origin = (await git(dir, ['remote', 'get-url', 'origin'])).trim();
      const pushUrl = (await git(dir, ['remote', 'get-url', '--push', '--all', 'origin'])).trim();
      if (action === 'push' && origin !== pushUrl) throw new Error('remote');
      await check(origin + '\n' + state.branch + ' · ' + state.head.slice(0, 10));
      const args = action === 'push' ? ['push', '--set-upstream', 'origin', 'HEAD:refs/heads/' + state.branch] :
        action === 'pull' ? ['pull', '--ff-only', '--no-rebase', 'origin', state.branch] : ['fetch', 'origin'];
      await run(args, { remote: true, hooks: action === 'push' });
    } else throw new Error('action');
    return await status(dir);
  } finally { writing.delete(dir); }
}

// GitHub CLI uses its own authenticated session. Never read credentials or pass repo-supplied commands.
async function github(dir, req, confirm, invoke = gh) {
  const state = await status(dir);
  const repo = state.repo;
  if (!repo || repo !== req.repo) throw new Error('remote');
  const call = args => invoke(dir, [...args, '--repo', repo]);
  const json = async args => JSON.parse(await call([...args]));
  const kind = req.kind === 'issue' ? 'issue' : 'pr';
  const fields = 'number,title,author,state,url,updatedAt,labels' +
    (kind === 'pr' ? ',headRefName,baseRefName,isDraft,reviewDecision' : '');
  if (req.action === 'list') {
    const rows = await json([kind, 'list', '--limit', '50', '--state', req.closed ? 'closed' : 'open', '--json', fields]);
    return { rows };
  }
  if (req.action === 'create') {
    const { title, body, base, draft } = req;
    if (typeof title !== 'string' || !title.trim() || title.length > 240 || typeof body !== 'string' ||
      body.length > 15000 || (title + body).includes('\0')) throw new Error('selection');
    const args = [kind, 'create', '--title', title, '--body', body];
    if (kind === 'pr') {
      if (!ref(base) || !ref(state.branch) || base === state.branch || state.ahead ||
        state.upstream !== 'origin/' + state.branch || state.token !== req.token) throw new Error('publish');
      args.push('--head', state.branch, '--base', base);
      if (draft) args.push('--draft');
    }
    const detail = [repo, kind === 'pr' ? state.branch + ' → ' + base : '', title, body].filter(Boolean).join('\n\n');
    if (!await confirm(kind, detail)) throw new Error('cancelled');
    if (state.token !== (await status(dir)).token) throw new Error('moved');
    return { url: (await call(args)).trim() };
  }
  const id = String(req.number);
  if (!/^[1-9]\d{0,8}$/.test(id)) throw new Error('selection');
  if (req.action === 'view') {
    const full = fields + ',body,comments' + (kind === 'pr' ? ',reviews,statusCheckRollup,mergeable,headRefOid' : '');
    return await json([kind, 'view', id, '--json', full]);
  }
  if (req.action === 'patch' && kind === 'pr') {
    const text = await call(['pr', 'diff', id, '--color', 'never']);
    return { text: text.slice(0, limit), more: text.length > limit };
  }
  const target = repo + ' · ' + kind + ' #' + id;
  if (req.action === 'merge' && kind === 'pr' && oid.test(req.head)) {
    if (!await confirm('merge', target + '\n' + req.head)) throw new Error('cancelled');
    await call(['pr', 'merge', id, '--squash', '--match-head-commit', req.head]);
  } else if (['comment', 'approve', 'request'].includes(req.action)) {
    if (typeof req.body !== 'string' || !req.body.trim() || req.body.length > 15000) throw new Error('selection');
    const comment = req.action === 'comment';
    if (!comment && kind !== 'pr') throw new Error('selection');
    if (!await confirm(req.action, target + '\n\n' + req.body)) throw new Error('cancelled');
    await call([kind, ...(comment ? ['comment', id] : ['review', id, req.action === 'approve' ? '--approve' : '--request-changes']), '--body', req.body]);
  } else throw new Error('action');
  return { ok: true };
}
async function gh(dir, args) {
  const bin = findBin({ dirs: WIN ? ['C:\\Program Files\\GitHub CLI'] : ['/usr/bin', '/opt/homebrew/bin'], names: [WIN ? 'gh.exe' : 'gh'] });
  if (!bin) throw new Error('gh');
  const env = cleanEnv({ GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_NO_EXTENSION_UPDATE_NOTIFIER: '1', GH_HOST: 'github.com', NO_COLOR: '1' });
  try {
    return (await promisify(execFile)(bin, args, { cwd: dir, env, windowsHide: true, timeout: 60000, maxBuffer: 8 << 20 })).stdout;
  } catch (e) {
    if (/auth login|authentication|401/i.test(e.stderr || '')) throw new Error('auth');
    throw new Error(e.killed ? 'timeout' : 'github');
  }
}
module.exports = { parse, status, log, diff, change, github, setup };
