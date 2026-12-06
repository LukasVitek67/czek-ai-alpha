// Code Mode pro MCP (src/guard/codemode.mjs + applyCodeMode v src/opencode.js) bez sítě:
// falešný stdio MCP server (podproces) a falešný Streamable HTTP server (SSE odpověď, mcp-session-id, stránkování
// tools/list) → mcp_search najde nástroje, mcp_execute řetězí volání, chyba nástroje, časový strop, zkrácení výstupu,
// mrtvý server, 401. applyCodeMode přesune servery z konfigurace OpenCode do codemode.json a zase je vrátí.
// Na konci velikost popisů: všechny nástroje přímo vs. 2 nástroje Code Mode.
//   node test/codemode.js
'use strict';
const assert = require('assert');
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http');
const { pathToFileURL } = require('url');

const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-codemode-')));
process.env.XDG_CONFIG_HOME = path.join(base, 'config');
process.env.XDG_DATA_HOME = path.join(base, 'data');
delete process.env.OPENCODE_CONFIG_DIR; delete process.env.OPENCODE_DATA_DIR;

// ---- falešný stdio server: notes (add_note, list_notes, fail, slow, big)
const STDIO = `
const tools = [
  { name: 'add_note', description: 'Add a note', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
  { name: 'list_notes', description: 'List notes', inputSchema: { type: 'object', properties: {} } },
  { name: 'fail', description: 'Always fails', inputSchema: { type: 'object' } },
  { name: 'slow', description: 'Never answers quickly', inputSchema: { type: 'object' } },
  { name: 'big', description: 'Returns a lot of text', inputSchema: { type: 'object' } },
];
const notes = [];
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  buf += d; let i;
  while ((i = buf.indexOf('\\n')) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line.trim()) continue;
    const m = JSON.parse(line); if (m.id == null) continue;
    const out = (result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }) + '\\n');
    if (m.method === 'initialize') out({ protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'notes', version: '1' } });
    else if (m.method === 'tools/list') out({ tools });
    else if (m.method === 'tools/call') {
      const a = m.params.arguments || {};
      if (m.params.name === 'add_note') { notes.push(a.text); out({ content: [{ type: 'text', text: JSON.stringify({ id: notes.length }) }] }); }
      else if (m.params.name === 'list_notes') out({ content: [{ type: 'text', text: 'ignored' }], structuredContent: { notes } });
      else if (m.params.name === 'fail') out({ content: [{ type: 'text', text: 'boom from server' }], isError: true });
      else if (m.params.name === 'big') out({ content: [{ type: 'text', text: 'x'.repeat(100000) }] });
      else if (m.params.name === 'slow') {}
    } else process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'no method' } }) + '\\n');
  }
});
`;

