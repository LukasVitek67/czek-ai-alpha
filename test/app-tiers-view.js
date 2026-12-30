// CELÁ appka: Nastavení → Využití ukáže tabuli jako v Tetrisu: minulý model, aktuální a frontu dalších; přepínač tierů, všechny modely
// s vyznačeným aktuálním. Přehled se sám obnovuje a rozbalení ani fokus při tom nezmizí.
//   OPENCODE_BIN=<opencode> node test/app-tiers-view.js          TIERS_SHOT=<soubor.png> = snímek
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), { spawn, execFileSync } = require('child_process');
const cdp = require('./app-cdp'), root = path.join(__dirname, '..'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const free = () => Number(execFileSync(process.execPath, ['-e', 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'], { encoding: 'utf8' }));
const CDP = free(), PORT = free(), base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-tierview-'))), x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; }, ud = x('userdata'), OC = `127.0.0.1:${PORT}`;
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ router: 'zdarma', lang: 'cs', providers: { aihubmix: { key: 'neplatny-klic-z-testu', enabled: true } }, wizardDone: true }));
// služba modely ruší (GLM 5.4 zdarma skončil 30. 12. 2026) → vzít první, který opravdu nabízí
const NABIDKA = JSON.parse(execFileSync(process.execPath, ['-e', "fetch('https://aihubmix.com/api/v1/models',{signal:AbortSignal.timeout(15000)}).then(r=>r.json()).then(j=>console.log(JSON.stringify(j.data.map(m=>m.model_id)))).catch(()=>console.log('[]'))"], { encoding: 'utf8' }));
const MODEL = ['coding-glm-5.3-free', 'xiaomi-mimo-v2.6-pro-free', 'coding-glm-5.2-free'].find((m) => NABIDKA.includes(m)) || 'coding-glm-5.3-free';
const dnes = new Date(), utc = dnes.toISOString().slice(0, 10); // kolik zbývá: jeden model skoro vyčerpaný, ostatní plné
fs.writeFileSync(path.join(ud, 'quota.json'), JSON.stringify({ days: { ['aihubmix/' + MODEL]: { d: utc, req: 93, tok: 900000 } }, learned: {}, over: {}, today: { d: `${dnes.getFullYear()}-${dnes.getMonth() + 1}-${dnes.getDate()}`, steps: 175, tok: 8336336, cached: 7149297, extra: 37 } }));
const historyAt = Date.now(), hist = path.join(ud, 'tier-history.json'), P = (model, min, left, ms = 3200) => ({ model, at: historyAt - min * 60000, ms, steps: 2, ...(left ? { left } : {}) });
fs.writeFileSync(hist, JSON.stringify({ tiers: { max: [P('kilo/stealth/glyph-cluster', 4), P('gemini/gemini-3-flash-preview', 9, 'limit')] } }));
const env = { ...process.env, ZDARMA_USER_DATA: ud, ZDARMA_DOCS: x('Dokumenty'), XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'), ZDARMA_OC_PORT: String(PORT), ZDARMA_BRIDGE_PORT: String(free()), ZDARMA_HIDDEN: '1', CZEK_NO_AUTO_UPDATE: '1', CZEK_KEYS_FILE: path.join(base, 'k.json') };
delete env.OPENCODE_CONFIG_DIR; delete env.OPENCODE_DATA_DIR; delete env.ELECTRON_RUN_AS_NODE;
const ev = (js) => cdp.evaluate(CDP, OC, js), until = async (js, why, s = 60) => { for (const t = Date.now(); Date.now() - t < s * 1000; await wait(300)) { const v = await ev(js).catch(() => null); if (v) return v; } throw new Error('nedočkal jsem se: ' + why); };
const card = (id) => `document.querySelector('[data-tv-card="${id}"]')`, text = (js) => ev(`${js}?.innerText.replace(/\\s+/g,' ')`);
(async () => {
  const exe = process.env.APP_EXE && process.env.APP_EXE !== 'none' ? process.env.APP_EXE : '', args = ['--password-store=basic', `--remote-debugging-port=${CDP}`];
  const child = spawn(exe || require('electron'), exe ? args : require('./electron-args').srcArgs(['.', ...args]), { cwd: root, env, stdio: 'ignore' });
  try {
    await until(`!!window.__czekOpenSettings && !!document.querySelector('[data-action="prompt-model"]')`, 'okno', 120);
    await ev(`document.querySelector('[data-action="prompt-model"]').click()`);
    const active = `document.querySelector('[data-slot="list-item"][data-active="true"]')?.dataset.key`;
    await until(`${active} === 'zdarma:max'`, 'výběr začíná na Max', 12);
    await wait(800);
    assert.ok(await ev(`document.querySelector('[data-slot="list-scroll"]').scrollTop < 2`), 'špička není schovaná pod horní hranou');
    const key = (k) => ev(`document.querySelector('[data-slot="list-search"] input').dispatchEvent(new KeyboardEvent('keydown',{key:'${k}',bubbles:true,cancelable:true}))`);
    await key('ArrowDown');
    await until(`${active} === 'zdarma:high'`, 'šipka dolů na Code', 4);
    await key('ArrowUp');
    await until(`${active} === 'zdarma:max'`, 'šipka nahoru na Max', 4);
    await key('Escape');
    // Přes izolovaný preload a skutečný IPC handler až na stránku Využití.
    const project = x('projekt');
    const made = await fetch(`http://${OC}/session?directory=${encodeURIComponent(project)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Zkouška' }) }).then((r) => r.json());
    await fetch(`http://${OC}/session/${made.id}/message?directory=${encodeURIComponent(project)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ noReply: true, parts: [{ type: 'text', text: 'ahoj' }] }) });
    await ev(`location.href = '/${Buffer.from(project).toString('base64url')}/session/${made.id}'; 1`);
    await wait(3000);
    await until(`(() => {
      if (document.querySelector('#review-panel .scroll-view__viewport > div > div.grid')) return true;
      const tab = [...document.querySelectorAll('button,[role=tab]')].find((b) =>
        /^(Context|Kontext)$/i.test(b.innerText.trim()) || /(con|kon)text/i.test(b.getAttribute('aria-label') || ''));
      tab?.click();
      return false;
    })()`, 'záložka Kontext', 30);
    await until(`document.querySelector('[data-czek-ctx-usage] .ccu-tier')?.textContent.includes('Glyph Cluster')`, 'Kontext se skutečnou historií', 25);
    const visible = await ev(`(() => {
      const card = document.querySelector('[data-czek-ctx="slim"] > [data-czek-ctx-usage]');
      const btn = card?.querySelector('[data-ctx-open-usage]');
      if (!btn?.offsetWidth || card.scrollWidth > card.clientWidth + 1) return false;
      const r = btn.getBoundingClientRect();
      return btn.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    })()`);
    assert.ok(visible, 'Využití je vidět a Podrobnosti lze stisknout bez rozbalení Kontextu');
    if (process.env.TIERS_SHOT) await cdp.shot(CDP, OC, process.env.TIERS_SHOT.replace('.png', '-context.png'));
    const openedAt = Date.now();
    await ev(`document.querySelector('[data-ctx-open-usage]').click()`);
    await until(`${card('max')}?.querySelectorAll('[data-strip] i').length > 5`, 'tabule tieru Max se všemi modely');
    const max = await text(card('max')), part = (q) => text(`document.querySelector('[data-tv-board] ${q}')`);
    // Rozbalení přenosné EXE může trvat přes půl minuty. Ověř skutečné stáří záznamů
    // v okamžiku vykreslení, včetně přechodu mezi dvěma minutami během čtení.
    const checkAge = (label, pattern, minutes) => {
      const match = pattern.exec(label);
      assert.ok(match, label);
      const age = (time) => minutes + Math.round((time - historyAt) / 60000);
      assert.ok(Number(match[1]) >= age(openedAt) && Number(match[1]) <= age(Date.now()), label);
    };
    checkAge(await part('[data-tv-side="prev"]'), /^Minulý Gemini 3 Flash Preview Google Gemini došel mu limit, před (\d+) min$/, 9);
    checkAge(await part('[data-tv-now]'), /^Aktuální Glyph Cluster Kilo Gateway · odpověděl před (\d+) min první slovo za 3,2 s · kroků za sebou: 2$/, 4);
    assert.match(await part('[data-tv-side="next"]'), /^Další \S+/); assert.strictEqual(await ev(`document.querySelectorAll('[data-tv-side="next"] li').length`), 4, 'fronta čtyř dalších');
    const shapes = await ev(`JSON.stringify([...document.querySelectorAll('[data-tv-board] svg')].map(s=>s.querySelectorAll('rect').length))`); assert.strictEqual(shapes, '[4,4,4,4,4,4]', 'každý model je kostka ze čtyř dílků');
    assert.strictEqual(await ev(`document.querySelectorAll('[data-tv-tab]').length`), 5); await ev(`document.querySelector('[data-tv-tab="low"]').click()`); const low = await until(`${card('low')}?.querySelector('[data-tv-now]').innerText.replace(/\\s+/g,' ')`, 'jiný tier', 5);
    assert.match(low, /^Začne \S+.* dostane tvoji příští zprávu/, 'nepoužitý tier ukáže, kdo začne: ' + low); await ev(`document.querySelector('[data-tv-tab="max"]').click()`); await until(`!!${card('max')}`, 'zpátky Max', 5); assert.strictEqual(await ev(`document.querySelectorAll('[data-tv-list]').length`), 0, 'nejdřív zavřené');
    const colors = await ev(`(()=>{const c=(q)=>getComputedStyle(${card('max')}.querySelector(q)).color;return c('[data-tv-now] svg')!==c('[data-tv-side="prev"] svg')})()`); assert.ok(colors, 'aktuální je barevně jiný');
    await ev(`(()=>{const b=${card('max')}.querySelector('[data-tv-head]');b.focus();b.click()})()`); await until(`${card('max')}.querySelectorAll('[data-tv-list] li').length > 5`, 'celý seznam po kliknutí', 5);
    assert.strictEqual(await ev(`${card('max')}.querySelector('[data-tv-head]').getAttribute('aria-expanded')`), 'true');
    const now = await ev(`JSON.stringify([...${card('max')}.querySelectorAll('li[data-s="now"]')].map(l=>l.innerText.replace(/\\s+/g,' ')))`); assert.match(now, /Glyph Cluster Kilo Gateway.*Používá se/, now); assert.strictEqual(JSON.parse(now).length, 1, 'aktuální je v seznamu vyznačený právě jednou');
    assert.strictEqual(await ev(`${card('max')}.querySelectorAll('li[data-next]').length`), 1); assert.ok(await ev(`${card('max')}.scrollWidth <= ${card('max')}.clientWidth`), 'nic nepřetéká');
    // OpenCode si po načtení modelů bere kurzor do pole zprávy; otevřené nastavení si ho nechá (skryté okno události fokusu neposílá, proto ručně)
    await wait(6000); await ev(`(()=>{const h=${card('max')}.querySelector('[data-tv-head]');h.focus();h.dispatchEvent(new FocusEvent('focusin',{bubbles:true}));const p=document.querySelector('[data-component="prompt-input"],form [contenteditable=true]');p.focus();p.dispatchEvent(new FocusEvent('focusin',{bubbles:true}))})()`);
    assert.strictEqual(await ev(`document.activeElement?.getAttribute('data-tv-head')`), 'max', 'kurzor neuteče z nastavení do chatu');
    await wait(5000);
    assert.ok(await ev(`!!${card('max')}.querySelector('[data-tv-list]')`), 'po obnovení zůstane rozbalené');
    assert.strictEqual(await ev(`document.activeElement?.getAttribute('data-tv-head')`), 'max', 'po obnovení zůstane fokus na rozbaleném seznamu');
    // kniha limitů (src/quota.js): u služby se známým limitem kolik zbývá, a co dnešní kroky stály
    const page = await until(`(()=>{const t=document.querySelector('[data-column]').innerText.replace(/\\s+/g,' ');return /Dnes zbývá/.test(t)&&t})()`, 'kolik dnes zbývá', 30);
    assert.match(page, /Kroků agenta: 175\. 86 % toho, co četly, měla služba v paměti z minula, zbytečně odešlo 37 záložních dotazů/, page.slice(-900)); assert.match(page, /AIHubMix.{0,20}Dnes zbývá: 1.\d07 z 1.\d00 dotazů a \d+,1 mil\. z \d+ mil\. tokenů \(modelů: \d+\)/, page.slice(-900)); assert.doesNotMatch(page, /Inferbase|Vaaya/, 'nepřipojené služby tu nejsou');
    assert.ok(await ev(`[...document.querySelectorAll('[data-fuel] i')].every(i=>i.offsetWidth>0)`), 'proužky mají délku');
    if (process.env.TIERS_SHOT) { await cdp.shot(CDP, OC, process.env.TIERS_SHOT); await ev(`document.querySelector('[data-left]').scrollIntoView({block:'center'})`); await wait(400); await cdp.shot(CDP, OC, process.env.TIERS_SHOT.replace('.png', '-2.png')); }
    await ev(`${card('max')}.querySelector('[data-tv-head]').click()`); await until(`!${card('max')}.querySelector('[data-tv-list]')`, 'další kliknutí seznam zavře', 5); assert.match(await ev('document.querySelector("[data-column]").innerText'), /Poskytovatelé dnes/);
    await ev(`document.querySelector('[data-czek-settings] [data-back]').click()`);
    await until(`document.activeElement?.matches('[data-component="prompt-input"],form [contenteditable=true]')`, 'po zavření zpět v chatu', 5);
    console.log(`app-tiers-view OK (${max.slice(0, 150)}…)`);
  } finally { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { child.kill('SIGKILL'); } await wait(1500); try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 3 }); } catch { /* uklidí se příště */ } }
  process.exit(0);
})().catch((e) => { console.error('app-tiers-view FAILED:', e.message); process.exit(1); });
