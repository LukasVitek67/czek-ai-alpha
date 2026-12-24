'use strict';
// Prohlížeč czek-ai z dané kopie zdrojáků (skrytý Electron) přes HTTP, stejně jako ho agent vidí v appce (/czek/browser/<akce>).
//   electron test/bench-real/desk-host.cjs <kopie czek-ai>   → vypíše „HOST <adresa>“; ukončí se akcí „konec“ nebo s koncem rodiče
const { app } = require('electron'); const http = require('http'); const fs = require('fs'); const os = require('os'); const path = require('path');
const root = path.resolve(process.argv[2]); const ud = process.env.DESK_UD || fs.mkdtempSync(path.join(os.tmpdir(), 'czek-deskhost-')); fs.mkdirSync(ud, { recursive: true }); app.setPath('userData', ud);
app.whenReady().then(() => {
  const ctl = require(path.join(root, 'src/browserMain')).initBrowser({ settings: () => ({}), log: () => {}, ocWin: () => null });
  const srv = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', async () => { let o; if (req.url.endsWith('/konec')) { res.end('{}'); return end(); } try { o = await ctl.call(req.url.split('/').pop(), JSON.parse(b || '{}')); } catch (e) { o = { error: e.message }; } res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); }); });
  srv.listen(0, '127.0.0.1', () => console.log(`HOST http://127.0.0.1:${srv.address().port}/czek/browser`));
  const end = () => { ctl.closeApp?.(); ctl.destroy(); setTimeout(() => { try { fs.rmSync(ud, { recursive: true, force: true }); } catch {} app.exit(0); }, 700); };
  const pid = process.ppid; setInterval(() => { try { process.kill(pid, 0); } catch { end(); } }, 2000);
});
