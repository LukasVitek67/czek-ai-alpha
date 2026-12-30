'use strict';

// Installed by ocChats in the same page. Only the explicit "Branch chat" confirmation
// creates a session. No shell, model calls, filesystem writes or automatic prompt submission.
function installWorkspace({ el, tx, core, here, go, href, busy }) {
  const root = document.documentElement;
  const btn = (label, run, cls = '', title = label) => {
    const b = el('button', { type: 'button', class: cls, title, 'aria-label': title }, label);
    b.onclick = run; return b;
  };
  const t = {
    diff: tx('Changes', 'Změny'), history: tx('In chat', 'V chatu'), all: tx('This chat', 'Tento chat'),
    project: tx('Working tree', 'Pracovní složka'), branch: tx('Branch', 'Větev'),
    turn: tx('Request', 'Zadání'), write: tx('Add a comment', 'Přidat připomínku'),
    findCode: tx('Find a file or line', 'Hledat soubor nebo řádek'), findMessage: tx('Find in this chat', 'Hledat v tomto chatu'),
    empty: tx('No matches', 'Nic nenalezeno'), wait: tx('Loading…', 'Načítám…'),
    retry: tx('Retry', 'Zkusit znovu'), unavailable: tx('Could not load this view.', 'Přehled se nepodařilo načíst.'),
    saved: tx('Added to draft. Nothing sent.', 'Vloženo do zprávy. Nic se neodeslalo.'),
    noInput: tx('Wait for the message field and try again.', 'Počkej na pole zprávy a zkus to znovu.'),
    earlier: tx('Load earlier messages', 'Načíst starší zprávy'),
  };
  // the button lives on the project rail (src/workbench/shell.js); a second one in the title bar said the same thing
  const opener = () => document.querySelector('[data-czek-rail] [data-wb-tab="' + (tab === 'history' ? 'history' : 'diff') + '"]');
  const panel = el('aside', { id: 'czek-workspace', 'data-czek-workspace': 'review', hidden: '',
    'aria-label': tx('Review and chat history', 'Kontrola změn a historie chatu') });
  const scrim = el('div', { 'data-cw-shade': '', 'aria-hidden': 'true' });
  scrim.onpointerdown = e => { e.preventDefault(); close(true); };
  document.body.append(scrim);
  const drag = el('div', { class: 'cw-drag', role: 'separator', tabindex: '0', 'aria-orientation': 'vertical',
    'aria-label': tx('Resize panel', 'Změnit šířku panelu') });
  const tabs = { diff: btn(t.diff, () => open('diff')), history: btn(t.history, () => open('history')) };
  const reload = btn('↻', () => load(), 'cw-icon', tx('Refresh', 'Aktualizovat'));
  const expand = btn('⛶', () => maximize(!wide), 'cw-icon', tx('Expand panel', 'Rozšířit panel'));
  expand.setAttribute('data-cw-zoom', '');
  const closeBtn = btn('×', () => close(true), 'cw-icon', tx('Close', 'Zavřít') + '  ·  Esc');
  const scope = el('select', { 'aria-label': tx('Compare changes', 'Porovnat změny') });
  const sub = el('div', { class: 'cw-sub' });
  const query = el('input', { type: 'search', autocomplete: 'off', spellcheck: 'false' });
  const total = el('span', { class: 'cw-count', role: 'status' });
  const previous = btn('↑', () => next(-1), 'cw-icon', tx('Previous match', 'Předchozí výsledek'));
  const following = btn('↓', () => next(1), 'cw-icon', tx('Next match', 'Další výsledek'));
  const body = el('div', { class: 'cw-body' });
  const notesBox = el('div', { class: 'cw-notes' });
  const notice = el('div', { class: 'cw-notice', role: 'status' });
  const header = el('div', { class: 'cw-head' }, tabs.diff, tabs.history, el('span', {}), reload, expand, closeBtn);
  const fields = el('div', { class: 'cw-fields' }, scope, el('div', { class: 'cw-search' }, query, total, previous, following), sub);
  const tool = el('section', { class: 'wb', hidden: '' });
  panel.append(drag, header, fields, body, notice, notesBox, tool);
  document.body.append(panel);
  const key = () => here().dir + '\0' + here().id;
  let owner = '', tab = 'diff', mode = '', stand = false, version = 0, controller, loading = false;
  let messages = [], turns = [], changes = [], older = '', git = null, failed = false, logFailed = false;
  let hits = [], position = -1, timer, feedbackTimer, pendingRefresh = false;
  let notes = [], editing = null, expandedNotes = false, searches = { diff: '', history: '' };
  const viewed = new Map(), expanded = new Map();
  let split = false, openFile;
  try { split = localStorage.getItem('czek.review.layout') === 'split'; } catch {}
  const valid = () => !panel.hidden && tool.hidden && key() === owner;
  const noteKey = () => 'czek.review.v1.' + owner;
  const persist = () => {
    try {
      if (notes.length || editing) sessionStorage.setItem(noteKey(), JSON.stringify({ notes, editing }));
      else sessionStorage.removeItem(noteKey());
    } catch { tell(tx('Only kept until you leave the chat.', 'Uloženo jen do opuštění chatu.')); }
  };
  function reset() {
    owner = key(); mode = here().id ? 'chat' : 'git';
    messages = []; turns = []; changes = []; older = ''; git = null; failed = logFailed = false;
    notes = []; editing = null; expandedNotes = pendingRefresh = false;
    viewed.clear(); expanded.clear(); searches = { diff: '', history: '' };
    try {
      const d = JSON.parse(sessionStorage.getItem(noteKey()) || '{}');
      const ok = n => typeof n?.file === 'string' && typeof n.text === 'string';
      if (Array.isArray(d.notes)) notes = d.notes.filter(ok).slice(0, 40);
      if (ok(d.editing)) editing = d.editing;
    } catch {}
    notice.textContent = ''; body.scrollTop = 0;
  }
  function tell(text) {
    clearTimeout(feedbackTimer); notice.textContent = text;
    feedbackTimer = setTimeout(() => { notice.textContent = ''; }, 4500);
  }
  function insert(text) {
    const field = document.querySelector('[data-component="prompt-input"][contenteditable="true"], form [contenteditable="true"][aria-label="Prompt"]');
    if (panel.hidden || key() !== owner || !field || !field.getClientRects().length ||
        field.closest('[inert]') || document.querySelector('dialog[open],[data-czek-settings],[role="dialog"]:not([hidden]):not([data-state="closed"])')) {
      tell(t.noInput); return false;
    }
    field.focus();
    const sel = window.getSelection();
    sel.selectAllChildren(field); sel.collapseToEnd();
    const prefix = field.innerText.trim() ? '\n\n' : '';
    if (!document.execCommand('insertText', false, prefix + text)) { tell(t.noInput); return false; }
    tell(t.saved);
    if (root.hasAttribute('data-cw-compact')) close(false);
    return true;
  }
  function edit(note, index = -1) {
    if (!valid()) return;
    if (editing?.text.trim()) {
      tell(tx('Save or cancel the current comment first.', 'Nejdřív ulož nebo zruš rozepsanou připomínku.'));
      notesBox.querySelector('textarea')?.focus(); return;
    }
    editing = { ...note, index }; persist(); drawNotes(); notesBox.querySelector('textarea').focus();
  }
  function drawNotes() {
    notesBox.replaceChildren();
    if (editing) {
      const input = el('textarea', { rows: '3', maxlength: '1600', placeholder: t.write, 'aria-label': t.write });
      input.value = editing.text;
      const save = btn(tx('Save', 'Uložit'), () => {
        if (!valid() || !input.value.trim()) return;
        const { index, ...note } = editing;
        if (index >= 0 && notes[index]) notes[index] = note;
        else if (notes.length < 40) notes.push(note);
        else { tell(tx('Add the first 40 comments to your draft first.', 'Nejdřív vlož 40 připomínek do zprávy.')); return; }
        editing = null; persist(); drawNotes();
      }, 'cw-primary');
      save.disabled = !input.value.trim();
      input.oninput = () => { editing.text = input.value; save.disabled = !input.value.trim(); persist(); };
      input.onkeydown = e => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) { e.preventDefault(); save.click(); }
      };
      const cancel = btn(tx('Cancel', 'Zrušit'), () => { editing = null; persist(); drawNotes(); });
      notesBox.append(el('strong', {}, core.ref(editing, tx)), input, el('div', { class: 'cw-foot' }, cancel, save));
    } else if (notes.length) {
      const label = tx('Comments', 'Připomínky') + ' (' + notes.length + ')';
      const show = btn((expandedNotes ? '▾ ' : '▸ ') + label, () => { expandedNotes = !expandedNotes; drawNotes(); });
      show.setAttribute('aria-expanded', String(expandedNotes));
      const add = btn(tx('Add to draft', 'Vložit do zprávy'), () => {
        if (insert(core.feedback(notes, tx))) { notes = []; persist(); drawNotes(); }
      }, 'cw-primary');
      if (expandedNotes) {
        notes.forEach((note, i) => {
          const item = btn(core.ref(note, tx) + ' · ' + note.text, () => edit(note, i), 'cw-edit');
          const remove = btn('×', () => { notes.splice(i, 1); persist(); drawNotes(); }, 'cw-icon', tx('Remove', 'Odebrat') + ' ' + core.ref(note, tx));
          notesBox.append(el('div', { class: 'cw-foot' }, item, remove));
        });
      }
      notesBox.append(el('div', { class: 'cw-foot' }, show, add));
    }
  }

  function options() {
    const option = (value, label) => el('option', { value }, label);
    const parts = [];
    if (here().id) parts.push(option('chat', t.all));
    parts.push(option('git', t.project + (git?.branch ? ' · ' + git.branch : '')));
    if (git?.default_branch && git.default_branch !== git.branch) parts.push(option('branch', t.branch + ' → ' + git.default_branch));
    if (turns.length) {
      const group = el('optgroup', { label: tx('Requests, newest first', 'Zadání od nejnovějšího') });
      for (const turn of [...turns].reverse()) group.append(option(turn.id, turn.title || t.turn));
      parts.push(group);
    }
    scope.replaceChildren(...parts); scope.value = mode;
  }

  // Fetch lazily, scoped to the current session AND project. The run token protects against
  // a late response even when a server or a previous OpenCode build ignores cancellation.
  async function load(kind = 'refresh') {
    if (!valid()) return;
    const run = ++version, { id, dir } = here();
    controller?.abort();
    const ac = controller = new AbortController();
    const timeout = setTimeout(() => ac.abort(), 15000);
    const active = () => valid() && run === version;
    const get = async (path, params = {}) => {
      const url = path + '?' + new URLSearchParams({ directory: dir, ...params });
      const res = await fetch(url, { signal: ac.signal, cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      return { data: await res.json(), cursor: res.headers.get('x-next-cursor') || '' };
    };
    const api = '/session/' + encodeURIComponent(id);
    const diff = async (path, params) => {
      const { data } = await get(path, params);
      if (!Array.isArray(data)) throw new Error('diff');
      return core.files(data);
    };
    if (kind === 'scope' || kind === 'older') stand = false;
    else if (stand) { stand = false; if (mode === 'git' && id) mode = 'chat'; } // jen zástup, dokud chat vlastní souhrn neměl
    loading = true; failed = false; pendingRefresh = false;
    reload.disabled = true; body.setAttribute('aria-busy', 'true');
    body.replaceChildren(el('p', {}, t.wait)); sub.replaceChildren(); resetMatches();
    try {
      const initial = kind === 'open';
      if (kind !== 'scope') {
        const [history, info] = await Promise.all([
          id ? get(api + '/message', { limit: '100', ...(kind === 'older' ? { before: older } : {}) }).catch(() => null) : null,
          kind === 'older' ? null : get('/vcs').catch(() => null),
        ]);
        if (!active()) return;
        if (kind !== 'older') git = info?.data;
        logFailed = !!id && !Array.isArray(history?.data);
        if (!logFailed && id) {
          const page = core.historyPage(history.data);
          messages = kind === 'older' ? page.concat(messages) : page;
          older = history.cursor;
          turns = core.history(messages);
        }
      }
      const turn = turns.find(x => x.id === mode);
      if (!turn && mode !== 'git' && mode !== 'chat' && !(mode === 'branch' && git?.default_branch)) mode = id ? 'chat' : 'git';
      options();
      let nextFiles = [];
      if (tab === 'diff') {
        if (mode === 'git' || mode === 'branch') nextFiles = await diff('/vcs/diff', { mode, context: '3' });
        else if (turn) {
          // A guard may follow a request with more edits. Keep the two patches separate
          // instead of inventing a combined range or double counting across snapshots.
          for (const step of turn.steps) {
            if (!active()) return;
            let files = step.diffs;
            if (!files.length || files.some(f => !f.patch)) {
              const exact = await diff(api + '/diff', { messageID: step.id }).catch(e => { if (!files.length) throw e; return []; });
              if (exact.length) files = exact;
            }
            nextFiles.push(...files.map(f => ({ ...f, step: step.id })));
          }
        } else {
          nextFiles = await diff(api + '/diff');
          if (!active()) return;
          // Imported sessions can have per-request patches but no aggregate snapshot.
          // Open the newest available patch, with its own scope label, never relabel it as a total.
          if (initial && !nextFiles.length) {
            const latest = [...turns].reverse().find(x => x.steps.some(step => step.diffs.some(f => f.patch)));
            if (latest) {
              mode = latest.id; options();
              nextFiles = latest.steps.flatMap(step => step.diffs.map(f => ({ ...f, step: step.id })));
            }
          }
          // OpenCode sečte změny chatu až na konci odpovědi. Do té doby ukázat pracovní složku, pod jejím názvem.
          if (!nextFiles.length && kind !== 'scope' && git?.branch) {
            const now = await diff('/vcs/diff', { mode: 'git', context: '3' }).catch(() => []);
            if (!active()) return;
            if (now.length) { mode = 'git'; stand = true; options(); nextFiles = now; }
          }
        }
      }
      if (!active()) return;
      changes = nextFiles;
    } catch { if (active()) failed = true; }
    finally {
      clearTimeout(timeout);
      if (active()) {
        loading = false; reload.disabled = false;
        body.setAttribute('aria-busy', 'false');
        render();
        if (pendingRefresh) load();
      }
    }
  }

  function resetMatches() {
    hits = []; position = -1; total.textContent = '';
    previous.hidden = following.hidden = true;
  }
  function next(step) {
    if (!hits.length) return;
    hits[position]?.classList.remove('cw-match');
    position = position < 0 && step < 0 ? hits.length - 1 : (position + step + hits.length) % hits.length;
    const hit = hits[position];
    const section = hit.closest('details');
    if (section) section.open = true;
    hit.classList.add('cw-match');
    total.textContent = (position + 1) + '/' + hits.length;
    hit.scrollIntoView({ block: 'center', inline: 'nearest' });
  }
  function retry() { return btn(t.retry, () => load(), 'cw-link'); }
  function showEarlier() {
    if (older) body.append(btn(t.earlier, () => load('older'), 'cw-link cw-more'));
    else if (logFailed) body.append(el('p', {}, t.unavailable, retry()));
  }
  function showTurn(turn) {
    mode = turn.id; options(); open('diff', true);
  }
  // The fork endpoint excludes the boundary message. The next user request is the
  // boundary, so internal checks following the selected request stay in the new chat.
  let branching = false;
  function branchControl(turn) {
    const label = tx('Branch chat', 'Vytvořit větev chatu');
    const holder = el('div', { class: 'cw-branch' });
    const trigger = btn(label, () => {
      if (busy(here().id)) { tell(tx('Wait for the agent to finish first.', 'Počkej na dokončení práce agenta.')); return; }
      const text = tx('Copy this chat up to this point? Both chats will use the same project files.',
        'Zkopírovat chat až sem? Oba chaty budou pracovat se stejnými soubory projektu.');
      const cancel = btn(tx('Cancel', 'Zrušit'), () => { holder.replaceChildren(trigger); trigger.focus(); });
      const confirm = btn(tx('Create chat', 'Vytvořit chat'), async () => {
        if (branching || !valid()) return;
        const { id, dir } = here();
        if (busy(id)) { tell(tx('The agent is working.', 'Agent ještě pracuje.')); return; }
        const nextId = turns[turns.indexOf(turn) + 1]?.id;
        const from = owner, request = version;
        branching = true; confirm.disabled = cancel.disabled = true;
        try {
          const api = '/session/' + encodeURIComponent(id);
          const directory = '?directory=' + encodeURIComponent(dir);
          // An unbounded fork includes every newer turn. Search can deliberately
          // keep a stale history on screen while the user continues chatting.
          if (!nextId) {
            const last = await fetch(api + '/message' + directory + '&limit=1',
              { cache: 'no-store', signal: AbortSignal.timeout(10000) });
            if (!last.ok) throw new Error(String(last.status));
            const latest = await last.json();
            if (request !== version || from !== owner || !valid()) return;
            if (busy(id) || !latest?.length || latest.at(-1)?.info?.id !== messages.at(-1)?.info.id) {
              tell(tx('Chat changed. Refresh before branching.', 'Chat se změnil. Před větvením obnov historii.'));
              return;
            }
          }
          const endpoint = api + '/fork' + directory;
          const r = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(nextId ? { messageID: nextId } : {}), signal: AbortSignal.timeout(20000) });
          if (!r.ok) throw new Error(String(r.status));
          const copy = await r.json();
          if (!/^ses[\w-]+$/.test(copy?.id || '') || copy.id === id) throw new Error('Invalid session');
          if (request === version && from === owner && valid()) {
            close(false); go(href({ directory: dir, id: copy.id }));
          }
        } catch {
          if (from === owner && valid()) tell(tx('Could not confirm the new chat. Check the sidebar before retrying.',
            'Vznik chatu se nepodařilo potvrdit. Nejdřív se podívej do seznamu chatů.'));
        } finally { branching = false; confirm.disabled = cancel.disabled = false; }
      }, 'cw-primary');
      holder.replaceChildren(el('p', {}, text), el('div', { class: 'cw-foot' }, cancel, confirm));
      confirm.focus();
    }, 'cw-link');
    holder.append(trigger); return holder;
  }
  function drawHistory(q) {
    if (logFailed && !turns.length) { body.append(el('p', {}, t.unavailable, retry())); return; }
    const label = tx('Requests', 'Zadání');
    let shown = 0;
    for (const turn of [...turns].reverse()) {
      const matches = turn.messages.filter(m => !q || core.contains(m.text, q));
      if (q && !matches.length) continue;
      shown++;
      const jump = btn(turn.title || t.turn, () => {
        const node = document.getElementById('message-' + turn.id);
        if (node) {
          if (root.hasAttribute('data-cw-compact')) close(false);
          node.scrollIntoView({ block: 'center' });
          node.animate([{ background: 'var(--czek-accent-weak)' }, { background: 'transparent' }], 1200);
        } else {
          // Older messages are virtualized. Show their full text here even when the row isn't mounted.
          details.open = true; details.scrollIntoView({ block: 'nearest' });
        }
      }, 'cw-turn');
      const when = turn.created ? new Date(turn.created).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }) : '';
      const card = el('article', {}, el('div', { class: 'cw-foot' }, el('small', {}, when),
        btn(t.diff + ' →', () => showTurn(turn), 'cw-link')), jump);
      const details = el('details', {}, el('summary', {}, tx('Read messages', 'Přečíst zprávy')));
      if (q) details.open = true;
      const fill = () => {
        if (details.children.length > 1) return;
        for (const msg of matches) {
          const text = el('p', {}, msg.text);
          const reuse = btn(msg.role === 'user' ? tx('Reuse', 'Použít znovu') : tx('Quote', 'Citovat'), () => {
            const sel = window.getSelection();
            const chosen = sel?.anchorNode && text.contains(sel.anchorNode) && text.contains(sel.focusNode) ? sel.toString().trim() : '';
            const value = chosen || msg.text;
            insert(msg.role === 'user' ? value : value.split('\n').map(l => '> ' + l).join('\n') + '\n');
          }, 'cw-link');
          reuse.onmousedown = e => e.preventDefault();
          const line = el('div', { class: 'cw-msg' }, el('div', { class: 'cw-foot' }, el('b', {}, msg.role === 'user' ? tx('You', 'Ty') : 'AI'), reuse), text);
          if (q) hits.push(line);
          details.append(line);
        }
      };
      if (q) fill();
      else details.ontoggle = () => { if (details.open) fill(); };
      if (matches.length) card.append(details);
      card.append(branchControl(turn));
      body.append(card);
    }
    sub.textContent = label + ' · ' + shown + (older ? tx('  ·  Recent messages', '  ·  Poslední zprávy') : '');
    if (!shown) body.append(el('p', {}, q ? t.empty : tx('No requests yet.', 'Zatím tu nejsou žádná zadání.')));
    showEarlier();
  }

  function drawChanges(q) {
    const wanted = changes.filter(f => !q || core.contains(f.file, q) || core.contains(f.patch, q));
    const keyOf = f => JSON.stringify([mode, f.step, f.file]);
    const seen = f => f.patch && viewed.get(keyOf(f)) === f.patch;
    function stats() {
      const completed = changes.filter(seen).length;
      const label = tx('Reviewed', 'Zkontrolováno') + ' ' + completed + '/' + changes.length;
      const n = new Set(changes.map(f => f.file)).size;
      sub.replaceChildren(el('span', {}, label));
      if (n === changes.length) {
        const sum = name => changes.reduce((a, f) => a + f[name], 0);
        sub.append(el('span', { class: 'cw-add' }, '+' + sum('additions')), el('span', { class: 'cw-del' }, '−' + sum('deletions')));
      } else sub.append(el('span', {}, tx('By step', 'Po krocích')));
      if (older && mode !== 'git' && mode !== 'branch') sub.append(btn('…', () => load('older'), 'cw-link', t.earlier));
      const layout = btn(split ? tx('Unified', 'Pod sebou') : tx('Split', 'Vedle sebe'), () => {
        split = !split;
        try { localStorage.setItem('czek.review.layout', split ? 'split' : 'unified'); } catch {}
        const top = body.scrollTop;
        render(); body.scrollTop = top;
      }, 'cw-link cw-layout');
      sub.append(layout);
    }
    if (!changes.length) {
      const noGit = mode === 'git' && git && !git.branch;
      const text = mode === 'chat' ? tx('This chat has not changed any files yet.', 'Tenhle chat zatím nezměnil žádný soubor.')
        : noGit ? tx('No Git branch detected.', 'Git větev nebyla nalezena.')
        : tx('No changes in this view.', 'V tomto pohledu nejsou žádné změny.');
      body.append(el('p', {}, text));
      if (mode === 'chat' && turns.length) {
        const last = [...turns].reverse().find(x => x.steps.some(s => s.diffs.length)) || turns.at(-1);
        body.append(btn(tx('Review request', 'Zkontrolovat zadání') + ' · ' + (last.title || t.turn), () => showTurn(last), 'cw-link cw-more'));
      }
      if (mode === 'chat') showEarlier();
      return;
    }
    stats();
    if (!wanted.length) { body.append(el('p', {}, t.empty)); return; }
    const tip = el('p', { class: 'cw-tip' }, mode === 'git' || mode === 'branch'
      ? tx('Includes changes outside this chat. Select a line to comment.', 'Zahrnuje i změny mimo chat. Kliknutím na řádek přidáš připomínku.')
      : tx('Select a line to comment. Comments stay here until added to a draft.', 'Kliknutím na řádek přidáš připomínku. Do zprávy ji vložíš až ty.'));
    body.append(tip);
    const names = { added: tx('New', 'Nový'), deleted: tx('Deleted', 'Smazaný'), modified: '' };
    for (const [i, file] of wanted.entries()) {
      const k = keyOf(file), name = file.file;
      const add = btn('+', () => edit({ file: name, text: '' }), 'cw-icon', t.write + ' · ' + name);
      const mark = btn('✓', () => {
        if (seen(file)) viewed.delete(k); else viewed.set(k, file.patch);
        mark.setAttribute('aria-pressed', String(!!seen(file))); stats();
      }, 'cw-icon cw-mark', tx('Mark as reviewed', 'Označit jako zkontrolované') + ' · ' + name);
      mark.disabled = !file.patch; mark.setAttribute('aria-pressed', String(!!seen(file)));
      const path = el('span', { class: 'cw-path', title: name }, name);
      const summary = el('summary', {}, path, el('small', {}, names[file.status] || ''),
        el('span', { class: 'cw-add' }, '+' + file.additions), el('span', { class: 'cw-del' }, '−' + file.deletions), add, mark);
      const details = el('details', { class: 'cw-file' }, summary);
      if (openFile && file.status !== 'deleted') {
        const jump = btn('↗', () => openFile(name, core.parsePatch(file.patch).rows.find(r => r.kind === '+')?.line || 1),
          'cw-icon cw-open-file', tx('Open in editor', 'Otevřít v editoru') + ' · ' + name);
        summary.insertBefore(jump, add);
      }
      const patch = el('div', { class: 'cw-patch' });
      details.append(patch);
      let rendered = false;
      function lines() {
        if (rendered) return;
        rendered = true;
        const { rows, clipped } = core.parsePatch(file.patch);
        const hitFile = q && core.contains(name, q);
        if (hitFile) hits.push(summary);
        if (!rows.length) patch.append(el('p', {}, tx('Line preview unavailable.', 'Náhled řádků není k dispozici.')));
        const lineMatch = r => r.kind !== '@' && core.contains(r.text, q);
        // Keep rendering bounded even when a generated lockfile has thousands of lines.
        const view = split ? core.splitPatch(rows) : rows;
        const filtered = q && !hitFile ? view.filter(r => split
          ? (r.left && lineMatch(r.left)) || (r.right && lineMatch(r.right)) : lineMatch(r)) : view;
        const single = (row, old = false) => {
          if (!row) return el('div', { class: 'cw-gap', 'aria-hidden': 'true' });
          const n = old ? row.old : row.line || row.old;
          const note = { file: name, line: row.kind === ' ' ? row.line : n, removed: row.kind === '-', text: '' };
          const line = el('div', { class: 'cw-line', 'data-kind': row.kind },
            btn(String(n), () => edit(note), 'cw-num', t.write + ' · ' + core.ref(note, tx)),
            el('span', {}, row.kind), el('code', {}, row.text));
          line.onclick = e => { if (!e.target.closest('button') && window.getSelection()?.isCollapsed) edit(note); };
          if (q && !hitFile && lineMatch(row)) hits.push(line);
          return line;
        };
        let offset = 0;
        function chunk() {
          const fragment = document.createDocumentFragment();
          const max = Math.min(filtered.length, offset + 220);
          for (; offset < max; offset++) {
            const row = filtered[offset];
            if (row.kind === '@') { fragment.append(el('div', { class: 'cw-hunk' }, row.text)); continue; }
            fragment.append(split ? el('div', { class: 'cw-pair' }, single(row.left, true), single(row.right)) : single(row));
          }
          if (offset < filtered.length) {
            const more = btn(tx('Show more lines', 'Zobrazit další řádky'), () => {
              more.remove(); chunk(); total.textContent = hits.length ? String(hits.length) : '';
            }, 'cw-link cw-more');
            fragment.append(more);
          } else if (clipped) fragment.append(el('p', {}, tx('Preview limited to 4,000 lines.', 'Náhled omezen na 4 000 řádků.')));
          else if (q && !filtered.length) fragment.append(el('p', {}, t.empty));
          patch.append(fragment);
        }
        chunk();
      }
      details.open = q ? true : expanded.get(k) ?? (i === 0);
      if (details.open) lines();
      details.ontoggle = () => {
        if (details.open) lines();
        if (!q) expanded.set(k, details.open);
      };
      body.append(details);
    }
  }

  function render() {
    clearTimeout(timer);
    if (!valid() || loading) return;
    const q = query.value.trim();
    body.replaceChildren(); sub.replaceChildren(); body.scrollTop = 0; resetMatches();
    if (failed) body.append(el('p', {}, t.unavailable, retry()));
    else if (tab === 'history') drawHistory(q);
    else drawChanges(q);
    if (q && hits.length) {
      previous.hidden = following.hidden = hits.length < 2;
      total.textContent = String(hits.length);
    }
  }
  query.oninput = () => { searches[tab] = query.value; clearTimeout(timer); timer = setTimeout(render, 110); };
  query.onkeydown = e => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); next(e.shiftKey ? -1 : 1); }
  };
  scope.onchange = () => { mode = scope.value; load('scope'); };

  let width = Number(localStorage.getItem('czek.review.width')) || 0, wide = false;
  function maximize(on) {
    wide = !!on;
    panel.toggleAttribute('data-cw-wide', wide);
    expand.setAttribute('aria-pressed', String(wide));
    expand.title = wide ? tx('Restore panel width', 'Obnovit šířku panelu') : tx('Expand panel', 'Rozšířit panel');
    expand.setAttribute('aria-label', expand.title);
    if (!panel.hidden) size();
    window.dispatchEvent(new Event('czek:panel-width'));
  }
  function size() {
    const nav = parseFloat(root.style.getPropertyValue('--czek-nav-w')) || 0;
    const rail = parseFloat(getComputedStyle(root).getPropertyValue('--wb-rail')) || 0;
    const available = innerWidth - rail - nav;
    const compact = wide || available < 780;
    const max = compact ? innerWidth - rail : Math.min(960, available - 430);
    const w = wide ? max : Math.round(Math.min(max, Math.max(335, width || (compact ? Math.min(innerWidth, 465) : innerWidth * .38))));
    root.toggleAttribute('data-cw-compact', compact);
    if (root.style.getPropertyValue('--cw-width') !== w + 'px') root.style.setProperty('--cw-width', w + 'px');
    drag.setAttribute('aria-valuenow', String(w));
    drag.setAttribute('aria-valuemin', String(Math.min(335, max)));
    drag.setAttribute('aria-valuemax', String(max));
    return w;
  }
  const storeWidth = () => { try { localStorage.setItem('czek.review.width', String(width)); } catch {} };
  drag.onpointerdown = e => { e.preventDefault(); drag.setPointerCapture(e.pointerId); };
  drag.onpointermove = e => { if (drag.hasPointerCapture(e.pointerId)) { width = panel.getBoundingClientRect().right - e.clientX; width = size(); } };
  drag.onlostpointercapture = storeWidth;
  drag.ondblclick = () => { width = 0; storeWidth(); size(); };
  drag.onkeydown = e => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault(); width = size() + (e.key === 'ArrowLeft' ? 30 : -30); width = size(); storeWidth();
    }
  };
  window.addEventListener('resize', () => { if (!panel.hidden) size(); });

  function close(focus) {
    if (wide) maximize(false);
    if (!tool.hidden) {
      tool.hidden = true; tool.replaceChildren();
      panel.removeAttribute('data-cw-tool');
      panel.setAttribute('aria-label', tx('Review and chat history', 'Kontrola změn a historie chatu'));
      window.dispatchEvent(new Event('czek:tool-closed'));
    }
    version++; controller?.abort(); clearTimeout(timer);
    root.removeAttribute('data-cw-review'); root.removeAttribute('data-cw-compact');
    panel.hidden = true; holdUntil = 0;
    messages = []; changes = []; turns = []; viewed.clear();
    body.replaceChildren(); notesBox.replaceChildren(); sub.replaceChildren(); scope.replaceChildren();
    hits = []; loading = false;
    if (focus) opener()?.focus({ preventScroll: true });
  }
  // OpenCode si po překreslení bere kurzor zpátky do pole zprávy a Escape by pak panel nezavřel. Chvíli po otevření proto zůstane tady,
  // pokud uživatel sám neklikne jinam nebo nezmáčkne Tab.
  let holdUntil = 0;
  const hold = () => { panel.tabIndex = -1; panel.focus({ preventScroll: true }); if (!panel.contains(document.activeElement)) document.activeElement?.blur?.(); };
  document.addEventListener('focusin', e => { if (performance.now() < holdUntil && !panel.hidden && !panel.contains(e.target) && e.target.closest?.('form')) hold(); });
  document.addEventListener('pointerdown', () => { holdUntil = 0; }, true);
  window.addEventListener('keydown', e => { if (e.key === 'Tab') holdUntil = 0; }, true);
  function open(want, useTurn = false, navigating = false) {
    if (!here().dir) return;
    if (!tool.hidden) close(false);
    if (root.classList.contains('czek-br-open')) document.querySelector('[data-czek-br-btn]')?.click();
    if (root.classList.contains('czek-fc-open')) document.querySelector('[data-czek-fc-btn]')?.click();
    document.querySelector('button[aria-controls="review-panel"][aria-expanded="true"]')?.click();
    const fresh = panel.hidden || key() !== owner;
    if (fresh) reset();
    const last = tab;
    tab = here().id ? want : 'diff';
    tabs.history.hidden = !here().id;
    for (const [k, b] of Object.entries(tabs)) b.setAttribute('aria-pressed', String(k === tab));
    scope.hidden = tab === 'history';
    query.value = searches[tab]; query.placeholder = tab === 'history' ? t.findMessage : t.findCode;
    query.setAttribute('aria-label', query.placeholder);
    panel.hidden = false; root.setAttribute('data-cw-review', ''); size();
    if (fresh) { options(); drawNotes(); }
    if (fresh || useTurn || last !== tab) load(fresh ? 'open' : useTurn || turns.length ? 'scope' : 'refresh');
    if (!navigating) {
      if (tab === 'history') { query.focus(); query.select(); }
      else scope.focus({ preventScroll: true });
      // on a slow computer the scope may not take focus yet; the caret must not stay in the message, or Escape would not close the panel
      if (!panel.contains(document.activeElement)) hold();
      holdUntil = performance.now() + 2000;
    }
  }
  function showTool(name, label) {
    if (!here().dir) return;
    if (root.classList.contains('czek-br-open')) document.querySelector('[data-czek-br-btn]')?.click();
    if (root.classList.contains('czek-fc-open')) document.querySelector('[data-czek-fc-btn]')?.click();
    document.querySelector('button[aria-controls="review-panel"][aria-expanded="true"]')?.click();
    if (!panel.hidden) close(false);
    owner = key();
    panel.setAttribute('aria-label', label);
    panel.setAttribute('data-cw-tool', name);
    tool.hidden = false; panel.hidden = false;
    root.setAttribute('data-cw-review', ''); size();
    return tool;
  }
  function toggle() { if (panel.hidden || !tool.hidden) open('diff'); else close(true); }
  function sync() {
    if (!panel.hidden) {
      if (!here().dir || root.matches('.czek-br-open,.czek-fc-open')) close(false);
      else if (!tool.hidden) { owner = key(); size(); }
      else if (owner !== key()) open(tab, false, true);
      else size();
    }
  }
  document.addEventListener('click', e => {
    if (!panel.hidden && e.target.closest?.('[data-czek-context],button[aria-controls="review-panel"],[data-czek-br-btn],[data-czek-fc-btn],[data-session-title] button:has([data-component^="progress-circle"])')) close(false);
  }, true);
  window.addEventListener('keydown', e => {
    if (panel.hidden || e.isComposing || e.defaultPrevented) return;
    if (e.key === 'Escape' && !e.target?.closest?.('form,.wb-create') && !document.querySelector('dialog[open],[data-czek-settings],[role="dialog"]:not([hidden]):not([data-state="closed"])')) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.target === query && query.value) { query.value = ''; query.oninput(); }
      else if (wide) maximize(false);
      else close(true);
    }
  }, true);
  panel.addEventListener('keydown', e => e.stopPropagation());
  window.navigation?.addEventListener('currententrychange', () => { if (!panel.hidden) sync(); });
  window.addEventListener('czek:review-idle', () => {
    if (!valid()) return;
    if (loading) pendingRefresh = true;
    else if (!editing && !query.value && body.scrollTop === 0) load();
    else tell(tx('New results available. Refresh to see them.', 'Jsou tu nové výsledky. Obnov přehled.'));
  });
  return { sync, open, toggle, close, showTool, insert, maximize, get wide() { return wide; }, editor(fn) { openFile = fn; },
    get active() { return panel.hidden ? '' : panel.dataset.cwTool || tab; } };
}

module.exports = installWorkspace;
