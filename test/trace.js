// Záznam úplně všeho (src/guard/trace.cjs): síť v Nodu beze zásahu do spojení, proudy po kouskách, klíče nikdy, stejný text jednou, programy, soubory,
// háčky hlídače, vypnuto = nic.   node test/trace.js     V Bunu (OpenCode) se spustí znovu část s fetch: OPENCODE_BIN=<opencode>
'use strict';
const bun = !!globalThis.Bun, assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), zlib = require('zlib'), cp = require('child_process');
const { Trace, tapNode, tapFetch, tapSpawn, tapFiles, tapHooks } = require('../src/guard/trace.cjs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-trace-')), T = new Trace({ dir, name: 'zk', secrets: () => ['tajneheslo-uzivatele-1', 'tajneheslo-uzivatele-1-delsi'] }), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const read = () => { T.flushSync(); const all = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')), raw = all.map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join(''), lines = raw.split('\n').filter(Boolean).map((l) => JSON.parse(l)), texts = new Map(lines.filter((l) => l.h).map((l) => [l.h, l.s ?? l.j])); const open = (v) => (v && typeof v === 'object' ? (v.$ ? texts.get(v.$) : v.$j ? open(texts.get(v.$j)) : Array.isArray(v) ? v.map(open) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, open(x)]))) : v); return { raw, recs: lines.filter((l) => l.t).map((l) => ({ ...l, d: open(l.d) })), texts }; };
const KLIC = 'zvlastni.klic.bez.tvaru.9f8e7d6c5b4a', dlouhy = 'Dlouhá zpráva s háčky. '.repeat(200);
const srv = http.createServer((q, r) => { let b = ''; q.on('data', (c) => (b += c)); q.on('end', async () => {
  if (q.url.startsWith('/proud')) { r.writeHead(200, { 'content-type': 'text/event-stream' }); for (let i = 0; i < 4; i++) { r.write(`data: {"kus":${i}}\n\n`); await wait(600); } return r.end('data: [DONE]\n\n'); }
  if (q.url.startsWith('/gzip')) { r.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip' }); return r.end(zlib.gzipSync(JSON.stringify({ zabaleno: 'ano', text: dlouhy }))); }
  if (q.url.startsWith('/obrazek')) { r.writeHead(200, { 'content-type': 'image/png' }); return r.end(Buffer.alloc(5000, 1)); }
  r.writeHead(q.url.startsWith('/chyba') ? 500 : 200, { 'content-type': 'application/json', 'set-cookie': 'sid=supertajne123' }); r.end(JSON.stringify({ ok: true, delka: b.length, access_token: 'abcdef123456' })); }); });
(async () => {
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const u = `http://127.0.0.1:${srv.address().port}`, H = { 'content-type': 'application/json', authorization: 'Bearer ' + KLIC };
  if (bun) tapFetch(T); else { tapNode(T, { skip: (x) => /tajna-cesta/.test(x) }); tapSpawn(T); tapFiles(T, (p) => p.startsWith(dir)); }
  await (await fetch(u + '/pred')).text(); T.flushSync(); assert.deepStrictEqual(fs.readdirSync(dir), [], 'vypnuto = nic'); T.set(true);
  const body = JSON.stringify({ model: 'm', password: 'hesloheslo', messages: [{ role: 'user', content: dlouhy }, { role: 'assistant', content: 'klíč je ' + KLIC + ' a tajneheslo-uzivatele-1' }] }), t0 = Date.now();
  const a = await fetch(u + '/post?key=AbCdEf123456&x=1', { method: 'POST', headers: H, body }); assert.strictEqual(a.url, u + '/post?key=AbCdEf123456&x=1'); assert.strictEqual((await a.json()).ok, true); await (await fetch(u + '/post', { method: 'POST', headers: H, body })).text();
  assert.strictEqual((await (await fetch(u + '/gzip')).json()).text, dlouhy); assert.strictEqual((await (await fetch(u + '/obrazek')).arrayBuffer()).byteLength, 5000); await (await fetch(u + '/chyba')).text(); await fetch('http://127.0.0.1:59999/nikdo').catch(() => {});
  const s = await fetch(u + '/proud'), casy = []; for await (const c of s.body) casy.push(Date.now() - t0, c.length); assert.ok(casy.length >= 8, 'kousky dojdou hned, ne najednou'); const ac = new AbortController(), z = await fetch(u + '/proud', { signal: ac.signal }), rd = z.body.getReader(); await rd.read(); ac.abort(); await rd.read().catch(() => {});
  if (!bun) {
    await new Promise((ok, no) => { const q = http.request(u + '/klient', { method: 'POST', headers: H }, (r) => { let x = ''; r.on('data', (c) => (x += c)).on('end', () => (/"delka":5/.test(x) ? ok() : no(new Error(x)))); }); q.write('ab'); q.end('cde'); }); await new Promise((ok) => http.get(u + '/neceteny', () => ok())); await (await fetch(u + '/tajna-cesta')).text();
    await new Promise((r) => cp.execFile(process.execPath, ['-e', 'process.exit(3)'], () => r())); cp.spawnSync(process.execPath, ['-v']); fs.writeFileSync(path.join(os.tmpdir(), 'czek-trace-x.txt'), 'ahoj'); await fs.promises.rm(path.join(os.tmpdir(), 'czek-trace-x.txt'));
  }
  const hooks = tapHooks(T, { event: async () => {}, 'tool.execute.before': async (i, o) => { o.args.command = 'opraveno'; }, 'experimental.chat.messages.transform': async (_i, o) => { o.messages[1] = { ...o.messages[1], parts: [{ type: 'text', text: 'jiný' }] }; }, zastav: async () => { throw new Error('stop'); } });
  await hooks['tool.execute.before']({ tool: 'bash', sessionID: 's1' }, { args: { command: 'puvodni' } }); await hooks['experimental.chat.messages.transform']({}, { messages: [{ info: { id: 'a', sessionID: 's1' }, parts: [] }, { info: { id: 'b', sessionID: 's1' }, parts: [{ type: 'text', text: 'starý' }] }] }); await assert.rejects(hooks.zastav({}, {}), /stop/);
  T.write('net', 'error', 'chyba s cause', { err: new Error('selhalo', { cause: new Error('https://u:tajneheslo@host.test/?key=CauseSecret999 a tajneheslo-uzivatele-1-delsi') }) });
  await wait(300); const { raw, recs } = read(), net = (re, kind) => recs.filter((r) => r.src === 'net' && (!kind || r.kind === kind) && re.test(r.msg));
  for (const x of [KLIC, 'tajneheslo-uzivatele-1', 'delsi', 'tajneheslo', 'CauseSecret999', 'hesloheslo', 'supertajne123', 'AbCdEf123456', 'abcdef123456']) assert.ok(!raw.includes(x), 'v záznamu je ' + x);
  const q = net(/POST .*\/post/, 'request'); assert.strictEqual(q.length, 2); assert.strictEqual(q[0].d.headers.authorization, '***'); assert.strictEqual(q[0].d.body.json.messages[0].content, dlouhy); assert.match(q[0].d.body.json.messages[1].content, /^klíč je \*\*\*klíč\*\*\* a \*\*\*klíč\*\*\*$/); const kolikrat = raw.split(dlouhy).length - 1; assert.ok(kolikrat <= 2, 'stejný text jednou (podruhé jako celé tělo): ' + kolikrat);
  const id = q[0].d.id, r1 = recs.find((r) => r.kind === 'response' && r.d.id === id); assert.strictEqual(r1.d.status, 200); assert.match(r1.d.body.text, /"ok":true/); assert.strictEqual(net(/gzip/, 'response')[0].d.body.json?.zabaleno, 'ano'); assert.deepStrictEqual(Object.keys(net(/obrazek/, 'response')[0].d.body), ['bytes', 'type']); assert.match(net(/chyba/, 'response')[0].msg, /500/); assert.ok(net(/59999/, 'error').length, 'nepovedené spojení');
  const pr = net(/proud/, 'headers')[0].d.id, casti = recs.filter((r) => r.kind === 'stream' && r.d.id === pr); assert.ok(casti.length >= 2, 'proud průběžně: ' + casti.length); assert.match(casti.map((c) => c.d.text).join(''), /"kus":0[^]*"kus":3[^]*DONE/); assert.ok(recs.some((r) => r.src === 'net' && /proud/.test(r.msg) && /^(?:error|aborted|response)$/.test(r.kind) && r.d.id !== pr), 'přerušené čtení');
  if (!bun) {
    assert.ok(net(/klient/, 'request')[0].d.body.text === 'abcde' && /"delka":5/.test(net(/klient/, 'response')[0].d.body.text)); assert.ok(!recs.some((r) => /tajna-cesta/.test(r.msg)));
    const se = recs.filter((r) => r.src === 'server'); assert.ok(se.some((r) => r.kind === 'request' && /POST .*\/post/.test(r.msg) && r.d.body.json.messages.length === 2), 'příchozí dotaz i s tělem'); assert.ok(se.some((r) => r.kind === 'aborted' && /proud/.test(r.msg)), 'klient odešel');
    assert.ok(se.some((r) => r.kind === 'headers' && /\/post/.test(r.msg) && r.d.headers['content-type'] === 'application/json' && r.d.headers['set-cookie'] === '***'), 'server writeHead hlavičky i maskování set-cookie');
    assert.ok(se.some((r) => r.kind === 'stream' && r.d.side === 'out' && /"kus":0/.test(r.d.text)), 'server SSE proud po kouskách z writeHead');
    assert.strictEqual(se.find((r) => r.kind === 'response' && /\/gzip/.test(r.msg))?.d.body.json?.zabaleno, 'ano', 'server gzip rozbalen podle writeHead');
    const { summary } = require('../src/traceRead');
    const tNow = Date.now(), sum = summary([
      { t: new Date(tNow).toISOString(), p: 'app', src: 'net', kind: 'error', msg: 'CHYBA GET https://api.example.test: ECONNREFUSED', d: {} },
      { t: new Date(tNow).toISOString(), p: 'app', src: 'chat', kind: 'session.status', msg: 'session.status busy', d: { sid: 's1', ev: { status: { type: 'busy' } } } },
      { t: new Date(tNow + 500).toISOString(), p: 'app', src: 'chat', kind: 'message.part.updated', msg: 'tool bash error', d: { sid: 's1', ev: { part: { type: 'tool', callID: 'c1', tool: 'bash', state: { status: 'error', time: { start: tNow + 100 } } } } } },
      { t: new Date(tNow + 1000).toISOString(), p: 'app', src: 'chat', kind: 'session.status', msg: 'session.status idle', d: { sid: 's1', ev: { status: { type: 'idle' } } } },
    ], { from: tNow - 1000, to: tNow + 2000 });
    assert.ok(sum.includes('api.example.test') && !sum.includes('→ ?'), 'traceRead: host bez dvojtečky za URL');
    assert.ok(!/-\d+/.test(sum.split('Chaty')[1] || ''), 'traceRead: chybějící time.end nesmí dát záporný čas nástroje: ' + sum.split('Chaty')[1]?.slice(0, 200));
    assert.ok(recs.some((r) => r.src === 'process' && r.kind === 'exit' && r.d.code === 3)); assert.ok(recs.some((r) => r.src === 'process' && r.kind === 'sync')); assert.ok(recs.some((r) => r.src === 'files' && /writeFileSync .*czek-trace-x\.txt \(4 B\)/.test(r.msg)) && recs.some((r) => r.src === 'files' && /^rm /.test(r.msg)));
  }
  const g = recs.filter((r) => r.src === 'guard'); assert.deepStrictEqual([g[0].d.před.args.command, g[0].d.po.args.command, g[0].d.sid], ['puvodni', 'opraveno', 's1']); assert.strictEqual(g[1].d.změněné.length, 1); assert.strictEqual(g[1].d.změněné[0].after.parts[0].text, 'jiný'); assert.strictEqual(g[2].kind, 'hook-error');
  T.set(false); const n = raw.length; await (await fetch(u + '/po')).text(); assert.strictEqual(read().raw.length, n, 'po vypnutí nic');
  console.log(`trace OK${bun ? ' (Bun)' : ''}: ${recs.length} záznamů`); srv.close(); srv.closeAllConnections?.(); fs.rmSync(dir, { recursive: true, force: true });
  if (!bun) { const b = process.env.OPENCODE_BIN || require('../src/opencodeServer').findOpencode(); if (b) { const r = cp.spawnSync(b, ['run', __filename], { env: { ...process.env, BUN_BE_BUN: '1' }, encoding: 'utf8', windowsHide: true, timeout: 60000 }); process.stdout.write(r.stdout); process.stderr.write(r.stderr); process.exit(r.status ?? 1); } console.log('  OpenCode tu není, část pro Bun přeskočena'); } process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
