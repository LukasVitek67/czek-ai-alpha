'use strict';
// REA (morluto/rea, MIT; skill reverse-engineer-anything): zpětná analýza aplikací, webů a binárek. Balíček rea-agents chce
// Node.js ^22.23.4 || ^24.22.1 || >=26.12.1 a za běhu to kontroluje (jinak „REA requires Node.js …“). Systémový Node 24.12
// nestačí, proto czek-ai: (1) najde vhodný Node, nebo stáhne přenosný 24.22.1 (ověřený součet, src/installer.js),
// (2) nainstaluje rea-agents do <data>/tools/rea (npm --prefix, žádné -g), (3) dá agentovi do PATH příkaz `rea`,
// který si sám zajistí (1) a (2) při prvním použití (přes proxy czek-ai, /czek/rea/ensure) a pak spustí REA správným Node.
// Nic se nestahuje, dokud agent `rea` poprvé nezavolá (~350 MB).
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const VERSION = '7.0.0';
const dirOf = (data) => path.join(data, 'tools', 'rea');
const binDirOf = (data) => path.join(data, 'tools', 'rea-bin');
const scriptOf = (data) => path.join(dirOf(data), 'node_modules', 'rea-agents', 'scripts', 'rea.mjs');
const installedVersion = (data) => { try { return JSON.parse(fs.readFileSync(path.join(dirOf(data), 'node_modules', 'rea-agents', 'package.json'), 'utf8')).version; } catch { return null; } };
const ready = (data) => fs.existsSync(scriptOf(data)) && installedVersion(data) === VERSION;

/** Splňuje verze Node požadavek REA (^22.23.4 || ^24.22.1 || >=26.12.1)? */
function nodeOk(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(v || ''));
  if (!m) return false;
  const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ge = (x, y, z) => b > y || (b === y && c >= z) || false;
  if (a === 22) return ge(0, 23, 4);
  if (a === 24) return ge(0, 22, 1);
  if (a >= 26) return a > 26 || ge(0, 12, 1);
  return false;
}
const nodeVersion = (exe) => { try { return spawnSync(exe, ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 15000 }).stdout?.trim() || ''; } catch { return ''; } };
/** Vhodný Node: ZDARMA_REA_NODE, systémový `node`, přenosný z czek-ai (nodeLocalDir). → cesta nebo null */
function findNode(nodeLocalDir) {
  const portable = nodeLocalDir ? [path.join(nodeLocalDir, 'node.exe'), path.join(nodeLocalDir, 'bin', 'node')] : [];
  for (const c of [process.env.ZDARMA_REA_NODE, ...portable, 'node']) {
    if (!c) continue;
    if (c !== 'node' && !fs.existsSync(c)) continue;
    if (nodeOk(nodeVersion(c))) return c;
  }
  return null;
}

const SHIM = `'use strict';
// Příkaz \`rea\` v czek-ai: zajistí Node (>= 24.22.1) a balíček rea-agents (první použití stáhne ~350 MB) a spustí REA.
const { spawn } = require('child_process');
const base = process.env.CZEK_REA_URL;
if (!base) { console.error('rea: spuštěno mimo czek-ai (chybí CZEK_REA_URL). Ručně: npx rea-agents (potřebuje Node.js >= 24.22.1).'); process.exit(2); }
fetch(base + '/ensure?wait=80').then((r) => r.json()).then((j) => {
  if (j.state === 'error') { console.error('rea: instalace selhala: ' + j.msg); process.exit(1); }
  if (j.state !== 'ready') { console.error('rea: czek-ai právě instaluje REA (' + j.msg + '). První instalace trvá pár minut. Zavolej stejný příkaz znovu za ~1 minutu; mezitím dělej něco jiného.'); process.exit(75); }
  const c = spawn(j.node, [j.script, ...process.argv.slice(2)], { stdio: 'inherit', windowsHide: true });
  c.on('exit', (code, sig) => process.exit(code ?? (sig ? 1 : 0)));
}).catch((e) => { console.error('rea: czek-ai neodpovídá (' + e.message + ')'); process.exit(1); });
`;

