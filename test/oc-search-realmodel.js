'use strict';
// IT 25: required-everywhere REALMODEL check (open item IT 19; groq rodina odpaena F16 v IT 24 → nvidia).
// Skutečny OpenCode + czek-guard bez node_modules (shim cesta → VŠECHNA pole glob/grep dostanou required,
// IT 18/19: glob required=[pattern,path], grep required=[pattern,path,include]) + reálny nvidia model
// nemotron-3.5-lightning-30b-a3b (ověřen 8/8 bugfix fixture, IT 1–4).
// Otázka: zkouší reálny model na required-everywhere schématu zbytečně posílat path/include, posílá
// nesmyslné litrály a survive-jí execute? Kolik kroků, tokenů a času potřebuje na hledání?
// Ukládá do results/: všechny tool cally modelu (jméno + přesné argumenty + stav), tool errors, finální
// odpověď, kroky, tokeny, wall čas a guard log. Schémata, jak je vidí model, jsou konstanta z IT 19
// (záznam oc-search-e2e-*.json) — tady se měří CHOVÁNÍ modelu nad nimi.
// Klíč: private/keys.json (providers.nvidia), nikdy netiskne; veškerý výstup je maskovaný přesnou
// hodnotou klíče i prefixovym regexem.
// Spuštění: CZEK_REALMODEL=1 OPENCODE_BIN=<opencode> node test/oc-search-realmodel.js
// IT 90: test volá skutečné nvidia API (~9 k tokenů/běh) — není součástí offline suitu test/all.js (SKIP) a
// spustí se jen explicitním opt-inem; denní kvóty jsou vzácné (TASK.md), stejné měření neopakujeme zbytečně.
// (REALMODEL zůstává přepis modelu, REALMODEL_CAP_MS strop – viz níž.)
if (process.env.CZEK_REALMODEL !== '1') {
  console.error('Tento test volá skutečné nvidia API – spuštění jen explicitně: CZEK_REALMODEL=1 OPENCODE_BIN=<opencode> node test/oc-search-realmodel.js');
  process.exit(1);
}
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const REPO = path.resolve(__dirname, '..');
const { findOpencode, serveEnv } = require(path.join(REPO, 'src', 'opencodeServer'));
require('./opencode-bin').requireOpencode(); // JIT: pojistka proti spawn(null) – viz test/opencode-bin.js
const { FULL_AUTO } = require(path.join(REPO, 'src', 'opencode'));

