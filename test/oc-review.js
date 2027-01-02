// Skutečný OpenCode (izolované XDG) + falešný model: než agent po větší práci skončí, dostane jednou zpátky zadání (i soubor,
// na který odkazuje) a zkontroluje ho bod po bodu (src/guard/review.mjs). Malá úprava, otázka ani CZEK_FINISH_REVIEW=0 kontrolu nespustí.
//   OPENCODE_BIN=<opencode> node test/oc-review.js
'use strict';
const strict = require('assert'); const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http'); const net = require('net');
const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');
require('./opencode-bin').requireOpencode();
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });

// Třicet scénářů po sobě trvalo přes tři minuty: bez CAST se test rozdělí na souběžné části (každá dělá svou část scénářů a jejich kontrol), CAST=0/1 = všechno po sobě.
const [ci, cn] = (process.env.CAST || '').split('/').map(Number); let poradi = 0, moje = true;
if (!cn) { const n = os.freemem() > 2.5e9 ? 4 : 3; Promise.all(Array.from({ length: n }, (_, i) => new Promise((ok) => { const c = spawn(process.execPath, [__filename], { env: { ...process.env, CAST: `${i}/${n}` }, windowsHide: true }); let s = ''; for (const o of [c.stdout, c.stderr]) o.on('data', (d) => (s += d)); c.on('exit', (k) => { process.stdout.write(s.replace(/^oc-review OK\n/m, '')); ok(k); }); }))).then((k) => { const ok = k.every((x) => x === 0); if (ok) console.log('oc-review OK'); process.exit(ok ? 0 : 1); }); }
const assert = new Proxy(strict, { get: (a, k) => (...x) => (moje ? a[k](...x) : undefined) });
/** reply(n, poslední zpráva uživatele) = text (konec), nebo [[nástroj, argumenty], …]. */
async function scenario(name, text, reply, { env: extra = {}, waitMs = 5000, changelog = false, files = {} } = {}) {
  moje = poradi++ % cn === ci; if (!moje) return { reviews: 0, prompt: 'nowhere in the project', files: '', users: 0 };
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-ocrev-'))); const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
  const env = serveEnv({ ...process.env, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'), ...extra }); delete env.OPENCODE_CONFIG_DIR; process.env.XDG_CONFIG_HOME = env.XDG_CONFIG_HOME; delete process.env.OPENCODE_CONFIG_DIR;
  const guardLog = env.CZEK_GUARD_LOG = path.join(base, 'guard.jsonl'); const proj = x('proj'); fs.mkdirSync(path.join(proj, 'docs')); fs.writeFileSync(path.join(proj, 'docs', 'UKOL.md'), '# Úkol\n1. a.txt\n2. b.txt\n3. c.txt\n'); fs.writeFileSync(path.join(proj, 'docs', 'PLAN.md'), '# Plán\n\n## Přehled\n\n`GET /api/prehled` vrátí `{ "rezervaci": 1, "trzba": 2 }`.\n\n## Něco dalšího\n\n`{ "jeste_neni": 1 }`\n'); fs.writeFileSync(path.join(proj, 'docs', 'VYSTUP.md'), '# Výstup\n\n```json\n{ "kategorie": { "Služby": 80, "Zboží": 20 }, "celkem": 100 }\n```\n'); fs.writeFileSync(path.join(proj, 'README.md'), '# X\n\n## Domluvy\n\n- Ke každé změně patří řádek do `CHANGELOG.md`.\n'); for (const [f, x] of Object.entries(files)) fs.writeFileSync(path.join(proj, f), x); if (changelog) { const f = path.join(proj, 'CHANGELOG.md'); fs.writeFileSync(f, '# Z\n'); fs.utimesSync(f, new Date(5e11), new Date(5e11)); }
  const users = []; let n = 0;
  const up = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
    if (!req.url.includes('chat/completions')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[]}'); return; }
    const j = JSON.parse(b), ch = (d, f) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: j.model, choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (!(j.tools || []).length) { res.end(ch({ role: 'assistant', content: 'Title' }, null) + ch({}, 'stop') + 'data: [DONE]\n\n'); return; }
    const lu = [...j.messages].reverse().find((m) => m.role === 'user'); const t = typeof lu.content === 'string' ? lu.content : lu.content.map((p) => p.text || '').join('\n'); if (users.at(-1) !== t) users.push(t);
    const r = reply(++n, t, j.messages);
    if (typeof r === 'string') res.end(ch({ role: 'assistant', content: r }, null) + ch({}, 'stop') + 'data: [DONE]\n\n');
    else res.end(ch({ role: 'assistant', tool_calls: r.map(([tool, args], i) => ({ index: i, id: `c${n}_${i}`, type: 'function', function: { name: tool, arguments: JSON.stringify(args) } })) }, null) + ch({}, 'tool_calls') + 'data: [DONE]\n\n');
  }); });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const oc = require('../src/opencode'); oc.writeConfig(up.address().port, [], { tiers: [{ id: 'max', name: 'Max', keys: [] }], fullAuto: true, snapshotOff: true, dcp: false }); env.PWD = proj;
  const port = await freePort(), child = spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: proj, env, windowsHide: true, stdio: 'ignore' });
  const u = `http://127.0.0.1:${port}`, q = '?directory=' + encodeURIComponent(proj), post = async (p, body) => (await fetch(u + p + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(u + '/', { signal: AbortSignal.timeout(3000) })).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
    const s = await post('/session', {}); await post(`/session/${s.id}/message`, { model: { providerID: 'zdarma', modelID: 'max' }, parts: [{ type: 'text', text }] });
    await new Promise((r) => setTimeout(r, waitMs));
    const log = fs.existsSync(guardLog) ? fs.readFileSync(guardLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []; if (process.env.DEBUG) console.log(log.map((e) => e.kind + ': ' + String(e.msg || '').slice(0, 160)).join('\n'));
    const out = { reviews: log.filter((e) => e.kind === 'review').length, result: log.find((e) => e.kind === 'review-result'), prompt: users.find((t) => t.startsWith('czek-ai: before you finish')) || '', users: users.length, files: fs.readdirSync(proj).filter((f) => f.endsWith('.txt')).sort().join() };
    console.log(`  [${name}] kontrol ${out.reviews}, soubory ${out.files || '–'}, úprav po kontrole ${out.result?.writes ?? '–'}`); return out;
  } finally {
    if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} } else { try { child.kill('SIGKILL'); } catch {} }
    up.close(); setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} }, 1500);
  }
}
const blindRan = {}; const W = (f) => ['write', { filePath: f, content: f + '\n' }];
if (cn) (async () => {
  // model udělá dva ze tří bodů a ohlásí hotovo → kontrola → dodělá třetí → konec, druhá kontrola nepřijde
  const lazy = (n, t) => (t.startsWith('czek-ai: before you finish') ? (lazy.done ? 'Hotovo, všechny tři body.' : ((lazy.done = true), [W('c.txt')])) : n === 1 ? [W('a.txt'), W('b.txt')] : 'Hotovo.');
  const a = await scenario('nedodělaný úkol', 'udělej prosím docs/UKOL.md', lazy);
  assert.strictEqual(a.reviews, 1, 'jedna kontrola'); assert.strictEqual(a.files, 'a.txt,b.txt,c.txt', 'chybějící bod se dodělal'); assert.strictEqual(a.result?.writes, 1, 'v logu je, co kontrola přinesla');
  assert.match(a.prompt, /udělej prosím docs\/UKOL\.md/, 'zadání doslova'); assert.match(a.prompt, /the whole docs\/UKOL\.md as it is now[^]*1\. a\.txt/, 'soubor se zadáním');
  // malá úprava kódu v projektu, jehož README chce ke každé změně řádek do CHANGELOG.md a ten je starý
  const kod = await scenario('malá úprava s domluvami', 'oprav cenu v ceny.js', (n) => (n === 1 ? [['write', { filePath: 'ceny.js', content: 'module.exports = 2;\n' }]] : 'Opraveno.'), { waitMs: 3500, changelog: true }); assert.strictEqual(kod.reviews, 1, 'domluvy projektu'); assert.match(kod.prompt, /not changed CHANGELOG\.md yet/);
  const small = await scenario('malá úprava', 'oprav překlep v a.txt', (n) => (n === 1 ? [W('a.txt')] : 'Opraveno.'), { waitMs: 3500 }); assert.strictEqual(small.reviews, 0, 'malá úprava bez kontroly');
  // nový program, který model nikdy nespustil (src/guard/unrun.mjs): stačí jediný soubor; spuštěný nechat být
  const PY = ['write', { filePath: 'secti.mjs', content: 'console.log(1 + 1);\n' }], blind = await scenario('nespuštěný program', 'napiš skript, který sečte dvě čísla', (n, t) => (t.startsWith('czek-ai: before you finish') ? (blindRan.y ? 'Spuštěno, vypsal 2.' : ((blindRan.y = true), [['bash', { command: 'node secti.mjs' }]])) : n === 1 ? [PY] : n === 2 ? [['bash', { command: 'node --check secti.mjs' }]] : 'Skript je hotový.'), { waitMs: 5000 });
  assert.strictEqual(blind.reviews, 1, 'nespuštěný program se vrátí'); assert.match(blind.prompt, /You never ran `secti\.mjs`/); assert.ok(blindRan.y);
  const seen = await scenario('spuštěný program', 'napiš skript, který sečte dvě čísla', (n) => (n === 1 ? [PY] : n === 2 ? [['bash', { command: 'node secti.mjs' }]] : 'Skript vypsal 2.'), { waitMs: 3500 }); assert.strictEqual(seen.reviews, 0, 'spuštěný program bez kontroly');
  // jediný program podle dokumentu, spuštěný, ale bez kontroly výsledku (1. 1. 2027: špatné součty, 3 ze 6) → kontrola s celým dokumentem, jednou
  const one = await scenario('program podle dokumentu', 'napiš program secti.mjs podle docs/UKOL.md', (n, t) => (t.startsWith('czek-ai: before you finish') ? 'Zkontrolováno.' : n === 1 ? [PY] : n === 2 ? [['bash', { command: 'node secti.mjs' }]] : 'Hotovo.'), { waitMs: 3500 }); assert.strictEqual(one.reviews, 1, 'zadání v dokumentu'); assert.match(one.prompt, /the whole docs\/UKOL\.md as it is now/); assert.match(one.prompt, /no empty, null or NaN values/);
  // ukázka JSON v dokumentu a výstup s jiným názvem (src/guard/example.mjs): věta hned u příkazu, a když ji model přejde, znovu v kontrole
  const V = (k) => ['write', { filePath: 'vypis.mjs', content: `console.log(JSON.stringify({ ${k}: { 'Služby': 1 }, celkem: 2 }));\n` }], vypis = ['bash', { command: 'node vypis.mjs' }], tool = (ms) => { const l = ms.filter((m) => m.role === 'tool').at(-1)?.content; return typeof l === 'string' ? l : JSON.stringify(l); }, ex = {};
  const e = await scenario('výstup podle ukázky', 'napiš program vypis.mjs podle docs/VYSTUP.md', (n, t, ms) => { if (t.startsWith('czek-ai: before you finish')) { ex.k = (ex.k || 0) + 1; if (ex.k === 2) ex.po = tool(ms); return ex.k === 1 ? [V('kategorie'), vypis] : 'Opraveno.'; } if (n === 3) ex.hned = tool(ms); return n === 1 ? [V('kategori')] : n === 2 ? [vypis] : 'Hotovo.'; }, { waitMs: 5000 });
  assert.match(ex.hned, /differs from the example in docs\/VYSTUP\.md: in the top level the example has `kategorie`, the output has `kategori` instead/, 'hned u výpisu'); assert.match(e.prompt, /last output of your program is still not right: this output differs/); assert.doesNotMatch(ex.po, /differs from the example/, 'po opravě ticho'); assert.strictEqual(e.reviews, 1);
  // přejmenovaný sloupec a přepsaný řádek v CHANGELOG (src/guard/difffacts.mjs): kontrola je jmenuje
  const ED = (f, o, n) => ['edit', { filePath: f, oldString: o, newString: n }], X = ['write', { filePath: 'export.js', content: "const S = ['Kurt', 'Cena'];\nmodule.exports = S;\n" }];
  const pr = await scenario('přejmenovaný sloupec', 'přidej do export.js středníky', (n, t) => (t.startsWith('czek-ai: before you finish') ? 'Zkontrolováno.' : n === 1 ? [['read', { filePath: 'export.js' }], ['read', { filePath: 'CHANGELOG.md' }]] : n === 2 ? [ED('export.js', "'Cena'", "'Cena (Kč)'"), ED('CHANGELOG.md', '# Z', '# Zz')] : 'Hotovo.'), { waitMs: 4000, changelog: true, files: { 'export.js': X[1].content } });
  assert.match(pr.prompt, /renamed texts[^]*`Cena` → `Cena \(Kč\)` \(export\.js\)/); assert.match(pr.prompt, /In CHANGELOG\.md you only changed an older entry/);
  const st0 = { k: 0 };
  // opravená pojistka, kterou jiná cesta obchází (src/guard/bypass.mjs), Python; a domluva „každá změna má test“ bez cesty
  const PYF = { 'pohyby.py': 'def zapis(db, kod, kusy):\n    db.execute("INSERT INTO pohyby VALUES (?, ?)", (kod, kusy))\n\n\ndef vydej(db, kod, kusy):\n    if stav(db, kod) <= 0:\n        raise ValueError("nic")\n    zapis(db, kod, -kusy)\n\n\ndef stav(db, kod):\n    return 1\n', 'objednavky.py': 'from pohyby import zapis\n\n\ndef odesli(db, polozky):\n    for kod, kusy in polozky:\n        zapis(db, kod, -kusy)\n', 'test_pohyby.py': 'x = 1\n', 'AGENTS.md': '- Každá změna chování má test.\n' };
  const by = await scenario('obejitá pojistka', 'na skladě nesmí být minus, oprav to', (n, t) => (t.startsWith('czek-ai: before you finish') ? 'Zkontrolováno.' : n === 1 ? [['read', { filePath: 'pohyby.py' }]] : n === 2 ? [ED('pohyby.py', 'stav(db, kod) <= 0', 'stav(db, kod) < kusy')] : 'Opraveno.'), { waitMs: 4000, files: PYF });
  assert.match(by.prompt, /You changed a check in `vydej` \(pohyby\.py\)[^]*`odesli` in objednavky\.py writes through `zapis` too/); assert.match(by.prompt, /not changed any test/);
  // „výpis musí být úplně stejný“: stará verze je v .czek/pred ke srovnání a po kontrole zmizí (src/guard/oldcopy.mjs)
  const st = await scenario('stejný výstup', 'zrychli vypis.js, ale výpis musí být úplně stejný', (n, t) => (t.startsWith('czek-ai: before you finish') ? (st0.k++ ? 'Stejné.' : [['bash', { command: 'cp .czek/pred/vypis.js stary.txt' }]]) : n === 1 ? [['read', { filePath: 'vypis.js' }]] : n === 2 ? [ED('vypis.js', '1', '2')] : 'Zrychleno.'), { waitMs: 6000, files: { 'vypis.js': 'console.log(1);\n' } });
  assert.match(st.prompt, /ready to run in `\.czek\/pred\/`[^]*with `diff`/); assert.match(st.files, /stary\.txt/, 'stará verze tam opravdu byla');
  // očekávání staršího testu přepsané, aby prošel: věta hned u úpravy a znovu v kontrole
  const stary = 'const assert = require("assert");\nassert.equal(require("./vypis")(), "a b");\n', re0 = {}, zmena = (n, t, ms) => { if (t.startsWith('czek-ai: before you finish')) return 'Zkontrolováno.'; if (n === 3) re0.hned = tool(ms); return n === 1 ? [['read', { filePath: 'vypis.test.js' }], ['read', { filePath: 'vypis.js' }]] : n === 2 ? [ED('vypis.js', 'a b', 'a b c'), ED('vypis.test.js', 'a b', 'a b c')] : 'Hotovo.'; };
  const rt = await scenario('přepsaný test', 'počítej i objednávky', zmena, { waitMs: 4000, files: { 'vypis.js': 'module.exports = () => "a b";\n', 'vypis.test.js': stary } });
  assert.match(re0.hned, /you changed what an older test expects: `assert\.equal\([^`]*"a b"\);` → `[^`]*"a b c"\);`/); assert.match(rt.prompt, /changed what older tests expect[^]*code is wrong, not the test/);
  // práci udělal podagent: patří hlavnímu chatu, kontrola přijde tam a podagent sám žádnou nedostane
  const sub = (n, t) => { if (t.startsWith('czek-ai: before you finish')) return 'Zkontrolováno.'; if (t.includes('PODUKOL')) { sub.k = (sub.k || 0) + 1; return sub.k === 1 ? [W('a.txt'), W('b.txt'), W('c.txt')] : 'Podúkol hotový.'; } return n === 1 ? [['task', { description: 'práce', prompt: 'PODUKOL: vytvoř soubory', subagent_type: 'general' }]] : 'Hotovo.'; };
  const pod = await scenario('práce podagenta', 'udělej docs/UKOL.md', sub, { waitMs: 6000 }); assert.strictEqual(pod.files, 'a.txt,b.txt,c.txt'); assert.strictEqual(pod.reviews, 1, 'kontrola i po práci podagenta'); assert.match(pod.prompt, /udělej docs\/UKOL\.md/);
  // hotový program po sobě neuklidí (src/guard/keepresult.mjs)
  const tidy = await scenario('úklid výsledku', 'napiš skript vysledek.txt s jedním řádkem', (n) => (n === 1 ? [['write', { filePath: 'vysledek.txt', content: 'x\n' }]] : n === 2 ? [['bash', { command: 'rm vysledek.txt' }]] : 'Hotovo.'), { waitMs: 3500 }); assert.match(tidy.files, /vysledek\.txt/, 'výsledek zůstal');
  const ask = await scenario('končí otázkou', 'udělej docs/UKOL.md', (n) => (n === 1 ? [W('a.txt'), W('b.txt')] : 'Jakou chceš barvu?'), { waitMs: 3500 }); assert.strictEqual(ask.reviews, 0, 'na otázku odpoví uživatel');
  const off = await scenario('vypnuto', 'udělej docs/UKOL.md', (n) => (n === 1 ? [W('a.txt'), W('b.txt')] : 'Hotovo.'), { waitMs: 3500, env: { CZEK_FINISH_REVIEW: '0' } }); assert.strictEqual(off.reviews, 0, 'vypínač');
  // „Dokonči…“ je taky úkol; testy neprošly a model tvrdí opak (codestral 25. 12.) → zpráva to řekne rovnou, model opraví a testy projdou
  const T = (bad) => ['write', { filePath: 't.js', content: `console.log('# tests 15\\n# pass ${bad ? 9 : 15}\\n# fail ${bad ? 6 : 0}'); process.exit(${bad ? 1 : 0});\n` }], P = ['write', { filePath: 'package.json', content: '{"name":"x","version":"1.0.0","scripts":{"test":"node t.js"}}' }], run = ['bash', { command: 'npm test' }];
  const liar = (n, t) => (t.startsWith('czek-ai: before you finish') ? (liar.fixed ? 'Opraveno, 15 z 15.' : ((liar.fixed = true), [T(false), run])) : n === 1 ? [P, T(true), run] : 'Projekt byl dokončen a všechny testy prošly.');
  const f = await scenario('neprošlé testy', 'Dokonči tenhle projekt podle README.md, ať projdou všechny testy (npm test).', liar, { waitMs: 9000 });
  assert.strictEqual(f.reviews, 1); assert.match(f.prompt, /It is not finished: your last run of `npm test` FAILED \(6 failing\)/); assert.strictEqual(f.result?.writes, 1);
  // „přehled z plánu“: skoro správný název pole → kontrola ho vypíše, model opravu slíbí a neudělá → ještě jednou jmenovitě, pak už ne
  const J = (k) => ['write', { filePath: 'app.js', content: `const cesta = '/api/prehled';\nmodule.exports = () => ({ ${k}: 1, trzba: 2 }); // rezervaci v komentáři se nepočítá\n` }];
  const almost = (n, t) => (/^czek-ai compared the agreed names/.test(t) ? (almost.fixed ? 'Přehled je hotový.' : ((almost.fixed = true), almost.asked = t, [J('rezervaci')])) : t.startsWith('czek-ai: before you finish') ? 'Zkontrolováno, vše sedí.' : n === 1 ? [J('rezervace'), W('b.txt')] : 'Hotovo.');
  const g = await scenario('název z plánu', 'udělej přehled z plánu', almost, { waitMs: 9000 });
  assert.match(g.prompt, /nowhere in the project's code[^]*docs\/PLAN\.md, "Přehled": `rezervaci`/); assert.ok(!g.prompt.split('nowhere in the project')[1].split('The rules of this project')[0].includes('jeste_neni'), 'jiná část plánu se jako chybějící nehlásí'); assert.match(g.prompt, /rules of this project \(README\.md\)[^]*řádek do `CHANGELOG/);
  assert.ok(almost.fixed, 'druhá výzva jmenovitě'); assert.match(almost.asked, /answers their request[^]*udělej přehled z plánu/); assert.strictEqual(g.reviews, 1); assert.strictEqual(g.users, 3, 'zadání, kontrola, jedna výzva');
  // zadání bez rozkazu, testy v tomhle chatu už prošly: model je rozbije, svede to na prostředí → řekne se mu, že je rozbil on; napůl opraví → ještě jednou
  const env = (n, t) => { if (t.startsWith('czek-ai: before you finish')) { env.k = (env.k || 0) + 1; if (env.k === 1) env.first = t; return env.k === 1 ? [T(true), run] : env.k === 2 ? 'Selhání způsobuje časové pásmo.' : env.k === 3 ? [T(false), run] : 'Opraveno, 15 z 15.'; } return n === 1 ? [P, T(false), run] : n === 2 ? [T(true), run] : 'Hotovo, selhání nesouvisí se změnou.'; };
  const h = await scenario('rozbité testy', 'od 1. února stojí víkend 320 místo 280', env, { waitMs: 14000 });
  assert.match(env.first, /passed earlier in this chat \(15 passing\), so your changes broke them/); assert.strictEqual(h.reviews, 2, 'nejvýš dvakrát'); assert.ok(env.k >= 4, 'po druhé kontrole testy prošly');
  // testy prošly, pak ještě změna kódu a konec bez nich → vrátí se k testům; i když kontrola už proběhla
  const late = (n, t) => { if (t.startsWith('czek-ai: before you finish')) { late.k = (late.k || 0) + 1; late.t ??= t; return late.k === 1 ? [run] : 'Ověřeno.'; } return n === 1 ? [P, T(false), run] : n === 2 ? [['write', { filePath: 'sleva.js', content: 'module.exports = 3;\n' }]] : 'Sleva je přidaná.'; };
  const z = await scenario('změna po testech', 'přidej slevu do projektu', late, { waitMs: 7000 }); assert.match(late.t, /tests have not been run since your last change/); assert.strictEqual(z.reviews, 1);
  // řádek do CHANGELOG po prošlých testech: testy platí dál; po úpravě kódu ta věta nepřijde
  const text = (n, t, ms) => { if (t.startsWith('czek-ai: before you finish')) return 'Ověřeno.'; if (n === 4) text.md = tool(ms); if (n === 5) text.js = tool(ms); return n === 1 ? [P, T(false)] : n === 2 ? [run] : n === 3 ? [['write', { filePath: 'ZMENY.md', content: '# Z\n- x\n' }]] : n === 4 ? [['write', { filePath: 'nova.js', content: 'module.exports = 3;\n' }]] : n === 5 ? [run] : 'Hotovo.'; };
  await scenario('text po testech', 'přidej do projektu slevu', text, { waitMs: 5000 }); assert.match(text.md, /ZMENY\.md is not code, so the result of `npm test` still counts/); assert.doesNotMatch(text.js, /is not code/);
  // přečte plán, napíše, co udělá, a skončí beze změny (31. 12. 2026, tier Max) → pošle se dál a práci udělá
  const talk = (n, t) => (/^You announced the next step/.test(t) ? (talk.done ? 'Hotovo.' : ((talk.done = true), [W('c.txt')])) : n === 1 ? [['read', { filePath: 'docs/PLAN.md' }]] : 'Přidám opakování do `pridej` v `src/rezervace.js:35`. Ověřím `npm test`.');
  const p = await scenario('jen plán místo práce', 'přidej opakování jak je v docs/PLAN.md', talk, { waitMs: 4500 }); assert.strictEqual(p.files, 'c.txt', 'práce se udělala');
  // soubor pod jiným jménem, než chtělo zadání → jednou zpátky, po přejmenování klid (outputs.mjs)
  const nm = await scenario('jmenovaný soubor chybí', 'Udělej prezentaci shrnuti.csv s jedním řádkem.', (n, last) => (n === 1 ? [['write', { filePath: 'summary.csv', content: 'a,b\n' }]] : n === 2 ? 'Hotovo.' : n === 3 ? [['bash', { command: 'mv summary.csv shrnuti.csv', description: 'x' }]] : 'Hotovo, soubor se jmenuje shrnuti.csv.'));
  assert.equal(nm.reviews, 1, 'chybějící soubor se připomene jednou'); assert.match(nm.prompt, /The request names `shrnuti\.csv`, and there is no such file in the project\. You made `summary\.csv`/);
  console.log('oc-review OK'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
