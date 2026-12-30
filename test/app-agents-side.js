// CELÁ appka s napodobeninami programů Claude Code, Codex a Antigravity vedle sebe v panelu Agenti: jedno kliknutí připraví všechny tři,
// každý odpoví svým modelem, žádost o oprávnění jde vyřídit přímo v porovnání (povolit i zamítnout) a souběžné úpravy skončí každá ve své
// pracovní kopii, ne v projektu. Skutečných programů uživatele se test nedotkne (ZDARMA_HIDDEN).
//   OPENCODE_BIN=<opencode> node test/app-agents-side.js          SIDE_SHOT=<složka> = snímky
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), { spawn, execFileSync } = require('child_process');
const cdp = require('./app-cdp'), root = path.join(__dirname, '..'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const free = () => Number(execFileSync(process.execPath, ['-e', 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'], { encoding: 'utf8' }));
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-side-'))), x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
const ud = x('userdata'), proj = path.join(x('prace'), 'Projekt č'), flog = path.join(base, 'fake.jsonl'), fake = path.join(__dirname, 'fixtures', 'agent-fake.js'), CDP = free(), PORT = free(), OC = `127.0.0.1:${PORT}`;
fs.mkdirSync(proj); for (const f of ['a.txt', 'b.txt']) fs.writeFileSync(path.join(proj, f), f);
const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: proj, windowsHide: true, encoding: 'utf8' }); git('init', '-q'); git('add', '.'); git('commit', '-qm', 'start');
const m = (id, name) => ({ on: true, at: Date.now(), models: [{ id, name, efforts: [], context: 200000, image: true }] });
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ router: 'zdarma', lang: 'cs', providers: {}, wizardDone: true, lastCwd: proj, agents: { claude: m('sonnet', 'Sonnet 4.6'), codex: m('gpt-6.3-astra', 'GPT-6.3 Astra'), antigravity: m('gemini-4-neon', 'Gemini Neon') } }));
const env = { ...process.env, ZDARMA_USER_DATA: ud, ZDARMA_DOCS: x('Dokumenty'), XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'), ZDARMA_OC_PORT: String(PORT), ZDARMA_HIDDEN: '1', ZDARMA_SKIP_NET: '1', CZEK_NO_AUTO_UPDATE: '1', CZEK_DCP: '0',
  CZEK_KEYS_FILE: path.join(base, 'keys.json'), FAKE_LOG: flog, CZEK_CLAUDE_BIN: fake, CZEK_CODEX_BIN: fake, CZEK_AGY_BIN: fake, CZEK_TEST_CONFIRM: 'removeTree' };
