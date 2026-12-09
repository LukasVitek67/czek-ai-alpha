// czek-guard: nástroj clone_site – věrná kopie webu pro designovou práci (1:1 jako vzor).
// Spustí Chrome/Edge skrytě, načte stránku (JS, lazy-load), a uloží do <projekt>/.czek/clone/<host>/:
//   offline/index.html + offline/assets/  – vykreslená stránka bez skriptů, styly/fonty/obrázky lokálně (otevře se z disku 1:1)
//   page.mhtml                            – celá stránka v jednom souboru (Chrome snapshot)
//   desktop.png, mobile.png               – snímky celé stránky
//   design.json                           – barvy, písma, velikosti, rádiusy, stíny, rozestupy, CSS proměnné, breakpointy, @font-face, osnova sekcí
// Soubor je samostatný (bez importů ze src/*.js): installGuard kopíruje jen složku guardu.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const MAX_ASSET = 6 * 1024 * 1024;
const MAX_TOTAL = 60 * 1024 * 1024;
const MAX_SHOT_H = 14000;

export function findBrowser(env = process.env) {
  if (env.CZEK_CLONE_BROWSER && fs.existsSync(env.CZEK_CLONE_BROWSER)) return env.CZEK_CLONE_BROWSER;
  if (env.AGENT_BROWSER_EXECUTABLE_PATH && fs.existsSync(env.AGENT_BROWSER_EXECUTABLE_PATH)) return env.AGENT_BROWSER_EXECUTABLE_PATH;
  const pf = env.ProgramFiles || 'C:\\Program Files'; const pf86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const c = process.platform === 'win32'
    ? [path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe')]
    : process.platform === 'darwin'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
      : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium', '/usr/bin/microsoft-edge'];
  return c.find((p) => { try { return p && fs.statSync(p).isFile(); } catch { return false; } }) || null;
}

// ---- CDP přes WebSocket (globální WebSocket: Node ≥ 22 i Bun)
function cdpClient(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0; const waiting = new Map(); const handlers = new Map();
  const ready = new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('CDP: spojení s prohlížečem selhalo')); });
  ws.onmessage = (m) => {
    let d; try { d = JSON.parse(m.data); } catch { return; }
    if (d.id && waiting.has(d.id)) { const w = waiting.get(d.id); waiting.delete(d.id); d.error ? w.rej(new Error(`${w.method}: ${d.error.message}`)) : w.res(d.result); }
    else if (d.method) for (const h of handlers.get(d.method) || []) { try { h(d.params); } catch {} }
  };
  ws.onclose = () => { for (const w of waiting.values()) w.rej(new Error('CDP: spojení se zavřelo')); waiting.clear(); };
  return {
    ready,
    send: (method, params = {}, ms = 30000) => new Promise((res, rej) => {
      const i = ++id; const t = setTimeout(() => { waiting.delete(i); rej(new Error(`${method}: časový limit`)); }, ms);
      waiting.set(i, { method, res: (v) => { clearTimeout(t); res(v); }, rej: (e) => { clearTimeout(t); rej(e); } });
      ws.send(JSON.stringify({ id: i, method, params }));
    }),
    on: (method, fn) => { if (!handlers.has(method)) handlers.set(method, []); handlers.get(method).push(fn); },
    close: () => { try { ws.close(); } catch {} },
  };
}

