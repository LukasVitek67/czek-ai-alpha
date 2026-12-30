'use strict';
// Hidden Electron + real OpenCode, Git and optional official CLI archive (CZEK_STUDIO_ARCHIVE).
// A fresh replica, disabled real providers, offline archive verification. No global T3 installation or account.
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
const root = fs.mkdtempSync(path.join(tmp, 'czek-studio-'));
const cwd = path.join(root, 'Projekt český');
fs.mkdirSync(cwd);
const rep = makeReplica({ fakeOmni: true, seedCatalog: true, lastCwd: cwd });
const { cdpPort: port } = rep;
const oc = ':' + rep.ocPort + '/', toolbar = '/studio/index.html';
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
    await shot(port, p, path.join(process.env.SHOTS, 'studio-' + lang + '-' + id + '.png'), 6000)
      .catch(e => console.warn('Capture', id, e.message));
  }
};
const input = '[data-component="prompt-input"][contenteditable="true"],form [contenteditable="true"][aria-label="Prompt"]';
const editor = '[data-chat-composer-main-surface] [contenteditable="true"],[data-testid="composer-editor"]';
const git = (args, data) => execFileSync('git', args, { cwd, windowsHide: true, input: data, encoding: 'utf8',
  env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(root, 'empty') } }).trim();

