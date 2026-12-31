'use strict';
// Průvodce nastavením přes celé okno a připomínka nad polem zprávy (stav: src/setup.js, akce: src/panelMain.js).
// Otevře se sám při prvním spuštění. Dokud nejsou všechny kroky hotové, je nad polem zprávy řádek, že appka neběží naplno; skrýt jde
// jen do dalšího spuštění. Běží ve stránce (serializuje se přes toString), nesmí používat nic z okolí.
function page(en) {
  if (window.__czekOpenSetup) return;
  const L = (a, b) => (en ? a : b);
  const el = (tag, attrs, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v === true ? '' : v); e.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false)); return e; };
  let seq = 0; const waiting = new Map();
  window.addEventListener('message', (e) => { const r = e.data && e.data.czekRes; if (r && waiting.has(r.n)) { waiting.get(r.n)(r.res); waiting.delete(r.n); } });
  const ask = (op, arg) => new Promise((ok) => { const n = 'setup-' + ++seq; waiting.set(n, ok); window.postMessage({ czekReq: { n, op, arg } }, location.origin); });
  // Hned po načtení stránky nemusí být preload připravený přenášet dotazy (zpráva se ztratí) a hlavní proces může mít plno → ptát se znovu
  const sure = async (op, tries = 40) => { for (let i = 0; i < tries; i++) { const r = await Promise.race([ask(op), new Promise((ok) => setTimeout(ok, 1500 + i * 250, null))]); if (r && !r.error) return r; if (r) await new Promise((ok) => setTimeout(ok, 700)); } return null; };
  const btn = (label, run, attrs) => { const b = el('button', { type: 'button', 'data-btn': true, ...attrs }, label); b.addEventListener('click', async () => { b.disabled = true; try { await run(); } finally { b.disabled = false; } }); return b; };
  const toggle = (label, on, flip) => { const b = el('button', { type: 'button', role: 'switch', 'aria-checked': String(!!on), 'aria-label': label, 'data-switch': true }, el('i')); b.addEventListener('click', async () => { b.disabled = true; await flip(!on); }); return b; };

  const NAME = { look: L('Language and look', 'Jazyk a vzhled'), keys: L('Free models', 'Modely zdarma'), plans: L('Your subscriptions', 'Tvoje předplatné'), agent: L('How the agent works', 'Jak má agent pracovat'), sync: L('Backup', 'Záloha'), test: L('Try it out', 'Zkouška') };
  const SHORT = { look: L('language and look', 'jazyk a vzhled'), keys: L('keys for free models', 'klíče k modelům zdarma'), plans: L('subscriptions', 'předplatné'), agent: L('agent permissions', 'oprávnění agenta'), sync: L('backup', 'zálohu'), test: L('a trial question', 'zkoušku') };
  let info = null, state = null, accounts = null, programs = null, root = null, at = null, openKey = null, note = null, smoke = null, timer = 0, navSeq = 0;
  const step = (id) => info.steps.find((s) => s.id === id), index = () => info.steps.findIndex((s) => s.id === at);
  const reload = async (first) => { const [i, s] = await Promise.all(first ? [sure('setup'), sure('get')] : [ask('setup'), ask('get')]); if (i && !i.error) info = i; if (s && !s.error) state = s; };

  // ---------------------------------------------------------------- kroky
  const choice = (name, list, value, pick) => el('div', { role: 'radiogroup', 'aria-label': name, 'data-choice': true }, list.map(([v, title, text]) => {
    const b = el('button', { type: 'button', role: 'radio', 'aria-checked': String(v === value) }, el('b', {}, title), text ? el('span', {}, text) : null);
    b.addEventListener('click', () => pick(v)); return b;
  }));
  const act = async (op, arg) => { const seq = navSeq, stepAt = at; const r = await ask(op, arg); const msg = r && (r.error || r.message) ? { bad: !!r.error, text: r.error || r.message } : null; await reload(); if (navSeq !== seq || at !== stepAt) return r; note = msg; draw(); return r; };

  const PAGES = {
    look: () => ({
      lead: L('You can change everything here later in Settings.', 'Všechno jde kdykoli změnit v Nastavení.'),
      body: [
        el('h2', {}, L('Language', 'Jazyk')), choice(L('Language', 'Jazyk'), [['cs', 'Čeština'], ['en', 'English']], info.lang, (v) => { if (v !== info.lang) ask('lang', v); }),
        el('h2', {}, L('Look', 'Vzhled')), choice(L('Look', 'Vzhled'), [['dark', L('Dark', 'Tmavý')], ['light', L('Light', 'Světlý')], ['system', L('Same as Windows', 'Podle Windows')]], localStorage.getItem('opencode-color-scheme') || 'system', (v) => {
          // OpenCode drží motiv v úložišti stránky a změní ho hned po události storage; hlavní proces přebarví ostatní okna
          localStorage.setItem('opencode-color-scheme', v); window.dispatchEvent(new StorageEvent('storage', { key: 'opencode-color-scheme', newValue: v })); act('colorScheme', v);
        }),
      ],
      next: ['confirm', L('Continue', 'Pokračovat')],
    }),
    keys: () => {
      const need = Math.max(0, info.enough - info.keyCount);
      if (openKey === null) openKey = info.keys.find((k) => !k.has)?.id || '';
      return {
        lead: L(`Each key is free and takes 1 to 3 minutes. With at least ${info.enough}, another service takes over when one runs out of its daily limit.`, `Každý klíč je zdarma a zabere 1 až 3 minuty. Když máš aspoň ${info.enough}, po vyčerpání denního limitu jedné služby převezme práci další.`),
        body: [
          el('p', { 'data-meter': true, role: 'status' }, ...Array.from({ length: info.enough }, (_, i) => el('i', { 'data-on': i < info.keyCount })), el('span', {}, need ? L(`${info.keyCount} of ${info.enough} keys`, `${info.keyCount} z ${info.enough} klíčů`) : L(`${info.keyCount} keys, that is enough. More keys mean longer limits.`, `Klíčů: ${info.keyCount}, to stačí. S dalšími vydrží limity déle.`))),
          el('div', { 'data-keys': true }, info.keys.map(keyCard)),
        ],
        next: need ? null : ['go', L('Continue', 'Pokračovat')],
      };
    },
    plans: () => {
      const list = accounts?.list || [], progs = programs?.list || [], on = list.some((a) => a.connected) || progs.some((a) => a.on);
      const prog = (a) => el('div', { 'data-item': true, 'data-agent': a.id }, el('div', {}, el('b', {}, a.who && a.who !== a.name ? a.who + ' · ' + a.name : a.name), el('p', {}, a.job?.kind === 'install' ? L('Installing the official program…', 'Instaluji oficiální program…') : a.waiting ? L('Finish signing in in your browser.', 'Dokonči přihlášení v prohlížeči.') : a.state === 'in' ? a.plan + ' · ' + a.models.slice(0, 3).join(', ') : a.state === 'missing' ? L(`Not on this computer yet · ${a.plans}`, `V počítači zatím není · ${a.plans}`) : a.state === 'api' ? L('Set to paid API, sign in with your plan', 'Nastavený na placené API, přihlas se plánem') : a.plans)),
        a.job ? btn(L('Cancel', 'Zrušit'), () => loadPrograms('agentCancel', a.id)) : a.state === 'in' ? toggle(a.name, a.on, () => loadPrograms(a.on ? 'agentOff' : 'agentOn', a.id)) : a.state === 'missing' ? btn(L('Install and sign in', 'Nainstalovat a přihlásit'), () => loadPrograms('agentInstall', a.id)) : btn(L('Sign in', 'Přihlásit'), () => loadPrograms('agentLogin', a.id)));
      return {
        lead: L('Do you pay for one of these? Switch it on and pick it right in the chat. It uses the limits of your plan, not the paid API. You sign in on the service\'s own page.', 'Platíš si něco z toho? Zapni to a vybereš si to přímo v chatu. Čerpá limity tvého plánu, ne placené API. Přihlášení proběhne na stránce služby.'),
        body: [el('div', { 'data-list': true }, progs.length ? progs.map(prog) : el('p', { 'data-dim': true }, L('Loading…', 'Načítám…'))), el('h2', {}, L('Models signed in through OpenCode', 'Modely přihlášené přes OpenCode')), ...(!accounts ? [el('p', { 'data-dim': true }, L('Loading…', 'Načítám…'))] : !list.length ? [el('p', { 'data-dim': true }, L('Sign-in is available once the chat is running.', 'Přihlášení půjde, jakmile poběží chat.')), btn(L('Try again', 'Zkusit znovu'), loadAccounts)]
          : [el('div', { 'data-list': true }, list.map((a) => el('div', { 'data-item': true }, el('div', {}, el('b', {}, a.name), el('p', {}, a.waiting ? a.waiting.text || L('Finish signing in in your browser.', 'Dokonči přihlášení v prohlížeči.') : a.error ? L('Sign-in failed: ', 'Přihlášení se nepovedlo: ') + a.error : a.plan[en ? 1 : 0] + ' · ' + a.show)),
            a.connected ? el('span', { 'data-good': true }, L('Signed in', 'Přihlášeno')) : a.waiting ? btn(L('Cancel', 'Zrušit'), () => loadAccounts('accountCancel')) : btn(L('Sign in', 'Přihlásit'), () => loadAccounts('accountLogin', a.id)))))])],
        next: ['confirm', on ? L('Continue', 'Pokračovat') : L('I have none, continue', 'Nic z toho nemám, pokračovat')],
      };
    },
    agent: () => {
      const m = state.menu, free = !!m['menu.bypass']?.checked;
      const line = (key, title, text) => (m[key] ? el('div', { 'data-item': true }, el('div', {}, el('b', {}, title), el('p', {}, text)), toggle(title, m[key].checked, () => act('menu', key))) : null);
      return {
        lead: L('The agent edits files and runs commands in your project folder.', 'Agent upravuje soubory a spouští příkazy ve složce projektu.'),
        body: [
          el('h2', {}, L('Before a change', 'Před změnou')), choice(L('Permissions', 'Oprávnění'), [['ask', L('Ask me', 'Zeptat se mě'), L('You approve edits and commands. Good for the start.', 'Úpravy a příkazy schvaluješ. Dobré na začátek.')], ['free', L('Work without asking', 'Pracovat bez ptaní'), L('Faster, but the agent may also change something you did not want.', 'Rychlejší, ale agent může změnit i něco, co nechceš.')]], free ? 'free' : 'ask', (v) => { if ((v === 'free') !== free) act('menu', 'menu.bypass'); }),
          el('h2', {}, L('What it may use', 'Co smí používat')),
          el('div', { 'data-list': true }, line('menu.presets', L('Ready-made plans', 'Hotové postupy'), L('For a website, a game or a bug fix the agent starts with a proven plan.', 'Na web, hru nebo opravu chyby začne agent s ověřeným plánem.')), line('menu.zen', L('Free models from OpenCode', 'Volné modely od OpenCode'), L('Fast models without a key. They share one limit.', 'Rychlé modely bez klíče. Mají společný limit.')), line('menu.caveman', L('Short answers', 'Stručné odpovědi'), L('Saves tokens, so limits last longer.', 'Šetří tokeny, limity vydrží déle.')), line('menu.allSkills', L('Skills from Claude Code', 'Dovednosti z Claude Code'), L('For those who already have their own on this computer.', 'Pro ty, kdo už v tomhle počítači vlastní mají.'))),
        ],
        next: ['confirm', L('Continue', 'Pokračovat')],
      };
    },
    sync: () => {
      const s = state.sync, ready = s.ready !== false;
      return {
        lead: L('Chats and keys can be stored in your own private GitHub repository. On another computer you then continue where you left off.', 'Chaty a klíče se můžou ukládat do tvého soukromého repozitáře na GitHubu. Na jiném počítači pak pokračuješ tam, kde jsi skončil.'),
        body: [
          el('div', { 'data-list': true },
            el('div', { 'data-item': true }, el('div', {}, el('b', {}, L('Back up chats', 'Zálohovat chaty')), el('p', {}, s.error ? L('Failed: ', 'Nepovedlo se: ') + s.error : s.repo || L('A private repository is created for you.', 'Soukromý repozitář se založí sám.'))), toggle(L('Back up chats', 'Zálohovat chaty'), s.enabled, (v) => act('syncSet', { enabled: v }))),
            el('div', { 'data-item': true }, el('div', {}, el('b', {}, L('Back up keys too', 'Zálohovat i klíče')), el('p', {}, L('They are readable for anyone with access to your GitHub.', 'Přečte je každý, kdo má přístup k tvému GitHubu.'))), toggle(L('Back up keys too', 'Zálohovat i klíče'), s.keys, (v) => act('syncSet', { keys: v }))),
            el('div', { 'data-item': true }, el('div', {}, el('b', {}, L('Back up projects', 'Zálohovat projekty')), el('p', {}, L('Each project gets its own private repository.', 'Každý projekt dostane vlastní soukromý repozitář.'))), toggle(L('Back up projects', 'Zálohovat projekty'), state.projects.auto, (v) => act('projectsAuto', v)))),
          ready ? null : el('p', { 'data-hint': true }, L('First install GitHub CLI from cli.github.com and run: gh auth login', 'Nejdřív nainstaluj GitHub CLI z cli.github.com a spusť: gh auth login')),
        ],
        next: ['confirm', s.enabled ? L('Continue', 'Pokračovat') : L('Keep everything on this computer', 'Nechat vše jen v tomto počítači')],
      };
    },
    test: () => ({
      lead: L('The app sends one short question the same way the agent works.', 'Appka pošle jeden krátký dotaz stejnou cestou, jakou pracuje agent.'),
      body: [
        el('div', { 'data-try': true }, btn(smoke?.busy ? L('Waiting for an answer…', 'Čekám na odpověď…') : smoke ? L('Try again', 'Zkusit znovu') : L('Try the app', 'Vyzkoušet appku'), runTest, { 'data-main': !step('test').done, ...(smoke?.busy ? { disabled: true } : {}) }),
          el('p', { role: 'status', ...(smoke && !smoke.busy ? { [smoke.ok ? 'data-good' : 'data-bad']: true } : {}) }, smoke?.busy ? L('It can take up to a minute and a half.', 'Může to trvat až minutu a půl.') : smoke ? smoke.text : step('test').done ? L('Already tried, it works.', 'Už vyzkoušeno, funguje.') : '')),
      ],
      next: step('test').done ? ['go', info.finished || info.steps.every((s) => s.done || s.id === 'test') ? L('Finish', 'Dokončit') : L('Continue', 'Pokračovat')] : null,
    }),
    done: () => ({
      title: L('Everything is set', 'Všechno je nastavené'),
      lead: L('Start with one of these, or write your own.', 'Začni jedním z těchhle zadání, nebo napiš vlastní.'),
      body: [el('div', { 'data-ideas': true }, [
        [L('Website', 'Web'), L('Make a website for a small café with a menu, opening hours and a map', 'Udělej web pro malou kavárnu s nabídkou, otevírací dobou a mapou')],
        [L('Game', 'Hra'), L('Make a 3D maze game for the browser with a timer', 'Udělej do prohlížeče 3D bludiště na čas')],
        [L('Fix', 'Oprava'), L('Run the tests in this project, find what fails and fix it', 'Spusť testy v tomhle projektu, najdi, co padá, a oprav to')],
        [L('Explain', 'Vysvětlení'), L('Explain how this project works and where to start', 'Vysvětli mi, jak tenhle projekt funguje a kde začít')],
      ].map(([a, b]) => btn([el('b', {}, a), el('span', {}, b)], () => { close(); type(b); }, { 'data-btn': null, 'data-idea': true })))],
      next: ['close', L('Go to chat', 'Přejít do chatu')],
    }),
  };

  function keyCard(k) {
    const open = openKey === k.id, head = el('button', { type: 'button', 'aria-expanded': String(open), 'data-keyhead': k.id }, el('span', { 'data-dot': k.has ? (k.test && !k.test.good && !k.test.busy ? 'bad' : 'ok') : '' }), el('b', { 'data-kn': true }, k.name), el('span', {}, k.has ? (k.test?.text || L('Key saved', 'Klíč uložený')) : k.short), el('i', { 'aria-hidden': 'true' }));
    head.addEventListener('click', () => { openKey = open ? '' : k.id; draw(); if (!open) root.querySelector(`[data-keyhead="${k.id}"]`)?.focus(); });
    if (!open) return el('section', { 'data-key': k.id }, head);
    const input = el('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: k.has ? L('Paste a new key to replace it', 'Vlož nový klíč, když ho chceš vyměnit') : L('Paste the copied key here', 'Sem vlož zkopírovaný klíč'), 'aria-label': L('Key for ', 'Klíč pro ') + k.name });
    const say = el('p', { role: 'status', hidden: !k.test, ...(k.test && !k.test.good && !k.test.busy ? { 'data-bad': true } : {}) }, k.test?.text || '');
    const save = async () => {
      if (!input.value.trim()) { input.focus(); return; }
      say.hidden = false; say.removeAttribute('data-bad'); say.textContent = L('Saving and testing the key…', 'Ukládám a zkouším klíč…');
      const r = await ask('key', { id: k.id, key: input.value });
      if (r?.error) { const box = say.isConnected ? say : root?.querySelector('[data-keybody] [role="status"]') || say; box.hidden = false; box.textContent = r.error; box.setAttribute('data-bad', ''); return; }
      const t = await ask('keyTest', r?.keyFor || k.id); input.value = '';
      await reload(); const good = !t?.test || t.test.good || t.test.kind === 'limit';
      note = r?.message ? { text: r.message } : null; openKey = good ? info.keys.find((x) => !x.has)?.id || '' : r?.keyFor || k.id; draw();
      root?.querySelector(good ? '[data-key] input' : '[data-key] input')?.focus();
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
    return el('section', { 'data-key': k.id, 'data-open': true }, head, el('div', { 'data-keybody': true },
      el('p', {}, k.why), k.adult ? el('p', { 'data-hint': true }, k.adult) : null,
      el('ol', {}, k.how.map((x) => el('li', {}, x))),
      el('div', { 'data-line': true }, btn(L('Open the page', 'Otevřít stránku'), () => ask('keyUrl', k.id)), input, btn(L('Save and check', 'Uložit a ověřit'), save, { 'data-main': true })), say));
  }
  let progTimer = 0;
  async function loadPrograms(op = 'agents', arg) { const r = await ask(op, arg); if (r?.list) programs = r; clearTimeout(progTimer); if (root && at === 'plans' && programs?.list.some((a) => a.job)) progTimer = setTimeout(() => loadPrograms(), 2500); if (at === 'plans') draw(); }
  async function loadAccounts(op = 'accounts', arg) { const r = await ask(op, arg); accounts = r && r.list ? r : { list: accounts?.list || [], error: r?.error }; clearTimeout(timer); if (root && at === 'plans' && accounts.list.some((a) => a.waiting)) timer = setTimeout(() => loadAccounts(), 2500); await reload(); if (at === 'plans') draw(); }
  async function runTest() { smoke = { busy: true }; draw(); const r = await ask('setupTest'); smoke = { ok: !!r?.ok, text: r?.text || r?.error || '' }; await reload(); if (at === 'test') draw(); }
  function type(text) {
    let n = 0; const go = () => { const p = document.querySelector('[data-component="prompt-input"], form [contenteditable=true]'); if (!p) { if (++n < 20) setTimeout(go, 200); return; } p.focus(); if (!p.textContent.trim()) document.execCommand('insertText', false, text); }; go();
  }

  // ---------------------------------------------------------------- okno
  const go = (id) => { navSeq++; at = id; note = null; openKey = null; ask('setupAt', id); if (id === 'plans') { if (!accounts) loadAccounts(); if (!programs) loadPrograms(); } draw(); const m = root.querySelector('[data-sg-main]'); m.scrollTop = 0; m.querySelector('h1')?.focus({ preventScroll: true }); };
  /** Další nedokončený krok za tímhle, jinak první nedokončený, jinak konec. */
  const after = () => { const i = index(), rest = [...info.steps.slice(i + 1), ...info.steps.slice(0, i)]; return rest.find((s) => !s.done)?.id || 'done'; };
  const onward = () => go(info.finished ? 'done' : info.steps[index() + 1]?.id || after());
  async function next(kind) { if (kind === 'close') return close(); if (kind === 'confirm') { await ask('setupDone', at); await reload(); } onward(); }
  function draw() {
    if (!root || !info || !state) return;
    const p = PAGES[at](), had = document.activeElement, key = had?.getAttribute?.('data-keyhead'), rail = root.querySelector('[data-sg-steps]'), main = root.querySelector('[data-sg-main]'), top = main.scrollTop;
    root.querySelector('[data-sg-count]').textContent = info.finished ? L('All done', 'Všechno hotové') : L(`${info.done} of ${info.total} done`, `Hotovo ${info.done} z ${info.total}`);
    rail.replaceChildren(...info.steps.map((s, i) => { const b = el('button', { type: 'button', 'data-step': s.id, 'data-done': s.done, 'aria-current': s.id === at ? 'step' : null }, el('i', { 'aria-hidden': 'true' }, s.done ? '' : String(i + 1)), el('span', {}, NAME[s.id])); if (s.done) b.setAttribute('aria-label', NAME[s.id] + L(', done', ', hotovo')); b.addEventListener('click', () => go(s.id)); return el('li', {}, b); }));
    const i = index(), back = i > 0 || at === 'done' ? btn(L('Back', 'Zpět'), () => go(at === 'done' ? info.steps.at(-1).id : info.steps[i - 1].id)) : null;
    main.replaceChildren(el('div', { 'data-sg-col': true }, el('h1', { tabindex: '-1' }, p.title || NAME[at]), el('p', { 'data-lead': true }, p.lead), note ? el('p', { 'data-note': true, role: 'status', 'data-bad': note.bad }, note.text) : null, ...p.body.filter(Boolean)));
    root.querySelector('[data-sg-foot]').replaceChildren(...[back, el('span'), p.next ? btn(p.next[1], () => next(p.next[0]), { 'data-main': true, 'data-sg-next': true }) : btn(L('Skip for now', 'Teď přeskočit'), onward, { 'data-sg-skip': true })].filter(Boolean));
    main.scrollTop = top; if (key) root.querySelector(`[data-keyhead="${key}"]`)?.focus({ preventScroll: true });
  }
  function close() { navSeq++; clearTimeout(timer); root?.remove(); root = null; at = null; accounts = null; programs = null; clearTimeout(progTimer); smoke = null; ask('setupAt', null); ask('settingsOpen', false); document.documentElement.removeAttribute('data-czek-over'); refresh(); document.querySelector('form [contenteditable=true]')?.focus(); }
  let opening = false;
  async function open(id) {
    if (root || opening) return;
    opening = true; await reload(true); opening = false; if (root || !info || !state) return;
    const later = btn(info.finished ? L('Close', 'Zavřít') : L('Finish later', 'Dokončit později'), close, { 'data-sg-later': true });
    root = el('div', { 'data-czek-setup': true, role: 'dialog', 'aria-modal': 'true', 'aria-label': L('Set up czek-ai', 'Nastavení czek-ai') },
      el('nav', { 'aria-label': L('Steps', 'Kroky') }, el('strong', {}, L('Set up czek-ai', 'Nastavení czek-ai')), el('p', { 'data-sg-count': true }), el('ol', { 'data-sg-steps': true }), later),
      el('main', {}, el('div', { 'data-sg-main': true }), el('footer', { 'data-sg-foot': true })));
    root.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') close(); });
    document.body.append(root); bar?.remove(); bar = null; ask('settingsOpen', true); document.documentElement.setAttribute('data-czek-over', '');
    go(info.steps.some((s) => s.id === id) || id === 'done' ? id : info.steps.find((s) => !s.done)?.id || 'look');
  }
  // OpenCode si po načtení modelů bere kurzor do pole zprávy; vložený klíč by skončil v chatu
  document.addEventListener('focusin', (e) => { if (root?.isConnected && !root.contains(e.target) && !e.target.closest?.('dialog, [data-czek-br]')) (root.querySelector('h1') || root).focus({ preventScroll: true }); });

  // ---------------------------------------------------------------- připomínka nad polem zprávy
  let bar = null, muted = false; // zavřená křížkem zůstane pryč, i když pak dorazí starší odpověď o stavu
  const boxOf = () => (document.querySelector('[data-component="prompt-input"], [aria-label="Prompt"]') || document.querySelector('form [contenteditable="true"]'))?.closest('form')?.parentElement || null;
  function place() {
    if (root || muted || !info?.remind) { bar?.remove(); bar = null; return; }
    const box = boxOf(); if (!box) return;
    const missing = info.steps.filter((s) => !s.done).map((s) => SHORT[s.id]), key = missing.join();
    if (!bar || bar.dataset.key !== key) {
      const old = bar; bar = el('div', { 'data-czek-remind': true, role: 'status', 'data-key': key },
        el('span', { 'data-pips': true, 'aria-hidden': 'true' }, info.steps.map((s) => el('i', { 'data-on': s.done }))),
        el('p', {}, el('b', {}, L('You are not using czek-ai to the full.', 'Nevyužíváš czek-ai naplno.')), ' ', L('Still to set up: ', 'Zbývá nastavit: ') + missing.join(', ') + '.'),
        btn(L('Finish setup', 'Dokončit nastavení'), () => open(), { 'data-remind-go': true }),
        btn('×', async () => { muted = true; place(); await ask('setupLater'); }, { 'data-remind-hide': true, title: L('Hide until the next start', 'Skrýt do dalšího spuštění'), 'aria-label': L('Hide until the next start', 'Skrýt do dalšího spuštění') }));
      old?.remove();
    }
    const above = (s) => { const e = document.querySelector(s); return e?.parentElement === box.parentElement ? e : null; }; // fronta a výsledek práce zůstávají blíž u pole (pořadí v src/ocQueue.js)
    const target = above('[data-czek-plan]') || above('[data-czek-workspace="queue"]') || above('[data-component="session-followup-dock"]') || above('[data-czek-result]') || box;
    if (bar.nextElementSibling !== target) target.before(bar);
  }
  let asked = 0; // platí jen poslední vyžádaná odpověď
  async function refresh() { const n = ++asked, r = await ask('setup'); if (n === asked && r && !r.error) info = r; place(); return info; }
  setInterval(() => { if (!document.hidden) place(); }, 700); setInterval(() => { if (!document.hidden && !root) refresh(); }, 30000);
  window.__czekOpenSetup = open; window.__czekSetupRefresh = refresh;
  sure('setup').then((r) => { if (r) info = r; place(); if (r?.at) open(r.at); else if (r?.auto) { const t0 = Date.now(), w = () => { if (boxOf() || Date.now() - t0 > 20000) { ask('setupSeen'); open(); } else setTimeout(w, 400); }; w(); } });
}
const setupScript = (lang) => `(${page.toString()})(${lang === 'en'});`;

const SETUP_CSS = `
[data-czek-setup] { position: fixed; inset: 0; z-index: 210; display: flex; background: var(--background-base); color: var(--text-base); font-size: 14px; line-height: 20px; -webkit-app-region: no-drag; app-region: no-drag; }
body:has(> [data-czek-setup]) { --czek-br-z: 211; }
[data-czek-setup] [hidden] { display: none !important; }
[data-czek-setup] nav { display: flex; flex-direction: column; flex: 0 0 264px; padding: 34px 14px 16px; border-right: 1px solid var(--v2-border-border-muted); background: var(--v2-background-bg-deep); }
[data-czek-setup] nav strong { padding: 0 10px; color: var(--text-strong); font-size: 17px; line-height: 24px; font-weight: 650; letter-spacing: -.01em; }
[data-czek-setup] [data-sg-count] { margin: 2px 0 18px; padding: 0 10px; color: var(--text-weak); font-size: 13px; font-variant-numeric: tabular-nums; }
[data-czek-setup] [data-sg-steps] { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; }
[data-czek-setup] [data-step] { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 40px; padding: 6px 10px; border: 0; border-radius: 6px; background: transparent; color: var(--text-base); font: inherit; text-align: left; cursor: pointer; }
[data-czek-setup] [data-step]:hover { background: var(--surface-base-hover); }
[data-czek-setup] [data-step][aria-current] { background: var(--surface-base-active); color: var(--text-strong); font-weight: 600; }
[data-czek-setup] [data-step] i { box-sizing: border-box; display: grid; flex: none; place-items: center; width: 22px; height: 22px; border: 1.5px solid var(--border-strong-base); border-radius: 5px; color: var(--text-weak); font-size: 12px; font-style: normal; font-weight: 600; font-variant-numeric: tabular-nums; }
[data-czek-setup] [data-step][data-done] i { border-color: var(--czek-accent-strong); background: var(--czek-accent-strong); }
[data-czek-setup] [data-step][data-done] i::before { content: ''; width: 9px; height: 4px; margin-top: -3px; border: solid var(--czek-on-accent, #1b1c1e); border-width: 0 0 2px 2px; transform: rotate(-45deg); }
[data-czek-setup] [data-step] span { flex: 1; min-width: 0; }
[data-czek-setup] [data-sg-later] { margin-top: auto; }
[data-czek-setup] main { display: flex; flex-direction: column; flex: 1; min-width: 0; margin-top: var(--czek-tools-top, 40px); }
[data-czek-setup] [data-sg-main] { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-gutter: stable both-edges; scrollbar-width: thin; scrollbar-color: var(--border-strong-base) transparent; }
[data-czek-setup] :is([data-sg-col], [data-sg-foot]) { box-sizing: border-box; width: 100%; max-width: 704px; margin: 0 auto; padding: 8px 32px 32px; }
[data-czek-setup] [data-sg-foot] { display: flex; align-items: center; gap: 10px; width: calc(100% - 64px); max-width: 640px; padding: 14px 0 20px; border-top: 1px solid var(--v2-border-border-muted); }
[data-czek-setup] [data-sg-foot] span { flex: 1; }
[data-czek-setup] h1 { margin: 0 0 8px; color: var(--text-strong); font-size: 26px; line-height: 32px; font-weight: 650; letter-spacing: -.015em; outline: none; }
[data-czek-setup] h2 { margin: 28px 0 10px; color: var(--text-strong); font-size: 14px; line-height: 20px; font-weight: 600; }
[data-czek-setup] p { margin: 0; }
[data-czek-setup] [data-lead] { max-width: 62ch; margin-bottom: 24px; color: var(--text-weak); }
[data-czek-setup] :is([data-dim], [data-item] p, [data-choice] span, [data-keybody], [data-idea] span) { color: var(--text-weak); font-size: 13px; line-height: 19px; }
[data-czek-setup] [data-good] { color: var(--icon-success-base, #5fae6e); font-size: 13px; }
[data-czek-setup] [data-bad] { color: var(--text-on-critical-base, #d5544a); }
[data-czek-setup] :is([data-hint], [data-note]) { margin: 10px 0; padding: 10px 12px; border: 1px solid var(--v2-border-border-base); border-radius: 6px; color: var(--text-base); font-size: 13px; line-height: 19px; }
[data-czek-setup] :is([data-btn], input) { height: 34px; padding: 0 14px; border: 1px solid var(--v2-border-border-base); border-radius: 6px; background: transparent; color: var(--text-strong); font: inherit; font-size: 13px; white-space: nowrap; }
[data-czek-setup] input { flex: 1; min-width: 150px; background: var(--surface-base); }
[data-czek-setup] input::placeholder { color: var(--text-weak); }
[data-czek-setup] [data-btn] { flex: none; cursor: pointer; }
[data-czek-setup] [data-btn]:hover { background: var(--surface-base-hover); }
[data-czek-setup] [data-btn][data-main] { border-color: var(--czek-accent-strong); background: var(--czek-accent-strong); color: var(--czek-on-accent, #1b1c1e); font-weight: 600; }
[data-czek-setup] [data-btn][data-main]:hover { background: var(--czek-accent-hover); }
[data-czek-setup] [data-btn]:disabled { opacity: .55; cursor: default; }
[data-czek-setup] :is(button, input):focus-visible { outline: 2px solid var(--czek-accent); outline-offset: 2px; }
[data-czek-setup] [data-choice] { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 8px; }
[data-czek-setup] [data-choice] button { display: flex; flex-direction: column; justify-content: flex-start; min-height: 44px; padding: 11px 14px; border: 1px solid var(--v2-border-border-base); border-radius: 6px; background: transparent; color: var(--text-base); font: inherit; text-align: left; cursor: pointer; }
[data-czek-setup] [data-choice] button:hover { background: var(--surface-base-hover); }
[data-czek-setup] [data-choice] b { display: block; color: var(--text-strong); font-weight: 500; }
[data-czek-setup] [data-choice] span { display: block; margin-top: 2px; }
[data-czek-setup] [data-choice] button[aria-checked="true"] { border-color: var(--czek-accent-strong); box-shadow: inset 0 0 0 1px var(--czek-accent-strong); }
[data-czek-setup] [data-item] { display: flex; align-items: center; justify-content: space-between; gap: 24px; min-height: 60px; padding: 10px 0; border-bottom: 1px solid var(--v2-border-border-muted); }
[data-czek-setup] [data-item] > div { min-width: 0; }
[data-czek-setup] [data-item] b { color: var(--text-strong); font-weight: 500; }
[data-czek-setup] [data-switch] { position: relative; flex: 0 0 36px; width: 36px; height: 20px; padding: 0; border: 0; border-radius: 10px; background: var(--czek-switch-off, #6a6e74); cursor: pointer; }
[data-czek-setup] [data-switch] i { position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: #fff; transition: transform .15s; }
[data-czek-setup] [data-switch][aria-checked="true"] { background: var(--czek-accent-strong); }
[data-czek-setup] [data-switch][aria-checked="true"] i { background: var(--czek-on-accent, #1b1c1e); transform: translateX(16px); }
[data-czek-setup] [data-meter] { display: flex; align-items: center; gap: 4px; margin-bottom: 14px; color: var(--text-base); font-size: 13px; font-variant-numeric: tabular-nums; }
[data-czek-setup] [data-meter] i { width: 28px; height: 8px; border-radius: 2px; background: var(--surface-base-active); }
[data-czek-setup] [data-meter] i[data-on] { background: var(--czek-accent-strong); }
[data-czek-setup] [data-meter] span { margin-left: 8px; }
[data-czek-setup] [data-keys] { border-top: 1px solid var(--v2-border-border-muted); }
[data-czek-setup] [data-key] { border-bottom: 1px solid var(--v2-border-border-muted); }
[data-czek-setup] [data-keyhead] { display: grid; grid-template-columns: 8px minmax(110px, auto) minmax(0, 1fr) 10px; align-items: center; gap: 12px; width: 100%; min-height: 48px; padding: 8px 4px; border: 0; border-radius: 6px; background: transparent; color: var(--text-weak); font: inherit; font-size: 13px; text-align: left; cursor: pointer; }
[data-czek-setup] [data-keyhead]:hover b { text-decoration: underline; text-underline-offset: 3px; }
[data-czek-setup] [data-keyhead] b { color: var(--text-strong); font-size: 14px; font-weight: 500; }
[data-czek-setup] [data-keyhead] b:where([data-kn]) + span { overflow: hidden; text-align: right; text-overflow: ellipsis; white-space: nowrap; }
[data-czek-setup] [data-dot] { width: 8px; height: 8px; border-radius: 50%; background: var(--surface-base-active); }
[data-czek-setup] [data-dot="ok"] { background: var(--icon-success-base, #5fae6e); }
[data-czek-setup] [data-dot="bad"] { background: var(--icon-critical-base, #d5544a); }
[data-czek-setup] [data-keyhead] > i { width: 7px; height: 7px; margin-top: -4px; border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(45deg); }
[data-czek-setup] [data-open] [data-keyhead] > i { margin-top: 4px; transform: rotate(-135deg); }
[data-czek-setup] [data-keybody] { padding: 0 4px 18px 24px; }
[data-czek-setup] [data-keybody] > p:first-child { max-width: 62ch; }
[data-czek-setup] [data-keybody] ol { margin: 10px 0 14px; padding-left: 20px; list-style: decimal; color: var(--text-base); }
[data-czek-setup] [data-keybody] li { margin: 3px 0; }
[data-czek-setup] [data-line] { display: flex; flex-wrap: wrap; gap: 8px; }
[data-czek-setup] [data-keybody] [role="status"] { margin-top: 10px; color: var(--text-strong); }
[data-czek-setup] [data-keybody] [role="status"][data-bad] { color: var(--text-on-critical-base, #d5544a); }
[data-czek-setup] [data-try] { display: flex; align-items: center; flex-wrap: wrap; gap: 14px; }
[data-czek-setup] [data-ideas] { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
[data-czek-setup] [data-idea] { display: flex; flex-direction: column; justify-content: flex-start; padding: 14px; border: 1px solid var(--v2-border-border-base); border-radius: 6px; background: transparent; color: var(--text-base); font: inherit; text-align: left; cursor: pointer; }
[data-czek-setup] [data-idea]:hover { background: var(--surface-base-hover); }
[data-czek-setup] [data-idea] b { display: block; margin-bottom: 2px; color: var(--text-strong); font-weight: 600; }
[data-czek-remind] { display: flex; align-items: center; gap: 12px; margin: 0 2px 8px; padding: 8px 8px 8px 14px; border: 1px solid var(--czek-accent-strong); border-radius: 8px; background: var(--background-base); color: var(--text-base); font-size: 13px; line-height: 18px; container-type: inline-size; }
[data-czek-remind] p { flex: 1; min-width: 0; margin: 0; }
[data-czek-remind] b { color: var(--text-strong); font-weight: 600; }
[data-czek-remind] [data-pips] { display: grid; flex: none; grid-template-columns: repeat(3, 8px); gap: 2px; }
[data-czek-remind] [data-pips] i { width: 8px; height: 8px; border-radius: 1.5px; background: var(--surface-base-active); }
[data-czek-remind] [data-pips] i[data-on] { background: var(--czek-accent-strong); }
[data-czek-remind] button { flex: none; height: 30px; padding: 0 12px; border: 0; border-radius: 6px; background: transparent; color: var(--text-base); font: inherit; cursor: pointer; }
[data-czek-remind] button:hover { background: var(--surface-base-hover); color: var(--text-strong); }
[data-czek-remind] [data-remind-go] { background: var(--czek-accent-strong); color: var(--czek-on-accent, #1b1c1e); font-weight: 600; }
[data-czek-remind] [data-remind-go]:hover { background: var(--czek-accent-hover); color: var(--czek-on-accent, #1b1c1e); }
[data-czek-remind] [data-remind-hide] { width: 30px; padding: 0; font-size: 16px; }
[data-czek-remind] button:focus-visible { outline: 2px solid var(--czek-accent); outline-offset: 2px; }
@media (max-width: 760px) {
  [data-czek-setup] { flex-direction: column; }
  [data-czek-setup] nav { flex: 0 0 auto; margin-top: var(--czek-tools-top, 40px); padding: 10px 14px; border-right: 0; border-bottom: 1px solid var(--v2-border-border-muted); }
  [data-czek-setup] nav strong { display: none; }
  [data-czek-setup] [data-sg-count] { margin: 0 0 8px; }
  [data-czek-setup] [data-sg-steps] { grid-auto-flow: column; justify-content: start; }
  [data-czek-setup] [data-step] span { display: none; }
  [data-czek-setup] [data-sg-later] { position: absolute; top: calc(var(--czek-tools-top, 40px) + 8px); right: 14px; }
  [data-czek-setup] main { margin-top: 0; }
  [data-czek-setup] [data-sg-col] { padding-top: 20px; }
  [data-czek-setup] :is([data-choice], [data-ideas]) { grid-auto-flow: row; grid-template-columns: minmax(0, 1fr); }
  [data-czek-remind] { flex-wrap: wrap; } [data-czek-remind] p { flex: 1 1 200px; }
}
@media (prefers-reduced-motion: reduce) { [data-czek-setup] [data-switch] i { transition: none; } }
`;
module.exports = { setupScript, SETUP_CSS };