// ripgrep: RG_BIN, jinak tam, kde ho najde guard / doplní appka (PATH, ~/.local/share|~/.cache/opencode/bin), jinak /tmp/rg-dl
// (6. 12.: /tmp/rg-dl zmizel restartem PC a tři testy padaly, i když appka rg na disku měla)
const RG_SRC = process.env.RG_BIN || require('../src/installer').rgPaths().found || '/tmp/rg-dl/rg';
const MODEL = process.env.REALMODEL || 'nvidia/nemotron-3.5-lightning-30b-a3b';
const BASE = 'https://integrate.api.nvidia.com/v1';
const CAP_MS = Number(process.env.REALMODEL_CAP_MS || 300000);
const TASK = 'Prohledej tento projekt: (1) najdi všechny soubory s příponou .txt pomocí nástroje glob, ' +
  '(2) najdi pomocí grep, ve kterých souborech se vyskytuje text "needle". ' +
  'Na závěr stručně shrni: jaké .txt soubory jsi našel a kde je "needle".';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run() {
  const T0 = Date.now();
  const dbg = (m) => console.error(`[realmodel ${Math.round((Date.now() - T0) / 1000)}s] ${m}`);
  const keyFile = path.join(REPO, 'private/keys.json');
  const KEY = JSON.parse(fs.readFileSync(keyFile, 'utf8')).providers.nvidia;
  if (typeof KEY !== 'string' || !KEY) { console.error('chybí nvidia klíč'); process.exit(2); }
  const mask = (s) => String(s).split(KEY).join('***').replace(/(sk-|gsk_|AIza|nvapi-|ghp_|hf_)[A-Za-z0-9_-]{8,}/g, '***');

  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'oc-search-rm-')));
  const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const cfgDir = path.join(x('config'), 'opencode');
  fs.mkdirSync(cfgDir, { recursive: true });
  const cacheDir = x('cache');
  const env = serveEnv({
    ...process.env,
    XDG_CONFIG_HOME: path.join(base, 'config'), XDG_DATA_HOME: x('data'),
    XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: cacheDir,
    OPENCODE_DISABLE_AUTOUPDATE: '1',
  });
  delete env.OPENCODE_CONFIG_DIR;
  if (!fs.existsSync(RG_SRC)) throw new Error(`rg chybí v ${RG_SRC} (nastav RG_BIN)`);
  const rgBin = path.join(cacheDir, 'opencode', 'bin', 'rg');
  fs.mkdirSync(path.dirname(rgBin), { recursive: true });
  fs.copyFileSync(RG_SRC, rgBin);
  fs.chmodSync(rgBin, 0o755);

  // reálný strom jako v oc-search-e2e.js (EXCLUDE guardu + „needle" obsah pro grep)
  const proj = x('proj');
  const w = (rel, text) => { const p = path.join(proj, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text + '\n'); };
  w('a.txt', 'hello');
  w('sub/b.txt', 'world');
  w('src/app.js', 'needle-src');
  w('dist/bundle.js', 'needle-dist');
  w('target/x.rs', 'needle-target');
  w('node_modules/pkg/secret.txt', 'needle-nm');
  for (let i = 1; i <= 20; i++) w(`node_modules/pkg/f${String(i).padStart(2, '0')}.txt`, `dummy ${i}`);

  // guard bez node_modules → shim schémata (required-everywhere) — stejná cesta jako absent v appce
  const guardSrc = path.join(REPO, 'src', 'guard');
  const dst = path.join(base, 'guardrepo', 'src', 'guard');
  fs.mkdirSync(dst, { recursive: true });
  for (const f of fs.readdirSync(guardSrc)) if (f.endsWith('.mjs')) fs.copyFileSync(path.join(guardSrc, f), path.join(dst, f));
  // IT 26 (open item IT 25): když REALMODEL_MODULES (nebo node_modules repa) obsahuje @opencode-ai/plugin,
  // zkopíruje se do guardrepo/node_modules → loadPluginApi použije pravé zod místo shimu (IT 18 warm cesta).
  // Bez balíčku běh zůstává na shim cestě jako v IT 25. Balíček sám importuje jen zod (dist/tool.js).
  const modSrc = process.env.REALMODEL_MODULES ? path.resolve(process.env.REALMODEL_MODULES) : path.join(REPO, 'node_modules');
  let schemaPath = 'shim';
  if (fs.existsSync(path.join(modSrc, '@opencode-ai', 'plugin', 'dist', 'index.js'))) {
    const dstNm = path.join(dst, '..', '..', 'node_modules');
    fs.mkdirSync(dstNm, { recursive: true });
    for (const dep of ['@opencode-ai', 'zod', '@standard-schema']) {
      if (fs.existsSync(path.join(modSrc, dep))) fs.cpSync(path.join(modSrc, dep), path.join(dstNm, dep), { recursive: true });
    }
    schemaPath = 'zod';
  }
  const guardPath = path.join(dst, 'index.mjs');
  const guardLog = path.join(base, 'guard.jsonl');
  env.CZEK_GUARD_LOG = guardLog;

  // reálny provider: nvidia přímo (stejný stack jako bench-e2e.js, který tady model ověřil 8/8)
  fs.writeFileSync(path.join(cfgDir, 'opencode.json'), JSON.stringify({
    $schema: 'https://opencode.ai/config.json',
    provider: { one: { npm: '@ai-sdk/openai-compatible', name: 'nvidia direct', options: { baseURL: BASE, apiKey: KEY },
      models: { [MODEL]: { name: MODEL, tool_call: true, limit: { context: 131072, output: 16384 } } } } },
    model: `one/${MODEL}`, small_model: `one/${MODEL}`, snapshot: false, autoupdate: false,
    permission: FULL_AUTO,
    plugin: [[guardPath, {}]],
  }, null, 1));

  const port = 4700 + Math.floor(Math.random() * 200);
  const child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' });
  const u = `http://127.0.0.1:${port}`;
  const q = '?directory=' + encodeURIComponent(proj);
  const result = { harness: 'oc-search-realmodel', model: MODEL, at: new Date().toISOString(), task: TASK, capMs: CAP_MS, schemaPath };
  try {
    let ready = false;
    for (let i = 0; i < 240 && !ready; i++) { try { ready = (await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok; } catch {} if (!ready) await sleep(500); }
    dbg(`server ${ready ? 'up' : 'DOWN'}`);
    if (!ready) throw new Error('OpenCode server nenastartoval');
    const t0 = Date.now();
    const s = await (await fetch(u + '/session' + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(90000) })).json();
    result.sessionMs = Date.now() - t0;
    dbg(`session ${s.id} v ${result.sessionMs} ms`);

    // úloha odešleme bez timeoutu (odpověď přijde až po doběhu agenta) a pollujeme stav relace
    const body = JSON.stringify({ model: { providerID: 'one', modelID: MODEL }, parts: [{ type: 'text', text: TASK }] });
    let answered = false;
    const rq = http.request(`${u}/session/${s.id}/message` + q, { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } }, (r) => { r.resume(); r.on('end', () => { answered = true; }); });
    rq.on('error', () => { answered = true; });
    rq.end(body);
    const get = async (p, ms = 15000) => { try { return await (await fetch(u + p + q, { signal: AbortSignal.timeout(ms) })).json(); } catch { return null; } };

    const t1 = Date.now();
    let stable = 0, steps = 0;
    while (Date.now() - t1 < CAP_MS) {
      await sleep(2000);
      const st = await get('/session/status');
      const mine = st && st[s.id];
      const busy = mine && (mine.type === 'busy' || mine.type === 'retry');
      stable = busy ? 0 : stable + 1;
      const msgs = stable >= 2 ? await get(`/session/${s.id}/message`, 20000) : null;
      const asst = (msgs || []).filter((m) => m.info && m.info.role === 'assistant');
      if (asst.length) steps = asst.length;
      if (stable >= 3 && steps >= 1) break; // 6 s idle po odpovědi = hotovo
    }
    result.timedOut = !answered && Date.now() - t1 >= CAP_MS;
    result.wallMs = Date.now() - t1;
    dbg(`hotovo za ${result.wallMs} ms, kroků=${steps}, timedOut=${result.timedOut}`);

    const msgs = (await get(`/session/${s.id}/message`, 60000)) || [];
    const asst = msgs.filter((m) => m.info && m.info.role === 'assistant');
    const toolParts = asst.flatMap((m) => m.parts.filter((p) => p.type === 'tool'));
    result.steps = asst.length;
    result.toolCalls = toolParts.map((t) => ({
      name: t.tool,
      input: mask(JSON.stringify(t.state && t.state.input !== undefined ? t.state.input : null)),
      status: (t.state && t.state.status) || '?',
      output: mask(String((t.state && t.state.output) || '').slice(0, 600)),
    }));
    result.toolErrors = result.toolCalls.filter((c) => c.status === 'error').length;
    result.tokens = asst.reduce((a, m) => { const tk = (m.info && m.info.tokens) || {}; a.in += tk.input || 0; a.out += tk.output || 0; a.reasoning += tk.reasoning || 0; return a; }, { in: 0, out: 0, reasoning: 0 });
    const texts = asst.flatMap((m) => m.parts.filter((p) => p.type === 'text').map((p) => p.text)).filter(Boolean);
    result.finalAnswer = mask((texts[texts.length - 1] || '').slice(0, 600));
    result.finishes = asst.map((m) => (m.info && (m.info.finish || (m.info.error ? 'ERR' : '?'))) || '?');

    const calls = result.toolCalls;
    const globCalls = calls.filter((c) => c.name === 'glob');
    const grepCalls = calls.filter((c) => c.name === 'grep');
    const argOf = (c, k) => { try { return JSON.parse(c.input)[k]; } catch { return undefined; } };
    const pathValues = [...globCalls, ...grepCalls].map((c) => ({ tool: c.name, path: argOf(c, 'path'), include: argOf(c, 'include') }));
    result.pathValuesSent = pathValues;
    const isJunk = (v) => v !== undefined && v !== null && ['', 'undefined', 'null', 'None'].includes(String(v).trim());
    const grepOutputs = grepCalls.map((c) => c.output).join('\n');
    result.checks = {
      calledGlob: globCalls.length > 0,
      calledGrep: grepCalls.length > 0,
      zeroToolErrors: result.toolErrors === 0,
      // required-everywhere nutí model posílat path/include — zjišťujeme, ŽE positive (významové hodnoty),
      // ne litrály jako "" / "undefined" / "null" (execute je tolerantní, ale model by je posílat neměl);
      // CHYBĚJÍCÍ hodnota (undefined) není junk — to model poslat musí, schéma je vyžaduje
      noLiteralJunkArgs: pathValues.every((p) => !isJunk(p.path) && !isJunk(p.include)),
      // F17: grep musí najít „needle" ve zdrojácích — pokud model zúží include na *.txt, needle-src/needle-dist
      // (src/app.js, dist/bundle.js) v výsledku chybí; kontrola na výstupu grepu, ne v prozaické odpovědi
      grepOutputFindsNeedleSrc: /needle-src/.test(grepOutputs),
      grepOutputFindsNeedleDist: /needle-dist/.test(grepOutputs),
      answerFindsTxtFiles: /a\.txt/.test(result.finalAnswer) && /b\.txt/.test(result.finalAnswer),
      answerExcludesNodeModulesNeedle: !/needle-nm/.test(result.finalAnswer), // node_modules/target jsou v EXCLUDE
    };
    try {
      result.guardLog = fs.readFileSync(guardLog, 'utf8').split('\n').filter(Boolean).map((l) => { try { const j = JSON.parse(l); return `${j.kind || j.msg || '?'}${j.msg ? ': ' + String(j.msg).slice(0, 100) : ''}`; } catch { return l.slice(0, 90); } }).slice(-40);
    } catch { result.guardLog = []; }
  } finally {
    try { child.kill('SIGKILL'); } catch {}
    setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} }, 2000);
  }
  return result;
}

(async () => {
  const out = await run();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const dir = path.join(REPO, 'docs', 'research', 'loop-czek-perf-qwen4', 'results');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `oc-search-realmodel-${stamp}.json`);
  fs.writeFileSync(file, JSON.stringify(out, null, 1));
  console.log(JSON.stringify({ model: out.model, steps: out.steps, wallMs: out.wallMs, timedOut: out.timedOut, toolErrors: out.toolErrors, tokens: out.tokens, checks: out.checks, toolCalls: out.toolCalls.map((c) => c.name + ' ' + c.input.slice(0, 120)) }, null, 1));
  console.error('záznam: ' + file);
})().catch((e) => { console.error('SELHÁNÍ:', e && e.stack); process.exitCode = 1; });