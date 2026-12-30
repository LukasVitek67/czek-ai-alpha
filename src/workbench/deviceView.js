'use strict';

module.exports = function devicePanel() {
  return async function device(v) {
    const { el, tx, t, api, current, active, actions, content, refresh, span, div, row, space,
      label, field, button, mini, pill, when, add, empty, choose, here, tell } = v;
    const box = div('wb-section');
    content.replaceChildren(box);
    const help = () => el('details', { class: 'wb-steps' }, el('summary', {}, tx('Use on another device', 'Použití na jiném zařízení')),
      div('wb-hint', tx(
        'Use a private SSH connection to this computer. Forward the displayed port to the same port on 127.0.0.1 on the other device. Open the link once there. Keep the tab open. The link cannot be reused after pairing.',
        'Připoj se k tomuto počítači soukromým SSH tunelem. Uvedený port přesměruj na stejný port na 127.0.0.1 na druhém zařízení. Tam odkaz jednou otevři. Nech kartu otevřenou. Po spárování už odkaz nepůjde použít.')));
    let busy = false, previous = '', url = '';
    function render(state) {
      if (!current()) return;
      active.setDevice(state);
      if (state.url) url = state.url;
      if (!state.on || state.paired) url = '';
      const key = JSON.stringify([state.on, state.id, state.expires, !!url, state.paired, state.suggestions, here().id]);
      if (previous === key) return;
      previous = key;
      box.replaceChildren(); actions.replaceChildren();
      if (!state.on) {
        if (!here().id) {
          box.append(empty('device', tx('Choose a chat to share', 'Vyber chat ke sdílení'),
            tx('Only the selected conversation can be shared.', 'Sdílet lze pouze vybranou konverzaci.')), help());
          return;
        }
        const duration = choose(tx('Duration', 'Doba přístupu'), [['15', '15 min'], ['60', '1 h'], ['240', '4 h']], '15');
        const create = button(tx('Create one-time link', 'Vytvořit jednorázový odkaz'), async () => {
          render(await api('share', { action: 'start', id: here().id, minutes: +duration.value }));
        }, 'wb-primary', 'device');
        create.dataset.wbShare = '';
        box.append(el('strong', {}, tx('One chat, one viewer', 'Jeden chat, jeden čtenář')),
          span(tx('The viewer sees the last 12 visible messages and new replies. Check for private details before sharing.',
            'Čtenář uvidí posledních 12 viditelných zpráv a nové odpovědi. Před sdílením zkontroluj citlivé údaje.')),
          span(tx('Suggestions wait for your review here. The viewer cannot start an agent, use the terminal or browse files.',
            'Návrhy tady počkají na tvoji kontrolu. Čtenář nemůže spouštět agenty, používat terminál ani procházet soubory.'), 'wb-muted'),
          label(tx('Duration', 'Doba přístupu'), duration), create, help());
        return;
      }
      const close = button(tx('Revoke access', 'Ukončit přístup'), async () => render(await api('share', { action: 'stop' })), 'wb-outlined', 'stop');
      actions.append(close);
      if (state.elsewhere) {
        box.append(empty('device', tx('Sharing a different project', 'Sdílíš jiný projekt'),
          tx('End that session before sharing another chat.', 'Pro sdílení dalšího chatu nejdřív ukonči předchozí přístup.')));
        return;
      }
      box.append(row(el('strong', { class: 'wb-ellipsis' }, state.title), space(),
        pill(state.paired ? tx('Connected', 'Připojeno') : tx('Waiting', 'Čeká'), state.paired ? 'done' : 'running')),
        span(tx('Expires · ', 'Platí do · ') + when(state.expires), 'wb-muted'));
      if (!state.paired) {
        if (url) {
          const input = field(tx('One-time link', 'Jednorázový odkaz'), url, { readonly: '', spellcheck: 'false' });
          input.onclick = () => input.select();
          const copy = mini('copy', tx('Copy link', 'Kopírovat odkaz'), async () => {
            try { await navigator.clipboard.writeText(url); tell(tx('Link copied.', 'Odkaz zkopírován.')); }
            catch { input.select(); tell(tx('Press Ctrl+C to copy.', 'Zkopíruj pomocí Ctrl+C.')); }
          });
          box.append(row(input, copy));
        } else box.append(button(tx('Show link', 'Ukázat odkaz'), async () => render(await api('share', { action: 'reveal' })), 'wb-link'));
        box.append(span('127.0.0.1:' + state.port, 'wb-code'), help());
      }
      const suggestions = state.suggestions || [];
      if (state.paired && !suggestions.length) box.append(empty('inbox', tx('No suggestions yet', 'Zatím žádné návrhy')));
      if (suggestions.length) box.append(div('wb-label', tx('Suggested drafts', 'Navržené zprávy')));
      for (const s of suggestions) {
        const insert = button(t.add, () => add(s.text), 'wb-outlined', 'add');
        const dismiss = button(tx('Dismiss', 'Skrýt'), async () => render(await api('share', { action: 'consume', key: s.key })), 'wb-link');
        insert.disabled = here().id !== state.id;
        const item = div('wb-task', div('wb-text', s.text), row(insert, dismiss));
        if (insert.disabled) item.append(button(t.open, () => v.go(v.href({ id: state.id, directory: v.dir })), 'wb-link', 'open'));
        box.append(item);
      }
    }
    const update = async () => {
      if (busy || !current()) return;
      busy = true;
      try { render(await api('device')); } finally { busy = false; }
    };
    await update();
    if (!current()) return;
    active.onChat = active.update = () => update().catch(() => {});
    const timer = setInterval(active.update, 5000);
    v.cleanup(() => { clearInterval(timer); url = ''; });
  };
};
