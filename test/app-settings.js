// CELÁ appka (skrytě, dočasný profil): nové nastavení v okně OpenCode se otevře, dostane stav z hlavního procesu
// (přes preload), přepínač se uloží, klíč jde uložit z panelu a synchronizace do místního repozitáře projde.
// OPENCODE_BIN=<opencode> node test/app-settings.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const cdp = require('./app-cdp');

const root = path.join(__dirname, '..');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const CDP = Number(process.env.SETTINGS_CDP_PORT) || require('./app-replica').ownPort(39460);
const OC_PORT = Number(process.env.SETTINGS_OC_PORT) || require('./app-replica').ownPort(4531);
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-appset-'));
const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
const ud = x('userdata');
const bare = path.join(base, 'sync.git');
execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]);
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ router: 'zdarma', lang: 'cs', providers: {}, wizardDone: true }));
const env = { ...process.env, ZDARMA_USER_DATA: ud, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'),
  ZDARMA_OC_PORT: String(OC_PORT), ZDARMA_HIDDEN: '1', ZDARMA_SKIP_NET: '1', CZEK_NO_AUTO_UPDATE: '1', CZEK_SYNC_URL: bare, CZEK_KEYS_FILE: path.join(base, 'keys.json') };
delete env.OPENCODE_CONFIG_DIR;
const OC = `127.0.0.1:${OC_PORT}`;
const ev = (js) => cdp.evaluate(CDP, OC, js);
const saved = () => JSON.parse(fs.readFileSync(path.join(ud, 'settings.json'), 'utf8'));
const until = async (js, label, tries = 60) => { for (let i = 0; i < tries; i++) { const v = await ev(js).catch(() => null); if (v) return v; await wait(500); } throw new Error('nedočkal jsem se: ' + label); };

