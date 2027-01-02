'use strict';

const fs = require('node:fs/promises');
const { existsSync } = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { randomBytes } = require('node:crypto');
const net = require('node:net');
const { download } = require('./releaseUpdate');

const run = promisify(execFile);
const PROVIDER = 'czek-local';
const KEY_ENV = 'CZEK_STRATA_LOCAL_KEY';
const CONTROL = '0.1.100', OLDER = ['0.1.85']; // dřív nainstalovaná verze funguje dál, dokud si uživatel nevezme novou
const RELEASE = {
  name: `strata-control-${CONTROL}-windows-x86_64.zip`,
  url: `https://github.com/Niko1221/Strata/releases/download/v0.2.48/strata-control-${CONTROL}-windows-x86_64.zip`,
  size: 64521326,
  sha256: '88fe52816d5f88399b0f6284516d57ca2cbd69f98b9beac4f87d1d81e05424e2',
};

const BUILDS = {
  'qwen4-35b-a3b': ['Compact', 'Balanced', 'Ultra', 'UD-Q4_K_XL'],
  qwen36: ['UD-Q4_K_XL', 'UD-Q6_K_XL', 'Q8_0'],
};
const PRESET = 'Czek AI';
const DEFAULTS = { family: 'qwen4-35b-a3b', build: 'Compact', context: 16384, parallel: 1, vision: 'off', kv: 'int8', tune: 'skip' };

function options(input = {}) {
  const valid = (value, list, fallback) => list.includes(value) ? value : fallback;
  const family = valid(input.family, Object.keys(BUILDS), DEFAULTS.family);
  return {
    family,
    build: valid(input.build, BUILDS[family], BUILDS[family][0]),
    context: valid(Number(input.context), [4096, 8192, 16384, 32768, 65536, 131072], DEFAULTS.context),
    parallel: valid(Number(input.parallel), [1, 2, 4, 8], DEFAULTS.parallel),
    vision: valid(input.vision, ['off', 'gpu', 'cpu'], DEFAULTS.vision),
    kv: valid(input.kv, ['int8', 'q4_0'], DEFAULTS.kv),
    tune: valid(input.tune, ['skip', 'quick', 'thorough'], DEFAULTS.tune),
  };
}

async function freePort() {
  const server = net.createServer();
  const address = await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address()));
  });
  await new Promise((resolve) => server.close(resolve));
  return address.port;
}

