// CELÁ appka s napodobeninami programů Claude Code, Codex a Antigravity (test/fixtures/agent-fake.js): v Připojení se zapnou, po zavření
// nastavení jsou v nabídce modelů, zpráva projde s dialogem oprávnění, Využití ukáže, kolik zbývá z plánu; nastavený na placené API
// se zapnout nedá. Skutečných programů uživatele se test nedotkne (ZDARMA_HIDDEN).
//   OPENCODE_BIN=<opencode> node test/app-agents.js          AGENTS_SHOT=<složka> = snímky
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), { spawn, execFileSync } = require('child_process');
const cdp = require('./app-cdp'), root = path.join(__dirname, '..'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const free = () => Number(execFileSync(process.execPath, ['-e', 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'], { encoding: 'utf8' }));
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-agents-'))), x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
const ud = x('userdata'), proj = x('projekt'), flog = path.join(base, 'fake.jsonl'), fake = path.join(__dirname, 'fixtures', 'agent-fake.js'), CDP = free(), PORT = free(), OC = `127.0.0.1:${PORT}`;
for (const f of ['a.txt', 'b.txt']) fs.writeFileSync(path.join(proj, f), f);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ router: 'zdarma', lang: 'cs', providers: {}, wizardDone: true, lastCwd: proj }));
const env = { ...process.env, ZDARMA_USER_DATA: ud, ZDARMA_DOCS: x('Dokumenty'), XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'), ZDARMA_OC_PORT: String(PORT), ZDARMA_HIDDEN: '1', ZDARMA_SKIP_NET: '1', CZEK_NO_AUTO_UPDATE: '1', CZEK_DCP: '0',
  CZEK_KEYS_FILE: path.join(base, 'keys.json'), FAKE_LOG: flog, FAKE_API: 'claude', CZEK_CLAUDE_BIN: fake, CZEK_CODEX_BIN: fake, CZEK_AGY_BIN: fake };
delete env.OPENCODE_CONFIG_DIR; delete env.OPENCODE_DATA_DIR; delete env.ELECTRON_RUN_AS_NODE;
env.FAKE_QUEUE = path.join(base, 'release-first');
const ev = (js) => cdp.evaluate(CDP, OC, js), until = async (js, why, s = 40) => { for (const t = Date.now(); Date.now() - t < s * 1000; await wait(250)) { const v = await ev(js).catch(() => null); if (v) return v; } throw new Error('nedočkal jsem se: ' + why); };
const shot = async (n) => { if (process.env.AGENTS_SHOT) await cdp.shot(CDP, OC, path.join(process.env.AGENTS_SHOT, n + '.png')); };
const click = (el) => `(()=>{const b=${el};if(!b)return false;for(const e of ['pointerdown','mousedown','pointerup','mouseup','click'])b.dispatchEvent(new (e.startsWith('p')?PointerEvent:MouseEvent)(e,{bubbles:true,cancelable:true,button:0,pointerId:1,isPrimary:true}));return true})()`;
const A = (id) => `document.querySelector('[data-czek-settings] [data-agent="${id}"]')`, PAGE = `document.querySelector('[data-czek-settings]').innerText.replace(/\\s+/g,' ')`;
(async () => {
  const exe = process.env.APP_EXE && process.env.APP_EXE !== 'none' ? process.env.APP_EXE : '', args = ['--password-store=basic', `--remote-debugging-port=${CDP}`];
  const child = spawn(exe || require('electron'), exe ? args : require('./electron-args').srcArgs(['.', ...args]), { cwd: root, env, stdio: 'ignore' });
  try {
    await until('!!window.__czekOpenSettings && !!document.querySelector("form [contenteditable=true],[data-component=prompt-input]")', 'okno', 150); await wait(1500);
    await ev('window.__czekOpenSettings("plans")'); await until(`!!${A('codex')} && !!${A('antigravity')}`, 'programy v Předplatném');
    assert.match(await ev(`${A('claude')}.innerText`), /placené API/); assert.ok(!await ev(`!!${A('claude')}.querySelector('[role=switch]')`), 's placeným API nejde zapnout');
    assert.match(await ev(`${A('codex')}.innerText`), /ChatGPT Plus[\s\S]*GPT-6\.3 Astra/); for (const id of ['codex', 'antigravity']) { await ev(`${A(id)}.querySelector('[role=switch]').click()`); await until(`${A(id)}?.querySelector('[role=switch]')?.getAttribute('aria-checked')==='true'`, id + ' zapnutý'); }
    await shot('pripojeni'); await ev('window.__czekOpenSettings("usage")'); await until(`document.querySelectorAll('[data-plan] [data-fuel]').length>=4`, 'zbytek plánu ve Využití'); assert.match(await ev(`document.querySelector('[data-plan="codex"]').innerText`), /Týden: zbývá 75 %/); await ev(`document.querySelector('[data-plan="codex"]').scrollIntoView({block:'center'})`); await wait(300); await shot('vyuziti');
    await ev(`[...document.querySelectorAll('[data-czek-settings] button')].find(b=>/Zpět do chatu/.test(b.innerText)).click()`);
    // po zavření nastavení se nabídka modelů obnoví
    const M = `document.querySelector('[data-czek-models]')`; await until(`['agent-codex','agent-antigravity'].every(p=>window.__czekModel?.()?.list().some(m=>m.provider.id===p))&&!!document.querySelector('[data-action="prompt-model"] [data-czek-face]')`, 'modely programů v okně', 90);
    await ev('window.__czekPickModel()'); for (const [group, model] of [['gemini', 'Gemini Neon'], ['chatgpt', 'GPT-6.3 Astra']]) { await ev(`${M}.querySelector('[data-group=${group}]').click()`); await until(`${M}?.querySelector('[role=listbox]').innerText.includes(${JSON.stringify(model)})`, model + ' ve výběru', 30); } await shot('nabidka');
    await ev(`[...${M}.querySelectorAll('[role=option]')].find(e=>/GPT-6\\.3 Astra/.test(e.innerText)).click()`); if (await ev(`!!${M}`)) await ev(`${M}.querySelector('input').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))`); await until(`/GPT-6\\.3 Astra/.test(document.querySelector('[data-action="prompt-model"]')?.innerText||'')`, 'vybraný model');
    await ev(`(()=>{const b=document.querySelector('[data-component="prompt-input"],form [contenteditable=true]');b.focus();document.execCommand('insertText',false,'udělej práci')})()`); await wait(300);
    await ev(`document.querySelector('[data-component="prompt-input"],form [contenteditable=true]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))`);
    // dialog oprávnění OpenCode: úprava souboru a příkaz
    const allow = `[...document.querySelectorAll('button')].find(b=>/^(?:Povolit jednou|Allow once)$/i.test(b.innerText.trim()))`; let asked = 0;
    for (const t = Date.now(); Date.now() - t < 60000 && !/soubor je na místě/.test(await ev('document.body.innerText').catch(() => '')); await wait(300)) if (await ev(`!!${allow}`).catch(() => false)) { if (!asked) await shot('opravneni'); asked++; await ev(click(allow)); await wait(700); }
    await until(`/soubor je na místě/.test(document.body.innerText)`, 'odpověď programu', 5); await until(`/GPT-6\\.3 Astra · Codex/.test(document.body.innerText)`, 'kdo odpověděl', 15); await until(`/GPT-6\\.3 Astra · Codex · effort low \\(auto\\)/.test(document.querySelector('[data-zdarma-active]')?.innerText||'')`, 'skutečný effort v řádku pod chatem', 15); await shot('chat');
    // kroky programu jako vlastní karty OpenCode: příkaz jde rozbalit i s výstupem, úprava ukáže jméno souboru, nikde není „Voláno `codex`“
    await ev(`[...document.querySelectorAll('button,[role=button],[data-slot]')].filter(b=>/^(?:Použit|Used)/.test(b.innerText||'')).at(-1)?.click()`); await until(`document.querySelectorAll('[data-component="tool-part-wrapper"]').length>=3`, 'kroky');
    const cards = await ev(`[...document.querySelectorAll('[data-component="tool-part-wrapper"]')].map(e=>e.innerText.replace(/\\s+/g,' ').trim())`); assert.ok(!cards.some((c) => /Voláno|Called|codex/i.test(c)) && /a\.txt, b\.txt/.test(cards[0]) && /nový soubor\.txt/.test(cards[1]) && /node --version/.test(cards[2]), JSON.stringify(cards));
    await ev(`document.querySelectorAll('[data-component="tool-part-wrapper"]')[2].querySelector('[data-slot="collapsible-trigger"],[data-component="tool-trigger"],button').click()`); await until(`/\\$ node --version\\s+v24\\.0\\.0/.test(document.querySelector('[data-slot="bash-pre"]')?.innerText||'')`, 'výstup příkazu', 10);
    await ev(`document.querySelectorAll('[data-component="tool-part-wrapper"]')[1].querySelector('[data-slot="collapsible-trigger"],[data-component="tool-trigger"],button').click()`); await until(`!!document.querySelector('[data-component="edit-content"]')`, 'rozdíl úpravy', 10); await wait(1500); assert.strictEqual(await ev(`document.querySelectorAll('[data-component="tool-part-wrapper"]').length`), 3, 'otevřené kroky zůstanou otevřené'); await shot('kroky');
    const log = fs.readFileSync(flog, 'utf8').trim().split('\n').map((l) => JSON.parse(l)); assert.strictEqual(log.filter((l) => l.text).length, 1, 'jedna zpráva, žádné naše výzvy'); assert.strictEqual(log.find((l) => l.text).text, 'udělej práci'); assert.ok(!log.some((l) => l.who === 'claude' && l.text), 'program s placeným API nic nedostal');
    assert.ok(fs.existsSync(path.join(log.find((l) => l.text).cwd, 'nový soubor.txt')), 'soubor ve složce projektu'); const set = JSON.parse(fs.readFileSync(path.join(ud, 'settings.json'), 'utf8')); assert.ok(set.agents.codex.on && !set.agents.claude?.on);
    // úplný záznam: každá zpráva programu tam i zpět, s číslem chatu
    const zaznam = fs.readdirSync(path.join(ud, 'logs')).filter((f) => /^\d{4}-\d\d-\d\d\.jsonl$/.test(f)).flatMap((f) => fs.readFileSync(path.join(ud, 'logs', f), 'utf8').split('\n')).filter((l) => l.includes('"src":"program"')).map((l) => JSON.parse(l));
    for (const k of ['start', 'in', 'out']) assert.ok(zaznam.some((z) => z.kind === k && /^ses_/.test(z.data.sessionID)), 'v záznamu programů chybí ' + k); assert.ok(zaznam.some((z) => z.kind === 'out' && JSON.stringify(z.data.message).includes('udělej práci')), 'zpráva uživatele v záznamu');
    console.log(`app-agents OK (zapnuté v Připojení, v nabídce modelů, dotazů na oprávnění: ${asked}, Využití ukazuje zbytek plánu)`);
    const send = async text => {
      await ev(`(()=>{const b=document.querySelector('[data-component="prompt-input"],form [contenteditable=true]');b.focus();document.execCommand('insertText',false,${JSON.stringify(text)})})()`);
      await wait(250);
      await ev(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))`);
      await until(`!document.querySelector('[data-component="prompt-input"]').innerText.trim()`, 'clear composer', 25); // hned po obnovení stránky modely chybí až 11 s, zpráva počká a odešle se sama
    };
    const items = `document.querySelectorAll('[data-cw-actions]')`;
    const queueLog = () => fs.readFileSync(flog, 'utf8').trim().split('\n').map(l => JSON.parse(l))
      .filter(x => x.text?.startsWith('FIFO ') || x.steer).map(x => x.steer || x.text);
    const composer0 = `document.querySelector('[data-component="prompt-input"]')`;
    await send('FIFO start');
    await until(`document.body.innerText.includes('FIFO ready') && !!document.querySelector('[data-cw-mode]')`, 'active queue');
    // seznam úkolů programu nad polem: hotové, právě teď, čeká; sbalí se na jeden řádek a pořadí řádků drží
    const P = `document.querySelector('[data-czek-plan]')`; await until(`${P}?.querySelectorAll('li').length===4`, 'seznam úkolů', 10); // předchozí „Hotovo 3 z 3“ zmizí s novým zadáním
    assert.deepStrictEqual(await ev(`[...${P}.querySelectorAll('li')].map(l=>l.dataset.s+':'+l.innerText.trim())`), ['done:Přečíst soubory', 'now:Zapsat nový soubor', 'todo:Ověřit výsledek', 'todo:Shrnout práci']);
    assert.match(await ev(`${P}.querySelector('.pl-head').innerText.replace(/\\s+/g,' ')`), /Postup 1 z 4/); if (!await ev(`${P}.querySelector('ol').hidden`)) await shot('postup'); else await ev(`${P}.querySelector('.pl-head').click()`);
    await ev(`${P}.querySelector('.pl-head').click()`); assert.deepStrictEqual(await ev(`[${P}.querySelector('ol').hidden,${P}.querySelector('.pl-now').innerText,${P}.getBoundingClientRect().height<=40]`), [true, 'Zapsat nový soubor', true]); await shot('postup-sbaleny'); await ev(`${P}.querySelector('.pl-head').click()`);
    assert.ok(await ev(`(()=>{const k=[...${P}.parentElement.children],i=k.indexOf(${P});return i>=0&&k[i+1]?.matches('[data-czek-workspace=queue]')})()`), 'postup je hned nad frontou');
    await ev(`document.querySelector('[data-cw-mode]').click()`);
    assert.equal(await ev('localStorage.getItem("czek.followup")'), 'steer');
    await ev(`document.querySelector('[data-cw-mode]').click()`);
    // řádek s výsledkem práce (ocPreload.js place) je vždy těsně nad polem, fronta nad ním a nic se nepřesouvá
    const order = await ev(`(async()=>{const box=${composer0}.closest('form').parentElement,r=document.createElement('div');r.setAttribute('data-czek-result','');r.textContent='Hledej.exe';
      const put=()=>{if(r.nextElementSibling!==box)box.before(r)};put();const w=new MutationObserver(put);w.observe(document.body,{childList:true,subtree:true});await new Promise(k=>setTimeout(k,1500));
      let moves=0;const c=new MutationObserver(l=>{for(const m of l)for(const n of m.addedNodes)if(n===r||n.matches?.('[data-czek-workspace=queue]'))moves++});c.observe(box.parentElement,{childList:true});await new Promise(k=>setTimeout(k,2500));
      const kids=[...box.parentElement.children],at=[kids.findIndex(k=>k.matches('[data-czek-workspace=queue]')),kids.indexOf(r),kids.indexOf(box)];w.disconnect();c.disconnect();r.remove();return JSON.stringify({moves,at})})()`).then(JSON.parse);
    assert.strictEqual(order.moves, 0, 'řádky se nepřesouvají'); assert.ok(order.at[0] >= 0 && order.at[0] < order.at[1] && order.at[1] === order.at[2] - 1, 'fronta, výsledek, pole: ' + order.at);
    // Esc: jeden stisk (třeba od skriptu, kterým agent zkouší svou appku) práci nezastaví, jen se ozve; nabídku příkazů zavře jako dřív
    const esc = async () => { const t = await cdp.page(CDP, OC); for (const type of ['keyDown', 'keyUp']) await cdp.call(t, 'Input.dispatchKeyEvent', { type, code: 'Escape', key: 'Escape', windowsVirtualKeyCode: 27 }); await wait(400); };
    const alive = `!!document.querySelector('[data-czek-workspace=queue]') && document.querySelector('[data-cw-mode]')?.innerText==='Fronta' && !/Přerušeno|Interrupted/.test(document.body.innerText)`;
    await ev(`${composer0}.focus()`); await esc(); assert.match(await ev(`document.querySelector('[data-czek-workspace=queue] [role=status]').innerText`), /dalším stiskem Esc/); assert.ok(await ev(alive), 'první Esc nezastaví'); await wait(3300);
    assert.match(await ev(`document.querySelector('[data-czek-workspace=queue] [role=status]').innerText`), /Enter zařadí/); await esc(); assert.ok(await ev(alive), 'pozdější Esc je zase první'); await wait(3300);
    await send('FIFO B'); await send('FIFO A'); await send('FIFO discard');
    await until(items + '.length===3', '3 queued items', 10);
    await ev(`document.querySelector('[data-cw-pause]').click()`);
    await ev(items + '[1].firstChild.click()');
    await ev(items + '[2].lastChild.click()');
    await until(items + '.length===2', 'remove queued item');
    await shot('queue');
    fs.writeFileSync(env.FAKE_QUEUE, 'go');
    await until(`document.body.innerText.includes('Done FIFO start')`, 'first response');
    await wait(1500);
    assert.deepEqual(queueLog(), ['FIFO start'], 'pause holds queued messages');
    const composer = `document.querySelector('[data-component="prompt-input"]')`;
    const edit = `[...document.querySelectorAll('[data-component="session-followup-dock"] button')].find(b=>/^(Upravit|Edit)$/.test(b.textContent.trim()))`;
    await ev(`${composer}.focus();document.execCommand('insertText',false,'Rozepsaná zpráva')`);
    await wait(350);
    await ev(edit + '.click()');
    await wait(350);
    assert.equal(await ev(composer + '.innerText.trim()'), 'Rozepsaná zpráva', 'Edit preserves the current draft');
    assert.equal(await ev(items + '.length'), 2, 'Edit did not consume the queue item');
    const original = await ev('location.pathname');
    const other = await ev(`fetch('/session?directory='+encodeURIComponent(${JSON.stringify(proj)}), {
      method:'POST',headers:{'Content-Type':'application/json'},body:'{"title":"Druhý chat"}'
    }).then(r=>r.json()).then(s=>s.id)`);
    assert.match(other, /^ses/);
    const go = async route => {
      await ev(`(()=>{const a=document.createElement('a');a.href=${JSON.stringify(route)};document.body.append(a);a.click();a.remove()})()`);
      await until(`location.pathname===${JSON.stringify(route)} && !!${composer}`, 'switch chat');
    };
    await go(original.replace(/[^/]+$/, other));
    await until(`!${items}.length && !${composer}.innerText.trim() && !document.querySelector('[data-cw-pause]')`, 'no draft or queue in second chat');
    await go(original);
    await until(`${items}.length===2 && ${composer}.innerText.includes('Rozepsaná zpráva')`, 'restore queue and draft');
    assert.deepEqual(queueLog(), ['FIFO start'], 'switching does not resume a paused queue');
    const navigation = await ev('performance.timeOrigin');
    await ev('setTimeout(()=>location.reload(), 50)');
    await until(`performance.timeOrigin!==${navigation} && location.pathname===${JSON.stringify(original)}
      && ${items}.length===2 && ${composer}.innerText.includes('Rozepsaná zpráva')
      && document.querySelector('[data-cw-pause]')?.innerText==='Pokračovat'`, 'restore paused queue and draft after reload');
    await wait(900);
    assert.deepEqual(queueLog(), ['FIFO start'], 'reload does not resume a paused queue');
    await ev(`${composer}.focus();document.execCommand('selectAll');document.execCommand('delete')`);
    await until(`!${composer}.innerText.trim()`, 'clear draft');
    await ev(edit + '.click()');
    await until(`${items}.length===1 && ${composer}.innerText.trim()==='FIFO A'`, 'edit into empty composer');
    await send(' edited');
    await until(items + '.length===2', 'requeue edited item');
    await ev(items + '[0].children[1].click()');
    await until(items + '[0].parentElement.innerText.includes("FIFO A edited")', 'move down');
    assert.deepEqual(queueLog(), ['FIFO start'], 'editing does not restart the paused queue');
    await ev(`document.querySelector('[data-cw-pause]').click()`);
    await until(`document.body.innerText.includes('Done FIFO B') && !${items}.length`, 'drain queue');
    assert.deepEqual(queueLog(), ['FIFO start', 'FIFO A edited', 'FIFO B']);
    await send('běž dlouho'); await until(`!!document.querySelector('[data-czek-plan] li')`, 'dlouhá práce', 25); await wait(1200); await ev(`${composer0}.focus()`); await esc(); await esc();
    await until(`!document.querySelector('[data-czek-workspace=queue]')`, 'dvakrát Esc zastaví', 15); await wait(800); assert.ok(!/Selhalo|Failed/.test(await ev('document.body.innerText')), 'zastavený krok nesvítí jako chyba'); await shot('zastaveno');
    console.log('app-queue OK (steer toggle, pause, reorder, remove, switch chats, reload, draft protection, edit, resume, exactly once)');
  } catch (e) { console.error('app-agents FAILED:', e.message); await shot('chyba').catch(() => {}); try { console.error(String(await ev('document.body.innerText')).slice(0, 900)); } catch {} try { console.error(fs.readFileSync(path.join(ud, 'zdarma.log'), 'utf8').split('\n').slice(-25).map((l) => l.slice(11, 260)).join('\n')); } catch {} process.exitCode = 1; }
  finally { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { child.kill('SIGKILL'); } await wait(1500); try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 3 }); } catch {} process.exit(); }
})();
