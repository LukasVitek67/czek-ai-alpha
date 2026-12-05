'use strict';
// agent-browser (vercel-labs/agent-browser, Apache-2.0): prohlížeč pro agenta – otevřít stránku, proklikat, snímek
// v přesné velikosti (set viewport 390 844, set device "iPhone 14"), chyby v konzoli, reduced motion. Uživatel 27. 11.:
// „projdi repa vercel-labs, implementuj užitečné“. czek-ai ho sama nainstaluje do svých dat (npm do složky, žádné -g)
// a agentovi (server OpenCode dědí prostředí appky) dá do PATH nativní binárku + cestu k Chromu/Edge v systému, takže
// `agent-browser install` (stažení dalšího Chromu) není potřeba.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const VERSION = '0.45.0';
const PLATFORM_PKG = { 'win32-x64': 'cli-win32-x64-msvc', 'linux-x64': 'cli-linux-x64-gnu', 'darwin-arm64': 'cli-darwin-arm64', 'darwin-x64': 'cli-darwin-x64' };

const dirOf = (dataDir) => path.join(dataDir, 'tools', 'agent-browser');
function binDir(dataDir) {
  const pkg = PLATFORM_PKG[`${process.platform}-${process.arch}`];
  return pkg ? path.join(dirOf(dataDir), 'node_modules', '@agent-browser', pkg, 'bin') : null;
}
function binPath(dataDir) {
  const d = binDir(dataDir);
  return d ? path.join(d, process.platform === 'win32' ? 'agent-browser.exe' : 'agent-browser') : null;
}
function installedVersion(dataDir) {
  try { return JSON.parse(fs.readFileSync(path.join(dirOf(dataDir), 'node_modules', 'agent-browser', 'package.json'), 'utf8')).version; } catch { return null; }
}
const ready = (dataDir) => { const b = binPath(dataDir); return !!(b && fs.existsSync(b) && installedVersion(dataDir) === VERSION); };

/** Chrome / Edge v systému (agent-browser ho použije místo stahování vlastního). */
function systemBrowser() {
  const env = process.env;
  const c = process.platform === 'win32'
    ? [path.join(env.ProgramFiles || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(env.ProgramFiles || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe')]
    : process.platform === 'darwin'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
      : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium', '/usr/bin/microsoft-edge'];
  return c.find((p) => { try { return p && fs.statSync(p).isFile(); } catch { return false; } }) || null;
}

/** PATH + AGENT_BROWSER_EXECUTABLE_PATH pro proces appky (dědí ho server OpenCode a jeho bash). Složka může zatím chybět. */
function applyEnv(dataDir, env = process.env) {
  const d = binDir(dataDir);
  if (!d) return false;
  const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
  const parts = String(env[key] || '').split(path.delimiter);
  if (!parts.includes(d)) env[key] = [d, ...parts.filter(Boolean)].join(path.delimiter);
  const br = systemBrowser();
  if (br && !env.AGENT_BROWSER_EXECUTABLE_PATH) env.AGENT_BROWSER_EXECUTABLE_PATH = br;
  // Skill agent-browser začíná `agent-browser skills get core`. Nativní binárka (ta je v PATH) si složku skills hledá
  // vedle npm wrapperu nebo v ~/.agent-browser; odsud ji nenajde → „Skills directory not found“ a agent to zkoušel
  // dokola až do stropu (A/B běh E 5. 12.: 10× za sebou). Návody (core, electron, dogfood…) jsou v balíčku agent-browser ve skill-data.
  if (!env.AGENT_BROWSER_SKILLS_DIR) env.AGENT_BROWSER_SKILLS_DIR = path.join(dirOf(dataDir), 'node_modules', 'agent-browser', 'skill-data');
  return true;
}

/** Instalace do <data>/tools/agent-browser (npm --prefix, žádné -g). → { ok, skipped?, error?, ms } */
function install(dataDir, { node, npmCli, log = () => {}, timeoutMs = 240000 } = {}) {
  if (ready(dataDir)) return Promise.resolve({ ok: true, skipped: true });
  if (!node || !npmCli || !binDir(dataDir)) return Promise.resolve({ ok: false, error: 'chybí Node/npm nebo nepodporovaná platforma' });
  const dir = dirOf(dataDir);
  fs.mkdirSync(dir, { recursive: true });
  const t0 = Date.now();
  return new Promise((resolve) => {
    const p = spawn(node, [npmCli, 'install', `agent-browser@${VERSION}`, '--prefix', dir, '--no-audit', '--no-fund', '--loglevel=error'], { cwd: dir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    p.stderr.on('data', (c) => { err += c; });
    const t = setTimeout(() => { try { p.kill(); } catch {} }, timeoutMs);
    p.on('close', (code) => {
      clearTimeout(t);
      const ok = code === 0 && ready(dataDir);
      log('[agent-browser]', ok ? `nainstalován ${VERSION} za ${Math.round((Date.now() - t0) / 1000)} s` : `instalace selhala (${code}): ${err.trim().split('\n').pop() || ''}`);
      resolve({ ok, error: ok ? '' : err.trim().slice(-300), ms: Date.now() - t0 });
    });
    p.on('error', (e) => { clearTimeout(t); resolve({ ok: false, error: e.message }); });
  });
}

module.exports = { VERSION, dirOf, binDir, binPath, ready, systemBrowser, applyEnv, install };
