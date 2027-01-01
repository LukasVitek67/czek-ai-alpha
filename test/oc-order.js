// Skutečný OpenCode: příkaz a čtení počkají na úpravy ze stejné odpovědi modelu (src/guard/order.mjs). Úprava tu čeká na svolení, takže bez
// pojistky by se příkaz spustil nad starým souborem.   OPENCODE_BIN=<opencode> node test/oc-order.js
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
  fs.writeFileSync(path.join(proj, 'README.md'), '# X\n\n## Domluvy\n\n- Nikde nepoužívej `Date.now()`, čas dodá volající.\n');
  fs.writeFileSync(path.join(proj, 'a.js'), 'export const a = 1;\n'); fs.writeFileSync(path.join(proj, 'b.js'), Array.from({ length: 60 }, (_, i) => `const b${i} = ${i};`).join('\n')); fs.writeFileSync(path.join(proj, 'c.js'), 'export const c = 3;\n');
  const steps = [
    [{ name: 'write', args: { filePath: path.join(proj, 'novy.txt'), content: 'NOVY-OBSAH' } }, { name: 'bash', args: { command: 'cat novy.txt', description: 'test' } }, { name: 'bash', args: { command: 'cat novy.txt a.js', description: 'test' } }],
    [{ name: 'read', args: { files: ['a.js'] } }, { name: 'edit', args: { filePath: path.join(proj, 'a.js'), oldString: 'neni tam', newString: 'x' } }, { name: 'bash', args: { command: 'echo po-chybne-uprave', description: 'test' } }],
    [{ name: 'bash', args: { command: 'echo tichy-pad; exit 3', description: 'test' } }, { name: 'bash', args: { command: 'true', description: 'test' } }], // model se dozví kód konce (src/guard/outcome.mjs)
    [{ name: 'edit', args: { filePath: path.join(proj, 'c.js'), oldString: 'c = 3;', newString: "c = 'x'.replace(/x/ '');" } }], [{ name: 'edit', args: { filePath: path.join(proj, 'c.js'), oldString: '/x/ ', newString: '/x/, ' } }], // syntaxe hned u úpravy (src/guard/syntax.mjs)
    [{ name: 'write', args: { filePath: path.join(proj, 'cas.js'), content: 'const den = (d) => d.getDate();\nconst tyden = (d) => new Date(d.getTime() + 7 * 86400000);\nmodule.exports = { den, tyden, ted: () => Date.now() };\n' } }], // src/guard/codefacts.mjs
  ];
  const seen = [];
  const up = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
    if (!req.url.includes('chat/completions')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"data":[]}'); }
    const j = JSON.parse(b), ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`; res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (!(j.tools || []).length) return res.end(ch({ role: 'assistant', content: 'Title' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n');
    const s = steps[seen.length]; seen.push(j);
    if (!s) return res.end(ch({ role: 'assistant', content: 'Funkce je přidaná a kontrola prošla.' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n');
    res.end(ch({ role: 'assistant', tool_calls: s.map((c, i) => ({ index: i, id: 'c' + seen.length + '_' + i, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } })) }, null) + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
  }); });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  require('../src/opencode').writeConfig(up.address().port, [], { tiers: [{ id: 'max', name: 'Max', keys: [] }], snapshotOff: true, dcp: false });
  { const f = path.join(env.XDG_CONFIG_HOME, 'opencode', 'opencode.json'), c = JSON.parse(fs.readFileSync(f, 'utf8')); c.permission = { edit: 'ask', bash: 'allow', read: 'allow' }; fs.writeFileSync(f, JSON.stringify(c)); }
  const port = 4900 + Math.floor(Math.random() * 90), child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' }), u = `http://127.0.0.1:${port}`, q = '?directory=' + encodeURIComponent(proj);
  const post = async (p, body) => (await fetch(u + p + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  const track = new PlanTracker(), history = [];
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok) break; } catch {} await wait(500); }
    (async () => { try { const r = await fetch(u + '/global/event'), dec = new TextDecoder(); let buf = ''; for await (const c of r.body) { buf += dec.decode(c, { stream: true }); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const l = buf.slice(0, i).split('\n').find((y) => y.startsWith('data:')); buf = buf.slice(i + 2); if (!l) continue; const p = JSON.parse(l.slice(5)).payload; track.event(p); const g = track.get(sid); const k = g && g.items.map((y) => y.status).join(' ') + (g.over ? ' konec' : ''); if (k && history.at(-1) !== k) history.push(k); } } } catch {} })();
    var sid = (await post('/session', {})).id;
    let on = true; (async () => { while (on) { for (const p of await (await fetch(u + '/permission' + q)).json().catch(() => [])) { await wait(1500); await post(`/permission/${p.id}/reply`, { reply: 'once' }).catch(() => {}); } await wait(100); } })().catch(() => {}); // uživatel povolí po 1,5 s
    await post(`/session/${sid}/message`, { model: { providerID: 'zdarma', modelID: 'max' }, parts: [{ type: 'text', text: 'Přidej do projektu funkci na storno rezervace, uprav k ní rozhraní i testy a ověř, že všechno prochází.' }] });
    await wait(1500);
    const msgs = await (await fetch(u + `/session/${sid}/message` + q)).json(), parts = msgs.flatMap((m) => m.parts).filter((p) => p.type === 'tool');
    on = false; const told = seen.at(-1).messages.filter((m) => m.role === 'tool').map((m) => String(m.content)); if (process.env.DEBUG) console.log(told, parts.map((p) => [p.tool, p.state.status, p.state.time]));
    assert.match(told[1], /^NOVY-OBSAH/, 'příkaz viděl zapsaný soubor: ' + told[1]); assert.match(told[2], /NOVY-OBSAH[\s\S]*const a|NOVY-OBSAH[\s\S]*export const a/); assert.match(told[4], /Could not find|not match/i); assert.match(told[5], /po-chybne-uprave/); assert.match(told[6], /^tichy-pad\s*\[exit code 3\]/, 'kód konce: ' + told[6]); assert.doesNotMatch(told[7], /exit code/); assert.match(told[8], /c\.js now has a syntax error on line 1: Expected "\)"/, 'syntaxe u úpravy: ' + told[8]); assert.match(told[9], /c\.js parses again/); assert.match(told[10], /adds days as milliseconds to a local time/, told[10]); assert.match(told[10], /uses `Date\.now\(\)`, which the rules of this project forbid/);
    const t = (n) => parts[n].state.time; assert.ok(t(5).end - t(5).start < 20000, 'nepovedená úprava příkaz nezdrží');
    console.log('oc-order OK (příkaz počkal na úpravu, která čekala na svolení)');
  } finally {
    if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} } else child.kill('SIGKILL');
    up.close(); await wait(800); try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
  }
})().catch((e) => { console.error(e.message || e); process.exit(1); });
