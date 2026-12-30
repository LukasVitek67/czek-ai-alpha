'use strict';

// T3 Code v0.1.18 desktop bootstrap + project API. See THIRD-PARTY-NOTICES.md.
const fs = require('node:fs/promises');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { randomUUID, randomBytes, createHmac, timingSafeEqual } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');
const { cleanEnv, killTree } = require('../agents/proc');
const { findGitBash } = require('../opencodeServer');
const { VERSION } = require('./runtime');

const host = '127.0.0.1';
const secret = () => randomBytes(32).toString('hex');
const key = p => process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p);
const isLoopback = origin => /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(origin);

function probePort(port) {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(port, host, () => {
      const actual = s.address().port;
      s.close(() => resolve(actual));
    });
  });
}
async function localPort(home) {
  // Retain the origin for the client's local drafts. Never attach to a port occupied by another process.
  const file = path.join(home, 'client-port');
  const previous = Number(await fs.readFile(file, 'utf8').catch(() => 0));
  if (Number.isInteger(previous) && previous > 1024 && previous <= 65535) {
    try { return await probePort(previous); } catch {}
  }
  const port = await probePort(0);
  await fs.writeFile(file, String(port));
  return port;
}

async function configure(home, oc, test = false) {
  if (!isLoopback(oc.origin) || !path.isAbsolute(oc.bin)) throw new Error('opencode');
  const dir = path.join(home, 'userdata'), file = path.join(dir, 'settings.json');
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const raw = await fs.readFile(file, 'utf8').catch(e => { if (e.code !== 'ENOENT') throw e; });
  let settings;
  try {
    settings = raw === undefined ? {
      defaultModelSelection: { instanceId: 'opencode', model: oc.model },
      defaultRuntimeMode: 'approval-required',
      providerInstances: {},
    } : JSON.parse(raw);
    const providers = settings.providerInstances ??= {};
    if (Array.isArray(settings) || Array.isArray(providers)) throw new Error('settings');
    const ocSettings = providers.opencode ??= { enabled: true, driver: 'opencode', displayName: 'czek-ai' };
    const config = ocSettings.config ??= {};
    // Only refresh our own local connection. Preserve edited instances, defaults and unrelated preferences.
    if (ocSettings.driver === 'opencode' && ocSettings.displayName === 'czek-ai' &&
        (!config.serverUrl || isLoopback(config.serverUrl)) && !config.serverPassword) {
      config.serverUrl = oc.origin;
      config.binaryPath = oc.bin;
    }
    if (test) {
      for (const driver of ['codex', 'claudeAgent', 'cursor', 'antigravity', 'copilot', 'pi', 'grok', 'kiro'])
        providers[driver] = { driver, enabled: false };
    }
  } catch { throw new Error('settings'); }
  const next = JSON.stringify(settings);
  if (raw !== next) {
    const tmp = file + '.' + randomUUID();
    await fs.writeFile(tmp, next, { flag: 'wx', mode: 0o600 });
    await fs.rename(tmp, file);
  }
}

function gitPathDir() {
  const bash = findGitBash();
  if (!bash) return '';
  for (const rel of ['../../cmd/git.exe', '../git.exe']) {
    const candidate = path.resolve(bash, rel);
    try { if (require('node:fs').statSync(candidate).isFile()) return path.dirname(candidate); } catch {}
  }
  return '';
}

function environment(home) {
  const hidden = !!process.env.ZDARMA_HIDDEN;
  // Never inherit keys injected inside czek-ai. Isolated tests must not discover real agents or their profiles.
  const env = hidden ? {} : cleanEnv();
  if (hidden) {
    for (const k of ['SystemRoot', 'ComSpec', 'TEMP', 'TMP', 'TMPDIR', 'WINDIR', 'PATHEXT', 'LANG'])
      if (process.env[k]) env[k] = process.env[k];
    Object.assign(env, { HOME: home, USERPROFILE: home, APPDATA: path.join(home, 'appdata'), LOCALAPPDATA: path.join(home, 'local'),
      PATH: process.platform === 'win32' ? path.join(env.SystemRoot, 'System32') + ';C:\\Program Files\\Git\\cmd' : '/usr/bin:/bin' });
    for (const k of ['CONFIG','DATA','CACHE','STATE']) env['XDG_' + k + '_HOME'] = path.join(home, k.toLowerCase());
  }
  const gitDir = gitPathDir();
  if (gitDir) {
    const pathKey = Object.keys(env).find(k => k.toLowerCase() === 'path') || 'PATH';
    const dirs = String(env[pathKey] || '').split(path.delimiter).filter(Boolean);
    if (!dirs.some(d => key(d) === key(gitDir))) env[pathKey] = [...dirs, gitDir].join(path.delimiter);
  }
  for (const k of Object.keys(env)) {
    if (/^(T3CODE_|OTEL_|ELECTRON_|VITE_DEV_SERVER_URL|NODE_OPTIONS|NODE_PATH|ZDARMA_|CZEK_|OPENCODE_SERVER_)/i.test(k)) delete env[k];
  }
  return { ...env, T3CODE_HOME: home, T3CODE_TELEMETRY_TIER: 'off', T3CODE_LAN: 'false' };
}

