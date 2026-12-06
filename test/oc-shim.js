'use strict';
// Měří start relace + nasazení glob/grep czek-guardu na skutečném OpenCode ve dvou scénářích:
//   absent — guard z cesty bez node_modules (@opencode-ai/plugin ani zod na disku deterministicky chybí):
//            dřív loadPluginApi čekal až 45 s a blokoval POST /session; teď (shim) má být okamžité.
//   warm   — guard v <config>/plugins/czek-guard + balíčky zkopírované dopředu: fast path, musí zůstat bez regrese.
// U obou: POST /session?directory=…, zpráva → fake provider chytí tools array, zavolá glob a ověří výsledek execute.
// Spuštění: OPENCODE_BIN=<opencode> node test/oc-shim.js [absent|warm|both]
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const REPO = path.resolve(__dirname, '..');
const { findOpencode, serveEnv } = require(path.join(REPO, 'src', 'opencodeServer'));
const { FULL_AUTO } = require(path.join(REPO, 'src', 'opencode'));

// ripgrep: RG_BIN, jinak tam, kde ho najde guard / doplní appka (PATH, ~/.local/share|~/.cache/opencode/bin), jinak /tmp/rg-dl
// (6. 12.: /tmp/rg-dl zmizel restartem PC a tři testy padaly, i když appka rg na disku měla)
const RG_SRC = process.env.RG_BIN || require('../src/installer').rgPaths().found || '/tmp/rg-dl/rg';
const NM_SRC = path.join(os.homedir(), '.config', 'opencode', 'node_modules');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runScenario(name) {
  const T0 = Date.now();
  const dbg = (m) => console.error(`[${name} ${Math.round((Date.now() - T0) / 1000)}s] ${m}`);
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), `oc-shim-${name}-`)));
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
  // rg tam, kde ho hledá findRg() (XDG_CACHE_HOME/opencode/bin)
  if (!fs.existsSync(RG_SRC)) throw new Error(`rg chybí v ${RG_SRC} (stáhni ripgrep nebo nastav RG_BIN)`);
  const rgBin = path.join(cacheDir, 'opencode', 'bin', 'rg');
  fs.mkdirSync(path.dirname(rgBin), { recursive: true });
  fs.copyFileSync(RG_SRC, rgBin);
  fs.chmodSync(rgBin, 0o755);

  const proj = x('proj');
  fs.mkdirSync(path.join(proj, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'a.txt'), 'hello\n');
  fs.writeFileSync(path.join(proj, 'sub', 'b.txt'), 'world\n');

  // guard: čerstvá kopie src/guard → cílová složka scénáře
  const guardSrc = path.join(REPO, 'src', 'guard');
  let guardPath;
  if (name === 'absent') {
    const dst = path.join(base, 'guardrepo', 'src', 'guard');
    fs.mkdirSync(dst, { recursive: true });
    for (const f of fs.readdirSync(guardSrc)) if (f.endsWith('.mjs')) fs.copyFileSync(path.join(guardSrc, f), path.join(dst, f));
    guardPath = path.join(dst, 'index.mjs');
  } else {
    const dst = path.join(cfgDir, 'plugins', 'czek-guard');
    fs.mkdirSync(dst, { recursive: true });
    for (const f of fs.readdirSync(guardSrc)) if (f.endsWith('.mjs')) fs.copyFileSync(path.join(guardSrc, f), path.join(dst, f));
    guardPath = path.join(dst, 'index.mjs');
    if (!fs.existsSync(path.join(NM_SRC, 'zod'))) throw new Error(`warm potřebuje ${NM_SRC} (nainstaluj OpenCode aspoň jednou)`);
    fs.cpSync(NM_SRC, path.join(cfgDir, 'node_modules'), { recursive: true });
  }
  const guardLog = path.join(base, 'guard.jsonl');
  env.CZEK_GUARD_LOG = guardLog;

  // fake provider: title → tool_call glob → finál; chytne tools array
  const cap = { tools: null, toolMsgs: [], agentN: 0 };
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
      if (cap.agentN === 1) {
        cap.tools = j.tools;
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.end(ch({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'glob', arguments: JSON.stringify({ pattern: '*.txt' }) } }] }, null)
          + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
        return;
      }
      cap.toolMsgs = (j.messages || []).filter((m) => m.role === 'tool').map((m) => String(m.content).slice(0, 300));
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
  // Stejná pojistka jako v oc-toolval: findOpencode() null → spawn(null) shoze a fake provider server
  // by držel event loop → test by visl do timoutu místo jasného konce (měřeno IT 3).
  const ocBin = findOpencode();
  if (!ocBin) {
    console.error('SELHÁNÍ: OpenCode nenalezen – nastav OPENCODE_BIN=<cesta k opencode> (Linux: viz CLAUDE.md).');
    try { up.close(); } catch {}
    process.exit(1);
  }
  const child = spawn(ocBin, ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' });
  const u = `http://127.0.0.1:${port}`;
  const q = '?directory=' + encodeURIComponent(proj);
  const result = { scenario: name, guardPath };
  try {
    const tReady = Date.now();
    let ready = false;
    for (let i = 0; i < 240 && !ready; i++) { try { ready = (await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok; } catch {} if (!ready) await sleep(500); }
    result.serverReadyMs = ready ? Date.now() - tReady : null;
    dbg(`server ${ready ? 'up' : 'DOWN'} v ${result.serverReadyMs} ms`);
    const t0 = Date.now();
    const sres = await fetch(u + '/session' + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(90000) });
    const s = await sres.json();
    result.sessionMs = Date.now() - t0;
    dbg(`session ${s.id} v ${result.sessionMs} ms`);
    await (await fetch(u + `/session/${s.id}/message` + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: { providerID: 'one', modelID: 'max' }, parts: [{ type: 'text', text: 'volej glob' }] }) }));
    const t1 = Date.now();
    let prev = -1, stable = 0;
    while (Date.now() - t1 < 60000) {
      await sleep(1500);
      const st = await (await fetch(u + '/session/status' + q, { signal: AbortSignal.timeout(10000) })).json().catch(() => null);
      const mine = st && st[s.id];
      if (cap.agentN !== prev) { prev = cap.agentN; stable = 0; } else stable++;
      if (cap.agentN >= 2 && (!mine || mine.type === 'idle') && stable >= 2) break;
    }
    dbg(`hotovo za ${Date.now() - t1} ms, agentReqs=${cap.agentN}`);
    result.toolsSeen = (cap.tools || []).map((t) => t.function?.name || t.name);
    const globTool = (cap.tools || []).find((t) => (t.function?.name || t.name) === 'glob');
    result.globParams = globTool ? (globTool.function?.parameters || globTool.parameters || null) : null;
    result.globExecuted = cap.toolMsgs.some((m) => m.includes('a.txt'));
    result.toolMsg = cap.toolMsgs[0] || null;
    try {
      result.guardLog = fs.readFileSync(guardLog, 'utf8').split('\n').filter(Boolean).map((l) => { try { const j = JSON.parse(l); return `${j.kind || j.msg || '?'}${j.msg ? ': ' + String(j.msg).slice(0, 100) : ''}`; } catch { return l.slice(0, 90); } });
    } catch { result.guardLog = []; }
    dbg('záznam hotov');
  } finally {
    try { child.kill('SIGKILL'); } catch {}
    up.close();
    setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} }, 2000);
  }
  return result;
}

(async () => {
  const which = process.argv[2] || 'both';
  const scenes = which === 'both' ? ['absent', 'warm'] : [which];
  const out = [];
  for (const name of scenes) out.push(await runScenario(name));
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const dir = path.join(REPO, 'docs', 'research', 'loop-czek-perf-qwen4', 'results');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `oc-shim-${stamp}.json`);
  fs.writeFileSync(file, JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out, null, 1));
  console.error('záznam: ' + file);
})().catch((e) => { console.error('SELHÁNÍ:', e && e.stack); process.exitCode = 1; });