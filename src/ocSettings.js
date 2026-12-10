'use strict';
// Nastavení přes celé okno jako v Claude (uživatel 10. 12. 2026: „překopal celé nastavení … velmi podobně jako claude
// code“, klíče i zobrazení uvnitř). settingsScript() vkládá main.js do stránky OpenCode, SETTINGS_CSS je součást
// LOOK_CSS. Se stránkou mluví hlavní proces přes preload: postMessage {czekReq} → ipc 'oc:panel' → {czekRes}.
// Přepínače a akce jsou tytéž položky jako v nabídce okna (opencodeMenu), tady jen s popisem.

const TEXT = {
  cs: {
    title: 'Nastavení', back: 'Zpět do chatu', loading: 'Načítám…', failed: 'Nepovedlo se: ',
    general: 'Obecné', keys: 'Klíče a modely', agent: 'Agent', sync: 'Synchronizace', projects: 'Projekty', data: 'Data a diagnostika', about: 'O aplikaci',
    open: 'Otevřít', run: 'Spustit', save: 'Uložit', getKey: 'Získat klíč', saved: 'Klíč je uložený – vložením nového ho přepíšeš', paste: 'Vlož klíč', noKeyNeeded: 'Funguje i bez klíče',
    profileName: 'Jméno profilu', profileNameD: 'Zobrazuje se vlevo dole. Prázdné pole = jméno účtu tohoto počítače.',
    language: 'Jazyk', languageD: 'Jazyk czek-ai. Okno se po změně načte znovu.',
    providers: 'API klíče', providersD: 'Klíče zůstávají na tomto počítači (zašifrované), dokud si nezapneš synchronizaci.',
    tools: 'Modely',
    syncOn: 'Synchronizovat přes GitHub', syncOnD: 'Chaty, jejich historie a API klíče se ukládají do tvého soukromého repozitáře a na jiném počítači se z něj načtou.',
    syncKeys: 'Synchronizovat i API klíče', syncKeysD: 'Klíče budou v soukromém repozitáři čitelně. Kdo má přístup k tvému GitHubu, uvidí je.',
    syncNow: 'Synchronizovat teď', syncing: 'Synchronizuju… poprvé to může trvat i několik minut. Nastavení můžeš zavřít.', device: 'Tento počítač', deviceD: 'Podle tohoto ID agent pozná, že chat vznikl na jiném počítači.', repo: 'Repozitář', last: 'Naposledy',
    never: 'ještě neproběhla', needGh: 'Chybí přihlášený GitHub CLI. Nainstaluj ho z cli.github.com a v terminálu spusť: gh auth login',
    auto: 'Zálohovat projekty automaticky', autoD: 'Každý projekt dostane vlastní soukromý repozitář. Klíče, .env a podobné soubory se nikdy nenahrají.',
    backup: 'Zálohovat', noProjects: 'Zatím žádné projekty',
    ocSettings: 'Nastavení OpenCode', ocSettingsD: 'Motiv, písmo, zvuky a klávesové zkratky editoru.',
    quit: 'Ukončit czek-ai', version: 'Verze',
    desc: {
      'menu.wizard': 'Krok za krokem založíš bezplatné účty a vložíš klíče.', 'menu.keys': 'Vlastní poskytovatelé, sdílený kód klíčů a pokročilé volby.',
      'menu.models': 'Tierlisty a pořadí modelů.', 'menu.omni': 'Přehled směrovače modelů v prohlížeči.', 'menu.reload': 'Znovu načte seznam modelů.',
      'menu.skills': 'Dovednosti, které má agent k dispozici.',
      'menu.caveman': 'Agent odpovídá úsporně a spotřebuje méně tokenů.', 'menu.presets': 'Výběr zaměření chatu (design, backend…).',
      'menu.teacherDefault': 'Nové chaty začnou se zapnutými pravidly učitele.', 'menu.zen': 'Bezplatné modely vestavěné v OpenCode.',
      'menu.race': 'Jeden krok jde na víc modelů najednou a vyhraje nejrychlejší.', 'menu.allSkills': 'Agent uvidí i tvoje skills z Claude Code.',
      'menu.shareStats': 'Anonymní statistika modelů pro veřejný žebříček.', 'menu.fullLog': 'Zapisuje celé dotazy a odpovědi do logu.',
      'menu.claudeLook': 'Vypnutím se vrátí původní vzhled OpenCode.', 'menu.classicLayout': 'Rozvržení s levým panelem.',
    },
  },
  en: {
    title: 'Settings', back: 'Back to chat', loading: 'Loading…', failed: 'Failed: ',
    general: 'General', keys: 'Keys and models', agent: 'Agent', sync: 'Sync', projects: 'Projects', data: 'Data and diagnostics', about: 'About',
    open: 'Open', run: 'Run', save: 'Save', getKey: 'Get a key', saved: 'Key saved – paste a new one to replace it', paste: 'Paste key', noKeyNeeded: 'Works without a key',
    profileName: 'Profile name', profileNameD: 'Shown at the bottom left. Leave empty to use this computer account name.',
    language: 'Language', languageD: 'czek-ai language. The window reloads after a change.',
    providers: 'API keys', providersD: 'Keys stay on this computer (encrypted) unless you turn on sync.',
    tools: 'Models',
    syncOn: 'Sync through GitHub', syncOnD: 'Chats, their history and API keys are stored in your private repository and loaded from it on another computer.',
    syncKeys: 'Sync API keys too', syncKeysD: 'Keys are stored readable in the private repository. Anyone with access to your GitHub can see them.',
    syncNow: 'Sync now', syncing: 'Syncing… the first time can take a few minutes. You can close settings.', device: 'This computer', deviceD: 'The agent uses this ID to tell that a chat started on another computer.', repo: 'Repository', last: 'Last sync',
    never: 'not yet', needGh: 'GitHub CLI is not signed in. Install it from cli.github.com and run: gh auth login',
    auto: 'Back up projects automatically', autoD: 'Each project gets its own private repository. Keys, .env and similar files are never uploaded.',
    backup: 'Back up', noProjects: 'No projects yet',
    ocSettings: 'OpenCode settings', ocSettingsD: 'Theme, fonts, sounds and editor shortcuts.',
    quit: 'Quit czek-ai', version: 'Version',
    desc: {},
  },
};

