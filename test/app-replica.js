// Kopie stavu uživatele + sestavená appka skrytě, s CDP. Skutečný profil se jen ČTE (kopíruje do dočasné
// složky), nic se do něj nezapisuje. Spustí appku a čeká; ovládání přes test/app-cdp.js nebo z testu.
//   node test/app-replica.js            → vypíše REPLICA {...} a běží, dokud se neukončí (Ctrl+C / kill)
// Kopíruje: settings.json + Local State (klíč k šifrovaným klíčům, stejný Windows účet), omniroute/
// (data OmniRoute), Partitions/opencode (localStorage webu OpenCode), auth.json + opencode.db OpenCode.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const root = path.join(__dirname, '..');
// profil appky: Windows %APPDATA%\czek-ai, Linux $XDG_CONFIG_HOME|~/.config/czek-ai (Electron userData); dřív jen APPDATA →
// na Linuxu TypeError už při načtení (app-ui.js 6. 12.)
const REAL_UD = path.join(process.env.APPDATA || process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'czek-ai');
const REAL_OC_DATA = path.join(os.homedir(), '.local', 'share', 'opencode');

/** První port od `from`, na kterém nic neposlouchá (synchronně). Windows: netstat; Linux/macOS: ss – dřív jen
 *  netstat → na Linuxu selhával a vždy vracel `from`, takže sirotek držel 9341 a test na něm visel (IT 22 dluh). */
function freePort(from) {
  const busy = new Set();
  if (process.platform === 'win32') {
    let out = '';
    try { out = require('child_process').execFileSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8', windowsHide: true }); } catch { return from; }
    for (const m of out.matchAll(/:(\d+)\s+\S+\s+LISTENING/g)) busy.add(Number(m[1]));
  } else {
    let out = '';
    try { out = require('child_process').execFileSync('ss', ['-tlnH'], { encoding: 'utf8' }); } catch { return from; }
    for (const line of out.split('\n')) { const m = (line.trim().split(/\s+/)[3] || '').match(/:(\d+)$/); if (m) busy.add(Number(m[1])); }
  }
  let p = from;
  while (busy.has(p)) p++;
  return p;
}

/** Zabít appku i celý její strom (OpenCode, OmniRoute, GPU/zygote). Windows: taskkill /T; jinde kill(-pid) celé
 *  procesní skupiny (launch spawnuje detached) – jinak sirotci zdědí CDP socket a drží port i po testu (IT 22). */
function killTree(child) {
  try {
    if (process.platform === 'win32') { try { require('child_process').execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} }
    else { try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch {} } }
  } catch {}
}