// ---- skript běžící ve stránce: design tokeny + osnova (vrací JSON)
const EXTRACT = `(() => {
  const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([v, c]) => ({ value: v, count: c }));
  const inc = (m, k) => { if (k && k !== 'none' && k !== 'normal' && k !== '0px') m.set(k, (m.get(k) || 0) + 1); };
  const colors = { text: new Map(), background: new Map(), border: new Map() };
  const fonts = new Map(), sizes = new Map(), weights = new Map(), lines = new Map(), tracking = new Map(), radii = new Map(), shadows = new Map(), space = new Map(), gaps = new Map();
  const visible = (c) => c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent';
  const els = [...document.querySelectorAll('body, body *')].slice(0, 5000);
  for (const el of els) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none') continue;
    const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (hasText) { inc(colors.text, cs.color); inc(fonts, cs.fontFamily); inc(sizes, cs.fontSize); inc(weights, cs.fontWeight); inc(lines, cs.lineHeight); inc(tracking, cs.letterSpacing); }
    if (visible(cs.backgroundColor)) inc(colors.background, cs.backgroundColor);
    if (parseFloat(cs.borderTopWidth) > 0 && visible(cs.borderTopColor)) inc(colors.border, cs.borderTopColor);
    inc(radii, cs.borderTopLeftRadius); inc(shadows, cs.boxShadow);
    for (const p of ['paddingTop', 'paddingLeft', 'marginTop', 'marginBottom']) { const v = cs[p]; if (v && v !== '0px' && v !== 'auto') inc(space, v); }
    if (cs.display.includes('flex') || cs.display.includes('grid')) inc(gaps, cs.rowGap);
  }
  const root = getComputedStyle(document.documentElement);
  const vars = {}; const media = new Set(); const fontFaces = []; let keyframes = 0;
  const walk = (rules) => { for (const r of rules) {
    try {
      if (r.type === 1 && /^(:root|html|body)$/.test(r.selectorText || '')) { for (const p of r.style) { if (p.startsWith('--')) vars[p] = r.style.getPropertyValue(p).trim(); } }
      else if (r.type === 4) { media.add(r.conditionText || r.media.mediaText); walk(r.cssRules); }
      else if (r.type === 5) fontFaces.push({ family: r.style.getPropertyValue('font-family').replace(/["']/g, ''), weight: r.style.getPropertyValue('font-weight'), style: r.style.getPropertyValue('font-style'), src: r.style.getPropertyValue('src').slice(0, 300) });
      else if (r.type === 7) keyframes++;
      else if (r.cssRules) walk(r.cssRules);
    } catch {}
  } };
  for (const sh of document.styleSheets) { try { walk(sh.cssRules); } catch {} }
  const rect = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y + scrollY), w: Math.round(r.width), h: Math.round(r.height) }; };
  const outline = [...document.querySelectorAll('header, nav, main, section, article, aside, footer, [role=banner], [role=navigation]')].slice(0, 40).map((el) => {
    const cs = getComputedStyle(el); const h = el.querySelector('h1, h2, h3');
    return { tag: el.tagName.toLowerCase(), id: el.id || undefined, class: String(el.className || '').slice(0, 80) || undefined, ...rect(el), background: cs.backgroundColor, heading: h ? h.textContent.trim().slice(0, 90) : undefined };
  });
  const headings = [...document.querySelectorAll('h1, h2, h3')].slice(0, 30).map((h) => { const cs = getComputedStyle(h); return { tag: h.tagName.toLowerCase(), text: h.textContent.trim().slice(0, 90), font: cs.fontFamily.split(',')[0].trim(), size: cs.fontSize, weight: cs.fontWeight, lineHeight: cs.lineHeight, letterSpacing: cs.letterSpacing, color: cs.color }; });
  const buttons = [...document.querySelectorAll('a[class*=btn], a[class*=button], button, [role=button]')].slice(0, 12).map((b) => { const cs = getComputedStyle(b); return { text: b.textContent.trim().slice(0, 40), background: cs.backgroundColor, color: cs.color, radius: cs.borderTopLeftRadius, padding: cs.padding, font: cs.fontSize + ' ' + cs.fontWeight, border: cs.borderTopWidth + ' ' + cs.borderTopColor }; });
  const images = [...document.images].slice(0, 40).map((i) => ({ src: i.currentSrc || i.src, alt: (i.alt || '').slice(0, 60), ...rect(i) }));
  const links = [...document.querySelectorAll('nav a, header a')].slice(0, 20).map((a) => a.textContent.trim().slice(0, 40)).filter(Boolean);
  const clone = document.documentElement.cloneNode(true);
  clone.querySelectorAll('script, noscript, iframe, object, embed, link[rel=preload], link[rel=modulepreload], link[rel=prefetch], link[rel=dns-prefetch], link[rel=preconnect]').forEach((n) => n.remove());
  clone.querySelectorAll('[onclick], [onload], [onerror]').forEach((n) => { n.removeAttribute('onclick'); n.removeAttribute('onload'); n.removeAttribute('onerror'); });
  return {
    title: document.title, lang: document.documentElement.lang || '', viewport: { w: innerWidth, h: innerHeight }, page: { w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight },
    bodyBackground: getComputedStyle(document.body).backgroundColor, htmlBackground: root.backgroundColor,
    colors: { text: top(colors.text, 10), background: top(colors.background, 10), border: top(colors.border, 6) },
    typography: { families: top(fonts, 6), sizes: top(sizes, 14), weights: top(weights, 6), lineHeights: top(lines, 8), letterSpacing: top(tracking, 5) },
    radii: top(radii, 6), shadows: top(shadows, 6), spacing: top(space, 14), gaps: top(gaps, 6),
    cssVariables: vars, mediaQueries: [...media].slice(0, 30), fontFaces: fontFaces.slice(0, 30), keyframes,
    outline, headings, buttons, images, navLinks: links, html: '<!DOCTYPE html>\\n' + clone.outerHTML,
  };
})()`;