/** Složka s příkazem rea (rea.cmd pro Windows/cmd, rea pro sh/Git Bash) a shim.cjs. Přepisuje se při každém startu. */
function writeShim(data) {
  const d = binDirOf(data);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'shim.cjs'), SHIM);
  fs.writeFileSync(path.join(d, 'rea.cmd'), '@echo off\r\nnode "%~dp0shim.cjs" %*\r\n');
  const sh = path.join(d, 'rea');
  fs.writeFileSync(sh, '#!/bin/sh\nexec node "$(dirname "$0")/shim.cjs" "$@"\n');
  try { fs.chmodSync(sh, 0o755); } catch {}
  return d;
}
/** PATH procesu appky (dědí ho server OpenCode a jeho bash) dostane složku s příkazem rea. */
function applyEnv(data, env = process.env) {
  const d = writeShim(data);
  const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
  const parts = String(env[key] || '').split(path.delimiter);
  if (!parts.includes(d)) env[key] = [d, ...parts.filter(Boolean)].join(path.delimiter);
  return d;
}

/**
 * Správce instalace. deps: { dataDir, nodeLocalDir, installNode({dir}), npmCliFor(node), log }
 * ensure({waitMs}) → { state: 'ready'|'installing'|'error', msg, node?, script? }; instalace běží jednou, na pozadí.
 */
function createManager(deps) {
  let job = null; let state = ready(deps.dataDir) ? 'ready' : 'idle'; let msg = ''; let node = null;
  const log = deps.log || (() => {});
  async function run() {
    msg = 'hledám Node.js';
    node = findNode(deps.nodeLocalDir());
    if (!node) {
      msg = 'stahuji Node.js 24.22.1 (~30 MB)';
      log('[rea]', msg);
      node = await deps.installNode({ dir: deps.nodeLocalDir(), onProgress: () => {} });
    }
    if (!ready(deps.dataDir)) {
      const npmCli = deps.npmCliFor(node);
      if (!npmCli) throw new Error('k Node.js se nenašel npm');
      msg = 'stahuji balíček rea-agents (~350 MB)';
      log('[rea]', msg);
      const dir = dirOf(deps.dataDir);
      fs.mkdirSync(dir, { recursive: true });
      await new Promise((resolve, reject) => {
        const env = { ...process.env, PATH: path.dirname(node) + path.delimiter + (process.env.PATH || '') };
        const p = spawn(node, [npmCli, 'install', `rea-agents@${VERSION}`, '--prefix', dir, '--no-audit', '--no-fund', '--loglevel=error'], { cwd: dir, windowsHide: true, env, stdio: ['ignore', 'ignore', 'pipe'] });
        let err = ''; p.stderr.on('data', (c) => { err += c; });
        const t = setTimeout(() => { try { p.kill(); } catch {} }, 20 * 60000);
        p.on('error', (e) => { clearTimeout(t); reject(e); });
        p.on('exit', (code) => { clearTimeout(t); code === 0 ? resolve() : reject(new Error('npm install selhal: ' + err.slice(-400))); });
      });
    }
    const v = spawnSync(node, [scriptOf(deps.dataDir), '--version'], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
    if (v.status !== 0) throw new Error('REA se nespustilo: ' + String(v.stderr || v.stdout || v.error).slice(0, 300));
    state = 'ready'; msg = '';
    log('[rea]', 'připraveno', String(v.stdout).trim().slice(0, 40));
  }
  return {
    status: () => ({ state, msg }),
    async ensure({ waitMs = 0 } = {}) {
      if (state === 'ready' && ready(deps.dataDir)) {
        node = node || findNode(deps.nodeLocalDir());
        if (node) return { state: 'ready', node, script: scriptOf(deps.dataDir) };
        state = 'idle';
      }
      if (!job) {
        state = 'installing';
        job = run().catch((e) => { state = 'error'; msg = e.message; log('[rea] selhalo:', e.message); }).finally(() => { job = null; if (state === 'installing') state = 'idle'; });
      }
      if (waitMs > 0) {
        let timer;
        try {
          const timeout = new Promise((resolve) => { timer = setTimeout(resolve, waitMs); });
          await Promise.race([job, timeout]);
        } finally {
          clearTimeout(timer);
        }
      }
      if (state === 'ready') return { state: 'ready', node, script: scriptOf(deps.dataDir) };
      if (state === 'error') { const m = msg; if (!job) { state = 'idle'; msg = ''; } return { state: 'error', msg: m }; }
      return { state: 'installing', msg };
    },
  };
}

module.exports = { VERSION, nodeOk, findNode, ready, scriptOf, dirOf, binDirOf, writeShim, applyEnv, createManager, SHIM };
