'use strict';

// Serialized into the OpenCode page by ocChats. No filesystem paths or arbitrary Git arguments in the write API.
function installWorktrees({ el, tx, here, go, href, chats, activity }) {
  const api = window.__ZDARMA__;
  if (!api?.worktrees) return null;
  const title = tx('Git worktrees', 'Pracovní kopie Gitu');
  const box = el('div', { 'data-czek-trees-view': '' }); // záložka ve Správě verzí (src/workbench/gitView.js)
  const button = (text, run, name) => {
    const b = el('button', { type: 'button', 'aria-label': name || text, title: name || text }, text);
    b.onclick = run; return b;
  };
  const list = el('div', { class: 'ct-list' });
  const stats = el('div', { class: 'ct-stats' });
  const status = el('div', { role: 'status' });
  const name = el('input', { type: 'text', placeholder: 'feature/…', maxlength: '160', required: '', autocomplete: 'off', spellcheck: 'false' });
  const base = el('select', {});
  const submit = el('button', { type: 'submit', class: 'ct-primary' }, tx('Create and open', 'Vytvořit a otevřít'));
  const form = el('form', {},
    el('div', { class: 'ct-fields' }, el('label', {}, tx('New branch', 'Nová větev'), name),
      el('label', {}, tx('Start from', 'Vycházet z'), base)),
    el('footer', {}, el('span', {}, tx('Starts from a commit. Uncommitted changes stay here.',
      'Kopie vznikne z commitu. Nezapsané změny zůstanou tady.')), submit));
  const errors = {
    repo: tx('Open a trusted Git repository first.', 'Nejdřív otevři důvěryhodný projekt s Gitem.'),
    git: tx('Git is not available.', 'Git není dostupný.'),
    empty: tx('Create the first commit in this repository to use worktrees.', 'Pro pracovní kopie potřebuješ v projektu aspoň 1 commit.'),
    name: tx('Choose a valid branch name, such as fix/header.', 'Zadej platný název větve, třeba oprava/hlavicka.'),
    exists: tx('This branch already exists. Choose another name.', 'Tahle větev už existuje. Zvol jiný název.'),
    moved: tx('The branch changed. Refresh and check its new commit.', 'Větev se změnila. Obnov seznam a zkontroluj nový commit.'),
    busy: tx('Another worktree is being created.', 'Právě se vytváří jiná kopie.'),
    timeout: tx('Git timed out. Refresh before retrying.', 'Git neodpověděl včas. Než to zkusíš znovu, obnov seznam.'),
    create: tx('Could not create a sibling folder. Check permissions and refresh.', 'Kopii vedle projektu se nepodařilo vytvořit. Zkontroluj oprávnění a obnov seznam.'),
    read: tx('Cannot read Git status. Refresh to retry.', 'Stav Gitu se nepodařilo načíst. Zkus seznam obnovit.'),
  };
  box.append(stats, list, status, form);
  let owner, seq = 0, writing = false;
  const relevant = n => n === seq && box.isConnected && owner === location.pathname;
  function mount(host) {
    if (owner !== location.pathname) name.value = '';
    owner = location.pathname; host.replaceChildren(box); reload();
  }
  async function reload() {
    if (writing) return;
    const n = ++seq;
    form.hidden = true; stats.textContent = ''; list.replaceChildren();
    status.textContent = tx('Reading Git status…', 'Načítám stav Gitu…');
    const data = await api.worktrees().catch(() => null);
    if (!relevant(n)) return;
    if (!data?.trees) { status.textContent = errors[data?.error] || errors.read; return; }
    const current = data.trees.find(t => t.current);
    const summary = [current.branch || tx('Detached HEAD', 'Bez větve'),
      data.changed ? tx('Changed files', 'Změněné soubory') + ' ' + data.changed : tx('Clean', 'Bez změn')];
    if (data.ahead || data.behind) summary.push('↑ ' + data.ahead + '   ↓ ' + data.behind);
    stats.textContent = summary.join('   ·   ');
    const same = (a, b) => a === b || (/^[a-z]:/i.test(b) && a?.toLowerCase().replaceAll('/', '\\') === b.toLowerCase().replaceAll('/', '\\'));
    for (const tree of [...data.trees].sort((a, b) => Number(b.current) - Number(a.current))) {
      const tasks = chats().filter(c => same(c.directory, tree.dir) && ['running','waiting'].includes(activity.get(c.id))).length;
      const label = tree.branch || tree.head?.slice(0, 8) || 'HEAD';
      const action = tree.current ? tx('Here', 'Tady') : tree.prunable ? tx('Missing', 'Chybí') : tx('Open', 'Otevřít');
      const row = button('', () => go(href({ directory: tree.dir })), action + ' · ' + tree.dir);
      row.disabled = tree.current || !!tree.prunable;
      row.className = 'ct-tree';
      row.append(el('span', {}, el('b', {}, label), el('small', { dir: 'auto' }, tree.dir)),
        ...(tasks ? [el('small', {}, tx('Active', 'Aktivní') + ' ' + tasks)] : []),
        el('span', {}, action));
      list.append(row);
    }
    status.textContent = data.head ? '' : errors.empty;
    if (!data.head) return;
    const option = (label, value, oid) => el('option', { value, 'data-oid': oid }, label + ' · ' + oid.slice(0, 8));
    base.replaceChildren(option(current.branch || 'HEAD', '', data.head),
      ...data.branches.filter(b => b.name !== current.branch).map(b => option(b.name, b.name, b.oid)));
    form.hidden = false;
  }
  form.onsubmit = async e => {
    e.preventDefault();
    if (writing || !relevant(seq) || !name.value.trim()) return;
    const n = ++seq;
    writing = true;
    for (const field of [name, base, submit, ...list.children]) {
      if (!field.disabled) { field.dataset.ctBusy = ''; field.disabled = true; }
    }
    status.textContent = tx('Creating a separate working folder…', 'Vytvářím samostatnou pracovní složku…');
    const result = await api.worktrees({ branch: name.value.trim(), base: base.value, head: base.selectedOptions[0].dataset.oid }).catch(() => null);
    writing = false;
    for (const field of box.querySelectorAll('[data-ct-busy]')) { field.disabled = false; delete field.dataset.ctBusy; }
    if (!relevant(n)) { if (box.isConnected) reload(); return; }
    if (!result?.dir) { status.textContent = errors[result?.error] || errors.create; name.focus(); return; }
    name.value = ''; go(href({ directory: result.dir }));
  };
  return { mount, title };
}

