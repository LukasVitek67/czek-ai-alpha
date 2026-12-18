'use strict';
// Panely okna OpenCode jako v Claude (uživatel 10. 12. 2026: „nechci na straně sessions, ale rovnou chats“, hledání
// nad levý panel, pravý panel o polovinu užší).
// Vlevo: hledání, Nový chat a jeden seznam chatů ze všech složek (GET /experimental/session). Původní panel po
// složkách projektů je pod přepínačem Chaty | Složky. Vpravo: poloviční šířka s vlastním tažením – OpenCode mu
// rezervuje aspoň 480 px (800 px při srovnání vedle sebe), proto se šířka nenastavuje přes něj.
// chatsScript() vkládá main.js do stránky (executeJavaScript), CHATS_CSS je součást LOOK_CSS v ocLook.js.

const TEXT = {
  cs: { search: 'Hledat', newChat: 'Nový chat', chats: 'Chaty', folders: 'Složky', today: 'Dnes', yesterday: 'Včera', week: 'Posledních 7 dní', older: 'Starší', empty: 'Zatím žádné chaty', settings: 'Nastavení', help: 'Pomoc', profile: 'Profil', keys: 'Klíče a modely', sync: 'Synchronizace', more: 'Zobrazit všechno', less: 'Skrýt podrobnosti', running: 'pracuje', resize: 'Tažením změníš šířku, dvojklik vrátí výchozí' },
  en: { search: 'Search', newChat: 'New chat', chats: 'Chats', folders: 'Folders', today: 'Today', yesterday: 'Yesterday', week: 'Last 7 days', older: 'Older', empty: 'No chats yet', settings: 'Settings', help: 'Help', profile: 'Profile', keys: 'Keys and models', sync: 'Sync', more: 'Show everything', less: 'Hide details', running: 'working', resize: 'Drag to resize, double-click to reset' },
};

