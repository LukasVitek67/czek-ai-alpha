'use strict';
// End-to-end ověření hledání přes shim schématu (cesta absent = první spuštení appky, IT 18) na skutečném
// OpenCode: reálný strom se závislostními složkami + falešný model v sérii volání:
//   1. glob bez path        — shim dává všem polím required, ale description zakazuje path; execute musí doběhnout
//   2. grep bez include/path— totéž pro grep
//   3. glob s pattern „node_modules/**" — explicitní zmínka zruší vyloučení (hledání v závislostech funguje)
//   4. glob s path:"undefined" (literal) — model podle popisu smí poslat i chybný literal; execute ho bere jako
//      vynechání (PŘED: chyba „glob path must be a directory", PO: normální výsledek)
//   5. finální odpověď
// Zapíše do results/: required pole schémat glob/grep (co vidí model), vyloučení node_modules/target/dist,
// latence jednotlivých volání, tool zprávy a guard log.
// Spuštění: OPENCODE_BIN=<opencode> node test/oc-search-e2e.js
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// série volání fake modelu: name → arguments (agentN 1..4), pátý dotaz = finál
const CALLS = [
  { name: 'glob', arguments: { pattern: '*.txt' } },                                  // bez path
  { name: 'grep', arguments: { pattern: 'needle' } },                                // bez include/path
  { name: 'glob', arguments: { pattern: 'node_modules/**', path: '.' } },            // zmínka → vyloučení pryč
  { name: 'glob', arguments: { pattern: '*.txt', path: 'undefined' } },              // literal → tolerance
];

