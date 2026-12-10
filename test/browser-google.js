'use strict';
// Google přihlášení v panelu prohlížeče → systémový prohlížeč (src/browserMain.js). Skrytý Electron, místní stránka,
// openExternal je jen zapisovač (nic se neotevře), na Google nejde žádný požadavek.
// Spuštění: npx electron test/browser-google.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { app, BrowserWindow, ipcMain } = require('electron');
const { initBrowser, isGoogleLogin } = require('../src/browserMain');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'czek-google-')));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const G = 'https://accounts.google.com/v3/signin/identifier?x=1';

app.whenReady().then(async () => {
  assert.ok(isGoogleLogin(G) && isGoogleLogin('https://accounts.google.com/o/oauth2/v2/auth?client_id=a'));
  assert.ok(!isGoogleLogin('https://www.google.com/search?q=x') && !isGoogleLogin('https://evil.test/?u=https://accounts.google.com/signin'));
  const srv = http.createServer((req, res) => {
    if (req.url === '/redir') { res.writeHead(302, { location: G }); return res.end(); }
    res.setHeader('content-type', 'text/html');
    res.end(`<a id="a" href="${G}">Google</a>`);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}/`;
  const win = new BrowserWindow({ show: false, width: 900, height: 700 });
  const opened = [];
  let clip = 'neni to odkaz';
  const br = initBrowser({ settings: () => ({}), ocWin: () => win, openExternal: (u) => opened.push(u), readClipboard: () => clip });
  const sent = []; const send = win.webContents.send.bind(win.webContents);
  win.webContents.send = (ch, ...a) => { sent.push(ch); return send(ch, ...a); };
  let paste; // handler „Vložit odkaz“
  paste = () => ipcMain._invokeHandlers.get('br:paste')({ sender: win.webContents });
  const s = await br.ensure();
  ipcMain.emit('br:rect', { sender: win.webContents }, { open: true, x: 0, y: 0, w: 600, h: 600 });
  await s.wc.loadURL(base);

  await s.wc.executeJavaScript('document.getElementById("a").click()', true);
  await sleep(1000);
  assert.deepStrictEqual(opened, [base], 'klik na Google → původní stránka v systémovém prohlížeči');
  assert.strictEqual(s.wc.getURL(), base, 'panel zůstal na stránce');

  await sleep(10000); // pojistka: nejvýš jedno otevření za 10 s
  await s.wc.executeJavaScript('window.open(document.getElementById("a").href); 1', true);
  await sleep(1000);
  assert.strictEqual(opened.length, 2, 'vyskakovací okno Googlu → také ven');
  assert.strictEqual(s.wc.getURL(), base);

  await sleep(10000);
  await s.wc.loadURL(base + 'redir').catch(() => {});
  await sleep(1000);
  assert.strictEqual(opened.length, 3, 'přesměrování serveru na Google → také ven');
  assert.ok(!/accounts\.google/.test(s.wc.getURL()));

  // Framer: Google tlačítko spustí přihlášení účtu, systémový prohlížeč se stránkou loginu se neotvírá (falešný framer.com, bez sítě)
  s.wc.session.protocol.handle('https', () => new Response(`<a id="a" href="${G}">Google</a>`, { headers: { 'content-type': 'text/html' } }));
  await sleep(10000);
  await s.wc.loadURL('https://framer.com/login/');
  await s.wc.executeJavaScript('document.getElementById("a").click()', true);
  await sleep(1000);
  assert.ok(sent.includes('br:framer-login'), 'Framer → přihlášení účtu');
  assert.strictEqual(opened.length, 3, 'stránka loginu se ven neotvírá');

  assert.strictEqual(await paste(), false, 've schránce není odkaz');
  clip = '  https://framer.com/magic?token=abc  ';
  assert.strictEqual(await paste(), true);
  await sleep(1000);
  assert.strictEqual(s.wc.getURL(), 'https://framer.com/magic?token=abc', 'odkaz z e-mailu otevřen v panelu');

  console.log('browser-google OK (klik, popup, přesměrování → systémový prohlížeč; Framer → přihlášení účtu; vložení odkazu)', opened);
  br.destroy(); srv.close(); app.exit(0);
}).catch((e) => { console.error('browser-google FAILED:', e.message); app.exit(1); });
