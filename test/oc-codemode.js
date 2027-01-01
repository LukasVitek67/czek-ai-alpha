// Code Mode pro MCP na skutečném OpenCode (plugin czek-guard běží v Bunu): uživatel má v konfiguraci OpenCode MCP
// server (falešný stdio server „notes“ s 12 nástroji). czek-ai ho přesune do codemode.json → model nevidí 12 nástrojů
// notes_*, ale mcp_search + mcp_execute; zavolá mcp_search (JS nad seznamem) a mcp_execute (2 volání MCP v jednom
// kódu) a dostane výsledky. Pro srovnání druhý běh s codemode:false: OpenCode dá modelu nástroje notes_* přímo.
// Měří velikost pole `tools` v dotazu na model v obou bězích.
//   node test/oc-codemode.js
'use strict';
const assert = require('assert');
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http');
const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');
require('./opencode-bin').requireOpencode(); // JIT: pojistka proti spawn(null) – viz test/opencode-bin.js
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const NOTES = `
const S = (props, req) => ({ type: 'object', properties: props, required: req || [] });
const str = (d) => ({ type: 'string', description: d }); const num = (d) => ({ type: 'number', description: d });
const tools = [
  ['add_note', 'Create a new note in a notebook. Returns the created note with its id.', S({ notebook: str('Notebook name'), title: str('Title of the note'), text: str('Markdown body'), tags: { type: 'array', items: { type: 'string' }, description: 'Tags' } }, ['title', 'text'])],
  ['list_notes', 'List notes, newest first. Supports pagination and filtering by notebook or tag.', S({ notebook: str('Notebook name'), tag: str('Only notes with this tag'), page: num('Page number, starting at 1'), perPage: num('Results per page (max 100)') })],
  ['get_note', 'Get one note by id with its full body and metadata.', S({ id: num('Note id') }, ['id'])],
  ['update_note', 'Update the title, body or tags of a note.', S({ id: num('Note id'), title: str('New title'), text: str('New markdown body'), tags: { type: 'array', items: { type: 'string' } } }, ['id'])],
  ['delete_note', 'Delete a note permanently.', S({ id: num('Note id') }, ['id'])],
  ['search_notes', 'Full-text search over all notes. Returns matching notes with a snippet.', S({ query: str('Search query'), notebook: str('Limit to a notebook'), limit: num('Max results') }, ['query'])],
  ['list_notebooks', 'List all notebooks with their note counts.', S({})],
  ['create_notebook', 'Create a notebook.', S({ name: str('Notebook name'), color: str('Hex colour') }, ['name'])],
  ['rename_notebook', 'Rename a notebook.', S({ name: str('Current name'), newName: str('New name') }, ['name', 'newName'])],
  ['add_tag', 'Add a tag to a note.', S({ id: num('Note id'), tag: str('Tag') }, ['id', 'tag'])],
  ['remove_tag', 'Remove a tag from a note.', S({ id: num('Note id'), tag: str('Tag') }, ['id', 'tag'])],
  ['export_notebook', 'Export a notebook as a single markdown document.', S({ name: str('Notebook name'), includeMeta: { type: 'boolean', description: 'Include front matter' } }, ['name'])],
].map(([name, description, inputSchema]) => ({ name, description, inputSchema }));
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
      if (m.params.name === 'add_note') { notes.push({ id: notes.length + 1, ...a }); out({ content: [{ type: 'text', text: JSON.stringify(notes[notes.length - 1]) }] }); }
      else if (m.params.name === 'list_notes') out({ content: [{ type: 'text', text: JSON.stringify(notes) }] });
      else out({ content: [{ type: 'text', text: 'ok' }] });
    } else if (m.method === 'ping') out({});
    else process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'no method' } }) + '\\n');
  }
});
`;

