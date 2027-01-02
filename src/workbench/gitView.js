'use strict';

module.exports = function sourcePanel() {
  const messages = new Map(), posts = new Map();
  return async function git(v) {
    const { el, tx, t, dir, data, current, content, refresh, msg, span, div, row, space, field,
      button, mini, pill, when, empty, choose, add, open: show, trees, review } = v;
    const repoPath = data.repoPath || '';
    const api = (op, params) => v.api(op, { ...params, repoPath });
    const open = (view, params = {}) => show(view, view === 'git' ? { ...params, repoPath } : params);
    const filePath = path => repoPath ? repoPath + '/' + path : path;
    function setup(init) {
      const box = div('wb-section');
      const back = button(t.back, refresh, 'wb-link', 'back');
      const url = field(tx('HTTPS repository URL', 'HTTPS adresa repozitáře'), '', { type: 'url', maxlength: '2000', spellcheck: 'false' });
      const name = field(tx('New subfolder', 'Nová podsložka'), '', { maxlength: '100', spellcheck: 'false' });
      let edited = false;
      name.oninput = () => { edited = !!name.value; };
      url.oninput = () => {
        if (!edited) name.value = url.value.trim().replace(/\/$/, '').split('/').pop().replace(/\.git$/i, '').slice(0, 100);
      };
      const run = button(tx('Clone repository', 'Klonovat repozitář'), async () => {
        if (!url.value || !name.value) { (!url.value ? url : name).focus(); return; }
        box.inert = true;
        const progress = div('wb-muted', tx('Cloning…', 'Klonuji…'));
        box.append(progress);
        try {
          const result = await api('setup', { action: 'clone', url: url.value, name: name.value });
          box.replaceChildren(span(result.dir, 'wb-code wb-wrap'), row(back, space(),
            button(tx('Open project', 'Otevřít projekt'), () => v.go(v.href({ directory: result.dir })), 'wb-primary', 'folder')));
        } finally { box.inert = false; progress.remove(); }
      }, 'wb-primary', 'git');
      run.dataset.wbClone = '';
      if (init) {
        const create = button(tx('Initialize Git here', 'Založit tady Git'), async () => {
          await api('setup', { action: 'init' });
          refresh();
        }, 'wb-outlined', 'git');
        create.dataset.wbInit = '';
        box.append(el('strong', {}, tx('Start source control', 'Začít se správou verzí')), span(dir, 'wb-muted wb-wrap'), create);
      } else box.append(row(back));
      box.append(el('strong', {}, tx('Clone into a new subfolder', 'Klonovat do nové podsložky')), url, name,
        span(tx('Use a repository URL without passwords or tokens. Git uses your configured sign-in.', 'Adresa nesmí obsahovat hesla ani tokeny. Git použije nastavené přihlášení.'), 'wb-hint'), run);
      content.replaceChildren(box);
      if (!init) url.focus();
    }
    let status;
    try { status = await api('status'); }
    catch (e) {
      if (e.message !== 'repo') throw e;
      setup(true);
      return;
    }
    const staged = tx('Staged', 'Připravené'), unstaged = tx('Changed files', 'Změněné soubory');
    const stage = tx('Stage', 'Připravit'), unstage = tx('Unstage', 'Odebrat z přípravy');
    const reviewLabel = tx('Review', 'Kontrola'), pr = tx('Pull requests', 'Pull requesty'), issue = tx('Issues', 'Úkoly');
    const branch = status.branch === '(detached)' ? status.head.slice(0, 9) : status.branch;
    const tabs = div('wb-tabs'), box = div('wb-section');
    const branchBtn = button(branch || 'HEAD', () => showBranches(), 'wb-link wb-ellipsis', 'git', tx('Switch or create branch', 'Přepnout nebo vytvořit větev'));
    branchBtn.dataset.wbBranch = '';
    const counts = span('↑' + status.ahead + '  ↓' + status.behind, 'wb-muted wb-code');
    counts.title = status.upstream || tx('No upstream', 'Bez vzdálené větve');
    const bar = div('wb-repo', branchBtn, counts, space(), ...(repoPath ? [button(repoPath, () => open('project'), 'wb-link wb-ellipsis', 'folder')] : []));
    content.replaceChildren(bar, tabs, box);
    const page = data.page || 'changes';
    function tab(name, text) {
      const b = button(text, () => open('git', { page: name }), 'wb-tab');
      b.dataset.wbGit = name;
      b.setAttribute('aria-pressed', String(name === page));
      tabs.append(b);
    }
    if (page === 'result') {
      tabs.append(button(t.agents, () => open('agents', data.back), 'wb-link', 'back'),
        span(tx('Review worktree', 'Kontrola pracovní kopie'), 'wb-tab'));
    } else {
      tab('changes', 'Commit' + (status.total ? ' · ' + status.total : ''));
      tab('history', tx('History', 'Historie'));
      if (trees && !repoPath) tab('trees', tx('Worktrees', 'Kopie projektu'));
      if (status.repo) { tab('pr', pr); tab('issue', issue); }
    }
    if (page === 'trees') return trees.mount(box);

    const msgKey = dir + '\0' + repoPath;
    let writing = false;
    async function change(action, params = {}) {
      if (writing) return;
      writing = true;
      box.inert = true;
      try {
        await api('git', { ...params, action, token: status.token });
        if (action === 'commit') messages.delete(msgKey);
        open('git', { page });
      } finally { writing = false; box.inert = false; }
    }
    async function showBranches() {
      const result = await api('branches');
      if (!current()) return;
      if (result?.error) throw new Error(result.error);
      const input = field(tx('New branch name', 'Název nové větve'), '', { maxlength: '160' });
      const create = button(tx('Create', 'Vytvořit'), () => change('branch', { branch: input.value.trim() }), 'wb-primary', 'add');
      const list = div('wb-list');
      for (const ref of result.branches) {
        const b = button(ref.name, () => change('switch', { branch: ref.name }), 'wb-item wb-grow', ref.name === branch ? 'check' : 'git');
        b.disabled = ref.name === branch || !!status.total;
        list.append(div('wb-entry', b, span(ref.oid.slice(0, 8), 'wb-code wb-muted')));
      }
      create.disabled = !!status.total || !status.head;
      box.replaceChildren(row(button(t.back, refresh, 'wb-link', 'back'), space(), el('strong', {}, tx('Branches', 'Větve'))),
        row(input, create), ...(!status.head || status.total ? [span(tx('Switching requires a clean working tree with a commit.', 'Přepnutí vyžaduje čistou pracovní složku s commitem.'), 'wb-muted')] : []), list);
      if (!repoPath) box.append(button(tx('Clone repository', 'Klonovat repozitář'), () => setup(false), 'wb-link', 'folder'));
    }
    function patchView(result, subject, location, back, apply) {
      const text = result.text || '';
      const patch = el('pre', { class: 'wb-patch', tabindex: '0' });
      const lines = text.split('\n');
      let line = 0, prior = 0, hunk = 0;
      for (const value of lines.slice(0, 6000)) {
        const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(value);
        if (match) {
          prior = Number(match[1]); line = Number(match[2]);
          const id = result.hunks?.[hunk++];
          if (apply && id) {
            const action = button(apply.label, () => apply.run(id), 'wb-link', apply.icon);
            action.dataset.wbHunk = String(hunk);
            patch.append(div('wb-hunk', action));
          }
        }
        const cls = /^(?:diff |index |@@|--- |\+\+\+ )/.test(value) ? 'meta' : value.startsWith('+') ? 'plus' : value.startsWith('-') ? 'minus' : '';
        const item = span(value + '\n', 'wb-line ' + cls);
        if (location && (line || prior) && cls !== 'meta') {
          const number = cls === 'minus' ? prior : line;
          item.title = tx('Add line to draft', 'Přidat řádek do zprávy') + ' · ' + number;
          item.onclick = () => { if (!window.getSelection()?.toString()) add(location + ':' + number + '\n' + value); };
          if (cls !== 'minus') line++;
          if (cls !== 'plus') prior++;
        }
        patch.append(item);
      }
      const top = row(button(t.back, back, 'wb-link', 'back'), space());
      if (location) top.append(mini('edit', t.edit, () => open('files', { path: location })));
      top.append(mini('add', t.add, () => {
        const selected = window.getSelection(), value = selected?.anchorNode && patch.contains(selected.anchorNode) ? selected.toString() : '';
        add(subject + '\n' + (value || text).slice(0, 16000));
      }));
      box.replaceChildren(top, span(subject, 'wb-code wb-wrap'), patch);
      if (result.more || lines.length > 6000) box.append(span(tx('Large diff truncated.', 'Velký diff zkrácen.'), 'wb-muted'));
      content.scrollTop = 0;
    }
    if (page === 'result') {
      const { id, title } = data.job;
      const result = await api('result', { id });
      const copied = new Set();
      const display = () => {
        const list = div('wb-list');
        box.replaceChildren(el('strong', { class: 'wb-wrap' }, title), span(result.branch, 'wb-code wb-wrap'),
          div('wb-hint', tx('Changes since this agent started. Select a file to compare it with its starting revision.',
            'Změny od spuštění agenta. Vyber soubor pro porovnání s výchozí verzí.')), list);
        for (const item of result.items) {
          const show = button(item.path, async () => {
            const file = await api('result', { id, path: item.path });
            patchView(file, item.path, '', display);
            const note = {
              conflict: tx('There are local changes to this file. Copying is blocked.', 'Tento soubor obsahuje místní změny. Převzetí je zablokováno.'),
              deletion: tx('The agent deleted this file. Your copy stays intact.', 'Agent soubor smazal. Tvůj soubor zůstane beze změny.'),
              same: tx('Already in this folder.', 'V této složce už je stejná verze.'),
              create: tx('New file in this folder.', 'Nový soubor v této složce.'),
              modify: tx('Replaces the clean version in this folder.', 'Nahradí nezměněnou verzi v této složce.'),
            }[file.kind];
            const actions = div('wb-transfer', span(note, 'wb-muted wb-wrap'));
            if (file.token) {
              const take = button(tx('Apply file', 'Převzít soubor'), async () => {
                await api('take', { id, path: item.path, token: file.token });
                copied.add(item.path);
                display();
                v.tell(tx('Applied to the working tree. Review before staging.', 'Změna je v pracovní složce. Před přípravou ji zkontroluj.'));
              }, 'wb-primary', 'check');
              take.dataset.wbApply = '';
              actions.append(take);
            }
            box.insertBefore(actions, box.querySelector('.wb-patch'));
          }, 'wb-item wb-grow wb-ellipsis', copied.has(item.path) ? 'check' : 'file', item.path);
          show.dataset.wbResult = item.path;
          list.append(div('wb-entry', span(item.status, 'wb-code wb-muted'), show));
        }
        if (!result.items.length) list.append(empty('check', tx('No visible changes', 'Žádné viditelné změny')));
        if (result.more || result.hidden) box.append(div('wb-hint', tx('Only the first 500 eligible paths are shown. Protected and conflicted files are excluded.',
          'Zobrazeno je nejvýše 500 cest. Chráněné soubory a konflikty jsou vynechány.')));
        box.append(button(tx('Open local changes', 'Otevřít místní změny'), () => open('git'), 'wb-link', 'git'));
        content.scrollTop = 0;
      };
      display();
      return;
    }
    async function showFile(item, staged) {
      const result = await api('patch', { path: item.path, staged });
      patchView(result, filePath(item.path), filePath(item.path), refresh, {
        label: staged ? tx('Unstage hunk', 'Odebrat blok z přípravy') : tx('Stage hunk', 'Připravit blok'),
        icon: staged ? 'minus' : 'add', run: hunk => change('hunk', { hunk, path: item.path, staged }),
      });
    }
    function group(staging) {
      const rows = status.files.filter(f => (staging ? f.x : f.y) !== '.');
      if (!rows.length) return;
      const title = staging ? staged : unstaged;
      const action = staging ? 'unstage' : 'stage', titleAction = staging ? unstage : stage;
      const paths = rows.filter(f => !f.blocked && !f.conflict).map(f => f.path);
      const all = button(titleAction + tx(' all', ' vše'), () => change(action, { paths }), 'wb-link');
      all.disabled = !paths.length || paths.length > 200;
      const list = div('wb-changes');
      for (const file of rows) {
        const code = staging ? file.x : file.y;
        const text = (file.from ? file.from + ' → ' : '') + file.path;
        const target = button('', () => showFile(file, staging), 'wb-item wb-grow', '', text);
        target.append(span(code, 'wb-kind wb-kind-' + (code === '?' ? 'A' : code)), span(text, 'wb-ellipsis'));
        target.disabled = file.blocked;
        const toggle = mini(staging ? 'minus' : 'add', titleAction + ' ' + file.path, () => change(action, { paths: [file.path] }));
        toggle.dataset.wbAction = action;
        toggle.disabled = file.blocked || file.conflict;
        const line = div('wb-entry', target);
        line.dataset.wbPath = file.path;
        if (code !== 'D' && !file.blocked) line.append(mini('edit', t.edit + ' ' + file.path, () => open('files', { path: filePath(file.path) })));
        line.append(toggle);
        list.append(line);
      }
      box.append(row(el('strong', {}, title), pill(rows.length), space(), all), list);
    }

    if (page === 'history') {
      if (!status.head) { box.append(empty('history', msg('empty'))); return; }
      const { commits } = await api('log');
      if (!commits.length) box.append(empty('history', tx('No commits for this folder', 'Pro tuto složku chybí commity')));
      for (const c of commits) {
        const b = button('', async () => patchView(await api('patch', { commit: c.id }), c.subject, '', refresh), 'wb-item wb-grow', '', c.subject);
        b.append(div('wb-stack', span(c.subject, 'wb-ellipsis'), span(c.author + ' · ' + when(c.when), 'wb-muted wb-ellipsis')));
        box.append(div('wb-entry', b, span(c.id.slice(0, 7), 'wb-code wb-muted')));
      }
      return;
    }
    if (page === 'pr' || page === 'issue') {
      const isPR = page === 'pr';
      const remote = (action, params = {}) => api('github', { ...params, action, kind: page, repo: status.repo, token: status.token });
      const key = dir + ':' + page;
      const link = (url, text) => {
        if (typeof url !== 'string' || !url.startsWith('https://github.com/' + status.repo + '/')) return span(text);
        return el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', class: 'wb-link' }, text);
      };
      const postLabel = isPR ? tx('Create pull request', 'Vytvořit pull request') : tx('Create issue', 'Vytvořit úkol');
      async function form() {
        const draft = posts.get(key) || { title: '', body: '', base: 'main', draft: true };
        posts.set(key, draft);
        const title = field(tx('Title', 'Název'), draft.title, { maxlength: '240' });
        const text = field(tx('Description', 'Popis'), draft.body, { rows: '6', maxlength: '15000' });
        const base = field(tx('Base branch', 'Cílová větev'), draft.base);
        const check = el('input', { type: 'checkbox' }); check.checked = draft.draft;
        title.oninput = () => { draft.title = title.value; };
        text.oninput = () => { draft.body = text.value; };
        base.oninput = () => { draft.base = base.value; };
        check.onchange = () => { draft.draft = check.checked; };
        const submit = button(postLabel, async () => {
          const result = await remote('create', draft);
          posts.delete(key);
          box.replaceChildren(link(result.url, result.url), button(t.back, refresh, 'wb-outlined'));
        }, 'wb-primary', 'send');
        box.replaceChildren(row(button(t.back, refresh, 'wb-link', 'back'), space(), span(status.repo, 'wb-muted')), title, text);
        if (isPR) box.append(row(span(branch + ' →'), base), el('label', { class: 'wb-check' }, check, tx('Draft pull request', 'Koncept pull requestu')));
        box.append(submit);
        title.focus();
      }
      async function view(number) {
        const detail = await remote('view', { number });
        const subject = '#' + number + ' ' + detail.title;
        const controls = row(button(t.back, refresh, 'wb-link', 'back'), space(),
          button(t.add, () => add([subject, detail.url, detail.body].filter(Boolean).join('\n').slice(0, 16000)), 'wb-outlined', 'add'));
        if (isPR) controls.append(button('Diff', async () => patchView(await remote('patch', { number }), subject, '', () => view(number)), 'wb-link', 'diff'));
        box.replaceChildren(controls, link(detail.url, subject), row(pill(detail.state), span(detail.author?.login || '', 'wb-muted')));
        if (isPR) {
          box.append(span(detail.headRefName + ' → ' + detail.baseRefName, 'wb-code wb-wrap'));
          for (const c of detail.statusCheckRollup || []) box.append(row(span(c.name || c.context, 'wb-ellipsis'), space(), pill(c.conclusion || c.state || c.status)));
        }
        if (detail.body) box.append(div('wb-text', detail.body.slice(0, 24000)));
        for (const item of [...(detail.reviews || []), ...(detail.comments || [])].slice(-30)) {
          box.append(div('wb-bubble', span([item.author?.login, item.state].filter(Boolean).join(' · '), 'wb-muted'), div('wb-text', (item.body || '').slice(0, 6000))));
        }
        const text = field(tx('Your comment', 'Tvůj komentář'), '', { rows: '4', maxlength: '15000' });
        const options = [['comment', tx('Comment', 'Komentář')]];
        if (isPR) options.push(['approve', tx('Approve', 'Schválit')], ['request', tx('Request changes', 'Vyžádat změny')]);
        const mode = choose(reviewLabel, options, 'comment');
        const submit = button(tx('Post', 'Odeslat'), async () => {
          await remote(mode.value, { number, body: text.value }); await view(number);
        }, 'wb-primary', 'send');
        text.onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) { e.preventDefault(); submit.click(); } };
        box.append(text, row(mode, space(), submit));
        if (isPR && !detail.isDraft && detail.state === 'OPEN' && detail.mergeable === 'MERGEABLE') {
          box.append(button(tx('Squash and merge', 'Sloučit do jednoho commitu'), async () => {
            await remote('merge', { number, head: detail.headRefOid }); refresh();
          }, 'wb-outlined', 'pull'));
        }
        content.scrollTop = 0;
      }
      const list = div('wb-list');
      box.append(row(span(status.repo, 'wb-code wb-ellipsis'), space(), button(t.new, form, 'wb-outlined', 'add', postLabel)), list);
      list.append(div('wb-loading', t.wait));
      try {
        const { rows } = await remote('list', { closed: !!data.closed });
        list.replaceChildren(row(button(data.closed ? tx('Show open', 'Zobrazit otevřené') : tx('Show closed', 'Zobrazit uzavřené'),
          () => open('git', { page, closed: !data.closed }), 'wb-link'), space(), pill(rows.length)));
        if (!rows.length) list.append(empty('inbox', tx('Nothing here', 'Nic tu není')));
        for (const item of rows) {
          const b = button('', () => view(item.number), 'wb-item wb-grow', '', item.title);
          b.append(div('wb-stack', span('#' + item.number + ' ' + item.title, 'wb-ellipsis'),
            span([item.author?.login, item.isDraft && 'Draft', item.reviewDecision, when(item.updatedAt)].filter(Boolean).join(' · '), 'wb-muted wb-ellipsis')));
          list.append(div('wb-entry', b, mini('add', t.add, () => add(item.title + '\n' + item.url))));
        }
      } catch (e) { list.replaceChildren(empty('pull', msg(e.message))); }
      return;
    }

    const message = field(tx('Commit message', 'Zpráva commitu'), messages.get(msgKey) || '', { rows: '3', maxlength: '5000', 'data-wb-message': '' });
    const commit = button('Commit' + (status.staged ? ' · ' + status.staged : ''), async () => change('commit', { message: message.value }), 'wb-primary', 'check');
    commit.dataset.wbCommit = '';
    message.oninput = () => {
      messages.set(msgKey, message.value);
      commit.disabled = !status.staged || !message.value.trim() || status.staged !== status.files.filter(f => f.x !== '.' && !f.blocked && !f.conflict).length;
    };
    message.onkeydown = e => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing && !commit.disabled) { e.preventDefault(); commit.click(); }
    };
    message.oninput();
    const suggest = button(tx('Suggest message', 'Navrhnout zprávu'), () => {
      const staged = status.files.filter(f => f.x !== '.');
      const list = staged.length ? staged : status.files;
      const action = list.every(f => f.x === 'A' || f.y === '?') ? 'Add' : list.every(f => f.x === 'D' || f.y === 'D') ? 'Remove' : 'Update';
      const names = list.map(f => f.path.split('/').pop());
      message.value = action + ' ' + names.slice(0, 2).join(', ') + (names.length > 2 ? ' (+' + (names.length - 2) + ')' : '');
      message.oninput(); message.select();
    }, 'wb-link', 'edit');
    suggest.disabled = !status.files.length || !!message.value;
    message.addEventListener('input', () => { suggest.disabled = !status.files.length || !!message.value; });
    box.append(message, row(suggest, space(), commit));
    if (status.remote) {
      const sync = div('wb-sync');
      for (const action of ['fetch', 'pull', 'push']) {
        const text = { fetch: 'Fetch', pull: 'Pull · ff-only', push: 'Push' }[action];
        sync.append(button(text, () => change(action), 'wb-outlined'));
      }
      box.append(sync);
    }
    if (!status.total) box.append(empty('check', tx('Working tree clean', 'Pracovní složka je čistá')));
    group(true); group(false);
    if (status.total > status.files.length) box.append(div('wb-hint', tx('Only files inside this folder are listed, up to 1,500.', 'Zobrazují se jen soubory v této složce, nejvýše 1 500.')));
    if (status.files.some(f => f.blocked || f.conflict)) box.append(div('wb-hint', tx('Handle protected files and merge conflicts in the terminal.', 'Chráněné soubory a konflikty vyřeš v terminálu.')));
    if (!repoPath) box.append(row(button(tx('Review with comments', 'Kontrola s připomínkami'), () => review.open('diff'), 'wb-link', 'diff')));
    const item = status.files.find(f => f.path === data.path);
    if (item && !item.blocked) { data.path = ''; await showFile(item, item.y === '.'); }
  };
};
