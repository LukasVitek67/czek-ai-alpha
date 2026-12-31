'use strict';
// Panely okna OpenCode jako v Claude (uživatel 10. 12. 2026: „nechci na straně sessions, ale rovnou chats“, hledání
// nad levý panel, pravý panel o polovinu užší).
// Vlevo: hledání, Nový chat a jeden seznam chatů ze všech složek (GET /experimental/session). Původní panel po
// složkách projektů je pod přepínačem Chaty | Složky. Vpravo: poloviční šířka s vlastním tažením – OpenCode mu
// rezervuje aspoň 480 px (800 px při srovnání vedle sebe), proto se šířka nenastavuje přes něj.
// chatsScript() vkládá main.js do stránky (executeJavaScript), CHATS_CSS je součást LOOK_CSS v ocLook.js.

const workspaceCore = require('./workspaceCore');
const installWorkspace = require('./ocWorkspace');
const installQuick = require('./ocQuick');
const worktrees = require('./ocWorktrees');
const workbench = require('./workbench/renderer');
const threadList = require('./workbench/threads');
const { installQueue } = require('./ocQueue');
const { internal } = require('./guard/task-kind.cjs');

const TEXT = {
  cs: { search: 'Hledat', newChat: 'Nový chat', chats: 'Chaty', folders: 'Složky', today: 'Dnes', yesterday: 'Včera', week: 'Posledních 5 dní', older: 'Starší', showMore: 'Zobrazit více', showLess: 'Skrýt starší', empty: 'Zatím žádné chaty', loading: 'Načítám chaty…', settings: 'Nastavení', help: 'Nápověda', profile: 'Profil', more: 'Zobrazit všechno', less: 'Skrýt podrobnosti', running: 'pracuje', resize: 'Tažením změníš šířku, dvojklik vrátí výchozí' },
  en: { search: 'Search', newChat: 'New chat', chats: 'Chats', folders: 'Folders', today: 'Today', yesterday: 'Yesterday', week: 'Last 5 days', older: 'Older', showMore: 'Show more', showLess: 'Show less', empty: 'No chats yet', loading: 'Loading chats…', settings: 'Settings', help: 'Help', profile: 'Profile', more: 'Show everything', less: 'Hide details', running: 'working', resize: 'Drag to resize, double-click to reset' },
};