const extOf = (mime, url) => {
  const m = String(mime || '').toLowerCase();
  const map = { 'text/css': 'css', 'font/woff2': 'woff2', 'font/woff': 'woff', 'font/ttf': 'ttf', 'font/otf': 'otf', 'application/font-woff2': 'woff2', 'application/font-woff': 'woff', 'application/x-font-ttf': 'ttf', 'image/svg+xml': 'svg', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/avif': 'avif', 'image/gif': 'gif', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico' };
  if (map[m]) return map[m];
  const e = (() => { try { return path.extname(new URL(url).pathname).slice(1).toLowerCase(); } catch { return ''; } })();
  return /^[a-z0-9]{2,5}$/.test(e) ? e : 'bin';
};

/** Přepíše odkazy na stažené soubory na relativní cesty (HTML i CSS). map: absolutní URL → název souboru v assets/. */
export function rewriteUrls(text, baseUrl, map, prefix, kind) {
  const local = (u) => { try { const a = new URL(u.trim(), baseUrl); a.hash = ''; const f = map.get(a.href); return f ? prefix + f : null; } catch { return null; } };
  let out = text.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (all, q, u) => { if (/^data:/i.test(u)) return all; const l = local(u); return l ? `url(${q}${l}${q})` : (kind === 'css' ? `url(${q}${new URL(u.trim(), baseUrl).href}${q})` : all); });
  if (kind === 'html') {
    out = out.replace(/\b(src|href|poster|data-src)=("([^"]*)"|'([^']*)')/gi, (all, attr, val, a, b) => {
      const u = a ?? b ?? ''; if (!u || /^(data:|#|mailto:|tel:|javascript:)/i.test(u)) return all;
      const l = local(u); if (l) return `${attr}="${l}"`;
      try { return `${attr}="${new URL(u, baseUrl).href}"`; } catch { return all; }
    });
    out = out.replace(/\bsrcset=("([^"]*)"|'([^']*)')/gi, (all, val, a, b) => {
      const parts = (a ?? b ?? '').split(',').map((p) => p.trim()).filter(Boolean).map((p) => { const [u, ...rest] = p.split(/\s+/); if (/^data:/i.test(u)) return p; const l = local(u); let full = l; if (!full) { try { full = new URL(u, baseUrl).href; } catch { full = u; } } return [full, ...rest].join(' '); });
      return `srcset="${parts.join(', ')}"`;
    });
  }
  return out;
}

const nameFor = (url, ext) => `${crypto.createHash('sha1').update(url).digest('hex').slice(0, 10)}.${ext}`;

/**
 * Zkopíruje web. Vrací { dir, files, summary, design }.
 * @param {{url:string, dir:string, width?:number, mobile?:boolean, log?:(m:string)=>void, signal?:AbortSignal}} o
 */
