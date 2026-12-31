'use strict';

// OpenCode 1.19.5 forces followup="steer" even when the user requests "queue".
// Keep its composer, per-workspace storage, attachment handling and single sender.
// Only expose metadata for the active session. Never replay a prompt via fetch.
function bindQueue(current, working, blocked, sending, state, set) {
  const enabled = () => document.documentElement.dataset.czekFollowup === 'queue';
  const items = id => state.items[id] || [];
  window.__czekQueue = {
    read(id) {
      if (!id || id !== current()) return;
      return { busy: working(id), blocked: blocked(), sending: sending(id),
        paused: !!state.paused[id], failed: state.failed[id], ids: items(id).map(item => item.id) };
    },
    change(id, action, item) {
      if (!id || id !== current() || sending(id)) return;
      const list = items(id).slice();
      if (!list.length) return;
      if (action === 'pause' || action === 'resume') {
        set('paused', id, action === 'pause' || undefined);
        return;
      }
      const i = list.findIndex(row => row.id === item);
      if (i < 0) return;
      if (action === 'remove') list.splice(i, 1);
      else if (action === 'up' && i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]];
      else if (action === 'down' && i < list.length - 1) [list[i], list[i + 1]] = [list[i + 1], list[i]];
      else return;
      set('items', id, list);
      if (action === 'remove' && state.failed[id] === item) set('failed', id, undefined);
      if (!list.length) set('paused', id, undefined);
    },
  };
  // Read the mode at submission time, even if the user toggled it mid-response.
  return () => {
    const id = current();
    return !!id && enabled() && !blocked() && (working(id) || sending(id) || items(id).length > 0);
  };
}

function patchQueue(code) {
  // Require all three adjacent hooks exactly once. Drift leaves upstream intact.
  const gate = /([\w$]+)=[\w$]+\(\(\)=>\{const ([\w$]+)=([\w$]+\.id);return \2\?[\w$]+\.general\.followup\(\)==="queue"&&([\w$]+)\(\2\)&&!([\w$]+\.blocked\(\))&&!([\w$]+\(\)):!1\}\)/g;
  const add = /([\w$]+)=>\{([\w$]+)\("items",\1\.sessionID,[^;]{1,140}?\.ascending\("message"\),\.\.\.\1\}\]\),\2\("failed",\1\.sessionID,void 0\),\2\("paused",\1\.sessionID,void 0\)\}/g;
  const guard = /!\(([\w$]+)\.items\[([\w$]+)\]\?\?\[\]\)\.find\([^;]{1,80}?\)\|\|([\w$]+)\(\2\)\?Promise\.resolve\(\)/g;
  const marker = '.general.followup()==="queue"';
  const at = code.indexOf(marker);
  if (at < 0 || code.indexOf(marker, at + 1) >= 0) return code;
  const section = code.slice(Math.max(0, at - 240), at + 1800);
  const one = re => { const m = re.exec(section); return m && !re.exec(section) ? m : null; };
  const g = one(gate), a = one(add), b = one(guard);
  if (!g || !a || !b || !(g.index < a.index && a.index < b.index && b.index - g.index < 1800)) return code;
  const hook = g[1] + '=(' + bindQueue + ')(()=>' + g[3] + ',' + g[4] + ',()=>' + g[5] + '||' + g[6] + ',' + b[3] + ',' + b[1] + ',' + a[2] + ')';
  // Appending must not resume a paused queue or retry a failed send.
  const enqueue = a[0].slice(0, a[0].lastIndexOf(',' + a[2] + '("failed"')) + '}';
  return code.replace(a[0], () => enqueue).replace(g[0], () => hook);
}

