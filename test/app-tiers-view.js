// CELÁ appka: Nastavení → Využití ukáže u každého tieru minulý, aktuální a další model; kliknutí rozbalí všechny modely tieru
// s vyznačeným aktuálním. Přehled se sám obnovuje a rozbalení ani fokus při tom nezmizí.
//   OPENCODE_BIN=<opencode> node test/app-tiers-view.js          TIERS_SHOT=<soubor.png> = snímek
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), { spawn, execFileSync } = require('child_process');
const cdp = require('./app-cdp'), root = path.join(__dirname, '..'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const free = () => Number(execFileSync(process.execPath, ['-e', 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'], { encoding: 'utf8' }));
const CDP = free(), PORT = free(), base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-tierview-'))), x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; }, ud = x('userdata'), OC = `127.0.0.1:${PORT}`;
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ router: 'zdarma', lang: 'cs', providers: {}, wizardDone: true }));
const hist = path.join(ud, 'tier-history.json'), P = (model, min, left, ms = 3200) => ({ model, at: Date.now() - min * 60000, ms, steps: 2, ...(left ? { left } : {}) });
fs.writeFileSync(hist, JSON.stringify({ tiers: { max: [P('kilo/stealth/glyph-cluster', 4), P('gemini/gemini-3-flash-preview', 9, 'limit')] } }));
const env = { ...process.env, ZDARMA_USER_DATA: ud, ZDARMA_DOCS: x('Dokumenty'), XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'), ZDARMA_OC_PORT: String(PORT), ZDARMA_BRIDGE_PORT: String(free()), ZDARMA_HIDDEN: '1', CZEK_NO_AUTO_UPDATE: '1', CZEK_KEYS_FILE: path.join(base, 'k.json') };
delete env.OPENCODE_CONFIG_DIR; delete env.OPENCODE_DATA_DIR; delete env.ELECTRON_RUN_AS_NODE;
const ev = (js) => cdp.evaluate(CDP, OC, js), until = async (js, why, s = 60) => { for (const t = Date.now(); Date.now() - t < s * 1000; await wait(300)) { const v = await ev(js).catch(() => null); if (v) return v; } throw new Error('nedočkal jsem se: ' + why); };
const card = (id) => `document.querySelector('[data-tv-card="${id}"]')`, text = (js) => ev(`${js}?.innerText.replace(/\\s+/g,' ')`);
(async () => {
  const exe = process.env.APP_EXE && process.env.APP_EXE !== 'none' ? process.env.APP_EXE : '', args = ['--password-store=basic', `--remote-debugging-port=${CDP}`];
  const child = spawn(exe || require('electron'), exe ? args : require('./electron-args').srcArgs(['.', ...args]), { cwd: root, env, stdio: 'ignore' });
  try {
    await until(`!!window.__czekOpenSettings && !!document.querySelector('[data-action="prompt-model"]')`, 'okno', 120); await ev(`window.__czekOpenSettings('usage')`);
    await until(`${card('max')}?.querySelectorAll('[data-strip] i').length > 5`, 'karta tieru Max se seznamem modelů');
    const max = await text(card('max')); assert.match(max, /Minulý Gemini 3 Flash Preview Google Gemini · došel mu limit Aktuální Glyph Cluster Kilo Gateway · před 4 min · odpověď za 3,2 s Další \S+/, max);
    assert.match(await text(card('low')), /Ještě nepoužitý\. Začne \S+/, 'nepoužitý tier bez prázdné linky'); assert.strictEqual(await ev(`document.querySelectorAll('[data-tv-list]').length`), 0, 'nejdřív zavřené');
    const colors = await ev(`(()=>{const s=getComputedStyle(${card('max')}.querySelector('[data-stop="now"] > i')).backgroundColor,p=getComputedStyle(${card('max')}.querySelector('[data-stop="prev"] > i')).backgroundColor;return s!==p})()`); assert.ok(colors, 'aktuální je barevně jiný');
    await ev(`(()=>{const b=${card('max')}.querySelector('[data-tv-head]');b.focus();b.click()})()`); await until(`${card('max')}.querySelectorAll('[data-tv-list] li').length > 5`, 'celý seznam po kliknutí', 5);
    assert.strictEqual(await ev(`${card('max')}.querySelector('[data-tv-head]').getAttribute('aria-expanded')`), 'true');
    const now = await ev(`JSON.stringify([...${card('max')}.querySelectorAll('li[data-s="now"]')].map(l=>l.innerText.replace(/\\s+/g,' ')))`); assert.match(now, /Glyph Cluster Kilo Gateway.*Používá se/, now); assert.strictEqual(JSON.parse(now).length, 1, 'aktuální je v seznamu vyznačený právě jednou');
    assert.strictEqual(await ev(`${card('max')}.querySelectorAll('li[data-next]').length`), 1); assert.ok(await ev(`${card('max')}.scrollWidth <= ${card('max')}.clientWidth`), 'nic nepřetéká');
    // OpenCode si po načtení modelů bere kurzor do pole zprávy; otevřené nastavení si ho nechá (skryté okno události fokusu neposílá, proto ručně)
    await wait(6000); await ev(`(()=>{const h=${card('max')}.querySelector('[data-tv-head]');h.focus();h.dispatchEvent(new FocusEvent('focusin',{bubbles:true}));const p=document.querySelector('[data-component="prompt-input"],form [contenteditable=true]');p.focus();p.dispatchEvent(new FocusEvent('focusin',{bubbles:true}))})()`);
    assert.strictEqual(await ev(`document.activeElement?.getAttribute('data-tv-head')`), 'max', 'kurzor neuteče z nastavení do chatu');
    await wait(5000); assert.ok(await ev(`!!${card('max')}.querySelector('[data-tv-list]') && document.activeElement?.getAttribute('data-tv-head') === 'max'`), 'po samočinném obnovení zůstane rozbalené i s fokusem');
    if (process.env.TIERS_SHOT) await cdp.shot(CDP, OC, process.env.TIERS_SHOT);
    await ev(`${card('max')}.querySelector('[data-strip]').click()`); await until(`!${card('max')}.querySelector('[data-tv-list]')`, 'kliknutí na proužek seznam zavře', 5); assert.match(await ev('document.querySelector("[data-column]").innerText'), /Poskytovatelé dnes/);
    console.log(`app-tiers-view OK (${max.slice(0, 150)}…)`);
  } finally { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { child.kill('SIGKILL'); } await wait(1500); try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 3 }); } catch { /* uklidí se příště */ } }
  process.exit(0);
})().catch((e) => { console.error('app-tiers-view FAILED:', e.message); process.exit(1); });
