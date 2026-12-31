// Skutečný OpenCode + falešný model: číslo poslané jako text a jiný název klíče projdou (dřív „SchemaError(Expected
// number…)“); složka plná cizích repozitářů běží bez snímků, malý projekt vedle ní je má dál
// a má je i projekt s 8 200 soubory v commitu (0.15.135 mu je zbytečně vypínala).
// OPENCODE_BIN=<opencode> node test/oc-args.js   PRED=1 = srovnání bez toho
'use strict';
const assert = require('assert'); const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http');
const { spawn, execFileSync, spawnSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');
require('./opencode-bin').requireOpencode();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-ocargs-')));
  const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache') });
  delete env.OPENCODE_CONFIG_DIR; process.env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME; process.env.XDG_DATA_HOME = env.XDG_DATA_HOME; delete process.env.OPENCODE_CONFIG_DIR;
  const guardLog = path.join(base, 'guard.jsonl'); env.CZEK_GUARD_LOG = guardLog; if (process.env.PRED === '1') env.CZEK_BIGDIR = '0';
  const git = (d, ...a) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: d, windowsHide: true, encoding: 'utf8' }); assert.strictEqual(r.status, 0, r.stderr); };
  const make = (k, nested) => { const d = x(k); fs.writeFileSync(path.join(d, 'a.txt'), Array.from({ length: 50 }, (_, i) => `${k} radek ${i + 1}`).join('\n')); git(d, 'init', '-q'); git(d, 'add', '.'); git(d, 'commit', '-qm', k); if (nested) { const n = path.join(d, 'cizi'); fs.mkdirSync(n); fs.writeFileSync(path.join(n, 'b'), '1'); git(n, 'init', '-q'); git(n, 'add', '.'); git(n, 'commit', '-qm', 'n'); } return d; };
  const small = make('maly'), big = make('velky', true);
  const saved = x('ulozeny'); fs.writeFileSync(path.join(saved, 'a.txt'), Array.from({ length: 50 }, (_, i) => `ulozeny radek ${i + 1}`).join('\n'));
  for (let i = 0; i < 8200; i++) { const d = path.join(saved, 'd' + (i % 100)); if (i < 100) fs.mkdirSync(d); fs.writeFileSync(path.join(d, `f${i}`), 'x' + i); }
  git(saved, 'init', '-q'); git(saved, '-c', 'core.bigFileThreshold=1', '-c', 'core.autocrlf=false', 'add', '.'); git(saved, 'commit', '-qm', 'u');
  const seen = []; let n = 0;
  const up = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
    if (!req.url.includes('chat/completions')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[]}'); return; }
    const j = JSON.parse(b), ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (!(j.tools || []).length) { res.end(ch({ role: 'assistant', content: 'Title' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n'); return; }
    const results = j.messages.filter((m) => m.role === 'tool').map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content)));
    const steps = [['read', { filePath: 'a.txt', offset: '10', limit: '3' }], ['bash', { cmd: 'echo ahoj', description: 'test', timeout: '30000' }], ['write', { file_path: 'novy.txt', content: 'nový' }]];
    const s = steps[results.length];
    if (!s) { seen.push(results); res.end(ch({ role: 'assistant', content: 'Hotovo.' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n'); return; }
    res.end(ch({ role: 'assistant', tool_calls: [{ index: 0, id: 'c' + ++n, type: 'function', function: { name: s[0], arguments: JSON.stringify(s[1]) } }] }, null) + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
  }); });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  require('../src/opencode').writeConfig(up.address().port, [], { tiers: [{ id: 'max', name: 'Max', keys: [] }], snapshotOff: false, dcp: false });
  env.PWD = small; const port = 4700 + Math.floor(Math.random() * 90);
  const child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: small, env, windowsHide: true, stdio: 'ignore' });
  const u = `http://127.0.0.1:${port}`;
  const post = async (dir, p, body) => (await fetch(`${u}${p}?directory=${encodeURIComponent(dir)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok) break; } catch {} await sleep(500); }
    const snaps = {};
    for (const dir of [small, big, saved]) {
      const s = await post(dir, '/session', {});
      await post(dir, `/session/${s.id}/message`, { model: { providerID: 'zdarma', modelID: 'max' }, parts: [{ type: 'text', text: 'přečti a.txt a ulož nový soubor' }] });
      const ms = await (await fetch(`${u}/session/${s.id}/message?directory=${encodeURIComponent(dir)}`)).json();
      snaps[path.basename(dir)] = ms.flatMap((m) => m.parts).filter((p) => (p.type === 'step-start' || p.type === 'step-finish') && p.snapshot).length;
      assert.ok(fs.existsSync(path.join(dir, 'novy.txt')), 'write s file_path opravdu zapsal');
    }
    console.log('  výsledky nástrojů:', seen[0].map((t) => t.replace(/\s+/g, ' ').slice(0, 90)), '| snímky u kroků:', snaps);
    for (const r of seen) { assert.match(r[0], /radek 10/); assert.ok(/radek 50/.test(r[0]) /* malý soubor celý */ && !/SchemaError|invalid arguments/.test(r.join())); assert.match(r[1], /ahoj/); }
    assert.ok(snaps.maly > 0, 'malý projekt má snímky (vrácení změn)');
    assert.ok(snaps.ulozeny > 0, 'velký projekt v commitu má snímky');
    if (process.env.PRED !== '1') assert.strictEqual(snaps.velky, 0, 'složka s cizími repozitáři bez snímků');
    console.log('oc-args OK');
  } finally {
    if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} } else { try { child.kill('SIGKILL'); } catch {} }
    up.close(); setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} }, 1500);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
