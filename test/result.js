// Co z chatu vzešlo a dá se otevřít (src/result.js). Tvary příkazů a odpovědí ze skutečných chatů.   node test/result.js
'use strict';
const assert = require('assert'); const fs = require('fs'); const os = require('os'); const path = require('path');
const { results, testState, pathsIn, toPath } = require('../src/result');

(async () => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'czek-res-')));
  const put = (f, t = 'x') => { const p = path.join(base, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); return p; };
  const user = (text, synthetic) => ({ info: { role: 'user' }, parts: [{ type: 'text', text, synthetic }] });
  const tool = (t, input, output = '', status = 'completed') => ({ type: 'tool', tool: t, state: { status, input, output } });
  const ai = (...parts) => ({ info: { role: 'assistant' }, parts: parts.map((p) => (typeof p === 'string' ? { type: 'text', text: p } : p)) });
  const get = async (msgs, live = async () => false) => (await results(msgs, base, { live })).map((r) => (r.kind === 'url' ? r.path : `${r.kind}:${path.relative(base, r.path).replace(/\\/g, '/')}`));
  { // jak dopadly testy po poslední změně: jen skutečný výstup, změna po testech je zneplatní, dokumentace ne
    const w = (f = 'src/a.js') => tool('edit', { filePath: path.join(base, f) }, 'ok'), run = (command, output, exit = 0) => ({ ...tool('bash', { command }, output), state: { status: 'completed', input: { command }, output, metadata: { exit } } });
    const NODE = 'ℹ tests 29\nℹ pass 29\nℹ fail 0\n', st = async (...parts) => { const r = await testState([user('oprav to'), ai(...parts), user('czek-ai: before you finish, check your work once against the request.'), ai('Hotovo.')]); return r && `${r.state} ${r.what} ${r.n}`; };
    assert.strictEqual(await st(w(), run('cd app && npm test 2>&1 | tail -20', NODE)), 'ok npm test 29'); assert.strictEqual(await st(w(), run('npm test', NODE), run('npm test | tail -1', 'duration_ms 90')), 'ok npm test 29', 'uříznutý výpis prošlé testy neruší'); assert.strictEqual(await st(w(), run('npm test', NODE), w(), run('npm test | tail -1', 'duration_ms 90')), null, 'po další úpravě už ano'); assert.strictEqual(await st(w(), run('python -m pytest -q', '12 passed in 0.31s')), 'ok python -m pytest 12');
    assert.strictEqual(await st(w(), run('npm test', 'ℹ pass 26\nℹ fail 3\n', 1)), 'fail npm test 0'); assert.strictEqual(await st(w(), run('npm test', NODE, 1)), 'fail npm test 0', 'nenulový konec');
    assert.strictEqual(await st(run('npm test', NODE), w()), null, 'po testech se ještě měnilo'); assert.strictEqual(await st(w(), run('npm test', NODE), w('README.md')), 'ok npm test 29', 'dokumentace testy neruší');
    assert.strictEqual(await st(run('npm test', NODE)), null, 'nic se neměnilo'); assert.strictEqual(await st(w(), run('npm test', 'no test files found')), null); assert.strictEqual(await st(w(), run('grep -n "npm test" README.md', 'npm test')), null);
    assert.strictEqual(await testState([user('a'), ai(w(), run('npm test', NODE)), user('díky'), ai('Rádo se stalo.')]), null, 'jen poslední zadání'); assert.strictEqual(await testState([]), null); assert.strictEqual(await testState(null), null);
  }
  try {
    const exe = put('ddg-gui/Hledej.exe'); put('ddg-gui/src-tauri/target/release/ddg-gui.exe'); put('ddg-gui/src/styles.css');
    put('web/index.html', '<h1>web</h1><script src="app.js"></script>'); put('web/css/a.css'); put('web/assets/icon.svg');
    put('vite/index.html', '<script type="module" src="/src/main.tsx"></script>'); put('vite/src/App.tsx'); put('sestava.xlsx'); put('node_modules/x/x.exe'); put('test/pokus.html', '<p>');
    const unix = process.platform === 'win32' ? '/' + base[0].toLowerCase() + base.slice(2).replace(/\\/g, '/') : base;
    const build = ai(tool('bash', { command: `cd "${unix}/ddg-gui/src-tauri" && cargo build --release && cp target/release/ddg-gui.exe "${unix}/ddg-gui/Hledej.exe"` }), 'Dvojklik na `Hledej.exe`, napiš dotaz a Enter.');
    // sestavený a zkopírovaný program = jeden výsledek, ten na místě pro uživatele
    assert.deepStrictEqual(await get([user('udělej prohlížeč'), build]), ['app:ddg-gui/Hledej.exe']);
    // „path?“ a výzva guardu nic nezměnily → platí výsledek z dřívějška
    assert.deepStrictEqual(await get([user('udělej prohlížeč'), build, user('díky'), ai('Rádo se stalo.'), user('path?')]), ['app:ddg-gui/Hledej.exe']);
    // úprava stylu webu → jeho index.html; příkaz, který stránku jen čte, nic neznamená
    assert.deepStrictEqual(await get([user('uprav barvy'), ai(tool('edit', { filePath: path.join(base, 'web/css/a.css') }), 'Hotovo.')]), ['page:web/index.html']);
    assert.deepStrictEqual(await get([user('najdi'), ai(tool('bash', { command: 'grep -n menu web/index.html' }), 'Je tam.')]), []);
    assert.deepStrictEqual(await get([user('web'), ai(tool('write', { filePath: `${unix}/web/index.html` }), 'Hotovo.')]), ['page:web/index.html'], 'cesta z Git Bashe');
    // nepovedený zápis, neexistující soubor, cizí program, zkušební stránka, ikona webu
    assert.deepStrictEqual(await get([user('web'), ai(tool('write', { filePath: path.join(base, 'web/index.html') }, '', 'error'), 'Otevři `web/nic.html`.')]), []);
    assert.deepStrictEqual(await get([user('x'), ai(tool('bash', { command: '"C:/Program Files/nodejs/node.exe" a.js; node_modules/x/x.exe' }), tool('write', { filePath: path.join(base, 'test/pokus.html') }), tool('write', { filePath: path.join(base, 'web/assets/icon.svg') }), 'ok')]), ['page:web/index.html'], 'z ikony vede cesta ke stránce, ke které patří');
    // Vite se dvojklikem neotevře; běžící server ano, mrtvý ne
    const vite = [user('web v Reactu'), ai(tool('edit', { filePath: path.join(base, 'vite/src/App.tsx') }), 'Běží na http://localhost:5173/.')];
    assert.deepStrictEqual(await get(vite), []); assert.deepStrictEqual(await get(vite, async () => true), ['http://localhost:5173/']);
    // dokument; program a stránka v jednom tahu = dva řádky
    assert.deepStrictEqual(await get([user('tabulka'), ai(tool('bash', { command: 'python gen.py' }), `Uloženo: \`${path.join(base, 'sestava.xlsx')}\``)]), ['doc:sestava.xlsx']);
    assert.deepStrictEqual(await get([user('obojí'), ai(tool('bash', { command: 'cp a ddg-gui/Hledej.exe' }), 'Program `ddg-gui/Hledej.exe`, návod `web/index.html`.')]), ['app:ddg-gui/Hledej.exe', 'page:web/index.html']);
    assert.deepStrictEqual(await results(null, base), []); assert.deepStrictEqual(await results([build], ''), []);
    assert.deepStrictEqual(pathsIn('otevři "C:/Moje věci/a b.html" nebo C:\\x\\y z.exe, viz web/index.html.'), ['C:/Moje věci/a b.html', 'C:\\x\\y z.exe', 'web/index.html']);
    if (process.platform === 'win32') { assert.strictEqual(toPath('/c/Users/a%20b/x.html', 'D:\\'), 'C:\\Users\\a b\\x.html'); assert.strictEqual(toPath('file:///C:/a/x.html', 'D:\\'), 'C:\\a\\x.html'); }
    assert.ok(exe); console.log('result OK');
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exitCode = 1; });
