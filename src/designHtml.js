'use strict';
// Návrh napsaný jako HTML → skutečné vrstvy FigCraftu (rámy, texty, obrázky, vektory). Modely HTML umějí, příkazy
// FigCraftu většinou ne (19. 12.: 5 z 5 dávek odmítnutých). Stránka se vykreslí ve skrytém okně, změří se skutečné
// rozměry a styly prvků a vznikne z nich strom pro node.create {children}.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const MAX_LAYERS = 1500, MAX_IMAGES = 60;

/** Běží ve stránce: viditelný DOM → strom {type, name, x, y, width, height, props, children, img?, svg?}. */
function readPage(maxLayers) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
  const hex = (c) => { // každý zápis barvy (oklch, color-mix…) → #RRGGBBAA; průhledná → null
    if (!c || c === 'transparent' || /^rgba\(.*, 0\)$/.test(c)) return null;
    cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data;
    return d[3] ? '#' + [...(d[3] === 255 ? [d[0], d[1], d[2]] : d)].map((v) => v.toString(16).padStart(2, '0')).join('') : null;
  };
  const r1 = (n) => Math.round(n * 100) / 100, px = (v) => parseFloat(v) || 0;
  const split = (s) => { const o = []; let d = 0, b = ''; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && !d) { o.push(b.trim()); b = ''; } else b += ch; } if (b.trim()) o.push(b.trim()); return o; };
  const gradient = (s) => {
    const m = /^(?:repeating-)?(linear|radial)-gradient\((.*)\)$/s.exec(s); if (!m) return null;
    const p = split(m[2]); let a = 180;
    if (m[1] === 'linear') {
      const deg = /^(-?[\d.]+)deg$/.exec(p[0]), to = /^to (.+)$/.exec(p[0]);
      if (deg) { a = +deg[1]; p.shift(); } else if (to) { a = { top: 0, right: 90, bottom: 180, left: 270, 'top right': 45, 'right top': 45, 'bottom right': 135, 'right bottom': 135, 'bottom left': 225, 'left bottom': 225, 'top left': 315, 'left top': 315 }[to[1]] ?? 180; p.shift(); }
    } else if (/circle|ellipse|\bat\b|side|corner/.test(p[0])) p.shift();
    const st = p.map((x) => { const k = /^(.*?)(?:\s+(-?[\d.]+)%)?(?:\s+-?[\d.]+%)?$/.exec(x); return { color: hex(k[1]) || '#00000000', position: k[2] == null ? null : Math.max(0, Math.min(1, k[2] / 100)) }; });
    if (st.length < 2) return null;
    st.forEach((x, i) => { if (x.position == null) x.position = i / (st.length - 1); });
    const t = a * Math.PI / 180, dx = Math.sin(t) / 2, dy = -Math.cos(t) / 2;
    return m[1] === 'linear' ? { type: 'linearGradient', stops: st, from: [r1(0.5 - dx), r1(0.5 - dy)], to: [r1(0.5 + dx), r1(0.5 + dy)] } : { type: 'radialGradient', stops: st };
  };
  const shadows = (s) => (!s || s === 'none' ? [] : split(s).map((x) => {
    const inset = /\binset\b/.test(x), c = /(rgba?\([^)]*\)|[a-z]+\([^)]*\)|#[0-9a-f]+)/i.exec(x), n = x.replace(c ? c[0] : '', '').match(/-?[\d.]+px/g) || [];
    return { type: inset ? 'innerShadow' : 'dropShadow', color: hex(c ? c[0] : '#000') || '#00000000', offset: [px(n[0]), px(n[1])], radius: px(n[2]), spread: px(n[3]) };
  }).filter((e) => e.color !== '#00000000'));
  let count = 0, cut = 0;
  const INLINE = /^(inline|contents)$/, SKIP = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|LINK|META|HEAD|TITLE|BR|SOURCE|TRACK)$/;
  const label = (el) => { const t = el.tagName.toLowerCase(), c = typeof el.className === 'string' ? el.className.trim().split(/\s+/)[0] : ''; return (el.getAttribute('data-name') || el.getAttribute('aria-label') || (el.id ? `${t} #${el.id}` : c ? `${t} .${c}` : t)).slice(0, 60); };
  const textProps = (cs) => {
    const p = { fontFamily: cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(), fontWeight: +cs.fontWeight || 400, fontSize: r1(px(cs.fontSize)), textFills: hex(cs.webkitTextFillColor || cs.color) || hex(cs.color) || '#000000' };
    if (cs.lineHeight !== 'normal') p.lineHeight = r1(px(cs.lineHeight)); if (px(cs.letterSpacing)) p.letterSpacing = r1(px(cs.letterSpacing));
    if (/underline/.test(cs.textDecorationLine)) p.textDecoration = 'underline'; else if (/line-through/.test(cs.textDecorationLine)) p.textDecoration = 'strikethrough';
    if (cs.fontStyle !== 'normal') { p.fontStyle = ({ 300: 'Light ', 500: 'Medium ', 600: 'SemiBold ', 700: 'Bold ', 800: 'ExtraBold ', 900: 'Black ' }[p.fontWeight] || '') + 'Italic'; delete p.fontWeight; } return p;
  };
  const cased = (s, cs) => (cs.textTransform === 'uppercase' ? s.toLocaleUpperCase() : cs.textTransform === 'lowercase' ? s.toLocaleLowerCase() : cs.textTransform === 'capitalize' ? s.replace(/(^|\s)(\p{L})/gu, (m) => m.toLocaleUpperCase()) : s);
  /** Text (uzly za sebou v jednom bloku) → jedna vrstva se stejným zalomením řádků jako v prohlížeči. */
  const textNode = (nodes, cs, ox, oy, block) => {
    const lines = []; let L = Infinity, T = Infinity, R = -Infinity, B = -Infinity; const rg = document.createRange();
    for (const n of nodes) {
      const s = n.data, st = getComputedStyle(n.parentElement), pre = getComputedStyle(n.parentElement).whiteSpace === 'pre';
      for (const m of s.matchAll(pre ? /[^\n]+/g : /\S+/g)) {
        rg.setStart(n, m.index); rg.setEnd(n, m.index + m[0].length); const q = rg.getClientRects()[0]; if (!q || !q.width) continue;
        const last = lines[lines.length - 1], gap = /^\s/.test(s.slice(Math.max(0, m.index - 1), m.index)) || m.index === 0 && /\s$/.test(last?.tail || '');
        if (last && Math.abs(q.top + q.height / 2 - last.mid) < Math.max(q.height, last.h) * 0.55) { const a = cased(m[0], st); if (gap || q.left - last.right > 1) last.text += ' '; last.parts.push([last.text.length, a.length, st]); last.text += a; last.right = q.right; last.tail = s; }
        else { const a = cased(m[0], st); lines.push({ text: a, parts: [[0, a.length, st]], mid: q.top + q.height / 2, h: q.height, right: q.right, tail: s }); }
        L = Math.min(L, q.left); T = Math.min(T, q.top); R = Math.max(R, q.right); B = Math.max(B, q.bottom);
      }
    }
    if (!lines.length) return null;
    const text = lines.map((l) => l.text).join('\n'), p = textProps(cs), lh = p.lineHeight || (B - T) / lines.length, al = { center: 'center', right: 'right', end: 'right' }[cs.textAlign];
    const b = block.getBoundingClientRect(), multi = lines.length > 1 && al, h = Math.max(lh * lines.length, 1), top = (T + B) / 2 - h / 2;
    if (al && multi) { p.textAlign = al; L = Math.min(L, b.left + px(getComputedStyle(block).paddingLeft)); R = Math.max(R, b.right - px(getComputedStyle(block).paddingRight)); }
    if (multi) { p.textAutoResize = 'none'; const g = (R - L) * 0.1; L -= g; if (al === 'center') R += g; } count++; // řádky jsou dané; rezerva, ať se v náhradním písmu nezalomí znovu
    // tučné slovo, odkaz… uvnitř věty = styl úseku textu (start/end), ne další vrstva
    const runs = [], base = textProps(cs); let off = 0;
    for (const l of lines) { for (const [s, n, st] of l.parts) { const q = textProps(st), d = {}; for (const k of ['fontFamily', 'fontWeight', 'fontStyle', 'fontSize', 'textFills', 'textDecoration', 'letterSpacing']) if (q[k] !== undefined && q[k] !== base[k]) d[k] = q[k]; if (Object.keys(d).length) { const z = runs[runs.length - 1], key = JSON.stringify(d); if (z && z.key === key && off + s - z.end <= 1) z.end = off + s + n; else runs.push({ key, start: off + s, end: off + s + n, props: d }); } } off += l.text.length + 1; }
    return { type: 'text', name: text.replace(/\n/g, ' ').slice(0, 40), text, x: r1(L + scrollX - ox), y: r1(top + scrollY - oy), ...(multi ? { width: r1(R - L), height: r1(h) } : {}), props: p, ...(runs.length ? { runs } : {}) };
  };
  const walk = (el, ox, oy, out) => {
    if (SKIP.test(el.tagName)) return; const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return;
    if (count >= maxLayers) { cut++; return; }
    const r = el.getBoundingClientRect(), x = r.left + scrollX, y = r.top + scrollY, w = r.width, h = r.height;
    if (cs.display !== 'contents' && (w < 0.5 || h < 0.5) && !el.children.length) return;
    if (cs.clip === 'rect(0px, 0px, 0px, 0px)' || (w <= 1 && h <= 1 && cs.overflow === 'hidden')) return; // jen pro čtečky
    const box = { x: r1(x - ox), y: r1(y - oy), width: r1(Math.max(w, 1)), height: r1(Math.max(h, 1)) }, tag = el.tagName.toLowerCase();
    const p = {}, fills = [], bg = hex(cs.backgroundColor); let img = null; if (bg) fills.push({ type: 'solid', color: bg });
    for (const s of (cs.backgroundImage === 'none' ? [] : split(cs.backgroundImage)).reverse()) { const g = gradient(s), u = /^url\("?(.*?)"?\)$/.exec(s); if (g) fills.push(g); else if (u) img = { url: u[1], mode: cs.backgroundSize === 'contain' ? 'fit' : cs.backgroundRepeat === 'repeat' && cs.backgroundSize === 'auto' ? 'tile' : 'fill' }; }
    const bw = ['Top', 'Right', 'Bottom', 'Left'].map((s) => (/none|hidden/.test(cs[`border${s}Style`]) ? 0 : px(cs[`border${s}Width`]))), bi = bw.findIndex((v) => v > 0), bc = bi >= 0 && hex(cs[`border${['Top', 'Right', 'Bottom', 'Left'][bi]}Color`]);
    if (bc) { p.stroke = bc; p.strokeAlign = 'inside'; if (bw.every((v) => v === bw[0])) p.strokeWeight = bw[0]; else ['Top', 'Right', 'Bottom', 'Left'].forEach((s, i) => { p[`stroke${s}Weight`] = bw[i]; }); if (/dashed|dotted/.test(cs[`border${['Top', 'Right', 'Bottom', 'Left'][bi]}Style`])) p.dashes = [4, 4]; }
    const rad = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map((s) => { const v = cs[`border${s}Radius`].split(' ')[0]; return r1(Math.min(/%$/.test(v) ? px(v) / 100 * Math.min(w, h) : px(v), Math.min(w, h) / 2)); }); if (rad.some(Boolean)) p.cornerRadius = rad.every((v) => v === rad[0]) ? rad[0] : rad;
    const sh = shadows(cs.boxShadow); if (sh.length) p.effects = sh; if (+cs.opacity < 1) p.opacity = r1(+cs.opacity);
    if (tag === 'svg') { count++; const c = el.cloneNode(true); c.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); c.setAttribute('width', w); c.setAttribute('height', h); const src = [el, ...el.querySelectorAll('*')]; [c, ...c.querySelectorAll('*')].forEach((n, i) => { const s = getComputedStyle(src[i]); for (const k of ['fill', 'stroke']) if (s[k] && !/^url/.test(s[k])) n.setAttribute(k, s[k] === 'none' ? 'none' : hex(s[k]) || 'none'); n.setAttribute('stroke-width', s.strokeWidth); n.removeAttribute('class'); n.removeAttribute('style'); }); out.push({ type: 'frame', name: label(el), ...box, props: { fill: 'none' }, svg: c.outerHTML }); return; }
    if (/^(img|canvas|video|picture)$/.test(tag) && tag !== 'picture') { count++; let url = tag === 'img' ? el.currentSrc || el.src : tag === 'video' ? el.poster : ''; if (tag === 'canvas') try { url = el.toDataURL(); } catch {} out.push({ type: 'rectangle', name: (el.alt || label(el)).slice(0, 60), ...box, props: { ...p, fills: fills.length ? fills : [{ type: 'solid', color: '#d9d9d9' }] }, ...(url ? { img: { url, mode: cs.objectFit === 'contain' ? 'fit' : 'fill' } } : {}) }); return; }
    const visual = fills.length || img || bc || sh.length || p.opacity, named = /^(header|nav|main|section|article|aside|footer|form|ul|ol|button|a|table|figure|dialog)$/.test(tag) || el.id || el.hasAttribute('data-name');
    const frame = cs.display !== 'contents' && (visual || (named && !INLINE.test(cs.display)) || /hidden|clip/.test(cs.overflowX) && el.children.length); let kids = out, kx = ox, ky = oy;
    if (frame) { count++; const n = { type: 'frame', name: label(el), ...box, props: { ...p, ...(fills.length ? { fills } : { fill: 'none' }), clip: /hidden|clip|auto|scroll/.test(cs.overflowX + cs.overflowY) }, children: [] }; if (img) n.img = img; out.push(n); kids = n.children; kx = x; ky = y; }
    if (/^(input|textarea|select)$/.test(tag)) { const v = tag === 'select' ? el.selectedOptions[0]?.text : /^(checkbox|radio|range|color|file)$/.test(el.type) ? '' : el.value || el.placeholder; if (v) { count++; const q = textProps(cs); if (!el.value) q.textFills = hex(getComputedStyle(el, '::placeholder').color) || q.textFills; const lh = q.lineHeight || q.fontSize * 1.3; kids.push({ type: 'text', name: v.slice(0, 40), text: v, x: r1(x - kx + px(cs.paddingLeft) + bw[3]), y: r1(y - ky + (tag === 'textarea' ? px(cs.paddingTop) : (h - lh) / 2)), props: q }); } return; }
    // ::before / ::after s pozadím nebo textem zabírají místo, ale nejdou změřit; text z nich se bere u řádkových značek
    let run = []; const flush = () => { if (run.length) { const ps = new Set(run.map((n) => n.parentElement)), t = textNode(run, getComputedStyle(ps.size === 1 ? run[0].parentElement : el), kx, ky, el); if (t) kids.push(t); } run = []; };
    const plain = (n) => { const s = getComputedStyle(n); return INLINE.test(s.display) && !hex(s.backgroundColor) && s.backgroundImage === 'none' && s.borderTopStyle === 'none' && s.borderBottomStyle === 'none' && [...n.children].every((c) => c.tagName === 'BR' || (!SKIP.test(c.tagName) && !/^(svg|IMG|INPUT|BUTTON|VIDEO|CANVAS)$/i.test(c.tagName) && plain(c))); };
    const texts = (n) => { const o = [], t = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); while (t.nextNode()) o.push(t.currentNode); return o; };
    const inlineFlow = !/flex|grid/.test(cs.display);
    for (const c of el.childNodes) {
      if (c.nodeType === 3) { if (c.data.trim()) { if (!inlineFlow) flush(); run.push(c); } }
      else if (c.nodeType === 1) {
        if (c.tagName === 'BR') continue;
        if (inlineFlow && !SKIP.test(c.tagName) && !/^(svg|IMG|INPUT|VIDEO|CANVAS|SELECT|TEXTAREA)$/i.test(c.tagName) && plain(c)) run.push(...texts(c));
        else { flush(); walk(c, kx, ky, kids); }
      }
    }
    flush();
  };
  const root = document.documentElement, W = innerWidth, H = Math.max(root.scrollHeight, document.body.scrollHeight), kids = [];
  const bodyBg = hex(getComputedStyle(document.body).backgroundColor) || hex(getComputedStyle(root).backgroundColor) || '#ffffff'; scrollTo(0, 0);
  for (const c of document.body.childNodes) { if (c.nodeType === 1) walk(c, 0, 0, kids); else if (c.nodeType === 3 && c.data.trim()) { const t = textNode([c], getComputedStyle(document.body), 0, 0, document.body); if (t) kids.push(t); } }
  return { width: W, height: Math.min(Math.ceil(H), 30000), bg: bodyBg, title: document.title, children: kids, layers: count, cut, overflow: Math.max(0, root.scrollWidth - W) };
}

