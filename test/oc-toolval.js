// Skutečný OpenCode (izolované XDG) + falešný provider, který v prvním agentím requestu vrátí 400
// „Tool call validation failed" (tvar F9 z derail-probe IT 13 run 1: chyba na assistant zprávě + idle).
// Bez guardu (guard:false) session dead-endne; s guardem (výchozí) větev toolval pošle výzvu zopakovat
// volání a agent doběhne. Měří se počty requestů fake providera a záznamy v guard logu.
// IT 16: OpenCode předloží stav chyby vícenásobně (víc message.updated + idle do ~6 ms) → dřív guard
// pokračoval 2× (3 agentí requesty); deduplikace 2 s v guardu má nyní exactly 1 pokračování = 2 requesty.
// Spuštění: node test/oc-toolval.js  (OPENCODE_BIN,<bin> pokud není ve výchozí cestě)
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');

const GUARD_ON = process.env.TOOLVAL_GUARD !== '0';
const T0 = Date.now(); const dbg = (m) => console.error(`[${Math.round((Date.now() - T0) / 1000)}s] ${m}`);
const TOOLVAL_ERR = 'Groq Does Not Support This Tool Call: Tool call validation failed: read.arguments.filePath: required property missing';
// IT 17: TOOLVAL_REPLY="Hotovo, …" = tvar běhu 0715 — odpověď modelu po TOOLVAL pokračování, na kterou
// větev promised reagovala, protože TOOLVAL_TEXT („Make the call again…") přepsal askOf. Po opravě
// (guard si pamatuje vlastní zprávy) musí vyjít stále 2 requesty a žádné continue why=promised.
const REPLY = process.env.TOOLVAL_REPLY || 'Soubor a.txt obsahuje hello.';

