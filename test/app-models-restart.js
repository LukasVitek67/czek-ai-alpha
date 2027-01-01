// Celá appka na kopii stavu uživatele, dva starty po sobě:
//  1) OmniRoute pro plugin odpovídá → výběr modelu má modely, plugin si uloží diskovou cache katalogu;
//  2) appka zavřená a spuštěná znovu, OmniRoute pro plugin celou dobu NEODPOVÍDÁ (503).
// Do 0.15.7 czek-ai diskovou cache při každém startu mazala → 2. start bez modelů („No model results“).
// Teď musí výběr ukázat modely z cache hned.  node test/app-models-restart.js  (~6 min, port 4096)
// FAKE_CACHE_ONLY=1 (IT 87, focus #1 soudu IT 86): fakeOmni profil + deterministický katalog (makeReplica
// seedCatalog – custom provider fake-a/b/c přes lokální server, vestavěné providery vypnuté) → 0 reálných
// poskytovatelů/volání a stejný počet položek výběru v každém běhu (naopak reálná replika: počet kolísá
// podle zdraví providerů, IT 64: 76–90 položek).
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { makeReplica, launch, killTree } = require('./app-replica');
const cdp = require('./app-cdp');

// 4096 = stejný původ webu jako u uživatele; drží-li ho jeho běžící appka, test si vezme volný port a nemluví s ní
const OC_PORT = Number(process.env.REPLICA_OC_PORT) || require('./app-replica').freePort(4096);
// FAKE_CACHE_ONLY=1 (IT 88): fakeOmni profil + seedCatalog → deterministický katalog fake-a/b/c,
// 0 reálných volání, stejný počet položek výběru v 1. i 2. startu (reálná replika: drift podle zdraví providerů, IT 64).
const FAKE = !!process.env.FAKE_CACHE_ONLY;
const b64 = (d) => Buffer.from(d).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// sonda výběru modelu je sdílená v test/picker-js.js (IT 46 dluh: dřív doslova duplikovaná tady a v app-models.js)
const { PICKER_JS } = require('./picker-js');

// IT 94: cíl = race proxy závodu z logu („[závod] proxy <url>“), ne OmniRoute přímo – main.js:1301 dává
// pluginu raceUrl před omni.url, test reconstructuje produkční topologii (plugin → race proxy → OmniRoute);
// proxy testu už jen řídí 503. Fallback OmniRoute = přesně jako main.js, když raceUrl null.
function proxyServer(getTarget) {
  const st = { mode: 'up', down: 0, up: 0, targets: {} };
  const srv = http.createServer((req, res) => {
    const target = getTarget();
    if (st.mode === 'down' || !target) { st.down++; res.writeHead(503); res.end('{"error":{"message":"starting"}}'); return; }
    st.up++;
    st.targets[target] = (st.targets[target] || 0) + 1;
    const u = new URL(req.url, target);
    const up = http.request(u, { method: req.method, headers: { ...req.headers, host: u.host } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on('error', () => { try { res.writeHead(502); res.end(); } catch {} });
    req.pipe(up);
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ st, srv, url: `http://127.0.0.1:${srv.address().port}` })));
}

// Kdo poslouchá na portu (Linux: ss -tlnp) – pro vyloučení/potvrzení fd-dědictví CDP portu mezi běhy (IT 25 dluh):
// po killTree musí port být volný, jinak se druhý Electron na CDP nepřipojí a test mluví se starým procesem.
function portHolder(port) {
  try {
    const out = require('child_process').execFileSync('ss', ['-tlnp'], { encoding: 'utf8' });
    const line = out.split('\n').find((l) => new RegExp(`:${port}\\b`).test(l));
    return line ? line.trim().slice(0, 160) : 'volno';
  } catch { return '?'; }
}

const tail = (f, n) => { try { return fs.readFileSync(f, 'utf8').split('\n').slice(-n).join('\n'); } catch { return '(chyba čtení)'; } };

