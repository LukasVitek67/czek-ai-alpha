// Obrázky do nápovědy (src/help/img): spustí celou appku skrytě s ukázkovým projektem, projde obrazovky z tools/help-scenes.js a u každé
// vyfotí výřez i polohu číslovaných značek (src/help/shots.json). Česky i anglicky, tmavě i světle. Po změně vzhledu stačí pustit znovu.
//   OPENCODE_BIN=<opencode> node tools/help-shots.js [scéna…] [--lang cs|en] [--theme dark|light] [--hold] [--raw <složka>]
// Jen jeden běh najednou: ukázková složka je společná a porty se vybírají dřív, než je appka obsadí.
// Skutečných účtů, klíčů ani programů uživatele se nedotkne: vlastní profil, napodobeniny programů, žádné dotazy na modely.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const { makeReplica, launch, killTree, freePort } = require('../test/app-replica'), cdp = require('../test/app-cdp');
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'src', 'help'), IMG = path.join(OUT, 'img'), args = process.argv.slice(2), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const opt = (k) => { const i = args.indexOf('--' + k); return i < 0 ? null : args.splice(i, 2)[1]; }, flag = (k) => { const i = args.indexOf('--' + k); return i >= 0 && !!args.splice(i, 1); };
const langs = [opt('lang')].filter(Boolean), themes = [opt('theme')].filter(Boolean), raw = opt('raw'), hold = flag('hold');
const scenes = opt('scenes') || './help-scenes', [W, H] = (opt('size') || '1280x800').split('x').map(Number), SCALE = 1.5; // --scenes <soubor> --size 1440x900 = jiné obrazovky (web/scenes.js)

