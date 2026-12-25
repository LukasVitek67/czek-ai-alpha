// CELÁ appka ze zdrojáků (skrytě, dočasný profil i pracovní složka): nová relace v okně OpenCode ukáže výběr presetu
// místo loga, klik na „Oprava chyby“ přepne nativního agenta OpenCode na bugfix, ruční přepnutí agenta v liště promptu
// (nativní menu) výběr srovná, v logu žádné chyby. Snímek: docs/research/2026-11-26-presets/app-presets.png.
//   OPENCODE_BIN=<opencode> node test/app-presets.js
'use strict';
if (process.env.APP_EXE === 'none') delete process.env.APP_EXE; // „none“ = ze zdrojáků, jako u ostatních testů
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const cdp = require('./app-cdp');
// nová (rozepsaná) relace: rozvržení s taby /new-session, klasické (chaty vlevo, výchozí) /<složka>/session bez id
const isNewPath = (p) => p.includes('new-session') || /^\/[\w-]+\/session\/?$/.test(p);

const CDP = Number(process.env.PRESETS_CDP_PORT) || 9365;
const OC_PORT = Number(process.env.PRESETS_OC_PORT) || 4451;
const root = path.join(__dirname, '..');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-apppresets-'));
const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
const ud = x('userdata');
const proj = x('proj');
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ router: 'zdarma', lang: 'cs', providers: {}, wizardDone: true, lastCwd: proj, ...(process.env.PRESETS_LOOK ? { ocLook: process.env.PRESETS_LOOK } : {}) }));
const env = { ...process.env, ZDARMA_USER_DATA: ud, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'),
  ZDARMA_OC_PORT: String(OC_PORT), ZDARMA_HIDDEN: '1', ZDARMA_DEBUG: '1' };
delete env.OPENCODE_CONFIG_DIR;
// falešný model pro „Napsat plán modelem“ ve vlastním presetu (main: modelChat → ZDARMA_TEST_MODEL_URL)
const PLAN = ['## Goal of this mode', 'Write clear Czech essays for school.', '## Plan', '1. Read the assignment and the teacher rubric.', '2. Outline, then draft in Markdown.',
  '## Quality bar', '- Correct Czech grammar and a clear structure.', '## Verify before saying done', '- Re-read the whole text against the rubric.', '## Avoid', '- Copying sources without citing them.'].join('\n');