export async function cloneSite(o) {
  let u;
  try { u = new URL(o.url); } catch { throw new Error('Neplatná adresa: ' + o.url); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('Jen adresy http:// a https://');
  // Framer (šablony z Marketplace, weby *.framer.website/app): podmínky Frameru zakazují automatické kopírování obsahu
  // (Acceptable Use Policy §2.17) → jen předloha: prohlédnout nástrojem browser a postavit vlastním kódem.
  if (/(^|\.)framer\.(com|website|app|ai|media|photos|wiki)$/i.test(u.hostname) || /(^|\.)framerusercontent\.com$/i.test(u.hostname)) {
    throw new Error('Weby a šablony na Frameru clone_site nekopíruje (podmínky Frameru zakazují automatické kopírování). Prohlédni si je nástrojem browser (snapshot, shot) a postav podobný web vlastním kódem a vlastním obsahem.');
  }
  const exe = findBrowser();
  if (!exe) throw new Error('Nenašel jsem Chrome ani Edge (nastav CZEK_CLONE_BROWSER na cestu k prohlížeči).');
  const width = Math.max(320, Math.min(2560, Number(o.width) || 1440));
  const host = u.hostname.replace(/[^a-z0-9.-]/gi, '_').slice(0, 60) || 'site';
  const out = path.join(o.dir, '.czek', 'clone', host);
  fs.rmSync(out, { recursive: true, force: true });
  const assetDir = path.join(out, 'offline', 'assets');
  fs.mkdirSync(assetDir, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-clone-'));
  const child = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--mute-audio', '--disable-extensions', 'about:blank'],
    { stdio: 'ignore', windowsHide: true });
  let cdp = null;
  const cleanup = () => { try { cdp?.close(); } catch {} try { child.kill(); } catch {} setTimeout(() => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} }, 1500); };
  try {
    let port = 0;
    for (let i = 0; i < 100 && !port; i++) {
      if (o.signal?.aborted) throw new Error('Zrušeno');
      try { const t = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; port = Number(t) || 0; } catch {}
      if (!port) await sleep(150);
    }
    if (!port) throw new Error('Prohlížeč nenaběhl (DevToolsActivePort).');
    let targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    let page = targets.find((t) => t.type === 'page');
    if (!page) page = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    cdp = cdpClient(page.webSocketDebuggerUrl);
    await cdp.ready;
    const send = cdp.send;
    await send('Page.enable'); await send('Network.enable'); await send('Runtime.enable');
    const ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    await send('Emulation.setUserAgentOverride', { userAgent: String(ver['User-Agent'] || '').replace('HeadlessChrome', 'Chrome') });
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });

    // odpovědi: css, fonty, obrázky (těla se stáhnou až po načtení)
    const resp = new Map(); let inflight = 0; let lastNet = Date.now();
    cdp.on('Network.requestWillBeSent', () => { inflight++; lastNet = Date.now(); });
    cdp.on('Network.loadingFailed', () => { inflight = Math.max(0, inflight - 1); lastNet = Date.now(); });
    cdp.on('Network.responseReceived', (p) => { resp.set(p.requestId, { url: p.response.url, mime: p.response.mimeType, status: p.response.status, type: p.type }); });
    cdp.on('Network.loadingFinished', (p) => { inflight = Math.max(0, inflight - 1); lastNet = Date.now(); const r = resp.get(p.requestId); if (r) r.done = true; });

    const loaded = new Promise((res) => cdp.on('Page.loadEventFired', res));
    const nav = await send('Page.navigate', { url: u.href });
    if (nav.errorText) throw new Error(`Stránku se nepodařilo načíst (${nav.errorText}): ${u.href}`);
    await Promise.race([loaded, sleep(35000)]);
    const t0 = Date.now();
    while ((inflight > 0 || Date.now() - lastNet < 900) && Date.now() - t0 < 12000) await sleep(150);
    // projít stránku dolů (lazy-load obrázků a animace při scrollu), pak nahoru
    await send('Runtime.evaluate', { expression: `(async () => { const h = () => document.documentElement.scrollHeight; for (let y = 0; y < Math.min(h(), 30000); y += 500) { scrollTo(0, y); await new Promise(r => setTimeout(r, 120)); } scrollTo(0, 0); await new Promise(r => setTimeout(r, 400)); })()`, awaitPromise: true }, 60000).catch(() => {});
    const t1 = Date.now();
    while ((inflight > 0 || Date.now() - lastNet < 700) && Date.now() - t1 < 8000) await sleep(150);

    const mainDoc = [...resp.values()].find((r) => r.type === 'Document');
    if (mainDoc && mainDoc.status >= 400) throw new Error(`Server vrátil HTTP ${mainDoc.status} pro ${u.href}`);
    const ex = await send('Runtime.evaluate', { expression: EXTRACT, returnByValue: true }, 60000);
    if (ex.exceptionDetails) throw new Error('Čtení stránky selhalo: ' + (ex.exceptionDetails.exception?.description || ex.exceptionDetails.text));
    const design = ex.result.value;
    const finalUrl = (await send('Runtime.evaluate', { expression: 'location.href', returnByValue: true })).result.value || u.href;

    // soubory: css, fonty, obrázky
    const map = new Map(); let total = 0; const saved = [];
    const want = [...resp.entries()].filter(([, r]) => r.done && r.status >= 200 && r.status < 300 && /^(Stylesheet|Font|Image)$/.test(r.type)).slice(0, 400);
    const bodies = new Map();
    for (const [rid, r] of want) {
      try {
        const b = await send('Network.getResponseBody', { requestId: rid }, 15000);
        const buf = b.base64Encoded ? Buffer.from(b.body, 'base64') : Buffer.from(b.body, 'utf8');
        if (buf.length > MAX_ASSET || total + buf.length > MAX_TOTAL) continue;
        const a = new URL(r.url); a.hash = '';
        if (map.has(a.href)) continue;
        total += buf.length;
        const ext = extOf(r.mime, r.url); const name = nameFor(a.href, ext);
        map.set(a.href, name); bodies.set(name, { buf, ext, url: a.href });
      } catch {}
    }
    for (const [name, b] of bodies) {
      let data = b.buf;
      if (b.ext === 'css') data = Buffer.from(rewriteUrls(b.buf.toString('utf8'), b.url, map, '', 'css'), 'utf8');
      fs.writeFileSync(path.join(assetDir, name), data); saved.push(name);
    }
    // <link rel=stylesheet> a ostatní odkazy v HTML → lokální soubory; ostatní relativní odkazy → absolutní
    let html = rewriteUrls(design.html, finalUrl, map, 'assets/', 'html');
    html = html.replace(/<head([^>]*)>/i, `<head$1>\n<meta charset="utf-8">\n<!-- kopie ${finalUrl} (${new Date().toISOString().slice(0, 10)}), skripty odstraněny, jen vzhled -->`);
    fs.writeFileSync(path.join(out, 'offline', 'index.html'), html);
    delete design.html;

    // snímky + mhtml
    const metrics = await send('Page.getLayoutMetrics');
    const fullH = Math.min(MAX_SHOT_H, Math.ceil(metrics.cssContentSize?.height || metrics.contentSize.height));
    const shot = async (file, w) => {
      const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: w, height: Math.max(200, fullH), scale: 1 } }, 60000);
      fs.writeFileSync(path.join(out, file), Buffer.from(r.data, 'base64'));
    };
    await shot('desktop.png', width);
    try { const m = await send('Page.captureSnapshot', { format: 'mhtml' }, 60000); fs.writeFileSync(path.join(out, 'page.mhtml'), m.data); } catch {}
    if (o.mobile !== false) {
      await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      await sleep(900);
      const mm = await send('Page.getLayoutMetrics');
      const mh = Math.min(MAX_SHOT_H, Math.ceil(mm.cssContentSize?.height || mm.contentSize.height));
      const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: 390, height: Math.max(200, mh), scale: 1 } }, 60000);
      fs.writeFileSync(path.join(out, 'mobile.png'), Buffer.from(r.data, 'base64'));
    }
    fs.writeFileSync(path.join(out, 'design.json'), JSON.stringify({ url: finalUrl, ...design }, null, 2));
    return { dir: out, url: finalUrl, assets: saved.length, bytes: total, design, files: fs.readdirSync(out) };
  } finally { cleanup(); }
}