const only = args;
async function run(lang) {
  const en = lang === 'en', tx = (e, c) => (en ? e : c), base = path.join(process.env.PUBLIC || os.tmpdir(), 'Documents', tx('Projects', 'Projekty') + ' czek-ai'), cwd = path.join(base, tx('Bridge Cafe', 'Kavárna U Mostu'));
  fs.rmSync(base, { recursive: true, force: true }); fs.mkdirSync(path.join(cwd, 'src'), { recursive: true });
  const D = require('./help-demo')(cwd, tx); for (const [f, text] of Object.entries(D.files)) { fs.mkdirSync(path.dirname(path.join(cwd, f)), { recursive: true }); fs.writeFileSync(path.join(cwd, f), text); }
  const git = (...a) => spawnSync('git', a, { cwd, windowsHide: true, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(base, 'none'), GIT_AUTHOR_NAME: 'Jana', GIT_AUTHOR_EMAIL: 'jana@example.com', GIT_COMMITTER_NAME: 'Jana', GIT_COMMITTER_EMAIL: 'jana@example.com' } });
  git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', tx('First version of the site', 'První verze webu')); for (const [f, text] of Object.entries(D.edits)) fs.writeFileSync(path.join(cwd, f), text);
  const rep = makeReplica({ fakeOmni: true, seedCatalog: true, lastCwd: cwd, ocPort: freePort(43000), cdpPort: freePort(44000), fakeReply: D.reply }), file = path.join(rep.ud, 'settings.json');
  // napodobeniny programů: přihlášený Claude, Codex i Antigravity s vymyšleným účtem
  const prog = path.join(rep.base, 'program'), fake = path.join(ROOT, 'test', 'fixtures'); fs.mkdirSync(prog); for (const f of ['agent-fake.js', 'agent-setup-fake.js']) fs.copyFileSync(path.join(fake, f), path.join(prog, f)); for (const f of ['signed', 'new']) fs.writeFileSync(path.join(prog, f), '');
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), router: 'zdarma', wizardDone: true, lang, shareStats: false, ocBuiltinFree: false, profileName: 'Jana', proxyPort: freePort(47051), setup: { seen: 1, done: { look: 1, keys: 1, plans: 1, agent: 1, sync: 1, test: 1 } }, agents: { claude: { on: true, version: '2.1.400', at: Date.now(), models: [['opus', 'Opus 5.6', ['low', 'medium', 'high', 'max']], ['sonnet', 'Sonnet 5.6', ['low', 'medium', 'high', 'max']], ['haiku', 'Haiku 5.5', []]].map(([id, name, efforts]) => ({ id, name, efforts, context: 200000, image: true })) } }, customProviders: (JSON.parse(fs.readFileSync(file, 'utf8')).customProviders || []).map((c) => ({ ...c, name: tx('Sample', 'Ukázka'), models: 'DeepSeek-V4.1-Pro GLM-5.3 Nemotron-3-Ultra Kimi-K3.1' })) }));
  Object.assign(rep.env, { ZDARMA_SKIP_NET: '1', CZEK_NO_AUTO_UPDATE: '1', CZEK_DCP: '0', ZDARMA_BRIDGE_PORT: String(freePort(47061)), CZEK_KEYS_FILE: path.join(rep.base, 'keys.json'), CZEK_CLAUDE_BIN: path.join(prog, 'agent-setup-fake.js'), CZEK_CODEX_BIN: path.join(prog, 'agent-fake.js'), CZEK_AGY_BIN: path.join(prog, 'neni') });
  if (D.usage) for (const [f, v] of Object.entries(D.usage)) fs.writeFileSync(path.join(rep.ud, f), JSON.stringify(v));
  for (const s of D.sessions) { const f = path.join(rep.base, s.info.id + '.json'); fs.writeFileSync(f, JSON.stringify(s)); const r = spawnSync(process.env.OPENCODE_BIN, ['import', f], { cwd, windowsHide: true, timeout: 60000, encoding: 'utf8', env: { ...rep.env, PWD: cwd, XDG_CONFIG_HOME: path.join(rep.base, 'imp'), XDG_STATE_HOME: path.join(rep.base, 'imp') } }); if (r.status) throw new Error('import: ' + r.stderr); }
  const OC = `127.0.0.1:${rep.ocPort}`, ev = (js) => cdp.evaluate(rep.cdpPort, OC, js), until = async (js, why, s = 40) => { for (const t = Date.now(); Date.now() - t < s * 1000; await wait(200)) { const v = await ev(js).catch(() => null); if (v) return v; } throw new Error(`nedočkal jsem se (${lang}): ${why}`); };
  const child = launch(rep, 'none', { log: 'app.log' }), home = '/' + Buffer.from(cwd).toString('base64url') + '/session'; let sock = null, n = 1;
  const shots = {};
  try {
    await until(`!!window.__czekOpenSettings && !!document.querySelector('[data-component="prompt-input"],form [contenteditable=true]') && !!document.querySelector('[data-czek-rail]')`, 'okno', 150);
    const t = await cdp.page(rep.cdpPort, OC); sock = new WebSocket(t.webSocketDebuggerUrl); const pend = new Map(); sock.onmessage = (e) => { const m = JSON.parse(e.data); pend.get(m.id)?.(m); pend.delete(m.id); }; await new Promise((r) => { sock.onopen = r; });
    const send = (method, params = {}) => new Promise((r) => { const id = n++; pend.set(id, r); sock.send(JSON.stringify({ id, method, params })); });
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: SCALE, mobile: false });
    const clean = () => ev(`(()=>{if(document.getElementById('help-clean'))return;const s=document.createElement('style');s.id='help-clean';s.textContent='[data-czek-profile] img{display:none!important}[data-czek-profile] i,[data-czek-profile] [style*=url]{background-image:none!important}*{caret-color:transparent!important}';document.head.append(s)})()`);
    const theme = (v) => ev(`(()=>{const k='opencode-color-scheme';localStorage.setItem(k,${JSON.stringify(v)});dispatchEvent(new StorageEvent('storage',{key:k,newValue:${JSON.stringify(v)}}))})()`);
    const press = async (code, key, mod = 0) => { for (const type of ['rawKeyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, modifiers: mod, key, code, windowsVirtualKeyCode: ({ Enter: 13, Tab: 9, Escape: 27 })[key] || key.toUpperCase().charCodeAt(0) }); };
    const click = (el) => ev(`(()=>{const b=${el};if(!b)return false;for(const e of ['pointerdown','mousedown','pointerup','mouseup','click'])b.dispatchEvent(new (e.startsWith('p')?PointerEvent:MouseEvent)(e,{bubbles:true,cancelable:true,button:0,pointerId:1,isPrimary:true}));return true})()`);
    const type = (text) => ev(`(()=>{const b=document.querySelector('[data-component="prompt-input"],form [contenteditable=true]');b.focus();document.getSelection().selectAllChildren(b);document.execCommand('delete');document.execCommand('insertText',false,${JSON.stringify(text)})})()`);
    const go = async (p) => { if (await ev('location.pathname') !== p) { await ev(`location.href=${JSON.stringify(p)}`); await wait(900); } await until(`!!document.querySelector('[data-component="prompt-input"],form [contenteditable=true]') && !!document.querySelector('[data-czek-rail]')`, 'stránka ' + p); await clean(); await ev(`(()=>{const b=document.querySelector('[data-component="prompt-input"],form [contenteditable=true]');if(b.innerText.trim()){b.focus();document.getSelection().selectAllChildren(b);document.execCommand('delete');b.blur()}})()`); await until(`/Max/.test(document.querySelector('[data-action="prompt-model"]')?.innerText||'')`, 'Max', 12).catch(() => {}); await wait(500); };
    // ukázkový web v panelu Prohlížeč: otevřít, vyfotit jeho vlastní okno a podložit ho do panelu
    const site = async (el) => {
      const srv = require('http').createServer((q, r) => { const f = path.join(cwd, q.url === '/' ? 'index.html' : path.basename(q.url)); r.setHeader('content-type', f.endsWith('.css') ? 'text/css' : 'text/html; charset=utf-8'); r.end(fs.existsSync(f) ? fs.readFileSync(f) : ''); }); await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const u = `127.0.0.1:${srv.address().port}`;
      await ev(`(()=>{const i=document.querySelector('[data-czek-br] input');i.focus();i.value='http://${u}/';i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))})()`); const f = path.join(rep.base, 'site.png');
      for (let i = 0; i < 40; i++) { await wait(300); try { await cdp.shot(rep.cdpPort, u, f); break; } catch {} } srv.close();
      if (fs.existsSync(f)) await ev(`(()=>{const e=${el};e.style.background='url(data:image/png;base64,${fs.readFileSync(f).toString('base64')}) 0 0/100% auto no-repeat';for(const k of e.children)k.style.visibility='hidden';const i=document.querySelector('[data-czek-br] input');i.value='http://localhost:3000';i.blur()})()`);
    };
    const x = { site, ev, until, press, click, type, go, wait, tx, en, home, cwd, D, theme, send, rep, chat: home + '/' + D.sessions[0].info.id, reset: async () => { await ev(`document.querySelector('[data-czek-settings] [data-back]')?.click();document.querySelector('[data-czek-help] [data-back]')?.click()`); for (let i = 0; i < 2; i++) await press('Escape', 'Escape'); await ev(`document.activeElement?.blur()`); await wait(250); } };
    const photo = async (id, th, clip) => { const r = await send('Page.captureScreenshot', { format: raw ? 'png' : 'webp', quality: 72, clip: { ...clip, scale: 1 } }); if (!r.result) throw new Error(JSON.stringify(r.error)); const f = path.join(raw || IMG, `${id}.${lang}.${th}.${raw ? 'png' : 'webp'}`); fs.mkdirSync(path.dirname(f), { recursive: true }); for (let i = 0; ; i++) { try { fs.writeFileSync(f, Buffer.from(r.result.data, 'base64')); break; } catch (e) { if (i > 8) throw e; await wait(400); } } /* Windows soubor občas na chvíli drží */  return fs.statSync(f).size; };
    if (hold) { fs.writeFileSync(path.join(raw || os.tmpdir(), 'hold.json'), JSON.stringify({ cdp: rep.cdpPort, oc: OC, home, chat: x.chat, ud: rep.ud })); console.log('drží', rep.cdpPort, OC); while (!fs.existsSync(path.join(raw || os.tmpdir(), 'stop'))) await wait(500); return shots; }
    for (const s of require(scenes.startsWith('.') ? scenes : path.resolve(scenes))) {
      if (only.length && !only.includes(s.id)) continue;
      try {
        await send('Emulation.setDeviceMetricsOverride', { width: W, height: s.h || H, deviceScaleFactor: SCALE, mobile: false }); await x.reset(); await s.go(x); await wait(s.settle || 500); let bytes = 0;
        for (const th of themes.length ? themes : ['dark', 'light']) {
          await theme(th); await wait(450); if (s.again) await s.again(x);
          const rects = JSON.parse(await ev(`JSON.stringify([${[s.clip || 'document.body', ...(s.marks || [])].map((m) => `(()=>{const e=${m};if(!e)return null;const r=e.getBoundingClientRect?e.getBoundingClientRect():e;return [r.x,r.y,r.width,r.height]})()`).join(',')}])`));
          const miss = rects.findIndex((r) => !r || !r[2]); if (miss >= 0) throw new Error(miss ? `značka ${miss} nenalezena` : 'výřez nenalezen');
          const pad = s.pad ?? 0, c = { x: Math.max(0, rects[0][0] - pad), y: Math.max(0, rects[0][1] - pad) }; c.width = Math.min(W, rects[0][0] + rects[0][2] + pad) - c.x; c.height = Math.min(s.h || H, rects[0][1] + rects[0][3] + pad) - c.y;
          bytes += await photo(s.id, th, c);
          shots[s.id] = { w: Math.round(c.width), h: Math.round(c.height), marks: rects.slice(1).map((r) => [r[0] - c.x, r[1] - c.y, r[2], r[3]].map((v, i) => Math.round(1000 * v / (i % 2 ? c.height : c.width)) / 10)) };
        }
        if (s.done) await s.done(x);
        console.log('ok', lang, s.id, shots[s.id].w + '×' + shots[s.id].h, Math.round(bytes / 1024) + ' kB');
      } catch (e) { console.log('CHYBA', lang, s.id, e.message); process.exitCode = 1; if (/navigated or closed|crashed/.test(e.message)) console.log(fs.readFileSync(path.join(rep.ud, 'zdarma.log'), 'utf8').split('\n').slice(-15).join('\n')); if (child.exitCode !== null) { console.log('appka skončila:', child.exitCode, '\n' + fs.readFileSync(child.logPath, 'utf8').slice(-1500), '\n' + fs.readFileSync(path.join(rep.ud, 'zdarma.log'), 'utf8').split('\n').slice(-12).join('\n')); break; } const f = path.join(os.tmpdir(), `help-${s.id}.png`); const r = await send('Page.captureScreenshot', { format: 'png' }); if (!r.result) throw e; fs.writeFileSync(f, Buffer.from(r.result.data, 'base64')); }
    }
  } finally { sock?.close(); killTree(child); rep.catalog?.close(); await wait(1500); try { fs.rmSync(rep.base, { recursive: true, force: true, maxRetries: 3 }); fs.rmSync(base, { recursive: true, force: true, maxRetries: 3 }); } catch {} }
  return shots;
}
(async () => {
  const f = path.join(OUT, 'shots.json'); let all = {}; try { all = JSON.parse(fs.readFileSync(f, 'utf8')); } catch {}
  for (const lang of langs.length ? langs : ['cs', 'en']) { const s = await run(lang); all[lang] = { ...all[lang], ...s }; }
  if (!raw) { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(f, JSON.stringify(all, null, 1) + '\n'); }
  process.exit();
})().catch((e) => { console.error(e); process.exit(1); });