// Běží ve stránce (serializuje se přes toString), nesmí používat nic z okolí.
function page(T) {
  if (window.__czekChats) return;
  window.__czekChats = true;
  const VIEW = 'czek.sidebarView';
  const SIDE = 'czek.sidePanelWidth';
  const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64 = (s) => { try { return new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))); } catch { return ''; } };
  const here = () => { const m = location.pathname.match(/^\/([^/]+)\/session(?:\/([^/]+))?/); return { dir: m ? unb64(m[1]) : '', id: (m && m[2]) || '' }; };
  const folder = (d) => String(d).split(/[\\/]/).filter(Boolean).pop() || String(d);
  const el = (tag, attrs, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
    e.append(...kids);
    return e;
  };
  let view = localStorage.getItem(VIEW) === 'folders' ? 'folders' : 'chats';
  let chats = [];
  let busy = {};
  let loadedAt = 0;
  let loadedPath = '';
  let loading = false;

  const load = async () => {
    if (loading) return;
    loading = true;
    loadedAt = Date.now();
    loadedPath = location.pathname;
    try {
      const r = await fetch('/experimental/session?roots=true&limit=200');
      if (r.ok) chats = (await r.json()).filter((s) => !s.parentID && !(s.time && s.time.archived)).sort((a, b) => b.time.updated - a.time.updated);
      const { dir } = here();
      if (dir) {
        const st = await fetch('/session/status?directory=' + encodeURIComponent(dir));
        if (st.ok) busy = await st.json();
      }
    } catch { /* server se restartuje – zkusí se znovu */ } finally { loading = false; }
    tick();
  };

  // jméno a fotka účtu z hlavního procesu (přes preload, stejně jako nastavení)
  let me = null;
  const paintProfile = () => {
    if (!me || !me.name) return;
    document.querySelectorAll('[data-czek-profile]').forEach((b) => {
      b.querySelector('span').textContent = me.name;
      b.querySelector('i').replaceChildren(me.picture ? el('img', { src: me.picture, alt: '' }) : me.name[0].toUpperCase());
    });
  };
  const askProfile = () => window.postMessage({ czekReq: { n: 'profile', op: 'profile' } }, location.origin);
  window.addEventListener('message', (e) => {
    const r = e.data && e.data.czekRes;
    if (r && r.n === 'profile' && r.res && !r.res.error) { me = r.res; paintProfile(); }
  });
  window.addEventListener('czek-profile', askProfile);
  askProfile();

  const railClick = (nav, icon) => nav.querySelector(`[data-component="sidebar-rail"] button[data-icon="${icon}"]`)?.click();

  const build = (nav) => {
    const search = el('button', { type: 'button', 'data-czek-search': '' }, el('span', {}, T.search), el('kbd', {}, 'Ctrl+P'));
    search.addEventListener('click', () => document.querySelector('header button:has([data-component="keybind"])')?.click());
    const tabs = el('div', { 'data-czek-tabs': '' });
    for (const v of ['folders', 'chats']) {
      const b = el('button', { type: 'button', 'data-view': v }, T[v]);
      b.addEventListener('click', () => { view = v; localStorage.setItem(VIEW, v); tick(); });
      tabs.append(b);
    }
    // dole jen Profil; po kliknutí nabídka jako v Claude (i s položkami dřívější horní lišty okna)
    const menu = el('div', { 'data-czek-menu': '', role: 'menu', hidden: '' });
    const profile = el('button', { type: 'button', 'data-czek-profile': '', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, el('i', { 'aria-hidden': 'true' }, T.profile[0]), el('span', {}, T.profile));
    const open = (on) => { menu.hidden = !on; profile.setAttribute('aria-expanded', String(on)); };
    const item = (label, run) => {
      const b = el('button', { type: 'button', role: 'menuitem' }, label);
      b.addEventListener('click', () => { open(false); run(); });
      menu.append(b);
    };
    // klíče, zobrazení i zbytek dřívější horní lišty je v nastavení (src/ocSettings.js)
    const settingsAt = (s) => (window.__czekOpenSettings ? window.__czekOpenSettings(s) : railClick(nav, 'settings-gear'));
    item(T.settings, () => settingsAt('general'));
    item(T.keys, () => settingsAt('keys'));
    item(T.sync, () => settingsAt('sync'));
    item(T.help, () => railClick(nav, 'help'));
    profile.addEventListener('click', () => open(menu.hidden));
    document.addEventListener('pointerdown', (e) => { if (!menu.contains(e.target) && !profile.contains(e.target)) open(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') open(false); });
    const root = el('div', { 'data-czek-chats': '' },
      search,
      tabs,
      el('a', { 'data-czek-new': '', 'data-czek-only-chats': '' }, el('i', { 'aria-hidden': 'true' }), el('span', {}, T.newChat), el('small', {})),
      el('div', { 'data-czek-list': '', 'data-czek-only-chats': '' }),
      el('div', { 'data-czek-foot': '', 'data-czek-only-chats': '' }, menu, profile));
    nav.append(root);
    paintProfile();
    return root;
  };

  const isBusy = (id) => Boolean(busy[id] && busy[id].type !== 'idle');
  const fill = (root) => {
    const cur = here();
    const day = new Date().setHours(0, 0, 0, 0);
    // Use local calendar days: a day can span 23 or 25 hours at a DST change.
    const daysAgo = (n) => { const d = new Date(day); return d.setDate(d.getDate() - n); };
    const yesterday = daysAgo(1);
    const week = daysAgo(6);
    const key = JSON.stringify([view, cur, day, chats.map((c) => [c.id, c.title, c.time.updated, isBusy(c.id)])]);
    if (root.czekKey === key) return;
    root.czekKey = key;
    root.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
    const dir = cur.dir || (chats[0] && chats[0].directory) || '';
    const add = root.querySelector('[data-czek-new]');
    add.setAttribute('href', dir ? `/${b64(dir)}/session` : '/');
    add.title = dir;
    add.querySelector('small').textContent = dir ? folder(dir) : '';
    const list = root.querySelector('[data-czek-list]');
    const scroll = list.scrollTop;
    const nodes = [];
    let group = '';
    for (const c of chats) {
      const t = c.time.updated;
      const g = t >= day ? T.today : t >= yesterday ? T.yesterday : t >= week ? T.week : T.older;
      if (g !== group) { group = g; nodes.push(el('h3', {}, g)); }
      const a = el('a', { href: `/${b64(c.directory)}/session/${c.id}`, title: `${c.title}\n${c.directory}` }, el('span', {}, c.title));
      if (c.id === cur.id) a.setAttribute('aria-current', 'page');
      if (isBusy(c.id)) a.append(el('i', { 'data-czek-busy': '', title: T.running }));
      nodes.push(a);
    }
    list.replaceChildren(...(nodes.length ? nodes : [el('p', {}, T.empty)]));
    list.scrollTop = scroll;
  };

  // pravý panel: úchop na levé hraně, šířka v --czek-side-w
  const setSide = (w) => {
    if (w) document.documentElement.style.setProperty('--czek-side-w', `${Math.round(w)}px`);
    else document.documentElement.style.removeProperty('--czek-side-w');
  };
  setSide(Number(localStorage.getItem(SIDE)) || 0);
  const grip = (side) => {
    const g = el('div', { 'data-czek-grip': '', title: T.resize });
    g.addEventListener('pointerdown', (down) => {
      down.preventDefault();
      g.setPointerCapture(down.pointerId);
      const right = side.getBoundingClientRect().right;
      const max = side.parentElement.getBoundingClientRect().width - 360;
      let w = 0;
      const move = (e) => { w = Math.max(280, Math.min(max, right - e.clientX)); setSide(w); };
      const up = () => {
        g.removeEventListener('pointermove', move);
        g.removeEventListener('pointerup', up);
        if (w) localStorage.setItem(SIDE, String(Math.round(w)));
      };
      g.addEventListener('pointermove', move);
      g.addEventListener('pointerup', up);
    });
    g.addEventListener('dblclick', () => { localStorage.removeItem(SIDE); setSide(0); });
    side.append(g);
  };

  // Kontext: nahoře jen model, využití a tokeny; zbytek až po rozkliknutí
  let allContext = false;
  const slimContext = () => {
    const grid = document.querySelector('#review-panel .scroll-view__viewport > div > div.grid');
    if (!grid || grid.children.length < 10) return;
    const box = grid.parentElement;
    const want = allContext ? 'all' : 'slim';
    if (box.getAttribute('data-czek-ctx') !== want) box.setAttribute('data-czek-ctx', want);
    let more = box.querySelector(':scope > [data-czek-more]');
    if (!more) {
      more = el('button', { type: 'button', 'data-czek-more': '' });
      more.addEventListener('click', () => { allContext = !allContext; tick(); });
      grid.after(more);
    }
    const label = allContext ? T.less : T.more;
    if (more.textContent !== label) more.textContent = label;
  };

  function tick() {
    slimContext();
    document.querySelectorAll('[data-component="sidebar-nav-desktop"], [data-component="sidebar-nav-mobile"]').forEach((nav) => {
      const root = nav.querySelector(':scope > [data-czek-chats]') || build(nav);
      // zavřený panel = jen úzký pruh OpenCode, ten necháváme. Šířka <nav> se zavřením nemění (hlavní plocha ho
      // překryje), OpenCode ale obsah vedle pruhu označí jako inert
      const closed = nav.querySelector('[data-component="sidebar-rail"]')?.nextElementSibling?.hasAttribute('inert');
      if (!closed && nav.getBoundingClientRect().width > 150) {
        if (nav.getAttribute('data-czek-open') !== view) nav.setAttribute('data-czek-open', view);
      } else nav.removeAttribute('data-czek-open');
      fill(root);
    });
    const side = document.getElementById('review-panel');
    if (side && !side.querySelector(':scope > [data-czek-grip]')) grip(side);
  }

  setInterval(() => {
    tick();
    if (location.pathname !== loadedPath || (!document.hidden && Date.now() - loadedAt > 4000)) load();
  }, 500);
  load();
}

const CHATS_CSS = `
[data-czek-chats] { display: none; }
[data-czek-open] > [data-czek-chats] {
  position: absolute;
  inset: 0;
  z-index: 20;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 6px 10px 10px;
  background: var(--v2-background-bg-deep);
  color: var(--text-base);
  font-size: 13px;
}
[data-czek-open="folders"] > [data-czek-chats] { bottom: auto; }
[data-czek-open="folders"] [data-czek-only-chats] { display: none !important; }
[data-czek-open="folders"] > :not([data-czek-chats]) { box-sizing: border-box; padding-top: 80px; }
[data-czek-chats] button { font: inherit; color: inherit; background: transparent; border: 0; cursor: pointer; }
[data-czek-chats] a { color: inherit; text-decoration: none; }
[data-czek-chats] [data-czek-search] {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  height: 32px;
  padding: 0 10px;
  border: 1px solid var(--v2-border-border-base);
  border-radius: 8px;
  color: var(--text-weak);
}
[data-czek-search]:hover { background: var(--surface-base-hover) !important; }
[data-czek-search] kbd { font: inherit; font-size: 12px; color: var(--text-weaker); }
[data-czek-tabs] { display: flex; flex-shrink: 0; gap: 2px; }
[data-czek-chats] [data-czek-tabs] button { padding: 3px 10px; border-radius: 6px; font-size: 12px; color: var(--text-weak); }
[data-czek-chats] [data-czek-tabs] button:hover { color: var(--text-strong); }
[data-czek-chats] [data-czek-tabs] button[aria-pressed="true"] { background: var(--surface-base-active); color: var(--text-strong); }
[data-czek-new] { display: flex; flex-shrink: 0; align-items: center; gap: 8px; height: 34px; padding: 0 8px; border-radius: 8px; color: var(--text-strong) !important; }
[data-czek-new]:hover { background: var(--surface-base-hover); }
/* plus kreslený z pruhů: znak „+“ z písma neseděl ve středu */
[data-czek-new] i {
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: linear-gradient(#ffffff, #ffffff) center / 10px 2px no-repeat, linear-gradient(#ffffff, #ffffff) center / 2px 10px no-repeat, var(--czek-accent-strong);
}
[data-czek-new] small { margin-left: auto; max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--text-weaker); }
[data-czek-list] { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: thin; }
[data-czek-list] h3 { margin: 0; padding: 10px 8px 4px; font-size: 11px; font-weight: 500; color: var(--text-weak); }
[data-czek-list] p { padding: 8px; color: var(--text-weak); }
[data-czek-list] a { display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 8px; border-radius: 8px; }
[data-czek-list] a:hover { background: var(--surface-base-hover); }
[data-czek-list] a[aria-current="page"] { background: var(--surface-base-active); color: var(--text-strong); }
[data-czek-list] a span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[data-czek-busy] { flex-shrink: 0; width: 7px; height: 7px; border-radius: 50%; background: var(--czek-accent); }
[data-czek-foot] { position: relative; flex-shrink: 0; padding-top: 6px; border-top: 1px solid var(--v2-border-border-muted); }
[data-czek-chats] [data-czek-profile] { display: flex; align-items: center; gap: 8px; width: 100%; padding: 5px 6px; border-radius: 8px; color: var(--text-strong); }
[data-czek-chats] [data-czek-profile]:hover, [data-czek-chats] [data-czek-profile][aria-expanded="true"] { background: var(--surface-base-hover); }
[data-czek-profile] i { display: grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; background: var(--surface-raised-strong); font-style: normal; font-size: 12px; overflow: hidden; flex-shrink: 0; }
[data-czek-profile] img { width: 100%; height: 100%; object-fit: cover; }
[data-czek-profile] span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[data-czek-menu] {
  position: absolute;
  bottom: calc(100% + 4px);
  left: 0;
  right: 0;
  display: flex;
  flex-direction: column;
  padding: 4px;
  background: var(--surface-float-base);
  border: 1px solid var(--v2-border-border-base);
  border-radius: 12px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3);
}
[data-czek-menu][hidden] { display: none; }
[data-czek-chats] [data-czek-menu] button { padding: 8px 10px; border-radius: 8px; text-align: left; }
[data-czek-chats] [data-czek-menu] button:hover { background: var(--surface-base-hover); color: var(--text-strong); }

/* pole promptu: preset a model v jedné řadě vedle „+“ (uživatel 10. 12.), řádek pod polem tím odpadne */
form[data-dock-surface="shell"] + [data-dock-surface="tray"][data-dock-attach="top"] { position: relative; z-index: 12; margin: -40px 52px 8px 44px !important; padding: 0 !important; background: transparent !important; border: 0 !important; box-shadow: none !important; pointer-events: none; }
form[data-dock-surface="shell"] + [data-dock-surface="tray"][data-dock-attach="top"] > div { padding: 2px 0 !important; align-items: center; }
form[data-dock-surface="shell"] + [data-dock-surface="tray"][data-dock-attach="top"] button, form[data-dock-surface="shell"] + [data-dock-surface="tray"][data-dock-attach="top"] [data-component="select"] { pointer-events: auto; }

/* zavřený panel zmizí celý, bez pruhu se složkami projektů; ikony v horní liště sedí u levého okraje */
[data-component="sidebar-nav-desktop"]:not([data-czek-open]) { visibility: hidden; }
div[style*="--main-left: 4rem"] { --main-left: 0px !important; }
header .ml-14 { margin-left: 0 !important; }

/* Kontext zkráceně: z mřížky jen model, limit, tokeny a využití (4.–7. položka) */
[data-czek-ctx="slim"] { gap: 16px !important; }
[data-czek-ctx="slim"] > :not(.grid):not([data-czek-more]) { display: none !important; }
[data-czek-ctx="slim"] > .grid { grid-template-columns: 1fr 1fr; }
[data-czek-ctx="slim"] > .grid > :not(:nth-child(n+4):nth-child(-n+7)) { display: none; }
[data-czek-ctx="slim"] > .grid > :nth-child(4) { grid-column: 1 / -1; }
[data-czek-more] { align-self: flex-start; padding: 6px 12px; border: 1px solid var(--v2-border-border-base); border-radius: 8px; background: transparent; color: var(--text-base); font-size: 12px; cursor: pointer; }
[data-czek-more]:hover { background: var(--surface-base-hover); color: var(--text-strong); }
/* hledání je v levém panelu; v horní liště zůstává jen se zavřeným panelem */
body:has([data-component="sidebar-nav-desktop"][data-czek-open]) header button:has([data-component="keybind"]) { visibility: hidden; }

/* pravý panel (Recenze, Kontext): poloviční šířka. „width: auto“ má OpenCode jen u otevřeného panelu s recenzí */
@media (min-width: 768px) {
  /* 370 px = nejmíň, kam se vejde lišta recenze (Git změny, Jednotný/Rozdělit, Rozbalit vše) */
  #review-panel[style*="width: auto"] { flex: 0 0 var(--czek-side-w, clamp(370px, 31%, 480px)) !important; }
  div:has(+ #review-panel[style*="width: auto"]) { flex: 1 1 0% !important; width: auto !important; min-width: 0; }
  div:has(+ #review-panel[style*="width: auto"]) [data-component="resize-handle"][data-direction="horizontal"] { display: none; }
  #review-panel[style*="width: auto"] > [data-czek-grip] { position: absolute; top: 0; bottom: 0; left: 0; z-index: 30; width: 6px; cursor: col-resize; touch-action: none; }
  #review-panel > [data-czek-grip]:hover { background: var(--czek-accent-weak); }
}
`;

const chatsScript = (lang) => `(${page})(${JSON.stringify(TEXT[lang] || TEXT.cs)});`;

module.exports = { CHATS_CSS, chatsScript };
