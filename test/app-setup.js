// CELÁ appka: průvodce nastavením se při prvním spuštění otevře sám, projde se všech 6 kroků, změna jazyka ho nechá na stejném místě.
// Dokud není hotovo, je nad polem zprávy připomínka; skrýt jde jen do dalšího spuštění. Po dokončení už není.
//   OPENCODE_BIN=<opencode> node test/app-setup.js          SETUP_SHOT=<složka> = snímky
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), { spawn, execFileSync } = require('child_process');
const cdp = require('./app-cdp'), root = path.join(__dirname, '..'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const free = () => Number(execFileSync(process.execPath, ['-e', 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'], { encoding: 'utf8' }));
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-setup-'))), x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; }, ud = x('userdata'), file = path.join(ud, 'settings.json');
fs.writeFileSync(file, JSON.stringify({ router: 'zdarma', lang: 'cs', providers: { groq: { enabled: true, key: 'neplatny-klic-z-testu-groq' } } }));
let CDP, OC, child; const ev = (js) => cdp.evaluate(CDP, OC, js), until = async (js, why, s = 40) => { for (const t = Date.now(); Date.now() - t < s * 1000; await wait(250)) { const v = await ev(js).catch(() => null); if (v) return v; } throw new Error('nedočkal jsem se: ' + why); };
const shot = async (n) => { if (process.env.SETUP_SHOT) await cdp.shot(CDP, OC, path.join(process.env.SETUP_SHOT, n + '.png')); };
async function start() {
  CDP = free(); const PORT = free(); OC = `127.0.0.1:${PORT}`;
  const env = { ...process.env, ZDARMA_USER_DATA: ud, ZDARMA_DOCS: x('Dokumenty'), XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'), ZDARMA_OC_PORT: String(PORT), ZDARMA_BRIDGE_PORT: String(free()), ZDARMA_HIDDEN: '1', CZEK_SETUP: '1', CZEK_NO_AUTO_UPDATE: '1', CZEK_KEYS_FILE: path.join(base, 'k.json') };
  delete env.OPENCODE_CONFIG_DIR; delete env.OPENCODE_DATA_DIR; delete env.ELECTRON_RUN_AS_NODE;
  const exe = process.env.APP_EXE && process.env.APP_EXE !== 'none' ? process.env.APP_EXE : '', args = ['--password-store=basic', `--remote-debugging-port=${CDP}`];
  child = spawn(exe || require('electron'), exe ? args : require('./electron-args').srcArgs(['.', ...args]), { cwd: root, env, stdio: 'ignore' });
}
const stop = async () => { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { child.kill('SIGKILL'); } await wait(1500); };
const H1 = `document.querySelector('[data-czek-setup] h1')?.textContent`, click = (q) => ev(`document.querySelector(${JSON.stringify(q)}).click()`), next = () => click('[data-sg-next], [data-sg-skip]'), at = (t) => until(`${H1} === ${JSON.stringify(t)}`, 'krok ' + t);
const text = (q) => ev(`document.querySelector(${JSON.stringify(q)})?.innerText.replace(/\\s+/g,' ')`), saved = () => JSON.parse(fs.readFileSync(file, 'utf8'));
(async () => {
  try {
    await start(); await until(`!!document.querySelector('[data-czek-setup]')`, 'průvodce se otevřel sám', 120); await at('Jazyk a vzhled'); assert.match(await text('[data-sg-count]'), /Hotovo 0 z 6/); await shot('1-vzhled');
    // jazyk: stránka se načte znovu a průvodce zůstane na stejném kroku
    await ev(`[...document.querySelectorAll('[data-choice] button')].find(b=>b.textContent==='English').click()`); await at('Language and look');
    await ev(`[...document.querySelectorAll('[data-choice] button')].find(b=>b.textContent==='Čeština').click()`); await at('Jazyk a vzhled');
    await ev(`[...document.querySelectorAll('[data-choice] button')].find(b=>b.textContent==='Světlý').click()`); await until(`[...document.querySelectorAll('[data-choice] button')].find(b=>b.textContent==='Světlý').getAttribute('aria-checked')==='true'`, 'světlý motiv zvolený'); const bg = `getComputedStyle(document.querySelector('[data-czek-setup]')).backgroundColor`, light = await until(`(${bg}) === 'rgb(255, 255, 255)' && ${bg}`, 'světlé pozadí', 8);
    await ev(`[...document.querySelectorAll('[data-choice] button')].find(b=>b.textContent==='Tmavý').click()`); await until(`(${bg}) !== '${light}'`, 'tmavé pozadí', 8); await next(); await at('Modely zdarma'); await shot('2-klice');
    // klíče: odkaz místo klíče odmítne, krok bez tří klíčů jde jen přeskočit
    assert.match(await text('[data-meter]'), /1 z 3 klíčů/); assert.ok(await ev(`!!document.querySelector('[data-sg-skip]') && !document.querySelector('[data-sg-next]')`)); assert.strictEqual(await ev(`document.querySelectorAll('[data-key]').length`), 4);
    await ev(`(()=>{const i=document.querySelector('[data-key] input');i.value='https://example.com/klic';[...document.querySelectorAll('[data-keybody] button')].pop().click()})()`); await until(`/odkaz, ne klíč/.test(document.querySelector('[data-keybody] [role="status"]').textContent)`, 'vysvětlení, že odkaz není klíč');
    await next(); await at('Tvoje předplatné'); await until(`!!document.querySelector('[data-item]') || /poběží chat/.test(document.querySelector('[data-sg-col]').innerText)`, 'účty', 30); await shot('3-predplatne'); assert.match(await text('[data-sg-next]'), /Nic z toho nemám/); await next();
    await at('Jak má agent pracovat'); assert.strictEqual(await ev(`document.querySelectorAll('[data-item] [data-switch]').length >= 3`), true); await shot('4-agent'); await next();
    await at('Záloha'); await next(); await at('Zkouška'); await shot('6-zkouska'); await click('[data-sg-later]');
    // připomínka v chatu
    let r = await until(`document.querySelector('[data-czek-remind]')?.innerText.replace(/\\s+/g,' ')`, 'připomínka nad polem zprávy'); assert.match(r, /Nevyužíváš czek-ai naplno\. Zbývá nastavit: klíče k modelům zdarma, zkoušku\./, r); await shot('7-pripominka');
    assert.ok(await ev(`(()=>{const b=document.querySelector('[data-czek-remind]').getBoundingClientRect(),f=document.querySelector('[data-component="prompt-input"], form [contenteditable=true]').closest('form').getBoundingClientRect();return b.bottom<=f.top+1&&b.width>200&&f.top-b.bottom<60})()`), 'těsně nad polem');
    assert.deepStrictEqual(Object.keys(saved().setup.done).sort(), ['agent', 'look', 'plans', 'sync']); assert.ok(saved().setup.seen);
    await click('[data-remind-go]'); await at('Modely zdarma'); await click('[data-sg-later]'); await until(`!!document.querySelector('[data-czek-remind]')`, 'připomínka po zavření zase je');
    // křížek během načítání: průvodce ještě čeká na odpověď (zdržená o 2 s), která ví jen o viditelné připomínce, a nesmí ji vrátit
    await ev(`(()=>{const post=window.postMessage.bind(window);window.__held=0;window.postMessage=(m,o)=>{if(m?.czekReq?.op==='get'&&document.querySelector('[data-czek-setup]')){window.__held++;setTimeout(()=>post(m,o),2000)}else post(m,o)};window.__czekOpenSetup('look')})()`); await at('Jazyk a vzhled'); await ev(`[...document.querySelectorAll('[data-choice] button')].find(b=>b.textContent==='Tmavý').click()`); await until('window.__held>0', 'zdržená odpověď'); await click('[data-sg-later]');
    await until(`(b=>{if(!b)return false;b.click();window.__back=0;setInterval(()=>{if(document.querySelector('[data-czek-remind]'))window.__back++},100);return true})(document.querySelector('[data-remind-hide]'))`, 'připomínka po průvodci'); await wait(4500); assert.strictEqual(await ev('window.__back'), 0, 'zavřená připomínka se vrátila'); assert.ok(!await ev(`!!document.querySelector('[data-czek-remind]')`), 'skrytá'); await ev('location.reload()'); await wait(1000); await until(`!!window.__czekOpenSetup && !!document.querySelector('form [contenteditable=true]')`, 'načtené okno', 60); await wait(2500);
    assert.ok(!await ev(`!!document.querySelector('[data-czek-remind]') || !!document.querySelector('[data-czek-setup]')`), 'po načtení okna zůstane skrytá a průvodce se znovu sám neotevře');
    // další spuštění: zase tam je
    await stop(); await start(); await until(`!!document.querySelector('[data-czek-remind]')`, 'připomínka po novém spuštění', 120); assert.ok(!await ev(`!!document.querySelector('[data-czek-setup]')`), 'průvodce se podruhé sám neotevírá');
    // tři klíče a zkouška → hotovo, připomínka zmizí
    await stop(); const s = saved(); for (const id of ['nvidia', 'openrouter']) s.providers[id] = { enabled: true, key: 'neplatny-klic-z-testu-' + id }; s.setup.done.test = 1; fs.writeFileSync(file, JSON.stringify(s));
    await start(); await until(`!!window.__czekOpenSetup && !!document.querySelector('form [contenteditable=true]')`, 'okno', 120); await wait(3000); assert.ok(!await ev(`!!document.querySelector('[data-czek-remind]')`), 'vše hotové → bez připomínky');
    await ev('window.__czekOpenSetup("done")'); await at('Všechno je nastavené'); await shot('8-hotovo'); await ev(`document.querySelector('[data-idea]').click()`); await until(`/web pro malou kavárnu/.test(document.querySelector('form [contenteditable=true]')?.textContent||'')`, 'zadání se vloží do chatu');
    console.log('app-setup OK (sám se otevře, 6 kroků, jazyk, připomínka jen do dalšího spuštění, po dokončení pryč)');
  } catch (e) { console.error('app-setup FAILED:', e.message); try { console.error('okno', await ev(`JSON.stringify({beh:Math.round(performance.now()),held:typeof window.__held+' '+window.__held,krok:${H1}||'',adresa:location.pathname})`)); console.error(fs.readFileSync(path.join(ud, 'zdarma.log'), 'utf8').split('\n').slice(-25).map((l) => l.slice(0, 220)).join('\n')); } catch { /* okno už neběží */ } try { console.error(String(await ev('document.body.innerText')).slice(0, 700)); } catch { /* okno už neběží */ } process.exitCode = 1; }
  finally { await stop(); try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 3 }); } catch { /* uklidí se příště */ } process.exit(); }
})();
