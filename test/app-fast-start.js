'use strict';
// CELÁ appka: rychlý start. 1. spuštění čistého profilu (naplní katalog a klíč), 2. start s rychlým startem a hned
// skutečný dotaz na model, 3. start bez něj (fastStart: false) pro srovnání.
//   OPENCODE_BIN=<opencode> ZDARMA_OMNIROUTE_ROOT=<…/node_modules/omniroute> node test/app-fast-start.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const cdp = require('./app-cdp');

const root = path.join(__dirname, '..');
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-fast-')));
const x = (n) => { const d = path.join(base, n); fs.mkdirSync(d, { recursive: true }); return d; };
const ud = x('userdata');
const project = x('projekt');
// každý start vlastní porty: po taskkill na Windows drží port mrtvá zásuvka
let CDP = Number(process.env.FAST_CDP_PORT) || require('./app-replica').ownPort(39480);
let OC_PORT = Number(process.env.FAST_OC_PORT) || 4480;
let OC = '';
const settingsFile = path.join(ud, 'settings.json');
fs.writeFileSync(settingsFile, JSON.stringify({ router: 'omniroute', lang: 'cs', providers: {}, wizardDone: true, proxyPort: 4391 }));
const env = { ...process.env, ZDARMA_USER_DATA: ud, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'),
  ZDARMA_HIDDEN: '1', CZEK_RACE_PORT: String(Number(process.env.FAST_RACE_PORT) || 20339), CZEK_NO_AUTO_UPDATE: '1', CZEK_KEYS_FILE: path.join(base, 'keys.json') };
delete env.OPENCODE_CONFIG_DIR;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const logText = () => { try { return fs.readdirSync(path.join(ud, 'logs')).filter((f) => /^\d{4}-\d\d-\d\d\.jsonl$/.test(f)).map((f) => fs.readFileSync(path.join(ud, 'logs', f), 'utf8')).join(''); } catch { return ''; } };
const count = (s) => logText().split(s).length - 1;
const READY = 'běží na http://127.0.0.1:';

async function start(label, body) {
  CDP += 3; OC_PORT += 3;
  OC = `127.0.0.1:${OC_PORT}`;
  env.ZDARMA_OC_PORT = String(OC_PORT);
  const t0 = Date.now();
  const child = spawn(require('electron'), require('./electron-args').srcArgs(['.', '--password-store=basic', `--remote-debugging-port=${CDP}`]), { cwd: root, env, stdio: 'ignore' });
  try {
    let ok = false;
    for (let i = 0; i < 600 && !ok; i++) { await wait(500); ok = await cdp.evaluate(CDP, OC, '!!window.__czekOpenSettings && !!document.querySelector("[data-czek-profile]")').catch(() => false); }
    assert.ok(ok, label + ': okno OpenCode se neobjevilo');
    const windowS = (Date.now() - t0) / 1000;
    console.log(`${label}: okno za ${windowS.toFixed(1)} s`);
    return { windowS, ...(await body(t0)) };
  } finally {
    try { execFileSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' }); } catch { child.kill(); }
    await wait(5000);
  }
}

async function ask() {
  const q = `directory=${encodeURIComponent(project)}`;
  const post = async (p, b) => { const r = await fetch(`http://${OC}${p}?${q}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b), signal: AbortSignal.timeout(180000) }); if (!r.ok) throw new Error(`${p}: ${r.status} ${(await r.text()).slice(0, 600)}`); return r.json(); };
  const s = await post('/session', { title: 'rychlý start' });
  const m = await post(`/session/${s.id}/message`, { model: { providerID: 'opencode-omniroute', modelID: 'zdarma-max' }, parts: [{ type: 'text', text: 'Odpověz jedním slovem: ahoj' }] });
  const say = (x) => (x.parts || []).filter((p) => p.type === 'text').map((p) => p.text).join('').trim(), t0 = Date.now(); let text = say(m), all = [m];
  // Vede volný model přímo v OpenCode. Když má po limitu, hlídač odpověď přeruší a pokračuje jiným modelem v další zprávě: uživatel vidí celý chat, tak se čeká jako on.
  while (!text && Date.now() - t0 < 120000) { await wait(1500); all = (await (await fetch(`http://${OC}/session/${s.id}/message?${q}`)).json()).filter((x) => x.info.role === 'assistant'); text = all.map(say).filter(Boolean).pop() || ''; }
  if (all.length > 1) console.log(`  odpověď až z další zprávy za ${Math.round((Date.now() - t0) / 1000)} s: ${all.map((x) => `${x.info.providerID}/${x.info.modelID}${x.info.error ? ' ' + x.info.error.name : ''}`).join(' → ')}`);
  assert.ok(text, 'model neodpověděl: ' + JSON.stringify(all.map((x) => x.info.error || [x.info.modelID, x.parts.map((p) => p.type)])).slice(0, 600) + ' | ' + logText().split('\n').filter((l) => /zen|limit|vyčerp/i.test(l)).slice(-4).join(' ').slice(0, 900));
  return text;
}

(async () => {
  await start('1. spuštění (čistý profil)', async () => {
    for (let i = 0; i < 600 && !(count(READY) && fs.existsSync(path.join(ud, 'omniroute', 'zdarma-opencode.key'))); i++) await wait(1000);
    assert.ok(count(READY), 'OmniRoute nenaběhl');
    await wait(45000); // sync combo a katalog pluginu na disk
    return {};
  });
  const ready1 = count(READY);
  const fast = await start('rychlý start', async (t0) => {
    const warmAtWindow = count(READY) === ready1;
    const text = await ask();
    const answerS = (Date.now() - t0) / 1000;
    const warmAtAnswer = count(READY) === ready1;
    console.log(`rychlý start: odpověď „${text.slice(0, 60)}“ za ${answerS.toFixed(1)} s od spuštění (OmniRoute při otevření okna ${warmAtWindow ? 'ještě neběžel' : 'už běžel'}, při odpovědi ${warmAtAnswer ? 'ještě neběžel' : 'už běžel'})`);
    for (let i = 0; i < 180 && count(READY) === ready1; i++) await wait(1000);
    assert.ok(count(READY) > ready1, 'OmniRoute na pozadí nenaběhl');
    await wait(15000);
    const after = await ask();
    console.log(`po naběhnutí OmniRoute: odpověď „${after.slice(0, 60)}“`);
    return { answerS };
  });
  assert.ok(count('rychlý start: okno hned'), 'rychlý start se nepoužil');
  fs.writeFileSync(settingsFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(settingsFile, 'utf8')), fastStart: false }));
  const slow = await start('bez rychlého startu', async (t0) => {
    await ask();
    return { answerS: (Date.now() - t0) / 1000 };
  });
  console.log(`okno: ${slow.windowS.toFixed(1)} s → ${fast.windowS.toFixed(1)} s · první odpověď: ${slow.answerS.toFixed(1)} s → ${fast.answerS.toFixed(1)} s`);
  console.log('app-fast-start OK');
})().catch((e) => { console.error(e.message || e); console.log(logText().split('\n').filter((l) => /\[start\]|\[omniroute\].*(běží|selhal)|\[boot\]|\[závod\]/.test(l)).slice(-15).map((l) => l.slice(0, 220)).join('\n')); process.exit(1); });