/** Vykreslí HTML (řetězec nebo soubor) v šířkách widths a vrátí stromy. base = složka, ze které se berou relativní soubory. */
async function measure({ html, file, base, widths }) {
  const { BrowserWindow, session } = require('electron'), ses = session.fromPartition('czek-design-html');
  ses.setPermissionRequestHandler((w, p, cb) => cb(false));
  let tmp = null;
  if (!file) { const dir = path.join(base, '.czek'); fs.mkdirSync(dir, { recursive: true }); tmp = path.join(dir, `design-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.html`); fs.writeFileSync(tmp, /<base\b/i.test(html) ? html : html.replace(/<head[^>]*>/i, (m) => `${m}<base href="${pathToFileURL(base + path.sep).href}">`)); if (!/<head/i.test(html) && !/<base\b/i.test(html)) fs.writeFileSync(tmp, `<!doctype html><html><head><meta charset="utf-8"><base href="${pathToFileURL(base + path.sep).href}"></head>${html}`); }
  const win = new BrowserWindow({ show: false, width: 1440, height: 900, useContentSize: true, webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win.webContents.setAudioMuted(true);
  await win.loadURL('about:blank'); // emulace bez načteného rámu shodí celý proces
  const out = [], images = new Map();
  try {
    for (const width of widths) {
      win.setContentSize(width, width < 700 ? 844 : 900); win.webContents.debugger.isAttached() || win.webContents.debugger.attach('1.3'); // okno na Windows nejde pod ~500 px → šířku nastaví emulace
      await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', { width, height: width < 700 ? 844 : 900, deviceScaleFactor: 1, mobile: false });
      await win.webContents.debugger.sendCommand('Emulation.setScrollbarsHidden', { hidden: true });
      await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      await Promise.race([win.loadFile(file || tmp), new Promise((r, j) => setTimeout(() => j(new Error('the page did not load in 20 s')), 20000))]);
      // písma, líné obrázky a prvky odkrývané rolováním
      await win.webContents.executeJavaScript(`(async () => { const w = (ms) => new Promise((r) => setTimeout(r, ms)); document.querySelectorAll('img[loading=lazy]').forEach((i) => { i.loading = 'eager'; }); for (let y = 0, n = 0; y < document.documentElement.scrollHeight && n < 40; y += 700, n++) { scrollTo(0, y); await w(30); } scrollTo(0, 0); await Promise.race([Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode().catch(() => {}))]), w(6000)]); document.getAnimations().forEach((a) => { try { a.finish(); } catch {} }); await w(60); })()`, true);
      const t = await win.webContents.executeJavaScript(`(${readPage.toString()})(${MAX_LAYERS})`, true); out.push(t);
      const want = []; (function f(l) { for (const n of l) { if (n.img) want.push(n.img.url); if (n.children) f(n.children); } })(t.children);
      await Promise.all([...new Set(want)].slice(0, MAX_IMAGES).map(async (u) => {
        if (images.has(u)) return; images.set(u, null);
        try { if (u.startsWith('data:')) { const m = /^data:([^;,]*)[^,]*?(;base64)?,(.*)$/s.exec(u); images.set(u, m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]))); } else if (u.startsWith('file:')) { const p = require('url').fileURLToPath(u); if (fs.realpathSync(p).toLowerCase().startsWith(fs.realpathSync(base).toLowerCase() + path.sep)) images.set(u, fs.readFileSync(p)); } else if (/^https?:/.test(u)) { const r = await ses.fetch(u, { signal: AbortSignal.timeout(12000) }); if (r.ok) images.set(u, Buffer.from(await r.arrayBuffer())); } } catch {}
      }));
    }
  } finally { win.destroy(); if (tmp) fs.rmSync(tmp, { force: true }); }
  return { pages: out, images };
}

