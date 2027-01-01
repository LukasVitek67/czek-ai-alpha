// Seznam poskytovatelů pro okno (src/ocProviders.js + src/ocFetch.js) na skutečném OpenCode: okno dostane za zlomek času stejné připojené
// služby a modely jako z celého katalogu, k tomu jména ostatních; server mezitím odpovídá na další dotazy. Nic se nestahuje, dočasný profil.
//   OPENCODE_BIN=<opencode> node test/oc-provider-list.js
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), { spawn, execFileSync } = require('child_process'), P = require('../src/ocProviders'), { ocFetch } = require('../src/ocFetch'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
// stejné dotazy naráz = jedna odpověď; pozdější, jiná složka a chyba zvlášť
const together = async () => {
  let n = 0, code = 200; const srv = require('http').createServer((q, s) => { n++; const k = n; setTimeout(() => { s.writeHead(code, { 'content-type': 'application/json' }); s.end(JSON.stringify({ k })); }, 400); }); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const u = `http://127.0.0.1:${srv.address().port}`, get = (p, h = {}) => ocFetch({}, new Request(u + p, { headers: { accept: 'application/json', ...h } })).then(async (r) => [r.status, (await r.json()).k]);
  const a = get('/agent?directory=x'), b = get('/agent?directory=x'), c = get('/agent?directory=y'), d = get('/agent?directory=x', { 'x-opencode-directory': 'z' }); await wait(250); const e = get('/agent?directory=x');
  assert.strictEqual((await a)[0], 200); assert.deepStrictEqual(await a, await b, 'stejné dotazy naráz = jedna odpověď'); assert.strictEqual(new Set([(await a)[1], (await c)[1], (await d)[1], (await e)[1]]).size, 4, 'jiná složka i pozdější dotaz dostanou svou odpověď');
  const stop = new AbortController(), f = ocFetch({}, new Request(u + '/agent', { signal: stop.signal })).catch(() => 'zrušeno'), g = get('/agent'); await wait(50); stop.abort(); assert.strictEqual((await g)[0], 200, 'zrušený dotaz nevezme odpověď druhému'); await f; code = 499; assert.deepStrictEqual((await Promise.all([get('/agent'), get('/agent')])).map((x) => x[0]), [499, 499]); srv.close(); srv.closeAllConnections();
};
// tvar odpovědi bez serveru
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-prov-')); fs.writeFileSync(path.join(dir, 'oc-services.json'), JSON.stringify({ version: '1', at: Date.now(), names: [['a', 'Alfa'], ['b', 'Beta'], 'vadné'] })); P.init(dir, '1');
const w = P.widen({ providers: [{ id: 'a', name: 'Moje', models: { m: {} } }], default: { a: 'm' } }); assert.deepStrictEqual([w.connected, w.default, w.all.map((p) => [p.id, p.name, Object.keys(p.models).length])], [['a'], { a: 'm' }, [['a', 'Moje', 1], ['b', 'Beta', 0]]]);
assert.deepStrictEqual(P.widen(null), { all: [{ id: 'a', name: 'Alfa', source: 'custom', env: [], options: {}, models: {} }, { id: 'b', name: 'Beta', source: 'custom', env: [], options: {}, models: {} }], default: {}, connected: [] }, 'rozbitá odpověď okno neshodí');
assert.strictEqual(P.shortUrl('http://127.0.0.1:1/provider?directory=C%3A%2Fx'), 'http://127.0.0.1:1/config/providers?directory=C%3A%2Fx'); for (const u of ['/provider/auth', '/provider/x/oauth/authorize', '/config', '/api/provider']) assert.strictEqual(P.shortUrl('http://127.0.0.1:1' + u), null, u);
fs.rmSync(path.join(dir, 'oc-services.json'));
(async () => {
  await together();
  const env = { ...process.env }; for (const k of ['CONFIG', 'DATA', 'STATE', 'CACHE']) { env[`XDG_${k}_HOME`] = path.join(dir, k); fs.mkdirSync(env[`XDG_${k}_HOME`]); } delete env.OPENCODE_CONFIG_DIR; const cwd = path.join(dir, 'projekt'); fs.mkdirSync(cwd); fs.mkdirSync(path.join(dir, 'CONFIG', 'opencode'));
  fs.writeFileSync(path.join(dir, 'CONFIG', 'opencode', 'opencode.json'), JSON.stringify({ provider: { moje: { npm: '@ai-sdk/openai-compatible', name: 'Moje služba', options: { baseURL: 'http://127.0.0.1:9/v1', apiKey: 'x' }, models: { jedna: { name: 'Jedna' }, dva: { name: 'Dva', reasoning: true } } } } }));
  const port = Number(execFileSync(process.execPath, ['-e', 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'], { encoding: 'utf8' })), u = `http://127.0.0.1:${port}`, child = spawn(process.env.OPENCODE_BIN || require('../src/opencodeServer').findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd, env, stdio: 'ignore', windowsHide: true });
  const ses = { fetch: (r, o) => fetch(r.url, { method: r.method, headers: r.headers, signal: o.signal }) }, q = '?directory=' + encodeURIComponent(cwd), win = (p) => ocFetch(ses, new Request(u + p, { headers: { accept: 'application/json' } })).then((r) => { assert.strictEqual(r.status, 200, p); return r.json(); });
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(u + '/global/health', { signal: AbortSignal.timeout(2000) }); break; } catch { await wait(300); } } await win('/provider' + q);
    let t = Date.now(); const full = await (await fetch(u + '/provider' + q)).json(), slow = Date.now() - t; assert.ok(full.all.length > 50, 'katalog je velký');
    P.init(dir, '1'); assert.strictEqual(await P.remember(u), true); assert.strictEqual(await P.remember(u), false, 'jen jednou za týden'); P.init(dir, '1'); assert.strictEqual(await P.remember(u), false, 'i po restartu appky');
    t = Date.now(); const five = Promise.all(Array.from({ length: 5 }, () => win('/provider' + q))), side = win('/path' + q).then(() => Date.now() - t), small = (await five)[0], quick = Date.now() - t;
    const pick = (l) => JSON.stringify(l.all.filter((p) => l.connected.includes(p.id)).sort((a, b) => (a.id < b.id ? -1 : 1))); assert.deepStrictEqual([...small.connected].sort(), [...full.connected].sort()); assert.ok(small.connected.includes('moje')); assert.strictEqual(pick(small), pick(full), 'připojené služby a modely beze změny');
    assert.deepStrictEqual(small.all.map((p) => p.id).sort(), full.all.map((p) => p.id).sort(), 'v dialogu Připojit nic nechybí'); for (const id of small.connected) assert.strictEqual(small.default[id], full.default[id]); assert.ok(quick < slow, `pětkrát malý seznam (${quick} ms) je rychlejší než jednou celý (${slow} ms)`);
    console.log(`oc-providers OK (celý katalog ${slow} ms, pět dotazů okna ${quick} ms, souběžný dotaz ${await side} ms, ${Math.round(JSON.stringify(full).length / 1024)} → ${Math.round(JSON.stringify(small).length / 1024)} kB)`);
  } finally { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { child.kill('SIGKILL'); } await wait(700); try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* uklidí se příště */ } }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