async function run() {
  const T0 = Date.now();
  const dbg = (m) => console.error(`[e2e ${Math.round((Date.now() - T0) / 1000)}s] ${m}`);
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'oc-search-e2e-')));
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
  if (!fs.existsSync(RG_SRC)) throw new Error(`rg chybí v ${RG_SRC} (stáhni ripgrep nebo nastav RG_BIN)`);
  const rgBin = path.join(cacheDir, 'opencode', 'bin', 'rg');
  fs.mkdirSync(path.dirname(rgBin), { recursive: true });
  fs.copyFileSync(RG_SRC, rgBin);
  fs.chmodSync(rgBin, 0o755);

  // reálný strom: projekt + závislostní/build složky (EXCLUDE guardu) + „needle" obsah pro grep
  const proj = x('proj');
  const w = (rel, text) => { const p = path.join(proj, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text + '\n'); };
  w('a.txt', 'hello');
  w('sub/b.txt', 'world');
  w('src/app.js', 'needle-src');
  w('dist/bundle.js', 'needle-dist'); // dist není v EXCLUDE (jen HUGE_EXTRA) → má v grep být
  w('target/x.rs', 'needle-target'); // target je v EXCLUDE → nemá
  w('node_modules/pkg/secret.txt', 'needle-nm'); // node_modules je v EXCLUDE → nemá (kromě volání 3)
  for (let i = 1; i <= 20; i++) w(`node_modules/pkg/f${String(i).padStart(2, '0')}.txt`, `dummy ${i}`);

  // guard bez node_modules → shim (stejně jako absent v test/oc-shim.js)
  const guardSrc = path.join(REPO, 'src', 'guard');
  const dst = path.join(base, 'guardrepo', 'src', 'guard');
  fs.mkdirSync(dst, { recursive: true });
  for (const f of fs.readdirSync(guardSrc)) if (f.endsWith('.mjs')) fs.copyFileSync(path.join(guardSrc, f), path.join(dst, f));
  const guardPath = path.join(dst, 'index.mjs');
  const guardLog = path.join(base, 'guard.jsonl');
  env.CZEK_GUARD_LOG = guardLog;

  // fake provider: title → CALLS[agentN-1] → finál; chytne tools array a tool zprávy + čas každého dotazu
  const cap = { tools: null, toolMsgs: [], agentN: 0, reqAt: [] };
  const up = http.createServer((rq, res) => {
    let b = ''; rq.on('data', (c) => { b += c; });
    rq.on('end', () => {
      if (!rq.url.includes('chat/completions')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[]}'); return; }
      const j = JSON.parse(b);
      const ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`;
      if (!(j.tools || []).length) { // title
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.end(ch({ role: 'assistant', content: 'Title' }, null) + 'data: [DONE]\n\n');
        return;
      }
      cap.agentN++;
      cap.reqAt.push(Date.now());
      if (cap.agentN <= CALLS.length) {
        cap.tools = j.tools;
        const c = CALLS[cap.agentN - 1];
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.end(ch({ role: 'assistant', tool_calls: [{ index: 0, id: `call_${cap.agentN}`, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.arguments) } }] }, null)
          + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
        return;
      }
      cap.toolMsgs = (j.messages || []).filter((m) => m.role === 'tool').map((m) => String(m.content).slice(0, 600));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(ch({ role: 'assistant', content: 'Hotovo.' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));

  fs.writeFileSync(path.join(cfgDir, 'opencode.json'), JSON.stringify({
    $schema: 'https://opencode.ai/config.json',
    provider: { one: { npm: '@ai-sdk/openai-compatible', name: 'fake', options: { baseURL: `http://127.0.0.1:${up.address().port}/v1`, apiKey: 'x' },
      models: { max: { name: 'max', tool_call: true, limit: { context: 131072, output: 16384 } } } } },
    model: 'one/max', small_model: 'one/max', snapshot: false, autoupdate: false,
    permission: FULL_AUTO,
    plugin: [[guardPath, {}]],
  }, null, 1));

  const port = 4700 + Math.floor(Math.random() * 200);
  const child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' });
  const u = `http://127.0.0.1:${port}`;
  const q = '?directory=' + encodeURIComponent(proj);
  const result = { harness: 'oc-search-e2e', guardPath, calls: CALLS };
  try {
    let ready = false;
    for (let i = 0; i < 240 && !ready; i++) { try { ready = (await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok; } catch {} if (!ready) await sleep(500); }
    dbg(`server ${ready ? 'up' : 'DOWN'}`);
    const t0 = Date.now();
    const sres = await fetch(u + '/session' + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(90000) });
    const s = await sres.json();
    result.sessionMs = Date.now() - t0;
    dbg(`session ${s.id} v ${result.sessionMs} ms`);
    await (await fetch(u + `/session/${s.id}/message` + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: { providerID: 'one', modelID: 'max' }, parts: [{ type: 'text', text: 'prohledej strom' }] }) }));
    const t1 = Date.now();
    let prev = -1, stable = 0;
    while (Date.now() - t1 < 90000) {
      await sleep(1500);
      const st = await (await fetch(u + '/session/status' + q, { signal: AbortSignal.timeout(10000) })).json().catch(() => null);
      const mine = st && st[s.id];
      if (cap.agentN !== prev) { prev = cap.agentN; stable = 0; } else stable++;
      if (cap.agentN >= CALLS.length + 1 && (!mine || mine.type === 'idle') && stable >= 2) break;
    }
    result.totalMs = Date.now() - t1;
    dbg(`hotovo za ${result.totalMs} ms, agentReqs=${cap.agentN}`);

    // schémata, jak je vidí model
    const names = (cap.tools || []).map((t) => t.function?.name || t.name);
    result.toolsSeen = names;
    result.dupTools = names.filter((n, i) => names.indexOf(n) !== i);
    const paramOf = (n) => { const t = (cap.tools || []).find((t) => (t.function?.name || t.name) === n); return t ? (t.function?.parameters || t.parameters || null) : null; };
    result.globParams = paramOf('glob');
    result.grepParams = paramOf('grep');
    result.globHasGuardNote = String((cap.tools || []).find((t) => (t.function?.name || t.name) === 'glob')?.function?.description || '').includes('Dependency and build folders');

    // výsledky jednotlivých volání (tool zpráva, která přišla PO daném volání)
    const msg = (i) => cap.toolMsgs[i] || null;
    result.call1GlobNoPath = msg(0);   // glob *.txt bez path
    result.call2GrepNoInclude = msg(1); // grep needle bez include/path
    result.call3GlobNodeModules = msg(2); // glob s node_modules v patternu
    result.call4GlobUndefinedPath = msg(3); // glob path:"undefined"
    result.checks = {
      call1_has_a_txt: /a\.txt/.test(msg(0) || ''),
      call1_excludes_node_modules: !/node_modules/.test(msg(0) || ''),
      call2_has_src: /needle-src/.test(msg(1) || ''),
      call2_has_dist: /needle-dist/.test(msg(1) || ''),
      call2_excludes_node_modules: !/needle-nm/.test(msg(1) || ''),
      call2_excludes_target: !/needle-target/.test(msg(1) || ''),
      call3_includes_node_modules: /node_modules\/pkg\/secret\.txt/.test(msg(2) || ''),
      call4_is_error: /must be a directory|error|Error/i.test(msg(3) || '') && !/a\.txt/.test(msg(3) || ''),
      call4_is_ok: /a\.txt/.test(msg(3) || '') && !/node_modules/.test(msg(3) || ''),
    };
    result.callLatenciesMs = cap.reqAt.slice(1).map((t, i) => t - cap.reqAt[i]); // mezera mezi dotazy (vč. execute)
    try {
      result.guardLog = fs.readFileSync(guardLog, 'utf8').split('\n').filter(Boolean).map((l) => { try { const j = JSON.parse(l); return `${j.kind || j.msg || '?'}${j.msg ? ': ' + String(j.msg).slice(0, 100) : ''}`; } catch { return l.slice(0, 90); } });
    } catch { result.guardLog = []; }
  } finally {
    try { child.kill('SIGKILL'); } catch {}
    up.close();
    setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} }, 2000);
  }
  return result;
}

(async () => {
  const out = await run();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const dir = path.join(REPO, 'docs', 'research', 'loop-czek-perf-qwen4', 'results');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `oc-search-e2e-${stamp}.json`);
  fs.writeFileSync(file, JSON.stringify(out, null, 1));
  console.log(JSON.stringify({ sessionMs: out.sessionMs, totalMs: out.totalMs, checks: out.checks, globRequired: out.globParams?.required, grepRequired: out.grepParams?.required, dupTools: out.dupTools, callLatenciesMs: out.callLatenciesMs }, null, 1));
  console.error('záznam: ' + file);
})().catch((e) => { console.error('SELHÁNÍ:', e && e.stack); process.exitCode = 1; });