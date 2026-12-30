'use strict';

// Shares the sidebar snapshot. Opening or filtering the switcher performs no I/O.
function installQuick({ el, tx, core, chats, pinned, busy, activity, here, href, go, review, pin, T, trees, studio }) {
  const box = el('dialog', { 'data-czek-workspace': 'quick', 'aria-label': tx('Switch chat or run a command', 'Přejít na chat nebo spustit příkaz') });
  const title = tx('Search chats, folders or commands', 'Hledat chaty, složky nebo příkazy');
  const input = el('input', { placeholder: title, 'aria-label': title, role: 'combobox', 'aria-autocomplete': 'list',
    'aria-controls': 'czek-quick-list', 'aria-expanded': 'true', autocomplete: 'off', spellcheck: 'false' });
  const list = el('div', { id: 'czek-quick-list', role: 'listbox', 'aria-label': title });
  const tabs = el('div', { class: 'cw-filters' });
  const dismiss = el('button', { type: 'button', 'aria-label': tx('Close', 'Zavřít') }, 'Esc');
  const foot = el('footer', {}, el('kbd', {}, '↑ ↓'), tx('Select', 'Výběr'), el('kbd', {}, 'Enter'), tx('Open', 'Otevřít'),
    el('kbd', {}, 'Ctrl Tab'), tx('Next chat', 'Další chat'));
  box.append(el('div', { class: 'cw-query' }, input, dismiss), tabs, list, foot);
  document.body.append(box);

  let mode = '', index = 0, choices = [], last = '', previous;
  let threads = [];
  window.addEventListener('czek:studio-threads', e => {
    try {
      const rows = JSON.parse(e.detail);
      if (!Array.isArray(rows)) return;
      threads = rows; sync();
    } catch {}
  });
  if (studio) window.dispatchEvent(new Event('czek:studio-ready'));
  const modes = [
    ['', tx('All', 'Vše')], ['here', tx('This folder', 'Tato složka')],
    ['pins', tx('Pinned', 'Připnuté')], ['running', tx('Running', 'Pracují')],
    ['attention', tx('Needs attention', 'K vyřízení')], ['commands', tx('Commands', 'Příkazy')],
  ];
  for (const [key, label] of modes) {
    const b = el('button', { type: 'button', 'data-filter': key }, label);
    b.onclick = () => { mode = key; render(); input.focus(); };
    tabs.append(b);
  }
  function close() {
    if (!box.open) return;
    box.close();
    if (previous?.isConnected) previous.focus({ preventScroll: true });
    list.replaceChildren(); choices = []; previous = null;
  }
  function commands() {
    const actions = [], current = here(), chat = chats().find(c => c.id === current.id);
    const add = (name, action, shortcut = '') => actions.push({ name, action, shortcut });
    if (current.dir) add(T.newChat, () => go(href({ directory: current.dir })));
    if (chat) add(pinned.has(chat.id) ? tx('Unpin chat', 'Odepnout chat') : tx('Pin chat', 'Připnout chat'), () => pin(chat.id));
    if (current.id) add(tx('Find in this chat', 'Hledat v tomto chatu'), () => review.open('history'), 'Ctrl F');
    if (current.dir) add(tx('Review changes', 'Zkontrolovat změny'), () => review.open('diff'), 'Ctrl Alt R');
    if (trees && current.dir) add(trees.title + ' · worktree', trees.show);
    if (studio) add(tx('Studio · parallel agents and Git', 'Studio · souběžní agenti a Git'), studio, 'Ctrl Shift J');
    if (window.__czekOpenSettings) {
      add(tx('Usage and limits', 'Využití a limity'), () => window.__czekOpenSettings('usage'));
      add(T.settings, () => window.__czekOpenSettings('general'));
    }
    const trigger = (label, selector, shortcut) => {
      const element = document.querySelector(selector);
      if (element && !element.disabled) add(label, () => element.click(), shortcut);
    };
    trigger(tx('Search files', 'Hledat soubory'), 'header button:has([data-component="keybind"])', 'Ctrl P');
    trigger(tx('Toggle terminal', 'Přepnout terminál'), 'button[aria-controls="terminal-panel"][aria-expanded]:not([data-czek-terminal])');
    trigger(tx('Browser', 'Prohlížeč'), '[data-czek-br-btn]');
    trigger('FigCraft', '[data-czek-fc-btn]', 'Ctrl Shift G');
    return actions;
  }

  function select(n) {
    if (!choices.length) { input.removeAttribute('aria-activedescendant'); return; }
    choices[index]?.row.setAttribute('aria-selected', 'false');
    index = (n + choices.length) % choices.length;
    const { row } = choices[index];
    row.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', row.id);
    row.scrollIntoView({ block: 'nearest' });
  }
  function render(keep = false) {
    const pick = keep && choices[index]?.key;
    const query = input.value.trim(), filter = query.startsWith('>') ? 'commands' : mode;
    const dir = here().dir;
    const attention = id => ['waiting', 'error'].includes(activity.get(id));
    const sessions = chats(), count = sessions.filter(c => attention(c.id)).length +
      threads.filter(t => ['waiting', 'error'].includes(t.state)).length;
    for (const b of tabs.children) {
      b.setAttribute('aria-pressed', String(b.dataset.filter === filter));
      if (b.dataset.filter === 'attention') {
        b.textContent = tx('Needs attention', 'K vyřízení') + (count ? ' · ' + count : '');
        b.hidden = !count && filter !== 'attention';
      }
    }
    choices = []; list.replaceChildren();
    function add(label, sub, right, key, run, state = '') {
      const pos = choices.length;
      const path = sub.split(/[\\/]/).filter(Boolean);
      const short = sub.length > 54 && path.length > 2 ? '… / ' + path.slice(-2).join(' / ') : sub;
      const row = el('div', { role: 'option', 'aria-selected': 'false', id: 'czek-choice-' + pos, title: sub || label },
        el('span', { class: 'cw-dot', 'data-state': state, 'aria-hidden': 'true' }),
        el('span', { class: 'cw-name' }, label, ...(sub ? [el('small', {}, short)] : [])),
        el('kbd', {}, right));
      row.onpointerdown = e => e.preventDefault();
      row.onclick = () => { close(); run(); };
      row.onmousemove = e => { if (index !== pos && (e.movementX || e.movementY)) select(pos); };
      choices.push({ row, key }); list.append(row);
    }
    if (filter !== 'commands') {
      const rows = core.findChats(sessions, query, pinned, busy).filter(c => filter === 'pins' ? pinned.has(c.id)
        : filter === 'here' ? dir === c.directory : filter === 'running' ? busy(c.id) : filter === 'attention' ? attention(c.id) : true);
      for (const c of rows) {
        const run = busy(c.id), starred = pinned.has(c.id), current = here().id === c.id;
        const alert = activity.get(c.id) === 'waiting' ? tx('Needs your reply', 'Čeká na odpověď')
          : activity.get(c.id) === 'error' ? tx('Failed', 'Chyba') : '';
        const tag = [alert, starred && tx('Pinned', 'Připnuto'), run && T.running, current && tx('Here', 'Tady')].filter(Boolean).join(' · ');
        add(c.title || T.newChat, c.directory, tag, c.id, () => go(href(c)), alert ? activity.get(c.id) : run ? 'run' : starred ? 'pin' : current ? 'current' : '');
      }
    }
    if (studio && !['commands', 'pins'].includes(filter)) {
      const matched = threads.filter(t => (!query || core.contains('Studio ' + t.title + ' ' + t.directory, query)) &&
        (filter === 'here' ? dir === t.directory : filter === 'running' ? t.state === 'running' :
          filter === 'attention' ? ['waiting', 'error'].includes(t.state) : true));
      if (matched.length) list.append(el('h3', {}, 'Studio'));
      for (const t of matched) {
        const tag = t.state === 'waiting' ? tx('Needs your reply', 'Čeká na odpověď') :
          t.state === 'error' ? tx('Failed', 'Chyba') : t.state === 'running' ? T.running : 'Studio';
        add(t.title, t.directory, tag, 'studio:' + t.id, () => studio(t.id), t.state === 'running' ? 'run' : t.state);
      }
    }
    if (!filter || filter === 'commands') {
      const actions = commands().filter(c => core.contains(c.name, query.replace(/^>/, '')));
      if (choices.length && actions.length) list.append(el('h3', {}, tx('Commands', 'Příkazy')));
      for (const item of actions) add(item.name, '', item.shortcut, item.name, item.action, 'cmd');
    }
    if (!choices.length) list.append(el('p', { role: 'status' }, tx('No matches', 'Nic nenalezeno')));
    index = 0; select(Math.max(0, choices.findIndex(x => x.key === pick)));
  }
  function sync() {
    if (!box.open) return;
    const key = JSON.stringify([location.pathname, threads, chats().map(c => [c.id, c.title, c.directory, busy(c.id), activity.get(c.id), pinned.has(c.id)])]);
    if (last !== key) { last = key; render(true); }
  }
  function open() {
    if (box.open) { close(); return; }
    previous = document.activeElement;
    // A native browser view is always above the DOM. Keep the dialog inside the chat area.
    const w = document.body.getBoundingClientRect().width;
    box.style.width = Math.min(590, Math.max(220, w - 24)) + 'px';
    box.style.left = Math.max(0, Math.round(w / 2)) + 'px';
    input.value = ''; mode = ''; last = '';
    box.showModal(); sync(); input.focus();
  }
  input.oninput = () => render();
  dismiss.onclick = close;
  box.oncancel = e => { e.preventDefault(); close(); };
  box.onpointerdown = e => {
    const r = box.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
  };
  window.addEventListener('keydown', e => {
    if (e.isComposing || e.defaultPrevented || e.target.closest?.('.xterm, [data-czek-settings], [data-czek-trust]')) return;
    const cmd = e.ctrlKey || e.metaKey;
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (box.open) {
      if (e.key === 'Escape' || (cmd && e.code === 'KeyK')) { stop(); close(); }
      else if (['ArrowDown', 'ArrowUp'].includes(e.key)) { stop(); select(index + (e.key === 'ArrowDown' ? 1 : -1)); }
      else if (e.key === 'Enter' && e.target === input) { stop(); choices[index]?.row.click(); }
      else e.stopImmediatePropagation();
      return;
    }
    if (!cmd || document.querySelector('dialog[open],[role="dialog"]:not([hidden]):not([data-state="closed"]),[data-czek-settings]')) return;
    if (e.altKey || e.getModifierState?.('AltGraph')) {
      if (e.altKey && !e.shiftKey && e.code === 'KeyR' && here().dir && !e.getModifierState?.('AltGraph')) { stop(); review.toggle(); }
      return;
    }
    if (e.code === 'KeyK' && !e.shiftKey) { stop(); open(); return; }
    if (e.code === 'KeyF' && !e.shiftKey && here().id) { stop(); review.open('history'); return; }
    if (e.key !== 'Tab' && !(!e.shiftKey && /^Digit[1-9]$/.test(e.code))) return;
    const all = chats(), current = all.findIndex(c => c.id === here().id);
    const n = e.key === 'Tab' ? (current < 0 ? 0 : (current + (e.shiftKey ? -1 : 1) + all.length) % all.length) : Number(e.code.slice(-1)) - 1;
    if (all[n]) { stop(); go(href(all[n])); }
  }, true);
  return { open, sync };
}

module.exports = installQuick;
