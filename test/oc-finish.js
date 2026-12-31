// Skutečné OpenCode + falešný model, který má hotovo a neumí skončit (jako Nemotron 31. 12. 2026: 22 kroků `echo "Task complete"`,
// nástroj `finish`, znovu testy). Hlídač ho má zastavit, vzít mu nástroje a dostat z něj závěrečnou zprávu.
//   OPENCODE_BIN=<opencode> node test/oc-finish.js          CZEK_FINISH=0 = staré chování (běží do stropu)
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), net = require('net');
const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');
require('./opencode-bin').requireOpencode();
const OFF = process.env.CZEK_FINISH === '0', CAP = 40, sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-finish-'))), x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'), OPENCODE_DISABLE_CLAUDE_CODE: '1', OPENCODE_DISABLE_EXTERNAL_SKILLS: '1', CZEK_GUARD_LOG: path.join(base, 'guard.jsonl') });
  delete env.OPENCODE_CONFIG_DIR; delete process.env.OPENCODE_CONFIG_DIR; process.env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME;
  const proj = x('proj'); env.PWD = proj; fs.mkdirSync(path.join(proj, 'test'));
  fs.writeFileSync(path.join(proj, 'package.json'), '{"name":"a","scripts":{"test":"node --test"}}'); fs.writeFileSync(path.join(proj, 'test/a.test.js'), "require('node:test')('ok', () => {});\n");
  const bash = (command) => ({ name: 'bash', arguments: { command, description: 'x' } });
  const script = [bash(`cd ${proj} && npm test 2>&1`), // cesta s lomítky bez uvozovek: bez winpath.mjs propadne a testy by neprošly
    bash('echo "Task complete"'), { name: 'finish', arguments: { result: 'done' } }, bash('npm test 2>&1 | tail -4'), bash('echo "Done - all tests pass"')];
  const seen = [];
  const up = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
    if (!req.url.includes('chat/completions')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[]}'); return; }
    const j = JSON.parse(b), title = !(j.tools || []).length && !JSON.stringify(j.messages).includes('czek-ai: the work is finished');
    const ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`; res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (title) { res.end(ch({ role: 'assistant', content: 'Title' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n'); return; }
    const tools = (j.tools || []).map((t) => t.function.name); seen.push({ tools, last: JSON.stringify(j.messages.at(-1)), system: j.messages.filter((m) => m.role === 'system').map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n') });
    if (!tools.length || seen.length > CAP) { res.end(ch({ role: 'assistant', content: 'Hotovo: funkce je napsaná, `npm test` prošel.' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n'); return; }
    const c = seen.length <= script.length ? script[seen.length - 1] : bash(`echo "Task complete ${seen.length}"`);
    res.end(ch({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_' + seen.length, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.arguments) } }] }, null) + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
  }); }); await new Promise((r) => up.listen(0, '127.0.0.1', r));
  require('../src/opencode').writeConfig(up.address().port, [], { tiers: [{ id: 'max', name: 'Max', keys: [] }], snapshotOff: true });
  const port = await new Promise((ok) => { const n = net.createServer().listen(0, '127.0.0.1', () => { const p = n.address().port; n.close(() => ok(p)); }); });
  const child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' }), u = `http://127.0.0.1:${port}`, q = '?directory=' + encodeURIComponent(proj);
  const post = (p, body) => fetch(u + p + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const go = async (id, text) => { await post(`/session/${id}/prompt_async`, { model: { providerID: 'zdarma', modelID: 'max' }, parts: [{ type: 'text', text }] }); for (let last = -1, quiet = 0, t = Date.now(); Date.now() - t < 100000 && quiet < 14;) { await sleep(500); quiet = seen.length === last ? quiet + 1 : 0; last = seen.length; } };
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok) break; } catch {} await sleep(400); }
    const s = await (await post('/session', {})).json(); await go(s.id, 'Napiš funkci a ať projdou testy.');
    const msgs = await (await fetch(u + `/session/${s.id}/message` + q)).json(), text = msgs.at(-1).parts.filter((p) => p.type === 'text').map((p) => p.text).join(' '), n = seen.length;
    console.log(JSON.stringify({ hlidac: !OFF, volani: n, posledni: text.slice(0, 80), nastroju: seen.at(-1).tools.length }));
    if (OFF) { assert.ok(n >= CAP); console.log('staré chování: běží do stropu'); return; }
    assert.ok(n <= 7, 'volání modelu: ' + n); assert.match(text, /^Hotovo/); assert.equal(seen.at(-1).tools.length, 0, 'závěrečná zpráva bez nástrojů: ' + seen.at(-1).tools);
    assert.ok(seen.some((r) => /user does not see it/.test(r.last)), 'poznámka k echo'); assert.ok(seen.some((r) => /no `finish` tool and none is needed/.test(r.last)), 'poznámka k nástroji finish');
    // seznam souborů na začátku chatu (filelist.mjs): celý malý projekt a v každém dotazu stejný, i když mezitím soubor přibyl
    assert.match(seen[0].system, /every file[^]*package\.json[^]*test\/: a\.test\.js/, 'soubory projektu v prvním dotazu'); fs.writeFileSync(path.join(proj, 'novy.js'), '1');
    await go(s.id, 'A teď ještě přidej druhou funkci.'); assert.equal(seen[n].system.split('# Project folder')[1], seen[0].system.split('# Project folder')[1], 'začátek dotazu se nemění'); assert.ok(seen[n].tools.includes('bash'), 'další zpráva uživatele má nástroje zpátky');
    if (process.platform === 'win32') assert.match(seen[1].last, /pass 1/, 'příkaz s cestou z Windows proběhl: ' + seen[1].last.slice(0, 300));
    console.log(`oc-finish OK (${n} volání modelu, bez opravy strop ${CAP})`);
  } finally { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} up.close(); setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} process.exit(); }, 1200); }
})().catch((e) => { console.error(e); process.exitCode = 1; });