const short = (arr, n = 6) => (arr || []).slice(0, n).map((x) => x.value).join(' | ');

/** Stručný text pro agenta (celé hodnoty jsou v design.json). */
export function summarize(r) {
  const d = r.design;
  const rel = (f) => path.join(r.dir, f);
  return [
    `Cloned ${r.url} → ${r.dir}`,
    `Files: offline/index.html (renders from disk, scripts removed, ${r.assets} local assets, ${(r.bytes / 1024 / 1024).toFixed(1)} MB), page.mhtml, desktop.png${r.files.includes('mobile.png') ? ', mobile.png' : ''}, design.json (all tokens).`,
    `Title: ${d.title || '-'} · page ${d.page.w}×${d.page.h}px · body background ${d.bodyBackground}`,
    `Fonts: ${short(d.typography.families, 4)}`,
    `Font sizes: ${short(d.typography.sizes, 10)} · weights ${short(d.typography.weights, 5)} · line-heights ${short(d.typography.lineHeights, 4)}`,
    `Text colors: ${short(d.colors.text, 6)}`,
    `Backgrounds: ${short(d.colors.background, 6)}`,
    `Borders: ${short(d.colors.border, 3) || '-'} · radii ${short(d.radii, 4) || '-'}`,
    `Shadows: ${short(d.shadows, 3) || '-'}`,
    `Spacing scale (px): ${short(d.spacing, 10)}`,
    `Breakpoints: ${(d.mediaQueries || []).slice(0, 6).join(' | ') || '-'}`,
    `CSS variables: ${Object.keys(d.cssVariables || {}).length}${Object.keys(d.cssVariables || {}).length ? ' (' + Object.entries(d.cssVariables).slice(0, 5).map(([k, v]) => `${k}: ${v}`).join('; ') + ')' : ''}`,
    `Sections: ${(d.outline || []).slice(0, 10).map((s) => `${s.tag}${s.heading ? ` "${s.heading}"` : ''} ${s.w}×${s.h}`).join(' → ')}`,
    `Look at ${rel('desktop.png')} (and mobile.png) first, then rebuild with the exact values from design.json and the CSS in offline/assets/*.css.`,
  ].join('\n');
}

