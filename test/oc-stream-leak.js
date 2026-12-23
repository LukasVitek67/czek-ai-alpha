// Okno OpenCode se nezasekne po opakovaném načtení (src/ocFetch.js). Stránka dělá totéž co OpenCode: proud událostí,
// dotazy bez odpovědi, které po chybě hned opakuje, a nedočtená velká odpověď; nová stránka přijde až po 300 ms.
// Kontroluje i to, že odeslaná zpráva (POST) při odchodu doběhne a že po stažení souboru stránka žije dál.
// Srovnání se starým chováním: PRED=1 → 2. načtení zamrzne. Skryté okno, dočasný profil, místní server.
const path = require('path');
if (!process.versions.electron) {
  const fs = require('fs'), os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-streamleak-'));
  const env = { ...process.env, LEAK_DIR: dir }; delete env.ELECTRON_RUN_AS_NODE;
  const r = require('child_process').spawnSync(require('electron'), [__filename], { env, encoding: 'utf8', timeout: 60000 });
  process.stdout.write(r.stdout.split('\n').filter((l) => l.startsWith('oc-stream-leak')).join('\n') + '\n');
  if (r.status !== 0) process.stderr.write(r.stderr.slice(-1500));
  process.exit(r.status ?? 1);
}
const { app, BrowserWindow, session } = require('electron');
const http = require('http');
const { ocFetch, dropOnLeave } = require('../src/ocFetch');
app.setPath('userData', process.env.LEAK_DIR);
app.on('window-all-closed', () => {});
const live = { event: 0, slow: 0, big: 0 };
const BIG = Buffer.alloc(24 * 1024 * 1024, 120);
let posted = 0, postCut = 0;
const PAGE = `<script src="/assets/a.js"></script><script>
window.n=0;
const ask=(u)=>fetch(u).catch(()=>setTimeout(ask,20,u));
const events=()=>fetch("/event").then(async(x)=>{const d=x.body.getReader();for(;;){if((await d.read()).done)break;n++}}).catch(()=>{}).then(()=>setTimeout(events,20));
events();for(let i=0;i<4;i++)ask("/slow?"+i);fetch("/big").then((r)=>{window.big=r}).catch(()=>{});
</script>`;
const srv = http.createServer((q, r) => {
  const kind = q.url.slice(1).split('?')[0];
  if (kind === 'post') { let done = false; q.resume(); setTimeout(() => { done = true; posted++; r.end('ok'); }, 700); r.on('close', () => { if (!done) postCut++; }); return; }
  if (kind === 'assets/a.js') { r.writeHead(200, { 'content-type': 'text/javascript' }); r.end('window.asset=1'); return; }
  if (kind === 'nic') { r.writeHead(204); r.end(); return; }
  if (!(kind in live)) { setTimeout(() => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(PAGE); }, 300); return; }
  live[kind]++;
  let t;
  if (kind === 'event') { r.writeHead(200, { 'content-type': 'text/event-stream' }); r.write('data: x\n\n'); t = setInterval(() => r.write('data: x\n\n'), 50); }
  if (kind === 'big') { r.writeHead(200, { 'content-type': 'application/json' }); r.end(BIG); }
  r.on('close', () => { live[kind]--; clearInterval(t); }); // /slow neodpoví nikdy
});
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
app.whenReady().then(() => srv.listen(0, '127.0.0.1', async () => {
  const ses = session.fromPartition('leak');
  ses.protocol.handle('http', (req) => (process.env.PRED ? ses.fetch(req, { bypassCustomProtocolHandlers: true }) : ocFetch(ses, req)));
  const w = new BrowserWindow({ show: false, webPreferences: { session: ses } });
  if (!process.env.PRED) dropOnLeave(w.webContents);
  const root = `http://127.0.0.1:${srv.address().port}/`;
  const js = (s) => Promise.race([w.webContents.executeJavaScript(s).catch((e) => e.message), wait(1500).then(() => 'bez odpovědi')]);
  let fail = '', worst = 0;
  for (let i = 1; i <= 10 && !fail; i++) {
    const t = Date.now();
    const ok = await Promise.race([w.loadURL(root + '?' + i).then(() => true, (e) => e.message), wait(4000)]);
    if (ok !== true || (await js('window.asset')) !== 1) { fail = `${i}. načtení zamrzlo (${ok || 'nic do 4 s'}), visí ${JSON.stringify(live)}`; break; }
    worst = Math.max(worst, Date.now() - t);
    await wait(150);
    if (i === 5) await js('void fetch("/post",{method:"POST",body:"zpráva"}); 1').then(() => wait(100)); // hned potom další načtení
  }
  if (!fail && (posted !== 1 || postCut)) { await wait(800); if (posted !== 1 || postCut) fail = `odeslaná zpráva se přerušila (${posted}/${postCut})`; }
  if (!fail) { // odchod, který se nekonal (204, stažení souboru): stránka zůstává a události chodí dál
    await js('location.href="/nic";1'); await wait(700);
    const a = await js('window.n'); await wait(500); const b = await js('window.n');
    if (!(b > a)) fail = `po zrušeném odchodu nechodí události (${a} → ${b})`;
  }
  console.log(fail ? 'oc-stream-leak FAILED: ' + fail : `oc-stream-leak OK (10 načtení, nejdelší ${worst} ms; odeslaná zpráva doběhla; po zrušeném odchodu události chodí dál)`);
  app.exit(fail ? 1 : 0);
}));
