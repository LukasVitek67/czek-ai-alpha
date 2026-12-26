// „Pracuje někde agent?“ (OpencodeServer.busy) se ptá jen složek otevřených od startu serveru (src/ocGet.js opened). Dřív se ptal
// všech projektů z historie: dotaz složku v OpenCode otevře (pluginy, MCP servery, modely), takže s 8 projekty trval 7,6 s,
// otevřel všech 8 a po 3 s hlásil „pracuje“ → změny nastavení čekaly. Skutečný OpenCode, dočasný profil.
//   OPENCODE_BIN=<opencode> node test/oc-busy-projects.js
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), { execFileSync } = require('child_process');
require('./opencode-bin').requireOpencode();
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-busy-'))), x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
Object.assign(process.env, { XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: path.join(os.tmpdir(), 'czek-real-cache') }); delete process.env.OPENCODE_CONFIG_DIR; delete process.env.OPENCODE_DATA_DIR;
const { OpencodeServer } = require('../src/opencodeServer'), { ocGet } = require('../src/ocGet'), { ocFetch } = require('../src/ocFetch');
const created = () => { const d = path.join(base, 'data', 'opencode', 'log'); return fs.existsSync(d) ? fs.readdirSync(d).reduce((n, f) => n + (fs.readFileSync(path.join(d, f), 'utf8').match(/creating instance/g) || []).length, 0) : 0; };
const free = () => new Promise((r) => { const s = require('net').createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
(async () => {
  let open = 0; const model = http.createServer((q, r) => { q.resume(); open++; r.on('close', () => { open--; }); }); await new Promise((r) => model.listen(0, '127.0.0.1', r)); // model, který nikdy neodpoví = agent pracuje
  fs.mkdirSync(path.join(base, 'config', 'opencode'), { recursive: true }); fs.writeFileSync(path.join(base, 'config', 'opencode', 'opencode.json'), JSON.stringify({ model: 'zk/jeden', small_model: 'zk/jeden', provider: { zk: { name: 'Z', npm: '@ai-sdk/openai-compatible', options: { baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'x' }, models: { jeden: { name: 'Jeden' } } } } }));
  const dirs = []; for (let i = 0; i < 6; i++) { const d = x('projekt' + i), git = (...a) => execFileSync('git', ['-C', d, ...a], { stdio: 'ignore' }); git('init'); fs.writeFileSync(path.join(d, 'a.txt'), 'x' + i); git('add', '.'); git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-m', 'x'); dirs.push(d); }
  const q = (d) => '?directory=' + encodeURIComponent(d); let s = new OpencodeServer();
  try {
    await s.start(await free(), base); for (const d of dirs) await fetch(`${s.url}session${q(d)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then((r) => r.json());
    assert(JSON.parse(await (await fetch(s.url + 'project')).text()).length >= 6, 'projekty v historii'); await s.stop(); await wait(1200);
    s = new OpencodeServer(); await s.start(await free(), base); await ocGet(`${s.url}session/status${q(dirs[0])}`, 20000); await ocGet(`${s.url}session/status`, 20000); await wait(1500); // výchozí složka serveru je v appce otevřená vždy; log se zapisuje se zpožděním
    const before = created(), t = Date.now(); assert.strictEqual(await s.busy(), false, 'nikde nic neběží'); const ms = Date.now() - t; await wait(1500); assert.strictEqual(created() - before, 0, 'kontrola nesmí otevírat další složky'); assert(ms < 2500, `kontrola trvala ${ms} ms`);
    // složka otevřená oknem (dotaz přes ocFetch) s pracujícím agentem se pozná
    const ses = { fetch: (r, o) => fetch(r, { ...(o?.signal ? { signal: o.signal } : {}) }) }, post = (p, b) => ocFetch(ses, new Request(s.url + p + q(dirs[3]), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }));
    const chat = await (await post('session', {})).json(); await post(`session/${chat.id}/prompt_async`, { parts: [{ type: 'text', text: 'ahoj' }] });
    for (let i = 0; i < 60 && !open; i++) await wait(250); assert(open, 'model dostal dotaz'); assert.strictEqual(await s.busy(), true, 'pracující agent ve složce okna');
    console.log(`oc-busy-projects OK (6 projektů v historii: ${ms} ms, 0 zbytečně otevřených složek, pracující agent poznaný)`);
  } finally { await s.stop(); model.closeAllConnections(); model.close(); await wait(500); try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 3 }); } catch { /* zamčené */ } }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