function validProof(secret, challenge, reply) {
  const expected = createHmac('sha256', secret).update('t3-desktop-readiness:' + challenge).digest('hex');
  const proof = Buffer.from(reply.trim());
  return proof.length === expected.length && timingSafeEqual(proof, Buffer.from(expected));
}

class StudioServer {
  constructor(home, onExit) {
    this.home = home;
    this.onExit = onExit;
    this.controller = new AbortController();
  }
  async start(bin, cwd, oc) {
    const { home } = this, { signal } = this.controller;
    await configure(home, oc, !!process.env.ZDARMA_HIDDEN);
    const port = await localPort(home);
    signal.throwIfAborted();
    this.origin = 'http://' + host + ':' + port;
    const token = secret(), readiness = secret();
    // Secrets travel once over the anonymous stdin pipe. No shell, query parameters, logs or argv tokens.
    const child = this.child = spawn(bin, ['start', '--bootstrap-fd', '0', '--auto-bootstrap-project-from-cwd', cwd], {
      cwd: home, env: environment(home), detached: process.platform !== 'win32', windowsHide: true,
      stdio: ['pipe', 'ignore', 'ignore'],
    });
    const lost = () => {
      if (child !== this.child) return;
      this.child = null;
      this.controller.abort(new Error('server'));
      this.onExit?.();
    };
    child.once('error', lost);
    child.once('exit', lost);
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify({ mode: 'desktop', noBrowser: true, host, port, t3Home: home,
      tailscaleServeEnabled: false, tailscaleServePort: 443, desktopBootstrapToken: token,
      desktopReadinessSecret: readiness, shellEnvironmentPrepared: true }) + '\n');
    const until = Date.now() + 90000;
    while (Date.now() < until) {
      await sleep(220, undefined, { signal });
      const challenge = secret();
      const res = await this.request('/.well-known/t3/desktop-readiness?challenge=' + challenge, undefined, 2300).catch(() => null);
      if (!res || res.status === 503) continue;
      if (!res.ok || !validProof(readiness, challenge, await res.text())) throw new Error('identity');
      const auth = await this.request('/api/auth/browser-session', { credential: token });
      const entry = auth.headers.get('set-cookie')?.split(';')[0];
      if (!auth.ok || !(await auth.json()).authenticated || !/^t3_session_\d+=[^;\s]+$/.test(entry)) throw new Error('auth');
      this.cookie = entry;
      const info = await this.json('/.well-known/t3/environment');
      if (info.serverVersion !== VERSION || info.orchestrationProtocolVersion !== 2 || !info.environmentId) throw new Error('version');
      this.envId = info.environmentId;
      return;
    }
    throw new Error('timeout');
  }
  async request(route, payload, ms = 15000) {
    const { signal } = this.controller;
    signal.throwIfAborted();
    const headers = { origin: this.origin, 'x-t3-orchestration-protocol': '2' };
    if (this.cookie) headers.cookie = this.cookie;
    if (payload) headers['content-type'] = 'application/json';
    return fetch(this.origin + route, {
      redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(ms)]), headers,
      ...(payload ? { method: 'POST', body: JSON.stringify(payload) } : {}),
    });
  }
  async json(route, payload) {
    const res = await this.request(route, payload);
    if (!res.ok) throw new Error('api');
    return res.json();
  }
  async browserSession(session) {
    const i = this.cookie.indexOf('=');
    await session.cookies.set({ url: this.origin, name: this.cookie.slice(0, i), value: this.cookie.slice(i + 1),
      path: '/', httpOnly: true, sameSite: 'lax' });
  }
  async projects() {
    return (await this.json('/api/projects')).projects.filter(p => !p.deletedAt && p.workspaceRoot);
  }
  async project(dir) {
    const previous = (await this.projects()).find(p => key(p.workspaceRoot) === key(dir));
    if (previous) return previous;
    return this.json('/api/projects/mutate', { type: 'project.create', commandId: randomUUID(), projectId: randomUUID(),
      workspaceRoot: dir, title: path.basename(dir), createWorkspaceRootIfMissing: false });
  }
  async threads() {
    const result = await this.json('/api/orchestration/shell');
    return result.threads.filter(t => !t.archivedAt && !t.deletedAt && !t.lineage?.parentThreadId)
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }
  url(id) { return this.origin + '/' + encodeURIComponent(this.envId) + '/' + encodeURIComponent(id); }
  stop() {
    this.controller.abort();
    const child = this.child;
    this.child = null;
    this.cookie = null;
    if (child) killTree(child);
  }
}
module.exports = { StudioServer, configure, validProof, localPort, environment, key };
