'use strict';

// Desktop editor. The renderer only supplies a relative path, never a project root.
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { git } = require('../worktrees');

const limit = 2 << 20;
const skip = /^(?:node_modules|\.git|\.svn|\.hg|\.next|\.nuxt|\.cache|\.turbo|\.venv|__pycache__|target|coverage|\.idea)$/i;
const hidden = /^(?:\.env(?:\..*)?|\.npmrc|\.pypirc|\.netrc|\.ssh|\.gnupg|\.aws|\.kube|\.docker|\.azure|\.config|\.git(?:modules|config|credentials)|\.git-credentials|authorized_keys|id_(?:rsa|ed25519|ecdsa|dsa)(?:\.pub)?|credentials(?:\..*)?|secrets?(?:\..*)?|.*\.(?:pem|pfx|p12|key|kdbx|keystore))$/i;
const binary = /\.(?:ico|png|jpe?g|gif|webp|mp[34]|mov|webm|wav|pdf|zip|gz|7z|woff2?|otf|ttf|eot|exe|dll|so|node|class|jar|sqlite\d?|db|bin|wasm|lockb)$/i;
const version = data => createHash('sha256').update(data).digest('hex');
const utf8 = new TextDecoder('utf-8', { fatal: true });
function safe(rel) {
  return typeof rel === 'string' && rel.length > 0 && rel.length <= 2048 &&
    !/[\\:\u0000-\u001f]/.test(rel) && rel.split('/').every(part => part && !/[. ]$/.test(part) &&
      !skip.test(part) && !hidden.test(part) && !/^(?:con|nul|prn|aux|com\d|lpt\d)(?:\.|$)/i.test(part));
}
async function resolve(dir, rel) {
  if (!safe(rel)) throw new Error('path');
  const root = await fs.realpath(dir);
  let file = root;
  for (const component of rel.split('/')) {
    file = path.join(file, component);
    const stat = await fs.lstat(file);
    if (stat.isSymbolicLink() || !(stat.isFile() || stat.isDirectory())) throw new Error('path');
  }
  if (path.relative(root, await fs.realpath(file)).split(path.sep).join('/') !== rel) throw new Error('path');
  return file;
}
async function stat(file) {
  try { return await fs.lstat(file); }
  catch (e) { if (e.code === 'ENOENT') return null; throw new Error('path'); }
}
async function destination(dir, rel, create = false, rootOnly = true) {
  if (!safe(rel) || rel.split('/').length > 40) throw new Error('path');
  const parent = rel.split('/');
  const name = parent.pop();
  let folder = await fs.realpath(dir);
  const parts = [];
  for (const part of parent) {
    parts.push(part);
    const child = path.join(folder, part);
    if (!await stat(child)) {
      if (!create) return null;
      await fs.mkdir(child);
    }
    folder = await resolve(dir, parts.join('/'));
    if (rootOnly && await stat(path.join(folder, '.git'))) throw new Error('path');
  }
  return path.join(folder, name);
}
async function create(dir, rel, folder = false, text = '', rootOnly = false) {
  if (!safe(rel) || rel.includes('\\') || /[<>"|?*]/.test(rel)) throw new Error('path');
  if (!folder && binary.test(rel)) throw new Error('binary');
  if (typeof text !== 'string' || Buffer.byteLength(text) > limit || text.includes('\0')) throw new Error('large');
  const file = await destination(dir, rel, true, rootOnly);
  if (await stat(file)) throw new Error('exists');
  try {
    if (folder) { await fs.mkdir(file); return { path: rel }; }
    const fd = await fs.open(file, 'wx');
    try { await fd.writeFile(text, 'utf8'); await fd.sync(); }
    finally { await fd.close(); }
    return { path: rel, version: version(text) };
  } catch (e) { throw new Error(e.code === 'EEXIST' ? 'exists' : 'write'); }
}
async function list(dir, rel = '') {
  const parent = rel === '' ? dir : await resolve(dir, rel);
  const items = (await fs.readdir(parent, { withFileTypes: true }))
    .filter(x => (x.isDirectory() || x.isFile()) && safe(x.name))
    .map(x => ({ name: x.name, path: (rel ? rel + '/' : '') + x.name, folder: x.isDirectory() }))
    .sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  return { items: items.slice(0, 1500), more: items.length > 1500 };
}
async function read(dir, rel) {
  const file = await resolve(dir, rel);
  const stat = await fs.stat(file);
  if (!stat.isFile() || stat.nlink !== 1) throw new Error('path');
  if (stat.size > limit) throw new Error('large');
  if (binary.test(rel)) throw new Error('binary');
  const bytes = await fs.readFile(file);
  const text = bytes.toString('utf8');
  if (bytes.includes(0) || !bytes.equals(Buffer.from(text))) throw new Error('binary');
  return { text, version: version(bytes) };
}
async function save(dir, request) {
  const { path: rel, text, version: old } = request;
  if (typeof text !== 'string' || Buffer.byteLength(text) > limit || text.includes('\0')) throw new Error('large');
  const file = await resolve(dir, rel);
  if ((await read(dir, rel)).version !== old) throw new Error('conflict');
  const temp = path.join(path.dirname(file), '.czek-' + randomUUID() + '.tmp');
  const mode = (await fs.stat(file)).mode & 0o777;
  const handle = await fs.open(temp, 'wx', mode);
  try {
    try { await handle.writeFile(text, 'utf8'); await handle.sync(); } finally { await handle.close(); }
    if ((await read(dir, rel)).version !== old) throw new Error('conflict');
    await fs.rename(temp, file);
  } catch (e) { await fs.unlink(temp).catch(() => {}); throw e; }
  return { version: version(text) };
}
async function paths(dir) {
  try {
    const raw = await git(dir, ['ls-files', '-co', '--exclude-standard', '-z', '--', '.']);
    return [...new Set(raw.split('\0').filter(safe))];
  } catch {
    const dirs = [''], files = [];
    for (let i = 0; i < Math.min(dirs.length, 800) && files.length < 20000; i++) {
      const { items } = await list(dir, dirs[i]).catch(() => ({ items: [] }));
      for (const item of items) (item.folder ? dirs : files).push(item.path);
    }
    return files;
  }
}
function score(name, query) {
  const path = name.toLowerCase(), base = path.slice(path.lastIndexOf('/') + 1);
  if (base === query) return -100;
  if (base.startsWith(query)) return 0;
  if (base.includes(query)) return 1;
  if (path.includes(query)) return 2;
  let last = -1, gap = 0;
  for (const letter of query) {
    const i = path.indexOf(letter, last + 1);
    if (i < 0) return Infinity;
    if (last !== -1) gap += i - last - 1;
    last = i;
  }
  return 3 + gap;
}
const PRIORITY = /^(?:[^/]+$|(?:src|lib|app|web|pkg|packages|client|server|api|core|tools|test|tests)\/)/i;
async function readSearchText(root, rel, dirCache) {
  if (!safe(rel) || binary.test(rel)) return null;
  const parts = rel.split('/');
  const leaf = parts.pop();
  let folder = root, prefix = '';
  for (const part of parts) {
    prefix = prefix ? prefix + '/' + part : part;
    let cached = dirCache.get(prefix);
    if (cached === undefined) {
      const next = path.join(folder, part);
      const st = await fs.lstat(next).catch(() => null);
      if (!st || st.isSymbolicLink() || !st.isDirectory()) { dirCache.set(prefix, null); return null; }
      const real = await fs.realpath(next).catch(() => null);
      if (!real || path.relative(root, real).split(path.sep).join('/') !== prefix) { dirCache.set(prefix, null); return null; }
      cached = real;
      dirCache.set(prefix, cached);
    }
    if (!cached) return null;
    folder = cached;
  }
  const file = path.join(folder, leaf);
  const st = await fs.lstat(file).catch(() => null);
  if (!st || st.isSymbolicLink() || !st.isFile() || st.nlink !== 1 || st.size > limit) return null;
  const bytes = await fs.readFile(file).catch(() => null);
  if (!bytes || bytes.includes(0)) return null;
  try { return utf8.decode(bytes); } catch { return null; }
}
async function search(dir, { query, content }, active = () => true) {
  if (typeof query !== 'string' || !query.trim() || query.length > 160) throw new Error('query');
  query = query.trim().toLowerCase();
  const names = await paths(dir);
  if (!content) {
    const matches = names.map(path => ({ path, rank: score(path, query) })).filter(x => isFinite(x.rank))
      .sort((a, b) => a.rank - b.rank || a.path.length - b.path.length);
    return { items: matches.slice(0, 150), more: matches.length > 150 };
  }
  const root = await fs.realpath(dir);
  const dirCache = new Map();
  // Search root and primary source/test folders before large docs/skills archives.
  const ordered = [
    ...names.filter(rel => !binary.test(rel) && PRIORITY.test(rel)),
    ...names.filter(rel => !binary.test(rel) && !PRIORITY.test(rel)),
  ];
  const items = [];
  let checked = 0, bytes = 0;
  const BATCH = 24, MAX_FILES = 6000, MAX_BYTES = 64 << 20;
  for (let offset = 0; offset < ordered.length; offset += BATCH) {
    if (!active()) throw new Error('cancelled');
    if (checked >= MAX_FILES || bytes > MAX_BYTES || items.length >= 150) return { items, more: true };
    const slice = ordered.slice(offset, Math.min(ordered.length, offset + BATCH, offset + (MAX_FILES - checked)));
    const texts = await Promise.all(slice.map(rel => readSearchText(root, rel, dirCache)));
    if (!active()) throw new Error('cancelled');
    for (let j = 0; j < slice.length; j++) {
      checked++;
      const text = texts[j];
      if (!text) continue;
      bytes += text.length;
      if (text.toLowerCase().includes(query)) {
        const lines = text.split(/\r?\n/);
        for (let i = 0; i < lines.length && items.length < 150; i++) {
          const index = lines[i].toLowerCase().indexOf(query);
          if (index >= 0) items.push({ path: slice[j], line: i + 1, match: lines[i].slice(Math.max(0, index - 60), index + 110).trim() });
        }
      }
      if (items.length >= 150 || bytes > MAX_BYTES) return { items, more: offset + j + 1 < ordered.length };
    }
  }
  return { items, more: false };
}
module.exports = { safe, resolve, list, read, save, create, search, version, stat, destination };
