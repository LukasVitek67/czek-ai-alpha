// Skutečný OpenCode + falešný model: read_many (víc čtení jedním voláním), oprava editu, který nesedí doslova, připomínka po třech
// jednotlivých čteních stejný výstup jen jednou, neotevřený soubor se nepřepíše naslepo a stálý začátek dotazu (dřívější zprávy se mezi kroky nemění, jen přibývají).
// OPENCODE_BIN=<opencode> node test/oc-harness.js   PRED=1 = staré chování (CZEK_READ_MANY=0, CZEK_EDIT_FIX=0, CZEK_TRIM_BATCH=0), jen vypíše čísla
'use strict';
const assert = require('assert'); const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http');
const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');
require('./opencode-bin').requireOpencode();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), PRED = process.env.PRED === '1';
(async () => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-och-')));
  const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache') });
  delete env.OPENCODE_CONFIG_DIR; process.env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME; process.env.XDG_DATA_HOME = env.XDG_DATA_HOME; delete process.env.OPENCODE_CONFIG_DIR;
  env.CZEK_GUARD_LOG = path.join(base, 'guard.jsonl'); if (PRED) Object.assign(env, { CZEK_READ_MANY: '0', CZEK_EDIT_FIX: '0', CZEK_TRIM_BATCH: '0', CZEK_SAME_OUTPUT: '0', CZEK_BLIND_WRITE: '0' });
  const dir = x('projekt'), w = (f, s) => fs.writeFileSync(path.join(dir, f), s);
  w('a.js', "'use strict';\nfunction pozdrav(jmeno) {\n  return 'Dobrý den, ' + jmeno + '!';\n}\nmodule.exports = { pozdrav };\n"); w('b.js', Array.from({ length: 200 }, (_, i) => `const b${i} = ${i};`).join('\n'));
  const stary = '<title>Moje práce</title>\n'.repeat(30); w('stary.html', stary);
  for (let i = 0; i < 24; i++) w(`velky${i}.txt`, Array.from({ length: 120 }, (_, k) => `soubor ${i} řádek ${k} ${'x'.repeat(50)}`).join('\n'));
  // 1: read_many; 2: edit s čísly řádků a oblými uvozovkami; 3–5: jednotlivá čtení → připomínka; pak 24 velkých souborů po jednom a poslední ještě 2×
  const TMP = `czek-h-${process.pid}.txt`; process.on('exit', () => fs.rmSync(path.join(os.tmpdir(), TMP), { force: true })); fs.writeFileSync(path.join(dir, 'cesky.csv'), fs.readFileSync(path.join(__dirname, 'fixtures/sklad/docs/vzorek-cenik.csv')));
  const steps = [['read', { files: ['a.js', 'b.js:10-12'] }], ['edit', { filePath: 'a.js', oldString: '2: function pozdrav(jmeno) {\n3:   return ‘Dobrý den, ’ + jmeno + ‘!’;', newString: "2: function pozdrav(jmeno) {\n3:   return 'Ahoj, ' + jmeno + '!';" }], ...Array.from({ length: 24 }, (_, i) => ['read', { filePath: `velky${i}.txt` }]), ['read', { filePath: 'velky23.txt' }], ['read', { filePath: 'velky23.txt' }], ['write', { filePath: 'stary.html', content: 'nové' }], ['write', { filePath: 'stary.html', content: 'nové' }], ['write', { filePath: 'dalsi.txt', content: 'x' }], ...[1, 2, 3].map((i) => ['bash', { command: `node -e "console.log(${i})"`, description: 'zkouška' }]),
    // starší kódování, /tmp v kódu, úprava bez cesty
    ['read', { filePath: 'cesky.csv' }], ['edit', { filePath: 'cesky.csv', oldString: 'Vrtačka příklepová', newString: 'Řezačka úhlová' }], ['bash', { command: `node -e "require('fs').writeFileSync('/tmp/${TMP}','ano')"; [ -s /tmp/${TMP} ] && echo ano`, description: 'dočasný soubor' }], ['edit', { oldString: "return 'Ahoj, '", newString: "return 'Nazdar, '" }]];
  const asks = []; let n = 0;
  const up = http.createServer((req, res) => { let b = ''; req.setEncoding('utf8'); req.on('data', (c) => { b += c; }); req.on('end', () => {
    if (!req.url.includes('chat/completions')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[]}'); return; }
    const j = JSON.parse(b), ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (!(j.tools || []).length) { res.end(ch({ role: 'assistant', content: 'Title' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n'); return; }
    asks.push(j); const s = steps[j.messages.filter((m) => m.role === 'tool').length];
    if (!s) { res.end(ch({ role: 'assistant', content: 'Hotovo.' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n'); return; }
    res.end(ch({ role: 'assistant', tool_calls: [{ index: 0, id: 'c' + ++n, type: 'function', function: { name: s[0], arguments: JSON.stringify(s[1]) } }] }, null) + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
  }); });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  require('../src/opencode').writeConfig(up.address().port, [], { tiers: [{ id: 'max', name: 'Max', keys: [] }], snapshotOff: true, dcp: false });
  env.PWD = dir; const port = 4800 + Math.floor(Math.random() * 90);
  const child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: dir, env, windowsHide: true, stdio: 'ignore' });
  const u = `http://127.0.0.1:${port}`, post = async (p, body) => (await fetch(`${u}${p}?directory=${encodeURIComponent(dir)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok) break; } catch {} await sleep(500); }
    const s = await post('/session', {}); await post(`/session/${s.id}/message`, { model: { providerID: 'zdarma', modelID: 'max' }, parts: [{ type: 'text', text: 'V a.js změň pozdrav na Ahoj a projdi soubory velky*.txt.' }] });
    const text = (m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content || '')), last = asks.at(-1), tools = last.messages.filter((m) => m.role === 'tool').map(text);
    // kolik dotazů změnilo něco, co už poskytovatel jednou zpracoval (kromě poslední zprávy předchozího dotazu, kam guard dává poznámku ke kroku)
    let changed = 0, chars = 0; for (let i = 1; i < asks.length; i++) { const a = asks[i - 1].messages.map((m) => JSON.stringify(m)), b = asks[i].messages.map((m) => JSON.stringify(m)); const k = a.slice(0, -1).findIndex((v, q) => v !== b[q]); if (k >= 0) changed++; chars += b.slice(k < 0 ? a.length - 1 : k).join('').length; }
    const file = fs.readFileSync(path.join(dir, 'a.js'), 'utf8');
    console.log(`  kroků ${asks.length}, dřívější text se změnil v ${changed} dotazech, nově zpracovaných znaků na krok ${Math.round(chars / (asks.length - 1))}`); console.log('  edit:', text(asks[2]?.messages.at(-1) || {}).replace(/\s+/g, ' ').slice(0, 260));
    if (PRED) return console.log('  (staré chování) a.js změněn:', file.includes('Ahoj'));
    assert.deepEqual(last.tools.find((t) => t.function.name === 'read').function.parameters.required, ['files'], 'read bere seznam'); assert.match(tools[0], /a\.js<\/path>[\s\S]*2: function pozdrav[\s\S]*=== b\.js \(200 lines/); // zbytek starého výstupu už zkrátil trim.mjs
    assert.equal(file.replace('Nazdar', 'Ahoj'), "'use strict';\nfunction pozdrav(jmeno) {\n  return 'Ahoj, ' + jmeno + '!';\n}\nmodule.exports = { pozdrav };\n"); assert.match(tools[1], /Edit applied successfully/);
    const notes = tools.map((t, i) => (/messages in a row with a single read/.test(t) ? i : -1)).filter((i) => i >= 0); assert.ok(notes.length >= 1, 'připomínka read_many'); const first = asks.findIndex((q) => /messages in a row with a single read/.test(text(q.messages.at(-1)))); assert.equal(first, 5, 'po třetím jednotlivém čtení');
    assert.match(tools[26], /^Unchanged: .*"read velky23\.txt"/, 'stejný výstup podruhé jen odkaz'); assert.match(tools[27], /soubor 23 řádek 100/, 'potřetí celý');
    assert.match(tools[28], /stary\.html already exists .* characters[\s\S]*Moje práce/, 'neotevřený soubor se napoprvé nepřepíše'); const kopie = /saved as (\S+stary\.html)/.exec(tools[29]); assert.equal(fs.readFileSync(path.join(dir, kopie[1]), 'utf8'), stary); assert.equal(fs.readFileSync(path.join(dir, 'stary.html'), 'utf8'), 'nové');
    assert.match(tools[30], /2 messages in a row with a single edit/, 'úpravy po jedné → připomínka'); assert.ok(!/single edit/.test(tools[1]), 'u první úpravy nic'); assert.match(tools[33], /3 messages in a row with one command each\. Put all the checks/, 'příkazy po jednom → připomínka'); assert.ok(!/one command each/.test(tools[31] + tools[32]));
    assert.match(tools[34], /5: VRT-800;Vrtačka příklepová 800 W[^]*cesky\.csv is saved in windows-1250/, 'starší kódování čitelně'); const cesky = fs.readFileSync(path.join(dir, 'cesky.csv')); assert.match(tools[35], /Edit applied successfully/); assert.equal(new TextDecoder('windows-1250').decode(cesky).split('\r\n')[4], 'VRT-800;Řezačka úhlová 800 W;1\u00a0249,00;14', 'úprava zachová kódování i konce řádků');
    assert.match(tools[36], /^ano/, '/tmp v kódu a v bashi je totéž'); assert.match(tools[37], /Edit applied successfully/, 'doplněný filePath'); assert.match(fs.readFileSync(path.join(dir, 'a.js'), 'utf8'), /Nazdar/);
    assert.ok(changed <= 4, `dřívější text se změnil ${changed}×`);
    console.log('oc-harness OK');
  } finally {
    if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} } else { try { child.kill('SIGKILL'); } catch {} }
    up.close(); setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} }, 1500);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