function createLocalStrata(data, { fetchFn = fetch, execute = run, installArchive = download, platform = process.platform, arch = process.arch } = {}) {
  const root = () => path.join(data(), 'local-ai', 'strata');
  const active = () => [CONTROL, ...OLDER].find((v) => existsSync(path.join(root(), v, 'strata.py'))) || CONTROL, control = () => path.join(root(), active());
  const stateFile = () => path.join(root(), 'connection.json');
  const python = (dir) => path.join(dir, 'python', 'python.exe');
  const entry = (dir) => path.join(dir, 'strata.py');
  const supported = platform === 'win32' && arch === 'x64';
  const installed = () => existsSync(python(control())) && existsSync(entry(control()));
  let busy = null;
  let saved;
  let checkedPlan;

  async function connection() {
    if (!saved) {
      try { saved = JSON.parse(await fs.readFile(stateFile(), 'utf8')); } catch { saved = {}; }
    }
    return saved;
  }

  async function persist(value) {
    await fs.mkdir(root(), { recursive: true });
    const temp = stateFile() + '.tmp';
    await fs.writeFile(temp, JSON.stringify(value), { mode: 0o600 });
    await fs.rename(temp, stateFile());
    saved = value;
  }

  function runStrata(dir, args, key, timeout) {
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(STRATA_|PYTHON|CZEK_STRATA_)/i.test(k)));
    const home = path.join(root(), 'profile');
    Object.assign(env, {
      APPDATA: home, LOCALAPPDATA: home, STRATA_HOME: home,
      STRATA_PROFILE_DIR: path.join(home, 'profiles'), STRATA_RUNTIME_DIR: path.join(home, 'runtime'),
      STRATA_SETTINGS_FILE: path.join(home, 'settings.json'),
      PYTHONNOUSERSITE: '1', PYTHONUTF8: '1',
      [KEY_ENV]: key || '',
    });
    return execute(python(dir), [entry(dir), ...args], { cwd: dir, env, windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024 });
  }

  async function renameSafe(from, to) {
    for (let wait = 100, end = Date.now() + 10000; ; ) {
      try { await fs.rename(from, to); return; } catch (e) {
        if (!/^(EPERM|EACCES|EBUSY)$/.test(e.code) || Date.now() + wait > end) throw e;
        await new Promise((r) => setTimeout(r, wait));
        wait = Math.min(wait * 1.5, 1000);
      }
    }
  }

  async function install() {
    if (!supported) throw new Error('Strata extension currently requires Windows x64.');
    if (installed() && active() === CONTROL) return;
    if (existsSync(path.join(root(), CONTROL))) throw new Error('The Strata control directory is incomplete.');
    await fs.mkdir(root(), { recursive: true });
    const archive = await installArchive(RELEASE, root());
    const stage = await fs.mkdtemp(path.join(root(), 'install-'));
    try {
      // The archive is pinned by SHA-256. Extract only into a new app-owned directory.
      await execute('tar.exe', ['-xf', archive, '-C', stage], { windowsHide: true, timeout: 120000 });
      const { stdout } = await runStrata(stage, ['--version'], null, 30000);
      if (!stdout.includes(CONTROL)) throw new Error('The installed Strata control version does not match.');
      await renameSafe(stage, path.join(root(), CONTROL));
    } finally { await fs.rm(stage, { recursive: true, force: true }).catch(() => {}); }
  }

  function argumentsFor(o, port) {
    return ['launch', '--family', o.family, '--model', o.build, '--context', String(o.context),
      '--vision', o.vision, '--parallel', String(o.parallel), '--kv', o.kv, '--tune', o.tune,
      '--access', 'local', '--port', String(port), '--data-dir', path.join(root(), 'models'),
      '--api-key-env', KEY_ENV, '--output', 'json'];
  }

  async function json(args, key, timeout) {
    let output;
    try {
      output = (await runStrata(control(), args, key, timeout)).stdout;
    } catch (e) {
      output = e.stdout;
      if (!output) throw new Error(e.killed ? 'Strata took too long to respond.' : 'Strata did not finish. Check hardware support and available storage.');
    }
    const result = String(output).split(/\r?\n/).reverse().map(line => {
      try { return JSON.parse(line); } catch { return null; }
    }).find(item => item && typeof item.ok === 'boolean');
    const msg = String(result?.error?.message || 'Strata returned an unexpected response.');
    if (!result?.ok) throw new Error(key ? msg.replaceAll(key, '[redacted]') : msg);
    return result;
  }

  async function modelAt({ port, key }) {
    if (!Number.isInteger(port) || port < 1024 || port > 65535 || !/^[a-f0-9]{64}$/.test(key || '')) return null;
    try {
      const r = await fetchFn(`http://127.0.0.1:${port}/v1/models`, {
        headers: { authorization: `Bearer ${key}` }, redirect: 'error', signal: AbortSignal.timeout(2000),
      });
      if (!r.ok) return null;
      const model = (await r.json()).data?.[0]?.id;
      return typeof model === 'string' && model.length > 0 && model.length <= 160 ? model : null;
    } catch { return null; }
  }

  async function plan(input) {
    if (!installed()) throw new Error('Install the Strata extension first.');
    const current = await connection();
    const o = options(input);
    const key = current.key || randomBytes(32).toString('hex');
    const port = current.port || await freePort();
    const result = await json([...argumentsFor(o, port), '--plan'], key, 120000);
    const warnings = result.plan.warnings || [];
    const blocked = warnings.some(s => /not offered|won't run|will not run|cannot run|not supported|may not start/i.test(s));
    const storage = result.plan.download || {};
    const estimated = storage.gb ? `About ${storage.gb} GB of model files${storage.engine_missing ? ', plus the Strata engine' : ''}.` : 'Model files are already available.';
    checkedPlan = { o, key, port, plan: { blocked, warnings, estimated } };
    return checkedPlan.plan;
  }

  async function start(input) {
    const o = options(input);
    if (!checkedPlan || JSON.stringify(o) !== JSON.stringify(checkedPlan.o)) throw new Error('Check hardware and download size first.');
    const p = checkedPlan;
    if (p.plan.blocked) throw new Error(p.plan.warnings.join(' '));
    const current = await connection();
    if (await modelAt(current)) {
      if (JSON.stringify(o) !== JSON.stringify(current.options)) throw new Error('Stop the running model before changing its settings.');
      return current;
    }
    // Persist the launch identity first so Stop and recovery still work after an interrupted start.
    await persist({ ...current, port: p.port, key: p.key });
    await json([...argumentsFor(o, p.port), '--save-preset', PRESET, '--yes', '--no-tui'], p.key, 6 * 3600000);
    let id = null;
    for (let attempt = 0; attempt < 20 && !id; attempt++) {
      id = await modelAt(p);
      if (!id) await new Promise(resolve => setTimeout(resolve, 500));
    }
    if (!id) throw new Error('Strata started but did not expose a model on its local endpoint.');
    const value = { port: p.port, key: p.key, id, options: o };
    await persist(value);
    return value;
  }

  async function stop() {
    const current = await connection();
    if (!current.port) return;
    const state = await json(['launch', '--status', '--preset', PRESET, '--output', 'json'], current.key, 30000);
    if (!state.running?.length) return;
    const r = await json(['launch', '--stop', '--preset', PRESET, '--output', 'json'], current.key, 45000);
    if (await modelAt(current)) throw new Error('Strata is still running.');
    return r;
  }

  async function status() {
    const value = await connection();
    return { supported, installed: installed(), phase: busy, running: !!(await modelAt(value)), model: value.id || null,
      options: value.options || DEFAULTS, builds: BUILDS, version: active(), update: installed() && active() !== CONTROL ? CONTROL : null };
  }

  async function provider() {
    const value = await connection();
    if (!installed() || !value.options || !value.id || !/^[a-f0-9]{64}$/.test(value.key || '') ||
        !Number.isInteger(value.port) || value.port < 1024 || value.port > 65535) return null;
    return {
      key: value.key,
      config: {
        name: 'Local AI', npm: '@ai-sdk/openai-compatible',
        options: { baseURL: `http://127.0.0.1:${value.port}/v1`, apiKey: `{env:${KEY_ENV}}`, timeout: 15 * 60000 },
        models: { [value.id]: { name: `Qwen ${value.options.family === 'qwen36' ? '3.6' : '4'} 35B · Strata`,
          tool_call: true, attachment: value.options.vision !== 'off',
          modalities: { input: value.options.vision === 'off' ? ['text'] : ['text', 'image'], output: ['text'] },
          limit: { context: value.options.context, output: Math.min(8192, Math.floor(value.options.context / 4)) } } },
      },
    };
  }

  const actions = { install, plan, start, stop };
  async function operation(op, input) {
    if (op === 'status') return status();
    if (!Object.hasOwn(actions, op)) throw new Error('Unknown Strata operation.');
    if (busy) throw new Error('A Strata operation is already in progress.');
    busy = op;
    let payload;
    try { payload = await actions[op](input); } finally { busy = null; }
    return { ...await status(), ...(op === 'plan' ? { plan: payload } : {}) };
  }
  return { status, operation, provider };
}

module.exports = { createLocalStrata, PROVIDER, KEY_ENV };
