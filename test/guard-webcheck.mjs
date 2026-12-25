// Kontrola hotového webu (src/guard/webcheck.mjs) ve skutečném skrytém Chromu/Edge: co nahlásit a co ne + kola přes plugin.
import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { webCheck, changedWebFiles, pagesOf, webText, WEB_PREFIX, MAX_ROUNDS } from '../src/guard/webcheck.mjs'; import { findBrowser } from '../src/guard/cdp.mjs'; import { CzekGuard } from '../src/guard/index.mjs';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-wc-')); let n = 0;
const site = (files) => { const d = path.join(root, 's' + n++); for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); } return d; };
const H = '<!doctype html><html lang="cs"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>t</title>';
try {
  // co se zkouší: změněné .html, jinak nejbližší index.html; projekt s buildem, šablony a node_modules ne
  const p = site({ 'index.html': H, 'js/a.js': '1', 'node_modules/x/index.html': H, 'app/package.json': '{"devDependencies":{"vite":"1"}}', 'app/index.html': H, 'tpl/a.html': H + '{{ name }}' });
  assert.deepEqual(changedWebFiles(p, 0).map((f) => path.relative(p, f).replace(/\\/g, '/')).sort(), ['app/index.html', 'index.html', 'js/a.js', 'tpl/a.html']);
  assert.deepEqual(changedWebFiles(p, Date.now() + 60000), []);
  assert.deepEqual(pagesOf(p, [path.join(p, 'js/a.js')]), [path.join(p, 'index.html')]);
  assert.deepEqual(pagesOf(p, [path.join(p, 'app/index.html'), path.join(p, 'tpl/a.html')]), []);
  if (!findBrowser()) { console.log('guard-webcheck: výběr stránek OK, zbytek přeskočen (není Chrome ani Edge)'); process.exit(0); }
  const framework = site({
    'package.json': '{"scripts":{"build":"node should-not-run.js"},"devDependencies":{"vite":"*"}}',
    'src/App.tsx': 'export default function App() { return null; }',
    'dist/index.html': H + '<style>@media(max-width:350px){.hero{width:410px}}</style><h1 class="hero" id="50%">Local test</h1><a href="#50%">Raw</a><a href="#50%25">Encoded</a><a href="#missing">Missing</a><script type="module" src="./app.js"></script>',
    'dist/app.js': 'document.body.dataset.loaded="yes";',
  });
  const result = await webCheck(framework, 0);
  assert.equal(result.pages[0].file, 'dist/index.html');
  assert.deepEqual(result.pages[0].problems.filter(p => p.startsWith('Links point')), ['Links point to sections that do not exist: #missing']);
  assert.match(result.pages[0].problems.join('\n'), /320 px wide phone/);
  assert.doesNotMatch(result.pages[0].problems.join('\n'), /375 px wide phone|Opened directly from disk|app.js HTTP/);
  fs.utimesSync(path.join(framework, 'dist/index.html'), new Date(5000), new Date(5000));
  assert.equal(await webCheck(framework, Date.now() - 15000), null);
  // vypršení času uprostřed klikání: dosud zjištěné chyby se nezahodí
  const slow = site({ 'index.html': H + '<h1>P</h1><button onclick="const t=Date.now();while(Date.now()-t<30000){}">Klik</button><script>nic.foo()</script>' });
  const part = await webCheck(slow, 0, { timeoutMs: 6000 });
  assert.match(part.pages[0].problems.join('\n'), /nic is not defined/); assert.equal(part.pages[0].incomplete, true);
  assert.match(webText(part.pages, 1), /ran out of time and is not complete/);
  const good = site({ 'index.html': H + '<nav><a href="#b">B</a></nav><main><h2 id="b">Nadpis</h2><button id="x">Klik</button><button id="c">=</button><div id="d"><button>Delegované</button></div><form onsubmit="event.preventDefault();this.append(\'Děkujeme\')"><input required type="email"><input type="date"><button>Odeslat</button></form><button disabled>Vypnuté</button></main><script>x.onclick=()=>x.textContent="ok";c.addEventListener("click",()=>{});d.addEventListener("click",()=>{})</script>' });
  const bad = site({ 'index.html': '<!doctype html><meta charset="utf-8"><title>t</title><a href="#nic">x</a><div style="position:fixed;inset:0;top:200px"></div><div style="height:250px"></div><button onclick="x()">Vstoupit</button><p>Ruční příprava, měnící se龘 chuť</p><b style="background:#ddd0cc;color:#fff">Rezervovat</b><script src="chybi.js"></script><script>nic.foo()</script>' });
  const mod = { 'index.html': H + '<h1>M</h1><button id="s">Start</button><button>Nic</button><script type="module" src="./a.js"></script>', 'a.js': 'document.getElementById("s").onclick=()=>document.body.append("hra")' };
  const game = site({ 'index.html': H + '<body style="margin:0;background:#000"><canvas id="c" width="800" height="600"></canvas><div id="o"><button onclick="o.remove()">Začít</button></div><script>const x=c.getContext("2d");(function f(){x.fillStyle="#000";x.fillRect(0,0,800,600);requestAnimationFrame(f)})();addEventListener("keydown",()=>{hrac.x++})</script>' });
  const dead = site({ 'index.html': H + '<h1>R</h1><form id="r"><input required><select required><option value="">?</option><option>2</option></select><button>Rezervovat</button></form><script>r.addEventListener("submit",e=>e.preventDefault())</script>' });
  // useknutý atribut a zbytky kódu ve stránce (web kavárny 25. 12. 2026); ukázka kódu a běžný text se nehlásí
  const cut = site({ 'index.html': H + `<h1>R</h1><form id="f" onsubmit="event.preventDefault(); let name = this.elements['name'].value; this.parentElement.innerHTML = '<div class=\\"done\\">Děkujeme, ' + name + '! Ozveme se.</div>';"><input name="name" required><button>Poslat</button></form><p>Cena: NaN Kč</p><p>Ahoj \${user.name}</p>` });
  const over = (first) => site({ 'index.html': H + `<style>.o{position:relative;height:500px}.o img{position:absolute;inset:0;width:100%;height:100%}.o div{position:relative}</style><div class="o">${first ? '<img src="a.svg" alt=""><div><h1>Kavárna v srdci města</h1></div>' : '<div><h1>Kavárna v srdci města</h1></div><img src="a.svg" alt="">'}</div>`, 'a.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><rect width="800" height="500" fill="#864"/></svg>' });
  { const [u, v] = (await Promise.all([webCheck(over(false), 0), webCheck(over(true), 0)])).map((r) => r.pages[0].problems.join('\n')); assert.match(u, /main heading "Kavárna v srdci města" is hidden behind <img src="a.svg">/); assert.doesNotMatch(v, /hidden behind/); }
  const clean = site({ 'index.html': H + `<h1>Kurz JavaScriptu</h1><p>Hodnota undefined znamená, že proměnná ještě nemá přiřazenou žádnou hodnotu, a NaN není číslo.</p><pre>'a' + name + 'b' \${x}</pre><p>Použij <code>[object Object]</code>. Otevřeno 8 + 2 hodiny, „káva“ + 'dort' za 99 Kč.</p><button onclick="this.after('ok')">Klik</button><button onclick="return false" hidden>x</button>` });
  { const [c, z] = (await Promise.all([webCheck(cut, 0), webCheck(clean, 0)])).map((r) => r.pages[0].problems.join('\n'));
    assert.match(c, /onsubmit attribute of <form id="f"> is cut off after .*class=/); assert.match(c, /Pieces of code are visible/); assert.match(c, /' \+ name \+ '/); assert.match(c, /NaN Kč/); assert.match(c, /user\.name/); assert.doesNotMatch(z, /code|cut off/i, z); }
  const rel = site({ 'index.html': H + '<h1>R</h1><form><input name="a" required><button>Poslat</button></form><form action="https://example.com/x"><input><button>Ven</button></form>' });
  for (const [d, re] of [[dead, /"Rezervovat" does nothing visible/], [rel, /"Poslat" only reloads/]]) { const t = (await webCheck(d, 0)).pages[0].problems.join('\n'); assert.match(t, re); assert.doesNotMatch(t, /Ven/); }
  const [g, b, m, s, k] = (await Promise.all([webCheck(good, 0), webCheck(bad, 0), webCheck(site(mod), 0), webCheck(site(mod), 0, { userText: 'udělej to jako localhost' }), webCheck(game, 0)])).map((r) => r.pages[0].problems.join('\n'));
  assert.equal(g, ''); for (const re of [/nic is not defined/, /chybi\.js/, /"Vstoupit" cannot be clicked: another element \(div\)/, /#nic/, /viewport/, /Stray foreign characters[^\n]*měnící se/, /Unreadable text[^\n]*"Rezervovat"/]) assert.match(b, re);
  assert.match(m, /Opened directly from disk/); assert.match(m, /"Nic" does nothing/); assert.doesNotMatch(m, /"Start"/); assert.doesNotMatch(s, /Opened directly/);
  // kalkulačka: spočítat příklad; špatná hlásí zaokrouhlení a chybějící čárku, správná nic
  const calc = (keys, done, note = '') => site({ 'index.html': `<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>K</title></head><body><h1>Kalkulačka</h1><output id="o">0</output>${note}<div>${[...keys].map((k) => `<button style="padding:14px 18px">${k}</button>`).join('')}</div><script>let v='';document.querySelector('div').onclick=e=>{const t=e.target.innerText;if(t.length!==1)return;if(t==='=')v=String(${done});else if(t==='C')v='';else v+=t;o.textContent=v||'0'}</script></body></html>` });
  const [c1, c2, c3] = (await Promise.all([webCheck(calc('0123456789+-.C=', 'eval(v)'), 0), webCheck(calc('0123456789+-C=', 'eval(v)'), 0), webCheck(calc('0123456789+-.C=', 'Number(eval(v).toPrecision(12))'), 0)])).map((r) => r.pages[0].problems.join('\n'));
  const misleading = (await webCheck(calc('0123456789+-.C=', 'v.includes(".") ? 0.31 : 15', '<aside><p>0.3</p><p>15</p></aside>'), 0)).pages[0].problems.join('\n');
  assert.match(misleading, /0\.1 \+ 0\.2 = does not show 0\.3/, 'unchanged numbers elsewhere cannot satisfy a calculator check');
  // zpětná lomítka v onclick (model je tam 19. 12. napsal při opravě): hlášení musí říct důvod
  const esc = (await webCheck(site({ 'index.html': `<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>K</title></head><body><h1>Kalkulačka</h1><output id="o">0</output><div>${[...'0123456789+-.='].map((k) => `<button style="padding:14px 18px" onclick="add(\\'${k}\\')">${k}</button>`).join('')}</div><script>function add(k){}</script></body></html>` }), 0)).pages[0].problems.join('\n');
  assert.match(esc, /does not show 15\. Error on click: SyntaxError[\s\S]*14 onclick attributes contain/);
  assert.match(c1, /0\.30000000000000004/); assert.match(c2, /no decimal point key/); assert.doesNotMatch(c3, /calculator|0\.1/i);
  // vzhled: splývající text, text přes text, fotka jako pruh, jedna fotka dokola, volná fotka vydávaná za vlastní práci; a totéž v pořádku = ticho
  const png = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><rect width="900" height="600" fill="#987"/></svg>'), page = (css, body) => `<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>T</title><style>body{margin:0;background:#fff;color:#222}img{display:block;max-width:100%}${css}</style></head><body>${body}</body></html>`;
  const ugly = site({ 'index.html': page('.d{background:#221;color:#fff}.d small{color:#443}.g{display:grid;grid-template-columns:40px 60px 300px}h2{font-size:40px;margin:0}.p{width:60px;height:400px;object-fit:cover}', `<section class="d"><h1>Dílna</h1><small>Cena bez dopravy</small></section><section class="g"><h2>Rezervace</h2><p>Ilustrační fotky dílny</p></section>${`<img class="p" src="${png}" alt="Stůl">`.repeat(3)}`) });
  const work = (note) => site({ 'index.html': page('', `<h1>Dílna</h1><section><h2>Ukázky naší práce</h2><p>${note}</p><img src="images/stul.svg.jpg" alt="Stůl"></section>`), 'images/FOTKY.txt': 'Volné fotky\nstul.jpg: Table\n', 'images/stul.jpg': 'x' });
  const fix = (d) => { const f = path.join(d, 'index.html'); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('stul.svg.jpg', 'stul.jpg')); return d; };
  const [u, w1, w2] = (await Promise.all([webCheck(ugly, 0), webCheck(fix(work('Stoly a skříně.')), 0), webCheck(fix(work('Ilustrační foto.')), 0)])).map((r) => r.pages[0].problems.join('\n'));
  for (const re of [/almost invisible[^\n]*"Cena bez dopravy"/, /overlaps other text[^\n]*"Rezervace"/, /3 photo\(s\) are squeezed/, /on the page 3 times/]) assert.match(u, re); assert.match(w1, /"Ukázky naší práce" there are stock photos/); assert.doesNotMatch(w2, /stock photos/);
  assert.match(k, /hrac is not defined/); assert.match(k, /single colour/);

  // přes plugin: chyby se vrátí agentovi, stejné chyby podruhé už ne, po nové zprávě uživatele znovu; otázka a vypínač = nic
  let reset = 0; const sent = []; const plug = async (dir, o = {}) => CzekGuard({ directory: dir, client: { session: { get: async () => ({ data: { directory: dir } }), promptAsync: async (q) => { if (!reset++) throw Object.assign(new Error('The socket connection was closed unexpectedly.'), { code: 'ECONNRESET' }); /* zavřené spojení: výzva se nesmí ztratit */ sent.push(q.body.parts[0].text); } } } }, o);
  const turn = async (h, text, reply, dir) => { await h['chat.message']({ sessionID: 's', agent: 'build' }, { parts: [{ type: 'text', text }], message: {} }); if (dir) fs.utimesSync(path.join(dir, 'index.html'), new Date(), new Date()); await idle(h, reply); };
  const idle = async (h, reply) => { const id = 'm' + n++; await h.event({ event: { type: 'message.part.updated', properties: { part: { id: 't' + id, type: 'tool', tool: 'write', callID: 'c' + id, state: { status: 'completed' }, sessionID: 's', messageID: id } } } }); await h.event({ event: { type: 'message.part.updated', properties: { part: { id: 'p', type: 'text', text: reply, sessionID: 's', messageID: id } } } }); await h.event({ event: { type: 'message.updated', properties: { info: { role: 'assistant', sessionID: 's', id, finish: 'stop', providerID: 'a', modelID: 'b', mode: 'build' } } } }); await h.event({ event: { type: 'session.status', properties: { sessionID: 's', status: { type: 'idle' } } } }); await new Promise((r) => setTimeout(r, 100)); for (let i = 0; i < 300 && !settled(sent.length); i++) await new Promise((r) => setTimeout(r, 50)); };
  let want = 0, until = 0; const settled = (x) => x >= want || Date.now() > until; const expect = (x, ms = 15000) => { want = x; until = Date.now() + ms; };
  const h = await plug(bad); expect(1); await turn(h, 'udělej hru', 'Hotovo.', bad); assert.equal(sent.length, 1); assert.ok(sent[0].startsWith(WEB_PREFIX)); assert.match(sent[0], /Vstoupit/);
  await h['chat.message']({ sessionID: 's', agent: 'build' }, { parts: [{ type: 'text', text: sent[0] }], message: {} }); expect(9, 9000); await idle(h, 'Opraveno.'); assert.equal(sent.length, 1, 'stejné chyby znovu neposílat');
  expect(9, 6000); await turn(h, 'udělej hru', 'Mám použít modrou?', bad); assert.equal(sent.length, 1, 'otázka uživateli: ' + sent[1]);
  const off = await plug(bad, { webCheck: false }); expect(9, 5000); await turn(off, 'udělej hru', 'Hotovo.', bad); assert.equal(sent.length, 1, 'vypínač'); assert.equal(MAX_ROUNDS, 3);
  console.log('guard-webcheck OK (výběr stránek, zdravá stránka bez hlášení, zakryté a mrtvé tlačítko, chyby, moduly z disku, černá hra, kola přes plugin)');
} finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