// Běží ve stránce (serializuje se přes toString), nesmí používat nic z okolí.
function page(T) {
  if (window.__czekOpenSettings) return;
  const el = (tag, attrs, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
    e.append(...kids.filter((k) => k !== null && k !== undefined));
    return e;
  };
  let seq = 0;
  const waiting = new Map();
  window.addEventListener('message', (e) => {
    const r = e.data && e.data.czekRes;
    if (!r || !waiting.has(r.n)) return;
    waiting.get(r.n)(r.res);
    waiting.delete(r.n);
  });
  const ask = (op, arg) => new Promise((resolve) => {
    const n = ++seq;
    waiting.set(n, resolve);
    window.postMessage({ czekReq: { n, op, arg } }, location.origin);
  });

  let root = null;
  let section = 'general';
  let state = null;
  let message = '';

  const row = (title, desc, control) => el('div', { 'data-row': '' },
    el('div', { 'data-text': '' }, el('b', {}, title), desc ? el('p', {}, desc) : null), control || null);
  const button = (label, run) => {
    const b = el('button', { type: 'button', 'data-btn': '' }, label);
    b.addEventListener('click', async () => { b.disabled = true; try { await run(); } finally { b.disabled = false; } });
    return b;
  };
  const toggle = (label, on, flip) => {
    const b = el('button', { type: 'button', role: 'switch', 'aria-checked': String(!!on), 'aria-label': label, 'data-switch': '' }, el('i'));
    b.addEventListener('click', async () => { b.disabled = true; await flip(!on); });
    return b;
  };
  const act = async (op, arg) => {
    const r = await ask(op, arg);
    if (r && r.error) message = T.failed + r.error;
    else { message = (r && r.message) || ''; if (r && r.state) state = r.state; }
    draw();
  };
  // položka nabídky okna: přepínač, nebo tlačítko
  const menuRow = (key) => {
    const m = state.menu[key];
    if (!m) return null;
    const label = m.label.replace(/…$|\.\.\.$/, '');
    return row(label, T.desc[key], m.type === 'checkbox'
      ? toggle(label, m.checked, () => act('menu', key))
      : button(T.open, () => act('menu', key)));
  };

  const providerRow = (p) => {
    const input = el('input', { type: 'password', placeholder: p.hasKey ? T.saved : T.paste, 'aria-label': p.name, autocomplete: 'off', spellcheck: 'false' });
    const save = () => (input.value.trim() ? act('key', { id: p.id, key: input.value }) : null);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
    return el('div', { 'data-row': '', 'data-provider': p.id },
      el('div', { 'data-text': '' }, el('b', {}, p.name, p.hasKey ? el('span', { 'data-ok': '' }) : null), p.needsKey ? null : el('p', {}, T.noKeyNeeded)),
      el('div', { 'data-keyline': '' }, input, button(T.save, save), p.keyUrl ? button(T.getKey, () => ask('keyUrl', p.id)) : null));
  };

  const sections = {
    general: () => {
      const lang = el('select', { 'aria-label': T.language }, el('option', { value: 'cs' }, 'Čeština'), el('option', { value: 'en' }, 'English'));
      lang.value = state.lang;
      lang.addEventListener('change', () => ask('lang', lang.value));
      const name = el('input', { type: 'text', maxlength: '40', placeholder: state.profile.auto, 'aria-label': T.profileName, 'data-profile-name': '', spellcheck: 'false' });
      name.value = state.profile.custom;
      const saveName = async () => { await act('profileName', name.value); window.dispatchEvent(new Event('czek-profile')); };
      name.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveName(); });
      return [row(T.profileName, T.profileNameD, el('div', { 'data-keyline': '' }, name, button(T.save, saveName))), row(T.language, T.languageD, lang), menuRow('menu.claudeLook'), menuRow('menu.classicLayout'),
        menuRow('menu.zoomIn'), menuRow('menu.zoomOut'), menuRow('menu.zoomReset'), menuRow('menu.fullscreen'),
        row(T.ocSettings, T.ocSettingsD, button(T.open, () => { close(); document.querySelector('[data-component="sidebar-rail"] button[data-icon="settings-gear"]')?.click(); }))];
    },
    keys: () => [el('h2', {}, T.providers), el('p', { 'data-lead': '' }, T.providersD), ...state.providers.map(providerRow),
      el('h2', {}, T.tools), ...['menu.wizard', 'menu.keys', 'menu.models', 'menu.reload', 'menu.omni'].map(menuRow)],
    agent: () => ['menu.caveman', 'menu.presets', 'menu.teacherDefault', 'menu.race', 'menu.zen', 'menu.allSkills', 'menu.skills'].map(menuRow),
    sync: () => {
      const s = state.sync;
      return [
        row(T.syncOn, T.syncOnD, toggle(T.syncOn, s.enabled, (v) => act('syncSet', { enabled: v }))),
        row(T.syncKeys, T.syncKeysD, toggle(T.syncKeys, s.keys, (v) => act('syncSet', { keys: v }))),
        s.ready ? null : el('p', { 'data-warn': '' }, T.needGh),
        row(T.repo, s.repo || '—', s.enabled && !s.running ? button(T.syncNow, () => act('syncNow')) : null),
        row(T.last, s.running ? T.syncing : s.error ? T.failed + s.error : (s.at ? new Date(s.at).toLocaleString() + (s.summary ? ' · ' + s.summary : '') : T.never)),
        row(T.device, s.device.name + ' · ' + s.device.id + ' — ' + T.deviceD),
      ];
    },
    projects: () => [
      row(T.auto, T.autoD, toggle(T.auto, state.projects.auto, (v) => act('projectsAuto', v))),
      ...(state.projects.list.length ? state.projects.list.map((p) => row(p.name, p.dir + (p.status ? ' — ' + p.status : ''), button(T.backup, () => act('projectBackup', p.dir))))
        : [el('p', { 'data-lead': '' }, T.noProjects)]),
    ],
    data: () => ['menu.monitor', 'menu.fullLog', 'menu.openLogs', 'menu.selfReport', 'menu.bench', 'menu.design', 'menu.shareStats', 'menu.publicTier'].map(menuRow),
    about: () => [row(T.version, state.version), menuRow('menu.about'), menuRow('menu.reloadPage'), menuRow('menu.devtools'),
      row(T.quit, '', button(T.quit, () => ask('menu', 'menu.quit')))],
  };

  let polling = 0;
  function draw() {
    if (!root) return;
    if (state?.sync.running && !polling) polling = setTimeout(async () => {
      const r = await ask('get');
      polling = 0;
      if (r && !r.error) state = r;
      draw();
    }, 1500);
    const nav = root.querySelector('[data-nav]');
    nav.querySelectorAll('button[data-section]').forEach((b) => b.toggleAttribute('data-active', b.dataset.section === section));
    const main = root.querySelector('[data-main]');
    const scroll = main.scrollTop;
    if (!state) { main.replaceChildren(el('div', { 'data-column': '' }, el('p', { 'data-lead': '' }, message || T.loading))); return; }
    main.replaceChildren(el('div', { 'data-column': '' }, el('h1', {}, T[section]),
      message ? el('p', { 'data-warn': '', role: 'status' }, message) : null, ...sections[section]().filter(Boolean)));
    main.scrollTop = scroll;
  }

  function close() { root?.remove(); root = null; }

  async function open(which) {
    section = sections[which] ? which : 'general';
    message = '';
    if (!root) {
      const back = el('button', { type: 'button', 'data-back': '' }, '← ' + T.back);
      back.addEventListener('click', close);
      const nav = el('nav', { 'data-nav': '' }, back, el('strong', {}, T.title));
      for (const id of Object.keys(sections)) {
        const b = el('button', { type: 'button', 'data-section': id }, T[id]);
        b.addEventListener('click', () => { section = id; message = ''; draw(); root.querySelector('[data-main]').scrollTop = 0; });
        nav.append(b);
      }
      root = el('div', { 'data-czek-settings': '', role: 'dialog', 'aria-label': T.title }, nav, el('main', { 'data-main': '' }));
      // OpenCode při psaní mimo pole přeskakuje do promptu – klávesy z nastavení se ven nepouští
      root.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') close(); });
      document.body.append(root);
      root.tabIndex = -1;
      root.focus();
    }
    draw();
    const r = await ask('get');
    if (r && !r.error) state = r; else message = T.failed + ((r && r.error) || '');
    draw();
  }

  window.__czekOpenSettings = open;
}

