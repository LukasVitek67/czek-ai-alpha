'use strict';
// Nastavení přes celé okno jako v Claude (uživatel 10. 12. 2026: „překopal celé nastavení … velmi podobně jako claude
// code“, klíče i zobrazení uvnitř). settingsScript() vkládá main.js do stránky OpenCode, SETTINGS_CSS je součást
// LOOK_CSS. Se stránkou mluví hlavní proces přes preload: postMessage {czekReq} → ipc 'oc:panel' → {czekRes}.
// Přepínače a akce jsou tytéž položky jako v nabídce okna (opencodeMenu), tady jen s popisem.

const TEXT = {
  cs: {
    title: 'Nastavení', back: 'Zpět do chatu', loading: 'Načítám…', failed: 'Nepovedlo se: ',
    localai: 'Lokální AI', usage: 'Využití', general: 'Obecné', keys: 'Klíče a modely', agent: 'Agent', webai: 'Web AI', sync: 'Záloha a synchronizace', projects: 'Projekty', search: 'Hledat v nastavení', found: 'Výsledky', nothing: 'Nic takového tu není. Zkus jiné slovo.', data: 'Data a diagnostika', about: 'O aplikaci',
    open: 'Otevřít', run: 'Spustit', save: 'Uložit', getKey: 'Získat klíč', saved: 'Klíč je uložený – vložením nového ho přepíšeš', paste: 'Vlož klíč', noKeyNeeded: 'Funguje i bez klíče',
    profileName: 'Jméno profilu', profileNameD: 'Zobrazuje se vlevo dole. Prázdné pole = jméno účtu tohoto počítače.',
    theme: 'Motiv', themeD: 'Platí pro celou appku.', themes: { system: 'Podle Windows', dark: 'Tmavý', light: 'Světlý' },
    language: 'Jazyk', languageD: 'Jazyk czek-ai. Okno se po změně načte znovu.',
    providers: 'API klíče', providersD: 'Klíče zůstávají na tomto počítači (zašifrované), dokud si nezapneš synchronizaci.',
    tools: 'Modely',
    syncOn: 'Synchronizovat přes GitHub', syncOnD: 'Chaty, jejich historie a API klíče se ukládají do tvého soukromého repozitáře a na jiném počítači se z něj načtou.',
    syncKeys: 'Synchronizovat i API klíče', syncKeysD: 'Klíče budou v soukromém repozitáři čitelně. Kdo má přístup k tvému GitHubu, uvidí je.',
    syncNow: 'Synchronizovat teď', syncing: 'Synchronizuju… poprvé to může trvat i několik minut. Nastavení můžeš zavřít.', device: 'Tento počítač', deviceD: 'Podle tohoto ID agent pozná, že chat vznikl na jiném počítači.', repo: 'Repozitář', last: 'Naposledy',
    never: 'ještě neproběhla', needGh: 'Chybí přihlášený GitHub CLI. Nainstaluj ho z cli.github.com a v terminálu spusť: gh auth login',
    auto: 'Zálohovat projekty automaticky', autoD: 'Každý projekt dostane vlastní soukromý repozitář. Klíče, .env a podobné soubory se nikdy nenahrají.',
    backup: 'Zálohovat', noProjects: 'Zatím žádné projekty',
    ocSettings: 'Nastavení OpenCode', ocSettingsD: 'Písmo, zvuky a klávesové zkratky editoru.',
    quit: 'Ukončit czek-ai', version: 'Verze',
    webaiLead: 'Czek-ai předá prompt zdarma chatu na webu (cizí služba) a počká na celou odpověď. Silný model na webu je „mozek“, agent v okně je „ruce“.',
    webaiWarn: 'Text zprávy odejde cizí službě. Může to být proti jejím podmínkám a účet ti může omezit. Přihlašuješ se sám v panelu Prohlížeč, appka CAPTCHA neobchází.',
    webaiOn: 'Web AI zapnuto',
    webaiOnD: 'Potom zapni konkrétní službu níže. Projeví se po restartu appky.',
    webaiSvcOff: 'vypnuto',
    webaiNoState: 'zatím neověřeno (žádný dotaz)',
    webaiLogin: 'Přihlásit',
    webaiTry: 'Vyzkoušet',
    webaiSt: { ok: 'odpovídá', limit: 'denní limit – pauza do obnovení', 'stale-selectors': 'výběry zastaraly – změna vzhledu webu', 'login-required': 'vyžaduje přihlášení (panel Prohlížeč)', captcha: 'vyžaduje člověka (CAPTCHA)', timeout: 'timeout – odpověď nedorazila', error: 'chyba', 'blocked-secret': 'prompt zablokován před odesláním (obsahoval tajemství)' },
    desc: {
      'menu.wizard': 'Jazyk, modely zdarma, předplatné, oprávnění, záloha a zkouška.', 'menu.keys': 'Vlastní poskytovatelé, sdílený kód klíčů a pokročilé volby.', 'menu.models': 'Tierlisty a pořadí modelů.',
      'menu.omni': 'Přehled směrovače modelů v prohlížeči.', 'menu.reload': 'Znovu načte seznam modelů.', 'menu.skills': 'Dovednosti, které má agent k dispozici.',
      'menu.bypass': 'Nové žádosti o oprávnění ve všech chatech se automaticky schválí. Výslovné zákazy zůstávají.', 'menu.caveman': 'Agent odpovídá úsporně a spotřebuje méně tokenů.', 'menu.ongoing': 'Po zadání jako „vylepšuj dál“ agent sám pokračuje dalšími koly, nejvýš 3 hodiny. Každé kolo ubírá z limitu. Zastavíš ho tlačítkem Stop.', 'menu.claudeRules': 'Tvůj soubor .claude/CLAUDE.md jde s každým krokem agenta. Vypnutím ušetříš tokeny, pravidla projektu platí dál.',
      'menu.presets': 'Na úvodní obrazovce vybereš zaměření (web, hra, oprava chyby…) a agent začne s hotovým postupem.', 'menu.teacherDefault': 'Nové chaty začnou se zapnutými pravidly učitele.', 'menu.zen': 'Bezplatné modely vestavěné v OpenCode.',
      'menu.race': 'Vyšší šance na rychlou odpověď, ale víc spotřebovaných dotazů.', 'menu.allSkills': 'Agent uvidí i tvoje dovednosti z Claude Code. Každý krok pak stojí víc tokenů.', 'menu.shareStats': 'Jen které modely odpověděly a jak rychle. Žádné zprávy, soubory ani klíče.',
      'menu.publicTier': 'Jak modely fungují ostatním.', 'menu.fullLog': 'Zapisuje celé dotazy a odpovědi do složky na tomto počítači. Pomůže najít chybu.', 'menu.logAll': 'Zapisuje každý klik, dotaz, volání nástroje, síťový provoz a co je vidět na obrazovce. Zůstává v tomto počítači 7 dní, nejvýš 5 GB. Klíče a hesla se nezapisují, obsah chatů a souborů ano.', 'menu.openLogs': 'Soubory, které pošleš, když něco nefunguje.',
      'menu.monitor': 'Co právě běží, které modely odpovídají a co selhalo.', 'menu.selfReport': 'Souhrn z posledních dní: jak dlouho se čekalo a proč.', 'menu.bench': 'Zjistí, které modely teď odpovídají. Ubere z denních limitů.',
      'menu.background': 'Agent dokončí práci i se zavřeným oknem. Appku najdeš u hodin, ukončíš ji pravým tlačítkem na ikoně.', 'menu.startup': 'Spustí se bez okna a čeká u hodin. První otevření je pak hned.',
      'menu.design': 'Kreslicí plátno vedle chatu.', 'menu.claudeLook': 'Vypnutím se vrátí původní vzhled OpenCode.', 'menu.classicLayout': 'Rozvržení s levým panelem.',
    },
  },
  en: {
    title: 'Settings', back: 'Back to chat', loading: 'Loading…', failed: 'Failed: ',
    localai: 'Local AI', usage: 'Usage', general: 'General', keys: 'Keys and models', agent: 'Agent', webai: 'Web AI', sync: 'Backup and sync', projects: 'Projects', search: 'Search settings', found: 'Results', nothing: 'Nothing like that here. Try another word.', data: 'Data and diagnostics', about: 'About',
    open: 'Open', run: 'Run', save: 'Save', getKey: 'Get a key', saved: 'Key saved – paste a new one to replace it', paste: 'Paste key', noKeyNeeded: 'Works without a key',
    profileName: 'Profile name', profileNameD: 'Shown at the bottom left. Leave empty to use this computer account name.',
    theme: 'Theme', themeD: 'Applies to the whole app.', themes: { system: 'Same as Windows', dark: 'Dark', light: 'Light' },
    language: 'Language', languageD: 'czek-ai language. The window reloads after a change.',
    providers: 'API keys', providersD: 'Keys stay on this computer (encrypted) unless you turn on sync.',
    tools: 'Models',
    syncOn: 'Sync through GitHub', syncOnD: 'Chats, their history and API keys are stored in your private repository and loaded from it on another computer.',
    syncKeys: 'Sync API keys too', syncKeysD: 'Keys are stored readable in the private repository. Anyone with access to your GitHub can see them.',
    syncNow: 'Sync now', syncing: 'Syncing… the first time can take a few minutes. You can close settings.', device: 'This computer', deviceD: 'The agent uses this ID to tell that a chat started on another computer.', repo: 'Repository', last: 'Last sync',
    never: 'not yet', needGh: 'GitHub CLI is not signed in. Install it from cli.github.com and run: gh auth login',
    auto: 'Back up projects automatically', autoD: 'Each project gets its own private repository. Keys, .env and similar files are never uploaded.',
    backup: 'Back up', noProjects: 'No projects yet',
    ocSettings: 'OpenCode settings', ocSettingsD: 'Fonts, sounds and editor shortcuts.',
    quit: 'Quit czek-ai', version: 'Version',
    webaiLead: 'czek-ai hands the prompt to a free web chat (a third-party service) and waits for the complete answer. The strong web model is the brain, the agent in the window is the hands.',
    webaiWarn: 'The text of your message goes to a third-party service. It may be against its terms and it can limit your account. You sign in yourself in the Browser panel; the app does not bypass CAPTCHA.',
    webaiOn: 'Web AI enabled',
    webaiOnD: 'Then turn on a service below. Takes effect after the app restarts.',
    webaiSvcOff: 'off',
    webaiNoState: 'not verified yet (no request yet)',
    webaiLogin: 'Log in', webaiTry: 'Try',
    webaiSt: { ok: 'responding', limit: 'daily limit – paused until reset', 'stale-selectors': 'selectors outdated – site changed', 'login-required': 'login required (Browser panel)', captcha: 'needs a human (CAPTCHA)', timeout: 'timeout – no answer arrived', error: 'error', 'blocked-secret': 'prompt blocked before sending (contained a secret)' },
    desc: {
      'menu.wizard': 'Language, free models, subscriptions, permissions, backup and a test.', 'menu.keys': 'Custom providers, the shared key code and advanced options.', 'menu.models': 'Tier lists and model order.',
      'menu.omni': 'The model router overview in your browser.', 'menu.reload': 'Loads the model list again.', 'menu.skills': 'What the agent knows how to do.',
      'menu.bypass': 'Automatically approve new permission prompts in all chats. Explicit denials still apply.', 'menu.caveman': 'The agent answers briefly and uses fewer tokens.', 'menu.ongoing': 'After a request like “keep improving” the agent keeps starting new rounds by itself for up to 3 hours. Every round uses your limit. Stop ends it.', 'menu.claudeRules': 'Your .claude/CLAUDE.md goes with every step of the agent. Turning it off saves tokens; project rules still apply.',
      'menu.presets': 'Pick a focus on the start screen (website, game, bug fix…) and the agent starts with a proven plan.', 'menu.teacherDefault': 'New chats start with the teacher’s rules on.', 'menu.zen': 'Free models built into OpenCode.',
      'menu.race': 'Better odds of a quick answer, but it uses more requests.', 'menu.allSkills': 'The agent also sees your Claude Code skills. Every step then costs more tokens.', 'menu.shareStats': 'Only which models answered and how fast. No messages, files or keys.',
      'menu.publicTier': 'How the models work for others.', 'menu.fullLog': 'Writes whole requests and answers to a folder on this computer. Helps to find a problem.', 'menu.logAll': 'Records every click, request, tool call, network traffic and what is on the screen. It stays on this computer for 7 days, 5 GB at most. Keys and passwords are left out, chats and files are not.', 'menu.openLogs': 'The files to send when something does not work.',
      'menu.monitor': 'What is running, which models answer and what failed.', 'menu.selfReport': 'The last few days in short: how long you waited and why.', 'menu.bench': 'Finds out which models answer right now. Uses a little of the daily limits.',
      'menu.background': 'The agent finishes its work even with the window closed. Find the app next to the clock; right-click the icon to quit.', 'menu.startup': 'Starts without a window and waits next to the clock. The first opening is then instant.',
      'menu.design': 'A drawing canvas next to the chat.', 'menu.claudeLook': 'Turning it off brings back the original OpenCode look.', 'menu.classicLayout': 'The layout with a left panel.',
    },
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

  let root = null, traceInfo = null;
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
    b.addEventListener('click', async () => { b.disabled = true; try { await flip(!on); } finally { b.disabled = false; } });
    return b;
  };
  const act = async (op, arg) => {
    const r = await ask(op, arg);
    if (r && r.error) message = T.failed + r.error;
    else { message = (r && r.message) || ''; if (r && r.state) state = r.state; }
    draw();
    return r;
  };
  // položka nabídky okna: přepínač, nebo tlačítko
  const verb = (key) => ({ 'menu.bench': tx('Check', 'Zkontrolovat'), 'menu.selfReport': tx('Create', 'Vytvořit'), 'menu.reloadPage': tx('Reload', 'Načíst'), 'menu.fullscreen': tx('Turn on', 'Zapnout') })[key]; // tlačítko říká, co udělá
  const menuRow = (key) => {
    const m = state.menu[key];
    if (!m) return null;
    if(key==='menu.reload')return row(tx('Refresh model list','Obnovit seznam modelů'),tx('Restarts the chat window when idle. Save your draft first.','Restartuje okno chatu v klidu. Nejdřív si ulož rozepsaný text.'),button(tx('Refresh','Obnovit'),()=>act('menu',key)));
    const label = m.label.replace(/…$|\.\.\.$/, '');
    return row(label, T.desc[key], m.type === 'checkbox'
      ? toggle(label, m.checked, () => act('menu', key))
      : button(verb(key) || T.open, () => act('menu', key)));
  };

  // Zkouška klíče: výsledek se mění jen ve svém řádku, ať se nesmaže klíč rozepsaný u jiné služby
  const tested = new Map(); // poslední výsledek; starší odpověď o stavu ho nesmí vrátit na „Zkouším klíč…“
  const showTest = (id, test) => {
    tested.set(id, test);
    const p = state?.providers?.find((x) => x.id === id); if (p) p.test = test;
    const r = root && [...root.querySelectorAll('[data-provider]')].find((e) => e.dataset.provider === id); if (!r) return;
    const line = r.querySelector('[data-keytest]'), dot = r.querySelector('[data-ok]');
    line.textContent = test ? test.text : ''; line.hidden = !test; line.toggleAttribute('data-bad', !!test && !test.good && !test.busy);
    dot?.toggleAttribute('data-bad', test?.kind === 'bad');
  };
  const turn = new Map(), nextTurn = (id) => { const n = (turn.get(id) || 0) + 1; turn.set(id, n); return n; }; // uložený nový klíč ruší výsledek zkoušky toho předchozího
  const testKey = async (id) => {
    const n = nextTurn(id); showTest(id, { busy: true, text: tx('Testing the key…', 'Zkouším klíč…') });
    const r = await ask('keyTest', id); if (turn.get(id) !== n) return;
    showTest(id, (r && r.test) || null);
  };
  const providerRow = (p) => {
    if (p.hasKey && tested.get(p.id)) p.test = tested.get(p.id);
    const input = el('input', { type: 'password', placeholder: p.hasKey ? T.saved : T.paste, 'aria-label': p.name, autocomplete: 'off', spellcheck: 'false' });
    const save = async () => {
      if (!input.value.trim()) return;
      if (p.explicit) connectionChanged = true;
      const key = input.value; input.value = ''; const r = await act('key', { id: p.id, key });
      if (r?.error) { const again = root && [...root.querySelectorAll('[data-provider]')].find((e) => e.dataset.provider === p.id)?.querySelector('input[type=password]'); if (again && !again.value) again.value = key; }
      if (r && r.keyFor) testKey(r.keyFor); // hned říct, jestli klíč funguje
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
    const steps = Array.isArray(p.steps) && p.steps.length
      ? el('ol', { 'data-steps': '' }, ...p.steps.map((s) => el('li', {}, s)))
      : null;
    const gwBar = p.gateway ? el('div', { 'data-gw-bar': '' },
      el('span', { 'data-gw-state': '' }, p.gateway.running
        ? tx('Running on 127.0.0.1:31415', 'Běží na 127.0.0.1:31415')
        : p.gateway.installed
          ? tx('Installed · stopped', 'Nainstalováno · zastaveno')
          : tx('FreeLLMAPI.exe not found in gateway folder', 'FreeLLMAPI.exe nenalezeno ve složce gateway')),
      p.gateway.installed && !p.gateway.running ? button(tx('Start in background', 'Spustit na pozadí'), () => act('freellmStart')) : null,
      p.gateway.managed ? button(tx('Stop', 'Zastavit'), () => act('freellmStop')) : null,
      toggle(tx('Auto-start in background', 'Spouštět na pozadí při startu'), !!p.gateway.autoStart, () => act('freellmAutoStart', !p.gateway.autoStart))) : null;
    return el('div', { 'data-row': '', 'data-provider': p.id },
      el('div', { 'data-text': '' }, el('b', {}, p.name, p.hasKey ? el('span', { 'data-ok': '', ...(p.test?.kind === 'bad' ? { 'data-bad': '' } : {}) }) : null),
        p.note ? el('p', {}, p.note) : p.needsKey ? null : el('p', {}, T.noKeyNeeded),
        el('p', { 'data-keytest': '', role: 'status', ...(p.test ? {} : { hidden: '' }), ...(p.test && !p.test.good && !p.test.busy ? { 'data-bad': '' } : {}) }, p.test ? p.test.text : '')),
      el('div', { 'data-keyline': '' }, gwBar, steps, input, button(T.save, save), p.hasKey && !p.explicit && !p.gateway ? button(tx('Test', 'Vyzkoušet'), () => testKey(p.id)) : null, p.keyUrl ? button(p.id==='freellmapi' ? tx('Dashboard','Panel brány') : p.id==='czek-free-llm-router' ? tx('Setup guide','Návod k nastavení') : T.getKey, () => ask('keyUrl', p.id)) : null));
  };

  const tx = (en, cs) => T.title === 'Settings' ? en : cs;
  T.keys = tx('Free keys', 'Klíče zdarma');
  T.plans = tx('Subscriptions', 'Předplatné');
  T.models = T.tools;
  T.agent = tx('Skills & permissions', 'Dovednosti a oprávnění');
  const detail = (title, hint, page) => row(title, hint, button(T.open, () => act('page', page)));
  let filter = '', savedOnly = false;
  let connectionChanged = false, drawn = '';
  // Předplatné, které uživatel už má: přihlášení proběhne v jeho prohlížeči (src/ocAccounts.js)
  let accounts = null, accTimer = 0;
  const loadAccounts = async (op = 'accounts', arg) => {
    const r = await ask(op, arg);
    if (r && r.error && !r.list) { message = T.failed + r.error; } else if (r) { accounts = r; if (op !== 'accounts') message = ''; }
    clearTimeout(accTimer); accTimer = 0;
    if (root && section === 'plans') draw();
  };
  // Claude Code, Codex a Antigravity: oficiální programy z počítače, práce jde na jejich plán (src/agents)
  let agents = null, agTimer = 0;
  const loadAgents = async (op = 'agents', arg) => {
    const r = await ask(op, arg); if (r?.list) agents = r; else if (r?.error) message = T.failed + r.error;
    clearTimeout(agTimer); agTimer = 0; if (root && (section === 'plans' || section === 'usage')) draw();
  };
  const planLeft = (a) => (a.limits || []).filter((l) => typeof l.used === 'number');
  const windowName = (l) => (l.id === 'seven_day' ? tx('week', 'týden') : l.id === 'five_hour' ? tx('5 hours', '5 hodin') : tx('limit', 'limit'));
  // Přihlášení, instalace i odhlášení každého předplatného na jednom místě; práci pak dělá jeho vlastní program (src/agents/setup.js)
  const WHO = { claude: 'Claude', codex: 'ChatGPT', antigravity: 'Gemini' };
  let askOut = '', codeDraft = '';
  function agentRows() {
    if (!agents) { loadAgents(); return [el('p', { 'data-lead': '' }, T.loading)]; }
    if (agents.list.some((a) => a.job) && !agTimer) agTimer = setTimeout(() => { agTimer = 0; if (root && section === 'plans') loadAgents(); }, 1500);
    return agents.list.map((a) => {
      const names = a.models.slice(0, 4).join(', ') + (a.models.length > 4 ? '…' : ''), who = WHO[a.id] || a.name, main = !!WHO[a.id], kind = a.job?.kind;
      const steps = { install: tx('Installing the official program…', 'Instaluji oficiální program…'), update: tx('Updating…', 'Aktualizuji…'), logout: tx('Signing out…', 'Odhlašuji…') };
      const note = kind === 'login' ? (a.job.url ? tx('Finish signing in on the page that opened in your browser. This continues by itself.', 'Dokonči přihlášení na stránce, která se otevřela v prohlížeči. Tady to bude pokračovat samo.') : tx('Opening the sign-in page…', 'Otevírám přihlašovací stránku…'))
        : kind ? steps[kind] + (a.job.text ? ' ' + a.job.text : '')
          : a.state === 'missing' ? tx(`Works with ${a.plans}. Its official program ${a.name} will be installed first.`, `Funguje s plánem ${a.plans}. Nejdřív se nainstaluje jeho oficiální program ${a.name}.`)
            : a.state === 'out' ? tx(`Works with ${a.plans}. ${a.name} is installed, just sign in.`, `Funguje s plánem ${a.plans}. ${a.name} je nainstalovaný, stačí se přihlásit.`)
              : a.state === 'api' ? tx('Set to paid API billing. czek-ai will not send it any work until you sign in with your plan.', 'Je nastavený na placené API. czek-ai mu nepošle žádnou práci, dokud se nepřihlásíš svým plánem.')
                : a.state === 'error' ? tx('Did not respond: ', 'Neodpověděl: ') + a.why
                  : [a.email, a.plan].filter(Boolean).join(' · ') + (main ? '' : '. ' + names);
      const signIn = () => button(kind ? tx('Open the page again', 'Otevřít stránku znovu') : tx('Sign in', 'Přihlásit'), () => loadAgents('agentLogin', a.id));
      const control = kind ? el('div', { 'data-keyline': '' }, a.job.url ? signIn() : null, kind === 'login' || kind === 'install' ? button(tx('Cancel', 'Zrušit'), () => loadAgents('agentCancel', a.id)) : null)
        : a.state === 'missing' ? button(tx('Install and sign in', 'Nainstalovat a přihlásit'), () => loadAgents('agentInstall', a.id))
          : a.state === 'in' ? toggle(tx(`Offer ${a.name} in the chat`, `Nabízet ${a.name} v chatu`), a.on, (on) => loadAgents(on ? 'agentOn' : 'agentOff', a.id))
            : a.state === 'error' ? button(tx('Check again', 'Zkusit znovu'), () => loadAgents('agents', 'again')) : signIn();
      const r = row(who, note, control), box = r.querySelector('[data-text]'); r.setAttribute('data-agent', a.id);
      if (main) box.querySelector('b').append(el('span', { 'data-prog': '' }, a.name + (a.version ? ' ' + a.version : '')));
      if (a.state === 'in' && a.on) box.querySelector('b').append(el('span', { 'data-ok': '', title: tx('On', 'Zapnuto') }));
      if (a.job?.code) {
        const input = el('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: tx('Code from the page', 'Kód ze stránky'), 'aria-label': tx('Code from the page', 'Kód ze stránky') }); input.value = codeDraft; input.addEventListener('input', () => { codeDraft = input.value; });
        const send = () => { const secret = input.value; codeDraft = ''; return loadAgents('agentCode', { id: a.id, secret }); }; input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
        box.append(el('p', {}, tx('Did the page show a code? Paste it here.', 'Ukázala ti stránka kód? Vlož ho sem.')), el('div', { 'data-keyline': '', 'data-code': '' }, input, button(tx('Confirm', 'Potvrdit'), send)));
      }
      if (a.failed && !kind) box.append(el('p', { 'data-fail': '', role: 'status' }, tx('Last attempt failed: ', 'Minule se to nepovedlo: ') + a.failed));
      if (a.state === 'missing' && !kind && a.script) box.append(el('p', {}, tx('Runs the maker\'s installer: ', 'Spustí se instalátor výrobce: '), el('code', {}, a.script)));
      if (a.state === 'in' && !kind) {
        if (main && names) box.append(el('p', {}, tx('Models: ', 'Modely: ') + names));
        const list = planLeft(a), worst = [...list].sort((x, y) => y.used - x.used)[0];
        if (worst) box.append(el('p', { 'data-left': '' }, list.slice(0, 2).map((l) => `${windowName(l).replace(/^./, (c) => c.toUpperCase())}: ${tx(`${Math.round(100 * (1 - l.used))}% left`, `zbývá ${Math.round(100 * (1 - l.used))} %`)}`).join(' · ')));
        if (a.noArtifacts) box.append(el('p', {}, tx('Update it to use artifacts on claude.ai.', 'Aby fungovaly artifacts na claude.ai, aktualizuj ho.')));
      }
      if (main && a.state !== 'missing' && !kind) {
        const more = askOut === a.id
          ? [el('span', {}, tx(`Sign ${a.name} out on this computer?`, `Odhlásit ${a.name} v celém počítači?`)), button(tx('Sign out', 'Odhlásit'), () => { askOut = ''; return loadAgents('agentLogout', a.id); }), button(tx('Keep', 'Nechat'), () => { askOut = ''; draw(); })]
          : [a.state === 'in' ? button(tx(`Open ${a.name}`, `Otevřít ${a.name}`), () => { close(); window.dispatchEvent(new CustomEvent('czek:program', { detail: a.id })); }) : null, button(tx('Update', 'Aktualizovat'), () => loadAgents('agentUpdate', a.id)),
            a.state === 'in' ? button(tx('Sign out or switch account', 'Odhlásit nebo změnit účet'), () => { askOut = a.id; draw(); }) : null];
        box.append(el('div', { 'data-more': '' }, ...more.filter(Boolean)));
      }
      return r;
    });
  }
  /** Využití: kolik zbývá z plánu zapnutých programů. */
  function planRows(when) {
    if (!agents) { loadAgents(); return []; }
    const on = agents.list.filter((a) => a.on && a.state === 'in'); if (!on.length) return [];
    return [el('h2', {}, tx('Your plans', 'Tvoje předplatné')), ...on.map((a) => {
      const r = row(a.name, a.plan, null), box = r.querySelector('[data-text]'), list = planLeft(a); r.setAttribute('data-plan', a.id);
      if (!list.length) box.append(el('p', { 'data-left': '' }, tx('It reports its limit with the first answer.', 'Kolik zbývá, řekne až s první odpovědí.')));
      for (const l of list) {
        const left = Math.max(0, 1 - l.used), words = `${l.group ? l.group.replace(/ models$/i, '') + ', ' + windowName(l) : windowName(l).replace(/^./, (c) => c.toUpperCase())}: ${tx(`${Math.round(left * 100)}% left`, `zbývá ${Math.round(left * 100)} %`)}${l.resetsAt ? tx(', resets ', ', obnoví se ') + when(l.resetsAt) : ''}`;
        const bar = el('span', { 'data-fuel': left < 0.15 ? 'low' : '', role: 'img', 'aria-label': words }, el('i')); bar.firstChild.style.width = Math.max(2, Math.round(left * 100)) + '%'; box.append(el('p', { 'data-left': '' }, words), bar);
      }
      return r;
    })];
  }
  function accountRows() {
    if (!accounts) { loadAccounts(); return [el('p', { 'data-lead': '' }, T.loading)]; }
    if (!accounts.list.length) return [el('p', { 'data-lead': '' }, tx('Sign-in is available once the chat is running.', 'Přihlášení půjde, jakmile poběží chat.')), button(tx('Try again', 'Zkusit znovu'), () => loadAccounts())];
    if (accounts.list.some((a) => a.waiting) && !accTimer) accTimer = setTimeout(() => { accTimer = 0; if (root && section === 'plans') loadAccounts(); }, 2500);
    return accounts.list.map((a) => {
      const plan = a.plan[state.lang === 'en' ? 1 : 0];
      const models = tx(`${a.count} models: ${a.show}`, `${a.count} modelů: ${a.show}`);
      let control;
      if (a.waiting) {
        const kids = [];
        if (a.waiting.code) {
          const input = el('input', { type: 'text', autocomplete: 'off', placeholder: tx('Code from the page', 'Kód ze stránky'), 'aria-label': tx('Code from the page', 'Kód ze stránky') });
          kids.push(input, button(tx('Confirm', 'Potvrdit'), () => loadAccounts('accountCode', { id: a.id, code: input.value })));
        }
        kids.push(button(tx('Open the page again', 'Otevřít stránku znovu'), () => loadAccounts('accountLogin', a.id)), button(tx('Cancel', 'Zrušit'), () => loadAccounts('accountCancel')));
        control = el('div', { 'data-keyline': '' }, ...kids);
      } else control = button(a.connected ? tx('Sign out', 'Odhlásit') : tx('Sign in', 'Přihlásit'), () => loadAccounts(a.connected ? 'accountLogout' : 'accountLogin', a.id));
      const note = a.waiting ? (a.waiting.text || tx('Finish signing in on the page that opened in your browser.', 'Dokonči přihlášení na stránce, která se otevřela v prohlížeči.'))
        : a.connected ? tx('Signed in. ', 'Přihlášeno. ') + models + tx('. Pick them beside the chat box.', '. Vybereš je u zprávy.')
          : a.error ? tx('Sign-in failed: ', 'Přihlášení se nepovedlo: ') + a.error : plan + '. ' + models;
      const r = row(a.name, note, control);
      r.setAttribute('data-account', a.id);
      if (a.connected) r.querySelector('b').append(el('span', { 'data-ok': '', title: tx('Signed in', 'Přihlášeno') }));
      return r;
    });
  }

  // Tiery (src/tierView.js): předtím → teď → další, proužek = všechny modely tieru v pořadí; rozkliknutím celý seznam. Po 2 s z paměti appky.
  const tierBox = el('div', { 'data-tv': '' }), tierOpen = new Set();
  let tierTimer = 0, tierKey = '';
  const tierLang = () => (state?.lang === 'en' ? 'en' : 'cs');
  const secs = (ms) => (ms / 1000).toLocaleString(tierLang(), { minimumFractionDigits: ms < 9950 ? 1 : 0, maximumFractionDigits: ms < 9950 ? 1 : 0 }) + ' s';
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? tx('just now', 'před chvílí') : m < 60 ? tx(`${m} min ago`, `před ${m} min`) : m < 1440 ? tx(`${Math.round(m / 60)} h ago`, `před ${Math.round(m / 60)} h`) : new Date(t).toLocaleDateString(tierLang(), { day: 'numeric', month: 'numeric' }); };
  const clock = (t) => { const d = new Date(t), h = d.toLocaleTimeString(tierLang(), { hour: 'numeric', minute: '2-digit' }); return d.toDateString() === new Date().toDateString() ? h : d.toLocaleDateString(tierLang(), { day: 'numeric', month: 'numeric' }) + ' ' + h; };
  const LEFT = { limit: tx('hit its limit', 'došel mu limit'), big: tx('request too long', 'dotaz se nevešel'), gone: tx('model is gone', 'model zmizel'), error: tx('returned an error', 'vrátil chybu'), slow: tx('was too slow', 'nestíhal'), turn: tx('another was faster', 'jiný byl rychlejší') };
  const STATE = { now: tx('In use', 'Používá se'), ready: tx('Ready', 'Připravený'), limit: tx('Limit used up', 'Po limitu'), big: tx('Request too long', 'Dlouhý dotaz se nevejde'), error: tx('Paused after an error', 'Pauza po chybě'), silent: tx('Not responding', 'Neodpovídá'), slow: tx('Slow', 'Pomalý'), flaky: tx('Unreliable', 'Nespolehlivý'), gone: tx('Unavailable', 'Nedostupný'), backup: tx('Backup', 'Záloha') };
  const stateText = (m) => (STATE[m.state] || '') + (m.until && m.state !== 'now' ? tx(', back ', ', zpět ') + clock(m.until) : '');
  const short = (n) => { const nf = new Intl.NumberFormat(tierLang()); return n >= 1e6 ? nf.format(Math.round(n / 1e5) / 10) + tx('M', ' mil.') : n >= 1e5 ? nf.format(Math.round(n / 1e3)) + tx('k', ' tis.') : nf.format(n); };
  const leftText = (l) => tx(`${short(l.n)} of ${short(l.of)}${l.tok ? ' tokens' : ''} left today`, `dnes zbývá ${short(l.n)} z ${short(l.of)}${l.tok ? ' tokenů' : ''}`);
  // Tabule jako v Tetrisu: minulý model, aktuální, fronta dalších. Každá služba má svůj tvar kostky, na dně leží všechny modely tieru.
  const SHAPES = [[[0, 0], [1, 0], [2, 0], [3, 0]], [[0, 0], [1, 0], [0, 1], [1, 1]], [[0, 0], [1, 0], [2, 0], [1, 1]], [[1, 0], [2, 0], [0, 1], [1, 1]], [[0, 0], [1, 0], [1, 1], [2, 1]], [[0, 0], [0, 1], [1, 1], [2, 1]], [[2, 0], [0, 1], [1, 1], [2, 1]]];
  const shapeIds = new Map(), shapeOf = (name) => { if (!shapeIds.has(name)) shapeIds.set(name, shapeIds.size % SHAPES.length); return SHAPES[shapeIds.get(name)]; };
  const piece = (name) => {
    const ns = 'http://www.w3.org/2000/svg', cells = shapeOf(name || ''), w = Math.max(...cells.map((c) => c[0])) + 1, h = Math.max(...cells.map((c) => c[1])) + 1, svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${w * 10} ${h * 10}`); svg.setAttribute('aria-hidden', 'true'); svg.style.setProperty('--w', w);
    for (const [x, y] of cells) { const r = document.createElementNS(ns, 'rect'); for (const [k, v] of Object.entries({ x: x * 10 + 0.5, y: y * 10 + 0.5, width: 9, height: 9, rx: 1.5 })) r.setAttribute(k, v); svg.append(r); }
    return svg;
  };
  let tierPick = null, lastNow = '';
  const shownTier = (list) => list.find((t) => t.id === tierPick) || list.find((t) => t.now?.live) || list.filter((t) => t.now?.at).sort((a, b) => b.now.at - a.now.at)[0] || list[0];
  function tierBoard(list) {
    const t = shownTier(list), open = tierOpen.has(t.id), repaint = () => { tierKey = ''; paintTiers(); };
    const lead = t.now || t.queue[0] || null, queue = t.now ? t.queue.slice(0, 4) : t.queue.slice(1, 5), c = t.now;
    const tabs = el('div', { 'data-tv-tabs': '', role: 'tablist', 'aria-label': tx('Tiers', 'Tiery') }, ...list.map((x) => {
      const on = x.id === t.id, who = x.now || x.queue[0], b = el('button', { type: 'button', role: 'tab', 'aria-selected': String(on), 'data-tv-tab': x.id, title: x.desc || '', tabindex: on ? '0' : '-1' }, el('b', {}, x.name), el('span', {}, who ? who.model : tx('nobody ready', 'nikdo připravený')));
      b.addEventListener('click', () => { tierPick = x.id; repaint(); });
      b.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return; e.preventDefault(); tierPick = list[(list.indexOf(x) + d + list.length) % list.length].id; repaint(); tierBox.querySelector('[data-tv-tab][aria-selected="true"]')?.focus(); });
      return b;
    }));
    const small = (m, note) => [piece(m.provider), el('div', {}, el('b', { title: m.ref }, m.model), el('span', {}, [m.provider, ...note].filter(Boolean).join(' · ')))];
    const prev = el('div', { 'data-tv-side': 'prev' }, el('h3', {}, tx('Previous', 'Minulý')), t.prev ? el('div', { 'data-tv-piece': '' }, ...small(t.prev, [])) : el('p', {}, tx('No other model yet', 'Zatím žádný jiný')),
      t.prev ? el('p', {}, [t.prev.left ? LEFT[t.prev.left] : '', t.prev.at ? ago(t.prev.at) : ''].filter(Boolean).join(', ')) : null);
    const say = !lead ? '' : !c ? tx('takes your next message', 'dostane tvoji příští zprávu') : c.live === 'writes' ? tx('answering now', 'právě odpovídá') : c.live === 'waits' ? tx('asked, waiting for the first word', 'dostal dotaz, čeká se na první slovo') : c.at ? tx('answered ', 'odpověděl ') + ago(c.at) : '';
    const facts = lead ? [lead.ms ? tx('first word in ', 'první slovo za ') + secs(lead.ms) : '', c?.steps > 1 ? tx(`${c.steps} steps in a row`, `kroků za sebou: ${c.steps}`) : '', lead.left ? leftText(lead.left) : ''].filter(Boolean) : [];
    const well = el('div', { 'data-tv-now': '', ...(c?.live ? { 'data-live': '' } : {}), ...(lead && lastNow && lastNow !== t.id + lead.ref && lastNow.startsWith(t.id) ? { 'data-drop': '' } : {}) }, el('h3', {}, c ? tx('Current', 'Aktuální') : tx('Up first', 'Začne')),
      ...(lead ? [piece(lead.provider), el('b', { title: lead.ref }, lead.model), el('span', {}, lead.provider + (say ? ' · ' + say : '')), facts.length ? el('small', {}, facts.join(' · ')) : null] : [el('p', {}, tx('Every model of this tier is resting. Add a free key in Connections.', 'Všechny modely tieru teď odpočívají. Přidej klíč zdarma v Připojení.'))]).filter(Boolean));
    lastNow = lead ? t.id + lead.ref : '';
    const next = el('div', { 'data-tv-side': 'next' }, el('h3', {}, tx('Next', 'Další')), queue.length ? el('ol', {}, ...queue.map((m) => el('li', { 'data-tv-piece': '' }, ...small(m, [m.ms ? secs(m.ms) : ''])))) : el('p', {}, tx('Nobody else is ready', 'Nikdo další není připravený')));
    const floor = el('div', { 'data-strip': '', 'aria-hidden': 'true' }, ...t.models.map((m) => el('i', { 'data-s': m.state, ...(m.next ? { 'data-next': '' } : {}), title: `${m.model} · ${m.provider} · ${stateText(m)}` })));
    const line = (m, n) => el('li', { 'data-s': m.state, ...(m.next ? { 'data-next': '' } : {}), title: m.ref }, el('small', {}, n || ''), el('i', { 'aria-hidden': 'true' }), el('b', {}, m.model), el('span', { 'data-from': '' }, m.provider), el('span', { 'data-ms': '', title: tx('Usual time to the first word', 'Obvyklý čas do prvního slova') }, m.ms ? secs(m.ms) : ''), el('span', { 'data-say': '' }, m.next && m.state === 'ready' ? tx('Next', 'Další na řadě') : stateText(m), m.left && m.state !== 'limit' ? el('small', {}, leftText(m.left)) : null));
    const list2 = () => {
      const can = t.models.filter((m) => m.state === 'now' || m.state === 'ready' || m.state === 'flaky' || m.state === 'slow'), back = t.backup || [], not = t.models.filter((m) => !can.includes(m)); let n = 0;
      return el('div', { 'data-tv-list': '' }, el('ol', {}, ...can.map((m) => line(m, String(++n)))), back.length ? el('p', {}, tx('Backup straight in OpenCode, when nothing above keeps up', 'Záloha přímo v OpenCode, když nahoře nikdo nestíhá')) : null, back.length ? el('ol', {}, ...back.map((m) => line(m))) : null, not.length ? el('p', {}, tx('Not available now', 'Teď nejdou')) : null, not.length ? el('ol', { 'data-off': '' }, ...not.map((m) => line(m))) : null);
    };
    const more = el('button', { type: 'button', 'data-tv-head': t.id, 'aria-expanded': String(open) }, el('span', {}, open ? tx('Hide the list', 'Skrýt seznam') : tx(`Show all ${t.total} models`, `Ukázat všech ${t.total} modelů`)), el('em', {}, tx(`${t.ready} ready now`, `teď připravených: ${t.ready}`)), el('i', { 'aria-hidden': 'true' }));
    more.addEventListener('click', () => { if (open) tierOpen.delete(t.id); else tierOpen.add(t.id); repaint(); });
    return el('section', { 'data-tv-card': t.id, ...(open ? { 'data-open': '' } : {}) }, tabs, el('div', { 'data-tv-board': '', role: 'tabpanel', 'aria-label': t.name }, prev, well, next), floor, more, open ? list2() : null);
  }
  let tierData = null;
  function paintTiers() {
    const list = tierData?.tiers?.filter((t) => t.total) || [], key = JSON.stringify([list, tierPick, [...tierOpen], Math.floor(Date.now() / 30000)]);
    if (key === tierKey) return; tierKey = key;
    const had = document.activeElement, focus = ['data-tv-head', 'data-tv-tab'].map((k) => had?.getAttribute?.(k) && `[${k}="${had.getAttribute(k)}"]`).find(Boolean);
    tierBox.replaceChildren(...(list.length ? [el('h2', {}, tx('Who works for you', 'Kdo pro tebe pracuje')), el('p', { 'data-lead': '' }, tx('When a model runs out of its limit or stops answering, the next one drops in by itself.', 'Když modelu dojde limit nebo přestane odpovídat, sám nastoupí další.')), tierBoard(list)] : []));
    if (focus) tierBox.querySelector(focus)?.focus({ preventScroll: true });
  }
  async function loadTiers() {
    clearTimeout(tierTimer); if (!root || section !== 'usage') return;
    if (!tierData || !document.hidden) { const r = await ask('tiers'); if (r && !r.error) { tierData = r; paintTiers(); } }
    if (root && section === 'usage') { clearTimeout(tierTimer); tierTimer = setTimeout(loadTiers, 2000); }
  }

  // Kolik dnes odešlo a kdo má po limitu (src/usageView.js); obnovuje se, dokud je oddíl otevřený
  let usage = null, usageTimer = 0;
  const loadUsage = async () => {
    clearTimeout(usageTimer); usageTimer = 0;
    const r = await ask('usage');
    usage = r && !r.error ? r : { error: (r && r.error) || '?' };
    if (root && section === 'usage') draw();
  };
  function usageRows() {
    if (!tierBox.isConnected) loadTiers();
    if (!usage) { loadUsage(); return [tierBox, el('p', { 'data-lead': '' }, T.loading)]; }
    if (!usageTimer) usageTimer = setTimeout(() => { usageTimer = 0; if (root && section === 'usage') loadUsage(); }, 15000);
    if (usage.error) return [tierBox, el('p', { 'data-lead': '' }, T.failed + usage.error)];
    const lang = state.lang === 'en' ? 'en' : 'cs';
    const nf = new Intl.NumberFormat(lang), plural = new Intl.PluralRules(lang);
    const count = (r) => nf.format(r.ok) + ' ' + tx(r.ok === 1 ? 'answer' : 'answers', { one: 'odpověď', few: 'odpovědi' }[plural.select(r.ok)] || 'odpovědí')
      + (r.calls > r.ok ? ' · ' + nf.format(r.calls) + ' ' + tx('attempts', { one: 'pokus', few: 'pokusy' }[plural.select(r.calls)] || 'pokusů') : '');
    const tokens = (n) => (n >= 1e6 ? nf.format(Math.round(n / 1e5) / 10) + tx('M', ' mil.') : n >= 1e3 ? nf.format(Math.round(n / 1e3)) + tx('k', ' tis.') : nf.format(n)) + ' ' + tx('tokens', 'tokenů');
    const when = (t) => {
      const d = new Date(t), h = d.toLocaleTimeString(lang, { hour: 'numeric', minute: '2-digit' });
      return d.toDateString() === new Date().toDateString() ? h : d.toLocaleDateString(lang, { day: 'numeric', month: 'numeric' }) + ' ' + h;
    };
    const mark = (r) => el('span', { 'data-state': r.state }, r.state === 'limit' ? (r.until ? tx('Limit used up, back ', 'Po limitu, zpět ') + when(r.until) : tx('Limit used up', 'Po limitu'))
      : r.state === 'ok' ? tx('Working', 'Funguje') : tx('No answer today', 'Dnes neodpověděl'));
    // kolik dnes zbývá, u služeb se známým denním limitem: text a proužek (kratší z dotazů a tokenů)
    const fuel = (node, l, spent) => {
      if (l?.pay) { node.querySelector('[data-text]').append(el('p', { 'data-left': '' }, tx('The service answers only after you add credit to your account. czek-ai skips it for now.', 'Služba odpovídá, až když si účet dobiješ. czek-ai ji zatím vynechává.'))); return node; }
      if (!l || spent) return node;
      const part = Math.min(l.reqOf ? l.req / l.reqOf : 1, l.tokOf ? l.tok / l.tokOf : 1), about = l.guess ? tx('about ', 'asi ') : '';
      const words = [l.reqOf ? tx(`${short(l.req)} of ${short(l.reqOf)} requests`, `${short(l.req)} z ${short(l.reqOf)} dotazů`) : '', l.tokOf ? tx(`${short(l.tok)} of ${short(l.tokOf)} tokens`, `${short(l.tok)} z ${short(l.tokOf)} tokenů`) : ''].filter(Boolean).join(tx(' and ', ' a '));
      const bar = el('span', { 'data-fuel': part < 0.15 ? 'low' : '', role: 'img', 'aria-label': words }, el('i')); bar.firstChild.style.width = Math.max(2, Math.round(part * 100)) + '%';
      node.querySelector('[data-text]').append(el('p', { 'data-left': '' }, tx('Left today: ', 'Dnes zbývá: ') + about + words + (l.models > 1 && l.reqOf ? tx(` (${l.models} models)`, ` (modelů: ${l.models})`) : '')), bar);
      return node;
    };
    const used = new Set(usage.rows.map((r) => r.id)), idle = Object.entries(usage.left || {}).filter(([id]) => !used.has(id));
    return [
      tierBox, ...planRows(when), el('h2', {}, tx('Providers today', 'Poskytovatelé dnes')),
      el('p', { 'data-lead': '' }, usage.rows.length
        ? tx('Today: ', 'Dnes: ') + count(usage) + ', ' + tokens(usage.tokens) + tx('. The other attempts lost the race or were refused.', '. Ostatní pokusy prohrály závod, nebo je služba odmítla.')
        : tx('Nothing sent today yet.', 'Dnes zatím nic neodešlo.')),
      usage.today && usage.today.steps > 2 ? el('p', { 'data-lead': '' }, tx(`${nf.format(usage.today.steps)} agent steps: ${Math.round(100 * usage.today.cached / usage.today.tok)}% of what they read was already in the provider's memory, ${nf.format(usage.today.extra)} backup requests were sent in vain.`,
        `Kroků agenta: ${nf.format(usage.today.steps)}. ${Math.round(100 * usage.today.cached / usage.today.tok)} % toho, co četly, měla služba v paměti z minula, zbytečně odešlo ${nf.format(usage.today.extra)} záložních dotazů.`)) : null,
      ...usage.rows.map((r) => fuel(row(r.name, [count(r),
        r.tokens ? tokens(r.tokens) : '', r.models.join(', ')].filter(Boolean).join(' · '), mark(r)), usage.left?.[r.id], r.state === 'limit')),
      ...(idle.length ? [el('h2', {}, tx('Ready and unused today', 'Připravené a dnes nepoužité')), ...idle.map(([id, l]) => fuel(row(l.name || id, '', null), l))] : []),
      usage.money.length ? el('h2', {}, tx('Paid credit', 'Placený kredit')) : null,
      ...usage.money.map((m) => row(m.name, m.of ? tx(`of $${m.of}`, `z ${nf.format(m.of)} $`) : '',
        el('span', { 'data-state': m.left < 1 ? 'limit' : 'ok' }, tx(`$${m.left.toFixed(2)} left`, `zbývá ${nf.format(Math.round(m.left * 100) / 100)} $`)))),
      row(tx('Need more?', 'Potřebuješ víc?'), tx('Sign in with a subscription or add a free key. The more sources, the longer the limits last.', 'Přihlas se k předplatnému nebo přidej klíč zdarma. Čím víc zdrojů, tím déle limity vydrží.'),
        button(tx('Open connections', 'Otevřít připojení'), () => root.querySelector('[data-section="keys"]').click())),
    ];
  }

  function connections() {
    const placeholder = tx('Search providers', 'Hledat poskytovatele');
    const search = el('input', {type:'search', placeholder, 'aria-label':placeholder});
    search.value = filter;
    const saved = button(tx('Saved', 'Uložené') + ' · ' + state.providers.filter(p=>p.hasKey).length, () => { savedOnly = !savedOnly; update(); });
    const list = el('div', {'data-connections':''});
    const empty = el('p', {'data-lead':'', role:'status'}, tx('No matches. Try another name or clear the filter.', 'Bez výsledků. Zkus jiné jméno nebo zruš filtr.'));
    const rank = (p) => (p.rec >= 0 ? p.rec : 99), rest = el('h3', {'data-rest':''}, tx('More services', 'Další služby')); // nahoře to, čím začíná průvodce
    const items = state.providers.slice().sort((a,b)=>Number(b.hasKey)-Number(a.hasKey)||rank(a)-rank(b)||a.name.localeCompare(b.name)).map(p=>{
      const r = providerRow(p);
      const fields = r.querySelector('[data-keyline]');
      const edit = button(p.hasKey ? tx('Replace key','Změnit klíč') : tx('Connect','Připojit'), () => {
        fields.hidden = !fields.hidden;
        edit.setAttribute('aria-expanded', String(!fields.hidden));
        if (!fields.hidden) fields.querySelector('input').focus();
      });
      fields.hidden = true;
      edit.setAttribute('aria-expanded','false');
      edit.setAttribute('aria-label',edit.textContent+' · '+p.name);
      r.insertBefore(edit,fields);
      if (p.explicit && p.hasKey) fields.append(button(tx('Disconnect', 'Odpojit'), () => {
        connectionChanged = true;
        return act('disconnectChatProvider', p.id);
      }));
      if (!rest.isConnected && !rest.parentNode && !p.hasKey && rank(p) === 99) list.append(rest);
      list.append(r);
      return {p,r};
    });
    function update(){
      saved.setAttribute('aria-pressed',String(savedOnly));
      for(const {p,r} of items) r.hidden = (savedOnly && !p.hasKey) || !(p.id+' '+p.name).toLowerCase().includes(filter.trim().toLowerCase());
      rest.hidden = savedOnly || !!filter.trim();
      empty.hidden = items.some(({r})=>!r.hidden);
    }
    search.oninput=()=>{filter=search.value;update();};
    update();
    return [
      el('p',{'data-lead':''},tx('One or two are enough to start. ', 'Na začátek stačí jeden nebo dva. ') + T.providersD),
      connectionChanged || state.providers.some(p => p.explicit && p.hasKey)
        ? row(tx('Apply connections', 'Použít připojení'), tx('Refresh OpenCode models after saving a connection.', 'Po uložení připojení obnov modely OpenCode.'),
          button(tx('Refresh model list', 'Obnovit seznam modelů'), () => act('refreshChatProviders'))) : null,
      el('div',{'data-filter':''},search,saved),empty,list,
      row(tx('Free quota directories', 'Katalogy bezplatných kvót'), tx('Check provider limits and where to create accounts.', 'Ověř limity poskytovatelů a kde si založit účet.'),
        el('div', { 'data-shortcuts': '' },
          el('a', { href: 'https://apifreellm.com/en/free-unlimited-ai-api-key', target: '_blank', rel: 'noopener noreferrer' }, 'ApiFreeLLM'),
          el('a', { href: 'https://free-llm.com/free-api', target: '_blank', rel: 'noopener noreferrer' }, 'Free-LLM.com'))),
      detail(tx('Custom providers','Vlastní poskytovatelé'),tx('Endpoints and advanced key options','Adresy služeb a další možnosti klíčů'),'providers'),menuRow('menu.wizard')];
  }

  function checkUpdateRow() {
    const status = el('p', { role: 'status' });
    const actionWrap = el('span', { 'data-update-action': '' });
    const renderAction = (info) => {
      actionWrap.textContent = '';
      if (!info) return;
      if (info.status === 'ready' || info.ready === true) {
        const apply = button(tx(`Update & restart (${info.version})`, `Aktualizovat a restartovat (${info.version})`), async () => {
          apply.disabled = true;
          status.textContent = tx('Starting installer…', 'Spouštím instalátor…');
          const res = await ask('applyUpdate');
          if (!res?.ok) {
            apply.disabled = false;
            status.textContent = tx('Could not start installer. Try checking again.', 'Instalátor se nepodařilo spustit. Zkus znovu zkontrolovat.');
          }
        });
        actionWrap.append(apply);
      } else if ((info.status === 'available' || info.ready === false) && info.page) {
        actionWrap.append(el('a', { href: info.page, target: '_blank', rel: 'noopener noreferrer' }, tx(`Open release ${info.version}`, `Otevřít vydání ${info.version}`)));
      }
    };
    if (state.pendingUpdate) {
      status.textContent = state.pendingUpdate.ready
        ? tx(`Version ${state.pendingUpdate.version} is downloaded and ready.`, `Verze ${state.pendingUpdate.version} je stažená a připravená.`)
        : tx(`Version ${state.pendingUpdate.version} is available.`, `Je dostupná verze ${state.pendingUpdate.version}.`);
      renderAction(state.pendingUpdate);
    }
    const check = button(tx('Check for updates', 'Zkontrolovat aktualizace'), async () => {
      check.disabled = true;
      status.textContent = tx('Checking GitHub…', 'Kontroluji GitHub…');
      actionWrap.textContent = '';
      try {
        const result = await ask('checkUpdate');
        const messages = {
          current: tx('No update is available for this build.', 'Pro toto sestavení není dostupná aktualizace.'),
          available: tx(`Version ${result?.version} is available.`, `Je dostupná verze ${result?.version}.`),
          ready: tx(`Version ${result?.version} is ready to install.`, `Verze ${result?.version} je připravená k instalaci.`),
          unavailable: tx('Updates are disabled for this build.', 'V tomto sestavení je aktualizátor vypnutý.'),
        };
        status.textContent = messages[result?.status] || tx('Update check failed. Try again.', 'Kontrola selhala. Zkus to znovu.');
        renderAction(result);
      } finally { check.disabled = false; }
    });
    return row(T.version, state.version, el('div', {}, check, actionWrap, status));
  }

  // ---- Lokální AI (src/localAi): co je v počítači → doporučený model → jedno tlačítko
  let lai = null, laiTimer = 0, laiSig = '', laiText = '', netText = ['', ''];
  let localForm, localPlan, strataMore = false;
  const gbText = (n) => n < 1 ? Math.round(n * 1000) + ' MB' : (n >= 10 ? Math.round(n) : Math.round(n * 10) / 10).toLocaleString(T.title === 'Settings' ? 'en' : 'cs') + ' GB', laiLeft = (s) => s === null ? '' : s < 90 ? tx(`${Math.max(5, Math.round(s / 5) * 5)} s left`, `ještě ${Math.max(5, Math.round(s / 5) * 5)} s`) : tx(`${Math.round(s / 60)} min left`, `ještě ${Math.round(s / 60)} min`);
  const WHERE = { gpu: tx('on the graphics card', 'na grafice'), split: tx('graphics card and RAM together', 'na grafice a v RAM'), shared: tx('on the graphics in the processor', 'na grafice v procesoru'), cpu: tx('on the processor', 'na procesoru') };
  const stepText = (j) => j.total && (j.step === 'model' || j.step === 'engine') ? [j.step === 'engine' ? tx('Engine', 'Motor') : tx('Model', 'Model'), `${gbText(j.got / 1e9)} / ${gbText(j.total / 1e9)}`, j.speed > 1e5 ? `${(j.speed / 1e6).toFixed(j.speed > 2e7 ? 0 : 1).replace('.', T.title === 'Settings' ? '.' : ',')} MB/s` : '', j.speed > 1e5 ? laiLeft(j.left) : ''].filter(Boolean).join(' · ')
    : { check: tx('Checking the download…', 'Kontroluji stažený soubor…'), start: tx('Loading into memory…', 'Načítám do paměti…'), test: tx('Trying a tool call…', 'Zkouším volání nástroje…') }[j.step] || tx('Preparing…', 'Připravuji…');
  const laiShape = (s) => JSON.stringify([s.error, s.job && [s.job.id, s.job.op, s.job.step === 'model' || s.job.step === 'engine' ? 'load' : s.job.step], s.running, s.model, s.options, s.models?.map((m) => [m.id, m.ready, m.stats?.at]), s.servers, s.net, s.strata?.phase, s.strata?.running, s.strata?.installed]);
  const laiPaint = () => { const j = lai?.job, box = root?.querySelector('[data-lai-job]'); if (!j || !box) return; box.querySelector('span').textContent = stepText(j); const bar = box.querySelector('progress'); if (bar && j.total) { bar.max = j.total; bar.value = j.got; } };
  async function laiRefresh(arg) {
    clearTimeout(laiTimer); const r = await ask('localAiStatus', arg); if (!r) return; if (r.error && !r.models) lai = { failed: r.error }; else lai = r;
    const sig = lai.failed || laiShape(lai); if (section === 'localai' && root) { if (sig !== laiSig) { laiSig = sig; draw(); } laiPaint(); laiTimer = setTimeout(laiRefresh, lai.job ? 700 : 4000); }
  }
  const laiDo = async (op, options, engine) => {
    message = ''; const r = await ask('localAiAction', { op, options, engine }); if (r?.error && !r.models) message = String(r.error); else if (r?.models) lai = r; if (r?.plan) localPlan = r.plan; laiSig = ''; draw(); await laiRefresh(); return r;
  };
  const laiButton = (label, op, options, main) => { const b = button(label, () => laiDo(op, options)); if (main) b.setAttribute('data-main-btn', ''); return b; };

  function localAiRows() {
    if (!lai) { laiRefresh(); return [el('p', { role: 'status' }, tx('Looking at what is in this computer…', 'Zjišťuji, co je v počítači…'))]; }
    clearTimeout(laiTimer); laiTimer = setTimeout(laiRefresh, lai.job ? 700 : 4000);
    const lead = el('p', { 'data-lead': '' }, tx('The model runs right here: no limit, no internet, and nothing from the chat leaves this computer.', 'Model běží přímo tady: bez limitu, bez internetu a z chatu nic neodchází ven.'));
    if (lai.failed) return [lead, el('p', { role: 'alert' }, lai.failed)];
    const hw = lai.hw, job = lai.job, out = [lead], gpu = hw.gpus.filter((g) => !g.shared), own = hw.gpus.find((g) => g.shared);
    const parts = [...gpu.map((g) => `${g.name}, ${gbText(g.gb)}`), ...(own ? [`${own.name} (${tx('uses RAM', 'bere si RAM')})`] : []), `${gbText(hw.ramGb)} RAM`, ...(hw.diskGb === null ? [] : [tx(`${gbText(hw.diskGb)} free`, `${gbText(hw.diskGb)} volno`)])];
    out.push(row(tx('This computer', 'Tenhle počítač'), parts.join(' · '), button(tx('Look again', 'Znovu zjistit'), () => laiRefresh({ refresh: true }).then(draw))));
    if (lai.error) out.push(el('p', { 'data-warn': '', role: 'alert' }, T.title === 'Settings' ? lai.error.en : lai.error.message));
    if (!lai.supported) return [...out, el('p', {}, tx('Local AI runs on Windows and Linux x64.', 'Lokální AI běží na Windows a Linuxu x64.'))];

    const fits = lai.models.filter((m) => m.fit.ok || m.ready || (m.custom && m.fit.why === 'ram')), big = lai.models.filter((m) => !fits.includes(m)), any = fits.some((m) => m.ready && !m.helper);
    const modelRow = (m) => {
      const mine = job?.id === m.id, live = lai.running?.id === m.id, s = m.stats, first = m.id === lai.pick && !any;
      const about = [m.ready ? null : tx(`${gbText(m.gb)} download`, `${gbText(m.gb)} ke stažení`), mine ? null : live ? WHERE[lai.running.where] : m.fit.ok ? WHERE[m.fit.where] : tx(`tight: wants ${m.fit.needGb} GB of RAM`, `natěsno: chce ${m.fit.needGb} GB RAM`), tx(`context ${Math.round((live ? lai.running.context : Math.min(m.fit.context, lai.options.context || Infinity)) / 1024)}K`, `kontext ${Math.round((live ? lai.running.context : Math.min(m.fit.context, lai.options.context || Infinity)) / 1024)}K`),
        s?.tps ? tx(`${Math.round(s.tps)} tokens/s`, `${Math.round(s.tps)} tokenů/s`) : null, m.helper ? null : m.weak || s?.tools === false ? tx('for questions, too weak for work in files', 'na otázky, na práci v souborech je slabý') : null].filter(Boolean).join(' · ');
      const side = el('div', { 'data-keyline': '' });
      if (mine) { const box = el('div', { 'data-lai-job': '', role: 'status' }, el('span', {}, stepText(job)), job.total ? el('progress', { max: job.total, value: job.got }) : null); side.append(box, laiButton(tx('Cancel', 'Zrušit'), 'cancel')); }
      else if (live) side.append(laiButton(tx('Stop', 'Zastavit'), 'stop'));
      else if (m.ready) side.append(laiButton(tx('Start', 'Spustit'), 'start', { id: m.id }), laiButton(tx('Delete', 'Smazat'), 'remove', { id: m.id }));
      else side.append(laiButton(tx('Download and start', 'Stáhnout a spustit'), 'get', { id: m.id }, first));
      if (job && !mine) side.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      const r = row(m.name, about, side); r.setAttribute('data-lai-model', m.id);
      const mark = live ? tx('running', 'běží') : m.id === lai.pick && !any ? tx('best for this computer', 'nejlepší pro tenhle počítač') : m.ready ? tx('ready', 'připravený') : null; if (mark) r.querySelector('b').append(el('span', { 'data-lai-mark': live ? 'live' : '' }, mark));
      return r;
    };
    out.push(el('h2', {}, tx('Models', 'Modely')));
    if (any && !job) out.push(el('p', { 'data-lead': '' }, tx('Choose it in the chat, in the model menu under On this computer. It starts by itself when you send a message.', 'V chatu ho vybereš v nabídce modelů pod V tomhle počítači. Spustí se sám, až pošleš zprávu.')));
    if (!fits.length) out.push(el('p', {}, tx('None of the models that can work with files fits here.', 'Žádný z modelů, které zvládnou práci se soubory, se sem nevejde.')));
    const ajax = fits.find((m) => m.helper); out.push(...fits.filter((m) => !m.helper).map(modelRow));
    if (big.length) out.push(el('details', {}, el('summary', {}, tx('Too big for this computer', 'Na tenhle počítač moc velké')), ...big.map((m) => row(m.name, m.fit.why === 'disk' ? tx(`Needs ${m.fit.needGb} GB of free disk space.`, `Chce ${m.fit.needGb} GB volného místa na disku.`) : tx(`Needs ${m.fit.needGb} GB of RAM, or a card with ${Math.ceil(m.gb * 0.65 + 2)} GB.`, `Chce ${m.fit.needGb} GB RAM, nebo kartu s ${Math.ceil(m.gb * 0.65 + 2)} GB.`)))));

    // Ajax hledá pro ostatní modely (src/localAi/research.js): tady, nebo na připojeném počítači
    if (ajax || lai.research?.by) {
      out.push(el('h2', {}, tx('Research for other models', 'Výzkum pro ostatní modely')),
        el('p', { 'data-lead': '' }, tx('Ajax by PewDiePie is trained to search. The model in your chat asks it, Ajax searches the web, reads the pages or long files and returns a short answer with sources. Only the search words and page addresses leave the computer.', 'Ajax od PewDiePieho je vycvičený na hledání. Model v chatu se ho zeptá, Ajax hledá na webu, čte stránky nebo dlouhé soubory a vrátí krátkou odpověď se zdroji. Z počítače odejdou jen hledaná slova a adresy stránek.')));
      if (ajax) out.push(modelRow(ajax));
      if (lai.research?.by) out.push(row(tx('Other models may ask it', 'Ostatní modely se ho smí ptát'), tx(`Answers: ${lai.research.by}. The change applies to the next message.`, `Odpovídá ${lai.research.by}. Změna platí od další zprávy.`), toggle(tx('Other models may ask it', 'Ostatní modely se ho smí ptát'), lai.research.on, async (v) => { await laiDo('options', { research: v }); draw(); })));
      out.push(el('h2', {}, tx('More models', 'Další modely')));
    }

    const link = el('input', { type: 'text', placeholder: 'unsloth/Qwen3.5-9B-GGUF:Q4_K_M', 'aria-label': tx('Model from Hugging Face', 'Model z Hugging Face'), spellcheck: 'false' }); link.value = laiText; link.addEventListener('input', () => { laiText = link.value; });
    const add = async () => { if (!link.value.trim()) return; const r = await laiDo('custom', { text: link.value }); if (r?.added) { laiText = ''; draw(); } }; link.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
    out.push(row(tx('Your own model', 'Vlastní model'), tx('A GGUF file from Hugging Face: author/name:variant, or a link.', 'Soubor GGUF z Hugging Face: autor/název:varianta, nebo odkaz.'), el('div', { 'data-keyline': '' }, link, button(tx('Add', 'Přidat'), add))));

    for (const s of lai.servers) out.push(row(s.name, [tx(`running, ${s.count} models`, `běží, modelů: ${s.count}`), s.id === 'ollama' && !s.on && s.count ? tx('Ollama cuts long prompts; turning it on adds a copy of the settings with a 32K context, the model is not downloaded again', 'Ollama dlouhé zadání uřízne; zapnutím si appka přidá kopii nastavení s kontextem 32K, model se znovu nestahuje') : null, s.id !== 'ollama' && s.short ? tx('context under 32K, the agent needs more: raise it in the program', 'kontext pod 32K, agent potřebuje víc: zvyš ho v programu') : null].filter(Boolean).join(' · '), toggle(tx(`${s.name} in the chat`, `${s.name} v chatu`), s.on, (on) => laiDo('server', { id: s.id, on }))));
    if (!lai.servers.length) out.push(row('Ollama, LM Studio', tx('When one of them runs, its models show up here.', 'Když některý běží, jeho modely se objeví tady.')));

    // jiný počítač v síti: třeba domácí server s grafickou kartou
    for (const n of lai.net || []) out.push(row(n.name, [n.models.slice(0, 3).join(', ') + (n.models.length > 3 ? '…' : ''), n.context ? tx(`context ${Math.round(n.context / 1024)}K`, `kontext ${Math.round(n.context / 1024)}K`) : null].filter(Boolean).join(' · '), laiButton(tx('Disconnect', 'Odpojit'), 'disconnect', { id: n.id })));
    const addr = el('input', { type: 'text', placeholder: '192.168.1.20:8080', 'aria-label': tx('Server address', 'Adresa serveru'), spellcheck: 'false' }), pass = el('input', { type: 'password', placeholder: tx('key, if it has one', 'klíč, když ho má'), 'aria-label': tx('Server key', 'Klíč serveru') });
    [addr, pass].forEach((e, i) => { e.value = netText[i]; e.addEventListener('input', () => { netText[i] = e.value; }); e.addEventListener('keydown', (k) => { if (k.key === 'Enter') join(); }); });
    const join = async () => { if (!addr.value.trim()) return; const r = await laiDo('connect', { address: addr.value, key: pass.value }); if (r?.added) { netText = ['', '']; draw(); } };
    out.push(row(tx('Another computer in the network', 'Jiný počítač v síti'), tx('llama-server, Strata, vLLM or anything with the OpenAI API. The chat then goes to that computer.', 'llama-server, Strata, vLLM nebo cokoliv s OpenAI API. Chat pak jde do toho počítače.'), el('div', { 'data-keyline': '' }, addr, pass, button(tx('Connect', 'Připojit'), join))));

    const pick = (key, title, desc, values) => { const sel = el('select', { 'aria-label': title }, ...values.map(([v, n]) => el('option', { value: String(v) }, n))), now = lai.options[key] ?? values[0][0]; sel.value = String(now); sel.disabled = !!job; sel.addEventListener('change', () => { const hit = values.find(([x]) => String(x) === sel.value); if (hit) laiDo('options', { [key]: hit[0] }); }); return row(title, desc, sel); };
    out.push(el('h2', {}, tx('Options', 'Možnosti')),
      pick('context', tx('Context', 'Kontext'), tx('How much of the project the model sees at once. Longer takes more memory.', 'Kolik z projektu model vidí najednou. Delší bere víc paměti.'), [[0, tx('Automatic', 'Automaticky')], ...lai.contexts.map((n) => [n, `${n / 1024}K`])]),
      pick('think', tx('Thinking', 'Přemýšlení'), tx('Shorter is faster on a weak computer.', 'Na slabším počítači zrychlí odpovědi kratší.'), [['full', tx('Full', 'Celé')], ['short', tx('Short', 'Krátké')], ['off', tx('Off', 'Vypnuté')]]),
      pick('device', tx('Runs on', 'Počítá'), '', [['auto', tx('Graphics when possible', 'Grafika, když to jde')], ['cpu', tx('Processor only', 'Jen procesor')]]),
      pick('idle', tx('Free the memory', 'Uvolnit paměť'), tx('The next message loads the model again.', 'Další zpráva model zase načte.'), [[300, tx('After 5 minutes', 'Po 5 minutách')], [1800, tx('After 30 minutes', 'Po 30 minutách')], [7200, tx('After 2 hours', 'Po 2 hodinách')], [0, tx('Never', 'Nikdy')]]),
      row(tx('Files', 'Soubory'), tx('Models, engine and saved prompts.', 'Modely, motor a uložené začátky chatů.'), button(tx('Open folder', 'Otevřít složku'), () => ask('localAiAction', { op: 'reveal' }))));
    if (lai.strata?.supported && (lai.strata.installed || gpu.length)) out.push(...strataRows(lai.strata));
    return out;
  }

  // Strata: druhý motor pro velké modely na silných kartách
  function strataRows(st) {
    localForm ||= { ...st.options };
    const pending = { install: tx('Installing Strata…', 'Instaluji Stratu…'), plan: tx('Checking hardware…', 'Zkouším hardware…'), start: tx('Preparing the model. The first download can take a while.', 'Připravuji model. První stahování může chvíli trvat.'), stop: tx('Stopping Strata…', 'Zastavuji Stratu…') };
    const status = el('p', { role: 'status' }, pending[st.phase] || (st.running ? tx('Model running', 'Model běží') : st.installed ? tx('Installed', 'Nainstalovaná') : tx('64 MB download', 'Stažení 64 MB'))), controls = el('div', { 'data-keyline': '' }, status);
    const action = (label, op) => { const b = button(label, () => { const p = laiDo(op, localForm, 'strata'); setTimeout(laiRefresh, 300); return p; }); b.disabled = !!st.phase; return b; };
    const setting = (key, title, values) => { const sel = el('select', { 'aria-label': title }, ...values.map(([value, name]) => el('option', { value }, name))); sel.value = String(localForm[key]); sel.disabled = !!st.phase || st.running; sel.addEventListener('change', () => { localForm[key] = sel.value; if (key === 'family') localForm.build = st.builds[sel.value][0]; localPlan = null; draw(); }); return row(title, '', sel); };
    const choices = (values) => values.map((v) => [v, String(v)]);
    if (!st.installed || st.update) controls.append(action(st.update ? tx('Update', 'Aktualizovat') : tx('Install', 'Nainstalovat'), 'install'));
    if (st.running) controls.append(action(tx('Stop', 'Zastavit'), 'stop'));
    else if (st.installed) { controls.append(action(tx('Check hardware and size', 'Ověřit hardware a velikost'), 'plan')); if (localPlan && !localPlan.blocked) controls.append(action(tx('Download and start', 'Stáhnout a spustit'), 'start')); }
    const box = el('details', {}, el('summary', {}, tx('Strata, another engine for large models', 'Strata, jiný motor pro velké modely')), row('Strata', st.model || `Control ${st.version}`, controls),
      ...(localPlan ? [el('p', { role: 'status' }, localPlan.estimated), ...localPlan.warnings.map((text) => el('p', { 'data-warn': '' }, text))] : []),
      ...(st.installed ? [setting('family', tx('Model family', 'Rodina modelu'), [['qwen4-35b-a3b', 'Qwen4-35B-A3B'], ['qwen36', 'Qwen3.6-35B-A3B']]), setting('build', tx('Model build', 'Varianta modelu'), choices(st.builds[localForm.family])),
        setting('context', tx('Context length', 'Délka kontextu'), [4096, 8192, 16384, 32768, 65536, 131072].map((n) => [n, `${n / 1024}K`])), setting('parallel', tx('Parallel requests', 'Souběžné požadavky'), choices([1, 2, 4, 8])),
        setting('vision', tx('Image input', 'Vstup obrázků'), [['off', tx('Off', 'Vypnuto')], ['gpu', 'GPU'], ['cpu', 'CPU']]), setting('kv', tx('Context cache format', 'Formát mezipaměti kontextu'), choices(['int8', 'q4_0'])),
        setting('tune', tx('Hardware tuning', 'Ladění výkonu'), [['skip', tx('Default', 'Výchozí')], ['quick', tx('Quick', 'Rychlé')], ['thorough', tx('Thorough', 'Důkladné')]])] : []));
    box.open = strataMore || st.running || !!st.phase; box.addEventListener('toggle', () => { strataMore = box.open; }); return [box];
  }

  const sections = {
    general: () => {
      const lang = el('select', { 'data-lang-select': '', 'aria-label': T.language }, el('option', { value: 'cs' }, 'Čeština'), el('option', { value: 'en' }, 'English'));
      lang.value = state.lang;
      lang.addEventListener('change', () => ask('lang', lang.value));
      // OpenCode si motiv drží v localStorage a mění ho hned po události storage; hlavní proces přebarví ostatní okna
      const themeKey = 'opencode-color-scheme';
      const theme = el('select', { 'aria-label': T.theme, 'data-theme-select': '' }, ...Object.entries(T.themes).map(([v, label]) => el('option', { value: v }, label)));
      theme.value = localStorage.getItem(themeKey) || 'system';
      theme.addEventListener('change', () => {
        localStorage.setItem(themeKey, theme.value);
        window.dispatchEvent(new StorageEvent('storage', { key: themeKey, newValue: theme.value }));
        ask('colorScheme', theme.value);
      });
      const name = el('input', { type: 'text', maxlength: '40', placeholder: state.profile.auto, 'aria-label': T.profileName, 'data-profile-name': '', spellcheck: 'false' });
      name.value = state.profile.custom;
      const saveName = async () => { await act('profileName', name.value); window.dispatchEvent(new Event('czek-profile')); };
      name.addEventListener('change', () => { if (name.value.trim() !== (state.profile.custom || '')) saveName(); }); // uloží se samo po opuštění pole i Enterem
      return [checkUpdateRow(), menuRow('menu.wizard'), row(T.profileName, T.profileNameD, name),
        row(T.theme, T.themeD, theme), row(T.language, T.languageD, lang),
        row(tx('Zoom','Zvětšení'), '', el('div', {'data-shortcuts':''}, ...[['zoomOut','−'],['zoomReset','100%'],['zoomIn','+']].map(([key,label])=>{
          const b=button(label,()=>act('menu','menu.'+key));
          b.setAttribute('aria-label',state.menu['menu.'+key]?.label||label);return b;
        }))), menuRow('menu.background'), menuRow('menu.startup'), menuRow('menu.fullscreen'),
        row(T.ocSettings, T.ocSettingsD, button(T.open, () => { close(); document.querySelector('[data-component="sidebar-rail"] button[data-icon="settings-gear"]')?.click(); }))];
    },
    plans: () => [
      el('p', { 'data-lead': '' }, tx('Sign in to what you already pay for. It works in the chat on the limits of your plan, never on the paid API. Only the service\'s own program keeps the sign-in.', 'Přihlas, co už platíš. Pracuje v chatu na limity tvého plánu, nikdy na placené API. Přihlášení si drží jen program té služby.')),
      ...agentRows(),
      el('p', { 'data-lead': '', 'data-foot': '' }, tx('Google moved Gemini for personal accounts from Gemini CLI to Antigravity, so Gemini works through it. Ask Claude for an artifact in the chat and its original window opens by itself: it makes a real artifact on claude.ai, including 3D models, and shows it next to the chat.', 'Google převedl Gemini pro osobní účty z Gemini CLI do Antigravity, proto Gemini pracuje přes ni. Řekni si Claudovi v chatu o artifact a otevře se samo jeho původní okno: udělá skutečný artifact na claude.ai, i 3D model, a ukáže ho vedle chatu.')),
      el('h2', {}, tx('Other plans, through OpenCode', 'Další předplatné, přes OpenCode')),
      el('p', { 'data-lead': '' }, tx('Here the plan only supplies the model, the work is done by the czek-ai agent.', 'Tady plán dodá jen model, práci dělá agent czek-ai.')),
      ...accountRows()],
    keys: connections,
    usage: usageRows,
    localai: localAiRows,
    models: () => [
      el('p',{'data-lead':''},tx('Choose a model or tier beside the chat box. Manage the choices here.','Model nebo skupinu vybereš u zprávy. Tady upravíš nabídku.')),
      detail(tx('Model library','Knihovna modelů'),tx('Available models and providers','Dostupné modely a poskytovatelé'),'models'),
      detail(tx('Tier order','Pořadí v tierech'),tx('Choose which model runs first in each tier','Který model se použije v každé skupině jako první'),'tiers'),
      menuRow('menu.race'), menuRow('menu.reload'),
      el('details', {}, el('summary', {}, tx('For advanced users', 'Pro pokročilé')), ...[menuRow('menu.zen')].filter(Boolean),
        detail(tx('Routing','Směrování'),tx('OpenCode and proxy','OpenCode a proxy'),'opencode'), ...[menuRow('menu.omni')].filter(Boolean))],
    agent: () => ['menu.caveman', 'menu.ongoing', 'menu.claudeRules', 'menu.bypass', 'menu.presets', 'menu.teacherDefault', 'menu.allSkills', 'menu.skills'].map(menuRow),
    // Web AI (fáze 4): varování + hlavní přepínač + přepínače služeb se stavem z enginu. Výchozí stav VYPNUTO.
    webai: () => {
      const w = state.webai || {};
      const st = (s) => (s.enabled ? (s.status ? T.webaiSt[s.status] || s.status : T.webaiNoState) : T.webaiSvcOff);
      return [
        el('p', { 'data-lead': '' }, T.webaiLead),
        el('p', { 'data-warn': '' }, T.webaiWarn),
        row(T.webaiOn, T.webaiOnD, toggle(T.webaiOn, w.enabled, (v) => act('webaiSet', { enabled: v }))),
        ...(w.services || []).map((s) => {
          // Přihlásit/Vyzkoušet (fáze 4): Přihlásit otevře stránku služby v panelu Prohlížeč (přihlášení dělá
          // jen uživatel), Vyzkoušet pošle malý testovací dotaz přes frontu služby a ukáže stav. Tlačítka jsou
          // vidět i při vypnutém Web AI – odpověď pak řekne, že služba není zapnutá (žádný provoz ven).
          const sbtn = (label, attr, run) => {
            const b = el('button', { type: 'button', 'data-btn': '', [attr]: s.id }, label);
            b.addEventListener('click', async () => { b.disabled = true; try { await run(); } finally { b.disabled = false; } });
            return b;
          };
          return row(s.name, s.url + ' · ' + st(s),
            el('div', { 'data-service': s.id, 'data-keyline': '' },
              sbtn(T.webaiLogin, 'data-webai-login', () => act('webaiLogin', { service: s.id })),
              sbtn(T.webaiTry, 'data-webai-try', () => act('webaiTry', { service: s.id })),
              toggle(s.name, s.enabled, (v) => act('webaiSet', { service: s.id, serviceEnabled: v }))));
        }),
      ];
    },
    sync: () => {
      const s = state.sync;
      return [
        row(T.syncOn, T.syncOnD, toggle(T.syncOn, s.enabled, (v) => act('syncSet', { enabled: v }))),
        ...(s.enabled ? [row(T.syncKeys, T.syncKeysD, toggle(T.syncKeys, s.keys, (v) => act('syncSet', { keys: v })))] : []),
        s.ready !== false ? null : el('p', { 'data-warn': '' }, T.needGh),
        ...(s.enabled ? [
        row(T.repo, s.repo || '—', s.enabled && !s.running ? button(T.syncNow, () => act('syncNow')) : null),
        row(T.last, s.running ? T.syncing : s.error ? T.failed + s.error : (s.at ? new Date(s.at).toLocaleString() + (s.summary ? ' · ' + s.summary : '') : T.never)),
        row(T.device, s.device.name + ' · ' + s.device.id + ' — ' + T.deviceD)] : []),
        el('h2', {}, T.projects), ...projectRows(),
      ];
    },
    projects: () => sections.sync(), // dřívější samostatná stránka
  };
  const projectRows = () => [
      row(T.auto, T.autoD, toggle(T.auto, state.projects.auto, (v) => act('projectsAuto', v))),
      ...(state.projects.list.length ? state.projects.list.map((p) => row(p.name, p.dir + (p.status ? ' — ' + p.status : ''), button(T.backup, () => act('projectBackup', p.dir))))
        : [el('p', { 'data-lead': '' }, state.projects.loading ? T.loading : T.noProjects)]),
    ];
  // Záznam všeho: kolik zabírá, přehled toho, co nefungovalo, složka a smazání (na dvě kliknutí)
  let indexing = false;
  const traceRow = () => {
    if (!state.menu['menu.logAll']?.checked && !traceInfo?.bytes) { if (!traceInfo && !indexing) ask('trace').then((r) => { traceInfo = r?.info || { bytes: 0 }; if (traceInfo.bytes) draw(); }); return null; }
    const size = el('small', {}), show = (i) => { traceInfo = i || traceInfo; const n = traceInfo?.bytes || 0; size.textContent = tx('Takes ', 'Zabírá ') + (n >= 1e9 ? (n / 1e9).toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' GB' : Math.max(n ? 1 : 0, Math.round(n / 1e6)) + ' MB') + '.'; };
    show(); if (!indexing) ask('trace').then((r) => show(r?.info)); let sure = 0;
    const del = button(tx('Delete', 'Smazat'), async () => { if (Date.now() - sure > 5000) { sure = Date.now(); del.textContent = tx('Really delete?', 'Opravdu smazat?'); setTimeout(() => { del.textContent = tx('Delete', 'Smazat'); }, 5000); return; } sure = 0; show((await ask('trace', 'clear'))?.info); del.textContent = tx('Deleted', 'Smazáno'); });
    const rep = button(tx('Overview', 'Přehled'), async () => { const old = rep.textContent; rep.textContent = tx('Reading…', 'Čtu…'); const r = await ask('trace', 'report'); rep.textContent = old; if (r?.error) size.textContent = T.failed + r.error; });
    const r = row(tx('The recording', 'Záznam'), tx('The overview of the last hour says what failed, what was slow and what you saw in the chat.', 'Přehled za poslední hodinu řekne, co selhalo, co bylo pomalé a co bylo v chatu vidět.'), el('div', { 'data-trace': '' }, rep, button(tx('Folder', 'Složka'), () => ask('trace', 'open')), del)); r.firstChild?.append?.(size); return r;
  };
  Object.assign(sections, {
    data: () => [detail(tx('Advanced','Pokročilé'),tx('Temperature, port and the full automatic mode.','Teplota modelů, port a plný automatický režim.'),'advanced'), detail(tx('Diagnostics','Diagnostika'),tx('State of the parts of the app and their messages.','Stav jednotlivých částí appky a jejich hlášení.'),'diag'), ...['menu.monitor', 'menu.logAll'].map(menuRow), traceRow(), ...[...(state.menu['menu.logAll']?.checked ? [] : ['menu.fullLog']), 'menu.openLogs', 'menu.selfReport', 'menu.bench', 'menu.shareStats', 'menu.publicTier'].map(menuRow)],
    about: () => [menuRow('menu.about'), menuRow('menu.reloadPage'), menuRow('menu.devtools'),
      row(T.quit, '', button(T.quit, () => ask('menu', 'menu.quit')))],
  });
  // pořadí v levém sloupci; mezera odděluje modely, práci agenta a věci pro zvědavé
  const NAV = [['general'], ['plans', 'keys', 'localai', 'usage', 'models'], ['agent', 'sync'], ['webai', 'data', 'about']];

  // ---- Hledání: řádky z krátkých stránek se přečtou, dlouhé (klíče, předplatné, lokální AI) mají jména a slova
  let find = '';
  const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const index = () => {
    const out = [], add = (id, title, more = '') => { if (title) out.push({ id, title, text: plain(title + ' ' + more + ' ' + T[id]) }); };
    indexing = true;
    try {
      for (const id of ['general', 'models', 'agent', 'sync', 'webai', 'data', 'about']) { let rows = []; try { rows = sections[id]().filter(Boolean); } catch {} for (const n of rows) for (const r of n.matches?.('[data-row]') ? [n] : n.querySelectorAll?.('[data-row]') || []) add(id, r.querySelector('b')?.textContent, r.querySelector('p')?.textContent); }
    } finally { indexing = false; }
    for (const p of state.providers) add('keys', p.name, 'klic key api ' + p.id);
    for (const p of ['Claude', 'ChatGPT', 'Gemini', 'GitHub Copilot', 'SuperGrok', 'Poe', 'GitLab Duo']) add('plans', p, 'predplatne ucet prihlasit plan subscription sign in login codex antigravity');
    add('usage', T.usage, 'limity zbyva spotreba tokeny limits left tokens'); for (const [t, w] of [[T.localai, 'offline bez internetu stahnout model gpu graficka karta ram'], [tx('Context', 'Kontext'), 'delka length'], [tx('Thinking', 'Přemýšlení'), 'reasoning'], ['Ollama, LM Studio', 'server'], [tx('Another computer in the network', 'Jiný počítač v síti'), 'server strata']]) add('localai', t, w);
    return out;
  };
  const results = () => {
    const words = plain(find).split(/\s+/).filter(Boolean), hits = index().filter((x) => words.every((w) => x.text.includes(w))).sort((a, b) => plain(b.title).startsWith(words[0]) - plain(a.title).startsWith(words[0])).slice(0, 14);
    return hits.length ? hits.map((h) => { const b = el('button', { type: 'button', 'data-hit': h.id }, el('b', {}, h.title), el('span', {}, T[h.id])); b.addEventListener('click', () => show(h)); return b; }) : [el('p', { 'data-lead': '', role: 'status' }, T.nothing)];
  };
  // otevře stránku a na chvíli zvýrazní nalezený řádek; stránky s daty z hlavního procesu se dokreslují, proto víc pokusů
  function show(h) {
    find = ''; const box = root.querySelector('[data-find]'); if (box) box.value = ''; if (h.id === 'localai') lai = null; section = h.id; message = ''; if (h.id === 'keys') { filter = h.title; savedOnly = false; } draw(); root.querySelector('[data-main]').scrollTop = 0;
    let tries = 0; const mark = () => { const r = root && [...root.querySelectorAll('[data-main] [data-row]')].find((x) => x.querySelector('b')?.textContent.startsWith(h.title)); if (!r) { if (root && section === h.id && tries++ < 20) setTimeout(mark, 200); return; } const d = r.closest('details'); if (d) d.open = true; r.scrollIntoView({ block: 'center' }); r.setAttribute('data-found', ''); r.querySelector('button, input, select')?.focus({ preventScroll: true }); setTimeout(() => r.removeAttribute('data-found'), 1800); }; mark();
  }

  let polling = 0;
  // synchronizace běží, nebo hlavní proces ještě něco zjišťuje → zeptat se znovu; překreslí se jen stránky, kterých se to týká
  function poll() {
    if (polling || !root || !(state?.partial || (section === 'sync' && state?.sync.running))) return;
    polling = setTimeout(async () => {
      const r = await ask('get');
      polling = 0;
      if (!root) return;
      if (r && !r.error) state = r;
      if (section === 'sync' || section === 'projects') draw(); else poll();
    }, 1500);
  }
  // Otevřené nastavení drží kurzor u sebe: OpenCode si ho po načtení modelů bere do pole zprávy a psaný klíč by skončil v chatu.
  let lastIn = null;
  document.addEventListener('focusin', (e) => {
    if (!root?.isConnected) return;
    if (root.contains(e.target)) { lastIn = e.target; return; }
    if (e.target.closest?.('[role="dialog"], [role="menu"], [role="listbox"], dialog, [data-czek-br]')) return;
    (lastIn?.isConnected ? lastIn : root).focus({ preventScroll: true });
  });
  function draw() {
    if (!root) return;
    poll();
    const nav = root.querySelector('[data-nav]');
    nav.querySelectorAll('button[data-section]').forEach((b) => b.toggleAttribute('data-active', !find.trim() && b.dataset.section === section));
    const main = root.querySelector('[data-main]');
    const scroll = main.scrollTop, had = document.activeElement;
    if (!state) { main.replaceChildren(el('div', { 'data-column': '' }, el('p', { 'data-lead': '' }, message || T.loading))); return; }
    // rozepsaný klíč překreslení nesmaže (uložení jednoho klíče chvíli trvá a uživatel mezitím píše další)
    const keyOf = (i) => i?.closest?.('[data-provider]')?.dataset.provider, typed = drawn === section ? new Map([...main.querySelectorAll('[data-provider] input')].filter((i) => i.value && i.type === 'password').map((i) => [keyOf(i), i.value])) : new Map(), inKey = drawn === section && had?.type === 'password' ? keyOf(had) : ''; drawn = section;
    main.replaceChildren(el('div', { 'data-column': '' }, el('h1', { 'data-top': '' }, find.trim() ? T.found : T[section]),
      message ? el('p', { 'data-warn': '', role: 'status' }, message) : null, ...(find.trim() ? results() : sections[section]().filter(Boolean))));
    for (const r of typed.size || inKey ? main.querySelectorAll('[data-provider]') : []) { const i = r.querySelector('input[type=password]'); if (!i) continue; if (typed.has(r.dataset.provider)) i.value = typed.get(r.dataset.provider); if (inKey === r.dataset.provider) i.focus({ preventScroll: true }); }
    main.scrollTop = scroll;
    if (had?.isConnected && main.contains(had) && document.activeElement !== had) had.focus({ preventScroll: true }); // přehled tierů se jen přesune, fokus s ním
  }

  function close() {
    if (root) { ask('settingsOpen', false); document.documentElement.removeAttribute('data-czek-over'); }
    root?.remove(); root = null; filter = ''; savedOnly = false; accounts = null; clearTimeout(accTimer); accTimer = 0; agents = null; clearTimeout(agTimer); agTimer = 0; usage = null; clearTimeout(usageTimer); usageTimer = 0; tierData = null; tierKey = ''; clearTimeout(tierTimer); tierTimer = 0;
    clearTimeout(polling); polling = 0; clearTimeout(laiTimer); lai = null; laiSig = ''; traceInfo = null;
    document.querySelector('form [contenteditable=true]')?.focus();
  }

  async function open(which) {
    section = which === 'projects' ? 'sync' : sections[which] ? which : 'general'; find = '';
    message = '';
    if (!root) {
      const back = el('button', { type: 'button', 'data-back': '' }, '← ' + T.back);
      back.addEventListener('click', close);
      const nav = el('nav', { 'data-nav': '' }, back, el('strong', {}, T.title));
      const box = el('input', { type: 'search', 'data-find': '', placeholder: T.search, 'aria-label': T.search, spellcheck: 'false' });
      box.addEventListener('input', () => { find = box.value; draw(); });
      box.addEventListener('keydown', (e) => { if (e.key === 'Enter') root.querySelector('[data-hit]')?.click(); else if (e.key === 'Escape' && box.value) { e.stopPropagation(); box.value = find = ''; draw(); } else if (e.key === 'ArrowDown') { e.preventDefault(); root.querySelector('[data-hit]')?.focus(); } });
      nav.append(box);
      for (const [gi, group] of NAV.entries()) for (const [i, id] of group.entries()) {
        const b = el('button', { type: 'button', 'data-section': id, ...(gi && !i ? { 'data-gap': '' } : {}) }, T[id]);
        b.addEventListener('click', () => { section = id; message = ''; find = box.value = ''; if (id === 'localai') lai = null; draw(); root.querySelector('[data-main]').scrollTop = 0; });
        nav.append(b);
      }
      root = el('div', { 'data-czek-settings': '', role: 'dialog', 'aria-label': T.title }, nav, el('main', { 'data-main': '' }));
      // OpenCode při psaní mimo pole přeskakuje do promptu – klávesy z nastavení se ven nepouští
      root.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') close(); });
      document.body.append(root);
      ask('settingsOpen', true); document.documentElement.setAttribute('data-czek-over', '');
      root.tabIndex = -1;
      root.focus();
    }
    draw();
    const r = await ask('get');
    if (r && !r.error) state = r; else message = T.failed + ((r && r.error) || '');
    draw();
  }

  window.__czekOpenSettings = open;
  window.__czekSettingsPage = () => (root ? section : null);
}

