// Skutečný OpenCode + falešný model: agent napíše stránku s mrtvým tlačítkem a skončí → czek-ai ji otevře v prohlížeči, pošle
// konkrétní chybu (CHAT=1: model stránku jen vypíše do chatu → guard ji nejdřív uloží), model ji opraví, druhá kontrola je čistá a relace skončí (žádné další dotazy).
'use strict';
const assert = require('assert'); const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http'); const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer'); require('./opencode-bin').requireOpencode();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-ocweb-'))), x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache') }); delete env.OPENCODE_CONFIG_DIR; delete process.env.OPENCODE_CONFIG_DIR;
  process.env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME; env.CZEK_GUARD_LOG = path.join(base, 'guard.jsonl'); const proj = x('proj'); env.PWD = proj; const users = [];
  const page = (js) => `<!doctype html><html lang="cs"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>t</title><h1>Hra</h1><button id="s">Start</button>${js}</html>`;
  const up = http.createServer((req, res) => { let b = ''; req.setEncoding('utf8'); req.on('data', (c) => { b += c; }); req.on('end', () => {
    if (!req.url.includes('chat/completions')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[]}'); return; }
    const j = JSON.parse(b), ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`; res.writeHead(200, { 'content-type': 'text/event-stream' });
    const say = (t) => res.end(ch({ role: 'assistant', content: t }, null) + ch({}, 'stop') + 'data: [DONE]\n\n'); if (!(j.tools || []).length) return say('Title');
    const text = (m) => (typeof m?.content === 'string' ? m.content : JSON.stringify(m?.content || '')); users.push(text([...j.messages].reverse().find((m) => m.role === 'user'))); const n = users.length;
    const write = (c) => res.end(ch({ role: 'assistant', tool_calls: [{ index: 0, id: 'c' + n, type: 'function', function: { name: 'write', arguments: JSON.stringify({ filePath: path.join(proj, 'hra.html'), content: c }) } }] }, null) + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
    if (n === 1) return process.env.CHAT === '1' ? say('Hotovo:\n```html\n' + page('<!--' + 'x'.repeat(9000) + '-->') + '\n```\nUlož jako hra.html') : write(page('')); if (n === 3) return write(page('<script>s.onclick=()=>{document.querySelector("h1").textContent="Hraje se"}</script>')); say('Hotovo, hra je v hra.html.'); }); });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const oc = require('../src/opencode'); oc.writeConfig(up.address().port, [], { tiers: [{ id: 'max', name: 'Max', keys: [] }], snapshotOff: true, dcp: false, fullAuto: true });
  const port = 4960 + Math.floor(Math.random() * 30), child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' }), u = `http://127.0.0.1:${port}`, q = '?directory=' + encodeURIComponent(proj);
  const log = () => { try { return fs.readFileSync(env.CZEK_GUARD_LOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; } }, checks = () => log().filter((e) => /^webcheck/.test(e.kind));
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok) break; } catch {} await sleep(500); }
    const post = async (p, body) => (await fetch(u + p + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(60000) })).json();
    const s = await post('/session', {}); await post(`/session/${s.id}/message`, { model: { providerID: 'zdarma', modelID: 'max' }, parts: [{ type: 'text', text: 'udělej hru do html' }] });
    for (let i = 0; i < 160 && checks().length < 2; i++) await sleep(250); await sleep(1500);
    console.log(checks().map((e) => '  ' + e.kind + ' ' + e.msg).join('\n')); if (process.env.CHAT === '1') assert.match(users[1], /czek-ai saved the page[\s\S]*hra\.html/);
    assert.strictEqual(users.length, 4, 'zápis, hotovo, oprava, hotovo – a dost');
    assert.match(users[2], /czek-ai opened your page in a real browser[\s\S]*hra\.html[\s\S]*"Start" does nothing/); assert.deepStrictEqual(checks().map((e) => e.pages?.[0].problems.length), [1, 0]);
    console.log('oc-webcheck OK (mrtvé tlačítko → konkrétní chyba → oprava → čistá kontrola → konec)');
  } finally { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} up.close(); await sleep(800); try { fs.rmSync(base, { recursive: true, force: true }); } catch {} }
})().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