function settingsScript(lang) {
  return `(${page.toString()})(${JSON.stringify(TEXT[lang] || TEXT.cs)});`;
}

const SETTINGS_CSS = `
[data-czek-settings] { position: fixed; inset: 0; z-index: 200; display: flex; background: var(--background-base); color: var(--text-base); font-size: 14px; line-height: 20px; outline: none; -webkit-app-region: no-drag; }
[data-czek-settings] [data-nav] { display: flex; flex-direction: column; gap: 2px; flex: 0 0 248px; padding: 16px 12px; overflow-y: auto; border-right: 1px solid var(--v2-border-border-muted); }
[data-czek-settings] [data-nav] strong { padding: 16px 10px 8px; color: var(--text-strong); font-size: 16px; }
[data-czek-settings] [data-nav] button { padding: 7px 10px; border: 0; border-radius: 8px; background: transparent; color: var(--text-base); text-align: left; cursor: pointer; }
[data-czek-settings] [data-nav] button:hover, [data-czek-settings] [data-nav] button[data-active] { background: var(--surface-base-hover); color: var(--text-strong); }
[data-czek-settings] [data-back] { color: var(--text-weak) !important; }
[data-czek-settings] [data-main] { flex: 1; min-width: 0; overflow-y: auto; }
[data-czek-settings] [data-column] { max-width: 760px; margin: 0 auto; padding: 40px 32px 64px; }
[data-czek-settings] h1 { margin: 0 0 16px; color: var(--text-strong); font-size: 22px; line-height: 28px; font-weight: 600; }
[data-czek-settings] h2 { margin: 32px 0 4px; color: var(--text-strong); font-size: 15px; font-weight: 600; }
[data-czek-settings] [data-lead] { margin: 0 0 8px; color: var(--text-weak); }
[data-czek-settings] [data-warn] { margin: 8px 0; padding: 10px 12px; border: 1px solid #d97757; border-radius: 8px; color: var(--text-strong); }
[data-czek-settings] [data-row] { display: flex; align-items: center; justify-content: space-between; gap: 24px; padding: 14px 0; border-bottom: 1px solid var(--v2-border-border-muted); }
[data-czek-settings] [data-text] { min-width: 0; }
[data-czek-settings] [data-text] b { color: var(--text-strong); font-weight: 500; }
[data-czek-settings] [data-text] p { margin: 2px 0 0; color: var(--text-weak); font-size: 13px; overflow-wrap: anywhere; }
[data-czek-settings] [data-ok] { display: inline-block; width: 7px; height: 7px; margin-left: 8px; border-radius: 50%; background: #5fae6e; }
[data-czek-settings] [data-btn], [data-czek-settings] select, [data-czek-settings] input { height: 32px; padding: 0 12px; border: 1px solid var(--v2-border-border-base); border-radius: 8px; background: transparent; color: var(--text-strong); font: inherit; font-size: 13px; }
[data-czek-settings] [data-btn] { flex-shrink: 0; cursor: pointer; }
[data-czek-settings] [data-btn]:hover { background: var(--surface-base-hover); }
[data-czek-settings] [data-btn]:disabled { opacity: 0.5; cursor: default; }
[data-czek-settings] select option { background: var(--background-base); }
[data-czek-settings] [data-keyline] { display: flex; gap: 8px; flex: 0 1 460px; justify-content: flex-end; }
[data-czek-settings] [data-keyline] input { flex: 1; min-width: 0; }
[data-czek-settings] [data-switch] { position: relative; flex: 0 0 36px; width: 36px; height: 20px; padding: 0; border: 0; border-radius: 10px; background: var(--czek-switch-off, #6b6962); cursor: pointer; }
[data-czek-settings] [data-switch] i { position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: #fff; transition: transform 0.15s; }
[data-czek-settings] [data-switch][aria-checked="true"] { background: #d97757; }
[data-czek-settings] [data-switch][aria-checked="true"] i { transform: translateX(16px); }
[data-czek-settings] button:focus-visible, [data-czek-settings] input:focus-visible, [data-czek-settings] select:focus-visible { outline: 2px solid #d97757; outline-offset: 2px; }
@media (max-width: 760px) { [data-czek-settings] [data-nav] { flex-basis: 170px; } [data-czek-settings] [data-row] { flex-wrap: wrap; } }
@media (prefers-reduced-motion: reduce) { [data-czek-settings] [data-switch] i { transition: none; } }
`;

module.exports = { SETTINGS_CSS, settingsScript };