(async () => {
  let app, client;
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
    await until(oc, '!!' + q('[data-czek-studio]'), 'native UI', 110000);
    if (await run(oc, 'location.pathname') !== pathOf(cwd)) await run(oc, 'location.href=' + JSON.stringify(pathOf(cwd)));
    await until(oc, '!!' + q(input) + ' && !!' + q('[data-czek-trees]'), 'composer');
    await click(oc, '[data-czek-trees]');
    await until(oc, '!!' + q('.ct-tree') + ' && !' + q('[data-czek-workspace=trees] form') + '.hidden', 'worktrees');
    await capture(oc, 'branches');
    const submit = 'document.querySelector(".ct-fields input").value="feature/studio";document.querySelector(".ct-primary").click()';
    await call(await page(port, oc), 'Runtime.evaluate', { expression: submit, userGesture: true });
    await until(oc, 'location.pathname !== ' + JSON.stringify(pathOf(cwd)) + ' && !' + q('[data-czek-workspace=trees]') + '.open', 'new worktree');
    const created = fs.readdirSync(root).find(name => name.includes('--feature-studio-'));
    assert.ok(created, 'new checkout exists');
    assert.equal(git(['branch','--show-current']), 'main');
    assert.equal(fs.readFileSync(path.join(cwd, 'local.txt'), 'utf8'), 'pending work');
    await click(oc, '[data-czek-trees]');
    await until(oc, '!!' + q('.ct-tree:not(:disabled)'), 'original folder');
    await click(oc, '.ct-tree:not(:disabled)');
    await until(oc, 'location.pathname === ' + JSON.stringify(pathOf(cwd)) + ' && !!' + q(input), 'return to original');
    console.log('worktree navigation OK');
    await run(oc, q(input) + '.focus();document.execCommand("insertText",false,"draft 123")');
    await click(oc, '[data-czek-studio]');
    await until(toolbar, '!!' + q('#file') + ' && !' + q('#file') + '.hidden', 'opt-in');
    await wait(350);
    await capture(toolbar, 'offer');
    assert.equal(await run(toolbar,'document.documentElement.lang'), lang);
    assert.ok(!fs.existsSync(path.join(rep.ud, 'studio', 'profile')));
    if (!process.env.CZEK_STUDIO_ARCHIVE) { console.log('Studio opt-in OK. Set CZEK_STUDIO_ARCHIVE for server tests.'); return; }
    await click(toolbar, '#file');
    await until(toolbar, '!document.querySelector("nav").hidden || !document.querySelector("#retry").hidden', 'server', 155000);
    assert.equal(await run(toolbar, 'document.querySelector("nav").hidden'), false, await run(toolbar, 'document.querySelector("#message").innerText'));
    const home = path.join(rep.ud, 'studio', 'profile');
    client = '127.0.0.1:' + fs.readFileSync(path.join(home,'client-port'),'utf8') + '/';
    console.log('server', client);
    await until(client, '!!' + q(editor), 'Studio composer', 55000);
    await capture(client, 'client');
    assert.equal(await run(client, 'typeof window.__ZDARMA__ + ":" + typeof window.studio + ":" + typeof require'), 'undefined:undefined:undefined');
    assert.equal(await run(client, 'document.cookie.includes("t3_session_")'), false);
    const state = await run(client, 'Promise.all(["/api/projects","/api/orchestration/shell"].map(p=>fetch(p,{headers:{"x-t3-orchestration-protocol":"2"}}).then(r=>r.json())))');
    assert.equal(state[0].projects[0].workspaceRoot, cwd);
    assert.equal(state[1].threads[0].runtimeMode, 'approval-required');
    assert.equal(state[1].threads[0].modelSelection.instanceId, 'opencode');
    assert.equal(state[1].threads[0].modelSelection.model, 'zdarma/max');
    await until(client, '!document.querySelector("button[aria-label*=Unavailable]") && document.body.innerText.includes("Max")', 'live OpenCode catalog');
    assert.equal(await run(oc, q(input) + '.innerText.trim()'), 'draft 123');
    console.log('auth, project, permissions, isolation OK');
    await click(toolbar, '#transfer');
    await until(toolbar, '!document.querySelector("#excerpt").disabled && !document.querySelector("#handoff").hidden', 'handoff');
    await run(toolbar, 'const f=document.querySelector("#excerpt");f.value="transfer 123";f.dispatchEvent(new Event("input"))');
    await click(toolbar, '#insert');
    await until(client, q(editor) + '.innerText.includes("transfer 123")', 'Studio draft');
    await click(toolbar, '#transfer');
    await click(toolbar, '#toChat');
    await until(toolbar, '!document.querySelector("#excerpt").disabled', 'reverse handoff');
    await run(toolbar, 'document.querySelector("#excerpt").value="reply 123";document.querySelector("#excerpt").dispatchEvent(new Event("input"))');
    await click(toolbar, '#insert');
    await until(oc, q(input) + '.innerText.includes("reply 123")', 'chat draft');
    assert.match(await run(oc, q(input) + '.innerText'), /draft 123[\s\S]+reply 123/);
    await click(oc, '[data-czek-search]');
    await until(oc, 'document.querySelector("#czek-quick-list").innerText.includes("New thread")', 'shared switcher');
    await capture(oc, 'switcher');
    await run(oc, '[...document.querySelectorAll("#czek-quick-list [role=option]")].find(b=>b.innerText.includes("New thread")).click()');
    await until(client, q(editor) + '.innerText.includes("transfer 123")', 'return to Studio');
    console.log('two-way handoff, drafts and unified switcher OK');
    // Choose the local fake provider explicitly. Never send to an ambient OpenCode/Zen account.
    await wait(800);
    await click(client, 'button[aria-label^="Max ·"]');
    await until(client, '[...document.querySelectorAll("[role=option]")].some(b=>b.innerText.startsWith("GLM Fake A") && b.innerText.includes("Fake local"))', 'local model');
    await run(client, '[...document.querySelectorAll("[role=option]")].find(b=>b.innerText.startsWith("GLM Fake A") && b.innerText.includes("Fake local")).click()');
    await until(client, 'fetch("/api/orchestration/shell",{headers:{"x-t3-orchestration-protocol":"2"}}).then(r=>r.json()).then(b=>b.threads[0]?.modelSelection.model==="zdarma/glm-fake-a")', 'mock model saved');
    await run(client, 'document.querySelector(\'[data-chat-provider-model-picker="true"][aria-expanded="true"]\')?.click()');
    await until(client, '!!document.querySelector(\'[data-chat-provider-model-picker="true"][aria-expanded="false"][aria-label*="GLM Fake A"]\') && ![...document.querySelectorAll("[role=dialog]")].some(d=>!d.closest("[aria-hidden=true],[inert]")&&d.checkVisibility({visibilityProperty:true,opacityProperty:true}))', 'validated mock model');
    const last = await run(client, 'fetch("/api/orchestration/shell",{headers:{"x-t3-orchestration-protocol":"2"}}).then(r=>r.json()).then(b=>b.threads[0])');
    assert.equal(last.modelSelection.model, 'zdarma/glm-fake-a');
    assert.equal(last.latestRunId, null);
    await click(client, 'button[aria-label="Submit message"],button[aria-label="Send message"]');
    await until(client, 'document.body.innerText.includes("fake-ok")', 'answer through czek-ai', 75000);
    assert.ok(rep.catalog.calls.chat > 0);
    await click(toolbar, '#transfer');
    await click(toolbar, '#toChat');
    await until(toolbar, 'document.querySelector("#excerpt").value.includes("fake-ok")', 'recent messages');
    assert.ok((await run(toolbar, 'document.querySelector("#excerpt").value')).includes('transfer 123'));
    await click(toolbar, '#dismiss');
    console.log('real Studio → OpenCode → mock completion → Studio → handoff OK');
    for (const route of ['providers','scheduled-tasks','workflows','pull-requests','access']) {
      await click(toolbar, '[data-route="' + route + '"]');
      await until(client, 'location.pathname.endsWith("/' + route + '") && document.body.innerText.trim().length>20', route);
      console.log('route OK', route);
    }
    await run(oc, 'setTimeout(()=>window.close(),100);true');
    for (let i = 0; i < 80 && app.exitCode === null; i++) await wait(200);
    assert.equal(app.exitCode, 0, 'clean app exit');
    await assert.rejects(fetch('http://' + client, { signal: AbortSignal.timeout(1800) }));
    app = null;
    console.log('app-studio OK', lang);
  } catch (e) {
    console.error(e); process.exitCode = 1;
    const pages = await targets(port);
    console.error(pages.filter(t => t.type === 'page').map(t => t.url.split(/[?#]/)[0].slice(-95)));
    for (const p of [oc, toolbar, client].filter(Boolean)) try {
      console.error(p, await run(p, 'document.body.innerText.slice(0,440)'));
      await capture(p, 'error-' + (p === oc ? 'native' : p === toolbar ? 'toolbar' : 'client'));
    } catch {}
    if (process.env.CZEK_STUDIO_DEBUG) await wait(180000);
  } finally {
    if (app) killTree(app);
    rep.catalog?.close(); await wait(1600);
    for (const dir of [rep.base, root]) {
      const actual = fs.realpathSync.native(dir);
      if (path.dirname(actual) === tmp && /^(?:zd-replica-|czek-studio-)/.test(path.basename(actual)))
        try { fs.rmSync(actual, { recursive: true, force: true, maxRetries: 5 }); } catch {}
    }
  }
})();
