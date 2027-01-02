'use strict';
// Mapa: rozložení oblastí, vlákna a čáry, posun a přiblížení, detail uzlu. Obsah je v HTML a v #mapa-data.
(() => {
  const $ = (s, r = document) => r.querySelector(s), all = (s, r = document) => [...r.querySelectorAll(s)], NS = 'http://www.w3.org/2000/svg';
  const D = JSON.parse($('#mapa-data').textContent), view = $('.okno-mapy'), plane = $('.platno'), svg = $('.draty'), centre = $('.stred'), detail = $('.detail'), body = $('.detail > div'), T = D.text;
  document.documentElement.classList.add('s-mapou');
  const calm = matchMedia('(prefers-reduced-motion: reduce)'), hubEl = new Map(all('.oblast').map((e) => [e.dataset.o, e])), nodeEl = new Map(all('[data-u]').map((e) => [e.dataset.u, e])), pos = new Map();
  // kdo na co navazuje, oběma směry
  const back = {}; for (const [id, n] of Object.entries(D.uzly)) for (const x of n.v) (back[x] ||= []).push(id);

  // ---- rozložení: sloupce oblastí; nadpis je uprostřed oblasti, nad ním a pod ním se vějířem rozbíhají řádky vlevo a vpravo. Dole dovednosti.
  const WIDE = { cols: [['start', 'okno', 'zalohy'], ['projekt', 'postupy', 'mereni'], ['pojistky', '*', 'agent'], ['nastroje', 'predplatne'], ['zavod', 'nastaveni', 'rada'], ['sluzby', 'mistni']], foot: [['d-work'], ['d-visual'], ['d-motion'], ['d-niche', 'd-3d']], len: { sluzby: 2, 'd-work': 2, 'd-visual': 3, 'd-motion': 2, 'd-niche': 2, 'd-3d': 2 } };
  const TALL = { cols: [['start', 'okno', 'projekt', 'zalohy'], ['pojistky', '*', 'agent', 'nastroje', 'mereni'], ['zavod', 'sluzby', 'predplatne', 'mistni']], foot: [['postupy', 'd-work', 'd-3d'], ['nastaveni', 'd-visual'], ['rada', 'd-motion', 'd-niche']], len: {} }; // telefon na výšku
  let COLS, FOOT, LEN, high = null;
  let W = 0, H = 0, threads = [];
  const size = (e) => [e.offsetWidth, e.offsetHeight];
  function block(id) { // vrátí obrys a polohy uzlů kolem nadpisu (0, 0)
    const el = hubEl.get(id), hub = $('.hub', el), [hw, hh] = size(hub), list = all('.uz', el), len = LEN[id] || 1, small = id.startsWith('d-'), step = small ? 27 : 31, out = { id, hub, hw, hh, nodes: [], lines: [], l: -hw / 2, r: hw / 2, t: -hh / 2, b: hh / 2 };
    const strands = []; for (let i = 0; i < list.length; i += len) strands.push(list.slice(i, i + len));
    const rowsN = Math.ceil(strands.length / 2), up = Math.floor(rowsN / 2), down = rowsN - up;
    strands.forEach((strand, i) => {
      const row = Math.floor(i / 2), dir = i % 2 ? 1 : -1, over = row < up, far = over ? up - 1 - row : row - up, of = over ? up : down, y = (over ? -1 : 1) * (hh / 2 + 26 + far * step), u = of > 1 ? far / (of - 1) : 0;
      let x = 24 + 46 * Math.sqrt(Math.max(0, 1 - u * u)), from = [dir * Math.min(hw / 2 - 20, 14 + far * 3), (over ? -1 : 1) * hh / 2], first = true; // vějíř: u nadpisu širší, dál od něj se zužuje
      for (const e of strand) { const [w, h] = size(e), cx = dir * (x + w / 2); out.nodes.push([e, cx, y, w, h]); out.lines.push([first ? 'h' : 's', from[0], from[1], dir * x, y, e.dataset.u]); from = [dir * (x + w), y]; x += w + 20; first = false; out.l = Math.min(out.l, cx - w / 2); out.r = Math.max(out.r, cx + w / 2); out.t = Math.min(out.t, y - h / 2); out.b = Math.max(out.b, y + h / 2); }
    });
    return out;
  }
  const put = (e, x, y) => { e.style.left = x + 'px'; e.style.top = y + 'px'; };
  function layout() {
    high = innerWidth < innerHeight * .9; ({ cols: COLS, foot: FOOT, len: LEN } = high ? TALL : WIDE); document.documentElement.classList.toggle('na-vysku', high);
    const GX = 56, GY = 52, B = new Map([...hubEl.keys()].map((id) => [id, block(id)])), [sw, sh] = size(centre); B.set('*', { id: '*', hw: sw, hh: sh, nodes: [], lines: [], l: -sw / 2, r: sw / 2, t: -sh / 2, b: sh / 2 });
    const wide = (b) => b.r - b.l, tall = (b) => b.b - b.t, colW = COLS.map((c) => Math.max(...c.map((id) => wide(B.get(id))))), colH = COLS.map((c) => c.reduce((a, id) => a + tall(B.get(id)), 0) + GY * (c.length - 1));
    const main = Math.max(...colH); W = colW.reduce((a, b) => a + b, 0) + GX * (COLS.length - 1); const at = new Map(); let x = 0;
    COLS.forEach((c, i) => { const free = c.length > 1 ? Math.min(GY * 2.4, GY + (main - colH[i]) / (c.length + 1)) : GY, used = colH[i] + (free - GY) * (c.length - 1); let y = (main - used) / 2; for (const id of c) { const b = B.get(id); at.set(id, [x + colW[i] / 2 - (b.l + b.r) / 2, y - b.t]); y += tall(b) + free; } x += colW[i] + GX; });
    const fw = FOOT.map((c) => Math.max(...c.map((id) => wide(B.get(id))))), fh = FOOT.map((c) => c.reduce((a, id) => a + tall(B.get(id)), 0) + 34 * (c.length - 1)), foot = Math.max(...fh), fg = Math.max(40, (W - fw.reduce((a, b) => a + b, 0)) / FOOT.length); W = Math.max(W, fw.reduce((a, b) => a + b, 0) + fg * (FOOT.length - 1)); let fx = (W - fw.reduce((a, b) => a + b, 0) - fg * (FOOT.length - 1)) / 2;
    FOOT.forEach((c, i) => { let y = main + GY + (foot - fh[i]) / 2; for (const id of c) { const b = B.get(id); at.set(id, [fx + fw[i] / 2 - (b.l + b.r) / 2, y - b.t]); y += tall(b) + 34; } fx += fw[i] + fg; });
    H = main + GY + foot; pos.clear(); threads = [];
    plane.style.width = W + 'px'; plane.style.height = H + 'px'; svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.replaceChildren();
    const draw = (cls, d, a, b) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('class', cls); p.setAttribute('d', d); svg.append(p); threads.push({ p, a, b }); return p; };
    const S = at.get('*'); put(centre, ...S);
    for (const [id, [hx, hy]] of at) if (id !== '*' && !id.startsWith('d-')) { const m = (S[0] + hx) / 2; draw('drat kmen', `M${S[0]} ${S[1]}C${m} ${S[1]} ${m} ${hy} ${hx} ${hy}`, '*', id); }
    for (const [id, h] of Object.entries(D.oblasti)) for (const to of h.v) { const [ax, ay] = at.get(id), [bx, by] = at.get(to), m = (ay + by) / 2; draw(to.startsWith('d-') ? 'drat kmen' : 'drat mezi', Math.abs(ax - bx) < 300 || Math.abs(ay - by) < 200 ? `M${ax} ${ay}L${bx} ${by}` : `M${ax} ${ay}C${ax} ${m} ${bx} ${m} ${bx} ${by}`, id, to); }
    for (const [id, [hx, hy]] of at) { const b = B.get(id); if (id === '*') { pos.set('*', { x: hx, y: hy }); continue; } put(b.hub, hx, hy); pos.set(id, { x: hx, y: hy, l: hx + b.l, r: hx + b.r, t: hy + b.t, b: hy + b.b }); for (const [e, nx, ny, w, h] of b.nodes) { put(e, hx + nx, hy + ny); pos.set(e.dataset.u, { x: hx + nx, y: hy + ny, w, h }); } for (const [k, x1, y1, x2, y2, u] of b.lines) { const m = (x1 + x2) / 2; draw('drat vlakno', k === 's' ? `M${hx + x1} ${hy + y1}H${hx + x2}` : `M${hx + x1} ${hy + y1}C${hx + x1 * .3} ${hy + y1 + (y2 - y1) * .55} ${hx + x1 * .3} ${hy + y2} ${hx + x2} ${hy + y2}`, id, u); } }
    for (const [id, n] of Object.entries(D.uzly)) for (const to of n.v) { const a = pos.get(id), b = pos.get(to), m = (a.x + b.x) / 2, near = Math.abs(a.x - b.x) < 60; draw('drat vazba', near ? `M${a.x - a.w / 2} ${a.y}C${a.x - a.w / 2 - 50} ${a.y} ${b.x - b.w / 2 - 50} ${b.y} ${b.x - b.w / 2} ${b.y}` : `M${a.x} ${a.y}C${m} ${a.y} ${m} ${b.y} ${b.x} ${b.y}`, id, to); }
  }

  // ---- posun a přiblížení
  let k = 1, px = 0, py = 0, anim = 0; const box = () => view.getBoundingClientRect(), fitK = () => { const r = box(); return Math.min((r.width - 24) / W, (r.height - 24) / H); }, MAX = 2.2;
  const paint = () => { plane.style.transform = `translate(${px}px,${py}px) scale(${k})`; plane.classList.toggle('zdalky', k < .62); };
  const clamp = () => { const r = box(), mx = r.width * .45, my = r.height * .45; px = Math.min(r.width - mx, Math.max(mx - W * k, px)); py = Math.min(r.height - my, Math.max(my - H * k, py)); };
  function fly(nk, nx, ny, ms = 420) { cancelAnimationFrame(anim); if (calm.matches || document.hidden || !ms) { k = nk; px = nx; py = ny; return paint(); } const a = [k, px, py], t0 = performance.now(), go = (now) => { const q = Math.min(1, (now - t0) / ms), e = 1 - (1 - q) ** 3; k = a[0] * (nk / a[0]) ** e; const r = nk === a[0] ? e : (k - a[0]) / (nk - a[0]); px = a[1] + (nx - a[1]) * r; py = a[2] + (ny - a[2]) * r; paint(); if (q < 1) anim = requestAnimationFrame(go); }; anim = requestAnimationFrame(go); }
  const fit = (ms) => { const r = box(), f = fitK(); fly(f, (r.width - W * f) / 2, (r.height - H * f) / 2, ms); };
  const free = () => { const r = box(), d = detail.hidden ? null : detail.getBoundingClientRect(); if (!d) return { x: 0, y: 0, w: r.width, h: r.height }; return d.width > r.width * .8 ? { x: 0, y: 0, w: r.width, h: Math.max(140, d.top - r.top) } : { x: 0, y: 0, w: d.left - r.left, h: r.height }; }; // část okna, kterou nezakrývá detail
  const showBox = (b, max = 1.15, ms) => { const f = free(), nk = Math.max(fitK(), Math.min(max, (f.w - 60) / (b.r - b.l), (f.h - 60) / (b.b - b.t))); fly(nk, f.x + f.w / 2 - nk * (b.l + b.r) / 2, f.y + f.h / 2 - nk * (b.t + b.b) / 2, ms); };
  const zoom = (f, cx, cy, ms) => { const nk = Math.min(MAX, Math.max(fitK() * .9, k * f)), r = box(); cx ??= r.width / 2; cy ??= r.height / 2; fly(nk, cx - (cx - px) * nk / k, cy - (cy - py) * nk / k, ms); };
  view.addEventListener('wheel', (e) => { e.preventDefault(); const r = box(); zoom(Math.exp(-e.deltaY * (e.deltaMode ? .05 : e.ctrlKey ? .01 : .0016)), e.clientX - r.left, e.clientY - r.top, 0); }, { passive: false });
  const fingers = new Map(); let moved = 0, pinch = 0;
  view.addEventListener('pointerdown', (e) => { if (e.button) return; cancelAnimationFrame(anim); fingers.set(e.pointerId, [e.clientX, e.clientY]); if (fingers.size === 1) moved = 0; pinch = 0; });
  addEventListener('pointermove', (e) => {
    const p = fingers.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; moved += Math.abs(dx) + Math.abs(dy); fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 1) { if (moved > 5) { view.classList.add('tahne'); px += dx; py += dy; clamp(); paint(); } return; }
    const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), r = box(); if (pinch) zoom(d / pinch, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top, 0); pinch = d;
  });
  const up = (e) => { fingers.delete(e.pointerId); pinch = 0; if (!fingers.size) setTimeout(() => view.classList.remove('tahne')); }; addEventListener('pointerup', up); addEventListener('pointercancel', up);
  for (const b of all('[data-lupa]')) b.addEventListener('click', () => (b.dataset.lupa === '0' ? (close(), fit()) : zoom(b.dataset.lupa === '+' ? 1.5 : 1 / 1.5, null, null, 220)));

  // ---- výběr a detail
  const el = (tag, cls, ...c) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...c); return e; }, link = (href, ...c) => { const a = el('a', '', ...c); a.href = href; return a; };
  const plural = new Intl.PluralRules(document.documentElement.lang), many = (n, w) => n.toLocaleString(document.documentElement.lang) + '\u00a0' + (w[plural.select(n)] || w.other);
  const jump = (id) => { const b = el('button', 'uz uz-' + D.uzly[id].k, D.uzly[id].t); b.type = 'button'; b.addEventListener('click', () => pick(id)); return el('li', '', b); };
  const part = (name, ...c) => el('section', '', el('h3', '', name), ...c);
  let chosen = null, kind = '', hits = null;
  const around = (id) => (D.oblasti[id] ? new Set([id, ...Object.keys(D.uzly).filter((u) => D.uzly[u].o === id)]) : new Set([id, ...D.uzly[id].v, ...(back[id] || []), D.uzly[id].o]));
  function light() {
    const set = chosen ? around(chosen) : hits || (kind ? new Set(Object.keys(D.uzly).filter((u) => D.uzly[u].k === kind)) : null); plane.classList.toggle('tlumi', !!set);
    for (const [id, e] of nodeEl) { e.classList.toggle('sviti', !!set?.has(id)); e.classList.toggle('vybrany', id === chosen); } for (const [id, e] of hubEl) { const h = $('.hub', e); h.classList.toggle('sviti', !!set?.has(id)); h.classList.toggle('vybrany', id === chosen); }
    for (const { p, a, b } of threads) { const on = !!chosen && (a === chosen || b === chosen || (D.uzly[chosen]?.o === a && b === chosen)); p.classList.toggle('sviti', on || (!chosen && !!set && set.has(b) && p.classList.contains('vlakno'))); }
  }
  function pick(id, ms) {
    const n = D.uzly[id], h = D.oblasti[id]; if (!n && !h) return; chosen = id; history.replaceState(null, '', '#' + id); const out = [];
    if (n) {
      out.push(el('p', 'druh druh-' + n.k, T.druh[n.k]), el('h2', '', n.t), el('p', 'veta', n.d)); if (n.u) { const a = link(n.u, T.web); a.rel = 'noopener'; out.push(el('p', '', a)); }
      if (n.v.length) out.push(part(T.navazuje, el('ul', 'uzly', ...n.v.map(jump)))); const used = (back[id] || []).filter((x) => !n.v.includes(x)); if (used.length) out.push(part(T.pouziva, el('ul', 'uzly', ...used.map(jump))));
      if (n.s?.length) out.push(part(T.kod, el('ul', 'soubory', ...n.s.slice(0, 6).map((f) => { const [l, c] = D.soubory[f]; return el('li', '', link(D.repo + f, f.replace(/^src\//, '')), el('small', '', `${many(l, T.radku)}, ${many(c, T.zmen)}`)); }))));
      if (n.z?.length) out.push(part(`${T.testy} (${n.z.length})`, el('p', 'testy', ...n.z.slice(0, 8).flatMap((f, i) => [i ? ', ' : '', link(D.repo + 'test/' + f, f.replace(/\.[cm]?js$/, ''))]), n.z.length > 8 ? `, ${T.dalsi} ${n.z.length - 8}` : '')));
      const b = el('button', 'do-oblasti', D.oblasti[n.o].t); b.type = 'button'; b.addEventListener('click', () => pick(n.o)); out.push(part(T.patri, b));
    } else { const l = Object.keys(D.uzly).filter((u) => D.uzly[u].o === id); out.push(el('h2', '', h.t), el('p', 'veta', h.d), el('ul', 'uzly', ...l.map(jump))); }
    body.replaceChildren(...out); detail.hidden = false; detail.scrollTop = 0; light();
    if (h) return showBox(pos.get(id), 1.1, ms); const p = pos.get(id), f = free(), nk = Math.max(k, .95); fly(nk, f.x + f.w / 2 - p.x * nk, f.y + f.h / 2 - p.y * nk, ms);
  }
  function close() { if (!chosen) return; const was = chosen; chosen = null; detail.hidden = true; history.replaceState(null, '', location.pathname + location.search); light(); (nodeEl.get(was) || $('.hub', hubEl.get(was)))?.focus({ preventScroll: true }); }
  plane.addEventListener('click', (e) => { if (moved > 5) return; const u = e.target.closest('[data-u]'), h = e.target.closest('.hub'); if (u) pick(u.dataset.u); else if (h) pick(h.closest('.oblast').dataset.o); });
  view.addEventListener('click', (e) => { if (moved <= 5 && !e.target.closest('button')) close(); });
  $('.zavrit').addEventListener('click', close); addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (chosen) close(); else if (find.value) { find.value = ''; search(); } } else if (e.key === '/' && !e.target.closest?.('input,textarea') && !e.altKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); find.focus(); find.select(); } });
  // klávesnice: uzel s fokusem se posune do okna
  plane.addEventListener('focusin', (e) => { if (!e.target.matches(':focus-visible')) return; view.scrollTo(0, 0); const r = e.target.getBoundingClientRect(), b = box(); if (r.left < b.left + 20 || r.right > b.right - 20 || r.top < b.top + 20 || r.bottom > b.bottom - 20 || k < .7) { const p = pos.get(e.target.dataset.u || e.target.closest('.oblast').dataset.o), nk = Math.max(k, .8); fly(nk, b.width / 2 - p.x * nk, b.height / 2 - p.y * nk, 200); } });
  for (const b of all('[data-druh]')) b.addEventListener('click', () => { kind = b.dataset.druh; find.value = ''; hits = null; $('.najit output').textContent = ''; for (const o of all('[data-druh]')) o.setAttribute('aria-pressed', String(o === b)); if (chosen) { chosen = null; detail.hidden = true; } light(); fit(); });

  // ---- hledání
  const find = $('.najit input'), plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), texts = Object.entries(D.uzly).map(([id, n]) => [id, plain(n.t), plain(n.t + ' ' + n.d + ' ' + D.oblasti[n.o].t)]);
  const search = () => { const q = plain(find.value).split(/\s+/).filter(Boolean); hits = q.length ? new Set(texts.filter(([, , t]) => q.every((w) => t.includes(w))).sort((a, b) => b[1].includes(q[0]) - a[1].includes(q[0])).map(([id]) => id)) : null; $('.najit output').textContent = hits ? (hits.size ? String(hits.size) : T.nic) : ''; if (chosen) { chosen = null; detail.hidden = true; } light(); if (hits?.size) { const p = [...hits].map((id) => pos.get(id)); showBox({ l: Math.min(...p.map((b) => b.x - b.w / 2)), r: Math.max(...p.map((b) => b.x + b.w / 2)), t: Math.min(...p.map((b) => b.y)) - 30, b: Math.max(...p.map((b) => b.y)) + 30 }, 1); } else fit(); };
  let wait = 0; find.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(search, 160); }); find.addEventListener('keydown', (e) => { if (e.key === 'Enter' && hits?.size) pick([...hits][0]); });

  const start = () => { layout(); const id = decodeURIComponent(location.hash.slice(1)); if (D.uzly[id] || D.oblasti[id]) { fit(0); pick(id, 0); } else if (calm.matches || document.hidden) fit(0); else { const r = box(), c = pos.get('*'); k = 1; px = r.width / 2 - c.x; py = r.height / 2 - c.y; paint(); setTimeout(() => { if (!moved && k === 1) fit(1700); }, 350); } light(); }; // otevře se u středu a oddálí se na celek
  (document.fonts?.ready || Promise.resolve()).then(start); let rw = innerWidth, rh = innerHeight; addEventListener('resize', () => { if (Math.abs(innerWidth - rw) < 2 && Math.abs(innerHeight - rh) < 120) return; rw = innerWidth; rh = innerHeight; if (high !== innerWidth < innerHeight * .9) layout(); light(); if (!chosen) fit(0); else pick(chosen, 0); }); addEventListener('hashchange', () => { const id = decodeURIComponent(location.hash.slice(1)); if (!id) close(); else pick(id); });
})();
