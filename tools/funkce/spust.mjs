// Spustí testy z registru se vším, co který potřebuje, a výsledky rovnou zapíše (tools/funkce/vysledky.json, docs/FUNKCE.md).
// OPENCODE_BIN=<opencode> ZDARMA_OMNIROUTE_ROOT=<omniroute> [FIGCRAFT_WEB=<rozbalené>] node tools/funkce/spust.mjs [oblast A–M | test… | --chybi | --neproslo] [--soubezne 3]
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { spawn, execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
import { OBLASTI, POMOCNE } from './seznam.mjs';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..'), require = createRequire(import.meta.url), W = (s) => String(s || '').split(/\s+/).filter(Boolean);
const ELECTRON = new Set(['oc-header-chromium', 'html-render', 'design-html', 'browser-google']), LONG = { 'oc-length': 300, 'oc-promised': 400, 'oc-race': 300, 'oc-ralph': 300, 'omni-probe-gate-safety': 900, 'omni-probe-pause': 360, 'oc-review': 360, 'omni-probe-gate': 300, 'omni-probe-slowpass': 420, 'omni-probe-restart': 400, 'guard-webcheck': 300, 'browser-core': 240, 'installer-tools': 1200, 'app-klik': 2400, 'app-okna': 900, 'app-start-time': 900, 'app-fast-start': 600, 'figcraft': 200, 'strata-core-tests': 300 };
const CDP = ['BROWSER', 'DESIGN', 'DEVUPD', 'FAST', 'KLIK', 'OMNISTART', 'PRESETS', 'REPLICA', 'SETTINGS', 'SIDEBAR', 'SPLASH', 'STARTTIME', 'VAULT', 'WEBAIL', 'WIZ', 'WIZMENU'];
const args = process.argv.slice(2), ci = args.indexOf('--soubezne'), par = ci >= 0 ? +args.splice(ci, 2)[1] : 3;
const db = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/funkce/vysledky.json'), 'utf8')).testy, all = [...new Set(OBLASTI.flatMap(([, , l]) => l.flatMap((i) => W(i[2]))))].filter((t) => !POMOCNE.test(t));
let want = args.length ? [] : all; for (const a of args) { if (a === '--chybi') want.push(...all.filter((t) => !db[t])); else if (a === '--neproslo') want.push(...all.filter((t) => db[t] && !db[t].ok)); else if (/^[A-Z]$/.test(a)) want.push(...OBLASTI.filter(([x]) => x === a).flatMap(([, , l]) => l.flatMap((i) => W(i[2]))).filter((t) => !POMOCNE.test(t))); else want.push(a); }
want = [...new Set(want)]; const logs = path.join(os.tmpdir(), 'czek-funkce'); fs.mkdirSync(logs, { recursive: true });
const file = (t) => ['.js', '.mjs', '.cjs'].map((e) => path.join('test', t + e)).find((f) => fs.existsSync(path.join(ROOT, f)));
const port = () => new Promise((r) => { const s = require('net').createServer().listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => r(p)); }); });
async function run(t) {
  const f = file(t), log = path.join(logs, t + '.log'), out = fs.openSync(log, 'w'), t0 = Date.now(), env = { CZEK_GUARD_STRICT: '1', ...process.env, ...(t.startsWith('app-') ? { APP_EXE: process.env.APP_EXE || 'none' } : {}) };
  for (const c of CDP) env[c + '_CDP_PORT'] ||= String(await port()); // pevný port občas drží mrtvý proces
  for (const c of ['REPLICA', 'OMNISTART', 'DESIGN']) env[c + '_OC_PORT'] ||= String(await port()); // nekolidovat s běžící appkou na 4096
  if (!env.CZEK_TEST_KEYS) { for (const rel of ['../private/keys.json', '../../private/keys.json']) { const kp = path.resolve(ROOT, rel); if (fs.existsSync(kp)) { env.CZEK_TEST_KEYS = kp; break; } } }
  if (ELECTRON.has(t)) delete env.ELECTRON_RUN_AS_NODE; if (process.env.ZDARMA_OMNIROUTE_ROOT) env.OMNI_PLUGIN_DIR ||= path.join(process.env.ZDARMA_OMNIROUTE_ROOT, '@omniroute/opencode-plugin');
  const code = await new Promise((r) => { const c = spawn(ELECTRON.has(t) ? require('electron') : process.execPath, [f], { cwd: ROOT, env, stdio: ['ignore', out, out], windowsHide: true }); const k = setTimeout(() => { try { if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { stdio: 'ignore' }); else c.kill('SIGKILL'); } catch { /* už skončil */ } r(124); }, (LONG[t] || (t.startsWith('app-') ? 420 : 180)) * 1000); c.on('exit', (x) => { clearTimeout(k); r(x ?? 1); }); c.on('error', () => { clearTimeout(k); r(1); }); });
  fs.closeSync(out); const s = Math.round((Date.now() - t0) / 1000), line = `${code} ${s}s ${f.replace(/\\/g, '/')}`; fs.appendFileSync(path.join(logs, 'vysledky.txt'), line + '\n');
  const one = path.join(logs, t + '.res'); fs.writeFileSync(one, line); for (let i = 0; i < 4; i++) try { execFileSync(process.execPath, ['tools/funkce.mjs', 'testy', one], { cwd: ROOT, stdio: ['ignore', 'ignore', 'pipe'] }); break; } catch (e) { if (i === 3) console.log('výsledek se nezapsal: ' + String(e.stderr || e.message).slice(0, 200)); await new Promise((r) => setTimeout(r, 400)); } fs.rmSync(one, { force: true });
  const tail = fs.readFileSync(log, 'utf8').trim().split('\n').slice(-40); console.log(code ? `NEPROŠLO ${t} (${code}, ${s} s): ${(tail.find((l) => /Assertion|Error|CHYBA|FAIL/i.test(l)) || tail.pop() || '').trim().slice(0, 260)}` : `ok ${t} ${s} s`); return !code;
}
// celá appka a skutečné OpenCode berou hodně paměti: appka po jedné, OpenCode po dvou, ostatní souběžně
const miss = want.filter((t) => !file(t)); if (miss.length) { console.error('neznámý test: ' + miss.join(' ')); process.exit(2); }
// Test nesmí sáhnout na skutečný profil: uložený seznam modelů uživatele musí i potom patřit jeho appce (25. 12. 2026 ho přepsalo měření a appka pak startovala bez modelů)
const owner = () => { try { return JSON.parse(fs.readFileSync(path.join(os.homedir(), '.local/share/opencode/plugins/omniroute-opencode-omniroute.json'), 'utf8')).identityFingerprint || ''; } catch { return ''; } }, mine = owner(); let last = mine; const kdo = [];
let good = 0; const pool = async (list, n) => { const q = [...list]; await Promise.all(Array.from({ length: n }, async () => { for (let t; (t = q.shift());) { if (await run(t)) good++; const o = owner(); if (o !== last) { kdo.push(t); last = o; } } })); };
const app = want.filter((t) => t.startsWith('app-')), oc = want.filter((t) => t.startsWith('oc-')), rest = want.filter((t) => !app.includes(t) && !oc.includes(t));
await pool(rest, par); await pool(oc, Math.min(par, 2)); await pool(app, 1);
const touched = owner() !== mine; if (touched) console.log('POZOR: některý test přepsal seznam modelů ve skutečném profilu (~/.local/share/opencode/plugins); změnil se během: ' + (kdo.join(', ') || 'neznámo'));
console.log(`hotovo: ${good} z ${want.length} prošlo, výpisy v ${logs}`); process.exit(good === want.length && !touched ? 0 : 1);