function settingsScript(lang) {
  return `(${page.toString()})(${JSON.stringify(TEXT[lang] || TEXT.en)});`;
}

const SETTINGS_CSS = `
/* Automatické focus() z OpenCode nemá opustit nastavení ani v neaktivním okně. */
body:has(> [data-czek-settings]) { --czek-inert: inert; --czek-br-z: 201; }
[data-component="prompt-input"], form [contenteditable="true"]:not([data-czek-settings] *) { interactivity: var(--czek-inert, inherit); }
[data-czek-settings] { position: fixed; inset: 0; z-index: 200; display: flex; background: var(--background-base); color: var(--text-base); font-size: 14px; line-height: 20px; outline: none; -webkit-app-region: no-drag; app-region: no-drag; }
/* Native browser content already sits above Settings. Its toolbar must sit there too. */
body > [data-czek-br] { z-index: var(--czek-br-z, 44); }
[data-czek-settings] [hidden] { display: none !important; }
/* nabídka: stejný tón a stejné řádky jako panel chatů */
[data-czek-settings] [data-nav] { display: flex; flex-direction: column; gap: 1px; flex: 0 0 232px; padding: 12px 10px; overflow-y: auto; border-right: 1px solid var(--v2-border-border-muted); background: var(--v2-background-bg-deep); font-size: 13px; }
[data-czek-settings] [data-nav] strong { padding: 20px 10px 8px; color: var(--text-strong); font-size: 15px; line-height: 20px; font-weight: 600; }
[data-czek-settings] [data-nav] button { flex: none; height: 32px; padding: 0 10px; border: 0; border-radius: 6px; background: transparent; color: var(--text-base); font: inherit; text-align: left; white-space: nowrap; cursor: pointer; }
[data-czek-settings] [data-nav] button:hover { background: var(--surface-base-hover); color: var(--text-strong); }
[data-czek-settings] [data-nav] button[data-gap] { margin-top: 14px; }
[data-czek-settings] [data-nav] [data-find] { flex: none; width: 100%; margin: 0 0 10px; }
[data-czek-settings] [data-hit] { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; width: 100%; padding: 12px; border: 0; border-bottom: 1px solid var(--v2-border-border-muted); background: transparent; color: var(--text-strong); font: inherit; font-size: 14px; text-align: left; cursor: pointer; }
[data-czek-settings] [data-hit]:is(:hover, :focus-visible) { background: var(--surface-base-hover); }
[data-czek-settings] [data-hit] b { font-weight: 600; }
[data-czek-settings] [data-hit] span { flex: none; color: var(--text-weak); font-size: 13px; }
[data-czek-settings] [data-row][data-found] { box-shadow: inset 3px 0 0 var(--czek-accent); padding-left: 12px; }
[data-czek-settings] h3[data-rest] { margin: 26px 0 4px; color: var(--text-weak); font-size: 13px; font-weight: 600; }
[data-czek-settings] [data-nav] button[data-active] { background: var(--surface-base-active); color: var(--text-strong); }
[data-czek-settings] [data-back] { color: var(--text-weak) !important; }
[data-czek-settings] [data-main] { flex: 1; min-width: 0; margin-top: var(--czek-tools-top, 40px); overflow-y: auto; overscroll-behavior: contain; scrollbar-gutter: stable; scrollbar-width: thin; scrollbar-color: var(--border-strong-base) transparent; }
[data-czek-settings] [data-column] { max-width: 760px; margin: 0 auto; padding: 8px 32px 64px; }
[data-czek-settings] h1 { margin: 0 0 12px; color: var(--text-strong); font-size: 24px; line-height: 30px; font-weight: 650; letter-spacing: -.01em; }
[data-czek-settings] h2 { margin: 32px 0 4px; color: var(--text-strong); font-size: 15px; line-height: 20px; font-weight: 600; }
[data-czek-settings] h1:where([data-top]) + h2 { margin-top: 20px; }
[data-czek-settings] [data-update-action]:not(:empty) { margin-left: 8px; }
[data-czek-settings] [data-lead] { max-width: 68ch; margin: 0 0 8px; color: var(--text-weak); font-size: 13px; }
[data-czek-settings] [data-warn] { margin: 8px 0; padding: 10px 12px; border: 1px solid var(--czek-accent); border-radius: 6px; color: var(--text-strong); }
/* řádek = popis vlevo, ovládání vpravo, mezi řádky jen linka */
[data-czek-settings] [data-row] { display: flex; align-items: center; justify-content: space-between; gap: 24px; min-height: 60px; padding: 12px 0; border-bottom: 1px solid var(--v2-border-border-muted); }
[data-czek-settings] [data-text] { flex: 1; min-width: 0; }
[data-czek-settings] [data-text] b { color: var(--text-strong); font-weight: 500; }
[data-czek-settings] [data-text] p { max-width: 62ch; margin: 2px 0 0; color: var(--text-weak); font-size: 13px; line-height: 19px; overflow-wrap: anywhere; }
[data-czek-settings] [data-ok] { display: inline-block; width: 7px; height: 7px; margin-left: 8px; border-radius: 50%; background: var(--icon-success-base, #5fae6e); }
[data-czek-settings] [data-ok][data-bad] { background: var(--icon-critical-base, #d5544a); }
[data-czek-settings] [data-keytest] { color: var(--text-strong); }
[data-czek-settings] [data-keytest][data-bad] { color: var(--text-on-critical-base, #d5544a); }
[data-czek-settings] :is([data-btn], select, input) { height: 32px; padding: 0 12px; border: 1px solid var(--v2-border-border-base); border-radius: 6px; background: transparent; color: var(--text-strong); font: inherit; font-size: 13px; }
[data-czek-settings] input { background: var(--surface-base); }
[data-czek-settings] input::placeholder { color: var(--text-weak); }
[data-czek-settings] [data-btn] { flex-shrink: 0; cursor: pointer; }
[data-czek-settings] :is([data-btn], select):hover { background: var(--surface-base-hover); }
[data-czek-settings] [data-btn]:disabled { opacity: 0.5; cursor: default; }
[data-czek-settings] [data-btn][aria-pressed="true"] { background: var(--surface-base-active); }
[data-czek-settings] select:is(select, [data-btn]), [data-czek-settings] select:is(select, [data-btn]):hover { appearance: none; padding-right: 32px; background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' fill='none' stroke='%23868a91' stroke-width='1.5'%3E%3Cpath d='m3 4.5 3 3 3-3'/%3E%3C/svg%3E"); background-repeat: no-repeat; background-position: right 10px center; }
[data-czek-settings] select option { background: var(--background-base); }
[data-czek-settings] [data-keyline] { display: flex; gap: 8px; flex: 0 1 460px; max-width: 100%; justify-content: flex-end; }
[data-czek-settings] [data-keyline] input { flex: 1; min-width: 135px; }
[data-czek-settings] [data-account] [data-keyline] { flex: 0 0 auto; flex-wrap: wrap; }
[data-czek-settings] [data-state] { flex: none; color: var(--text-weak); font-size: 13px; font-variant-numeric: tabular-nums; }
[data-czek-settings] [data-state]::before { content: ''; display: inline-block; width: 7px; height: 7px; margin-right: 8px; border-radius: 50%; background: var(--text-weaker); }
[data-czek-settings] [data-state="ok"]::before { background: var(--icon-success-base, #5fae6e); }
[data-czek-settings] [data-state="limit"]::before { background: var(--czek-accent); }
[data-czek-settings] [data-prog] { margin-left: 8px; color: var(--text-weak); font-weight: 400; font-size: 13px; }
[data-czek-settings] [data-agent] { align-items: flex-start; padding: 16px 0; }
[data-czek-settings] [data-agent] > [data-keyline] { flex: 0 0 auto; flex-wrap: wrap; }
[data-czek-settings] [data-agent] code { font-size: 12px; }
[data-czek-settings] [data-foot] { margin-top: 16px; }
[data-czek-settings] [data-lai-mark] { margin-left: 10px; color: var(--text-weak); font-size: 12px; font-weight: 400; }
[data-czek-settings] [data-lai-mark="live"]::before { content: ''; display: inline-block; width: 7px; height: 7px; margin-right: 6px; border-radius: 50%; background: var(--icon-success-base, #5fae6e); }
[data-czek-settings] [data-lai-model] > [data-keyline] { flex: 0 0 auto; align-items: center; }
[data-czek-settings] [data-lai-job] { display: grid; gap: 6px; width: 290px; font-size: 13px; color: var(--text-base); font-variant-numeric: tabular-nums; }
[data-czek-settings] [data-lai-job] progress { width: 100%; height: 4px; appearance: none; border: 0; border-radius: 2px; overflow: hidden; background: var(--v2-border-border-muted); }
[data-czek-settings] [data-lai-job] progress::-webkit-progress-bar { background: var(--v2-border-border-muted); }
[data-czek-settings] [data-lai-job] progress::-webkit-progress-value { background: var(--czek-accent); }
[data-czek-settings] [data-btn][data-main-btn] { border-color: transparent; background: var(--czek-accent-strong, #f2b632); color: var(--czek-on-accent, #1b1c1e); }
[data-czek-settings] [data-btn][data-main-btn]:hover { background: var(--czek-accent-strong, #f2b632); filter: brightness(1.06); }
[data-czek-settings] main details > summary { padding: 14px 0; cursor: pointer; color: var(--text-base); font-size: 13px; }
[data-czek-settings] [data-fail] { color: var(--text-strong); }
[data-czek-settings] [data-more] { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 16px; margin-top: 8px; font-size: 13px; color: var(--text-strong); }
[data-czek-settings] [data-more] [data-btn] { height: 26px; padding: 0; border: 0; border-radius: 3px; color: var(--text-base); text-decoration: underline; text-decoration-color: var(--v2-border-border-base); text-underline-offset: 3px; }
[data-czek-settings] [data-more] [data-btn]:hover { background: transparent; color: var(--text-strong); text-decoration-color: currentColor; }
[data-czek-settings] [data-code] { justify-content: flex-start; margin-top: 6px; }
[data-czek-settings] [data-trace] { display: flex; gap: 8px; flex: none; }
[data-czek-settings] [data-row] [data-left] { margin-top: 6px; font-variant-numeric: tabular-nums; }
[data-czek-settings] [data-fuel] { display: block; max-width: 320px; height: 4px; margin-top: 6px; border-radius: 2px; background: var(--surface-base-active); overflow: hidden; }
[data-czek-settings] [data-fuel] i { display: block; height: 100%; background: var(--text-weak); }
[data-czek-settings] [data-fuel="low"] i { background: var(--czek-accent); }
[data-czek-settings] [data-tv-list] [data-say] small { display: block; color: var(--text-weaker); font-size: 12px; font-variant-numeric: tabular-nums; }
/* Tabule modelů: minulý | aktuální | fronta, pod nimi na dně všechny modely tieru (žlutá = aktuální, světlá = připravený, tmavá = teď nejde) */
[data-czek-settings] [data-tv-card] { margin: 12px 0; border: 1px solid var(--v2-border-border-muted); border-radius: 8px; background: var(--surface-base); overflow: hidden; }
[data-czek-settings] [data-tv-tabs] { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); border-bottom: 1px solid var(--v2-border-border-muted); }
[data-czek-settings] [data-tv-tab] { min-width: 0; padding: 10px 12px 9px; border: 0; border-bottom: 2px solid transparent; background: transparent; color: var(--text-weak); font: inherit; font-size: 12px; line-height: 17px; text-align: left; cursor: pointer; }
[data-czek-settings] [data-tv-tab] + [data-tv-tab] { border-left: 1px solid var(--v2-border-border-muted); }
[data-czek-settings] [data-tv-tab] :is(b, span) { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[data-czek-settings] [data-tv-tab] b { color: var(--text-base); font-size: 13px; line-height: 19px; font-weight: 600; }
[data-czek-settings] [data-tv-tab]:hover { background: var(--surface-base-hover); }
[data-czek-settings] [data-tv-tab][aria-selected="true"] { border-bottom-color: var(--czek-accent-strong); }
[data-czek-settings] [data-tv-tab][aria-selected="true"] b { color: var(--text-strong); }
[data-czek-settings] [data-tv-card] :is([data-tv-tab], [data-tv-head]):focus-visible { outline-offset: -2px; }
[data-czek-settings] [data-tv-board] { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr) minmax(0, 1.15fr); min-height: 224px; }
[data-czek-settings] [data-tv-board] h3 { margin: 0 0 14px; color: var(--text-weak); font-size: 12px; line-height: 17px; font-weight: 500; }
[data-czek-settings] [data-tv-board] p { margin: 8px 0 0; color: var(--text-weak); font-size: 12px; line-height: 17px; }
[data-czek-settings] [data-tv-side] { min-width: 0; padding: 14px 16px 16px; }
[data-czek-settings] [data-tv-board] svg { display: block; flex: none; width: calc(var(--w) * var(--cell, 9px)); fill: currentColor; }
[data-czek-settings] [data-tv-piece] { display: flex; flex-direction: column; gap: 8px; min-width: 0; color: var(--text-weak); font-size: 12px; line-height: 17px; }
[data-czek-settings] [data-tv-piece] > div { min-width: 0; }
[data-czek-settings] [data-tv-piece] :is(b, span) { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
[data-czek-settings] [data-tv-piece] b { color: var(--text-base); font-size: 13px; line-height: 19px; font-weight: 500; }
[data-czek-settings] [data-tv-side="prev"] svg { --cell: 12px; color: var(--v2-border-border-base); }
[data-czek-settings] [data-tv-side="next"] ol { display: grid; gap: 10px; margin: 0; padding: 0; list-style: none; }
[data-czek-settings] [data-tv-side="next"] li { display: grid; grid-template-columns: 38px minmax(0, 1fr); align-items: center; gap: 12px; }
[data-czek-settings] [data-tv-side="next"] li:first-child b { color: var(--text-strong); font-weight: 600; }
[data-czek-settings] [data-tv-side="next"] li:first-child svg { color: var(--text-strong); }
[data-czek-settings] [data-tv-now] { display: flex; flex-direction: column; align-items: center; min-width: 0; padding: 14px 16px 18px; border: solid var(--v2-border-border-muted); border-width: 0 1px; background: var(--v2-background-bg-deep); color: var(--text-base); font-size: 13px; line-height: 19px; text-align: center; }
[data-czek-settings] [data-tv-now] h3 { color: var(--text-strong); }
[data-czek-settings] [data-tv-now] svg { --cell: 26px; margin: auto 0 16px; color: var(--czek-accent-strong); }
[data-czek-settings] [data-tv-now] b { max-width: 100%; color: var(--text-strong); font-size: 18px; line-height: 24px; font-weight: 650; letter-spacing: -.01em; overflow-wrap: anywhere; }
[data-czek-settings] [data-tv-now] small { margin-top: 4px; color: var(--text-weak); font-size: 12px; font-variant-numeric: tabular-nums; }
[data-czek-settings] [data-tv-now] > :last-child { margin-bottom: auto; }
[data-czek-settings] [data-drop] svg { animation: czekDrop .22s cubic-bezier(.2, .8, .3, 1); }
@keyframes czekDrop { from { transform: translateY(-56px); opacity: 0; } }
[data-czek-settings] [data-strip] { display: flex; flex-wrap: wrap; gap: 2px; padding: 12px 16px 4px; border-top: 1px solid var(--v2-border-border-muted); }
[data-czek-settings] [data-strip] i { width: 9px; height: 9px; border-radius: 1.5px; background: var(--v2-border-border-base); }
[data-czek-settings] [data-strip] i:is([data-s="ready"], [data-s="flaky"], [data-s="slow"]) { background: var(--text-weak); }
[data-czek-settings] [data-strip] i[data-s="now"] { background: var(--czek-accent-strong); }
[data-czek-settings] [data-tv-head] { display: flex; align-items: center; gap: 10px; width: 100%; padding: 8px 16px 12px; border: 0; background: transparent; color: var(--text-weak); font: inherit; font-size: 13px; text-align: left; cursor: pointer; }
[data-czek-settings] [data-tv-head] span { color: var(--text-base); }
[data-czek-settings] [data-tv-head]:hover span { color: var(--text-strong); }
[data-czek-settings] [data-tv-head] em { margin-left: auto; font-style: normal; font-variant-numeric: tabular-nums; }
[data-czek-settings] [data-tv-head] > i { flex: none; width: 7px; height: 7px; margin: -4px 2px 0 4px; border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(45deg); }
[data-czek-settings] [data-tv-card][data-open] [data-tv-head] > i { margin-top: 4px; transform: rotate(-135deg); }
[data-czek-settings] [data-tv-list] { padding: 4px 8px 10px; border-top: 1px solid var(--v2-border-border-muted); }
[data-czek-settings] [data-tv-list] p { margin: 14px 8px 4px; color: var(--text-weak); font-size: 12px; }
[data-czek-settings] [data-tv-list] ol { margin: 0; padding: 0; list-style: none; }
[data-czek-settings] [data-tv-list] li { display: grid; grid-template-columns: 20px 7px minmax(0, 1.5fr) minmax(0, 1fr) 52px minmax(118px, auto); align-items: center; gap: 10px; min-height: 32px; padding: 3px 8px; border-radius: 6px; color: var(--text-weak); font-size: 13px; line-height: 18px; }
[data-czek-settings] [data-tv-list] li small { font-size: 12px; text-align: right; font-variant-numeric: tabular-nums; }
[data-czek-settings] [data-tv-list] li > i { width: 7px; height: 7px; border-radius: 50%; background: var(--text-weak); }
[data-czek-settings] [data-tv-list] li b { overflow: hidden; color: var(--text-base); font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }
[data-czek-settings] [data-tv-list] li > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[data-czek-settings] [data-tv-list] li [data-ms], [data-czek-settings] [data-tv-list] li [data-say] { text-align: right; font-variant-numeric: tabular-nums; }
[data-czek-settings] [data-tv-list] li[data-s="now"] { background: var(--surface-base-active); color: var(--text-base); }
[data-czek-settings] [data-tv-list] li[data-s="now"] b { color: var(--text-strong); font-weight: 600; }
[data-czek-settings] [data-tv-list] li[data-s="now"] > i { background: var(--czek-accent-strong); }
[data-czek-settings] [data-tv-list] li[data-next] [data-say] { color: var(--text-strong); }
[data-czek-settings] [data-off] li > i { background: var(--v2-border-border-base); }
[data-czek-settings] [data-off] li b { color: var(--text-weak); }
@media (max-width: 720px) { [data-czek-settings] [data-tv-list] li { grid-template-columns: 20px 7px minmax(0, 1fr) auto; } [data-czek-settings] [data-tv-list] li :is([data-ms], [data-from]) { display: none; } [data-czek-settings] [data-tv-tabs] { grid-auto-flow: row; grid-template-columns: repeat(3, minmax(0, 1fr)); } [data-czek-settings] [data-tv-board] { grid-template-columns: minmax(0, 1fr); } [data-czek-settings] [data-tv-now] { order: -1; border-width: 0 0 1px; } }
[data-czek-settings] [data-shortcuts] { display: flex; flex-wrap: wrap; gap: 6px; font-variant-numeric: tabular-nums; }
[data-czek-settings] [data-filter] { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0 4px; }
[data-czek-settings] [data-filter] input { flex: 1; min-width: 160px; }
[data-czek-settings] [data-provider] { flex-wrap: wrap; row-gap: 10px; }
[data-czek-settings] [data-provider] [data-keyline] { flex: 1 1 100%; flex-wrap: wrap; }
[data-czek-settings] [data-steps] { flex: 1 1 100%; margin: 0; padding: 10px 14px 10px 30px; border-radius: 6px; background: var(--surface-inset-base); color: var(--text-base); font-size: 13px; line-height: 1.5; }
[data-czek-settings] [data-steps] li { margin: 2px 0; }
[data-czek-settings] [data-gw-bar] { flex: 1 1 100%; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 13px; color: var(--text-weak); }
[data-czek-settings] [data-gw-state] { margin-right: auto; }
[data-czek-settings] [data-switch] { position: relative; flex: 0 0 36px; width: 36px; height: 20px; padding: 0; border: 0; border-radius: 10px; background: var(--czek-switch-off, #6a6e74); cursor: pointer; }
[data-czek-settings] [data-switch] i { position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: #fff; transition: transform 0.15s; }
[data-czek-settings] [data-switch][aria-checked="true"] { background: var(--czek-accent-strong); }
[data-czek-settings] [data-switch][aria-checked="true"] i { background: var(--czek-on-accent, #1b1c1e); transform: translateX(16px); }
[data-czek-settings] :is(button, input, select, a):focus-visible { outline: 2px solid var(--czek-accent); outline-offset: 2px; }
[data-czek-settings] [data-nav] button:focus-visible { outline-offset: -2px; }
@media (max-width: 850px) { [data-czek-settings] [data-row], [data-czek-settings] [data-keyline] { flex-wrap: wrap; } [data-czek-settings] [data-row] { gap: 10px 16px; } }
@media (max-width: 620px) {
  [data-czek-settings] { flex-direction: column; }
  [data-czek-settings] [data-nav] { flex: 0 0 auto; flex-direction: row; overflow-x: auto; scrollbar-width: none; margin-top: var(--czek-tools-top, 40px); padding: 8px; border-right: 0; border-bottom: 1px solid var(--v2-border-border-muted); }
  [data-czek-settings] [data-nav] strong { display: none; }
  [data-czek-settings] [data-main] { margin-top: 0; }
  [data-czek-settings] [data-column] { padding: 16px; }
}
@media (prefers-reduced-motion: reduce) { [data-czek-settings] [data-switch] i { transition: none; } [data-czek-settings] [data-drop] svg { animation: none; } }
`;

module.exports = { SETTINGS_CSS, settingsScript };
