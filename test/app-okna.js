// CELÁ appka (skrytě, dočasný profil): ostatní okna – všechny stránky okna s nastavením modelů (průvodce, klíče, modely, tiery, OpenCode,
// weby, Craft, obecné, pokročilé, diagnostika, o aplikaci), Monitor a Dovednosti. Na každé stránce zmáčkne každé tlačítko, záložku a
// přepínač. Hlídá chyby stránky i hlavního procesu, nevyplněné hodnoty a češtinu v angličtině.
// OPENCODE_BIN=<opencode> node test/app-okna.js [stránka…]   (KLIK_LANG=cs|en jen jeden jazyk)
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn, execFileSync } = require('child_process');
process.env.CDP_TIMEOUT_MS ||= '150000'; // stránka se stovkou dovedností se prokliká za minutu
const cdp = require('./app-cdp');
const root = path.join(__dirname, '..'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => Number(execFileSync(process.execPath, ['-e', 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'], { encoding: 'utf8' }));
let CDP, OC_PORT; const only = process.argv.slice(2);
const SKIP = /ukončit|quit|nainstal|instalovat|install|stáhn|download|benchmark|změřit|measure|vygenerovat|generate|postavit web|build|restart|nahrát video/i;
const PAGES = ['wizard', 'providers', 'models', 'tiers', 'opencode', 'sites', 'craft', 'general', 'advanced', 'diag', 'about'];

const CLICK = `(async(skipSrc)=>{const skip=new RegExp(skipSrc,'i'),wait=ms=>new Promise(r=>setTimeout(r,ms));window.confirm=()=>false;window.alert=()=>{};window.prompt=()=>null;
  if(!window.__errs){window.__errs=[];addEventListener('error',e=>__errs.push(e.message+' '+(e.filename||'').split('/').pop()+':'+e.lineno));addEventListener('unhandledrejection',e=>__errs.push('promise: '+(e.reason?.message||e.reason)))}
  const vis=e=>{const r=e.getBoundingClientRect();return r.width>1&&r.height>1&&e.checkVisibility()},box=()=>document.querySelector('.page:not([hidden])')||document.body,name=e=>(e.getAttribute('aria-label')||e.innerText||e.title||e.id||e.name||'').trim().replace(/\\s+/g,' ').slice(0,60);
  const list=()=>[...box().querySelectorAll('button,summary,[role=tab],[role=switch],select,input[type=checkbox],input[type=radio]')].filter(vis),sig=e=>e.localName+'|'+(e.type||'')+'|'+name(e);
  const seen={},out={n:0,skipped:0,bad:[]},page=box().dataset?.page;
  for(let round=0;round<260;round++){const e=list().find(x=>!x.disabled&&(seen[sig(x)]||0)<(/^(button|summary)/.test(sig(x))?1:1));if(!e)break;const s=sig(e);seen[s]=(seen[s]||0)+1;if(skip.test(name(e))||e.localName==='select'&&[...e.options].some(o=>o.value==='cs')){out.skipped++;continue} // výběr jazyka překreslí celé okno, zkouší ho app-klik
    
    const before=__errs.length;try{if(e.localName==='select'){const v=e.value;for(const o of [...e.options].slice(0,6)){e.value=o.value;e.dispatchEvent(new Event('change',{bubbles:true}));await wait(60)}e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}))}else if(/checkbox/.test(e.type||'')){e.click();await wait(120);if(e.isConnected)e.click()}else e.click()}catch(x){out.bad.push(name(e)+': '+x.message)}
    out.n++;await wait(140);if(__errs.length>before)out.bad.push('„'+name(e)+'“: '+__errs.slice(before).join(' | ').slice(0,200));
    if(page&&box().dataset?.page!==page){document.querySelector('#setNav button[data-page="'+page+'"]')?.click();await wait(200)}
    for(const d of document.querySelectorAll('dialog[open]'))d.close()}
  return out})`;
const BAD = [[/\bundefined\b|\[object |\bNaN\b/, 'nevyplněná hodnota'], [/(?:^|\s)(?:menu|oc|nav|set|wiz|diag|tier|mon|adv|gen|skills)\.[a-z][A-Za-z.]+(?:\s|$)/, 'klíč překladu místo textu']];

async function session(lang) {
  CDP = freePort(); OC_PORT = freePort(); // po ukončení první appky může její port ještě chvíli držet mrtvý proces
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-okna-')), x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; }, ud = x('userdata');
  fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ router: 'zdarma', lang, providers: {}, wizardDone: true, lastCwd: x('projekt') }));
  const env = { ...process.env, ZDARMA_USER_DATA: ud, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'), ZDARMA_OC_PORT: String(OC_PORT), ZDARMA_BRIDGE_PORT: String(freePort()), ZDARMA_HIDDEN: '1', ZDARMA_SKIP_NET: '1', CZEK_NO_AUTO_UPDATE: '1', CZEK_KEYS_FILE: path.join(base, 'keys.json') };
  delete env.OPENCODE_CONFIG_DIR; const child = spawn(require('electron'), require('./electron-args').srcArgs(['.', '--password-store=basic', `--remote-debugging-port=${CDP}`]), { cwd: root, env, stdio: 'ignore' });
  const ev = (t, js) => cdp.evaluate(CDP, t, js), log = () => { try { return fs.readFileSync(path.join(ud, 'zdarma.log'), 'utf8'); } catch { return ''; } }, bad = [], note = (w) => { bad.push(w); console.log('  CHYBA ' + w); };
  const until = async (t, js, label, ms) => { for (const a = Date.now(); Date.now() - a < ms; await wait(250)) { const v = await ev(t, js).catch(() => null); if (v) return v; } throw new Error('nedočkal jsem se: ' + label); };
  const main = `127.0.0.1:${OC_PORT}`, ask = (op, arg) => ev(main, `window.postMessage({czekReq:{n:${Math.floor(Math.random() * 1e6) + 1e5},op:${JSON.stringify(op)},arg:${JSON.stringify(arg)}}},location.origin)`); let n = 0;
  const walk = async (target, title) => {
    const before = log().length, text = await ev(target, `(document.querySelector('.page:not([hidden])')||document.body).innerText`);
    for (const [re, what] of BAD) { const m = re.exec(text); if (m) note(`${lang}/${title}: ${what} „${text.slice(Math.max(0, m.index - 30), m.index + 40).replace(/\s+/g, ' ')}“`); }
    if (lang === 'en') { const cz = text.split('\n').filter((l) => /[ěščřžůťďňĚŠČŘŽŮŤĎŇ]/.test(l) && !/čeština|čekaj/i.test(l) && !(title === 'monitor' && /^\d\d:\d\d:\d\d\t/.test(l)) && !/^\d{4}-\d\d-\d\dT/.test(l)); if (cz.length) note(`${lang}/${title}: česky v angličtině „${cz[0].slice(0, 100)}“${cz.length > 1 ? ' a dalších ' + (cz.length - 1) : ''}`); }
    const r = await ev(target, `${CLICK}(${JSON.stringify(SKIP.source)})`).catch((e) => ({ n: 0, skipped: 0, bad: ['proklikání: ' + e.message] })); n += r.n; for (const b of r.bad) note(`${lang}/${title}: ${b}`);
    const l2 = log().slice(before).split('\n').filter((l) => /uncaught|unhandled|TypeError|ReferenceError|is not a function/i.test(l)); if (l2.length) note(`${lang}/${title}: v logu ${l2[0].slice(26, 230)}`);
    console.log(`  ${lang}/${title}: zmáčknuto ${r.n}, vynecháno ${r.skipped}`);
  };
  try {
    await until(main, '!!window.__czekOpenSettings', 'okno chatu', 180000);
    const pages = PAGES.filter((p) => !only.length || only.includes(p)); if (pages.length) { await ask('page', pages[0]); await until('renderer/index.html', '!!document.querySelector("#setNav")', 'okno modelů', 30000); }
    for (const p of pages) { await ev('renderer/index.html', `document.querySelector('#setNav button[data-page="${p}"]').click()`); await wait(900); const shown = await ev('renderer/index.html', `document.querySelector('.page:not([hidden])')?.dataset.page`); if (shown !== p) { note(`${lang}/${p}: stránka se neotevřela (${shown})`); continue; } await walk('renderer/index.html', p); }
    for (const [title, item, file] of [['monitor', 'menu.monitor', 'monitor.html'], ['dovednosti', 'menu.skills', 'skills.html']]) { if (only.length && !only.includes(title)) continue; await ask('menu', item); await until(file, 'document.readyState==="complete"&&document.body.innerText.length>40', title, 30000); await wait(1500); await walk(file, title); }
  } finally { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { child.kill('SIGKILL'); } await wait(1500); }
  return { n, bad };
}

(async () => {
  let n = 0; const bad = []; for (const lang of (process.env.KLIK_LANG || 'cs,en').split(',')) { console.log('== ' + lang); const r = await session(lang); n += r.n; bad.push(...r.bad); }
  console.log(`zmáčknuto ${n}, chyb ${bad.length}`); if (bad.length) throw new Error('app-okna: ' + bad.length + ' chyb');
  console.log('app-okna OK');
})().then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1); });
