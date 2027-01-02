'use strict';
// Spouští `opencode serve` na pozadí (bez konzolového okna). Server zároveň servíruje
// grafické rozhraní OpenCode, které Zdarma zobrazí ve vlastním okně.
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { opened } = require('./ocGet');

const IS_WIN = process.platform === 'win32';
const EXE = IS_WIN ? 'opencode.exe' : 'opencode';

// Složky, kam czek-ai OpenCode a Git Bash sama nainstaluje, když chybí (src/installer.js); nastaví je main.js.
let localDir = null;
let localGitDir = null;
const setLocalDir = (d) => { localDir = d; };
const setLocalGitDir = (d) => { localGitDir = d; };

function findOpencode() {
  const cands = [
    process.env.OPENCODE_BIN,
    IS_WIN && process.env.APPDATA && path.join(process.env.APPDATA, 'npm', 'node_modules', 'opencode-ai', 'bin', EXE),
    path.join(os.homedir(), '.opencode', 'bin', EXE), // oficiální instalační skript
    ...String(process.env.PATH || '').split(path.delimiter).map((d) => { const x = d.replace(/^"|"$/g, ''); return x && path.join(x, EXE); }),
    localDir && path.join(localDir, EXE), // vlastní instalace czek-ai (jen když jiná není)
  ].filter(Boolean);
  return cands.find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }) || null;
}

// Git Bash pro nástroj „bash“ v OpenCode. Bez proměnné SHELL (Zdarma spuštěná z plochy) OpenCode na
// Windows vezme PowerShell a modely, učené na bashi, v něm zápasí s uvozovkami (živý záznam 8. 11.:
// „PowerShell is mangling the quotes in my node -e command“, několik kroků navíc).
function findGitBash() {
  if (!IS_WIN) return null;
  const pf = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')];
  const cands = [
    process.env.OPENCODE_GIT_BASH_PATH,
    ...String(process.env.PATH || '').split(path.delimiter).map((d) => d.replace(/^"|"$/g, '')).filter((d) => d && fs.existsSync(path.join(d, 'git.exe'))).map((d) => path.join(d, '..', 'bin', 'bash.exe')),
    ...pf.filter(Boolean).map((d) => path.join(d, 'Git', 'bin', 'bash.exe')),
  ].filter(Boolean);
  if (process.env.ZDARMA_IGNORE_SYSTEM_GIT) cands.length = 0; // test: chovat se jako PC bez Gitu
  if (localGitDir) cands.push(path.join(localGitDir, 'bin', 'bash.exe'));
  return cands.map((p) => path.resolve(p)).find((p) => { try { return fs.statSync(p).size > 0; } catch { return false; } }) || null;
}

function serveEnv(base = process.env) {
  const env = { ...base };
  if (IS_WIN && !env.SHELL) { const b = findGitBash(); if (b) env.SHELL = b; }
  if (env.XDG_DATA_HOME && !env.OPENCODE_DATA_DIR) env.OPENCODE_DATA_DIR = path.join(env.XDG_DATA_HOME, 'opencode');
  return env;
}

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

async function isOpencodeAt(port) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1500) });
    return r.ok && /<title>OpenCode<\/title>/i.test(await r.text());
  } catch { return false; }
}

/**
 * Odpovídá server i na dotazy, nejen na úvodní stránku? OpenCode načte globální nastavení jednou, při prvním dotazu, a výsledek si
 * pamatuje do konce. Když ten dotaz někdo zruší (stránka se zrovna načítá znovu), zapamatuje si „přerušeno“ a na všechno už vrací 499:
 * prázdné okno, žádné modely (25. 12. 2026, test/oc-poison.js). Tenhle dotaz se proto neruší, jen se přestane čekat.
 * @returns {Promise<number>} stav HTTP, 0 = nedostupný, -1 = ještě neodpověděl
 */
const serverStatus = (port, ms = 20000) => Promise.race([
  fetch(`http://127.0.0.1:${port}/global/config`).then(async (r) => { await r.arrayBuffer(); return r.status; }, () => 0),
  new Promise((r) => { setTimeout(r, ms, -1).unref?.(); }),
]);
const canBind = (port) => new Promise((ok) => { const s = net.createServer(); s.once('error', () => ok(false)); s.listen(port, '127.0.0.1', () => s.close(() => ok(true))); });

class Poisoned extends Error {}
class OpencodeServer {
  constructor() { this.child = null; this.port = null; this.log = []; this.home = null; this.lastRestart = null; this.nextRestart = null; }

  get url() { return this.port ? `http://127.0.0.1:${this.port}/` : null; }

