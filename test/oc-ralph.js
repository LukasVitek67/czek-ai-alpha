// Skutečný OpenCode (izolované XDG) + falešný model:
//  1) /ralph posílá úkol znovu, dokud model nenapíše <promise>DONE</promise>, 2) skončí na --max, 3) skončí, když se ptá
//  4) zápis se zástupným komentářem („// ... rest of the code“) guard odmítne a model soubor napíše celý
//  5) „ostatní stránky si můžete přidat“ → guard jednou pošle výzvu to dodělat
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const net = require('net');
const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');
require('./opencode-bin').requireOpencode();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// start = { command, args } nebo { text }; reply(n, { lastUser, messages, proj }) → text | { tool, args }
async function scenario(name, port, start, reply, waitMs = 7000) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-ocralph-')));
  const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache') });
  delete env.OPENCODE_CONFIG_DIR;
  process.env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME;
  delete process.env.OPENCODE_CONFIG_DIR;
  const guardLog = path.join(base, 'guard.jsonl');
  env.CZEK_GUARD_LOG = guardLog;
  const proj = x('proj');
  const users = []; const asked = []; let n = 0;
  const up = http.createServer((req, res) => {
    let b = ''; req.setEncoding('utf8'); req.on('data', (c) => { b += c; });
    req.on('end', () => {
      if (!req.url.includes('chat/completions')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[]}'); return; }
      const j = JSON.parse(b);
      const ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (!(j.tools || []).length) { res.end(ch({ role: 'assistant', content: 'Title' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n'); return; }
      n++;
      const text = (m) => (typeof m?.content === 'string' ? m.content : JSON.stringify(m?.content || ''));
      const lastUser = text([...j.messages].reverse().find((m) => m.role === 'user'));
      users.push(lastUser); asked.push(j.messages);
      const r = reply(n, { lastUser, messages: j.messages, proj });
      if (r.tool) { res.end(ch({ role: 'assistant', tool_calls: [{ index: 0, id: 'c' + n, type: 'function', function: { name: r.tool, arguments: JSON.stringify(r.args) } }] }, null) + ch({}, 'tool_calls') + 'data: [DONE]\n\n'); return; }
      if (r.hang) { res.write(ch({ role: 'assistant', content: r.hang }, null)); return; } // odpověď běží, dokud ji někdo nezastaví
      res.end(ch({ role: 'assistant', content: r }, null) + ch({}, 'stop') + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const oc = require('../src/opencode');
  process.env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME; // případy běží souběžně; od tohoto řádku po spawn není await
  oc.writeConfig(up.address().port, [], { tiers: [{ id: 'max', name: 'Max', keys: [] }], snapshotOff: true, dcp: false, fullAuto: true });
  env.PWD = proj;
  const child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' });
  const u = `http://127.0.0.1:${port}`;
  const q = '?directory=' + encodeURIComponent(proj);
  const post = async (p, body) => { const r = await fetch(u + p + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(60000) }); const t = await r.text(); if (!r.ok) throw new Error(`${p} → ${r.status} ${t.slice(0, 300)}`); return t ? JSON.parse(t) : null; };
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok) break; } catch {} await sleep(500); }
    const commands = await (await fetch(u + '/command' + q, { signal: AbortSignal.timeout(60000) })).json();
    const s = await post('/session', {});
    if (start.command) await post(`/session/${s.id}/command`, { command: start.command, arguments: start.args, model: 'zdarma/max' });
    else await post(`/session/${s.id}/message`, { model: { providerID: 'zdarma', modelID: 'max' }, parts: [{ type: 'text', text: start.text }] });
    if (start.stopAt) { for (let i = 0; i < 100 && n < start.stopAt; i++) await sleep(200); await sleep(1000); await post(`/session/${s.id}/abort`, {}); }
    await sleep(waitMs);
    const log =fs.existsSync(guardLog) ? fs.readFileSync(guardLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
    if (process.env.DEBUG) console.log(log.map((e) => e.kind + ': ' + String(e.msg || '').slice(0, 160)).join('\n'));
    const kinds = log.map((e) => e.kind);
    console.log(`  [${name}] dotazů agenta: ${n}; guard: ${kinds.filter((k) => /^(ralph|omission|continue)/.test(k)).join(', ') || '-'}`);
    return { n, users, asked, log, kinds, proj, commands: commands.map((c) => c.name), file: (f) => { try { return fs.readFileSync(path.join(proj, f), 'utf8'); } catch { return null; } } };
  } finally {
    if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} } else { try { child.kill('SIGKILL'); } catch {} }
    up.close();
    setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} }, 1500);
  }
}

