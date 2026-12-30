'use strict';

// Serialized into the OpenCode page by ocChats. No filesystem paths or arbitrary Git arguments in the write API.
function installWorktrees({ el, tx, here, go, href, chats, activity }) {
  const api = window.__ZDARMA__;
  if (!api?.worktrees) return null;
  const title = tx('Git worktrees', 'Pracovní kopie Gitu');
  const box = el('dialog', { 'data-czek-workspace': 'trees', 'aria-label': title });
  const button = (text, run, name) => {
    const b = el('button', { type: 'button', 'aria-label': name || text, title: name || text }, text);
    b.onclick = run; return b;
  };
  const dismiss = button('Esc', () => box.close(), tx('Close', 'Zavřít'));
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
  const refresh = button('↻', reload, tx('Refresh', 'Obnovit'));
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
  box.append(el('div', { class: 'cw-head' }, el('strong', {}, title), refresh, dismiss), stats, list, status, form);
  document.body.append(box);
  let owner, seq = 0, writing = false;
  const relevant = n => n === seq && box.open && owner === location.pathname;
  function show() {
    if (box.open) return;
    owner = location.pathname; name.value = '';
    box.showModal(); reload();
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
      const row = button('', () => { box.close(); go(href({ directory: tree.dir })); }, action + ' · ' + tree.dir);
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
    form.hidden = false; name.focus();
  }
  form.onsubmit = async e => {
    e.preventDefault();
    if (writing || !relevant(seq) || !name.value.trim()) return;
    const n = ++seq;
    writing = true;
    for (const field of [name, base, submit, refresh, ...list.children]) {
      if (!field.disabled) { field.dataset.ctBusy = ''; field.disabled = true; }
    }
    status.textContent = tx('Creating a separate working folder…', 'Vytvářím samostatnou pracovní složku…');
    const result = await api.worktrees({ branch: name.value.trim(), base: base.value, head: base.selectedOptions[0].dataset.oid }).catch(() => null);
    writing = false;
    for (const field of box.querySelectorAll('[data-ct-busy]')) { field.disabled = false; delete field.dataset.ctBusy; }
    if (!relevant(n)) { if (box.open) reload(); return; }
    if (!result?.dir) { status.textContent = errors[result?.error] || errors.create; name.focus(); return; }
    box.close(); go(href({ directory: result.dir }));
  };
  box.onclose = () => { seq++; };
  box.addEventListener('keydown', e => e.stopPropagation());
  window.navigation?.addEventListener('currententrychange', () => { if (box.open && location.pathname !== owner) box.close(); });
  return { show, title };
}

const css = `
[data-czek-row]{display:flex;align-items:center;gap:4px;flex-shrink:0;min-width:0}
[data-czek-row] :is([data-czek-search],[data-czek-new]){min-width:0;flex:1}
[data-czek-row] [data-czek-new] span{white-space:nowrap}
[data-czek-row] [data-czek-new] small{min-width:0}
[data-czek-chats] [data-czek-trees],[data-czek-chats] [data-czek-agents]{display:inline-flex;align-items:center;justify-content:center;gap:6px;border-radius:6px;min-height:32px;padding:0 9px;color:var(--text-weak);font-weight:500;flex-shrink:0}
[data-czek-chats] [data-czek-trees]{border:1px solid var(--border-base);height:36px;width:36px}
[data-czek-chats] :is([data-czek-trees],[data-czek-agents]):hover{background:var(--surface-base-hover);color:var(--text-strong)}
[data-czek-agents] i,[data-czek-trees] i{height:16px;width:16px;background:currentColor}
[data-czek-trees] i{mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='black' stroke-width='1.7'%3E%3Cpath d='M5 2v11m10-6c0 5-10 2-10 7'/%3E%3Ccircle cx='5' cy='15.5' r='2.5'/%3E%3Ccircle cx='15' cy='4.5' r='2.5'/%3E%3C/svg%3E") center/contain no-repeat}
[data-czek-agents] i{mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='black' stroke-linejoin='round' stroke-width='1.6'%3E%3Cpath d='m10 2 8 4-8 4-8-4zM2 10l8 4 8-4M2 14l8 4 8-4'/%3E%3C/svg%3E") center/contain no-repeat}
[data-czek-workspace=trees]{position:fixed;inset:0;margin:auto;width:min(560px,92vw);max-height:85vh;overflow:auto;padding:16px;border:1px solid var(--border-base);border-radius:14px;box-shadow:0 20px 70px #0004}
[data-czek-workspace=trees]::backdrop{background:rgba(7,8,12,.44)}
[data-czek-workspace=trees] .cw-head{padding:0 0 6px}
[data-czek-workspace=trees] strong{font-size:16px;color:var(--text-strong);margin-right:auto}
[data-czek-workspace=trees] .ct-stats{overflow-wrap:anywhere;color:var(--text-weak)}
[data-czek-workspace=trees] .ct-list{max-height:34vh;overflow:auto;margin:12px -6px;border-block:1px solid var(--cw-border);padding-block:5px}
[data-czek-workspace=trees] .ct-list:empty{display:none}
[data-czek-workspace=trees] .ct-tree{display:flex;align-items:center;width:100%;gap:16px;text-align:left;padding:9px;opacity:1}
[data-czek-workspace=trees] .ct-tree span:first-child{min-width:0;flex:1;display:grid;gap:2px}
[data-czek-workspace=trees] .ct-tree :is(small,b){overflow:hidden;text-overflow:ellipsis;font-weight:inherit}
[data-czek-workspace=trees] .ct-tree b{font-weight:550}
[data-czek-workspace=trees] .ct-tree:disabled{color:var(--text-weak);background:none;opacity:1}
[data-czek-workspace=trees] .ct-tree:not(:disabled) span:last-child{color:var(--text-interactive-base)}
[data-czek-workspace=trees] [role=status]:not(:empty){padding:12px 0}
[data-czek-workspace=trees] .ct-fields{display:grid;gap:12px;grid-template-columns:repeat(2,minmax(0,1fr));margin-bottom:14px}
[data-czek-workspace=trees] label{color:var(--text-weak);font-size:12px}
[data-czek-workspace=trees] :is(input,select){display:block;width:100%;margin-top:5px;background:var(--surface-base);border:1px solid var(--cw-border);height:35px;padding:0 9px;font-size:13px;color:var(--text-strong)}
[data-czek-workspace=trees] footer{color:var(--text-weak);font-size:12px;gap:24px;justify-content:space-between}
[data-czek-workspace=trees] .ct-primary:not(:disabled){background:var(--czek-accent-strong,#f2b632);color:var(--czek-on-accent,#1b1c1e);font-weight:550;padding:6px 12px;font-size:13px}
`;
module.exports = { installWorktrees, css };
