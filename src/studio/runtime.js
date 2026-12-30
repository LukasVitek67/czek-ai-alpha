'use strict';

// Official portable server + web client. Nothing runs or downloads during normal czek-ai startup.
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');

const VERSION = '0.1.18';
const builds = {
  'win32-x64': [197721282, 'beb0551cc980ea54c04901d3f4266510efa307d27b03fd7f8048a7a41784d26e'],
  'win32-arm64': [169243865, '693bcf25cdf7d3f2ca878502598c78e4ce07a031e600dcc65b7628e1868a39db'],
  'linux-x64': [197752910, 'f0e117ca1fd9319a6161db432f99db7f51ef26d59e1efdb5dd3001eab97f75b2'],
  'linux-arm64': [181999740, '2ca70437fa3e5ab01db0c9f97a8d4a8e9cd5f774815522816536f1ba6ed09bb5'],
  'darwin-arm64': [163611226, '87f84d2fcce6ddc3bada3373bb32fac216892310a6b7e8891f6f2cbe4090f26d'],
};
function release(platform = process.platform, arch = process.arch) {
  const key = platform + '-' + arch;
  if (!builds[key]) return null;
  const [size, hash] = builds[key], name = 't3-' + VERSION + '-' + key;
  const file = name + (platform === 'win32' ? '.zip' : '.tar.gz');
  return { name, file, hash, size, version: VERSION, exe: platform === 'win32' ? 't3.exe' : 't3',
    url: 'https://github.com/pingdotgg/t3code/releases/download/v' + VERSION + '/' + file };
}

function installed(root, build = release()) {
  if (!build) return null;
  const dir = path.join(root, build.name);
  try {
    const bin = path.join(dir, build.exe);
    if (fs.readFileSync(path.join(dir, '.czek-release'), 'utf8') === build.hash &&
        fs.statSync(bin).isFile() && fs.statSync(path.join(dir, 'client', 'index.html')).isFile()) return bin;
  } catch {}
  return null;
}

async function verifiedCopy(stream, file, build, signal, report) {
  let total = 0, last = -1;
  const sha = crypto.createHash('sha256');
  const meter = new Transform({
    transform(chunk, enc, next) {
      total += chunk.length;
      if (total > build.size) return next(new Error('integrity'));
      sha.update(chunk);
      const pct = Math.floor(total * 100 / build.size);
      if (last !== pct) { last = pct; report(pct); }
      next(null, chunk);
    },
  });
  await pipeline(stream, meter, fs.createWriteStream(file, { flags: 'wx', mode: 0o600 }), { signal });
  if (total !== build.size || sha.digest('hex') !== build.hash) throw new Error('integrity');
}

async function prepare(root, { archive, signal, report }) {
  const build = release();
  if (!build) throw new Error('platform');
  const ready = installed(root);
  if (ready) return ready;
  await fsp.mkdir(root, { recursive: true, mode: 0o700 });
  const stage = await fsp.mkdtemp(path.join(root, '.fetch-'));
  try {
    const file = path.join(stage, build.file);
    let stream;
    if (archive) stream = fs.createReadStream(archive);
    else {
      if (process.env.ZDARMA_HIDDEN || process.env.ZDARMA_SKIP_NET) throw new Error('offline');
      const r = await fetch(build.url, { signal: AbortSignal.any([signal, AbortSignal.timeout(900000)]) });
      if (!r.ok || !r.body) throw new Error('download');
      stream = r.body;
    }
    await verifiedCopy(stream, file, build, signal, n => report('download', n));
    signal.throwIfAborted();
    report('extract', 100);
    // Windows 10+ ships bsdtar with ZIP support. Never invoke a shell or scripts from the archive.
    const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : '/usr/bin/tar';
    try {
      await promisify(execFile)(tar, ['-xf', file, '-C', stage], { windowsHide: true, timeout: 240000, signal });
    } catch { throw new Error('extract'); }
    const dir = path.join(stage, build.name);
    await fsp.writeFile(path.join(dir, '.czek-release'), build.hash, { flag: 'wx' });
    if (!installed(stage)) throw new Error('extract');
    signal.throwIfAborted();
    const dest = path.join(root, build.name);
    // Keep an incomplete previous unpack for recovery. Never touch the profile or its projects.
    if (fs.existsSync(dest)) await fsp.rename(dest, dest + '.incomplete-' + crypto.randomUUID());
    await fsp.rename(dir, dest);
    return path.join(dest, build.exe);
  } finally {
    await fsp.rm(stage, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}
module.exports = { VERSION, release, installed, prepare, verifiedCopy };
