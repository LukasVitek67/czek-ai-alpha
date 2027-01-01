// CELÁ appka (skrytě, dočasný profil): projde KAŽDOU stránku nastavení česky i anglicky a na každé zkusí každý přepínač (tam a zpět),
// každý výběr a každé tlačítko. Hlídá: přepínač se opravdu přepne, nic nespadne, v textu není undefined ani klíč překladu,
// v angličtině není čeština. Co by appka otevřela na obrazovce, jen zapíše (ZDARMA_HIDDEN).
// OPENCODE_BIN=<opencode> node test/app-klik.js [sekce,sekce]   (KLIK_LANG=cs|en jen jeden jazyk)
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn, execFileSync } = require('child_process');
const cdp = require('./app-cdp');
const root = path.join(__dirname, '..'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
// volné porty: pevný port po přerušeném běhu drží mrtvá zásuvka
const freePort = () => Number(execFileSync(process.execPath, ['-e', 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'], { encoding: 'utf8' }));
const CDP = Number(process.env.KLIK_CDP_PORT) || freePort(), OC_PORT = Number(process.env.KLIK_OC_PORT) || freePort();
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-klik-')), x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; }, ud = x('userdata');
const bare = path.join(base, 'sync.git'); execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ router: 'zdarma', lang: 'cs', providers: {}, wizardDone: true, lastCwd: x('projekt') }));
const env = { ...process.env, ZDARMA_USER_DATA: ud, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'),
  ZDARMA_OC_PORT: String(OC_PORT), ZDARMA_BRIDGE_PORT: String(freePort()), ZDARMA_HIDDEN: '1', CZEK_LOCAL_FAKE: path.join(__dirname, 'fixtures', 'local-fake.js'), ...(process.env.APP_EXE && process.env.APP_EXE !== 'none' ? { CZEK_LOCAL_SRC: path.join(path.dirname(process.env.APP_EXE), 'resources/app.asar/src') } : {}), CZEK_TEST_NODE: process.execPath, ZDARMA_SKIP_NET: '1', CZEK_NO_AUTO_UPDATE: '1', CZEK_SYNC_URL: bare, CZEK_KEYS_FILE: path.join(base, 'keys.json') };
delete env.OPENCODE_CONFIG_DIR;
const OC = `127.0.0.1:${OC_PORT}`, ev = (js) => cdp.evaluate(CDP, OC, js), log = () => { try { return fs.readFileSync(path.join(ud, 'zdarma.log'), 'utf8'); } catch { return ''; } };
const until = async (js, label, ms = 30000) => { for (const t = Date.now(); Date.now() - t < ms; await wait(250)) { const v = await ev(js).catch(() => null); if (v) return v; } throw new Error('nedočkal jsem se: ' + label); };

// co se nekliká: konec appky, okna pro vývojáře, stahování stovek MB; mají vlastní testy nebo se zkouší ručně
const SKIP = /^(Ukončit|Quit|Bypass|Nástroje pro vývojáře|Developer tools|Vývojářské nástroje|Nainstalovat rozšíření|Install extension|Stáhnout a spustit|Download and run|Celá obrazovka|Full ?screen)/i;
const CONTROLS = `(()=>{const m=document.querySelector('[data-czek-settings] [data-main]');if(!m)return null;const vis=e=>{const r=e.getBoundingClientRect();return r.width>1&&r.height>1};const rowOf=e=>{let p=e;for(let i=0;i<5&&p&&p!==m;i++){p=p.parentElement;const t=p&&p.querySelector&&[...p.children].find(c=>!c.contains(e)&&c.innerText);if(t)return t.innerText.split('\\n')[0].slice(0,60)}return ''};
  return [...m.querySelectorAll('button,[role=switch],select')].filter(vis).map((e,i)=>({kind:e.getAttribute('role')==='switch'?'switch':e.localName,label:(e.getAttribute('aria-label')||e.innerText||'').trim().replace(/\\s+/g,' ').slice(0,60),row:rowOf(e),on:e.getAttribute('aria-checked'),off:e.disabled}))})()`;
const NTH = (i) => `[...document.querySelector('[data-czek-settings] [data-main]').querySelectorAll('button,[role=switch],select')].filter(e=>{const r=e.getBoundingClientRect();return r.width>1&&r.height>1})[${i}]`;
const open = async (id, left = 3) => { try { return await openOnce(id); } catch (e) { if (!left || !/navigated|closed|no page|context/i.test(e.message)) throw e; await wait(1200); return open(id, left - 1); } }; // stránka se zrovna načítá
const openOnce = async (id) => { await until('!!window.__czekOpenSettings', 'okno', 60000); await ev(`window.__czekOpenSettings(${JSON.stringify(id)})`); await until(`(()=>{const m=document.querySelector('[data-czek-settings] [data-main]');return !!m&&m.innerText.length>20&&!!m.querySelector('h1')})()`, 'stránka ' + id); await ev('(()=>{if(!window.__errs){window.__errs=[];addEventListener("error",e=>__errs.push(e.message));addEventListener("unhandledrejection",e=>__errs.push("promise: "+(e.reason?.message||e.reason)))}})()'); };

(async () => {
  const child = spawn(require('electron'), require('./electron-args').srcArgs(['.', '--password-store=basic', `--remote-debugging-port=${CDP}`]), { cwd: root, env, stdio: 'ignore' });
  const bad = [], note = (w) => { bad.push(w); console.log('  CHYBA ' + w); }; let n = 0, skipped = 0;
  try {
    await until('!!window.__czekOpenSettings && !!document.querySelector("[data-czek-profile]")', 'okno se skriptem nastavení', 180000);
    for (const lang of (process.env.KLIK_LANG || 'cs,en').split(',')) {
      if (lang !== 'cs') { await open('general'); await ev(`(()=>{const s=document.querySelector('[data-lang-select]');s.value=${JSON.stringify(lang)};s.dispatchEvent(new Event('change'))})()`); await wait(4000); }
      await open('general'); const ids = (await ev(`[...document.querySelectorAll('[data-czek-settings] [data-nav] button[data-section]')].map(b=>b.dataset.section)`)).filter((s) => !process.argv[2] || process.argv[2].split(',').includes(s));
      console.log(`== ${lang}: ${ids.length} stránek`);
      for (const id of ids) {
        await open(id); await wait(700); const text = await ev(`document.querySelector('[data-czek-settings]').innerText`);
        for (const [re, what] of [[/\bundefined\b|\[object |\bNaN\b/, 'nevyplněná hodnota'], [/\b(?:menu|oc|tier|set|webai|wiz|diag)\.[a-z][A-Za-z.]+\b/, 'klíč překladu místo textu']]) { const m = re.exec(text); if (m) note(`${lang}/${id}: ${what} „${text.slice(Math.max(0, m.index - 25), m.index + 35).replace(/\s+/g, ' ')}“`); }
        if (lang === 'en') { const cz = text.split('\n').filter((l) => /[ěščřžůťďňĚŠČŘŽŮŤĎŇ]/.test(l) && !/čeština/i.test(l)); if (cz.length) note(`${lang}/${id}: česky v angličtině „${cz[0].slice(0, 90)}“${cz.length > 1 ? ' a dalších ' + (cz.length - 1) : ''}`); }
        const list = await ev(CONTROLS), done = [];
        for (let i = 0; i < list.length; i++) {
          const c = list[i], name = `${lang}/${id}: ${c.kind} „${c.row && c.kind !== 'button' ? c.label || c.row : c.label}“${c.kind === 'button' && c.row ? ' u ' + c.row : ''}`;
          if (c.off || SKIP.test(c.label) || SKIP.test(c.row)) { skipped++; continue; }
          // stejná tlačítka u desítek poskytovatelů stačí zkusit na prvních dvou
          const key = c.kind + '|' + c.label; if (c.kind === 'button' && done.filter((k) => k === key).length >= 2) { skipped++; continue; } done.push(key);
          const errs = (await ev('(window.__errs||[]).length').catch(() => 0)) || 0, before = log().length; n++;
          const same = `(()=>{const e=${NTH(i)};return e&&(e.getAttribute('aria-label')||e.innerText||'').trim().replace(/\\s+/g,' ').slice(0,60)===${JSON.stringify(c.label)}})()`;
          if (!(await ev(same).catch(() => false))) { await open(id); await wait(500); if (!(await ev(same).catch(() => false))) { skipped++; n--; continue; } }
          if (c.kind === 'switch') {
            const now = () => ev(`${NTH(i)}?.getAttribute('aria-checked')`).catch(() => null), flip = async (from) => { await ev(`${NTH(i)}.click()`).catch(async () => { await open(id); await wait(600); await ev(`${NTH(i)}.click()`); }); // okno se mezitím mohlo načíst znovu (Obnovit seznam modelů)
              for (const t = Date.now(); Date.now() - t < 12000; await wait(250)) { const v = await now(); if (v && v !== from) return true; if (!v && Date.now() - t > 3000) await open(id).catch(() => {}); } return false; };
            const first = await now(); if (!(await flip(first))) note(`${name} se nepřepnul`); else { await wait(400); if (!(await flip(await now()))) note(`${name} se nevrátil zpátky`); }
          } else if (c.kind === 'select') {
            const r = await ev(`(async()=>{const s=${NTH(i)},v0=s.value,o=[...s.options].map(x=>x.value);if(s.matches('[data-lang-select]'))return 'ok';for(const v of [...o,v0]){const e=${NTH(i)};if(!e)return 'zmizel po '+v;e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(r=>setTimeout(r,350))}return 'ok'})()`).catch((e) => e.message); if (r !== 'ok') note(`${name}: ${r}`);
          } else {
            const again = /Obnovit seznam modelů|Refresh model list/i.test(c.label + c.row), reload = again || /Načíst znovu|Reload/i.test(c.label + c.row); if (reload) await ev('window.__pred = 1');
            await ev(`${NTH(i)}.click()`).catch((e) => note(`${name}: ${e.message}`)); await wait(900);
            if (reload) { for (const t = Date.now(); Date.now() - t < 25000 && await ev('window.__pred === 1').catch(() => true);) await wait(300);
              // restart serveru při otevřeném nastavení: po načtení je otevřené na stejné stránce
              if (again) await until(`window.__pred !== 1 && window.__czekSettingsPage?.() === ${JSON.stringify(id)}`, 'nastavení po obnovení modelů', 20000).catch((e) => note(`${name}: ${e.message}`)); else await wait(1500); }
            if (!(await ev(`!!document.querySelector('[data-czek-settings]')`).catch(() => false))) { await wait(1500); await open(id); }
          }
          const e2 = await ev('window.__errs||[]').catch(() => []); if (e2.length > errs) note(`${name}: chyba na stránce ${e2.slice(errs).join(' | ').slice(0, 160)}`);
          const l2 = log().slice(before).split('\n').filter((l) => /uncaught|unhandled|TypeError|ReferenceError|is not a function/i.test(l)); if (l2.length) note(`${name}: v logu ${l2[0].slice(26, 220)}`);
        }
        console.log(`  ${lang}/${id}: ${list.length} ovládacích prvků`);
      }
    }
    // přepínače nesmí okno znovu načíst, dokud je nastavení otevřené; po zavření jednou, na stejné adrese
    await open('agent'); await ev('window.__stejne = 1'); const i0 = (await ev(CONTROLS)).findIndex((c) => c.kind === 'switch' && !SKIP.test(c.label)); if (i0 >= 0) {
      for (let k = 0; k < 2; k++) { await ev(`${NTH(i0)}.click()`); await wait(900); } await wait(7000); if (!(await ev('window.__stejne === 1 && !!document.querySelector("[data-czek-settings]")').catch(() => false))) note('přepnutí volby znovu načetlo okno a zavřelo nastavení');
      await ev('document.querySelector("[data-czek-settings] [data-back]").click()'); await until('window.__stejne !== 1 && !!window.__czekOpenSettings', 'jeden restart po zavření nastavení', 60000).catch((e) => note(e.message)); }
    const would = [...new Set(log().split('\n').filter((l) => /\[test\] místo/.test(l)).map((l) => l.replace(/^\S+ /, '').slice(0, 130)))]; console.log('co by appka otevřela:\n  ' + would.join('\n  '));
    console.log(`zkoušeno ${n}, vynecháno ${skipped}, chyb ${bad.length}`); if (bad.length) { console.log(bad.join('\n')); throw new Error('app-klik: ' + bad.length + ' chyb'); }
    console.log('app-klik OK');
  } finally { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { child.kill('SIGKILL'); } }
})().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
