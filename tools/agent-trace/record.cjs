// Záznam jednoho skutečného úkolu v CELÉ appce (skrytě, kopie tvého profilu, skuteční modelé tieru Max) se vším, co se dělo:
// okno (síť, první vykreslení), události OpenCode, každý háček czek-guard (doba, co změnil), každé volání modelu i závod.
// Appka běží z kopie zdrojáků s měřicím obalem pluginu; tvoje appka musí být zavřená, profil se jen čte.
//   node tools/agent-trace/record.cjs <výstupní složka> ["text zprávy"]
//   env: FIXTURE=<složka projektu> (výchozí test/fixtures/repo), LIMIT_MIN=8, VYPNOUT=openrouter,… (poskytovatelé, kteří se nemají čerpat)
// Potom: node tools/agent-trace/breakdown.mjs <složka> (kam šel čas), node tools/agent-trace/timeline.mjs <složka> [--dlouze]
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const [out, text = 'udělej prosím issue docs/ISSUE-42.md a ať projdou testy'] = process.argv.slice(2);
if (!out) { console.error('node tools/agent-trace/record.cjs <výstupní složka> ["text zprávy"]'); process.exit(1); }
const root = path.join(__dirname, '../..'), copy = path.join(root, '.tmp', 'agent-trace-app');
fs.rmSync(copy, { recursive: true, force: true }); fs.mkdirSync(copy, { recursive: true });
for (const d of ['src', 'skills', 'test', 'build', 'package.json']) if (fs.existsSync(path.join(root, d))) fs.cpSync(path.join(root, d), path.join(copy, d), { recursive: true });
fs.renameSync(path.join(copy, 'src/guard/index.mjs'), path.join(copy, 'src/guard/main-guard.mjs')); fs.copyFileSync(path.join(__dirname, 'guard-wrapper.mjs'), path.join(copy, 'src/guard/index.mjs'));
{ const f = path.join(copy, 'src/opencodeServer.js'), s = fs.readFileSync(f, 'utf8'), n = s.replace("...(this.extraArgs || [])]", "'--log-level', 'DEBUG', ...(this.extraArgs || [])]"); if (n === s) throw new Error('src/opencodeServer.js má jiný tvar, uprav record.cjs'); fs.writeFileSync(f, n); }
const { makeReplica, launch, freePort, killTree } = require(path.join(copy, 'test/app-replica.js'));
const cdp = require(path.join(copy, 'test/app-cdp.js'));
const OUT = path.resolve(out); fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const TRACE = path.join(OUT, 'trace'); fs.mkdirSync(TRACE);
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), T = []; const mark = (k, x) => { T.push({ t: Date.now(), k, ...(x ? { x } : {}) }); console.log(((Date.now() - T[0].t) / 1000).toFixed(1).padStart(6), k, x ? JSON.stringify(x).slice(0, 200) : ''); };
(async () => {
  const OC_PORT = freePort(4461), cdpPort = freePort(9371);
  const rep = makeReplica({ ocPort: OC_PORT, cdpPort, sessions: false, uiState: false });
  const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zaznam-'))), proj = path.join(work, 'knihovna'); fs.cpSync(process.env.FIXTURE || path.join(copy, 'test/fixtures/repo'), proj, { recursive: true });
  const git = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...a], { cwd: proj, windowsHide: true }); git('init', '-q'); git('add', '.'); git('commit', '-qm', 'start');
  const sf = path.join(rep.ud, 'settings.json'), st = JSON.parse(fs.readFileSync(sf, 'utf8'));
  Object.assign(st, { lastCwd: proj, projectsAuto: false, projectRepos: [], keysFile: '', sync: { enabled: false }, teacherSessions: [], teacherPending: [], webai: { enabled: false }, wizardDone: true, updateAvail: null, ...(process.env.STUDENY ? { warmUrl: undefined } : {}) });
  for (const id of (process.env.VYPNOUT || '').split(',').filter(Boolean)) if (st.providers[id]) st.providers[id].enabled = false;
  fs.writeFileSync(sf, JSON.stringify(st));
  Object.assign(rep.env, { CZEK_FULL_LOG: '1', CZEK_TRACE_DIR: TRACE, CZEK_NO_AUTO_UPDATE: '1', ZDARMA_DEBUG: '1', OPENCODE_BIN: process.env.OPENCODE_BIN || path.join(process.env.APPDATA, 'czek-ai/opencode-bin/opencode.exe') });
  mark('spuštění'); const child = launch(rep, 'none', { log: 'main.log' }), base = `http://127.0.0.1:${OC_PORT}`, OC = `127.0.0.1:${OC_PORT}`, q = '?directory=' + encodeURIComponent(proj);
  const ac = new AbortController(); const sse = fs.createWriteStream(path.join(OUT, 'udalosti.jsonl'));
  const copyAll = () => { const cp = (a, b) => { try { fs.cpSync(a, path.join(OUT, b), { recursive: true }); } catch (e) { console.log('kopie', b, e.code || e.message); } };
    cp(path.join(rep.ud, 'logs'), 'logs'); for (const f of ['zdarma.log', 'czek-ai.log', 'zdarma-sync.json']) cp(path.join(rep.ud, f), f); cp(path.join(rep.env.XDG_DATA_HOME, 'opencode/log'), 'oc-log'); cp(path.join(rep.env.XDG_CONFIG_HOME, 'opencode'), 'oc-config'); cp(path.join(rep.base, 'main.log'), 'main.log'); };
  try {
    let ok = 0; for (let i = 0; i < 1200 && !ok; i++) { try { const r = await fetch(base + '/', { signal: AbortSignal.timeout(1500) }); ok = r.ok; } catch { await wait(100); } } mark('server OpenCode odpovídá');
    (async () => { for (;;) { try { const r = await fetch(base + '/global/event', { signal: ac.signal }); const rd = r.body.getReader(), dec = new TextDecoder(); let buf = ''; for (;;) { const { value, done } = await rd.read(); if (done) break; buf += dec.decode(value, { stream: true }); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const l = buf.slice(0, i).split('\n').find((x) => x.startsWith('data:')); buf = buf.slice(i + 2); if (l) sse.write(`{"t":${Date.now()},"e":${l.slice(5).trim()}}\n`); } } } catch { if (ac.signal.aborted) return; await wait(300); } } })();
    for (let i = 0; i < 600; i++) { if (await cdp.page(cdpPort, OC).catch(() => null)) break; await wait(200); } mark('okno OpenCode existuje');
    const ev = (e) => Promise.race([cdp.evaluate(cdpPort, OC, e).catch((x) => ({ err: x.message })), wait(8000).then(() => ({ err: 'cdp' }))]);
    let s; for (let i = 0; i < 20; i++) { s = await ev(`(()=>{const p=document.querySelector('[data-component="prompt-input"]');const b=[...document.querySelectorAll('button')].map(x=>x.textContent.trim()).filter(x=>/Tier|Max|zdarma|GLM|Default|Select model/i.test(x)).slice(0,3);return {path:location.pathname,prompt:!!p&&p.getBoundingClientRect().height>0,b}})()`); if (s?.prompt) break; await wait(300); } mark('pole pro zprávu vidět', s);
    const want = '/' + Buffer.from(proj).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') + '/session';
    if (!String(s?.path).startsWith(want)) { await ev(`location.href=${JSON.stringify(want)}`); await wait(1500); for (let i = 0; i < 100; i++) { s = await ev(`(()=>{const p=document.querySelector('[data-component="prompt-input"]');return {path:location.pathname,prompt:!!p&&p.getBoundingClientRect().height>0}})()`); if (s?.prompt) break; await wait(300); } mark('nový chat ve složce projektu', s); }
    for (let i = 0; i < 400; i++) { const c = await fetch(base + '/config/providers' + q).then((r) => r.json()).catch(() => null); const p = c?.providers?.find((x) => x.id === 'opencode-omniroute'); if (p && Object.keys(p.models || {}).length) { mark('modely načtené', { n: Object.keys(p.models).length, def: c.default }); break; } await wait(500); }
    await wait(Number(process.env.KLID_MS || 15000)); mark('klid po startu');
    const pg = await cdp.page(cdpPort, OC), ws = new WebSocket(pg.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r)); let id = 0; const wq = new Map(), net = [];
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { wq.get(d.id)?.(d.result || d); wq.delete(d.id); } else if (/^Network\.(requestWillBeSent|responseReceived|loadingFinished)$/.test(d.method)) net.push({ t: Date.now(), m: d.method.slice(8), id: d.params.requestId, url: d.params.request?.url || d.params.response?.url, method: d.params.request?.method, body: d.params.request?.postData, status: d.params.response?.status, len: d.params.encodedDataLength }); };
    const send = (method, params = {}) => new Promise((r) => { const i = ++id; wq.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    await send('Network.enable'); await send('Runtime.evaluate', { expression: `(()=>{window.__zz={};const t0=Date.now();const seen=new Set();new MutationObserver(()=>{for(const s of ['[data-component="user-message"]','[data-component="assistant-message"]','[data-component="text-part"]','[data-component="reasoning-part"]','[data-component="tool-part-wrapper"]','[data-component="session-turn"]']){if(!window.__zz[s]){const e=document.querySelector(s);if(e&&e.textContent.trim())window.__zz[s]=Date.now()}}}).observe(document.body,{childList:true,subtree:true,characterData:true});document.querySelector('[data-component="prompt-input"]').focus()})()` });
    await send('Input.insertText', { text }); await wait(500); await send('Runtime.evaluate', { expression: 'window.__enter=Date.now()' }); mark('Enter');
    for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) });
    const t0 = Date.now(), limit = Number(process.env.LIMIT_MIN || 8) * 60000; let idle = 0, started = false, ses = null;
    while (Date.now() - t0 < limit) { await wait(1000); const list = await fetch(base + '/session/status' + q).then((r) => r.json()).catch(() => null); if (!list) continue; const busy = Object.entries(list).filter(([, v]) => v.type !== 'idle'); if (busy.length) { started = true; idle = 0; ses ||= busy[0][0]; } else if (started && ++idle >= 8) break; else if (!started && Date.now() - t0 > 60000) break; }
    mark('hotovo', { ses, started }); fs.writeFileSync(path.join(OUT, 'okno.json'), JSON.stringify({ zz: await send('Runtime.evaluate', { expression: 'JSON.stringify({zz:window.__zz,enter:window.__enter})', returnByValue: true }).then((r) => r.result?.value), net }, null, 0));
    await cdp.shot(cdpPort, OC, path.join(OUT, 'okno.png')).catch(() => {});
    const all = await fetch(base + '/session' + q).then((r) => r.json()).catch(() => []); const msgs = {}; for (const x of all) msgs[x.id] = await fetch(base + `/session/${x.id}/message` + q).then((r) => r.json()).catch(() => null); fs.writeFileSync(path.join(OUT, 'relace.json'), JSON.stringify({ all, msgs }));
    fs.writeFileSync(path.join(OUT, 'config.json'), JSON.stringify(await fetch(base + '/config' + q).then((r) => r.json()), null, 1));
    const t = spawnSync('node', ['--test'], { cwd: proj, encoding: 'utf8', windowsHide: true, timeout: 60000 }); mark('testy projektu', { pass: (t.stdout.match(/pass (\d+)/) || [])[1], fail: (t.stdout.match(/fail (\d+)/) || [])[1] });
    fs.writeFileSync(path.join(OUT, 'zmeny.diff'), git('diff').stdout); await wait(12000); // záznamy OmniRoute se zapisují se zpožděním
  } catch (e) { console.log('CHYBA', e.stack); } finally {
    ac.abort(); fs.writeFileSync(path.join(OUT, 'casy.json'), JSON.stringify(T)); copyAll(); killTree(child); await wait(1500); copyAll();
    try { fs.cpSync(path.join(rep.ud, 'omniroute', 'storage.sqlite'), path.join(OUT, 'omni.sqlite')); fs.cpSync(path.join(rep.ud, 'omniroute', 'storage.sqlite-wal'), path.join(OUT, 'omni.sqlite-wal')); } catch (e) { console.log('omni db', e.code); }
    for (const d of [rep.base, work]) try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }); } catch (e) { console.log('úklid', e.code); }
    process.exit(0);
  }
})();
