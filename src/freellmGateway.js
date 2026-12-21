'use strict';
// Background lifecycle manager for the optional FreeLLMAPI desktop gateway (127.0.0.1:31415).
// Only stops a child process that czek-ai itself spawned; never kills an externally started instance.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const DEFAULT_PORT = 31415;
let child = null;
let childExe = null;

function candidatePaths({ userData = '', appPath = '', resourcesPath = process.resourcesPath || '' } = {}) {
  const list = [];
  if (process.env.CZEK_FREELLM_BIN) list.push(process.env.CZEK_FREELLM_BIN);
  if (userData) list.push(path.join(userData, 'gateway', 'FreeLLMAPI.exe'));
  if (appPath) list.push(path.join(appPath, 'gateway', 'FreeLLMAPI.exe'));
  if (resourcesPath) list.push(path.join(resourcesPath, 'gateway', 'FreeLLMAPI.exe'));
  return list;
}

function findBinary(opts = {}) {
  for (const p of candidatePaths(opts)) {
    try {
      if (p && fs.existsSync(p) && fs.statSync(p).isFile()) return p;
    } catch {}
  }
  return null;
}

async function isRunning(port = DEFAULT_PORT, timeoutMs = 450) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/v1/models`, {
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
    });
    return r.status === 200 || r.status === 401;
  } catch {
    return false;
  }
}

async function status(opts = {}) {
  const port = opts.port || DEFAULT_PORT;
  const exe = findBinary(opts);
  const running = opts.offline ? false : await isRunning(port, opts.timeoutMs || 450);
  return { installed: !!exe, exe, running, managed: !!child, port };
}

async function start(opts = {}) {
  const port = opts.port || DEFAULT_PORT;
  const log = typeof opts.log === 'function' ? opts.log : () => {};
  const exe = findBinary(opts);
  if (await isRunning(port, opts.timeoutMs || 450)) {
    return { started: false, alreadyRunning: true, ready: true, exe, managed: !!child };
  }
  if (!exe) {
    return { started: false, missing: true, ready: false, exe: null, managed: false };
  }
  if (!child) {
    try {
      const p = spawn(exe, opts.args || [], {
        cwd: path.dirname(exe),
        detached: false,
        stdio: 'ignore',
        windowsHide: true,
        env: { ...process.env, ...(opts.env || {}) },
      });
      child = p;
      childExe = exe;
      p.once('exit', (code, signal) => {
        log(`[freellm] gateway exited (code=${code}, signal=${signal || ''})`);
        if (child === p) { child = null; childExe = null; }
      });
      p.once('error', (err) => {
        log(`[freellm] gateway spawn error: ${err.message}`);
        if (child === p) { child = null; childExe = null; }
      });
      p.unref?.();
      log(`[freellm] started background gateway: ${exe}`);
    } catch (e) {
      log(`[freellm] failed to start gateway: ${e.message}`);
      return { started: false, error: e.message, ready: false, exe, managed: false };
    }
  }
  const deadline = Date.now() + (opts.waitMs ?? 8000);
  let ready = false;
  while (Date.now() < deadline) {
    if (await isRunning(port, 450)) { ready = true; break; }
    if (!child) break;
    await new Promise((r) => setTimeout(r, 350));
  }
  return { started: true, ready, exe: childExe || exe, managed: !!child };
}

function stop(log = () => {}) {
  const p = child;
  if (!p) return false;
  child = null;
  childExe = null;
  try {
    p.kill();
    log('[freellm] stopped managed gateway');
    return true;
  } catch (e) {
    log(`[freellm] stop failed: ${e.message}`);
    return false;
  }
}

module.exports = { DEFAULT_PORT, candidatePaths, findBinary, isRunning, status, start, stop };
