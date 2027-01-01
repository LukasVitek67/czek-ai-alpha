'use strict';
// Návod: jedna stránka najednou podle adresy (#id), hledání, šipky a zvýraznění místa na obrázku.
(() => {
  const root = document.querySelector('.navod'), all = [...root.querySelectorAll('.stranka')], links = [...root.querySelectorAll('aside li a')], find = root.querySelector('[type=search]'), box = root.querySelector('details'), pager = root.querySelector('.listovat'), none = root.querySelector('.nic');
  const narrow = matchMedia('(max-width: 900px)'), order = links.map((a) => a.hash.slice(1)), norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); let at = '', first = true;
  const counter = document.createElement('span'); counter.className = 'pocet'; counter.setAttribute('aria-live', 'polite'); pager.insertBefore(counter, pager.children[1] || null);
  root.classList.add('po-jedne'); find.hidden = pager.hidden = false; box.open = !narrow.matches; narrow.addEventListener('change', () => { box.open = !narrow.matches; });
  function show() {
    at = order.includes(location.hash.slice(1)) ? location.hash.slice(1) : order[0];
    for (const p of all) p.hidden = p.id !== at;
    for (const a of links) { const on = a.hash === '#' + at; if (on) { a.setAttribute('aria-current', 'page'); if (!first && !narrow.matches) a.scrollIntoView({ block: 'nearest' }); } else a.removeAttribute('aria-current'); }
    const i = order.indexOf(at), [back, next] = pager.querySelectorAll('button'), name = (k) => links[k]?.textContent || ''; back.disabled = !i; next.disabled = i === order.length - 1; back.title = name(i - 1); next.title = name(i + 1); counter.textContent = `${i + 1} / ${order.length}`;
    if (!first) { if (narrow.matches) box.open = false; scrollTo({ top: 0, behavior: 'instant' }); document.getElementById(at).querySelector('h2').focus({ preventScroll: true }); } first = false;
  }
  addEventListener('hashchange', show); show(); requestAnimationFrame(() => scrollTo(0, 0));
  const go = (by) => { const id = order[order.indexOf(at) + by]; if (id) location.hash = id; };
  for (const b of pager.querySelectorAll('button')) b.addEventListener('click', () => go(Number(b.dataset.krok)));
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && find.value) { find.value = ''; filter(); find.blur(); return; }
    if (e.target.closest?.('input,textarea') || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === '/') { e.preventDefault(); find.focus(); find.select(); }
    else if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1);
  });
  const text = new Map(all.map((p) => [p.id, [norm(p.querySelector('h2').textContent), norm(p.dataset.slova + ' ' + p.textContent)]]));
  function filter() {
    const w = norm(find.value).split(/\s+/).filter((x) => x.length > 1); let hits = 0; if (w.length) box.open = true;
    for (const a of links) { const [title, rest] = text.get(a.hash.slice(1)), ok = !w.length || w.filter((x) => title.includes(x) || rest.includes(x)).length >= Math.max(1, w.length * .6); a.parentElement.hidden = !ok; hits += ok; }
    for (const s of root.querySelectorAll('aside section')) s.hidden = ![...s.querySelectorAll('li')].some((l) => !l.hidden); none.hidden = hits > 0;
  }
  find.addEventListener('input', filter);
  find.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const a = links.find((x) => !x.parentElement.hidden); if (a) location.hash = a.hash; } });
  for (const p of all) {
    let pinned = '';
    const mark = (zn, on) => { for (const o of p.querySelectorAll(`[data-zn="${zn}"]`)) o.classList.toggle('sviti', on); };
    for (const e of p.querySelectorAll('[data-zn]')) {
      for (const [ev, on] of [['mouseenter', true], ['mouseleave', false], ['focusin', true], ['focusout', false]]) e.addEventListener(ev, () => { if (!pinned || pinned === e.dataset.zn) mark(e.dataset.zn, on || pinned === e.dataset.zn); });
      e.addEventListener('click', () => { const same = pinned === e.dataset.zn; if (pinned) mark(pinned, false); pinned = same ? '' : e.dataset.zn; if (pinned) mark(pinned, true); });
    }
  }
  fetch('https://api.github.com/repos/LukasVitek67/czek-ai-alpha/releases/latest').then((r) => (r.ok ? r.json() : null)).then((r) => {
    const s = r?.assets?.find((a) => a.name.endsWith('-setup.exe')); if (!s) return;
    for (const a of document.querySelectorAll('[data-setup]')) a.href = s.browser_download_url;
  }).catch(() => {});
})();
