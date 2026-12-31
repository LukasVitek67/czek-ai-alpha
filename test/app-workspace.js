// Real Electron + OpenCode, two local sessions and a throwaway Git project. No API key or prompt submission.
// OPENCODE_BIN=... [APP_EXE=...] [WORKSPACE_LANG=en] [SHOTS=...] node test/app-workspace.js
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawnSync } = require('node:child_process');
const { makeReplica, launch, killTree } = require('./app-replica');
const { page, call, evaluate, shot } = require('./app-cdp');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const en = process.env.WORKSPACE_LANG === 'en';
const lang = en ? 'en' : 'cs';
const tx = (english, czech) => en ? english : czech;
const a = 'ses_000000000000000000000000a1', b = 'ses_000000000000000000000000b1';
const tmp = fs.realpathSync.native(os.tmpdir());
const cwd = fs.mkdtempSync(path.join(tmp, 'czek-work-'));
const time = Date.now();
const model = { providerID: 'opencode-omniroute', modelID: 'zdarma-max' };
const patch = ['@@ -10,2 +10,2 @@', ' const active = true', '-oldValue', '+<input onfocus="bad()">', ''].join('\n');

function session(id, title, first) {
  const messages = [], k = id.slice(4);
  const msg = (role, n, parts, extras = {}) => {
    const mid = 'msg_' + k + n, created = time - 50000 + n * 1000;
    const defaults = role === 'user' ? { agent: 'build', model }
      : { mode: 'build', agent: 'build', ...model, path: { cwd, root: cwd }, cost: 0,
        tokens: { input: 1, output: 1, reasoning: 0, cache: { read: 0, write: 0 } }, finish: 'stop', parentID: 'msg_' + k + (n - 1) };
    messages.push({ info: { id: mid, role, sessionID: id, ...defaults, time: role === 'user' ? { created } : { created, completed: created + 900 }, ...extras },
      parts: parts.map((p, i) => ({ id: 'prt_' + k + n + i, sessionID: id, messageID: mid, ...p })) });
  };
  const text = text => ({ type: 'text', text });
  const tool = (name, input, output, exit) => ({ type: 'tool', callID: 'call-' + name, tool: name,
    state: { status: 'completed', input, output, title: name, metadata: { exit }, time: { start: time - 45000, end: time - 44000 } } });
  if (first) {
    msg('user', 1, [text('Uprav stránku s ceníkem')], { summary: { diffs: [{ file: 'src/form.js', status: 'modified', patch, additions: 1, deletions: 1 }] } });
    msg('assistant', 2, [
      tool('write', { filePath: path.join(cwd, 'src', 'form.js'), content: 'ok' }, 'ok', 0),
      tool('bash', { command: 'npm test', description: 'test' }, 'ℹ tests 3\nℹ pass 2\nℹ fail 1\n', 1),
      text('Kontrola formuláře selhala.'),
    ]);
    msg('user', 3, [text('czek-ai: before you finish, check your work once against the request.')]);
    msg('assistant', 4, [text('Našel jsem příčinu v seznamu položek.')]);
    msg('user', 5, [text('Co řešíme potom?')]);
    msg('assistant', 6, [text('Nejdřív dokončím opravu.'),
      tool('write', { filePath: path.join(cwd, 'src', 'form.js'), content: 'ok' }, 'ok', 0),
      tool('bash', { command: 'npm test', description: 'test' }, 'ℹ tests 3\nℹ pass 2\nℹ fail 1\n', 1)]);
  } else {
    msg('user', 1, [text('Druhý projekt')]);
    msg('assistant', 2, [text('Jiná odpověď.')]);
  }
  return { info: { id, slug: k, projectID: 'global', directory: cwd, title, version: '1.19.5',
    time: { created: time - 51000, updated: first ? time - 7 * 86400000 : time } }, messages };
}

