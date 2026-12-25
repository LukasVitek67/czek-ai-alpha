// Skutečný OpenCode + plugin + falešný model: snímky složky na pozadí (src/guard/snapshots.mjs) proti původnímu chování
// OpenCode (CZEK_LAZY_SNAP=0), obojí najednou na stejném projektu. Stejné musí být: otisk snímku, seznam změn u zprávy,
// „vrátit zpět“ i „obnovit“ (úprava, nový soubor s diakritikou, smazání a vytvoření příkazem, soubor mimo git, řádky
// zakončené CRLF s gitem nastaveným jako po instalaci na Windows, core.autocrlf=true). Jiná je
// jen doba kroku. Zpráva, která jen čte, nezapíše nic.
//   OPENCODE_BIN=<opencode> node test/oc-snapshots.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');
require('./opencode-bin').requireOpencode();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const NEW = 'přidaný soubor.txt', CRLF = 'řádky z Windows.txt';
const DOLLAR = "kill $$ && echo $& $` $' $1"; // OpenCode by $$ a $& při replaceAll tiše vyložil jako náhradní vzory (guard je zdvojí)

async function run(lazy) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-ocsnap-')));
  const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: path.join(os.tmpdir(), 'czek-real-cache'), OPENCODE_DATA_DIR: '' });
  delete env.OPENCODE_CONFIG_DIR; delete env.OPENCODE_DATA_DIR;
  env.CZEK_GUARD_LOG = path.join(base, 'guard.jsonl'); env.CZEK_FINISH_REVIEW = '0'; /* zpráva s kontrolou by byla další zpráva uživatele */ env.GIT_CONFIG_GLOBAL = path.join(base, 'gitconfig'); fs.writeFileSync(env.GIT_CONFIG_GLOBAL, '[core]\n\tautocrlf = true\n'); if (!lazy) env.CZEK_LAZY_SNAP = '0';
  const proj = path.join(base, 'projekt'); fs.cpSync(path.join(__dirname, 'fixtures/repo'), proj, { recursive: true });
  fs.writeFileSync(path.join(proj, '.gitignore'), '*.log\n');
  const git = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...a], { cwd: proj, windowsHide: true });
  fs.writeFileSync(path.join(proj, CRLF), 'první\r\ndruhý\r\ntřetí\r\n'); git('init', '-q'); git('add', '.'); git('commit', '-qm', 'start');
  fs.writeFileSync(path.join(proj, 'rozdělané.txt'), 'uživatelova neuložená práce\n'); // soubor, který git projektu ještě nemá
  const at = (f) => path.join(proj, f), readme = fs.readFileSync(at('README.md'), 'utf8'), line = readme.split('\n').find((l) => l.trim().length > 5);
  const state = () => { const out = {}; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name === '.git') continue; const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else out[path.relative(proj, f).replace(/\\/g, '/')] = fs.readFileSync(f, 'utf8'); } }; walk(proj); return out; };
  const start = state();
  const say = [
    [['read', { filePath: at('package.json') }], ['write', { filePath: at(NEW), content: 'verze 1\n' }], ['edit', { filePath: at('README.md'), oldString: line, newString: line + ' UPRAVENO' }], ['edit', { filePath: at(CRLF), oldString: 'druhý', newString: 'DRUHÝ' }],
      ['bash', { command: 'rm docs/ISSUE-42.md && printf ahoj > "z bashe.txt" && echo 1 > ladeni.log', description: 'soubory' }], ['read', { filePath: at('package.json') }]],
    [['write', { filePath: at(NEW), content: 'verze 2\n' }], ['write', { filePath: at('skript.sh'), content: 'A\nA\n' }], ['edit', { filePath: at('skript.sh'), oldString: 'A', newString: DOLLAR, replaceAll: true }]],
    [['read', { filePath: at('README.md') }], ['read', { filePath: at('package.json') }], ['read', { filePath: at('README.md'), limit: 3 }]],
  ];
  let turn = 0, i = 0; const seen = [];
  const up = http.createServer((req, res) => {
    req.setEncoding('utf8'); let b = ''; const came = Date.now(); req.on('data', (c) => { b += c; });
    req.on('end', () => {
      const j = JSON.parse(b || '{}'), ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [{ index: 0, delta: d, finish_reason: f }], usage: { prompt_tokens: 100, completion_tokens: 5, total_tokens: 105 } })}\n\n`;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if ((j.tools || []).length < 3) return res.end(ch({ role: 'assistant', content: 'Titulek' }, 'stop') + 'data: [DONE]\n\n');
      const t = say[turn][i++]; if (seen.length) seen.at(-1).next = came; const rec = { turn, t: t?.[0] }; seen.push(rec);
      setTimeout(() => {
        if (t) res.end(ch({ role: 'assistant', tool_calls: [{ index: 0, id: `c${turn}_${i}`, type: 'function', function: { name: t[0], arguments: JSON.stringify(t[1]) } }] }, null) + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
        else { res.write(ch({ role: 'assistant', content: 'Hotovo, ' }, null)); setTimeout(() => res.end(ch({ content: 'soubory jsou změněné.' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n'), 60); }
        rec.sent = Date.now();
      }, 400);
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const cfgDir = path.join(env.XDG_CONFIG_HOME, 'opencode'); fs.mkdirSync(cfgDir, { recursive: true });
  fs.writeFileSync(path.join(cfgDir, 'opencode.json'), JSON.stringify({ plugin: ['file:///' + path.join(__dirname, '../src/guard/index.mjs').replace(/\\/g, '/')], model: 'bench/m', small_model: 'bench/m', enabled_providers: ['bench'], permission: 'allow', share: 'disabled', autoupdate: false,
    provider: { bench: { npm: '@ai-sdk/openai-compatible', name: 'Bench', options: { baseURL: `http://127.0.0.1:${up.address().port}/v1`, apiKey: 'x' }, models: { m: { name: 'm', tool_call: true, limit: { context: 131072, output: 32000 } } } } } }));
  env.PWD = proj;
  const port = (lazy ? 5210 : 5310) + Math.floor(Math.random() * 90), u = `http://127.0.0.1:${port}`, q = '?directory=' + encodeURIComponent(proj);
  const child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' });
  const J = async (p, o = {}) => { const r = await fetch(u + p + q, { ...o, headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(60000) }); assert.ok(r.ok, `${p}: HTTP ${r.status}`); const t = await r.text(); return t ? JSON.parse(t) : null; };
  try {
    for (let k = 0; k < 200; k++) { try { await fetch(u + '/', { signal: AbortSignal.timeout(2000) }); break; } catch { await sleep(200); } }
    const ses = await J('/session', { method: 'POST', body: '{}' }), users = [], t0 = Date.now();
    for (turn = 0; turn < say.length; turn++) {
      i = 0; await J(`/session/${ses.id}/message`, { method: 'POST', body: JSON.stringify({ model: { providerID: 'bench', modelID: 'm' }, parts: [{ type: 'text', text: `krok ${turn + 1}: uprav soubory` }] }) });
      await sleep(1500); // zápis na pozadí a souhrn změn
      const all = await J(`/session/${ses.id}/message`); users.push(all.findLast((m) => m.info.role === 'user'));
    }
    const all = await J(`/session/${ses.id}/message`), after = state();
    const of = (user) => all.filter((m) => m.info.parentID === user.info.id).flatMap((m) => m.parts);
    const sum = users.map((m) => { const p = of(m); return { first: p.find((y) => y.type === 'step-start')?.snapshot, diffs: (m.info.summary?.diffs || []).map((d) => `${d.file} +${d.additions} -${d.deletions}`).sort(),
      patch: [...new Set(p.filter((y) => y.type === 'patch').flatMap((y) => y.files.map((f) => path.relative(proj, f).replace(/\\/g, '/'))))].sort(), errors: p.filter((y) => y.state?.status === 'error').map((y) => y.state.error) }; });
    // vrátit druhou zprávu, obnovit, vrátit první
    await J(`/session/${ses.id}/revert`, { method: 'POST', body: JSON.stringify({ messageID: users[1].info.id }) }); const back2 = state();
    await J(`/session/${ses.id}/unrevert`, { method: 'POST', body: '{}' }); const again = state();
    await J(`/session/${ses.id}/revert`, { method: 'POST', body: JSON.stringify({ messageID: users[0].info.id }) }); const back1 = state();
    const step = seen.filter((s) => s.next && s.t).map((s) => s.next - s.sent);
    const log = fs.existsSync(env.CZEK_GUARD_LOG) ? fs.readFileSync(env.CZEK_GUARD_LOG, 'utf8') : '';
    const dollar = all.flatMap((m) => m.parts).find((p) => p.tool === 'edit' && p.state.input.replaceAll)?.state.input.newString;
    return { dollar, start, after, back2, again, back1, sum, step: med(step), total: Date.now() - t0, log };
  } finally {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); try { child.kill(); } catch {}
    up.close(); await sleep(500); fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
}

