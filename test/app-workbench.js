'use strict';
// Hidden app, real Git and OpenCode, fake local models and a fresh user profile.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { makeReplica, launch, killTree, freePort } = require('./app-replica');
const { targets, evaluate, page, call, shot } = require('./app-cdp');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const lang = process.env.WORKSPACE_LANG === 'en' ? 'en' : 'cs';
const tmp = fs.realpathSync.native(os.tmpdir());
const root = fs.mkdtempSync(path.join(tmp, 'czek-workbench-'));
const cwd = path.join(root, 'Projekt český');
fs.mkdirSync(cwd);
const rep = makeReplica({ fakeOmni: true, seedCatalog: true, lastCwd: cwd,
  fakeReply: '**fake-ok**\n\n~~~js\nconst result = 42;\n~~~\n\n~~~html\n<section><b>Result</b><script>window.unsafe=true</script></section>\n~~~\n\n<img src="x" onerror="window.unsafe = true"> [ignore](javascript:bad)' });
const { cdpPort: port } = rep;
const oc = ':' + rep.ocPort + '/';
const pathOf = dir => '/' + Buffer.from(dir).toString('base64url') + '/session';
const run = (p, script) => evaluate(port, p, script);
const q = s => 'document.querySelector(' + JSON.stringify(s) + ')';
const click = (p, s) => run(p, q(s) + '.click()');
const until = async (p, js, label, timeout = 35000) => {
  for (const end = Date.now() + timeout; Date.now() < end; await wait(230)) {
    try { if (await run(p, js)) return; } catch {}
  }
  throw new Error('Timed out: ' + label);
};
const capture = async (p, id) => {
  if (process.env.SHOTS) {
    fs.mkdirSync(process.env.SHOTS, { recursive: true });
    await shot(port, p, path.join(process.env.SHOTS, 'native-' + lang + '-' + id + '.png'), 6000)
      .catch(e => console.warn('Capture', id, e.message));
  }
};
const input = '[data-component="prompt-input"][contenteditable="true"],form [contenteditable="true"][aria-label="Prompt"]';

const git = (args, data) => execFileSync('git', args, { cwd, windowsHide: true, input: data, encoding: 'utf8',
  env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(root, 'empty') } }).trim();

