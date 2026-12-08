// Celá appka na kopii stavu uživatele, dva starty po sobě:
//  1) OmniRoute pro plugin odpovídá → výběr modelu má modely, plugin si uloží diskovou cache katalogu;
//  2) appka zavřená a spuštěná znovu, OmniRoute pro plugin celou dobu NEODPOVÍDÁ (503).
// Do 0.15.7 czek-ai diskovou cache při každém startu mazala → 2. start bez modelů („No model results“).
// Teď musí výběr ukázat modely z cache hned.  node test/app-models-restart.js  (~6 min, port 4096)
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { makeReplica, launch, killTree } = require('./app-replica');
const cdp = require('./app-cdp');

const OC_PORT = Number(process.env.REPLICA_OC_PORT) || 4096;
const b64 = (d) => Buffer.from(d).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// PICKER_JS sjednocený s test/app-models.js (IT 25): plain .click() v aktuálním OpenCode neotevře výběr a
// popup nemá li/option → starý selector vracel 0 položek, i když appka modely má (falešné selhání 1. startu).
const PICKER_JS = `(async () => {
  const btn = [...document.querySelectorAll('button')].find(b => /Tier ·|modelů|auto\\/|Select model|Flash|GLM|Default model|Big Pickle/i.test(b.innerText) && b.closest('[data-dock-surface], form'))
    || [...document.querySelectorAll('button')].find(b => /Tier ·|modelů|Select model/.test(b.innerText));
  if (!btn) return { button: null };
  for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) btn.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window })); // jen .click() výběr neotevře
  await new Promise(r => setTimeout(r, 1500));
  const pop = document.querySelector('[data-slot="model-selector-scroll"]') || document.querySelector('[role="dialog"]');
  const text = pop ? pop.innerText : '';
  const empty = /No model results/i.test(text);
  const items = pop ? Math.max(pop.querySelectorAll('[data-slot="list-item"], [role="option"], li').length, text.split('\\n').filter(l => /·|\\(/.test(l)).length) : 0; // popup v aktuální verzi nemá li/option, položky jsou řádky s „·“ nebo závorkou
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  document.activeElement && document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await new Promise(r => setTimeout(r, 400));
  return { button: btn.innerText.slice(0, 40), empty, items };
})()`;

function proxyServer(getTarget) {
  const st = { mode: 'up', down: 0, up: 0 };
  const srv = http.createServer((req, res) => {
    const target = getTarget();
    if (st.mode === 'down' || !target) { st.down++; res.writeHead(503); res.end('{"error":{"message":"starting"}}'); return; }
    st.up++;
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

async function run(rep, label, maxS, logName) {
  const t0 = Date.now();
  const s = () => Math.round((Date.now() - t0) / 1000);
  const child = launch(rep, undefined, { log: logName });
  const out = { label, firstOk: 0, emptySeen: 0, lines: [] };
  try {
    let ocAt = 0;
    for (let i = 0; i < 300 && !ocAt; i++) { if (await cdp.page(rep.cdpPort, `127.0.0.1:${OC_PORT}`)) ocAt = s(); else await wait(1000); }
    assert.ok(ocAt, label + ': OpenCode window did not appear');
    const sessions = await (await fetch(`http://127.0.0.1:${OC_PORT}/session`)).json();
    const last = sessions.sort((a, b) => b.time.updated - a.time.updated)[0];
    await cdp.evaluate(rep.cdpPort, `127.0.0.1:${OC_PORT}`, `location.href = '/${b64(last.directory)}/session/${last.id}'; 1`);
    out.lines.push(`${label} ${s()} s: okno (${ocAt} s), relace otevřena`);
    let diagDone = false;
    while (s() < maxS) {
      await wait(5000);
      let pick;
      try { pick = await cdp.evaluate(rep.cdpPort, `127.0.0.1:${OC_PORT}`, PICKER_JS); } catch (e) { pick = { err: e.message }; }
      const ok = !!(pick && pick.button && !pick.empty && pick.items > 0);
      if (pick && (pick.empty || !pick.button)) out.emptySeen++;
      out.lines.push(`${label} ${s()} s: výběr ${pick?.err ? 'chyba: ' + String(pick.err).slice(0, 120) : !pick?.button ? 'bez tlačítka modelu' : pick.empty ? 'PRÁZDNÝ' : pick.items + ' položek'}`);
      if ((pick?.err || !pick?.button) && !diagDone) { diagDone = true; const diag = await diagnose(rep, child, label.replace(/\W+/g, '-')); out.lines.push(diag); }
      if (ok) { out.firstOk = s(); break; }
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
  const rep = makeReplica({ ocPort: OC_PORT });
  rep.env.CZEK_FULL_LOG = '1'; // renderer console + navigace vždy do <ud>/logs → DIAG je uvidí (IT 26)
  let omniUrl = '';
  const readOmni = () => {
    try { omniUrl = /OmniRoute [\d.]+ běží na (http:\/\/127\.0\.0\.1:\d+)/g.exec(fs.readFileSync(path.join(rep.ud, 'zdarma.log'), 'utf8').split('[app] start').pop())[1]; } catch {}
    return omniUrl;
  };
  const proxy = await proxyServer(readOmni);
  rep.env.ZDARMA_TEST_PLUGIN_URL = proxy.url;
  try {
    const a = await run(rep, '1. start', 300, 'app-1.log');
    const snap = path.join(rep.base, 'data', 'opencode', 'plugins');
    const files = fs.existsSync(snap) ? fs.readdirSync(snap) : [];
    proxy.st.mode = 'down';
    const b = await run(rep, '2. start (OmniRoute pro plugin nedostupný)', 240, 'app-2.log');
    console.log([...a.lines, `--- disková cache pluginu po 1. startu: ${files.join(', ') || '(nic)'}`, ...b.lines].join('\n'));
    assert.ok(a.firstOk, '1st start never showed models');
    assert.ok(files.some((f) => /^omniroute-/.test(f)), 'plugin disk cache was not kept after the 1st start');
    assert.ok(b.firstOk, '2nd start with OmniRoute unreachable showed NO models (disk cache fallback missing)');
    console.log(`app-models-restart OK (2. start bez OmniRoute: modely ve výběru z diskové cache, ${b.emptySeen}× prázdný)`);
  } finally {
    proxy.srv.close();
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
    setTimeout(() => { try { fs.rmSync(rep.base, { recursive: true, force: true }); } catch {} }, 3000);
  }
})().catch((e) => { console.error(e.message || e); process.exitCode = 1; });
