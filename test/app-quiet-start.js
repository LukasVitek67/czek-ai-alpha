// CELÁ appka: 30 s po startu se na pozadí obnoví seznam modelů předplatného. Uživatel, který mezitím píše, o nic nepřijde (okno se
// nenačte znovu); nový model se v nabídce objeví, až v okně nikdo není (src/quietRestart.js).   OPENCODE_BIN=<opencode> node test/app-quiet-start.js
'use strict';
const assert = require('assert/strict'), fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const cdp = require('./app-cdp'), { ownPort } = require('./app-replica'), root = path.join(__dirname, '..'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-quiet-'))), x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
const ud = x('userdata'), proj = x('projekt'), fake = path.join(__dirname, 'fixtures', 'agent-fake.js'), CDP = ownPort(39300), PORT = ownPort(44100), OC = `127.0.0.1:${PORT}`;
fs.writeFileSync(path.join(proj, 'a.txt'), 'a');
// Codex zapnutý z minula, uložený seznam má jen starý model
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ router: 'zdarma', lang: 'cs', providers: {}, wizardDone: true, lastCwd: proj, agents: { codex: { on: true, version: 'stará', at: Date.now(), models: [{ id: 'gpt-stary', name: 'GPT Starý', efforts: [], context: 100000 }] } } }));
const env = { ...process.env, ZDARMA_USER_DATA: ud, ZDARMA_DOCS: x('Dokumenty'), XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'), ZDARMA_OC_PORT: String(PORT), ZDARMA_HIDDEN: '1', ZDARMA_SKIP_NET: '1', CZEK_NO_AUTO_UPDATE: '1', CZEK_DCP: '0',
  CZEK_KEYS_FILE: path.join(base, 'keys.json'), FAKE_LOG: path.join(base, 'fake.jsonl'), CZEK_CLAUDE_BIN: fake, CZEK_CODEX_BIN: fake, CZEK_AGY_BIN: fake, CZEK_QUIET_MS: '6000' };
delete env.OPENCODE_CONFIG_DIR; delete env.ELECTRON_RUN_AS_NODE;
const ev = (js) => cdp.evaluate(CDP, OC, js), until = async (js, why, s = 40) => { for (const t = Date.now(); Date.now() - t < s * 1000; await wait(250)) { const v = await ev(js).catch(() => null); if (v) return v; } throw new Error('nedočkal jsem se: ' + why); };
const BOX = `document.querySelector('[data-component="prompt-input"],form [contenteditable=true]')`, LIST = `(window.__czekModel?.()?.list()||[]).filter(m=>m.provider.id==='agent-codex').map(m=>m.id).join()`;
(async () => {
  const exe = process.env.APP_EXE && process.env.APP_EXE !== 'none' ? process.env.APP_EXE : '', args = ['--password-store=basic', `--remote-debugging-port=${CDP}`];
  const child = spawn(exe || require('electron'), exe ? args : require('./electron-args').srcArgs(['.', ...args]), { cwd: root, env, stdio: 'ignore' });
  const log = () => { try { return fs.readFileSync(path.join(ud, fs.existsSync(path.join(ud, 'czek-ai.log')) ? 'czek-ai.log' : 'zdarma.log'), 'utf8'); } catch { return ''; } };
  try {
    await until(`!!window.__czekOpenSettings && !!${BOX}`, 'okno', 90); await until(`${LIST}==='gpt-stary'`, 'uložený model v nabídce', 30);
    await ev(`(()=>{window.__stejneOkno=1;const b=${BOX};b.focus();document.execCommand('insertText',false,'rozepsaná zpráva')})()`);
    for (const t = Date.now(); Date.now() - t < 60000 && !/nové modely \(\d+\) → restart až bude okno v klidu/.test(log()); await wait(500)); assert.match(log(), /Codex: nové modely \(\d+\) → restart až/, 'obnova na pozadí proběhla');
    await wait(14000); assert.equal(await ev('window.__stejneOkno'), 1, 'okno se nenačetlo znovu'); assert.match(await ev(`${BOX}.innerText`), /rozepsaná zpráva/);
    // zpráva pryč, v okně nikdo není → nový model se načte
    await ev(`(()=>{const b=${BOX};b.focus();document.execCommand('selectAll');document.execCommand('delete')})()`);
    await until(`window.__stejneOkno!==1 && !/gpt-stary/.test(${LIST}) && ${LIST}.length>3`, 'nový model po klidu', 60);
    console.log('app-quiet-start OK (při psaní se okno nenačetlo, v klidu přibyly:', await ev(LIST) + ')');
  } catch (e) { console.error('app-quiet-start FAILED:', e.message, '\n', log().split('\n').filter((l) => /programy|restart|opencode\]/.test(l)).slice(-12).join('\n').slice(0, 2500)); process.exitCode = 1; } finally {
    require('./app-replica').killTree(child); await wait(800); try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
  }
})();
