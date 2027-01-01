// Hidden isolated Windows app smoke test. Set OPENCODE_BIN and optionally APP_EXE.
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

const CDP = Number(process.env.PRESETS_CDP_PORT) || require('./app-replica').ownPort(39365);
const OC_PORT = Number(process.env.PRESETS_OC_PORT) || 4451;
const root = path.join(__dirname, '..');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-apppresets-'));
const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
const ud = x('userdata');
const proj = x('proj');
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ router: 'zdarma',  providers: {}, wizardDone: true, lastCwd: proj, ...(process.env.PRESETS_LOOK ? { ocLook: process.env.PRESETS_LOOK } : {}) }));
const env = { ...process.env, ZDARMA_USER_DATA: ud, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'),
  ZDARMA_OC_PORT: String(OC_PORT), ZDARMA_HIDDEN: '1', ZDARMA_DEBUG: '1' };
delete env.OPENCODE_CONFIG_DIR;
env.CZEK_KEYS_FILE = path.join(base,'keys.json');
env.CZEK_NO_AUTO_UPDATE='1';
env.ZDARMA_SKIP_NET='1';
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
  const child = spawn(process.env.APP_EXE || require('electron'), process.env.APP_EXE ? args : require('./electron-args').srcArgs(['.', ...args]), { cwd: root, env, stdio: 'inherit', detached: process.platform !== 'win32' });
  let exited = null;
  child.on('exit', (c, s) => { exited = { c, s }; });
  try {
    // okno OpenCode → nová relace (draft); když appka otevře jinou stránku, jdeme do nové relace složky projektu
    let s = null;
    for (let i = 0; i < 95; i++) {
      await wait(1000);
      if (exited) break;
      s = await state();
      if (s?.picker && s.agent) break;
      if (i >= 5 && s && !s.err && s.path && !isNewPath(s.path) && i % 5 === 0) {
        await ev(`location.href = '/' + btoa(unescape(encodeURIComponent(${JSON.stringify(proj)}))).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '') + '/session'`);
      }
    }
    console.log('nová relace:', JSON.stringify(s));
    assert.ok(!exited, 'appka běží');
    assert.ok(s?.picker, 'výběr presetu v nové relaci');
    async function until(fn, label, timeout = 25000) {
      const stop = Date.now()+timeout;
      while (Date.now()<stop && !exited) {
        const r = await fn();
        if (r && !r.err) return r;
        await wait(300);
      }
      throw Error(label);
    }
    const query = code => ev('(()=>{const q=s=>document.querySelector(s);'+code+'})()');
    const click = selector => query('q('+JSON.stringify(selector)+').click();return true');
    const shown = selector => until(()=>query('return q('+JSON.stringify(selector)+')?.getBoundingClientRect().height>0'),selector);
    await until(()=>ev("typeof window.__czekOpenSettings==='function'"),'profile ready',60000);
    const origin = await ev('performance.timeOrigin');
    assert.strictEqual(await ev("document.querySelector('.brand').textContent.trim()"),'What should get done?');
    assert.strictEqual(await ev("document.querySelectorAll('[data-czek-presets] .mark path').length"),2);
    assert.strictEqual(await ev("!document.body.innerText.includes('Build anything')"),true);
    await shown('[data-czek-bypass]');
    const kit = require('../src/opencode').teacherAvailable(); // veřejná verze přepínač pravidel učitele neukazuje
    if (kit) {
    await shown('[data-czek-teacher]');
    assert.strictEqual(await query("const r=s=>q(s).getBoundingClientRect();return r('[data-czek-teacher]').left>r('[data-czek-bypass]').right && r('[data-czek-bypass]').top>r('form [contenteditable]').bottom"),true); // oprávnění a pravidla učitele pod kartou promptu
    await click('[data-czek-teacher]');
    await shown('[data-czek-teacher][aria-checked=true]');
    } else assert.strictEqual(await query("const r=s=>q(s).getBoundingClientRect();return !q('[data-czek-teacher]') && r('[data-czek-bypass]').top>r('form [contenteditable]').bottom"),true);
    await click('[data-agent=web-design]');
    await shown('.ws textarea');
    await until(async()=> (await state())?.agent==='web-design','native web agent');
    await click('[data-mode=framer]');
    await click('.ws-apply');
    assert.match(await query("return q('.ws-note').textContent"),/template/);
    await click('[data-mode=reference]');
    assert.strictEqual(await query("return !q('.ws input').hidden"),true);
    await click('[data-mode=static]');
    const page = 'index.html#sites';
    await click('.ws-links button:not([hidden])');
    await until(()=>cdp.evaluate(CDP,page,"document.querySelector('.page[data-page=sites]')?.hidden===false && !document.querySelector('#settingsView').hidden && getComputedStyle(document.querySelector('#setNav')).display==='none'").catch(()=>false),'standalone studio');
    await cdp.evaluate(CDP,page,"setTimeout(()=>document.querySelector('#closeSettings').click(),50);true");
    await until(async()=>!(await cdp.page(CDP,page)),'studio closes');
    await query("q('.ws input').value='javascript:invalid'; q('.ws-apply').click()");
    assert.match(await query("return q('.ws-note').textContent"),/HTTPS/);
    await query("q('.ws textarea').value='Cafe Ocean';q('.ws input').value='https://example.org/starter';q('.ws select').selectedIndex=2;q('.ws-apply').click()");
    await shown('.ws-ready');
    const draft = () => query("return q('form [contenteditable]').innerText");
    const text = await draft();
    assert.match(text,/static HTML.* · Cafe Ocean.*example.org.*Minimal/);
    await click('.ws-ready button:last-child');
    await click('.cp-head .ws-link');
    await shown('[data-profile-name]');
    assert.strictEqual(await query("return q('[data-main] [data-lang-select]').value"),'en');
    await click('[data-section=keys]');
    await query("const i=q('[data-filter] input');i.value='deepseek';i.dispatchEvent(new Event('input'))");
    await click('[data-provider]:not([hidden]) [aria-expanded=false]');
    await shown('[data-provider]:not([hidden]) input[type=password]');
    assert.match(await query("return q('[data-provider]:not([hidden])').innerText"),/own account/);
    await click('[data-section=usage]');
    await until(()=>query("return /Nothing sent today|Today:/.test(q('[data-main]').innerText)&&/Need more/.test(q('[data-main]').innerText)"),'usage section');
    await click('[data-section=models]');
    await shown('[data-main] details');
    await click('[data-main] [data-btn]');
    const lib = 'index.html#models';
    await until(()=>cdp.evaluate(CDP,lib,"!document.querySelector('.page[data-page=models]').hidden && !document.querySelector('#settingsView').hidden").catch(()=>false),'model library');
    await cdp.evaluate(CDP,lib,"setTimeout(()=>document.querySelector('#closeSettings').click(),50);true");
    await until(async()=>!(await cdp.page(CDP,lib)),'library closes');
    await click('[data-back]');
    await wait(6000);
    assert.strictEqual(await ev('performance.timeOrigin'),origin,'background refresh did not reload');
    assert.strictEqual(await draft(),text,'draft preserved');
    console.log('PASS home, studio, teacher, profile, library, draft and document identity');
    await click('.cp-head .ws-link');
    await shown('[data-profile-name]');
    await query("const i=q('[data-main] [data-lang-select]');i.value='cs';i.dispatchEvent(new Event('change'))");
    await until(()=>ev(kit ? "document.querySelector('[data-czek-teacher]')?.innerText.includes('Pravidla učitele')" : "/Ptát se|Povolovat/.test(document.querySelector('[data-czek-bypass]')?.innerText || '')"),'Czech language',60000);
    // stránka se po změně jazyka načte znovu; hlavička se kreslí až po přepínači pravidel
    await until(()=>query("return q('.cp-head button')?.textContent==='Nastavení'").then((v)=>v===true),'Czech header',20000);
    console.log('PASS fresh English → Czech');

  } finally {
    try { if (process.platform === 'win32') require('child_process').execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); else process.kill(-child.pid, 'SIGTERM'); } catch {}
    await wait(2500);
    try { if (process.platform !== 'win32') process.kill(-child.pid, 'SIGKILL'); } catch {}
    if (!process.env.KEEP_TMP) setTimeout(() => { try { fs.rmSync(base, { recursive: true, force: true }); } catch {} }, 500);
  }
  process.exit(0);
})().catch((e) => { console.error('app-studio FAILED:', e.message); try { console.error(readLog().split('\n').slice(-25).join('\n').slice(0, 4000)); } catch {} process.exit(1); });
