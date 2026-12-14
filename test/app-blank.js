// CELÁ appka: prázdné okno OpenCode (uživatel 27. 11.: „neloaduje ui“ – po probuzení PC zůstal web bílý). Obsah stránky
// vyprázdníme → po 12 s stav „OpenCode se načítá…“ s tlačítky; „Načíst znovu“ vrátí obsah; bez zásahu sama obnova po ~20 s (od IT 98 hlídač; dřív renderácké auto v 45 s);
// „Restartovat OpenCode“ restartuje server (nový proces) a okno se načte. Skrytě, dočasný profil, vlastní porty.
//   OPENCODE_BIN=<opencode> node test/app-blank.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const cdp = require('./app-cdp');

const CDP = 9379, OC_PORT = 4469;
const FAKE = !!process.env.FAKE_CACHE_ONLY; // IT 92: fakeOmni + seedCatalog (app-replica) → 0 reálných volání na modely
const root = path.join(__dirname, '..');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-blank-'));
const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
let ud = x('userdata'); const proj = x('proj');
let rep = null, work = null; // IT 92: FAKE_CACHE_ONLY → makeReplica(fakeOmni) nahradí ručně sestavený profil
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ router: 'zdarma', lang: 'cs', providers: {}, wizardDone: true, lastCwd: proj }));
let env = { ...process.env, ZDARMA_USER_DATA: ud, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'), ZDARMA_OC_PORT: String(OC_PORT), ZDARMA_BRIDGE_PORT: '4470', ZDARMA_HIDDEN: '1' };
delete env.OPENCODE_CONFIG_DIR;
const P = `127.0.0.1:${OC_PORT}`;
const ev = (js) => Promise.race([cdp.evaluate(CDP, P, js), wait(6000).then(() => null)]).catch(() => null);
const readLog = () => { const p = path.join(ud, 'zdarma.log'); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : ''; };
// PID serveru OpenCode na portu OC_PORT: Windows přes CIM (opencode.exe), Linux/macOS přes pgrep (příkazová řádka obsahuje
// `serve --port <OC_PORT>`). Dřív jen PowerShell → na Linuxu prázdný PID, restart nešel poznat (6. 12.).
const ocPid = () => {
  if (process.platform !== 'win32') { try { return execFileSync('pgrep', ['-f', `serve --port ${OC_PORT}`], { encoding: 'utf8' }).trim().split('\n')[0] || ''; } catch { return ''; } }
  return (() => { try { return execFileSync('powershell.exe', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "Name='opencode.exe'" | Where-Object { $_.CommandLine -like '*--port ${OC_PORT}*' } | Select-Object -First 1).ProcessId`], { encoding: 'utf8' }).trim(); } catch { return ''; } })();
};
// viditelný obsah OpenCode (bez prvků czek-ai); skryté okno testu se nerozkresluje → checkVisibility místo innerText
const blankState = () => ev(`({ text: [...document.querySelectorAll('body *')].filter((e) => e.childElementCount === 0 && !e.closest('[data-czek-video],[data-czek-teacher],[data-czek-blank],noscript,script,style') && e.checkVisibility({ checkVisibilityCSS: true })).reduce((a, e) => a + (e.textContent || '').trim().length, 0), card: document.querySelector('[data-czek-blank] .cb-title')?.textContent || null })`);
// „bílá stránka“: obsah OpenCode skrýt (mazání by OpenCode hned vykreslil znovu); prvky czek-ai nechat
// opakovaně (OpenCode si kořen vykresluje znovu); nové načtení stránky interval zruší
const emptyPage = () => ev(`(() => { const s = document.createElement('style'); s.textContent = 'body > *:not([data-czek-video]):not([data-czek-teacher]):not([data-czek-upgrade]):not([data-czek-blank]):not(script):not(style):not(noscript){display:none!important}'; document.head.append(s); return document.body.innerText.length; })()`);

(async () => {
  if (FAKE) {
    // IT 92 (focus #1 IT 88/89/90/91): fakeOmni vypne všechny vestavěné providery + seedCatalog naplní katalog
    // z falešného lokálního HTTP serveru → 0 reálných volání na modely. Sémantiku profilu app-blank
    // (router/lang/wizardDone + lastCwd) patchneme zpět do rep.settings.json.
    const { makeReplica } = require('./app-replica');
    work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-blank-proj-')));
    rep = makeReplica({ ocPort: OC_PORT, cdpPort: CDP, fakeOmni: true, seedCatalog: true, lastCwd: work });
    rep.env.ZDARMA_BRIDGE_PORT = '4470'; // makeReplica ho nemá; app-blank jej používá (bridge port)
    const stPath = path.join(rep.ud, 'settings.json');
    const st = JSON.parse(fs.readFileSync(stPath, 'utf8'));
    // IT 92: router MUSÍ být 'omniroute' – 'zdarma' vypne OmniRoute (main.js:483 `router === 'zdarma' → null`)
    // → fake katalog se nesynchronizuje → picker=0 → větev hlídače „bez výběru" (60 s) přeruší fázi 2 dřív než
    // renderácké auto (45 s) (PO#1 IT 92: exit 1, restart mazal injectnuté emptyPage v ~15 s fáze 2).
    st.router = 'omniroute'; st.lang = 'cs'; st.wizardDone = true;
    fs.writeFileSync(stPath, JSON.stringify(st));
    ud = rep.ud; env = rep.env;
  }
  const app = spawn(require('electron'), require('./electron-args').srcArgs(['.', '--password-store=basic', `--remote-debugging-port=${CDP}`]), { cwd: root, env, stdio: 'ignore', detached: process.platform !== 'win32' });
  try {
    let st = null;
    for (let i = 0; i < 180; i++) { await wait(1000); st = await blankState(); if (st?.text > 20) break; }
    assert.ok(st?.text > 20, 'okno OpenCode s obsahem');
    // po startu czek-ai okno ještě přepíná rozvržení / otevírá projekt (přenačtení) → počkat, až se URL ustálí
    let lastUrl = '', stable = 0;
    for (let i = 0; i < 90 && stable < 12; i++) { await wait(1000); const u = await ev('location.href'); if (u && u === lastUrl) stable++; else { stable = 0; lastUrl = u; } }
    await wait(3000);
    // IT 93 (focus #2 soudu IT 92): homepage OpenCode nemá tlačítko výběru modelu (picker=0 navždy – IT 89:
    // „na homepage bez výběru navždy") → hlídač „bez výběru" (60 s, main.js) počítá od startu appky a v fázi 2
    // by obnovil dřív než renderácké auto (45 s); jeho log line („stránka bez výběru modelu N s") TRIGGER
    // fáze 2 nesedí → exit 1 (všech 4 runů IT 92). V FAKE režimu proto založíme relaci přes API serveru a
    // navigujeme okno na stránku relace, kde pickér je (vzor runner-it89: POST /session?directory=… →
    // location.href=/<b64>/session/<id>) → pickér OK → hlídač „zdravá" → reset čítače → fáze 2 měří
    // renderácké auto (45 s); restart po neúspěšném reloadu z fáze 1 (escalace IT 32).
    if (FAKE) {
      const u = `http://127.0.0.1:${OC_PORT}`;
      const s = await (await fetch(u + '/session?directory=' + encodeURIComponent(work), { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json();
      if (!s || !s.id) throw new Error('FAKE: relace se nevytvořila: ' + JSON.stringify(s).slice(0, 200));
      const b64 = Buffer.from(work, 'utf8').toString('base64url');
      await ev(`location.href = '/${b64}/session/${s.id}'; 1`);
      // pickér na stránce relace – stejný probe jako OC_PICKER_PROBE_JS v main.js (watchdog Health)
      let pickerOk = false;
      for (let i = 0; i < 30 && !pickerOk; i++) {
        await wait(1000);
        const p = await ev(`(() => { try { return [...document.querySelectorAll('button')].some((b) => /Tier ·|modelů|auto\\/|Select model|Flash|GLM|Default model|Big Pickle/i.test(b.innerText)) ? 1 : 0; } catch { return 0; } })()`);
        if (p === 1) pickerOk = true;
      }
      if (!pickerOk) {
        const btns = await ev(`[...document.querySelectorAll('button')].map((b) => (b.innerText || '').trim()).filter(Boolean).slice(0, 30)`);
        throw new Error('FAKE: pickér se na stránce relace neobjevil; tlačítka: ' + JSON.stringify(btns));
      }
      console.log('FAKE relace: stránka relace /session/' + s.id + ', pickér OK');
      await wait(3000); // healthy tick hlídače resetuje čítače dřív, než začne fáze 1
    }
    const pid1 = ocPid();
    if (process.env.PICKER_LABEL_TEST === '1') {
      assert.ok(FAKE && pid1, 'regression requires an isolated OpenCode process');
      const url = await ev('location.href');
      assert.strictEqual(await ev(`(() => {
        const innerText = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'innerText');
        Object.defineProperty(HTMLButtonElement.prototype, 'innerText', {
          configurable: true, get() { return 'Custom model'; }, set: innerText.set
        });
        window.__pickerWatchMarker = 'same-document';
        return document.querySelector('button').innerText;
      })()`), 'Custom model');
      for (let i = 0; i < 15; i++) {
        await wait(5000);
        assert.strictEqual(await ev('window.__pickerWatchMarker'), 'same-document', 'working page must not be reloaded');
      }
      assert.strictEqual(await ev('location.href'), url);
      assert.strictEqual(ocPid(), pid1, 'OpenCode server must keep the original PID');
      console.log('app-blank picker regression OK (75 s, same document and OpenCode PID)');
      return;
    }
    // 1) prázdná stránka → stav po 12 s → „Načíst znovu“
    console.log('vyprázdnění:', JSON.stringify(await emptyPage()), JSON.stringify(await blankState()), JSON.stringify(await ev('location.href')));
    for (let i = 0; i < 20 && !st?.card; i++) { await wait(1000); st = await blankState(); }
    console.log('stav:', JSON.stringify(st));
    if (!st?.card) console.log('podmínky:', JSON.stringify(await ev(`(() => { const pb = document.querySelector('[aria-label="Prompt"], form [contenteditable="true"]'); const OWN = 'script,style,noscript,[data-czek-blank],[data-czek-video],[data-czek-upgrade],[data-czek-teacher],dialog[data-czek-cpe]'; const parts = [...document.body.children].filter((c) => !c.matches(OWN)).map((c) => c.tagName + ':' + (c.innerText || '').replace(/\\s+/g, '').length); return { prompt: !!pb, promptVisible: !!(pb && pb.getClientRects().length), parts, body: document.body.innerText.replace(/\\s+/g, ' ').slice(0, 200), own: [...document.body.querySelectorAll(OWN)].map((o) => o.tagName + ':' + o.getClientRects().length + ':' + (o.innerText || '').replace(/\\s+/g, '').length), err: window.__czekErr || null }; })()`)));
    if (!st?.card) console.log('zbylo:', JSON.stringify(await ev(`[...document.body.children].map((c) => c.tagName + '.' + String(c.className).slice(0, 30) + [...c.attributes].filter((a) => a.name.startsWith('data-')).map((a) => '[' + a.name + ']').join('') + ' = ' + (c.innerText || '').slice(0, 60)).join(' || ')`)));
    assert.match(st?.card || '', /OpenCode se načítá… 1\d s/, 'stav po ~12 s');
    await wait(3000);
    const still = await blankState();
    assert.match(still?.card || '', /OpenCode se načítá… 1\d s/, 'stav zůstává (nebliká)');
    await ev(`[...document.querySelectorAll('[data-czek-blank] button')].find((b) => /Načíst znovu/.test(b.textContent)).click()`);
    for (let i = 0; i < 60; i++) { await wait(1000); st = await blankState(); if (st?.text > 20 && !st.card) break; }
    assert.ok(st?.text > 20 && !st.card, 'po „Načíst znovu“ obsah zpět');
    assert.match(readLog(), /uživatel: znovu načíst prázdné okno/);
    // IT 92: vyčkat, až hlídač (tick 5 s) vidí zdravý obsah → resetuje čítač „prázdná" (ocBlankSince), aby
    // fáze 2 měřila obnovu od nuly. Od IT 98 větev hlídače (~20 s) obnoví DŘÍV než renderácké auto (45 s) —
    // to je zamýšlené chování (cíl iterace); pauza jen zajišťuje, že čítač fáze 2 začíná po zdraví z fáze 1.
    await wait(10000);
    // 2) bez zásahu → automatická obnova. Od IT 98 vidí probe hlavního procesu stránku stejně jako renderácké
    // empty() — vylučuje vlastní prvky czek-ai (blank karta ~194 znaků, tlačítko učitele 25 znaků) → větev
    // prázdná (práh 20 s, tick 5 s) stihne auto (45 s). PŘED run IT 98: auto v 46 s, hlídač resetovaný na
    // kartu (tick „zdravá text=194"). Od IT 32 (commit bdc726a) escaluje po neúspěšném reloadu na restart
    // serveru: fáze 1 klikla „Načíst znovu" (ocLastFix=reload) → v fázi 2 (do 10 min) escaluje na restart.
    // Trigger matchuje linii hlídače („prázdné okno → hlídač stránky: prázdná N s → …"); přijímáme obě akce.
    // IT 93: logLine dává při frozen='' dvě mezery („45 s  →") → regex musí být \s* tolerantní, jinak
    // restart-escalace linie nesedí (run 1 IT 93: linie v logu v 45 s, TRIGGER přesto 90 s selhával).
    await emptyPage();
    const t0 = Date.now();
    const TRIGGER = /prázdné okno → (hlídač stránky: )?prázdná \d+ s\s*→.*/; // IT 98: větev hlídače (~20 s); fallback stará auto větev (45 s), ať selhání měří obnovu, ne label
    for (let i = 0; i < 90; i++) { await wait(1000); if (TRIGGER.test(readLog())) break; }
    const line = (readLog().match(TRIGGER) || [''])[0];
    const auto = !!line;
    const secs = Number((line.match(/prázdná (\d+) s/) || [])[1] || 0); // IT 98: doba hlášená hlídačem (práh 20 s + tick 5 s → 20–25)
    const action = /restart serveru/.test(line) ? 'restart' : (/znovu načíst stránku/.test(line) ? 'reload' : '–');
    console.log(`automatická obnova: ${auto} (${Math.round((Date.now() - t0) / 1000)} s, hlášená doba: ${secs} s, akce: ${action})`);
    assert.ok(auto, 'automatická obnova (hlídač ~20 s po IT 98)');
    assert.ok(secs >= 20 && secs <= 30, `hlídač obnovil po ${secs} s (práh 20 s, tick 5 s)`);
    for (let i = 0; i < 60; i++) { await wait(1000); st = await blankState(); if (st?.text > 20) break; }
    assert.ok(st?.text > 20, 'obsah zpět po automatické obnově');
    // 3) „Restartovat OpenCode“ → nový proces serveru, okno s obsahem
    await emptyPage();
    for (let i = 0; i < 20 && !st?.card; i++) { await wait(1000); st = await blankState(); }
    await ev(`[...document.querySelectorAll('[data-czek-blank] button')].find((b) => /Restartovat OpenCode/.test(b.textContent)).click()`);
    let pid2 = '';
    for (let i = 0; i < 120; i++) { await wait(1000); st = await blankState(); pid2 = ocPid(); if (st?.text > 20 && pid2 && pid2 !== pid1) break; }
    console.log('server OpenCode:', pid1, '→', pid2);
    assert.ok(pid2 && pid2 !== pid1, 'server OpenCode restartovaný (nový proces)');
    assert.ok(st?.text > 20, 'po restartu obsah');
    const errs = readLog().split('\n').filter((l) => /nezachycen|TypeError|ReferenceError|preload-error/i.test(l));
    assert.deepStrictEqual(errs, [], 'žádné chyby');
    if (FAKE) {
      // IT 92: 0 reálných volání – logs/calls prázdný (test nevede konverzaci → žádný modelový dotaz); katalog
      // obsloužený z falešného endpointu (catalog.calls.models > 0 = výběr modelů z fake serveru, ne z reálného API).
      const callsDir = path.join(ud, 'logs', 'calls');
      const callFiles = fs.existsSync(callsDir) ? fs.readdirSync(callsDir) : [];
      assert.deepStrictEqual(callFiles, [], 'FAKE: logs/calls prázdný (0 reálných volání)');
      console.log('FAKE catalog.calls:', JSON.stringify(rep.catalog.calls), '| logs/calls souborů:', callFiles.length);
    }
    console.log('app-blank OK (stav po 12 s, Načíst znovu, automatická obnova po 45 s, restart OpenCode)');
  } finally {
    // ukončit appku i s podprocesy (OpenCode, OmniRoute): Windows taskkill /T, jinde kill skupiny procesů (spawn detached).
    // Dřív jen taskkill → na Linuxu Electron běžel dál a test visel do časového limitu (6. 12.).
    if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(app.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} }
    else { try { process.kill(-app.pid, 'SIGKILL'); } catch { try { app.kill('SIGKILL'); } catch {} } }
    setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} if (rep) { try { if (rep.catalog) rep.catalog.close(); } catch {} try { fs.rmSync(rep.base, { recursive: true, force: true }); } catch {} } if (work) { try { fs.rmSync(work, { recursive: true, force: true }); } catch {} } }, 3000);
  }
})().catch((e) => { console.error(e.message || e); process.exitCode = 1; });
