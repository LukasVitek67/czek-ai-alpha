'use strict';

module.exports = function agentPanel() {
  const drafts = new Map(), replies = new Map();
  return async function agents(v) {
    const { el, tx, t, dir, data, api, current, active, actions, content, refresh, models, tell, report, msg,
      span, div, row, space, label, field, button, mini, pill, when, empty, selectModel, choose, here, go, href,
      load, activity, chats, add, open, trees } = v;
    const draft = drafts.get(dir) || { text: '', lanes: [{ agent: 'plan' }] };
    if (data.seed) {
      draft.text = [draft.text, data.seed].filter(Boolean).join('\n\n');
      delete data.seed;
    }
    drafts.set(dir, draft);
    const startLabel = tx('New run', 'Nový běh');
    const activityLabel = tx('Activity', 'Aktivita');
    const title = el('div', { class: 'wb-tabs' });
    const main = div('wb-section');
    content.replaceChildren(title, main);
    const tab = (name, text) => {
      const b = button(text, () => {
        if (name !== (data.page || 'new')) open('agents', { page: name });
      }, 'wb-tab');
      b.dataset.wbPage = name;
      b.setAttribute('aria-pressed', String(name === (data.page || 'new')));
      title.append(b);
    };
    tab('new', startLabel);
    tab('activity', activityLabel);
    if (!['compare', 'thread'].includes(data.page)) tab('connections', tx('Connections', 'Připojení'));
    if (data.page === 'compare') tab('compare', tx('Compare', 'Porovnat'));
    if (data.page === 'thread') tab('thread', tx('Side chat', 'Vedlejší chat'));
    const direct = (id, directory) => go(href({ id, directory }));
    const jump = job => direct(job.id, job.dir);
    const state = (id, detail) => activity.get(id) || detail?.state || 'idle';
    const indicator = s => pill(t[s] || s, s);
    const thread = job => open('agents', { page: 'thread', job });
    const compare = jobs => open('agents', { page: 'compare', jobs });
    const loadJobs = async () => (await api('jobs')).jobs;
    const wait = () => div('wb-loading', t.wait);
    let known = null; // model names for people; the chat itself keeps the identifier
    const nameOf = id => {
      const o = known?.options.find(m => m.id === id);
      if (!o) return String(id || '').split('/').slice(1).join('/') || String(id || '');
      const name = o.name.split(' · ')[0];
      return id.startsWith('agent-') ? name + ' · ' + o.provider : name;
    };
    if ((data.page || 'new') !== 'connections') known = await models().catch(() => null);
    if (!current()) return;
    const stop = async job => { await api('stop', { id: job.id }); load(); refresh(); };

    if (data.page === 'connections') {
      const { profiles } = await api('connections');
      const settings = button(tx('Manage models', 'Spravovat modely'), () => {
        if (window.__czekOpenSettings) window.__czekOpenSettings('keys');
        else window.__ZDARMA__.openSettings('providers');
      }, 'wb-outlined', 'open');
      main.append(row(el('strong', {}, tx('Built-in connections', 'Vestavěná připojení')), space(), settings),
        span(tx('Use czek-ai tiers or connect Codex, Claude Code, Antigravity and other providers in Settings.',
          'Použij úrovně czek-ai nebo připoj Codex, Claude Code, Antigravity a další poskytovatele v nastavení.'), 'wb-muted'),
        div('wb-label', tx('Local ACP agents', 'Místní agenti ACP')));
      for (const p of profiles) {
        const toggle = p.enabled ? 'disable' : 'enable';
        const update = async action => { await api('connection', { id: p.id, action }); refresh(); };
        main.append(div('wb-entry', div('wb-stack', el('strong', {}, p.name),
          span([p.file, ...p.models].filter(Boolean).join(' · '), 'wb-muted wb-wrap')), space(),
          button(p.enabled ? tx('Disable', 'Vypnout') : tx('Enable', 'Zapnout'), () => update(toggle), 'wb-link'),
          mini('remove', tx('Remove connection', 'Odebrat připojení'), () => update('remove'))));
      }
      const name = field(tx('Display name', 'Zobrazovaný název'), '', { maxlength: '50' });
      const args = field(tx('Arguments, one per line', 'Argumenty, každý na nový řádek'), '', { rows: '2', spellcheck: 'false' });
      const models = field(tx('Optional model IDs, one per line', 'Volitelná ID modelů, každé na nový řádek'), '', { rows: '2', spellcheck: 'false' });
      const lines = node => node.value.split('\n').map(s => s.trim()).filter(Boolean);
      const addAgent = button(tx('Choose executable…', 'Vybrat program…'), async () => {
        if (!name.value.trim()) { name.focus(); return; }
        await api('connection', { action: 'add', name: name.value.trim(), args: lines(args), models: lines(models) });
        refresh();
      }, 'wb-outlined', 'add');
      addAgent.dataset.wbConnect = '';
      main.append(name, args, models, div('wb-hint', tx(
        'Use a trusted ACP v1 program. Sign in with that program first. Leave model IDs blank for its default. Never enter credentials here. Agents use their own tools, permissions and billing.',
        'Vyber důvěryhodný program ACP v1 a přihlas se v něm předem. Bez ID se použije výchozí model. Nezadávej sem hesla ani klíče. Agent má vlastní nástroje, oprávnění i účtování.')), addAgent);
      return;
    }

    // each parallel edit leaves a folder beside the project; this is how it goes away
    const dropTree = (job, done) => {
      const b = mini('remove', tx('Delete this copy', 'Smazat tuto kopii'), async () => {
        const { kept } = await api('removeTree', { id: job.id });
        load();
        await done();
        tell(kept ? tx('Copy deleted. Its commits stay in branch ', 'Kopie smazaná. Commity zůstaly ve větvi ') + job.branch + '.' : tx('Copy deleted.', 'Kopie smazaná.'));
      });
      b.dataset.wbDrop = job.id;
      return b;
    };
    function taskRow(job, status, label) {
      const line = button('', () => thread(job), 'wb-grow wb-item', '', job.title || job.id);
      line.append(div('wb-stack', span(job.title || job.id, 'wb-ellipsis'), span(label, 'wb-muted wb-ellipsis')));
      return div('wb-entry', line, indicator(status), ...(['running', 'waiting'].includes(status)
        ? [mini('stop', t.stop, () => stop(job))] : job.base && job.dir !== dir && data.page === 'activity' ? [dropTree(job, async () => active.update?.())] : []),
        mini('open', t.open, () => jump(job)));
    }
    if (data.page === 'activity') {
      const search = field(tx('Filter by task, model or branch', 'Filtrovat podle úkolu, modelu nebo větve'), '', { type: 'search' });
      const mode = choose(activityLabel, [['all', tx('All', 'Vše')], ['running', t.running], ['attention', tx('Needs attention', 'K vyřízení')]],
        data.filter || 'all', () => draw());
      const list = div('wb-list');
      main.append(row(search, mode), list);
      const recent = await api('jobs');
      let jobs = recent.jobs;
      if (recent.previous) {
        const old = div('wb-list');
        const browse = async () => {
          const result = await api('previous');
          old.replaceChildren();
          for (const chat of result.threads) {
            const read = button(chat.title || chat.id, async () => {
              const { messages, excerpt } = await api('previous', { id: chat.id });
              const handoff = button(t.add, () => add(excerpt), 'wb-outlined', 'add');
              handoff.disabled = !excerpt;
              old.replaceChildren(row(button(t.back, browse, 'wb-link', 'back'), space(), handoff));
              for (const m of messages) {
                old.append(div('wb-bubble wb-' + m.role, row(span(m.role === 'user' ? tx('You', 'Ty') : 'Agent', 'wb-muted'),
                  space(), mini('add', t.add, () => add(m.text))), div('wb-text', m.text)));
              }
            }, 'wb-item wb-ellipsis');
            old.append(read);
          }
          if (!result.threads.length) old.append(empty('history', tx('No earlier chats', 'Žádné starší chaty')));
        };
        main.prepend(button(tx('Earlier Studio history', 'Dřívější historie Studia'), browse, 'wb-link', 'history'), old);
      }
      let previous = '';
      function draw() {
        const used = new Set(), groups = new Map();
        const matches = job => {
          const s = state(job.id);
          return (mode.value === 'all' || (mode.value === 'attention' ? ['waiting', 'error'].includes(s) : s === 'running')) &&
            v.core.contains([job.title, job.model, job.branch].filter(Boolean).join(' '), search.value);
        };
        for (const job of jobs) {
          if (!job.id || used.has(job.id)) continue;
          used.add(job.id);
          if (!matches(job)) continue;
          if (!groups.has(job.group)) groups.set(job.group, []);
          groups.get(job.group).push(job);
        }
        const rows = [];
        for (const group of groups.values()) {
          group.sort((a, b) => a.index - b.index);
          if (group.length > 1 && !group[0].workflow) rows.push(row(span(when(group[0].created), 'wb-muted'), space(),
            button(tx('Compare answers', 'Porovnat odpovědi'), () => compare(group), 'wb-link')));
          for (const job of group) rows.push(taskRow(job, state(job.id), [nameOf(job.model), job.branch].filter(Boolean).join(' · ')));
        }
        const rest = chats().filter(c => c.directory === dir && c.id && !used.has(c.id) && matches(c));
        if (rest.length) rows.push(div('wb-label', tx('Project chats', 'Chaty projektu')));
        for (const chat of rest) rows.push(taskRow({ ...chat, dir }, state(chat.id), when(chat.time?.updated)));
        if (!rows.length) rows.push(empty('agents', tx('No matching runs', 'Žádné odpovídající běhy')));
        list.replaceChildren(...rows);
      }
      active.update = async () => { try { jobs = await loadJobs(); draw(); } catch {} };
      active.tick = () => {
        const key = JSON.stringify([Array.from(activity), chats().length]);
        if (key !== previous) { previous = key; draw(); }
      };
      search.oninput = draw;
      active.tick();
      return;
    }

    if (data.page === 'compare' || data.page === 'thread') {
      const solo = data.page === 'thread';
      const jobs = solo ? [data.job] : data.jobs;
      if (!jobs?.length || !jobs[0]) { open('agents', { page: 'activity' }); return; }
      const views = new Map();
      const cards = div(solo ? 'wb-thread' : 'wb-comparison');
      function renderPart(node) {
        if (typeof node === 'string') return node;
        if (node.type === 'code') {
          const copy = mini('copy', tx('Copy code', 'Kopírovat kód'), async () => {
            try { await navigator.clipboard.writeText(node.text); tell(tx('Code copied.', 'Kód zkopírován.')); }
            catch { tell(tx('Select the code and use Ctrl+C.', 'Označ kód a stiskni Ctrl+C.'), true); }
          });
          const block = div('wb-snippet', row(span(node.lang || tx('Code', 'Kód'), 'wb-code wb-ellipsis'), space(),
            mini('add', t.add, () => add(node.text)), copy), el('pre', {}, el('code', {}, node.text)));
          if (v.visual.enabled(node.text, node.lang)) block.append(v.visual.control(() => node.text));
          return block;
        }
        if (node.type === 'inline') return el('code', { class: 'wb-inline' }, node.text);
        const kids = node.nodes?.map(renderPart) || [];
        if (node.type === 'link' && node.url?.startsWith('https://')) {
          return el('a', { href: node.url, target: '_blank', rel: 'noopener noreferrer', title: node.url }, ...kids);
        }
        if (node.type === 'heading') return el('strong', { class: 'wb-heading' }, ...kids);
        if (node.type === 'paragraph') return el('p', {}, ...kids);
        return el(['blockquote', 'strong', 'em', 'del', 'ol', 'ul', 'li'].includes(node.type) ? node.type : 'span', {}, ...kids);
      }
      const message = m => m.nodes?.length ? div('wb-markdown', ...m.nodes.map(renderPart)) : div('wb-text', m.text);
      // The request is on screen with its buttons, so the notification about it would only cover them.
      const quiet = job => {
        const folder = job.dir.split(/[\\/]/).pop();
        if (job.dir === dir) return;
        for (const note of document.querySelectorAll('[data-component="toast"]')) {
          if (note.innerText.includes(folder)) note.querySelector('[data-slot="toast-close-button"]')?.click();
        }
      };
      const render = (job, card, detail) => {
        const status = state(job.id, detail), answer = detail.messages.findLast(m => m.role === 'assistant');
        const usage = detail.usage?.some(Boolean) ? tx('Last step: ', 'Poslední krok: ') + detail.usage[0].toLocaleString() + tx(' tokens read, ', ' přečtených tokenů, ')
          + detail.usage[1].toLocaleString() + tx(' written', ' napsaných') : '';
        const model = nameOf(detail.model || job.model), many = !solo && jobs.length > 1;
        const meta = [many ? '' : model, job.branch].filter(Boolean).join(' · ');
        const head = row(el('strong', { class: 'wb-ellipsis', title: [many ? model : job.title, usage].filter(Boolean).join('\n') }, many ? model : job.title), space(),
          indicator(status), mini('open', t.open, () => jump(job)));
        const children = [head];
        if (meta) children.push(span(meta, 'wb-muted wb-wrap'));
        // permission requests can be answered here, without leaving the comparison
        const kinds = { bash: tx('Wants to run a command', 'Chce spustit příkaz'), edit: tx('Wants to change a file', 'Chce změnit soubor'),
          external_directory: tx('Wants to work outside the project', 'Chce pracovat mimo projekt'), webfetch: tx('Wants to open a page', 'Chce otevřít stránku') };
        for (const ask of detail.asks || []) {
          const decide = async reply => { await api('permit', { id: job.id, ask: ask.id, reply }); await active.update?.(); };
          const box = div('wb-ask', el('strong', {}, kinds[ask.kind] || tx('Asks for permission', 'Žádá o svolení')), el('pre', {}, ask.text + (ask.more ? '\n…' : '')),
            row(space(), button(tx('Decline', 'Zamítnout'), () => decide('reject'), 'wb-link'), ask.more ? button(t.open, () => jump(job), 'wb-outlined', 'open')
              : button(tx('Allow once', 'Povolit jednou'), () => decide('once'), 'wb-outlined', 'check')));
          box.dataset.wbAsk = ask.kind;
          children.push(box);
        }
        if (detail.asks?.length) quiet(job);
        const tools = detail.tools || [], changes = detail.changes || [];
        if (tools.length) {
          const steps = el('details', { class: 'wb-steps wb-tools' }, el('summary', {}, tx('Recent tool calls', 'Poslední volání nástrojů') + ' · ' + tools.length));
          steps.open = !!card.querySelector('.wb-tools[open]');
          for (const tool of tools) {
            const title = span(tool.title, 'wb-ellipsis wb-grow');
            title.title = tool.title;
            const elapsed = tool.ms === null ? '' : tool.ms < 1000 ? tool.ms + ' ms' : (tool.ms / 1000).toFixed(1) + ' s';
            steps.append(row(span(tool.name, 'wb-code wb-ellipsis'), title, space(), span(elapsed, 'wb-muted'), pill(t[tool.state] || tool.state)));
          }
          children.push(steps);
        }
        if (changes.length) {
          const list = el('details', { class: 'wb-steps wb-changes' }, el('summary', {}, tx('Recently changed files', 'Nedávno změněné soubory') + ' · ' + changes.length));
          list.open = !!card.querySelector('.wb-changes[open]');
          for (const item of changes) {
            const local = job.dir === dir && item.status !== 'deleted';
            const show = button(item.file, () => local ? open('files', { path: item.file }) : jump(job),
              'wb-grow wb-item wb-code wb-ellipsis', '', local ? item.file : t.open);
            list.append(row(show, span('+' + item.additions + ' −' + item.deletions, 'wb-code')));
          }
          children.push(list);
        }
        if (solo) {
          for (const m of detail.messages) {
            children.push(div('wb-bubble wb-' + m.role, span(m.role === 'user' ? tx('You', 'Ty') : 'Agent', 'wb-muted'), message(m)));
          }
        } else children.push(div('wb-answer', answer ? message(answer) : status === 'running' ? tx('Working on it, the answer will appear here.', 'Pracuje, odpověď se ukáže tady.') : tx('No response yet', 'Zatím bez odpovědi')));
        for (const child of detail.children || []) {
          children.push(taskRow({ ...child, dir: job.dir }, state(child.id, child), tx('Subagent', 'Podagent')));
        }
        const controls = row();
        if (answer) controls.append(button(t.add, () => add(answer.text), 'wb-outlined', 'add'));
        if (detail.excerpt) controls.append(button(tx('Handoff', 'Předat'), () => add(detail.excerpt), 'wb-link', '', tx('Add visible conversation to draft', 'Přidat viditelnou konverzaci do zprávy')));
        if (!solo) {
          const side = mini('agents', tx('Side chat', 'Vedlejší chat'), () => thread(job));
          side.dataset.wbSide = '';
          controls.append(side);
        }
        if (['running', 'waiting'].includes(status)) controls.append(mini('stop', t.stop, () => stop(job)));
        children.push(controls);
        if (job.base && job.dir !== dir) {
          const review = button(tx('Review worktree changes', 'Zkontrolovat změny v kopii'), () =>
            open('git', { page: 'result', job, back: data }), 'wb-outlined', 'diff');
          review.dataset.wbReview = job.id;
          const busy = ['running', 'waiting'].includes(status);
          children.push(row(review, ...(busy ? [] : [dropTree(job, async () => {
            const rest = jobs.filter(j => j !== job);
            if (rest.length) open('agents', { page: solo ? 'activity' : 'compare', jobs: rest }); else open('agents', { page: 'activity' });
          })])));
        }
        const prev = card.querySelector('.wb-answer');
        const scroll = prev?.scrollTop || 0;
        const atEnd = content.scrollHeight - content.clientHeight - content.scrollTop < 36;
        card.replaceChildren(...children);
        if (prev) card.querySelector('.wb-answer').scrollTop = scroll;
        if (solo && atEnd) content.scrollTop = content.scrollHeight;
      };
      const panels = jobs.map(job => {
        const card = div('wb-result', wait()); cards.append(card);
        let busy = false, previous = '';
        return async () => {
          if (busy || !current()) return;
          busy = true;
          try {
            const detail = await api('inspect', { id: job.id });
            views.set(job.id, detail);
            const key = JSON.stringify([detail, activity.get(job.id)]);
            if (previous !== key) { previous = key; render(job, card, detail); }
          } catch (e) {
            if (current()) card.replaceChildren(span(msg(e.message), 'wb-muted'), button(t.open, () => jump(job), 'wb-link', 'open'));
          } finally { busy = false; }
        };
      });
      if (!solo) {
        const combine = button(tx('Add all answers to draft', 'Přidat všechny odpovědi do zprávy'), () => {
          const text = jobs.map(job => {
            const answer = views.get(job.id)?.messages.findLast(m => m.role === 'assistant');
            return answer && [nameOf(job.model), job.branch, answer.text].filter(Boolean).join('\n');
          }).filter(Boolean).join('\n\n');
          if (text) add(text);
        }, 'wb-outlined', 'add');
        main.append(combine);
      }
      main.append(cards);
      const update = () => Promise.all(panels.map(fn => fn()));
      await update();
      if (!current()) return;
      if (solo) {
        const job = jobs[0], choices = await api('models', { id: job.id });
        const last = views.get(job.id);
        const selection = replies.get(job.id) || { text: '', model: job.model || last?.model, agent: job.agent || last?.agent || 'plan' };
        replies.set(job.id, selection);
        const prompt = field(tx('Message this agent', 'Zpráva pro tohoto agenta'), selection.text, { rows: '3', maxlength: '64000' });
        prompt.oninput = () => { selection.text = prompt.value; };
        const send = button(tx('Send', 'Odeslat'), async () => {
          if (!prompt.value.trim()) { prompt.focus(); return; }
          prompt.readOnly = true;
          try {
            await api('reply', { ...selection, id: job.id });
            selection.text = ''; prompt.value = ''; load(); await update();
          } finally { prompt.readOnly = false; }
        }, 'wb-primary', 'send');
        send.dataset.wbReply = '';
        prompt.onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send.click(); } };
        main.append(div('wb-reply', selectModel(choices, selection), prompt, row(span('Ctrl Enter', 'wb-muted'), space(), send)));
        content.scrollTop = content.scrollHeight;
      }
      const timer = setInterval(() => {
        if (document.hidden || !current()) return;
        if (jobs.some(j => activity.has(j.id) || !views.get(j.id) || !['done', 'error'].includes(views.get(j.id).state))) update();
      }, 3200);
      active.update = update;
      const calm = setInterval(() => { for (const job of jobs) if (current() && views.get(job.id)?.asks?.length) quiet(job); }, 700);
      v.cleanup(() => { clearInterval(timer); clearInterval(calm); });
      return;
    }

    main.append(wait());
    const [choices, repo, jobs] = await Promise.all([models(), window.__ZDARMA__.worktrees().catch(() => null), loadJobs()]);
    if (!current()) return;
    const hasGit = !!repo?.head;
    draft.isolate ??= hasGit && !!choices.isolate;
    const prompt = field(tx('What should the agents work on?', 'Na čem mají agenti pracovat?'), draft.text,
      { rows: '5', maxlength: '64000', 'data-wb-prompt': '' });
    prompt.oninput = () => { draft.text = prompt.value; };
    const append = value => {
      const text = [prompt.value, value].filter(Boolean).join('\n\n');
      if (text.length > prompt.maxLength) {
        tell(tx('Shorten the task first. Up to 64,000 characters.', 'Nejdřív zkrať zadání. Limit je 64 000 znaků.'), true);
        return;
      }
      prompt.value = text;
      prompt.oninput(); prompt.focus();
    };
    const useDraft = button(tx('Use my message', 'Vzít moji zprávu'), () => {
      const text = v.composerText();
      if (text) append(text);
      else tell(tx('Type in the chat first.', 'Nejdřív napiš zprávu v chatu.'));
    }, 'wb-link', 'add', tx('Copy text from the current chat draft', 'Přidat text rozepsané zprávy z chatu'));
    useDraft.dataset.wbUseDraft = '';
    const from = button(tx('Use this chat', 'Přidat tento chat'), async () => {
      const source = here().id;
      if (!source) return;
      const snapshot = await api('inspect', { id: source });
      if (source !== here().id) return;
      if (!snapshot.excerpt) { tell(tx('No visible messages yet.', 'Zatím bez viditelných zpráv.')); return; }
      append(snapshot.excerpt);
    }, 'wb-link', 'add');
    from.hidden = !here().id;
    active.onChat = id => { from.hidden = !id; };
    const lanes = div('wb-lanes');
    const addAgent = button(tx('Add agent', 'Přidat agenta'), () => {
      if (draft.lanes.length < 4) {
        const prev = draft.lanes.at(-1);
        draft.lanes.push({ model: prev?.model, agent: prev?.agent || 'plan' });
        draw();
      }
    }, 'wb-link', 'add');
    addAgent.dataset.wbAdd = '';
    // one lane for each program with the user's own plan (Claude Code, Codex, Antigravity), with its first model
    const mine = [...new Map(choices.options.filter(o => /^agent-(?:claude|codex|antigravity)\//.test(o.id)).reverse().map(o => [o.provider, o])).values()].reverse();
    const plans = button(tx('Compare my plans', 'Porovnat moje předplatné'), () => {
      draft.lanes = mine.map((o, i) => ({ ...(draft.lanes[i] || {}), model: o.id, agent: draft.lanes[0]?.agent || 'plan' }));
      draw();
    }, 'wb-link', 'agents', mine.map(o => o.provider).join(', ') + tx('. Each uses the limits of your plan.', '. Každý čerpá limity tvého plánu.'));
    plans.dataset.wbPlans = '';
    plans.hidden = mine.length < 2;
    const isolation = el('input', { type: 'checkbox', 'data-wb-isolate': '' });
    const base = choose(tx('Starting branch', 'Výchozí větev'), [['', 'HEAD · ' + (repo?.head || '').slice(0, 8)],
      ...(repo?.branches || []).map(b => [b.name, b.name])], draft.base || '', name => { draft.base = name; });
    const separate = div('wb-isolate', el('label', { class: 'wb-check' }, isolation, tx('Separate worktree per agent', 'Vlastní pracovní složka pro každého agenta')), base);
    const hint = span('', 'wb-muted wb-wrap');
    const start = button('', run, 'wb-primary', 'play', startLabel);
    start.dataset.wbStart = '';
    const status = div('wb-inline');
    const footer = div('wb-launch', separate, hint, status, row(space(), start));
    function sync() {
      const count = draft.lanes.length;
      const required = count > 1 && draft.lanes.some(s => s.agent !== 'plan');
      isolation.checked = hasGit && (draft.isolate || required);
      isolation.disabled = !hasGit || required;
      separate.hidden = !hasGit;
      base.hidden = !isolation.checked;
      const text = count === 1 ? tx('Start agent', 'Spustit agenta') : tx('Run in parallel', 'Spustit souběžně') + ' · ' + count;
      start.replaceChildren(v.icon('play'), text);
      start.setAttribute('aria-label', text);
      start.disabled = !!(required && !hasGit) || draft.lanes.some(s => !s.model);
      addAgent.hidden = count >= 4;
      hint.textContent = required && !hasGit ? tx('Parallel edits need a Git repository with a commit. Use Plan to compare answers here.',
        'Souběžné úpravy vyžadují Git repozitář s commitem. Pro porovnání odpovědí zvol Plán.') :
        isolation.checked ? tx('Starts at the selected commit. Uncommitted edits stay here.', 'Začíná z vybraného commitu. Neuložené změny zůstávají tady.') :
        tx('Each agent gets a chat in this folder.', 'Každý agent dostane vlastní chat v této složce.');
    }
    isolation.onchange = () => { draft.isolate = isolation.checked; sync(); };
    function draw() {
      lanes.replaceChildren();
      for (const [i, lane] of draft.lanes.entries()) {
        const remove = mini('minus', tx('Remove agent', 'Odebrat agenta'), () => { draft.lanes.splice(i, 1); draw(); });
        const controls = row(span(String(i + 1), 'wb-number'), selectModel(choices, lane, sync));
        const container = div('wb-lane', controls);
        if (draft.lanes.length > 1) {
          controls.append(remove);
          const note = field(tx('Optional focus for agent ', 'Volitelné zaměření agenta ') + (i + 1), lane.note || '', { maxlength: '4000' });
          note.oninput = () => { lane.note = note.value; };
          container.append(note);
        }
        lanes.append(container);
      }
      sync();
    }
    async function run() {
      if (!prompt.value.trim()) { prompt.focus(); return; }
      const head = base.value ? repo.branches.find(b => b.name === base.value)?.oid : repo?.head;
      const req = { text: prompt.value, lanes: draft.lanes.map(lane => ({ ...lane, note: draft.lanes.length > 1 ? (lane.note || '').trim() : '' })),
        isolate: isolation.checked, base: base.value, head };
      main.inert = true;
      status.textContent = tx('Starting agents…', 'Spouštím agenty…');
      try {
        const { results } = await api('start', req);
        const ok = results.filter(r => r.id && !r.error);
        const failed = results.filter(r => r.error);
        load();
        status.replaceChildren();
        if (failed.length) {
          for (const item of failed) {
            const line = row(span(item.index + ' · ' + msg(item.error), 'wb-error'));
            if (item.id || item.branch && item.dir !== dir) line.append(mini('open', t.open, () => jump(item)));
            status.append(line);
          }
          if (ok.length) status.append(button(activityLabel, () => open('agents', { page: 'activity' }), 'wb-link'));
          return;
        }
        draft.text = '';
        if (ok.length === 1) thread(ok[0]);
        else compare(ok);
      } catch (e) { status.textContent = ''; throw e; }
      finally { main.inert = false; }
    }
    prompt.onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); start.click(); } };
    const sourceRow = row(el('strong', {}, tx('Shared task', 'Společné zadání')), space(), useDraft, from);
    sourceRow.classList.add('wb-task-source');
    main.replaceChildren(sourceRow, prompt,
      row(el('strong', {}, t.agents), space(), plans, addAgent), lanes, footer);
    draw();
    const latest = jobs.filter(j => j.id).slice(0, 4);
    if (latest.length) {
      main.append(div('wb-label', tx('Recent runs', 'Poslední běhy')));
      for (const job of latest) main.append(taskRow(job, state(job.id), nameOf(job.model)));
    }
    if (data.focus) prompt.focus();
  };
};