(async () => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-octoolval-')));
  const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache') });
  delete env.OPENCODE_CONFIG_DIR;
  // CONFIG_DIR() se řídí process.env — stejná izolace jako test/oc-guard.js, jinak by writeConfig
  // přepsal skutečný ~/.config/opencode (stalo se v prvním běhu IT 15; porta v provider.zdarma je mrtvá stejně).
  process.env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME;
  delete process.env.OPENCODE_CONFIG_DIR;
  const proj = x('proj');
  fs.writeFileSync(path.join(proj, 'a.txt'), 'hello\n');

  // fake provider: 1. agentím request → 400 toolval chyba; další → normální textová odpověď
  const reqs = [];
  let agentN = 0;
  const up = http.createServer((rq, res) => {
    let b = ''; rq.on('data', (c) => { b += c; });
    rq.on('end', () => {
      if (!rq.url.includes('chat/completions')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[]}'); return; }
      const j = JSON.parse(b);
      const agent = (j.tools || []).length > 0;
      dbg(`provider req: agent=${agent} tools=${(j.tools || []).length} msgs=${(j.messages || []).length}`);
      if (!agent) { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: { role: 'assistant', content: 'Title' }, finish_reason: null }] })}\n\ndata: [DONE]\n\n`); return; }
      agentN++;
      const lastUser = [...(j.messages || [])].reverse().find((m) => m.role === 'user');
      reqs.push({ agent: true, text: String((lastUser && lastUser.content) || '').slice(0, 400) });
      if (agentN === 1) { res.writeHead(400, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: TOOLVAL_ERR, type: 'invalid_request_error' } })); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`;
      // výchozí text bez slov „hotovo/jasně/…" — иначе by na něj větev promised reagovala (slib bez
      // nástroje) a měřila by se jiná oprava než deduplikace toolval; IT 17: TOOLVAL_REPLY ji zapne
      res.end(ch({ role: 'assistant', content: REPLY }, null) + ch({}, 'stop') + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  dbg('fake provider up, guard=' + GUARD_ON);

  const oc = require('../src/opencode');
  oc.writeConfig(up.address().port, [], { tiers: [{ id: 'max', name: 'Max', keys: [] }], snapshotOff: true, guard: !GUARD_ON ? false : undefined });
  dbg('config written');
  const guardLogPath = path.join(base, 'guard.log');
  env.CZEK_GUARD_LOG = guardLogPath;

  const port = 4313 + Math.floor(Math.random() * 200);
  // Bez OPENCODE_BIN (nebo opencode v PATH) findOpencode() vrací null → spawn(null) shoze TypeError
  // a fake provider server (up) zůstane otevřený → test visí do vnějšího timoutu. Radši částečně
  // a s jasnou zprávou (měřeno IT 3: dřív rc=124 po 120 s se zprávou „file argument… null“).
  const ocBin = findOpencode();
  if (!ocBin) {
    console.error('SELHÁNÍ: OpenCode nenalezen – nastav OPENCODE_BIN=<cesta k opencode> (Linux: viz CLAUDE.md).');
    up.close();
    process.exit(1);
  }
  const child = spawn(ocBin, ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' });
  const u = `http://127.0.0.1:${port}`;
  const q = '?directory=' + encodeURIComponent(proj);
  const post = async (p, body) => (await fetch(u + p + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  const result = { guard: GUARD_ON, agentRequests: 0, continued: false, guardToolvalContinues: 0, guardToolvalSkips: 0, guardPromisedContinues: 0 };
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
    dbg('serve up');
    const s = await post('/session', {});
    dbg('session ' + s.id);
    await post(`/session/${s.id}/message`, { model: { providerID: 'zdarma', modelID: 'max' }, parts: [{ type: 'text', text: 'přečti a.txt' }] });
    dbg('task sent');
    // čekej na konec: buď pokračování guardu doběhlo (druhý agentím request + odpověď), nebo dead end.
    // IT 17: pokračování (promised) může přijít až ~300 ms po idle po 2. odpovědi — single poll by ho
    // mohl přehlédnout, proto čekat, dokud se počet requestů 2× po sobě nezastaví v idle.
    const t0 = Date.now();
    let prevN = -1, stable = 0;
    while (Date.now() - t0 < 60000) {
      await new Promise((r) => setTimeout(r, 2000));
      const st = await (await fetch(u + '/session/status' + q, { signal: AbortSignal.timeout(10000) })).json().catch(() => null);
      const mine = st && st[s.id];
      const isIdle = !mine || mine.type === 'idle';
      if (agentN !== prevN) { prevN = agentN; stable = 0; } else stable++;
      if (agentN >= 2 && isIdle && stable >= 2) break;
      if (agentN < 2 && isIdle && Date.now() - t0 > 20000) break; // dead end
    }
    result.agentRequests = agentN;
    result.continued = reqs.some((r) => /rejected by validation|zavolej správně|call again correctly/i.test(r.text));
    try {
      const gl = fs.readFileSync(guardLogPath, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return {}; } });
      result.guardToolvalContinues = gl.filter((g) => g.kind === 'continue' && g.why === 'toolval').length;
      // IT 16: skip log má nyní why, takže se počítá spolehlivě (dřívější regex podle msg nechytil
      // generický strop „už 2× za 10 min“ — soudní nit k IT 15)
      result.guardToolvalSkips = gl.filter((g) => g.kind === 'continue-skip' && g.why === 'toolval').length;
      // IT 17: falešné promised po TOOLVAL pokračování (běh 0715) — po opravě askOf nesmí nastat
      result.guardPromisedContinues = gl.filter((g) => g.kind === 'continue' && g.why === 'promised').length;
    } catch {}
    // záznam do results/ (jako derail-probe): guard log + stručný dump zpráv relace — VŽDY, i když
    // assert níže selže (ať měření s chybou zůstane v results/)
    try {
      const msgs = (await (await fetch(u + `/session/${s.id}/message` + q, { signal: AbortSignal.timeout(15000) })).json()) || [];
      result.messages = msgs.map((m) => ({ role: m.info?.role, finish: m.info?.finish || null, error: m.info?.error ? JSON.stringify(m.info.error).slice(0, 160) : null, parts: (m.parts || []).map((p) => p.type + (p.tool ? ':' + p.tool : '')) }));
      try { result.guardLog = fs.readFileSync(guardLogPath, 'utf8').split('\n').filter(Boolean).map((l) => { try { const g = JSON.parse(l); return { t: g.t, kind: g.kind, why: g.why, msg: String(g.msg || '').slice(0, 120) }; } catch { return { kind: '?' }; } }); } catch { result.guardLog = []; }
      result.reqTexts = reqs.map((r) => r.text.slice(0, 80));
      const outDir = path.join(__dirname, '..', 'docs', 'research', 'loop-czek-perf-qwen4', 'results');
      fs.mkdirSync(outDir, { recursive: true });
      const file = path.join(outDir, `oc-toolval-${GUARD_ON ? 'po' : 'pred'}-${new Date().toISOString().slice(0, 19).replace(/[:]/g, '')}.json`);
      fs.writeFileSync(file, JSON.stringify(result, null, 1));
      console.log('záznam: ' + file);
    } catch (e) { console.error('záznam selhal: ' + (e && e.message)); }
    if (GUARD_ON) {
      assert.ok(agentN >= 2, `guard má pokračovat: agentích requestů ${agentN}`);
      assert.ok(result.continued, 'pokračování neobsahuje výzvu opakování');
      assert.ok(result.guardToolvalContinues >= 1, `guard log: continue why=toolval chybí (${JSON.stringify(result)})`);
      // IT 16 deduplikace: víc idle událostí na tentýž stav chyby = právě 1 pokračování (dřív 2× → 3 requesty)
      assert.strictEqual(agentN, 2, `po deduplikaci má být exactly 1 pokračování (2 requesty), je jich ${agentN}`);
      assert.strictEqual(result.guardToolvalContinues, 1, `guard log: expect 1× continue why=toolval, je ${result.guardToolvalContinues}`);
      // IT 17: zpráva, kterou guard sám odeslal, nesmí přepsat askOf → žádné falešné promised
      assert.strictEqual(result.guardPromisedContinues, 0, `guard log: expect 0× continue why=promised, je ${result.guardPromisedContinues}`);
    } else {
      assert.strictEqual(agentN, 1, `bez guardu má dead end: agentích requestů ${agentN}`);
      assert.strictEqual(result.continued, false);
    }
    console.log(`oc-toolval ${GUARD_ON ? 'PO' : 'PŘED'} OK: ${JSON.stringify({ ...result, messages: undefined, guardLog: undefined, reqTexts: undefined })}`);
  } finally {
    if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} } else { try { child.kill('SIGKILL'); } catch {} }
    up.close();
    setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} }, 1500);
  }
})().catch((e) => { console.error('SELHÁNÍ:', e && e.message); process.exitCode = 1; });