'use strict';
// Graf propojení: čáry mezi uzly a cesta zprávy podle toho, odkud přijde model. Bez skriptu zůstanou uzly a popis čitelné.
(() => {
  const graf = document.getElementById('graf'), svg = graf.querySelector('.spoje'), NS = 'http://www.w3.org/2000/svg', el = (id) => graf.querySelector(`[data-n="${id}"]`);
  const WIRES = [['ty', 'chat'], ['chat', 'agent'], ['prohlizec', 'agent'], ['platno', 'agent'], ['soubory', 'agent'], ['agent', 'pojistky'], ['agent', 'zavod'], ['zavod', 'omni'], ['omni', 'zdarma'], ['agent', 'claude'], ['agent', 'codex'], ['agent', 'agy'], ['claude', 'predplatne'], ['codex', 'predplatne'], ['agy', 'predplatne'], ['agent', 'mistni'], ['mistni', 'pocitac']];
  // cesta zprávy: hlavní větev pro tečku, zbytek jen svítí
  const WAY = {
    zdarma: { main: ['ty', 'chat', 'agent', 'zavod', 'omni', 'zdarma'], on: ['pojistky'] },
    predplatne: { main: ['ty', 'chat', 'agent', 'claude', 'predplatne'], on: ['codex', 'agy'] },
    pocitac: { main: ['ty', 'chat', 'agent', 'mistni', 'pocitac'], on: ['pojistky'] },
  };
  const calm = matchMedia('(prefers-reduced-motion: reduce)'); let mode = 'zdarma', run = 0;
  const box = (id) => { const r = el(id).getBoundingClientRect(), g = graf.getBoundingClientRect(); return { l: r.left - g.left, t: r.top - g.top, r: r.right - g.left, b: r.bottom - g.top, x: r.left - g.left + r.width / 2, y: r.top - g.top + r.height / 2 }; };
  function line(a, b) {
    const A = box(a), B = box(b);
    if (B.l >= A.r - 4) { const m = (A.r + B.l) / 2, y = a === 'agent' ? Math.min(A.b - 16, Math.max(A.t + 16, B.y)) : A.y, y2 = b === 'agent' ? Math.min(B.b - 16, Math.max(B.t + 16, A.y)) : B.y; return `M${A.r} ${y}C${m} ${y} ${m} ${y2} ${B.l} ${y2}`; }
    if (A.b <= B.t + 4) { const m = (A.b + B.t) / 2; return `M${A.x} ${A.b}C${A.x} ${m} ${B.x} ${m} ${B.x} ${B.t}`; }
    return `M${A.x} ${A.t}L${B.x} ${B.b}`;
  }
  const wires = new Map(WIRES.map(([a, b]) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('class', 'spoj'); svg.append(p); return [a + '>' + b, p]; }));
  const lit = (w) => { const set = new Set(); for (let i = 1; i < w.main.length; i++) set.add(w.main[i - 1] + '>' + w.main[i]); for (const n of w.on) for (const [a, b] of WIRES) if ((a === 'agent' && b === n) || (a === n && w.main.includes(b))) set.add(a + '>' + b); return set; };
  const wide = () => getComputedStyle(graf).gridTemplateColumns.split(' ').length > 3;
  function layout() { const all = wide(), on = lit(WAY[mode]); for (const [k, p] of wires) { const [a, b] = k.split('>'), show = all || on.has(k); p.style.display = show ? '' : 'none'; if (show) p.setAttribute('d', line(a, b)); } }
  function paint(upto = Infinity) {
    const w = WAY[mode], on = lit(w), reached = new Set(w.main.slice(0, upto + 1));
    for (const n of graf.querySelectorAll('.uzel')) n.classList.toggle('tece', reached.has(n.dataset.n) || (w.on.includes(n.dataset.n) && upto >= 2));
    for (const [k, p] of wires) { const i = w.main.indexOf(k.split('>')[1]), main = i > 0 && w.main[i - 1] === k.split('>')[0]; const go = on.has(k) && (main ? i <= upto : upto >= 2); p.classList.toggle('spoj-tece', go); if (go) svg.append(p); }
  }
  async function send() {
    const my = ++run, w = WAY[mode]; svg.querySelector('.zprava')?.remove(); if (calm.matches) return paint(); paint(0);
    const dot = document.createElementNS(NS, 'circle'); dot.setAttribute('class', 'zprava'); dot.setAttribute('r', '10');
    for (let i = 1; i < w.main.length; i++) {
      const p = wires.get(w.main[i - 1] + '>' + w.main[i]), len = p.getTotalLength(), ms = 420 + Math.min(420, len), t0 = performance.now();
      await new Promise((done) => { const tick = (now) => { if (my !== run) return done(); const k = Math.min(1, (now - t0) / ms), e = k < .5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2, q = p.getPointAtLength(len * e); dot.setAttribute('cx', q.x); dot.setAttribute('cy', q.y); if (!dot.isConnected) svg.append(dot); if (k < 1) requestAnimationFrame(tick); else done(); }; requestAnimationFrame(tick); });
      if (my !== run) return dot.remove(); paint(i); svg.append(dot);
    }
    dot.remove();
  }
  for (const b of document.querySelectorAll('[data-cesta]')) b.addEventListener('click', () => {
    mode = b.dataset.cesta; for (const o of document.querySelectorAll('[data-cesta]')) o.setAttribute('aria-pressed', String(o === b));
    for (const s of document.querySelectorAll('[data-popis]')) s.hidden = s.dataset.popis !== mode; layout(); send();
  });
  layout(); paint(); new ResizeObserver(() => { layout(); }).observe(graf); document.fonts?.ready.then(layout);
  const seen = new IntersectionObserver((l) => { if (l.some((e) => e.isIntersecting)) { seen.disconnect(); send(); } }, { threshold: .45 }); seen.observe(graf);

  // body grafu běhů: přístupný okamžitý popisek i na klávesnici a telefonu
  for (const d of document.querySelectorAll('.beh[title]')) {
    const tip = d.getAttribute('title'); d.dataset.tip = tip; d.setAttribute('aria-label', tip); d.setAttribute('role', 'img'); d.tabIndex = 0; d.removeAttribute('title');
  }

  // nejnovější vydání z GitHubu; když neodpoví, zůstane verze, se kterou byla stránka sestavená
  fetch('https://api.github.com/repos/LukasVitek67/czek-ai-alpha/releases/latest').then((r) => (r.ok ? r.json() : null)).then((r) => {
    const f = (end) => r?.assets?.find((a) => a.name.endsWith(end)), s = f('-setup.exe'), p = f('-portable.exe'); if (!s) return;
    for (const a of document.querySelectorAll('[data-setup]')) a.href = s.browser_download_url; if (p) for (const a of document.querySelectorAll('[data-portable]')) a.href = p.browser_download_url;
    for (const e of document.querySelectorAll('[data-verze]')) e.textContent = r.tag_name.replace(/^v|-alpha$/g, ''); for (const e of document.querySelectorAll('[data-velikost]')) e.textContent = Math.round(s.size / 1e6) + ' MB';
  }).catch(() => {});
})();
