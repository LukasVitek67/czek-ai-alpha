'use strict';

module.exports = function projectsPanel() {
  return async function project(v) {
    const { el, tx, t, dir, api, current, actions, content, span, div, row, space, button, mini, pill, when,
      open, go, href, add, empty, report } = v;
    const project = await api('project');
    const folder = dir.split(/[\\/]/).filter(Boolean).pop();
    const repoList = div('wb-list'), scripts = div('wb-list'), logs = div('wb-console');
    const terminal = () => document.querySelector('button[aria-controls="terminal-panel"][aria-expanded]:not([data-czek-terminal])');
    if (terminal()) actions.append(button(tx('Terminal', 'Terminál'), () => terminal()?.click(), 'wb-link', 'terminal'));
    const layout = div('wb-section', row(el('strong', { class: 'wb-ellipsis', title: dir }, folder), space(),
      button(t.files, () => open('files'), 'wb-link', 'files')), repoList, scripts, logs);
    content.replaceChildren(layout);
    for (const repoPath of project.repos) {
      const label = repoPath || folder;
      const link = button(label, () => open('git', { repoPath }), 'wb-grow wb-item', 'git', label);
      link.dataset.wbRepo = repoPath;
      const entry = div('wb-entry', link, mini('git', t.git, () => open('git', { repoPath })));
      if (repoPath) entry.append(mini('open', tx('New chat here', 'Nový chat tady'), () => go(href({ directory: dir + (dir.includes('\\') ? '\\' + repoPath.replaceAll('/', '\\') : '/' + repoPath) }))));
      repoList.append(entry);
    }
    if (project.clipped) repoList.append(span(tx('Showing the first repositories, up to two folders deep.', 'Zobrazeny první repozitáře do hloubky dvou složek.'), 'wb-muted'));
    if (project.issues.length) scripts.append(span(tx('Check these manifests: ', 'Zkontroluj soubory ') + project.issues.join(', '), 'wb-error'));
    if (!project.actions.length) scripts.append(empty('terminal', tx('No project commands', 'Žádné příkazy projektu'),
      tx('Commands from t3.json and package.json appear here. You can also use the terminal.', 'Tady se zobrazí příkazy z t3.json a package.json. Můžeš také použít terminál.')));
    const controls = new Map();
    for (const source of ['t3.json', 'package.json']) {
      const group = project.actions.filter(a => a.source === source);
      if (!group.length) continue;
      scripts.append(row(el('strong', {}, source), space(), mini('edit', t.edit, () => open('files', { path: source }))));
      for (const item of group) {
        const run = mini('play', tx('Run ', 'Spustit ') + item.name, async () => {
          const result = await api('run', { token: item.token });
          render(result.rows); logs.scrollIntoView({ block: 'nearest' });
        });
        run.dataset.wbScript = item.name;
        controls.set(item.token, run);
        const info = div('wb-stack', span(item.name, 'wb-ellipsis'), span(item.summary, 'wb-code wb-muted wb-ellipsis'));
        info.title = item.summary;
        const line = div('wb-entry', info, space());
        if (item.preview) line.append(mini('open', tx('Preview', 'Náhled') + ' · ' + item.preview, () => {
          v.close();
          window.dispatchEvent(new CustomEvent('czek:br-open', { detail: { url: item.preview } }));
        }));
        line.append(run); scripts.append(line);
      }
    }
    let busy = false, running = false, last = '';
    function render(rows) {
      running = rows.some(job => !job.ended);
      for (const [token, b] of controls) b.disabled = rows.some(r => !r.ended && r.token === token);
      const key = JSON.stringify(rows);
      if (key === last) return;
      last = key;
      const old = new Map(Array.from(logs.querySelectorAll('pre')).map(p => [p.dataset.job,
        p.scrollHeight - p.scrollTop - p.clientHeight < 12 ? -1 : p.scrollTop]));
      logs.replaceChildren();
      for (const job of rows.slice(0, 10)) {
        const head = row(el('strong', {}, job.name), space(), job.ended
          ? pill(job.stopping ? t.stopped : 'Exit ' + job.exit, job.stopping ? 'stopped' : job.exit ? 'error' : 'done')
          : pill(t.running, 'running'));
        if (!job.ended) head.append(mini('stop', t.stop, async () => render((await api('halt', { id: job.id })).rows)));
        if (job.output) head.append(mini('add', t.add, () => add(job.name + '\n' + job.output.slice(-10000))));
        const text = el('pre', { tabindex: '0', class: 'wb-readonly', 'data-job': job.id }, job.output || (job.ended ? '—' : t.wait));
        logs.append(div('wb-task', head, span(when(job.started), 'wb-muted'), text));
        text.scrollTop = old.has(job.id) && old.get(job.id) !== -1 ? old.get(job.id) : text.scrollHeight;
      }
    }
    render(project.rows);
    const timer = setInterval(async () => {
      if (!current() || !running || busy || document.hidden) return;
      busy = true;
      try { render((await api('scripts')).rows); } catch (e) { if (current()) report(e); } finally { busy = false; }
    }, 850);
    v.cleanup(() => clearInterval(timer));
  };
};
