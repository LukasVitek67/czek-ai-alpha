// Ověření tří pojistek proti stavu „v modelech jsou jen výchozí free modely OpenCode bez našich tierů“ (25. 12. 2026):
// 1) omniPluginCacheExists(baseURL, apiKey) odmítne prázdnou, bez-combo nebo cizím portem/klíčem podepsanou cache,
// 2) ocFetch.refreshProviders() pošle do otevřeného SSE proudu (/global/event) událost `integration.connection.updated`,
//    která v OpenCode 1.19.5 přenačte oba klíče TanStack Query (`null` i `C:/…`) bez reloadu stránky a ztráty textu,
// 3) initNoModelsWatch() v preloadu pozná i záložní tlačítko `div[data-action="prompt-model"]` a `[data-section="free-models"]`.
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

(async () => {
  // --- 1. omniPluginCacheExists + omniSnapshotFingerprint ---
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-cat-refresh-'));
  const prevXdg = process.env.XDG_DATA_HOME;
  process.env.XDG_DATA_HOME = tmp;
  try {
    delete require.cache[require.resolve('../src/opencode')];
    const opencode = require('../src/opencode');
    const plugDir = path.join(tmp, 'opencode', 'plugins');
    fs.mkdirSync(plugDir, { recursive: true });
    const snapFile = path.join(plugDir, 'omniroute-opencode-omniroute.json');

    assert.equal(opencode.omniPluginCacheExists(), false, 'chybějící soubor = false');
    fs.writeFileSync(snapFile, '{}');
    assert.equal(opencode.omniPluginCacheExists(), false, 'prázdný JSON = false');

    const fp = opencode.omniSnapshotFingerprint('http://127.0.0.1:20139', 'klic-1');
    assert.equal(fp, opencode.omniSnapshotFingerprint('http://127.0.0.1:20139/', 'klic-1'), 'koncové lomítko nemění otisk');

    fs.writeFileSync(snapFile, JSON.stringify({ v: 2, identityFingerprint: fp, rawModels: [{ id: 'm1' }], rawCombos: [] }));
    assert.equal(opencode.omniPluginCacheExists('http://127.0.0.1:20139', 'klic-1'), false, 'bez combo (tierů) = false');

    fs.writeFileSync(snapFile, JSON.stringify({
      v: 2,
      identityFingerprint: fp,
      rawModels: [{ id: 'm1' }],
      rawCombos: [{ id: 'c1', name: 'zdarma-max' }],
    }));
    assert.equal(opencode.omniPluginCacheExists(), true, 'platná cache bez filtru = true');
    assert.equal(opencode.omniPluginCacheExists('http://127.0.0.1:20139', 'klic-1'), true, 'shodný port i klíč = true');
    assert.equal(opencode.omniPluginCacheExists('http://127.0.0.1:45555', 'klic-1'), false, 'cizí port z testu = false');
    assert.equal(opencode.omniPluginCacheExists('http://127.0.0.1:20139', 'klic-2'), false, 'jiný klíč = false');
  } finally {
    if (prevXdg === undefined) delete process.env.XDG_DATA_HOME; else process.env.XDG_DATA_HOME = prevXdg;
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  // --- 2. ocFetch.refreshProviders() do živého SSE proudu ---
  const { ocFetch, refreshProviders } = require('../src/ocFetch');
  let sseRes = null;
  const srv = http.createServer((req, res) => {
    if (req.url === '/global/event') {
      sseRes = res;
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      res.write('data: {"directory":"global","payload":{"type":"server.connected","properties":{}}}\n\n');
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"ok":true}');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const base = `http://127.0.0.1:${srv.address().port}`;
    const ses = { fetch: (req, opts) => fetch(req, { signal: opts?.signal }) };
    const dataResp = await ocFetch(ses, new Request(base + '/provider', { headers: { accept: 'application/json' } }));
    assert.deepEqual(await dataResp.json(), { ok: true });
    assert.equal(refreshProviders(), 0, 'datový dotaz není SSE proud');

    const evResp = await ocFetch(ses, new Request(base + '/global/event', { headers: { accept: 'text/event-stream' } }));
    const reader = evResp.body.getReader();
    const dec = new TextDecoder();
    const first = dec.decode((await reader.read()).value);
    assert.match(first, /server\.connected/);

    assert.equal(refreshProviders(), 1, 'aktivní SSE proud dostal událost');
    const second = dec.decode((await reader.read()).value);
    const parsed = JSON.parse(second.replace(/^data:\s*/, '').trim());
    assert.equal(parsed.directory, 'global');
    assert.equal(parsed.payload.type, 'integration.connection.updated');

    await reader.cancel();
    assert.equal(refreshProviders(), 0, 'zavřený proud je uklizený');
  } finally {
    try { sseRes?.end(); } catch {}
    srv.closeAllConnections();
    await new Promise((r) => srv.close(r));
  }

  // --- 3. initNoModelsWatch() v src/ocPreload.js ---
  const preloadSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'ocPreload.js'), 'utf8');
  const i0 = preloadSrc.indexOf('function initNoModelsWatch()');
  const i1 = preloadSrc.indexOf('\nconst VIDEOS =', i0);
  const fnCode = preloadSrc.slice(i0, i1);
  let sentCount = 0, observerCb = null, nowMs = 100000, activeDom = { unpaid: false, all: [], searchVal: '' };
  vm.runInNewContext(fnCode + '\ninitNoModelsWatch();', {
    onDom: (fn) => { observerCb = fn; }, // společný hlídač změn stránky (nejdřív za 1 s) ověřuje test/app-smooth.js
    Date: { now: () => nowMs },
    ipcRenderer: { send: (ch) => { if (ch === 'oc:noModels') sentCount++; } },
    document: {
      documentElement: {},
      querySelector: (sel) => {
        if (sel.includes('div[data-action="prompt-model"]')) return activeDom.unpaid ? {} : null;
        if (sel.includes('input')) return activeDom.searchVal ? { value: activeDom.searchVal } : null;
        return null;
      },
      querySelectorAll: () => activeDom.all,
    },
  });
  observerCb();
  assert.equal(sentCount, 0, 'běžné tlačítko button[data-action="prompt-model"] nic neposílá');
  activeDom = { unpaid: false, all: [{ textContent: 'No model results' }], searchVal: 'xyz' };
  observerCb();
  assert.equal(sentCount, 0, 'prázdné hledání nic neposílá');
  activeDom = { unpaid: true, all: [], searchVal: '' };
  observerCb();
  assert.equal(sentCount, 1, 'záložní div[data-action="prompt-model"] / [data-section="free-models"] ohlásí chybějící katalog');
  observerCb();
  assert.equal(sentCount, 1, 'throttle 20 s drží');
  nowMs += 25000;
  activeDom = { unpaid: false, all: [{ textContent: 'No model results' }], searchVal: '' };
  observerCb();
  assert.equal(sentCount, 2, 'No model results bez hledání ohlásí chybějící katalog');

  console.log('oc-catalog-refresh OK');
})().catch((e) => { console.error(e); process.exit(1); });