// Běží ve stránce (serializuje se přes toString), nesmí používat nic z okolí.
function page(T, core, initWorkspace, initQuick, initQueue, initWorktrees, initWorkbench, initThreads) {
  if (window.__czekChats) return;
  window.__czekChats = true;
  const en = T.chats === 'Chats';
  const tx = (english, czech) => en ? english : czech;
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
  const PIN_KEY = 'czek.pinnedChats';
  const pinned = new Set();
  try {
    const saved = JSON.parse(localStorage.getItem(PIN_KEY) || '[]');
    if (Array.isArray(saved)) for (const id of saved) if (typeof id === 'string') pinned.add(id);
  } catch {}
  const pin = id => {
    if (pinned.has(id)) pinned.delete(id); else pinned.add(id);
    try { localStorage.setItem(PIN_KEY, JSON.stringify([...pinned])); } catch {}
    tick();
  };
  const href = c => `/${b64(c.directory)}/session${c.id ? '/' + encodeURIComponent(c.id) : ''}`;
  function go(url) {
    if (url === location.pathname) return;
    // Use the same navigation as the sidebar so OpenCode owns drafts and route transitions.
    const a = el('a', { href: url, hidden: '' });
    document.body.append(a); a.click(); a.remove();
  }
  let view = localStorage.getItem(VIEW) === 'folders' ? 'folders' : 'chats';
  // seznam z minula hned, čerstvý přijde za chvíli; dokud nedorazí, „žádné chaty“ netvrdit (server při startu i vteřiny mlčí)
  const CACHE = 'czek-chats-cache';
  let known = false;
  let chats = [];
  try { const c = JSON.parse(localStorage.getItem(CACHE) || '[]'); if (Array.isArray(c)) chats = c.filter((x) => x && x.id && x.time); } catch {}
  let busy = {};
  let busyDir = '';
  let busyUntil = 0;
  let loadedAt = 0;
  let loadedPath = '';
  let loading = null;

  const load = async () => {
    const { dir } = here();
    if (loading?.dir === dir) return;
    const previous = loading;
    const task = { dir, controller: new AbortController() };
    loading = task;
    if (previous) {
      clearTimeout(previous.deadline);
      previous.controller.abort();
    }
    const finish = () => {
      clearTimeout(task.deadline);
      if (loading === task) { loading = null; tick(); }
    };
    task.deadline = setTimeout(() => {
      task.controller.abort();
      finish();
    }, 10_000);
    const isCurrent = () => loading === task && !task.controller.signal.aborted && here().dir === dir;
    const options = { signal: task.controller.signal };
    loadedAt = Date.now();
    loadedPath = location.pathname;
    try {
      const r = await fetch('/experimental/session?roots=true&limit=200', options);
      const sessions = r.ok ? await r.json() : null;
      if (!isCurrent()) return;
      if (Array.isArray(sessions)) {
        chats = sessions.filter((s) => !s.parentID && !(s.time && s.time.archived)).sort((a, b) => b.time.updated - a.time.updated)
          // než chat dostane jméno, jmenuje se v OpenCode „New session - 2026-12-25T22:42:09.123Z“
          .map((s) => (/^New session - \d{4}-\d\d-\d\dT/.test(s.title) ? { ...s, title: T.newChat } : s));
        known = true;
        try { localStorage.setItem(CACHE, JSON.stringify(chats.slice(0, 80).map(({ id, title, directory, time }) => ({ id, title, directory, time })))); } catch {}
      }
      if (dir) {
        const st = await fetch('/session/status?directory=' + encodeURIComponent(dir), options);
        const snapshot = st.ok ? await st.json() : null;
        if (isCurrent() && snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot)) {
          busy = snapshot;
          busyDir = dir;
          // Keep the last confirmed activity briefly across failed status polls.
          busyUntil = performance.now() + 15_000;
        }
      } else {
        busy = {};
        busyDir = '';
      }
    } catch { /* server se restartuje – zkusí se znovu */ }
    finally { finish(); }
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

  let outsideProfileMenu;
  for (const type of ['pointerdown', 'focusin']) {
    document.addEventListener(type, (e) => outsideProfileMenu?.(e.target));
  }
  const build = (nav) => {
    const search = el('button', { type: 'button', 'data-czek-search': '' }, el('span', {}, T.search), el('kbd', {}, 'Ctrl+K'));
    search.addEventListener('click', () => quick.open());
    const tabs = el('div', { 'data-czek-tabs': '' });
    for (const v of ['folders', 'chats']) {
      const b = el('button', { type: 'button', 'data-view': v }, T[v]);
      b.addEventListener('click', () => { view = v; localStorage.setItem(VIEW, v); tick(); });
      tabs.append(b);
    }
    // dole jen Profil; po kliknutí nabídka jako v Claude (i s položkami dřívější horní lišty okna)
    const menu = el('div', { 'data-czek-menu': '', role: 'menu', 'aria-label': T.profile, hidden: '' });
    const profile = el('button', { type: 'button', 'data-czek-profile': '', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, el('i', { 'aria-hidden': 'true' }, T.profile[0]), el('span', {}, T.profile));
    const items = [];
    const close = (restoreFocus = false) => {
      menu.hidden = true;
      profile.setAttribute('aria-expanded', 'false');
      if (outsideProfileMenu === closeIfOutside) outsideProfileMenu = undefined;
      if (restoreFocus && profile.isConnected) profile.focus({ preventScroll: true });
    };
    const closeIfOutside = (target) => {
      if (!menu.contains(target) && !profile.contains(target)) close();
    };
    const openAt = (index = 0) => {
      outsideProfileMenu?.(profile);
      outsideProfileMenu = closeIfOutside;
      menu.hidden = false;
      profile.setAttribute('aria-expanded', 'true');
      items[index]?.focus({ preventScroll: true });
    };
    const item = (label, run) => {
      const b = el('button', { type: 'button', role: 'menuitem', tabindex: '-1' }, label);
      b.addEventListener('click', () => { close(true); run(); });
      items.push(b);
      menu.append(b);
    };
    // klíče, zobrazení i zbytek dřívější horní lišty je v nastavení (src/ocSettings.js)
    const settingsAt = (s) => (window.__czekOpenSettings ? window.__czekOpenSettings(s) : railClick(nav, 'settings-gear'));
    item(T.settings, () => settingsAt('general'));
    item(T.help, () => (window.__czekOpenHelp ? window.__czekOpenHelp() : railClick(nav, 'help')));
    const context = el('button', { type: 'button', 'data-czek-context': '', hidden: '',
      'aria-label': tx('View context usage', 'Zobrazit využití kontextu') });
    context.title = context.getAttribute('aria-label');
    context.addEventListener('click', () => nativeContext()?.click());
    profile.addEventListener('click', () => { if (menu.hidden) openAt(); else close(true); });
    profile.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation();
        openAt(e.key === 'ArrowUp' ? items.length - 1 : 0);
      } else if (e.key === 'Escape' && !menu.hidden) {
        e.preventDefault(); e.stopPropagation();
        close(true);
      }
    });
    menu.addEventListener('keydown', (e) => {
      if (menu.hidden) return;
      if (e.key === 'Tab') {
        // Resume native Tab/Shift+Tab order from the trigger, not a hidden item.
        close(true);
        return;
      }
      if (!['Escape', 'Home', 'End', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') { close(true); return; }
      const index = items.indexOf(document.activeElement);
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1
        : (index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next]?.focus({ preventScroll: true });
    });
    const newChat = el('a', { 'data-czek-new': '', 'data-czek-only-chats': '' }, el('i', { 'aria-hidden': 'true' }), el('span', {}, T.newChat), el('small', {}));
    const row = (item, action, attrs, title, text) => {
      if (!action) return item;
      const b = el('button', { type: 'button', ...attrs, 'aria-label': title, title }, el('i', { 'aria-hidden': 'true' }), text);
      b.onclick = action;
      return el('div', { 'data-czek-row': '', ...(item === newChat ? { 'data-czek-only-chats': '' } : {}) }, item, b);
    };
    const root = el('div', { 'data-czek-chats': '' },
      row(newChat, trees?.show, { 'data-czek-trees': '' }, trees?.title, ''),
      row(search, tools?.agents, { 'data-czek-agents': '', 'aria-keyshortcuts': 'Control+Shift+J' },
        tx('Parallel agents', 'Souběžní agenti') + ' · Ctrl Shift J', tx('Agents', 'Agenti')),
      tabs, threads.control(),
      el('div', { 'data-czek-list': '', 'data-czek-only-chats': '' }),
      el('div', { 'data-czek-foot': '', 'data-czek-only-chats': '' }, menu, profile, context));
    nav.append(root);
    paintProfile();
    return root;
  };

  const dialog = el('dialog', { 'data-czek-chat-dialog': '' });
  document.body.append(dialog);
  function confirmChat(title, label, value) {
    return new Promise(resolve => {
      const field = value === undefined ? null : el('input', { 'aria-label': label, maxlength: '200', value });
      const heading = el('h2', { id: 'czek-chat-dialog-title' }, title);
      dialog.setAttribute('aria-labelledby', heading.id);
      const cancel = el('button', { type: 'submit', value: 'cancel' }, tx('Cancel', 'Zrušit'));
      const submit = el('button', { type: 'submit', value: 'apply' }, label);
      dialog.replaceChildren(el('form', { method: 'dialog' }, heading, ...(field ? [field] : []),
        el('footer', {}, submit, cancel)));
      dialog.returnValue = '';
      dialog.addEventListener('close', () => resolve(dialog.returnValue === 'apply' ? (field ? field.value.trim() : true) : null), { once: true });
      dialog.showModal();
      if (field) { field.focus(); field.select(); } else cancel.focus();
    });
  }

  const chatMenu = el('div', { 'data-czek-chat-menu': '', role: 'menu', hidden: '' });
  document.body.append(chatMenu);
  let menuButton;
  const closeChatMenu = (restoreFocus = false) => {
    const trigger = menuButton;
    menuButton = null;
    chatMenu.hidden = true;
    trigger?.setAttribute('aria-expanded', 'false');
    if (restoreFocus && trigger?.isConnected) trigger.focus({ preventScroll: true });
  };
  document.addEventListener('pointerdown', e => {
    if (!chatMenu.contains(e.target) && !menuButton?.contains(e.target)) closeChatMenu();
  });
  const closeChatMenuAfterLayout = () => {
    const trigger = menuButton;
    const restoreFocus = !chatMenu.hidden && chatMenu.contains(document.activeElement);
    closeChatMenu();
    if (!restoreFocus || !trigger?.isConnected) return;
    const sidebar = trigger.closest('[data-czek-open="chats"]');
    if (!sidebar) return;
    const visibleIn = (node, bounds) => {
      const r = node?.getBoundingClientRect();
      return r && r.width > 0 && r.height > 0
        && r.top < Math.min(innerHeight, bounds?.bottom ?? innerHeight)
        && r.bottom > Math.max(0, bounds?.top ?? 0)
        && r.left < Math.min(innerWidth, bounds?.right ?? innerWidth)
        && r.right > Math.max(0, bounds?.left ?? 0);
    };
    const listBounds = trigger.closest('[data-czek-list]')?.getBoundingClientRect();
    const fallback = sidebar.querySelector('[data-czek-new]');
    const next = visibleIn(trigger, listBounds) ? trigger : visibleIn(fallback) ? fallback : null;
    next?.focus({ preventScroll: true });
  };
  document.addEventListener('scroll', e => {
    if (e.target?.contains?.(menuButton)) closeChatMenuAfterLayout();
  }, true);
  window.addEventListener('resize', closeChatMenuAfterLayout);
  chatMenu.addEventListener('keydown', e => {
    const buttons = [...chatMenu.querySelectorAll('button')];
    const index = buttons.indexOf(document.activeElement);
    if (e.key === 'Escape' || e.key === 'Tab') {
      closeChatMenu(true);
      if (e.key === 'Escape') e.preventDefault();
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
      e.preventDefault();
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1
        : (index + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
      buttons[next]?.focus();
    }
  });
  const actionStatus = el('div', { 'data-czek-chat-status': '', role: 'status', hidden: '' });
  document.body.append(actionStatus);
  let statusTimer;
  function showChatError() {
    clearTimeout(statusTimer);
    actionStatus.textContent = tx('Chat action failed. Try again.', 'Akce chatu selhala. Zkus to znovu.');
    actionStatus.hidden = false;
    statusTimer = setTimeout(() => { actionStatus.hidden = true; }, 5000);
  }
  async function chatRequest(chat, method, body, resource = '') {
    const response = await fetch(`/session/${encodeURIComponent(chat.id)}${resource}?directory=${encodeURIComponent(chat.directory)}`, {
      method, ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) throw new Error(`Chat API ${response.status}`);
    return response.json();
  }
  function showChatMenu(chat, trigger, point) {
    if (!chatMenu.hidden && menuButton === trigger && !point) { closeChatMenu(true); return; }
    closeChatMenu();
    const actions = [
      [tx('Rename', 'Přejmenovat'), async () => {
        const name = await confirmChat(tx('Rename chat', 'Přejmenovat chat'), tx('Save', 'Uložit'), chat.title);
        if (!name || name === chat.title) return;
        await chatRequest(chat, 'PATCH', { title: name });
        await load();
      }],
      [pinned.has(chat.id) ? tx('Unpin', 'Odepnout') : tx('Pin', 'Připnout'), async () => pin(chat.id)],
      ...threads.menu(chat),
      [tx('Export', 'Exportovat'), async () => {
        const info = await chatRequest(chat, 'GET');
        const messages = await chatRequest(chat, 'GET', null, '/message');
        const url = URL.createObjectURL(new Blob([JSON.stringify({ info, messages }, null, 2)], { type: 'application/json' }));
        el('a', { href: url, download: `${chat.id}.json` }).click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }],
      [tx('Archive', 'Archivovat'), async () => {
        await chatRequest(chat, 'PATCH', { time: { archived: Date.now() } });
        if (here().id === chat.id) location.assign(`/${b64(chat.directory)}/session`);
        else await load();
      }],
      [tx('Delete…', 'Smazat…'), async () => {
        if (!await confirmChat(`${tx('Delete chat?', 'Smazat chat?')} ${chat.title}`, tx('Delete', 'Smazat'))) return;
        await chatRequest(chat, 'DELETE');
        if (pinned.has(chat.id)) pin(chat.id);
        if (here().id === chat.id) location.assign(`/${b64(chat.directory)}/session`);
        else await load();
      }],
    ];
    chatMenu.replaceChildren(...actions.map(([label, run]) => {
      const b = el('button', { type: 'button', role: 'menuitem', tabindex: '-1' }, label);
      b.addEventListener('click', () => { closeChatMenu(true); run().catch(showChatError); });
      return b;
    }));
    menuButton = trigger;
    trigger.setAttribute('aria-expanded', 'true');
    const rect = trigger.getBoundingClientRect();
    chatMenu.hidden = false;
    chatMenu.style.left = `${Math.max(4, Math.min(point?.x ?? rect.right, innerWidth - chatMenu.offsetWidth - 4))}px`;
    chatMenu.style.top = `${Math.max(4, Math.min(point?.y ?? rect.bottom, innerHeight - chatMenu.offsetHeight - 4))}px`;
    chatMenu.firstElementChild.focus({ preventScroll: true });
  }

  const activity = new Map();
  window.addEventListener('czek:threads', event => {
    try {
      const { waiting, running, errors } = JSON.parse(event.detail);
      activity.clear();
      for (const id of running) activity.set(id, 'running');
      for (const id of errors) activity.set(id, 'error');
      for (const [id] of waiting) activity.set(id, 'waiting');
    } catch {}
  });
  window.dispatchEvent(new Event('czek:threads-ready'));
  let showOlder = false;
  const isBusy = (id, dir) => {
    const type = dir && busyDir === dir && performance.now() < busyUntil ? busy[id]?.type : null;
    return type === 'busy' || type === 'retry';
  };
  const paintBusy = (entry, id, dir) => {
    const state = activity.get(id);
    if (state === 'waiting' || state === 'error') {
      const label = state === 'waiting' ? tx('Needs your reply', 'Čeká na odpověď') : tx('Task failed', 'Úloha selhala');
      if (entry.state !== state) {
        entry.badge?.remove();
        entry.badge = el('i', { 'data-cw-state': state, title: label, 'aria-label': label, role: 'img' }, state === 'waiting' ? '?' : '!');
        entry.link.append(entry.badge);
      }
      entry.state = state; return;
    }
    if (entry.state) { entry.badge?.remove(); entry.badge = null; entry.state = ''; }
    if (state === 'running' || isBusy(id, dir)) {
      if (!entry.badge) { entry.badge = el('i', { 'data-czek-busy': '', title: T.running }); entry.link.append(entry.badge); }
    } else if (entry.badge) { entry.badge.remove(); entry.badge = null; }
  };
  const fill = (root) => {
    const cur = here();
    const day = new Date().setHours(0, 0, 0, 0);
    // Use local calendar days: a day can span 23 or 25 hours at a DST change.
    const daysAgo = (n) => { const d = new Date(day); return d.setDate(d.getDate() - n); };
    const yesterday = daysAgo(1);
    const fiveDays = daysAgo(4); // today + 4 previous days = last 5 calendar days
    // čas chatu se při práci agenta mění pořád; překreslit jen když se změní skupina nebo pořadí (jinak by se zavírala otevřená nabídka chatu)
    const groupOf = (t) => (t >= day ? T.today : t >= yesterday ? T.yesterday : t >= fiveDays ? T.week : T.older);
    const { visible, mode, version, marked } = threads.collect(root, chats);
    const key = JSON.stringify([view, cur, day, showOlder, mode, version, marked, [...pinned], visible.map((c) => [c.id, c.directory, c.title, groupOf(c.time.updated)])]);
    if (root.czekKey === key) {
      for (const [id, entry] of root.czekBusyLinks) paintBusy(entry, id, cur.dir);
      return;
    }
    root.czekBusyLinks = new Map();
    root.czekKey = key;
    root.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
    const dir = cur.dir || (chats[0] && chats[0].directory) || '';
    const add = root.querySelector('[data-czek-new]');
    add.setAttribute('href', dir ? `/${b64(dir)}/session` : '/');
    add.title = dir;
    add.querySelector('small').textContent = dir ? folder(dir) : '';
    const list = root.querySelector('[data-czek-list]');
    const scroll = list.scrollTop;
    const active = document.activeElement;
    const menuInList = menuButton && list.contains(menuButton);
    const focusOrigin = menuInList && chatMenu.contains(active) ? menuButton : active;
    const focusRow = list.contains(focusOrigin) && focusOrigin?.parentElement;
    const focusId = focusRow && focusRow.getAttribute('data-czek-chat-id');
    const focusOptions = focusId && focusOrigin.hasAttribute('data-czek-chat-options');
    if (menuInList) closeChatMenu();
    let nextFocus;
    const nodes = [];
    const hiddenOlder = [];
    let group = '';
    const makeRow = (c) => {
      const a = el('a', { href: `/${b64(c.directory)}/session/${c.id}`, title: `${c.title}\n${c.directory}` }, el('span', {}, c.title));
      if (c.id === cur.id) a.setAttribute('aria-current', 'page');
      threads.decorate(a, c);
      const entry = { link: a, badge: null };
      root.czekBusyLinks.set(c.id, entry);
      paintBusy(entry, c.id, cur.dir);
      const more = el('button', { type: 'button', 'data-czek-chat-options': '', 'aria-haspopup': 'menu', 'aria-expanded': 'false',
        'aria-label': `${tx('Chat options', 'Možnosti chatu')} · ${c.title}` }, '⋯');
      const row = el('div', { 'data-czek-chat-row': '', 'data-czek-chat-id': c.id }, a, more);
      if (c.id === focusId) nextFocus = focusOptions ? more : a;
      more.addEventListener('click', () => showChatMenu(c, more));
      row.addEventListener('contextmenu', e => {
        e.preventDefault();
        showChatMenu(c, more, { x: e.clientX, y: e.clientY });
      });
      return row;
    };
    if (visible.some(c => pinned.has(c.id))) {
      nodes.push(el('h3', {}, tx('Pinned', 'Připnuté')));
      for (const c of visible) if (pinned.has(c.id)) nodes.push(makeRow(c));
    }
    const rest = visible.filter(c => !pinned.has(c.id));
    if (mode === 'projects') threads.group(nodes, rest, makeRow);
    else for (const c of rest) {
      const t = c.time.updated;
      const isOld = t < fiveDays;
      if (isOld && mode === 'open' && !showOlder && c.id !== cur.id) { hiddenOlder.push(c); continue; }
      const g = groupOf(t);
      if (g !== group) { group = g; nodes.push(el('h3', {}, g)); }
      nodes.push(makeRow(c));
    }
    if (hiddenOlder.length || (mode === 'open' && showOlder && rest.some(c => c.time.updated < fiveDays))) {
      const toggle = el('button', { type: 'button', 'data-czek-show-older': '', 'aria-expanded': String(showOlder) },
        showOlder ? T.showLess : `${T.showMore} (${hiddenOlder.length})`);
      toggle.addEventListener('click', () => { showOlder = !showOlder; root.czekKey = ''; fill(root); });
      nodes.push(toggle);
    }
    list.replaceChildren(...(nodes.length ? nodes : [el('p', {}, known ? T.empty : T.loading)]));
    list.scrollTop = scroll;
    if (focusId) (nextFocus || add).focus({ preventScroll: true });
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

  const nativeContext = () => document.querySelector('[data-session-title] button:has([data-component^="progress-circle"])');
  function moveContext() {
    const control = nativeContext();
    const icon = control?.querySelector('svg');
    const roots = [...document.querySelectorAll('[data-czek-open="chats"] [data-czek-context]')].filter(b => b.parentElement.getClientRects().length);
    document.documentElement.toggleAttribute('data-czek-sidebar-context', roots.length > 0 && !!icon);
    const current = here().id;
    const activeMenu = roots.some(button => [...button.closest('[data-czek-chats]').querySelectorAll('[data-czek-chat-row] a')]
      .some(link => link.getAttribute('aria-current') === 'page' && link.pathname.endsWith('/' + current)));
    document.documentElement.toggleAttribute('data-czek-sidebar-actions', activeMenu);
    for (const button of roots) {
      button.hidden = !icon;
      if (icon && button.czekIcon !== icon.outerHTML) {
        button.czekIcon = icon.outerHTML;
        button.replaceChildren(icon.cloneNode(true));
      }
    }
  }

  // šířka otevřeného panelu pro hlavičku: nad panelem má jeho tón (ocLook.js), takže panel sahá až nahoru
  function navWidth() {
    const nav = document.querySelector('[data-component="sidebar-nav-desktop"][data-czek-open]');
    const w = `${nav ? Math.round(nav.getBoundingClientRect().width) : 0}px`;
    const root = document.documentElement;
    if (root.style.getPropertyValue('--czek-nav-w') !== w) root.style.setProperty('--czek-nav-w', w);
  }

  const queue = initQueue({ el, tx, here });
  const review = initWorkspace({ el, tx, core, here, go, href,
    busy: id => activity.get(id) === 'running' || activity.get(id) === 'waiting' || isBusy(id, here().dir),
  });
  const trees = initWorktrees({ el, tx, here, go, href, chats: () => chats, activity });
  const tools = initWorkbench({ el, tx, here, go, href, load, review, trees, activity, chats: () => chats, core, pin, pinned });
  const threads = initThreads({ el, tx, here, tick, activity, folder, tools });
  const projectTools = el('div', { 'data-czek-project-tools': '' });
  if (trees && tools) {
    const branch = el('button', { type: 'button', title: trees.title, 'aria-label': trees.title, 'data-czek-trees': '' }, el('i', { 'aria-hidden': 'true' }));
    branch.onclick = trees.show;
    const agents = tx('Agents', 'Agenti');
    const launch = el('button', { type: 'button', title: agents + ' · Ctrl Shift J', 'aria-label': agents,
      'aria-keyshortcuts': 'Control+Shift+J', 'data-czek-agents': '' }, el('i', { 'aria-hidden': 'true' }), el('span', {}, agents));
    launch.onclick = tools.agents;
    projectTools.append(branch, launch);
  }
  const quick = initQuick({ el, tx, core, here, T, href, go, pin, pinned, review, trees, tools,
    chats: () => [...chats.filter(c => pinned.has(c.id)), ...chats.filter(c => !pinned.has(c.id))],
    activity,
    busy: id => activity.get(id) === 'running' || (!activity.has(id) && isBusy(id, here().dir)),
  });

  function tick() {
    slimContext();
    const left = document.querySelector('header > div.grid > div:first-child');
    if (left && projectTools.childElementCount && projectTools.parentElement !== left) left.append(projectTools);
    document.querySelectorAll('[data-component="sidebar-nav-desktop"], [data-component="sidebar-nav-mobile"]').forEach((nav) => {
      const root = nav.querySelector(':scope > [data-czek-chats]') || build(nav);
      // zavřený panel = jen úzký pruh OpenCode, ten necháváme. Šířka <nav> se zavřením nemění (hlavní plocha ho
      // překryje), OpenCode ale obsah vedle pruhu označí jako inert
      const closed = nav.querySelector('[data-component="sidebar-rail"]')?.nextElementSibling?.hasAttribute('inert');
      if (!closed && nav.getBoundingClientRect().width > 150) {
        if (nav.getAttribute('data-czek-open') !== view) nav.setAttribute('data-czek-open', view);
      } else nav.removeAttribute('data-czek-open');
      if (!nav.czekWidth) { nav.czekWidth = new ResizeObserver(navWidth); nav.czekWidth.observe(nav); }
      fill(root);
    });
    document.documentElement.toggleAttribute('data-czek-nav-open', !!document.querySelector('[data-component="sidebar-nav-desktop"][data-czek-open]')); // místo body:has(…), které se přepočítávalo s každou změnou stránky
    navWidth();
    moveContext();
    review.sync(); quick.sync(); queue.sync(); tools?.sync();
    const side = document.getElementById('review-panel');
    if (side && !side.querySelector(':scope > [data-czek-grip]')) grip(side);
  }

  setInterval(() => {
    tick();
    if (location.pathname !== loadedPath || (!document.hidden && Date.now() - loadedAt > 4000)) load();
  }, 500);
  load();
}

const CHATS_CSS = require('./ocWorkspaceStyle') + worktrees.css + workbench.css + `
[data-czek-chats] { display: none; }
[data-czek-project-tools]{display:flex;align-items:center;gap:3px;flex-shrink:0;-webkit-app-region:no-drag;app-region:no-drag;margin-left:4px}
[data-czek-project-tools] button{border:0;border-radius:6px;display:inline-flex;align-items:center;gap:6px;padding:0 7px;height:28px;background:none;color:var(--text-weak);font:inherit;cursor:pointer}
[data-czek-project-tools] button:hover{background:var(--surface-base-hover);color:var(--text-strong)}
html[data-czek-nav-open] [data-czek-project-tools]{display:none}
@media(max-width:1050px){[data-czek-project-tools] span{display:none}}
[data-czek-open] > [data-czek-chats] {
  position: absolute;
  inset: 0;
  z-index: 20;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 10px 10px;
  background: var(--v2-background-bg-deep);
  color: var(--text-base);
  font-size: 13px;
}
[data-czek-open="folders"] > [data-czek-chats] { bottom: auto; }
[data-czek-open="folders"] [data-czek-only-chats] { display: none !important; }
[data-czek-open="folders"] > :not([data-czek-chats]) { box-sizing: border-box; padding-top: 82px; }
[data-czek-chats] button { font: inherit; color: inherit; background: transparent; border: 0; cursor: pointer; }
[data-czek-chats] a { color: inherit; text-decoration: none; }
[data-czek-chats] [data-czek-search] {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  height: 32px;
  padding: 0 10px;
  border-radius: 6px;
  color: var(--text-weak);
}
[data-czek-search]:hover { background: var(--surface-base-hover) !important; color: var(--text-strong) !important; }
[data-czek-search] kbd { font: inherit; font-size: 12px; color: var(--text-weaker); }
/* přepínač je nadpis seznamu, ne další krabice */
[data-czek-tabs] { display: flex; flex-shrink: 0; gap: 16px; padding: 8px 10px 0; }
[data-czek-chats] [data-czek-tabs] button { padding: 2px 0; font-size: 13px; color: var(--text-weak); }
[data-czek-chats] [data-czek-tabs] button:hover { color: var(--text-strong); }
[data-czek-chats] [data-czek-tabs] button[aria-pressed="true"] { color: var(--text-strong); font-weight: 600; }
[data-czek-new] { display: flex; flex-shrink: 0; align-items: center; box-sizing: border-box; gap: 10px; height: 36px; padding: 0 9px; border: 1px solid var(--border-base); border-radius: 6px; color: var(--text-strong) !important; font-weight: 550; }
[data-czek-new]:hover { background: var(--surface-base-hover); }
/* plus kreslený z pruhů: znak „+“ z písma neseděl ve středu */
[data-czek-new] i {
  flex-shrink: 0;
  width: 12px;
  height: 12px;
  background: linear-gradient(currentColor, currentColor) center / 12px 2px no-repeat, linear-gradient(currentColor, currentColor) center / 2px 12px no-repeat;
}
[data-czek-new] small { margin-left: auto; max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; font-weight: 400; color: var(--text-weak); }
[data-czek-list] { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: none; -ms-overflow-style: none; }
[data-czek-list]::-webkit-scrollbar { display: none; }
[data-czek-chats] [data-czek-show-older] { display: flex; align-items: center; justify-content: center; width: 100%; height: 30px; margin-top: 6px; padding: 0 8px; border-radius: 6px; font-size: 12px; color: var(--text-weak); }
[data-czek-chats] [data-czek-show-older]:hover { background: var(--surface-base-hover); color: var(--text-strong); }
[data-czek-list] h3 { margin: 0; padding: 10px 10px 4px; font-size: 12px; font-weight: 400; color: var(--text-weak); }
[data-czek-list] p { padding: 8px; color: var(--text-weak); }
[data-czek-list] a { display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 10px; border-radius: 6px; }
[data-czek-list] a:hover { background: var(--surface-base-hover); }
[data-czek-list] a[aria-current="page"] { background: var(--surface-base-active); color: var(--text-strong); font-weight: 550; }
[data-czek-list] a span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[data-czek-chat-row] { display: flex; align-items: center; border-radius: 6px; }
[data-czek-chat-row] a { flex: 1; min-width: 0; }
[data-czek-chat-row] [data-cw-state] { flex:none;display:inline-grid;place-items:center;width:16px;height:16px;border-radius:50%;font:600 11px/1 system-ui;background:var(--czek-accent-weak);color:var(--text-interactive-base); }
[data-czek-chat-row] [data-cw-state=error] { color:var(--syntax-critical,#f39c90);background:color-mix(in srgb,currentColor 16%,transparent); }
[data-czek-chat-row]:has(a[aria-current="page"]) { background: var(--surface-base-active); }
[data-czek-chats] [data-czek-chat-options], [data-czek-chats] [data-czek-context] {
  flex: 0 0 28px; height: 28px; border-radius: 6px; font-size: 17px;
}
[data-czek-chat-row]:not(:hover, :focus-within) [data-czek-chat-options]:not([aria-expanded="true"]) { opacity: 0; }
[data-czek-chat-options]:hover, [data-czek-context]:hover { background: var(--surface-base-hover) !important; }
[data-czek-foot] { display: flex; align-items: center; gap: 4px; }
[data-czek-chats] [data-czek-foot] [data-czek-profile] { flex: 1; min-width: 0; }
[data-czek-context] svg { margin: auto; }
[data-czek-sidebar-actions] [data-session-title] [data-slot="dropdown-menu-trigger"],
[data-czek-sidebar-context] [data-session-title] [data-component="tooltip-v2-trigger"]:has([data-component^="progress-circle"]) {
  display: none !important;
}
[data-czek-chat-menu], [data-czek-chat-dialog], [data-czek-chat-status] {
  z-index: 9999; border: 1px solid var(--v2-border-border-base); border-radius: 10px;
  background: var(--surface-float-base); color: var(--text-strong); box-shadow: 0 8px 24px #0005;
}
[data-czek-chat-menu] { position: fixed; min-width: 150px; padding: 4px; }
[data-czek-chat-menu] button { display: block; width: 100%; padding: 7px 10px; text-align: left; border-radius: 6px; }
[data-czek-chat-menu] button:is(:hover, :focus-visible) { background: var(--surface-base-hover); }
[data-czek-chat-dialog] { padding: 16px; max-width: min(440px, 90vw); margin: auto; }
[data-czek-chat-dialog]::backdrop { background: #0007; }
[data-czek-chat-dialog] h2 { margin-bottom: 12px; }
[data-czek-chat-dialog] input { width: 100%; border: 1px solid var(--v2-border-border-base); padding: 6px 8px; border-radius: 6px; }
[data-czek-chat-dialog] footer { display: flex; flex-direction: row-reverse; justify-content: flex-start; gap: 4px; margin-top: 12px; }
[data-czek-chat-dialog] button { padding: 6px 10px; background: var(--surface-base-hover); border-radius: 6px; }
[data-czek-chat-status] { position: fixed; bottom: 20px; right: 20px; padding: 10px; }
[data-czek-busy] { flex-shrink: 0; width: 7px; height: 7px; border-radius: 50%; background: var(--czek-accent); }
[data-czek-foot] { position: relative; flex-shrink: 0; padding-top: 6px; border-top: 1px solid var(--v2-border-border-muted); }
[data-czek-chats] [data-czek-profile] { display: flex; align-items: center; gap: 8px; width: 100%; padding: 5px 6px; border-radius: 6px; color: var(--text-strong); }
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
  border-radius: 10px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3);
}
[data-czek-menu][hidden] { display: none; }
[data-czek-chats] [data-czek-menu] button { padding: 8px 10px; border-radius: 6px; text-align: left; }
[data-czek-chats] [data-czek-menu] button:is(:hover, :focus-visible) { background: var(--surface-base-hover); color: var(--text-strong); }
[data-czek-chats] :is([data-czek-profile], [data-czek-menu] button):focus-visible {
  outline: 2px solid var(--text-strong); outline-offset: -2px;
}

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
[data-czek-ctx="slim"] > :not(.grid):not([data-czek-more]):not([data-czek-ctx-usage]) { display: none !important; }
[data-czek-ctx="slim"] > .grid { grid-template-columns: 1fr 1fr; }
[data-czek-ctx="slim"] > .grid > :not(:nth-child(n+4):nth-child(-n+7)) { display: none; }
[data-czek-ctx="slim"] > .grid > :nth-child(4) { grid-column: 1 / -1; }
[data-czek-more] { align-self: flex-start; padding: 6px 12px; border: 1px solid var(--v2-border-border-base); border-radius: 6px; background: transparent; color: var(--text-base); font-size: 12px; cursor: pointer; }
[data-czek-more]:hover { background: var(--surface-base-hover); color: var(--text-strong); }
/* hledání je v levém panelu; v horní liště zůstává jen se zavřeným panelem */
html[data-czek-nav-open] header button:has([data-component="keybind"]) { visibility: hidden; }

/* pravý panel (Recenze, Kontext): poloviční šířka. „width: auto“ má OpenCode jen u otevřeného panelu s recenzí */
@media (min-width: 768px) {
  /* 370 px = nejmíň, kam se vejde lišta recenze (Git změny, Jednotný/Rozdělit, Rozbalit vše) */
  #review-panel[style*="width: auto"] { flex: 0 0 var(--czek-side-w, clamp(370px, 31%, 480px)) !important; }
  [data-czek-review-side]:has(+ #review-panel[style*="width: auto"]) { --czek-resize: none; flex: 1 1 0% !important; width: auto !important; min-width: 0; }
  [data-czek-review-side] [data-component="resize-handle"][data-direction="horizontal"] { display: var(--czek-resize, block); }
  #review-panel[style*="width: auto"] > [data-czek-grip] { position: absolute; top: 0; bottom: 0; left: 0; z-index: 30; width: 6px; cursor: col-resize; touch-action: none; }
  #review-panel > [data-czek-grip]:hover { background: var(--czek-accent-weak); }
}
`;

const chatsScript = (lang) => `(${page})(${JSON.stringify(TEXT[lang] || TEXT.cs)},
  (${workspaceCore})(${internal}), ${installWorkspace}, ${installQuick}, ${installQueue}, ${worktrees.installWorktrees}, ${workbench.script}, ${threadList});`;

module.exports = { CHATS_CSS, chatsScript };