/** Písma, která FigCraft nemá, z Google Fonts jako TTF (woff2 nenačte). Neznámé písmo = náhrada, nic nepadá. */
async function fontFiles(family, weights, cache) {
  const ws = [...new Set(weights)].sort((a, b) => a - b), dir = cache && path.join(cache, family.replace(/[^\w-]+/g, '_').slice(0, 60));
  const cached = dir ? ws.map((w) => { try { return fs.readFileSync(path.join(dir, `${w}.ttf`)); } catch { return null; } }) : [];
  if (ws.length && cached.length && cached.every(Boolean)) return cached;
  const get = (q) => fetch(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}${q}`, { headers: { 'user-agent': 'curl/8' }, signal: AbortSignal.timeout(8000) });
  let r = await get(`:wght@${ws.join(';')}`); if (!r.ok) r = await get(':wght@400;700'); if (!r.ok) r = await get(''); if (!r.ok) return [];
  const faces = [...(await r.text()).matchAll(/font-weight:\s*(\d+)[^}]*?url\((https:\/\/fonts\.gstatic\.com\/[^)]+\.(?:ttf|otf))\)/g)].slice(0, 9);
  return (await Promise.all(faces.map(async ([, w, u]) => { try { const b = Buffer.from(await (await fetch(u, { signal: AbortSignal.timeout(10000) })).arrayBuffer()); if (dir) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, `${w}.ttf`), b); } return b; } catch { return null; } }))).filter(Boolean);
}

/** Fotka zmenšená na dvojnásobek zobrazené velikosti (návrh se ukládá do projektu, plné fotky by měl desítky MB). */
function shrink(buf, w, h) {
  if (buf.length < 150000) return buf;
  try { const im = require('electron').nativeImage.createFromBuffer(buf), s = im.getSize(), k = Math.max(w * 2 / s.width, h * 2 / s.height); if (!s.width || k >= 1) return buf; const png = buf[0] === 0x89, r = im.resize({ width: Math.round(s.width * k), quality: 'best' }), o = png ? r.toPNG() : r.toJPEG(84); return o.length < buf.length ? o : buf; } catch { return buf; }
}
module.exports = { shrink, measure, fontFiles, readPage, MAX_LAYERS };