const css = `
[data-czek-trees-view]{display:grid;gap:12px;padding:12px 14px;font-size:13px}
[data-czek-trees-view] .ct-stats{overflow-wrap:anywhere;color:var(--text-weak)}
[data-czek-trees-view] :is(.ct-stats,[role=status],.ct-list):empty,[data-czek-trees-view] form[hidden]{display:none}
[data-czek-trees-view] .ct-list{display:grid;gap:2px;margin:0 -8px}
[data-czek-trees-view] .ct-tree{display:flex;align-items:center;width:100%;gap:12px;padding:8px;border:0;border-radius:6px;background:none;color:var(--text-strong);font:inherit;text-align:left;cursor:pointer}
[data-czek-trees-view] .ct-tree:not(:disabled):hover{background:var(--surface-base-hover)}
[data-czek-trees-view] .ct-tree span:first-child{display:grid;flex:1;gap:2px;min-width:0}
[data-czek-trees-view] .ct-tree :is(small,b){overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-czek-trees-view] .ct-tree b{font-weight:550}
[data-czek-trees-view] .ct-tree small{color:var(--text-weak);font-size:12px}
[data-czek-trees-view] .ct-tree:disabled{color:var(--text-weak);cursor:default}
[data-czek-trees-view] .ct-tree:not(:disabled) span:last-child{color:var(--text-interactive-base)}
[data-czek-trees-view] form{display:grid;gap:12px;padding-top:14px;border-top:1px solid var(--v2-border-border-muted,var(--border-weak-base))}
[data-czek-trees-view] .ct-fields{display:grid;gap:12px}
[data-czek-trees-view] label{color:var(--text-weak);font-size:12px}
[data-czek-trees-view] :is(input,select){box-sizing:border-box;display:block;width:100%;height:34px;margin-top:5px;padding:0 9px;border:1px solid var(--border-base);border-radius:6px;background:var(--surface-base);color:var(--text-strong);font:inherit;font-size:13px}
[data-czek-trees-view] footer{display:grid;justify-items:start;gap:10px;color:var(--text-weak);font-size:12px;line-height:17px}
[data-czek-trees-view] .ct-primary{height:34px;padding:0 14px;border:0;border-radius:6px;background:var(--czek-accent-strong,#f2b632);color:var(--czek-on-accent,#1b1c1e);font:inherit;font-size:13px;font-weight:550;cursor:pointer}
[data-czek-trees-view] .ct-primary:disabled{opacity:.6;cursor:default}
`;
module.exports = { installWorktrees, css };
