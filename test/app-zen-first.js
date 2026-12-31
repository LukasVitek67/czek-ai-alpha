// CELÁ appka s OmniRoute: zpráva na tieru Max jde nejdřív změřenému volnému modelu přímo v OpenCode, odpoví a ve Využití je vidět jako
// aktuální model tieru. Skutečný model, jedna krátká odpověď.
//   OPENCODE_BIN=<opencode> ZDARMA_OMNIROUTE_ROOT=<omniroute> node test/app-zen-first.js          ZEN_SHOT=<soubor.png> = snímek
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), { spawn, execFileSync } = require('child_process');
const cdp = require('./app-cdp'), root = path.join(__dirname, '..'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const free = () => Number(execFileSync(process.execPath, ['-e', 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'], { encoding: 'utf8' }));
const CDP = free(), PORT = free(), base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-zenfirst-'))), x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; }, ud = x('userdata'), OC = `127.0.0.1:${PORT}`;
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ router: 'omniroute', lang: 'cs', providers: {}, wizardDone: true, fullLog: true }));
const env = { ...process.env, ZDARMA_USER_DATA: ud, ZDARMA_DOCS: x('Dokumenty'), XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'), ZDARMA_OC_PORT: String(PORT), ZDARMA_BRIDGE_PORT: String(free()), ZDARMA_HIDDEN: '1', CZEK_NO_AUTO_UPDATE: '1', CZEK_KEYS_FILE: path.join(base, 'k.json') };
delete env.OPENCODE_CONFIG_DIR; delete env.OPENCODE_DATA_DIR; delete env.ELECTRON_RUN_AS_NODE;
const ev = (js) => cdp.evaluate(CDP, OC, js), until = async (js, why, s = 60) => { for (const t = Date.now(); Date.now() - t < s * 1000; await wait(500)) { const v = await (typeof js === 'function' ? js() : ev(js)).catch?.(() => null) ?? null; if (v) return v; } throw new Error('nedočkal jsem se: ' + why); };
const guard = async () => { try { return fs.readFileSync(path.join(ud, 'logs', 'guard.jsonl'), 'utf8'); } catch { return ''; } };
(async () => {
  const exe = process.env.APP_EXE && process.env.APP_EXE !== 'none' ? process.env.APP_EXE : '', args = ['--password-store=basic', `--remote-debugging-port=${CDP}`];
  const child = spawn(exe || require('electron'), exe ? args : require('./electron-args').srcArgs(['.', ...args]), { cwd: root, env, stdio: 'ignore' });
  try {
    await until(`/^(Tier ·|Max)/.test(document.querySelector('button[data-action="prompt-model"]')?.innerText.trim() || '') && /omniroute/.test(window.__czekModel?.()?.current()?.provider.id || '')`, 'tier ve výběru modelu', 240); await wait(4000);
    await ev(`(()=>{const b=document.querySelector('[data-component="prompt-input"],form [contenteditable=true]');b.focus();document.execCommand('insertText',false,'Napiš jen slovo ahoj.')})()`); await wait(300);
    await ev(`document.querySelector('[data-component="prompt-input"],form [contenteditable=true]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))`); const t0 = Date.now();
    const line = await until(async () => /"kind":"zen-tier"[^\n]*/.exec(await guard())?.[0], 'tier předal zprávu volnému modelu OpenCode', 60), model = /"model":"([^"]+)"/.exec(line)[1];
    // Volný limit OpenCode je společný a může být zrovna vyčerpaný: pak musí zprávu hned převzít tier a čas obnovení se uložit
    if (await until(async () => /"kind":"zen-limit"/.test(await guard()), 'limit', 8).catch(() => false)) {
      const until2 = JSON.parse(fs.readFileSync(path.join(env.XDG_CONFIG_HOME, 'opencode', 'plugins', 'czek-guard', 'zen-limit.json'), 'utf8')).until; assert.ok(until2 > Date.now());
      await until(async () => { const id = (await ev('location.pathname')).split('/session/')[1]; if (!id) return null; const m = await (await fetch(`http://${OC}/session/${id}/message?directory=${encodeURIComponent(path.join(base, 'Dokumenty', 'czek-ai'))}`)).json(); return m.some((y) => y.info.role === 'assistant' && y.info.providerID === 'opencode-omniroute' && !y.info.error && y.parts.some((p) => p.type === 'text' && p.text.trim())); }, 'odpověď tieru po vyčerpaném limitu', 90);
      console.log(`app-zen-first OK (${model}: volný limit OpenCode vyčerpaný do ${new Date(until2).toLocaleTimeString('cs')}, odpověděl tier za ${Math.round((Date.now() - t0) / 1000)} s)`); return;
    }
    await until(async () => { const id = (await ev('location.pathname')).split('/session/')[1]; if (!id) return null; const m = await (await fetch(`http://${OC}/session/${id}/message?directory=${encodeURIComponent(path.join(base, 'Dokumenty', 'czek-ai'))}`)).json(); const a = m.filter((y) => y.info.role === 'assistant').pop(); return a?.info.providerID === 'opencode' && !a.info.error && a.parts.some((p) => p.type === 'text' && /ahoj/i.test(p.text)) ? a : null; }, 'odpověď modelu', 120);
    const s = Math.round((Date.now() - t0) / 1000); await ev(`window.__czekOpenSettings('usage')`); const card = await until(`document.querySelector('[data-tv-card="max"] [data-tv-now]')?.innerText.replace(/\\s+/g,' ')`, 'karta tieru Max', 40);
    assert.match(card, /Aktuální .+ OpenCode/, card); await ev(`document.querySelector('[data-tv-card="max"] [data-tv-head]').click()`); const first = await until(`document.querySelector('[data-tv-card="max"] [data-tv-list] li')?.innerText.replace(/\\s+/g,' ')`, 'seznam', 5);
    assert.match(first, /OpenCode/, 'modely, které mají přednost, jsou v tieru nahoře: ' + first); if (process.env.ZEN_SHOT) await cdp.shot(CDP, OC, process.env.ZEN_SHOT);
    console.log(`app-zen-first OK (${model} odpověděl za ${s} s · ${card})`);
  } catch (e) { console.error((await guard()).split('\n').slice(-6).map((l) => l.slice(0, 220)).join('\n')); throw e; } finally { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { child.kill('SIGKILL'); } await wait(1500); try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 3 }); } catch { /* uklidí se příště */ } }
  process.exit(0);
})().then(() => process.exit(0)).catch((e) => { console.error('app-zen-first FAILED:', e.message); process.exit(1); });