const modelHits = [];
const fakeModel = require('http').createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { modelHits.push(b.length); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ model: 'fake-max', choices: [{ message: { role: 'assistant', content: PLAN } }] })); }); });
const MODEL_PORT = 47600 + Math.floor(Math.random() * 300);
fakeModel.listen(MODEL_PORT, '127.0.0.1');
env.ZDARMA_TEST_MODEL_URL = `http://127.0.0.1:${MODEL_PORT}/v1/chat/completions`;
const OC = `127.0.0.1:${OC_PORT}`;
// každé CDP volání s limitem: během načítání stránky (dlouhý iframe) se Runtime.evaluate umí zaseknout
const ev = (expr) => Promise.race([cdp.evaluate(CDP, OC, expr), wait(8000).then(() => ({ err: 'cdp timeout' }))]).catch((e) => ({ err: e.message }));
const readLog = () => { for (const f of ['zdarma.log', 'czek-ai.log']) { const p = path.join(ud, f); if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8'); } return ''; };
const state = () => ev(`(() => {
  const h = document.querySelector('[data-czek-presets]');
  const opts = h ? [...h.querySelectorAll('.cp-opt[data-agent]')] : [];
  const trig = [...document.querySelectorAll('form button[aria-haspopup], [data-component="session-prompt-dock"] button[aria-haspopup]')].find((b) => /^(build|plan|web-design|ui-design|web-app|backend|bugfix|game-3d|school|refactor|my-[a-z0-9-]+)$/.test(b.textContent.trim().toLowerCase()));
  const svg = [...document.querySelectorAll('svg')].find((s) => s.getBoundingClientRect().width > 200);
  return { path: location.pathname, picker: !!h, options: opts.map((o) => o.dataset.agent), checked: opts.filter((o) => o.getAttribute('aria-checked') === 'true').map((o) => o.dataset.agent),
    agent: trig ? trig.textContent.trim().toLowerCase() : null, status: h ? h.querySelector('.cp-status').textContent : null, bigLogoVisible: !!(svg && svg.getBoundingClientRect().height > 0) };
})()`);

(async () => {
  const args = ['--password-store=basic', `--remote-debugging-port=${CDP}`];
  const child = spawn(process.env.APP_EXE || require('electron'), process.env.APP_EXE ? args : require('./electron-args').srcArgs(['.', ...args]), { cwd: root, env, stdio: 'ignore', detached: process.platform !== 'win32' });
  let exited = null;
  child.on('exit', (c, s) => { exited = { c, s }; });
  try {
    // okno OpenCode → nová relace (draft); když appka otevře jinou stránku, jdeme do nové relace složky projektu
    let s = null;
    for (let i = 0; i < 240; i++) {
      await wait(1000);
      if (exited) break;
      s = await state();
      if (s?.picker && s.agent) break;
      if (i >= 30 && s && !s.err && s.path && !isNewPath(s.path) && i % 15 === 0) {
        await ev(`location.href = '/' + btoa(unescape(encodeURIComponent(${JSON.stringify(proj)}))).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '') + '/session'`);
      }
    }
    console.log('nová relace:', JSON.stringify(s));
    assert.ok(!exited, 'appka běží');
    assert.ok(s?.picker, 'výběr presetu v nové relaci');
    const rules = 'dialog[data-output-rules]';
    for (const edit of [true, false]) {
      await ev("document.querySelector('.cp-rules').click()");
      for (let i = 0; i < 50 && !await ev(`!!document.querySelector('${rules}')`); i++) await wait(100);
      const values = await ev(`(() => {
        const dialog = document.querySelector('${rules}');
        const pick = dialog.querySelector('select'), input = dialog.querySelector('textarea');
        const result = [];
        for (const key of ['*', 'bugfix']) {
          pick.value = key; pick.dispatchEvent(new Event('change'));
          if (${edit}) { input.value = 'rule-' + key; input.dispatchEvent(new Event('input')); }
          result.push(input.value);
        }
        dialog.querySelector('.ce-primary').click();
        return result;
      })()`);
      assert.deepStrictEqual(values, ['rule-*', 'rule-bugfix']);
      for (let i = 0; i < 50 && await ev(`!!document.querySelector('${rules}')`); i++) await wait(100);
      assert.strictEqual(await ev(`!!document.querySelector('${rules}')`), false);
    }
    console.log('output rules UI OK');
    assert.strictEqual(await ev("document.querySelector('[data-czek-bypass]')?.getAttribute('aria-pressed')"), 'false');
    console.log('Bypass OFF visible');
    if (process.env.CZEK_RULES_ONLY) { fakeModel.close(); return; }
    assert.deepStrictEqual(s.options, ['web-design', 'ui-design', 'web-app', 'backend', 'bugfix', 'game-3d', 'school', 'refactor', 'architecture', 'build'], '10 voleb v pořadí presets.json');
    assert.ok(!s.bigLogoVisible, 'logo OpenCode místo výběru skryté');
    assert.deepStrictEqual(s.checked, [s.agent], 'vybraná volba = aktuální agent OpenCode');
    // klik na „Oprava chyby“ → nativní agent bugfix
    await ev(`document.querySelector('[data-czek-presets] .cp-opt[data-agent="bugfix"]').click()`);
    for (let i = 0; i < 20; i++) { await wait(250); s = await state(); if (s.agent === 'bugfix') break; }
    console.log('po kliku:', JSON.stringify({ agent: s.agent, checked: s.checked, status: s.status }));
    assert.strictEqual(s.agent, 'bugfix', 'nativní agent OpenCode přepnutý na bugfix');
    assert.deepStrictEqual(s.checked, ['bugfix']);
    assert.match(s.status, /^[^·]{3,40} · 5 skills/, 'stavový řádek: jméno postupu a počet skills');
    // ruční přepnutí v liště promptu (nativní menu) → výběr se srovná
    await ev(`(async () => {
      const ptr = { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', button: 0, isPrimary: true };
      const t = [...document.querySelectorAll('form button[aria-haspopup], [data-component="session-prompt-dock"] button[aria-haspopup]')].find((b) => b.textContent.trim().toLowerCase() === 'bugfix');
      const lb = t.getAttribute('aria-haspopup') === 'listbox'; // klasické rozvržení: listbox Select
      t.dispatchEvent(new PointerEvent('pointerdown', ptr)); if (!lb) t.click();
      let it = null; for (let i = 0; i < 25 && !it; i++) { await new Promise((r) => setTimeout(r, 40)); it = [...document.querySelectorAll(lb ? '[role="option"]' : '[role="menuitemradio"]')].find((m) => m.textContent.trim().toLowerCase() === 'web-design'); }
      it.dispatchEvent(new PointerEvent('pointermove', ptr)); it.dispatchEvent(new PointerEvent('pointerenter', { ...ptr, bubbles: false }));
      await new Promise((r) => setTimeout(r, 30));
      for (const k of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) it.dispatchEvent(new (k.startsWith('pointer') ? PointerEvent : MouseEvent)(k, ptr));
      it.click();
    })()`);
    for (let i = 0; i < 20; i++) { await wait(250); s = await state(); if (s.checked[0] === 'web-design') break; }
    console.log('ruční přepnutí:', JSON.stringify({ agent: s.agent, checked: s.checked, status: s.status }));
    assert.strictEqual(s.agent, 'web-design');
    assert.deepStrictEqual(s.checked, ['web-design'], 'výběr následuje nativního agenta');
    // šablony z Framer Marketplace (9. 12.): proužek jen u web-design, tlačítko otevře framer.com/marketplace v panelu Prohlížeč
    const fr = () => ev(`(() => { const f = document.querySelector('[data-czek-presets] .fr'); return { shown: !!f && !f.hidden, text: f ? f.innerText : '', open: document.documentElement.classList.contains('czek-br-open'), url: document.querySelector('[data-czek-br] .br-url')?.value || '' }; })()`);
    let g = await fr();
    // proužek nahradilo Web Studio (test/app-studio.js); kdyby se vrátil, zkouší se celý
    if (!g.shown) console.log('proužek Framer: není (Web Studio)');
    else {
    assert.ok(/Framer Marketplace/.test(g.text), 'proužek Framer u web-design: ' + JSON.stringify(g));
    await ev(`document.querySelector('[data-czek-presets] .fr-go').click()`);
    for (let i = 0; i < 40; i++) { await wait(500); g = await fr(); if (/framer\.com\/marketplace/.test(g.url)) break; }
    console.log('Framer v panelu:', JSON.stringify({ open: g.open, url: g.url }));
    assert.ok(g.open, 'panel Prohlížeč otevřený');
    assert.match(g.url, /framer\.com\/marketplace/, 'panel načetl Framer Marketplace');
    await cdp.shot(CDP, OC, path.join(root, 'docs', 'research', '2026-12-09-web-templates', 'framer-panel.png')).catch((e) => console.log('snímek nevyšel:', e.message));
    // první šablona z výpisu (jako klik uživatele) → panel ukáže „Framer Marketplace · název“ a povolí Použít v czek-ai
    const view = (await cdp.targets(CDP)).find((t) => t.type === 'page' && /framer\.com\/marketplace/.test(t.url));
    let href = null;
    for (let i = 0; i < 20 && view && !href; i++) {
      await wait(1000);
      const r = await cdp.call(view, 'Runtime.evaluate', { expression: `[...document.querySelectorAll('a[href*="/marketplace/templates/"]')].map((a) => a.href).find((h) => /\\/marketplace\\/templates\\/[^/?#]+\\/?$/.test(h) && !/\\/category\\//.test(h)) || null`, returnByValue: true }).catch(() => null);
      href = r?.result?.value || null;
    }
    console.log('šablona z výpisu:', href);
    assert.ok(href, 'na Framer Marketplace je odkaz na šablonu');
    await ev(`(() => { const u = document.querySelector('[data-czek-br] .br-url'); u.value = ${JSON.stringify(href)}; u.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return true; })()`);
    const frBar = () => ev(`(() => { const d = document.querySelector('[data-czek-br]'); const m = d.querySelector('.br-fr button:not(.br-fr-2)'); const lg = d.querySelectorAll('.br-fr button.br-fr-2')[0]; return { on: d.classList.contains('br-framer'), text: d.querySelector('.br-fr span').innerText, main: m.textContent, disabled: m.disabled, login: lg.hidden ? '' : lg.textContent }; })()`);
    let fb = null;
    for (let i = 0; i < 30; i++) { await wait(1000); fb = await frBar(); if (fb.on && !fb.disabled && /zdarma|free|placen|paid/.test(fb.text)) break; }
    console.log('proužek šablony:', JSON.stringify(fb));
    assert.ok(fb.on && !fb.disabled && /Framer Marketplace/.test(fb.text), 'proužek na stránce šablony');
    assert.ok(/zdarma|free|placen|paid/.test(fb.text), 'proužek pozná šablonu zdarma / placenou: ' + JSON.stringify(fb));
    if (/zdarma|free/.test(fb.text)) assert.ok(fb.login, 'šablona zdarma bez účtu → tlačítko Přihlásit k Frameru');
    await ev(`document.querySelector('[data-czek-br] .br-fr button:not(.br-fr-2)').click()`); await wait(1200);
    let pt = '';
    for (let i = 0; i < 10; i++) { pt = await ev(`(() => { const p = document.querySelector('[data-component="prompt-input"], [aria-label="Prompt"]') || document.querySelector('form [contenteditable="true"]'); return p ? p.innerText : 'bez promptu: ' + [...document.querySelectorAll('[contenteditable]')].map((x) => x.getAttribute('aria-label')).join(','); })()`); if (typeof pt === 'string' && pt.includes(href)) break; await wait(800); }
    console.log('zadání:', typeof pt === 'string' ? pt.slice(0, 160).replace(/\n/g, ' / ') : JSON.stringify(pt));
    assert.ok(String(pt).includes(href) && /Framer Marketplace/.test(pt) && /clone_site/.test(pt) && /browser design/.test(pt) && /index\.html/.test(pt) && !/design new/.test(pt), 'Postavit podle šablony vloží odkaz a postup přes FigCraft');
    await cdp.shot(CDP, OC, path.join(root, 'docs', 'research', '2026-12-09-web-templates', 'framer-pouzit.png')).catch(() => {});
    // Přihlásit k Frameru: OpenCode přidá MCP server framer a panel otevře přihlášení Frameru (OAuth přes OpenCode)
    if (fb.login && process.env.FRAMER_LOGIN !== '0') {
      await ev(`document.querySelectorAll('[data-czek-br] .br-fr button.br-fr-2')[0].click()`);
      let lu = '';
      for (let i = 0; i < 30; i++) { await wait(1000); lu = await ev(`document.querySelector('[data-czek-br] .br-url').value`); if (/framer\.com\/(auth|login|signup)|api\.framer\.com/.test(lu)) break; }
      console.log('přihlášení Framer v panelu:', String(lu).slice(0, 90));
      assert.match(String(lu), /framer\.com/, 'Přihlásit k Frameru otevře přihlášení Frameru v panelu');
      const st = await ev(`fetch(location.origin + '/mcp?directory=' + encodeURIComponent((() => { const seg = location.pathname.split('/')[1] || ''; const b = seg.replace(/-/g, '+').replace(/_/g, '/'); return decodeURIComponent(escape(atob(b + '='.repeat((4 - b.length % 4) % 4)))); })())).then((r) => r.json()).then((j) => j.framer ? j.framer.status : 'chybí')`);
      console.log('Framer MCP v OpenCode:', st);
      assert.ok(/needs_auth|connected|failed|disabled/.test(String(st)), 'MCP server framer přidán do OpenCode: ' + st);
    }
    // přihlašovací stránka Frameru v panelu: rada k přihlášení e-mailem + tlačítko Vložit odkaz
    await ev(`(() => { const u = document.querySelector('[data-czek-br] .br-url'); u.value = 'https://framer.com/login/'; u.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return true; })()`);
    let mail = null;
    for (let i = 0; i < 30; i++) { await wait(1000); mail = await ev(`(() => { const h = document.querySelector('[data-czek-br] .br-hand'); const b = [...h.querySelectorAll('button')].filter((x) => x.offsetWidth).map((x) => x.textContent); return { text: h.innerText, buttons: b }; })()`); if (/Vložit odkaz|Paste link/.test(mail.buttons.join())) break; }
    console.log('přihlášení e-mailem:', JSON.stringify(mail));
    assert.ok(mail.buttons.length === 1 && /Vložit odkaz|Paste link/.test(mail.buttons[0]), 'na přihlašovací stránce Frameru je tlačítko Vložit odkaz: ' + JSON.stringify(mail));
    await cdp.shot(CDP, OC, path.join(root, 'docs', 'research', '2026-12-09-web-templates', 'framer-email.png')).catch(() => {});
    await ev(`document.querySelector('[data-czek-br] .br-bar .br-b:last-of-type')?.click(); true`);
    // zadání z promptu pryč (OpenCode rozepsaný text drží i přes restart): výběr všeho + Backspace, ověřit prázdno
    for (let i = 0; i < 5; i++) {
      const left = await ev(`(() => { const p = document.querySelector('[data-component="prompt-input"], [aria-label="Prompt"]'); if (!p) return 'bez promptu'; p.focus(); document.getSelection().selectAllChildren(p); document.execCommand('delete'); return p.innerText.trim().length; })()`);
      console.log('mazání promptu', i, JSON.stringify(left));
      if (left === 0) break;
      const tab = await cdp.page(CDP, OC);
      const rc = await ev(`(() => { const p = document.querySelector('[data-component="prompt-input"], [aria-label="Prompt"]'); p.scrollIntoView({ block: 'center' }); const r = p.getBoundingClientRect(); return { x: r.left + 20, y: r.top + 12 }; })()`);
      if (rc && Number.isFinite(rc.x)) for (const type of ['mousePressed', 'mouseReleased']) await cdp.call(tab, 'Input.dispatchMouseEvent', { type, x: rc.x, y: rc.y, button: 'left', clickCount: 1 }).catch((e) => console.log('klik', e.message));
      for (const type of ['keyDown', 'keyUp']) await cdp.call(tab, 'Input.dispatchKeyEvent', { type, key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 }).catch((e) => console.log('ctrl+a', e.message));
      for (const type of ['keyDown', 'keyUp']) await cdp.call(tab, 'Input.dispatchKeyEvent', { type, key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 }).catch((e) => console.log('backspace', e.message));
      await wait(400);
    }
    const leftLen = await ev(`document.querySelector('[data-component="prompt-input"], [aria-label="Prompt"]').innerText.trim().length`);
    if (leftLen !== 0) await cdp.shot(CDP, OC, path.join(base, 'prompt-left.png')).then(() => console.log('snímek', path.join(base, 'prompt-left.png'), 'zbylo', JSON.stringify(leftLen))).catch(() => {});
    assert.strictEqual(leftLen, 0, 'prompt po zkoušce Framer prázdný');
    console.log('šablony Framer: OK (proužek zdarma/placená, Postavit podle šablony, přihlášení Framer)');
    }
    // kombinace presetů: „+“ u Backendu k primárnímu Web designu → označená dlaždice, stav v řádku, pending pro guard
    const combo = () => ev(`(() => { const h = document.querySelector('[data-czek-presets]'); if (!h) return null;
      const cell = (a) => h.querySelector('.cp-opt[data-agent="' + a + '"]')?.parentElement;
      return { extra: [...h.querySelectorAll('.cp-opt[data-extra="true"]')].map((b) => b.dataset.agent), plusPrimary: cell('web-design')?.querySelector('.cp-plus')?.hidden, plusBuild: !!cell('build')?.querySelector('.cp-plus'), pressed: cell('backend')?.querySelector('.cp-plus')?.getAttribute('aria-pressed'), status: h.querySelector('.cp-status')?.innerText, checked: [...h.querySelectorAll('.cp-opt[aria-checked="true"]')].map((b) => b.dataset.agent) }; })()`);
    await ev(`document.querySelector('[data-czek-presets] .cp-opt[data-agent="backend"]').parentElement.querySelector('.cp-plus').click()`);
    await ev(`document.querySelector('[data-czek-presets] .cp-opt[data-agent="bugfix"]').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))`);
    let c1 = null;
    for (let i = 0; i < 20; i++) { await wait(250); c1 = await combo(); if (c1?.extra.length === 2 && /Backend/.test(c1.status || '')) break; }
    console.log('kombinace:', JSON.stringify(c1));
    assert.deepStrictEqual([...c1.extra].sort(), ['backend', 'bugfix'], '+ a Shift+klik přidají');
    assert.deepStrictEqual(c1.checked, ['web-design'], 'primární se kombinací nemění');
    assert.ok(c1.plusPrimary === true && c1.plusBuild === false && c1.pressed === 'true', '+ není u primárního ani u obecného chatu');
    assert.match(c1.status, /^[^+]+ \+ .*\+ .*skills/, 'stavový řádek ukazuje kombinaci');
    const xfile = path.join(env.XDG_CONFIG_HOME, 'opencode', 'plugins', 'czek-guard', 'preset-extras.json');
    const xj = JSON.parse(fs.readFileSync(xfile, 'utf8'));
    assert.deepStrictEqual([...xj.pending.extras].sort(), ['backend', 'bugfix'], 'pending pro guard');
    fs.mkdirSync(path.join(root, 'docs', 'research', '2026-11-27-preset-combo'), { recursive: true });
    await cdp.shot(CDP, OC, path.join(root, 'docs', 'research', '2026-11-27-preset-combo', 'picker-combo.png')).catch((e) => console.log('snímek nevyšel:', e.message));
    await ev(`document.querySelector('[data-czek-presets] .cp-opt[data-agent="bugfix"]').parentElement.querySelector('.cp-plus').click()`);
    await wait(600);
    assert.deepStrictEqual((await combo()).extra, ['backend'], 'druhý klik odebere');
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(xfile, 'utf8')).pending.extras, ['backend'], 'odebrání uloženo');
    // přepínač pravidel učitele nad promptem: viditelný, nepřekrývá výběr, klik → stav pro rozepsaný chat (pending)
    const tsw = () => ev(`(() => { const b = document.querySelector('[data-czek-teacher]'); const p = document.querySelector('[data-czek-presets]'); if (!b) return null;
      const r = b.getBoundingClientRect(), q = p ? p.getBoundingClientRect() : null;
      return { shown: getComputedStyle(b).display !== 'none' && r.width > 0, text: b.innerText, checked: b.getAttribute('aria-checked'), inPicker: !!b.closest('[data-czek-presets] .cp-head'), overlap: !b.closest('[data-czek-presets]') && !!(q && r.left < q.right && r.right > q.left && r.top < q.bottom && r.bottom > q.top) }; })()`);
    if (!require('../src/opencode').teacherAvailable()) { await wait(1500); assert.ok(!(await tsw())?.shown, 'bez souborů učitele (veřejná verze) se přepínač neukazuje'); console.log('pravidla učitele: ve veřejné verzi skrytá'); } else {
    let t1 = null;
    for (let i = 0; i < 20; i++) { t1 = await tsw(); if (t1?.shown) break; await wait(300); }
    console.log('pravidla učitele:', JSON.stringify(t1));
    assert.ok(t1?.shown, 'přepínač pravidel učitele nad promptem');
    assert.match(t1.text, /Pravidla učitele/);
    assert.strictEqual(t1.checked, 'false', 'výchozí stav vypnuto');
    assert.ok(!t1.overlap, 'přepínač nepřekrývá výběr presetu');
    await ev(`document.querySelector('[data-czek-teacher]').click()`);
    let t2 = null;
    for (let i = 0; i < 20; i++) { await wait(250); t2 = await tsw(); if (t2?.checked === 'true') break; }
    assert.strictEqual(t2?.checked, 'true', 'klik zapne');
    const tj = JSON.parse(fs.readFileSync(path.join(env.XDG_CONFIG_HOME, 'opencode', 'plugins', 'czek-guard', 'teacher.json'), 'utf8'));
    console.log('teacher.json:', JSON.stringify({ default: tj.default, pending: tj.pending?.on, kit: fs.existsSync(path.join(tj.kitDir, 'templates', 'agentic', 'AGENTS.md')) }));
    assert.strictEqual(tj.pending?.on, true, 'rozepsaný chat: pending zapnuto pro guard');
    }
    // vlastní preset: „+ Vlastní preset“ → dialog → plán od modelu → uložit → po obnovení OpenCode ve výběru → zvolit
    await ev(`document.querySelector('[data-czek-presets] .cp-add').click()`);
    let dlg = null;
    for (let i = 0; i < 20 && !dlg?.open; i++) { await wait(250); dlg = await ev(`(() => { const d = document.querySelector('dialog[data-czek-cpe]'); return d ? { open: d.open, skills: d.querySelectorAll('.ce-skill').length, colors: d.querySelectorAll('.ce-sw').length } : null; })()`); }
    console.log('editor:', JSON.stringify(dlg));
    assert.ok(dlg?.open && dlg.skills >= 10 && dlg.colors === 8, 'editor vlastního presetu otevřený (skills, barvy)');
    await ev(`(() => { const d = document.querySelector('dialog[data-czek-cpe]'); const [name, tag, desc] = d.querySelectorAll('input[type=text]');
      name.value = 'Slohovka'; tag.value = 'Sloh, eseje'; desc.value = 'Slohové práce do češtiny podle zadání učitele';
      d.querySelector('.ce-skill input[value="czek-research"]')?.click(); d.querySelectorAll('.ce-sw')[5].click();
      [...d.querySelectorAll('button.ce-b')].find((b) => /Napsat plán/.test(b.textContent)).click(); return 1; })()`);
    let planVal = '';
    for (let i = 0; i < 40 && !planVal.includes('## Avoid'); i++) { await wait(250); planVal = (await ev(`document.querySelector('dialog[data-czek-cpe] textarea')?.value || ''`)) || ''; }
    assert.ok(String(planVal).includes('## Avoid') && modelHits.length >= 1, 'plán napsal model (falešný)');
    await cdp.shot(CDP, OC, path.join(root, 'docs', 'research', '2026-11-26-presets', 'custom-preset-editor.png')).catch(() => {});
    await ev(`document.querySelector('dialog[data-czek-cpe] button.ce-primary').click()`);
    let saved = null;
    for (let i = 0; i < 20 && !saved; i++) { await wait(300); try { saved = (JSON.parse(fs.readFileSync(path.join(ud, 'settings.json'), 'utf8')).customPresets || [])[0] || null; } catch {} }
    console.log('uloženo:', JSON.stringify(saved && { id: saved.id, skills: saved.skills, color: saved.color, plan: saved.plan.length }));
    assert.ok(saved && saved.id === 'my-slohovka' && saved.skills.includes("czek-research"), 'vlastní preset v nastavení');
    // OpenCode se restartuje (nic neběží) a okno se načte znovu → nový preset ve výběru
    const toNew = () => ev(`location.href = '/' + btoa(unescape(encodeURIComponent(${JSON.stringify(proj)}))).split('+').join('-').split('/').join('_').replace(/=+$/, '') + '/session'`);
    let s2 = null;
    for (let i = 0; i < 120; i++) { await wait(1000); s2 = await state(); if (s2?.options?.includes('my-slohovka')) break; if (i % 20 === 19 && s2 && !s2.err && !isNewPath(String(s2.path))) await toNew(); }
    console.log('po obnovení:', JSON.stringify(s2?.options));
    assert.ok(s2?.options?.includes('my-slohovka'), 'vlastní preset ve výběru');
    assert.ok(s2.options.indexOf('my-slohovka') < s2.options.indexOf('build'), 'před obecným chatem');
    // po restartu OpenCode lišta promptu (tlačítko agenta) naskočí až s načtenými poskytovateli
    for (let i = 0; i < 90; i++) { s2 = await state(); if (s2?.agent) break; await wait(1000); }
    console.log('tlačítko agenta po restartu:', s2?.agent);
    if (!s2?.agent) await cdp.shot(CDP, OC, path.join(base, 'no-agent.png')).then(() => console.log('snímek', path.join(base, 'no-agent.png'))).catch(() => {});
    await ev(`document.querySelector('[data-czek-presets] .cp-opt[data-agent="my-slohovka"]').click()`);
    for (let i = 0; i < 20; i++) { await wait(250); s2 = await state(); if (s2.agent === 'my-slohovka') break; }
    console.log('zvolen vlastní:', JSON.stringify({ agent: s2.agent, status: s2.status }));
    if (s2.agent !== 'my-slohovka') {
      console.log('tlačítka:', JSON.stringify(await ev(`[...document.querySelectorAll('form button[aria-haspopup], [data-component="session-prompt-dock"] button[aria-haspopup]')].map((b) => b.textContent.trim())`)));
      console.log('menu:', JSON.stringify(await ev(`(async () => { const t = [...document.querySelectorAll('form button[aria-haspopup], [data-component="session-prompt-dock"] button[aria-haspopup]')][0]; t.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, pointerType: 'mouse', button: 0, isPrimary: true })); t.click(); await new Promise((r) => setTimeout(r, 400)); return [...document.querySelectorAll('[role="menuitemradio"],[role="option"],[role="menuitem"]')].map((m) => m.textContent.trim()); })()`)));
      const agents = await (await fetch(`http://${OC}/agent?directory=${encodeURIComponent(proj)}`)).json().catch((e) => e.message);
      console.log('agenti OpenCode:', JSON.stringify(Array.isArray(agents) ? agents.map((a) => a.name + ':' + a.mode) : agents));
    }
    assert.strictEqual(s2.agent, 'my-slohovka', 'nativní agent OpenCode = vlastní preset');
    const pj = JSON.parse(fs.readFileSync(path.join(env.XDG_CONFIG_HOME, 'opencode', 'plugins', 'czek-guard', 'presets.json'), 'utf8'));
    assert.ok(pj.agents['my-slohovka']?.plan.includes('## Plan'), 'guard má plán vlastního presetu');
    // Změna uprostřed práce agenta: nezahodí se, restart s ní proběhne, až agent skončí (dřív se preset do výběru nedostal)
    const cfg = JSON.parse(fs.readFileSync(path.join(env.XDG_CONFIG_HOME, 'opencode', 'opencode.json'), 'utf8').replace(/^\uFEFF/, ''));
    const busyUrl = Object.values(cfg.provider || {}).map((q) => q?.options?.baseURL).find((u) => /127\.0\.0\.1|localhost/.test(String(u)));
    await fetch(busyUrl + '/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'zdarma-low', messages: [{ role: 'user', content: 'x' }] }), signal: AbortSignal.timeout(20000) }).catch(() => {});
    await ev(`document.querySelector('[data-czek-presets] .cp-add').click()`);
    for (let i = 0; i < 20 && !await ev(`!!document.querySelector('dialog[data-czek-cpe]')?.open`); i++) await wait(250);
    await ev(`(() => { const d = document.querySelector('dialog[data-czek-cpe]'); const [name, tag] = d.querySelectorAll('input[type=text]'); name.value = 'Referát'; tag.value = 'Referáty';
      d.querySelector('textarea').value = ${JSON.stringify(PLAN)}; d.querySelector('button.ce-primary').click(); return 1; })()`);
    let s3 = null;
    for (let i = 0; i < 60; i++) { await wait(1000); s3 = await state(); if (s3?.options?.includes('my-referat')) break; }
    const later = readLog().split('\n').filter((l) => /nové nastavení|novým nastavením/.test(l)).map((l) => l.slice(11, 19) + l.slice(24));
    console.log('změna při práci:', JSON.stringify(later));
    assert.ok(s3?.options?.includes('my-referat'), 'preset uložený při práci agenta se po jejím konci objeví ve výběru');
    assert.ok(later.length >= 2, 'restart počkal na konec práce');
    for (let i = 0; i < 60 && !(await state())?.agent; i++) await wait(500);
    // odeslání rozepsaného chatu s kombinací → po vzniku relace patří kombinace jí (preset-extras.json sessions)
    assert.deepStrictEqual((await combo()).extra, ['backend'], 'kombinace přežila obnovení OpenCode');
    await ev(`document.querySelector('[data-component="prompt-input"], [aria-label="Prompt"], form [contenteditable="true"]').focus()`);
    const tab = await cdp.page(CDP, OC);
    await cdp.call(tab, 'Input.insertText', { text: 'napiš sloh' });
    await wait(500);
    console.log('před odesláním:', JSON.stringify(await ev(`(() => { const p = document.querySelector('[data-component="prompt-input"]'); return { text: p && p.innerText, focus: document.activeElement === p, inForm: !!(p && p.closest('form')) }; })()`)));
    for (const type of ['keyDown', 'keyUp']) await cdp.call(tab, 'Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: String.fromCharCode(13) } : {}) });
    let sent = null; let via = 'Enter';
    for (let i = 0; i < 40 && !sent; i++) {
      await wait(500);
      // CDP Enter ve skrytém okně občas skončí v keydown větvi bez odeslání (zjištěno 10. 12., oba vzhledy) → klik na Odeslat
      if (i === 6) { const k = await ev(`(() => { const b = document.querySelector('[data-component="prompt-input"]')?.closest('form')?.querySelector('button[type="submit"]'); if (!b) return false; b.click(); return true; })()`); if (k === true) via = 'Enter → klik Odeslat'; }
      try { const j = JSON.parse(fs.readFileSync(xfile, 'utf8')); const ids = Object.keys(j.sessions); if (ids.length) sent = { sessions: j.sessions, pending: j.pending, path: (await state()).path }; } catch {}
    }
    console.log('po odeslání (' + via + '):', JSON.stringify(sent));
    assert.ok(sent, 'nová relace převzala kombinaci');
    const sid = Object.keys(sent.sessions)[0];
    assert.ok(String(sent.path).includes(sid), 'kombinace je u otevřené relace');
    assert.deepStrictEqual(sent.sessions[sid], ['backend']);
    assert.strictEqual(sent.pending, null, 'pending po převzetí pryč');
    const out = path.join(root, 'docs', 'research', '2026-11-26-presets');
    fs.mkdirSync(out, { recursive: true });
    await cdp.shot(CDP, OC, path.join(out, 'app-presets.png')).catch((e) => console.log('snímek nevyšel:', e.message));
    // regrese 26. 11.: iframe videa (YouTube) se src nastaveným před „load“ zdržel načtení okna OpenCode o ~5 min
    const lg = readLog();
    const at = (re) => { const m = re.exec(lg); return m ? Date.parse(m[1]) : null; };
    const ready = at(/^(\S+) \[opencode\] dom-ready http:\/\/127\.0\.0\.1:\d+\//m);
    const fin = at(/^(\S+) \[opencode\] did-finish-load http:\/\/127\.0\.0\.1:\d+\//m);
    console.log('okno OpenCode: load', ready && fin ? `${fin - ready} ms po dom-ready` : 'neměřeno');
    if (ready && fin) assert.ok(fin - ready < 60000, 'video (iframe) nezdržuje načtení okna OpenCode');
    const errs = readLog().split('\n').filter((l) => /renderer gone|renderer skončil|nezachycen|uncaught|unhandled|preload-error|console\((3|error)\)|TypeError|ReferenceError/i.test(l))
      .filter((l) => !/Permissions policy violation: compute-pressure/.test(l)); // hlásí vložený přehrávač YouTube (cizí stránka) po odeslání zprávy
    console.log('chyby v logu:', errs.length); for (const e of errs.slice(0, 8)) console.log('  ', e.slice(0, 300));
    assert.deepStrictEqual(errs, [], 'žádné chyby v logu');
    console.log('app-presets OK');
  } finally {
    try { if (process.platform === 'win32') require('child_process').execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); else process.kill(-child.pid, 'SIGTERM'); } catch {}
    await wait(2500);
    try { if (process.platform !== 'win32') process.kill(-child.pid, 'SIGKILL'); } catch {}
    if (!process.env.KEEP_TMP) setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} }, 500);
  }
  process.exit(0);
})().catch((e) => { console.error('app-presets FAILED:', e.message); try { console.error(readLog().split('\n').slice(-25).join('\n').slice(0, 4000)); } catch {} process.exit(1); });