(async () => {
  const cm = await import(pathToFileURL(path.join(__dirname, '..', 'src', 'guard', 'codemode.mjs')).href);
  const stdioFile = path.join(base, 'notes-server.js');
  fs.writeFileSync(stdioFile, STDIO);

  // ---- falešný HTTP server: weather (3 nástroje, tools/list po stránkách, odpověď SSE), session id
  const seen = { sessions: new Set(), deleted: 0, initialized: 0 };
  const httpTools = [
    { name: 'get_forecast', description: 'Forecast for a city', inputSchema: { type: 'object', properties: { city: { type: 'string' }, days: { type: 'number' } }, required: ['city'] } },
    { name: 'list_cities', description: 'Known cities', inputSchema: { type: 'object', properties: {} } },
    { name: 'get_alerts', description: 'Weather alerts', inputSchema: { type: 'object', properties: { region: { type: 'string' } } } },
  ];
  const srv = http.createServer((req, res) => {
    if (req.url === '/locked') { res.writeHead(401); res.end(); return; }
    if (req.method === 'DELETE') { seen.deleted++; res.writeHead(200); res.end(); return; }
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => {
      const m = JSON.parse(b);
      if (m.method !== 'initialize') seen.sessions.add(req.headers['mcp-session-id']);
      if (m.id == null) { if (m.method === 'notifications/initialized') seen.initialized++; res.writeHead(202); res.end(); return; }
      let result;
      if (m.method === 'initialize') result = { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'weather', version: '1' } };
      else if (m.method === 'tools/list') result = m.params?.cursor ? { tools: httpTools.slice(2) } : { tools: httpTools.slice(0, 2), nextCursor: 'p2' };
      else if (m.method === 'tools/call') {
        const a = m.params.arguments;
        if (m.params.name === 'list_cities') result = { content: [{ type: 'text', text: JSON.stringify(['Liberec', 'Praha', 'Brno']) }] };
        else if (m.params.name === 'get_forecast') result = { content: [{ type: 'text', text: JSON.stringify({ city: a.city, tempC: a.city.length * 2 }) }] };
        else result = { content: [{ type: 'text', text: 'none' }] };
      }
      res.writeHead(200, { 'content-type': 'text/event-stream', 'mcp-session-id': 'sess-1' });
      res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: m.id, result })}\n\n`);
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}`;

  const servers = {
    notes: { type: 'local', command: [process.execPath, stdioFile], timeout: 3000 },
    weather: { type: 'remote', url: url + '/mcp' },
    dead: { type: 'local', command: [process.execPath, '-e', 'process.exit(3)'] },
    locked: { type: 'remote', url: url + '/locked' },
  };
  const z = { string: () => ({ describe: () => ({ type: 'string' }) }) };
  const plug = { tool: Object.assign((d) => d, { schema: z }) };
  const made = cm.codeModeTools(plug, { servers });
  const { mcp_search: search, mcp_execute: exec } = made.tools;
  assert.ok(search.description.includes('notes, weather, dead, locked'));

  // search: všechny nástroje z obou serverů (HTTP po 2 stránkách), chyby mrtvých serverů
  let r = await search.execute({ code: 'async () => servers' });
  const sv = JSON.parse(r);
  assert.deepStrictEqual(sv.map((s) => [s.name, s.tools]), [['notes', 5], ['weather', 3], ['dead', 0], ['locked', 0]]);
  assert.match(sv[2].error, /process exited \(3\)/);
  assert.match(sv[3].error, /401.*OAuth/);
  r = await search.execute({ code: 'async () => tools.filter(t => /forecast|alert/.test(t.name)).map(t => t.server + "." + t.name)' });
  assert.deepStrictEqual(JSON.parse(r), ['weather.get_forecast', 'weather.get_alerts']);
  r = await search.execute({ code: 'return tools.find(t => t.name === "get_forecast").inputSchema.required' }); // tělo funkce bez šipky
  assert.deepStrictEqual(JSON.parse(r), ['city']);
  console.log('ok search: 8 nástrojů ze 2 serverů, stránkování, chyby dead/locked, tělo bez šipky');

  // execute: řetězení napříč servery, mezivýsledky zůstanou v kódu
  r = await exec.execute({ code: `async () => {
    const cities = await mcp.call('weather', 'list_cities', {});
    const out = [];
    for (const c of cities) { const f = await mcp.call('weather', 'get_forecast', { city: c }); await mcp.call('notes', 'add_note', { text: c + ':' + f.tempC }); out.push(f.tempC); }
    console.log('cities', cities.length);
    return { max: Math.max(...out), notes: (await mcp.call('notes', 'list_notes')).notes };
  }` });
  assert.ok(r.startsWith('console:\ncities 3'), r);
  assert.deepStrictEqual(JSON.parse(r.split('result:\n')[1]), { max: 14, notes: ['Liberec:14', 'Praha:10', 'Brno:8'] });
  assert.deepStrictEqual([...seen.sessions], ['sess-1']); assert.strictEqual(seen.initialized, 1);
  console.log('ok execute: 7 volání, 2 servery, výsledek 1 objekt, session id HTTP drží');

  // chyby: nástroj vrátí isError, neznámý nástroj/server, mrtvý server, syntaxe, vyhozená výjimka, žádný návrat
  r = await exec.execute({ code: 'async () => mcp.call("notes", "fail", {})' });
  assert.match(r, /^mcp_execute failed: notes\.fail: boom from server/);
  r = await exec.execute({ code: 'async () => { try { await mcp.call("notes", "fail") } catch (e) { return "caught " + e.message } }' });
  assert.strictEqual(r, 'caught notes.fail: boom from server');
  assert.match(await exec.execute({ code: 'async () => mcp.call("notes", "nope")' }), /has no tool "nope"/);
  assert.match(await exec.execute({ code: 'async () => mcp.call("github", "x")' }), /unknown server "github"/);
  assert.match(await exec.execute({ code: 'async () => mcp.call("dead", "x")' }), /dead is not available: .*exited/);
  assert.match(await exec.execute({ code: 'async () => { this is not js' }), /must be an async arrow function/);
  assert.match(await exec.execute({ code: 'async () => { throw new Error("mine") }' }), /mcp_execute failed: mine/);
  assert.match(await exec.execute({ code: 'async () => { await mcp.call("notes", "list_notes") }' }), /no return value/);
  console.log('ok chyby: isError, try/catch v kódu, neznámý nástroj/server, mrtvý server, syntaxe, throw, bez návratu');

  // izolace: v kódu není require/process/fetch, eval ze stringu zakázán
  r = await exec.execute({ code: 'async () => [typeof require, typeof process, typeof fetch, typeof globalThis.Buffer]' });
  assert.deepStrictEqual(JSON.parse(r), ['undefined', 'undefined', 'undefined', 'undefined']);
  assert.match(await exec.execute({ code: 'async () => eval("1+1")' }), /failed: .*(Code generation|disallowed)/i);
  // synchronní nekonečná smyčka → strop 5 s, ne zaseknutý plugin
  let t0 = Date.now();
  assert.match(await exec.execute({ code: 'async () => { while (true) {} }' }), /timed out/);
  assert.ok(Date.now() - t0 < 8000);
  // výstup nad OUT_MAX zkrácen s návodem
  r = await exec.execute({ code: 'async () => mcp.call("notes", "big")' });
  assert.ok(r.length < cm.OUT_MAX + 200 && /cut at 24000 of 100000/.test(r));
  // pomalý nástroj: strop serveru (timeout 3000) → chyba, ne visení
  t0 = Date.now();
  assert.match(await exec.execute({ code: 'async () => mcp.call("notes", "slow")' }), /timed out after 3000 ms/);
  assert.ok(Date.now() - t0 < 6000);
  // celkový strop kódu (async čekání)
  r = await cm.runCode('async () => new Promise(() => {})', {}, 300).catch((e) => e.message);
  assert.match(r, /timed out after 300 ms/);
  console.log('ok izolace + stropy: bez require/process/fetch/eval, smyčka 5 s, výstup zkrácen, pomalý nástroj, async strop');

  made.hub.close();
  await new Promise((res) => setTimeout(res, 200));
  assert.strictEqual(seen.deleted, 1, 'HTTP session se při zavření smaže');
  assert.strictEqual(cm.codeModeTools(plug, { servers: {} }), null);
  // {env:X} a {file:…} jako v konfiguraci OpenCode
  process.env.CZEK_CM_TEST = 'tok123'; fs.writeFileSync(path.join(base, 'key.txt'), 'filekey\n');
  assert.deepStrictEqual(cm.resolveVars({ h: { Authorization: 'Bearer {env:CZEK_CM_TEST}' }, k: ['{file:key.txt}', '{env:CZEK_NOPE}x'], n: 3 }, base),
    { h: { Authorization: 'Bearer tok123' }, k: ['filekey', 'x'], n: 3 });

  // ---- applyCodeMode: přesun z konfigurace OpenCode a návrat
  const oc = require('../src/opencode');
  fs.mkdirSync(path.join(process.env.XDG_DATA_HOME, 'opencode'), { recursive: true });
  fs.writeFileSync(path.join(process.env.XDG_DATA_HOME, 'opencode', 'mcp-auth.json'), JSON.stringify({ linear: { tokens: {} } }));
  const cfg = { mcp: {
    notes: { type: 'local', command: ['node', 'x.js'], environment: { A: '1' } },
    weather: { type: 'remote', url: 'https://w.example/mcp', headers: { Authorization: 'Bearer {env:W}' } },
    sentry: { type: 'remote', url: 'https://s.example/mcp', oauth: { clientId: 'c' } }, // OAuth → zůstane v OpenCode
    linear: { type: 'remote', url: 'https://l.example/mcp' },                             // přihlášený v OpenCode → zůstane
    off: { type: 'local', command: ['x'], enabled: false },                               // vypnutý uživatelem → nesahat
  } };
  oc.applyCodeMode(cfg, true);
  const j = JSON.parse(fs.readFileSync(oc.CODEMODE_FILE(), 'utf8'));
  assert.deepStrictEqual(Object.keys(j.servers), ['notes', 'weather']);
  assert.deepStrictEqual(j.disabled, ['notes', 'weather']);
  assert.deepStrictEqual(j.servers.notes, { type: 'local', command: ['node', 'x.js'], environment: { A: '1' } });
  assert.deepStrictEqual(Object.entries(cfg.mcp).map(([k, v]) => [k, v.enabled]), [['notes', false], ['weather', false], ['sentry', undefined], ['linear', undefined], ['off', false]]);
  oc.applyCodeMode(cfg, true); // opakovaný zápis konfigurace = stejný stav (ne „vše vypnuté → nic k přesunu“)
  assert.deepStrictEqual(Object.keys(JSON.parse(fs.readFileSync(oc.CODEMODE_FILE(), 'utf8')).servers), ['notes', 'weather']);
  delete cfg.mcp.weather; // uživatel server mezitím smazal
  oc.applyCodeMode(cfg, false);
  assert.deepStrictEqual(Object.entries(cfg.mcp).map(([k, v]) => [k, v.enabled]), [['notes', undefined], ['sentry', undefined], ['linear', undefined], ['off', false]]);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(oc.CODEMODE_FILE(), 'utf8')), { servers: {}, disabled: [], configDir: path.dirname(oc.CONFIG_FILE()) });
  // přes writeConfig: guard nainstaluje codemode.mjs, codemode:false = MCP zůstanou v OpenCode
  const c2 = { mcp: { notes: { type: 'local', command: ['node', 'x.js'] } } };
  fs.mkdirSync(path.dirname(oc.CONFIG_FILE()), { recursive: true });
  fs.writeFileSync(oc.CONFIG_FILE(), JSON.stringify(c2));
  oc.writeConfig(4999, [], { agentTips: false });
  assert.ok(fs.existsSync(path.join(oc.GUARD_DIR(), 'codemode.mjs')));
  assert.strictEqual(JSON.parse(fs.readFileSync(oc.CONFIG_FILE(), 'utf8')).mcp.notes.enabled, false);
  oc.writeConfig(4999, [], { agentTips: false, codemode: false });
  assert.strictEqual(JSON.parse(fs.readFileSync(oc.CONFIG_FILE(), 'utf8')).mcp.notes.enabled, undefined);
  console.log('ok applyCodeMode: přesun local+remote s hlavičkou, OAuth/přihlášené/vypnuté zůstanou, návrat, writeConfig');

  // ---- velikost: 30 nástrojů typického serveru přímo vs. 2 nástroje Code Mode
  const many = Array.from({ length: 30 }, (_, i) => ({ name: `tool_${i}`, description: 'Does a specific operation on the remote service and returns the resulting object with all of its fields.', inputSchema: { type: 'object', properties: { owner: { type: 'string', description: 'Owner of the resource' }, repo: { type: 'string', description: 'Name of the resource' }, page: { type: 'number', description: 'Page number for pagination' }, perPage: { type: 'number', description: 'Results per page (max 100)' } }, required: ['owner', 'repo'] } }));
  const direct = JSON.stringify(many.map((t) => ({ name: `svc_${t.name}`, description: t.description, parameters: t.inputSchema }))).length;
  const code = JSON.stringify([search, exec].map((t, i) => ({ name: ['mcp_search', 'mcp_execute'][i], description: t.description, parameters: { type: 'object', properties: { code: { type: 'string' } } } }))).length;
  console.log(`velikost popisů: 30 nástrojů přímo ${direct} znaků, Code Mode ${code} znaků (${Math.round(direct / code)}× méně), se 100 nástroji ${Math.round(direct * 10 / 3)} vs ${code}`);
  assert.ok(code < direct / 4);

  srv.close();
  fs.rmSync(base, { recursive: true, force: true });
  console.log('codemode OK');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
