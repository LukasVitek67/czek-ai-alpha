// Kolik textu dostane model v počítači (czek-local) od skutečného OpenCode s nastavením jako v appce: první dotaz, další kroky a vedlejší dotazy (titulek).
//   OPENCODE_BIN=<opencode> node tools/agent-trace/local-size.cjs [kořen repa] [složka na uložené dotazy]
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { spawn, execFileSync } = require('child_process');
const root = path.resolve(process.argv[2] || '.'), out = process.argv[3];
const { findOpencode, serveEnv } = require(path.join(root, 'src/opencodeServer'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-lsz-')));
  const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'), OPENCODE_DISABLE_CLAUDE_CODE: '1', OPENCODE_DISABLE_EXTERNAL_SKILLS: '1' });
  delete env.OPENCODE_CONFIG_DIR; process.env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME; process.env.XDG_DATA_HOME = env.XDG_DATA_HOME; delete process.env.OPENCODE_CONFIG_DIR;
  env.CZEK_GUARD_LOG = path.join(base, 'guard.jsonl'); env.CZEK_STRATA_LOCAL_KEY = env.CZEK_LOCAL_KEY = 'a'.repeat(64);
  const dir = path.join(base, 'projekt'); fs.cpSync(path.join(root, 'test/fixtures/bugfix'), dir, { recursive: true });
  const asks = [];
  const up = http.createServer((req, res) => { let b = ''; req.setEncoding('utf8'); req.on('data', (c) => { b += c; }); req.on('end', () => {
    if (!req.url.includes('chat/completions')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[]}'); return; }
    const j = JSON.parse(b), ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`;
    asks.push(j); res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (!(j.tools || []).length) { res.end(ch({ role: 'assistant', content: 'Title' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n'); return; }
    const done = j.messages.filter((m) => m.role === 'tool').length;
    if (process.env.TRY && done === 2) return res.end(ch({ role: 'assistant', tool_calls: [{ index: 0, id: 'c2', type: 'function', function: { name: process.env.TRY, arguments: '{"prompt":"x","question":"x","description":"x","subagent_type":"explore","topic":"x"}' } }] }, null) + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
    if (done < 2) res.end(ch({ role: 'assistant', tool_calls: [{ index: 0, id: 'c' + done, type: 'function', function: done ? { name: 'bash', arguments: '{"command":"node --version"}' } : { name: 'read', arguments: '{"files":["package.json"]}' } }] }, null) + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
    else res.end(ch({ role: 'assistant', content: 'Hotovo.' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n');
  }); });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  let cloud = 0; const out2 = http.createServer((q, s) => { let b = ''; q.on('data', (c) => { b += c; }); q.on('end', () => { if (q.method === 'POST') { cloud++; console.log('VEN:', q.url, b.slice(0, 200)); } s.writeHead(200, { 'content-type': 'application/json' }); s.end('{"data":[]}'); }); }); await new Promise((r) => out2.listen(0, '127.0.0.1', r)); const OUT = `http://127.0.0.1:${out2.address().port}`;
  for (const k of ['BRAINSTORM', 'VISION', 'WEBAIL', 'BROWSER', 'DESIGN']) env[`CZEK_${k}_URL`] = `${OUT}/czek/${k.toLowerCase()}`;
  const id = 'mistni-model', sk = require(path.join(root, 'src/skills')), bundle = path.join(root, 'skills');
  const names = sk.bundled(bundle).filter((n) => !/^(caveman|cavecrew)/.test(n) && n !== 'czek-method');
  let sysInfo = null; try { sysInfo = require(path.join(root, 'src/sysinfo')).sysInfo?.() || null; } catch {}
  require(path.join(root, 'src/opencode')).writeConfig(out2.address().port, [], {
    tiers: [{ id: 'max', name: 'Max', keys: [] }], snapshotOff: true, dcp: false, reviewer: true, caveman: true, cavemanSkill: path.join(bundle, 'caveman', 'SKILL.md'), methodSkill: path.join(bundle, 'czek-method', 'SKILL.md'), skillsAllow: names, presets: true, teacher: false, sysInfo,
    localProvider: { name: 'Local AI', npm: '@ai-sdk/openai-compatible', options: { baseURL: `http://127.0.0.1:${up.address().port}/v1`, apiKey: 'x', timeout: 900000 }, models: { [id]: { name: 'Místní', tool_call: true, limit: { context: Number(process.env.CTX) || 32768, output: 8192 } } } },
  });
  sk.sync({ bundleDir: bundle, targetDir: path.join(env.XDG_CONFIG_HOME, 'opencode', 'skills'), version: 'x' });
  env.PWD = dir; const port = 4900 + Math.floor(Math.random() * 90);
  const child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: dir, env, windowsHide: true, stdio: 'ignore' });
  const u = `http://127.0.0.1:${port}`, post = async (p, body) => (await fetch(`${u}${p}?directory=${encodeURIComponent(dir)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok) break; } catch {} await sleep(500); }
    const s = await post('/session', {}), r = await post(`/session/${s.id}/message`, { model: { providerID: 'czek-local', modelID: id }, parts: [{ type: 'text', text: 'Oprav chyby v projektu, testy (npm test) musí projít.' }] });
    await sleep(1500); console.log('titulek:', (await (await fetch(`${u}/session/${s.id}?directory=${encodeURIComponent(dir)}`)).json()).title); if (r?.info?.error) console.log('chyba:', JSON.stringify(r.info.error).slice(0, 300));
    console.log('dotazů na jiné modely:', cloud);
    const len = (v) => (typeof v === 'string' ? v : JSON.stringify(v || '')).length, tok = (n) => Math.round(n / 3.7);
    asks.forEach((a, i) => {
      const sys = a.messages.filter((m) => m.role === 'system').reduce((n, m) => n + len(m.content), 0), tools = len(a.tools || []), rest = a.messages.filter((m) => m.role !== 'system').reduce((n, m) => n + len(m.content) + len(m.tool_calls || ''), 0);
      console.log(`${i}: systém ${sys}, nástroje ${tools} (${(a.tools || []).length}), zprávy ${rest} znaků ≈ ${tok(sys + tools + rest)} tokenů`);
    });
    const f = asks.find((a) => a.tools?.length); if (f) console.log((f.tools).map((t) => `${t.function.name} ${len(t)}`).join(', '));
    if (out) { fs.mkdirSync(out, { recursive: true }); asks.forEach((a, i) => fs.writeFileSync(path.join(out, `${i}.json`), JSON.stringify(a, null, 1))); }
  } finally {
    if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} } else child.kill('SIGKILL');
    up.close(); out2.close(); setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} }, 1500);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