(async () => {
  const init = spawnSync('git', ['init', '-q'], { cwd, windowsHide: true });
  assert.equal(init.status, 0, 'temporary git repository');
  fs.writeFileSync(path.join(cwd, 'local.txt'), 'working tree only\n');
  const rep = makeReplica({ fakeOmni: true, seedCatalog: true, lastCwd: cwd });
  const settings = path.join(rep.ud, 'settings.json');
  fs.writeFileSync(settings, JSON.stringify({ ...JSON.parse(fs.readFileSync(settings, 'utf8')), router: 'zdarma', wizardDone: true, lang }));
  Object.assign(rep.env, { ZDARMA_SKIP_NET: '1', CZEK_NO_AUTO_UPDATE: '1', CZEK_DCP: '0' });
  const port = rep.cdpPort, url = String(rep.ocPort);
  const ev = x => evaluate(port, url, x);
  const target = () => page(port, url);
  const until = async (x, msg, ms = 24000) => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(180)) {
      try { if (await ev(x)) return; } catch {}
    }
    throw new Error('Timed out: ' + msg);
  };
  const node = selector => `document.querySelector(${JSON.stringify(selector)})`;
  const click = selector => ev(node(selector) + '.click()');
  const type = (selector, value) => ev(`(() => {const e=${node(selector)};e.focus();e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  const press = async (code, key, modifiers = 0) => {
    const t = await target();
    for (const type of ['rawKeyDown', 'keyUp']) await call(t, 'Input.dispatchKeyEvent', { type, modifiers, key, code,
      windowsVirtualKeyCode: ({ Enter: 13, Tab: 9, Escape: 27, ArrowDown: 40 })[key] || key.toUpperCase().charCodeAt(0) });
  };
  const capture = async name => {
    if (!process.env.SHOTS) return;
    await wait(350); await shot(port, url, path.join(process.env.SHOTS, 'workspace-' + lang + '-' + name + '.png'));
  };
  const scope = value => ev(`(() => {const e=${node('#czek-workspace select')};e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change'))})()`);
  const ready = `${node('.cw-body')}?.getAttribute('aria-busy')==='false'`;
  const draft = node('[data-component="prompt-input"]');
  const modal = node('[data-czek-workspace=quick]');
  const note = '.cw-notes textarea';
  let app, viewport;
  try {
    for (const s of [session(a, 'Přístupný ceník', true), session(b, 'Žlutý projekt', false)]) {
      const file = path.join(rep.base, s.info.id + '.json');
      fs.writeFileSync(file, JSON.stringify(s));
      const r = spawnSync(process.env.OPENCODE_BIN, ['import', file], { cwd, windowsHide: true, timeout: 60000,
        env: { ...rep.env, PWD: cwd, XDG_CONFIG_HOME: path.join(rep.base, 'imp'), XDG_STATE_HOME: path.join(rep.base, 'imp') } });
      assert.equal(r.status, 0, 'fixture import ' + s.info.id);
    }
    app = launch(rep, process.env.APP_EXE || 'none');
    await until("document.readyState==='complete' && document.querySelector('header')!=null", 'app', 100000);
    await ev(`location.href = '/${Buffer.from(cwd).toString('base64url')}/session/${a}'`);
    await until(`!!${node('.cr-fail .cr-go')} && !!${node('[data-czek-rail] [data-wb-tab="diff"]')} && !!${node('[data-czek-chat-id="'+b+'"]')}`, 'fixtures and failed tests', 65000);
    // Změny a Agenti jsou v pravé liště; nahoře by byly podruhé (uživatel 30. 12. 2026)
    assert.deepEqual(await ev(`[...document.querySelectorAll('header button, header [role=button]')].filter(b=>b.offsetParent).map(b=>(b.getAttribute('aria-label')||b.innerText||'').trim()).filter(t=>/^(Změny|Changes|Agenti|Agents)$/.test(t))`), [], 'žádné druhé tlačítko v horní liště');
    assert.ok(await ev(`[...document.querySelectorAll('[data-czek-rail] button')].every(b=>b.dataset.tip)`), 'každá ikona lišty má popisek');
    await ev(`${draft}.focus();document.execCommand('insertText',false,'Můj rozepsaný úkol')`);
    await click('.cr-fail .cr-go'); await click('.cr-fail .cr-go');
    const before = await ev(draft + '.innerText');
    assert.match(before, /Můj rozepsaný úkol/);
    assert.equal(before.split('npm test').length, 2, 'one repair request');
    await press('KeyK', 'k', 2);
    await until(modal + '.open', 'Ctrl+K');
    await type('.cw-query input', tx('>pin chat', '>pripnout chat'));
    await press('Enter', 'Enter');
    await until(`JSON.parse(localStorage.getItem('czek.pinnedChats')||'[]').includes('${a}')`, 'pin via picker');
    assert.equal(await ev(`${node('[data-czek-chat-id]')}.dataset.czekChatId`), a, 'old pinned chat is first');
    console.log('OK · real Ctrl+K, pin, test repair draft');
    await press('KeyF', 'f', 2);
    await until(ready + ' && !!' + node('.cw-turn'), 'Ctrl+F');
    assert.equal(await ev("document.querySelectorAll('.cw-turn').length"), 2, 'automatic guard grouped');
    assert.ok(!(await ev(node('.cw-body') + ".textContent.includes('before you finish')")));
    await type('.cw-search input', 'pricinu');
    await until(`${node('.cw-count')}.innerText==='1' && ${node('.cw-msg')}.innerText.includes('příčinu')`, 'accent search');
    await click('.cw-body article button.cw-link');
    await until(ready + ' && !!' + node('.cw-line'), 'diff from history');
    assert.equal(await ev("document.querySelectorAll('.cw-patch input').length"), 0, 'code is always text');
    assert.equal(await ev(node('.cw-line[data-kind="+"] .cw-num') + '.innerText'), '11');
    await click('.cw-layout');
    await until('!!' + node('.cw-pair'), 'split diff');
    assert.equal(await ev(node('.cw-pair .cw-line[data-kind="-"] .cw-num') + '.innerText'), '11');
    assert.equal(await ev(node('.cw-pair .cw-line[data-kind="+"] .cw-num') + '.innerText'), '11');
    await capture('split');
    await click('.cw-mark');
    assert.equal(await ev(node('.cw-mark') + ".getAttribute('aria-pressed')"), 'true');
    assert.ok(await ev(`document.querySelector('header').getBoundingClientRect().right >= innerWidth - 3 && ${draft}.getBoundingClientRect().right <= ${node('#czek-workspace')}.getBoundingClientRect().left`), 'chat beside panel, full titlebar');
    await click('.cw-line[data-kind="-"] .cw-num'); await type(note, 'Zachovej validaci.');
    await click('.cw-notes .cw-primary');
    await click('.cw-layout');
    assert.equal(await ev("document.querySelectorAll('.cw-pair').length"), 0);
    await click('.cw-line[data-kind="+"] .cw-num'); await type(note, 'Přidej popisek.');
    await press('Enter', 'Enter', 2);
    await until('!!' + node('.cw-notes [aria-expanded]'), 'Ctrl+Enter saves comment');
    await click('.cw-notes [aria-expanded]');
    await capture('review');
    assert.equal(await ev("document.querySelectorAll('.cw-edit').length"), 2);
    console.log('OK · history, scoped diff, old/new locations, 2 comments');

    await press('KeyK', 'k', 2);
    await until(modal + '.open', 'switch chat');
    await capture('switcher');
    await type('.cw-query input', 'zluty');
    await press('Enter', 'Enter');
    await until(`location.pathname.endsWith('${b}') && document.body.innerText.includes('Jiná odpověď.') && !!${draft}`, 'other chat');
    assert.equal(await ev("document.querySelectorAll('.cw-edit,.cr-tests,.cw-notes button').length"), 0, 'no test or review leak');
    assert.doesNotMatch(await ev(draft + '.innerText'), /Můj rozepsaný/);
    await press('Tab', 'Tab', 2);
    await until(`location.pathname.endsWith('${a}') && !!${draft} && ${draft}.innerText.includes('Můj rozepsaný')`, 'Ctrl+Tab restores draft');
    if (await ev(node('#czek-workspace') + '.hidden')) await click('[data-czek-rail] [data-wb-tab="diff"]');
    await until('!!' + node('.cw-notes .cw-primary'), 'review belongs to first chat');
    await click('.cw-notes .cw-primary');
    const after = await ev(draft + '.innerText');
    assert.ok(after.startsWith(before.trim()), 'append, never replace draft');
    assert.match(after, /src\/form\.js:11.*Zachovej validaci/);
    assert.match(after, /src\/form\.js:11.*Přidej popisek/);
    assert.doesNotMatch(after, /onfocus|oldValue/);
    assert.equal(await ev("document.querySelectorAll('.cw-notes button').length"), 0);
    await until(ready, 'ready before git');
    await scope('git');
    await until(ready + ' && ' + node('.cw-body') + ".textContent.includes('local.txt')", 'real git working tree');
    assert.doesNotMatch(await ev(node('.cw-body') + '.innerText'), /src\/form\.js/);
    await type('.cw-search input', 'working tree');
    await until(node('.cw-count') + ".textContent==='1'", 'line search');
    await capture('git');
    console.log('OK · session isolation, draft handoff, Git vs chat');
    // jeden panel, jeden pruh záložek: co je otevřené, se podruhé jen přepne; Prohlížeč je záložka jako každá jiná a lišta zůstává
    const tabs = () => ev(`JSON.stringify([...document.querySelectorAll('[data-cw-tab]')].map(e=>[e.dataset.cwTab,e.firstChild.getAttribute('aria-selected')==='true']))`).then(JSON.parse), railBtn = n => click(`[data-wb-tab="${n}"]`), on = n => until(`!!document.querySelector('[data-cw-tab="${n}"] [aria-selected=true]')`, 'záložka ' + n);
    await railBtn('git'); await on('git'); await railBtn('files'); await on('files'); await railBtn('browser'); await on('browser'); await until(`document.documentElement.classList.contains('czek-br-open')`, 'Prohlížeč');
    assert.ok(await ev(`(()=>{const d=document.querySelector('[data-czek-br]').getBoundingClientRect(),h=document.querySelector('#czek-workspace .cw-head').getBoundingClientRect(),r=document.querySelector('[data-czek-rail]').getBoundingClientRect();return r.width>30&&Math.abs(d.top-h.bottom)<=1&&d.right<=r.left+1&&d.left>=h.left-1})()`), 'Prohlížeč pod záložkami, vedle lišty');
    await railBtn('git'); await on('git'); assert.equal(await ev(`document.documentElement.classList.contains('czek-br-open')`), false); let now = await tabs(); assert.equal(now.filter(x => x[0] === 'git').length, 1, 'podruhé se otevře ta samá záložka'); assert.deepEqual(now.filter(x => x[1]), [['git', true]]); for (const n of ['files', 'browser', 'diff']) assert.ok(now.some(x => x[0] === n), n);
    await click('[data-cw-tab="files"] .cw-tab'); await on('files'); await click('[data-cw-tab="files"] .cw-tab-x'); await until(`!document.querySelector('[data-cw-tab="files"]')`, 'zavřená záložka'); assert.equal((await tabs()).filter(x => x[1]).length, 1, 'po zavření je vybraná sousední');
    await click('[data-cw-hide]'); assert.equal(await ev(node('#czek-workspace') + '.hidden'), true); await railBtn('diff'); await on('diff'); now = await tabs(); assert.ok(now.some(x => x[0] === 'git') && now.some(x => x[0] === 'browser'), 'schovaný panel si záložky pamatuje');
    assert.ok(await ev(`[...document.querySelectorAll('header [data-czek-br-btn],header [data-czek-fc-btn]')].every(b=>!b.offsetParent)`), 'nahoře nejsou podruhé'); await capture('tabs'); console.log('OK · panel se záložkami');
    const t = await target();
    // A one-shot CDP call detaches immediately and Chromium drops emulation on detach.
    viewport = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      viewport.onopen = () => viewport.send(JSON.stringify({ id: 1, method: 'Emulation.setDeviceMetricsOverride',
        params: { width: 690, height: 610, deviceScaleFactor: 1, mobile: false } }));
      viewport.onmessage = e => { const m = JSON.parse(e.data); if (m.id === 1) m.error ? reject(new Error(m.error.message)) : resolve(); };
      viewport.onerror = reject;
    });
    await until("document.documentElement.hasAttribute('data-cw-compact')", 'small layout');
    assert.ok(await ev(`${node('[data-cw-hide]')}.getBoundingClientRect().right <= innerWidth`), 'close control reachable');
    await capture('compact');
    await click('[data-cw-hide]');
    assert.equal(await ev(node('#czek-workspace') + '.hidden'), true);
    viewport.close(); await until('innerWidth>700', 'desktop restored');
    // slow computer: the scope is not ready yet, the caret is in the message; Escape must close the panel anyway
    await ev(`(()=>{document.querySelector('[data-component="prompt-input"],form [contenteditable=true]').focus();const f=HTMLSelectElement.prototype.focus;HTMLSelectElement.prototype.focus=()=>{};setTimeout(()=>{HTMLSelectElement.prototype.focus=f},9000)})()`);
    await press('KeyR', 'r', 3);
    await until(`!${node('#czek-workspace')}.hidden`, 'Ctrl+Alt+R');
    // OpenCode takes the caret back after a redraw; a click by the user still may leave the panel
    await ev(`document.querySelector('[data-component="prompt-input"],form [contenteditable=true]').focus()`);
    assert.ok(await ev(`${node('#czek-workspace')}.contains(document.activeElement)`), 'the caret stays in the panel');
    await ev(`(()=>{const p=document.querySelector('[data-component="prompt-input"],form [contenteditable=true]');p.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));p.focus()})()`);
    assert.ok(await ev(`!${node('#czek-workspace')}.contains(document.activeElement)`), 'a click moves the caret to the message');
    await ev(`${node('#czek-workspace')}.focus()`);
    await press('Escape', 'Escape');
    await until(node('#czek-workspace') + '.hidden', 'Escape');
    const count = await ev(`fetch('/session/${a}/message?directory='+encodeURIComponent(${JSON.stringify(cwd)})).then(r=>r.json()).then(m=>m.length)`);
    assert.equal(count, 6, 'zero messages sent');
    await press('KeyF', 'f', 2);
    await until(ready + ' && !!' + node('.cw-branch'), 'history before fork');
    await type('.cw-search input', 'pricinu');
    await until(`document.querySelectorAll('.cw-branch').length===1 && ${node('.cw-turn')}.textContent.includes('ceníkem')`, 'first request');
    await click('.cw-branch .cw-link');
    await click('.cw-branch .cw-primary');
    await until(`!location.pathname.endsWith('${a}') && location.pathname.includes('/session/ses')`, 'new chat');
    const copy = await ev(`fetch('/session/'+location.pathname.split('/').pop()+'/message?directory='+encodeURIComponent(${JSON.stringify(cwd)})).then(r=>r.json()).then(m=>m.map(x=>x.parts.filter(p=>p.type==='text').map(p=>p.text)))`);
    assert.equal(copy.length, 4, 'copied first request, assistant and check only');
    assert.match(JSON.stringify(copy), /příčinu/); assert.doesNotMatch(JSON.stringify(copy), /potom/);
    const original = await ev(`fetch('/session/${a}/message?directory='+encodeURIComponent(${JSON.stringify(cwd)})).then(r=>r.json()).then(m=>m.length)`);
    assert.equal(original, 6, 'original history intact');
    await until(`!!${draft} && document.body.innerText.includes('příčinu')`, 'copied chat ready');
    const branch = await ev('location.pathname');
    await press('KeyF', 'f', 2);
    await until(ready + ' && !!' + node('.cw-branch'), 'copy history');
    await click('.cw-branch .cw-link'); await click('.cw-branch .cw-primary');
    await until(`location.pathname !== ${JSON.stringify(branch)} && location.pathname.includes('/session/ses')`, 'fork latest');
    const latest = await ev(`fetch('/session/'+location.pathname.split('/').pop()+'/message?directory='+encodeURIComponent(${JSON.stringify(cwd)})).then(r=>r.json()).then(m=>m.length)`);
    assert.equal(latest, 4, 'last turn copied in full');
    console.log('app-workspace OK · ' + lang + ' · compact, close, zero messages sent');
  } catch (e) {
    console.error(e); process.exitCode = 1;
    if (app) try {
      await capture('failure');
      console.error(await ev(`[location.pathname.slice(-30),${node('#czek-workspace')}?.innerText.slice(0,320),${draft}?.innerText.slice(0,180),document.activeElement?.outerHTML.slice(0,100)]`));
    } catch {}
  } finally {
    viewport?.close();
    if (app) killTree(app);
    rep.catalog?.close(); await wait(1400);
    for (const dir of [rep.base, cwd]) {
      const actual = fs.realpathSync.native(dir);
      if (path.dirname(actual) === tmp && /^(?:zd-replica-|czek-work-)/.test(path.basename(actual))) {
        try { fs.rmSync(actual, { recursive: true, force: true, maxRetries: 5 }); } catch {}
      }
    }
  }
})();
