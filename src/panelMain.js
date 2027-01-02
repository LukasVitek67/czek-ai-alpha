'use strict';
// Hlavní proces pro nastavení v okně OpenCode (src/ocSettings.js): stav, přepínače (tytéž jako v nabídce okna),
// klíče, synchronizace přes soukromý GitHub (src/sync.js) a zálohy projektů (src/projectBackup.js).
const WIZ_ORDER = require('./wizard').STEPS.map((x) => x.id);
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { PROVIDERS } = require('./providers');
const chatProviders = require('./chatProviders');
const CONNECTIONS = [...PROVIDERS, ...chatProviders.PROVIDERS];
const WIZARD = require('./wizard');
const SETUP = require('./setup');
const webaiProviders = require('./webai/providers'); // registry služeb Web AI (src/webai/providers.js)
const keysync = require('./keysync');
const sync = require('./sync');
const { profile, accountName } = require('./profile');
const { backupProject } = require('./projectBackup');

const MENU_KEYS = ['wizard', 'keys', 'models', 'omni', 'reload', 'skills', 'shareStats', 'publicTier', 'bench', 'fullLog', 'logAll', 'monitor', 'design', 'openLogs', 'selfReport', 'caveman', 'ongoing', 'bypass', 'presets', 'teacherDefault', 'zen', 'race', 'allSkills', 'about', 'background', 'startup', 'quit', 'classicLayout', 'claudeLook', 'reloadPage', 'zoomIn', 'zoomOut', 'zoomReset', 'fullscreen', 'devtools'].map((k) => 'menu.' + k);
const EVERY = 5 * 60e3;

let helpMarks = null; const helpShots = () => (helpMarks ||= JSON.parse(fs.readFileSync(path.join(__dirname, 'help', 'shots.json'), 'utf8')));

