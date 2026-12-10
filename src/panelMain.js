'use strict';
// Hlavní proces pro nastavení v okně OpenCode (src/ocSettings.js): stav, přepínače (tytéž jako v nabídce okna),
// klíče, synchronizace přes soukromý GitHub (src/sync.js) a zálohy projektů (src/projectBackup.js).
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { PROVIDERS } = require('./providers');
const keysync = require('./keysync');
const sync = require('./sync');
const { profile } = require('./profile');
const { backupProject } = require('./projectBackup');

const MENU_KEYS = ['wizard', 'keys', 'models', 'omni', 'reload', 'skills', 'shareStats', 'publicTier', 'bench', 'fullLog', 'monitor', 'design', 'openLogs', 'selfReport', 'caveman', 'presets', 'teacherDefault', 'zen', 'race', 'allSkills', 'about', 'quit', 'classicLayout', 'claudeLook', 'reloadPage', 'zoomIn', 'zoomOut', 'zoomReset', 'fullscreen', 'devtools'].map((k) => 'menu.' + k);
const EVERY = 5 * 60e3;

function createPanel(app) {
  const S = () => app.settings();
  let running = null;
  let last = { at: 0, error: '', summary: '' };
  let ghReady = null;
  // testy: místní repozitář místo GitHubu; bez něj se z dočasného profilu na GitHub nikdy nesahá
  const testUrl = process.env.CZEK_SYNC_URL || '';
  const offline = !!process.env.ZDARMA_USER_DATA && !testUrl;

  function device() {
    if (!S().deviceId) { S().deviceId = 'pc-' + crypto.randomBytes(6).toString('hex'); app.saveSettings(); }
    return { id: S().deviceId, name: os.hostname(), platform: process.platform };
  }
  const originsFile = () => path.join(app.dataDir(), 'sync-origins.json');

  async function api(p) {
    const r = await fetch(app.origin() + p, { signal: AbortSignal.timeout(30000) });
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
      const file = path.join(app.dataDir(), 'sync-import.json');
      fs.writeFileSync(file, JSON.stringify({ ...data, info: { ...data.info, directory: dir } }));
      try { await sync.run(findOpencode(), ['import', file], { cwd: dir, env: { ...serveEnv(process.env), PWD: dir } }); } finally { fs.rmSync(file, { force: true }); }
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
        last = { at: Date.now(), error: e.message, summary: '' };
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
      app.log(`[záloha] ${dir} → ${r.name} (${r.files} souborů${r.skipped.length ? `, vynecháno s klíči: ${r.skipped.length}` : ''})`);
      return `${r.name}: ${r.files} souborů${r.skipped.length ? ` · nenahrané kvůli klíčům: ${r.skipped.join(', ')}` : ''}`;
    } catch (e) {
      repos[dir] = { ...repos[dir], error: e.message };
      app.log(`[záloha] ${dir}: ${e.message}`);
      throw e;
    } finally { app.saveSettings(); }
  }

  async function tick() {
    if (S().sync?.enabled) await syncNow();
    if (S().projectsAuto && !offline) for (const p of await projects()) await backup(p.dir).catch(() => {});
  }
  setTimeout(function loop() { tick().catch((e) => app.log(`[sync] ${e.message}`)).finally(() => setTimeout(loop, EVERY).unref?.()); }, 60e3).unref?.();

  function menuItems() {
    const all = app.menu().items.flatMap((m) => m.submenu.items);
    return Object.fromEntries(MENU_KEYS.map((k) => [k, all.find((i) => i.label === app.I18N.t(k))]).filter(([, i]) => i));
  }

  async function state() {
    if (ghReady !== true) ghReady = testUrl ? true : offline ? false : await sync.github.ready();
    // nejdřív všechno, na co se čeká: stav synchronizace se musí číst až úplně nakonec, jinak pozdní odpověď ukáže starý
    const list = await projects();
    const me = await profile(S());
    const s = S();
    return {
      profile: me,
      lang: app.I18N.lang,
      version: app.version(),
      menu: Object.fromEntries(Object.entries(menuItems()).map(([k, i]) => [k, { label: i.label, type: i.type, checked: i.checked }])),
      providers: PROVIDERS.filter((p) => p.keyUrl).map((p) => ({ id: p.id, name: p.name, needsKey: p.needsKey !== false, keyUrl: p.keyUrl, hasKey: !!s.providers?.[p.id]?.key })),
      sync: { enabled: !!s.sync?.enabled, keys: s.sync?.keys !== false, ready: ghReady, repo: s.sync?.repo || '', device: device(), running: !!running, ...last },
      projects: { auto: !!s.projectsAuto, list },
    };
  }

  async function handle(op, arg) {
    try {
      let message = '';
      if (op === 'profile') return await profile(S());
      if (op === 'profileName') {
        S().profileName = String(arg || '').trim().slice(0, 40);
        app.saveSettings();
      } else if (op === 'menu') {
        const item = menuItems()[arg];
        if (!item) return { error: 'neznámá volba' };
        const w = app.win();
        item.click(undefined, w, w.webContents);
      } else if (op === 'key') {
        const p = PROVIDERS.find((x) => x.id === arg?.id);
        const key = app.cleanKey(String(arg?.key || ''));
        if (!p || !key) return { error: 'prázdný klíč' };
        S().providers[p.id] = { ...S().providers[p.id], key, enabled: true };
        app.keysChanged();
        app.saveSettings();
      } else if (op === 'keyUrl') {
        const p = PROVIDERS.find((x) => x.id === arg);
        if (p?.keyUrl) app.openUrl(p.keyUrl);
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
      } else if (op !== 'get') return { error: 'neznámý požadavek' };
      const st = await state();
      return op === 'get' ? st : { state: st, message };
    } catch (e) {
      return { error: e.message };
    }
  }

  return {
    handle,
    env(env) {
      const d = device();
      env.CZEK_ORIGINS_FILE = originsFile();
      env.CZEK_DEVICE_ID = d.id;
      env.CZEK_DEVICE_NAME = d.name;
    },
  };
}

module.exports = { createPanel };