async function run(codemode, port) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-occm-')));
  const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache') });
  delete env.OPENCODE_CONFIG_DIR;
  const proj = x('proj');
  const server = path.join(base, 'notes-server.js'); fs.writeFileSync(server, NOTES);
  const CALLS = [
    { name: 'mcp_search', args: { code: 'async () => ({ servers, found: tools.filter(t => /note/.test(t.name) && /add|list/.test(t.name)).map(t => t.server + "." + t.name + " needs " + (t.inputSchema.required || []).join("+")) })' } },
    { name: 'mcp_execute', args: { code: 'async () => { await mcp.call("notes", "add_note", { title: "Nákup", text: "mléko, chleba" }); const all = await mcp.call("notes", "list_notes", {}); return all.map(n => n.id + ":" + n.title); }' } },
  ];
  const seen = { tools: null, bytes: 0 }; const results = [];
  const up = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => {
      if (!req.url.includes('chat/completions')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[]}'); return; }
      const j = JSON.parse(b);
      const ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (!(j.tools || []).length) { res.end(ch({ role: 'assistant', content: 'T' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n'); return; }
      if (!seen.tools) { seen.tools = j.tools.map((t) => t.function?.name); seen.bytes = JSON.stringify(j.tools).length; seen.mcpBytes = JSON.stringify(j.tools.filter((t) => /^(notes_|mcp_)/.test(t.function?.name))).length; }
      const tools = j.messages.filter((m) => m.role === 'tool');
      results.length = 0; results.push(...tools.map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))));
      if (codemode && tools.length < CALLS.length) {
        const c = CALLS[tools.length];
        res.end(ch({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_' + tools.length, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } }] }, null) + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
      } else res.end(ch({ role: 'assistant', content: 'done' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  // konfigurace uživatele s MCP serverem, pak zápis czek-ai
  const cfgFile = path.join(env.XDG_CONFIG_HOME, 'opencode', 'opencode.json');
  fs.mkdirSync(path.dirname(cfgFile), { recursive: true });
  fs.writeFileSync(cfgFile, JSON.stringify({ mcp: { notes: { type: 'local', command: [process.execPath, server] } } }));
  process.env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME; process.env.XDG_DATA_HOME = env.XDG_DATA_HOME; delete process.env.OPENCODE_CONFIG_DIR;
  delete require.cache[require.resolve('../src/opencode')];
  const oc = require('../src/opencode');
  oc.writeConfig(up.address().port, [], { tiers: [{ id: 'max', name: 'Max', keys: [] }], snapshotOff: true, dcp: false, fullAuto: true, codemode });
  const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  assert.strictEqual(cfg.mcp.notes.enabled, codemode ? false : undefined);
  env.PWD = proj;
  const child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' });
  const u = `http://127.0.0.1:${port}`; const q = '?directory=' + encodeURIComponent(proj);
  try {
    for (let i = 0; i < 160; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).status) break; } catch {} await wait(250); }
    const s = await (await fetch(u + '/session' + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json();
    const t0 = Date.now();
    await fetch(u + `/session/${s.id}/message` + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: { providerID: 'zdarma', modelID: 'max' }, parts: [{ type: 'text', text: 'přidej poznámku Nákup: mléko, chleba' }] }), signal: AbortSignal.timeout(200000) }).then((r) => r.text());
    return { seen, results: [...results], ms: Date.now() - t0 };
  } finally {
    if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} } else { try { child.kill('SIGKILL'); } catch {} }
    up.close();
    await wait(1500);
    try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
  }
}

(async () => {
  const direct = await run(false, require('./opencode-bin').freePort());
  const notesTools = (direct.seen.tools || []).filter((n) => n.startsWith('notes_'));
  console.log(`bez Code Mode: ${direct.seen.tools.length} nástrojů, z toho ${notesTools.length} notes_*; MCP část ${direct.seen.mcpBytes} znaků, celé tools ${direct.seen.bytes}`);
  assert.strictEqual(notesTools.length, 12, 'OpenCode sám dá modelu 12 nástrojů MCP serveru');

  const cm = await run(true, require('./opencode-bin').freePort());
  const names = cm.seen.tools || [];
  console.log(`s Code Mode: ${names.length} nástrojů; MCP část ${cm.seen.mcpBytes} znaků, celé tools ${cm.seen.bytes}`);
  assert.ok(names.includes('mcp_search') && names.includes('mcp_execute'), 'model vidí mcp_search a mcp_execute');
  assert.ok(!names.some((n) => n.startsWith('notes_')), 'nástroje notes_* v OpenCode nejsou');
  console.log('výsledky pro model:\n ' + cm.results.map((r) => r.replace(/\s+/g, ' ').slice(0, 300)).join('\n '));
  const found = JSON.parse(cm.results[0].split('<system-reminder>')[0]);
  assert.deepStrictEqual(found.servers, [{ name: 'notes', tools: 12 }]);
  assert.deepStrictEqual(found.found, ['notes.add_note needs title+text', 'notes.list_notes needs ', 'notes.list_notebooks needs ']);
  assert.deepStrictEqual(JSON.parse(cm.results[1].split('<system-reminder>')[0]), ['1:Nákup'], 'mcp_execute: add_note + list_notes v jednom kódu (node:vm v Bunu)');
  console.log(`MCP popisy v dotazu: ${direct.seen.mcpBytes} → ${cm.seen.mcpBytes} znaků (12 nástrojů); celé tools ${direct.seen.bytes} → ${cm.seen.bytes}`);
  console.log('oc-codemode OK');
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => setTimeout(() => process.exit(), 300));
