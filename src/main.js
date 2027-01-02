'use strict';
for (const s of [process.stdout, process.stderr]) s?.on?.('error', (e) => { if (e?.code !== 'EPIPE') throw e; });
require('./agents/proc'); // první: zapamatuje si prostředí od systému, než do něj appka přidá klíče svých poskytovatelů
const trace = require('./trace'); // „Logovat úplně všechno“: musí být dřív než ostatní moduly, aby viděl i jejich soubory, programy a síť
const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, nativeTheme, Menu, session, Notification, powerMonitor } = require('electron');
trace.init(require('electron'));
// Webový most pro VS Code (src/webBridge.js): stejné obsluhy IPC jako okno OpenCode, volané přes HTTP s falešnou událostí.
const { BRIDGE_SENDER } = require('./webBridge');
const bridgeHandlers = new Map(); const bridgeSync = new Map();
{ const h = ipcMain.handle.bind(ipcMain); ipcMain.handle = (ch, fn) => { bridgeHandlers.set(ch, fn); return h(ch, fn); };
  const on = ipcMain.on.bind(ipcMain); ipcMain.on = (ch, fn) => { if (!bridgeSync.has(ch)) bridgeSync.set(ch, fn); return on(ch, fn); }; }
// eslint-disable-next-line no-use-before-define
function fromOcOrBridge(e) { return e?.sender === BRIDGE_SENDER || !!(ocWin && !ocWin.isDestroyed() && e?.sender === ocWin.webContents); }
const fs = require('fs');
const path = require('path');
const { ModelRegistry, Agent } = require('./agent');
const { PROVIDERS, scoreModel, chatUrlOf } = require('./providers');
const { streamChat } = require('./llm');
const { keyKind, keyVerdict } = require('./keyTest');
const { ocGet, opened: ocOpened } = require('./ocGet');
const horde = require('./horde');
const { createProxy, listen } = require('./proxy');
const opencode = require('./opencode');
const { formatLogLine } = require('./logFormat'); // IT 95: logLine bez double-space z prázdných argumentů (src/logFormat.js, test/log-format.js)
const ocWatch = require('./ocWatch');
const { OpencodeServer } = require('./opencodeServer');
const ocPatch = require('./ocPatch');
const { LOOK_CSS } = require('./ocLook');
const frame = require('./winFrame'); // okna bez horní lišty Windows
const { chatsScript } = require('./ocChats');
const { settingsScript } = require('./ocSettings');
const { setupScript, SETUP_CSS } = require('./setupGuide');
const { helpScript, HELP_CSS } = require('./ocHelp');
const { modelsScript, MODELS_CSS } = require('./ocModels');
const { patchCss, isMainStyle } = require('./ocCss');
const { isCzech, patchCzech, niceCommands } = require('./ocCzech');
const ocProviders = require('./ocProviders');
const { withReason } = require('./lastCall');
const { reloadDidntHelp: it32ReloadDidntHelp, healthyReset: it36HealthyReset, frozenConfirmed: it39FrozenConfirmed, frozenRecoverBlocked: it39FrozenRecoverBlocked, frozenVerdict: it41FrozenVerdict, agentBusy: it61AgentBusy, applyAskEvent: it62ApplyAskEvent, recoverProceeds: it67RecoverProceeds, rebuildPendingAsks: it68RebuildPendingAsks, blankRecover: it70BlankRecover, blockedTickLog: it72BlockedTickLog, busyLabel: it77BusyLabel, catalogWorthWaiting: it81CatalogWorthWaiting } = require('./blankRecovery'); // IT 33: rozhodnutí eskalace obnovy okna → src/blankRecovery.js (deterministicky testovatelné, test/blank-recovery.js); IT 36: healthyReset = kdy zahodit poslední obnovu; IT 39: frozenConfirmed/frozenRecoverBlocked = zmrazený renderer při načítání pod zátěží; IT 41: frozenVerdict = corroboration serverem před crashem zmrazeného rendereru; IT 61: agentBusy = signály „agent zrovna pracuje" před destruktivní obnovou; IT 62: applyAskEvent = nevyřízené žádosti modelu (question/permission); IT 67: recoverProceeds = čítač „picker chybí" resetuje jen když obnova proběhla; IT 68: rebuildPendingAsks = po reconnectu SSE množinu žádostí znovu načíst ze serveru místo slepého mazání; IT 70: blankRecover = práh 20 s větve „prázdná stránka" (stejný vzor jako IT 67); IT 72: blockedTickLog = logování zablokovaných pokusů max 1×/min s čítačem bloků (dřív každý tick = ~12 řádků/min); IT 77: busyLabel = label bloku s prioritou pendingAsks přes race (dřív race vyhrálo label → flake měření app-asks, focus #1 soudu IT 76); IT 81: catalogWorthWaiting = jest appropriate čekat na katalog OmniRoute (0 povolených poskytovatelů → katalog zůstane prázdný, focus #2 soudu IT 80)
// The preload initializes layout before the app mounts. // IT 47: jednorázový layout-fix reload s claimem před awaitem (race = 2× reload v 2. startu, IT 46); test/test/layout-fix-guard.js
const WIZARD = require('./wizard');
const { FullLog, collapseConsole } = require('./fullLog');
// Úplný log (src/fullLog.js). Vzniká po načtení nastavení; do té doby se nic nezapisuje.
let fullLog = null;
// Každá akce z oken appky (IPC): kanál, data, výsledek / chyba. Stejné opakované volání (dotazování po 3 s)
// se jen počítá a souhrn se zapíše jednou za 5 min – počet se neztratí.
{
  const lastArgs = new Map();
  const repeats = new Map();
  const PANEL_POLL = new Set(['tiers', 'usage', 'agents', 'setup', 'profile', 'get']);
  const SECRET_KEY = /^(key|apikey|api_key|token|secret|password|email)$/i;
  const redact = (v, depth = 0) => {
    if (depth > 4 || v == null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map((x) => redact(x, depth + 1));
    const out = {};
    for (const [k, val] of Object.entries(v)) out[k] = SECRET_KEY.test(k) && typeof val === 'string' && val.length ? '[REDACTED]' : redact(val, depth + 1);
    return out;
  };
  const argStr = (a) => { try { return JSON.stringify(a); } catch { return String(a); } };
  const ipcKey = (ch, args) => (ch === 'oc:panel' && typeof args?.[0] === 'string' ? `${ch}:${args[0]}` : ch);
  const note = (kind, ch, args) => {
    if (!fullLog) return false;
    const key = ipcKey(ch, args);
    const safe = redact(args);
    const s = argStr(safe);
    // Čtecí dotazy panelu (tiers, usage, agents…) se střídají na stejném kanálu oc:panel – deduplikuj po operaci,
    // jinak se každých pár sekund zapisují 55–180 kB JSONy (178 MB/den v logu 27. 12. 2026). Zápisy loguj vždy.
    const isPanelPoll = ch === 'oc:panel' && PANEL_POLL.has(args?.[0]);
    if (ch !== 'oc:panel' || isPanelPoll) {
      if (lastArgs.get(key) === s) { repeats.set(key, (repeats.get(key) || 0) + 1); return false; }
      lastArgs.set(key, s);
    }
    fullLog.write('app', kind, `Akce v appce: ${ch}`, { channel: ch, args: safe });
    return true;
  };
  setInterval(() => {
    if (!fullLog || !repeats.size) return;
    fullLog.write('app', 'ipc-repeats', 'Opakovaná stejná volání za posledních 5 min', Object.fromEntries(repeats));
    repeats.clear();
  }, 300000).unref?.();
  const h = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (ch, fn) => h(ch, async (e, ...args) => {
    const logged = note('ipc', ch, args), t0 = Date.now();
    try {
      const r = await fn(e, ...args);
      if (trace.on) trace.ipc(ch, redact(args), Date.now() - t0, redact(r));
      if (fullLog && (logged || r?.error)) fullLog.write('app', 'ipc-result', `Výsledek akce ${ch}`, { channel: ch, result: r });
      return r;
    } catch (err) {
      if (trace.on) trace.ipc(ch, redact(args), Date.now() - t0, undefined, err);
      if (fullLog) fullLog.write('app', 'ipc-error', `Akce ${ch} SELHALA: ${err?.message || err}`, { channel: ch, args, error: err?.stack || String(err) });
      throw err;
    }
  });
  const on = ipcMain.on.bind(ipcMain);
  ipcMain.on = (ch, fn) => on(ch, (e, ...args) => { note('ipc-send', ch, args); if (!trace.on) return fn(e, ...args); const t0 = Date.now(), r = fn(e, ...args); trace.ipc(ch, redact(args), Date.now() - t0, redact(e?.returnValue)); return r; });
}
// Okno OpenCode má vlastní relaci: úprava načítání (protocol.handle) se tak týká jen jeho, ne ostatních oken.
const OC_PARTITION = 'persist:opencode';
const tiers = require('./tiers');
const { Usage } = require('./usage');
const skills = require('./skills');
const { OmniRoute, find: findOmni, findNode, setLocal: setOmniLocal, isTestRow } = require('./omniroute');
const { createRaceProxy } = require('./race');
const { CallLog } = require('./callLog');
const { Monitor, alertText } = require('./monitor');
const { fetchAllBalances } = require('./billing');
// Úplný záznam volání modelů (src/callLog.js) – běží spolu s úplným logem; monitor (src/monitor.js) – vždy.
let callLog = null;
const monitor = new Monitor({ logDir: () => FULLLOG_DIR() }); // líně: testy mění profil až po načtení modulu
const I18N = require('./i18n');
const diag = require('./diagnostics');
const DIAG_DIR = () => path.join(DATA(), 'diagnostics');
let traceWrite = null; // záznam každého požadavku proxy (diagnostics/requests.jsonl)
// Živý záznam (proxy + kroky agenta v OpenCode) a plné zachycení požadavků/odpovědí – pro rozbor zvenku.
let liveW = null, fullW = null;
const LIVE_FILE = () => path.join(DIAG_DIR(), 'live.jsonl');
const FULL_FILE = () => path.join(DIAG_DIR(), 'full.jsonl');
const liveWrite = (r) => (liveW ||= diag.jsonlWriter(LIVE_FILE(), 20 * 1024 * 1024))(r);
const fullWrite = (r) => (fullW ||= diag.jsonlWriter(FULL_FILE(), 60 * 1024 * 1024))(r);
const { findOpencode, findGitBash, setLocalDir: setOcLocalDir, setLocalGitDir } = require('./opencodeServer');
const { installOpencode, installNode, installGit, installOmniroute, prepareClassCache, findClassCache, setClassCache, cpSyncBroken, classTar, NODE: PORTABLE_NODE } = require('./installer');

const VERSION = require('../package.json').version;
// `Zdarma.exe --proxy`: bez okna, jen lokální server pro OpenCode.
const HEADLESS = process.argv.includes('--proxy');
// Výchozí okno je OpenCode (proxy + server OpenCode na pozadí). `--classic` otevře původní chat Zdarmy.
// (`--opencode` zůstává kvůli starým zástupcům, dělá totéž co výchozí spuštění.)
const CLASSIC = process.argv.includes('--classic');

// Testy/harness mohou podstrčit vlastní profil, ať nesahají na skutečná data.
if (process.env.ZDARMA_USER_DATA) app.setPath('userData', process.env.ZDARMA_USER_DATA);
// Jazyk prohlížeče oken (data, „před 3 minutami“ v OpenCode) podle jazyka Zdarmy – musí být před startem.
try {
  const l = JSON.parse(require('fs').readFileSync(require('path').join(app.getPath('userData'), 'settings.json'), 'utf8')).lang;
  app.commandLine.appendSwitch('lang', l === 'cs' ? 'cs' : 'en-US');
} catch { app.commandLine.appendSwitch('lang','en-US'); }
if (process.env.ZDARMA_HIDDEN) {
  // okno mimo obrazovku musí dál kreslit, jinak screenshoty přes CDP visí
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  // Skrytá appka (testy) nesmí nic otevřít na obrazovce ani přepsat schránku: jen zapíše, co by udělala. Dialog se tváří jako zrušený.
  const would = (what, ret) => (...a) => { const x = a.find((v) => typeof v === 'string') ?? a.map((v) => v?.title || v?.message).find(Boolean) ?? ''; logLine('[test] místo ' + what + ':', x); return ret; };
  for (const k of ['openExternal', 'openPath']) shell[k] = would(k, Promise.resolve(''));
  shell.showItemInFolder = would('showItemInFolder');
  for (const k of ['showOpenDialog', 'showSaveDialog']) dialog[k] = would(k, Promise.resolve({ canceled: true, filePaths: [] }));
  dialog.showMessageBox = would('showMessageBox', Promise.resolve({ response: 0 })); dialog.showErrorBox = would('showErrorBox');
  const clip = require('electron').clipboard; let held = ''; clip.writeText = (t) => { held = String(t); logLine('[test] místo schránky:', `${held.length} znaků`); }; clip.readText = () => held;
}

const DATA = () => app.getPath('userData');
// Veřejný tierlist (src/publicTier.js): souhrn volání modelů na web, odtud odsunutí modelů, které jinde nefungují.
// Až za VERSION a DATA: dřív na začátku souboru → ReferenceError při načtení, appka nenastartovala (23. 11.).
const { PublicTier } = require('./publicTier');
const publicTier = new PublicTier({ dataDir: () => DATA(), version: VERSION, settings: () => settings, saveSettings: () => saveSettings(), getOmni: () => omni, log: (...a) => logLine(...a) });
let publicTierTimer = null;
/** Každých 10 min nové řádky volání z OmniRoute, každých 20 min odeslání + stažení souhrnu (server: max 4/h z instalace). */
function startPublicTier() {
  clearInterval(publicTierTimer);
  let n = 0;
  const tick = async () => {
    n++;
    if (omni?.ready) { try { publicTier.ingest(await omni.api('GET', '/api/usage/call-logs?limit=300')); } catch {} }
    if (n % 2 === 0) { await publicTier.flush(); await publicTier.pull(); }
  };
  publicTierTimer = setInterval(() => { tick().catch(() => {}); }, Number(process.env.ZDARMA_PUBLIC_TIER_MS) || 10 * 60000);
  publicTierTimer.unref?.();
  publicTier.pull().catch(() => {});
}

// Diagnostický log (pády oken, chyby načtení) – %APPDATA%\Zdarma\zdarma.log, max ~1 MB.
function logLine(...parts) {
  try {
    const f = path.join(DATA(), 'zdarma.log');
    try { if (fs.statSync(f).size > 1024 * 1024) fs.renameSync(f, f + '.old'); } catch {}
    const text = formatLogLine(parts); // IT 95: prázdný/nullish argument se vynechá (dřív join(' ') → dvě mezery v logu)
    fs.appendFileSync(f, `${new Date().toISOString()} ${text}\n`);
    if (fullLog) fullLog.write('app', 'log', text);
  } catch {}
}
function watchWindow(w, name) {
  const wc = w.webContents; trace.watch(w, name);
  let bootstrapCheck = null;
  const cancelBootstrap = () => {
    if (!bootstrapCheck) return;
    clearTimeout(bootstrapCheck.timer);
    bootstrapCheck = null;
  };
  if (name === 'opencode') {
    // Includes same-URL reloads and SPA navigation. Subframes do not own the chat.
    wc.on('did-start-navigation', (details, _url, _inPlace, isMainFrame) => {
      if (details?.isMainFrame ?? isMainFrame) cancelBootstrap();
    });
    wc.on('destroyed', cancelBootstrap);
  }
  const scheduleBootstrap = () => {
    const active = () => settings.ocAutoRecover !== false && !quitting && ocWin === w && !w.isDestroyed() && !wc.isDestroyed();
    if (!active() || bootstrapCheck) return;
    const url = wc.getURL();
    const check = {};
    bootstrapCheck = check;
    const isCurrent = () => active() && bootstrapCheck === check && wc.getURL() === url && !wc.isLoadingMainFrame();
    check.timer = setTimeout(async () => {
      try {
        if (isCurrent() && await ocProbeLen(wc) === 0 && isCurrent()) {
          await recoverBlank('bootstrap selhal', {
            isCurrent,
            confirmBlank: async () => await ocProbeLen(wc) === 0,
          });
        }
      } catch { /* window changed or renderer unavailable */ }
      finally { if (bootstrapCheck === check) bootstrapCheck = null; }
    }, 6000);
  };
  w.webContents.on('render-process-gone', (_e, d) => { logLine(`[${name}] renderer gone`, d); if (name === 'opencode') recoverOpencodeGone(d && d.reason); });
  w.webContents.on('did-fail-load', (_e, code, desc, url) => logLine(`[${name}] did-fail-load`, code, desc, url));
  w.webContents.on('preload-error', (_e, p, err) => logLine(`[${name}] preload-error`, p, err?.stack || String(err)));
  w.webContents.on('console-message', (e, level, message) => {
    const m = typeof e?.message === 'string' ? e.message : message;
    const lv = e?.level ?? level;
    if (collapseConsole(m) === 'repeat') return; // šum (ResizeObserver, powerPreference): jen počet v souhrnu
    if (process.env.ZDARMA_DEBUG || lv === 'error' || lv === 3) logLine(`[${name}] console(${lv})`, String(m).slice(0, 500));
    else if (fullLog) fullLog.write(name, 'console', `Konzole okna ${name} (${lv}): ${m}`, { level: lv, message: String(m), line: e?.lineNumber, source: e?.sourceId });
    if (name === 'opencode') recoverOpencode(m); // jednorázový reload okna po pádu markdown workeru
    // 27. 11.: po probuzení PC bez sítě „Failed to finish bootstrap instance“ → web zůstal bílý (uživatel: „neloaduje ui“)
    if (name === 'opencode' && /Failed to finish bootstrap instance/i.test(String(m))) scheduleBootstrap();
  });
  w.webContents.on('did-navigate', (_e, url) => { if (fullLog) fullLog.write(name, 'navigate', `Okno ${name} načetlo ${url}`, { url }); });
  w.webContents.on('did-navigate-in-page', (_e, url) => { if (fullLog) fullLog.write(name, 'navigate', `Okno ${name} přešlo na ${url}`, { url }); });
  w.on('unresponsive', () => { logLine(`[${name}] unresponsive`); if (name === 'opencode') ocHangSince = ocHangSince || Date.now(); });
  w.on('responsive', () => { if (name === 'opencode' && ocHangSince) { logLine(`[${name}] znovu reaguje po ${Math.round((Date.now() - ocHangSince) / 1000)} s`); ocHangSince = 0; } });
  if (process.env.ZDARMA_DEBUG) {
    for (const ev of ['did-start-loading', 'dom-ready', 'did-finish-load', 'did-stop-loading']) w.webContents.on(ev, () => logLine(`[${name}] ${ev}`, w.webContents.getURL().slice(-60)));
  }
}
// IT 29: záchyt chyb rendereru přes CDP – nechytené JS výjimky (Runtime.exceptionThrown) a záznamy
// prohlížeče (Log.entryAdded: síťové chyby, 503…). console-message je nevidí; bez toho zůstával
// fullLog u 2. startu OpenCode tichý i když UI selhávalo (IT 26/28: stránka nactena, picker prázdný).
function watchRendererCdp(w, name) {
  if (name !== 'opencode') return;
  let d;
  try { d = w.webContents.debugger; d.attach('1.3'); } catch { return; }
  const send = (m, p) => { try { const r = d.sendCommand(m, p); if (r && typeof r.catch === 'function') r.catch(() => {}); } catch {} };
  send('Log.enable');
  send('Runtime.enable');
  logLine(`[${name}] záchyt chyb rendereru (CDP Log+Runtime) připojen`);
  d.on('message', (_e, method, params) => {
    try {
      if (method === 'Runtime.exceptionThrown') {
        const ex = params?.exceptionDetails || {};
        const desc = ex?.exception?.description || ex?.text || 'exception';
        logLine(`[${name}] renderer exception`, String(desc).slice(0, 500), ex?.url ? `@ ${ex.url}:${ex.lineNumber ?? '?'}` : '');
      } else if (method === 'Log.entryAdded') {
        const e = params?.entry;
        if (e && (e.level === 'error' || e.level === 'warning')) logLine(`[${name}] renderer ${e.source}(${e.level})`, String(e.text).slice(0, 300), e.url || '');
      }
    } catch {}
  });
  w.once('closed', () => { try { d.detach(); } catch {} });
}
const SETTINGS_FILE = () => path.join(DATA(), 'settings.json');
const SESS_DIR = () => path.join(DATA(), 'sessions');

// ---------------------------------------------------------------- nastavení

let settings = null;
const DEFAULTS = {
  providers: {},
  customProviders: [],
  favorites: [],
  model: 'auto',
  mode: 'ask',
  fallback: true,
  temperature: '',
  lastCwd: '',
  recentCwds: [],
  unfiltered: false,
  uncensoredMarks: [],
  proxy: true,
  proxyPort: 4545,
  pinnedFolders: [], // rychlý přístup: ručně připnuté složky
  recentFolders: [], // rychlý přístup: naposledy otevřené projekty
  forgotFolders: [], // ručně odebrané z nedávných (OpenCode by je jinak vracel ze svého seznamu)
  ocClassicLayout: true, // OpenCode: chaty svisle vlevo místo tabů
  tiers: {}, // tierlisty: úpravy vestavěných (max/high/mid/low/unfiltered) + vlastní (viz tiers.js)
  ocOnlyTiers: true, // v nabídce modelů OpenCode jen tierlisty Zdarmy (ne stovky jednotlivých modelů)
  ocProviders: true, // v OpenCode nechat jeho dialog „Připojit poskytovatele“ (seznam webů, Z.AI…) – bez enabled_providers
  preferFamilies: ['kimi', 'deepseek-v4', 'glm'], // tyto rodiny modelů nahoru v Auto i ve všech tierlistech
  router: 'omniroute', // tierlisty směruje OmniRoute (když je nainstalovaný); 'zdarma' = vlastní směrování
  lang: 'en', // jazyk oken, menu a panelu v OpenCode: 'cs' | 'en'
  showUnfiltered: false, // přepínač Unfiltered v chatu (Nastavení → Pokročilé)
  browser: true, // prohlížeč pro agenta (src/browserMain.js, nástroje browser/browser_js); false = vypnuto
  browserAutoShow: true, // první browser open za minutu otevře panel prohlížeče v okně OpenCode
  webai: { enabled: false, services: {} }, // Web AI (src/webai/): prompt předá zdarma chatu na webu; VÝCHOZÍ stav VYPNUTO, per-service zapnutí v Nastavení (fáze 4)
  ocAutoAllow: false, // „povolit vše“: agent se na oprávnění zeptá, appka sama odpoví „povolit jednou“ (autoAllow v startOcEvents)
  ocFullAuto: false, // plný automatický režim: agent OpenCode se na nic neptá (opencode.js FULL_AUTO)


  keysFile: '', // private/keys.json v soukromém repu (src/keysync.js); prázdné = najít klon repa samo
};

let legacyKeyCache;
function legacyMasterKey() {
  if (legacyKeyCache !== undefined) return legacyKeyCache;
  legacyKeyCache = null;
  try {
    const lsFile = path.join(app.getPath('appData'), 'Zdarma', 'Local State');
    if (!fs.existsSync(lsFile)) return null;
    const encKeyB64 = JSON.parse(fs.readFileSync(lsFile, 'utf8'))?.os_crypt?.encrypted_key;
    if (!encKeyB64) return null;
    const raw = Buffer.from(encKeyB64, 'base64').subarray(5); // bez prefixu "DPAPI"
    const ps = `Add-Type -AssemblyName System.Security; [Convert]::ToBase64String([System.Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String('${raw.toString('base64')}'), $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser))`;
    const r = require('child_process').spawnSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 8000 });
    const key = Buffer.from(String(r.stdout || '').trim(), 'base64');
    if (key.length === 32) legacyKeyCache = key;
  } catch {}
  return legacyKeyCache;
}

function decLegacy(s) {
  try {
    const key = legacyMasterKey();
    if (!key) return '';
    const buf = Buffer.from(s.slice(4), 'base64');
    if (buf.subarray(0, 3).toString('ascii') !== 'v10') return '';
    const d = require('crypto').createDecipheriv('aes-256-gcm', key, buf.subarray(3, 15));
    d.setAuthTag(buf.subarray(buf.length - 16));
    return Buffer.concat([d.update(buf.subarray(15, buf.length - 16)), d.final()]).toString('utf8');
  } catch { return ''; }
}

let plainKeysWarned = false;
function enc(s) {
  if (!s) return '';
  if (safeStorage.isEncryptionAvailable()) return 'enc:' + safeStorage.encryptString(s).toString('base64');
  // Bez keyringu (headless Linux, zamčená schránka) safeStorage nešifruje a klíče by zůstaly v
  // settings.json čitelně – aspoň to explicitně nahlásit do logu, nikdy ne mlčky (hlídá test/keysync.js).
  if (!plainKeysWarned) {
    plainKeysWarned = true;
    logLine('[keys] safeStorage není k dispozici (žádný keyring) – klíče se ukládají nešifrovaně do settings.json');
  }
  return s;
}
function dec(s) {
  if (!s) return '';
  if (s.startsWith('enc:')) {
    try {
      const out = safeStorage.decryptString(Buffer.from(s.slice(4), 'base64'));
      if (out) return out;
    } catch {}
    return decLegacy(s);
  }
  return s;
}

function loadSettings() {
  const cur = DATA();
  const oldDir = !process.env.ZDARMA_USER_DATA ? path.join(app.getPath('appData'), 'Zdarma') : null;
  if (oldDir && fs.existsSync(oldDir)) {
    try {
      fs.mkdirSync(cur, { recursive: true });
      for (const item of ['usage.json', 'usage-projects.json', 'sessions']) {
        const s = path.join(oldDir, item);
        const d = path.join(cur, item);
        if (fs.existsSync(s) && !fs.existsSync(d)) fs.cpSync(s, d, { recursive: true });
      }
    } catch {}
  }
  let raw = {};
  try { raw = JSON.parse(fs.readFileSync(SETTINGS_FILE(), 'utf8')); } catch {}
  let oldRaw = null;
  if (oldDir && fs.existsSync(path.join(oldDir, 'settings.json'))) {
    try { oldRaw = JSON.parse(fs.readFileSync(path.join(oldDir, 'settings.json'), 'utf8')); } catch {}
  }
  const s = { ...DEFAULTS, ...(oldRaw || {}), ...raw };
  s.providers = { ...(oldRaw?.providers || {}), ...(raw.providers || {}) };
  let recovered = false;
  for (const id of Object.keys(s.providers || {})) {
    let k = dec(raw.providers?.[id]?.key || '');
    if (!k && oldRaw?.providers?.[id]?.key) {
      k = dec(oldRaw.providers[id].key);
      if (k) recovered = true;
    }
    s.providers[id] = { ...(oldRaw?.providers?.[id] || {}), ...(raw.providers?.[id] || {}), key: k };
  }
  const rawCustom = (raw.customProviders && raw.customProviders.length) ? raw.customProviders : (oldRaw?.customProviders || []);
  s.customProviders = rawCustom.map((c) => ({ ...c, key: dec(c.key) }));
  s.vaultCode = raw.vaultCode ? dec(raw.vaultCode) : ''; // kód sdílené schránky klíčů (src/keyVault.js) – šifrovaně jako klíče
  // kdo měl Unfiltered zapnutý dřív, než se přepínač schoval do Pokročilých, ho nepřijde
  if (raw.showUnfiltered === undefined && raw.unfiltered) s.showUnfiltered = true;
  // Vždy používat moderní czek-ai rozložení s chaty vlevo (původní přepínač uživatele odřízl od nastavení).
  s.ocClassicLayout = true;
  if (s.ocLook === 'opencode') delete s.ocLook;
  delete s.videoDock;
  settings = require('./providers').renameChosen(s);
  lastOmniSettingsSig = omniSettingsSig(settings);
  I18N.setLang(s.lang);
  if (recovered) { try { saveSettings(); } catch {} }
}

let lastOmniSettingsSig = null;
const omniSettingsSig = (s) => {
  try {
    return JSON.stringify({
      providers: s.providers || {},
      customProviders: s.customProviders || [],
      tiers: s.tiers || {},
      favorites: s.favorites || [],
      preferFamilies: s.preferFamilies || [],
      router: s.router,
      showUnfiltered: !!s.showUnfiltered,
      unfiltered: !!s.unfiltered,
      zenFree: s.zenFree !== false,
    });
  } catch { return null; }
};

function saveSettings() {
  const out = JSON.parse(JSON.stringify(settings));
  for (const id of Object.keys(out.providers || {})) out.providers[id].key = enc(out.providers[id].key);
  out.customProviders = (out.customProviders || []).map((c) => ({ ...c, key: enc(c.key) }));
  if (out.vaultCode) out.vaultCode = enc(out.vaultCode);
  fs.mkdirSync(DATA(), { recursive: true });
  fs.writeFileSync(SETTINGS_FILE(), JSON.stringify(out, null, 2));
  const sig = omniSettingsSig(settings);
  if (sig !== lastOmniSettingsSig) {
    lastOmniSettingsSig = sig;
    scheduleOmniSync(); // klíče / tierlisty / směrování se opravdu změnily (ne při periodické záloze projektů apod.)
  }
  writeKeysFile();
  scheduleVaultSync(); // sdílená schránka klíčů: jen když se klíče opravdu změnily
}

// ---------------------------------------------------------------- OmniRoute (směrovací jádro)

let omni = null;
let omniTimer = null;
let omniStartPromise = null;
let lastOmniPort = 20129;
let omniWin = null;
const omniState = { error: '', starting: false };
let omniStartRetries = 0;

// Závod modelů (src/race.js): každý krok agenta jde současně na raceN modelů tieru, vyhraje první, který začne
// odpovídat. Proxy mezi pluginem OpenCode a OmniRoute běží pořád (stálý port → konfigurace OpenCode se nemění);
// vypínač v menu mění jen počet závodníků (0 = jen přeposílá), bez restartu OpenCode.
const RACE_PORT = Number(process.env.CZEK_RACE_PORT) || 20139; // env jen pro testy
// S 4+ aktivními klíči závodí výchozí 3 nezávislí poskytovatelé najednou (nižší latence i méně čekání na 429);
// s 1–3 klíči zůstávají 2 kvůli šetření kvót. Ruční hodnota settings.raceN má vždy přednost.
const raceN = () => (settings.race === false ? 0 : Math.min(4, Math.max(2, Number(settings.raceN) || (WIZARD.keyed(settings) >= 4 ? 3 : 2))));
let raceProxy = null;
const chatModels = require('./modelStatus')({ label: (p, id) => agents.label(p, id) });
const tierViews = require('./tierView');
let tierHist = null; // kdo v tieru odpovídal (Využití → Tiery)
const tierLog = () => (tierHist ||= tierViews.tierHistory({ file: path.join(DATA(), 'tier-history.json') }));
let raceUrl = null;

// Vidění (src/vision.js, nástroj look v czek-guard): modely tieru (Nemotron 3 Ultra) obrázky nečtou. Obrázek popíše
// model s viděním přes OmniRoute – sjednocené combo modelu (OmniRoute samo zkusí všechny poskytovatele daného modelu).
// Pořadí podle sondy 20. 11. (obrázek s textem „FURRYBEE 42“ a červeným obdélníkem): Gemini Flash (nejlepší, když má
// denní kvótu), Qwen3-VL 0,9 s a Qwen2.5-VL 1,1 s (OVH bez klíče, správně), Gemini Flash Lite 2,3 s; Nemotron 3.5 VL
// a Gemma 4 nestihly 60 s; GLM-4.6V-Flash odpověděl, ale halucinoval čínsky → na konec. Selhaný model má pauzu.
const VISION_PREF = [/^gemini-3(-\d)?-flash(?!-lite)/, /^gemini-2-5-flash(?!-lite)/, /qwen3-vl/, /qwen2-5-vl/, /flash-lite/, /nemotron-3-5-super-vl/, /gemma-4/, /mistral-medium|pixtral/, /glm-4-6v/];
let visionList = { at: 0, ids: [] };
const visionCool = new Map();
async function visionCandidates() {
  if (Date.now() - visionList.at < 10 * 60000 && visionList.ids.length) return visionList.ids;
  const key = omni.apiKey || await omni.ensureKey();
  const r = await fetch(omni.url.replace(/\/$/, '') + '/v1/models', { headers: { authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(15000) });
  const j = await r.json();
  const score = (id) => { const i = VISION_PREF.findIndex((re) => re.test(id)); return i < 0 ? VISION_PREF.length : i; };
  const ids = (j.data || []).filter((m) => (m.input_modalities || []).includes('image') && omni.baseLists?.has(m.id) && !/^zdarma-|^auto\//.test(m.id)).map((m) => m.id).sort((a, b) => score(a) - score(b));
  visionList = { at: Date.now(), ids };
  return ids;
}
async function visionDescribe(images, prompt) {
  if (!omni?.ready) throw new Error('OmniRoute neběží');
  const key = omni.apiKey || await omni.ensureKey();
  const ids = await visionCandidates();
  if (!ids.length) throw new Error('v OmniRoute není žádný model s viděním');
  const errors = [];
  let tried = 0;
  for (const id of ids) {
    if ((visionCool.get(id) || 0) > Date.now()) continue;
    // všichni poskytovatelé modelu v pauze OmniRoute (20. 11.: OVH Qwen VL 41 dní) → OmniRoute by hned vrátil 429
    if (omni.comboPaused?.(id)) { errors.push(`${id}: pauza OmniRoute`); continue; }
    if (++tried > 5) break;
    try {
      const r = await fetch(omni.url.replace(/\/$/, '') + '/v1/chat/completions', {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
        body: JSON.stringify({ model: id, stream: false, max_tokens: 2000, messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, ...images.map((u) => ({ type: 'image_url', image_url: { url: u } }))] }] }),
        signal: AbortSignal.timeout(30000),
      });
      const j = await r.json().catch(() => ({}));
      const m = j?.choices?.[0]?.message || {};
      const text = (Array.isArray(m.content) ? m.content.map((x) => x?.text || '').join('') : m.content) || m.reasoning_content || '';
      if (r.ok && String(text).trim()) { logLine('[vidění]', id, 'odpověděl,', String(text).length, 'znaků'); return { text: String(text).trim(), model: id }; }
      errors.push(`${id}: HTTP ${r.status} ${JSON.stringify(j.error || j).slice(0, 160)}`);
      visionCool.set(id, Date.now() + 10 * 60000);
    } catch (e) { errors.push(`${id}: ${e.message}`); visionCool.set(id, Date.now() + 5 * 60000); }
  }
  logLine('[vidění] žádný model neodpověděl:', errors.join(' | ').slice(0, 600));
  throw new Error('žádný model s viděním neodpověděl: ' + errors.join('; ').slice(0, 500));
}
// Brainstorm (src/brainstorm.js, nástroj brainstorm v czek-guard): slabý agent zadá těžkou úvahu silnému modelu.
// api = nejsilnější model přes OmniRoute (ostatní ověřené modely jako záloha), web = webový chat, člověk vloží zadání ze
// schránky a odpověď zkopíruje (karta v okně OpenCode, ocPreload.js initBrainstormCard).
const brainstormLib = require('./brainstorm');
const brainCool = new Map();
async function brainstormApi(question) {
  if (!omni?.ready) throw new Error('OmniRoute neběží');
  const key = omni.apiKey || await omni.ensureKey();
  const base = omni.url.replace(/\/$/, '');
  const r0 = await fetch(base + '/v1/models', { headers: { authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(15000) });
  const ids = ((await r0.json()).data || []).map((m) => m.id).filter((id) => omni.baseLists?.has(id));
  const chat = async (id, messages, timeoutMs) => {
    if (omni.comboPaused?.(id)) throw new Error('pauza OmniRoute');
    const r = await fetch(base + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify({ model: id, stream: false, max_tokens: 2500, messages }), signal: AbortSignal.timeout(timeoutMs) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`HTTP ${r.status} ${JSON.stringify(j.error || j).slice(0, 120)}`);
    const m = j?.choices?.[0]?.message || {};
    return (Array.isArray(m.content) ? m.content.map((x) => x?.text || '').join('') : m.content) || m.reasoning_content || '';
  };
  // bez silného modelu v OmniRoute jako poslední možnost combo Max (stejné jako agent, ale s čistým kontextem)
  const r = await brainstormLib.askModels(question, { ids, fallback: ['zdarma-max'], chat, cool: brainCool, tries: 3, timeoutMs: 90000 });
  logLine('[brainstorm]', r.model, 'odpověděl,', r.text.length, 'znaků');
  return r;
}
// Test (test/app-brainstorm.js): CZEK_BRAINSTORM_FAKE_CLIP=<soubor> = schránka je soubor a prohlížeč se neotevře (žádná okna, schránka uživatele nedotčená).
const fakeClip = process.env.CZEK_BRAINSTORM_FAKE_CLIP;
const brainWeb = brainstormLib.createWebSession({
  clipboard: fakeClip
    ? { read: () => { try { return fs.readFileSync(fakeClip, 'utf8'); } catch { return ''; } }, write: (s) => fs.writeFileSync(fakeClip, s) }
    : { read: () => require('electron').clipboard.readText(), write: (s) => require('electron').clipboard.writeText(s) },
  open: (url) => { logLine('[brainstorm] otevírám webový chat', url); if (!fakeClip) shell.openExternal(url).catch(() => {}); },
});
ipcMain.handle('app:brainstorm', (e) => (fromOcOrBridge(e) ? brainWeb.state() : null));
ipcMain.handle('app:brainstormAct', (e, action) => (fromOcOrBridge(e) && ['use', 'cancel', 'reopen'].includes(action) ? brainWeb.act(action) : { ok: false }));

// REA (src/rea.js, skill reverse-engineer-anything): příkaz `rea` v PATH agenta; Node >= 24.22.1 a rea-agents se stáhnou při prvním použití
let reaMgr = null;
function reaManager() {
  if (!reaMgr) {
    const inst = require('./installer');
    reaMgr = require('./rea').createManager({ dataDir: DATA(), nodeLocalDir: NODE_LOCAL_DIR, installNode: (o) => inst.installNode(o), npmCliFor: inst.npmCliFor, log: logLine });
  }
  return reaMgr;
}
// Prohlížeč pro agenta (src/browserMain.js): panel v okně OpenCode + nástroje browser/browser_js v czek-guard.
let browserCtl = null;
function browserControl() {
  if (!browserCtl) browserCtl = require('./browserMain').initBrowser({ settings: () => settings, log: logLine, ocWin: () => ocWin, openExternal: process.env.ZDARMA_HIDDEN ? null : (u) => shell.openExternal(u).catch(() => {}) });
  return browserCtl;
}
// Web AI (src/webai/control.js): prompt předá zdarma chatu na webu (nástroj web_ai v czek-guard přes race proxy
// /czek/webai). Výchozí stav VYPNUTO (settings.webai.enabled === false) – zapíná uživatel v Nastavení po
// přečtení varování. secrets() = hodnoty klíčů (ne klíče): checkSecrets jimi zablokuje prompt před odesláním.
let webaiCtl = null;
function webaiControl() {
  if (!webaiCtl) webaiCtl = require('./webai/control').webaiControl({
    settings: () => settings, log: logLine,
    secrets: () => [...Object.values(settings.providers || {}).map((p) => p?.key), ...(settings.customProviders || []).map((c) => c?.key), settings.vaultCode].filter(Boolean),
  });
  return webaiCtl;
}
// Stav Web AI pro Monitor (fáze 4): vypnuto → { enabled: false } (součást „off"); zapnuto → poslední stav
// služeb z enginu (src/webai/engine.js states: ok/limit/prompt-too-long/stale-selectors/timeout/login-required/captcha) + statistiky
// pokusů/úspěchů ze src/webai/control.js (success-rate v Monitoru).
function webaiInfo() {
  if (settings.webai?.enabled !== true) return { enabled: false };
  const ctl = webaiControl();
  const titles = Object.fromEntries(require('./webai/providers').list().map((p) => [p.id, p.title]));
  return { enabled: true, services: [...ctl.states].map(([id, s]) => ({ id, name: titles[id] || id, status: s.status, detail: s.detail || '', ms: s.ms ?? null, at: s.at ?? null, st: ctl.stats.get(id) || null })) };
}
// Framer účet (oficiální Framer MCP přes OpenCode, přihlášení v systémovém prohlížeči – Google ve vestavěném
// panelu přihlášení odmítá; zpětné volání na 127.0.0.1 přijme czek-ai a předá OpenCode) – src/framerMcp.js
let framerCtl = null;
function framerControl() {
  if (!framerCtl) {
    framerCtl = require('./framerMcp').framerMcp({
      ocUrl: () => ocServer.url,
      log: logLine,
      openUrl: async (url) => {
        if (!process.env.ZDARMA_HIDDEN) return shell.openExternal(url);
        const s = await browserControl().ensure(); browserControl().showPanel(); await s.wc.loadURL(url).catch(() => {}); // testy: žádná okna
      },
      onState: (s) => {
        // do konfigurace OpenCode (další starty) až po dokončeném přihlášení: nedokončené by při každém startu čekalo na OAuth
        if (s?.status === 'connected' && settings.framer !== true) { settings.framer = true; saveSettings(); syncOpencodeConfig().catch((err) => logLine('[framer] zápis konfigurace', err.message)); }
        if (ocWin && !ocWin.isDestroyed()) ocWin.webContents.send('fr:state', s);
      },
    });
  }
  return framerCtl;
}
ipcMain.handle('fr:status', async (e, dir) => (fromOcOrBridge(e) ? { on: settings.framer === true, status: await framerControl().status(dir) } : null));
ipcMain.handle('fr:login', async (e, dir) => {
  if (!fromOcOrBridge(e)) return null;
  try { return await framerControl().login(dir); } catch (err) { logLine('[framer] přihlášení selhalo', err.message); return { status: 'error', error: err.message }; }
});
ipcMain.handle('fr:logout', async (e, dir) => {
  if (!fromOcOrBridge(e)) return null;
  settings.framer = false; saveSettings(); syncOpencodeConfig().catch(() => {});
  return framerControl().logout(dir);
});

// Verze appky v titulku každého okna (uživatel 10. 12.: v náhledu po najetí myší na appku má být vždy i verze)
const APP_VER = app.getVersion();
function withVersion(t) {
  t = String(t || 'czek-ai');
  if (t.includes('czek-ai ' + APP_VER)) return t;
  return t.includes('czek-ai') ? t.replace('czek-ai', 'czek-ai ' + APP_VER) : t + ' · czek-ai ' + APP_VER;
}
// vlastní okna appky (nastavení, skills, monitor) bez horní lišty; barva tlačítek podle světlého/tmavého režimu
const appFrameColor = () => (nativeTheme.shouldUseDarkColors ? 'rgb(30, 31, 33)' : 'rgb(255, 255, 255)');
const appFrame = () => frame.frameOptions(appFrameColor(), frame.STRIP);
function appFrameWindow(w) {
  if (!frame.on()) return;
  w.webContents.on('dom-ready', () => { w.webContents.insertCSS(frame.APP_FRAME_CSS).catch(() => {}); });
  const recolor = () => frame.setOverlay(w, appFrameColor(), frame.STRIP);
  nativeTheme.on('updated', recolor);
  w.on('closed', () => nativeTheme.removeListener('updated', recolor));
}
app.on('browser-window-created', (_e, w) => {
  setImmediate(() => { try { if (!w.isDestroyed() && w !== ocWin) w.setTitle(withVersion(w.getTitle())); } catch {} });
  w.on('page-title-updated', (ev, title) => { if (w === ocWin) return; ev.preventDefault(); w.setTitle(withVersion(title)); });
});
// Osobní pravidla pro Claude Code přibaluje OpenCode do každého kroku; vypnutí platí hned, guard se dívá na soubor (toolgate.mjs)
const CLAUDE_RULES = path.join(require('os').homedir(), '.claude', 'CLAUDE.md');
/** „Vylepšuj dál“ v kolech (src/guard/ongoing.mjs) čte hlídač ze souboru, takže přepnutí platí hned. */
function ongoingFlag() {
  const f = path.join(path.dirname(opencode.CONFIG_FILE()), 'plugins', 'czek-guard', 'ongoing-off');
  try { if (settings.ongoing === false) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, ''); } else fs.rmSync(f, { force: true }); } catch (e) { logLine('[opencode] práce v kolech:', e.message); }
}
function claudeRulesFlag() {
  const f = path.join(path.dirname(opencode.CONFIG_FILE()), 'plugins', 'czek-guard', 'claude-rules-off');
  try { if (settings.claudeRules === false) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, ''); } else fs.rmSync(f, { force: true }); } catch (e) { logLine('[opencode] pravidla z Claude Code:', e.message); }
}
let quotas = null;
const quotaBook = () => (quotas ||= require('./quota').createQuota({ file: path.join(DATA(), 'quota.json') }));
const idle = require('./idleChecks');
let idleBook = null;
const idleChecks = () => (idleBook ||= idle.createIdleChecks({ store: (settings.checks ||= {}), save: () => saveSettings() }));
const probeRound = () => { idleChecks().probed(); return omni.probeHeads(); };
/** Skutečný krok přes modely zdarma; po delší pauze se na pozadí zkontroluje čelo tierů. */
const modelsUsed = () => { if (idleChecks().used() && omni?.ready) probeRound().then(() => omni?.syncCooldowns()).then(() => runRebalance()).catch((e) => logLine('[omniroute] kontrola zdraví:', e.message)); };
async function startRace() {
  claudeRulesFlag(); ongoingFlag();
  if (raceUrl) return raceUrl;
  raceProxy ||= createRaceProxy({
    gatewayReady: tier => {
      const name = omni?.comboFor(tier);
      if (!name || !omni?.ready) return false;
      if (settings.ocBuiltinFree !== false && tierLog().weak(name)) { logLine(`[závod] ${name} 3× za sebou nestíhal → další zprávu vezme volný model přímo v OpenCode`); return false; }
      // Použij více-modelový závod (race.js + modelSkills + lessons + 13 API klíčů), kdykoli je v čele tieru
      // připravený aspoň jeden model s klíčem, lokální AI nebo FreeLLMAPI. Na jednomodelový nativní Zen padáme
      // jen tehdy, když žádný takový kandidát zrovna není k dispozici (čistý PC bez klíčů nebo vyčerpané kvóty).
      const first = zenFirst(tier); if (first.length) return first;
      const cands = omni.raceCandidates(name, 8, Math.max(2, raceN()), 0) || [];
      return cands.some(ref => {
        const provId = omni.providerOf(String(ref).split('/')[0]);
        if (!provId || provId === 'opencode') return false;
        const info = registry.provider(provId);
        return !!(info?.enabled && (info.key || info.p?.local || provId === 'freellmapi'));
      });
    },
    target: () => (omni?.ready ? omni.url : null),
    warm: () => (omniWarming && proxy.port ? `http://127.0.0.1:${proxy.port}` : null),
    candidates: (model, total, racers, tokens, skill) => { try { return omni?.raceCandidates(model, total, racers, tokens, skill) || []; } catch { return []; } },
    // auto/coding řadí OmniRoute sám, bez závodu, knihy limitů a znalosti mlčících modelů → pracuje jako výchozí tier Max
    resolveTier: (model) => (/^auto\/(?:coding|fast)$/.test(model) && omni?.comboFor('max')) || omni?.comboIdName?.get(model) || model,
    isUnited: (name) => omni?.comboMeta?.get(name)?.description === 'zdarma-united',
    hasCombo: (name) => omni?.baseLists?.has(name),
    n: raceN,
    qualityFirst: () => settings.raceQualityFirst !== false,
    quota: quotaBook(), // kolik komu dnes zbývá (src/quota.js)
    keyedCount: () => WIZARD.keyed(settings), // hláška při vyčerpaném limitu: s klíči / bez klíčů
    // každé hotové volání celé do úplného záznamu (dotaz, odpověď, časy, závod)
    onCall: (rec) => { modelsUsed(); chatModels.record(rec); try { tierLog().record(rec); tierLog().pace(rec); quotaBook().step(rec); } catch { /* jen přehled */ } if (callLog) callLog.record(rec); },
    vision: (images, prompt) => visionDescribe(images, prompt),
    web: settings.webSearch === false ? null : process.env.CZEK_WEB_FAKE ? require(process.env.CZEK_WEB_FAKE) : require('./localAi/webRead').createWeb(),
    brainstorm: settings.brainstorm === false ? null : { api: brainstormApi, web: brainWeb },
    rea: settings.rea === false ? null : reaManager(),
    browser: settings.browser === false ? null : browserControl(),
    webai: () => (settings.webai?.enabled ? webaiControl() : null), // Web AI: výchozí stav VYPNUTO; getter → přepínač v Nastavení platí i za běhu (src/race.js volá getter, null = 501)
    imageDir: () => path.join(DATA(), 'obrazky'),
    // paměť závodu přes restarty: mrtvé modely s po sobě jdoucím selháním dostávají coraz delší pauzy (src/race.js)
    memoFile: path.join(DATA(), 'race-memo.json'),
    // otisk klíčů (ne klíče): po jejich změně závod zapomene, které modely vyřadil
    keysSig: () => require('crypto').createHash('sha256').update(JSON.stringify([
      Object.entries(settings.providers || {}).map(([id, p]) => [id, p?.key || '', p?.enabled !== false]).sort(),
      (settings.customProviders || []).map((c) => [c.id, c.key || '', c.baseUrl || '']),
    ])).digest('hex').slice(0, 16),
    // A4: TTFT paměť přes restarty → závodníci v čele se řadí podle naměřeného času do první odpovědi (src/race.js)
    ttftFile: path.join(DATA(), 'race-ttft.json'),
    log: (msg, data) => {
      if (fullLog) fullLog.write('race', 'race', msg, data);
      if (/selhalo/.test(msg)) logLine('[závod]', msg);
    },
  });
  try {
    raceUrl = await raceProxy.listen(RACE_PORT);
    panel.env(process.env); // soubor s původem chatů a ID počítače pro czek-guard
    process.env.CZEK_ROUTE_URL = raceUrl + '/czek/free-route/';
    process.env.CZEK_VISION_URL = raceUrl + '/czek/vision'; // nástroj look v czek-guard (proces OpenCode dědí prostředí)
    if (settings.webSearch !== false) process.env.CZEK_WEB_URL = raceUrl + '/czek/web'; // nástroj web_search a PDF u webfetch (src/guard/web.mjs)
    if (settings.brainstorm !== false) process.env.CZEK_BRAINSTORM_URL = raceUrl + '/czek/brainstorm'; // nástroj brainstorm
    if (settings.rea !== false) process.env.CZEK_REA_URL = raceUrl + '/czek/rea'; // příkaz rea (src/rea.js)
    if (settings.browser !== false) process.env.CZEK_BROWSER_URL = raceUrl + '/czek/browser'; // nástroje browser/browser_js (src/browserMain.js)
    if (settings.webai?.enabled) process.env.CZEK_WEBAIL_URL = raceUrl + '/czek/webai'; // nástroj web_ai (src/webai/control.js); výchozí stav VYPNUTO
    logLine('[závod] proxy', raceUrl, raceN() >= 2 ? `${raceN()} modely` : 'vypnutý');
  }
  catch (e) { logLine('[závod] proxy nenaběhla:', e.message); raceUrl = null; }
  return raceUrl;
}

// Rychlý start (uživatel 10. 12.: „chci start urychlit, ale musí po naběhnutí ui být model hned ready pracovat“):
// boot OmniRoute trvá 20–45 s. Když z minula zbyl katalog modelů a klíč, okno se otevře hned, OmniRoute startuje na
// pozadí a dotazy mezitím obslouží vlastní záložní proxy (stejné tierlisty, stejné klíče). Konfigurace OpenCode je
// stejná jako s OmniRoute, takže se po jeho naběhnutí nic nerestartuje.
let omniWarming = false;
function savedOmniKey() {
  try { return JSON.parse(fs.readFileSync(path.join(DATA(), 'omniroute', 'zdarma-opencode.key'), 'utf8')).key || null; } catch { return null; }
}

// „Začít hned“ v úvodním okně (25. 12. 2026): na novém počítači se OmniRoute instaluje 3–10 min a poprvé nabíhá ~80 s. Kdo
// nechce čekat, píše hned: odpovídají volné modely přes záložní proxy, OmniRoute se dodělá na pozadí a OpenCode na něj přejde sám.
let earlyOpened = false, earlyGo = () => {};
const earlyStart = new Promise((resolve) => { earlyGo = () => { if (!earlyOpened && splashState.early) { earlyOpened = true; logLine('[start] Začít hned: okno se otevírá, OmniRoute se dodělá na pozadí'); resolve(true); } }; });
ipcMain.on('splash:early', () => earlyGo());

/** Je v poli zprávy něco rozepsaného? */
const windowDraft = () => (ocWin && !ocWin.isDestroyed() ? ocWin.webContents.executeJavaScript(`!!(document.querySelector('[data-component="prompt-input"]')?.innerText || '').trim()`).catch(() => false) : false);
/** Po „Začít hned“ je OmniRoute připravený → přepnout, až agent nepracuje a v poli není nic rozepsaného. */
async function switchToOmni() {
  while (!quitting && omni?.ready && (openingOpencode || await ocWorking() || await windowDraft())) await new Promise((r) => setTimeout(r, Number(process.env.CZEK_RESTART_POLL_MS) || 4000));
  if (quitting || !omni?.ready) return;
  await waitOmniCatalog();
  await syncOpencodeConfig({ fresh: true });
  if (ocServer.child) await restartOpencode();
  logLine('[start] OpenCode přešel na OmniRoute');
}

async function startOmniOrWarm() {
  if (omni?.ready || omniWarming) return;
  const key = savedOmniKey();
  opencode.restoreOmniPluginCache();
  // plugin OmniRoute použije uložený seznam modelů jen pro stejnou adresu a klíč jako minule → jiný port (obsazený) nebo cizí otisk = čekat
  if (settings.fastStart !== false && key && findOmni() && settings.warmUrl && opencode.omniPluginCacheExists(settings.warmUrl, key) && await startRace() === settings.warmUrl) {
    const st = await startProxy({ fallbackPort: true });
    if (st.running || proxy.portBusy) {
      omniWarming = true;
      logLine('[start] rychlý start: okno hned, OmniRoute na pozadí, dotazy zatím přes záložní proxy');
      const t0 = Date.now();
      startOmni().then(async (o) => {
        if (!o?.ready) return;
        logLine(`[start] OmniRoute naběhl za ${Math.round((Date.now() - t0) / 1000)} s → dotazy jdou přes něj`);
        // klíč z minula přestal platit (nový profil OmniRoute) → zapsat nový, jinak by dotazy padaly na 401
        const now = o.apiKey || await o.ensureKey().catch(() => null);
        if (now && now !== key) await refreshOpencodeModels();
      }).catch((e) => logLine('[start] OmniRoute na pozadí:', e.message));
      return;
    }
  }
  if (key && settings.warmUrl) logLine(`[start] bez rychlého startu: ${settings.fastStart === false ? 'vypnutý' : !findOmni() ? 'OmniRoute není nainstalovaný' : !opencode.omniPluginCacheExists(settings.warmUrl, key) ? 'chybí platný seznam modelů z minula' : `proxy na ${raceUrl || '?'} místo ${settings.warmUrl}`}`);
  await startOmni();
}

async function startOmni() {
  if (omni?.ready) return omni;
  if (omniStartPromise) return omniStartPromise;
  omniState.error = '';
  if (settings.router === 'zdarma') return null;
  if (!findOmni()) { omniState.error = I18N.t(omniInstall.running ? 'main.omniInstalling' : 'main.omniMissing'); return null; }
  omniState.starting = true;
  omniStartPromise = (async () => {
    const eng = new OmniRoute({
      dataDir: path.join(DATA(), 'omniroute'),
      port: lastOmniPort,
      dashboard: true,
      log: (l) => logLine('[omniroute]', l),
      onExit: () => omniCrashed(eng),
    });
    // seznamy modelů od poskytovatelů na OmniRoute nezávisí → stahovat souběžně s jeho startem (~8 s), sync je převezme
    // (ModelRegistry.list sdílí rozběhnuté stahování). 26. 11.: 2. start čekal 2,5 s na registry.list až po startu OmniRoute.
    registry.list().catch(() => {});
    try {
      await eng.start();
      lastOmniPort = eng.port;
      omni = eng;
      omni.probeSpare = (ref) => idle.spare(quotaBook().left(ref));
      omni.voice = (ref) => raceProxy?.voice(ref) || null; // výběr kandidátů ví, kdo v závodě mlčí
      await startRace();
      omniStartRetries = 0;
      // IT 52: sync, rebalance i kontrola zdraví na pozadí ve stejném pořadí jako dřív (sync → rebalance
      // → probe), jen bez čekání bootu: dřív boot čekal omniSync (~1,3–2 s) + runRebalance, než mohl
      // otevřít okno OpenCode. ProbeHeads musí zůstat za sync (jinak „tierlisty ještě nejsou složeny“).
      omniSync()
        .then(() => runRebalance())
        .then(() => { if (omniWarming) { omniWarming = false; watchInstances('omni-ready').catch(() => {}); } })
        .then(() => { if (idleChecks().boot()) return probeRound(); logLine('[omniroute] modely zdarma se poslední 2 dny nepoužívaly → kontrola zdraví až s prvním krokem'); })
        .then(() => omni.syncCooldowns())
        .then(() => runRebalance())
        .catch((e) => logLine('[omniroute] sync/kontrola zdraví na pozadí selhala:', e.message));
      // kontrola zdraví se opakuje (smyčka Strata, kolo 14): lokální pauzy z probeHeads vyprší a model se zkusí
      // znovu; nový mrtvý model v čele se najde dřív než v kroku agenta
      clearInterval(omniProbeTimer);
      omniProbeTimer = setInterval(() => {
        if (!omni?.ready || !idleChecks().round()) return; // nikdo s modely zdarma nepracuje → neubírat z jejich limitů
        probeRound().then(() => omni.syncCooldowns()).then(() => runRebalance()).catch((e) => logLine('[omniroute] kontrola zdraví:', e.message));
      }, 30 * 60 * 1000);
      clearInterval(omniRebalanceTimer);
      omniRebalanceTimer = setInterval(() => runRebalance(), 2 * 60 * 1000);
      return omni;
    } catch (e) {
      omniState.error = e.message;
      logLine('[omniroute] start selhal:', e.message);
      eng.stop();
      omni = null;
      if (!quitting && omniStartRetries < 3 && settings.router !== 'zdarma' && findOmni()) {
        omniStartRetries++;
        logLine(`[omniroute] nový pokus o start za 15 s (${omniStartRetries}/3)`);
        setTimeout(() => { if (!omni && !quitting) startOmni(); }, 15000);
      }
      return null;
    } finally {
      omniState.starting = false;
      omniStartPromise = null;
      try { send('proxy:changed', proxyStatus()); } catch {}
    }
  })();
  return omniStartPromise;
}

/** Otevře nástěnku OmniRoute (správa poskytovatelů, OAuth, klíčů a směrování auto/coding) ve vlastním okně. */
async function openOmniDashboard() {
  if (!omni?.ready) await startOmni();
  if (!omni?.ready) {
    openZdarma('settings');
    return { ok: false, error: omniState.error || I18N.t('main.omniMissing') };
  }
  const dashUrl = `${omni.url}/dashboard`;
  if (omniWin && !omniWin.isDestroyed()) {
    if (omniWin.isMinimized()) omniWin.restore();
    omniWin.focus();
    return { ok: true, url: dashUrl };
  }
  omniWin = new BrowserWindow({
    width: 1320, height: 880, minWidth: 720, minHeight: 500,
    title: 'OmniRoute · czek-ai',
    show: !process.env.ZDARMA_HIDDEN,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1f21' : '#ffffff',
    icon: path.join(__dirname, 'renderer', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  Menu.setApplicationMenu(null);
  watchWindow(omniWin, 'omniroute-ui');
  if (process.env.ZDARMA_HIDDEN) { omniWin.setSkipTaskbar(true); omniWin.setPosition(-4000, -4000); omniWin.showInactive(); }
  const origin = omni.url;
  omniWin.webContents.setWindowOpenHandler(({ url: u }) => {
    if (u.startsWith(origin)) return { action: 'allow' };
    if (/^https?:/.test(u)) shell.openExternal(u);
    return { action: 'deny' };
  });
  omniWin.webContents.on('will-navigate', (e, u) => {
    if (!u.startsWith(origin)) { e.preventDefault(); if (/^https?:/.test(u)) shell.openExternal(u); }
  });
  omniWin.on('closed', () => { omniWin = null; });
  await omniWin.loadURL(dashUrl);
  return { ok: true, url: dashUrl };
}

// OmniRoute skončil sám od sebe (pád, nebo ho zabil cizí program – agent spustil `taskkill /IM node.exe`).
// Do restartu směruje Zdarma sama; restart za 3 s, nejvýš OMNI_RESTARTS× za 10 min, ať se pád netočí dokola.
const OMNI_RESTARTS = 5;
const omniCrashes = [];
function omniCrashed(eng) {
  if (omni !== eng) return;
  clearInterval(omniRebalanceTimer);
  clearInterval(omniProbeTimer);
  omniRebalanceTimer = omniProbeTimer = null;
  omni = null;
  omniWarming = true; // do restartu odpovídá záložní proxy (startRace: warm), jinak by závod vracel 502
  if (!proxy.server && !quitting) startProxy({ fallbackPort: true }).catch((e) => logLine('[proxy] záloha za OmniRoute:', e.message));
  const now = Date.now();
  while (omniCrashes.length && now - omniCrashes[0] > 10 * 60e3) omniCrashes.shift();
  omniCrashes.push(now);
  try { send('proxy:changed', proxyStatus()); } catch {}
  if (omniCrashes.length > OMNI_RESTARTS) {
    omniState.error = I18N.t('main.omniCrashLoop');
    logLine('[omniroute] padá opakovaně, další restart až po zapnutí v Nastavení / restartu Zdarmy');
    return;
  }
  logLine('[omniroute] restart za 3 s');
  setTimeout(() => { if (!omni && settings.router !== 'zdarma') startOmni(); }, 3000);
}

function stopOmni() {
  clearTimeout(omniTimer);
  clearInterval(omniRebalanceTimer);
  clearInterval(omniProbeTimer);
  clearTimeout(omniSlowTimer);
  omniRebalanceTimer = omniSlowTimer = omniProbeTimer = null;
  if (omni) omni.stop();
  omni = null;
}

let omniRebalanceTimer = null;
let omniSlowTimer = null;
let omniProbeTimer = null;
let rebalancing = false;
async function runRebalance() {
  if (!omni?.ready || rebalancing) return;
  rebalancing = true;
  try {
    const r = await omni.rebalance();
    if (r.changed) try { send('proxy:changed', proxyStatus()); } catch {}
  } catch (e) { logLine('[omniroute] rebalance:', e.message); } finally { rebalancing = false; }
}
/** Po pomalém požadavku přes OmniRoute (> 40 s) přerovnat dřív než za 2 min (s odstupem, ať doběhne zápis logu). */
function scheduleSlowRebalance(delay = 5000) {
  if (!omni?.ready || omniSlowTimer) return;
  omniSlowTimer = setTimeout(() => { omniSlowTimer = null; runRebalance(); }, delay);
}

async function omniSync() {
  if (!omni?.ready) return;
  const t0 = Date.now();
  const { models } = await registry.list(), first = !omni.lastSync;
  await omni.sync({ registry, models, settings, listMs: Date.now() - t0 });
  if (first) watchInstances('tiery zapsané').catch(() => {}); // složka načtená dřív, než tiery vznikly, je dostane hned
}

// The desktop gateway may start after Czek AI. Poll just its loopback catalog.
// Rebuild routes only when the set of ready models or their capabilities changes.
let checkingGateway = false;
setInterval(async () => {
  if (checkingGateway || !omni?.ready || !registry.cache || registry.listing) return;
  const { p, enabled, key } = registry.provider('freellmapi');
  if (!enabled || !key) return;
  checkingGateway = true;
  try {
    const cache = registry.cache;
    const fresh = await p.listModels(key).catch(() => []);
    if (registry.cache !== cache || registry.provider(p.id).key !== key) return;
    const signature = list => JSON.stringify(list.map(m => [m.id, m.tools, m.context]).sort());
    if (signature(cache.models.filter(m => m.provider === p.id)) !== signature(fresh)) {
      registry.invalidate();
      scheduleOmniSync();
    }
  } finally { checkingGateway = false; }
}, 60000).unref();

function scheduleOmniSync() {
  clearTimeout(omniTimer);
  if (!omni?.ready) return;
  omniTimer = setTimeout(() => omniSync().catch((e) => logLine('[omniroute] sync:', e.message)), 1500);
}

const mask = (k) => (k ? (k.length > 10 ? k.slice(0, 4) + '…' + k.slice(-4) : '••••') : '');

function publicSettings() {
  // Pokud se v souboru na disku nebo v dřívější složce Zdarma objevily klíče, které v paměti chybí, načíst je.
  try {
    const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE(), 'utf8'));
    for (const [id, p] of Object.entries(raw.providers || {})) {
      if (!settings.providers?.[id]?.key && p?.key) {
        const k = dec(p.key);
        if (k) settings.providers[id] = { ...(settings.providers[id] || {}), ...p, key: k };
      }
    }
  } catch {}
  const s = JSON.parse(JSON.stringify(settings));
  for (const id of Object.keys(s.providers)) { s.providers[id].hasKey = !!s.providers[id].key; s.providers[id].key = mask(s.providers[id].key); }
  s.customProviders = s.customProviders.map((c) => ({ ...c, hasKey: !!c.key, key: mask(c.key) }));
  s.providerDefs = PROVIDERS.map((p) => ({
    id: p.id, name: I18N.lang === 'en' && p.nameEn ? p.nameEn : p.name, note: p.note, noteEn: p.noteEn || '', keyUrl: p.keyUrl, keyHint: p.keyHint || '', needsKey: p.needsKey, local: !!p.local, baseUrl: p.baseUrl,
    envKey: !!process.env[`${p.id.toUpperCase()}_API_KEY`],
  }));
  return s;
}

// ---------------------------------------------------------------- relace

function sessPath(id) { return path.join(SESS_DIR(), id.replace(/[^a-z0-9_-]/gi, '') + '.json'); }

function listSessions() {
  fs.mkdirSync(SESS_DIR(), { recursive: true });
  return fs.readdirSync(SESS_DIR()).filter((f) => f.endsWith('.json')).map((f) => {
    try {
      const s = JSON.parse(fs.readFileSync(path.join(SESS_DIR(), f), 'utf8'));
      return { id: s.id, title: s.title, cwd: s.cwd, updated: s.updated };
    } catch { return null; }
  }).filter(Boolean).sort((a, b) => b.updated - a.updated);
}

function loadSession(id) { return JSON.parse(fs.readFileSync(sessPath(id), 'utf8')); }

function saveSession(s) {
  s.updated = Date.now();
  fs.mkdirSync(SESS_DIR(), { recursive: true });
  const tmp = sessPath(s.id) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(s));
  fs.renameSync(tmp, sessPath(s.id));
}

// ---------------------------------------------------------------- okno

let win;
// seznamy modelů od poskytovatelů z minula: start nečeká na nejpomalejšího (nejvýš 2,5 s, pak seznam z minula)
const registry = new ModelRegistry(() => settings, { cacheFile: path.join(DATA(), 'provider-models.json') });
const agent = new Agent(registry, () => settings);
const running = new Map(); // sessionId -> AbortController
const deletedRuns = new WeakSet(); // do not save a run after its session was explicitly deleted
const pendingPerm = new Map(); // reqId -> resolve

/** Okno předvolby a nastavení ček-ai (klíče s odkazy, sjednocené modely, velikost nabídky v OpenCode). */
/** Průvodce nastavením v okně chatu (src/setupGuide.js); dokud okno není, průvodce klíči ve vlastním okně. */
function openSetup() {
  if (!ocWin || ocWin.isDestroyed()) { openZdarma('wizard'); return; }
  if (ocWin.isMinimized()) ocWin.restore();
  if (!process.env.ZDARMA_HIDDEN) ocWin.focus();
  ocWin.webContents.executeJavaScript('window.__czekOpenSetup ? (window.__czekOpenSetup(), true) : false').then((ok) => { if (!ok) openZdarma('wizard'); }, () => openZdarma('wizard'));
}
function openZdarma(view = 'settings') {
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    win.focus();
    send('nav', view);
    return;
  }
  createWindow(view);
}

function createWindow(view = 'settings') {
  win = new BrowserWindow({
    width: 1180, height: 840, minWidth: 720, minHeight: 500,
    title: 'czek-ai · Předvolba a klíče pro OpenCode',
    show: !process.env.ZDARMA_HIDDEN,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1f21' : '#ffffff',
    ...appFrame(),
    icon: path.join(__dirname, 'renderer', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  Menu.setApplicationMenu(null);
  if (process.env.ZDARMA_HIDDEN) {
    // Testovací režim: okno mimo obrazovku, bez fokusu a bez ikony na liště (kvůli screenshotům musí být „zobrazené“).
    win.setSkipTaskbar(true);
    win.setPosition(-4000, -4000);
    win.showInactive();
  }
  appFrameWindow(win);
  watchWindow(win, 'chat');
  const hash = ['settings', 'models', 'about', 'opencode', 'chat', 'wizard','sites','craft','tiers','advanced','diag','providers'].includes(view) ? view : 'settings';
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'), { hash });
  // Po zavření (typicky po úpravě klíčů) načte OpenCode čerstvý seznam modelů.
  win.on('closed', () => { win = null; if (ocWin && !ocWin.isDestroyed()) refreshOpencodeModels().catch(() => {}); });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i'))) win.webContents.toggleDevTools();
  });
}

const send = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };

// ---------------------------------------------------------------- proxy pro OpenCode

const proxy = { server: null, port: null, error: '', log: [] };
let usageTracker = null; // využití limitů (usage.js), plní ho proxy

function proxyStatus() {
  const port = proxy.port || settings.proxyPort;
  return {
    enabled: settings.proxy !== false,
    running: !!proxy.server,
    port,
    url: `http://127.0.0.1:${port}/v1`,
    error: proxy.error,
    note: proxy.note || '',
    router: omni?.ready
      ? {
        engine: 'omniroute',
        url: `${omni.url}/dashboard`,
        slow: [...omni.slow],
        text: I18N.t('main.omniOn', { v: omni.inst?.version || '', info: omni.lastSync ? I18N.t('main.omniInfo', { p: omni.lastSync.providers, c: omni.lastSync.combos }) : I18N.t('main.omniSetting') })
          + (omni.slow.size ? I18N.t('main.omniSlow', { list: [...omni.slow].map((k) => { const i = omni.slowInfo.get(k); return k + (i?.medianMs ? ` (~${Math.round(i.medianMs / 1000)} s)` : i?.bad ? I18N.t('main.omniNoAnswer', { n: i.bad }) : ''); }).join(', ') }) : ''),
      }
      : { engine: 'zdarma', text: omniState.starting ? I18N.t('main.omniStarting') : (omniState.error || I18N.t('main.ownRouting')) },
    log: proxy.log.slice(-30),
    opencodeConfigured: opencode.isConfigured(port, omni?.ready ? omni.url : undefined),
    opencodeFile: opencode.CONFIG_FILE(),
  };
}

async function stopProxy() {
  const s = proxy.server;
  proxy.server = null;
  proxy.port = null;
  if (s) await new Promise((r) => { s.close(() => r()); s.closeAllConnections?.(); });
}

/** Otisk složky s daty: proxy jiného profilu by odpovídala přes jeho klíče a limity. */
const profileId = () => require('crypto').createHash('sha256').update(path.resolve(DATA()).toLowerCase()).digest('hex').slice(0, 16);

async function proxyHealth(port) {
  try { return await (await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) })).json(); } catch { return null; }
}

/**
 * @param {{fallbackPort?: boolean}} [o]  fallbackPort: když port drží něco jiného než Zdarma stejné verze
 *   (typicky starší Zdarma, která pořád běží), poslouchat na volném portu. OpenCode se nastaví na něj.
 */
async function startProxy(o = {}) {
  await stopProxy();
  proxy.error = '';
  proxy.portBusy = false;
  proxy.note = '';
  if (settings.proxy === false) return proxyStatus();
  const port = Number(settings.proxyPort) || DEFAULTS.proxyPort;
  usageTracker ||= new Usage(path.join(DATA(), 'usage.json'), path.join(DATA(), 'usage-projects.json'));
  const server = createProxy({
    registry, getSettings: () => settings, version: VERSION, profile: profileId(), usage: usageTracker,
    omni: () => (omni?.ready ? omni : null),
    trace: (rec) => {
      (traceWrite ||= diag.traceWriter(DIAG_DIR()))(rec);
      const okA = (rec.attempts || []).find((a) => a.ok);
      liveWrite({ src: 'proxy', kind: 'res', via: rec.via, requested: rec.requested, model: rec.model || rec.combo, ok: rec.ok, ms: rec.ms, status: rec.status, error: rec.error, tokIn: okA?.inTok, tokOut: okA?.outTok, toolCalls: okA?.toolCalls, fixedArgs: okA?.fixedArgs, badArgs: okA?.badArgs, finish: okA?.finish, failedAttempts: (rec.attempts || []).filter((a) => !a.ok).map((a) => `${a.model}: ${a.kind || ''} ${a.msg || ''}`.trim()) });
    },
    capture: (rec) => fullWrite(rec),
    live: (rec) => liveWrite(rec),
    diagApi: {
      diag: (sid) => diagData(sid),
      live: (n) => diag.readJsonl(LIVE_FILE(), n, 8 * 1024 * 1024),
      full: (n) => diag.readJsonl(FULL_FILE(), n, 64 * 1024 * 1024),
      requests: (n) => diag.readTrace(DIAG_DIR(), n),
    },
    onLog: (e, chatAnswer) => {
      if (chatAnswer) { chatModels.recordProxy(chatAnswer); if (chatAnswer.ok) tierLog().add(chatAnswer.tier, chatAnswer.model, { ms: chatAnswer.ms }); }
      proxy.log.push(e);
      if (proxy.log.length > 200) proxy.log.splice(0, proxy.log.length - 200);
      if (HEADLESS) console.log(`[proxy] ${e.ok ? 'OK ' : 'ERR'} ${e.requested} → ${e.model || '-'} ${e.ms} ms${e.error ? ' ' + e.error : ''}`);
      if (e.ms > 40000 && omni?.ready && (e.tried || []).some((t) => String(t).startsWith('zdarma-'))) scheduleSlowRebalance();
      send('proxy:changed', proxyStatus());
    },
  });
  try {
    proxy.port = await listen(server, port);
    writeEndpoint();
    proxy.server = server;
  } catch (e) {
    proxy.portBusy = e.code === 'EADDRINUSE';
    proxy.error = proxy.portBusy ? I18N.t('main.portBusy', { port }) : e.message;
    if (e.code === 'EADDRINUSE' && o.fallbackPort) {
      const h = await proxyHealth(port);
      const same = h?.name === 'zdarma-proxy' && h.version === VERSION && h.profile === profileId(); // jen druhé okno téhož profilu; cizí profil má jiné klíče a limity
      if (!same) {
        try {
          proxy.port = await listen(server, 0);
          proxy.server = server;
          writeEndpoint();
          proxy.error = '';
          proxy.note = h?.name === 'zdarma-proxy' && h.version !== VERSION
            ? I18N.t('main.portOld', { port, v: h.version, p: proxy.port })
            : I18N.t('main.portOther', { port, p: proxy.port });
        } catch (e2) { proxy.error = e2.message; }
      }
    }
  }
  send('proxy:changed', proxyStatus());
  return proxyStatus();
}

// ---------------------------------------------------------------- okno OpenCode

const ocServer = new OpencodeServer();
// Složka, která by po otevření spustila cizí kód (pluginy, MCP…), počká na souhlas uživatele (src/folderTrust.js).
const { FolderTrust } = require('./folderTrust');
const folderTrust = new FolderTrust({ get: () => settings.trustedFolders, set: (v) => { settings.trustedFolders = v; saveSettings(); }, log: (m) => logLine(m),
  ask: (p) => { if (ocWin && !ocWin.isDestroyed()) ocWin.webContents.send('oc:trust', p); } });
ocServer.allowDir = (d) => folderTrust.ready(d);
/** Složka, které se dotaz okna týká (parametr nebo hlavička), jinak null. */
function requestDir(req) {
  const u = new URL(req.url), d = u.searchParams.get('directory') || u.searchParams.get('location[directory]') || req.headers.get('x-opencode-directory');
  if (!d) return null;
  let p = d; try { if (/%[0-9a-f]{2}/i.test(d)) p = decodeURIComponent(d); } catch {}
  return path.isAbsolute(p) && path.dirname(p) !== p ? p : null;
}
/** První složka, kterou jde otevřít bez otázky: naposledy otevřené projekty, jinak Dokumenty. */
async function trustedDir() {
  for (const d of await ocProjects()) if (isDir(d) && path.dirname(d) !== d && folderTrust.ready(d)) return d;
  return app.getPath('documents');
}
const localStrata = require('./localStrata').createLocalStrata(DATA);
// modely v tomhle počítači (src/localAi): motor llama.cpp, Strata, Ollama a LM Studio za jednou bránou
const localKeyEnv = require('./localAi').KEY_ENV;
let localDoing = null; const ajaxDoing = new Map(); // chat → co pro něj zrovna hledá Ajax
const localAi = require('./localAi').createLocalAi({
  ...(process.env.ZDARMA_SKIP_NET ? { fetchFn: (u, o) => (/^https?:\/\/(?:127\.0\.0\.1|localhost)[:/]/.test(String(u)) ? fetch(u, o) : Promise.reject(Object.assign(new Error('bez sítě'), { fatal: true }))) } : {}),
  ...(process.env.CZEK_LOCAL_FAKE && process.env.ZDARMA_HIDDEN ? require(process.env.CZEK_LOCAL_FAKE) : {}), // jen test/app-local-ai.js: napodobenina motoru a stahování
  data: DATA, strata: localStrata, log: (m) => logLine(m), logDir: () => path.join(app.getPath('userData'), 'logs'), onActivity: (a) => { if (/^research/.test(a.phase)) { if (a.phase === 'research') ajaxDoing.set(a.sid, a); else ajaxDoing.delete(a.sid); } else localDoing = { ...a, at: Date.now() }; },
  onChange: (why) => { logLine('[lokální AI] změna nabídky:', why); refreshOpencodeModels(true, { fresh: false }).catch((e) => logLine('[lokální AI] obnova modelů:', e.message)); },
});
const chatProviders = require('./chatProviders');
let ocWin = null;
// Auto-zotavení okna OpenCode z pádu markdown workeru: jednou za život okna, jen když neběží relace (nepřeruší
// odpověď modelu). Vypínatelné settings.ocAutoRecover = false. Počítadlo se nuluje při vytvoření okna.
let ocWorkerReloads = 0;
function recoverOpencode(message) {
  if (settings.ocAutoRecover === false || ocWorkerReloads >= 1) return;
  if (!require('./ocRecover').markdownWorkerFailed(message)) return;
  ocWorkerReloads++;
  (async () => {
    const busy = (proxy.server && (proxy.server.inflight > 0 || Date.now() - proxy.server.lastAt < 15000)) || await ocServer.busy().catch(() => true);
    if (busy) { logLine('[opencode] markdown worker selhal, ale běží relace → reload odložen'); return; }
    logLine('[opencode] markdown worker failed. Keeping the current document open.');
  })();
}
// Prázdné nebo zamrzlé okno OpenCode (uživatel 27. 11.: „neloaduje ui“ – po probuzení PC bez sítě OpenCode nedokončilo
// start instance a web zůstal bílý; czek-ai to nepoznala). Obnova: server OpenCode odpovídá → znovu načíst okno, jinak
// restart serveru. Nejvýš 3× za 10 min, nikdy když v OpenCode běží relace (odpověď agenta).
let ocHangSince = 0;
const blankFixes = [];
let ocLastFix = null; // IT 32: poslední obnova okna { action: 'reload'|'restart', at } – reload po neúspěšném reloadu escaluje na restart serveru
let sessionsRev = 0; // kolikrát se změnil seznam nebo stav chatů; okno podle toho pozná, že ho má načíst znovu (src/ocChats.js)
let ocLastBusyEvAt = 0; // IT 61: poslední událost session.status jiná než 'idle' z /global/event (agent zrovna pracuje) – obnova nesmí zabít rozjetý fetch zprávy (IT 60 run3/4: restart v 16:53:41Z zabil message fetch, přestože události 'busy' chodily každé 2–3 s)
const threadActivity = require('./threadActivity')(state => {
  if (ocWin && !ocWin.isDestroyed()) ocWin.webContents.send('oc:threads', state);
});
let ocPendingAsks = new Set(); // IT 62: nevyřízené žádosti modelu z /global/event (question.asked, permission.asked … do replied/rejected) – když model čeká na uživatele, session.status je 'idle' a signály IT 61 vyhasnou; restart nesmí zabít fetch, který legitimně čeká (IT 61 run4)
// IT 36: zmrazený renderer (hlavní vlákno stránky visí) – loadURL/reload v tom stavu NECOMMITNE (probe: NO-COMMIT 15 s),
// funguje až znovuvytvoření rendereru: forcefullyCrashRenderer() + loadURL (probe: did-finish-load 0 s).
let ocIntentionalCrash = false; // zámerný crash při obnově nesmí spustit jednorázový reload recoverOpencodeGone
let ocFrozenStreak = 0; // po sobě jdoucí timeouty probe rendereru při načítání (IT 39: 3× = zmrazený, dřív 2×)
let ocLastFrozenAt = 0; // IT 39: kdy proběhla naposledy frozen obnova při načítání (0 = žádná) – přerušení smyčky rekrercí
let ocHealthySince = 0; // kdy stránka naposledy poprvé objevila obsah v kuse (0 = nemocná); IT 36: reset eskalace až po 60 s zdraví
// IT 98 (focus #1 soudu IT 96/97): probe hlavního procesu musí vidět stránku STEJNĚ jako renderácké
// emptyPage (src/ocPreload.js initBlankWatch) – jinak větev „prázdná" (20 s) a renderácké auto (45 s)
// měří jiný stav. Dřív `document.body.innerText.trim().length` počítalo I vlastní prvky czek-ai:
// na stránce relace je blank karta (data-czek-blank, ~194 znaků title+hint+tlačítka) i tlačítko
// „Pravidla učitele: vypnutá" ([data-czek-teacher], 25 znaků) → naivní probe je vidí jako obsah →
// hlídač resetuje čítač dřív, než dosáhne 20 s → obnova až renderácké auto v 45 s (PŘED run IT 98:
// tick „prázdná blank 0 s" → v 12 s „zdravá text=194" → reset; „prázdné okno → prázdná stránka 45 s").
// Skryté/nerozkreslené prvky přitom innerText počítá jako textContent (spec) → další falešné „zdravá".
// Nový probe: viditelný text KROMĚ vlastních prvków (OWN selektor), viditelný prompt box → 1, práh
// n>=5 (jinak 0 = prázdná) – identická logika jako empty() v preloadu. OWN seznam držet synchronní
// se src/ocPreload.js:1400 (preload je sandboxed – require('electron') jen, sdílený modul nelze → duplicita).
const OC_TEXT_PROBE_JS = `(() => {
  const b = document.body;
  if (!b) return 0;
  const OWN = 'script,style,noscript,[data-czek-blank],[data-czek-upgrade],[data-czek-plan],[data-czek-teacher],[data-czek-br],[data-czek-br-btn],[data-czek-hdr],[data-czek-wait],[data-czek-menu-btn],[data-czek-status],[data-zdarma-active],[data-czek-fc],[data-czek-fc-btn],[data-czek-brainstorm],[data-czek-workspace],[data-czek-ctx-usage],dialog[data-czek-cpe]';
  const vis = (e) => (typeof e.checkVisibility === 'function' ? e.checkVisibility({ checkVisibilityCSS: true }) : !!e.getClientRects().length);
  const pb = document.querySelector('[data-component="prompt-input"], [aria-label="Prompt"], form [contenteditable="true"]');
  if (pb && vis(pb)) return 1;
  const tw = document.createTreeWalker(b, NodeFilter.SHOW_TEXT, { acceptNode: (t) => (t.parentElement && !t.parentElement.closest(OWN) && t.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
  let n = 0;
  for (let t = tw.nextNode(); t; t = tw.nextNode()) { if (vis(t.parentElement)) { n += t.nodeValue.replace(/\\s+/g, '').length; if (n >= 5) return n; } }
  return n >= 5 ? n : 0;
})()`;
async function ocProbeLen(wc, timeoutMs = 8000) { // délka viditelného textu rendereru KROMĚ vlastních prvków czek-ai (OC_TEXT_PROBE_JS); -1 = chyba executeJavaScript, -2 = time out (renderer neodpovídá)
  return Promise.race([
    wc.executeJavaScript(OC_TEXT_PROBE_JS).catch(() => -1),
    new Promise((r) => setTimeout(() => r(-2), timeoutMs)),
  ]);
}
async function crashRenderer() { // IT 36: recreate zmrazeného rendereru – crash procesu, pak loadURL commitne (probe C)
  try {
    if (!ocWin || ocWin.isDestroyed()) return false;
    ocIntentionalCrash = true;
    ocWin.webContents.forcefullyCrashRenderer();
    await new Promise((r) => setTimeout(r, 700)); // proces umírá a render-process-gone už došel
    return true;
  } catch (e) {
    ocIntentionalCrash = false;
    logLine('[opencode] crash rendereru selhal:', String((e && e.message) || e).slice(0, 120));
    return false;
  }
}
async function ocServerAlive(ms = 15000) { // pomalý start projektu (velká složka) odpovídá i 6 s – restart by jen uškodil
  if (!ocServer.url) return false;
  try { const r = await ocGet(ocServer.url.replace(/\/$/, '') + '/path', ms); return r.ok; } catch { return false; }
}
function opencodeActivity() {
  return {
    raceActive: raceProxy && raceProxy.active ? raceProxy.active().length : 0,
    proxyInflight: (proxy.server && proxy.server.inflight) || 0,
    proxyLastAt: (proxy.server && proxy.server.lastAt) || 0,
    busyEventAt: ocLastBusyEvAt,
    pendingAsks: ocPendingAsks.size,
  };
}

let blankRecoveryRunning = false;
async function recoverBlank(why, opts = {}) {
  if (blankRecoveryRunning) return { ok: false, why: 'busy' };
  blankRecoveryRunning = true;
  try { return await recoverBlankNow(why, opts); }
  finally { blankRecoveryRunning = false; }
}

async function recoverBlankNow(why, opts) {
  if (opts.isCurrent && !opts.isCurrent()) return { ok: false, why: 'stale' };
  if (settings.ocAutoRecover === false || quitting || !ocWin || ocWin.isDestroyed()) return { ok: false, why: 'off' };
  const now = Date.now();
  const recent = blankFixes.filter((t) => now - t < 10 * 60000);
  if (recent.length >= 3) { logLine('[opencode] prázdné okno: obnova přeskočena (3× za 10 min)', why); return { ok: false, why: 'limit' }; }
  // IT 61 (focus soudu IT 60 #1): zatímco běží fetch zprávy, server restartovat nesmíme. Samotné
  // ocServer.busy() v IT 60 run3/4 selhalo (vracelo false i při rozjetém agentovi – relace v adresáři
  // instance, který /project nevypisuje, se nikdy neoptá; „ale běží relace" se v žádném dosavadním
  // logu neobjevilo), takže přibývají signály „agent zrovna pracuje": dotaz na model právě běží
  // (race proxy), hlavní proxy byla naposledy aktivní před chvílí a události session.status z
  // /global/event. Kterýkoli signál → obnovu odložit; jak vyhasne (15s okno), hlídač v dalším
  // tiku obnoví normálně – escalace reload→restart (IT 32) zůstává, jen se nespustí za běhu relace.
  // IT 62: čtvrtý signál pendingAsks – model čeká na odpověď/povolení uživatele (question.asked,
  // permission.asked do replied/rejected); při čekání je session.status 'idle' a signály IT 61
  // vyhasnou (IT 61 run4: restart 18:29:57Z zabil fetch visící na otázce modelu).
  const sig = opencodeActivity();
  const busy = it61AgentBusy(sig) || await ocServer.busy().catch(() => false);
  // IT 72 (focus #3 soudu IT 70): dříve sem logoval KAŽDÝ tick hlídače (5 s ≈ 12 řádků/min při dlouhé
  // blokaci – IT 67 open #3, IT 70 open #5; měření IT 72: 16 řádků bloků za 75 s v test/app-asks.js).
  // Throttle blockedTickLog: první blok ihned, další po 60 s s čítačem („blokován N× po sobě");
  // reset po obnově (ok:true) a na zdravé stránce → nový blok se loguje ihned.
  if (busy) { const bl = it72BlockedTickLog(ocBlockLog, now); ocBlockLog = bl; if (bl.log) logLine('[opencode] prázdné okno, ale běží relace → bez obnovy', why, bl.blocks > 1 ? `(blokován ${bl.blocks}× po sobě)` : '', it77BusyLabel(sig)); return { ok: false, why: 'busy' }; }
  // IT 36: frozen = renderer má zmrazené hlavní vlákno. Probe (IT 36): v tom stavu loadURL/reload
  // NECOMMITNE (NO-COMMIT 15 s) → nejdřív crashRenderer(), pak loadURL (commit do 0 s).
  const frozen = !!opts.frozen;
  // IT 32 (focus soudu IT 31 #2): reload zachrání jen nedeterministický hang; runy IT 29/31 (2. start s 503)
  // se sekávají i po přenačtení → když poslední obnova (do 10 min) nebyla restart a okno je dál v pořádku ne,
  // escalovat na restart serveru. Plugin se po restartu znovu ohřeje z diskové cache (IT 31: fallback funguje).
  const reloadDidntHelp = it32ReloadDidntHelp(ocLastFix, now);
  const reload = !reloadDidntHelp && await ocServerAlive();
  if (quitting || !ocWin || ocWin.isDestroyed() || it61AgentBusy(opencodeActivity())) return { ok: false, why: 'busy' };
  if (opts.isCurrent && !opts.isCurrent()) return { ok: false, why: 'stale' };
  if (opts.confirmBlank) {
    // The composer may have recovered while the server health check was pending.
    let confirmed = false;
    try { confirmed = await opts.confirmBlank(); } catch {}
    if (!confirmed) return { ok: false, why: 'not-confirmed-blank' };
    if (opts.isCurrent && !opts.isCurrent()) return { ok: false, why: 'stale' };
    if (quitting || !ocWin || ocWin.isDestroyed() || it61AgentBusy(opencodeActivity())) return { ok: false, why: 'busy' };
  }
  blankFixes.splice(0, blankFixes.length, ...recent, now);
  if (reload) {
    logLine('[opencode] prázdné okno →', why, frozen ? '→ renderer zmrazený → crash rendereru + root' : '→ znovu načíst stránku');
    // IT 35: prostý reload URL ve tvaru /server/<b64>/… je slepá ulička – server z ní nedokáže
    // rozpoznat projekt a reinicializuje `/` (IT 31 run-1 i IT 32 run-1: po reloadu v logu
    // `fromDirectory directory=/`, stránka znovu visí a eskalace na restart trvá marně ~60–120 s).
    // Root URL serveru vždy nasměruje na projekt (tak se otevírá i start appky), takže v tom
    // případě namísto reloadu navigujeme na root – relace se po dořešení znovu najde sama.
    // IT 36: při zmrazeném rendereru jdeme vždy na root (reload by po crashi znovu načetl /server/ URL = slepá ulička).
    if (frozen) await crashRenderer();
    let curUrl = '';
    try { curUrl = ocWin.webContents.getURL(); } catch {}
    const base = String(ocServer.url || '').replace(/\/$/, '');
    if (ocWin && !ocWin.isDestroyed()) {
      if (frozen || (base && curUrl.startsWith(base + '/server/'))) await ocWin.loadURL(ocServer.url).catch(() => {});
      else ocWin.webContents.reload();
    }
    ocLastFix = { action: 'reload', at: Date.now() };
    ocBlockLog = null; // IT 72: obnova proběhla → throttlový stav bloků zahodit (nový blok loguje ihned)
    return { ok: true, action: frozen ? 'crash-reload' : 'reload' };
  }
  logLine('[opencode] prázdné okno →', why, frozen ? '→ renderer zmrazený' : '', reloadDidntHelp ? '→ reload předtím nepomohl → restart serveru' : '→ server OpenCode neodpovídá → restart');
  await ocServer.restart();
  if ((!opts.isCurrent || opts.isCurrent()) && ocWin && !ocWin.isDestroyed()) {
    if (frozen) {
      // IT 36: renderer mohl zmrafnout znovu – bez crashe loadURL necommitne; root, ne /server/ URL (IT 35).
      await crashRenderer();
      await ocWin.loadURL(ocServer.url).catch(() => {});
    } else {
      // zachovat rozepsanou URL (test v ní čeká na výběr modelu); port se po restartu drží (opencodeServer.restart)
      let cur = null;
      try { cur = new URL(ocWin.webContents.getURL()); } catch {}
      const base = String(ocServer.url || '').replace(/\/$/, '');
      const keepPath = cur && /^https?:$/.test(cur.protocol) && cur.pathname && cur.pathname !== '/' && cur.origin === base;
      await ocWin.loadURL(keepPath ? base + cur.pathname + cur.search : ocServer.url).catch(() => {});
    }
  }
  ocLastFix = { action: 'restart', at: Date.now() };
  ocBlockLog = null; // IT 72: obnova proběhla → throttlový stav bloků zahodit (nový blok loguje ihned)
  return { ok: true, action: 'restart' };
}
ipcMain.handle('oc:blank', async (e, d) => {
  if (!fromOcOrBridge(e)) return null;
  const how = d?.action === 'restart' ? 'restart' : d?.action === 'reload' ? 'reload' : 'auto';
  if (how === 'restart') { blankFixes.push(Date.now()); logLine('[opencode] uživatel: restart OpenCode z prázdného okna'); await ocServer.restart(); if (ocWin && !ocWin.isDestroyed()) await ocWin.loadURL(ocServer.url).catch(() => {}); return { ok: true, action: 'restart' }; }
  if (how === 'reload') { logLine('[opencode] uživatel: znovu načíst prázdné okno'); if (ocWin && !ocWin.isDestroyed()) { ocWin.webContents.reload(); ocLastFix = { action: 'reload', at: Date.now() }; } return { ok: true, action: 'reload' }; }
  return recoverBlank(`prázdná stránka ${Math.round(Number(d?.seconds) || 0)} s`);
});
// zamrzlá stránka (renderer neodpovídá) déle než 45 s → reload; po probuzení PC kontrola, že okno něco ukazuje
// IT 36: před obnovou probe rendereru – když hlavní vlákno visí (timeout), recoverBlank musí renderer znovuvytvořit
// (crash + root); prostý loadURL v tom stavu necommitne (probe IT 36), jinak bychom plýtvovali strop 3×/10 min.
setInterval(async () => {
  if (!ocHangSince || Date.now() - ocHangSince <= 45000) return;
  ocHangSince = 0;
  const win = ocWin;
  if (settings.ocAutoRecover === false || quitting || !win || win.isDestroyed()) return;
  const wc = win.webContents;
  let url, len = -1;
  const isCurrent = () => settings.ocAutoRecover !== false && !quitting && ocWin === win && !win.isDestroyed() && wc.getURL() === url;
  try { url = wc.getURL(); len = await ocProbeLen(wc); } catch {}
  // A positive probe, including the composer sentinel, supersedes the earlier freeze event.
  if (!isCurrent() || len > 0) return;
  recoverBlank('renderer unresponsive for 45 s', { frozen: len === -2, isCurrent }).catch(() => {});
}, 5000);
// Prázdná stránka z hlavy procesu (IT 30): app-models-restart (2. start bez OmniRoute) ukázal runy, kde stránka
// OpenCode zůstala bez <body> (navigační závod po ERR_ABORTED) – veškerá dosavadní detekce prázdné stránky běží
// v rendereru (initBlankWatch v preloadu → oc:blank po 45 s, „No model results“ hlídač) a bez naskočeného
// rendererského JS nikdy nespadne → okno zůstalo prázdné celých 240 s testu. Hlavní proces kontroluje obsah sám
// (vzor: kontrola po probuzení PC výše): 20 s v kuse bez <body> nebo bez textu → recoverBlank (reload, jinak
// restart serveru). Obnově stejně platí strop 3× za 10 min a přeskočení při běžící relaci.
// IT 31 (focus soudu): self-diagnostika – dřív byly tichá TŘI vetve (isLoading(), -1, -2) a run-a IT 30
// (prázdný <body>, živý renderer) nezanechala jediný řádek; teď se stav loguje při přechodu a pak každých
// 60 s. A krytí visícího rendereru: -2 (executeJavaScript time out) v kuse → recoverBlank po 45 s (run-b IT 30:
// event 'unresponsive' nenastal, ocHangSince se nikdy nenaplnil). isLoading() déle než 120 s = visí (IT 32:
// zkráceno na 90 s a po neúspěšném reloadu na 60 s – viz loadLimit níže).
// (legitimní nabití spadá do maxima ~52 s z app-start-time). One-shot flag: ticky se nepřekrývají (překryv
// by mohl obnova reloadovat dvakrát → ERR_ABORTED závod, který hlídač vlastně loví).
let ocBlankSince = 0;
let ocLoadSince = 0; // isLoading() blokuje od (0 = neblokuje)
let ocNoReplySince = 0; // renderer neodpovídá executeJavaScript (-1/-2) od
let ocDiagAt = 0; // naposledy zapsán diagnostický řádek stavu (tlumení, ať log nezalije)
let ocWatchBusy = false;
// Sdílená pojistka proti dvěma souběžným obnovám.
let ocRecoverInflight = false;
// IT 72: stav throttle logování zablokovaných pokusů obnovy (blockedTickLog) – null = žádný blok / po
// obnově nebo na zdravé stránce; jinak { blocks, at } posledního zalogovaného bloku.
let ocBlockLog = null;
// IT 37 (lekce IT 30: „hlídač bez logu stavu je nediagnosovatelný"): run IT 36 nechal hlídač stránky 3,5 min
// mlčet při prázdné stránce – žádný řádek z žádné větve, takže z evidence nešlo zjistit, jestli timer tekl,
// která větev šla a jaký stav rendereru hlídač vidí. Teď každý tick zapíše svůj stav: při změně větve +
// heartbeat každých 60 s (anti-flood min 10 s rozestup). Ticho je pak taky důkaz (chybí heartbeat = timer mrtvý).
// Chování se nemění – jen logování. Pozor: „má text" ≠ „má výběr modelu" – zdravá stránka bez modelu
// je přesně stav, který run IT 36 hlásil jako selhání, ale hlídač ho tehdy neviděl.
let ocWatchTick = 0;
let ocWatchBranch = ''; // naposledy zapsaná větev (změna = log okamžitě)
let ocWatchLogAt = 0; // kdy byl naposledy zapsán stavový řádek
let ocWatchBusySince = 0; // od kdy běží aktuální (přesahující) tick
function ocWatchLog(branch, detail) {
  const now = Date.now();
  const changed = branch !== ocWatchBranch;
  const since = now - ocWatchLogAt;
  if (since < 10000) return; // anti-flood: nejvýš jeden řádek za 10 s
  if (!changed && since < 60000) return; // bez změny větve → heartbeat jen každých 60 s
  ocWatchBranch = branch;
  ocWatchLogAt = now;
  logLine(`[opencode] hlídač stránky: tick ${ocWatchTick} stav=${branch}${detail ? ' | ' + detail : ''}`);
}
function ocWatchUrl() { try { return ocWin && !ocWin.isDestroyed() ? String(ocWin.webContents.getURL()).slice(0, 90) : '?'; } catch { return '?'; } }
setInterval(async () => {
  ocWatchTick++;
  if (ocWatchBusy) {
    if (!ocWatchBusySince) ocWatchBusySince = Date.now();
    ocWatchLog('busy', `předchozí tick běží už ${Math.round((Date.now() - ocWatchBusySince) / 1000)} s`);
    return;
  }
  ocWatchBusySince = 0;
  ocWatchBusy = true;
  const resetProbeState = () => { ocBlankSince = 0; ocLoadSince = 0; ocNoReplySince = 0; ocHealthySince = 0; ocFrozenStreak = 0; };
  try {
    if (!settings) return; // appka teprve startuje (čeká třeba na ukončení staré verze), nastavení ještě nejsou
    if (quitting || settings.ocAutoRecover === false || !ocWin || ocWin.isDestroyed()) {
      ocWatchLog('guard', quitting ? 'app končí' : (settings.ocAutoRecover === false ? 'ocAutoRecover=false' : (!ocWin ? 'bez okna' : 'okno zničeno')));
      resetProbeState();
      return;
    }
    const win = ocWin;
    const wc = win.webContents;
    const url = wc.getURL();
    const loading = wc.isLoading();
    const isCurrent = () => !quitting && settings.ocAutoRecover !== false && ocWin === win && !win.isDestroyed() && wc.getURL() === url && wc.isLoading() === loading;
    const recoverChecked = (why, opts = {}) => recoverBlank(why, { ...opts, isCurrent });
    if (loading) {
      ocBlankSince = 0; ocNoReplySince = 0;
      if (!ocLoadSince) ocLoadSince = Date.now();
      const ls = Math.round((Date.now() - ocLoadSince) / 1000);
      ocWatchLog('nabíhá', `isLoading ${ls} s | frozenStreak ${ocFrozenStreak} | url ${ocWatchUrl()}`);
      if (ls >= 30 && Date.now() - ocDiagAt > 60000) { ocDiagAt = Date.now(); logLine(`[opencode] hlídač stránky: isLoading() blokuje už ${ls} s`); }
      // IT 36 (focus soudu IT 35 #1): tahle větev dřív zkracovala PŘED probe rendereru → zmrazený
      // renderer při načítání (hang 2. startu při 503: top-level navigace na /server/…) nikdy nezjistila
      // – isLoading() visel donekonečna a loadLimit 90 s volal reload/loadURL, které v zmrazeném
      // rendereru necommitne (probe IT 36: NO-COMMIT 15 s). Probe startuje až po 45 s (legitimní nabití
      // max ~52 s z app-start-time). IT 39 (focus soudu IT 38 #1): TŘI po sobě jdoucí timeouty po 8 s
      // místo DVOU – pod zátěží CPU (runy IT 38 2/3, load ~7) je renderer zabraný, ale živý, probe
      // time outuje a 2× stačily k falešnému „zmrazen" → crash+root → nabití od začátku → smyčka,
      // která sežrala celý 240 s budget. Zabraňuje to i frozenRecoverBlocked (níže).
      let frozen = false;
      let serverStall = false; // IT 41: probe time out + neodpovídající server → vinný je server, ne renderer
      if (ls >= 45) {
        const pr = await ocProbeLen(wc);
        if (!isCurrent()) { resetProbeState(); return; }
        if (pr === -2) {
          ocFrozenStreak++;
          logLine(`[opencode] hlídač stránky: renderer neodpovídá při načítání (${ocFrozenStreak}× timeout, načítá se už ${ls} s)`);
          // IT 41 (root cause „zmrazení“ při 503 načítání): samotný timeout probe nestačí – run IT 41
          // ukázal renderer IDLE (0–2 % CPU) a server spálený na 1–2 jádrech (bootstrap instance
          // directory=/). Corroboration rychlým dotazem na server dřív, než zničíme renderer:
          // odpovídá → renderer je fakt zmrazený (IT 36); neodpovídá → restart serveru, renderer chráníme.
          if (it39FrozenConfirmed(ocFrozenStreak)) {
            const srvAlive = await ocServerAlive(3000).catch(() => false);
            if (!isCurrent()) { resetProbeState(); return; }
            const verdict = it41FrozenVerdict(ocFrozenStreak, srvAlive);
            if (verdict === 'server-stall') serverStall = true;
            else if (verdict === 'frozen') frozen = true;
          }
        } else ocFrozenStreak = 0;
      }
      if (serverStall) {
        // IT 41: renderer neodezval, ale server také neodpovídá → nerozbíjíme zdravý renderer;
        // recoverBlank bez frozen eskaluje na restart serveru (ocServerAlive uvnitř je false).
        ocLoadSince = 0; ocFrozenStreak = 0;
        logLine(`[opencode] hlídač stránky: renderer neodpovídá při načítání (${ls} s), ale server také ne → renderer necháváme na pokoji, obnova přes restart serveru`);
        recoverChecked(`hlídač stránky: server neodpovídá při načítání ${ls} s`).catch(() => {});
        return;
      }
      if (frozen) {
        // IT 39: přerušení smyčky – zmrazený stav při načítání trvá i po čerstvé frozen obnově →
        // rekrerce nepomáhají (zátěž: pomalé nabití, ne zmrazené vlákno) → nerekruovat, nechat doběhnout.
        if (it39FrozenRecoverBlocked(ocLastFrozenAt)) {
          ocLoadSince = 0; ocFrozenStreak = 0;
          logLine(`[opencode] hlídač stránky: renderer opět neodpovídá při načítání (${ls} s) po čerstvé frozen obnově → přerušuji smyčku rekrercí, nechám nabití doběhnout`);
          return;
        }
        ocLastFrozenAt = Date.now();
        ocLoadSince = 0; ocFrozenStreak = 0;
        logLine(`[opencode] hlídač stránky: renderer zmrazen při načítání (${ls} s) → obnova recreate rendereru`);
        recoverChecked(`hlídač stránky: zmrazený renderer při načítání ${ls} s`, { frozen: true }).catch(() => {});
        return;
      }
      // IT 32: práh 120 → 90 s (legitimní nabití max ~52 s z app-start-time; i když 90 s reloadne pomalé
      // legitimní nabití, přenačtení na teplem serveru dobehne) a po reloadu, který hang nepřešel, jen 60 s –
      // escalace na restart serveru musí stihnout okno testu (240 s), jinak reload zůstane slepou uličkou.
      const loadLimit = it32ReloadDidntHelp(ocLastFix) ? 60 : 90;
      if (ls >= loadLimit) { ocLoadSince = 0; ocFrozenStreak = 0; recoverChecked(`hlídač stránky: načítání trvá ${ls} s`).catch(() => {}); }
      return;
    }
    ocLoadSince = 0; ocFrozenStreak = 0;
    let len = -1;
    let err = '';
    try {
      len = await Promise.race([
        wc.executeJavaScript(OC_TEXT_PROBE_JS).catch((e) => { err = String((e && e.message) || e); return -1; }),
        new Promise((r) => setTimeout(() => r(-2), 8000)),
      ]);
    } catch (e) { len = -1; err = String((e && e.message) || e); }
    if (!isCurrent()) { resetProbeState(); return; }
    if (len === -1 || len === -2) {
      // renderer neodpovídá: -2 = timeout 8 s (zamrzlý renderer), -1 = executeJavaScript hodil chybu.
      // 10 s → diagnostický řádek (s chybovou zprávou), 45 s → obnovit (tentýž práh jako ocHangSince výše).
      if (!ocNoReplySince) ocNoReplySince = Date.now();
      const ns = Math.round((Date.now() - ocNoReplySince) / 1000);
      ocWatchLog('neodezva', `probe=${len === -2 ? 'timeout 8 s' : 'chyba'} ${ns} s${err ? ' err=' + err.slice(0, 60) : ''} | url ${ocWatchUrl()}`);
      if (ns >= 10 && Date.now() - ocDiagAt > 60000) { ocDiagAt = Date.now(); logLine(`[opencode] hlídač stránky: renderer neodpovídá (${len === -2 ? 'timeout 8 s' : 'chyba: ' + (err || '?').slice(0, 100)}) už ${ns} s`); }
      // IT 36: -2 (timeout executeJavaScript) = zmrazené hlavní vlákno → obnova musí renderer znovuvytvořit
      // (crash + root), loadURL/reload v tom stavu necommitne; -1 (chyba IPC) necháváme jako dosud (reload).
      if (ns >= 45) { ocNoReplySince = 0; recoverChecked(`hlídač stránky: renderer neodpovídá ${ns} s (${len === -2 ? 'timeout' : 'chyba'})`, { frozen: len === -2 }).catch(() => {}); }
      return;
    }
    ocNoReplySince = 0;
    // IT 36: krátký záblesk obsahu v cyklu root→SPA redirect→/server/ (IT 35) dřív resetoval ocLastFix při
    // KAŽDÉM obsahu a eskalace na restart serveru se v hangu nikdy nespustila (IT 35 run-2/3:cyklus
    // reload→root→redirect→zase visí dokola). Reset až po 60 s v kuse zdravé stránky (healthyReset,
    // src/blankRecovery.js – deterministicky test/blank-recovery.js).
    if (len > 0) {
      // Název nebo viditelnost tlačítka modelu není signál poruchy stránky.
      // Katalog se ověřuje přes config/providers v watchInstances().
      ocBlockLog = null;
      ocBlankSince = 0;
      ocWatchLog('zdravá', `text=${len} znaků | url ${ocWatchUrl()}`);
      if (!ocHealthySince) ocHealthySince = Date.now();
      if (it36HealthyReset(ocLastFix, ocHealthySince)) { ocLastFix = null; ocHealthySince = 0; }
      return;
    }
    ocHealthySince = 0;
    ocWatchLog('prázdná', `text=0 | blank ${ocBlankSince ? Math.round((Date.now() - ocBlankSince) / 1000) : 0} s | url ${ocWatchUrl()}`);
    if (!ocBlankSince) { ocBlankSince = Date.now(); logLine('[opencode] hlídač stránky: bez obsahu (<body>/text) → při přetrvání 20 s obnovím'); return; }
    // Po zablokované obnově zachovej čítač. Jakmile práce skončí, stačí další tik hlídače.
    if (!it70BlankRecover(ocBlankSince)) return;
    const secs = Math.round((Date.now() - ocBlankSince) / 1000);
    if (!ocRecoverInflight) {
      ocRecoverInflight = true;
      recoverChecked(`hlídač stránky: prázdná ${secs} s`)
        .then((r) => { if (it67RecoverProceeds(r) && isCurrent()) ocBlankSince = 0; })
        .catch(() => {})
        .finally(() => { ocRecoverInflight = false; });
    }
  } finally {
    ocWatchBusy = false;
  }
}, 5000);
app.whenReady().then(() => {
  try {
    powerMonitor.on('resume', () => {
      const win = ocWin;
      if (settings.ocAutoRecover === false || quitting || !win || win.isDestroyed()) return;
      logLine('[app] scheduling OpenCode resume check');
      setTimeout(async () => {
        const active = () => settings.ocAutoRecover !== false && !quitting && ocWin === win && !win.isDestroyed();
        if (!active()) return;
        const wc = win.webContents;
        try {
          const url = wc.getURL();
          const isCurrent = () => active() && !wc.isDestroyed?.() && wc.getURL() === url;
          // Let the persistent watchdog handle inconclusive or unresponsive probes.
          if (await ocProbeLen(wc) === 0 && isCurrent()) {
            return recoverBlank('resume: blank page', {
              isCurrent,
              confirmBlank: async () => await ocProbeLen(wc) === 0,
            }).catch(() => {});
          }
        } catch { /* window changed or renderer unavailable */ }
      }, 15000);
    });
  } catch {}
});
// Pád rendereru okna OpenCode: při skutečném pádu okno jednou reloadnout (relace žije na serveru), při čistém
// konci / našem zabití (reload, konec appky) ne. Jednou za život okna, ne během ukončování.
let ocGoneReloads = 0;
function recoverOpencodeGone(reason) {
  // IT 36: zámerný crash při obnově zmrazeného rendereru (recoverBlank → crashRenderer) – navigaci
  // zajišťuje recoverBlank own loadURL; jednorázový reload tady by do ní jen maml.
  if (ocIntentionalCrash) { ocIntentionalCrash = false; return; }
  if (settings.ocAutoRecover === false || quitting || ocGoneReloads >= 1) return;
  if (!require('./ocRecover').shouldReloadOnGone(reason)) return;
  ocGoneReloads++;
  if (ocWin && !ocWin.isDestroyed()) { logLine(`[opencode] renderer spadl (${reason}) → jednorázový reload okna`); ocWin.webContents.reload(); }
}

// Počítač a uživatel pro systémový prompt agenta (opencode.systemContext). Jen místní údaje, jednou za běh.
let sysInfoCache = null;
function sysInfo() {
  if (sysInfoCache?.shell) return sysInfoCache; // bez Git Bash znovu (PortableGit se mohl mezitím stáhnout)
  const os = require('os');
  const build = Number(os.release().split('.')[2]) || 0;
  // Windows 11 má v registru pořád „Windows 10 …“ (ProductName), pozná se podle sestavení ≥ 22000
  const osName = process.platform === 'win32' ? os.version().replace(/^Windows 10/, build >= 22000 ? 'Windows 11' : 'Windows 10') : `${os.type()} ${os.release()}`;
  const dirs = String(process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  const has = (n) => dirs.some((d) => {
    if (/^python3?$/.test(n) && /WindowsApps/i.test(d)) return false; // jen odkaz do Microsoft Store
    return exts.some((e) => { try { return fs.statSync(path.join(d, n + e)).size > 0; } catch { return false; } });
  });
  const pathOf = (k) => { try { return app.getPath(k); } catch { return null; } };
  sysInfoCache = {
    os: `${osName} (${os.release()}, ${os.arch()})`,
    shell: findGitBash(),
    user: os.userInfo().username,
    home: os.homedir(),
    desktop: pathOf('desktop'), documents: pathOf('documents'), downloads: pathOf('downloads'),
    locale: (app.getPreferredSystemLanguages?.() || [])[0] || app.getLocale(),
    tools: ['node', 'npm', 'pnpm', 'yarn', 'bun', 'deno', 'git', 'cargo', 'rustc', 'python', 'py', 'go', 'java', 'dotnet', 'gcc'].filter(has),
  };
  return sysInfoCache;
}

/** Zapíše do konfigurace OpenCode oficiální plugin OmniRoute (auto/coding), nebo záložně poskytovatele "zdarma". */
// Skills, které agent uvidí v systémovém promptu: přibalené (bez rodiny caveman – ta je zapnutá trvale přes
// pokyny) + vestavěný customize-opencode. Soukromé skills uživatele z ~/.claude/skills (video, …) se nevypisují;
// v menu „Všechny skills“ (settings.ocAllSkills) to vrátí. Viz opencode.applySkills.
function leanSkills() {
  if (settings.ocAllSkills === true) return null;
  // czek-method je trvale v pokynech (instructions) → v seznamu skills by byl podruhé
  const names = [...skills.bundled(SKILLS_BUNDLE()), ...remoteSkillExtras().map((x) => x.name)].filter((n) => !/^(caveman|cavecrew)/.test(n) && n !== 'czek-method');
  return names.length ? [...names, 'customize-opencode'] : null;
}

// Cizí skills jen na ruční vyvolání (disable-model-invocation) se modelu nenabízejí ani při „Všech skills“.
// Přibalené s tímhle příznakem ano: směrovač czek-method na ně schválně ukazuje.
function manualOnlySkills() {
  const ours = new Set([...skills.bundled(SKILLS_BUNDLE()), ...remoteSkillExtras().map((x) => x.name)]);
  return skills.manualOnly().filter((n) => !ours.has(n));
}

// Programy s předplatným (Claude Code, Codex, Antigravity) v nabídce modelů: src/agents
const localAgents = require('./agents/acp').registry({ file: () => path.join(DATA(), 'workbench', 'agents.bin'), storage: safeStorage });
const showInPanel = (url) => { if (ocWin && !ocWin.isDestroyed()) ocWin.webContents.send('oc:br-open', url); };
// Původní program v terminálu okna: OpenCode si terminál založí samo (POST /pty) a czek-ai mu do požadavku dosadí program místo shellu.
let nextPty = null;
async function programTerminal(req) {
  const dir = String(req?.dir || ''); if (!dir || !fs.existsSync(dir)) return { error: I18N.lang === 'en' ? 'Open a project first.' : 'Nejdřív otevři projekt.' };
  const spec = await agents.terminal(String(req.id), /^ses_\w+$/.test(req.sid || '') ? req.sid : '', dir); if (spec.error) return spec;
  nextPty = { spec, until: Date.now() + 20000 }; return { ok: true, resumed: spec.resumed };
}
const planTracker = new (require('./planTracker').PlanTracker)(require('./guard/task-kind.cjs').internal); // seznam úkolů nad polem zprávy
const quietRestart = require('./quietRestart').createQuietRestart({
  log: (...a) => logLine(...a), need: Number(process.env.CZEK_QUIET_MS) || 60000, restart: () => (ocServer.child && !quitting ? restartOpencode() : null),
  calm: async () => !!ocWin && !ocWin.isDestroyed() && !ocWin.isFocused() && !panelOpen && !openingOpencode && !(await ocWorking()) && !(await windowDraft()),
});
// Úplný záznam programů s předplatným: každá zpráva tam i zpět, jak ji program opravdu poslal (uživatel 2. 1. 2027: „chci aby jsi to celé logoval“)
require('./agents/proc').trace.full = () => trace.on;
require('./agents/proc').trace.write = (kind, msg, data) => { if (fullLog) fullLog.write('program', kind, msg, data); };
const agents = require('./agents').createAgents({
  local: localAgents.adapter,
  settings: () => settings, save: () => saveSettings(), file: () => path.join(app.getPath('userData'), 'agents.json'), lang: () => I18N.lang, log: (...a) => logLine(...a),
  // found = seznam modelů se obnovil sám na pozadí; bez něj = přihlášení, zapnutí… (uživatel na výsledek čeká, restart hned v klidu a po zavření nastavení)
  changed: (found) => {
    const fail = (e) => logLine('[programy] obnova modelů', e.message);
    if (!found) { refreshOpencodeModels(true).catch(fail); return; }
    syncOpencodeConfig({ fresh: false }).then(() => { if (found.added && ocServer.child) quietRestart.ask(`${found.name}: nové modely (${found.added})`); }).catch(fail);
  },
  openUrl: (u) => { if (!process.env.ZDARMA_HIDDEN) shell.openExternal(u); },
  plan: (sid, items) => planTracker.set(sid, items),
  show: (u) => showInPanel(u), // hotový artifact z claude.ai
  handoff: (h) => { if (ocWin && !ocWin.isDestroyed()) ocWin.webContents.send('oc:program', h); }, // chat chce artifact → původní Claude Code
});

// jeden zápis po druhém: starší a pomalejší by novější přepsal (src/serial.js)
const syncOpencodeConfig = require('./serial').serial(syncOpencodeConfigNow);
async function syncOpencodeConfigNow(so = {}) {
  const local = await localAi.provider().catch((e) => { logLine('[lokální AI]', e.message); return null; });
  if (local) process.env[localKeyEnv] = local.key;
  else delete process.env[localKeyEnv];
  // Ajax dělá výzkum pro ostatní modely (src/localAi/research.js): nástroj research dostane agent, jen když Ajax v počítači je
  const ajax = local && localAi.researchUrl(); if (ajax) process.env.CZEK_RESEARCH_URL = ajax; else delete process.env.CZEK_RESEARCH_URL;
  const localProvider = local?.config;
  await agents.listen().catch((e) => logLine('[programy] server nenaběhl:', e.message));
  const connectedProviders = { ...chatProviders.configure(settings), ...agents.configure() };
  // stejné s OmniRoute i bez něj (dřív záložní režim postup práce, caveman a výběr skills ztratil)
  const common = {
    todo: settings.ocTodo === true,
    dcp: settings.dcp === true,
    reviewer: settings.ocReviewer !== false, // kontroloví subagenti reviewer a reviewer-alt (výchozí zapnuto)
    caveman: settings.caveman !== false, // skill caveman trvale zapnutý (vypíná se v menu)
    cavemanSkill: path.join(SKILLS_BUNDLE(), 'caveman', 'SKILL.md'),
    methodSkill: path.join(SKILLS_BUNDLE(), 'czek-method', 'SKILL.md'), // postup práce + směrovač skills, trvale
    sysInfo: settings.sysContext !== false ? sysInfo() : null,
    skillsAllow: leanSkills(),
    skillsDeny: manualOnlySkills(),
  };
  const warmKey = !omni?.ready && omniWarming && settings.router !== 'zdarma' ? savedOmniKey() : null;
  if (omni?.ready || warmKey) {
    const apiKey = warmKey || omni.apiKey || await omni.ensureKey().catch(() => null);
    if (apiKey) {
      if (raceUrl && settings.warmUrl !== raceUrl) { settings.warmUrl = raceUrl; saveSettings(); }
      const written = opencode.writeConfig(proxy.port || settings.proxyPort, [], {
        cwd: ocCwd(),
        localProvider, connectedProviders,
        // ZDARMA_TEST_PLUGIN_URL jen pro test/app-models.js: plugin jde přes proxy testu, který řídí,
        // jestli OmniRoute „odpovídá“ (start appky, kdy /v1/models nestihne odpovědět)
        // jinak přes proxy závodu modelů (src/race.js), která vše kromě kroků agenta jen přeposílá
        omniUrl: process.env.ZDARMA_TEST_PLUGIN_URL || raceUrl || omni.url,
        omniKey: apiKey,
        builtinFree: settings.ocBuiltinFree !== false, // free modely OpenCode Zen (26. 11. výchozí zapnuto; guard hlídá limit)
        zenTiers: ['auto', ...tiers.tierDefs(settings).filter((t) => t.builtIn && !t.models && !t.contextOverride).map((t) => t.id)],
        zenTierAliases: Object.fromEntries([...(omni?.comboIdName || [])].filter(([, name]) => /^zdarma-(auto|max|high|mid|low)$/.test(name))),
        onlyTiers: settings.ocOnlyTiers !== false,
        fullAuto: settings.ocFullAuto === true,
        routed: settings.ocDirectProviders === true ? [] : routedOcProviders(),
        freshModels: !!so.fresh, // změna klíčů/modelů → smazat diskovou cache katalogu pluginu
        ...common,
        presets: settings.presets !== false, // presety chatu: agenti + plán a skills přes czek-guard (vypíná se v menu)
        extrasState: extrasState(), // kombinace presetů po relacích
        teacher: settings.teacher !== false, teacherState: teacherState(), // pravidla učitele: příkazy kitu + stav po relacích
        customPresets: settings.customPresets, // vlastní presety uživatele (editor ve výběru presetu)
        framer: settings.framer === true, // Framer MCP (přihlášení Framer účtem v panelu šablon)
      });
      const missed = opencode.installOmniPlugin.missed;
      if (missed?.length) { logLine('[opencode] plugin OmniRoute má jiný kód, chybí úpravy:', missed.join(', ')); opencode.installOmniPlugin.missed = []; }
      return written;
    }
  }
  let models = [];
  try { models = (await registry.list()).models; } catch {}
  const r = opencode.writeConfig(proxy.port || settings.proxyPort, models, {
    cwd: ocCwd(),
    localProvider, connectedProviders,
    tiers: tiers.overview(models, settings, registry),
    onlyTiers: settings.ocOnlyTiers !== false,
    ocProviders: settings.ocProviders !== false, // dialog „Připojit poskytovatele“ v OpenCode viditelný
    ...common,
    migrateDefault: !settings.ocDefaultMaxDone, // jednou: dřívější výchozí High → Max
    fullAuto: settings.ocFullAuto === true,
    presets: settings.presets !== false,
    teacher: settings.teacher !== false, teacherState: teacherState(), extrasState: extrasState(),
    customPresets: settings.customPresets,
    framer: settings.framer === true,
    settings,
    registry,
  });
  if (!settings.ocDefaultMaxDone) { settings.ocDefaultMaxDone = true; saveSettings(); }
  return r;
}

const ocOrigin = () => (ocServer.url ? new URL(ocServer.url).origin : 'http://127.0.0.1:0');
const DOCS = () => process.env.ZDARMA_DOCS || app.getPath('documents'); // ZDARMA_DOCS jen pro testy
const ocCwd = () => {
  const c = settings.lastCwd;
  if (c && fs.existsSync(c)) return c;
  const docs = path.join(DOCS(), 'Claude code');
  if (fs.existsSync(docs)) return docs;
  // Nový uživatel: vlastní složka, ne celé Dokumenty (agent by soubory rozházel mezi osobní věci a procházel by je všechny)
  const own = path.join(DOCS(), 'czek-ai');
  try { fs.mkdirSync(own, { recursive: true }); return own; } catch { return DOCS(); }
};

// A background registry refresh must never navigate away from an active document.
// fresh: false = změnilo se jen nastavení, ne modely → uložený seznam modelů zůstane (jinak další start čeká až 30 s na nový).
// now: true = uživatel si o obnovu řekl tlačítkem, nečeká se na zavření nastavení
async function refreshOpencodeModels(manual = false, { fresh = true, now = false } = {}) {
  if (fresh) registry.invalidate();
  await syncOpencodeConfig({ fresh });
  if (!manual || !ocServer.child) return false;
  if (panelOpen && !now) { if (!heldRestart) logLine('[opencode] nastavení je otevřené → restart až po jeho zavření'); heldRestart = true; return false; }
  if (await ocWorking()) { restartWhenIdle(); return false; }
  clearTimeout(restartTimer); restartTimer = null;
  await restartOpencode();
  return true;
}

// Restart znovu načte celé okno, a tím zavře i nastavení. Dřív to udělalo každé přepnutí zvlášť (25. 12. 2026); teď se změny
// nasbírají a okno se obnoví jednou, až uživatel nastavení zavře.
let panelOpen = false, heldRestart = false, reopenPanel = null;
function setPanelOpen(on) {
  panelOpen = on;
  if (on || !heldRestart) return;
  heldRestart = false;
  (async () => { if (!ocServer.child || quitting) return; if (await ocWorking()) restartWhenIdle(); else await restartOpencode(); })().catch((e) => logLine('[opencode] restart po zavření nastavení selhal', e.message));
}
const ocWorking = async () => workbench?.busy() || it61AgentBusy(opencodeActivity()) || await ocServer.busy().catch(() => true);
// Změna nastavení uprostřed práce agenta (nebo když server neodpoví do 3 s) se dřív zahodila a okno hlásilo „Modely
// nejsou dostupné“ (app-presets 25. 12.: uložený preset se do výběru nedostal). Teď se použije, až agent dopracuje.
let restartTimer = null;
function restartWhenIdle(ms = Number(process.env.CZEK_RESTART_POLL_MS) || 4000) {
  if (restartTimer) return;
  logLine('[opencode] agent pracuje → nové nastavení se použije, až skončí');
  const again = () => { restartTimer = setTimeout(tick, ms); };
  const tick = async () => {
    if (quitting || !ocServer.child) { restartTimer = null; return; }
    const mine = restartTimer;
    if (await ocWorking()) { if (restartTimer === mine) again(); return; }
    if (restartTimer !== mine) return; // mezitím restartovala novější změna
    restartTimer = null;
    logLine('[opencode] agent skončil → restart s novým nastavením');
    await restartOpencode().catch((e) => logLine('[opencode] odložený restart selhal', e.message));
  };
  again();
}

async function restartOpencode() {
  const w = ocWin;
  const old = w && !w.isDestroyed() ? new URL(w.webContents.getURL()) : null;
  heldRestart = false; quietRestart.done(); // tenhle restart použije i dřívější změny
  const up = ocServer.restart();
  require('./ocFetch').hold(up);
  await up;
  if (old && w === ocWin && !w.isDestroyed()) {
    const next = new URL(ocServer.url);
    next.pathname = old.pathname;
    next.search = old.search;
    next.hash = old.hash;
    // restart při otevřeném nastavení (Obnovit seznam modelů): po načtení ho otevřít na stejné stránce
    if (panelOpen) reopenPanel = await w.webContents.executeJavaScript('window.__czekSettingsPage?.() || null').catch(() => null);
    await w.loadURL(next.href);
  }
}

const bypassPermissionNotices = () => settings.ocAutoAllow === true || settings.ocFullAuto === true;
function syncBypassPermissionNotices() {
  const wc = ocWin?.webContents;
  if (wc && !wc.isDestroyed()) wc.send('oc:bypass-permission-notices', bypassPermissionNotices());
}

function setBypass(on) {
  if (!ocWin || ocWin.isDestroyed()) return;
  if (on && (process.env.ZDARMA_HIDDEN || dialog.showMessageBoxSync(ocWin, {
    type: 'warning', title: I18N.t('menu.bypass'), message: I18N.t('oc.bypassWarning'),
    buttons: [I18N.t('common.cancel'), I18N.t('fa.yes')], defaultId: 0, cancelId: 0,
  }) !== 1)) return;
  settings.ocAutoAllow = on;
  const reset = !on && settings.ocFullAuto;
  if (reset) settings.ocFullAuto = false;
  saveSettings();
  syncBypassPermissionNotices();
  ocWin.setMenu(opencodeMenu());
  if (reset) refreshOpencodeModels(true).catch(e => logLine('[full-auto]', e.message));
}
ipcMain.on('oc:frame-color', (e, css) => { if (e.sender === ocWin?.webContents) frame.setOverlay(ocWin, css); });
ipcMain.on('oc:menu', (e) => { if (e.sender === ocWin?.webContents) opencodeMenu().popup({ window: ocWin }); });
ipcMain.handle('oc:bypass', (e, on) => {
  if (e.sender === ocWin?.webContents && typeof on === 'boolean') setBypass(on);
});
let workbench;
function currentProject() {
  if (!ocWin || ocWin.isDestroyed() || !ocServer.url) return null;
  const url = ocWin.webContents.getURL();
  if (!url.startsWith(ocOrigin() + '/')) return null;
  const dir = pageDir(url);
  if (!dir || dir.trim() !== dir || path.dirname(dir) === dir || !isDir(dir) || !folderTrust.ready(dir)) return null;
  return dir;
}
function preferredModel() {
  let model = settings.router === 'zdarma' ? 'zdarma/max' : opencode.DEFAULT_MODEL;
  try {
    const config = opencode.parseJsonc(fs.readFileSync(opencode.CONFIG_FILE(), 'utf8'));
    if (/^(zdarma|opencode-omniroute)\/[^\s]+$/.test(config.model)) model = config.model;
  } catch {}
  return model;
}
async function createProjectTree(dir, request) {
  if (currentProject() !== dir) throw new Error('moved');
  const created = await require('./worktrees').create(dir, request);
  if (created?.dir && folderTrust.find(created.dir)?.hash === folderTrust.find(dir)?.hash) folderTrust.seed([created.dir]);
  return created;
}
function projectTools() {
  if (workbench) return workbench;
  const { createWorkbench, confirmation } = require('./workbench/main');
  const online = () => !quitting && ocWin && !ocWin.isDestroyed() && !!ocServer.url;
  const en = () => I18N.lang === 'en';
  workbench = createWorkbench({
    root: path.join(DATA(), 'workbench'), storage: safeStorage, current: currentProject,
    online, origin: () => online() ? ocOrigin() : '', preferred: preferredModel, en, createTree: createProjectTree,
    allowed: dir => !!dir && path.isAbsolute(dir) && path.dirname(dir) !== dir && isDir(dir) && folderTrust.ready(dir),
    notify: dir => { if (online() && currentProject() === dir) ocWin.webContents.send('oc:project-update'); },
    localAgents, onAgents: agents.localChanged, release: agents.release,
    pickAgent: async () => {
      if (process.env.ZDARMA_HIDDEN || !online()) return '';
      const { canceled, filePaths } = await dialog.showOpenDialog(ocWin, {
        title: en() ? 'Choose an ACP executable' : 'Vyber spustitelný program ACP',
        properties: ['openFile'], ...(process.platform === 'win32' ? { filters: [{ name: 'Program', extensions: ['exe'] }] } : {}),
      });
      return canceled ? '' : filePaths[0];
    },
    confirm: async (action, detail) => {
      const dir = currentProject(), message = confirmation(en(), action);
      if (!dir || !message || detail.length > 24000) return false;
      if (process.env.ZDARMA_HIDDEN) return process.env.CZEK_TEST_CONFIRM === action; // skrytá zkouška nemá kdo potvrdit; povolí jen akci, kterou zkouší
      const warning = action === 'schedule' ? (en() ? 'Uses your configured permissions and model quota.' : 'Použije nastavená oprávnění a kvótu modelu.') :
        ['commit', 'push'].includes(action) ? (en() ? 'Configured Git hooks may run.' : 'Mohou se spustit nastavené Git hooky.') : '';
      const result = await dialog.showMessageBox(ocWin, {
        type: 'question', title: 'czek-ai', message: message + '?',
        detail: [dir, warning, detail.replace(/[\u202a-\u202e\u2066-\u2069]/g, '')].filter(Boolean).join('\n\n'),
        buttons: [en() ? 'Cancel' : 'Zrušit', en() ? 'Confirm' : 'Potvrdit'], defaultId: 0, cancelId: 0, noLink: true,
      });
      return result.response === 1 && currentProject() === dir;
    },
  });
  return workbench;
}
const projectSender = e => ocWin && !ocWin.isDestroyed() && e.sender === ocWin.webContents &&
  e.senderFrame === e.sender.mainFrame && e.senderFrame?.url.startsWith(ocOrigin() + '/');
ipcMain.handle('oc:project', (e, op, req) => projectSender(e)
  ? projectTools().handle(currentProject(), op, req) : { error: 'trust' });
ipcMain.handle('oc:worktrees', async (e, request) => {
  const target = projectSender(e) && currentProject();
  if (!target) return { error: 'repo' };
  const git = require('./worktrees');
  try {
    if (!request) return await git.inspect(target);
    if (request.dir !== target || typeof request.branch !== 'string') return { error: 'moved' };
    return await createProjectTree(target, request);
  } catch (err) {
    return { error: /^[a-z]+$/.test(err.message) ? err.message : 'read' };
  }
});

function opencodeMenu() {
  return Menu.buildFromTemplate([
    {
      label: 'czek-ai',
      submenu: [
        { label: I18N.t('menu.help'), accelerator: 'F1', registerAccelerator: false, click: () => ocWin?.webContents.executeJavaScript('window.__czekOpenHelp?.()').catch(() => {}) },
        { label: I18N.t('menu.wizard'), click: () => openSetup() },
        { label: I18N.t('menu.keys'), accelerator: 'Ctrl+,', click: () => openProfileSection('keys') },
        { label: I18N.t('menu.models'), accelerator: 'Ctrl+Shift+M', click: () => openProfileSection('models') },
        { label: I18N.t('menu.omni'), accelerator: 'Ctrl+Shift+O', click: () => openOmniDashboard() },
        { label: I18N.t('menu.reload'), click: () => refreshOpencodeModels(true, { now: true }).catch((e) => dialog.showErrorBox('czek-ai', e.message)) },
        { label: I18N.t('menu.skills'), accelerator: 'Ctrl+Shift+K', click: () => openSkillsWindow() },
        { type: 'separator' },
        {
          // veřejný tierlist: anonymní souhrn modelů (src/publicTier.js); zapnuté bez ptaní (uživatel 23. 11.)
          label: I18N.t('menu.shareStats'), type: 'checkbox', checked: settings.shareStats !== false,
          click: (item) => { settings.shareStats = item.checked; saveSettings(); logLine('[tierlist] odesílání', item.checked ? 'zapnuté' : 'vypnuté'); },
        },
        { label: I18N.t('menu.publicTier'), click: () => shell.openExternal(publicTier.url()) },
        { label: I18N.t('menu.bench'), click: () => { benchFromMenu().catch(() => {}); } },
        {
          label: I18N.t('menu.fullLog'), type: 'checkbox', checked: !!fullLog,
          click: (item) => { settings.fullLog = item.checked; saveSettings(); if (fullLogWanted()) startFullLog(); else stopFullLog(); },
        },
        {
          label: I18N.t('menu.logAll'), type: 'checkbox', checked: logAll(),
          click: (item) => { settings.logAll = item.checked; saveSettings(); applyLogAll('v nastavení'); },
        },
        { label: I18N.t('menu.monitor'), accelerator: 'Ctrl+Shift+D', click: () => openMonitorWindow() },
        { label: I18N.t('menu.agents'), accelerator: 'Ctrl+Shift+J', click: () => ocWin?.webContents.send('oc:show-agents') },
        { label: I18N.t('menu.design'), accelerator: 'Ctrl+Shift+G', click: () => designCanvas?.toggle() },
        { label: I18N.t('menu.openLogs'), click: () => { fs.mkdirSync(FULLLOG_DIR(), { recursive: true }); shell.openPath(FULLLOG_DIR()); } },
        {
          label: I18N.t('menu.selfReport'),
          click: () => { const dir = reportOutDir(); writeSelfReport('menu').then(() => { fs.mkdirSync(dir, { recursive: true }); shell.openPath(dir); }); },
        },
        {
          // pokyny se čtou při startu serveru OpenCode → zápis + restart, až nic neběží (refreshOpencodeModels)
          label: I18N.t('menu.bypass'), type: 'checkbox', checked: !!(settings.ocFullAuto || settings.ocAutoAllow),
          click: item => { setBypass(item.checked); item.checked = !!(settings.ocFullAuto || settings.ocAutoAllow); },
        },
        {
          label: I18N.t('menu.caveman'), type: 'checkbox', checked: settings.caveman !== false,
          click: (item) => { settings.caveman = item.checked; saveSettings(); logLine('[opencode] caveman', item.checked ? 'zapnutý' : 'vypnutý'); refreshOpencodeModels(true, { fresh: false }).catch(() => {}); },
        },
        ...(fs.existsSync(CLAUDE_RULES) ? [{
          label: I18N.t('menu.ongoing'), type: 'checkbox', checked: settings.ongoing !== false,
          click: (item) => { settings.ongoing = item.checked; saveSettings(); ongoingFlag(); logLine('[opencode] práce v kolech', item.checked ? 'zapnutá' : 'vypnutá'); },
        },
        {
          label: I18N.t('menu.claudeRules'), type: 'checkbox', checked: settings.claudeRules !== false,
          click: (item) => { settings.claudeRules = item.checked; saveSettings(); claudeRulesFlag(); logLine('[opencode] pravidla z Claude Code', item.checked ? 'zapnutá' : 'vypnutá'); },
        }] : []),
        {
          // agenti presetů jsou v konfiguraci OpenCode → zápis + restart serveru, až nic neběží (jako caveman)
          label: I18N.t('menu.presets'), type: 'checkbox', checked: settings.presets !== false,
          click: (item) => { settings.presets = item.checked; saveSettings(); logLine('[opencode] presety chatu', item.checked ? 'zapnuté' : 'vypnuté'); refreshOpencodeModels(true, { fresh: false }).catch(() => {}); },
        },
        {
          // přepínač u promptu (po relacích); tady jen výchozí stav pro nové chaty – živě přes teacher.json
          label: I18N.t('menu.teacherDefault'), visible: opencode.teacherAvailable(), type: 'checkbox', checked: settings.teacherDefault === true,
          click: (item) => { settings.teacherDefault = item.checked; saveTeacher(); logLine('[učitel] výchozí stav pro nové chaty', item.checked ? 'zapnuto' : 'vypnuto'); },
        },
        {
          // vestavěný poskytovatel OpenCode Zen (free modely jen pro skutečné OpenCode) → zápis konfigurace + restart
          label: I18N.t('menu.zen'), type: 'checkbox', checked: settings.ocBuiltinFree !== false,
          click: (item) => { settings.ocBuiltinFree = item.checked; saveSettings(); logLine('[opencode] free modely Zen', item.checked ? 'zapnuté' : 'vypnuté'); refreshOpencodeModels(true).catch(() => {}); },
        },
        {
          // živě: proxy čte raceN() u každého dotazu
          label: I18N.t('menu.race'), type: 'checkbox', checked: settings.race !== false,
          click: (item) => { settings.race = item.checked; saveSettings(); logLine('[závod]', item.checked ? `zapnutý (${raceN()} modely)` : 'vypnutý'); },
        },
        {
          label: I18N.t('menu.raceQualityFirst'), type: 'checkbox', checked: settings.raceQualityFirst !== false,
          click: (item) => { settings.raceQualityFirst = item.checked; saveSettings(); },
        },
        {
          label: I18N.t('menu.allSkills'), type: 'checkbox', checked: settings.ocAllSkills === true,
          click: (item) => { settings.ocAllSkills = item.checked; saveSettings(); logLine('[opencode] všechny skills v promptu', item.checked ? 'ano' : 'ne (jen přibalené)'); refreshOpencodeModels(true, { fresh: false }).catch(() => {}); },
        },
        { label: I18N.t('menu.about'), click: () => openZdarma('about') },
        { type: 'separator' },
        { label: I18N.t('menu.background'), type: 'checkbox', checked: background.wanted(), click: (item) => background.set(item.checked) },
        ...(background.canLogin() ? [{ label: I18N.t('menu.startup'), type: 'checkbox', checked: background.atLogin(), click: (item) => background.setAtLogin(item.checked) }] : []),
        { label: I18N.t('menu.quit'), accelerator: 'Ctrl+Q', click: () => app.quit() },
      ],
    },
    {
      label: I18N.t('menu.view'),
      submenu: [
        { label: I18N.t('menu.reloadPage'), accelerator: 'Ctrl+R', click: () => ocWin?.webContents.reload() },
        { type: 'separator' },
        { label: I18N.t('menu.zoomIn'), role: 'zoomIn' },
        { label: I18N.t('menu.zoomOut'), role: 'zoomOut' },
        { label: I18N.t('menu.zoomReset'), role: 'resetZoom' },
        { type: 'separator' },
        { label: I18N.t('menu.fullscreen'), role: 'togglefullscreen' },
        { label: I18N.t('menu.devtools'), accelerator: 'F12', click: () => ocWin?.webContents.toggleDevTools() },
      ],
    },
  ]);
}

// Plugin OmniRoute si katalog stáhne při vzniku každé instance OpenCode (limit 10–30 s); když OmniRoute
// po startu ještě skládá tierlisty a neodpoví, instance zůstane bez modelů (reprodukováno test/app-models.js
// INDUCE=startup). Proto OpenCode startuje až ve chvíli, kdy /v1/models opravdu vrací modely (max 60 s).
async function waitOmniCatalog() {
  // IT 81 (focus #2 soudu IT 80): 0 povolených poskytovatelů → OmniRoute se nesynchronizuje nic →
  // katalog /v1/models zůstane prázdný NAVŽDY → nečekat 60 s (fakeOmni test profil IT 78: každé id má
  // enabled:false; měření IT 78/80: wall +~50 s oproti reálnému profilu). Počet poskytovatelů stejnou
  // logikou jako ModelRegistry.providers() (src/agent.js: cfg.enabled !== false + customProviders).
  const enabled = [...PROVIDERS, ...((settings.customProviders || []).filter((c) => c.id && c.baseUrl))].filter((p) => (settings.providers?.[p.id] || {}).enabled !== false).length;
  if (!it81CatalogWorthWaiting(enabled)) {
    logLine(`[omniroute] waitOmniCatalog vynechán — ${enabled} povolených poskytovatelů, katalog zůstane prázdný (60 s nečekáno)`);
    return false;
  }
  const t0 = Date.now();
  let key = null;
  try { key = omni.apiKey || await omni.ensureKey(); } catch {}
  let last = '';
  while (Date.now() - t0 < 60000) {
    try {
      const r = await fetch(omni.url.replace(/\/$/, '') + '/v1/models', { headers: key ? { authorization: 'Bearer ' + key } : {}, signal: AbortSignal.timeout(10000) });
      const j = r.ok ? await r.json() : null;
      const n = Array.isArray(j?.data) ? j.data.length : 0;
      if (n > 0) { logLine(`[omniroute] katalog pro OpenCode připraven za ${Date.now() - t0} ms (${n} modelů)`); return true; }
      last = r.ok ? 'prázdný katalog' : 'HTTP ' + r.status;
    } catch (e) { last = e.message; }
    await new Promise((res) => setTimeout(res, 2000));
  }
  logLine('[omniroute] katalog pro OpenCode nepřipraven ani po 60 s:', last);
  return false;
}

// ---------------------------------------------------------------- úplný log
const FULLLOG_DIR = () => path.join(DATA(), 'logs');
// Zapnutý: nastavení fullLog; když není nastavené, tak na PC vlastníka (našel se klon soukromého repa).
// CZEK_FULL_LOG=1 vynutí (testy). Sdílená verze u spolužáků ho tak nemá, dokud si ho nezapnou v menu.
const logAll = () => process.env.CZEK_LOG_ALL === '1' || !!settings.logAll;
/** „Logovat úplně všechno“ (src/trace.js). Zapne i úplný log; po vypnutí platí zase jeho vlastní volba. */
function applyLogAll(why) { trace.set(logAll(), why); if (fullLogWanted()) startFullLog(); else stopFullLog(); }
const fullLogWanted = () => process.env.CZEK_FULL_LOG === '1' || logAll() || (settings.fullLog ?? !!keysFilePath());
let omniCallTimer = null;
const omniCallSeen = new Set();
let fullLogSince = 0;
let bootT0 = 0; // IT 52: t0 bootstrapu pro [boot] milestone (profilování awaity před prvním kreslením)
let bootLogged = false;
function startFullLog() {
  if (fullLog || !fullLogWanted()) return;
  fullLogSince = Date.now();
  fullLog = new FullLog({
    dir: FULLLOG_DIR(),
    secrets: () => [...Object.values(settings.providers || {}).map((p) => p?.key), omni?.apiKey].filter(Boolean),
  });
  { const write = fullLog.write.bind(fullLog); fullLog.write = (src, kind, msg, data) => { const r = write(src, kind, msg, data); if (trace.on && src !== 'opencode' && !/^(?:ipc|console|navigate)/.test(kind)) trace.write(src, kind, msg, data); return r; }; } // hlášení appky, závodu, hlídače a programů i do záznamu všeho
  callLog = new CallLog({ dir: path.join(FULLLOG_DIR(), 'calls'), secrets: () => [...Object.values(settings.providers || {}).map((p) => p?.key), omni?.apiKey].filter(Boolean) });
  fullLog.write('app', 'start', `czek-ai ${VERSION} – úplný log zapnutý (${FULLLOG_DIR()})`, { version: VERSION, exe: process.execPath, electron: process.versions.electron, os: process.platform, settings: { ...settings, providers: Object.fromEntries(Object.entries(settings.providers || {}).map(([k, v]) => [k, { ...v, key: v?.key ? '***' : '' }])) } });
  if (!bootT0) bootT0 = Date.now();
  // rozhodnutí czek-guard (plugin v OpenCode zapisuje do guard.jsonl, viz src/guard/index.mjs)
  const guardFile = path.join(FULLLOG_DIR(), 'guard.jsonl');
  try { fs.writeFileSync(guardFile, ''); } catch {}
  process.env.CZEK_GUARD_LOG = guardFile; // dostane ho proces OpenCode (serveEnv kopíruje process.env)
  fullLog.follow(guardFile, 'czek-guard', 'guard', (l, d) => {
    if (d?.kind === 'zen-tier' && d.model) tierLog().add(String(d.tier).replace(/^zdarma-/, ''), 'opencode/' + d.model); // volný model přímo v OpenCode
    if (d?.kind === 'zen-fail' && d.model) zenOff.set(d.model, Date.now() + (/limit|quota|429/i.test(d.msg || '') ? 30 : 2) * 60000);
    if (d?.kind === 'zen-retry-abort') { const m = /^opencode\/(.+)$/.exec(tierLog().of('max')[0]?.model || '')?.[1]; if (m) zenOff.set(m, Date.now() + 30 * 60000); }
    return d?.msg ? `czek-guard: ${d.msg}` : l;
  });
  // výstup procesu OmniRoute
  fullLog.follow(path.join(DATA(), 'omniroute', 'zdarma-omniroute.log'), 'omniroute', 'proces', (l) => `OmniRoute: ${l}`);
  // záznamy volání OmniRoute: který model, stav, doba, chyba (= proč selhal / proč záloha)
  clearInterval(omniCallTimer);
  omniCallTimer = setInterval(async () => {
    if (!fullLog || !omni?.ready || omni.stat) return;
    try {
      const rows = await omni.api('GET', '/api/usage/call-logs?limit=200');
      monitor.addOmniRows(rows); omniRowsAt = Date.now();
      for (const r of (Array.isArray(rows) ? rows : []).slice().reverse()) {
        const id = r.id ?? `${r.timestamp}|${r.provider}|${r.model}|${r.status}`;
        if (omniCallSeen.has(id)) continue;
        // jen volání od startu logu (jinak by se při každém startu znovu zapsalo posledních 200 starých)
        const at = Date.parse(r.timestamp || '') || 0;
        if (at && at < fullLogSince - 60000) { omniCallSeen.add(id); continue; }
        omniCallSeen.add(id);
        const prov = omni.nodeToProvider?.get(r.provider) || r.provider || '';
        fullLog.write('omniroute', 'call', `OmniRoute volání: ${r.requestedModel || r.requested_model || '?'} → ${prov}/${r.model || '?'}, stav ${r.status}, ${r.duration ?? '?'} ms${r.error ? ' – CHYBA: ' + r.error : ''}`, r);
      }
      if (omniCallSeen.size > 20000) omniCallSeen.clear();
    } catch (e) { fullLog.write('omniroute', 'call-logs-error', `Záznamy volání OmniRoute nejdou načíst: ${e.message}`); }
  }, 10000);
  // výstup serveru OpenCode (s --print-logs, viz opencodeServer.js)
  ocServer.onOutput = (d) => { if (fullLog) fullLog.write('opencode-server', 'out', String(d).trimEnd()); };
  ocServer.extraArgs = ['--print-logs', '--log-level', 'INFO'];
}
function stopFullLog() {
  if (!fullLog) return;
  fullLog.write('app', 'stop', 'Úplný log vypnutý');
  fullLog.stop();
  fullLog = null;
  callLog = null;
  clearInterval(omniCallTimer);
  ocServer.onOutput = null;
  ocServer.extraArgs = [];
  delete process.env.CZEK_GUARD_LOG;
}

// ---------------------------------------------------------------- report o výkonu (self-report)
let sawModelActivity = false; // v tomhle běhu byl model (krok OpenCode)
/** Složka reportů: klon soukromého repa (private/keys.json → docs/self-report), jinak data appky. */
function reportOutDir() {
  const kf = keysFilePath();
  if (kf && path.basename(path.dirname(kf)).toLowerCase() === 'private') return path.join(path.dirname(path.dirname(kf)), 'docs', 'self-report');
  return path.join(DATA(), 'self-report');
}
/** Napíše report za posledních `days` dnů (výchozí jen dnešek = aktuální stav; když dnešek nemá běh, okno se
 *  rozšíří, ať report ukáže poslední skutečnou relaci a ne prázdno ani starou historii). Nikdy nehodí chybu;
 *  vrací cestu k souboru, nebo ''. */
async function writeSelfReport(reason, days = 1) {
  if (settings.selfReport === false) return '';
  try {
    const { generateReport } = require('./selfReport');
    let r = await generateReport({ dir: FULLLOG_DIR(), days, outDir: reportOutDir() });
    // dnešek bez aktivity (appka jen otevřená) → rozšiř okno na poslední dny s během, jinak by byl report prázdný
    if (!r.steps && days < 3) r = await generateReport({ dir: FULLLOG_DIR(), days: 3, outDir: reportOutDir() });
    logLine('[self-report]', reason, r.file, `${r.findings} nálezů`);
    return r.file;
  } catch (e) { logLine('[self-report] chyba', reason, e.message); return ''; }
}

let watchBusy = false;
const watchLast = new Map(); // složka → poslední zapsaný stav (do logu jen změny)
let watchFails = 0; // kolikrát po sobě zahození instance nepomohlo
const watchRestarts = []; // časy restartů serveru OpenCode vynucených hlídačem
async function watchInstances(why = 'timer') {
  if (watchBusy || !ocServer.url || !ocWin || ocWin.isDestroyed()) return false;
  let model = null;
  try { model = JSON.parse(fs.readFileSync(opencode.CONFIG_FILE(), 'utf8').replace(/^\uFEFF/, '')).model; } catch {}
  const providerID = ocWatch.providerOf(model);
  if (providerID !== 'opencode-omniroute' && providerID !== 'zdarma') return false; // vlastní model uživatele nehlídáme
  // seznam bez výchozího tieru není úplný, jakmile ho OmniRoute má
  const id = String(model).slice(providerID.length + 1), must = providerID === 'opencode-omniroute' && omni?.ready && omni.lastSync && omni.baseLists?.has(id) ? id : null;
  watchBusy = true;
  let bad = false;
  try {
    const base = ocOrigin();
    const window = ocWin;
    const url = window.webContents.getURL();
    const current = ocWatch.dirFromUrl(url);
    const dirs = [...new Set([current, ocCwd()].filter(Boolean))];
    const sameView = () => ocWin === window && !window.isDestroyed() && window.webContents.getURL() === url;
    const canHeal = () => settings.ocAutoRecover !== false && !quitting && !ocRecoverInflight && !blankRecoveryRunning
      && sameView() && !it61AgentBusy(opencodeActivity());
    const results = await Promise.all(dirs.map((dir) => ocWatch.heal(base, dir, providerID, { tries: 1, canHeal, must })));
    for (const [i, dir] of dirs.entries()) {
      const r = results[i];
      if (!r.ok) bad = true;
      // dedup podle stabilního klíče (bez textu chyby), ať „bez modelů" při výpadku sítě nezaplaví log; UI
      // událost se loguje zvlášť v oc:noModels, tady už ji nevynucujeme (jen přechod stavu nebo znovu-načtení)
      const key = ocWatch.stateKey(r);
      const state = ocWatch.stateText(r);
      if (r.healed || watchLast.get(dir) !== key) {
        logLine(`[opencode] hlídač (${why}): ${dir}${dir === current ? ' [otevřená]' : ''} → ${state}${r.healed ? ', instance znovu načtena' : ''}`);
        watchLast.set(dir, key);
      }
    }
    const anyHealed = results.some((r) => r.ok && r.healed);
    if (anyHealed || (why === 'ui' && results.some((r) => r.ok))) {
      // Na Windows OpenCode 1.19.5 po `server.instance.disposed` obnoví v TanStack Query klíč `C:\…`, zatímco UI
      // čte `C:/…` a zůstalo by jen s výchozími free modely OpenCode (25. 12. 2026). SSE událost přenačte oba klíče na místě.
      const pushed = require('./ocFetch').refreshProviders();
      logLine(`[opencode] catalog recovered without navigation (sse=${pushed})`);
      const curRes = results[dirs.indexOf(current)];
      if (!pushed && curRes?.ok && curRes?.healed && canHeal()) {
        const typed = await window.webContents.executeJavaScript(`[...document.querySelectorAll('[data-component="prompt-input"], [aria-label="Prompt"], form [contenteditable="true"]')].some((e) => e.textContent.trim())`).catch(() => true);
        if (!typed && canHeal()) window.webContents.reload();
      }
    }
    // Zahození instance nepomohlo 3× po sobě = chyba není v instanci (15. 11.: plugin OmniRoute se nenačetl a server
    // si neúspěšný import pamatoval; hlídač pak instanci zahazoval každých 6,6 s donekonečna). Pomůže jen nový
    // proces serveru. Nejvýš 2× za 15 min, jen když OmniRoute běží a v OpenCode nic nepracuje.
    if (!bad) watchFails = 0;
    else if (results.some((r) => !r.ok && r.healed)) watchFails++;
    if (watchFails >= 3) {
      const now = Date.now();
      const recent = watchRestarts.filter((t) => now - t < 15 * 60000);
      // IT 68: restart serveru NESMÍ proběhnout, když model čeká na odpověď/povolení (ocPendingAsks) – run IT 67
      // run2: restart 01:56:44Z zabil žádost question.asked 01:56:33Z (žádost restart serveru nepřežije, viz
      // probe-survive IT 68) a pak okno místo blokace zneklidnil. ocServer.busy() tu žádost nezachytí –
      // session.status je při čekání na uživatele 'idle' (IT 61/62), proto signál pendingAsks.
      if (recent.length < 2 && omni?.ready && canHeal() && !(await ocServer.busy().catch(() => true)) && canHeal()) {
        const typed = await window.webContents.executeJavaScript(`[...document.querySelectorAll('[data-component="prompt-input"], [aria-label="Prompt"], form [contenteditable="true"]')].some((e) => e.textContent.trim())`).catch(() => true);
        const step = ocWatch.rescue({ fails: watchFails, past: recent, now, ready: true, typed });
        watchFails = 0;
        watchRestarts.splice(0, watchRestarts.length, ...recent, now);
        if (step === 'restart' && canHeal()) {
          logLine('[opencode] modely chybí i po obnovení složky → restart OpenCode');
          await restartOpencode().catch((e) => logLine('[opencode] restart kvůli modelům selhal', e.message));
        } else {
          logLine('[opencode] catalog unavailable. Manual refresh offered');
          ocWin?.webContents.send('czek:catalog-stale');
        }
      }
    }
  } finally { watchBusy = false; }
  return bad;
}

let openingOpencode;
function openOpencodeWindow() {
  if (!openingOpencode) openingOpencode = createOpencodeWindow().finally(() => { openingOpencode = null; });
  return openingOpencode;
}

async function createOpencodeWindow() {
  if (ocWin && !ocWin.isDestroyed()) { await background.show(); return; }
  if (earlyOpened && !omni?.ready) await startRace(); // prohlížeč, look a další nástroje agenta běží přes závod, i když OmniRoute ještě není
  else if (settings.router !== 'zdarma') await startOmniOrWarm();
  if (!omni?.ready && !proxy.server && !proxy.portBusy) {
    // Záložní cesta jen když OmniRoute není k dispozici.
    const st = await startProxy({ fallbackPort: true });
    if (!st.running && !proxy.portBusy) throw new Error(`Proxy se nespustila: ${st.error}`);
  }
  if (!findOpencode()) await ensureOpencode(); // chybí → stáhnout (i když se okno otevírá později z menu)
  splashSet('server', 'run');
  const { changed } = await syncOpencodeConfig();
  if (changed && ocServer.child) await ocServer.restart(); // nové modely načte jen čerstvý server
  // ZDARMA_OC_PORT jen pro testy (ať se nepřipojí k OpenCode, které má uživatel zrovna otevřené)
  // IT 52: 2. start (warm cache) — plugin warm-startuje katalog z diskové cache, čekat na /v1/models není
  // třeba; waitOmniCatalog tu zdržoval okno ~3 s. 1. start (bez cache) čeká jako dřív.
  // seznam od jiné adresy nebo klíče plugin zahodí → neplatí jako uložený, jinak by se okno otevřelo bez tierů
  if (omni?.ready && !opencode.omniPluginCacheExists(raceUrl || omni.url, omni.apiKey || savedOmniKey())) await waitOmniCatalog();
  else if (omni?.ready) logLine('[omniroute] waitOmniCatalog vynechán — plugin má diskovou cache katalogu');
  const firstTrust = settings.trustedFolders === undefined; if (firstTrust) folderTrust.seed([settings.lastCwd, ...(settings.recentCwds || [])].filter((d) => d && isDir(d)));
  // server startuje ve složce, kterou hned načte → nepovolená počká na odpověď v okně
  const url = await ocServer.start(Number(process.env.ZDARMA_OC_PORT) || 4096, folderTrust.ready(ocCwd()) ? ocCwd() : app.getPath('documents'));
  if (firstTrust) folderTrust.seed((await ocProjects()).filter((d) => isDir(d) && path.dirname(d) !== d));
  // IT 55 (root cause A z IT 54): pre-warm bootstrapu adresáře. Server je po „listening" ~1–2,6 s nečinný –
  // první ?directory= request ze SPA (až po otevření okna) spustí „creating instance" + bootstrap (~3,9 s),
  // který blokuje dodání dokumentu (TTFB 2,8–3,9 s). Fire-and-forget request teď bootstrap spustit nechá, ať se
  // překryje s tvorbou okna. Jen reálný adresář (root guard IT 43); selhání je lhostejné – okno bootstrap stejně
  // spustí samo.
  {
    const dir = ocCwd();
    const winRoot = /^[A-Za-z]:[\\/]?$/;
    if (dir && dir !== '/' && !winRoot.test(dir) && folderTrust.ready(dir)) {
      logLine(`[boot] pre-warm bootstrapu ${dir}`);
      ocGet(`http://127.0.0.1:${ocServer.port}/session/status?directory=${encodeURIComponent(dir)}`, 120000).catch(() => {});
    }
  }
  splashSet('server', 'done');
  splashSet('window', 'run');
  startOcEvents();
  ocWorkerReloads = 0; ocGoneReloads = 0; // nové okno: znovu povolit jednorázové auto-zotavení
  const withSplash = splashOpen(); // okno ukázat až načtené, do té doby je vidět úvodní okno
  // panel Prohlížeč (i šablony Framer z výběru presetu) funguje i bez OmniRoute/závodu; nástroje agenta dál přes závod
  if (settings && settings.browser !== false) { try { browserControl(); } catch (e) { logLine('[prohlížeč] start selhal', e.message); } }
  ocWin = new BrowserWindow({
    width: 1400, height: 920, minWidth: 720, minHeight: 500,
    title: 'czek-ai',
    show: !process.env.ZDARMA_HIDDEN && !withSplash && !background.hiddenStart(),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1f21' : '#ffffff',
    ...frame.frameOptions(nativeTheme.shouldUseDarkColors ? 'rgb(23, 24, 26)' : 'rgb(243, 244, 245)'),
    icon: path.join(__dirname, 'renderer', 'icon.png'),
    // Cizí obsah (web OpenCode): sandbox, bez Node; preload nabízí jen výběr složky.
    webPreferences: { partition: OC_PARTITION, preload: path.join(__dirname, 'ocPreload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
  });
  ocWin.setMenu(opencodeMenu());
  background.attach(ocWin);
  watchWindow(ocWin, 'opencode');
  watchRendererCdp(ocWin, 'opencode');
  require('./ocFetch').dropOnLeave(ocWin.webContents);
  require('./ocFetch').whenBroken(async (url) => {
    const port = ocServer.port; if (!port || quitting) return;
    if (await require('./opencodeServer').serverStatus(port) !== 499) { // server je v pořádku, rozbitá je jen složka
      const dir = new URL(url).searchParams.get('directory'), part = new URL(url).pathname; if (!dir) return;
      const r = await require('./ocWatch').repair(ocServer.url.replace(/\/$/, ''), dir, () => !quitting && ocServer.port === port); if (r) require('./ocFetch').refreshProviders(); logLine(`[opencode] ${part} vrací 499 (zapamatované přerušení) v ${dir} → ${r ? 'složka znovu načtena' : 'složku se nepodařilo obnovit'}`); return;
    }
    logLine('[opencode] server vrací na všechno 499 (zapamatoval si přerušené načtení nastavení) → výměna'); await restartOpencode().catch((e) => logLine('[opencode] výměna serveru selhala', e.message));
  });
  if (process.env.ZDARMA_HIDDEN) { ocWin.setSkipTaskbar(true); ocWin.setPosition(-4000, -4000); if (!background.hiddenStart()) ocWin.showInactive(); }
  const external = (u) => { if (/^https?:/.test(u)) shell.openExternal(u); };
  ocWin.webContents.setWindowOpenHandler(({ url: u }) => { if (u.startsWith(ocOrigin())) return { action: 'allow' }; external(u); return { action: 'deny' }; });
  ocWin.webContents.on('will-navigate', (e, u) => { if (!u.startsWith(ocOrigin())) { e.preventDefault(); external(u); } });
  ocWin.webContents.on('page-title-updated', (e) => { e.preventDefault(); });
  // Titulek okna: který model právě pracuje (nebo naposledy pracoval). Je vidět v náhledu na hlavním panelu; varování o povoleních ani
  // emoji tam nepatří (uživatel 31. 12. 2026), režim ukazuje řádek pod polem zprávy.
  const shortModel = (k) => String(k || '').slice(String(k || '').indexOf('/') + 1);
  const titleTimer = setInterval(() => {
    if (!ocWin || ocWin.isDestroyed()) { clearInterval(titleTimer); return; }
    const sid = ocWin.webContents.getURL().match(/\/session\/([\w-]+)/)?.[1] || null;
    const a = activeInfo(sid);
    let t = 'czek-ai';
    const c = a?.current?.[0];
    const ag = !c && (agents?.working?.().find((x) => !sid || x.sid === sid) || agents?.working?.()[0]);
    if (c?.pending) t += ' · ' + I18N.t('oc.selecting');
    else if (c) t = I18N.t('win.working', { model: shortModel(c.model), prov: c.providerName, s: Math.round((a.now - c.since) / 1000) });
    else if (ag) t = I18N.t('win.working', { model: shortModel(ag.model), prov: ag.providerName, s: Math.round((a.now - ag.since) / 1000) });
    else if (a?.local) t = I18N.t('win.working', { model: a.local.name, prov: I18N.lang === 'en' ? 'Local AI' : 'Lokální AI', s: Math.round((a.now - a.local.since) / 1000) });
    else if (a?.last?.ok) t = I18N.t('win.last', { model: shortModel(a.last.model), prov: a.last.providerName });
    const installing = omniInstall.running ? I18N.t('win.omniInstalling', { min: Math.floor((Date.now() - omniInstall.started) / 60000) }) : '';
    if (installing) t = `${installing} · ` + t;
    // titulek je bez horní lišty vidět jen na hlavním panelu → průběh instalace i v hlavičce okna
    if (frame.on() && installing !== ocWin.__czekStatus) { ocWin.__czekStatus = installing; ocWin.webContents.send('oc:frame-status', installing); }
    t = withVersion(t);
    if (ocWin.getTitle() !== t) { ocWin.setTitle(t); background.tip(t); }
  }, 1000);
  // Hlídání instancí: složka bez modelů („No model results“) → instance znovu načtená (viz ocWatch.js)
  // Kontrola každých 30 s, když je vše v pořádku; když nějaká instance nemá modely, každých 5 s (měřeno
  // test/app-models.js INDUCE=startup: s 30 s intervalem a 10 s čekáním trvalo zotavení 56 s).
  let watchTimer = null, badRuns = 0;
  const watchLoop = async (delay) => {
    clearTimeout(watchTimer);
    watchTimer = setTimeout(async () => {
      const bad = await watchInstances().catch(() => true);
      badRuns = bad ? badRuns + 1 : 0;
      if (ocWin && !ocWin.isDestroyed()) watchLoop(ocWatch.nextCheck(badRuns));
    }, delay);
  };
  watchLoop(5000);
  ocWin.webContents.on('did-navigate', () => setPanelOpen(false)); // nová stránka = nastavení už otevřené není
  ocWin.webContents.on('did-navigate-in-page', (_e, url) => { watchLoop(2000); const d = pageDir(url); if (d) folderTrust.retry(d); warmDir(url); });
  ocWin.on('focus', () => { if (ocWin && !ocWin.isDestroyed()) warmDir(ocWin.webContents.getURL()); });
  const opened = ocWin;
  projectTools();
  opened.on('closed', () => { if (ocWin === opened) { ocWin = null; workbench?.revoke(); } clearInterval(titleTimer); clearTimeout(watchTimer); });
  // vzhled czek-ai (src/ocLook.js) je výchozí; menu Zobrazení → Vzhled czek-ai ho vypne
  ocWin.webContents.on('dom-ready', () => { ocWin?.webContents.insertCSS(ocPatch.OC_CSS + (settings.ocTodo === true ? '' : ocPatch.TODO_HIDE_CSS) + (settings.ocLook === 'opencode' ? require('./ocSettings').SETTINGS_CSS : LOOK_CSS + MODELS_CSS) + SETUP_CSS + HELP_CSS + (frame.on() ? frame.OC_FRAME_CSS : '')).catch(() => {}); });
  // se vzhledem Claude není horní lišta okna: její nabídky jsou pod „Profil“ v levém panelu (zkratky platí dál)
  ocWin.webContents.on('dom-ready', () => { ocWin?.setMenuBarVisibility(settings.ocLook === 'opencode'); });
  // bez horní lišty okna není ani řádek nabídek: s původním vzhledem OpenCode je pod tlačítkem Menu v hlavičce
  ocWin.webContents.on('dom-ready', () => { if (frame.on() && ocWin) ocWin.__czekStatus = ''; if (frame.on()) ocWin?.webContents.send('oc:frame-on', { menu: settings.ocLook === 'opencode' }); });
  // nastavení přes celé okno (src/ocSettings.js, hlavní proces src/panelMain.js)
  ocWin.webContents.on('dom-ready', () => { const page = reopenPanel; reopenPanel = null; if (!page) setPanelOpen(false); // nová stránka nastavení nemá: bez toho by změny čekaly na jeho zavření napořád
    ocWin?.webContents.executeJavaScript(settingsScript(I18N.lang) + setupScript(I18N.lang) + helpScript(I18N.lang) + (settings.ocLook === 'opencode' ? '' : modelsScript(I18N.lang)) + (page ? `window.__czekOpenSettings(${JSON.stringify(page)});` : '')).catch((e) => logLine(`[vzhled] nastavení: ${e.message}`)); });
  // levý panel s chaty ze všech složek a šířka pravého panelu (src/ocChats.js), součást stejného vzhledu
  ocWin.webContents.on('dom-ready', () => { if (settings.ocLook !== 'opencode') ocWin?.webContents.executeJavaScript(chatsScript(I18N.lang)).catch((e) => logLine(`[vzhled] panel chatů: ${e.message}`)); });
  // Při úplně prvním spuštění OpenCode jednorázově přepne nové instalace na nové rozvržení (a přepíše
  // volbu z ocPreload.js). Další načtení už to nedělá, takže stačí jednou znovu načíst.
  try {
    try {
      await opened.loadURL(url);
    } catch (err) {
      if (opened.isDestroyed() || quitting) return;
      if (err.code !== 'ERR_FAILED' && err.errno !== -2) throw err;
      logLine('[opencode] ERR_FAILED při startu, opakuji načtení bez cache');
      await opened.loadURL(url, { extraHeaders: 'Cache-Control: no-cache\r\n' });
    }
  } catch (e) {
    if (opened.isDestroyed() || quitting) return;
    // ERR_ABORTED (-3): navigaci přerušila novější (přesměrování stránky, nebo skutek okna testem) – okno
    // žije a načítá se dál, není to choroba OpenCode. Kdyby to openMain vyhodnotilo jako „OpenCode se
    // neotevřel", chybový dialog by v headless (bez DISPLAY) appku shodil na SIGTRAP a zabil celé okno
    // (IT 28; probe: showErrorBox bez DISPLAY = exit 133 core dumped).
    if (!/ERR_ABORTED/.test(String((e && e.message) || e))) throw e;
    logLine('[opencode] loadURL přerušeno novější navigací (ERR_ABORTED), okno živé:', ocWin && !ocWin.isDestroyed() ? ocWin.webContents.getURL().slice(0, 90) : 'zmizlo');
  } finally {
    if (bootT0 && !bootLogged) { bootLogged = true; logLine(`[boot] okno OpenCode načteno za ${Date.now() - bootT0} ms od startu appky`); }
    if (!opened.isDestroyed() && withSplash && !process.env.ZDARMA_HIDDEN) opened.show();
    if (!opened.isDestroyed()) warmDir(opened.webContents.getURL());
    splashSet('window', 'done');
    closeSplash();
  }
}

// ---------------------------------------------------------------- skills (přibalené, s návody)

const SKILLS_BUNDLE = () => (app.isPackaged ? path.join(process.resourcesPath, 'skills') : path.join(__dirname, '..', 'skills'));
const SKILLS_TARGET = () => path.join(path.dirname(opencode.CONFIG_FILE()), 'skills');
let skillStatus = [];
let skillsWin = null;

/** Nainstaluje / aktualizuje přibalené skills do složky skills v konfiguraci OpenCode. */
// Skills stažené na pozadí (skills/remote.json, src/remoteSkills.js – taste-skill ~36 MB se do instalátoru nevejde)
const REMOTE_SKILLS = () => path.join(DATA(), 'skills-remote');
const remoteSkillExtras = () => { try { const rs = require('./remoteSkills'); return rs.extras(REMOTE_SKILLS(), rs.manifest(SKILLS_BUNDLE())); } catch { return []; } };
// První zpráva v chatu čekala 3–4 s na věci, které OpenCode načítá až při ní (vnitřní služby složky, skilly). Změřeno
// 24. 12. 2026: dotaz modelu odešel za 3,9 s, po zahřátí za 0,3 s. Služby OpenCode po hodině nečinnosti zahodí → zahřát znovu.
// Až po načtení okna: skládání služeb server na chvíli zaměstná a okno by na něj čekalo.
const warmDirs = new Map(); // složka → kdy naposledy
/** Složka v adrese stránky OpenCode (/<base64 složky>/session…), jinak null. */
function pageDir(href) {
  try { const seg = new URL(href).pathname.split('/')[1] || ''; if (/^[\w-]{4,}$/.test(seg)) { const d = Buffer.from(seg.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'); return path.isAbsolute(d) ? d : null; } } catch {}
  return null;
}
function warmDir(href) {
  if (!ocServer.port || quitting) return;
  let dir = pageDir(href);
  if (!dir || !path.isAbsolute(dir) || path.dirname(dir) === dir || !fs.existsSync(dir)) dir = ocCwd();
  if (!dir || path.dirname(dir) === dir || !folderTrust.ready(dir)) return;
  const key = ocServer.port + '|' + (ocServer.child?.pid || '') + '|' + dir;
  if (Date.now() - (warmDirs.get(key) || 0) < 55 * 60e3) return;
  warmDirs.set(key, Date.now());
  const t0 = Date.now(), q = `directory=${encodeURIComponent(dir)}`;
  const get = (p) => ocGet(`http://127.0.0.1:${ocServer.port}${p}${q}`, 120000);
  // nejdřív seznam modelů: čeká na něj okno a po startu si OpenCode i OmniRoute berou procesor navzájem
  setTimeout(() => get('/config/providers?').then(() => get('/skill?')).then(() => get('/file?path=.&'))
    .then(() => { logLine(`[boot] složka připravená na první zprávu za ${Date.now() - t0} ms`); zenModels().catch(() => {}); rememberServices(); }, () => warmDirs.delete(key)), 400);
}

// Jména služeb do dialogu „Připojit poskytovatele“ (src/ocProviders.js): až je klid, server je při tom 1,5 s zaneprázdněný.
let servicesTimer = null;
function rememberServices(ms = 60000) {
  if (servicesTimer) return;
  servicesTimer = setTimeout(async () => {
    servicesTimer = null; if (quitting || !ocServer.url) return;
    if (await ocWorking()) return rememberServices(5 * 60000);
    ocProviders.remember(ocServer.url).then((n) => { if (n) logLine('[opencode] uložená jména služeb do dialogu Připojit poskytovatele'); }, (e) => logLine('[opencode] jména služeb se nenačetla', e.message));
  }, ms);
}

async function ensureRemoteSkills() {
  if (settings.remoteSkills === false || process.env.ZDARMA_SKIP_NET || (process.env.ZDARMA_USER_DATA && !process.env.CZEK_REMOTE_SKILLS)) return null;
  const rs = require('./remoteSkills');
  const list = rs.manifest(SKILLS_BUNDLE()).filter((s) => !rs.ready(REMOTE_SKILLS(), s));
  if (!list.length) return [];
  const r = await rs.ensureAll(REMOTE_SKILLS(), list, { log: logLine, base: process.env.CZEK_REMOTE_SKILLS_BASE || undefined });
  if (r.some((x) => x.ok)) { syncSkills(); refreshOpencodeModels().catch(() => {}); } // nové skills + presety s nimi → OpenCode je načte (restart až nic neběží)
  return r;
}
function syncSkills() {
  try { skillStatus = skills.sync({ bundleDir: SKILLS_BUNDLE(), targetDir: SKILLS_TARGET(), version: VERSION, extra: remoteSkillExtras() }); } catch (e) { console.warn('[skills]', e.message); }
  return skillStatus;
}

/** Katalog skills v jazyce aplikace: angličtina z catalog.en.json přes české texty (co chybí, zůstane česky). */
function skillsCatalog() {
  const c = skills.catalog(SKILLS_BUNDLE());
  if (I18N.lang !== 'en' || !c) return c;
  let en = null;
  try { en = JSON.parse(fs.readFileSync(path.join(SKILLS_BUNDLE(), 'catalog.en.json'), 'utf8')); } catch { return c; }
  return {
    ...c,
    groups: (c.groups || []).map((g) => ({ ...g, title: en.groups?.[g.id] || g.title })),
    skills: (c.skills || []).map((s) => ({ ...s, ...(en.skills?.[s.name] || {}) })),
  };
}

function skillsData() {
  return {
    catalog: skillsCatalog(),
    status: Object.fromEntries(skillStatus.map((s) => [s.name, s])),
    targetDir: SKILLS_TARGET(),
    claudeDir: skills.CLAUDE_SKILLS(),
    lang: I18N.lang,
  };
}

function openSkillsWindow() {
  if (skillsWin && !skillsWin.isDestroyed()) { if (skillsWin.isMinimized()) skillsWin.restore(); skillsWin.focus(); return; }
  if (!skillStatus.length) syncSkills();
  skillsWin = new BrowserWindow({
    width: 980, height: 820, minWidth: 560, minHeight: 420, title: I18N.t('win.skills'),
    show: !process.env.ZDARMA_HIDDEN, autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1f21' : '#ffffff',
    ...appFrame(),
    icon: path.join(__dirname, 'renderer', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'skillsPreload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  skillsWin.setMenu(null);
  appFrameWindow(skillsWin);
  watchWindow(skillsWin, 'skills');
  if (process.env.ZDARMA_HIDDEN) { skillsWin.setSkipTaskbar(true); skillsWin.setPosition(-4000, -4000); skillsWin.showInactive(); }
  skillsWin.webContents.on('will-navigate', (ev) => ev.preventDefault());
  skillsWin.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  skillsWin.on('closed', () => { skillsWin = null; });
  skillsWin.loadFile(path.join(__dirname, 'renderer', 'skills.html'));
}

const fromSkills = (e) => skillsWin && !skillsWin.isDestroyed() && e.sender === skillsWin.webContents;
ipcMain.handle('skills:data', (e) => (fromSkills(e) ? skillsData() : null));
ipcMain.handle('skills:resync', (e) => { if (!fromSkills(e)) return null; syncSkills(); return skillsData(); });
ipcMain.handle('skills:openFolder', (e) => { if (fromSkills(e)) shell.openPath(SKILLS_TARGET()); });
ipcMain.handle('skills:copy', (e, text) => { if (fromSkills(e) && typeof text === 'string') require('electron').clipboard.writeText(text.slice(0, 5000)); });
ipcMain.handle('skills:openUrl', (e, url) => { if (fromSkills(e) && /^https:\/\/github\.com\//.test(String(url))) shell.openExternal(url); });
ipcMain.handle('skills:show', () => { openSkillsWindow(); return true; });

// ---------------------------------------------------------------- monitor (src/monitor.js)
// Okno „Monitor“: stav součástí, modely (fungují? rychlost, chyby), právě běžící dotazy, poslední volání s celým
// obsahem (úplný záznam, src/callLog.js), relace, zásahy guardu, upozornění. Stejný snímek každých 15 s do
// logs/monitor-now.json (čte ho i Claude při ladění) a nová / skončená upozornění do úplného logu.
let monitorWin = null;
let omniRowsAt = 0;
let balancesAt = 0;
let balancesCache = [];
let monitorBusy = null;
function lastCustomQuotaErrors() {
  const out = {};
  const nodeToProv = omni?.nodeToProvider || new Map();
  for (const r of monitor.omniRows.values()) {
    if (!r.error || !/quota|balance|insufficient/i.test(r.error)) continue;
    const pid = nodeToProv.get(r.provider) || String(r.requested || '').split('/')[0] || r.provider;
    if (!pid) continue;
    const prev = out[pid];
    if (!prev || r.at >= prev.at) out[pid] = { at: r.at, error: r.error };
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.error]));
}
async function monitorSnapshot() {
  if (monitorBusy) return monitorBusy;
  monitorBusy = (async () => {
    if (omni?.ready && !omni.stat && Date.now() - omniRowsAt > 8000) {
      omniRowsAt = Date.now();
      try { monitor.addOmniRows(await omni.api('GET', '/api/usage/call-logs?limit=300')); } catch {}
    }
    const customList = (settings.customProviders || []).filter((c) => c && c.id && c.baseUrl && c.key);
    if (customList.length && Date.now() - balancesAt > 60000) {
      balancesAt = Date.now();
      try { balancesCache = await fetchAllBalances(customList, { lastErrors: lastCustomQuotaErrors() }); } catch {}
    }
    let diskFree = null;
    try { const st = fs.statfsSync(DATA()); diskFree = st.bavail * st.bsize; } catch {}
    return monitor.snapshot({
      version: VERSION,
      omni: { ready: !!omni?.ready, url: omni?.url || '', error: omniState.error, starting: omniState.starting, providers: omni?.nodeToProvider?.size || 0, combos: omni?.baseLists?.size || 0 },
      omniEngine: omni,
      opencode: { url: ocServer.url || '', running: !!ocServer.port, expected: !!(ocWin && !ocWin.isDestroyed()), restarts: watchRestarts.length },
      race: raceProxy ? { url: raceUrl, n: raceN(), stats: raceProxy.stats, cool: raceProxy.cool, coolClass: raceProxy.coolClass, lag: raceProxy.lag, active: raceProxy.active() } : null,
      fullLog: { on: !!fullLog, file: fullLog ? fullLog.file() : '' },
      callLog: { on: !!callLog, todayBytes: callLog ? callLog.todayBytes() : 0, dir: callLog ? callLog.dir : '' },
      calls: callLog ? callLog.recent : [],
      balances: balancesCache,
      keyHealth,
      diskFree,
      webai: webaiInfo(),
    });
  })();
  try { return await monitorBusy; } finally { monitorBusy = null; }
}
// Pauzy modelů v OmniRoute (OmniRoute.syncCooldowns): závod a vidění vynechají model, který OmniRoute drží v pauze
// (po 429 až do resetu podle poskytovatele, OVH bez klíče do 1. 1.), monitor ukáže do kdy; delší pauzu po 30 min smaže.
let cooldownErr = '';
setInterval(async () => {
  if (!omni?.ready || !omni.syncCooldowns) return;
  // připojení bez klíče shozené jedním modelem s přihlášením (OmniRoute.healExpired) → znovu otestovat
  await omni.healExpired?.().catch((e) => logLine('[omniroute] oživení připojení:', e.message));
  try {
    await omni.syncCooldowns();
    cooldownErr = '';
  } catch (e) {
    if (e.message !== cooldownErr) { cooldownErr = e.message; logLine('[omniroute] pauzy modelů nejde načíst:', e.message); }
  }
}, 20000).unref?.();
setInterval(async () => {
  if (!fullLog) return;
  try {
    const snap = await monitorSnapshot();
    const { added, ended } = monitor.alertChanges(snap.alerts);
    for (const a of added) fullLog.write('monitor', 'alert', `Monitor – upozornění (${a.level}): ${alertText(a)}`, a);
    for (const k of ended) fullLog.write('monitor', 'alert-end', `Monitor – upozornění skončilo: ${k}`, { key: k });
    const { omniEngine, ...light } = snap;
    fs.writeFileSync(path.join(FULLLOG_DIR(), 'monitor-now.json'), JSON.stringify(light, null, 1));
  } catch {}
}, 15000).unref?.();

function openMonitorWindow() {
  if (monitorWin && !monitorWin.isDestroyed()) { if (monitorWin.isMinimized()) monitorWin.restore(); monitorWin.focus(); return; }
  monitorWin = new BrowserWindow({
    width: 1280, height: 900, minWidth: 720, minHeight: 480, title: I18N.t('win.monitor'),
    show: !process.env.ZDARMA_HIDDEN, autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1f21' : '#ffffff',
    ...appFrame(),
    icon: path.join(__dirname, 'renderer', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'monitorPreload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  monitorWin.setMenu(null);
  appFrameWindow(monitorWin);
  watchWindow(monitorWin, 'monitor');
  if (process.env.ZDARMA_HIDDEN) { monitorWin.setSkipTaskbar(true); monitorWin.setPosition(-4000, -4000); monitorWin.showInactive(); }
  monitorWin.webContents.on('will-navigate', (ev) => ev.preventDefault());
  monitorWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  monitorWin.on('closed', () => { monitorWin = null; });
  monitorWin.loadFile(path.join(__dirname, 'renderer', 'monitor.html'));
}
const fromMonitor = (e) => monitorWin && !monitorWin.isDestroyed() && e.sender === monitorWin.webContents;
ipcMain.handle('monitor:snapshot', async (e) => {
  if (!fromMonitor(e)) return null;
  const { omniEngine, ...snap } = await monitorSnapshot();
  return { ...snap, lang: I18N.lang };
});
ipcMain.handle('monitor:call', (e, id) => (fromMonitor(e) && callLog && typeof id === 'string' ? callLog.read(id) : null));
ipcMain.handle('monitor:openLogs', (e) => { if (fromMonitor(e)) { fs.mkdirSync(FULLLOG_DIR(), { recursive: true }); shell.openPath(FULLLOG_DIR()); } });
ipcMain.handle('monitor:openCalls', (e) => { if (fromMonitor(e)) { const d = path.join(FULLLOG_DIR(), 'calls'); fs.mkdirSync(d, { recursive: true }); shell.openPath(d); } });
ipcMain.handle('monitor:report', async (e) => { if (!fromMonitor(e)) return ''; const f = await writeSelfReport('monitor'); if (f) shell.openPath(f); return f; });
ipcMain.handle('monitor:copy', (e, text) => { if (fromMonitor(e) && typeof text === 'string') require('electron').clipboard.writeText(text.slice(0, 2_000_000)); });
ipcMain.handle('monitor:fullLog', (e, on) => { if (!fromMonitor(e)) return false; settings.fullLog = !!on; saveSettings(); if (fullLogWanted()) startFullLog(); else stopFullLog(); return !!fullLog; });
ipcMain.handle('oc:openMonitor', (e) => { if (fromOcOrBridge(e)) { openMonitorWindow(); return true; } return false; });
// Plátno (uživatel 2. 12.: „ekvivalent Claude Design přímo v appce, který agent umí perfektně ovládat“; jádro = FigCraft,
// panel v okně OpenCode, ne další okno): src/figcraft.js, src/designMain.js, ocPreload.js initFigcraftDock
ipcMain.handle('fc:url', (e) => (fromOc(e) && designCanvas ? designCanvas.url() : null));
ipcMain.handle('fc:loaded', (e) => { if (fromOc(e) && designCanvas) designCanvas.panelReady(); return true; });
let designCanvas = null;
async function startDesign() {
  if (designCanvas || settings.design === false) return;
  designCanvas = require('./designMain').initDesign({ settings: () => settings, log: logLine, ocWin: () => ocWin, dataDir: DATA() });
  try { await designCanvas.start(); } catch (e) { logLine('[plátno] server se nespustil', e.message); }
}

// Hlavní skript rozhraní OpenCode se při načtení upraví (viz ocPatch.js); ostatní požadavky projdou beze změny.
let ocPatchInstalled = false;
function installOcPatch() {
  ocProviders.init(DATA(), require('./installer').OC_VERSION);
  if (ocPatchInstalled) return;
  ocPatchInstalled = true;
  const ses = session.fromPartition(OC_PARTITION); // jen okno OpenCode, ostatní okna se nedotkne
  ses.setPermissionCheckHandler((_wc, perm) => perm !== 'notifications'); // konec práce hlásí appka sama (doneNotice)
  ses.protocol.handle('http', async (req) => {
    if (nextPty && req.method === 'POST' && req.url.startsWith(ocOrigin()) && new URL(req.url).pathname === '/pty') {
      const { spec, until } = nextPty; nextPty = null;
      if (Date.now() < until) { const headers = new Headers(req.headers); headers.delete('content-length'); req = new Request(req.url, { method: 'POST', headers, body: JSON.stringify({ command: spec.command, args: spec.args, env: spec.env, cwd: spec.cwd, title: spec.title }) }); }
    }
    const dir = req.url.startsWith(ocOrigin()) ? requestDir(req) : null;
    if (dir && !(await folderTrust.check(dir))) return new Response(JSON.stringify({ name: 'UnknownError', data: { message: I18N.t('oc.trustDenied') } }), { status: 403, headers: { 'content-type': 'application/json' } });
    const res = await require('./ocFetch').ocFetch(ses, req);
    // plátno (FigCraft v panelu) běží na vlastním serveru, stránka ho smí vložit
    const csp = res.headers.get('content-security-policy');
    if (csp && designCanvas?.server?.port && req.url.startsWith(ocOrigin()) && !/frame-src/i.test(csp)) {
      const headers = new Headers(res.headers);
      headers.set('content-security-policy', `${csp}; frame-src http://127.0.0.1:${designCanvas.server.port}`);
      headers.delete('content-length');
      headers.delete('content-encoding');
      return new Response(await res.arrayBuffer(), { status: res.status, headers });
    }
    if (res.ok && isMainStyle(req.url) && req.url.startsWith(ocOrigin())) { // styly OpenCode bez pravidel, která sekají okno (src/ocCss.js)
      const { css, done, all } = patchCss(await res.text()); if (done < all) logLine(`[opencode] styly: přepsáno ${done} z ${all} drahých pravidel`);
      const headers = new Headers(res.headers); headers.delete('content-length'); headers.delete('content-encoding'); return new Response(css, { status: res.status, headers });
    }
    if (res.ok && req.method === 'GET' && req.url.startsWith(ocOrigin()) && /^\/command\/?$/.test(new URL(req.url).pathname)) { // srozumitelné popisy v nabídce „/“
      const text = await res.text(); let out = text; try { out = JSON.stringify(niceCommands(JSON.parse(text), I18N.lang)); } catch {}
      const headers = new Headers(res.headers); headers.delete('content-length'); headers.delete('content-encoding'); return new Response(out, { status: res.status, headers });
    }
    if (res.ok && isCzech(req.url) && req.url.startsWith(ocOrigin())) { // česky místo strojového překladu (src/ocCzech.js)
      const headers = new Headers(res.headers); headers.delete('content-length'); headers.delete('content-encoding'); return new Response(patchCzech(await res.text()).code, { status: res.status, headers });
    }
    if (!res.ok || !ocPatch.isMainBundle(req.url) || !req.url.startsWith(ocOrigin())) return res;
    const { code, patched } = ocPatch.patchBundle(await res.text());
    if (!patched) console.warn('[opencode] Vzor pro výběr složky v této verzi OpenCode nenalezen, zůstává původní výběr.');
    const headers = new Headers(res.headers);
    headers.delete('content-length');
    headers.delete('content-encoding');
    return new Response(code, { status: res.status, headers });
  });
}

// ---------------------------------------------------------------- výběr složky (rychlý přístup + dialog Windows)

let picker = null; // { win, resolve, multiple }
const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const uniqPaths = (list) => { const out = []; for (const p of list) if (p && !out.some((x) => samePath(x, p))) out.push(path.resolve(p)); return out; };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

async function ocProjects() {
  if (!ocServer.url) return [];
  try {
    const list = await (await ocGet(ocServer.url + 'project', 2000)).json();
    return (Array.isArray(list) ? list : []).sort((a, b) => (b.time?.updated || 0) - (a.time?.updated || 0)).map((p) => p.worktree).filter(Boolean);
  } catch { return []; }
}

// Složka s víc projekty uvnitř (např. „Claude code“ se zdarma, lossless-player…): agent v ní bloudí mezi
// projekty (změřeno v chatu uživatele 7.–8. 11.). Výběr složky na to upozorní a nabídne konkrétní projekty.
const PROJECT_MARKERS = ['package.json', '.git', 'Cargo.toml', 'pyproject.toml', 'go.mod', 'pom.xml', 'build.gradle', 'composer.json', 'Gemfile', '*.sln', '*.csproj'];
function isProjectDir(p) {
  try {
    const names = fs.readdirSync(p);
    return PROJECT_MARKERS.some((m) => (m.startsWith('*') ? names.some((n) => n.endsWith(m.slice(1))) : names.includes(m)));
  } catch { return false; }
}
function subProjects(p) {
  if (isProjectDir(p)) return [];
  try {
    return fs.readdirSync(p, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules')
      .map((d) => path.join(p, d.name)).filter(isProjectDir).slice(0, 12);
  } catch { return []; }
}

async function pickerData() {
  const forgot = settings.forgotFolders || [];
  const pinned = uniqPaths(settings.pinnedFolders || []).filter(isDir);
  const recent = uniqPaths([...(settings.recentFolders || []), ...(await ocProjects()), ...(settings.recentCwds || [])])
    .filter((p) => isDir(p) && !forgot.some((f) => samePath(f, p)) && !pinned.some((f) => samePath(f, p))).slice(0, 25);
  const multi = {};
  for (const p of [...pinned, ...recent]) { const s = subProjects(p); if (s.length >= 2) multi[p] = s; }
  return { pinned, recent, multi, lang: I18N.lang };
}

function rememberFolder(p) {
  settings.recentFolders = uniqPaths([p, ...(settings.recentFolders || [])]).filter(isDir).slice(0, 20);
  settings.forgotFolders = (settings.forgotFolders || []).filter((f) => !samePath(f, p));
  settings.lastCwd = path.resolve(p);
  saveSettings();
}

function finishPicker(result) {
  const pk = picker;
  if (!pk) return;
  picker = null;
  const list = [].concat(result || []).filter(isDir);
  list.forEach(rememberFolder);
  pk.resolve(list.length ? (list.length > 1 ? list : list[0]) : null);
  if (!pk.win.isDestroyed()) pk.win.destroy();
}

ipcMain.on('oc:prefs', (e) => {
  // texty panelu v OpenCode přeložené předem (sandboxovaný preload si soubor s překlady načíst nemůže)
  const strings = Object.fromEntries(I18N.keys().filter((k) => k.startsWith('oc.')).map((k) => [k, I18N.t(k)]));
  e.returnValue = fromOcOrBridge(e)
    ? {
      classicLayout: true,
      threads: threadActivity.snapshot(),
      autoRe: require('./guard/task-kind.cjs').internal.source, // zprávy, které agentovi posílá czek-guard (initAutoMessages)
      bypassPermissionNotices: bypassPermissionNotices(),
      lang: I18N.lang,
      locale: I18N.locale(),
      strings,


      presets: settings.presets !== false ? uiPresets() : [],
      startDir: e.sender === ocWin?.webContents && folderTrust.ready(ocCwd()) ? ocCwd() : '', // okno bez projektu → rovnou nový chat tady
      teacher: settings.teacher !== false && opencode.teacherAvailable(), // veřejná verze soubory učitele nemá → přepínač se neukáže
    }
    : {};
});
// Pravidla učitele (Agentic Starter Kit): přepínač u promptu po relacích. Výchozí stav pro nové chaty =
// settings.teacherDefault (vypnuto); přepnutí rozepsaného chatu (bez id) = pending, převezme ho 1. zpráva (guard).
function teacherState() {
  const sessions = settings.teacherSessions && typeof settings.teacherSessions === 'object' ? settings.teacherSessions : {};
  const p = settings.teacherPending;
  return { default: settings.teacherDefault === true, sessions, pending: p && Date.now() - p.at < 15 * 60e3 ? p : null };
}
const saveTeacher = () => { saveSettings(); if (settings.teacher !== false) opencode.writeTeacherState(teacherState(), true); };
ipcMain.handle('teacher:get', (e, sid) => {
  if (!fromOcOrBridge(e)) return null;
  const st = teacherState();
  const own = typeof sid === 'string' ? st.sessions[sid] : undefined;
  return { on: own ?? st.default, explicit: own !== undefined, default: st.default };
});
ipcMain.handle('teacher:set', (e, d) => {
  if (!fromOcOrBridge(e) || typeof d?.on !== 'boolean') return null;
  if (typeof d.sid === 'string' && /^[\w-]{4,80}$/.test(d.sid)) {
    const s = { ...(settings.teacherSessions || {}) };
    delete s[d.sid]; s[d.sid] = d.on; // nejnovější na konec (strop 500 v opencode.writeTeacherState)
    const keys = Object.keys(s); if (keys.length > 500) for (const k of keys.slice(0, keys.length - 500)) delete s[k];
    settings.teacherSessions = s;
    if (settings.teacherPending && d.adopt) settings.teacherPending = null;
  } else settings.teacherPending = { on: d.on, at: Date.now() };
  saveTeacher();
  logLine('[učitel] pravidla učitele', d.on ? 'zapnutá' : 'vypnutá', d.sid ? 'v relaci ' + d.sid : 'v rozepsaném chatu');
  return { on: d.on, explicit: true, default: settings.teacherDefault === true };
});
// Kombinace presetů (uživatel 27. 11.): k presetu chatu (agent relace) přidané další presety. Stav po relacích
// settings.presetExtras; výběr v rozepsaném chatu (bez id) = pending, převezme ho 1. zpráva (guard, preset-extras.json).
const EXTRA_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const cleanExtras = (a) => (Array.isArray(a) ? [...new Set(a.filter((x) => typeof x === 'string' && EXTRA_RE.test(x)))].slice(0, 4) : []);
function extrasState() {
  const sessions = settings.presetExtras && typeof settings.presetExtras === 'object' ? settings.presetExtras : {};
  const p = settings.presetExtrasPending;
  return { sessions, pending: p && Date.now() - p.at < 15 * 60e3 ? p : null };
}
const saveExtras = () => { saveSettings(); if (settings.presets !== false) opencode.writeExtrasState(extrasState(), true); };
ipcMain.handle('presets:extras:get', (e, sid) => {
  if (!fromOcOrBridge(e)) return null;
  const st = extrasState();
  if (typeof sid === 'string' && Object.prototype.hasOwnProperty.call(st.sessions, sid)) return { extras: st.sessions[sid], explicit: true };
  return { extras: typeof sid === 'string' ? [] : (st.pending?.extras || []), explicit: false };
});
ipcMain.handle('presets:extras:set', (e, d) => {
  if (!fromOcOrBridge(e) || !Array.isArray(d?.extras)) return null;
  const extras = cleanExtras(d.extras);
  if (typeof d.sid === 'string' && /^[\w-]{4,80}$/.test(d.sid)) {
    const s = { ...(settings.presetExtras || {}) };
    delete s[d.sid]; s[d.sid] = extras;
    const keys = Object.keys(s); if (keys.length > 500) for (const k of keys.slice(0, keys.length - 500)) delete s[k];
    settings.presetExtras = s;
    if (d.adopt) settings.presetExtrasPending = null;
  } else settings.presetExtrasPending = extras.length ? { extras, at: Date.now() } : null;
  saveExtras();
  logLine('[presety] kombinace', extras.length ? extras.join(' + ') : 'žádná', d.sid ? 'v relaci ' + d.sid : 'v rozepsaném chatu');
  return { extras, explicit: true };
});
// Presety chatu pro výběr v nové relaci (src/presets): jen ty s plánem (= agent v konfiguraci OpenCode) + obecný chat
function uiPresets() {
  try {
    return opencode.presetsData(I18N.lang, settings.customPresets).filter((p) => p.plan || p.agent === 'build')
      .map((p) => ({ id: p.id, agent: p.agent, color: p.color, name: p.name, tag: p.tag, desc: p.desc, skills: p.plan ? p.skills.length : 0, custom: !!p.custom }));
  } catch { return []; }
}
// ---------------------------------------------------------------- vlastní presety (uživatel 26. 11.)
// Editor je ve výběru presetu v nové relaci (src/ocPreload.js). Uložení → konfigurace OpenCode (agent my-…) + restart
// serveru, až nic neběží (refreshOpencodeModels načte okno znovu → výběr ukáže nový preset).
const fromOc = (e) => fromOcOrBridge(e);
const PRESET_COLORS = ['#C8552B', '#2D6BE0', '#2A8A5C', '#C2362F', '#C98A14', '#0F8584', '#5A6878', '#8B6F47'];
function skillChoices() {
  const names = (leanSkills() || skills.bundled(SKILLS_BUNDLE())).filter((n) => n !== 'customize-opencode' && !/^(caveman|cavecrew)/.test(n));
  return names.map((name) => {
    let desc = '';
    try {
      const md = fs.readFileSync(path.join(SKILLS_BUNDLE(), name, 'SKILL.md'), 'utf8');
      const m = md.match(/^description:\s*(.+)$/m);
      desc = skills.shortDesc(String(m?.[1] || '').replace(/^['"]|['"]$/g, ''), 110);
    } catch {}
    return { name, desc };
  });
}
const slugify = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'preset';
const rulesPath = () => path.join(opencode.GUARD_DIR(), 'output-rules.json');
ipcMain.handle('presets:rules', (e, changes) => {
  if (!fromOc(e)) return null;
  const file = rulesPath();
  const agents = uiPresets();
  let rules = {};
  try {
    if (fs.existsSync(file)) rules = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!rules || typeof rules !== 'object' || Array.isArray(rules)) return null;
    if (changes !== undefined) {
      const allowed = new Set(['*', ...agents.map(p => p.agent)]);
      for (const [key, value] of Object.entries(changes)) {
        if (!allowed.has(key) || typeof value !== 'string' || value.length > 4000) return null;
        if (value.trim()) rules[key] = value.trim();
        else delete rules[key];
      }
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(rules), { mode: 0o600 });
      fs.renameSync(file + '.tmp', file);
    }
    return { rules, agents };
  } catch { return null; }
});
ipcMain.handle('presets:custom', (e) => {
  if (!fromOc(e)) return null;
  return { presets: (settings.customPresets || []).map((p) => ({ ...p })), skills: skillChoices(), colors: PRESET_COLORS };
});
ipcMain.handle('presets:save', async (e, p) => {
  if (!fromOc(e) || !p || typeof p !== 'object') return { ok: false, error: 'bad' };
  const name = String(p.name || '').trim().slice(0, 40);
  const plan = String(p.plan || '').trim();
  if (!name) return { ok: false, error: I18N.t('oc.cpErrName') };
  if (plan.length < 80) return { ok: false, error: I18N.t('oc.cpErrPlan') };
  const known = new Set(skillChoices().map((s) => s.name));
  const list = Array.isArray(settings.customPresets) ? [...settings.customPresets] : [];
  let id = typeof p.id === 'string' && opencode.CUSTOM_ID.test(p.id) && list.some((x) => x.id === p.id) ? p.id : null;
  if (!id) { const b = 'my-' + slugify(name); id = b; for (let i = 2; list.some((x) => x.id === id) || opencode.presetsData('en').some((x) => x.agent === id); i++) id = `${b}-${i}`; }
  const rec = { id, name, tag: String(p.tag || '').trim().slice(0, 40), desc: String(p.desc || '').trim().slice(0, 160),
    color: PRESET_COLORS.includes(p.color) ? p.color : PRESET_COLORS[0], skills: (Array.isArray(p.skills) ? p.skills : []).filter((s) => known.has(s)).slice(0, 12), plan: plan.slice(0, 12000) };
  if (list.length >= 24 && !list.some((x) => x.id === id)) return { ok: false, error: I18N.t('oc.cpErrMax') };
  const i = list.findIndex((x) => x.id === id);
  if (i >= 0) list[i] = rec; else list.push(rec);
  settings.customPresets = list;
  saveSettings();
  logLine('[presety] vlastní preset uložen', id, `(${rec.skills.length} skills, plán ${rec.plan.length} znaků)`);
  refreshOpencodeModels(true, { fresh: false }).catch((err) => logLine('[presety] obnova konfigurace selhala', err.message));
  return { ok: true, id };
});
ipcMain.handle('presets:delete', async (e, id) => {
  if (!fromOc(e) || typeof id !== 'string') return { ok: false };
  const list = (settings.customPresets || []).filter((x) => x.id !== id);
  if (list.length === (settings.customPresets || []).length) return { ok: false };
  settings.customPresets = list;
  saveSettings();
  logLine('[presety] vlastní preset smazán', id);
  refreshOpencodeModels(true, { fresh: false }).catch(() => {});
  return { ok: true };
});
// Jeden dotaz na model stejnou cestou jako agent (OmniRoute → závod → combo tieru Max, jinak záložní proxy czek-ai).
async function modelChat(messages, { maxTokens = 3000, timeoutMs = 180000, tier = 'max' } = {}) {
  let url, model, headers = { 'content-type': 'application/json' };
  if (process.env.ZDARMA_TEST_MODEL_URL) { url = process.env.ZDARMA_TEST_MODEL_URL; model = tier; } // jen testy
  else if (omni?.ready && raceUrl) {
    url = raceUrl + '/v1/chat/completions';
    model = omni.comboFor(tier) || `zdarma-${tier}`;
    const key = omni.apiKey || await omni.ensureKey().catch(() => null);
    if (key) headers.authorization = 'Bearer ' + key;
  } else {
    if (!proxy.server) await startProxy({ fallbackPort: true });
    url = proxyStatus().url + '/chat/completions';
    model = tier;
  }
  const r = await fetch(url, { method: 'POST', headers, signal: AbortSignal.timeout(timeoutMs), body: JSON.stringify({ model, stream: false, max_tokens: maxTokens, temperature: 0.3, messages }) });
  const raw = await r.text();
  let j = null; try { j = JSON.parse(raw); } catch {}
  if (!r.ok) throw new Error(String(j?.error?.message || raw).slice(0, 300));
  return { text: String(j?.choices?.[0]?.message?.content || '').trim(), model: r.headers.get('x-omniroute-model') || j?.model || model };
}
ipcMain.handle('presets:generate', async (e, p) => {
  if (!fromOc(e) || !p) return { ok: false, error: 'bad' };
  const gen = require('./presetGen');
  const name = String(p.name || '').trim().slice(0, 40);
  if (!name) return { ok: false, error: I18N.t('oc.cpErrName') };
  const goal = [String(p.desc || '').trim(), String(p.tag || '').trim()].filter(Boolean).join(' – ') || name;
  const known = new Set(skillChoices().map((s) => s.name));
  const sk = (Array.isArray(p.skills) ? p.skills : []).filter((s) => known.has(s));
  const t0 = Date.now();
  try {
    let last = [];
    for (let attempt = 0; attempt < 2; attempt++) {
      const extra = last.length ? `A previous draft was rejected for: ${last.join('; ')}. Avoid that.` : '';
      const r = await modelChat([{ role: 'user', content: gen.planPrompt({ name, goal, skills: sk, extra }) }]);
      const plan = gen.cleanPlan(r.text);
      last = gen.checkPlan(plan);
      if (!last.length) { logLine('[presety] plán vlastního presetu napsal', r.model, `${Date.now() - t0} ms`); return { ok: true, plan, model: r.model }; }
      logLine('[presety] plán vlastního presetu odmítnut kontrolou:', last.join('; '));
    }
    return { ok: false, error: I18N.t('oc.cpErrGen', { why: last.join('; ') }) };
  } catch (err) {
    logLine('[presety] psaní plánu selhalo', err.message);
    return { ok: false, error: I18N.t('oc.cpErrGen', { why: err.name === 'TimeoutError' ? 'timeout' : err.message }) };
  }
});
// ---------------------------------------------------------------- agent-browser (vercel-labs, Apache-2.0)
async function ensureAgentBrowser() {
  if (settings.agentBrowser === false || process.env.ZDARMA_SKIP_NET || (process.env.ZDARMA_USER_DATA && !process.env.CZEK_AGENT_BROWSER)) return null;
  const ab = require('./agentBrowser');
  if (ab.ready(DATA())) return { ok: true, skipped: true };
  const nd = findNode();
  const npmCli = nd?.node ? require('./installer').npmCliFor(nd.node) : null;
  return ab.install(DATA(), { node: nd?.node, npmCli, log: logLine });
}
// ---------------------------------------------------------------- integrace do VS Code (src/webBridge.js, vscode/czek-ai)
// Rozšíření czek-ai ve VS Code čte <userData>/vscode.json { port, token } a ukazuje stránku mostu (OpenCode + funkce
// czek-ai) v panelu; modely czek-ai nabízí i vestavěnému chatu VS Code (/__czek/v1, stejná cesta jako agent).
let webBridge = null;
const BRIDGE_FILE = () => path.join(DATA(), 'vscode.json');
function bridgeToken() {
  try { const j = JSON.parse(fs.readFileSync(BRIDGE_FILE(), 'utf8')); if (/^[0-9a-f]{40}$/.test(j.token || '')) return j.token; } catch {}
  return require('crypto').randomBytes(20).toString('hex');
}
async function bridgeModels(req, res, p) {
  const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  const tiers = ['max', 'high', 'low'];
  if (p === '/v1/models') return send(200, { object: 'list', data: tiers.map((id) => ({ id, object: 'model', owned_by: 'czek-ai' })) });
  if (p !== '/v1/chat/completions' || req.method !== 'POST') return send(404, { error: { message: 'not found' } });
  let body = '';
  for await (const c of req) { body += c; if (body.length > 8_000_000) return send(413, { error: { message: 'too big' } }); }
  let j; try { j = JSON.parse(body); } catch { return send(400, { error: { message: 'bad json' } }); }
  const tier = tiers.includes(j.model) ? j.model : 'max';
  let url, headers = { 'content-type': 'application/json' };
  if (process.env.ZDARMA_TEST_MODEL_URL) { url = process.env.ZDARMA_TEST_MODEL_URL; j.model = tier; }
  else if (omni?.ready && raceUrl) {
    url = raceUrl + '/v1/chat/completions';
    j.model = omni.comboFor(tier) || `zdarma-${tier}`;
    const key = omni.apiKey || await omni.ensureKey().catch(() => null);
    if (key) headers.authorization = 'Bearer ' + key;
  } else {
    if (!proxy.server) await startProxy({ fallbackPort: true });
    url = proxyStatus().url + '/chat/completions';
    j.model = tier;
  }
  const ctrl = new AbortController();
  req.on('close', () => { if (!res.writableEnded) ctrl.abort(); });
  try {
    const r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(j), signal: ctrl.signal });
    res.writeHead(r.status, { 'content-type': r.headers.get('content-type') || 'application/json', 'cache-control': 'no-store' });
    if (r.body) for await (const c of r.body) res.write(c);
    res.end();
    logLine('[most] VS Code chat:', tier, r.status);
  } catch (e) { if (!res.headersSent) send(502, { error: { message: e.message } }); else res.end(); }
}
async function startWebBridge() {
  if (webBridge || settings.vscodeBridge === false) return;
  const token = bridgeToken();
  webBridge = require('./webBridge').createBridge({ token, ocUrl: () => ocServer.url || '', preloadFile: path.join(__dirname, 'ocPreload.js'), handlers: bridgeHandlers, syncHandlers: bridgeSync, onModels: bridgeModels, log: logLine });
  const want = Number(process.env.ZDARMA_BRIDGE_PORT) || Number(settings.bridgePort) || 4097;
  const port = await webBridge.listen(want);
  if (!port) { webBridge = null; return; }
  try { fs.writeFileSync(BRIDGE_FILE(), JSON.stringify({ port, token, version: VERSION, pid: process.pid, at: new Date().toISOString() }, null, 1) + '\n'); } catch (e) { logLine('[most] vscode.json nejde zapsat', e.message); }
  logLine('[most] webový most pro VS Code na portu', port);
}
// web OpenCode hlásí prázdný výběr modelu („No model results“ bez hledání) → hlídač hned, s reakcí
let uiNoModelsAt = 0;
ipcMain.on('oc:noModels', (e) => {
  if (!fromOcOrBridge(e)) return;
  if (Date.now() - uiNoModelsAt < 20000) return;
  uiNoModelsAt = Date.now();
  logLine('[opencode] výběr modelu je prázdný (No model results) –', ocWin.webContents.getURL().slice(-80));
  watchInstances('ui').catch(() => {});
});
// Novější sestavení na ploše (czek-ai-X.Y.Z.exe vedle běžící czek-ai.exe) → lišta v okně OpenCode s restartem.
const upgrade = require('./upgrade');
const DESKTOP_DIR = () => process.env.CZEK_DESKTOP_DIR || app.getPath('desktop');
// Dev verze z klonu soukromého repa (tools/dev-install.js): nové commity si stahuje sama (src/devUpdate.js),
// kód použije při startu; za běhu stejná lišta s restartem místo „novější exe na ploše“.
const devUpdate = require('./devUpdate');
const DEV_DIR = app.isPackaged ? null : devUpdate.devRoot(path.join(__dirname, '..'));
let devPending = null;
const devArgs = () => process.argv.slice(1).filter((a) => a !== '--dev-updated');
// Nainstalovaná verze (czek-ai-X.Y.Z-setup.exe): nové vydání z GitHubu stáhne na pozadí (src/releaseUpdate.js),
// lišta pak nabídne restart do něj. Kontrola 30 s po startu a pak každých 6 h; CZEK_NO_AUTO_UPDATE=1 vypne.
const releaseUpdate = require('./releaseUpdate');
// Přenosná exe a Linux (uživatel 6. 12.: „chci aby appka sama kontrolovala aktualizace, a pripadne aby na uzivatele
// vyskocila notifikace na update“) se jen podívají a upozorní: lišta + oznámení s odkazem na stránku vydání.
// CZEK_UPDATE_KIND=setup|portable|linux vynutí druh (testy ze zdrojáků), CZEK_UPDATE_API = jiná adresa API (testy).
const UPDATE_KIND = process.env.CZEK_NO_AUTO_UPDATE ? null : process.env.CZEK_UPDATE_KIND
  || (!app.isPackaged ? null : process.platform === 'win32' ? (process.env.PORTABLE_EXECUTABLE_FILE ? 'portable' : 'setup') : process.platform === 'linux' ? 'linux' : null);
const INSTALLED = UPDATE_KIND === 'setup';
// Oznámení Windows patří k zástupci ze Start menu (instalátor mu dá AUMID = appId). Bez toho by po tiché instalaci
// (appku spustí instalátor, ne zástupce) oznámení nemusela jít zobrazit.
if (process.platform === 'win32' && app.isPackaged && !process.env.PORTABLE_EXECUTABLE_FILE) app.setAppUserModelId('cz.lukasvitek.czekai');
let relPending = null; // { version, file } – stažený instalátor (setup)
let relAvail = null;   // { version, page } – novější vydání ke stažení ručně (portable, linux)
let releaseCheckInFlight;
function releaseCheck(manual = false) {
  const kind = UPDATE_KIND || (manual && !process.env.CZEK_NO_AUTO_UPDATE && !app.isPackaged
    ? (process.platform === 'win32' ? 'setup' : process.platform === 'linux' ? 'linux' : null) : null);
  if (!kind) return Promise.resolve({ status: 'unavailable' });
  if (!releaseCheckInFlight) {
    releaseCheckInFlight = runReleaseCheck(kind).finally(() => { releaseCheckInFlight = null; });
  }
  return releaseCheckInFlight;
}
async function runReleaseCheck(kind) {
  try {
    const rel = await releaseUpdate.check(VERSION, { kind });
    settings.updateCheckedAt = Date.now(); saveSettings();
    if (!rel) {
      relAvail = null;
      relPending = null;
      if (settings.updateAvail) { delete settings.updateAvail; saveSettings(); }
      return { status: 'current' };
    }
    if (!INSTALLED) {
      if (relAvail?.version !== rel.version) logLine('[update] nové vydání', rel.version, '(běží', VERSION + ') → jen upozornit, stránka', rel.page);
      relAvail = { version: rel.version, page: rel.page, highlights: rel.highlights || [] };
      rememberUpdate(rel);
      return { status: 'available', version: rel.version, page: rel.page };
    }
    if (relPending?.version === rel.version) return { status: 'ready', version: rel.version };
    logLine('[update] nové vydání', rel.version, '(běží', VERSION + ') → stahuji', rel.name, rel.via === 'web' ? '(GitHub API v limitu → údaje z webu vydání)' : '');
    const file = await releaseUpdate.download(rel, path.join(app.getPath('temp'), 'czek-ai-update'));
    relPending = { version: rel.version, file, highlights: rel.highlights || [] };
    logLine('[update] instalátor připraven', file, rel.sha256 ? 'SHA-256 OK' : '(bez SHA-256 z GitHubu, jen velikost)');
    rememberUpdate(rel);
    return { status: 'ready', version: rel.version };
  } catch (e) {
    logLine('[update] kontrola/stažení nevyšlo:', e.message);
    return { status: 'error' };
  }
}
// Oznámení o nové verzi je karta v okně OpenCode (src/ocPreload.js initUpgradeBar; uživatel 6. 12.: „notifikace mela byt
// in app, ne windows notifikace“). Známou novější verzi si pamatujeme (settings.updateAvail) → po restartu se karta
// ukáže hned (kontrola proběhne bez čekání na 6 h), ne až za dalších 6 h.
function rememberUpdate(rel) {
  if (settings.updateAvail?.version === rel.version) return;
  settings.updateAvail = { version: rel.version }; saveSettings();
  logLine('[update] karta v okně: nová czek-ai', rel.version, '| body:', (rel.highlights || []).join(' · ') || '–');
}
// Kontrola 10 s po startu, pak každých 5 min; dotaz na GitHub nejvýš jednou za 15 min (i přes restarty a spánek PC)
const UPDATE_INTERVAL_MS = 15 * 60000;
if (UPDATE_KIND) app.whenReady().then(() => {
  const known = () => settings.updateAvail?.version && upgrade.cmp(settings.updateAvail.version, VERSION) > 0;
  const due = () => known() || Date.now() - (settings.updateCheckedAt || 0) > UPDATE_INTERVAL_MS;
  setTimeout(() => { if (due()) releaseCheck(); }, Number(process.env.CZEK_UPDATE_DELAY_MS) || 10000);
  setInterval(() => { if (Date.now() - (settings.updateCheckedAt || 0) > UPDATE_INTERVAL_MS) releaseCheck(); }, 5 * 60000);
});
ipcMain.handle('app:update', () => {
  if (DEV_DIR) return devPending ? { dev: true, current: devPending.head, version: devPending.up, subject: devPending.subject.slice(0, 80) } : null;
  if (INSTALLED) return relPending ? { release: true, current: VERSION, version: relPending.version, highlights: relPending.highlights } : null;
  const nb = (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_FILE) ? upgrade.newerBuild(DESKTOP_DIR(), VERSION) : null;
  if (nb) return { current: VERSION, version: nb.version };
  return relAvail ? { release: true, manual: true, current: VERSION, version: relAvail.version, highlights: relAvail.highlights } : null;
});
ipcMain.handle('app:upgrade', (e) => {
  if (!fromOcOrBridge(e)) return false;
  if (DEV_DIR) {
    if (!devPending) return false;
    logLine('[dev] restart do nové verze', devPending.up, devPending.subject);
    app.relaunch({ args: devArgs() }); // nové spuštění samo sloučí (devUpdate.startup)
    setTimeout(() => app.quit(), 300);
    return true;
  }
  if (INSTALLED) {
    if (!relPending || !fs.existsSync(relPending.file)) { relPending = null; return false; }
    logLine('[update] tichá instalace', relPending.version, relPending.file);
    // instalátor počká na ukončení appky (electron-builder NSIS) a po instalaci ji sám spustí
    require('child_process').spawn(relPending.file, releaseUpdate.installArgs(), { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    setTimeout(() => app.quit(), 300);
    return true;
  }
  const nb = upgrade.newerBuild(DESKTOP_DIR(), VERSION);
  if (!nb && relAvail) { shell.openExternal(relAvail.page); logLine('[update] otevřena stránka vydání', relAvail.version); return 'opened'; }
  // spuštěná přenosná exe (electron-builder portable); nová jde vždy na czek-ai.exe (viz upgradeTarget)
  const { to: target, old } = upgrade.upgradeTarget(process.env.PORTABLE_EXECUTABLE_FILE);
  if (!nb || !target) { logLine('[app] přechod na novou verzi nejde:', !nb ? 'žádná novější na ploše' : 'neběží přenosná exe'); return false; }
  const cmdFile = path.join(require('os').tmpdir(), `czek-upgrade-${Date.now()}.cmd`);
  fs.writeFileSync(cmdFile, upgrade.upgradeScript({ from: nb.file, to: target, old }));
  require('child_process').spawn('cmd.exe', ['/c', cmdFile], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  logLine('[app] přechod na verzi', nb.version, '→', target);
  setTimeout(() => app.quit(), 300);
  return true;
});
function openProfileSection(section) {
  if (!ocWin || ocWin.isDestroyed()) return openZdarma('settings');
  return ocWin.webContents.executeJavaScript('window.__czekOpenSettings?.('+JSON.stringify(section)+')');
}
ipcMain.handle('oc:openSettings', (e, page) => {
  if (!fromOcOrBridge(e)) return false;
  if (['sites','craft'].includes(page)) { openZdarma(page); return true; }
  return openProfileSection(['general', 'plans', 'keys', 'localai', 'usage', 'models', 'agent', 'sync', 'webai', 'data', 'about'].includes(page) ? page : 'keys');
});
ipcMain.handle('win:close', () => {
  if (ocWin && !ocWin.isDestroyed() && win && !win.isDestroyed()) {
    win.close();
    if (ocWin.isMinimized()) ocWin.restore();
    ocWin.focus();
    return { closed: true };
  }
  return { closed: false };
});

const fromPicker = (e) => picker && !picker.win.isDestroyed() && e.sender === picker.win.webContents;

ipcMain.handle('oc:pickFolder', (e, opts) => {
  if (!fromOcOrBridge(e)) return null;
  if (picker) { picker.win.focus(); return null; }
  return new Promise((resolve) => {
    const w = new BrowserWindow({
      parent: ocWin, modal: true, width: 620, height: 560, minWidth: 420, minHeight: 360,
      title: opts?.title || I18N.t('picker.title'), show: false, autoHideMenuBar: true,
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1f21' : '#ffffff',
      ...appFrame(),
      icon: path.join(__dirname, 'renderer', 'icon.png'),
      webPreferences: { preload: path.join(__dirname, 'pickerPreload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    w.setMenu(null);
    appFrameWindow(w);
    picker = { win: w, resolve, multiple: !!opts?.multiple };
    w.on('closed', () => finishPicker(null));
    w.once('ready-to-show', () => { if (process.env.ZDARMA_HIDDEN) { w.setPosition(-3800, -3800); w.showInactive(); } else w.show(); });
    w.webContents.on('will-navigate', (ev) => ev.preventDefault());
    w.loadFile(path.join(__dirname, 'renderer', 'picker.html'));
  });
});

ipcMain.handle('picker:data', (e) => (fromPicker(e) ? pickerData() : null));
ipcMain.handle('picker:choose', (e, p) => { if (fromPicker(e) && isDir(p)) finishPicker(p); });
ipcMain.handle('picker:cancel', (e) => { if (fromPicker(e)) finishPicker(null); });
ipcMain.handle('picker:browse', async (e) => {
  if (!fromPicker(e)) return;
  const r = await dialog.showOpenDialog(picker.win, {
    title: I18N.t('picker.dlgPick'),
    defaultPath: isDir(settings.lastCwd) ? settings.lastCwd : app.getPath('documents'),
    properties: ['openDirectory', 'createDirectory', ...(picker?.multiple ? ['multiSelections'] : [])],
  });
  if (picker && !r.canceled && r.filePaths.length) finishPicker(r.filePaths);
});
ipcMain.handle('picker:addPinned', async (e) => {
  if (!fromPicker(e)) return null;
  const r = await dialog.showOpenDialog(picker.win, {
    title: I18N.t('picker.dlgAdd'),
    defaultPath: isDir(settings.lastCwd) ? settings.lastCwd : app.getPath('documents'),
    properties: ['openDirectory', 'createDirectory', 'multiSelections'],
  });
  if (!r.canceled) { settings.pinnedFolders = uniqPaths([...(settings.pinnedFolders || []), ...r.filePaths]); saveSettings(); }
  return pickerData();
});
ipcMain.handle('picker:pin', (e, p, on) => {
  if (!fromPicker(e) || typeof p !== 'string') return null;
  const rest = (settings.pinnedFolders || []).filter((x) => !samePath(x, p));
  settings.pinnedFolders = on ? uniqPaths([...rest, p]) : rest;
  saveSettings();
  return pickerData();
});
ipcMain.handle('picker:forget', (e, p) => {
  if (!fromPicker(e) || typeof p !== 'string') return null;
  settings.recentFolders = (settings.recentFolders || []).filter((x) => !samePath(x, p));
  settings.forgotFolders = uniqPaths([...(settings.forgotFolders || []), p]).slice(-100);
  saveSettings();
  return pickerData();
});

// ---------------------------------------------------------------- IPC

ipcMain.handle('site-studio:save-html', require('./siteSave').makeSave({
  trusted: fromLocalQwenFrame, getWindow: ()=>win,
  showDialog: (owner,options)=>dialog.showSaveDialog(owner,options),
  writeFile: (file,html,options)=>fs.promises.writeFile(file,html,options)
}));

ipcMain.handle('settings:get', () => publicSettings());

function fromLocalQwenFrame(e) {
  const frame = e?.senderFrame;
  const settingsPage = require('node:url').pathToFileURL(path.join(__dirname, 'renderer', 'index.html')).href;
  return !!(win && !win.isDestroyed() && e?.sender === win.webContents && frame &&
    frame === e.sender.mainFrame && typeof frame.url === 'string' && frame.url.split('#')[0] === settingsPage);
}

ipcMain.handle('local-qwen:check', (e, runtime) => {
  if (!fromLocalQwenFrame(e)) return { state: 'invalid' };
  return require('./localQwen').checkLocalQwen(runtime);
});

let localQwenJob = null;
const validQwenRequestId = (id) => typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);

ipcMain.handle('local-qwen:ask', async (e, id, runtime, model, prompt, history, longReply = false) => {
  if (!fromLocalQwenFrame(e) || !validQwenRequestId(id) || typeof longReply !== 'boolean') return { state: 'invalid' };
  if (localQwenJob && !localQwenJob.ctrl.signal.aborted) return { state: 'busy' };
  const sender = e.sender;
  const ctrl = new AbortController();
  const job = { sender, id, ctrl };
  localQwenJob = job;
  const abort = () => ctrl.abort();
  sender.once('destroyed', abort);
  sender.once('did-start-loading', abort);
  try {
    return await require('./localQwen').askLocalQwen(runtime, model, prompt, { signal: ctrl.signal, history, longReply });
  } finally {
    if (!sender.isDestroyed()) {
      sender.removeListener('destroyed', abort);
      sender.removeListener('did-start-loading', abort);
    }
    if (localQwenJob === job) localQwenJob = null;
  }
});

ipcMain.handle('local-qwen:cancel', (e, id) => {
  if (!fromLocalQwenFrame(e) || localQwenJob?.sender !== e.sender || localQwenJob.id !== id) return false;
  localQwenJob.ctrl.abort();
  return true;
});

ipcMain.handle('settings:set', (_e, patch) => {
  const p = patch || {};
  for (const k of ['model', 'mode', 'fallback', 'temperature', 'favorites', 'lastCwd', 'recentCwds', 'unfiltered', 'uncensoredMarks']) if (k in p) settings[k] = p[k];
  if ('tiers' in p) settings.tiers = tiers.sanitize(p.tiers);
  if ('preferFamilies' in p && Array.isArray(p.preferFamilies)) {
    settings.preferFamilies = p.preferFamilies.map((s) => String(s).trim()).filter((s) => s && s.length <= 60).slice(0, 20);
  }
  if ('wizardDone' in p) settings.wizardDone = !!p.wizardDone;
  if (p.wizardSkip) { settings.wizardSkips = (settings.wizardSkips || 0) + 1; earlyGo(); } // „Teď ne, chci psát“ (i během instalace OmniRoute)
  if ('benchSkipped' in p) settings.benchSkipped = !!p.benchSkipped; // nabídka benchmarku po průvodci: Přeskočit
  if ('ocOnlyTiers' in p) settings.ocOnlyTiers = !!p.ocOnlyTiers;
  if ('ocProviders' in p) settings.ocProviders = !!p.ocProviders;
  if ('showUnfiltered' in p) settings.showUnfiltered = !!p.showUnfiltered;
  if ('lang' in p) {
    settings.lang = p.lang === 'en' ? 'en' : 'cs';
    I18N.setLang(settings.lang);
    if (ocWin && !ocWin.isDestroyed()) { ocWin.setMenu(opencodeMenu()); ocWin.webContents.reload(); } // menu i panel v OpenCode
    setTimeout(() => refreshOpencodeModels().catch(() => {}), 0); // názvy tierlistů v nabídce modelů OpenCode (restart až v klidu)
  }
  if ('ocAutoAllow' in p) { settings.ocAutoAllow = p.ocAutoAllow === true; logLine('[povolit vše]', settings.ocAutoAllow ? 'ZAPNUTO' : 'vypnuto'); }
  if ('ocFullAuto' in p && !!p.ocFullAuto !== !!settings.ocFullAuto) {
    settings.ocFullAuto = p.ocFullAuto === true;
    logLine('[full-auto]', settings.ocFullAuto ? 'ZAPNUTO' : 'vypnuto');
    // OpenCode čte konfiguraci jen při startu → zapsat a restartovat jeho server (pracuje-li agent, až skončí)
    setTimeout(() => refreshOpencodeModels(true, { fresh: false }).catch((e) => logLine('[full-auto] zápis selhal', e.message)), 0);
  }
  if ('ocAutoAllow' in p || 'ocFullAuto' in p) syncBypassPermissionNotices();
  if ('router' in p) {
    settings.router = p.router === 'zdarma' ? 'zdarma' : 'omniroute';
    if (settings.router === 'zdarma') stopOmni(); else setTimeout(() => startOmni(), 0);
    setTimeout(() => send('proxy:changed', proxyStatus()), 50);
  }
  if (p.provider) {
    const { id, key, enabled } = p.provider;
    settings.providers[id] = settings.providers[id] || {};
    if (key !== undefined) settings.providers[id].key = WIZARD.cleanKey(key); // i v Nastavení: „Bearer …“, uvozovky, NAZEV=…
    if (enabled !== undefined) settings.providers[id].enabled = !!enabled;
    registry.invalidate();
  }
  if (p.custom) {
    const c = p.custom;
    const list = settings.customProviders;
    const i = list.findIndex((x) => x.id === c.id);
    if (c.remove) { if (i >= 0) list.splice(i, 1); } else {
      const prev = i >= 0 ? list[i] : {};
      const item = { id: c.id || 'custom-' + Date.now().toString(36), name: c.name ?? prev.name, baseUrl: c.baseUrl ?? prev.baseUrl, models: c.models ?? prev.models ?? '', key: c.key !== undefined ? String(c.key).trim() : prev.key || '' };
      if (i >= 0) list[i] = item; else list.push(item);
    }
    registry.invalidate();
  }
  const proxyChanged = ('proxy' in p && p.proxy !== settings.proxy) || ('proxyPort' in p && Number(p.proxyPort) !== settings.proxyPort);
  if ('proxy' in p) settings.proxy = !!p.proxy;
  if ('proxyPort' in p) {
    const n = Number(p.proxyPort);
    if (Number.isInteger(n) && n >= 1024 && n <= 65535) settings.proxyPort = n;
  }
  saveSettings();
  if (proxyChanged) startProxy({ fallbackPort: true });
  return publicSettings();
});

ipcMain.handle('proxy:status', () => proxyStatus());

// Tierlisty pro editor v nastavení: definice s aktuálním pořadím + všechny použitelné modely.
ipcMain.handle('tiers:get', async (_e, force) => {
  let zenCandidates = {};
  if (settings.ocBuiltinFree !== false) {
    const { candidates } = await import('./guard/zen-tiers.mjs');
    const managed = ['auto', ...tiers.tierDefs(settings).filter(t => t.builtIn && !t.models && !t.contextOverride).map(t => t.id)];
    zenCandidates = Object.fromEntries(managed.filter(id => candidates[id]).map(id => [id, candidates[id]]));
  }
  const { models } = await registry.list(!!force);
  return {
    zenCandidates,
    profiles: tiers.tierDefs(settings).map(({ id, name }) => ({ id, name })),
    tiers: tiers.overview(models, settings, registry),
    united: tiers.uniteModels(models, settings, registry),
    models: models.filter((m) => m.usable).map((m) => ({
      key: m.key, id: m.id, provider: m.provider, providerName: m.providerName, context: m.context, tools: m.tools,
      local: m.local, strength: tiers.classify(m), uncensored: registry.isUncensored(m),
    })),
    onlyTiers: settings.ocOnlyTiers !== false,
  };
});

// Využití limitů pro panel Kontext v okně OpenCode (vkládá ho ocPreload.js).
// Panel Kontext v OpenCode: součty tokenů a volání modelu (relace / projekt / dnes / vše) z databáze OpenCode
// a dnešní pokusy přes OmniRoute po modelech (každý pokus vč. neúspěšných a záložních). Dřív se to bralo
// z vlastní proxy czek-ai, přes kterou ale od napojení pluginu OmniRoute nic nejde („Nothing has gone through
// czek-ai“, 14. 11.).
let totalsCache = { key: '', at: 0, val: null };
const { QUOTA_RE } = require('./usageView');
let omniTodayCache = { at: 0, val: null };
async function omniToday() {
  if (!omni?.ready) return null;
  if (Date.now() - omniTodayCache.at < 10000) return omniTodayCache.val;
  omniTodayCache.at = Date.now();
  try {
    const rows = await omni.api('GET', '/api/usage/call-logs?limit=2000');
    const mid = new Date(); mid.setHours(0, 0, 0, 0);
    const per = new Map();
    let calls = 0, ok = 0, errors = 0;
    for (const r of Array.isArray(rows) ? rows : []) {
      if (isTestRow(r) || !(Date.parse(r.timestamp) >= mid.getTime()) || !r.model || r.model === 'model-sync') continue;
      const prov = omni.nodeToProvider.get(r.provider) || r.provider || '?';
      const key = `${prov}/${r.model}`;
      const m = per.get(key) || { key, providerName: registry.provider(prov)?.p?.name || prov, calls: 0, ok: 0, errors: 0, tokens: 0, ms: 0, lastError: '' };
      const st = Number(r.status) || 0;
      m.calls++; calls++;
      const when = Date.parse(r.timestamp) || 0;
      if (st >= 200 && st < 300) { m.okAt = Math.max(m.okAt || 0, when); } else if (QUOTA_RE.test(String(r.error || ''))) m.quotaAt = Math.max(m.quotaAt || 0, when);
      if (st >= 200 && st < 300) { m.ok++; ok++; } else { m.errors++; errors++; if (!m.lastError) m.lastError = `${st} ${String(r.error || '').slice(0, 140)}`; }
      m.tokens += (Number(r.tokens?.in ?? r.tokensIn ?? r.tokens_in) || 0) + (Number(r.tokens?.out ?? r.tokensOut ?? r.tokens_out) || 0);
      m.ms += Number(r.duration) || 0;
      per.set(key, m);
    }
    omniTodayCache.val = { calls, ok, errors, models: [...per.values()].sort((a, b) => b.calls - a.calls) };
  } catch (e) { omniTodayCache.val = { error: e.message }; }
  return omniTodayCache.val;
}
ipcMain.handle('oc:trust', async (e, dir, ok) => {
  if (!ocWin || ocWin.isDestroyed() || e.sender !== ocWin.webContents) return null;
  if (typeof dir !== 'string') return folderTrust.pending();
  if (!folderTrust.answer(dir, ok === true)) return folderTrust.pending();
  if (ok !== true) { // odmítnutá složka → jiná, ať okno nezůstane na chybách
    const to = await trustedDir();
    if (ocWin && !ocWin.isDestroyed()) ocWin.loadURL(ocOrigin() + '/' + Buffer.from(to).toString('base64url') + '/session').catch(() => {});
  }
  return folderTrust.pending();
});
// Word, Excel a PowerPoint přetažené do zprávy: okno OpenCode je odmítá, do chatu proto jde jejich text (src/guard/docs.mjs)
ipcMain.handle('oc:docText', async (e, name, data) => {
  if (!fromOcOrBridge(e) || typeof name !== 'string' || !data?.byteLength) return null;
  try { const { attached } = await import('./guard/docs.mjs'); return await attached({ filename: path.basename(name), url: 'data:application/octet-stream;base64,' + Buffer.from(data).toString('base64') }); } catch (x) { logLine('[příloha]', name, x.message); return null; }
});
ipcMain.handle('oc:limits', async (e, dir, sessionId) => {
  if (!fromOcOrBridge(e)) return null;
  const key = `${dir}|${sessionId}`;
  if (totalsCache.key !== key || Date.now() - totalsCache.at > 5000) totalsCache = { key, at: Date.now(), val: diag.usageTotals({ sessionId, dir }) };
  return { totals: totalsCache.val, omni: await omniToday() };
});

// Který model právě pracuje (pro štítek u výběru modelu v OpenCode a titulek okna).
const { callLogsDue } = require('./pollCadence');
let omniLast = null;
let omniLastAt = 0;
let omniFailSeen = new Set(); // id řádků se selháním, které už přepočet spustily
let omniFailRebalanceAt = 0;
function pollOmniLast() {
  // omni.stat = právě se zapisují skupiny: každý další dotaz by zápis brzdil (24. 12. 2026: 23 dotazů a 222 s práce navíc v jednom kole)
  if (!omni?.ready || omni.stat || !callLogsDue(Date.now(), omniLastAt, raceProxy?.active().length ? Date.now() : Math.max(ocLastBusyEvAt, raceProxy?.stats.last?.at || 0))) return;
  omniLastAt = Date.now();
  omni.api('GET', '/api/usage/call-logs?limit=12').then((rows) => {
    // 499 do 30 s = dotaz zrušil klient: poražení v závodě modelů (src/race.js), uživatel přerušil – ne selhání modelu
    const aborted = (x) => Number(x.status) === 499 && (Number(x.duration) || 0) < 30000;
    const list = (Array.isArray(rows) ? rows : []).filter((x) => x?.model && x.model !== 'model-sync' && !isTestRow(x) && !aborted(x));
    // Nové selhání (5xx, 429, visení…) → přepočítat pořadí hned, ne až při pravidelném přepočtu za 2 min.
    // Změřeno 15. 11. (stejný úkol 2×): první dotazy relace ztratily 84 a 126 s, protože GLM 4.7 Flash (529) a tři
    // poskytovatelé Nemotronu (503/504 po 30–45 s) zůstali v čele combo do prvního přepočtu.
    let fresh = false;
    for (const x of list) {
      const st = Number(x.status) || 0;
      if (st === 0 || (st >= 200 && st < 300) || [400, 413, 422].includes(st)) continue;
      const id = String(x.id || `${x.timestamp}|${x.model}|${st}`);
      if (!omniFailSeen.has(id)) { omniFailSeen.add(id); fresh = true; }
    }
    if (omniFailSeen.size > 400) omniFailSeen = new Set([...omniFailSeen].slice(-200));
    if (fresh && Date.now() - omniFailRebalanceAt > 15000) { omniFailRebalanceAt = Date.now(); scheduleSlowRebalance(1500); }
    const r = list[0];
    if (!r) return;
    const provId = omni.nodeToProvider.get(r.provider) || r.provider || 'omniroute';
    const provName = registry.provider(provId)?.p?.name || provId;
    // vítěz závodu má v OmniRoute jako požadovaný model sám sebe → tier podle závodu
    const req = r.requestedModel || r.requested_model || '';
    const rl = raceProxy?.stats.last;
    omniLast = {
      ok: Number(r.status) >= 200 && Number(r.status) < 300,
      status: Number(r.status) || 0,
      model: `${provId}/${r.model}`,
      providerName: provName,
      tier: rl && rl.winner === req && Date.now() - rl.at < 10 * 60000 ? rl.combo : req,
      ms: Number(r.duration) || 0,
      error: String(r.error || '').slice(0, 120),
    };
  }).catch(() => {});
}
const turnSince = new Map(); // chat → od kdy agent pracuje na poslední zprávě (jednotlivé kroky trvají jen vteřiny)
function activeInfo(sid) {
  pollOmniLast();
  const a = proxy.server?.activity;
  const names = Object.fromEntries(tiers.tierDefs(settings).map((d) => [d.id, d.name]));
  if (sid !== undefined) {
    const view = chatModels.read(sid, monitor.sessions.get(sid), raceProxy?.active() || [], a);
    const setup = earlyOpened && omniInstall.running ? I18N.t('oc.setupRun', { pct: omniInstall.pct || 1 }) : '';
    const doing = localDoing && localDoing.phase !== 'idle' && (!localDoing.sid || localDoing.sid === sid) ? localDoing : null;
    return { ...view, rev: ocEvLive ? sessionsRev : null, turnSince: turnSince.get(sid) || 0, local: doing && { ...doing, name: localAi.nameOf(doing.model), tps: localAi.speedOf(doing.model) }, ajax: ajaxDoing.get(sid) || null, effort: agents?.effortOf?.(sid) || null, plan: planTracker.get(sid), setup, tierNames: names, now: Date.now(), fullAuto: settings.ocFullAuto === true, bypass: !!(settings.ocAutoAllow || settings.ocFullAuto) };
  }
  const cur = a ? [...a.current.values()].sort((x, y) => y.since - x.since) : [];
  return { current: cur, last: withReason(omniLast || a?.last || null, (k, p) => I18N.t(k, p)), tierNames: names, now: Date.now(), fullAuto: settings.ocFullAuto === true };
}
/** Využití: dnešní volání podle poskytovatele a kolik komu zbývá (src/usageView.js, src/quota.js). */
async function usageNow() {
  const nameOf = (id) => registry.provider(id)?.p?.name || id;
  const refs = [...(omni?.baseLists?.values() || [])].flat().map((m) => m.ref);
  const q = quotaBook().view((refs.length ? refs : (await registry.list().catch(() => ({ models: [] }))).models.map((m) => m.key)).filter((ref) => { const i = registry.provider(ref.split('/')[0].replace(/^z-/, '')); return i && i.enabled !== false && (!i.p?.needsKey || i.key); }));
  for (const [id, l] of Object.entries(q.left)) l.name = nameOf(id);
  const view = require('./usageView');
  return { ...view.usageView(view.withDirect(await omniToday(), usageTracker?.direct()), await monitorSnapshot().catch(() => null), nameOf), ...q };
}
/** Tiery pro Využití: vše z paměti, nikam se neptá (src/tierView.js). */
async function tierSnapshot() {
  const hist = tierLog();
  if (hist.empty) await tierViews.seed(hist, path.join(FULLLOG_DIR(), 'calls'));
  const nameOf = (id) => (id === 'opencode' ? 'OpenCode' : registry.provider(id)?.p?.name || id), defs = tiers.activeTiers(settings), gate = omni?.ready && omni.baseLists.size;
  const known = gate ? [] : (await registry.list().catch(() => ({ models: [] }))).models;
  const list = defs.map((d) => {
    const name = gate ? omni.comboFor(d.id) : null, base = name ? omni.baseLists.get(name) : null;
    if (base) { const live = omni.arrange(base), at = new Set(live.map((x) => x.ref)); return { ...d, combo: name, models: [...live, ...base.filter((x) => !at.has(x.ref))].filter((x) => !/\/toolcall(:free)?$/i.test(String(x.id))), dead: new Set(base.filter((x) => !at.has(x.ref)).map((x) => x.ref)) }; }
    return { ...d, combo: null, models: tiers.order(d.id, known, settings, registry).map((m) => ({ ref: m.key, provider: m.provider, id: m.id })) };
  });
  const zen = await zenModels();
  for (const t of list) t.models = [...zenFirst(t.id, true).map((id) => ({ ref: 'opencode/' + id, provider: 'opencode', id })), ...t.models]; // kdo má přednost před závodem
  const dead = new Set(list.flatMap((t) => [...(t.dead || [])])), t = Date.now(), byRef = new Map(list.flatMap((x) => x.models.map((m) => [m.ref, m])));
  // kolik modelu dnes zbývá (src/quota.js): dotazy, nebo tokeny, když jich je méně
  const leftOf = (ref) => { const l = quotaBook().left(ref); if (!l || (l.reqOf === null && l.tokOf === null)) return null; const tok = l.tokOf !== null && (l.reqOf === null || l.tok / l.tokOf < l.req / l.reqOf); return tok ? { n: l.tok, of: l.tokOf, tok } : { n: l.req, of: l.reqOf }; };
  const stateOf = (m) => { const s = stateRaw(m), left = m.provider === 'opencode' ? null : leftOf(m.ref); return left ? { ...s, left } : s; };
  const stateRaw = (m) => {
    if (m.provider === 'opencode') { const off = Math.max(zenOff.get(m.id) || 0, zenSpentUntil()); return off > Date.now() ? { state: 'limit', until: off } : { state: 'ready' }; }
    const v = raceProxy?.voice(m.ref) || {}, kk = `${m.provider}/${m.id}`, ttft = v.ttft ?? null;
    if (dead.has(m.ref)) return { state: 'gone', ttft };
    const pause = gate ? Math.max(omni.paused.get(kk)?.until || 0, omni.probePaused.get(kk)?.until || 0) : 0, until = Math.max(pause, v.until || 0);
    if (until > t) return { state: v.why && tierViews.why(v.why) !== 'limit' ? tierViews.why(v.why) : 'limit', until, ttft };
    if (gate && omni.limited?.has(kk)) return { state: 'limit', ttft };
    if (v.quiet) return { state: 'silent', until: v.quietUntil, ttft };
    if (gate && omni.isSlow(m)) return { state: 'slow', ttft };
    return { state: gate && omni.flaky?.has(kk) ? 'flaky' : 'ready', ttft };
  };
  // pořadí, v jakém by nastupovali: změřené volné modely přímo v OpenCode, pak závod tak, jak by je opravdu seřadil
  const queueOf = (d, now) => {
    const zenRefs = zenFirst(d.id).map((id) => 'opencode/' + id), ok = (m) => m !== now && !dead.has(m) && ['ready', 'flaky', 'slow'].includes(stateOf(byRef.get(m) || { ref: m, ...tierViews.split(m) }).state);
    const raced = d.combo && raceProxy ? raceProxy.front([...(omni.raceCandidates(d.combo, 8, 3, 0) || [])], now) : [];
    return [...new Set([...zenRefs, ...raced, ...d.models.map((m) => m.ref)])].filter(ok);
  };
  const nextOf = (d, now) => queueOf(d, now)[0] || null;
  // I v režimu přímé proxy dostane nabídka pořadí z katalogu, pouze identifikátory.
  const united = (gate ? omni.united || [] : tiers.uniteModels(known, settings, registry).filter((u) => u.usable.length))
    .map((u) => u.slug).filter(Boolean);
  const native = [...new Set(Object.values(zen).flat())].map((id) => ({ id, score: scoreModel({ id, provider: 'opencode', tools: true }) }))
    .sort((a, b) => b.score - a.score).map((m) => m.id);
  return { at: t, via: gate ? 'omniroute' : 'proxy', united, native, tiers: tierViews.tierView({ tiers: list, history: hist, active: raceProxy?.active() || [], stateOf, nextOf, queueOf, nameOf, backup: (d) => (zen[d.id] || []).filter((id) => !zenFirst(d.id, true).includes(id)).map((id) => 'opencode/' + id) }) };
}
/**
 * Max a Code začínají volným modelem přímo v OpenCode, který dokončil skutečné úlohy agenta (src/model-evidence.json); závod ho
 * vystřídá, když mu dojde limit nebo selže (guard). 26. 12. 2026, stejný úkol: závod Max 240 s nestačilo (28 z 29 testů), DeepSeek V4.1
 * Flash v OpenCode 61 s a 29 z 29, Hy4 Flash 119 s a 29 z 29. CZEK_ZEN_FIRST=0 nebo vypnuté volné modely OpenCode = vždy závod.
 */
const zenOff = new Map(); // volný model OpenCode → do kdy má pauzu (podle záznamu guardu)
let zenLimit = { at: 0, until: 0 }; // společný limit všech volných modelů OpenCode; zapisuje guard (src/guard/zen-tiers.mjs)
function zenSpentUntil() {
  if (Date.now() - zenLimit.at > 3000) {
    let until = 0; try { until = Number(JSON.parse(fs.readFileSync(path.join(path.dirname(opencode.CONFIG_FILE()), 'plugins', 'czek-guard', 'zen-limit.json'), 'utf8')).until) || 0; } catch { /* bez limitu */ }
    zenLimit = { at: Date.now(), until };
  }
  return zenLimit.until > Date.now() ? zenLimit.until : 0;
}
function zenFirst(tier, all = false) {
  if (process.env.CZEK_ZEN_FIRST === '0' || settings.ocBuiltinFree === false || !/^(?:max|high|auto)$/.test(tier)) return [];
  const { PROVEN } = require('./providers'), list = (zenCache.val[tier] || []).filter((id) => PROVEN.test(id) && (all || !(zenOff.get(id) > Date.now() || zenSpentUntil())));
  zenModels().catch(() => {});
  return list.sort((a, b) => (PROVEN.effort(a) ?? 99) - (PROVEN.effort(b) ?? 99));
}
/** Volné modely přímo v OpenCode, které umí nástroje, v pořadí pro každý tier (seznam se po 5 minutách obnoví). */
let zenCache = { at: 0, val: {} };
async function zenModels() {
  if (settings.ocBuiltinFree === false || !ocServer?.url || Date.now() - zenCache.at < 5 * 60000) return settings.ocBuiltinFree === false ? {} : zenCache.val;
  zenCache.at = Date.now();
  ocGet(`${ocServer.url.replace(/\/$/, '')}/config/providers?directory=${encodeURIComponent(ocCwd())}`, 20000).then(async (r) => {
    const all = (await r.json()).providers?.find((p) => p.id === 'opencode')?.models || {}, free = new Set(Object.keys(all).filter((k) => all[k].cost?.input === 0 && all[k].cost?.output === 0 && all[k].capabilities?.toolcall === true));
    const { candidates } = await import('./guard/zen-tiers.mjs'), extra = [...free].filter((k) => k.endsWith('-free')).sort();
    zenCache.val = Object.fromEntries(Object.entries(candidates).map(([t, l]) => [t, [...new Set([...l, ...(t === 'mid' ? [] : extra)])].filter((k) => free.has(k))]));
  }).catch(() => { zenCache.at = Date.now() - 4 * 60000; });
  return zenCache.val;
}
const freellmGateway = require('./freellmGateway');
const panel = require('./panelMain').createPanel({
  nativeTheme,
  settings: () => settings, saveSettings, I18N, openPage: openZdarma, modelTiers: () => tiers.tierDefs(settings).map(({id,name})=>({id,name})), menu: opencodeMenu, win: () => ocWin, origin: () => ocOrigin(),
  trace, openPath: (f) => shell.openPath(f), traceReport: (o) => require('./traceRead').report({ logDir: FULLLOG_DIR(), ...o }), dataDir: () => DATA(), checkUpdate: () => releaseCheck(true), panelOpen: setPanelOpen, restartHeld: () => heldRestart,
  smoke: () => wizardSmoke(), helpAsk, testKey: (id) => testProvider(id), badKeys: () => ({ at: keyHealth.at, ids: keyHealth.items.filter((i) => !i.ok && keyKind(i) === 'bad').map((i) => i.provider) }),
  pendingUpdate: () => (relPending ? { version: relPending.version, ready: true } : relAvail ? { version: relAvail.version, page: relAvail.page, ready: false } : null),
  applyUpdate: () => {
    if (INSTALLED) {
      if (!relPending || !fs.existsSync(relPending.file)) { relPending = null; return { ok: false }; }
      logLine('[update] tichá instalace (z nastavení)', relPending.version, relPending.file);
      require('child_process').spawn(relPending.file, releaseUpdate.installArgs(), { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      setTimeout(() => app.quit(), 300);
      return { ok: true, installing: true };
    }
    if (relAvail?.page) { shell.openExternal(relAvail.page); logLine('[update] otevřena stránka vydání (z nastavení)', relAvail.version); return { ok: true, opened: true }; }
    return { ok: false };
  },
  localAiStatus: async (o) => ({ ...await localAi.status(o), strata: await localStrata.status() }),
  tiersNow: tierSnapshot,
  usage: async () => usageNow(),
  accounts: require('./ocAccounts').ocAccounts({
    ocUrl: () => ocServer.url, log: logLine,
    openUrl: (u) => (process.env.ZDARMA_HIDDEN ? null : shell.openExternal(u)), // testy: žádná okna
    onChange: (e) => { if (!e.error) refreshOpencodeModels(true).catch((err) => logLine('[účty] obnova modelů', err.message)); }, // nové modely do nabídky (restart až v klidu)
  }),
  agents, programTerminal, programWaiting: () => !!nextPty,
  openInstall: (id) => { const u = agents.installUrl(id); if (u && !process.env.ZDARMA_HIDDEN) shell.openExternal(u); },
  freellmStatus: () => freellmGateway.status({ userData: app.getPath('userData'), appPath: app.getAppPath(), offline: !!process.env.ZDARMA_SKIP_NET }),
  freellmStart: () => freellmGateway.start({ userData: app.getPath('userData'), appPath: app.getAppPath(), log: (m) => logLine(m) }),
  freellmStop: () => freellmGateway.stop((m) => logLine(m)),
  async refreshChatProviders() {
    const ok = await refreshOpencodeModels(true, { now: true });
    return ok || !ocServer.child;
  },
  async localAiAction(op, input, engine) {
    if (engine !== 'strata') {
      if (op === 'reveal') { const d = path.join(DATA(), 'local-ai'); fs.mkdirSync(d, { recursive: true }); if (!process.env.ZDARMA_HIDDEN) shell.openPath(d); return { ok: true }; }
      const r = await localAi.operation(op, input); return { ...r, strata: await localStrata.status() };
    }
    if (op === 'start') await localAi.stop(); // dva motory najednou by se o paměť popraly
    if (op === 'stop' && ocServer.child && (it61AgentBusy(opencodeActivity()) || await ocServer.busy().catch(() => true))) {
      throw new Error('Wait for the active chat to finish before stopping Strata.');
    }
    const before = op === 'start' ? await localStrata.provider() : null;
    const result = await localStrata.operation(op, input);
    if (op === 'start' && JSON.stringify(before) !== JSON.stringify(await localStrata.provider())) {
      const updated = await refreshOpencodeModels(true, { now: true });
      return { ...result, restartRequired: !updated && !!ocServer.child };
    }
    return result;
  }, version: () => app.getVersion(), log: (m) => logLine(m), openUrl: (u) => shell.openExternal(u),
  keysChanged: () => { registry.invalidate(); if (omni?.ready) omniSync().catch(() => {}); }, cleanKey: (k) => WIZARD.cleanKey(k),
  // Web AI (fáze 4): stav pro panel Nastavení + změna přepínače za běhu. Trasa /czek/webai v závodní proxy
  // čte webai přes getter (živě); CZEK_WEBAIL_URL se nastaví/sezde teď – v běžícím okně OpenCode se nástroj
  // web_ai registrován z prostředí při svém startu, takže se objeví po restartu OpenCode (log to řekne).
  webai: () => (settings.webai?.enabled ? webaiControl() : null),
  // Web AI (fáze 4): tlačítko Přihlásit v Nastavení – stránku služby otevře panel Prohlížeč (přihlášení dělá
  // jen uživatel; v skrytém oknu se panel neotevře, stránka se Load v prohlížeči appky). Vrací true = panel vidět.
  webaiLogin: async (url) => {
    const ctl = browserControl();
    const s = await ctl.ensure();
    await s.wc.loadURL(url).catch((e) => logLine('[webai] načtení stránky služby selhalo: ' + e.message));
    return ctl.showPanel();
  },
  webaiChanged: (w) => {
    const had = !!process.env.CZEK_WEBAIL_URL;
    if (w?.enabled && raceUrl) process.env.CZEK_WEBAIL_URL = raceUrl + '/czek/webai';
    else if (!w?.enabled) delete process.env.CZEK_WEBAIL_URL;
    logLine('[webai] ' + (w?.enabled ? 'zapnuto v Nastavení' : 'vypnuto v Nastavení') + (w?.enabled ? ' – nástroj web_ai dostane agent po zavření nastavení; trasa /czek/webai běží ihned' : ' – žádný provoz ven'));
    if (had !== !!process.env.CZEK_WEBAIL_URL) refreshOpencodeModels(true, { fresh: false }).catch((e) => logLine('[webai] restart okna selhal', e.message)); // server si adresu bere při startu
  },
  langChanged: () => {
    if (ocWin && !ocWin.isDestroyed()) { ocWin.setMenu(opencodeMenu()); if (panelOpen && !panel.setupOpen()) reopenPanel = 'general'; ocWin.webContents.reload(); } // nastavení zůstane otevřené, už v novém jazyce
    setTimeout(() => refreshOpencodeModels().catch(() => {}), 0);
  },
});
ipcMain.handle('oc:panel', (e, op, arg) => (ocWin && !ocWin.isDestroyed() && e.sender === ocWin.webContents ? panel.handle(op, arg) : { error: 'forbidden' }));
// Co z chatu vzešlo (src/result.js): aplikace, stránka nebo dokument → řádek nad polem promptu. Otevřít jde jen to,
// co odsud okno dostalo.
const resultPaths = new Map(); // cesta → druh
ipcMain.handle('oc:result', async (e, sid, dir) => {
  if (!fromOcOrBridge(e) || !/^ses_\w+$/.test(String(sid || '')) || !dir || !ocServer.url) return { list: [], tests: null };
  try {
    const r = await ocGet(`${ocServer.url.replace(/\/$/, '')}/session/${sid}/message?limit=120&directory=${encodeURIComponent(dir)}`, 20000);
    if (!r.ok) return null;
    const msgs = await r.json(), list = await require('./result').results(msgs, dir), tests = await require('./result').testState(msgs).catch(() => null);
    for (const x of list) { resultPaths.delete(x.path); resultPaths.set(x.path, x.kind); }
    while (resultPaths.size > 200) resultPaths.delete(resultPaths.keys().next().value);
    return { list, tests };
  } catch (err) { logLine('[result]', err.message); return null; } // OpenCode ještě startuje → okno se zeptá znovu
});
ipcMain.handle('oc:resultAct', async (e, op, p) => {
  const kind = fromOcOrBridge(e) ? resultPaths.get(p) : null;
  if (!kind) return { ok: false };
  if (op === 'copy') { require('electron').clipboard.writeText(p); return { ok: true }; }
  if (kind !== 'url' && !fs.existsSync(p)) return { ok: false, gone: true };
  logLine('[result]', op, p);
  if (process.env.ZDARMA_HIDDEN) return { ok: true, hidden: true }; // testy: žádná okna
  if (op === 'folder' && kind !== 'url') { shell.showItemInFolder(p); return { ok: true }; }
  if (kind === 'url') { await shell.openExternal(p); return { ok: true }; }
  const err = await shell.openPath(p);
  return err ? { ok: false, error: err } : { ok: true };
});
ipcMain.handle('oc:active', (e, sid) => (fromOcOrBridge(e) ? activeInfo(sid) : null));
ipcMain.handle('proxy:opencode', async () => {
  try {
    const { file } = await syncOpencodeConfig({ fresh: true });
    return { ok: true, file, status: proxyStatus() };
  } catch (e) { return { ok: false, error: e.message, status: proxyStatus() }; }
});
ipcMain.handle('opencode:open', async () => {
  try { syncSkills(); installOcPatch(); await openOpencodeWindow(); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('omni:open', () => openOmniDashboard());

// Klíče, které si uživatel připojil přímo v OpenCode (dialog „Připojit poskytovatele“), převzít i do
// czek-ai, pokud tu pro téhož poskytovatele žádný není: jinak model běží mimo OmniRoute bez zálohy
// (9. 11.: Z.ai připojený jen v OpenCode). Čte se jen na tomto počítači, uloží se šifrovaně jako ostatní.
// poskytovatel v OpenCode (auth.json) → poskytovatel czek-ai / OmniRoute
const OC_PROVIDER_MAP = { zai: 'zai', 'zai-coding-plan': null, groq: 'groq', mistral: 'mistral', openrouter: 'openrouter', cerebras: 'cerebras', google: 'gemini', nvidia: 'nvidia', huggingface: 'huggingface' };
// poskytovatelé OpenCode, jejichž klíč má czek-ai (a tedy OmniRoute) → v OpenCode skrýt, ať jdou přes OmniRoute
const routedOcProviders = () => Object.entries(OC_PROVIDER_MAP).filter(([, id]) => id && settings.providers?.[id]?.key).map(([oc]) => oc);

function importOpencodeKeys() {
  try {
    const file = path.join(process.env.XDG_DATA_HOME || path.join(require('os').homedir(), '.local', 'share'), 'opencode', 'auth.json');
    const auth = JSON.parse(fs.readFileSync(file, 'utf8'));
    const map = OC_PROVIDER_MAP;
    const got = [];
    for (const [ocId, id] of Object.entries(map)) {
      const a = auth[ocId];
      if (!id || !a || a.type !== 'api' || !a.key) continue;
      settings.providers[id] = settings.providers[id] || {};
      if (settings.providers[id].key) continue;
      settings.providers[id].key = String(a.key).trim();
      got.push(id);
    }
    if (got.length) { saveSettings(); logLine('[klíče] převzato z OpenCode:', got.join(', ')); }
  } catch {}
}

// Služba kontroly klíčů: při práci s modely zdarma nejvýš každých 6 h (src/idleChecks.js) nechá OmniRoute ověřit každý uložený klíč
// a spočítá využití za 24 h. Výsledek je v Nastavení u každého poskytovatele; neplatný klíč jde do logu.
let keyHealth = { at: 0, items: [] };
let keyHealthBusy = false;
async function runKeyHealth(test = true) {
  if (!omni?.ready || keyHealthBusy) return keyHealth;
  keyHealthBusy = true;
  try {
    const items = await omni.keyHealth({ test }); if (test) idleChecks().keysTested();
    keyHealth = { at: Date.now(), items };
    const bad = items.filter((i) => !i.ok);
    if (bad.length) logLine('[klíče] neplatné nebo odmítnuté:', bad.map((b) => b.provider + ' (' + (b.error || b.status) + ')').join(', '));
    try { send('keys:health', keyHealth); } catch {}
  } catch (e) { logLine('[klíče] kontrola selhala:', e.message); } finally { keyHealthBusy = false; }
  return keyHealth;
}
setTimeout(() => runKeyHealth(idleChecks().keys()), 2 * 60e3);
setInterval(() => { if (idleChecks().keys()) runKeyHealth(true); }, 30 * 60e3);
// ---------------------------------------------------------------- klíče v soukromém repu (private/keys.json)
const keysync = require('./keysync');
// ---------------------------------------------------------------- klíče na více zařízeních (src/keyVault.js)
// Uživatel 26. 11.: notebook, PC a školní PC – jeden kód, klíče se doplní samy. Šifruje se tady (AES-256-GCM,
// klíč ze scrypt kódu); server (Supabase, site/supabase/key_vault.sql) vidí jen šifrovaný blob.
const keyVault = require('./keyVault');
let vaultState = { at: 0, error: '', imported: [], pushed: false };
let vaultTimer = null;
let vaultSig = '';
const vaultSigNow = () => { try { return JSON.stringify(keysync.toExport(settings)); } catch { return ''; } };
// testy (ZDARMA_USER_DATA) nikdy na produkční server – jen s CZEK_VAULT_URL (falešný server testu)
const vaultAllowed = () => !process.env.ZDARMA_USER_DATA || !!process.env.CZEK_VAULT_URL;
function scheduleVaultSync() {
  if (!settings?.vaultCode || !vaultAllowed() || vaultSigNow() === vaultSig) return;
  clearTimeout(vaultTimer);
  vaultTimer = setTimeout(() => runVaultSync('změna klíčů').catch(() => {}), 2500);
}
async function runVaultSync(why) {
  if (!settings.vaultCode || !vaultAllowed()) return vaultView();
  try {
    const r = await keyVault.sync(settings.vaultCode, settings);
    vaultSig = vaultSigNow();
    vaultState = { at: Date.now(), error: '', imported: r.imported, pushed: r.pushed };
    logLine('[sdílení klíčů]', why, r.imported.length ? `doplněno: ${r.imported.join(', ')}` : 'nic nového', r.pushed ? '(nahráno)' : '');
    if (r.imported.length) { saveSettings(); try { send('keys:changed', r.imported); } catch {} }
  } catch (e) {
    vaultState = { ...vaultState, at: Date.now(), error: e.message };
    logLine('[sdílení klíčů] synchronizace selhala:', why, e.message);
  }
  return vaultView();
}
const vaultView = () => ({ linked: !!settings.vaultCode, code: settings.vaultCode ? keyVault.pretty(settings.vaultCode) : null, ...vaultState });
const vaultErr = (e) => ({ ...vaultView(), ok: false, error: e === 'no server' ? I18N.t('vault.noServer') : e === 'forbidden' ? I18N.t('vault.forbidden') : e === 'rate limit' ? I18N.t('vault.rate') : e });
ipcMain.handle('vault:get', () => vaultView());
ipcMain.handle('clipboard:write', (e, text) => { if (win && !win.isDestroyed() && e.sender === win.webContents && typeof text === 'string') require('electron').clipboard.writeText(text.slice(0, 200)); });
ipcMain.handle('vault:sync', async () => runVaultSync('ručně'));
ipcMain.handle('vault:create', async () => {
  if (settings.vaultCode) return vaultView();
  const code = keyVault.newCode();
  try {
    if (!vaultAllowed()) throw new Error('tests');
    await keyVault.push(code, settings);
  } catch (e) { return vaultErr(e.message); }
  settings.vaultCode = keyVault.normCode(code);
  vaultSig = vaultSigNow();
  vaultState = { at: Date.now(), error: '', imported: [], pushed: true };
  saveSettings();
  logLine('[sdílení klíčů] schránka vytvořena (kód jen u uživatele)');
  return { ...vaultView(), ok: true };
});
ipcMain.handle('vault:join', async (_e, code) => {
  const c = keyVault.normCode(code);
  if (!c) return vaultErr(I18N.t('vault.badCode'));
  try {
    if (!vaultAllowed()) throw new Error('tests');
    const r = await keyVault.pull(c, settings);
    if (!r.found) return vaultErr(I18N.t('vault.notFound'));
    settings.vaultCode = c;
    await keyVault.push(c, settings).catch(() => {}); // sjednocení: klíče, které má jen tohle zařízení
    vaultSig = vaultSigNow();
    vaultState = { at: Date.now(), error: '', imported: r.imported, pushed: true };
    saveSettings();
    logLine('[sdílení klíčů] zařízení připojeno, doplněno:', r.imported.join(', ') || 'nic');
    return { ...vaultView(), ok: true };
  } catch (e) { return vaultErr(e.message); }
});
ipcMain.handle('vault:unlink', async (_e, wipe) => {
  if (!settings.vaultCode) return vaultView();
  if (wipe) { try { await keyVault.remove(settings.vaultCode); } catch (e) { return vaultErr(e.message); } }
  settings.vaultCode = '';
  vaultState = { at: 0, error: '', imported: [], pushed: false };
  saveSettings();
  logLine('[sdílení klíčů] zařízení odpojeno', wipe ? '(schránka smazána ze serveru)' : '');
  return { ...vaultView(), ok: true };
});
// bez serveru: šifrovaný soubor (flashka, cloudový disk) se stejným kódem
ipcMain.handle('vault:exportFile', async () => {
  const code = settings.vaultCode || keyVault.newCode();
  const r = await dialog.showSaveDialog(win && !win.isDestroyed() ? win : undefined, { title: I18N.t('vault.fileSave'), defaultPath: 'czek-ai-klice.czekkeys', filters: [{ name: 'czek-ai', extensions: ['czekkeys'] }] });
  if (r.canceled || !r.filePath) return { ok: false };
  fs.writeFileSync(r.filePath, keyVault.toFile(code, settings));
  logLine('[sdílení klíčů] šifrovaný soubor uložen');
  return { ok: true, file: r.filePath, code: keyVault.pretty(code) };
});
ipcMain.handle('vault:importFile', async (_e, code) => {
  if (!keyVault.normCode(code)) return { ok: false, error: I18N.t('vault.badCode') };
  const r = await dialog.showOpenDialog(win && !win.isDestroyed() ? win : undefined, { title: I18N.t('vault.fileOpen'), properties: ['openFile'], filters: [{ name: 'czek-ai', extensions: ['czekkeys', 'json'] }] });
  if (r.canceled || !r.filePaths?.[0]) return { ok: false };
  try {
    const got = keyVault.fromFile(fs.readFileSync(r.filePaths[0], 'utf8'), code, settings);
    saveSettings();
    logLine('[sdílení klíčů] načteno ze souboru:', got.join(', ') || 'nic nového');
    return { ok: true, imported: got };
  } catch (e) { return { ok: false, error: /auth|decrypt|Unsupported state/i.test(e.message) ? I18N.t('vault.wrongCode') : e.message }; }
});
let keysFileInfo = { file: '', at: 0, imported: [], error: '' };
/** Cesta k souboru s klíči: CZEK_KEYS_FILE → nastavení → klon repa na disku (ne v testovacím profilu). */
function keysFilePath() {
  if (process.env.CZEK_KEYS_FILE) return process.env.CZEK_KEYS_FILE;
  if (settings.keysFile) return settings.keysFile;
  if (process.env.ZDARMA_USER_DATA) return ''; // testy nikdy nesahají na skutečné repo
  if (keysFilePath.searched) return '';
  keysFilePath.searched = true;
  if (Date.now() - (Number(settings.keysSearchedAt) || 0) < 86400e3) return ''; // bez repa prohledávání disku při každém startu (0,2–0,6 s) nic nenajde
  settings.keysSearchedAt = Date.now();
  const f = keysync.findRepoFile();
  if (f) { settings.keysFile = f; logLine('[klíče] soubor v repu nalezen', f); }
  return f || '';
}
function writeKeysFile() {
  const file = keysFilePath();
  if (!file) return false;
  try {
    const w = keysync.write(file, settings);
    if (w) logLine('[klíče] uloženo do', file);
    keysFileInfo = { ...keysFileInfo, file, at: Date.now(), error: '' };
    return w;
  } catch (e) { keysFileInfo.error = e.message; logLine('[klíče] zápis selhal', e.message); return false; }
}
/** Doplní chybějící klíče ze souboru a soubor srovná s místními klíči. */
function syncKeysFile() {
  const file = keysFilePath();
  if (!file) return [];
  let got = [];
  try { got = keysync.merge(file, settings); } catch (e) { keysFileInfo.error = e.message; }
  keysFileInfo = { file, at: Date.now(), imported: got, error: keysFileInfo.error };
  if (got.length) logLine('[klíče] doplněno ze souboru v repu:', got.join(', '));
  saveSettings(); // uloží šifrovaně + zapíše soubor (writeKeysFile)
  return got;
}
const keysFileState = () => {
  const file = keysFilePath();
  const j = file ? keysync.read(file) : null;
  return { ...keysFileInfo, file, exists: !!j, count: j ? Object.keys(j.providers || {}).length + (j.customProviders || []).length : 0, updatedAt: j?.updatedAt || '' };
};
ipcMain.handle('keysfile:get', () => keysFileState());
ipcMain.handle('keysfile:sync', () => { syncKeysFile(); return keysFileState(); });
ipcMain.handle('keysfile:pick', async (e) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showSaveDialog(w, {
    title: I18N.t('kf.pickTitle'),
    defaultPath: keysFilePath() || path.join(app.getPath('documents'), 'keys.json'),
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (r.canceled || !r.filePath) return keysFileState();
  settings.keysFile = r.filePath;
  syncKeysFile();
  return keysFileState();
});

ipcMain.handle('keys:health', (_e, force) => (force || !keyHealth.at ? runKeyHealth(true) : keyHealth));

ipcMain.handle('models:list', async (_e, force) => {
  const r = await registry.list(!!force);
  const order = registry.autoOrder(r.models, !!settings.unfiltered).map((m) => m.key);
  const united = tiers.uniteModels(r.models, settings, registry).map((u) => ({
    ...u,
    activeKey: registry.stickyUnited.get(u.slug) || u.usable[0]?.key || null,
  }));
  return {
    models: r.models.map((m) => ({ ...m, uncensored: registry.isUncensored(m) })),
    united,
    status: r.status,
    autoOrder: order,
    cooling: [...registry.cooldown.entries()].filter(([, v]) => v.until > Date.now()).map(([k, v]) => ({ key: k, until: v.until, reason: v.reason })),
  };
});

// Lehký benchmark po průvodci (uživatel 23. 11.: „po first startupu dát nabídku modely lehce benchmarknout, nebo
// vynechat … velmi nenáročný, ať nesežere usage“): jeden dotaz s max_tokens 1 na prvních BENCH_K modelů každého tieru
// (OmniRoute.probeHeads, stejně jako kontrola zdraví, jen hlouběji). Nefunkční → pauza / konec combo hned, ne až
// v prvním kroku agenta; volání jdou přes OmniRoute, takže je veřejný tierlist (src/publicTier.js) dostane hned.
const BENCH_K = Number(process.env.ZDARMA_BENCH_K) || 15;
let benchRunning = null;
function runBench() {
  if (benchRunning) return benchRunning;
  benchRunning = (async () => {
    if (!omni?.ready) return { ok: false, reason: omniInstall.running ? 'installing' : 'omni' };
    const t0 = Date.now();
    const r = await omni.probeHeads({ k: BENCH_K, force: true }); // force: i modely s čerstvým dokladem (gating kontroly zdraví)
    await omni.syncCooldowns().catch(() => {});
    await runRebalance().catch(() => {});
    const statuses = Object.values(r.results || {});
    const working = statuses.filter((s) => s === 200).length;
    let shared = 0;
    if (publicTier.sharing()) {
      try { publicTier.ingest(await omni.api('GET', '/api/usage/call-logs?limit=300')); shared = await publicTier.flush(); } catch {}
    }
    settings.benchAt = new Date().toISOString();
    saveSettings();
    const out = { ok: true, probed: r.probed || 0, working, broken: (r.probed || 0) - working, ms: Date.now() - t0, shared };
    logLine('[benchmark] modely:', JSON.stringify(out));
    return out;
  })().catch((e) => ({ ok: false, reason: 'error', error: e.message })).finally(() => { benchRunning = null; });
  return benchRunning;
}
ipcMain.handle('models:bench', () => runBench());
/** Z menu: benchmark kdykoli, výsledek systémovým oznámením (bez okna, na které by se muselo klikat). */
async function benchFromMenu() {
  const r = await runBench();
  const body = r.ok ? I18N.t('wiz.benchOk', { working: r.working, probed: r.probed, broken: r.broken, s: Math.round(r.ms / 1000) })
    : r.reason === 'installing' ? I18N.t('wiz.benchInstalling') : r.reason === 'omni' ? I18N.t('wiz.benchNoOmni') : I18N.t('wiz.benchErr', { err: r.error || r.reason });
  if (!process.env.ZDARMA_HIDDEN && Notification.isSupported()) new Notification({ title: 'czek-ai', body }).show();
}

// Průvodce klíči: „Vyzkoušet, že appka funguje“ = jeden krátký dotaz STEJNOU cestou, jakou pak jde agent:
// OmniRoute běží → závodní proxy → combo tieru Max (jako plugin v OpenCode), jinak záložní proxy czek-ai (tier Max).
// Student se tak dozví hned, ne až uprostřed práce, jestli klíče a směrování opravdu dají odpověď modelu.
ipcMain.handle('wizard:smoke', () => wizardSmoke());
/** Jedna odpověď modelu z tieru (zkouška appky, help chat): přes závod modelů, bez OmniRoute přes záložní proxy. */
async function oneAnswer(tier, messages, { maxTokens = 2048, ms = 90000 } = {}) {
  const t0 = Date.now();
  let url, model, headers = { 'content-type': 'application/json' }, via;
  try {
    if (omni?.ready && raceUrl) {
      url = raceUrl + '/v1/chat/completions';
      model = omni.comboFor(tier) || 'zdarma-' + tier;
      const key = omni.apiKey || await omni.ensureKey().catch(() => null);
      if (key) headers.authorization = 'Bearer ' + key;
      via = 'omniroute';
    } else {
      if (!proxy.server) await startProxy({ fallbackPort: true });
      url = proxyStatus().url + '/chat/completions';
      model = tier;
      via = 'proxy';
    }
    const r = await fetch(url, { method: 'POST', headers, signal: AbortSignal.timeout(ms),
      // Přes OmniRoute jako krok agenta (proud + nástroj), jinak dotaz neprojde závodem. 64 tokenů nestačilo: přemýšlivý model
      // je spotřeboval na úvahu a průvodce hlásil „nefunguje“ (24. 12. 2026: gpt-oss-120b prázdno při 64, „Ano“ při 1024).
      body: JSON.stringify({ model, stream: via === 'omniroute', max_tokens: maxTokens, messages,
        ...(via === 'omniroute' ? { reasoning_effort: 'low', tools: [{ type: 'function', function: { name: 'noop', description: 'Unused. Do not call it, answer with text.', parameters: { type: 'object', properties: {} } } }] } : {}) }) });
    const raw = await r.text();
    let j = null; try { j = JSON.parse(raw); } catch {}
    if (!j && /^data:/m.test(raw)) { // proud → jedna odpověď
      let content = '';
      for (const line of raw.split('\n')) { if (!line.startsWith('data:')) continue; try { const c = JSON.parse(line.slice(5)); j = { model: c.model || j?.model, error: c.error || j?.error }; const d = c.choices?.[0]?.delta?.content; if (typeof d === 'string') content += d; } catch {} }
      if (j) j.choices = [{ message: { content } }];
    }
    if (!r.ok) return { ok: false, via, status: r.status, error: String(j?.error?.message || raw).slice(0, 400) };
    const content = j?.choices?.[0]?.message?.content;
    const reply = typeof content === 'string' ? content.trim() : '';
    if (j?.error || !reply) return { ok: false, via, status: r.status, error: I18N.t('wiz.smokeNoReply') };
    return { ok: true, via, model: r.headers.get('x-omniroute-model') || j?.model || model, ms: Date.now() - t0, reply };
  } catch (e) {
    return { ok: false, via, error: e.name === 'TimeoutError' ? I18N.t('wiz.smokeTimeout') : e.message };
  }
}
async function wizardSmoke() {
  const r = await oneAnswer('max', [{ role: 'user', content: I18N.t('main.testPrompt') }]);
  if (r.ok) { logLine('[průvodce] zkouška appky:', r.via, r.model, `${r.ms} ms`); r.reply = r.reply.slice(0, 120); }
  return r;
}
/** Help chat (src/help/answer.js): levný model z tieru Fast odpoví podle podrobné verze nápovědy. */
async function helpAsk(q, history) {
  const plans = (await agents.state().catch(() => ({ list: [] }))).list.map((a) => `${a.name} ${a.state === 'in' ? (a.on ? 'signed in and on' : 'signed in, switched off') : a.state === 'missing' ? 'not installed' : 'not signed in'}`).join(', ');
  const keys = Object.values(settings.providers || {}).filter((p) => p?.key && p.enabled !== false).length;
  const r = await require('./help/answer').answer(q, { en: I18N.lang === 'en', history: Array.isArray(history) ? history : [], state: `version ${app.getVersion()}; free keys saved: ${keys}; subscriptions: ${plans}`,
    chat: async (messages) => { const a = await oneAnswer('low', messages, { maxTokens: 1500, ms: 45000 }); if (!a.ok) throw new Error(a.error); logLine('[nápověda]', a.via, a.model, `${a.ms} ms`); return { text: a.reply, model: a.model }; } });
  if (r.why) logLine('[nápověda] bez modelu:', r.why);
  return { page: r.page, text: r.text, offline: !!r.offline };
}

// zkouška klíče: průvodce, okno Poskytovatelé i Nastavení (src/keyTest.js řekne výsledek lidsky)
async function testProvider(id, modelId) {
  const r = await tryProvider(id, modelId);
  return { ...r, verdict: keyVerdict(r, (k, p) => I18N.t(k, p)) };
}
ipcMain.handle('provider:test', (_e, id, modelId) => testProvider(id, modelId));
async function tryProvider(id, modelId) {
  const prov = registry.provider(id);
  if (!prov) return { ok: false, error: I18N.t('main.unknownProvider') };
  try {
    let mid = modelId;
    if (!mid) {
      const list = await prov.p.listModels(prov.key);
      if (!list.length) return { ok: false, none: true, error: I18N.t('main.noFree') };
      mid = (list.find((m) => m.tools) || list[0]).id;
    }
    const t0 = Date.now();
    const ctrl = new AbortController();
    if (prov.p.kind === 'horde') {
      // Stejné pořadí jako Auto (kratší fronta, víc workerů); fronta se mění, proto až 3 pokusy.
      const list = (await prov.p.listModels(prov.key)).sort((x, y) => scoreModel(y) - scoreModel(x));
      const cands = modelId ? list.filter((x) => x.id === modelId) : list.slice(0, 3);
      let last;
      for (const m of cands) {
        try {
          const r = await horde.chat({ key: prov.key, model: m.id, ctx: m.context, maxLen: 60, signal: ctrl.signal, timeoutMs: 90000, queueTimeoutMs: 40000,
            messages: [{ role: 'user', content: I18N.t('main.testPrompt') }] });
          return { ok: true, model: m.id, ms: Date.now() - t0, reply: (r.content || r.reasoning).trim().slice(0, 120) };
        } catch (e) { last = e; }
      }
      return { ok: false, error: last ? last.message : I18N.t('main.noModel') };
    }
    // Bez zadaného modelu až 3 kandidáti: první model ze seznamu poskytovatele nemusí na jeho API běžet
    // (22. 11.: NVIDIA, Kimi K3.1 Pro z extraModels → 404 „page not found“ i se správným klíčem, takže průvodce
    // klíči hlásil dobrý klíč jako nefunkční). Chyba přihlášení = špatný klíč → hned konec.
    const cands = [mid];
    if (!modelId) {
      const list = await prov.p.listModels(prov.key).catch(() => []);
      const rest = list.filter((m) => m.id !== mid).sort((x, y) => scoreModel(y) - scoreModel(x));
      for (const m of [...rest.filter((m) => m.tools), ...rest]) if (cands.length < 3 && !cands.includes(m.id)) cands.push(m.id);
    }
    let last;
    for (const m of cands) {
      try {
        const r = await streamChat({
          url: chatUrlOf(prov.p, prov.key),
          headers: prov.p.headers(prov.key),
          body: { model: m, messages: [{ role: 'user', content: I18N.t('main.testPrompt') }], max_tokens: 400 },
          signal: ctrl.signal,
          timeoutMs: cands.length > 1 ? 25000 : 60000,
        });
        return { ok: true, model: m, ms: Date.now() - t0, reply: (r.content || r.reasoning).trim().slice(0, 120) };
      } catch (e) {
        last = e;
        if (/\b(401|403)\b|unauthori|forbidden|invalid.{0,20}(key|token)|api.?key/i.test(e.message)) break;
      }
    }
    return { ok: false, error: last ? last.message : I18N.t('main.noModel') };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

ipcMain.handle('sessions:list', () => listSessions());
ipcMain.handle('sessions:get', (_e, id) => { try { return loadSession(id); } catch { return null; } });
ipcMain.handle('sessions:delete', (_e, id) => {
  try { fs.unlinkSync(sessPath(id)); }
  catch (e) {
    // Explicit deletion of an already absent session must not let its active run recreate it.
    if (e?.code !== 'ENOENT') return listSessions();
  }
  const ctrl = running.get(id);
  if (ctrl) deletedRuns.add(ctrl);
  return listSessions();
});
ipcMain.handle('sessions:rename', (_e, id, title) => { const s = loadSession(id); s.title = String(title).slice(0, 120); saveSession(s); return listSessions(); });

ipcMain.handle('workspace:pick', async (_e, current) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], defaultPath: current || app.getPath('documents') });
  if (r.canceled || !r.filePaths[0]) return null;
  return r.filePaths[0];
});

// ---------------------------------------------------------------- diagnostika (Nastavení → Diagnostika)

/** Kde diagnostiku najít zvenku (port proxy se může lišit, když 4545 drží jiný program). */
function writeEndpoint() {
  try {
    fs.mkdirSync(DIAG_DIR(), { recursive: true });
    const base = `http://127.0.0.1:${proxy.port}`;
    fs.writeFileSync(path.join(DIAG_DIR(), 'endpoint.json'), JSON.stringify({
      version: VERSION, pid: process.pid, at: new Date().toISOString(), proxy: base,
      diag: base + '/zdarma/diag', live: base + '/zdarma/live?n=200', full: base + '/zdarma/full?n=5', requests: base + '/zdarma/requests?n=100',
      files: { live: LIVE_FILE(), full: FULL_FILE(), requests: path.join(DIAG_DIR(), 'requests.jsonl'), zdarmaLog: path.join(DATA(), 'zdarma.log'), opencodeDb: diag.opencodeDbPath(), omnirouteLog: path.join(DATA(), 'omniroute', 'logs', 'application', 'app.log') },
    }, null, 2));
  } catch {}
}

// Režim „povolit vše“ (settings.ocAutoAllow): agent se zeptá, czek-ai za uživatele odpoví „povolit jednou“ (src/autoAllow.js).
const autoAllowLib = require('./autoAllow');
const autoAllow = (base, ev) => { if (settings.ocAutoAllow === true) autoAllowLib.autoAllow(base, ev, logLine); };

// Živé události OpenCode (/global/event) → živý záznam: kroky agenta, nástroje s výsledkem a chybou, stav relace.
let ocEvAbort = null, ocEvLive = false; // spojení s událostmi OpenCode drží
// Konec práce, chyba nebo otázka agenta, když uživatel dělá něco jiného (src/doneNotice.js). Nahrazuje upozornění
// OpenCode, které přišlo při každém „idle“, i když czek-guard hned pokračoval; to je v okně vypnuté (installOcPatch).
const { DoneNotice } = require('./doneNotice');
const notices = new Set(); // bez odkazu by oznámení uklidil garbage collector i s obsluhou kliknutí
const doneNotice = new DoneNotice({
  away: () => !!ocWin && !ocWin.isDestroyed() && !ocWin.isFocused(),
  info: async (id, dir) => { const s = await (await ocGet(`${ocServer.url}session/${id}${dir ? '?directory=' + encodeURIComponent(dir) : ''}`, 4000)).json(); return { title: s.title, child: !!s.parentID }; },
  show: async ({ kind, session: id, directory, title }) => {
    logLine('[upozornění]', kind, id);
    // přepínače upozornění zůstávají v nastavení OpenCode
    const on = await ocWin.webContents.executeJavaScript(`(() => { try { const n = JSON.parse(localStorage.getItem('settings.v3') || '{}').notifications || {}; return [n.agent !== false, n.permissions !== false]; } catch { return [true, true]; } })()`).catch(() => [true, true]);
    if (!on[kind === 'ask' ? 1 : 0] || process.env.ZDARMA_HIDDEN || !Notification.isSupported()) return;
    const n = new Notification({ title: kind === 'ask' ? I18N.t('notice.ask') : kind === 'error' ? I18N.t('notice.error') : I18N.t('notice.done'), body: title });
    notices.add(n); const drop = () => notices.delete(n); n.on('close', drop);
    n.on('click', () => {
      drop(); if (!ocWin || ocWin.isDestroyed()) return;
      if (ocWin.isMinimized()) ocWin.restore(); ocWin.show(); ocWin.focus();
      const href = `/${Buffer.from(directory || ocCwd()).toString('base64url')}/session/${id}`;
      ocWin.webContents.executeJavaScript(`if (!location.pathname.endsWith(${JSON.stringify('/session/' + id)})) { const a = document.createElement('a'); a.href = ${JSON.stringify(href)}; document.body.append(a); a.click(); a.remove(); }`).catch(() => {});
    });
    n.show();
  },
});
function startOcEvents() {
  if (ocEvAbort) return;
  const ctrl = new AbortController();
  ocEvAbort = ctrl;
  const summarize = diag.opencodeEventSummarizer((r) => liveWrite(r));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  // IT 79 (focus #2 soudu IT 76/77): test hook CZEK_TEST_DROP_SSE=<soubor> – když soubor vznikne,
  // aktuální /global/event stream končí (simulace výpadku sítě, server žije) a smyčka se připojí
  // znovu s novým controllerem = živý end-to-end důkaz rebuildu IT 68 (test/app-asks.js ASKS_SSE_DROP=1).
  // Bez env je hook neaktivní = původní chování. Soubor se po spotřebování smaže (drop jen 1× za běh).
  const dropFile = process.env.CZEK_TEST_DROP_SSE || '';
  let dropDone = false;
  (async () => {
    let cur = ctrl;
    while (!cur.signal.aborted) {
      const base = ocServer.url;
      if (!base) { await wait(3000); continue; }
      let streamed = false;
      let dropWatch = null;
      if (dropFile && !dropDone) {
        dropWatch = setInterval(() => {
          if (fs.existsSync(dropFile)) { try { fs.unlinkSync(dropFile); } catch {} dropDone = true; try { cur.abort(); } catch {} }
        }, 250);
      }
      try {
        const r = await fetch(base.replace(/\/?$/, '/') + 'global/event', { signal: cur.signal, headers: { accept: 'text/event-stream' } });
        streamed = ocEvLive = true; sessionsRev++;
        const dec = new TextDecoder();
        let buf = '';
        for await (const chunk of r.body) {
          const decoded = dec.decode(chunk, { stream: true });
          // A CRLF delimiter can straddle two chunks; include the pending CR when normalizing.
          const prefix = buf.endsWith('\r') ? buf.slice(0, -1) : buf;
          buf = prefix + ((prefix.length < buf.length ? '\r' : '') + decoded).replace(/\r\n/g, '\n');
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const ev = buf.slice(0, i);
            buf = buf.slice(i + 2);
            const line = ev.split('\n').find((l) => l.startsWith('data:'));
            if (line) { if (/"step-finish"/.test(line)) sawModelActivity = true; try { const obj = JSON.parse(line.slice(5)); const pl = obj && obj.payload; if (obj?.directory && obj.directory !== 'global') ocOpened.add(obj.directory); ocPendingAsks = it62ApplyAskEvent(ocPendingAsks, pl); threadActivity.update(pl); planTracker.event(pl); if (/^session\.(?:created|updated|deleted|status|idle|error)$/.test(pl?.type || '')) sessionsRev++; if (pl && pl.type === 'session.status') { const st = pl.properties && pl.properties.status; if (st && st.type && st.type !== 'idle') ocLastBusyEvAt = Date.now(); const who = pl.properties?.sessionID; if (st?.type === 'idle') turnSince.delete(who); else if (who && st?.type && !turnSince.has(who)) turnSince.set(who, Date.now()); if (st?.type === 'idle' && ocWin && !ocWin.isDestroyed()) ocWin.webContents.send('oc:idle', pl.properties.sessionID); } autoAllow(base, obj); summarize(obj); monitor.onOcEvent(obj); doneNotice.onEvent(obj); if (fullLog) fullLog.ocEvent(obj); if (trace.on) trace.event(obj); } catch {} }
          }
        }
      } catch {}
      ocEvLive = false;
      if (dropWatch) clearInterval(dropWatch);
      // IT 68 (focus #1 soudu IT 67): po odpojení streamu množinu nevyřízených žádostí už mazat slepě (IT 62
      // ji resetla) – run IT 67 run2: reconnect streamu 01:56:44Z množinu vyčistil, 01:57:16Z obnova
      // neproběhla blokována a zabilа fetch visící na otázce modelu. Místo mazání žádosti znovu načteme ze
      // serveru (GET /question + GET /permission = zdroj pravdy, s ?directory= projektu – bez něj server vidí
      // jen výchozí instanci a žádost z cizího adresáře by zmizela, viz probe-dir IT 68). Když server
      // nedostupný (žádost stejně na mrtvém serveru, viz probe-survive IT 68), fallback na dosavadní mazání,
      // ať stará položka navždy neblokuje obnovu prázdného okna.
      if (streamed) {
        let rebuilt = null;
        try {
          const dirQ = '?directory=' + encodeURIComponent(ocCwd());
          const gj = async (p) => (await ocGet(base.replace(/\/?$/, '/') + p + dirQ, 4000)).json();
          const questions = await gj('question'), permissions = await gj('permission');
          rebuilt = it68RebuildPendingAsks(questions, permissions);
          threadActivity.reconnect(rebuilt ? questions.concat(permissions) : []);
        } catch { threadActivity.reconnect(); }
        if (rebuilt) {
          // IT 79: logovat i při stejném stavu (dřív jen při změně velikosti → úspěšný rebuild byl
          // neviditelný v logu → end-to-end test rebuildu nemohl nic tvrdit; lekce IT 30: stav bez
          // logu je nediagnosovatelný). Reconnect je vzácný, řádek tedy max 1× za reconnect.
          logLine('[opencode] event stream obnoven → nevyřízené žádosti ze serveru:', rebuilt.size, '(bylo', ocPendingAsks.size, ')');
          ocPendingAsks = rebuilt;
        } else if (ocPendingAsks.size) {
          logLine('[opencode] event stream obnoven → server nedostupný → reset nevyřízených žádostí:', ocPendingAsks.size);
          ocPendingAsks = new Set();
        }
      } else if (ocPendingAsks.size) {
        threadActivity.reconnect();
        logLine('[opencode] event stream obnoven → reset nevyřízených žádostí:', ocPendingAsks.size);
        ocPendingAsks = new Set();
      }
      if (dropDone && cur.signal.aborted) {
        // IT 79 hook: simulovaný výpadek → reconnect s novým controllerem (v produkci stream končí
        // sám a controller abortovaný není; will-quit abortuje current controller → smyčka končí jako dřív)
        cur = new AbortController();
        ocEvAbort = cur;
      }
      await wait(3000);
    }
  })();
}

async function diagData(sessionId) {
  const records = diag.readTrace(DIAG_DIR(), 2000);
  const stats = diag.modelStats(records);
  let models = { models: [], status: {} };
  try { models = await registry.list(); } catch {}
  const provStatus = Object.entries(models.status || {}).map(([id, s]) => ({ id, name: provName(id), state: s.state, count: s.count || 0, error: s.state === 'offline' ? I18N.t('diag.down') : s.error || '' }));
  let omniAttempts = [];
  if (omni?.ready) {
    try {
      const rows = await omni.api('GET', '/api/usage/call-logs?limit=120');
      omniAttempts = (Array.isArray(rows) ? rows : []).filter((r) => !isTestRow(r)).map((r) => ({
        at: r.timestamp, status: r.status, model: (omni.nodeToProvider.get(r.provider) || r.provider || '') + '/' + (r.model || ''),
        requested: r.requestedModel || r.requested_model || '', ms: r.duration, ttft: r.ttftMs ?? r.ttft_ms ?? null,
        tokIn: r.tokens?.in ?? r.tokensIn ?? r.tokens_in ?? null, tokOut: r.tokens?.out ?? r.tokensOut ?? r.tokens_out ?? null,
        error: String(r.error || '').slice(0, 200),
      }));
    } catch (e) { omniAttempts = [{ error: e.message }]; }
  }
  const ses = diag.sessions(diag.opencodeDbPath(), 60);
  const sid = sessionId || ses.list.find((s) => !s.parent)?.id;
  const detail = sid ? diag.sessionDetail(sid, diag.opencodeDbPath()) : null;
  const sizes = {
    userData: diag.sizeOf(DATA()), diagnostics: diag.sizeOf(DIAG_DIR()), omnirouteData: diag.sizeOf(path.join(DATA(), 'omniroute')),
    opencodeDb: diag.sizeOf(diag.opencodeDbPath()) + diag.sizeOf(diag.opencodeDbPath() + '-wal'),
  };
  const health = {
    proxy: { running: !!proxy.server, port: proxy.port || settings.proxyPort, error: proxy.error || '', note: proxy.note || '', inflight: proxy.server?.inflight || 0 },
    opencode: { running: !!ocServer.child, url: ocServer.url || '', version: aboutCache?.opencode || '' },
    omniroute: { enabled: settings.router !== 'zdarma', ready: !!omni?.ready, port: omni?.port || null, version: omni?.inst?.version || '', lastSync: omni?.lastSync || null, slow: omni ? [...(omni.slow || [])] : [], error: omniState.error || '' },
    active: activeInfo(),
    models: { usable: (models.models || []).filter((m) => m.usable).length, total: (models.models || []).length },
    cooling: [...registry.cooldown.entries()].filter(([, v]) => v.until > Date.now()).map(([k, v]) => ({ key: k, until: v.until, reason: v.reason })),
    version: VERSION, electron: process.versions.electron, node: process.versions.node, platform: `${process.platform} ${require('os').release()}`,
    settings: { router: settings.router, lang: settings.lang, ocFullAuto: !!settings.ocFullAuto, ocAutoAllow: !!settings.ocAutoAllow, ocOnlyTiers: settings.ocOnlyTiers !== false, ocProviders: settings.ocProviders !== false, showUnfiltered: !!settings.showUnfiltered, preferFamilies: settings.preferFamilies, proxyPort: settings.proxyPort, model: settings.model },
  };
  return {
    at: Date.now(), health, stats, requests: records.slice(-200).reverse(), omniAttempts, providers: provStatus,
    sessions: ses, detail, sizes,
    logs: { zdarma: diag.tailFile(path.join(DATA(), 'zdarma.log'), 150), omniroute: diag.omniErrors(path.join(DATA(), 'omniroute', 'logs', 'application', 'app.log'), 80) },
    findings: diag.findings({ stats, detail, sessionsList: ses.list, sizes, health }),
  };
}
const provName = (id) => { const p = registry.provider(id)?.p; return (I18N.lang === 'en' && p?.nameEn) || p?.name || id; };
ipcMain.handle('diag:data', (_e, sessionId) => diagData(sessionId));
ipcMain.handle('diag:export', async () => {
  const d = await diagData();
  const file = path.join(app.getPath('desktop'), `czek-ai-diagnostika-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.json`);
  fs.writeFileSync(file, JSON.stringify(d, null, 2)); // klíče v nastavení nejsou (health.settings je bez nich)
  return file;
});
ipcMain.handle('diag:openFolder', () => { fs.mkdirSync(DIAG_DIR(), { recursive: true }); return shell.openPath(DIAG_DIR()); });

let aboutCache = null;
ipcMain.handle('app:about', async () => {
  if (!aboutCache) {
    const ver = (bin) => new Promise((ok) => require('child_process').execFile(bin, ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 8000 }, (_e, out) => ok(String(out || '').trim().split(/\r?\n/)[0].trim())));
    const oc = findOpencode();
    aboutCache = { opencode: oc ? (await ver(oc)) || '?' : '', omniroute: findOmni()?.version || '', node: findNode()?.version || '' };
  }
  return { version: VERSION, electron: process.versions.electron, dataDir: DATA(), ...aboutCache };
});
ipcMain.handle('app:openData', () => shell.openPath(DATA()));
ipcMain.handle('open:external', (_e, url) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); });
ipcMain.handle('open:path', (_e, p) => { if (p && fs.existsSync(p)) shell.openPath(p); });
ipcMain.handle('open:reveal', (_e, p) => { if (p) shell.showItemInFolder(p); });

ipcMain.handle('agent:send', async (_e, { sessionId, newId, text, model, mode, cwd, unfiltered }) => {
  let session;
  if (sessionId) { try { session = loadSession(sessionId); } catch {} }
  if (!session) {
    const id = /^[a-z0-9]{6,24}$/.test(newId || '') ? newId : Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    session = { id, title: '', cwd, messages: [], created: Date.now() };
  }
  if (running.has(session.id)) return { error: I18N.t('main.agentRunning') };
  if (cwd && !session.messages.length) session.cwd = cwd;
  if (!session.cwd || !fs.existsSync(session.cwd)) return { error: I18N.t('main.noCwd') };
  if (!session.title && text) session.title = require('./chatTitle').shortChatTitle(text);
  saveSession(session);

  const ctrl = new AbortController();
  running.set(session.id, ctrl);
  const sid = session.id;
  const emit = (ev) => send('agent:event', { sessionId: sid, ...ev });
  const askPermission = (req) => new Promise((resolve) => {
    const reqId = `${sid}:${req.id}`;
    pendingPerm.set(reqId, resolve);
    emit({ type: 'permission', reqId, ...req });
    ctrl.signal.addEventListener('abort', () => { if (pendingPerm.delete(reqId)) resolve({ decision: 'deny' }); });
  });

  // Běží na pozadí; renderer dostává události.
  (async () => {
    // Průběžné ukládání, ať se nic neztratí při pádu.
    const saveActive = () => {
      if (deletedRuns.has(ctrl)) return;
      try { saveSession(session); } catch {}
    };
    const saver = setInterval(saveActive, 3000);
    try {
      await agent.run({ session, text, model, mode, unfiltered: !!unfiltered, emit, askPermission, signal: ctrl.signal });
    } catch (e) {
      emit({ type: 'error', text: I18N.t('main.internal', { e: e.stack || e.message }) });
    } finally {
      clearInterval(saver);
      running.delete(sid);
      saveActive();
      emit({ type: 'idle' });
      send('sessions:changed', listSessions());
    }
  })();
  return { sessionId: sid };
});

ipcMain.handle('agent:stop', (_e, sessionId) => { running.get(sessionId)?.abort(); return true; });
ipcMain.handle('agent:running', () => [...running.keys()]);
ipcMain.handle('permission:reply', (_e, reqId, decision, note) => {
  const r = pendingPerm.get(reqId);
  if (r) { pendingPerm.delete(reqId); r({ decision, note }); }
  return true;
});

// ---------------------------------------------------------------- úvodní okno (načítání)
// Hned po startu: kroky (nastavení → OpenCode → OmniRoute → server → okno), u stahování průběh.
// Dřív se 60–80 s nedělo nic viditelného, okno OpenCode naskočilo až po startu OmniRoute.

let splash = null;
const SPLASH_STEPS = ['setup', 'opencode', 'git', 'omni', 'server', 'window'];
const splashState = { started: Date.now(), steps: Object.fromEntries(SPLASH_STEPS.map((id) => [id, { state: 'wait', detail: '', progress: null }])) };

const splashLabels = () => ({
  setup: I18N.t('splash.setup'), opencode: I18N.t('splash.opencode'), git: I18N.t('splash.git'), omni: I18N.t('splash.omni'),
  server: I18N.t('splash.server'), window: I18N.t('splash.window'),
});
function splashPush() {
  if (!splash || splash.isDestroyed()) return;
  const labels = splashLabels();
  splash.webContents.send('splash:state', {
    lang: I18N.lang,
    version: VERSION,
    started: splashState.started,
    title: I18N.t('splash.title') + '…',
    hint: splashState.hint || I18N.t('splash.hint'),
    early: splashState.early && !earlyOpened ? { button: I18N.t('splash.early'), text: I18N.t('splash.earlyText') } : null,
    steps: SPLASH_STEPS.map((id) => ({ id, label: labels[id], ...splashState.steps[id] })),
  });
}
/** Nabídne „Začít hned“ (až je připravený OpenCode i Git). */
function offerEarly() { if (!splashOpen() || !findOpencode()) return; splashState.early = true; splashPush(); }
function splashSet(id, state, detail = '', progress = null) {
  Object.assign(splashState.steps[id], { state, detail, progress });
  splashPush();
}
function showSplash() {
  if (splash && !splash.isDestroyed()) return;
  splashState.started = Date.now();
  const hidden = !!process.env.ZDARMA_HIDDEN;
  splash = new BrowserWindow({
    width: 440, height: 380, frame: false, resizable: false, maximizable: false, fullscreenable: false,
    show: false, center: true, title: 'czek-ai', skipTaskbar: hidden,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1f21' : '#ffffff',
    icon: path.join(__dirname, 'renderer', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'splashPreload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  splash.setMenu(null);
  splash.webContents.on('did-finish-load', splashPush);
  splash.once('ready-to-show', () => {
    if (!splash || splash.isDestroyed()) return;
    if (hidden) { splash.setPosition(-4000, -4000); splash.showInactive(); } else splash.show();
  });
  splash.on('closed', () => { splash = null; });
  splash.loadFile(path.join(__dirname, 'renderer', 'splash.html'));
}
function closeSplash() {
  if (splash && !splash.isDestroyed()) splash.destroy();
  splash = null;
}
const splashOpen = () => !!(splash && !splash.isDestroyed());

// ---------------------------------------------------------------- automatická instalace OpenCode

// Plug and play: co na PC chybí, czek-ai stáhne do svých dat (%APPDATA%\czek-ai), nic globálně, bez admina.
const OC_LOCAL_DIR = () => path.join(DATA(), 'opencode-bin');
const GIT_LOCAL_DIR = () => path.join(DATA(), 'git');
const NODE_LOCAL_DIR = () => path.join(DATA(), 'node');
const OMNI_LOCAL_DIR = () => path.join(DATA(), 'omniroute-app');
function setLocalToolDirs() {
  setOcLocalDir(OC_LOCAL_DIR());
  // agent-browser (src/agentBrowser.js): agent ho najde v PATH (server OpenCode dědí prostředí appky), i když se teprve instaluje
  if (settings.agentBrowser !== false) try { require('./agentBrowser').applyEnv(DATA()); } catch {}
  if (settings.rea !== false) try { require('./rea').applyEnv(DATA()); } catch (e) { logLine('[rea] příkaz se nezapsal:', e.message); }
  setLocalGitDir(GIT_LOCAL_DIR());
  setOmniLocal({ omniDir: OMNI_LOCAL_DIR(), nodeDir: NODE_LOCAL_DIR() });
  // Profil s diakritikou: i `omniroute serve` při každém dalším startu musí běžet na Node, který nepadá na fs.cpSync
  // (jinak by po instalaci přenosným Node další start vzal zase systémový 24.12). Zkouška ~0,3 s jen u ne-ASCII cesty.
  if (/[^\x00-\x7f]/.test(DATA())) findSafeNode(DATA());
  // Složka pro třídu (czek-ai-cache vedle exe, i na sdíleném disku): instalace bez stahování z internetu.
  const cc = findClassCache([process.env.ZDARMA_CLASS_CACHE, CLASS_DIR(), setupClassDir()]);
  setClassCache(cc);
  if (cc) logLine('[třída] instaluji ze složky pro třídu', cc);
  // OmniRoute nainstalovaný jinou hlavní verzí Node, než je teď systémová (archiv pro třídu = přenosný 24) → přenosný
  try {
    const want = JSON.parse(fs.readFileSync(path.join(OMNI_LOCAL_DIR(), 'czek-install.json'), 'utf8')).node;
    const nd = !process.env.ZDARMA_IGNORE_SYSTEM_NODE && findNode();
    if (nd && nodeMajor(nd.version) !== nodeMajor(want) && fs.existsSync(path.join(NODE_LOCAL_DIR(), 'node.exe'))) {
      logLine('[install] OmniRoute je pro Node', want, ', systémový je', nd.version, '→ přenosný');
      process.env.ZDARMA_IGNORE_SYSTEM_NODE = '1';
    }
  } catch {}
}
const nodeMajor = (v) => Number(String(v || '').replace(/^v/, '').split('.')[0]) || 0;
// Složka exe: u přenosné verze ta, kde leží czek-ai.exe (ne rozbalená kopie v %TEMP%).
const CLASS_DIR = () => path.join(path.dirname(process.env.PORTABLE_EXECUTABLE_FILE || process.execPath), 'czek-ai-cache');
// Nainstalovaná verze: instalátor zapsal svou složku (build/installer.nsh, UTF-16LE) → czek-ai-cache vedle setup.exe.
function setupClassDir() {
  try {
    const b = fs.readFileSync(path.join(path.dirname(process.execPath), 'setup-dir.txt'));
    const dir = (b[0] === 0xff && b[1] === 0xfe ? b.subarray(2).toString('utf16le') : b.toString('utf8')).replace(/\0/g, '').trim();
    return dir ? path.join(dir, 'czek-ai-cache') : null;
  } catch { return null; }
}
const mb = (b) => (b / 1048576).toFixed(0);

// Systémový Node.js, který padá na diakritice v cestě (installer.cpSyncBroken: Node 24.12 + C:\Users\Šimon\…),
// se pro OmniRoute nepoužije: od té chvíle findNode bere jen přenosný (stáhne se jako na PC bez Node).
function findSafeNode(dir) {
  const nd = findNode();
  if (nd && !process.env.ZDARMA_IGNORE_SYSTEM_NODE && cpSyncBroken(nd.node, dir)) {
    logLine('[install] Node.js', nd.version, 'padá na fs.cpSync s diakritikou v cestě', dir, '→ přenosný Node.js');
    process.env.ZDARMA_IGNORE_SYSTEM_NODE = '1';
    return findNode();
  }
  return nd;
}

/** Učitel: czek-ai.exe --priprav-tridu[=<složka>] → složka pro třídu (installer.prepareClassCache), průběh v úvodním okně. */
async function prepareClassFolder(dir) {
  logLine('[třída] připravuji složku pro třídu', dir);
  splashState.hint = I18N.t('splash.classHint', { dir });
  splashSet('setup', 'done');
  try {
    let nd = findSafeNode(require('os').tmpdir());
    if (!nd) {
      await installNode({ dir: NODE_LOCAL_DIR(), onProgress: (p) => { if (p.phase === 'download') splashSet('omni', 'run', I18N.t('splash.omniNode', { done: mb(p.done), total: p.total ? mb(p.total) : '?' }), null); } });
      nd = findNode();
      if (!nd) throw new Error('přenosný Node.js nejde spustit');
    }
    const t0 = Date.now();
    await prepareClassCache({
      dir, node: nd.node,
      onProgress: (p) => (p.phase === 'pack'
        ? splashSet('omni', 'run', I18N.t('splash.classPack', { min: Math.floor((p.elapsed || 0) / 60000) }), 99)
        : splashSet('opencode', 'run', I18N.t('splash.classDl', { what: p.what, done: mb(p.done), total: p.total ? mb(p.total) : '?' }), p.total ? (p.done / p.total) * 100 : null)),
      onNpm: (p) => { if (splashState.steps.opencode.state !== 'done') splashSet('opencode', 'done'); omniSplashProgress(p); },
      onLine: (l) => logLine('[třída] npm', l.slice(0, 300)),
    });
    splashSet('opencode', 'done');
    splashSet('omni', 'done');
    logLine('[třída] hotovo za', Math.round((Date.now() - t0) / 1000), 's:', dir);
    if (!process.env.ZDARMA_HIDDEN) await dialog.showMessageBox({ type: 'info', title: 'czek-ai', message: I18N.t('class.done', { dir }) });
  } catch (e) {
    logLine('[třída] selhalo', e.message);
    splashSet('omni', 'error', e.message);
    if (!process.env.ZDARMA_HIDDEN) await dialog.showMessageBox({ type: 'error', title: 'czek-ai', message: I18N.t('class.fail', { err: e.message }) });
  }
}
/** Průběh stahování do kroku úvodního okna (nejvýš ~7× za s). */
function splashDownload(step) {
  let last = 0;
  return (p) => {
    if (p.phase === 'download') {
      const now = Date.now();
      if (now - last < 150 && p.done !== p.total) return;
      last = now;
      splashSet(step, 'run', I18N.t('splash.dl', { done: mb(p.done), total: p.total ? mb(p.total) : '?' }), p.total ? (p.done / p.total) * 100 : null);
    } else if (p.phase === 'cache') { logLine('[třída]', step, 'ze složky pro třídu, bez stahování'); splashSet(step, 'run', I18N.t('splash.fromClass'), 100); }
    else if (p.phase === 'extract' || p.phase === 'verify') splashSet(step, 'run', I18N.t('splash.ocVerify'), 100);
  };
}

// Bez připojení (školní Wi-Fi při prvním startu ještě nenaskočila, kabel vypadl): stahování nesmí skončit
// anglickým „fetch failed“ a oknem s chybou. Síťová chyba → česká hláška v úvodním okně a nový pokus
// každých ~10 s, nejdéle ZDARMA_OFFLINE_WAIT_MIN (výchozí 30 min). Jiné chyby (kontrolní součet…) hned ven.
const NET_ERR = /fetch failed|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|UND_ERR|socket hang up|terminated|network|timeout|aborted due to timeout/i;
const isNetErr = (e) => NET_ERR.test(`${e?.message || ''} ${e?.cause?.code || ''} ${e?.cause?.message || ''}`);
async function retryOffline(step, fn) {
  const until = Date.now() + (Number(process.env.ZDARMA_OFFLINE_WAIT_MIN) || 30) * 60000;
  const every = Number(process.env.ZDARMA_OFFLINE_RETRY_MS) || 10000;
  for (let n = 1; ; n++) {
    try { return await fn(); } catch (e) {
      if (!isNetErr(e) || Date.now() + every > until) throw e;
      logLine(`[install] ${step}: bez připojení (${e.cause?.code || e.message}), pokus ${n}, znovu za ${every / 1000} s`);
      splashSet(step, 'run', I18N.t('splash.offline', { s: Math.round(every / 1000), n }), null);
      await new Promise((r) => setTimeout(r, every));
    }
  }
}

/** Git Bash chybí → přenosný Git for Windows (nástroj bash v OpenCode jinak běží v PowerShellu). */
let gitInstallPromise = null;
async function ensureGit() {
  if (process.platform !== 'win32') return true;
  if (findGitBash()) { splashSet('git', 'done'); return true; }
  if (gitInstallPromise) return gitInstallPromise;
  splashSet('git', 'run', I18N.t('splash.gitMissing'), 0);
  logLine('[install] Git Bash chybí, stahuji PortableGit do', GIT_LOCAL_DIR());
  gitInstallPromise = retryOffline('git', () => installGit({ dir: GIT_LOCAL_DIR(), onProgress: splashDownload('git') })).then((bash) => {
    logLine('[install] Git Bash nainstalován', bash);
    splashSet('git', 'done', I18N.t('splash.ocInstalled'));
    return true;
  }, (e) => {
    logLine('[install] Git selhal', e.message);
    splashSet('git', 'skip', I18N.t('splash.gitFail', { err: e.message }));
    return false;
  }).finally(() => { gitInstallPromise = null; });
  return gitInstallPromise;
}

// OmniRoute chybí → na pozadí: (přenosný Node.js, když systémový chybí nebo je starý) + npm install do dat czek-ai.
// Trvá 3–10 min; úvodní okno na ni počká a ukazuje průběh, OpenCode se pak otevře rovnou s OmniRoute.
const omniInstall = { running: false, started: 0, phase: '', error: '', abort: null };
/**
 * Průběh npm install do úvodního okna (installer.installOmniroute; váhy podle změřených časů 14. 11.):
 * Node.js 0–5 % (jen když chybí), zjišťování balíčků 5–20 %, stažení 20–30 %, rozbalení na disk 30–95 %
 * (nejdelší část), instalační skripty 95–98 %. Text podle toho, co npm právě dělá.
 */
function omniSplashProgress(p) {
  const min = Math.floor(p.elapsed / 60000);
  const fr = (a, b) => Math.min(1, b > 0 ? a / b : 0);
  omniInstall.phase = `npm ${p.meta}/${p.metaTotal} ${p.tgz}/${p.total} ${mb(p.written)}/${mb(p.size)} MB ${p.scriptsDone}/${p.scriptsTotal}`;
  const pct = 5 + 15 * fr(p.meta, p.metaTotal) + 10 * fr(p.tgz, p.total) + 65 * fr(p.written, p.size) + 3 * fr(p.scriptsDone, p.scriptsTotal);
  let txt;
  if (p.scripts.length) txt = I18N.t('splash.omniScripts', { list: p.scripts.join(', '), min });
  else if (!p.tgz) txt = I18N.t('splash.omniResolve', { n: Math.min(p.meta, p.metaTotal), total: p.metaTotal, min });
  else if (p.tgz < p.total) txt = I18N.t('splash.omniPkgs', { done: p.tgz, total: p.total, min });
  else if (p.written < p.size * 0.99) txt = I18N.t('splash.omniExtract', { done: mb(p.written), total: mb(p.size), min });
  else txt = I18N.t('splash.omniFinish', { min });
  omniInstall.pct = Math.min(98, Math.round(pct));
  splashSet('omni', 'run', txt, Math.min(98, pct));
}
async function installOmniBackground() {
  if (omniInstall.running || findOmni() || settings.router === 'zdarma') return;
  Object.assign(omniInstall, { running: true, started: Date.now(), phase: 'node', error: '' });
  omniState.error = I18N.t('main.omniInstalling');
  logLine('[install] OmniRoute chybí, instaluji na pozadí do', OMNI_LOCAL_DIR());
  try {
    let nd = findSafeNode(DATA());
    // archiv ze složky pro třídu je nainstalovaný přenosným Node X → spouštět stejnou hlavní verzí (nativní moduly)
    if (nd && classTar() && nodeMajor(nd.version) !== nodeMajor(PORTABLE_NODE.version)) {
      logLine('[třída] systémový Node.js', nd.version, 'nesedí na archiv OmniRoute (Node', PORTABLE_NODE.version + ') → přenosný');
      process.env.ZDARMA_IGNORE_SYSTEM_NODE = '1';
      nd = findNode();
    }
    if (!nd) {
      logLine('[install] Node.js chybí nebo je starý, stahuji přenosný do', NODE_LOCAL_DIR());
      await installNode({ dir: NODE_LOCAL_DIR(), onProgress: (p) => {
        if (p.phase === 'cache') logLine('[třída] Node.js ze složky pro třídu, bez stahování');
        if (p.phase !== 'download') return;
        omniInstall.phase = `node ${mb(p.done)}/${mb(p.total || 0)} MB`;
        if (splashOpen()) splashSet('omni', 'run', I18N.t('splash.omniNode', { done: mb(p.done), total: p.total ? mb(p.total) : '?' }), p.total ? (p.done / p.total) * 5 : null);
      } });
      nd = findNode();
      if (!nd) throw new Error('přenosný Node.js nejde spustit');
    }
    omniInstall.phase = 'npm';
    omniInstall.abort = new AbortController(); // konec czek-ai během instalace ukončí i npm
    await installOmniroute({ dir: OMNI_LOCAL_DIR(), node: nd.node, signal: omniInstall.abort.signal, onLine: (l) => logLine('[install] npm', l.slice(0, 300)), onProgress: omniSplashProgress });
    // kterým Node se instalovalo (z archivu: připnutý přenosný) → další starty spustí OmniRoute stejnou hlavní verzí
    try { fs.writeFileSync(path.join(OMNI_LOCAL_DIR(), 'czek-install.json'), JSON.stringify({ node: classTar() ? 'v' + PORTABLE_NODE.version : nd.version, at: new Date().toISOString() })); } catch {}
    logLine('[install] OmniRoute nainstalován za', Math.round((Date.now() - omniInstall.started) / 1000), 's');
    omniInstall.running = false;
    omniState.error = '';
    aboutCache = null;
    if (splashOpen()) splashSet('omni', 'run', I18N.t('splash.omniWait'), null);
    const o = await startOmni();
    if (!o?.ready) splashSet('omni', 'skip', omniState.error || I18N.t('main.omniMissing'));
    if (o?.ready) {
      splashSet('omni', 'done');
      await (earlyOpened ? switchToOmni() : refreshOpencodeModels()).catch((e) => logLine('[install] přepnutí na OmniRoute', e.message));
    }
  } catch (e) {
    omniInstall.error = e.message;
    omniState.error = I18N.t('main.omniInstallFail', { err: e.message });
    logLine('[install] OmniRoute selhal', e.message);
    splashSet('omni', 'skip', omniState.error);
  } finally {
    omniInstall.running = false;
    splashState.hint = '';
    splashPush();
    try { send('proxy:changed', proxyStatus()); } catch {}
  }
}

let ocInstallPromise = null;
/** OpenCode chybí → stáhne oficiální binárku z registru npm do dat czek-ai (src/installer.js). */
async function ensureOpencode() {
  setOcLocalDir(OC_LOCAL_DIR());
  if (findOpencode()) { splashSet('opencode', 'done'); return true; }
  if (ocInstallPromise) return ocInstallPromise;
  splashSet('opencode', 'run', I18N.t('splash.ocMissing'), 0);
  logLine('[install] OpenCode chybí, stahuji do', OC_LOCAL_DIR());
  ocInstallPromise = retryOffline('opencode', () => installOpencode({ dir: OC_LOCAL_DIR(), onProgress: splashDownload('opencode') })).then((exe) => {
    logLine('[install] OpenCode nainstalován', exe);
    splashSet('opencode', 'done', I18N.t('splash.ocInstalled'));
    aboutCache = null;
    return true;
  }, (e) => {
    logLine('[install] selhalo', e.message);
    splashSet('opencode', 'error', e.message);
    return false;
  }).finally(() => { ocInstallPromise = null; });
  return ocInstallPromise;
}

// ---------------------------------------------------------------- start

/** Hlavní okno: OpenCode. Když OpenCode chybí nebo nejde spustit, otevře se původní chat se zprávou. */
function trayStatus() {
  const list = [
    ...(raceProxy?.active?.() || []).filter((x) => !x.pending).map((x) => String(x.model || '').split('/').pop()),
    ...(activeInfo()?.current || []).filter((x) => !x.pending).map((x) => String(x.model || '').split('/').pop()),
    ...(agents?.working?.() || []).map((x) => String(x.model || '').split('/').pop()),
    ...(localDoing && localDoing.phase !== 'idle' ? [localAi.nameOf(localDoing.model)] : []),
  ].filter(Boolean);
  if (!list.length) return null;
  return list.length > 1 ? I18N.t('tray.workingMore', { model: list[0], n: list.length - 1 }) : I18N.t('tray.working', { model: list[0] });
}
// Zavřené okno appku neukončí, jen schová (src/background.js)
const background = require('./background').createBackground({
  electron: require('electron'), settings: () => settings, save: () => saveSettings(), t: (k, p) => I18N.t(k, p), iconFile: path.join(__dirname, 'renderer', 'icon.png'),
  win: () => ocWin, open: () => openOpencodeWindow(), openSettings: () => openProfileSection('general'), openMonitor: () => openMonitorWindow(), quit: () => finishApp('ukončeno z nabídky u hodin'), quitting: () => quitting, log: logLine,
  status: trayStatus,
});

async function openMain() {
  syncSkills(); // před startem serveru OpenCode, ať skills rovnou načte
  // ripgrep pro guard glob/grep (Linux: OpenCode 1.19.5 ho nestahuje) – před startem serveru, ať ho plugin najde;
  // nejvýš 8 s, chyba nic nezastaví (guard pak nechá vestavěné hledání OpenCode)
  const rgT0 = Date.now();
  await Promise.race([
    require('./installer').ensureRipgrep().then((p) => { if (p && Date.now() - rgT0 > 50) logLine('[install] ripgrep', p, `${Date.now() - rgT0} ms`); },
      (e) => logLine('[install] ripgrep se nepodařilo doplnit:', e.message)),
    new Promise((r) => setTimeout(r, 8000)),
  ]);
  try {
    installOcPatch();
    await openOpencodeWindow();
  } catch (e) {
    logLine('[app] OpenCode se neotevřel', e.message);
    if (splashOpen()) {
      const failed = SPLASH_STEPS.find((id) => splashState.steps[id].state === 'run') || 'server';
      splashSet(failed, 'error', e.message);
    }
    createWindow('chat');
    closeSplash();
    // Skrytý/testovací režim: nativní dialog v headless ozone (bez DISPLAY) padá na SIGTRAP a shodí celý
    // main proces (IT 28) → v ZDARMA_HIDDEN necháme chybu jen v fullLog, appka a okno běží dál.
    if (!process.env.ZDARMA_HIDDEN) dialog.showErrorBox('czek-ai – OpenCode', I18N.t('dlg.ocFailed', { err: e.message }));
  }
}

// Jedna instance na profil: druhé spuštění jen přepne do už otevřeného okna.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.exit(0);
// Linux + Wayland: kompozitor občas Electronu vůbec neodpoví – Electron po skončení main.js zablokuje hlavní vlákno a `ready`
// nepřijde (26. 11. na Ubuntu 26.04: holý Electron na Waylandu visel, s --ozone-platform=x11 / headless naběhl hned) → uživatel
// spustí czek-ai a nestane se nic. Časovač uvnitř procesu nepomůže (smyčka událostí stojí, přepínač ozone po startu je pozdě),
// proto hlídač mimo proces: odpojený malý Node (stejná binárka, ELECTRON_RUN_AS_NODE) počká 15 s na značku `ready`; když
// nepřijde, zablokovaný proces ukončí a spustí appku znovu přes X11 (XWayland). AppImage: znovu celý soubor (APPIMAGE).
// CZEK_NO_X11_FALLBACK=1 vypne, CZEK_X11_FALLBACK_MS = čekání.
const X11_WATCHDOG = `const fs=require('fs'),{spawn}=require('child_process');const e=process.env;
setTimeout(()=>{try{if(fs.existsSync(e.CZEK_WD_MARKER)){fs.unlinkSync(e.CZEK_WD_MARKER);return}process.kill(+e.CZEK_WD_PID,0)}catch{return}
try{fs.appendFileSync(e.CZEK_WD_LOG,new Date().toISOString()+' [app] Wayland neodpověděl do '+e.CZEK_WD_MS+' ms → nový start přes X11\\n')}catch{}
try{process.kill(+e.CZEK_WD_PID,'SIGKILL')}catch{}const env={...e};for(const k of Object.keys(env))if(/^(CZEK_WD_|ELECTRON_RUN_AS_NODE)/.test(k))delete env[k];
setTimeout(()=>{spawn(e.CZEK_WD_EXEC,[...JSON.parse(e.CZEK_WD_ARGS),'--ozone-platform=x11'],{detached:true,stdio:'ignore',env}).unref();process.exit(0)},1000)},+e.CZEK_WD_MS);`;
if (gotLock && process.platform === 'linux' && process.env.WAYLAND_DISPLAY && !process.env.CZEK_NO_X11_FALLBACK
  && !process.argv.some((a) => /^--ozone-platform=/.test(a))) {
  try {
    const marker = path.join(require('os').tmpdir(), `czek-ready-${process.pid}`);
    const ms = Number(process.env.CZEK_X11_FALLBACK_MS) || 15000;
    require('child_process').spawn(process.execPath, ['-e', X11_WATCHDOG], {
      detached: true, stdio: 'ignore',
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', CZEK_WD_PID: String(process.pid), CZEK_WD_MARKER: marker, CZEK_WD_MS: String(ms),
        CZEK_WD_LOG: path.join(app.getPath('userData'), 'zdarma.log'), CZEK_WD_EXEC: process.env.APPIMAGE || process.execPath,
        CZEK_WD_ARGS: JSON.stringify(process.argv.slice(1)) },
    }).unref();
    app.whenReady().then(() => { try { fs.writeFileSync(marker, '1'); } catch {} });
  } catch {}
}
app.on('second-instance', (_e, argv) => {
  if (argv.includes('--proxy')) return;
  // Okno vytvořené přímo uvnitř této události v zabalené appce hned po startu spadlo (renderer
  // STATUS_BREAKPOINT, viz zdarma.log) – proto až v dalším kole smyčky událostí.
  setTimeout(() => {
    if (argv.includes('--classic')) { openZdarma('chat'); return; }
    if (ocWin && !ocWin.isDestroyed()) { background.show(); return; }
    if (background.hiddenStart()) { background.reveal(); showSplash(); return; } // start na pozadí ještě běží → ukázat ho
    if (splashOpen()) { splash.focus(); return; } // start ještě běží a okno otevře sám, až bude OmniRoute a plátno
    openMain();
  }, 0);
});

app.on('will-quit', () => { try { localAi.close().catch(() => {}); } catch {} try { agents.stop(); } catch {} try { webBridge?.close(); } catch {} try { designCanvas?.close(); } catch {} try { freellmGateway.stop((m) => logLine(m)); } catch {} omniInstall.abort?.abort(); ocEvAbort?.abort(); ocServer.stop(); stopOmni(); });
// Proč Zdarma skončila: 8. 11. 0.12.11 po 50 s zmizela a log neřekl nic (zavřené okno? pád?).
let quitting = false;
app.on('before-quit', () => { quitting = true; try { folderTrust.adopt(); } catch {} usageTracker?.flush(); logLine('[app] ukončení (before-quit)'); });
app.on('before-quit', () => { workbench?.close(); quotas?.write(); });
// Servery k náhledu, které spustil agent, skončí s appkou (src/guard/launch.mjs). Jinak drží port a složku projektu do restartu počítače.
process.env.CZEK_APP_PID = String(process.pid);
let launchMod = null; import('./guard/launch.mjs').then((m) => { launchMod = m; }).catch(() => {});
app.on('before-quit', () => {
  try {
    const script = launchMod?.stopServers(process.pid), bash = script && (process.platform === 'win32' ? findGitBash() : '/bin/bash');
    if (bash) { require('child_process').spawn(bash, ['-c', script], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); logLine('[app] servery k náhledu ukončeny'); }
  } catch (e) { logLine('[app] servery k náhledu:', e.message); }
});
app.on('render-process-gone', (_e, wc, d) => logLine('[app] renderer skončil', d?.reason, d?.exitCode, wc?.getURL?.() || ''));
app.on('child-process-gone', (_e, d) => logLine('[app] podproces skončil', d?.type, d?.reason, d?.exitCode, d?.name || ''));
process.on('uncaughtException', (e) => { try { logLine('[app] nezachycená chyba', e?.stack || String(e)); } catch {} });
process.on('unhandledRejection', (e) => { try { logLine('[app] nezachycené odmítnutí', e?.stack || String(e)); } catch {} });

app.whenReady().then(async () => {
  if (!gotLock) return;
  logLine('[app] start', VERSION, process.execPath);
  if (DEV_DIR) {
    if (!process.argv.includes('--dev-updated')) {
      const logs = path.join(app.getPath('userData'), 'logs');
      try { fs.mkdirSync(logs, { recursive: true }); } catch {}
      const r = await devUpdate.startup(DEV_DIR, { log: logLine,
        helper: process.platform === 'win32' ? { pid: process.pid, exe: process.execPath, args: devArgs(), log: path.join(logs, 'dev-update.log') } : null });
      if (r === 'relaunch') { app.relaunch({ args: [...devArgs(), '--dev-updated'] }); app.exit(0); return; }
      if (r === 'helper' || r === 'busy') { app.exit(0); return; }
    }
    logLine('[dev] verze ze zdrojáků', (await devUpdate.git(DEV_DIR, ['rev-parse', '--short', 'HEAD'])).out, DEV_DIR);
  }
  loadSettings();
  if (settings.colorScheme) nativeTheme.themeSource = settings.colorScheme;
  if (INSTALLED && process.platform === 'win32') {
    try {
      const lnk = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'czek-ai.lnk');
      if (!fs.existsSync(lnk)) {
        const ok = shell.writeShortcutLink(lnk, 'create', {
          target: process.execPath,
          cwd: path.dirname(process.execPath),
          icon: process.execPath,
          iconIndex: 0,
          appUserModelId: 'cz.lukasvitek.czekai',
          description: 'czek-ai',
        });
        if (ok) logLine('[app] obnoven zástupce v nabídce Start:', lnk);
      }
    } catch (e) { logLine('[app] obnova zástupce Start selhala:', e.message); }
  }
  if (!process.env.ZDARMA_SKIP_NET && (settings?.providers?.freellmapi?.autoStart === true || (settings?.providers?.freellmapi?.key && settings?.providers?.freellmapi?.autoStart !== false))) {
    setTimeout(() => freellmGateway.start({ userData: app.getPath('userData'), appPath: app.getAppPath(), log: (m) => logLine(m) }).catch(() => {}), 800).unref?.();
  }
  setLocalToolDirs();
  try {
    const sl = require('./cleanup').cleanStaleSnapshotLocks();
    if (sl.removed.length) logLine('[cleanup] smazány osiřelé git index.lock ve snapshotech OpenCode:', sl.removed.length);
  } catch {}
  // Příkazová řádka (pro Clauda / skripty, bez okna): --keys-file=<cesta> uloží cestu, --export-keys=<soubor>
  // zapíše klíče do souboru, --import-keys=<soubor> z něj doplní chybějící. Pak konec.
  const argOf = (n) => { const a = process.argv.find((x) => x.startsWith(n + '=')); return a ? a.slice(n.length + 1) : null; };
  const kfArg = argOf('--keys-file'), exArg = argOf('--export-keys'), imArg = argOf('--import-keys');
  if (kfArg || exArg || imArg) {
    if (kfArg) { settings.keysFile = path.resolve(kfArg); syncKeysFile(); console.log('[klíče] soubor:', settings.keysFile); }
    if (imArg) { const got = keysync.merge(path.resolve(imArg), settings); saveSettings(); console.log('[klíče] doplněno:', got.join(', ') || 'nic'); }
    if (exArg) { keysync.write(path.resolve(exArg), settings); console.log('[klíče] zapsáno:', path.resolve(exArg)); }
    app.quit(); // ne app.exit: šifrovací klíč safeStorage (Local State) se zapíše až při řádném ukončení
    return;
  }
  // Report o výkonu z příkazové řádky (bez okna): --self-report nebo --self-report=<dny>
  const srArg = process.argv.find((x) => x === '--self-report' || x.startsWith('--self-report='));
  if (srArg) {
    const file = await writeSelfReport('cli', Number(srArg.split('=')[1]) || 2);
    console.log('[self-report]', file || 'nic nezapsáno (vypnuto nebo chyba, viz zdarma.log)');
    app.quit();
    return;
  }
  const ptArg = process.argv.find((x) => x === '--priprav-tridu' || x.startsWith('--priprav-tridu='));
  if (ptArg) {
    showSplash();
    await prepareClassFolder(ptArg.includes('=') ? path.resolve(ptArg.slice(ptArg.indexOf('=') + 1)) : CLASS_DIR());
    closeSplash();
    app.quit();
    return;
  }
  // úvodní okno až po příkazové řádce (export/import klíčů běží bez okna)
  const withSplash = !HEADLESS && !CLASSIC && !background.hiddenStart();
  if (withSplash) showSplash();
  syncKeysFile(); // klíče z private/keys.json v soukromém repu (jiný PC je tam mohl přidat)
  if (settings.vaultCode) runVaultSync('start').catch(() => {}); // sdílená schránka klíčů (jiné zařízení mohlo přidat)
  importOpencodeKeys();
  trace.setup({ logDir: FULLLOG_DIR(), secrets: () => [...Object.values(settings.providers || {}).map((p) => p?.key), omni?.apiKey].filter(Boolean) });
  applyLogAll('start appky');
  if (HEADLESS) {
    const portArg = process.argv.find((a) => /^--port=\d+$/.test(a));
    if (portArg) settings.proxyPort = Number(portArg.split('=')[1]);
    settings.proxy = true;
    const st = await startProxy();
    if (!st.running) {
      // Typicky už proxy běží v otevřené Zdarmě – to je v pořádku.
      console.log(`[proxy] ${st.error}`);
      app.exit(proxy.portBusy ? 0 : 1);
      return;
    }
    console.log(`[proxy] Zdarma ${VERSION} poslouchá na ${st.url} (Ctrl+C ukončí)`);
    startOmni().then(() => console.log(`[proxy] ${proxyStatus().router.text}`));
    return;
  }
  if (CLASSIC) { createWindow('chat'); startOmni(); startProxy({ fallbackPort: true }); return; }
  splashSet('setup', 'done');
  // OpenCode a Git Bash (stažení, když chybí) a OmniRoute (~60 s) najednou – jinak by se čekalo postupně
  const toolsReady = Promise.all([ensureOpencode(), ensureGit()]);
  // agent-browser na pozadí (prohlížeč pro agenta: kontrola webu na mobilu/desktopu, klikání, chyby v konzoli)
  toolsReady.then(() => ensureAgentBrowser()).catch(() => {});
  toolsReady.then(() => ensureRemoteSkills()).catch((e) => logLine('[skills] stažení selhalo', e.message));
  let omniReady = null;
  if (settings.router === 'zdarma') splashSet('omni', 'skip', I18N.t('splash.omniOff'));
  else if (!findOmni()) {
    // Úvodní okno na instalaci počká a ukáže průběh (uživatel 14. 11.: „stahování přidej do loading screenu“;
    // dřív běžela na pozadí jen s časem v titulku okna a zavření appky ji 2× utnulo, pak začala znovu).
    splashState.hint = I18N.t('splash.omniHint');
    splashSet('omni', 'run', I18N.t('splash.omniInstall'), 0);
    omniReady = installOmniBackground();
    toolsReady.then(() => offerEarly());
  } else {
    splashSet('omni', 'run', I18N.t('splash.omniWait'));
    const up = startOmniOrWarm(); // OmniRoute s nástěnkou a auto/coding běží přímo pro OpenCode
    const offer = setTimeout(() => toolsReady.then(() => offerEarly()), 6000); // běžný start je do té doby hotový
    await Promise.race([up, earlyStart]);
    clearTimeout(offer);
    if (earlyOpened) up.then(() => (omni?.ready ? switchToOmni() : null)).catch((e) => logLine('[start] přepnutí na OmniRoute', e.message));
    if (omni?.ready || omniWarming || earlyOpened) splashSet('omni', 'done');
    else splashSet('omni', 'skip', omniState.error || I18N.t('main.omniMissing'));
  }
  if (!proxy.server) startProxy({ fallbackPort: true }); // záložní směrování (než je OmniRoute) a diagnostika
  await toolsReady;
  // Nováček bez jediného klíče z průvodce: průvodce klíči se otevře sám (bez klíčů ve škole free modely hned
  // narazí na limit na IP, docs/SCORECARD.md „Bez registrace“). Testy (ZDARMA_HIDDEN) jen se ZDARMA_WIZARD=1.
  let wizardOpened = false;
  const openWizardIfNeeded = (why) => {
    if (wizardOpened || !WIZARD.needsWizard(settings) || (process.env.ZDARMA_HIDDEN && process.env.ZDARMA_WIZARD !== '1')) return;
    wizardOpened = true;
    logLine('[průvodce] žádný klíč z průvodce → otevírám průvodce klíči', why);
    openZdarma('wizard');
  };
  // Čistý PC: instalace OmniRoute trvá ~7 min (Windows, PLUG=1 app-splash 22. 11.: 407 s). Průvodce se otevře
  // hned vedle úvodního okna, ať student mezitím založí účty a vloží klíče (ověření klíče OmniRoute nepotřebuje).
  if (omniReady) openWizardIfNeeded('(během instalace OmniRoute)');
  await (omniReady && Promise.race([omniReady, earlyStart])); // instalace OmniRoute (jen když chyběl); po ní OpenCode rovnou s OmniRoute, nebo hned po „Začít hned“
  setTimeout(() => { if (agents.anyOn()) agents.refresh().catch(() => {}); }, 30000).unref?.(); // nové modely a plán programů s předplatným
  await startDesign(); // před OpenCode: CZEK_DESIGN_URL pro nástroj design v guardu
  await openMain();
  // Dál pokračuje průvodce v okně chatu (src/setupGuide.js, otevře se sám). Okno s klíči z doby instalace se zavře, pokud v něm není
  // rozepsaný klíč; uložené klíče v průvodci chatu už budou.
  if (process.env.ZDARMA_WIZARD === '1' && !wizardOpened) openWizardIfNeeded('(zkouška okna, test/app-wizard.js)');
  else if (wizardOpened && win && !win.isDestroyed()) {
    const typed = await win.webContents.executeJavaScript('[...document.querySelectorAll("input")].some((i) => i.type !== "checkbox" && i.value.trim())').catch(() => false);
    if (!typed) { logLine('[průvodce] okno chatu je připravené → průvodce pokračuje v něm'); win.close(); }
  }
  startPublicTier();
  startWebBridge().catch((e) => logLine('[most] start selhal', e.message));
  if (DEV_DIR) {
    const tick = async () => { try { devPending = await devUpdate.poll(DEV_DIR, { log: logLine }); } catch (e) { logLine('[dev] kontrola selhala', e.message); } };
    const every = Number(process.env.CZEK_DEV_POLL_MS) || 10 * 60e3;
    setTimeout(tick, Math.min(60e3, every));
    setInterval(tick, every);
  }
  // Staré rozbalené kopie přenosné verze v %TEMP% (0,7 GB každá) – jen u zabaleného exe, chvíli po startu.
  if (app.isPackaged && process.env.PORTABLE_EXECUTABLE_FILE) {
    setTimeout(() => {
      try {
        const cl = require('./cleanup');
        const r = cl.cleanStaleUnpacks();
        if (r.removed.length) logLine('[cleanup] smazány staré rozbalené kopie', r.removed.join(', '), `${Math.round(r.bytes / 1048576)} MB`);
        const sl = cl.cleanStaleSnapshotLocks();
        if (sl.removed.length) logLine('[cleanup] smazány osiřelé git index.lock ve snapshotech OpenCode:', sl.removed.length);
      } catch (e) { logLine('[cleanup] chyba', e.message); }
    }, 30000);
  }
  setTimeout(() => { require('./cleanup').cleanBrowserProfiles().then((r) => { if (r.removed.length) logLine('[cleanup] smazány staré profily skrytého prohlížeče:', r.removed.length); }, () => {}); }, 60000).unref?.();
  // Diagnostika: otevřít okna tak, jak to dělá menu okna OpenCode (jen se ZDARMA_DEBUG_OPEN).
  if (process.env.ZDARMA_DEBUG_OPEN) {
    setTimeout(() => { logLine('[debug] open', process.env.ZDARMA_DEBUG_OPEN); if (/skills/.test(process.env.ZDARMA_DEBUG_OPEN)) openSkillsWindow(); if (/settings/.test(process.env.ZDARMA_DEBUG_OPEN)) openZdarma('settings');
      // „wizardmenu“: klik na položku Průvodce klíči v menu okna OpenCode (přesně jako uživatel)
      if (/wizardmenu/.test(process.env.ZDARMA_DEBUG_OPEN)) {
        // 1. klik, 2. klik s otevřeným průvodcem, 3. klik po jeho zavření (zavírá test)
        const click = (n) => { const it = ocWin && !ocWin.isDestroyed() && opencodeMenu().items[0].submenu.items.find((i) => i.label === I18N.t('menu.wizard')); logLine(`[debug] menu průvodce ${n}`, it ? it.label : 'okno OpenCode není'); if (it) it.click(); };
        click(1); setTimeout(() => click(2), 6000); setTimeout(() => click(3), 14000);
      }
    }, Number(process.env.ZDARMA_DEBUG_OPEN_MS) || 4000);
  }
});
app.on('window-all-closed', () => { if (!HEADLESS) finishApp('všechna okna zavřená'); });
let finishing = false;
function finishApp(why) {
  if (finishing) return; finishing = true;
  logLine(`[app] ${why} → konec`);
  for (const c of running.values()) c.abort();
  // report jen když v tomhle běhu byl model; writeSelfReport nehází, takže quit vždy proběhne
  const quit = () => app.quit();
  // poslední souhrn volání na veřejný tierlist (max 4 s, nehází), pak report a konec
  const last = (async () => { if (omni?.ready && publicTier.sharing()) { try { publicTier.ingest(await omni.api('GET', '/api/usage/call-logs?limit=300')); } catch {} await publicTier.flush(4000); } })().catch(() => {});
  if (sawModelActivity) last.then(() => writeSelfReport('zavření')).then(quit, quit);
  else last.then(quit, quit);
}
