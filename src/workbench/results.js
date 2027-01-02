'use strict';

// Review one recorded worktree against its starting commit. A request may select an
// existing job and relative path. The renderer never supplies a folder, blob or patch.
const path = require('node:path');
const fs = require('node:fs/promises');
const { git, parseList } = require('../worktrees');
const files = require('./files');
const { stat, destination } = files;

const limit = 350000;
const oid = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const flags = ['--no-color', '--no-ext-diff', '--no-textconv', '--ignore-submodules=all', '--no-renames'];
const same = (a, b) => !path.relative(a, b);

async function scope(dir, job) {
  if (!job || job.owner !== dir || !job.branch || !oid.test(job.base) || same(dir, job.dir)) throw new Error('missing');
  const [raw, root] = await Promise.all([
    git(dir, ['worktree', 'list', '--porcelain', '-z']),
    git(job.dir, ['rev-parse', '--show-toplevel']),
  ]);
  const trees = parseList(raw);
  if (!trees.some(t => same(t.dir, dir)) || !same(root.trimEnd(), job.dir) ||
      !trees.some(t => same(t.dir, job.dir) && t.branch === job.branch && !t.prunable && !t.bare)) throw new Error('moved');
}
async function list(dir, job) {
  await scope(dir, job);
  const [changes, untracked] = await Promise.all([
    git(job.dir, ['diff', ...flags, '--name-status', '-z', job.base, '--']),
    git(job.dir, ['ls-files', '--others', '--exclude-standard', '-z']),
  ]);
  let hidden = 0;
  const items = new Map(), changed = changes.split('\0');
  function add(file, status) {
    if (!files.safe(file) || !['M', 'D', 'A'].includes(status)) { hidden++; return; }
    items.set(file, { path: file, status });
  }
  for (let i = 0; i + 1 < changed.length; i += 2) add(changed[i + 1], changed[i]);
  for (const file of untracked.split('\0')) if (file) add(file, 'A');
  return { branch: job.branch, items: [...items.values()].slice(0, 500), more: items.size > 500, hidden };
}
async function snapshot(dir, job, rel) {
  if (!files.safe(rel)) throw new Error('path');
  const item = (await list(dir, job)).items.find(f => f.path === rel);
  if (!item) throw new Error('moved');
  const [entry, changed, to, from] = await Promise.all([
    git(dir, ['ls-tree', '-z', job.base, '--', rel]),
    git(dir, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', rel]),
    destination(dir, rel), destination(job.dir, rel),
  ]);
  const blob = /^100(?:644|755) blob ([a-f0-9]{40,64})\t/.exec(entry)?.[1];
  if (entry && !blob) throw new Error('path');
  if (item.status === 'D' && !blob) throw new Error('moved');
  const hasTarget = !!(to && await stat(to));
  if (item.status !== 'D' && !from) throw new Error('moved');
  const source = item.status === 'D' ? null : await files.read(job.dir, rel);
  const prior = hasTarget ? await files.read(dir, rel) : null;
  let kind = source ? blob ? 'modify' : 'create' : 'deletion';
  if (source && prior?.version === source.version) kind = 'same';
  else if (source && (!!blob !== hasTarget || changed)) kind = 'conflict';
  else if (source && blob) {
    const base = await git(dir, ['cat-file', 'blob', blob]);
    // A skip-worktree bit, a custom filter, or a more recent commit may conceal edits.
    if (base.replaceAll('\r\n', '\n') !== prior.text.replaceAll('\r\n', '\n')) kind = 'conflict';
  }
  const text = !blob && source ? '+++ ' + rel + '\n+' + source.text.replace(/\r?\n/g, '\n+') :
    await git(job.dir, ['diff', ...flags, job.base, '--', rel]);
  const more = text.length > limit;
  if (!text || text.includes('\0') || /^(?:Binary files |old mode |new mode |GIT binary patch)/m.test(text)) throw new Error('binary');
  const copy = !more && ['modify', 'create'].includes(kind);
  const token = copy && files.version(JSON.stringify([job.id, job.base, rel, source.version, prior?.version, text]));
  return { preview: { path: rel, text: text.slice(0, limit), more, token, kind }, source, prior };
}
async function preview(dir, job, rel) {
  return (await snapshot(dir, job, rel)).preview;
}
async function take(dir, job, request, confirm) {
  const { path: rel, token } = request;
  if (!token || (await preview(dir, job, rel)).token !== token) throw new Error('moved');
  if (!await confirm('take', job.branch + '\n' + rel)) throw new Error('cancelled');
  const { preview: after, source, prior } = await snapshot(dir, job, rel);
  if (after.token !== token) throw new Error('moved');
  if (prior) return files.save(dir, { path: rel, version: prior.version, text: source.text });
  return files.create(dir, rel, false, source.text, true);
}
// Links and junctions go first and only as links, so deleting the copy can never follow one into somebody's real data.
async function unlinkLinks(folder) {
  for (const item of await fs.readdir(folder, { withFileTypes: true })) {
    const file = path.join(folder, item.name);
    if (item.isSymbolicLink()) await fs.unlink(file).catch(() => fs.rmdir(file));
    else if (item.isDirectory()) await unlinkLinks(file);
  }
}
/** Deletes the agent's own copy after a confirmation that names the folder and what gets lost. The project is never touched. */
async function remove(dir, job, confirm, release = async () => {}) {
  await scope(dir, job);
  if (!/^czek\/[\w-]+$/.test(job.branch) || path.dirname(job.dir) === job.dir || !path.relative(job.dir, dir).startsWith('..')) throw new Error('path');
  const look = async () => {
    const { items, hidden, more } = await list(dir, job);
    return { files: items.length + hidden, more, tip: (await git(job.dir, ['rev-parse', 'HEAD'])).trim() };
  };
  const before = await look();
  if (!await confirm('removeTree', [job.dir, job.branch, before.files + (before.more ? '+' : '')].join('\n'))) throw new Error('cancelled');
  await scope(dir, job);
  if (JSON.stringify(await look()) !== JSON.stringify(before)) throw new Error('moved');
  await release();
  try {
    await unlinkLinks(job.dir);
    await git(dir, ['worktree', 'remove', '--force', '--', job.dir], true);
  } catch (e) { throw new Error(e.message === 'busy' ? 'busy' : 'locked'); }
  // Nothing was committed there: the branch only points to the starting commit. Otherwise it stays with the agent's commits.
  const kept = before.tip !== job.base;
  if (!kept) await git(dir, ['branch', '-D', '--', job.branch], true).catch(() => {});
  return { ok: true, kept };
}
module.exports = { list, preview, take, remove };