  /** Běží v některém projektu agent? (stav relací přes API serveru) */
  async busy() {
    if (!this.port) return false;
    const base = `http://127.0.0.1:${this.port}`;
    // bez rušení: zrušený dotaz může serveru pokazit nastavení (serverStatus); 499 = server nefunguje, ne že agent pracuje
    const get = async (p) => { const r = await Promise.race([fetch(base + p), new Promise((_, no) => { setTimeout(no, 3000, new Error('timeout')).unref?.(); })]); if (r.status === 499) throw new Poisoned(); return r.json(); };
    try {
      // server spuštěný appkou: jen složky otevřené od jeho startu; cizí běžící server: všechny projekty z historie
      const projects = this.child ? [...opened].map((worktree) => ({ worktree })) : await get('/project');
      // IT 43: kořenový worktree ('/' a kořeny disků Windows) z dotazu vynecháme – GET
      // /session/status?directory=/ na serveru instanci s directory=/ VYTVOŘÍ a rozběhne její
      // bootstrap (sken celého filesystemu, 1–2 jádra CPU), který blokuje vydávání dokumentů →
      // obnova okna si tím svůj vlastní zásah zhoršila (živý záznam IT 42: run-1 fulllog
      // 12:18:56.005, 7 ms po frozen verdictu; deterministicky test/oc-busy-root.js). Agent v '/'
      // neběží – root URL vždy nasměruje na projekt (IT 35) – a výchozí instanci (cwd) dotaz
      // bez directory pořád pokryje.
      const isRootDir = (d) => d === '/' || /^[A-Za-z]:[\\/]?$/i.test(d);
      const dirs = [undefined, ...(Array.isArray(projects) ? projects.map((p) => p.worktree).filter((d) => d && !isRootDir(d) && (!this.allowDir || this.allowDir(d))) : [])]; // nepovolená složka se dotazem neotevře (folderTrust.js)
      for (const d of dirs) {
        const st = await get('/session/status' + (d ? `?directory=${encodeURIComponent(d)}` : ''));
        if (Object.values(st || {}).some((s) => s && s.type && s.type !== 'idle')) return true;
      }
      return false;
    } catch (e) { return !(e instanceof Poisoned); } // radši počkat, než shodit rozdělanou práci
  }

  /** Spustí server (nebo vrátí běžící). Vyhodí chybu s pochopitelnou zprávou. */
  async start(preferredPort = 4096, cwd = os.homedir(), attempt = 1) {
    this.cwd = cwd;
    if (this.child && this.port && await isOpencodeAt(this.port)) return this.url;
    const bin = findOpencode();
    if (!bin) throw new Error('OpenCode není nainstalovaný. Nainstaluj ho příkazem: npm i -g opencode-ai');
    let port = preferredPort;
    if (await isOpencodeAt(port) && await serverStatus(port) !== 499) { this.port = port; return this.url; } // už běží (třeba z dřívějška)
    if (!(await canBind(port))) port = await freePort();
    this.log = [];
    const child = spawn(bin, ['serve', '--port', String(port), '--hostname', '127.0.0.1', ...(this.extraArgs || [])], {
      cwd: fs.existsSync(cwd) ? cwd : os.homedir(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: serveEnv(),
    });
    const keep = (d) => { this.log.push(String(d)); if (this.log.length > 200) this.log.shift(); try { this.onOutput?.(d); } catch {} };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('exit', () => { if (this.child === child) { this.child = null; this.port = null; } });
    this.child = child; opened.clear();
    this.port = port;
    for (const t0 = Date.now(); Date.now() - t0 < 60000;) { // až 60 s (první start si stahuje balíčky poskytovatelů)
      if (await isOpencodeAt(port)) {
        if (await serverStatus(port) === 499 && attempt < 4) { this.stop(); await new Promise((r) => setTimeout(r, 500)); return this.start(port, cwd, attempt + 1); }
        this.home = port; return this.url;
      }
      if (!this.child) break;
      await new Promise((r) => setTimeout(r, Date.now() - t0 < 10000 ? 100 : 500)); // náš dotaz má být první
    }
    const tail = this.log.join('').slice(-600);
    this.stop();
    // databázi chvíli drží jiný (končící) OpenCode – 27. 11. to shodilo start na „database is locked“ → zkusit znovu
    if (attempt < 4 && /database is locked/i.test(tail)) { await new Promise((r) => setTimeout(r, 3000)); return this.start(preferredPort, cwd, attempt + 1); }
    throw new Error(`OpenCode server se nespustil.${tail ? '\n' + tail : ''}`);
  }

  stop() {
    const c = this.child;
    this.child = null;
    this.port = null;
    if (!c || c.exitCode != null) return;
    try {
      if (IS_WIN) execFileSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      else c.kill();
    } catch {}
  }

  /**
   * Restart na stejném portu: okno má podle adresy uložený stav (rozepsaný text, motiv, výběr modelu). Dva rychle po sobě jdou za
   * sebou a další čekající se spojí. Dřív se překryly (25. 12. 2026): druhý už neznal port, vzal 4096 a první server zůstal viset.
   */
  restart() {
    if (this.nextRestart) return this.nextRestart;
    const run = async () => {
      this.nextRestart = null;
      const p = this.home || this.port || 4096;
      this.stop();
      for (let i = 0; i < 25; i++) { await new Promise((r) => setTimeout(r, i ? 250 : 400)); if (await canBind(p)) break; } // končící server drží port i pár sekund
      return this.start(p, this.cwd);
    };
    const mine = (this.lastRestart || Promise.resolve()).catch(() => {}).then(run);
    this.nextRestart = this.lastRestart = mine;
    return mine;
  }
}

module.exports = { OpencodeServer, serverStatus, findOpencode, isOpencodeAt, findGitBash, serveEnv, setLocalDir, setLocalGitDir };
