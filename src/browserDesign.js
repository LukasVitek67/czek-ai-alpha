'use strict';
// Akce `browser design`: změří vzhled otevřené stránky jako podklad pro návrh na plátně FigCraft (10. 12. 2026,
// uživatel: „ať to dokáže web okopírovat nebo se silně inspirovat … AI vůbec nepoužívá FigCraft“).
// Vrací strukturu sekcí (pořadí, výšky, pozadí, rozvržení, sloupce), typografickou škálu, paletu, rohy, stíny,
// šířku obsahu a tlačítka. Texty jen jako krátká nápověda, o jakou sekci jde (≤ 40 znaků nadpisu/tlačítka),
// obrázky jen jako místa (poměr stran), žádné adresy souborů ani kód – agent podle toho staví vlastní obsah.

// Běží ve stránce (Runtime.evaluate, main world). Bez závislostí, strop prvků kvůli rychlosti.
const DESIGN_JS = `(function () {
  var vw = innerWidth, vh = innerHeight, doc = document.documentElement;
  var pageH = Math.max(doc.scrollHeight, document.body ? document.body.scrollHeight : 0);
  var n = 0, MAX = 6000;
  var cs = function (e) { return getComputedStyle(e); };
  // Framer: obaly display:contents (bez rámečku) a animace při najetí (opacity 0 do zobrazení) – obsah se počítá
  var vis = function (e) { var s = cs(e); if (s.display === 'none' || s.visibility === 'hidden') return false; if (s.display === 'contents') return true; var r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2; };
  var box = function (e) { var r = e.getBoundingClientRect(); return { x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height) }; };
  var hex = function (c) { var m = String(c).match(/rgba?\\(([^)]+)\\)/); if (!m) return null; var p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); if (p.length > 3 && p[3] < 0.05) return null; var h = '#' + p.slice(0, 3).map(function (v) { return ('0' + Math.round(v).toString(16)).slice(-2); }).join(''); return p.length > 3 && p[3] < 0.98 ? h + ('0' + Math.round(p[3] * 255).toString(16)).slice(-2) : h; };
  var add = function (o, k, v) { if (k == null) return; o[k] = (o[k] || 0) + (v || 1); };
  var top = function (o, k) { return Object.keys(o).sort(function (a, b) { return o[b] - o[a]; }).slice(0, k || 8); };
  var kids = function (e) { var o = []; Array.prototype.forEach.call(e.children, function (c) { if (/^(SCRIPT|STYLE|NOSCRIPT|LINK|META|TEMPLATE)$/.test(c.tagName) || !vis(c)) return; if (cs(c).display === 'contents') o = o.concat(kids(c)); else o.push(c); }); return o; };
  var bgOf = function (e) { for (var x = e; x && x !== doc; x = x.parentElement) { var s = cs(x); if (s.backgroundImage && s.backgroundImage !== 'none') return /gradient/.test(s.backgroundImage) ? 'gradient' : 'image'; var h = hex(s.backgroundColor); if (h) return h; } return hex(cs(document.body).backgroundColor) || '#ffffff'; };
  var ownText = function (e) { var t = ''; for (var i = 0; i < e.childNodes.length; i++) { var c = e.childNodes[i]; if (c.nodeType === 3) t += c.textContent; } return t.replace(/\\s+/g, ' ').trim(); };
  var nameOf = function (e) { return e.getAttribute('data-framer-name') || e.getAttribute('aria-label') || e.id || (e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.split(/\\s+/)[0].slice(0, 20) : '')); };

  // sekce: sestoupit přes obaly s jedním dítětem nebo přes obal, který zabírá skoro celou stránku
  var root = document.body;
  for (var g = 0; g < 12; g++) {
    var k = kids(root).filter(function (c) { return box(c).h > 30; });
    if (k.length === 1) { root = k[0]; continue; }
    var big = k.filter(function (c) { return box(c).h > pageH * 0.8; });
    if (big.length === 1 && k.length <= 3) { root = big[0]; continue; }
    break;
  }
  // celoširoké bloky = sekce; užší bloky s textem (překryvné vrstvy, postranní sloupce – Framer je skládá absolutně) taky
  var secs = kids(root).filter(function (c) { var b = box(c); return b.h > 16 && (b.w > vw * 0.5 || (c.innerText || '').trim().length > 1); }).slice(0, 30);
  if (!secs.length) secs = [root]; // malá stránka bez celoširokých bloků = jedna sekce

  var styles = {}, sample = {}, textCol = {}, bgCol = {}, border = {}, radii = {}, shadows = {}, fonts = {}, widths = {};
  var styleId = {}, sid = 0;
  var sKey = function (s, tag) { return [s.fontFamily.split(',')[0].replace(/["']/g, '').trim(), Math.round(parseFloat(s.fontSize)), s.fontWeight, s.lineHeight === 'normal' ? 'normal' : Math.round(parseFloat(s.lineHeight) / parseFloat(s.fontSize) * 100) / 100, s.letterSpacing === 'normal' ? '0' : (Math.round(parseFloat(s.letterSpacing) / parseFloat(s.fontSize) * 1000) / 1000) + 'em', s.textTransform === 'none' ? '' : s.textTransform].join('|'); };
  var outSecs = [];
  secs.forEach(function (sec, si) {
    var sb = box(sec), items = [], imgs = [], cols = {}, buttons = 0;
    var walk = function (e, d) {
      if (n++ > MAX || d > 40) return;
      if (!vis(e)) return;
      var s = cs(e), b = box(e);
      if (s.display === 'contents') { for (var j = 0; j < e.children.length; j++) walk(e.children[j], d + 1); return; }
      var bg = hex(s.backgroundColor); if (bg) add(bgCol, bg, b.w * b.h);
      var bc = parseFloat(s.borderTopWidth) > 0 ? hex(s.borderTopColor) : null; if (bc) add(border, bc, 1);
      if (parseFloat(s.borderTopLeftRadius) > 0 && b.w > 20) add(radii, Math.round(parseFloat(s.borderTopLeftRadius)) + 'px', 1);
      if (s.boxShadow && s.boxShadow !== 'none') add(shadows, s.boxShadow.slice(0, 80), 1);
      if (/^(IMG|PICTURE|VIDEO|CANVAS|SVG)$/i.test(e.tagName) || (s.backgroundImage && /url\\(/.test(s.backgroundImage) && b.w > 60)) {
        if (b.w > 60 && b.h > 40) imgs.push({ x: Math.round((b.x - sb.x) / sb.w * 100), w: Math.round(b.w / sb.w * 100), ratio: Math.round(b.w / b.h * 100) / 100, kind: /VIDEO/i.test(e.tagName) ? 'video' : /SVG/i.test(e.tagName) ? 'svg' : 'image' });
        if (!/SVG/i.test(e.tagName)) return;
      }
      if (b.w < sb.w * 0.98 && b.w > vw * 0.4 && Math.abs((b.x - sb.x) - (sb.x + sb.w - b.x - b.w)) < 4 && d < 8) add(widths, b.w, 1);
      if (d <= 6 && (s.display === 'grid' || (s.display === 'flex' && s.flexDirection.indexOf('row') === 0))) { var kk = kids(e); if (kk.length >= 2 && kk.length <= 8) { var wl = kk.map(function (c) { return box(c).w; }); var same = wl.filter(function (w) { return Math.abs(w - wl[0]) < 8; }).length; if (same >= 2) add(cols, kk.length + ' cols ×' + Math.round(wl[0] / sb.w * 100) + '%' + (s.columnGap && s.columnGap !== 'normal' ? ' gap ' + Math.round(parseFloat(s.columnGap)) : ''), 1); } }
      for (var i = 0; i < e.children.length; i++) walk(e.children[i], d + 1);
    };
    walk(sec, 0);
    var s0 = cs(sec);
    outSecs.push({ _b: sb, i: si + 1, name: nameOf(sec).slice(0, 40), y: sb.y, h: sb.h, x: Math.round(sb.x / vw * 100), w: Math.round(sb.w / vw * 100), bg: bgOf(sec), pad: [s0.paddingTop, s0.paddingBottom].map(function (p) { return Math.round(parseFloat(p)); }), layout: top(cols, 3), images: imgs.slice(0, 8), imageCount: imgs.length, items: items });
  });

  // texty: jeden průchod přes všechny textové uzly (spolehlivé i u vrstvených stránek), přiřazení k sekci podle polohy
  var tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), tn, seenEl = new Set(), tcount = 0;
  while ((tn = tw.nextNode()) && tcount < 3000) {
    var el = tn.parentElement; if (!el || seenEl.has(el) || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName)) continue;
    var t = ownText(el); if (!t || t.length < 2) continue;
    seenEl.add(el); tcount++;
    var s = cs(el); if (s.visibility === 'hidden') continue;
    var hid = false; for (var a = el; a && a !== document.body; a = a.parentElement) { if (cs(a).display === 'none') { hid = true; break; } } if (hid) continue;
    var rg = document.createRange(); rg.selectNodeContents(el); var rr = rg.getBoundingClientRect(); if (rr.width < 2 || rr.height < 2) continue;
    var b = { x: Math.round(rr.left + scrollX), y: Math.round(rr.top + scrollY), w: Math.round(rr.width), h: Math.round(rr.height) };
    var key = sKey(s, el.tagName); add(styles, key, t.length); add(textCol, hex(s.color), t.length); add(fonts, key.split('|')[0], t.length);
    if (styleId[key] == null) styleId[key] = 'T' + (++sid);
    var tag = el.tagName.toLowerCase(), btn = /^(a|button)$/.test(tag) || !!el.closest('a,button');
    if (!sample[key]) sample[key] = { tag: tag, color: hex(s.color) };
    var fsz = parseFloat(s.fontSize);
    if (!(fsz >= 18 || btn || /^h[1-6]$/.test(tag))) continue;
    var cx = b.x + b.w / 2, cy = b.y + b.h / 2, best = null;
    outSecs.forEach(function (o) { var q = o._b; if (cx >= q.x && cx <= q.x + q.w && cy >= q.y && cy <= q.y + q.h && (!best || q.w * q.h < best._b.w * best._b.h)) best = o; });
    if (!best || best.items.length >= 14) continue;
    best.items.push({ st: styleId[key], role: /^h[1-6]$/.test(tag) ? tag : btn ? 'button/link' : fsz >= 28 ? 'display' : 'text', x: Math.round((b.x - best._b.x) / best._b.w * 100), w: Math.round(b.w / best._b.w * 100), words: t.split(' ').length, hint: t.slice(0, 40) });
  }
  outSecs.forEach(function (o) { delete o._b; });
  add(bgCol, bgOf(document.body), vw * pageH * 0.5); // pozadí stránky (průhledné body = bílé)
  var typeScale = top(styles, 12).map(function (k) { var p = k.split('|'); return { id: styleId[k], family: p[0], size: +p[1], weight: p[2], lineHeight: p[3], letterSpacing: p[4], transform: p[5] || undefined, tag: sample[k] && sample[k].tag, color: sample[k] && sample[k].color, chars: styles[k] }; }).sort(function (a, b) { return b.size - a.size; });
  var nav = document.querySelector('nav,header'); var navInfo = null;
  if (nav && vis(nav)) { var nb = box(nav), ns = cs(nav); navInfo = { h: nb.h, sticky: /sticky|fixed/.test(ns.position), bg: bgOf(nav), links: nav.querySelectorAll('a').length }; }
  return { url: location.href, title: document.title.slice(0, 80), viewport: [vw, vh], pageHeight: pageH, fonts: top(fonts, 4), contentWidth: top(widths, 3).map(Number), typeScale: typeScale,
    palette: { backgrounds: top(bgCol, 8), text: top(textCol, 6), borders: top(border, 4) }, radii: top(radii, 5), shadows: top(shadows, 3), nav: navInfo, sections: outSecs, scanned: n };
})()`;

