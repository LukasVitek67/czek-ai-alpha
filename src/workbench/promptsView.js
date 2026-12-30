'use strict';

module.exports = function promptPanel() {
  const drafts = new Map();
  return async function prompts(v) {
    const { el, tx, t, dir, api, current, active, actions, content, refresh, open, span, div, row, space, label, field,
      button, mini, when, add, empty, tell, msg, data, here, core } = v;
    const library = await api('prompts');
    const box = div('wb-section');
    content.replaceChildren(box);
    const initial = v.composerText;
    if (library.locked) { box.append(empty('prompts', msg('storage'))); return; }
    const edit = (id, text) => open('prompts', { id: id || 'new', text });
    if (data.id) {
      const item = library.items.find(p => p.id === data.id);
      const key = dir + '\0' + data.id;
      const d = drafts.get(key) || (item ? { ...item } : { text: data.text || '', title: '', shared: false });
      drafts.set(key, d);
      const title = field(tx('Optional name', 'Volitelný název'), d.title, { maxlength: '95' });
      const prompt = field(tx('Prompt text', 'Text zadání'), d.text, { rows: '9', maxlength: '40000', 'data-wb-snippet': '' });
      title.oninput = () => { d.title = title.value; };
      prompt.oninput = () => { d.text = prompt.value; };
      const shared = el('input', { type: 'checkbox' }); shared.checked = !!d.shared;
      shared.onchange = () => { d.shared = shared.checked; };
      const save = button(t.save, async () => {
        if (!d.text.trim()) { prompt.focus(); return; }
        await api('prompt', { id: item?.id, text: d.text, title: d.title, shared: d.shared, action: 'save' });
        drafts.delete(key); open('prompts');
      }, 'wb-primary', 'check');
      save.dataset.wbStore = '';
      box.append(row(button(t.back, () => open('prompts'), 'wb-link', 'back'), space(), el('strong', {}, t.prompts)),
        title, prompt, el('label', { class: 'wb-check' }, shared, tx('Available in all projects', 'Dostupné ve všech projektech')),
        span(tx('Only the text is saved. Attachments and the original draft stay in chat.',
          'Ukládá se pouze text. Přílohy i původní zpráva zůstávají v chatu.'), 'wb-muted'),
        row(button(t.cancel, () => { drafts.delete(key); open('prompts'); }, 'wb-link'), space(), save));
      prompt.focus();
      prompt.onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save.click(); } };
      return;
    }
    const saveDraft = button(tx('Save draft', 'Uložit koncept'), () => {
      const text = initial();
      if (!text) { tell(tx('Type in the chat first.', 'Nejdřív napiš zprávu v chatu.')); return; }
      if (text.length > 40000) { tell(tx('Save up to 40,000 characters.', 'Ulož nejvýše 40 000 znaků.'), true); return; }
      edit(null, text);
    }, 'wb-outlined', 'prompts');
    saveDraft.dataset.wbStash = '';
    actions.append(button(t.new, () => edit(null, ''), 'wb-primary', 'add'));
    const search = field(tx('Search saved prompts', 'Hledat v uložených zadáních'), '', { type: 'search' });
    const stack = div('wb-list');
    box.append(row(search, saveDraft), stack);
    const draw = () => {
      const items = library.items.filter(item => core.contains(item.title + ' ' + item.text, search.value));
      stack.replaceChildren();
      if (!items.length) stack.append(empty('prompts', search.value ? tx('No matches', 'Nic nenalezeno') :
        tx('Save text to reuse later', 'Ulož text pro pozdější použití'),
        search.value ? '' : tx('Add a saved prompt to any draft, or use it as the starting point for a parallel run.',
          'Uložené zadání můžeš přidat do zprávy nebo s ním spustit souběžné agenty.')));
      for (const item of items) {
        const remove = mini('remove', tx('Remove', 'Odebrat'), async () => {
          await api('prompt', { action: 'remove', id: item.id }); refresh();
        });
        const insert = button(t.add, () => add(item.text), 'wb-outlined', 'add');
        insert.dataset.wbInsert = '';
        const run = button(t.agents, () => open('agents', { seed: item.text }), 'wb-link', 'agents');
        const preview = el('details', { class: 'wb-steps' }, el('summary', {}, tx('Read prompt', 'Přečíst zadání')),
          div('wb-text', item.text));
        stack.append(div('wb-task', row(el('strong', { class: 'wb-ellipsis' }, item.title), space(),
          mini('edit', t.edit, () => edit(item.id)), remove), span([item.shared && tx('All projects', 'Všechny projekty'), when(item.updated)].filter(Boolean).join(' · '), 'wb-muted'),
          preview, row(insert, run)));
      }
    };
    search.oninput = draw;
    draw();
  };
};