function installQueue({ el, tx, here }) {
  const root = document.documentElement;
  const key = 'czek.followup';
  try { root.dataset.czekFollowup = localStorage.getItem(key) === 'steer' ? 'steer' : 'queue'; }
  catch { root.dataset.czekFollowup = 'queue'; }
  const bar = el('div', { 'data-czek-workspace': 'queue' });
  const mode = el('button', { type: 'button', 'data-cw-mode': '' });
  const hint = el('span', { role: 'status' });
  const pause = el('button', { type: 'button', 'data-cw-pause': '' });
  bar.append(mode, hint, pause);
  mode.onclick = () => {
    root.dataset.czekFollowup = root.dataset.czekFollowup === 'queue' ? 'steer' : 'queue';
    try { localStorage.setItem(key, root.dataset.czekFollowup); } catch {}
    sync();
  };
  const update = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  let protectedUntil = 0;
  // Native Edit moves the selected item into the composer, replacing its draft.
  document.addEventListener('click', event => {
    const button = event.target.closest?.('[data-component="session-followup-dock"] button');
    if (!button || !/^(Edit|Upravit)$/i.test(button.textContent.trim())) return;
    const field = document.querySelector('[data-component="prompt-input"],form [contenteditable="true"]');
    if (field && !field.innerText.trim() && !field.querySelector('[contenteditable=false]') &&
        !field.closest('form')?.querySelector('img')) return;
    event.preventDefault(); event.stopImmediatePropagation();
    protectedUntil = Date.now() + 3500;
    sync();
  }, true);
  // Esc zastaví agenta až napodruhé. Skript, kterým si agent zkouší okenní appku, posílá klávesy do okna, které je zrovna vpředu; když to byla
  // czek-ai, jeho Esc zastavil jeho samotného (živě 31. 12. 2026). Čtvereček zastavuje hned.
  let escAt = 0; const ESC_MS = 3000;
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.repeat || event.isComposing || !event.isTrusted) return;
    const field = event.target.closest?.('[data-component="prompt-input"],form [contenteditable="true"]');
    if (!field || !window.__czekQueue?.read(here().id)?.busy) return;
    // otevřená nabídka (modely, příkazy, soubory): Esc patří jí; skryté nabídky ve stránce zůstávají, proto jen viditelné
    if ([...document.querySelectorAll('[data-czek-models],[role="listbox"],[role="menu"],[class*="-translate-y-full"][class*="max-h-80"]')].some(n => n.checkVisibility())) return;
    if (Date.now() - escAt < ESC_MS) { escAt = 0; return; }
    event.preventDefault(); event.stopImmediatePropagation();
    escAt = Date.now(); sync(); setTimeout(sync, ESC_MS + 50);
  }, true);
  function sync() {
    const id = here().id, api = window.__czekQueue;
    const state = api?.read(id);
    const field = document.querySelector('[data-component="prompt-input"],form [contenteditable="true"]');
    const box = field?.closest('form')?.parentElement;
    if (!box || !state || (!state.busy && !state.ids.length)) { bar.remove(); return; }
    const dock = document.querySelector('[data-component="session-followup-dock"]');
    // Pevné pořadí shora: připomínka nastavení, fronta, zařazené zprávy, výsledek práce, pole. Dokud se fronta i výsledek stavěly „hned nad
    // pole“, vyměňovaly si místo dokola (31. 12. 2026).
    const result = box.previousElementSibling?.matches('[data-czek-result]') ? box.previousElementSibling : null, anchor = dock || result || box;
    if (bar.nextElementSibling !== anchor) anchor.before(bar);
    const queue = root.dataset.czekFollowup === 'queue';
    mode.setAttribute('aria-pressed', String(queue));
    update(mode, queue ? tx('Queue', 'Fronta') : tx('Send now', 'Poslat hned'));
    mode.title = queue ? tx('Switch to immediate sending', 'Přepnout na okamžité odesílání') : tx('Queue follow-ups', 'Řadit zprávy do fronty');
    mode.disabled = state.blocked;
    update(hint, Date.now() - escAt < ESC_MS ? tx('Press Esc again to stop the agent', 'Agenta zastavíš dalším stiskem Esc')
      : Date.now() < protectedUntil ? tx('Clear your draft before editing', 'Nejdřív uvolni pole zprávy')
      : state.failed ? tx('Send failed. Retry with Send now.', 'Odeslání selhalo. Zkus Poslat nyní.')
      : state.paused ? tx('Paused', 'Pozastaveno')
      : state.blocked ? tx('Waiting for reply', 'Čeká na odpověď')
      : queue ? tx('Enter sends after this task', 'Enter zařadí zprávu za aktuální úkol')
      : tx('Enter sends immediately', 'Enter odešle zprávu hned'));
    pause.hidden = !state.ids.length;
    pause.disabled = state.sending;
    update(pause, state.paused ? tx('Resume', 'Pokračovat') : tx('Pause', 'Pozastavit'));
    const change = (action, item) => {
      if (id !== here().id || api !== window.__czekQueue) return;
      api.change(id, action, item); sync();
    };
    pause.onclick = () => change(state.paused ? 'resume' : 'pause');
    if (!dock) return;
    // Keep OpenCode's Send now and Edit. Add controls only to an unambiguous
    // expanded list. Recheck the item ID on click in case a send just finished.
    const rows = [...dock.querySelectorAll('span:first-child')].map(n => n.parentElement)
      .filter(n => n.querySelectorAll(':scope > button').length === 2);
    if (rows.length !== state.ids.length) return;
    rows.forEach((row, i) => {
      const item = state.ids[i];
      let tools = row.querySelector('[data-cw-actions]');
      if (!tools) {
        tools = el('div', { 'data-cw-actions': '' });
        for (const [label, name] of [['↑', tx('Move up', 'Posunout výš')], ['↓', tx('Move down', 'Posunout níž')], ['×', tx('Remove from queue', 'Odebrat z fronty')]]) {
          tools.append(el('button', { type: 'button', title: name, 'aria-label': name }, label));
        }
        row.append(tools);
      }
      const [up, down, remove] = tools.children;
      up.disabled = !i || state.sending; down.disabled = i >= state.ids.length - 1 || state.sending; remove.disabled = state.sending;
      up.onclick = () => change('up', item);
      down.onclick = () => change('down', item);
      remove.onclick = () => change('remove', item);
    });
  }
  return { sync };
}

module.exports = { patchQueue, installQueue, bindQueue };