function createPanel(app) {
  const S = () => app.settings();
  let running = null;
  const tested = new Map(), saved = new Map(); // výsledky zkoušek klíčů a kdy se klíč uložil (id poskytovatele)
  let last = { at: 0, error: '', summary: '' };
  // Průvodce nastavením (src/setup.js, okno src/setupGuide.js): otevřený krok přežije načtení stránky, skrytá připomínka jen tohle spuštění
  let setupAt = null, remindMuted = false, account = null;
  const setupQuiet = () => !!process.env.ZDARMA_HIDDEN && process.env.CZEK_SETUP !== '1'; // testy ostatních částí appky
  const sawAccounts = (r) => { account = r?.ready ? r.list.some((a) => a.connected) : null; return r; };
  function setupState() {
    const s = S(), t = app.I18N.t, st = SETUP.status(s, { bad: app.badKeys?.().ids || [], account: account === true || !!app.agents?.anyOn() });
    if (account === null && app.accounts) { account = false; app.accounts.state().then(sawAccounts, () => { account = null; }); }
    return { steps: st.steps, done: st.done, total: st.total, finished: st.finished, keyCount: st.keys, enough: st.enough, at: setupAt,
      auto: !s.setup?.seen && !st.finished && !setupQuiet(), remind: !st.finished && !remindMuted && !setupQuiet(), lang: app.I18N.lang, look: s.colorScheme || 'system',
      keys: WIZARD.STEPS.filter((x) => x.id !== 'opencode').map((x) => ({ id: x.id, name: CONNECTIONS.find((p) => p.id === x.id)?.name || x.id, short: t(`wiz.${x.id}.short`), why: t(`wiz.${x.id}.why`), how: t(`wiz.${x.id}.how`).split('|'),
        adult: x.adult ? t('wiz.adult') : '', has: !!s.providers?.[x.id]?.key, test: s.providers?.[x.id]?.key ? tested.get(x.id) || null : null })) };
  }
  let ghReady = null;
  // testy: místní repozitář místo GitHubu; bez něj se z dočasného profilu na GitHub nikdy nesahá
  const testUrl = process.env.CZEK_SYNC_URL || '';
  const offline = !!process.env.ZDARMA_USER_DATA && !testUrl;

  function device() {
    if (!S().deviceId) { S().deviceId = 'pc-' + crypto.randomBytes(6).toString('hex'); app.saveSettings(); }
    return { id: S().deviceId, name: os.hostname(), platform: process.platform };
  }
  const originsFile = () => path.join(app.dataDir(), 'sync-origins.json');

  // běží na pozadí; při prvním spuštění OpenCode odpoví i za 40 s
  async function api(p) {
    const r = await require('./ocGet').ocGet(app.origin() + p, 120000);
    if (!r.ok) throw new Error(`OpenCode ${r.status} ${p}`);
    return r.json();
  }
  const opencode = {
    list: () => api('/experimental/session?limit=2000'),
    async read(id) {
      const info = await api(`/session/${id}`);
      const messages = await api(`/session/${id}/message?directory=${encodeURIComponent(info.directory || '')}`);
      return { info, messages };
    },
    async write(data) {
      const { findOpencode, serveEnv } = require('./opencodeServer');
      // složka z druhého počítače tu nemusí být → chat se otevře ve společné náhradní
      let dir = data.info.directory;
      if (!dir || !fs.existsSync(dir)) { dir = path.join(os.homedir(), 'czek-ai-chaty'); fs.mkdirSync(dir, { recursive: true }); }
      const bin = findOpencode();
      if (!bin) throw new Error('OpenCode není nainstalovaný');
      const file = path.join(app.dataDir(), 'sync-import.json');
      await fs.promises.writeFile(file, JSON.stringify({ ...data, info: { ...data.info, directory: dir } }));
      try { await sync.run(bin, ['import', file], { cwd: dir, env: { ...serveEnv(process.env), PWD: dir } }); } finally { await fs.promises.rm(file, { force: true }).catch(() => {}); }
    },
  };

  async function syncNow() {
    if (running) return running;
    running = (async () => {
      try {
        if (offline) throw new Error('v testovacím profilu je GitHub vypnutý');
        const repo = testUrl ? { url: testUrl, name: testUrl } : await sync.github.ensurePrivate(sync.REPO_NAME);
        S().sync = { ...S().sync, repo: repo.name };
        const r = await sync.syncOnce({
          dir: path.join(app.dataDir(), 'sync-repo'), url: repo.url, device: device(), oc: opencode, originsFile: originsFile(), log: app.log,
          keys: S().sync.keys === false ? null : {
            export: () => keysync.toExport(S()),
            merge: (j) => { const n = keysync.mergeObject(j, S()).length; if (n) { app.keysChanged(); app.saveSettings(); } return n; },
          },
        });
        last = { at: Date.now(), error: '', summary: `↓ ${r.pulled} · ↑ ${r.pushed}${r.keys ? ` · klíče +${r.keys}` : ''}${r.failed ? ` · ${r.failed} se nepřeneslo` : ''}` };
        app.log(`[sync] ${last.summary}`);
      } catch (e) {
        const slow = app.I18N.lang === 'en' ? 'OpenCode is not responding yet, try again in a moment.' : 'OpenCode ještě neodpovídá, zkus to za chvíli.';
        last = { at: Date.now(), error: e.name === 'TimeoutError' ? slow : e.message, summary: '' };
        app.log(`[sync] selhala: ${e.message}`);
      } finally { running = null; }
    })();
    return running;
  }

  async function projects() {
    let list = [];
    try { list = await opencode.list(); } catch { /* server ještě neběží */ }
    const dirs = [...new Set(list.map((s) => s.directory).filter((d) => d && fs.existsSync(d)))];
    return dirs.map((dir) => {
      const p = S().projectRepos?.[dir];
      return { dir, name: path.basename(dir), status: p?.error || (p?.url ? `zálohováno ${new Date(p.at).toLocaleString('cs-CZ')}` : '') };
    });
  }

  async function backup(dir) {
    const repos = S().projectRepos || (S().projectRepos = {});
    try {
      if (offline) throw new Error('v testovacím profilu je GitHub vypnutý');
      const r = await backupProject({ dir, github: sync.github, known: repos[dir]?.url });
      repos[dir] = { url: r.url, at: Date.now() };
      app.saveSettings();
      app.log(`[záloha] ${dir} → ${r.name} (${r.files} souborů${r.skipped.length ? `, vynecháno s klíči: ${r.skipped.length}` : ''})`);
      return `${r.name}: ${r.files} souborů${r.skipped.length ? ` · nenahrané kvůli klíčům: ${r.skipped.join(', ')}` : ''}`;
    } catch (e) {
      const same = repos[dir]?.error === e.message;
      repos[dir] = { ...repos[dir], error: e.message };
      app.log(`[záloha] ${dir}: ${e.message}`);
      if (!same) app.saveSettings();
      throw e;
    }
  }

  async function tick() {
    if (S().sync?.enabled) await syncNow();
    if (S().projectsAuto && !offline) for (const p of await projects()) await backup(p.dir).catch(() => {});
  }
  setTimeout(function loop() { tick().catch((e) => app.log(`[sync] ${e.message}`)).finally(() => setTimeout(loop, EVERY).unref?.()); }, 60e3).unref?.();

  function menuItems() {
    const all = app.menu().items.flatMap((m) => m.submenu.items);
    return Object.fromEntries(MENU_KEYS.map((k) => [k, all.find((i) => i.label === app.I18N.t(k) && i.visible !== false)]).filter(([, i]) => i));
  }

  const PROVIDER_GUIDES = {
    freellmapi: {
      cs: [
        'Spusť aplikaci FreeLLMAPI Desktop (pokud ji nemáš, najdeš ji na GitHubu: tashfeenahmed/freellmapi).',
        'Klikni na tlačítko „Panel brány“ — otevře se adresa http://127.0.0.1:31415.',
        'V panelu FreeLLMAPI připoj své free účty (Groq, Gemini, OpenRouter…) a v sekci API Keys zkopíruj sjednocený API klíč.',
        'Vlož klíč do pole níže a klikni na Uložit. czek-ai ho pak samo synchronizuje každou minutu.',
      ],
      en: [
        'Start the FreeLLMAPI Desktop app (available on GitHub: tashfeenahmed/freellmapi).',
        'Click “Dashboard” to open http://127.0.0.1:31415.',
        'Connect your free-quota accounts inside FreeLLMAPI and copy the unified API key from API Keys.',
        'Paste the key below and click Save. czek-ai syncs ready models every minute automatically.',
      ],
    },
    modelscope: {
      cs: [
        'Klikni na „Získat klíč“ a přihlas se / založ účet ModelScope.',
        'Propoj účet s Alibaba Cloud (vyžaduje ověření účtu; pro free tier bez platební karty).',
        'V sekci My Access Token zkopíruj svůj token a vlož ho sem.',
        'Ulož — získáš až 2 000 volání/den bez limitu tokenů (DeepSeek, Qwen, GLM).',
      ],
      en: [
        'Click “Get key” and sign in or create a ModelScope account.',
        'Bind your account to Alibaba Cloud (account verification required; no card for the free tier).',
        'Copy your token from My Access Token and paste it below.',
        'Save — up to 2,000 requests/day with no token cap (DeepSeek, Qwen, GLM).',
      ],
    },
    dashscope: {
      cs: [
        'Klikni na „Získat klíč“ a přihlas se do Alibaba Cloud Model Studio (Singapur / Intl).',
        'Aktivuj Model Studio — nové účty dostanou free trial kvótu tokenů na Qwen modely.',
        'V záložce API Keys klikni na „Create API Key“, zkopíruj klíč a vlož ho sem.',
      ],
      en: [
        'Click “Get key” and sign in to Alibaba Cloud Model Studio (Singapore / Intl).',
        'Activate Model Studio — new accounts receive a free trial token quota for Qwen models.',
        'In API Keys, click “Create API Key”, copy the key, and paste it below.',
      ],
    },
    siliconflow: {
      cs: [
        'Klikni na „Získat klíč“ a zaregistruj se na cloud.siliconflow.com.',
        'V menu Account → API Keys vytvoř nový klíč a zkopíruj ho.',
        'Vlož klíč sem a klikni na Uložit (vybrané free/promo modely a vstupní kredity).',
      ],
      en: [
        'Click “Get key” and sign up at cloud.siliconflow.com.',
        'Go to Account → API Keys, create a new key, and copy it.',
        'Paste it below and click Save (selected free/promo models and sign-up credits).',
      ],
    },
    cloudflare: {
      cs: [
        'Klikni na „Získat klíč“ → Workers AI → Use REST API.',
        'Vytvoř API token (s oprávněním Workers AI) a zkopíruj i své Account ID.',
        'Vlož klíč přesně jako „AccountID:APItoken“ (s dvojtečkou uprostřed) a klikni na Uložit.',
      ],
      en: [
        'Click “Get key” → Workers AI → Use REST API.',
        'Create an API token (with Workers AI access) and copy your Account ID too.',
        'Paste it as “AccountID:APItoken” (colon in between) and click Save.',
      ],
    },
    sambanova: {
      cs: [
        'Klikni na „Získat klíč“ a přihlas se na cloud.sambanova.ai (bez karty).',
        'Klikni na „Create API Key“, zkopíruj klíč a vlož ho sem.',
      ],
      en: [
        'Click “Get key” and sign in at cloud.sambanova.ai (no card required).',
        'Click “Create API Key”, copy it, and paste it below.',
      ],
    },
    opencode: {
      cs: [
        'Free modely OpenCode Zen (např. DeepSeek Flash) fungují přímo v chatu i bez klíče.',
        'Pro vlastní klíč klikni na „Získat klíč“ (opencode.ai/auth), přihlas se a vlož klíč sem.',
      ],
      en: [
        'OpenCode Zen free models (such as DeepSeek Flash) work directly in chat even without a key.',
        'For your own key, click “Get key” (opencode.ai/auth), sign in, and paste it below.',
      ],
    },
    'czek-free-llm-router': {
      cs: [
        'Spusť Free-LLM Router na portu 4000 (viz tlačítko „Návod k nastavení“).',
        'V jeho panelu vytvoř API klíč a vlož ho sem.',
        'Po uložení klikni na „Obnovit seznam modelů“ a vyber ho přímo v chatu.',
      ],
      en: [
        'Start Free-LLM Router on port 4000 (see “Setup guide”).',
        'Create an API key in its dashboard and paste it below.',
        'After saving, click “Refresh model list” and pick it directly in chat.',
      ],
    },
  };

  async function freellmapiAlive() {
    if (offline) return false;
    try {
      const r = await fetch('http://127.0.0.1:31415/v1/models', { signal: AbortSignal.timeout(450), redirect: 'error' });
      return r.status === 401 || r.status === 200;
    } catch { return false; }
  }

  // Nastavení se otevře hned: GitHub, seznam projektů a fotka účtu dostanou WAIT ms, zbytek doběhne na pozadí
  // (partial = ještě něco chybí, okno se zeptá znovu). Těsně po startu odpovídaly i přes 10 s.
  const WAIT = 500;
  let me = null, list = null, loading = null;
  const load = () => loading || (loading = Promise.all([
    (async () => { if (ghReady !== true) ghReady = testUrl ? true : offline ? false : await sync.github.ready(); })(),
    projects().then((l) => { list = l; }),
    profile(S()).then((p) => { me = p; }),
  ]).finally(() => { loading = null; }));

  async function state() {
    // nejdřív všechno, na co se čeká: stav synchronizace se musí číst až úplně nakonec, jinak pozdní odpověď ukáže starý
    const partial = await Promise.race([load().then(() => false), new Promise((r) => setTimeout(r, WAIT, true))]);
    const s = S();
    const flmRunning = !s.providers?.freellmapi?.key && await freellmapiAlive();
    const flmGw = typeof app.freellmStatus === 'function'
      ? await app.freellmStatus().catch(() => null)
      : { installed: false, running: flmRunning, managed: false, port: 31415 };
    const bad = app.badKeys?.() || { at: 0, ids: [] };
    const en = app.I18N.lang === 'en';
    return {
      partial, profile: { ...(me || { auto: accountName(), picture: '' }), name: s.profileName || accountName(), custom: s.profileName || '' }, modelTiers: app.modelTiers?.() || [],
      lang: app.I18N.lang,
      version: app.version(),
      pendingUpdate: typeof app.pendingUpdate === 'function' ? app.pendingUpdate() : null,
      menu: Object.fromEntries(Object.entries(menuItems()).map(([k, i]) => [k, { label: i.label, type: i.type, checked: i.checked }])),
      providers: CONNECTIONS.filter((p) => p.keyUrl).map((p) => {
        let note = (en ? p.noteEn : p.note) || ''; // co služba dává, její limit a co dělá s dotazy
        if (p.id === 'freellmapi' && flmRunning) {
          note += en
            ? ' Detected locally on port 31415 – paste your unified API key from the dashboard.'
            : ' Detekováno: běží na portu 31415 – vlož sjednocený API klíč z panelu brány.';
        }
        const guide = PROVIDER_GUIDES[p.id];
        return {
          id: p.id, name: en && p.nameEn ? p.nameEn : p.name, needsKey: p.needsKey !== false, keyUrl: p.keyUrl, hasKey: !!s.providers?.[p.id]?.key,
          note,
          steps: guide ? (en ? guide.en : guide.cs) : null,
          gateway: p.id === 'freellmapi' ? {
            installed: !!flmGw?.installed,
            running: !!flmGw?.running,
            managed: !!flmGw?.managed,
            autoStart: s.providers?.freellmapi?.autoStart === true || (!!s.providers?.freellmapi?.key && s.providers?.freellmapi?.autoStart !== false),
          } : null,
          explicit: !!p.keyEnv, rec: WIZ_ORDER.indexOf(p.id), // pořadí v průvodci: s čím začít
          test: s.providers?.[p.id]?.key ? tested.get(p.id) || (bad.ids.includes(p.id) && !(saved.get(p.id) > bad.at) ? { kind: 'bad', good: false, text: app.I18N.t('keytest.last') } : null) : null,
        };
      }),
      // Web AI (fáze 4): hlavní přepínač + přepínače služeb a jejich poslední stav z enginu ( stavů nezná,
      // ctl je null, dokud Web AI není zapnuto → stav „zatím neověřeno“). Žádný provoz tady nevzniká.
      webai: (() => {
        const w = s.webai || {};
        const ctl = app.webai?.() || null;
        return {
          enabled: w.enabled === true,
          services: webaiProviders.list().map((a) => {
            const st = ctl?.states.get(a.id) || null;
            return { id: a.id, name: a.title, url: a.url, enabled: !!(w.services?.[a.id]?.enabled), status: st?.status || null, detail: st?.detail || '', ms: st?.ms ?? null };
          }),
        };
      })(),
      sync: { enabled: !!s.sync?.enabled, keys: s.sync?.keys !== false, ready: ghReady, repo: s.sync?.repo || '', device: device(), running: !!running, ...last },
      projects: { auto: !!s.projectsAuto, list: list || [], loading: !list },
    };
  }

  const tx = (en, cs) => (app.I18N.lang === 'en' ? en : cs);
  async function handle(op, arg) {
    try {
      let message = '', keyFor = '';
      if (op === 'checkUpdate') return await app.checkUpdate();
    if (op === 'applyUpdate') return typeof app.applyUpdate === 'function' ? app.applyUpdate() : { ok: false };
      // účty s předplatným (ChatGPT, GitHub Copilot…): přihlašuje OpenCode v prohlížeči uživatele, src/ocAccounts.js
      if (op === 'usage') return await app.usage();
      // nápověda (src/ocHelp.js): texty a polohy značek, obrázek na vyžádání, odpověď help chatu
      if (op === 'help') { const en = app.I18N.lang === 'en'; return { ...require('./help/topics').pages(en), shots: helpShots()[en ? 'en' : 'cs'] || {} }; }
      if (op === 'helpShot') { const id = String(arg?.id || ''); if (!/^[a-z-]{2,20}$/.test(id)) return {}; try { return { src: 'data:image/webp;base64,' + fs.readFileSync(path.join(__dirname, 'help', 'img', `${id}.${app.I18N.lang === 'en' ? 'en' : 'cs'}.${arg.theme === 'light' ? 'light' : 'dark'}.webp`)).toString('base64') }; } catch { return {}; } }
      if (op === 'helpAsk') return await app.helpAsk(String(arg?.q || '').slice(0, 600), arg?.history);
      if (op === 'tiers') return app.tiersNow ? await app.tiersNow() : { tiers: [] };
      if (op === 'setup') return setupState();
      if (op === 'setupAt') { setupAt = arg || null; return {}; }
      if (op === 'setupSeen') { S().setup = { ...S().setup, seen: Date.now() }; app.saveSettings(); return {}; }
      if (op === 'setupLater') { remindMuted = true; return {}; }
      if (op === 'setupDone') { if (SETUP.confirm(S(), String(arg))) app.saveSettings(); return setupState(); }
      if (op === 'setupTest') {
        const r = await app.smoke();
        if (r.ok) { SETUP.confirm(S(), 'test'); app.saveSettings(); }
        return { ok: !!r.ok, text: r.ok ? app.I18N.t('wiz.smokeOk', { model: r.model, s: (r.ms / 1000).toFixed(1) }) : app.I18N.t('wiz.smokeBad', { err: r.error || '' }) };
      }
      // programy s předplatným (src/agents): přihlašuje a účtuje je jejich vlastní oficiální program
      if (op === 'agents') return app.agents ? await app.agents.state(arg === 'again') : { list: [] };
      if (op === 'agentOn' || op === 'agentOff') { await app.agents.toggle(String(arg), op === 'agentOn'); return await app.agents.state(); }
      if (op === 'agentLogin') { app.agents.login(String(arg)); return await app.agents.state(); }
      if (op === 'agentCancel') { app.agents.cancelLogin(String(arg)); return await app.agents.state(); }
      if (op === 'agentInstall' || op === 'agentUpdate' || op === 'agentLogout') { app.agents[{ agentInstall: 'install', agentUpdate: 'update', agentLogout: 'logout' }[op]](String(arg)); return await app.agents.state(); }
      if (op === 'agentPage') { app.openInstall(String(arg)); return await app.agents.state(); }
      if (op === 'agentCode') { app.agents.loginCode(String(arg?.id), String(arg?.secret || '')); return await app.agents.state(); }
      if (op === 'agentTerminal') return await app.programTerminal(arg || {});
      if (op === 'agentTerminalWaits') return { waits: app.programWaiting() };
      if (op === 'accounts') return app.accounts ? sawAccounts(await app.accounts.state()) : { ready: false, list: [] };
      if (op === 'accountLogin') { await app.accounts.login(String(arg)); return sawAccounts(await app.accounts.state()); }
      if (op === 'accountCode') { await app.accounts.submit(String(arg?.id), arg?.code); return sawAccounts(await app.accounts.state()); }
      if (op === 'accountLogout') { await app.accounts.logout(String(arg)); return sawAccounts(await app.accounts.state()); }
      if (op === 'accountCancel') { app.accounts.cancel(); return sawAccounts(await app.accounts.state()); }
      if (op === 'localAiStatus') return await app.localAiStatus(arg || {});
      if (op === 'localAiAction') {
        const known = arg?.engine === 'strata' ? ['install', 'plan', 'start', 'stop'] : ['get', 'start', 'stop', 'cancel', 'remove', 'custom', 'options', 'server', 'connect', 'disconnect', 'reveal'];
        if (!known.includes(arg?.op)) return { error: 'Invalid Local AI action.' };
        try { return await app.localAiAction(arg.op, arg.options, arg.engine); } catch (e) { return { error: (app.I18N.lang === 'en' && e.en) || e.message }; }
      }
      if (op === 'refreshChatProviders') {
        return await app.refreshChatProviders() ? { ok: true } :
          { error: app.I18N.lang === 'en' ? 'Wait for the active reply to finish, then refresh the model list.' : 'Počkej na konec odpovědi a potom obnov seznam modelů.' };
      }
      if (op === 'profile') return await profile(S());
      if (op === 'page' && ['models','tiers','providers','opencode','advanced','diag','wizard'].includes(arg)) {
        app.openPage(arg);
        return {ok:true};
      }
      if (op === 'profileName') {
        S().profileName = String(arg || '').trim().slice(0, 40);
        app.saveSettings();
      } else if (op === 'settingsOpen') {
        app.panelOpen?.(arg === true);
        return {};
      } else if (op === 'trace') { // záznam všeho: velikost, přehled, složka, smazání
        const T = app.trace; if (arg === 'report') { const f = await app.traceReport({}); if (!f) return { error: tx('nothing recorded yet', 'zatím není nic zapsané') }; if (!process.env.ZDARMA_HIDDEN) await app.openPath(f); return { file: f, info: T.info() }; }
        if (arg === 'open') { if (!process.env.ZDARMA_HIDDEN) await app.openPath(T.info().dir); } else if (arg === 'clear') T.clear(); return { info: T.info() };
      } else if (op === 'menu') {
        const item = menuItems()[arg];
        if (!item) return { error: 'neznámá volba' };
        const w = app.win();
        item.click(undefined, w, w.webContents);
        for (let i = 0; i < 8 && !app.restartHeld?.(); i++) await new Promise((r) => setTimeout(r, 60));
        if (app.restartHeld?.()) message = tx('The change applies when you close the settings.', 'Změna začne platit, až nastavení zavřeš.');
      } else if (op === 'key') {
        let p = CONNECTIONS.find((x) => x.id === arg?.id);
        const key = app.cleanKey(String(arg?.key || ''));
        if (!p || !key) return { error: 'prázdný klíč' };
        if (!p.keyEnv && !p.gateway && p.id !== 'freellmapi') {
          const wrong = WIZARD.notKey(key); // odkaz, e-mail nebo kus klíče
          if (wrong) return { error: app.I18N.t('wiz.notKey.' + wrong) };
          const owner = WIZARD.ownerOf(key), real = owner && owner !== p.id && CONNECTIONS.find((x) => x.id === owner);
          if (real) { message = app.I18N.t('wiz.moved', { name: real.name, here: p.name }); p = real; } // klíč jiné služby patří k ní
          tested.delete(p.id); saved.set(p.id, Date.now()); keyFor = p.id;
        }
        if (p.keyEnv) {
          await chatProviders.validate(p, key);
          message = app.I18N.lang === 'en'
            ? 'Connection saved. Refresh the model list to pick this provider in chat.'
            : 'Připojení uloženo. Obnov seznam modelů a vyber poskytovatele v chatu.';
        }
        if (p.id === 'freellmapi') {
          const en = app.I18N.lang === 'en';
          try {
            const list = await p.listModels(key);
            const tools = list.filter(m => m.tools === true).length;
            message = en ? `FreeLLMAPI · ${list.length} chat models · ${tools} with tools` : `FreeLLMAPI · ${list.length} modelů pro chat · ${tools} s nástroji`;
            if (!tools) message += en ? ' · Check provider quotas in the dashboard.' : ' · Zkontroluj kvóty poskytovatelů v panelu brány.';
          } catch (e) {
            return { error: [401, 403].includes(e.status)
              ? (en ? 'Invalid FreeLLMAPI unified key.' : 'Neplatný sjednocený API klíč FreeLLMAPI.')
              : (en ? 'Start FreeLLMAPI Desktop on port 31415 and retry.' : 'Spusť FreeLLMAPI Desktop na portu 31415 a zkus to znovu.') };
          }
        }
        S().providers[p.id] = { ...S().providers[p.id], key, enabled: true };
        if (!p.keyEnv) app.keysChanged();
        app.saveSettings();
      } else if (op === 'keyTest') {
        const id = String(arg || '');
        if (!S().providers?.[id]?.key || !app.testKey) return {};
        const key = S().providers[id].key, r = await Promise.race([app.testKey(id), new Promise((ok) => setTimeout(ok, 60000, null))]);
        if (S().providers?.[id]?.key !== key) return { test: tested.get(id) || null }; // mezitím uložený jiný klíč: tenhle výsledek už neplatí
        const v = r?.verdict || { kind: 'down', good: false, text: app.I18N.t('keytest.down') };
        tested.set(id, { kind: v.kind, good: v.good, text: v.text });
        return { test: tested.get(id) };
      } else if (op === 'disconnectChatProvider') {
        if (!chatProviders.sourceFor(arg)) return { error: 'Invalid connection.' };
        delete S().providers[arg];
        app.saveSettings();
        message = app.I18N.lang === 'en' ? 'Connection removed. Refresh the model list.' : 'Připojení odebráno. Obnov seznam modelů.';
      } else if (op === 'freellmAutoStart') {
        S().providers.freellmapi = { ...S().providers.freellmapi, autoStart: arg === true };
        app.saveSettings();
        if (arg === true && typeof app.freellmStart === 'function') {
          const r = await app.freellmStart();
          message = app.I18N.lang === 'en'
            ? (r.ready ? 'FreeLLMAPI background auto-start enabled and running.' : r.missing ? 'Auto-start enabled. Place FreeLLMAPI.exe in %APPDATA%\\czek-ai\\gateway\\.' : 'Auto-start enabled.')
            : (r.ready ? 'Auto-start FreeLLMAPI zapnut a brána běží.' : r.missing ? 'Auto-start zapnut. Vlož FreeLLMAPI.exe do %APPDATA%\\czek-ai\\gateway\\.' : 'Auto-start FreeLLMAPI zapnut.');
        }
      } else if (op === 'freellmStart') {
        if (typeof app.freellmStart !== 'function') return { error: 'Not available.' };
        const r = await app.freellmStart();
        if (r.missing) return { error: app.I18N.lang === 'en' ? 'FreeLLMAPI.exe not found in gateway folder.' : 'FreeLLMAPI.exe nenalezeno ve složce gateway.' };
        if (r.error) return { error: r.error };
        message = app.I18N.lang === 'en'
          ? (r.alreadyRunning ? 'FreeLLMAPI is already running on port 31415.' : r.ready ? 'FreeLLMAPI started in background.' : 'FreeLLMAPI started, waiting for port 31415.')
          : (r.alreadyRunning ? 'FreeLLMAPI už běží na portu 31415.' : r.ready ? 'FreeLLMAPI spuštěno na pozadí.' : 'FreeLLMAPI spuštěno, čeká na port 31415.');
      } else if (op === 'freellmStop') {
        const stopped = typeof app.freellmStop === 'function' ? app.freellmStop() : false;
        message = stopped
          ? (app.I18N.lang === 'en' ? 'FreeLLMAPI stopped.' : 'FreeLLMAPI zastaveno.')
          : (app.I18N.lang === 'en' ? 'FreeLLMAPI was started externally — close it directly.' : 'FreeLLMAPI běží externě — zavři ho přímo v jeho okně.');
      } else if (op === 'keyUrl') {
        const p = CONNECTIONS.find((x) => x.id === arg);
        if (p?.keyUrl) app.openUrl(p.keyUrl);
      } else if (op === 'colorScheme') {
        S().colorScheme = ['dark', 'light'].includes(arg) ? arg : 'system';
        app.saveSettings();
        app.nativeTheme.themeSource = S().colorScheme;
      } else if (op === 'lang') {
        S().lang = arg === 'en' ? 'en' : 'cs';
        app.I18N.setLang(S().lang);
        app.saveSettings();
        app.langChanged();
      } else if (op === 'syncSet') {
        S().sync = { ...S().sync, ...(typeof arg?.enabled === 'boolean' ? { enabled: arg.enabled } : {}), ...(typeof arg?.keys === 'boolean' ? { keys: arg.keys } : {}) };
        app.saveSettings();
        if (arg?.enabled) syncNow(); // běží na pozadí, panel se ptá na stav
      } else if (op === 'syncNow') {
        if (S().sync?.enabled) syncNow();
      } else if (op === 'projectsAuto') {
        S().projectsAuto = arg === true;
        app.saveSettings();
      } else if (op === 'projectBackup') {
        if (!(await projects()).some((p) => p.dir === arg)) return { error: 'neznámá složka' };
        message = await backup(arg);
      } else if (op === 'webaiSet') {
        // Web AI (fáze 4): hlavní přepínač (arg.enabled) nebo přepínač služby (arg.service + arg.serviceEnabled).
        // Uloží se do settings.webai; app.webaiChanged() v main.js aktualizuje CZEK_WEBAIL_URL a trasu závodu
        // (getter v race.js) – běžící okno OpenCode nástroj web_ai načte při svém startu (log to řekne).
        const cur = S().webai && typeof S().webai === 'object' ? S().webai : {};
        const w = { ...cur, services: { ...(cur.services || {}) } };
        if (typeof arg?.enabled === 'boolean') w.enabled = arg.enabled;
        if (arg?.service && typeof arg?.serviceEnabled === 'boolean') w.services[String(arg.service)] = { ...(w.services[arg.service] || {}), enabled: arg.serviceEnabled };
        S().webai = w;
        app.saveSettings();
        app.webaiChanged?.(w);
        message = w.enabled
          ? tx('Web AI is on. The agent gets the web_ai tool when you close the settings. Your prompts go to the web services, see the warning above.', 'Web AI je zapnuté. Agent dostane nástroj web_ai, až nastavení zavřeš. Zadání jde na web služby, viz varování výše.')
          : tx('Web AI is off, nothing is sent out.', 'Web AI je vypnuté, nic neodchází ven.');
      } else if (op === 'webaiLogin') {
        // Web AI (fáze 4): tlačítko Přihlásit – stránku služby otevře panel Prohlížeč (stejný trvalý profil jako
        // vestavěný prohlížeč Web AI), přihlášení dělá jen uživatel; appka se sama nepřihlašuje (tvrdé pravidlo).
        const a = webaiProviders.get(String(arg?.service || ''));
        if (!a) return { error: tx('Unknown service.', 'Neznámá služba.') };
        const shown = await app.webaiLogin(a.url);
        message = shown
          ? tx(`The Browser panel is open at ${a.url}. Sign in there yourself, then press Try.`, `Panel Prohlížeč je otevřený na ${a.url}. Přihlas se tam a pak zmáčkni Vyzkoušet.`)
          : tx(`${a.url} is loading in the app's browser. Sign in there yourself.`, `Stránka ${a.url} se načítá v prohlížeči appky. Přihlásit se musíš ty.`);
      } else if (op === 'webaiTry') {
        // Web AI (fáze 4): tlačítko Vyzkoušet – malý testovací dotaz přes frontu služby (kontrola tajemství,
        // stavy enginu, success-rate pro Monitor). Bez zapnutého Web AI žádný provoz ven.
        const ctl = app.webai?.();
        if (!ctl) {
          message = tx('Web AI is off. Turn on the main switch above first. Nothing was sent.', 'Web AI je vypnuté. Nejdřív zapni hlavní přepínač nahoře. Nic se neposlalo.');
        } else {
          const id = String(arg?.service || '');
          const name = (webaiProviders.list().find((p) => p.id === id)?.title || id).split(' (')[0];
          const r = await ctl.call('ask', { service: id, prompt: 'odpověz slovem ok' });
          message = r.ok
            ? tx(`${name} works: it answered in ${((r.ms || 0) / 1000).toFixed(1)} s.`, `${name} funguje: odpověď přišla za ${((r.ms || 0) / 1000).toFixed(1)} s.`)
            : ({
              'login-required': tx(`${name}: you are not signed in. Press Log in, sign in on the page, then try again.`, `${name}: chybí přihlášení. Zmáčkni Přihlásit, přihlas se na stránce a zkus to znovu.`),
              captcha: tx(`${name}: the page wants to check that you are human. Open it with Log in and confirm it there.`, `${name}: stránka si chce ověřit, že jsi člověk. Otevři ji tlačítkem Přihlásit a potvrď to tam.`),
              limit: tx(`${name}: the free limit is used up for now.`, `${name}: limit zdarma je teď vyčerpaný.`),
              'stale-selectors': tx(`${name}: the page has changed and the app cannot find where to write.`, `${name}: stránka se změnila a appka na ní nenašla pole pro zprávu.`),
              timeout: tx(`${name}: no answer arrived in time.`, `${name}: odpověď nepřišla včas.`),
            }[r.status] || tx(`${name} did not answer (${r.status}): `, `${name} neodpověděl (${r.status}): `) + (r.text || ''));
        }
      } else if (op !== 'get') return { error: 'neznámý požadavek' };
      const st = await state();
      return op === 'get' ? st : { state: st, message, ...(keyFor ? { keyFor } : {}) };
    } catch (e) {
      return { error: e.message };
    }
  }

  return {
    handle,
    setupOpen: () => !!setupAt,
    env(env) {
      const d = device();
      env.CZEK_ORIGINS_FILE = originsFile();
      env.CZEK_DEVICE_ID = d.id;
      env.CZEK_DEVICE_NAME = d.name;
    },
  };
}

module.exports = { createPanel };
