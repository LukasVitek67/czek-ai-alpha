// Zrušený první dotaz nechá složku v OpenCode napořád rozbitou (499): bez modelů, agentů, příkazů nebo MCP. Skutečný OpenCode:
//  1) obyčejné zrušení to opravdu udělá (kdyby přestalo, ochrany nejsou potřeba);
//  2) dotazy appky po vypršení času (src/ocGet.js) a dotazy opuštěné stránky (src/ocFetch.js) složku nepokazí;
//  3) rozbitou složku appka obnoví: repair() po 499 v okně a heal() hlídače modelů (src/ocWatch.js).
//   OPENCODE_BIN=<opencode> node test/oc-cancel.js
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), { spawn, execFileSync } = require('child_process');
const { serveEnv, findOpencode } = require('../src/opencodeServer'), { ocGet } = require('../src/ocGet'), { ocFetch } = require('../src/ocFetch'), { heal, repair } = require('../src/ocWatch');
require('./opencode-bin').requireOpencode();
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-cancel-'))), x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const PARTS = ['/config/providers', '/agent', '/command', '/mcp'], q = (dir) => '?directory=' + encodeURIComponent(dir);
let n = 0; const folder = () => x('slozka' + (++n));
(async () => {
  const port = await new Promise((r) => { const s = require('net').createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); }), B = 'http://127.0.0.1:' + port;
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: path.join(os.tmpdir(), 'czek-real-cache') }); delete env.OPENCODE_CONFIG_DIR;
  fs.mkdirSync(path.join(base, 'config', 'opencode'), { recursive: true }); fs.writeFileSync(path.join(base, 'config', 'opencode', 'opencode.json'), JSON.stringify({ provider: { zk: { name: 'Zkouška', npm: '@ai-sdk/openai-compatible', options: { baseURL: 'http://127.0.0.1:9/v1', apiKey: 'x' }, models: { jeden: { name: 'Jeden' } } } } }));
  const c = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: base, env, stdio: 'ignore' });
  const state = async (dir) => { const bad = []; for (const p of PARTS) { const r = await fetch(B + p + q(dir)); await r.arrayBuffer(); if (r.status !== 200) bad.push(p + ' ' + r.status); } return bad; };
  const ses = { fetch: (r, o) => fetch(r.url, { signal: o.signal }) };
  try {
    for (let i = 0; i < 150; i++) { if (await fetch(B + '/global/config').then((r) => r.arrayBuffer().then(() => r.ok), () => false)) break; await wait(200); }
    // 1) dva způsoby, jak složku pokazit (kvůli opravám níž)
    const broken = []; for (const [p, times] of [['/config/providers', [20, 40, 70, 110]], ['/agent', [20, 40, 70, 110]]]) for (const ms of times) { const dir = folder(); await fetch(B + p + q(dir), { signal: AbortSignal.timeout(ms) }).then((r) => r.arrayBuffer()).catch(() => {}); await wait(150); if ((await state(dir)).some((s) => s.startsWith(p + ' 499'))) { broken.push([p, dir]); break; } }
    console.log('zrušený dotaz pokazil složku:', broken.map(([p]) => p).join(', ') || 'žádnou (rychlý počítač)');
    // 2) appka totéž dělá bez škody
    for (const p of PARTS) for (const ms of [10, 30, 60, 110]) {
      const a = folder(); await ocGet(B + p + q(a), ms).catch((e) => assert.strictEqual(e.name, 'TimeoutError', e.message));
      const b = folder(), left = new AbortController(); setTimeout(() => left.abort(), ms); await ocFetch(ses, new Request(B + p + q(b), { signal: left.signal })).then((r) => r.arrayBuffer()).catch(() => {});
      for (const [who, dir] of [['ocGet', a], ['ocFetch', b]]) assert.deepStrictEqual(await state(dir), [], `${who} ${p} po ${ms} ms`);
    }
    console.log(`${n} složek: vypršení času ani odchod ze stránky nic nepokazí`);
    // 3) oprava rozbité složky
    for (const [p, dir] of broken) {
      if (p === '/agent') assert.strictEqual(await repair(B, dir), true, 'složka obnovená'); else { const r = await heal(B, dir, 'zk', { wait: 200 }); assert(r.ok && r.healed && r.models === 1, 'hlídač modelů složku spravil: ' + JSON.stringify(r)); }
      assert.deepStrictEqual(await state(dir), [], p + ' po opravě');
    }
    console.log('oc-cancel OK' + (broken.length ? ` (rozbité složky spravené: ${broken.length})` : ''));
  } finally { try { execFileSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { c.kill('SIGKILL'); } await wait(300); try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 3 }); } catch { /* zamčené */ } }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
