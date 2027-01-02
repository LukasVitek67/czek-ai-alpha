// Kopie stavu uživatele + sestavená appka skrytě, s CDP. Skutečný profil se jen ČTE (kopíruje do dočasné
// složky), nic se do něj nezapisuje. Spustí appku a čeká; ovládání přes test/app-cdp.js nebo z testu.
//   node test/app-replica.js            → vypíše REPLICA {...} a běží, dokud se neukončí (Ctrl+C / kill)
// Kopíruje: settings.json + Local State (klíč k šifrovaným klíčům, stejný Windows účet), omniroute/
// (data OmniRoute), Partitions/opencode (localStorage webu OpenCode), auth.json + opencode.db OpenCode.
'use strict';
const fs = require('fs');
const http = require('http');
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
/** Port, o který se nepoperou dva testy spuštěné ve stejnou chvíli (pevný 4419 je 31. 12. 2026 spojil s cizím OpenCode a okno zůstalo prázdné). */
const ownPort = (from) => { if (!Number.isInteger(from)) throw new Error('ownPort(číslo): bez něj appka spadne na port 4096, kde běží czek-ai uživatele'); return freePort(from + (process.pid % 900) * 3); };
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
  // IT 78 (focus #1 soudu IT 77): fakeOmni = fake OmniRoute profil – replika nekopíruje reálná data
  // (settings.json s klíči, omniroute/, Partitions) → OmniRoute startuje čerstvý bez poskytovatelů,
  // závod nemá kandidáty, 0 skutečných volání na modely, label bloku deterministický (jen pendingAsks).
  // Instalaci OmniRoute podstrčíme přes ZDARMA_OMNIROUTE_ROOT (jinak by appka 6 min instalovala).
  const fakeOmni = !!o.fakeOmni;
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
  let catalog = null; // IT 87: naplní se při seedCatalog (fakeOmni), vrací se v rep.catalog
  if (!fakeOmni) {
    for (const f of ['settings.json', 'Local State', 'usage.json', 'usage-projects.json']) cp(path.join(REAL_UD, f), path.join(ud, f));
    if (o.omniroute !== false) cp(path.join(REAL_UD, 'omniroute'), path.join(ud, 'omniroute'));
    if (o.uiState !== false) cp(path.join(REAL_UD, 'Partitions', 'opencode'), path.join(ud, 'Partitions', 'opencode'));
  } else {
    // Fake profil: vypne všechny vestavěné providery. registry.providers() vrací celý katalog PROVIDERS
    // a `enabled` je výchozně true → i s prázdným settings.json by se syncнули bezklíčoví poskytovatelé
    // (kilo, ovh, llm7…) a závod/i generátor titulků by volaly reální modely (smoke IT 78: zdarma-low → 429).
    // Vypnutím katalog zůstane prázdný → 0 skutečných volání, deterministický label bloku (jen pendingAsks).
    const { PROVIDERS } = require('../src/providers');
    const st = { providers: Object.fromEntries(PROVIDERS.map((p) => [p.id, { enabled: false }])) };
    // IT 79: lastCwd = testovací projekt → ocCwd() appky je temp adresář (ne ~/Documents) → refetch
    // SSE (/question?directory=ocCwd()) najde žádost v téže instanci, jako kdyby ji položil uživatel.
    if (o.lastCwd) st.lastCwd = o.lastCwd;
    // IT 87 (focus #1 soudu IT 86): seedCatalog = deterministický katalog pro fakeOmni. Custom provider
    // s pevným seznamem modelů (registry.listModels vrací `models` bez sítě → usable hned) + lokální HTTP
    // server pro OmniRoute (probe /models → katalog, chat completions → canned odpověď). Vestavěné providery
    // zůstávají vypnuté → 0 reálných volání; katalog → sync do OmniRoute → disková cache pluginu → warm
    // 2. start deterministický (app-models-restart/app-blank bez driftu počtu položek podle zdraví providerů).
    if (o.seedCatalog) {
      // Parallel UI fixtures must never answer one another's model requests.
      const port = freePort(31000 + (process.pid % 12000));
      // IT 92: jména modelů MUSTÍ odpovídat sondě výběru modelu (src/main.js OC_PICKER_PROBE_JS:
      // /Tier ·|modelů|auto\/|Select model|Flash|GLM|Default model|Big Pickle/i) – picker tlačítko zobrazí id
      // modelu, 'fake-a/b/c' neodpovídají ničemu → picker=0 i na zdravé stránce → větev hlídače „bez výběru"
      // (60 s) přeruší fázi 2 testu dřív než renderácké auto (45 s). 'GLM-…' sonda chytne (/GLM/i).
      const MODELS = ['GLM-fake-a', 'GLM-fake-b', 'GLM-fake-c'];
      catalog = { port, url: `http://127.0.0.1:${port}`, models: MODELS, calls: { models: 0, chat: 0, other: 0 }, srv: null, close() {} };
      const srv = http.createServer((req, res) => {
        let pathname = '/';
        try { pathname = new URL(req.url, 'http://127.0.0.1').pathname; } catch {}
        const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
        if (req.method === 'GET' && /\/(v1\/)?models\/?$/.test(pathname)) {
          catalog.calls.models++;
          send(200, { object: 'list', data: MODELS.map((id) => ({ id, object: 'model' })) });
        } else if (req.method === 'POST' && /\/(v1\/)?(chat\/)?completions\/?$/.test(pathname)) {
          catalog.calls.chat++;
          send(200, { id: 'chatcmpl-fake', object: 'chat.completion', created: Math.floor(Date.now() / 1000), model: MODELS[0],
            choices: [{ index: 0, message: { role: 'assistant', content: o.fakeReply || 'fake-ok' }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 } });
        } else {
          catalog.calls.other++;
          send(404, { error: { message: 'not found' } });
        }
      });
      srv.on('error', (e) => { catalog.err = e.message; });
      srv.listen(port, '127.0.0.1'); // bind asynchronní; appka startuje o secs později (launch)
      catalog.close = () => { try { srv.close(); } catch {} };
      catalog.srv = srv;
      st.customProviders = [{ id: 'fake', name: 'Fake local', baseUrl: catalog.url, models: MODELS.join(' '), key: 'fake' }];
    }
    fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify(st));
  }
  const ocData = path.join(x('data'), 'opencode');
  fs.mkdirSync(ocData, { recursive: true });
  // fakeOmni nemá co kopírovat z oprávnění (auth.json, relace) – žádné skutečné pověření, jen fake provider.
  const ocFiles = fakeOmni ? [] : ['auth.json', ...(o.sessions !== false ? ['opencode.db', 'opencode.db-wal', 'opencode.db-shm'] : [])];
  for (const f of ocFiles) cp(path.join(REAL_OC_DATA, f), path.join(ocData, f));
  // OpenCode konfiguraci napíše appka sama (do dočasného XDG_CONFIG_HOME)
  const ocPort = o.ocPort || Number(process.env.REPLICA_OC_PORT) || ownPort(44100); // 4096 = stejný původ jako u uživatele → jeho localStorage webu OpenCode platí
  // Port CDP: první volný od 9341. Po násilně ukončeném běhu zůstává port „LISTENING“ pod neexistujícím PID
  // (zásuvku zdědil potomek) a Electron se na něj nepřipojí → test pak čeká na okno, které nevidí (15. 11. 2×).
  const cdpPort = o.cdpPort || Number(process.env.REPLICA_CDP_PORT) || ownPort(39300);
  const env = {
    ...process.env,
    ZDARMA_USER_DATA: ud, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: path.join(base, 'data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'),
    ZDARMA_OC_PORT: String(ocPort), ZDARMA_HIDDEN: '1',
  };
  // Replika kopíruje jen DATA OmniRoute (omniroute/), ne jeho instalaci (omniroute-app/). Bez toho by appka
  // OmniRoute v dočasném profilu nenašla a 6 min ho instalovala → okno OpenCode naběhne pozdě a test spadne na
  // „window did not appear“ / timeout. Podstrčíme existující instalaci přes ZDARMA_OMNIROUTE_ROOT (když je).
  if ((fakeOmni || o.omniroute !== false) && !env.ZDARMA_OMNIROUTE_ROOT) {
    const installed = path.join(REAL_UD, 'omniroute-app', 'node_modules', 'omniroute');
    if (fs.existsSync(path.join(installed, 'bin', 'omniroute.mjs'))) env.ZDARMA_OMNIROUTE_ROOT = installed;
  }
  delete env.OPENCODE_CONFIG_DIR;
  return { base, ud, env, ocPort, cdpPort, skipped, catalog };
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

/** Počká, až složka v OpenCode zná modely OmniRoute. Okno se otevře dřív, než OmniRoute naběhne, a otevřenou složku pak obnoví
 *  hlídač appky; zkušební složku nehlídá nikdo, proto se tu obnovuje stejně (src/ocWatch.js). */
async function waitForModel(url, dir, seconds = 180) {
  const { heal } = require('../src/ocWatch');
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise((r) => setTimeout(r, 3000))) if ((await heal(url, dir, 'opencode-omniroute', { tries: 1 })).ok) return true;
  return false;
}

module.exports = { makeReplica, launch, freePort, ownPort, killTree, waitForModel };

if (require.main === module) {
  const rep = makeReplica();
  const child = launch(rep);
  console.log('REPLICA ' + JSON.stringify({ base: rep.base, ocPort: rep.ocPort, cdpPort: rep.cdpPort, pid: child.pid }));
  child.on('exit', (c) => { console.log('app exited', c); process.exit(0); });
}