(async () => {
  const [a, b] = await Promise.all([run(true), run(false)]);
  console.log(`mezi kroky: ${b.step} ms → ${a.step} ms`);
  for (const [k, r] of [['na pozadí', a], ['původní', b]]) console.log(k.padEnd(10), JSON.stringify(r.sum.map((s) => ({ ...s, first: s.first?.slice(0, 8) }))));
  for (const r of [a, b]) for (const s of r.sum) assert.deepStrictEqual(s.errors, []);
  assert.strictEqual(a.after[NEW], 'verze 2\n'); assert.ok(!('docs/ISSUE-42.md' in a.after) && a.after['z bashe.txt'] === 'ahoj', 'model soubory opravdu změnil');
  for (const r of [a, b]) { assert.strictEqual(r.after['skript.sh'], `${DOLLAR}\n${DOLLAR}\n`, 'edit s replaceAll zapsal přesně text modelu'); assert.strictEqual(r.dollar, DOLLAR, 'a v historii je také text modelu'); }
  assert.deepStrictEqual(a.sum.slice(0, 2).map((s) => s.first), b.sum.slice(0, 2).map((s) => s.first), 'otisk snímku je stejný jako od OpenCode');
  assert.deepStrictEqual(a.sum.map((s) => s.diffs), b.sum.map((s) => s.diffs), 'seznam změn u zprávy');
  assert.deepStrictEqual(a.sum.map((s) => s.patch), b.sum.map((s) => s.patch), 'soubory k vrácení');
  assert.deepStrictEqual(a.sum[0].patch, ['README.md', 'docs/ISSUE-42.md', NEW, CRLF, 'z bashe.txt'].sort());
  for (const r of [a, b]) { assert.strictEqual(r.after[CRLF], 'první\r\nDRUHÝ\r\ntřetí\r\n', 'úprava nechala konce řádků'); assert.strictEqual(r.back1[CRLF], r.start[CRLF], 'i po vrácení'); }
  for (const [k, r] of [['na pozadí', a], ['původní', b]]) {
    assert.strictEqual(r.back2[NEW], 'verze 1\n', k + ': vrácení druhé zprávy'); assert.deepStrictEqual(r.again, r.after, k + ': obnovení');
    const { 'ladeni.log': _, ...clean } = r.back1; assert.deepStrictEqual(clean, r.start, k + ': vrácení první zprávy = stav před agentem');
  }
  assert.ok(/složka vyfocená na pozadí/.test(a.log) && !/snapshot-(error|fallback)/.test(a.log), 'záznam guardu bez chyb');
  assert.ok(a.step < b.step / 2, `krok má být aspoň 2× kratší: ${a.step} ms proti ${b.step} ms`);
  console.log('oc-snapshots OK');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
