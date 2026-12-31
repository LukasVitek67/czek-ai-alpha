// Skutečný OpenCode + czek-guard + falešný model: read se seznamem souborů (jedno volání, všechny soubory) a seznam úkolů
// vedený parametry plan a step u běžných nástrojů, bez jediného kroku navíc.   OPENCODE_BIN=<opencode> node test/oc-plan.js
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
  const PLAN = ['Projít projekt', 'Přidat funkci', 'Spustit kontrolu'];
  const steps = [
    { name: 'glob', args: { pattern: '**/*.js' } },
    { name: 'read', args: { files: ['a.js', 'b.js:10-12', 'c.js'], plan: PLAN, step: 1 } },
    { name: 'edit', args: { filePath: path.join(proj, 'a.js'), oldString: 'a = 1', newString: 'a = 2', step: 2 } },
    { name: 'read', args: { files: ['neni.js'], step: 2 } },
    { name: 'bash', args: { command: 'echo ok', step: 3 } },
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
    if (process.env.DEBUG) { console.log(JSON.stringify(parts.map((p) => [p.tool, p.state.input, p.state.metadata?.czekPlan?.length, p.state.status, p.state.title]), null, 1)); console.log(JSON.stringify(seen[2].messages.slice(-4), null, 1).slice(0, 3500)); console.log(history); }
    if (process.env.TOOLS) fs.writeFileSync(process.env.TOOLS, JSON.stringify(seen[0].tools));
    const tool = (n) => seen[0].tools.find((t) => t.function.name === n)?.function;
    assert.deepStrictEqual(Object.keys(tool('read').parameters.properties), ['files', 'plan', 'step']); assert.ok(!tool('read_many'), 'read_many už není'); assert.deepStrictEqual(tool('read').parameters.required, ['files']); assert.ok(tool('bash').parameters.properties.step && !tool('bash').parameters.required.includes('step'));
    const last = (j) => j.messages.filter((m) => m.role === 'tool').at(-1).content, calls = (j) => j.messages.filter((m) => m.tool_calls).map((m) => JSON.parse(m.tool_calls[0].function.arguments));
    assert.match(String(last(seen[1])), /Add `plan`/, 'po prvním nástroji si řekneme o seznam');
    const r = String(last(seen[2])); assert.ok(/export const a = 1/.test(r) && /b59 = 59/.test(r) && /export const c = 3/.test(r), 'všechny tři soubory v jednom výsledku'); assert.ok(!/Add `plan`/.test(r));
    assert.deepStrictEqual(calls(seen[2])[1].files, ['a.js', 'b.js:10-12', 'c.js'], 'model svoje volání vidí tak, jak ho poslal'); assert.deepStrictEqual(calls(seen[2])[1].plan, PLAN); assert.ok(!('filePath' in calls(seen[2])[1]));
    assert.strictEqual(calls(seen[3])[2].step, 2); assert.strictEqual(fs.readFileSync(path.join(proj, 'a.js'), 'utf8'), 'export const a = 2;\n');
    assert.match(String(last(seen[4])), /not found/i, 'chybějící soubor'); assert.deepStrictEqual(calls(seen[4])[3].files, ['neni.js'], 'i po chybě');
    assert.strictEqual(parts.length, steps.length, 'seznam nestál žádné volání navíc');
    assert.ok(history.includes('now todo todo') && history.includes('done now todo') && history.includes('done done now') && history.at(-1) === 'done done done konec', 'průběh: ' + history.join(' | '));
    console.log('oc-plan OK (read se seznamem, plán a kroky bez volání navíc, historie beze změny)');
  } finally {
    if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} } else child.kill('SIGKILL');
    up.close(); await wait(800); try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
  }
})().catch((e) => { console.error(e.message || e); process.exit(1); });