function makeReplica(o = {}) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-replica-')));
  const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const ud = x('userdata');
  // po souborech: zamčený soubor (běžící appka uživatele drží Partitions, OmniRoute) se přeskočí, ne celé kopírování
  const skipped = [];
  const cp = (from, to) => {
    let st;
    try { st = fs.statSync(from); } catch { return; }
    if (st.isDirectory()) {
      fs.mkdirSync(to, { recursive: true });
      for (const n of fs.readdirSync(from)) cp(path.join(from, n), path.join(to, n));
      return;
    }
    try { fs.copyFileSync(from, to); } catch { skipped.push(from); }
  };
  for (const f of ['settings.json', 'Local State', 'usage.json', 'usage-projects.json']) cp(path.join(REAL_UD, f), path.join(ud, f));
  if (o.omniroute !== false) cp(path.join(REAL_UD, 'omniroute'), path.join(ud, 'omniroute'));
  if (o.uiState !== false) cp(path.join(REAL_UD, 'Partitions', 'opencode'), path.join(ud, 'Partitions', 'opencode'));
  const ocData = path.join(x('data'), 'opencode');
  fs.mkdirSync(ocData, { recursive: true });
  for (const f of ['auth.json', ...(o.sessions !== false ? ['opencode.db', 'opencode.db-wal', 'opencode.db-shm'] : [])]) cp(path.join(REAL_OC_DATA, f), path.join(ocData, f));
  // OpenCode konfiguraci napíše appka sama (do dočasného XDG_CONFIG_HOME)
  const ocPort = o.ocPort || Number(process.env.REPLICA_OC_PORT) || 4419; // 4096 = stejný původ jako u uživatele → jeho localStorage webu OpenCode platí
  // Port CDP: první volný od 9341. Po násilně ukončeném běhu zůstává port „LISTENING“ pod neexistujícím PID
  // (zásuvku zdědil potomek) a Electron se na něj nepřipojí → test pak čeká na okno, které nevidí (15. 11. 2×).
  const cdpPort = o.cdpPort || Number(process.env.REPLICA_CDP_PORT) || freePort(9341);
  const env = {
    ...process.env,
    ZDARMA_USER_DATA: ud, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: path.join(base, 'data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'),
    ZDARMA_OC_PORT: String(ocPort), ZDARMA_HIDDEN: '1',
  };
  // Replika kopíruje jen DATA OmniRoute (omniroute/), ne jeho instalaci (omniroute-app/). Bez toho by appka
  // OmniRoute v dočasném profilu nenašla a 6 min ho instalovala → okno OpenCode naběhne pozdě a test spadne na
  // „window did not appear“ / timeout. Podstrčíme existující instalaci přes ZDARMA_OMNIROUTE_ROOT (když je).
  if (o.omniroute !== false && !env.ZDARMA_OMNIROUTE_ROOT) {
    const installed = path.join(REAL_UD, 'omniroute-app', 'node_modules', 'omniroute');
    if (fs.existsSync(path.join(installed, 'bin', 'omniroute.mjs'))) env.ZDARMA_OMNIROUTE_ROOT = installed;
  }
  delete env.OPENCODE_CONFIG_DIR;
  return { base, ud, env, ocPort, cdpPort, skipped };
}

function launch(rep, exe = process.env.APP_EXE || path.join(root, 'dist', 'win-unpacked', 'czek-ai.exe'), opts = {}) {
  const fromSrc = !fs.existsSync(exe);
  const bin = fromSrc ? require('electron') : exe;
  const args = [...(fromSrc ? ['.'] : []), `--remote-debugging-port=${rep.cdpPort}`];
  // opts.log: stdout/stderr main procesu do souboru v rep.base (dřív stdio:'ignore' → pád/záloha mainu nikde
  // nevidno, IT 25 dluh). child.logPath říká, kde je log; childExit zapisuje pád do logu.
  let logFd;
  let stdio = 'ignore';
  if (opts.log) {
    logFd = fs.openSync(path.join(rep.base, opts.log), 'a');
    stdio = ['ignore', logFd, logFd];
  }
  // detached: vlastní procesní skupina, ať killTree() umí kill(-pid) na Linuxu/macOS zabít celý strom (vzor IT 12/14)
  const child = spawn(bin, fromSrc ? require('./electron-args').srcArgs(args) : args, { cwd: root, env: rep.env, windowsHide: true, stdio, detached: process.platform !== 'win32' });
  child.logPath = opts.log ? path.join(rep.base, opts.log) : null;
  if (logFd) child.on('exit', (code, signal) => { try { fs.writeSync(logFd, `\n[app exited code=${code} signal=${signal} @ ${new Date().toISOString()}]\n`); fs.closeSync(logFd); } catch {} });
  return child;
}

module.exports = { makeReplica, launch, freePort, killTree };

if (require.main === module) {
  const rep = makeReplica();
  const child = launch(rep);
  console.log('REPLICA ' + JSON.stringify({ base: rep.base, ocPort: rep.ocPort, cdpPort: rep.cdpPort, pid: child.pid }));
  child.on('exit', (c) => { console.log('app exited', c); process.exit(0); });
}