(async () => {
  const taken = (port) => new Promise((r) => { const s = net.createServer(); s.once('error', () => r(true)); s.listen(port, '127.0.0.1', () => s.close(() => r(false))); });
  const BASE = 4850 + Math.floor(Math.random() * 100);
  for (let i = 0; i < 6; i++) if (await taken(BASE + i)) { console.error(`port ${BASE + i} je obsazený`); process.exit(1); }

  // nezávislé případy (vlastní profil, port i falešný model), nejvýš 3 OpenCode najednou
  const cases = [
async () => {
  const a = await scenario('/ralph do hotova', BASE, { command: 'ralph', args: 'postav web --max 5' },
    (k) => (k < 3 ? `Udělal jsem ${k}. část.` : 'Vše ověřené. <promise>DONE</promise>'));
  for (const c of ['ralph', 'ralph-stop', 'unlazy', 'rigor', 'simple', 'minimal', 'fix-build', 'spec', 'optimize', 'ideas', 'speedrun', 'incident']) assert.ok(a.commands.includes(c), 'příkaz v nabídce: ' + c);
  assert.strictEqual(a.n, 3, 'tři kola, pak konec');
  assert.match(a.users[0], /postav web[\s\S]*<czek-ralph>/);
  assert.match(a.users[1], /czek-ai loop, round 2\/5\. Task:[\s\S]*postav web/);
  assert.match(a.users[2], /round 3\/5/);
  assert.ok(a.kinds.includes('ralph-done'));
  },
async () => {
  const b = await scenario('/ralph strop kol', BASE + 1, { command: 'ralph', args: 'oprav testy --max 2' }, () => 'Ještě to není.');
  assert.strictEqual(b.n, 2, 'jen 2 kola');
  assert.ok(b.kinds.includes('ralph-max'));
  },
async () => {
  const c = await scenario('/ralph model se ptá', BASE + 2, { command: 'ralph', args: 'udělej web' }, () => 'Jakou má mít barvu?');
  assert.strictEqual(c.n, 1, 'otázka smyčku ukončí');
  assert.ok(c.kinds.includes('ralph-ask'));
  },
async () => {
  const full = 'export function a() {\n  return 1;\n}\nexport function b() {\n  return 2;\n}\n';
  const d = await scenario('zástupný komentář', BASE + 3, { text: 'udělej soubor x.js' }, (k, { proj }) => (k === 1
    ? { tool: 'write', args: { filePath: path.join(proj, 'x.js'), content: 'export function a() {\n  return 1;\n}\n// ... rest of the code\n' } }
    : k === 2 ? { tool: 'write', args: { filePath: path.join(proj, 'x.js'), content: full } } : 'Hotovo.'));
  assert.ok(d.kinds.includes('omission'), 'zápis se zástupným komentářem odmítnut');
  assert.match(JSON.stringify(d.asked[1]), /czek-ai blocked this write/, 'model dostal důvod');
  assert.strictEqual(d.file('x.js'), full, 'nakonec je v souboru celý kód');
  },
async () => {
  const e = await scenario('odbytá odpověď', BASE + 4, { text: 'udělej mi web se třemi stránkami' }, (k) => (k === 1
    ? { tool: 'bash', args: { command: 'echo ahoj', description: 'test' } }
    : k === 2 ? 'Udělal jsem úvodní stránku. Ostatní stránky si můžete přidat podobně.' : 'Doplnil jsem všechny tři stránky.'), 12000);
  assert.strictEqual(e.n, 3, 'nástroj, odbytá odpověď, dodělání');
  assert.match(e.users[2], /You left part of the task undone/);
  },
async () => {
  // Stop uprostřed 2. kola → žádné další kolo
  const f = await scenario('/ralph a tlačítko Stop', BASE + 5, { command: 'ralph', args: 'postav web', stopAt: 2 },
    (k) => (k === 1 ? 'Ještě to není.' : { hang: 'Pracuji…' }));
  assert.strictEqual(f.n, 2, 'po Stop už žádný dotaz');
  assert.ok(f.kinds.includes('ralph-cancel'), 'smyčka zrušená');
  },
  ];
  await Promise.all([0, 1, 2].map(async () => { while (cases.length) await cases.shift()(); }));
  console.log('oc-ralph OK');
})().catch((e) => { console.error(e); process.exitCode = 1; });