(async () => {
  let app, viewport;
  try {
    git(['init', '-q', '-b', 'main']);
    const tree = git(['mktree'], '');
    const head = git(['hash-object', '-t', 'commit', '-w', '--stdin'],
      'tree ' + tree + '\nauthor Test <test@example.invalid> 1000000000 +0000\ncommitter Test <test@example.invalid> 1000000000 +0000\n\nfixture\n');
    git(['update-ref', 'refs/heads/main', head]);
    fs.writeFileSync(path.join(cwd, 'local.txt'), 'pending work');
    const settings = path.join(rep.ud, 'settings.json');
    fs.writeFileSync(settings, JSON.stringify({ ...JSON.parse(fs.readFileSync(settings)), router: 'zdarma',
      wizardDone: true, lang, shareStats: false, ocBuiltinFree: false, proxyPort: freePort(47051) }));
    Object.assign(rep.env, { ZDARMA_SKIP_NET: '1', CZEK_NO_AUTO_UPDATE: '1', CZEK_DCP: '0',
      ZDARMA_BRIDGE_PORT: String(freePort(47061)), CZEK_KEYS_FILE: path.join(rep.base, 'keys.json') });
    app = launch(rep, process.env.APP_EXE || 'none', { log: 'app.log' });
    console.log('replica', rep.base, port);
    await until(oc, '!!' + q('[data-wb-tab="agents"]'), 'native UI', 110000);
    if (await run(oc, 'location.pathname') !== pathOf(cwd)) await run(oc, 'location.href=' + JSON.stringify(pathOf(cwd)));
    await until(oc, '!!' + q(input) + ' && !!' + q('[data-wb-tab="git"]'), 'composer');
    // pracovní složky jsou záložka ve Správě verzí; samostatná ikona vlevo ani nahoře není
    assert.equal(await run(oc, 'document.querySelectorAll("[data-czek-trees],[data-czek-agents]").length'), 0);
    const trees = async () => { await until(oc, q('[data-czek-rail]') + '?.hidden===false', 'lišta'); if (!await run(oc, '!!' + q('[data-cw-tool="git"]'))) await click(oc, '[data-wb-tab="git"]'); await until(oc, '!!' + q('[data-wb-git="trees"]'), 'záložka'); await click(oc, '[data-wb-git="trees"]'); };
    await trees();
    await until(oc, '!!' + q('.ct-tree') + ' && !' + q('[data-czek-trees-view] form') + '.hidden', 'worktrees');
    await capture(oc, 'branches');
    const submit = 'document.querySelector(".ct-fields input").value="feature/native";document.querySelector(".ct-primary").click()';
    await call(await page(port, oc), 'Runtime.evaluate', { expression: submit, userGesture: true });
    await until(oc, 'location.pathname !== ' + JSON.stringify(pathOf(cwd)), 'new worktree');
    const created = fs.readdirSync(root).find(name => name.includes('--feature-native-'));
    assert.ok(created, 'new checkout exists');
    assert.equal(git(['branch','--show-current']), 'main');
    assert.equal(fs.readFileSync(path.join(cwd, 'local.txt'), 'utf8'), 'pending work');
    await trees();
    await until(oc, '!!' + q('.ct-tree:not(:disabled)'), 'original folder');
    await click(oc, '.ct-tree:not(:disabled)');
    await until(oc, 'location.pathname === ' + JSON.stringify(pathOf(cwd)) + ' && !!' + q(input), 'return to original');
    console.log('worktree navigation OK');
    await run(oc, q(input) + '.focus();document.execCommand("insertText",false,"draft 123")');
    const gesture = async js => {
      const r = await call(await page(port, oc), 'Runtime.evaluate', { expression: js, userGesture: true, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const tap = selector => gesture(q(selector) + '.click()');
    const key = async (code, key, modifiers) => {
      const target = await page(port, oc);
      for (const type of ['keyDown', 'keyUp']) await call(target, 'Input.dispatchKeyEvent', {
        type, code, key, modifiers, windowsVirtualKeyCode: key === 'Escape' ? 27 : key.toUpperCase().charCodeAt(0),
      });
    };
    const edit = (selector, value) => run(oc, '((n)=>{n.value=' + JSON.stringify(value) + ';n.dispatchEvent(new Event("input",{bubbles:true}))})(' + q(selector) + ')');
    const see = (s, timeout) => until(oc, '!!' + q(s), s, timeout);
    const open = async name => {
      await tap('[data-wb-tab="' + name + '"]');
      await see('[data-cw-tool="' + name + '"]');
    };
    await tap('[data-wb-tab="agents"]');
    await see('[data-wb-prompt]', 65000);
    await capture(oc, 'agents');
    assert.equal(await run(oc, 'typeof window.__ZDARMA__.openStudio'), 'undefined');
    assert.equal((await targets(port)).filter(t => t.url.includes('/studio/') || t.url.includes('t3code')).length, 0);
    assert.ok(!fs.existsSync(path.join(rep.ud, 'studio')));
    console.log('native panel OK');
    const model = 'zdarma/glm-fake-a';
    const choose = async () => {
      const choices = await run(oc, 'Array.from(document.querySelectorAll("[data-wb-model] option"), o=>o.value)');
      assert.ok(choices.includes(model), 'fake model available: ' + choices.slice(0, 5));
      await run(oc, 'document.querySelectorAll("[data-wb-model]").forEach(n=>{n.value=' + JSON.stringify(model) + ';n.dispatchEvent(new Event("change"))})');
    };
    await tap('[data-wb-use-draft]');
    assert.equal(await run(oc, q('[data-wb-prompt]') + '.value'), 'draft 123');
    assert.ok((await run(oc, q(input) + '.innerText')).includes('draft 123'));
    await edit('[data-wb-prompt]', 'Return the local test marker');
    await tap('[data-wb-add]');
    await choose();
    await capture(oc, 'parallel');
    await tap('[data-wb-start]');
    await until(oc, 'document.querySelectorAll(".wb-comparison .wb-answer").length === 2 && Array.from(document.querySelectorAll(".wb-answer")).every(n=>n.innerText.includes("fake-ok"))', '2 responses', 90000);
    await see('.wb-comparison .wb-snippet pre code');
    assert.equal(await run(oc, q('.wb-comparison .wb-snippet pre code') + '.textContent'), 'const result = 42;');
    assert.equal(await run(oc, 'document.querySelectorAll(".wb-markdown img,.wb-markdown a,.wb-markdown script").length'), 0);
    await tap('[data-wb-page=compare]');
    await see('.wb-comparison .wb-snippet');
    const normalWidth = await run(oc, q('#czek-workspace') + '.clientWidth');
    await tap('[data-cw-zoom]');
    await see('[data-cw-wide] .wb-comparison');
    assert.ok(await run(oc, '((a,b)=>a.top===b.top&&a.right<b.left)(...Array.from(document.querySelectorAll(".wb-comparison .wb-result"),n=>n.getBoundingClientRect()))'));
    await capture(oc, 'wide');
    await tap('[data-cw-zoom]');
    assert.ok(!(await run(oc, '!!' + q('[data-cw-wide]'))));
    assert.equal(await run(oc, q('#czek-workspace') + '.clientWidth'), normalWidth);
    await capture(oc, 'compare');
    assert.ok((await run(oc, q(input) + '.innerText')).includes('draft 123'));
    await tap('.wb-result .wb-outlined');
    await until(oc, q(input) + '.innerText.includes("fake-ok")', 'handoff');
    assert.ok((await run(oc, q(input) + '.innerText')).includes('draft 123'));
    await see('[data-wb-side]'); await tap('[data-wb-side]');
    await see('.wb-reply textarea');
    await tap('.wb-thread [data-wb-render] summary');
    await see('.wb-thread [data-wb-visual] iframe');
    assert.equal(await run(oc, q('.wb-thread [data-wb-visual] iframe') + '.getAttribute("sandbox")'), '');
    assert.equal(await run(oc, q('.wb-thread [data-wb-visual] iframe') + '.srcdoc.includes("<script")'), false);
    await tap('.wb-thread [data-wb-render] summary');
    await tap('.wb-thread .wb-snippet button');
    await until(oc, q(input) + '.innerText.includes("const result = 42;")', 'code to draft');
    await edit('.wb-reply textarea', 'One more local marker');
    await tap('[data-wb-reply]');
    await until(oc, 'document.querySelectorAll(".wb-thread .wb-assistant").length>=2', 'follow-up', 70000);
    await capture(oc, 'side-chat');
    console.log('parallel agents, comparison, draft and side chat OK');
    await open('files');
    await see('[data-wb-file="local.txt"]');
    await tap('[data-wb-file="local.txt"]');
    await see('[data-wb-editor]');
    await edit('[data-wb-editor]', 'pending work\nnew line\n');
    await run(oc, q('[data-wb-editor]') + '.focus()');
    await key('KeyF', 'f', 2);
    await see('.wb form:not([hidden]) [data-wb-match]');
    await edit('[data-wb-match]', 'new line');
    await until(oc, q('[data-wb-editor]') + '.selectionStart === 13', 'search in editor');
    await key('KeyG', 'g', 2);
    await edit('[data-wb-match]', ':1');
    await until(oc, q('[data-wb-editor]') + '.selectionStart === 0', 'go to line in editor');
    await key('Escape', 'Escape', 0);
    await capture(oc, 'files');
    await tap('[data-wb-save]');
    await until(oc, q('[data-wb-save]') + '.disabled', 'save file');
    assert.equal(fs.readFileSync(path.join(cwd, 'local.txt'), 'utf8'), 'pending work\nnew line\n');
    await edit('[data-wb-editor]', 'my draft');
    fs.writeFileSync(path.join(cwd, 'local.txt'), 'different');
    await tap('[data-wb-save]');
    await see('.wb-conflict:not([hidden])');
    assert.equal(fs.readFileSync(path.join(cwd, 'local.txt'), 'utf8'), 'different');
    await capture(oc, 'conflict');
    await open('git');
    await see('[data-wb-git=changes]');
    await tap('[data-wb-git=changes]'); // záložka si pamatuje „Kopie projektu“ z minula
    await see('[data-wb-action=stage]');
    await tap('[data-wb-action=stage]');
    await see('[data-wb-action=unstage]');
    assert.equal(git(['diff','--cached','--name-only']), 'local.txt');
    await capture(oc, 'git');
    await tap('[data-wb-action=unstage]');
    await see('[data-wb-action=stage]');
    assert.equal(git(['diff','--cached','--name-only']), '');
    await tap('[data-wb-git=history]');
    await see('.wb-entry');
    assert.ok((await run(oc, q('.wb') + '.innerText')).includes('fixture'));
    console.log('file editing, disk conflict, stage, unstage and history OK');
    await open('tasks');
    await see('[data-wb-new-task]');
    await tap('[data-wb-new-task]');
    await see('[data-wb-title]');
    await choose();
    await edit('[data-wb-title]', 'Local workflow');
    await edit('[data-wb-step="0"]', 'First step');
    await tap('[data-wb-step-add]');
    await edit('[data-wb-step="1"]', 'Second step');
    await capture(oc, 'workflow');
    await tap('[data-wb-task-save]');
    await see('[data-wb-run]');
    await tap('[data-wb-run]');
    await see('.wb-task .wb-pill[data-state=done]', 90000);
    await capture(oc, 'tasks');
    assert.ok(!fs.readFileSync(path.join(rep.ud, 'workbench', 'tasks.bin')).includes('First step'));
    assert.ok((await run(oc, q(input) + '.innerText')).includes('draft 123'));
    assert.equal((await targets(port)).filter(t => t.url.startsWith('http://127.0.0.1:') && t.type === 'page' && t.url.includes('/session')).length, 1);
    console.log('2-step workflow, encrypted persistence and one native chat window OK');
    const filter = '[data-component="sidebar-nav-desktop"] [data-czek-filter]';
    await see(filter);
    // nabídka otevřená systémem: barvy možností musí jít přečíst v obou motivech (2. 1. 2027: bílá se skoro bílým textem)
    const citelne = await run(oc, `(() => { const root = document.documentElement, was = root.getAttribute('data-color-scheme'), lum = (c) => { const [r, g, b] = c.match(/[\\d.]+/g).map(Number).slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }, out = [];
      for (const m of ['dark', 'light']) { root.setAttribute('data-color-scheme', m); for (const s of document.querySelectorAll('select')) { const o = s.querySelector('option:not(:disabled)'); if (!o) continue; const c = getComputedStyle(o), a = lum(c.color), b = lum(c.backgroundColor), k = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); out.push({ m, s: s.getAttribute('aria-label') || s.className, k: Math.round(k * 10) / 10, solid: !/rgba\\(.*, 0\\)|transparent/.test(c.backgroundColor), scheme: getComputedStyle(s).colorScheme }); } }
      was === null ? root.removeAttribute('data-color-scheme') : root.setAttribute('data-color-scheme', was); return out; })()`);
    assert.ok(citelne.length >= 2 && citelne.every((x) => x.k >= 4.5 && x.solid && x.scheme === x.m), JSON.stringify(citelne)); console.log('nabídky čitelné v obou motivech: ' + citelne.length);
    const filterBy = mode => run(oc, '((n)=>{n.value=' + JSON.stringify(mode) + ';n.dispatchEvent(new Event("change"))})(' + q(filter) + ')');
    await filterBy('projects');
    await see('[data-wb-project]');
    await filterBy('open');
    await see('[data-czek-chat-options]');
    await tap('[data-czek-chat-options]');
    await tap('[data-czek-chat-menu] button:nth-child(3)');
    await see('.wb-thread .wb-assistant');
    assert.ok((await run(oc, q(input) + '.innerText')).includes('draft 123'));
    await tap('[data-czek-chat-options]');
    await tap('[data-czek-chat-menu] button:nth-child(4)');
    await filterBy('unread');
    await see('[data-wb-unread]');
    await filterBy('open');
    await tap('[data-wb-page=new]');
    await see('[data-wb-prompt]');
    await edit('[data-wb-prompt]', 'Independent workspaces');
    await choose();
    await run(oc, 'document.querySelectorAll("[data-wb-mode]").forEach(n=>{n.value="build";n.dispatchEvent(new Event("change"))})');
    assert.equal(await run(oc, q('[data-wb-isolate]') + '.checked'), true);
    assert.equal(await run(oc, q('[data-wb-isolate]') + '.disabled'), true);
    await tap('[data-wb-start]');
    await until(oc, 'document.querySelectorAll(".wb-comparison .wb-answer").length === 2 && Array.from(document.querySelectorAll(".wb-answer")).every(n=>n.innerText.includes("fake-ok"))', '2 isolated responses', 90000);
    assert.equal(fs.readdirSync(root).filter(name => name.includes('--czek-')).length, 2);
    assert.equal(git(['branch','--show-current']), 'main');
    assert.equal(fs.readFileSync(path.join(cwd, 'local.txt'), 'utf8'), 'different');
    await capture(oc, 'isolated');
    for (const name of fs.readdirSync(root).filter(name => name.includes('--czek-'))) {
      fs.writeFileSync(path.join(root, name, 'review.js'), 'export const value = 42;\n');
      fs.writeFileSync(path.join(root, name, 'local.txt'), 'Do not replace an existing edit');
    }
    await tap('[data-wb-review]');
    await see('[data-wb-result="review.js"]');
    await tap('[data-wb-result="review.js"]');
    await see('[data-wb-apply]');
    await until(oc, q('.wb-patch') + '.innerText.includes("export const value")', 'agent file preview');
    await capture(oc, 'review');
    await tap('[data-wb-apply]');
    await wait(600);
    assert.ok(!fs.existsSync(path.join(cwd, 'review.js')), 'hidden confirmation cannot write');
    await tap('.wb-section .wb-row .wb-link');
    await see('[data-wb-result="local.txt"]');
    await tap('[data-wb-result="local.txt"]');
    await see('.wb-transfer');
    assert.equal(await run(oc, '!!' + q('[data-wb-apply]')), false);
    assert.equal(fs.readFileSync(path.join(cwd, 'local.txt'), 'utf8'), 'different');
    await tap('.wb-tabs .wb-link');
    await see('.wb-comparison [data-wb-review]');
    console.log('sidebar, unread, open beside and concurrent isolated checkouts OK');
    const sub = path.join(cwd, 'client');
    fs.mkdirSync(sub);
    git(['-C', sub, 'init', '-q', '-b', 'nested']);
    fs.writeFileSync(path.join(cwd, 't3.json'), JSON.stringify({ scripts: [{ name: 'Local test', command: 'sample', previewUrl: 'http://localhost:3000' }] }));
    await open('project');
    await see('[data-wb-script="Local test"]');
    await see('[data-wb-repo="client"]');
    await capture(oc, 'project');
    await tap('[data-wb-repo="client"]');
    await until(oc, q('[data-wb-branch]') + '?.innerText.includes("nested")', 'nested Git controls');
    assert.ok((await run(oc, q(input) + '.innerText')).includes('draft 123'));
    await open('agents');
    await see('[data-wb-page=new]');
    await tap('[data-wb-page=new]'); // záložka se vrátila na porovnání, odkud Připojení nevede
    await see('[data-wb-page=connections]');
    await tap('[data-wb-page=connections]');
    await see('[data-wb-connect]');
    await capture(oc, 'connections');
    console.log('nested repository, project actions and local ACP connection page OK');
    await key('KeyS', 's', 3);
    await see('[data-wb-stash]');
    await tap('[data-wb-stash]');
    await see('[data-wb-snippet]');
    assert.ok((await run(oc, q('[data-wb-snippet]') + '.value')).includes('draft 123'));
    await edit('[data-wb-snippet]', 'Saved snippet');
    await tap('[data-wb-store]');
    await see('[data-wb-insert]');
    assert.ok(!fs.readFileSync(path.join(rep.ud, 'workbench', 'tasks.bin')).includes('Saved snippet'));
    await tap('[data-wb-insert]');
    await until(oc, q(input) + '.innerText.includes("Saved snippet")', 'saved prompt appended');
    assert.ok((await run(oc, q(input) + '.innerText')).includes('draft 123'));
    await key('KeyE', 'e', 3);
    await see('[data-cw-tool=files]');
    await key('KeyG', 'g', 3);
    await see('[data-cw-tool=git]');
    await key('KeyT', 't', 3);
    await see('[data-cw-tool=tasks]');
    await key('KeyP', 'p', 3);
    await see('[data-cw-tool=project]');
    console.log('prompt stash, append and project shortcuts OK');
    await open('device');
    await see('.wb-empty');
    assert.equal(await run(oc, '!!' + q('[data-wb-share]')), false);
    await open('agents'); await see('[data-wb-page=new]'); await tap('[data-wb-page=new]');
    await see('[data-wb-prompt]');
    viewport = new WebSocket((await page(port, oc)).webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      viewport.onopen = () => viewport.send(JSON.stringify({ id: 1, method: 'Emulation.setDeviceMetricsOverride',
        params: { width: 410, height: 710, deviceScaleFactor: 1, mobile: false } }));
      viewport.onmessage = e => { const m = JSON.parse(e.data); if (m.id === 1) m.error ? reject(new Error(m.error.message)) : resolve(); };
      viewport.onerror = reject;
    });
    await until(oc, 'document.documentElement.hasAttribute("data-cw-compact")', 'small layout');
    assert.equal(await run(oc, q('.wb-body') + '.scrollWidth <= ' + q('.wb-body') + '.clientWidth + 2'), true, 'agents fit in compact mode');
    await capture(oc, 'compact');
    viewport.close();
    console.log('companion inactive and compact panel OK');
    const copies = path.join(rep.ud, 'workbench', 'drafts');
    const backup = fs.readdirSync(copies).find(n => n.endsWith('.bin'));
    assert.ok(backup && !fs.readFileSync(path.join(copies, backup)).includes('my draft'));
    await run(oc, 'window.__beforeRecovery=true;location.reload()').catch(() => {});
    await until(oc, '!window.__beforeRecovery && !!' + q('[data-wb-tab=files]'), 'reloaded app', 75000);
    await open('files');
    await see('.wb-conflict:not([hidden])');
    assert.equal(await run(oc, q('[data-wb-editor]') + '.value'), 'my draft');
    assert.equal(fs.readFileSync(path.join(cwd, 'local.txt'), 'utf8'), 'different');
    await tap('.wb-conflict .wb-row button:last-child');
    await tap('[data-wb-save]');
    await until(oc, q('[data-wb-save]') + '.disabled', 'save recovered draft');
    assert.equal(fs.readFileSync(path.join(cwd, 'local.txt'), 'utf8'), 'my draft');
    const drafts = await run(oc, 'window.__ZDARMA__.project("drafts",{dir:' + JSON.stringify(cwd) + '}).then(r=>r.items.length)');
    assert.equal(drafts, 0);
    await tap('[data-wb-new-file]');
    await see('[data-wb-newpath]');
    await edit('[data-wb-newpath]', 'src/test file.js');
    await tap('[data-wb-create]');
    await see('[data-wb-editor][aria-label="src/test file.js"]');
    await edit('[data-wb-editor]', 'const added = true;\n');
    await tap('[data-wb-save]');
    await until(oc, q('[data-wb-save]') + '.disabled', 'save new file');
    assert.equal(fs.readFileSync(path.join(cwd, 'src', 'test file.js'), 'utf8'), 'const added = true;\n');
    await tap('[data-wb-new-file]');
    await edit('[data-wb-newpath]', 'src/index.html');
    await tap('[data-wb-create]');
    await see('[data-wb-preview]');
    const url = rep.catalog.url + '/preview-must-not-fetch';
    const html = '<style>h2{color:#efb536}body{font-family:system-ui}</style><h2>Preview 1</h2>' +
      '<svg viewBox="0 0 220 70"><rect x="4" y="12" width="188" height="12" rx="3" fill="#efb536"/></svg>' +
      '<base href="' + url + '"><script>window.unsafe=true</script><img src="' + url + '" onerror="alert(1)"><iframe src="' + url + '"></iframe>';
    const other = rep.catalog.calls.other;
    await edit('[data-wb-editor]', html);
    await tap('[data-wb-preview]');
    await see('.wb-codearea iframe');
    const frame = q('.wb-codearea iframe');
    const source = await run(oc, frame + '.srcdoc');
    assert.ok(source.includes('Preview 1') && source.includes('viewBox') && !source.includes(url));
    assert.ok(!/<(?:base|script|iframe)\b|onerror=/.test(source));
    assert.equal(await run(oc, frame + '.getAttribute("sandbox")'), '');
    await edit('[data-wb-editor]', html.replace('Preview 1', 'Preview 2'));
    await until(oc, frame + '?.srcdoc.includes("Preview 2")', 'live static preview');
    await wait(350);
    assert.equal(rep.catalog.calls.other, other, 'rendered without a request');
    assert.equal(fs.readFileSync(path.join(cwd, 'src', 'index.html'), 'utf8'), '');
    await capture(oc, 'render');
    await tap('[data-wb-preview]');
    await open('git');
    await see('[data-wb-branch]');
    await tap('[data-wb-branch]');
    await see('.wb-list .wb-item');
    await tap('.wb-section > button.wb-link');
    await see('[data-wb-clone]');
    assert.ok(!(await run(oc, q('[data-wb-clone]') + '.disabled')));
    console.log('encrypted draft recovery, conflict after reload and explicit save OK');
    const first = await run(oc, 'window.__ZDARMA__.project("jobs",{dir:' + JSON.stringify(cwd) +
      '}).then(r=>r.jobs.find(j=>j.dir===' + JSON.stringify(cwd) + '&&!j.workflow)?.id)');
    assert.ok(first);
    await run(oc, 'location.href=' + JSON.stringify(pathOf(cwd) + '/' + first)).catch(() => {});
    await see('[data-component="markdown"] [data-wb-render] summary', 50000);
    await tap('[data-component="markdown"] [data-wb-render] summary');
    await see('[data-component="markdown"] [data-wb-visual] iframe');
    assert.equal(await run(oc, q('[data-component="markdown"] [data-wb-visual] iframe') + '.srcdoc.includes("<script")'), false);
    await capture(oc, 'in-chat');
    console.log('static previews in the main chat, agent panel and editor OK');
  } catch (e) {
    console.error(e); process.exitCode = 1;
    const pages = await targets(port);
    console.error(pages.filter(t => t.type === 'page').map(t => t.url.split(/[?#]/)[0].slice(-95)));
    for (const p of [oc]) try {
      console.error(p, await run(p, 'document.body.innerText.slice(0,440)'));
      await capture(p, 'error');
    } catch {}
    if (process.env.CZEK_WORKBENCH_DEBUG) await wait(180000);
  } finally {
    viewport?.close();
    if (app) killTree(app);
    rep.catalog?.close(); await wait(1600);
    for (const dir of [rep.base, root]) {
      const actual = fs.realpathSync.native(dir);
      if (path.dirname(actual) === tmp && /^(?:zd-replica-|czek-workbench-)/.test(path.basename(actual)))
        try { fs.rmSync(actual, { recursive: true, force: true, maxRetries: 5 }); } catch {}
    }
  }
})();
