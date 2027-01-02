'use strict';

module.exports = function filesPanel() {
  const projects = new Map();
  return async function files(v) {
    const { tx, t, el, icon, dir, current, data, api, content, actions, open, tell, report, msg, span, div, row, space,
      field, button, mini, empty, add } = v;
    const state = projects.get(dir) || { tabs: new Map(), expanded: new Set(), query: '', content: false, scroll: 0 };
    projects.set(dir, state);
    if (!state.loaded) {
      const { items, locked } = await api('drafts');
      state.loaded = true;
      state.locked = locked;
      for (const item of items) {
        state.tabs.set(item.path, { ...item, original: null, recovered: true, backed: true, start: 0, end: 0, top: 0 });
      }
      if (items.length) {
        state.path = items.at(-1).path;
        tell(tx('Restored unsaved files', 'Obnovené neuložené soubory') + ' · ' + items.length);
      }
    }
    const tabs = div('wb-tabs wb-filetabs'), body = div('wb-files');
    content.classList.add('wb-flex');
    content.replaceChildren(tabs, body);
    let version = 0, timer, redraw;
    v.cleanup(() => { clearTimeout(timer); clearTimeout(redraw); version++; });
    const base = rel => rel.split('/').pop();
    const root = dir.split(/[\\/]/).filter(Boolean).pop();
    const display = (path, line = 0) => {
      clearTimeout(redraw);
      v.active.shortcut = null;
      state.path = path; data.path = path; data.line = line;
      return path ? editor(path, line) : tree();
    };
    const dirty = file => file.text !== file.original;
    const newFile = tx('New file', 'Nový soubor'), newFolder = tx('New folder', 'Nová složka');
    let form;
    function createEntry() {
      if (form?.isConnected) { form.remove(); return; }
      const kind = v.choose(tx('Type', 'Typ'), [['file', newFile], ['folder', newFolder]], 'file');
      const name = field(tx('Path in this project', 'Cesta v projektu'), '', { maxlength: '2048', 'data-wb-newpath': '' });
      if (state.path?.includes('/')) name.value = state.path.slice(0, state.path.lastIndexOf('/') + 1);
      const create = button(tx('Create', 'Vytvořit'), async () => {
        const path = name.value.trim().replaceAll('\\', '/'), folder = kind.value === 'folder';
        if (!path) { name.focus(); return; }
        name.readOnly = true;
        try {
          await api('create', { path, folder });
          form.remove();
          state.query = ''; state.scroll = 0;
          const parts = path.split('/');
          for (let i = 1; i < parts.length + Number(folder); i++) state.expanded.add(parts.slice(0, i).join('/'));
          await display(folder ? '' : path);
          if (!folder) body.querySelector('[data-wb-editor]')?.focus();
        } finally { name.readOnly = false; }
      }, 'wb-primary', 'check');
      create.dataset.wbCreate = '';
      form = div('wb-create', row(kind, space(), mini('close', t.cancel, () => form.remove())), row(name, create));
      form.onkeydown = e => {
        if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); form.remove(); }
        if (e.key === 'Enter' && e.target === name && !e.isComposing) { e.preventDefault(); create.click(); }
      };
      content.insertBefore(form, body);
      name.focus();
    }
    const newItem = mini('add', newFile + ' / ' + newFolder, createEntry);
    newItem.dataset.wbNewFile = '';
    actions.append(newItem);
    const noBackup = tx('Draft recovery unavailable. Save before closing.', 'Obnova neuložených změn není dostupná. Před zavřením soubor ulož.');
    async function backup(path, file, clear = false) {
      clearTimeout(file.timer);
      file.timer = null;
      if (state.locked || state.tabs.get(path) !== file) return;
      const discard = clear || !dirty(file);
      if (discard && !file.backed) return;
      const payload = discard ? { clear: true } : { version: file.version, text: file.text, crlf: file.crlf };
      file.backed = !discard;
      // The panel may have closed while its final input event was being debounced.
      // The preload and main process still check the visible project on both sides.
      const result = await window.__ZDARMA__.project('draft', { dir, path, ...payload }).catch(() => null);
      if (!result?.ok) {
        file.backed = true;
        if (clear) throw new Error('storage');
        if (current()) tell(noBackup, true);
      }
    }
    const flush = () => {
      for (const [path, file] of state.tabs) if (file.timer) backup(path, file);
    };
    window.addEventListener('pagehide', flush);
    v.cleanup(() => { window.removeEventListener('pagehide', flush); flush(); });
    function header() {
      tabs.replaceChildren();
      const explorer = button(root, () => display(''), 'wb-tab', 'folder', dir);
      explorer.setAttribute('aria-pressed', String(!state.path));
      tabs.append(explorer);
      for (const [path, file] of state.tabs) {
        const tab = button((dirty(file) ? '• ' : '') + base(path), () => display(path), 'wb-tab', '', path);
        tab.setAttribute('aria-pressed', String(state.path === path));
        const close = mini('close', t.close + ' ' + base(path), async () => {
          if (dirty(file) && !window.confirm(tx('Discard unsaved edits to ', 'Zahodit neuložené úpravy souboru ') + path + '?')) return;
          await backup(path, file, true);
          state.tabs.delete(path);
          if (state.path === path) return display(Array.from(state.tabs.keys()).at(-1) || '');
          header();
        });
        tabs.append(div('wb-filetab', tab, close));
      }
      tabs.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    function tree() {
      const currentVersion = ++version;
      header();
      const search = field(state.content ? tx('Search in files', 'Hledat v obsahu') : tx('Find a file', 'Hledat soubor'),
        state.query, { type: 'search', 'data-wb-find': '', maxlength: '160' });
      const mode = mini('code', tx('Search file contents', 'Hledat v obsahu souborů'), () => {
        state.content = !state.content;
        tree();
        body.querySelector('input')?.focus();
      });
      mode.setAttribute('aria-pressed', String(state.content));
      const list = div('wb-tree');
      body.replaceChildren(div('wb-search', search, mode), list);
      list.onscroll = () => { state.scroll = list.scrollTop; };
      let seq = 0;
      async function show() {
        const key = ++seq;
        const valid = () => current() && key === seq && currentVersion === version;
        const query = search.value.trim();
        list.replaceChildren(div('wb-loading', t.wait));
        try {
          const result = await api(query ? 'search' : 'files', query ? { query, content: state.content } : { path: '' });
          if (!valid()) return;
          list.replaceChildren();
          if (!result.items.length) list.append(empty('search', query ? tx('No matches', 'Nic nenalezeno') : tx('No visible files in this folder', 'Žádné viditelné soubory v této složce')));
          function render(target, result, depth) {
            for (const item of result.items) {
              const { path, name, folder, line, match } = item;
              const child = div('wb-tree-children');
              const b = button('', async () => {
                if (!folder) return display(path, line);
                if (state.expanded.has(path)) state.expanded.delete(path);
                else state.expanded.add(path);
                await expand();
              }, 'wb-tree-row', '', path);
              b.dataset.wbFile = path;
              b.style.setProperty('--level', Math.min(20, depth));
              async function expand() {
                const expanded = state.expanded.has(path);
                b.setAttribute('aria-expanded', String(expanded));
                b.firstChild.replaceWith(icon(expanded ? 'down' : 'right', 13));
                child.replaceChildren();
                if (!expanded) return;
                child.append(div('wb-loading', t.wait));
                try {
                  const nested = await api('files', { path });
                  if (!valid() || !state.expanded.has(path)) return;
                  child.replaceChildren();
                  if (nested.items.length) render(child, nested, depth + 1);
                  else child.append(div('wb-muted wb-indent', tx('Empty folder', 'Prázdná složka')));
                } catch (e) { child.replaceChildren(div('wb-muted', msg(e.message))); }
              }
              if (folder) b.append(icon('right', 13));
              else b.append(span('', 'wb-indent'));
              b.append(icon(folder ? 'folder' : 'file', 15));
              const title = span(name || path + (line ? ':' + line : ''), 'wb-ellipsis');
              if (match) b.append(div('wb-stack', title, span(match, 'wb-muted wb-code wb-ellipsis')));
              else b.append(title);
              if (state.tabs.has(path) && dirty(state.tabs.get(path))) b.append(span('•', 'wb-changed'));
              target.append(b);
              if (folder) {
                target.append(child);
                expand();
              }
            }
            if (result.more) target.append(div('wb-hint', tx('Some results omitted. Narrow the search.', 'Zobrazená je jen část. Upřesni hledání.')));
          }
          render(list, result, 0);
          list.scrollTop = state.scroll;
        } catch (e) { if (valid()) list.replaceChildren(empty('files', msg(e.message))); }
      }
      search.oninput = () => { clearTimeout(timer); seq++; state.query = search.value; state.scroll = 0; timer = setTimeout(show, 230); };
      search.onkeydown = e => {
        if (e.key === 'Enter') { clearTimeout(timer); show(); }
        if (e.key === 'ArrowDown') { e.preventDefault(); list.querySelector('button')?.focus(); }
      };
      list.onkeydown = e => {
        if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        const all = Array.from(list.querySelectorAll('button')), i = all.indexOf(document.activeElement);
        (i === 0 && e.key === 'ArrowUp' ? search : all[i + (e.key === 'ArrowDown' ? 1 : -1)])?.focus();
      };
      return show();
    }

    async function editor(path, line = 0) {
      clearTimeout(timer);
      const seq = ++version;
      const valid = () => current() && seq === version;
      body.replaceChildren(div('wb-loading', t.wait));
      let file = state.tabs.get(path);
      let disk;
      try {
        disk = await api('read', { path });
        if (!valid()) return;
        if (file?.recovered) {
          file.recovered = false;
          if (file.version === disk.version) file.original = disk.text.replace(/\r\n/g, '\n');
        }
        if (!file || !dirty(file)) {
          const text = disk.text.replace(/\r\n/g, '\n');
          file = { text, original: text, version: disk.version, crlf: disk.text.includes('\r\n'), top: file?.top || 0,
            start: file?.start || 0, end: file?.end || 0 };
          state.tabs.set(path, file);
        }
      } catch (e) {
        if (!valid()) return;
        if (!file || !dirty(file)) {
          header(); body.replaceChildren(row(button(t.back, () => display(''), 'wb-link', 'back')), empty('file', msg(e.message), path)); return;
        }
      }
      header();
      const input = field(base(path), file.text, { rows: '15', spellcheck: 'false', wrap: 'off', autocapitalize: 'off',
        autocomplete: 'off', class: 'wb-editor', 'data-wb-editor': '', 'aria-label': path });
      const gutter = el('pre', { class: 'wb-gutter', 'aria-hidden': 'true' });
      const location = span('', 'wb-code wb-muted'), counts = span('', 'wb-muted');
      const conflict = div('wb-conflict');
      conflict.hidden = true;
      const save = button(t.save, async () => {
        const snapshot = file.text;
        clearTimeout(file.timer);
        file.timer = null;
        input.readOnly = true;
        try {
          const result = await api('save', { path, text: file.crlf ? snapshot.replaceAll('\n', '\r\n') : snapshot, version: file.version });
          file.version = result.version; file.original = snapshot; file.backed = result.backup === false;
          if (!valid()) return;
          update(); header(); conflict.hidden = true;
          tell(tx('Saved ', 'Uloženo ') + base(path));
          if (file.backed && !state.locked) tell(tx('Saved. A recovery copy remains.', 'Uloženo. Kopie pro obnovu zůstala zachována.'), true);
        } catch (e) {
          if (dirty(file)) await backup(path, file);
          if (e.message === 'conflict' && valid()) showConflict(await api('read', { path }));
          else throw e;
        } finally { input.readOnly = false; }
      }, 'wb-primary', 'check', t.save + ' · Ctrl S');
      save.dataset.wbSave = '';
      function showConflict(latest) {
        conflict.hidden = false;
        save.disabled = true;
        const preview = el('details', {}, el('summary', {}, tx('View disk version', 'Ukázat verzi na disku')),
          el('pre', { class: 'wb-readonly' }, latest?.text || ''));
        const actions = row();
        if (latest) {
          actions.append(button(tx('Reload from disk', 'Načíst z disku'), async () => {
            if (!window.confirm(tx('Discard unsaved edits?', 'Zahodit neuložené změny?'))) return;
            await backup(path, file, true);
            state.tabs.delete(path); return display(path);
          }, 'wb-outlined'), button(tx('Keep my edits', 'Ponechat mé změny'), () => {
            file.version = latest.version; file.original = latest.text.replace(/\r\n/g, '\n'); file.crlf = latest.text.includes('\r\n');
            conflict.hidden = true; update(); header(); backup(path, file);
          }, 'wb-outlined'));
        }
        conflict.replaceChildren(span(msg('conflict'), 'wb-error'), preview, actions);
      }
      function range() {
        const start = input.selectionStart, end = input.selectionEnd;
        const prefix = input.value.slice(0, start);
        const first = prefix.split('\n').length;
        const text = input.value.slice(start, end);
        const last = first + text.replace(/\n$/, '').split('\n').length - 1;
        const ref = path + ':' + first + (last > first ? '-' + last : '');
        return { first, text, ref, column: start - prefix.lastIndexOf('\n') };
      }
      const attach = button(t.add, () => {
        const { text, ref } = range();
        if (text.length > 20000) { tell(tx('Select up to 20,000 characters.', 'Vyber nejvýše 20 000 znaků.'), true); return; }
        add(text ? ref + '\n' + text : ref);
      }, 'wb-outlined', 'add');
      attach.dataset.wbAttach = '';
      let lines = 0;
      function cursor() {
        file.start = input.selectionStart; file.end = input.selectionEnd;
        const pos = range();
        location.textContent = pos.first + ':' + pos.column;
      }
      function update() {
        const was = dirty(file);
        file.text = input.value;
        const n = input.value.split('\n').length;
        if (lines !== n) {
          lines = n;
          gutter.textContent = Array.from({ length: Math.min(50000, n) }, (_, i) => i + 1).join('\n');
        }
        counts.textContent = (file.crlf ? 'CRLF' : 'LF') + ' · UTF-8';
        save.disabled = !dirty(file) || !conflict.hidden;
        if (was !== dirty(file)) header();
        cursor();
      }
      input.oninput = () => {
        update();
        if (file.preview) {
          clearTimeout(redraw);
          redraw = setTimeout(() => { if (valid() && file.preview) renderPreview(); }, 420);
        }
        if (state.locked) {
          if (!file.warned) { file.warned = true; tell(noBackup, true); }
          return;
        }
        clearTimeout(file.timer);
        file.timer = setTimeout(() => backup(path, file), 650);
      };
      input.onblur = flush;
      input.onselect = cursor; input.onkeyup = cursor; input.onclick = cursor;
      input.onscroll = () => { file.top = input.scrollTop; gutter.scrollTop = file.top; };
      input.onkeydown = e => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save.click(); }
        if (e.key === 'Tab' && !e.ctrlKey && !e.altKey) {
          e.preventDefault();
          if (!e.shiftKey) { document.execCommand('insertText', false, '  '); return; }
          const s0 = input.selectionStart, e0 = input.selectionEnd, val = input.value;
          const lineStart = val.lastIndexOf('\n', s0 - 1) + 1;
          const lineEnd = val.indexOf('\n', e0);
          const endPos = lineEnd < 0 ? val.length : lineEnd;
          const block = val.slice(lineStart, endPos);
          let removedFirst = 0;
          const out = block.split('\n').map((ln, idx) => {
            const m = /^(?: {1,2}|\t)/.exec(ln);
            if (!m) return ln;
            if (idx === 0) removedFirst = m[0].length;
            return ln.slice(m[0].length);
          }).join('\n');
          if (out !== block) {
            input.setSelectionRange(lineStart, endPos);
            document.execCommand('insertText', false, out);
            input.setSelectionRange(Math.max(lineStart, s0 - removedFirst), Math.max(lineStart, e0 - (block.length - out.length)));
            cursor();
          }
        }
      };
      const start = file.start, end = file.end;
      const find = field(tx('Find text or :line', 'Hledat text nebo :řádek'), '', { type: 'search', 'data-wb-match': '', maxlength: '4000' });
      const count = span('', 'wb-muted wb-code');
      const match = (direction = 1) => {
        const q = find.value;
        if (!q) { count.textContent = ''; return; }
        let from, to;
        if (/^:\d+$/.test(q)) {
          const n = Math.min(Math.max(1, Number(q.slice(1))), lines);
          const partial = file.text.split('\n', n);
          from = partial.slice(0, -1).reduce((a, s) => a + s.length + 1, 0);
          to = from + partial.at(-1).length;
          count.textContent = String(n);
        } else {
          const hay = file.text.toLowerCase(), needle = q.toLowerCase();
          const positions = [];
          for (let i = 0; i < hay.length && positions.length < 10000;) {
            const p = hay.indexOf(needle, i);
            if (p < 0) break;
            positions.push(p); i = p + needle.length;
          }
          if (!positions.length) { count.textContent = '0'; return; }
          let index = direction === 0 ? 0 : direction > 0
            ? positions.findIndex(p => p >= input.selectionEnd)
            : positions.findLastIndex(p => p < input.selectionStart);
          if (index < 0) index = direction < 0 ? positions.length - 1 : 0;
          from = positions[index]; to = from + needle.length;
          count.textContent = (index + 1) + '/' + positions.length + (positions.length === 10000 ? '+' : '');
        }
        input.setSelectionRange(from, to);
        input.scrollTop = Math.max(0, (file.text.slice(0, from).split('\n').length - 4) * 20);
        gutter.scrollTop = input.scrollTop;
        input.scrollLeft = Math.max(0, (from - file.text.lastIndexOf('\n', from - 1) - 8) * 7.5);
        cursor();
      };
      const hideFind = () => { bar.hidden = true; input.focus(); };
      const bar = el('form', { class: 'wb-search', hidden: '' }, find, count,
        mini('back', tx('Previous match', 'Předchozí výsledek'), () => match(-1)),
        mini('send', tx('Next match', 'Další výsledek'), () => match()), mini('close', t.close, hideFind));
      bar.onsubmit = e => { e.preventDefault(); match(); };
      bar.onkeydown = e => {
        if (e.key === 'Escape') { e.preventDefault(); hideFind(); }
        if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); match(-1); }
      };
      find.oninput = () => { clearTimeout(timer); timer = setTimeout(() => { if (valid()) match(0); }, 100); };
      const showFind = (jump = false) => {
        bar.hidden = false;
        const selected = input.value.slice(input.selectionStart, input.selectionEnd);
        if (jump) find.value = ':';
        else if (selected && !selected.includes('\n')) find.value = selected.slice(0, 4000);
        find.focus();
        if (jump) find.setSelectionRange(1, 1);
        else { find.select(); if (find.value) match(0); }
      };
      v.active.shortcut = code => {
        if (code === 'KeyF' || code === 'KeyG') { showFind(code === 'KeyG'); return true; }
        if (code === 'KeyS') { save.click(); return true; }
        return false;
      };
      const strip = row(span(path, 'wb-ellipsis wb-code'), space(), mini('search', t.search + ' · Ctrl F', () => showFind()),
        mini('git', t.git, () => open('git', { path })));
      const codearea = div('wb-codearea', gutter, input);
      const preview = button(v.visual.title, () => { file.preview = !file.preview; renderPreview(); }, 'wb-link');
      preview.dataset.wbPreview = '';
      function renderPreview() {
        preview.setAttribute('aria-pressed', String(!!file.preview));
        codearea.querySelector('[data-wb-visual]')?.remove();
        if (file.preview) codearea.append(v.visual.preview(file.text));
      }
      if (/\.(?:html?|svg)$/i.test(path)) { strip.append(preview); renderPreview(); }
      body.replaceChildren(div('wb-path', strip), bar, conflict, codearea,
        div('wb-editorfoot', row(location, counts, space(), attach, save)));
      if (disk?.version !== file.version) showConflict(disk);
      update();
      if (line > 0) {
        const rows = file.text.split('\n'), from = rows.slice(0, line - 1).reduce((a, s) => a + s.length + 1, 0);
        input.focus();
        input.setSelectionRange(from, from + (rows[line - 1]?.length || 0));
        input.scrollTop = Math.max(0, (line - 4) * 20);
        gutter.scrollTop = input.scrollTop;
        data.line = 0;
      } else {
        input.setSelectionRange(start, end);
        input.scrollTop = file.top;
      }
      cursor();
    }
    await display(data.path || state.path || '', data.line);
  };
};
