'use strict';

module.exports = function installWorkbench(opts, modules, visual) {
  const { el, tx, here, review, trees, activity } = opts;
  const bridge = window.__ZDARMA__;
  if (!bridge?.project) return null;
  const root = document.documentElement;
  const composerText = () => (document.querySelector('[data-component="prompt-input"][contenteditable="true"], form [contenteditable="true"][aria-label="Prompt"]')?.innerText || '').trim();
  const t = {
    agents: tx('Agents', 'Agenti'), files: tx('Files', 'Soubory'), git: tx('Source control', 'Správa verzí'),
    tasks: tx('Tasks', 'Úlohy'), project: tx('Project actions', 'Akce projektu'), diff: tx('Changes', 'Změny'), history: tx('Chat history', 'Historie chatu'), browser: tx('Browser', 'Prohlížeč'), canvas: tx('Canvas', 'Plátno'),
    prompts: tx('Saved prompts', 'Uložená zadání'),
    device: tx('Share chat', 'Sdílet chat'),
    reload: tx('Refresh', 'Aktualizovat'), close: tx('Close', 'Zavřít'), open: tx('Open chat', 'Otevřít chat'),
    wait: tx('Loading…', 'Načítám…'), add: tx('Add to draft', 'Přidat do zprávy'), back: tx('Back', 'Zpět'),
    cancel: tx('Cancel', 'Zrušit'), save: tx('Save', 'Uložit'), edit: tx('Edit', 'Upravit'), model: 'Model',
    stop: tx('Stop', 'Zastavit'), running: tx('Running', 'Pracuje'), done: tx('Completed', 'Hotovo'),
    error: tx('Failed', 'Chyba'), waiting: tx('Needs your reply', 'Čeká na odpověď'), idle: tx('Idle', 'Nečinný'),
    stopped: tx('Stopped', 'Zastaveno'), new: tx('New', 'Nový'), search: tx('Search', 'Hledat'),
    plan: tx('Plan', 'Plán'), build: tx('Build', 'Tvorba'), retry: tx('Retry', 'Zkusit znovu'),
  };
  const errors = {
    trust: tx('Open and approve this folder first.', 'Nejdřív otevři a povol tuto složku.'),
    unavailable: tx('Could not complete the request. Refresh and retry.', 'Akci nelze dokončit. Obnov přehled a zkus to znovu.'),
    input: tx('Check the input and required fields.', 'Zkontroluj zadání a povinná pole.'),
    models: tx('Select an available model and agent.', 'Vyber dostupný model a agenta.'),
    secret: tx('Keep credentials in the selected program, outside arguments.', 'Přihlašovací údaje ulož ve vybraném programu mimo argumenty.'),
    isolate: tx('Use separate worktrees when running multiple editors.', 'Pro souběžné úpravy použij oddělené pracovní složky.'),
    busy: tx('Already running. Wait for it to finish.', 'Už běží. Počkej na dokončení.'),
    offline: tx('The chat service is restarting. Try again shortly.', 'Chat se restartuje. Zkus to za chvíli.'),
    history: tx('The previous history could not be read. The original files are untouched.', 'Předchozí historii nelze přečíst. Původní soubory zůstaly beze změny.'),
    missing: tx('This chat or task is no longer available.', 'Tento chat nebo úloha už není dostupná.'),
    read: tx('Cannot read this item.', 'Tuto položku nelze přečíst.'),
    write: tx('Could not write this file or folder.', 'Soubor nebo složku se nepodařilo zapsat.'),
    exists: tx('That name is already in use.', 'Tento název se už používá.'),
    conflict: tx('File changed on disk. Your draft is intact. Compare before saving.', 'Soubor se změnil na disku. Rozpracované změny zůstaly. Před uložením je porovnej.'),
    draft: tx('Save or discard this file’s open edits first.', 'Nejdřív ulož nebo zahoď rozpracované úpravy tohoto souboru.'),
    binary: tx('Only UTF-8 text files can be edited here.', 'Tady lze upravovat jen textové soubory v UTF-8.'),
    path: tx('This path is protected or outside the project.', 'Tato cesta je chráněná nebo mimo projekt.'),
    large: tx('Too large to display. The editor supports up to 2 MB.', 'Příliš velké. Editor zvládne soubory do 2 MB.'),
    moved: tx('The project or Git state changed. Refresh first.', 'Projekt nebo stav Gitu se změnil. Obnov přehled.'),
    gesture: tx('Click the action again to confirm.', 'Potvrď akci dalším kliknutím.'),
    repo: tx('Open a Git repository for source control.', 'Pro správu verzí otevři Git repozitář.'),
    git: tx('Git is unavailable.', 'Git není dostupný.'),
    clone: tx('Use an HTTPS repository URL without credentials and a new folder name.', 'Použij HTTPS adresu repozitáře bez přihlašovacích údajů a nový název složky.'),
    shell: tx('The default shell is unavailable.', 'Výchozí shell není dostupný.'),
    action: tx('Git could not finish this action. Check the repository in the terminal.', 'Git akci nedokončil. Zkontroluj repozitář v terminálu.'),
    gh: tx('GitHub CLI (gh) is missing. Install it and sign in with gh auth login.', 'Chybí GitHub CLI (gh). Nainstaluj jej a přihlas se pomocí gh auth login.'),
    github: tx('GitHub declined the request. Check access and connectivity.', 'GitHub požadavek odmítl. Zkontroluj přístup a připojení.'),
    auth: tx('Authentication required. Sign in from the terminal.', 'Vyžaduje se přihlášení. Přihlas se v terminálu.'),
    identity: tx('Set your Git author name and email first.', 'Nejdřív nastav v Gitu jméno a e-mail autora.'),
    clean: tx('Resolve changes and divergent commits first.', 'Nejdřív vyřeš změny a rozdílné commity.'),
    remote: tx('An origin remote with a matching upstream is required.', 'Je potřeba origin s odpovídající vzdálenou větví.'),
    publish: tx('Push this branch before opening a pull request.', 'Nejdřív odešli větev na server.'),
    selection: tx('Check the selection, staged files and required fields.', 'Zkontroluj výběr, připravené soubory a povinná pole.'),
    diverged: tx('Branches diverged. Resolve in the terminal.', 'Větve se rozešly. Vyřeš je v terminálu.'),
    name: tx('Choose a valid, unused branch name.', 'Vyber platný, nepoužitý název větve.'),
    empty: tx('A worktree needs an initial commit.', 'Pracovní složka potřebuje první commit.'),
    create: tx('Could not create this worktree.', 'Pracovní složku nelze vytvořit.'),
    schedule: tx('Pick a future time or an interval of 15 to 10,080 minutes.', 'Vyber čas v budoucnu nebo interval 15 až 10 080 minut.'),
    storage: tx('Secure storage unavailable. Unlock the system keyring to save tasks.', 'Zabezpečené úložiště není dostupné. Pro ukládání úloh odemkni systémovou klíčenku.'),
    locked: tx('Another program is using this copy. Close it and try again.', 'Kopii používá jiný program. Zavři ho a zkus to znovu.'),
    timeout: tx('Timed out. Check the chat or Git state before retrying.', 'Čas vypršel. Před dalším pokusem zkontroluj chat nebo Git.'),
    interrupted: tx('Run interrupted. Inspect the chat before restarting.', 'Běh přerušen. Před spuštěním zkontroluj chat.'),
    limit: tx('The task limit has been reached.', 'Dosažen limit úloh.'),
  };
  const paths = {
    prompts: 'M6 3h12a1 1 0 0 1 1 1v17l-7-5-7 5V4a1 1 0 0 1 1-1zM9 8h6M9 11h4',
    device: 'M8 2h8q2 0 2 2v16q0 2-2 2H8q-2 0-2-2V4q0-2 2-2zM11 18h2M10 5h4',
    agents: 'M8 4h8a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-5l-5 4v-4h-.5A2.5 2.5 0 0 1 3 14.5V9M8 10v2m6-2v2M3 2v5M.5 4.5h5M19 9h2v4h-2',
    git: 'M7 8v8m0-5c0-1 1-2 3-2h3c3 0 4-1 4-2M4 5a3 3 0 1 0 6 0a3 3 0 1 0-6 0m0 14a3 3 0 1 0 6 0a3 3 0 1 0-6 0M14 5a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
    files: 'M14 2H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8zM14 2v6h6M2 7v12a3 3 0 0 0 3 3h10',
    tasks: 'M5 5h14q1 0 1 1v13q0 1-1 1H5q-1 0-1-1V6q0-1 1-1zM4 10h16M8 3v4m8-4v4m-7 8 2 2 4-4',
    diff: 'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2M6 9h6M9 6v6m4 3h5',
    history: 'M3 4v5h5M3 9a9 9 0 1 1 1 9m8-11v5l3 2',
    add: 'M5 12h14M12 5v14', close: 'M6 6l12 12M6 18 18 6', minus: 'M5 12h14',
    expand: 'M4 10V4h6M14 4h6v6M20 14v6h-6M10 20H4v-6',
    shrink: 'M10 4v6H4M14 4v6h6M14 20v-6h6M10 20v-6H4',
    reload: 'M20 5v5h-5M4 19v-5h5M4 10a8 8 0 0 1 15-2l1 2M4 14l1 2a8 8 0 0 0 15-2',
    back: 'M20 12H4m7-7-7 7 7 7', right: 'm9 6 6 6-6 6', down: 'm6 9 6 6 6-6',
    folder: 'M3 6q0-2 2-2h5l2 3h7q2 0 2 2v9q0 2-2 2H5q-2 0-2-2z',
    file: 'M5 3h9l5 5v13H5zM14 3v5h5M9 12h6m-6 4h6',
    code: 'm7 7-5 5 5 5M17 7l5 5-5 5m-3-14-4 18', edit: 'm5 14 12-12 5 5-12 12-7 2zM14 5l5 5',
    play: 'm6 4 14 8-14 8z', stop: 'M5 5h14v14H5z', pause: 'M8 5v14m8-14v14',
    check: 'm4 12 5 5L20 6', open: 'M14 4h6v6m0-6L9 15m10-1v5H5V5h5',
    search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6', copy: 'M9 9h12v12H9zM5 15H3V3h12v2',
    terminal: 'M3 4h18v16H3zM6 9l3 3-3 3m6 0h5', send: 'M4 12h15m-6-6 6 6-6 6',
    workflow: 'M3 3h6v6H3zM15 15h6v6h-6zM9 6h6q3 0 3 3v6', remove: 'M3 6h18M9 3h6M6 6l1 15h10l1-15M10 10v7m4-7v7',
    tree: 'M5 5h14v5H5zM7 10v8h5m0-3h8v6h-8z', inbox: 'M3 13 6 4h12l3 9v7H3zM3 13h5l2 3h4l2-3h5',
    browser: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M3 12h18M12 3c3 3 3.500 6 3.500 9s-.5 6-3.500 9c-3-3-3.500-6-3.500-9s.5-6 3.500-9',
    canvas: 'M12 3a9 9 0 1 0 0 18c1.700 0 2-1.200 1.300-2.300-.8-1.300 0-2.700 1.700-2.700h2.500A3.500 3.500 0 0 0 21 12.500C21 7 17 3 12 3M7.500 12v.01M9.500 7.800v.01M14.500 7.800v.01',
    pull: 'M6 8v8M4 5a2 2 0 1 0 4 0 2 2 0 1 0-4 0m0 14a2 2 0 1 0 4 0 2 2 0 1 0-4 0m12 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0m2-3V8q0-3-3-3h-3m3-3-3 3 3 3',
  };
  function icon(name, size = 16) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor',
      'stroke-width': 1.65, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
    path.setAttribute('d', paths[name] || paths.file); svg.append(path);
    return svg;
  }
  const div = (cls, ...kids) => el('div', { class: cls }, ...kids);
  const span = (text, cls = '') => el('span', { class: cls }, text);
  const row = (...kids) => div('wb-row', ...kids);
  const space = () => span('', 'wb-space');
  const label = (name, field) => el('label', { class: 'wb-field' }, span(name), field);
  const field = (name, value = '', attrs = {}) => {
    const node = el(attrs.rows ? 'textarea' : 'input', { placeholder: name, 'aria-label': name, autocomplete: 'off', ...attrs });
    node.value = value; return node;
  };
  const choose = (name, pairs, selected, change) => {
    const node = el('select', { 'aria-label': name, title: name });
    for (const [value, text] of pairs) node.append(el('option', { value }, text));
    if (pairs.some(([value]) => value === selected)) node.value = selected;
    if (change) node.onchange = () => change(node.value);
    return node;
  };
  const msg = code => errors[code] || errors.unavailable;
  let active, version = 0, messageTimer, modelCache, pendingFolder = '';
  function tell(text, error = false) {
    if (!active) return;
    clearTimeout(messageTimer);
    const notice = active.notice;
    notice.textContent = text; notice.hidden = false;
    notice.classList.toggle('wb-error', error);
    messageTimer = setTimeout(() => { notice.hidden = true; }, error ? 8500 : 3600);
  }
  function report(e) { if (e?.message !== 'cancelled') tell(msg(e?.message), true); }
  function button(text, fn, cls = '', name = '', title = '') {
    const b = el('button', { type: 'button', class: 'wb-btn ' + cls, 'aria-label': title || text,
      ...(title ? { title } : {}) }, ...(name ? [icon(name)] : []), ...(text ? [text] : []));
    b.onclick = async e => {
      if (b.disabled || b.hasAttribute('aria-busy')) return;
      const owner = version;
      b.setAttribute('aria-busy', 'true');
      try { await fn(e); } catch (e) { if (version === owner) report(e); }
      finally { b.removeAttribute('aria-busy'); }
    };
    return b;
  }
  const mini = (name, title, fn, cls = '') => button('', fn, 'wb-mini ' + cls, name, title);
  const pill = (text, state = '') => el('span', { class: 'wb-pill', 'data-state': state }, text);
  const when = date => date ? new Date(date).toLocaleString(tx('en-GB', 'cs-CZ'), { dateStyle: 'medium', timeStyle: 'short' }) : '';
  const empty = (name, title, desc = '') => div('wb-empty', icon(name, 25), el('strong', {}, title), ...(desc ? [span(desc)] : []));
  const selectModel = (choices, selection, onChange = () => {}) => {
    const modes = choose(tx('Mode', 'Režim'), choices.agents.map(id => [id, ['build', 'plan'].includes(id) ? t[id] : tx(choices.names?.[id]?.en, choices.names?.[id]?.cs) || id]),
      selection.agent || 'plan', value => { selection.agent = value; onChange(); });
    const models = el('select', { 'aria-label': t.model, 'data-wb-model': '' });
    const groups = new Map();
    for (const option of choices.options) {
      if (!groups.has(option.provider)) groups.set(option.provider, el('optgroup', { label: option.provider }));
      groups.get(option.provider).append(el('option', { value: option.id, title: option.id }, option.name));
    }
    models.append(...groups.values());
    const wanted = selection.model || choices.preferred;
    if (choices.options.some(o => o.id === wanted)) models.value = wanted;
    else if (selection.model) {
      models.prepend(el('option', { disabled: '', value: '' }, tx('Model unavailable', 'Model nedostupný')));
      models.value = '';
    }
    selection.model = models.value; selection.agent = modes.value;
    models.onchange = () => { selection.model = models.value; models.title = models.value; onChange(); };
    models.title = models.value;
    modes.dataset.wbMode = '';
    return div('wb-pick', modes, models);
  };
  const rail = el('nav', { 'data-czek-rail': '', 'aria-label': tx('Project tools', 'Nástroje projektu') });
  const commands = { agents: 'Ctrl Shift J', files: 'Ctrl Alt E', git: 'Ctrl Alt G', tasks: 'Ctrl Alt T', project: 'Ctrl Alt P', prompts: 'Ctrl Alt S' };
  const keys = Object.keys(commands), items = new Map();
  function setOpen(name) {
    if (review.active === name) { review.close(false); items.get(name)?.focus(); }
    else review.activate(name); // už otevřená záložka se jen přepne
    sync();
  }
  for (const name of ['agents', 'files', 'git', 'diff', 'history', 'browser', 'canvas', 'tasks', 'project', 'prompts']) {
    if (name === 'browser' && window.__CZEK_WEB__) continue; // ve VS Code panel Prohlížeč ani Plátno nejsou
    if (name === 'canvas' && window.__CZEK_WEB__) continue;
    const key = commands[name] || { diff: 'Ctrl Alt R', history: 'Ctrl F', canvas: 'Ctrl Shift G' }[name] || '';
    const b = mini(name, t[name] + (key ? ' · ' + key : ''), () => setOpen(name));
    b.dataset.wbTab = name;
    b.dataset.tip = t[name] + (key ? '  ' + key.replaceAll(' ', '+') : ''); b.removeAttribute('title');
    b.setAttribute('aria-controls', 'czek-workspace');
    if (key) b.setAttribute('aria-keyshortcuts', key.replace('Ctrl', 'Control').replaceAll(' ', '+'));
    b.replaceChildren(icon(name === 'project' ? 'terminal' : name, 18));
    items.set(name, b); rail.append(b);
  }
  document.body.append(rail);
  const devices = mini('device', t.device, () => setOpen('device'));
  devices.dataset.wbTab = 'device';
  devices.dataset.tip = t.device; devices.removeAttribute('title');
  devices.setAttribute('aria-controls', 'czek-workspace');
  items.set('device', devices); rail.append(devices); keys.push('device');
  /** Podoba nástroje pro návrat na záložku. */
  function keep() { if (active?.content?.isConnected && !active.content.hidden && !active.content.querySelector(':scope > .wb-loading')) shots.set(active.dir + '\0' + active.name, { data: active.data, node: active.content, top: active.content.scrollTop }); }
  function cleanup() {
    version++; keep();
    const old = active; active = null;
    for (const cb of old?.dispose || []) cb();
  }
  window.addEventListener('czek:tool-closed', cleanup);
  // Záložky: `last` = kde v nástroji uživatel byl, `shots` = jak naposledy vypadal. Vrátí se hned a čerstvá data ho nahradí, až jsou.
  const last = new Map(), shots = new Map();
  function open(name, data) {
    const { dir, id } = here();
    if (!dir || !keys.includes(name)) return;
    const place = dir + '\0' + name; data ??= last.get(place) || {};
    if (active?.name === name && active.dir === dir) keep();
    const shot = shots.get(place)?.data === data ? shots.get(place) : null; shots.delete(place); last.set(place, data);
    const panel = review.showTool(name, t[name]);
    if (!panel) return;
    const stamp = ++version;
    const current = () => version === stamp && here().dir === dir && review.active === name;
    const content = div('wb-body', div('wb-loading', t.wait));
    const actions = div('wb-actions');
    const notice = el('div', { class: 'wb-notice', hidden: '', role: 'status' });
    const refresh = () => { if (current()) { modelCache = null; open(name, data); } };
    const close = () => { review.close(false); items.get(name)?.focus(); sync(); };
    panel.replaceChildren(actions, content, notice); // jméno, obnovení a šířka jsou v pruhu záložek
    const dispose = [];
    if (shot) {
      const ready = () => { clearTimeout(late); seen.disconnect(); if (!shot.node.isConnected) return; const top = shot.node.scrollTop; shot.node.remove(); content.hidden = false; content.scrollTop = top; };
      const seen = new MutationObserver(() => { if (!content.querySelector(':scope > .wb-loading')) requestAnimationFrame(ready); }), late = setTimeout(ready, 2500);
      shot.node.inert = true; content.hidden = true; content.before(shot.node); shot.node.scrollTop = shot.top; seen.observe(content, { childList: true }); dispose.push(ready);
    }
    active = { name, dir, id, notice, dispose, data, refresh, content, setDevice: state => {
      if (state.on) devices.dataset.badge = state.suggestions?.length ? String(state.suggestions.length) : '•';
      else delete devices.dataset.badge;
    } };
    async function api(op, params = {}) {
      if (!current()) throw new Error('cancelled');
      const result = await bridge.project(op, { ...params, dir });
      if (!current()) throw new Error('cancelled');
      if (result?.error) throw new Error(result.error);
      return result;
    }
    async function models() {
      if (modelCache?.dir === dir && Date.now() - modelCache.at < 45000) return modelCache.data;
      const data = await api('models');
      modelCache = { dir, at: Date.now(), data };
      return data;
    }
    const add = text => {
      if (!current()) return;
      if (review.insert(text)) tell(tx('Added to your draft. Nothing sent.', 'Přidáno do zprávy. Nic se neodeslalo.'));
      else tell(tx('Open the chat composer and try again.', 'Otevři pole zprávy a zkus to znovu.'), true);
    };
    const view = { ...opts, t, dir, id, panel, actions, content, active, data, api, current, refresh, models, visual, composerText,
      cleanup: cb => dispose.push(cb), tell, report, msg, open: (n, d = {}) => open(n, d), close, add, icon, div, span, row, space, label, field,
      choose, button, mini, pill, when, empty, selectModel };
    views[name](view).catch(e => {
      if (!current() || e.message === 'cancelled') return;
      content.replaceChildren(empty(name, msg(e.message)), div('wb-center', button(t.retry, refresh, 'wb-outlined', 'reload')));
    });
    sync();
  }
  review.host({ open: name => open(name), icon: name => icon(name === 'project' ? 'terminal' : name, 15), refresh: () => active?.refresh(),
    closed: name => { for (const m of [last, shots]) for (const k of [...m.keys()]) if (k.endsWith('\0' + name)) m.delete(k); } });
  const views = Object.fromEntries(Object.entries(modules).map(([name, fn]) => [name, fn()]));
  review.editor((path, line) => open('files', { path: path.replaceAll('\\', '/'), line }));
  function sync() {
    const { dir, id } = here();
    if (pendingFolder && dir === pendingFolder) {
      pendingFolder = '';
      open('agents');
      return;
    }
    const visible = !!dir && !document.querySelector('[data-czek-settings]:not([hidden])');
    root.toggleAttribute('data-wb-rail', visible);
    rail.hidden = !visible;
    if (!visible) return;
    visual.sync();
    if (active && active.dir !== dir) { open(active.name); return; }
    if (active && active.id !== id) { active.id = id; active.onChat?.(id); }
    for (const [name, b] of items) {
      b.setAttribute('aria-pressed', String(review.active === name));
      b.hidden = name === 'history' && !id;
    }
    let busy = 0, waiting = 0;
    for (const value of activity.values()) {
      if (value === 'running') busy++;
      if (value === 'waiting') waiting++;
    }
    const agents = items.get('agents');
    if (waiting || busy) agents.dataset.badge = waiting ? '!' : String(busy);
    else delete agents.dataset.badge;
    active?.tick?.();
  }
  async function activateAgents() {
    if (here().dir) { setOpen('agents'); return; }
    const folder = await bridge.pickFolder({ title: tx('Choose a project for agents', 'Vyber projekt pro agenty') });
    if (folder && typeof folder === 'string') {
      pendingFolder = folder;
      opts.go(opts.href({ directory: folder }));
    }
  }
  window.addEventListener('czek:show-agents', activateAgents);
  window.addEventListener('czek:project-update', () => {
    active?.update?.();
    if (devices.dataset.badge && here().dir && active?.name !== 'device') {
      bridge.project('device', { dir: here().dir }).then(state => {
        if (state.on) devices.dataset.badge = state.suggestions?.length ? String(state.suggestions.length) : '•';
        else delete devices.dataset.badge;
      }).catch(() => {});
    }
  });
  window.addEventListener('keydown', e => {
    if (!e.isComposing && !e.defaultPrevented && !e.altKey && !e.shiftKey && (e.ctrlKey || e.metaKey) &&
        e.target.closest?.('[data-cw-tool="files"]') && active?.shortcut?.(e.code)) {
      e.preventDefault(); e.stopImmediatePropagation(); return;
    }
    if (e.isComposing || e.defaultPrevented || !here().dir || !e.ctrlKey || !e.altKey || e.shiftKey || e.metaKey ||
        e.getModifierState?.('AltGraph') || e.target.closest?.('.xterm,[data-czek-trust]') ||
        document.querySelector('dialog[open],[data-czek-settings],[role="dialog"]:not([hidden]):not([data-state="closed"])')) return;
    const name = keys.find(k => commands[k] === 'Ctrl Alt ' + e.key.toUpperCase());
    if (name) { e.preventDefault(); e.stopImmediatePropagation(); setOpen(name); }
  }, true);
  const beside = async chat => {
    const source = here().dir;
    if (chat.directory !== source) {
      const link = await bridge.project('beside', { dir: source, id: chat.id });
      if (link?.error || source !== here().dir) throw new Error('missing');
    }
    open('agents', { page: 'thread', job: { id: chat.id, dir: chat.directory, title: chat.title } });
  };
  return { sync, beside, open, agents: activateAgents, commands: add => {
    for (const key of keys) add(key === 'agents' ? tx('Parallel agents', 'Souběžní agenti') : t[key], () => open(key), commands[key]);
  } };
};