const FOOT = '\n\nUse this as a design reference: rebuild the layout, spacing, type and color system with your own markup and the user\'s real content. Do not republish the other site\'s text, logos, photos or brand marks, and do not deliver the scraped files as the product.';

/** Nástroj clone_site pro OpenCode (plug = @opencode-ai/plugin). */
export function cloneSiteTool(plug, ctx) {
  const z = plug.tool.schema;
  return plug.tool({
    description: [
      'Make a faithful local copy of a live website to use as a design reference (1:1 layout, typography, colors, spacing).',
      'Opens the page in a hidden Chrome/Edge, runs its JavaScript, scrolls it to load lazy content and saves into <project>/.czek/clone/<host>/: offline/index.html (opens from disk, styles/fonts/images local), desktop.png and mobile.png full-page screenshots, page.mhtml and design.json (every font, size, color, radius, shadow, spacing value, CSS variable, breakpoint, section outline).',
      'Use it when the user wants a page "like site X", a 1:1 recreation or a redesign based on an existing site. After it runs: look at desktop.png, read design.json and the CSS in offline/assets, then build the page with the exact values. Compare your result with the screenshot (agent-browser or look) and fix differences.',
      'Only for study and for sites the user owns or may copy; keep the user\'s own text and images in the result.',
    ].join('\n'),
    args: {
      url: z.string().describe('Full http(s) address of the page to copy.'),
      width: z.number().optional().describe('Desktop viewport width in px (default 1440).'),
      mobile: z.boolean().optional().describe('Also capture a 390 px mobile screenshot (default true).'),
    },
    async execute(args, toolCtx) {
      const dir = toolCtx?.directory || ctx?.directory || process.cwd();
      try {
        const r = await cloneSite({ url: args.url, dir, width: args.width, mobile: args.mobile, signal: toolCtx?.abort });
        return summarize(r) + FOOT;
      } catch (e) {
        return `clone_site failed: ${e.message}. Try agent-browser to open the page and read its HTML and styles instead.`;
      }
    },
  });
}
