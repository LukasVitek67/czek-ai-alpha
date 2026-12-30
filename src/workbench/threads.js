'use strict';

// Local organization only. Keep the existing chronological list and pin order by default.
// Unread markers track updates since this device first saw a chat, not old imported history.
module.exports = function threadList({ el, tx, here, tick, activity, folder, tools }) {
  const key = 'czek.threads.v1', labels = {
    open: tx('Active', 'Aktivní'), projects: tx('By project', 'Po projektech'), folder: tx('This folder', 'Tato složka'),
    unread: tx('Unread', 'Nepřečtené'), running: tx('Running', 'Pracují'), attention: tx('Needs attention', 'K vyřízení'),
    later: tx('Snoozed', 'Odložené'), done: tx('Settled', 'Vyřízené'), all: tx('All', 'Vše'),
  };
  let mode = 'open', version = 0, previous = '';
  const entries = new Map(), muted = new Set();
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    mode = Object.hasOwn(labels, saved.mode) ? saved.mode : 'open';
    for (const [id, meta] of saved.entries || []) if (id && meta && typeof meta === 'object') entries.set(id, meta);
    for (const path of saved.collapsed || []) muted.add(path);
  } catch {}
  function persist(redraw = true) {
    if (redraw) version++;
    try { localStorage.setItem(key, JSON.stringify({ mode, entries: Array.from(entries).slice(-2000), collapsed: Array.from(muted).slice(-300) })); } catch {}
  }
  function touch(chat, patch) {
    entries.set(chat.id, { ...entries.get(chat.id), seen: chat.time.updated, ...patch });
    persist(); tick();
  }
  function sync(chats) {
    const id = here().id, now = Date.now();
    let changed = false, redraw = false;
    for (const c of chats) {
      let m = entries.get(c.id);
      if (!m) {
        m = { seen: c.time.updated };
        entries.set(c.id, m); changed = true;
      }
      const state = activity.get(c.id);
      const wake = m.done && state === 'running' || state === 'waiting' || state === 'error' ||
        c.time.updated > m.at && state !== 'running' || m.until && m.until <= now;
      if ((m.done || m.until) && wake) {
        delete m.done; delete m.until; delete m.at; changed = true; redraw = true;
      }
      if (c.id === id && (id !== previous || document.hasFocus() && m.seen !== c.time.updated && !m.forced)) {
        m.seen = c.time.updated; delete m.forced; changed = true;
      }
    }
    previous = id;
    // The paint key already includes unread indicators. Receiving another token
    // in the focused chat must not rebuild its row or dismiss an open menu.
    if (changed) persist(redraw);
  }
  const unread = chat => {
    const m = entries.get(chat.id);
    return !!(m?.forced || (m && chat.time.updated > m.seen && activity.get(chat.id) !== 'running'));
  };
  const relevant = c => {
    const m = entries.get(c.id), s = activity.get(c.id);
    switch (mode) {
      case 'projects': case 'open': return !m?.done && !m?.until;
      case 'folder': return c.directory === here().dir;
      case 'running': return s === 'running';
      case 'attention': return ['waiting', 'error'].includes(s);
      case 'unread': return unread(c);
      case 'later': return !!m?.until;
      case 'done': return !!m?.done;
      default: return true;
    }
  };
  function control() {
    const select = el('select', { 'data-czek-filter': '', 'data-czek-only-chats': '', 'aria-label': tx('Filter chats', 'Filtrovat chaty') });
    for (const [id, name] of Object.entries(labels)) select.append(el('option', { value: id }, name));
    select.value = mode;
    select.onchange = () => { mode = select.value; persist(); tick(); };
    return select;
  }
  function collect(root, chats) {
    sync(chats);
    const select = root.querySelector('[data-czek-filter]');
    if (select && select.value !== mode) select.value = mode;
    const visible = chats.filter(relevant);
    return { visible, mode, version, marked: visible.filter(c => ['running', 'attention'].includes(mode) || unread(c)).map(c => c.id) };
  }
  function menu(chat) {
    const actions = [], s = activity.get(chat.id), m = entries.get(chat.id);
    if (tools && here().dir && chat.id !== here().id) {
      actions.push([tx('Open beside chat', 'Otevřít vedle chatu'), async () => tools.beside(chat)]);
    }
    const seen = unread(chat);
    actions.push([seen ? tx('Mark as read', 'Označit jako přečtené') : tx('Mark as unread', 'Označit jako nepřečtené'),
      async () => touch(chat, { forced: !seen })]);
    if (m?.done || m?.until) {
      actions.push([tx('Move to active', 'Přesunout do aktivních'), async () => touch(chat, { done: false, until: 0 })]);
    } else if (s !== 'waiting' && s !== 'error') {
      actions.push([tx('Snooze for 1 hour', 'Odložit na hodinu'), async () => touch(chat, { until: Date.now() + 3600000, at: chat.time.updated })]);
      if (s !== 'running') actions.push([tx('Settle', 'Vyřídit'), async () => touch(chat, { done: true, at: chat.time.updated })]);
    }
    return actions;
  }
  function decorate(link, chat) {
    const m = entries.get(chat.id);
    if (unread(chat)) {
      link.setAttribute('data-wb-unread', '');
      link.append(el('i', { 'aria-label': labels.unread, title: labels.unread, role: 'img', 'data-wb-dot': '' }));
    }
    if (m?.until) link.title += '\n' + labels.later + ' · ' + new Date(m.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  function group(nodes, chats, makeRow) {
    const folders = new Map();
    for (const c of chats) {
      if (!folders.has(c.directory)) folders.set(c.directory, []);
      folders.get(c.directory).push(c);
    }
    for (const [path, list] of folders) {
      const shown = !muted.has(path);
      const header = el('button', { type: 'button', 'data-wb-project': '', 'aria-expanded': String(shown), title: path },
        el('span', {}, folder(path)), el('small', {}, String(list.length)));
      header.onclick = () => { if (shown) muted.add(path); else muted.delete(path); persist(); tick(); };
      nodes.push(header);
      if (shown) for (const item of list) nodes.push(makeRow(item));
    }
  }
  return { collect, control, menu, decorate, group };
};