// Evidence v momentě hanga/chyby/chybějícího tlačítka (IT 26): kdo drží porty, jsou CDP cíle živé, jak vypadá
// renderer (screenshot + výpis tlačítek/DOM), co píše main proces (stdout do app-replica launch opts.log)
// a co zdarma.log. Spouští se prvním anomálním výběrem (err OR bez tlačítka modelu).
async function diagnose(rep, child, tag) {
  const d = [`--- DIAG ${tag} ---`];
  d.push(`CDP port ${rep.cdpPort}: ${portHolder(rep.cdpPort)}`);
  d.push(`OC port ${OC_PORT}: ${portHolder(OC_PORT)}`);
  d.push(`child alive: ${child.exitCode === null && child.signalCode === null} (pid ${child.pid})`);
  try {
    const ts = await cdp.targets(rep.cdpPort);
    d.push(`CDP targets: ${ts.map((t) => t.type + ' ' + String(t.url || '').slice(0, 90)).join(' | ') || '(žádné)'}`);
  } catch (e) { d.push('CDP targets: chyba ' + e.message); }
  try {
    await cdp.shot(rep.cdpPort, `127.0.0.1:${OC_PORT}`, path.join(rep.base, `diag-${tag}.png`), 8000);
    d.push(`screenshot: diag-${tag}.png`);
  } catch (e) { d.push(`screenshot: chyba ${e.message}`); }
  try {
    const dom = await cdp.evaluate(rep.cdpPort, `127.0.0.1:${OC_PORT}`, `(() => {
      const btns = [...document.querySelectorAll('button')].slice(0, 30).map(b => b.innerText.replace(/\\s+/g, ' ').slice(0, 50));
      return JSON.stringify({ dock: !!document.querySelector('[data-dock-surface]'), form: !!document.querySelector('form'),
        nButtons: document.querySelectorAll('button').length, buttons: btns,
        body: document.body ? document.body.innerText.replace(/\\s+/g, ' ').slice(0, 400) : '(no body)' });
    })()`);
    d.push('DOM: ' + dom);
  } catch (e) { d.push('DOM: chyba ' + e.message); }
  d.push(`app log stdout/stderr (posledních 25):\n${tail(child.logPath, 25)}`);
  d.push(`zdarma.log (posledních 15):\n${tail(path.join(rep.ud, 'zdarma.log'), 15)}`);
  // úplný log appky (CZEK_FULL_LOG=1): konsole rendereru, navigace, guard — kde uvidíš, proč SPA nenaskočila
  try {
    const logDir = path.join(rep.ud, 'logs');
    const files = fs.readdirSync(logDir).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(logDir, f));
    d.push(`logs/: ${fs.readdirSync(logDir).join(', ') || '(prázdno)'}`);
    if (files.length) {
      const newest = files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
      const lines = tail(newest, 400).split('\n').filter((l) => /console|error|navigate|gone|fail/i.test(l)).slice(-25);
      d.push(`plný log ${path.basename(newest)} (řádky console/error/navigate, posledních 25):\n${lines.map((l) => l.slice(0, 300)).join('\n') || '(žádné)'}`);
    }
  } catch (e) { d.push('plný log: chyba ' + e.message); }
  return d.join('\n');
}

