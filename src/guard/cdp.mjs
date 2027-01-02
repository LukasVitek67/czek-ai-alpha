// Skrytý Chrome/Edge bez závislostí (CDP přes WebSocket): pro kontrolu webu po práci agenta (webcheck.mjs) a pro test/bench-real.
// Vždy vlastní dočasný profil, nikdy profil uživatele; žádné okno.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Nainstalovaný Chrome, Edge nebo Chromium (pro všechny nástroje včetně clone_site); nastavená cesta má přednost. */
export function findBrowser(env = process.env) {
  const dirs = process.platform === 'win32' ? [env.PROGRAMFILES || env.ProgramFiles || 'C:\\Program Files', env['PROGRAMFILES(X86)'] || env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', env.LOCALAPPDATA].filter(Boolean) : [];
  const win = ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe'].flatMap((exe) => dirs.map((d) => path.join(d, exe)));
  const nix = ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium', '/usr/bin/microsoft-edge', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  return [env.CZEK_BROWSER, env.CZEK_CLONE_BROWSER, env.AGENT_BROWSER_EXECUTABLE_PATH, ...win, ...nix]
    .map((f) => (typeof f === 'string' ? f.trim().replace(/^"+|"+$/g, '') : ''))
    .find((f) => f && fs.existsSync(f)) || null;
}

export async function openBrowser({ bin = findBrowser(), width = 1280, height = 800, timeoutMs = 15000 } = {}) {
  if (!bin) throw new Error('no browser');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-web-'));
  const child = spawn(bin, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking',
    '--disable-sync', '--mute-audio', '--hide-scrollbars', '--enable-unsafe-swiftshader', `--window-size=${width},${height}`, 'about:blank'], { stdio: 'ignore', windowsHide: true });
  let dead = false;
  child.on('error', () => { dead = true; });
  child.on('exit', () => { dead = true; });
  let ws = null;
  const gone = (ms) => dead || !child.pid ? Promise.resolve(true) : new Promise((r) => { const t = setTimeout(() => r(false), ms); t.unref?.(); child.once('exit', () => { clearTimeout(t); r(true); }); });
  // Zavřít slušně: `taskkill /T` zabil nejdřív síťovou službu, Chrome ji spustil znovu a ta zůstala viset napůl spuštěná i s profilem
  // 6–18 MB (25. 12. 2026: 69 procesů a 63 složek po jednom dni). Násilím až když do 3 s neskončí, a jen hlavní proces.
  const close = async () => {
    if (ws?.readyState === 1) { try { ws.send(JSON.stringify({ id: 1e9, method: 'Browser.close' })); } catch {} }
    if (!(await gone(ws?.readyState === 1 ? 3000 : 0))) { try { child.kill('SIGKILL'); } catch {} await gone(2000); }
    try { ws?.close(); } catch {}
    for (let i = 0; i < 15; i++) { try { fs.rmSync(profile, { recursive: true, force: true }); break; } catch { await sleep(200); } }
  };
  try {
    const portFile = path.join(profile, 'DevToolsActivePort');
    let info = '';
    for (const t0 = Date.now(); Date.now() - t0 < timeoutMs && !dead; await sleep(60)) { try { info = fs.readFileSync(portFile, 'utf8'); if (info.includes('\n/')) break; } catch {} }
    if (!info.includes('\n/')) throw new Error('browser did not start');
    const [port, wsPath] = info.trim().split('\n');
    ws = new WebSocket(`ws://127.0.0.1:${port}${wsPath}`);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('browser connection failed')); });
  } catch (e) { await close(); throw e; }

  let id = 0;
  const waiting = new Map();
  const subs = new Map();
  const failWaiting = (err) => {
    for (const [k, w] of waiting) { waiting.delete(k); clearTimeout(w.t); w.rej(err); }
  };
  ws.onclose = () => failWaiting(new Error('browser connection closed'));
  ws.onerror = () => failWaiting(new Error('browser connection error'));
  ws.onmessage = (m) => {
    let d;
    try { d = JSON.parse(m.data); } catch { return; }
    if (d.id) { const w = waiting.get(d.id); waiting.delete(d.id); if (w) { clearTimeout(w.t); d.error ? w.rej(new Error(d.error.message)) : w.res(d.result); } return; }
    subs.get(d.sessionId)?.(d.method, d.params);
  };
  const send = (method, params = {}, sessionId, ms = 15000) => new Promise((res, rej) => {
    if (ws.readyState !== 1) return rej(new Error(`browser connection closed: ${method}`));
    const n = ++id;
    const t = setTimeout(() => { waiting.delete(n); rej(new Error(`timeout: ${method}`)); }, ms);
    t.unref?.();
    waiting.set(n, { res, rej, t });
    try { ws.send(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) })); }
    catch (e) { waiting.delete(n); clearTimeout(t); rej(e); }
  });

  /** Nová stránka; events sbírá výjimky, console.error a nenačtené soubory. */
  async function newPage({ w = width, h = height, mobile = false, readOnlyOrigin } = {}) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p, ms) => send(m, p, sessionId, ms);
    const events = { errors: [], failed: [], dialogs: [] };
    const reqs = new Map();
    let loaded = () => {};
    subs.set(sessionId, (method, p) => {
      if (method === 'Runtime.exceptionThrown') { const e = p.exceptionDetails; const f = e.stackTrace?.callFrames?.[0]; events.errors.push(`${String(e.exception?.description || e.text).split('\n')[0]}${e.url || f ? ` (${path.basename(decodeURIComponent((e.url || f.url).split('?')[0]))}:${(e.lineNumber ?? f?.lineNumber ?? 0) + 1})` : ''}`); }
      else if (method === 'Runtime.consoleAPICalled' && p.type === 'error') events.errors.push('console.error: ' + p.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300));
      else if (method === 'Log.entryAdded' && p.entry.level === 'error' && p.entry.source !== 'network') events.errors.push(p.entry.text.slice(0, 300));
      else if (method === 'Fetch.requestPaused') {
        let local = false;
        try { local = new URL(p.request.url).origin === readOnlyOrigin; } catch {}
        const ok = local && ['GET', 'HEAD'].includes(p.request.method);
        s(ok ? 'Fetch.continueRequest' : 'Fetch.failRequest', { requestId: p.requestId, ...(ok ? {} : { errorReason: 'BlockedByClient' }) }).catch(() => {});
      }
      else if (method === 'Network.requestWillBeSent') reqs.set(p.requestId, p.request.url);
      else if (method === 'Network.loadingFailed' && !p.canceled) events.failed.push(`${reqs.get(p.requestId) || '?'} ${p.blockedReason || p.errorText}`);
      else if (method === 'Network.responseReceived' && p.response.status >= 400) events.failed.push(`${p.response.url} HTTP ${p.response.status}`);
      else if (method === 'Page.javascriptDialogOpening') { events.dialogs.push(p.message.slice(0, 200)); s('Page.handleJavaScriptDialog', { accept: true, promptText: '' }).catch(() => {}); }
      else if (method === 'Page.loadEventFired') loaded();
    });
    await Promise.all([s('Page.enable'), s('Runtime.enable'), s('Log.enable'), s('Network.enable'), s('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile }), s('Emulation.setFocusEmulationEnabled', { enabled: true })]);
    if (readOnlyOrigin) {
      await s('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
    }
    const page = {
      events,
      async goto(url, ms = 12000) {
        let timer;
        const p = new Promise((r) => {
          const done = () => { clearTimeout(timer); loaded = () => {}; r(); };
          loaded = done;
          timer = setTimeout(done, ms);
          timer.unref?.();
        });
        try {
          const r = await s('Page.navigate', { url });
          if (r.errorText) { clearTimeout(timer); loaded = () => {}; throw new Error(r.errorText); }
          await p;
        } finally { clearTimeout(timer); }
      },
      async eval(js, ms = 8000) { const r = await s('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true, userGesture: true }, ms); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; },
      async click(x, y) { await s('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); for (const type of ['mousePressed', 'mouseReleased']) await s('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); },
      async move(x, y) { await s('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); },
      async key(key, { hold = 30, code, text } = {}) {
        const k = { Enter: [13, 'Enter', '\r'], Escape: [27, 'Escape'], ArrowUp: [38, 'ArrowUp'], ArrowDown: [40, 'ArrowDown'], ArrowLeft: [37, 'ArrowLeft'], ArrowRight: [39, 'ArrowRight'], ' ': [32, 'Space', ' '] }[key] || [key.toUpperCase().charCodeAt(0), /[a-z]/i.test(key) ? 'Key' + key.toUpperCase() : /\d/.test(key) ? 'Digit' + key : '', key];
        const base = { key, code: code || k[1], windowsVirtualKeyCode: k[0] };
        await s('Input.dispatchKeyEvent', { type: 'keyDown', ...base, ...(text ?? k[2] ? { text: text ?? k[2] } : {}) }); await sleep(hold); await s('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
      },
      async size(w2, h2, m2 = false) { await s('Emulation.setDeviceMetricsOverride', { width: w2, height: h2, deviceScaleFactor: 1, mobile: m2 }); },
      async shot(o = {}) { const r = await s('Page.captureScreenshot', { format: 'jpeg', quality: 70, ...(o.full ? { captureBeyondViewport: true, clip: { x: 0, y: 0, width: o.w || w, height: Math.min(o.full, 9000), scale: o.scale || 1 } } : {}) }, 20000); return Buffer.from(r.data, 'base64'); },
      /** Má prvek (nebo některý z jeho předků) obsluhu kliknutí? Nejisté = ano. */
      async hasListener(js) {
        try {
          const { result } = await s('Runtime.evaluate', { expression: `(()=>{const a=[];for(let e=${js};e;e=e.parentNode||e.host)a.push(e);a.push(window);return a})()` });
          const { result: props } = await s('Runtime.getProperties', { objectId: result.objectId, ownProperties: true });
          for (const p of props) if (/^\d+$/.test(p.name) && p.value?.objectId) { const { listeners } = await s('DOMDebugger.getEventListeners', { objectId: p.value.objectId }); if (listeners.some((l) => /^(click|mouse(down|up)|pointer(down|up)|touch(start|end))$/.test(l.type))) return true; }
          return false;
        } catch { return true; }
      },
      wait: sleep,
      async close() { loaded(); subs.delete(sessionId); await send('Target.closeTarget', { targetId }).catch(() => {}); },
    };
    return page;
  }
  /** Kolik různých odstínů je na snímku (černá obrazovka = pár). */
  async function shades(jpeg) {
    const p = await newPage({ w: 100, h: 100 });
    try { return await p.eval(`(async()=>{const b=await createImageBitmap(new Blob([Uint8Array.from(atob('${jpeg.toString('base64')}'),c=>c.charCodeAt(0))]));const c=new OffscreenCanvas(96,60),x=c.getContext('2d');x.drawImage(b,0,0,96,60);const d=x.getImageData(0,0,96,60).data,s=new Set();for(let i=0;i<d.length;i+=4)s.add((d[i]>>3)<<10|(d[i+1]>>3)<<5|d[i+2]>>3);return s.size})()`); } finally { await p.close(); }
  }
  return { newPage, close, shades };
}
