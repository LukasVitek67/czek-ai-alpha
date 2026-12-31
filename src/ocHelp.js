'use strict';
// Nápověda přes celé okno (F1, profil vlevo dole, Ctrl+K): krátké stránky s obrázkem a číslovanými značkami (src/help) a help chat, který
// na otázku odpoví a ukáže správnou stránku. Běží ve stránce (serializuje se přes toString), nesmí používat nic z okolí; data a odpovědi
// dává hlavní proces přes czekReq (operace help, helpShot, helpAsk v src/panelMain.js).
function page(en) {
  if (window.__czekOpenHelp) return;
  const L = (a, b) => (en ? a : b);
  const el = (tag, attrs, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v === true ? '' : v); e.append(...kids.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false)); return e; };
  let seq = 0; const waiting = new Map();
  window.addEventListener('message', (e) => { const r = e.data && e.data.czekRes; if (r && waiting.has(r.n)) { waiting.get(r.n)(r.res); waiting.delete(r.n); } });
  const ask = (op, arg) => new Promise((ok) => { const n = 'help-' + ++seq; waiting.set(n, ok); window.postMessage({ czekReq: { n, op, arg } }, location.origin); });
  const btn = (label, run, attrs) => { const b = el('button', { type: 'button', ...attrs }, label); b.addEventListener('click', run); return b; };
  const icon = (d, size = 18) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) s.setAttribute(k, v); const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); s.append(p); return s; };
  const SEND = 'M12 19V5m-6 6 6-6 6 6', norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  let data = null, root = null, main = null, at = 'home', back = null, talk = [], busy = false, seen = null, draft = '';
  const shots = new Map(), scheme = () => (document.documentElement.getAttribute('data-color-scheme') === 'light' ? 'light' : 'dark');
  const pageOf = (id) => data.pages.find((p) => p.id === id);
  const shot = (id) => { const k = id + scheme(); if (!shots.has(k)) shots.set(k, ask('helpShot', { id, theme: scheme() }).then((r) => r?.src || '')); return shots.get(k); };

  /** Obrázek stránky; marks = čísla kroků na místech, kam se klikne. */
  function figure(p, marks) {
    const s = data.shots[p.id]; if (!s) return null;
    const img = el('img', { alt: marks ? p.title + ': ' + p.steps.map((x, i) => `${i + 1}. ${x}`).join(' ') : '', width: s.w, height: s.h, draggable: 'false' });
    const box = el('span', { 'data-shot': true, style: `aspect-ratio:${s.w}/${s.h}` }, img);
    const load = () => shot(p.id).then((src) => { if (src) img.src = src; box.toggleAttribute('data-ready', !!src); });
    if (marks) { load(); for (const [i, m] of s.marks.entries()) box.append(el('span', { 'data-mark': i + 1, 'data-small': m[2] * s.w < 4800, 'aria-hidden': 'true', style: `left:${m[0]}%;top:${m[1]}%;width:${m[2]}%;height:${m[3]}%` }, el('b', {}, String(i + 1)))); } else { box._load = load; seen.observe(box); }
    return box;
  }
  const keys = (k) => el('span', { 'data-keys': true }, k.split(' ').map((x) => el('kbd', {}, x)));
  const link = (id) => { const p = pageOf(id); return p && btn(p.title, () => show(id), { 'data-link': true }); };

  // ---------------------------------------------------------------- stránky
  function home() {
    const list = el('div', { 'data-grid': true });
    const cards = data.sections.map((s) => { const g = el('section', {}, el('h2', {}, s.name), el('div', { 'data-cards': true }, data.pages.filter((p) => p.sec === s.id).map(card))); return g; });
    const found = el('section', { hidden: true }), body = el('div', {}, found, ...cards);
    const field = askField(L('What do you need?', 'S čím potřebuješ poradit?'), (q) => question(q), (q) => {
      draft = q; const w = norm(q).split(/\s+/).filter((x) => x.length > 1), hits = !w.length ? [] : data.pages.map((p) => { const t = norm(p.title), a = norm(p.words + ' ' + p.lead + ' ' + p.steps.join(' ')); return [p, w.reduce((n, x) => n + (t.includes(x) ? 3 : a.includes(x) ? 1 : 0), 0)]; }).filter((x) => x[1] >= Math.max(1, w.length * 0.5)).sort((a, b) => b[1] - a[1]).slice(0, 6).map((x) => x[0]);
      found.hidden = !w.length; for (const c of cards) c.hidden = !!hits.length;
      found.replaceChildren(...(hits.length ? [el('h2', {}, L('Guides', 'Návody')), el('div', { 'data-cards': true }, hits.map(card))] : [el('p', { 'data-dim': true }, L('No guide matches. Press Enter and ask.', 'Žádný návod nesedí. Zmáčkni Enter a zeptej se.'))]));
    });
    list.append(el('h1', { tabindex: '-1' }, L('Help', 'Nápověda')), field, body); return list;
  }
  function card(p) {
    const b = el('button', { type: 'button', 'data-card': p.id }, figure(p, false) || el('span', { 'data-shot': true, 'data-ready': true, 'data-text': true }, p.table.slice(0, 3).map(([k]) => keys(k)), p.table.length ? null : el('i', {}, p.lead)), el('b', {}, p.title));
    b.addEventListener('click', () => show(p.id)); return b;
  }
  function article(p) {
    const fig = figure(p, true), steps = el('ol', { 'data-steps': true }, p.steps.map((s, i) => { const li = el('li', {}, el('b', { 'aria-hidden': 'true' }, String(i + 1)), el('span', {}, s)); const m = fig?.querySelector(`[data-mark="${i + 1}"]`); if (m) { for (const [ev, on] of [['mouseenter', 1], ['mouseleave', 0]]) { li.addEventListener(ev, () => { m.toggleAttribute('data-on', !!on); }); m.addEventListener(ev, () => { li.toggleAttribute('data-on', !!on); }); } } return li; }));
    return el('article', {},
      el('p', { 'data-crumb': true }, data.sections.find((s) => s.id === p.sec).name), el('h1', { tabindex: '-1' }, p.title), el('p', { 'data-lead': true }, p.lead, p.keys ? keys(p.keys) : null),
      fig, p.steps.length ? steps : null,
      p.table.length ? el('table', {}, el('tbody', {}, p.table.map(([k, text]) => el('tr', {}, el('td', {}, keys(k)), el('td', {}, text))))) : null,
      p.tip ? el('p', { 'data-tip': true }, el('b', {}, L('Tip', 'Tip')), p.tip) : null,
      el('div', { 'data-actions': true }, p.go ? btn(L('Show me in the app', 'Ukázat v appce'), () => go(p.go), { 'data-btn': 'main' }) : null, btn(L('Ask', 'Zeptat se'), () => { talkAbout = p.title; show('ask'); }, { 'data-btn': true })),
      p.also.length ? el('p', { 'data-also': true }, el('span', {}, L('See also', 'Souvisí')), p.also.map(link)) : null);
  }
  let talkAbout = '';
  function chat() {
    const log = el('div', { 'data-log': true, role: 'log', 'aria-live': 'polite' }, !talk.length ? el('div', { 'data-hello': true }, el('h1', { tabindex: '-1' }, L('How can I help?', 'S čím ti poradím?')), el('p', { 'data-dim': true }, L('I know this app. I answer briefly and show where to click.', 'Znám tuhle appku. Odpovím krátce a ukážu, kam kliknout.')),
      el('div', { 'data-ideas': true }, [L('How do I undo what the agent did?', 'Jak vrátím, co agent udělal?'), L('My limit ran out, what now?', 'Došel mi limit, co teď?'), L('How do I sign in to Claude?', 'Jak přihlásím Claude?')].map((q) => btn(q, () => question(q), { 'data-btn': true })))) : null,
      talk.map((t) => [el('p', { 'data-me': true }, t.q), t.a === null ? el('p', { 'data-wait': true, role: 'status' }, el('i'), el('i'), el('i'), L('Looking into the help', 'Hledám v nápovědě')) : reply(t)]));
    const field = askField(L('Ask about the app', 'Zeptej se na cokoli v appce'), question, null, talkAbout ? talkAbout + ': ' : ''); talkAbout = '';
    return el('div', { 'data-chat': true }, log, el('div', { 'data-foot': true }, field));
  }
  /** Jednoduché formátování odpovědi: odstavce, číslované kroky, tučně, klávesy. Vždy jen text, nikdy HTML z modelu. */
  function rich(text) {
    const out = []; let list = null;
    const inline = (s) => s.split(/(\*\*[^*]+\*\*|`[^`]+`)/).filter(Boolean).map((x) => (/^\*\*/.test(x) ? el('b', {}, x.slice(2, -2)) : /^`/.test(x) ? el('kbd', {}, x.slice(1, -1)) : x));
    for (const line of String(text).split('\n')) { const m = /^\s*(?:(\d+)[.)]|[-*•])\s+(.+)$/.exec(line); if (m) { const tag = m[1] ? 'OL' : 'UL'; if (!list || list.tagName !== tag) out.push(list = el(tag.toLowerCase())); list.append(el('li', {}, inline(m[2]))); } else { list = null; if (line.trim()) out.push(el('p', {}, inline(line.trim()))); } }
    return out;
  }
  function reply(t) {
    const p = t.a.page && pageOf(t.a.page), box = el('div', { 'data-reply': true });
    if (t.a.offline) box.append(el('p', { 'data-dim': true }, t.a.text ? L('No model answers right now. This guide should help:', 'Žádný model teď neodpovídá. Tohle by mělo pomoct:') : L('No model answers right now and no guide matches. Try other words.', 'Žádný model teď neodpovídá a žádný návod nesedí. Zkus to jinými slovy.')));
    box.append(...rich(t.a.text));
    if (p) { const fig = figure(p, true), ref = el('button', { type: 'button', 'data-ref': p.id }, fig, el('span', {}, el('small', {}, L('In the help', 'V nápovědě')), el('b', {}, p.title))); ref.addEventListener('click', () => show(p.id, 'ask')); box.append(ref); if (p.go) box.append(btn(L('Show me in the app', 'Ukázat v appce'), () => go(p.go), { 'data-btn': true })); }
    return box;
  }
  async function question(q) {
    q = String(q).trim(); if (!q || busy) return; busy = true; draft = ''; const item = { q, a: null }; talk.push(item); show('ask');
    const r = await ask('helpAsk', { q, history: talk.slice(0, -1).filter((t) => t.a?.text).slice(-3).map((t) => ({ q: t.q, a: t.a.text })) });
    item.a = r && !r.error ? r : { text: '', page: null, offline: true }; busy = false; if (root && at === 'ask') show('ask');
  }
  function askField(label, send, typing, value = '') {
    const input = el('input', { type: 'text', placeholder: label, 'aria-label': label, autocomplete: 'off', spellcheck: 'false', maxlength: '600' }), b = el('button', { type: 'submit', 'aria-label': L('Ask', 'Zeptat se'), disabled: busy }, icon(SEND)), form = el('form', { 'data-ask': true }, input, b);
    input.value = value; if (typing) input.addEventListener('input', () => typing(input.value));
    form.addEventListener('submit', (e) => { e.preventDefault(); const v = input.value; if (v.trim() && !busy) { input.value = ''; send(v); } }); return form;
  }

  // ---------------------------------------------------------------- okno
  function show(id, from) {
    if (!root) return; const same = at === id; back = from || null; at = id; seen?.disconnect();
    seen = new IntersectionObserver((l) => { for (const e of l) if (e.isIntersecting) { e.target._load?.(); seen.unobserve(e.target); } }, { root: main, rootMargin: '300px' });
    const p = pageOf(id), view = id === 'ask' ? chat() : p ? article(p) : home();
    main.replaceChildren(el('div', { 'data-col': id === 'ask' ? 'ask' : p ? 'page' : 'home' }, back === 'ask' ? btn(L('Back to the answer', 'Zpět k odpovědi'), () => show('ask'), { 'data-link': true, 'data-up': true }) : null, view)); main.scrollTop = 0;
    for (const b of root.querySelectorAll('nav [data-go]')) { const on = b.dataset.go === id; b.toggleAttribute('data-active', on); if (on) { b.setAttribute('aria-current', 'page'); b.scrollIntoView({ block: 'nearest' }); } else b.removeAttribute('aria-current'); }
    if (id === 'ask') { const log = main.querySelector('[data-log]'); log.lastElementChild?.scrollIntoView({ block: talk.length && talk.at(-1).a ? 'nearest' : 'end' }); const last = [...main.querySelectorAll('[data-me]')].pop(); if (last && talk.at(-1)?.a) last.scrollIntoView({ block: 'start' }); main.querySelector('input').focus({ preventScroll: true }); }
    else if (id === 'home') main.querySelector('input').focus({ preventScroll: true }); else if (!same) main.querySelector('h1').focus({ preventScroll: true });
  }
  function close() { root?.remove(); root = null; main = null; seen?.disconnect(); ask('settingsOpen', false); document.querySelector('form [contenteditable=true]')?.focus(); }
  async function open(id) {
    if (!data) data = await ask('help'); if (!data?.pages) { data = null; return; }
    if (!root) {
      const go = (id, label) => { const b = btn(label, () => show(id), { 'data-go': id }); return b; };
      const nav = el('nav', { 'aria-label': L('Help', 'Nápověda') }, btn('← ' + L('Back to chat', 'Zpět do chatu'), close, { 'data-back': true }), go('home', L('Overview', 'Přehled')), go('ask', L('Help chat', 'Help chat')),
        data.sections.map((s) => [el('strong', {}, s.name), data.pages.filter((p) => p.sec === s.id).map((p) => go(p.id, p.title))]));
      root = el('div', { 'data-czek-help': true, role: 'dialog', 'aria-modal': 'true', 'aria-label': L('Help', 'Nápověda') }, nav, main = el('main', {}));
      root.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape' || e.key === 'F1') { e.preventDefault(); if (back === 'ask') show('ask'); else close(); } });
      document.body.append(root); ask('settingsOpen', true);
    }
    show(id === 'ask' || (id && pageOf(id)) ? id : 'home');
  }
  // OpenCode si po načtení modelů bere kurzor do pole zprávy; otázka by skončila v chatu
  document.addEventListener('focusin', (e) => { if (root?.isConnected && !root.contains(e.target)) (root.querySelector('input') || root.querySelector('h1'))?.focus({ preventScroll: true }); });
  window.addEventListener('keydown', (e) => { if (e.key === 'F1' && !e.ctrlKey && !e.altKey && !e.shiftKey && !root) { e.preventDefault(); e.stopImmediatePropagation(); open(); } }, true);

  /** Skočit na místo v appce a na chvíli ho orámovat. */
  function go(where) {
    const [kind, ...rest] = String(where).split(':'), arg = rest.join(':'); close();
    const ring = (find, tries = 20) => { const e = find(); if (!e?.getClientRects().length) { if (tries) setTimeout(() => ring(find, tries - 1), 150); return; } const r = e.getBoundingClientRect(), m = el('div', { 'data-czek-ring': true, style: `left:${r.x - 5}px;top:${r.y - 5}px;width:${r.width + 10}px;height:${r.height + 10}px` }); document.body.append(m); setTimeout(() => m.remove(), 2600); };
    const q = (s) => () => document.querySelector(s);
    if (kind === 'settings') { window.__czekOpenSettings?.(arg); ring(q('[data-czek-settings] [data-section="' + arg + '"]')); }
    else if (kind === 'setup') window.__czekOpenSetup?.(arg || undefined);
    else if (kind === 'panel') { const s = '[data-czek-rail] [data-wb-tab="' + arg + '"]', b = document.querySelector(s); if (b) b.click(); ring(q(s)); }
    else if (kind === 'click') { document.querySelector(arg)?.click(); ring(q(arg)); }
    else if (kind === 'palette') window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true, cancelable: true }));
    else ring(() => document.querySelector('[data-component="prompt-input"],form [contenteditable=true]')?.closest('form'));
  }
  window.__czekOpenHelp = open;
}
const helpScript = (lang) => `(${page.toString()})(${lang === 'en'});`;

