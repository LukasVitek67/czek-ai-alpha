// Skutečný OpenCode na Windows: příkaz, kterému vypršel čas. U find a grep OpenCode proces neumí ukončit a výpis zahodí; czek-guard modelu
// vrátí, co příkaz stihl vypsat, a hledání po složkách zkrátí limit na 40 s.   OPENCODE_BIN=<opencode> node test/oc-timeout.js
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer'); const { PlanTracker } = require('../src/planTracker');
require('./opencode-bin').requireOpencode();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-ocplan-'))), x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache') }); delete env.OPENCODE_CONFIG_DIR; delete process.env.OPENCODE_CONFIG_DIR;
  process.env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME; const proj = x('proj'); env.PWD = proj;
  fs.writeFileSync(path.join(proj, 'a.js'), 'export const a = 1;\n'); fs.writeFileSync(path.join(proj, 'b.js'), Array.from({ length: 60 }, (_, i) => `const b${i} = ${i};`).join('\n')); fs.writeFileSync(path.join(proj, 'c.js'), 'export const c = 3;\n');
  const steps = [
    { name: 'bash', args: { command: 'echo zacatek; find /c/Windows -name "zzz-neni-*" 2>/dev/null', timeout: 4000 } },
    { name: 'bash', args: { command: 'echo zacatek; sleep 47', timeout: 3000 } },
    { name: 'bash', args: { command: 'find . -name "*.js"', timeout: 120000 } },
  ];
  const seen = [];
  const up = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
    if (!req.url.includes('chat/completions')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"data":[]}'); }
    const j = JSON.parse(b), ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`; res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (!(j.tools || []).length) return res.end(ch({ role: 'assistant', content: 'Title' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n');
    const s = steps[seen.length]; seen.push(j);
    if (!s) return res.end(ch({ role: 'assistant', content: 'Funkce je přidaná a kontrola prošla.' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n');
    res.end(ch({ role: 'assistant', tool_calls: [{ index: 0, id: 'c' + seen.length, type: 'function', function: { name: s.name, arguments: JSON.stringify(s.args) } }] }, null) + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
  }); });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  require('../src/opencode').writeConfig(up.address().port, [], { tiers: [{ id: 'max', name: 'Max', keys: [] }], snapshotOff: true, dcp: false });
  const port = 4900 + Math.floor(Math.random() * 90), child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' }), u = `http://127.0.0.1:${port}`, q = '?directory=' + encodeURIComponent(proj);
  const post = async (p, body) => (await fetch(u + p + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  const track = new PlanTracker(), history = [];
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok) break; } catch {} await wait(500); }
    (async () => { try { const r = await fetch(u + '/global/event'), dec = new TextDecoder(); let buf = ''; for await (const c of r.body) { buf += dec.decode(c, { stream: true }); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const l = buf.slice(0, i).split('\n').find((y) => y.startsWith('data:')); buf = buf.slice(i + 2); if (!l) continue; const p = JSON.parse(l.slice(5)).payload; track.event(p); const g = track.get(sid); const k = g && g.items.map((y) => y.status).join(' ') + (g.over ? ' konec' : ''); if (k && history.at(-1) !== k) history.push(k); } } } catch {} })();
    var sid = (await post('/session', {})).id;
    await post(`/session/${sid}/message`, { model: { providerID: 'zdarma', modelID: 'max' }, parts: [{ type: 'text', text: 'Přidej do projektu funkci na storno rezervace, uprav k ní rozhraní i testy a ověř, že všechno prochází.' }] });
    await wait(1500);
    const msgs = await (await fetch(u + `/session/${sid}/message` + q)).json(), parts = msgs.flatMap((m) => m.parts).filter((p) => p.type === 'tool');
    const told = seen.at(-1).messages.filter((m) => m.role === 'tool').map((m) => String(m.content)); if (process.env.DEBUG) console.log(told);
    assert.strictEqual(told.length, 3); assert.ok(!told.some((t) => /ChildProcess\.kill/.test(t)), 'model nevidí vnitřní chybu');
    assert.match(told[0], /time limit|exceeding timeout/); assert.match(told[0], /zacatek/); if (parts[0].state.status === 'error') assert.match(told[0], /grep or glob tool/);
    assert.match(told[1], /time limit \(3 s\)[\s\S]*zacatek|zacatek[\s\S]*exceeding timeout 3000 ms/); assert.match(told[2], /a\.js/); assert.strictEqual(parts[2].state.input.timeout, 40000, 'hledání má kratší limit');
    console.log('oc-timeout OK (' + (parts[0].state.status === 'error' ? 'výpis vrácený z uloženého kroku' : 'OpenCode příkaz ukončilo samo') + ')');
  } finally {
    if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} } else child.kill('SIGKILL');
    up.close(); await wait(800); try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
  }
})().catch((e) => { console.error(e.message || e); process.exit(1); });
