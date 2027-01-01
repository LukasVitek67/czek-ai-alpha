// Synchronizace se skutečným OpenCode: chat vytvořený na „počítači A“ se přes místní bare repozitář objeví na
// „počítači B“ (jiné XDG složky, složka projektu tam neexistuje) i se zprávou a poznámkou o původu.
// OPENCODE_BIN=<opencode> node test/oc-sync.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { findOpencode, serveEnv } = require('../src/opencodeServer');
const { run } = require('../src/sync');

const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-ocsync-')));
const mk = (...p) => { const d = path.join(base, ...p); fs.mkdirSync(d, { recursive: true }); return d; };
const kids = [];
const stop = () => kids.splice(0).forEach((c) => { try { execFileSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { c.kill('SIGKILL'); } });

async function computer(name, port) {
  const xdg = { XDG_CONFIG_HOME: mk(name, 'config'), XDG_DATA_HOME: mk(name, 'data'), XDG_STATE_HOME: mk(name, 'state'), XDG_CACHE_HOME: mk(name, 'cache') };
  const home = mk(name, 'home');
  Object.assign(process.env, xdg, { ZDARMA_USER_DATA: mk(name, 'userdata') });
  delete process.env.OPENCODE_CONFIG_DIR;
  const env = serveEnv({ ...process.env });
  const cwd = mk(name, 'proj');
  kids.push(spawn(findOpencode(), ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd, env: { ...env, PWD: cwd }, windowsHide: true, stdio: 'ignore' }));
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 120; i++) { try { if ((await fetch(url + '/session', { signal: AbortSignal.timeout(3000) })).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
  const settings = { providers: {}, customProviders: [] };
  const { createPanel } = require('../src/panelMain');
  const panel = createPanel({
    settings: () => settings, saveSettings: () => {}, dataDir: () => process.env.ZDARMA_USER_DATA, origin: () => url, log: (m) => console.log(name, m),
    I18N: { lang: 'cs', t: (k) => k }, menu: () => ({ items: [] }), version: () => '0', keysChanged: () => {},
  });
  const use = () => { Object.assign(process.env, xdg, { ZDARMA_USER_DATA: path.join(base, name, 'userdata'), USERPROFILE: home, HOME: home }); };
  return { url, cwd, panel, use, settings };
}

const done = async (pc) => { for (;;) { const st = await pc.panel.handle('get'); if (!st.sync.running) return st; await new Promise((r) => setTimeout(r, 300)); } };

(async () => {
  const bare = path.join(base, 'remote.git');
  await run('git', ['init', '-q', '--bare', '-b', 'main', bare]);
  process.env.CZEK_SYNC_URL = bare;

  const a = await computer('a', require('./opencode-bin').freePort());
  const q = '?directory=' + encodeURIComponent(a.cwd);
  const post = async (p, body) => (await fetch(a.url + p + q, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  const s = await post('/session', { title: 'Chat z domu' });
  await post(`/session/${s.id}/message`, { noReply: true, model: { providerID: 'x', modelID: 'y' }, parts: [{ type: 'text', text: 'ahoj z pocitace A' }] });
  a.use();
  let r = await a.panel.handle('syncSet', { enabled: true, keys: false });
  assert.strictEqual(r.error, undefined, r.error);
  assert.strictEqual(r.state.sync.running, true, 'zapnutí odpoví hned, synchronizace běží na pozadí');
  let st = await done(a);
  assert.strictEqual(st.sync.error, '', st.sync.error);

  stop(); // server A pryč, jinak složku projektu na Windows nejde smazat
  await new Promise((r) => setTimeout(r, 1500));
  fs.rmSync(a.cwd, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  const b = await computer('b', require('./opencode-bin').freePort());
  b.use();
  r = await b.panel.handle('syncSet', { enabled: true, keys: false });
  st = await done(b);
  assert.strictEqual(st.sync.error, '', st.sync.error);
  console.log('B:', st.sync.summary);
  const list = await (await fetch(b.url + '/experimental/session?limit=50')).json();
  const got = list.find((x) => x.id === s.id);
  assert.ok(got, 'chat na B chybí: ' + JSON.stringify(list.map((x) => x.id)));
  assert.strictEqual(got.title, 'Chat z domu');
  const msgs = await (await fetch(`${b.url}/session/${s.id}/message?directory=${encodeURIComponent(got.directory)}`)).json();
  assert.ok(JSON.stringify(msgs).includes('ahoj z pocitace A'), 'zpráva chybí');
  const origins = JSON.parse(fs.readFileSync(path.join(base, 'b', 'userdata', 'sync-origins.json'), 'utf8'));
  assert.strictEqual(origins[s.id].device.id, a.settings.deviceId);
  assert.notStrictEqual(a.settings.deviceId, b.settings.deviceId);
  console.log('oc-sync OK');
})().then(() => { stop(); process.exit(0); }, (e) => { console.error(e); stop(); process.exit(1); });