async function run(rep, label, maxS, logName, postRenderS) {
  const t0 = Date.now();
  const s = () => Math.round((Date.now() - t0) / 1000);
  const child = launch(rep, undefined, { log: logName });
  const out = { label, firstOk: 0, emptySeen: 0, emptySeenPost: 0, postRenderS: postRenderS || 0, lines: [] };
  try {
    let ocAt = 0;
    for (let i = 0; i < 300 && !ocAt; i++) { if (await cdp.page(rep.cdpPort, `127.0.0.1:${OC_PORT}`)) ocAt = s(); else await wait(1000); }
    assert.ok(ocAt, label + ': OpenCode window did not appear');
    let last;
    if (FAKE) {
      // fakeOmni profil nemá žádné relace → novou vytvoříme v dočasném projektu (lastCwd = rep.work)
      last = await (await fetch(`http://127.0.0.1:${OC_PORT}/session?directory=${encodeURIComponent(rep.work)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json();
      assert.ok(last && last.id, label + ': POST /session nevytvořil relaci');
    } else {
      const sessions = await (await fetch(`http://127.0.0.1:${OC_PORT}/session`)).json();
      last = sessions.sort((a, b) => b.time.updated - a.time.updated)[0];
    }
    assert.ok(last, label + ': žádná relace k otevření');
    await cdp.evaluate(rep.cdpPort, `127.0.0.1:${OC_PORT}`, `location.href = '/${b64(last.directory || rep.work)}/session/${last.id}'; 1`);
    out.lines.push(`${label} ${s()} s: okno (${ocAt} s), relace otevřena`);
    let diagDone = false;
    let postDeadline = 0; // >0 = po firstOk ještě sledujeme pickér (otráva cache může přijít až po prvním vykreslení, IT 58)
    while (s() < maxS) {
      await wait(5000);
      let pick;
      try { pick = await cdp.evaluate(rep.cdpPort, `127.0.0.1:${OC_PORT}`, PICKER_JS); } catch (e) { pick = { err: e.message }; }
      const ok = !!(pick && pick.button && !pick.empty && pick.items > 0);
      const isEmpty = !!(pick && (pick.empty || !pick.button));
      if (isEmpty) { if (postDeadline) out.emptySeenPost++; else out.emptySeen++; }
      out.lines.push(`${label} ${s()} s: výběr ${pick?.err ? 'chyba: ' + String(pick.err).slice(0, 120) : !pick?.button ? 'bez tlačítka modelu' : pick.empty ? 'PRÁZDNÝ' : pick.items + ' položek'}${postDeadline ? ' [po-firstOk]' : ''}`);
      if ((pick?.err || !pick?.button) && !diagDone && !postDeadline) { diagDone = true; const diag = await diagnose(rep, child, label.replace(/\W+/g, '-')); out.lines.push(diag); }
      if (ok && !out.firstOk) {
        out.firstOk = s();
        out.items = pick.items; // IT 88: počet položek výběru v prvním okamžiku (determinismus FAKE_CACHE_ONLY)
        if (postRenderS > 0) { postDeadline = s() + postRenderS; out.lines.push(`${label} ${s()} s: firstOk – sleduji pickér ještě ${postRenderS} s (otráva cache až po firstOk, IT 58)`); }
      }
      if (out.firstOk && (!postDeadline || s() >= postDeadline)) {
        // plugin ukládá seznam modelů až 10–15 s po otevření okna; ukončit appku dřív by zkoušelo jen vypnutí hned po prvním startu
        if (/^1\./.test(label)) { const dir = path.join(rep.base, 'data', 'opencode', 'plugins'), t = Date.now(), have = () => { try { return fs.readdirSync(dir).some((f) => /^omniroute-.*\.json$/.test(f)); } catch { return false; } }; while (!have() && Date.now() - t < 60000) await wait(500); out.lines.push(`${label} ${s()} s: seznam modelů uložený ${have() ? Math.round((Date.now() - t) / 1000) + ' s po zobrazení modelů' : 'NENÍ ani po 60 s'}`); }
        break;
      }
    }
  } finally {
    killTree(child);
    await wait(4000);
    out.afterKill = `po killTree: CDP ${portHolder(rep.cdpPort)} | OC ${portHolder(OC_PORT)}`;
    out.lines.push(`${label} ${s()} s: ${out.afterKill}`);
  }
  return out;
}

(async () => {
  // IT 88: FAKE_CACHE_ONLY = fakeOmni + seedCatalog; lastCwd = dočasný projekt (ocCwd() appky, deterministicky)
  const work = FAKE ? fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-restart-proj-'))) : undefined;
  const rep = makeReplica(FAKE ? { ocPort: OC_PORT, fakeOmni: true, seedCatalog: true, lastCwd: work } : { ocPort: OC_PORT });
  rep.work = work;
  rep.env.CZEK_FULL_LOG = '1'; // renderer console + navigace vždy do <ud>/logs → DIAG je uvidí (IT 26)
  let omniUrl = '';
  const readOmni = () => {
    try { omniUrl = /OmniRoute [\d.]+ běží na (http:\/\/127\.0\.0\.1:\d+)/g.exec(fs.readFileSync(path.join(rep.ud, 'zdarma.log'), 'utf8').split('[app] start').pop())[1]; } catch {}
    return omniUrl;
  };
  // IT 94: adresa race proxy z logu appky (race.listen vrací skutečný port – při obsazeném 20139 padá na
  // libovolný, proto čtení z logu, ne hardcode); poslední výskyt = aktuální start
  const readRace = () => {
    try {
      const all = fs.readFileSync(path.join(rep.ud, 'zdarma.log'), 'utf8').match(/\[závod\] proxy (http:\/\/127\.0\.0\.1:\d+)/g);
      return all && all.length ? all[all.length - 1].replace('[závod] proxy ', '') : '';
    } catch { return ''; }
  };
  const readTarget = () => readRace() || readOmni();
  const proxy = await proxyServer(readTarget);
  rep.env.ZDARMA_TEST_PLUGIN_URL = proxy.url;
  try {
    const a = await run(rep, '1. start', 300, 'app-1.log', 0);
    const snap = path.join(rep.base, 'data', 'opencode', 'plugins');
    const files = fs.existsSync(snap) ? fs.readdirSync(snap) : [];
    if (!files.some((f) => /^omniroute-/.test(f))) console.log('uložené seznamy v profilu:', fs.readdirSync(rep.base, { recursive: true }).filter((f) => /omniroute-[^/\\]*\.json$/.test(f) && !/node_modules/.test(f)).join(', ') || 'žádné', '| dotazy pluginu', JSON.stringify(proxy.st));
    proxy.st.mode = 'down';
    const b = await run(rep, '2. start (OmniRoute pro plugin nedostupný)', 240, 'app-2.log', Number(process.env.RESTART_POSTRENDER_S || 0));
    console.log([...a.lines, `--- disková cache pluginu po 1. startu: ${files.join(', ') || '(nic)'}`, ...b.lines].join('\n'));
    assert.ok(a.firstOk, '1st start never showed models');
    assert.ok(files.some((f) => /^omniroute-/.test(f)), 'plugin disk cache was not kept after the 1st start');
    // IT 45 (focus soudu): dřív „disk cache fallback missing" – LŽIVÉ, disková cache funguje (plugin z ní
    // warm-startuje ~1020 modelů, viz fulllog „plugin warm startup" + assert výše, že cache soubor zůstal).
    // Skutečné selhání: 2. start UI zůstane prázdná skořápka (isLoading visí, picker se nikdy nevyrenderuje).
    assert.ok(b.firstOk, '2nd start with OmniRoute unreachable: model picker never rendered (empty-shell UI, page stuck loading) — plugin disk cache WAS kept and warm-starts from it (assert above), so this is a UI/load failure, not a missing cache');
    if (FAKE) {
      // IT 88: determinismus – stejný počet položek v 1. i 2. startu. Větná evidence „0 reálných volání":
      // vestavěné providery jsou vypnuté (fakeOmni) → reálny poskytovatel není v registru; fake endpoint
      // dostane jen lokální probe/sync volání, omezený počet → nic nezacyklilo.
      assert.ok(a.items > 0 && b.items > 0 && a.items === b.items, `FAKE_CACHE_ONLY: počet položek se liší 1. start (${a.items}) vs 2. start (${b.items}) – katalog není deterministický`);
      const c = rep.catalog ? rep.catalog.calls : null;
      assert.ok(c && c.chat <= 6 && c.models <= 6, `FAKE_CACHE_ONLY: fake endpoint volán víc než probe/sync (models=${c ? c.models : '?'}, chat=${c ? c.chat : '?'})`);
      console.log(`FAKE deterministický: ${a.items} položek (1. start) = ${b.items} (2. start); fake endpoint: models=${c.models}, chat=${c.chat} (jen probe/sync), reální poskytovatelé vypnuti`);
    }
    console.log(`app-models-restart OK (2. start bez OmniRoute: modely ve výběru z diskové cache, ${b.emptySeen}× prázdný${b.postRenderS ? `, po firstOk (${b.postRenderS} s): ${b.emptySeenPost}× prázdný` : ''})`);
    // IT 94: důkaz trasy – „up" dotazy šly na race proxy závodu (cíl z logu), ne na OmniRoute přímo
    console.log(`--- proxy: ${proxy.st.down}× 503 (down režim), ${proxy.st.up}× přeposláno, cíle ${JSON.stringify(proxy.st.targets)}`);
  } finally {
    proxy.srv.close();
    if (rep.catalog) rep.catalog.close(); // IT 88: fake katalogový server
    // REPLICA_DIAG_DIR: uchovat diagnózy (screenshoty, stdout appky) i po smazání dočasného profilu
    const diagDir = process.env.REPLICA_DIAG_DIR;
    if (diagDir) {
      try {
        fs.mkdirSync(diagDir, { recursive: true });
        for (const f of fs.readdirSync(rep.base)) {
          if (/^(diag-.+\.png|app-\d\.log)$/.test(f)) fs.copyFileSync(path.join(rep.base, f), path.join(diagDir, f));
        }
        // plný log appky (console rendereru, navigace) jako surový evidence podklad (IT 26/27)
        const logSrc = path.join(rep.ud, 'logs');
        for (const f of fs.existsSync(logSrc) ? fs.readdirSync(logSrc) : []) {
          const p = path.join(logSrc, f);
          try { if (f.endsWith('.jsonl') && fs.statSync(p).size < 2 * 1024 * 1024) fs.copyFileSync(p, path.join(diagDir, 'fulllog-' + f)); } catch {}
        }
      } catch {}
    }
    setTimeout(() => { try { fs.rmSync(rep.base, { recursive: true, force: true }); } catch {}; if (work) try { fs.rmSync(work, { recursive: true, force: true }); } catch {} }, 3000);
  }
})().catch((e) => { console.error(e.message || e); process.exitCode = 1; });