/** Krátký text pro model z naměřených dat. */
function summary(d, files) {
  const L = [];
  L.push(`Design of ${d.url} (viewport ${d.viewport.join('×')}, page ${d.pageHeight}px, ${d.sections.length} sections):`);
  L.push(`fonts: ${d.fonts.join(', ') || '?'} · content width: ${d.contentWidth.join(' / ') || 'full'}px · radii: ${d.radii.join(', ') || 'none'}${d.shadows.length ? ` · shadows: ${d.shadows.length}` : ''}`);
  L.push(`palette: bg ${d.palette.backgrounds.join(' ')} | text ${d.palette.text.join(' ')}${d.palette.borders.length ? ` | borders ${d.palette.borders.join(' ')}` : ''}`);
  if (d.nav) L.push(`nav: ${d.nav.h}px${d.nav.sticky ? ' sticky' : ''}, bg ${d.nav.bg}, ${d.nav.links} links`);
  L.push('type scale (id family size/weight/line-height/letter-spacing tag colour):');
  for (const t of d.typeScale) L.push(`  ${t.id} ${t.family} ${t.size}px/${t.weight}/${t.lineHeight}/${t.letterSpacing}${t.transform ? ' ' + t.transform : ''} <${t.tag}> ${t.color}`);
  L.push('sections (top to bottom; x/w in % of the section width; hint = what the original says, write your OWN text):');
  for (const s of d.sections) {
    L.push(`  S${s.i} "${s.name}" y=${s.y} h=${s.h}${s.w < 95 ? ` x=${s.x}% w=${s.w}%` : ''} bg=${s.bg} pad=${s.pad.join('/')}${s.layout.length ? ' · ' + s.layout.join('; ') : ''}${s.imageCount ? ` · ${s.imageCount} images (${s.images.slice(0, 4).map((i) => `${i.kind} ${i.w}% r${i.ratio}`).join(', ')})` : ''}`);
    for (const it of s.items.slice(0, 8)) L.push(`     ${it.st} ${it.role} x${it.x}% w${it.w}% ${it.words}w "${it.hint}"`);
  }
  if (files.length) L.push(`files: ${files.join(', ')}`);
  // živý test 10. 12.: model po design pustil czek-fonts pick a šablonu přepsal jiným písmem → pokyn přímo sem
  if (d.fonts.length) L.push(`fonts rule: keep ${d.fonts.join(', ')} – most template fonts are free on Google Fonts (load them from there); do NOT pick other fonts (no czek-fonts pick) unless one is not available for free, then use the closest free one.`);
  L.push('next: design new (empty) → one frame per breakpoint (1440 and 390 wide) with the same section order, heights, columns, type scale and palette; own copy and images; design screenshot and compare with the full-page PNG; then build the code from the frames (inspect.designContext / inspect.code).');
  return L.join('\n');
}

module.exports = { DESIGN_JS, summary };
