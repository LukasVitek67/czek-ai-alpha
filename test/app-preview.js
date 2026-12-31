// Real browser dock, temporary profile and loopback-only responsive site. No external page or provider.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), http = require('node:http'), os = require('node:os'), path = require('node:path');
const { makeReplica, launch, killTree } = require('./app-replica');
const { page, evaluate, call, click, shot } = require('./app-cdp');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  const tmp = fs.realpathSync.native(os.tmpdir()), cwd = fs.mkdtempSync(path.join(tmp, 'czek-preview-'));
  const server = http.createServer((_req, res) => {
    res.setHeader('content-type', 'text/html');
    res.end(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
      <style>body{margin:0;padding:24px;background:#325052;color:white;font:18px system-ui}button{width:180px;height:60px;background:#f8dbbd;border:none;border-radius:12px}
      @media(max-width:420px){body{background:#713442}}</style>
      <button id="review" aria-label="Private label" onclick="window.clicked=true">Private button copy</button>
      <h1>Small screens</h1><p id="dim"></p><input type="password" value="private-value">
      <script>onresize=()=>document.getElementById('dim').textContent=innerWidth+' / '+innerHeight;onresize()</script>`);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = 'http://127.0.0.1:' + server.address().port + '/?demo=private-query';
  const rep = makeReplica({ fakeOmni: true, seedCatalog: true, lastCwd: cwd });
  const settings = path.join(rep.ud, 'settings.json');
  fs.writeFileSync(settings, JSON.stringify({ ...JSON.parse(fs.readFileSync(settings, 'utf8')), router: 'zdarma', wizardDone: true, lang: 'en' }));
  Object.assign(rep.env, { CZEK_BROWSER_PANEL: '1', ZDARMA_SKIP_NET: '1', CZEK_NO_AUTO_UPDATE: '1', CZEK_DCP: '0' });
  const app = launch(rep, process.env.APP_EXE || 'none');
  const port = rep.cdpPort, url = String(rep.ocPort);
  const ev = expr => evaluate(port, url, expr);
  const site = expr => evaluate(port, address, expr);
  const act = selector => click(port, url, selector);
  const until = async (fn, name, ms = 15000) => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(150)) {
      try { if (await fn()) return; } catch {}
    }
    throw new Error('Timed out: ' + name);
  };
  const save = async name => {
    if (process.env.SHOTS) await shot(port, url, path.join(process.env.SHOTS, 'preview-' + name + '.png'));
  };
  const mode = id => ev(`(()=>{const e=document.querySelector('.br-size');e.value='${id}';e.dispatchEvent(new Event('change'))})()`);
  const dim = (w, h) => until(() => site(`innerWidth===${w} && innerHeight===${h}`), w + ' x ' + h);
  try {
    await until(() => ev("!!document.querySelector('[data-wb-tab=browser]') && !!document.querySelector('[data-component=prompt-input]')"), 'OpenCode', 100000);
    await act('[data-wb-tab="browser"]');
    await until(() => ev("document.documentElement.classList.contains('czek-br-open')"), 'browser');
    await ev(`(()=>{const e=document.querySelector('.br-url');e.focus();e.value=${JSON.stringify(address)};e.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))})()`);
    await until(() => site("!!document.querySelector('#review')"), 'local page', 35000);
    const original = await site('innerWidth');
    await mode('phone'); await dim(390, 844);
    assert.equal(await site('getComputedStyle(document.body).backgroundColor'), 'rgb(113, 52, 66)');
    if (process.env.SHOTS) {
      await wait(300);
      await shot(port, address, path.join(process.env.SHOTS, 'preview-phone-page.png'));
    }
    await save('phone');
    await act('.br-tools button'); await dim(844, 390);
    await mode('tablet'); await dim(768, 1024);
    await mode('desktop'); await dim(1440, 900);
    await mode(''); await until(() => site('innerWidth===' + original), 'original width');
    console.log('OK · real phone, rotated, tablet, desktop and fit');
    await until(() => ev("!document.querySelector('.br-pick').disabled"), 'pick ready');
    await act('.br-pick');
    await wait(350);
    const t = await page(port, address);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      await call(t, 'Input.dispatchMouseEvent', { type, x: 70, y: 55, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
      await wait(100);
    }
    await until(() => ev("!document.querySelector('.br-ref').hidden"), 'inspect local element', 6000);
    assert.equal(await site('!!window.clicked'), false, 'selection must not activate local button');
    const ref = await ev("document.querySelector('.br-ref span').textContent");
    assert.match(ref, /button#review/); assert.doesNotMatch(ref, /private/i);
    await save('element');
    await act('.br-ref button');
    const text = await ev("document.querySelector('[data-component=prompt-input]').innerText");
    assert.match(text, /button#review/); assert.doesNotMatch(text, /private/i);
    await mode('phone'); await dim(390, 844);
    await act('[data-cw-tab="browser"] .cw-tab-x');
    await until(() => ev("!document.documentElement.classList.contains('czek-br-open')"), 'closed');
    await dim(1280, 800);
    console.log('app-preview OK · picker, no page activation, minimal draft, hidden viewport restored');
  } catch (e) {
    console.error(e); process.exitCode = 1;
    try {
      console.error(await ev("document.querySelector('[data-czek-br]').innerText.slice(0,300)"));
      console.error(await site('[innerWidth,innerHeight,!!window.clicked]'));
      await save('failure');
    } catch {}
  } finally {
    killTree(app); server.closeAllConnections(); server.close(); rep.catalog?.close(); await wait(1200);
    for (const dir of [rep.base, cwd]) {
      const actual = fs.realpathSync.native(dir);
      if (path.dirname(actual) === tmp && /^(?:zd-replica-|czek-preview-)/.test(path.basename(actual))) {
        try { fs.rmSync(actual, { recursive: true, force: true, maxRetries: 5 }); } catch {}
      }
    }
  }
})();
