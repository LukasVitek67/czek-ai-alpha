'use strict';

// Read the current repository on demand. New worktrees are siblings of the primary checkout.
// No checkout/reset in an existing folder, no shell, no remote access and no delete operation.
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { randomUUID } = require('node:crypto');
const { findGitBash } = require('./opencodeServer');
const { cleanEnv } = require('./agents/proc');

const windows = process.platform === 'win32';
const normalize = dir => windows ? path.resolve(dir).toLowerCase() : path.resolve(dir);
const ref = value => typeof value === 'string' && value.length <= 160 && /^[\p{L}\p{N}_][\p{L}\p{N}._/-]*$/u.test(value) &&
  !value.includes('..') && !value.includes('//') && !/\/\.|\.lock(?:\/|$)|[./]$/i.test(value);

let cachedBin = '';
function binary() {
  if (cachedBin && fs.existsSync(cachedBin)) return cachedBin;
  const bash = findGitBash();
  const candidates = bash ? [path.resolve(bash, '../../cmd/git.exe'), path.resolve(bash, '../git.exe')] : [];
  for (const raw of String(process.env.PATH || '').split(path.delimiter)) {
    const dir = raw.replace(/^"|"$/g, '');
    if (path.isAbsolute(dir)) candidates.push(path.join(dir, windows ? 'git.exe' : 'git'));
  }
  const bin = candidates.find(file => { try { return fs.statSync(file).isFile(); } catch { return false; } });
  if (!bin) throw new Error('git');
  cachedBin = bin;
  return bin;
}
async function git(dir, args, write = false, options = {}) {
  const env = cleanEnv();
  for (const k of Object.keys(env)) if (/^GIT_/i.test(k)) delete env[k];
  Object.assign(env, { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_NO_LAZY_FETCH: '1',
    GIT_LFS_SKIP_SMUDGE: '1', GIT_ALLOW_PROTOCOL: options.remote ? 'https:ssh' : '', LC_ALL: 'C' });
  const flags = ['--no-pager', '--literal-pathspecs', '-c', 'core.fsmonitor=false',
    '-c', 'submodule.recurse=false', '-c', 'advice.detachedHead=false'];
  if (!options.hooks) flags.push('-c', 'core.hooksPath=' + (windows ? 'NUL' : '/dev/null'));
  if (!write) flags.push('--no-optional-locks');
  const bin = binary();
  try {
    const pending = promisify(execFile)(bin, [...flags, ...args], {
      env, cwd: dir, windowsHide: true, timeout: write ? 180000 : 15000, maxBuffer: 8 << 20,
    });
    if (options.input !== undefined) {
      pending.child.stdin.on('error', () => {});
      pending.child.stdin.end(options.input);
    }
    const { stdout } = await pending;
    return stdout;
  } catch (e) {
    if (e.killed) throw new Error('timeout');
    if (/not a git repository|dubious ownership/i.test(e.stderr || '')) throw new Error('repo');
    if (/index\.lock|another git process/i.test(e.stderr || '')) throw new Error('busy');
    if (/would be overwritten|not possible to fast-forward|non-fast-forward|rejected/i.test(e.stderr || '')) throw new Error('diverged');
    if (/identity unknown|unable to auto-detect email/i.test(e.stderr || '')) throw new Error('identity');
    if (/authentication failed|could not read username|publickey/i.test(e.stderr || '')) throw new Error('auth');
    if (e.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw new Error('large');
    throw new Error(options.error || (write ? 'create' : 'read'));
  }
}
function parseList(raw) {
  const trees = [];
  let tree;
  for (const entry of raw.split('\0')) {
    if (entry.startsWith('worktree ')) { tree = { dir: path.resolve(entry.slice(9)) }; trees.push(tree); }
    else if (!tree) continue;
    else if (entry.startsWith('HEAD ')) tree.head = entry.slice(5);
    else if (entry.startsWith('branch refs/heads/')) tree.branch = entry.slice(18);
    else if (/^(locked|prunable|bare)( |$)/.test(entry)) tree[entry.split(' ')[0]] = true;
  }
  return trees;
}
async function inspect(dir) {
  const top = (await git(dir, ['rev-parse', '--show-toplevel'])).replace(/\r?\n$/, '');
  if (!path.isAbsolute(top)) throw new Error('repo');
  const [list, refs, status] = await Promise.all([
    git(dir, ['worktree', 'list', '--porcelain', '-z']),
    git(dir, ['for-each-ref', '--sort=-committerdate', '--count=1000', '--format=%(objectname) %(refname:strip=2)', 'refs/heads/']),
    git(dir, ['status', '--porcelain=v2', '--branch', '--untracked-files=normal', '--ignore-submodules=all', '-z']),
  ]);
  const trees = parseList(list).filter(t => !t.bare);
  for (const tree of trees) tree.current = normalize(top) === normalize(tree.dir);
  const current = trees.find(t => t.current);
  if (!current) throw new Error('repo');
  const branches = refs.split(/\r?\n/).filter(Boolean).map(line => ({ oid: line.split(' ')[0], name: line.split(' ')[1] }));
  const files = status.split('\0');
  let changed = 0, ahead = 0, behind = 0;
  for (let i = 0; i < files.length; i++) {
    const ab = /^# branch\.ab \+(\d+) -(\d+)$/.exec(files[i]);
    if (ab) { ahead = Number(ab[1]); behind = Number(ab[2]); }
    if (/^[12u?] /.test(files[i])) changed++;
    if (files[i].startsWith('2 ')) i++; // rename: second path is a separate NUL record
  }
  return { trees, branches, changed, ahead, behind, head: /^0+$/.test(current.head) ? '' : current.head };
}

const creating = new Set();
async function create(dir, request) {
  const { branch, base, head } = request;
  if (!ref(branch)) throw new Error('name');
  const state = await inspect(dir);
  const primary = state.trees[0].dir, owner = normalize(primary);
  if (creating.has(owner)) throw new Error('busy');
  if (!state.head || !/^[a-f0-9]{40,64}$/.test(head)) throw new Error('empty');
  const expected = base === '' ? state.head : state.branches.find(b => b.name === base)?.oid;
  if (head !== expected) throw new Error('moved');
  if (state.branches.some(b => b.name.toLowerCase() === branch.toLowerCase())) throw new Error('exists');
  if (path.dirname(primary) === primary) throw new Error('create');
  const name = path.basename(primary).slice(0, 40) + '--' + branch.replaceAll('/', '-').slice(0, 45) + '-' + randomUUID().slice(0, 8);
  const dest = path.join(path.dirname(primary), name);
  creating.add(owner);
  try {
    await git(dir, ['check-ref-format', '--branch', branch]).catch(() => { throw new Error('name'); });
    await git(dir, ['worktree', 'add', '--no-track', '-b', branch, '--', dest, head], true);
    return { dir: dest };
  } finally { creating.delete(owner); }
}
module.exports = { inspect, create, parseList, ref, git };
