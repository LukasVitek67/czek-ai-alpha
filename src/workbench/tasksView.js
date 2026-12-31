'use strict';

module.exports = function tasksPanel() {
  const drafts = new Map();
  return async function tasks(v) {
    const { el, tx, t, dir, data, api, current, active, actions, content, refresh, models, tell, msg, span, div, row, space,
      label, field, button, mini, pill, when, empty, selectModel, choose, here, go, href, load, open } = v;
    const kinds = { manual: tx('On demand', 'Ručně'), once: tx('Once', 'Jednou'), daily: tx('Daily', 'Denně'),
      weekdays: tx('Weekdays', 'Pracovní dny'), interval: tx('Interval', 'Interval') };
    const manual = tx('Run now', 'Spustit teď'), pause = tx('Pause schedule', 'Pozastavit plán');
    const enable = tx('Resume schedule', 'Obnovit plán');
    const remove = tx('Remove task', 'Odebrat úlohu');
    const create = tx('New task', 'Nová úloha');
    const stepLabel = tx('Step', 'Krok');
    const view = id => go(href({ directory: dir, id }));
    const result = await api('tasks');
    const box = div('wb-section');
    content.replaceChildren(box);
    const edit = id => open('tasks', { edit: id || 'new' });
    if (result.locked) { box.append(empty('tasks', msg('storage'))); return; }
    if (data.edit) {
      const item = result.tasks.find(t => t.id === data.edit);
      const key = dir + '\0' + data.edit;
      const draft = drafts.get(key) || (item ? { id: item.id, title: item.title, steps: [...item.steps],
        agent: item.agent, model: item.model, schedule: { ...item.schedule } } :
        { title: '', steps: [''], agent: 'plan', schedule: { kind: 'manual', time: '09:00', minutes: 60 } });
      drafts.set(key, draft);
      const choices = await models();
      const title = field(tx('Task name', 'Název úlohy'), draft.title, { maxlength: '100', 'data-wb-title': '' });
      title.oninput = () => { draft.title = title.value; };
      const steps = div('wb-steps-edit');
      function draw() {
        steps.replaceChildren();
        for (const [i, text] of draft.steps.entries()) {
          const fieldLabel = stepLabel + ' ' + (i + 1);
          const prompt = field(i === 0 ? tx('What should the agent do?', 'Co má agent udělat?') :
            tx('Continue after the previous answer', 'Pokračovat po předchozí odpovědi'), text, { rows: '3', maxlength: '10000', 'data-wb-step': i });
          prompt.oninput = () => { draft.steps[i] = prompt.value; };
          const head = row(span(fieldLabel, 'wb-muted'), space());
          if (i > 0) head.append(button('↑', () => { const [step] = draft.steps.splice(i, 1); draft.steps.splice(i - 1, 0, step); draw(); }, 'wb-mini', '', tx('Move up', 'Přesunout výš')));
          if (draft.steps.length > 1) head.append(mini('close', tx('Remove step', 'Odebrat krok'), () => { draft.steps.splice(i, 1); draw(); }));
          steps.append(head, prompt);
        }
        if (draft.steps.length < 12) {
          const more = button(tx('Add step', 'Přidat krok'), () => { draft.steps.push(''); draw(); steps.querySelector('textarea:last-of-type')?.focus(); }, 'wb-link', 'add');
          more.dataset.wbStepAdd = '';
          steps.append(more);
        }
      }
      draw();
      const timing = div('wb-stack');
      const schedule = draft.schedule;
      const type = choose(tx('Schedule', 'Plán'), Object.entries(kinds), schedule.kind, value => { schedule.kind = value; timingFields(); });
      type.dataset.wbSchedule = '';
      function timingFields() {
        timing.replaceChildren();
        if (schedule.kind === 'once') {
          const date = new Date(schedule.at || Date.now() + 3600000);
          const at = field('', new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16), { type: 'datetime-local' });
          at.oninput = () => { schedule.at = +new Date(at.value); };
          at.oninput(); timing.append(label(tx('Date and time', 'Datum a čas'), at));
        } else if (schedule.kind === 'interval') {
          const n = field('', schedule.minutes || 60, { type: 'number', min: '15', max: '10080' });
          n.oninput = () => { schedule.minutes = Number(n.value); };
          n.oninput(); timing.append(label(tx('Every (minutes)', 'Každých (minut)'), n));
        } else if (schedule.kind !== 'manual') {
          const time = field('', schedule.time || '09:00', { type: 'time' });
          time.oninput = () => { schedule.time = time.value; };
          time.oninput(); timing.append(label(tx('Local time', 'Místní čas'), time));
        }
        if (schedule.kind !== 'manual') timing.append(div('wb-hint', tx(
          'Runs while czek-ai is open. Missed runs start once on return. Your model quota and permission settings apply.',
          'Běží při otevřené aplikaci. Zmeškané běhy se spustí jednou po návratu. Platí kvóty modelu a nastavení oprávnění.')));
      }
      timingFields();
      const save = button(t.save, async () => {
        await api('task', { ...draft, action: 'save' });
        drafts.delete(key); open('tasks');
      }, 'wb-primary', 'check');
      save.dataset.wbTaskSave = '';
      box.append(row(button(t.back, () => open('tasks'), 'wb-link', 'back'), space(), el('strong', {}, item ? t.edit : create)),
        title, selectModel(choices, draft), steps, label(tx('Schedule', 'Plán'), type), timing,
        row(button(t.cancel, () => { drafts.delete(key); open('tasks'); }, 'wb-link'), space(), save));
      return;
    }
    const newTask = button(create, () => edit(), 'wb-primary', 'add');
    newTask.dataset.wbNewTask = '';
    actions.append(newTask);
    const list = div('wb-list');
    box.append(list);
    async function run(item, action) {
      const updated = await api('task', { action, id: item.id });
      if (action === 'run') load();
      draw(updated.tasks);
    }
    function draw(tasks) {
      list.replaceChildren(); newTask.hidden = !tasks.length; newTask.toggleAttribute('data-wb-new-task', !!tasks.length); // prázdný seznam má jedno tlačítko uprostřed, ne dvě
      if (!tasks.length) {
        const first = button(create, () => edit(), 'wb-primary', 'add'); first.dataset.wbNewTask = '';
        list.append(empty('workflow', tx('Run repeatable tasks', 'Opakované úlohy'),
          tx('Save a sequence of prompts. Each run gets a new chat. Steps share the chat and wait for the previous answer.',
            'Ulož si posloupnost zadání. Každý běh otevře nový chat. Další krok v něm počká na předchozí odpověď.')),
          div('wb-center', first));
        return;
      }
      for (const item of tasks) {
        const { run: job, schedule, history } = item;
        const latest = history[0];
        const header = row(el('strong', { class: 'wb-ellipsis' }, item.title), space());
        const panel = div('wb-task', header, span(item.model + ' · ' + (t[item.agent] || item.agent), 'wb-muted wb-wrap'));
        if (job) {
          header.append(pill(t.running, 'running'));
          const stop = mini('stop', t.stop, () => run(item, 'stop'));
          stop.disabled = !job.id;
          panel.append(row(span(stepLabel + ' ' + (job.step + 1) + '/' + item.steps.length), space(), stop,
            ...(job.id ? [button(t.open, () => view(job.id), 'wb-outlined', 'open')] : [])));
        } else {
          header.append(mini('edit', t.edit, () => edit(item.id)), mini('remove', remove, () => run(item, 'remove')));
          const buttons = row(span(kinds[schedule.kind], 'wb-muted'), space());
          if (schedule.kind !== 'manual' && (schedule.kind !== 'once' || item.enabled)) {
            buttons.append(mini(item.enabled ? 'pause' : 'play', item.enabled ? pause : enable, () => run(item, item.enabled ? 'pause' : 'enable')));
          }
          const start = button(manual, () => run(item, 'run'), 'wb-outlined', 'play');
          start.dataset.wbRun = item.id;
          buttons.append(start); panel.append(buttons);
        }
        if (item.next) panel.append(span(tx('Next run · ', 'Další běh · ') + when(item.next), 'wb-muted'));
        else if (schedule.kind !== 'manual' && schedule.kind !== 'once') panel.append(span(tx('Schedule paused', 'Plán pozastaven'), 'wb-muted'));
        if (latest) {
          const details = el('details', { class: 'wb-steps' }, el('summary', {}, tx('Run history', 'Historie běhů') + ' · ' + history.length));
          for (const s of history) details.append(row(pill(t[s.status], s.status), span(when(s.started), 'wb-muted'), space(),
            ...(s.id ? [mini('open', t.open, () => view(s.id))] : [])));
          panel.append(row(pill(t[latest.status], latest.status), span(when(latest.ended), 'wb-muted'), space(),
            ...(latest.id ? [mini('open', t.open, () => view(latest.id))] : [])));
          if (latest.error) panel.append(span(msg(latest.error), 'wb-error'));
          if (history.length > 1) panel.append(details);
        }
        list.append(panel);
      }
    }
    let seq = 0;
    active.update = async () => {
      const id = ++seq;
      try { const result = await api('tasks'); if (current() && id === seq) draw(result.tasks); } catch {}
    };
    draw(result.tasks);
  };
};
