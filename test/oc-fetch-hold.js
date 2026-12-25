'use strict';
// Stránka se načítá, když se server OpenCode zrovna restartuje („Načíst znovu“ po změně nastavení): její soubory
// (/assets/…) i data počkají na server, místo aby se okno načetlo bez překladu. Falešný server, bez Electronu.
const http = require('http'), assert = require('assert'), { ocFetch, hold } = require('../src/ocFetch');
const ses = { fetch: (req, o) => fetch(req.url, { signal: o.signal, headers: req.headers }) }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const get = async (url, signal) => (await ocFetch(ses, new Request(url, { signal }))).text();
(async () => {
  const start = (port) => new Promise((ok) => { const s = http.createServer((q, r) => r.end('data ' + q.url)).listen(port, '127.0.0.1', () => ok(s)); });
  let srv = await start(0); const port = srv.address().port, base = `http://127.0.0.1:${port}`;
  assert.equal(await get(base + '/assets/cs.js'), 'data /assets/cs.js');
  const stop = () => new Promise((ok) => { srv.close(ok); srv.closeAllConnections(); });
  await stop(); await assert.rejects(get(base + '/assets/cs.js'), 'bez restartu se chyba nesmí schovat');
  let up; hold(new Promise((ok) => { up = ok; })); const t = Date.now();
  const page = Promise.all([get(base + '/assets/cs.js'), get(base + '/config')]), left = new AbortController(), gone = get(base + '/assets/pryc.js', left.signal); gone.catch(() => {});
  await wait(300); left.abort();
  srv = await start(port); up(); assert.deepEqual(await page, ['data /assets/cs.js', 'data /config']); assert(Date.now() - t >= 300); await assert.rejects(gone, 'zrušený dotaz se po restartu neposílá');
  await stop(); console.log('oc-fetch-hold OK');
})().catch((e) => { console.error(e); process.exitCode = 1; });