(async () => {
  const child = spawn(require('electron'), require('./electron-args').srcArgs(['.', '--password-store=basic', `--remote-debugging-port=${CDP}`]), { cwd: root, env, stdio: 'ignore' });
  try {
    await until('!!window.__czekOpenSettings && !!document.querySelector("[data-czek-profile]")', 'okno OpenCode se skriptem nastavení', 360);
    await ev('window.__czekOpenSettings("agent")');
    await until('document.querySelectorAll("[data-czek-settings] [role=switch]").length >= 4', 'přepínače agenta');
    await ev('[...document.querySelectorAll("[data-czek-settings] [role=switch]")][0].click()');
    await until('document.querySelector("[data-czek-settings] [role=switch]").getAttribute("aria-checked") === "false"', 'přepínač vypnutý');
    assert.strictEqual(saved().caveman, false, 'caveman uložený jako vypnutý');
    console.log('přepínač se uložil');

    await ev('window.__czekOpenSettings("general")');
    await until('!!document.querySelector("[data-czek-settings] [data-theme-select]")', 'výběr motivu');
    const shade = () => ev('getComputedStyle(document.body).backgroundColor.match(/\\d+/g).slice(0, 3).reduce((a, b) => a + Number(b), 0) / 3');
    for (const [mode, ok] of [['light', (v) => v > 200], ['dark', (v) => v < 60]]) {
      await ev(`(() => { const s = document.querySelector("[data-theme-select]"); s.value = "${mode}"; s.dispatchEvent(new Event("change")); })()`);
      let v = -1;
      for (let i = 0; i < 20 && !(ok(v) && saved().colorScheme === mode); i++) { await wait(200); v = await shade(); }
      assert.ok(ok(v), `motiv ${mode}: pozadí ${v}`);
      assert.strictEqual(saved().colorScheme, mode, 'motiv uložený i pro ostatní okna');
    }
    console.log('motiv se přepnul hned a uložil');

    await ev('window.__czekOpenSettings("keys")');
    await until('!!document.querySelector("[data-czek-settings] [data-provider=groq] input")', 'seznam poskytovatelů');
    assert.ok(await ev('document.querySelector("[data-provider=freellmapi]").textContent.includes("sjednocený API klíč")'), 'FreeLLMAPI má vlastní pole pro klíč a pokyny');
    await ev('(() => { const r = document.querySelector("[data-czek-settings] [data-provider=groq]"); r.querySelector("[aria-expanded=false]").click(); r.querySelector("input").value = "testovaci-klic-123"; r.querySelector("[data-keyline] [data-btn]").click(); })()');
    await until('!!document.querySelector("[data-czek-settings] [data-provider=groq] [data-ok]")', 'klíč uložený');
    assert.ok(saved().providers.groq.key, 'klíč v settings.json');
    console.log('klíč se uložil');

    // co klíč umí, řekne řádek sám: odkaz a klíč jiné služby se poznají, špatný klíč služba odmítne (skutečný dotaz s vymyšleným klíčem)
    const R = (id) => `[...document.querySelectorAll("[data-czek-settings] [data-provider]")].find((e) => e.dataset.provider === "${id}")`;
    const put = (id, key) => ev(`(() => { const r = ${R(id)}; r.querySelector("[aria-expanded=false]")?.click(); r.querySelector("input").value = ${JSON.stringify(key)}; [...r.querySelectorAll("[data-btn]")].find((b) => /^Uložit$/.test(b.textContent)).click(); })()`);
    await put('mistral', 'https://console.mistral.ai/api-keys'); await until('/Tohle je odkaz, ne klíč/.test(document.querySelector("[data-czek-settings]").innerText)', 'odkaz místo klíče', 20); assert.ok(!saved().providers.mistral?.key, 'odkaz se neuložil');
    const cizi = 'nv' + 'api-' + 'vymysleny0klic0pro0test'; await put('mistral', cizi); await until('/klíč pro NVIDIA/.test(document.querySelector("[data-czek-settings]").innerText)', 'klíč jiné služby', 20); assert.ok(saved().providers.nvidia?.key && !saved().providers.mistral?.key, 'klíč patří NVIDII');
    await until(`/neuznala|neodpovídá|odmítla/.test(${R('groq')}?.querySelector("[data-keytest]").textContent)`, 'výsledek prvního klíče', 90); // ať se nečte výsledek toho předchozího
    await ev(`(() => { window.__zkousi = 0; new MutationObserver(() => { if (/Zkouším/.test(${R('groq')}?.querySelector("[data-keytest]")?.textContent)) window.__zkousi = 1; }).observe(document.body, { subtree: true, childList: true, characterData: true }); })()`); // služba odmítne klíč i za zlomek sekundy
    await put('groq', 'vymysleny-klic-pro-test-0123456789'); await until('window.__zkousi', 'nový klíč se zkouší znovu', 20); await until(`!!${R('groq')}?.querySelector("[data-keytest]:not([hidden])")`, 'zkouška klíče začala', 20);
    await ev(`${R('mistral')}.querySelector("input").value = "rozepsano"`);
    await until(`/neuznala|neodpovídá|odmítla/.test(${R('groq')}.querySelector("[data-keytest]").textContent)`, 'výsledek zkoušky', 90);
    console.log('špatný klíč:', await ev(`${R('groq')}.querySelector("[data-keytest]").textContent`)); assert.strictEqual(await ev(`${R('mistral')}.querySelector("input").value`), 'rozepsano', 'výsledek nesmí smazat rozepsaný klíč');
    assert.ok(await ev(`${R('groq')}.querySelector("[data-keytest]").hasAttribute("data-bad")`), 'špatný výsledek je vidět'); if (process.env.SETTINGS_SHOT) await cdp.shot(CDP, OC, process.env.SETTINGS_SHOT);

    // hledání: slovo bez diakritiky najde řádek z jiné stránky, Enter ho otevře a zvýrazní
    const find = (t) => ev(`(() => { const i = document.querySelector('[data-czek-settings] [data-find]'); i.value = ${JSON.stringify(t)}; i.dispatchEvent(new Event('input', { bubbles: true })); return [...document.querySelectorAll('[data-hit]')].map((b) => b.dataset.hit + ':' + b.querySelector('b').textContent); })()`);
    const hits = await find('zvetseni');
    if (JSON.stringify(hits) !== '["general:Zvětšení"]') throw new Error('hledání v nastavení: ' + JSON.stringify(hits));
    if (!(await find('gemini')).some((h) => h.startsWith('keys:')) || (await find('qqqq')).length) throw new Error('hledání: klíče nebo prázdný výsledek');
    await find('zvetseni');
    await ev(`document.querySelector('[data-czek-settings] [data-find]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
    if (await ev(`document.querySelector('[data-row][data-found] b')?.textContent`) !== 'Zvětšení') throw new Error('nález se neotevřel');
    await ev('window.__czekOpenSettings("sync")');
    await until('!!document.querySelector("[data-czek-settings] [role=switch]")', 'synchronizace');
    await ev('document.querySelector("[data-czek-settings] [role=switch]").click()');
    await until('document.querySelector("[data-czek-settings] [role=switch]").getAttribute("aria-checked") === "true"', 'synchronizace zapnutá', 20);
    await until('document.querySelector("[data-czek-settings]").textContent.includes("↑")', 'synchronizace doběhla a panel to ukázal', 120).catch(async (e) => { console.log('panel:', await ev('document.querySelector("[data-czek-settings] [data-column]").innerText')); throw e; });
    const log = execFileSync('git', ['--git-dir', bare, 'ls-tree', '-r', '--name-only', 'main'], { encoding: 'utf8' });
    assert.match(log, /devices\/pc-[0-9a-f]{12}\.json/);
    assert.match(log, /keys\.json/);
    console.log('synchronizace nahrála:', log.trim().split('\n').join(', '));
    await cdp.shot(CDP, OC, path.join(base, 'nastaveni.png')).catch(() => {});
    await ev('document.querySelector("[data-czek-settings] [data-back]").click()');
    assert.ok(await ev('!document.querySelector("[data-czek-settings]")'), 'nastavení zavřené');
    console.log('app-settings OK');
  } finally {
    try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { child.kill('SIGKILL'); }
  }
})().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