delete env.OPENCODE_CONFIG_DIR; delete env.OPENCODE_DATA_DIR; delete env.ELECTRON_RUN_AS_NODE;
// kliky jako od uživatele: appka akci bez skutečného gesta odmítne
const ev = async (js) => { const r = await cdp.call(await cdp.page(CDP, OC), 'Runtime.evaluate', { expression: js, userGesture: true, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };
const until = async (js, why, s = 40) => { for (const t = Date.now(); Date.now() - t < s * 1000; await wait(250)) { const v = await ev(js).catch(() => null); if (v) return v; } throw new Error('nedočkal jsem se: ' + why); };
const shot = async (n) => { if (process.env.SIDE_SHOT) await cdp.shot(CDP, OC, path.join(process.env.SIDE_SHOT, n + '.png')); };
const W = '#czek-workspace', q = (s) => `document.querySelector(${JSON.stringify(W + ' ' + s)})`, click = (s) => ev(`${q(s)}.click()`), cards = `[...document.querySelectorAll('${W} .wb-result')]`;
const write = (t) => ev(`(()=>{const p=${q('[data-wb-prompt]')};p.value=${JSON.stringify(t)};p.oninput()})()`), log = () => (fs.existsSync(flog) ? fs.readFileSync(flog, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
const NAMES = ['Sonnet 4.6 · Claude Code', 'GPT-6.3 Astra · Codex', 'Gemini Neon · Antigravity'];
(async () => {
  const exe = process.env.APP_EXE && process.env.APP_EXE !== 'none' ? process.env.APP_EXE : '', args = ['--password-store=basic', `--remote-debugging-port=${CDP}`];
  const child = spawn(exe || require('electron'), exe ? args : require('./electron-args').srcArgs(['.', ...args]), { cwd: root, env, stdio: 'ignore' });
  try {
    await until('!!window.__czekOpenSettings && !!document.querySelector("form [contenteditable=true],[data-component=prompt-input]")', 'okno', 150);
    const here = '/' + Buffer.from(proj).toString('base64url') + '/session'; await ev(`location.pathname.startsWith(${JSON.stringify(here)}) || (location.href=${JSON.stringify(here)})`); await until(`!!document.querySelector('[data-czek-rail]:not([hidden]) [data-wb-tab="agents"]')`, 'lišta nástrojů', 60); await wait(1500);
    const open = async () => { // klik na lištu otevřený panel zavře, proto jen když otevřený není
      if (await ev(`!!${q('[data-wb-page="new"]')}`)) await click('[data-wb-page="new"]'); else await ev(`document.querySelector('[data-wb-tab="agents"]').click()`);
      await until(`!!${q('[data-wb-plans]')} && !${q('[data-wb-plans]')}.hidden`, 'tlačítko mých předplatných', 60);
    };
    await open(); await click('[data-wb-plans]'); assert.strictEqual(await ev(`document.querySelectorAll('${W} [data-wb-model]').length`), 3, 'tři agenti jedním kliknutím');
    assert.deepStrictEqual((await ev(`[...document.querySelectorAll('${W} [data-wb-model]')].map(s=>s.value.split('/')[0])`)).sort(), ['agent-antigravity', 'agent-claude', 'agent-codex']);
    // 1) žádosti o oprávnění přímo v porovnání: první povolit, ostatní zamítnout
    await write('zapiš něco mimo projekt'); await shot('zadani'); await ev(`[...document.querySelectorAll('${W} [data-wb-mode]')].forEach(s=>{s.value='build';s.onchange()})`); await click('[data-wb-start]');
    await until(`${cards}.length===3 && document.querySelectorAll('${W} [data-wb-ask="external_directory"]').length===3`, 'tři žádosti v porovnání', 90);
    await until(`!document.querySelector('[data-component="toast"]')`, 'oznámení nezakrývají tlačítka', 12); assert.deepStrictEqual((await ev(`${cards}.map(c=>c.querySelector('strong').textContent)`)).sort(), [...NAMES].sort(), 'nadpis = jméno modelu'); await shot('opravneni');
    const pick = (name, label) => ev(`(()=>{const c=${cards}.find(c=>c.querySelector('strong').textContent===${JSON.stringify(name)});[...c.querySelectorAll('[data-wb-ask] button')].find(b=>b.textContent===${JSON.stringify(label)}).click()})()`);
    await pick(NAMES[1], 'Povolit jednou'); await until(`/Zapsal jsem mimo projekt/.test(${cards}.map(c=>c.innerText).join())`, 'povolený zápis'); for (const n of [NAMES[0], NAMES[2]]) { await pick(n, 'Zamítnout'); await wait(600); }
    await until(`(${cards}.map(c=>c.innerText).join().match(/Zůstal jsem v projektu/g)||[]).length===2`, 'dvě zamítnutí'); const who = log().filter((l) => l.text); assert.strictEqual(who.length, 3); assert.strictEqual(new Set(who.map((l) => l.cwd)).size, 3, 'každý ve své složce'); assert.ok(!who.some((l) => l.cwd === proj), 'nikdo v projektu');
    const out = who.map((l) => path.join(l.cwd, '..', `mimo-${l.who}.txt`)).filter((f) => fs.existsSync(f)); assert.deepStrictEqual(out.map((f) => path.basename(f)), ['mimo-codex.txt'], 'zapsal jen ten, komu to uživatel povolil');
    // 2) souběžná práce: soubor vznikne v každé kopii, projekt zůstane čistý, změnu jde zkontrolovat
    await open(); await click('[data-wb-plans]'); await write('udělej práci'); await click('[data-wb-start]'); await until(`(${cards}.map(c=>c.innerText).join().match(/soubor je na místě/g)||[]).length===3`, 'tři hotové odpovědi', 90);
    const done = log().filter((l) => l.text === 'udělej práci'); assert.strictEqual(done.length, 3); for (const l of done) assert.ok(fs.existsSync(path.join(l.cwd, 'nový soubor.txt')), 'soubor v kopii ' + l.who);
    assert.ok(!fs.existsSync(path.join(proj, 'nový soubor.txt'))); assert.strictEqual(git('status', '--porcelain').trim(), '', 'projekt beze změny'); await until(`!document.querySelector('${W} .wb-pill[data-state="running"]')`, 'všichni hotovi'); await shot('porovnani');
    await click('[data-wb-review]'); await until(`/nový soubor\\.txt/.test(document.querySelector('${W}').innerText)`, 'změny v kopii');
    // 3) úklid: kopie zmizí i ve Windows, kde ji OpenCode a program měly otevřenou; ostatní a projekt zůstanou
    await ev(`document.querySelector('${W} [data-wb-page="activity"]')?.click() || document.querySelector('[data-wb-tab="agents"]').click()`); await until(`!!${q('[data-wb-page="activity"]')}`, 'panel agentů'); await click('[data-wb-page="activity"]'); await until(`document.querySelectorAll('${W} [data-wb-drop]').length>=6`, 'kopie v Aktivitě');
    const trees = () => git('worktree', 'list', '--porcelain').match(/^worktree /gm).length, was = trees(); await click('[data-wb-drop]'); await until(`document.querySelectorAll('${W} [data-wb-drop]').length===5`, 'kopie smazaná'); assert.strictEqual(trees(), was - 1);
    assert.strictEqual(done.concat(who).filter((l) => !fs.existsSync(l.cwd)).length, 1, 'zmizela právě jedna složka'); assert.deepStrictEqual(fs.readdirSync(proj).filter((f) => f !== '.git').sort(), ['a.txt', 'b.txt']); await shot('uklid');
    console.log('app-agents-side OK (3 programy jedním kliknutím, oprávnění v porovnání, každý ve své kopii, projekt čistý, kopie jde smazat)');
  } catch (e) { console.error('app-agents-side FAILED:', e.message); await shot('chyba').catch(() => {}); try { console.error(String(await ev(`document.querySelector('${W}')?.innerText || document.body.innerText`)).slice(0, 1200)); } catch {} process.exitCode = 1; }
  finally { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { child.kill('SIGKILL'); } await wait(1500); try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 3 }); } catch {} process.exit(); }
})();