const HELP_CSS = `
[data-czek-help] { position: fixed; inset: 0; z-index: 212; display: flex; background: var(--background-base); color: var(--text-base); font-size: 14px; line-height: 20px; -webkit-app-region: no-drag; app-region: no-drag; }
body:has(> [data-czek-help]) { --czek-panels: hidden; }
body > :is([data-czek-br], [data-czek-fc]) { visibility: var(--czek-panels, inherit); }
[data-czek-help] [hidden] { display: none !important; }
[data-czek-help] :is(h1, h2, p, ol, ul) { margin: 0; }
[data-czek-help] button { font: inherit; cursor: pointer; }
[data-czek-help] :is(button, input):focus-visible { outline: 2px solid var(--czek-accent); outline-offset: 2px; }
[data-czek-help] h1 { outline: none; }
[data-czek-help] nav { display: flex; flex-direction: column; flex: 0 0 248px; padding: 34px 10px 20px; scroll-padding: 76px 0 20px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: var(--border-strong-base) transparent; border-right: 1px solid var(--v2-border-border-muted); background: var(--v2-background-bg-deep); font-size: 13px; }
[data-czek-help] nav strong { padding: 18px 10px 6px; color: var(--text-weak); font-size: 12px; line-height: 16px; font-weight: 500; }
[data-czek-help] nav button { flex: none; min-height: 30px; padding: 5px 10px; border: 0; border-radius: 6px; background: transparent; color: var(--text-base); text-align: left; }
[data-czek-help] nav button:hover { background: var(--surface-base-hover); color: var(--text-strong); }
[data-czek-help] nav button[data-active] { background: var(--surface-base-active); color: var(--text-strong); font-weight: 600; }
[data-czek-help] nav [data-back], [data-czek-help] nav [data-back]:hover { position: sticky; top: 0; z-index: 1; margin-bottom: 14px; background: var(--v2-background-bg-deep); }
[data-czek-help] nav [data-back]::before { content: ''; position: absolute; inset: -34px 0 100%; background: var(--v2-background-bg-deep); } /* nad tlačítkem nesmí při posunu nic prosvítat */
[data-czek-help] main { flex: 1; min-width: 0; margin-top: var(--czek-tools-top, 40px); overflow-y: auto; overscroll-behavior: contain; scrollbar-gutter: stable both-edges; scrollbar-width: thin; scrollbar-color: var(--border-strong-base) transparent; }
[data-czek-help] [data-col] { box-sizing: border-box; width: 100%; margin: 0 auto; padding: 12px 32px 56px; }
[data-czek-help] [data-col="home"] { max-width: 1040px; }
[data-czek-help] :is([data-col="page"], [data-col="ask"]) { max-width: 784px; }
[data-czek-help] h1 { color: var(--text-strong); font-size: 28px; line-height: 34px; font-weight: 650; letter-spacing: -.015em; }
[data-czek-help] h2 { margin: 32px 0 12px; color: var(--text-strong); font-size: 15px; line-height: 20px; font-weight: 600; }
[data-czek-help] [data-dim] { color: var(--text-weak); }
[data-czek-help] kbd { display: inline-block; min-width: 20px; padding: 1px 6px; border: 1px solid var(--v2-border-border-base); border-bottom-width: 2px; border-radius: 5px; background: var(--surface-base); color: var(--text-strong); font: 12px/17px inherit; font-family: inherit; text-align: center; }
[data-czek-help] [data-keys] { display: inline-flex; gap: 4px; }
/* jedno pole: psaní filtruje návody, Enter se zeptá */
[data-czek-help] [data-ask] { display: flex; align-items: center; gap: 8px; margin: 16px 0 4px; padding: 5px 5px 5px 16px; border: 1px solid var(--border-strong-base); border-radius: 10px; background: var(--surface-base); }
[data-czek-help] [data-ask]:focus-within { border-color: var(--czek-accent-strong); }
[data-czek-help] [data-ask] input { flex: 1; min-width: 0; height: 36px; padding: 0; border: 0; background: transparent; color: var(--text-strong); font: inherit; font-size: 15px; outline: none !important; }
[data-czek-help] [data-ask] input::placeholder { color: var(--text-weak); }
[data-czek-help] [data-ask] button { display: grid; flex: none; place-items: center; width: 36px; height: 36px; padding: 0; border: 0; border-radius: 7px; background: var(--czek-accent-strong); color: var(--czek-on-accent, #1b1c1e); }
[data-czek-help] [data-ask] button:hover { background: var(--czek-accent-hover); }
[data-czek-help] [data-ask] button:disabled { opacity: .45; cursor: default; }
[data-czek-help] [data-cards] { display: grid; grid-template-columns: repeat(auto-fill, minmax(212px, 1fr)); gap: 20px 16px; }
[data-czek-help] [data-card] { display: flex; flex-direction: column; justify-content: flex-start; gap: 8px; padding: 0; border: 0; background: transparent; color: var(--text-strong); text-align: left; }
[data-czek-help] [data-card] b { font-weight: 500; }
[data-czek-help] [data-card]:hover b { text-decoration: underline; text-underline-offset: 3px; }
[data-czek-help] [data-card]:hover [data-shot] { border-color: var(--czek-accent-strong); }
[data-czek-help] [data-shot] { position: relative; display: block; width: 100%; border: 1px solid var(--v2-border-border-base); border-radius: 8px; background: var(--surface-base); }
[data-czek-help] [data-shot] img { display: block; width: 100%; height: 100%; border-radius: 7px; opacity: 0; transition: opacity .15s; }
[data-czek-help] [data-shot][data-ready] img { opacity: 1; }
[data-czek-help] [data-card] [data-shot] { aspect-ratio: 16 / 10 !important; overflow: hidden; }
[data-czek-help] [data-card] img { object-fit: cover; object-position: left top; }
[data-czek-help] [data-card] [data-text] { display: flex; flex-direction: column; justify-content: center; align-items: flex-start; gap: 8px; box-sizing: border-box; padding: 16px; }
[data-czek-help] [data-card] [data-text] i { color: var(--text-weak); font-style: normal; font-size: 13px; line-height: 19px; }
/* stránka */
[data-czek-help] [data-crumb] { margin-bottom: 4px; color: var(--text-weak); font-size: 13px; }
[data-czek-help] [data-lead] { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; margin: 6px 0 22px; font-size: 16px; line-height: 24px; }
[data-czek-help] article > [data-shot] { margin: 0 0 22px; }
[data-czek-help] [data-mark] { position: absolute; box-sizing: border-box; border: 2px solid var(--czek-accent-strong); border-radius: 6px; margin: -3px; padding: 3px; box-sizing: content-box; }
[data-czek-help] [data-mark] b, [data-czek-help] [data-steps] b { display: grid; place-items: center; border-radius: 50%; background: var(--czek-accent-strong); color: var(--czek-on-accent, #1b1c1e); font-weight: 700; font-variant-numeric: tabular-nums; }
[data-czek-help] [data-mark] b { position: absolute; top: -12px; left: -12px; width: 22px; height: 22px; font-size: 13px; line-height: 22px; }
[data-czek-help] [data-mark][data-small] b { top: 50%; left: -29px; margin-top: -11px; } /* malou ikonu by číslo zakrylo */
[data-czek-help] [data-mark][data-on] { background: color-mix(in srgb, var(--czek-accent-strong) 28%, transparent); }
[data-czek-help] [data-steps] { display: grid; gap: 4px; padding: 0; list-style: none; }
[data-czek-help] [data-steps] li { display: flex; align-items: flex-start; gap: 12px; padding: 6px 8px; margin: 0 -8px; border-radius: 6px; color: var(--text-strong); font-size: 16px; line-height: 24px; }
[data-czek-help] [data-steps] li[data-on] { background: var(--surface-base-hover); }
[data-czek-help] [data-steps] b { flex: none; width: 24px; height: 24px; font-size: 13px; }
[data-czek-help] [data-tip] { display: flex; gap: 12px; margin-top: 16px; padding: 12px 14px; border: 1px solid var(--v2-border-border-base); border-radius: 8px; }
[data-czek-help] [data-tip] b { color: var(--text-strong); font-weight: 600; }
[data-czek-help] [data-actions] { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 24px; }
[data-czek-help] [data-btn] { min-height: 34px; padding: 6px 14px; border: 1px solid var(--v2-border-border-base); border-radius: 6px; background: transparent; color: var(--text-strong); font-size: 13px; }
[data-czek-help] [data-btn]:hover { background: var(--surface-base-hover); }
[data-czek-help] [data-btn="main"] { border-color: var(--czek-accent-strong); background: var(--czek-accent-strong); color: var(--czek-on-accent, #1b1c1e); font-weight: 600; }
[data-czek-help] [data-btn="main"]:hover { background: var(--czek-accent-hover); }
[data-czek-help] [data-also] { display: flex; flex-wrap: wrap; gap: 4px 16px; margin-top: 28px; padding-top: 16px; border-top: 1px solid var(--v2-border-border-muted); color: var(--text-weak); }
[data-czek-help] [data-link] { padding: 0; border: 0; background: transparent; color: var(--text-strong); text-decoration: underline; text-decoration-color: var(--border-strong-base); text-underline-offset: 3px; }
[data-czek-help] [data-link]:hover { text-decoration-color: currentColor; }
[data-czek-help] [data-up] { margin-bottom: 14px; }
[data-czek-help] table { width: 100%; border-collapse: collapse; }
[data-czek-help] td { padding: 9px 0; border-bottom: 1px solid var(--v2-border-border-muted); color: var(--text-strong); font-size: 15px; }
[data-czek-help] td:first-child { width: 190px; }
/* help chat */
[data-czek-help] [data-col="ask"] { display: flex; flex-direction: column; min-height: 100%; padding-bottom: 0; }
[data-czek-help] [data-chat] { display: flex; flex-direction: column; flex: 1; }
[data-czek-help] [data-log] { flex: 1; padding-bottom: 24px; }
[data-czek-help] [data-foot] { position: sticky; bottom: 0; padding: 0 0 20px; background: var(--background-base); }
[data-czek-help] [data-hello] p { margin: 6px 0 20px; font-size: 15px; }
[data-czek-help] [data-ideas] { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
[data-czek-help] [data-me] { width: fit-content; max-width: 80%; margin: 24px 0 14px auto; padding: 9px 14px; border-radius: 10px; background: var(--surface-base-active); color: var(--text-strong); overflow-wrap: anywhere; scroll-margin-top: 8px; }
[data-czek-help] [data-me]:first-child { margin-top: 0; }
[data-czek-help] [data-reply] { display: grid; justify-items: start; gap: 10px; color: var(--text-strong); font-size: 16px; line-height: 24px; }
[data-czek-help] [data-reply] :is(ol, ul) { display: grid; gap: 4px; padding-left: 24px; }
[data-czek-help] [data-reply] ol { list-style: decimal; } [data-czek-help] [data-reply] ul { list-style: disc; }
[data-czek-help] [data-reply] b { font-weight: 600; }
[data-czek-help] [data-ref] { display: grid; gap: 10px; box-sizing: border-box; width: 100%; max-width: 560px; margin-top: 6px; padding: 18px 18px 12px; border: 1px solid var(--v2-border-border-base); border-radius: 10px; background: transparent; color: var(--text-strong); text-align: left; }
[data-czek-help] [data-ref]:hover { border-color: var(--czek-accent-strong); }
[data-czek-help] [data-ref] > span:last-child { display: flex; align-items: baseline; gap: 8px; font-size: 14px; }
[data-czek-help] [data-ref] small { color: var(--text-weak); font-size: 13px; }
[data-czek-help] [data-ref] b { text-decoration: underline; text-decoration-color: var(--border-strong-base); text-underline-offset: 3px; }
[data-czek-help] [data-ref] [data-mark] b { text-decoration: none; }
[data-czek-help] [data-wait] { display: flex; align-items: center; gap: 5px; color: var(--text-weak); }
[data-czek-help] [data-wait] i { width: 7px; height: 7px; border-radius: 2px; background: var(--czek-accent-strong); animation: czek-help-wait 1.1s infinite; }
[data-czek-help] [data-wait] i:nth-child(2) { animation-delay: .15s; } [data-czek-help] [data-wait] i:nth-child(3) { margin-right: 6px; animation-delay: .3s; }
@keyframes czek-help-wait { 0%, 60%, 100% { opacity: .25; } 30% { opacity: 1; } }
[data-czek-ring] { position: fixed; z-index: 300; box-sizing: border-box; border: 2px solid var(--czek-accent-strong); border-radius: 9px; pointer-events: none; animation: czek-ring 2.6s ease-out forwards; }
@keyframes czek-ring { 0% { transform: scale(1.25); opacity: 0; } 12% { transform: none; opacity: 1; } 80% { opacity: 1; } 100% { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { [data-czek-ring], [data-czek-help] [data-wait] i { animation: none; } }
@media (max-width: 760px) {
  [data-czek-help] { flex-direction: column; }
  [data-czek-help] nav { flex: 0 0 auto; flex-direction: row; align-items: center; margin-top: var(--czek-tools-top, 40px); padding: 6px 10px; overflow-x: auto; border-right: 0; border-bottom: 1px solid var(--v2-border-border-muted); scrollbar-width: none; }
  [data-czek-help] nav strong { display: none; } [data-czek-help] nav [data-back], [data-czek-help] nav [data-back]:hover { position: static; margin: 0; } [data-czek-help] nav [data-back]::before { display: none; } [data-czek-help] nav { scroll-padding: 0 10px; } [data-czek-help] nav button { white-space: nowrap; }
  [data-czek-help] main { margin-top: 0; } [data-czek-help] [data-col] { padding: 16px 18px 40px; }
  [data-czek-help] [data-cards] { grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); }
}
`;
module.exports = { helpScript, HELP_CSS };
