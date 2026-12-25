// CELÁ appka (skrytě, dočasný profil): Web AI (fáze 4) – sekce v Nastavení se otevře, varování je vidět a
// přepínače jsou ve výchozím stavu VYPNUTÉ; zapnutí hlavní i služby se uloží do settings.json; tlačítka
// Přihlásit (stránka služby se Load v prohlížeči appky) a Vyzkoušet (malý testovací dotaz) fungují proti
// FALEŠNÉMU webu (startFake + CZEK_WEBAI_URL_DEEPSEEK → 127.0.0.1, žádný skutečný web); Monitor
// (monitor-now.json) zobrazí součást Web AI i success-rate (počet pokusů/úspěchů) a vypnutí vrátí výchozí stav.
// OPENCODE_BIN=<opencode> node test/app-webai.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const cdp = require('./app-cdp');
const { startFake } = require('./webai-fake/server');

const root = path.join(__dirname, '..');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const CDP = Number(process.env.WEBAIL_CDP_PORT) || 9462;
const OC_PORT = Number(process.env.WEBAIL_OC_PORT) || 4532;
// Tvrdý časový strop: když CDP/uspořádané until smýlí, test nesvisí hodiny (soudce má 300 s).
const DEADLINE_MS = Number(process.env.WEBAIL_DEADLINE_MS) || 240000;
const portFree = (port) => new Promise((r) => { const s = require('net').createConnection({ port, host: '127.0.0.1' }); const done = (v) => { s.destroy(); r(v); }; s.setTimeout(1500); s.on('connect', () => done(false)); s.on('error', () => done(true)); s.on('timeout', () => done(true)); });
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-appwebai-'));
const x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
const ud = x('userdata');
fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ router: 'zdarma', lang: 'cs', providers: {}, wizardDone: true }));
const env = { ...process.env, ZDARMA_USER_DATA: ud, XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache'),
  ZDARMA_OC_PORT: String(OC_PORT), ZDARMA_HIDDEN: '1', CZEK_BROWSER_PANEL: '1', ZDARMA_SKIP_NET: '1', CZEK_NO_AUTO_UPDATE: '1', CZEK_FULL_LOG: '1', CZEK_KEYS_FILE: path.join(base, 'keys.json') };
delete env.OPENCODE_CONFIG_DIR;
const OC = `127.0.0.1:${OC_PORT}`;
const ev = (js) => cdp.evaluate(CDP, OC, js);
const saved = () => JSON.parse(fs.readFileSync(path.join(ud, 'settings.json'), 'utf8'));
const until = async (js, label, tries = 60) => { for (let i = 0; i < tries; i++) { const v = await ev(js).catch(() => null); if (v) return v; await wait(500); } throw new Error('nedočkal jsem se: ' + label); };
// Čeká na podmínku v tomto procesním testu (statistiky falešného webu) – until je pro CDP ve appce.
const waitNode = async (fn, label, tries = 60) => { for (let i = 0; i < tries; i++) { if (fn()) return; await wait(500); } throw new Error('nedočkal jsem se: ' + label); };
// Soudce spouští core testy bez OPENCODE_BIN (tools/strata-loop/loop.mjs runCoreTests) → bez něj test SKIPne
// (exit 0), aby v tests.json nevznikl falešný FAIL. Ručně: OPENCODE_BIN=<opencode> node test/app-webai.js.
if (!process.env.OPENCODE_BIN) { console.log('app-webai: SKIP – OPENCODE_BIN není nastaveno'); process.exit(0); }
const warnVisible = '!!document.querySelector("[data-czek-settings] [data-warn]:not([role=status])")';
const warnText = 'document.querySelector("[data-czek-settings] [data-warn]:not([role=status])").textContent';
const masterSwitch = '[...document.querySelectorAll("[data-czek-settings] [role=switch]")][0]';

(async () => {
  // Porty před startem: když je něco svírá (sirotek předchozího běhu), immediate chyba místo visení.
  if (!(await portFree(CDP)) || !(await portFree(OC_PORT))) { console.error(`app-webai: port ${CDP}/${OC_PORT} obsazen – zkus WEBAIL_CDP_PORT/WEBAIL_OC_PORT`); process.exit(1); }
  // Falešný web v tomto procesu (127.0.0.1): adaptér DeepSeek přes CZEK_WEBAI_URL_DEEPSEEK míří sem → žádný
  // skutečný web, žádný provoz ven (tvrdé pravidlo). Statistiky (posts/prompts/pages) čte test přímo.
  const fake = await startFake();
  let cookieSent = false;
  let loginShared = false;
  fake.server.prependListener('request', (req, res) => {
    const route = req.url.split('?')[0];
    if (route === '/deepseek' && !cookieSent) {
      res.setHeader('Set-Cookie', 'czek_fake_login=ok; Path=/; Max-Age=600; HttpOnly');
      cookieSent = true;
    }
    if (route === '/api/v0/chat/chat') loginShared = (req.headers.cookie || '').includes('czek_fake_login=ok');
  });
  env.CZEK_WEBAI_URL_DEEPSEEK = fake.origin + '/deepseek';
  // detached: vlastní procesní skupina → i opencode/GPU processy appky killneme celou skupinou (jinak sirotci svírají porty).
  const child = spawn(require('electron'), require('./electron-args').srcArgs(['.', '--password-store=basic', `--remote-debugging-port=${CDP}`]), { cwd: root, env, stdio: 'ignore', detached: process.platform !== 'win32' });
  const deadline = setTimeout(() => { killTree(child); console.error(`app-webai: časový strop ${DEADLINE_MS} ms – test zahuben`); process.exit(1); }, DEADLINE_MS);
  try {
    await until('!!window.__czekOpenSettings && !!document.querySelector("[data-czek-profile]")', 'okno OpenCode se skriptem nastavení', 360);
    // 1) sekce Web AI v navigaci a varování vidět, přepínače výchozně VYPNUTÉ
    await ev('window.__czekOpenSettings("webai")');
    await until('!!document.querySelector("[data-czek-settings] button[data-section=\\"webai\\"]")', 'položka Web AI v navigaci');
    await until(warnVisible, 'varování Web AI');
    assert.match(await ev(warnText), /třetí straně/, 'varování zmiňuje odeslání promptu třetí straně');
    assert.strictEqual(await ev(`${masterSwitch}.getAttribute("aria-checked")`), 'false', 'hlavní přepínač výchozně vypnutý');
    assert.strictEqual(await ev('document.querySelector("[data-czek-settings] [data-service=\\"deepseek\\"] [role=switch]").getAttribute("aria-checked")'), 'false', 'přepínač služby výchozně vypnutý');
    assert.notStrictEqual(saved().webai?.enabled, true, 'webai ve výchozím stavu vypnuto (enabled:false)');
    console.log('sekce Web AI: varování vidět, přepínače výchozně vypnuté');

    // 2) zapnutí hlavního přepínače → uloží se, varování zůstává, Monitor součást ukáže
    await ev(`${masterSwitch}.click()`);
    await until(`${masterSwitch}.getAttribute("aria-checked") === "true"`, 'hlavní přepínač zapnutý');
    assert.strictEqual(saved().webai?.enabled, true, 'webai.enabled uložen jako true');
    const tOn = Date.now(); // monitor-now.json píší každých 15 s → čekat musím na snímek až PO zapnutí
    assert.ok(await ev(warnVisible), 'varování je i po zapnutí vidět');
    assert.match(await ev('document.querySelector("[data-czek-settings] [data-warn][role=status]").textContent'), /zapnut[oé]/, 'panel potvrdil zapnutí');
    console.log('hlavní přepínač se uložil, varování zůstává');

    // 3) zapnutí služby DeepSeek → uloží se per-service
    await ev('document.querySelector("[data-czek-settings] [data-service=\\"deepseek\\"] [role=switch]").click()');
    await until('document.querySelector("[data-czek-settings] [data-service=\\"deepseek\\"] [role=switch]").getAttribute("aria-checked") === "true"', 'přepínač DeepSeek zapnutý');
    assert.strictEqual(saved().webai?.services?.deepseek?.enabled, true, 'webai.services.deepseek.enabled uložen jako true');
    console.log('přepínač služby DeepSeek se uložil');

    // Přihlásit otevře panel přes Nastavení. Jeho zavírací tlačítko musí zůstat skutečně klikatelné.
    await ev('document.querySelector("[data-czek-settings] [data-webai-login=\\"deepseek\\"]").click()');
    await waitNode(() => (fake.stats.pages['/deepseek'] || 0) >= 1, 'falešný web zobrazil stránku služby (Přihlásit)');
    await until('(() => { const m = document.querySelector("[data-czek-settings] [data-warn][role=status]"); return !!m && (m.textContent.includes("prohlížeči appky") || m.textContent.includes("Panel Prohlížeč")); })()', 'zpráva o přihlášení po Přihlásit', 30);
    await until('document.documentElement.classList.contains("czek-br-open")', 'panel se otevřel přes Nastavení');
    const closePoint = await ev(`(() => {
      const button = document.querySelector('[data-czek-br] .br-bar button:last-child');
      const r = button.getBoundingClientRect();
      const x = r.x + r.width / 2;
      const y = r.y + r.height / 2;
      return { x, y, clickable: button.contains(document.elementFromPoint(x, y)) };
    })()`);
    assert.ok(closePoint.clickable, 'Nastavení nesmí překrýt × v liště prohlížeče');
    const target = await cdp.page(CDP, OC);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await cdp.call(target, 'Input.dispatchMouseEvent', { type, x: closePoint.x, y: closePoint.y, button: 'left', clickCount: 1 });
    }
    await until('!document.documentElement.classList.contains("czek-br-open")', 'panel se zavřel kliknutím na ×');
    assert.ok(await ev('!!document.querySelector("[data-czek-settings]")'), 'Nastavení po zavření prohlížeče zůstává otevřené');
    console.log('Přihlásit: prohlížeč přes Nastavení lze zavřít kliknutím na ×');

    // 5) tlačítko Vyzkoušet: malý testovací dotaz přes frontu služby → engine pošle prompt na falešný web
    //    (stats.posts + stats.prompts), odpověď se vrátí přes stav 'ok', řádek služby ukáže „odpovídá“.
    await ev('document.querySelector("[data-czek-settings] [data-webai-try=\\"deepseek\\"]").click()');
    await waitNode(() => (fake.stats.posts['/api/v0/chat/chat'] || 0) >= 1, 'falešný web obdržel dotaz ze zkoušky');
    assert.strictEqual(fake.stats.prompts['/api/v0/chat/chat'], 'odpověz slovem ok', 'zkouška poslala přesně testovací prompt');
    await until('(() => { const m = document.querySelector("[data-czek-settings] [data-warn][role=status]"); return !!m && /funguje|neodpověděl|chybí přihlášení|nepřišla|nenašla|limit|člověk/.test(m.textContent); })()', 'zpráva ze zkoušky po Vyzkoušet', 120);
    assert.match(await ev('document.querySelector("[data-czek-settings] [data-warn][role=status]").textContent'), /DeepSeek chat funguje: odpověď přišla za/, 'zkouška služby proběhla (stav ok)');
    assert.match(await ev('document.querySelector("[data-czek-settings]").textContent'), /odpovídá/, 'sekce ukazuje stav služby „odpovídá“');
    assert.ok(loginShared, 'Skryté Web AI používá po zavření panelu stejnou přihlašovací cookie');
    console.log('Vyzkoušet: Web AI po zavření panelu použilo stejnou přihlašovací cookie');

    // 6) Monitor: monitor-now.json (každých 15 s, úplný log zapnutý přes CZEK_FULL_LOG=1) obsahuje součást webai
    //    i success-rate ze zkoušky (detail.calls ≥ 1, detail.ok ≥ 1). Až po zapnutí – starší snímek ukazuje 'off'.
    const monFile = path.join(ud, 'logs', 'monitor-now.json');
    let comp = null;
    for (let i = 0; i < 60 && !comp; i++) {
      await wait(1000);
      try {
        const snap = JSON.parse(fs.readFileSync(monFile, 'utf8'));
        if ((snap.at || 0) < tOn) continue; // snímek před zapnutím hlavního přepínače
        const c2 = (snap.components || []).find((c) => c.id === 'webai') || null;
        if (c2 && (c2.detail?.calls || 0) >= 1) comp = c2; // success-rate až po zkoušce
      } catch {}
    }
    assert.ok(comp, 'monitor-now.json obsahuje součást webai se success-rate (po zkoušce)');
    assert.notStrictEqual(comp.state, 'off', 'Monitor ukazuje Web AI zapnuté (state != off)');
    assert.ok(comp.detail.ok >= 1, 'Monitor počítá úspěšnou zkoušku (detail.ok)');
    console.log('Monitor: součást webai', comp.state, `úspěšnost ${comp.detail.ok}/${comp.detail.calls}`);

    // 7) vypnutí hlavního přepínače → zpět do výchozího stavu (žádný provoz ven)
    await ev(`${masterSwitch}.click()`);
    await until(`${masterSwitch}.getAttribute("aria-checked") === "false"`, 'hlavní přepínač vypnutý');
    assert.strictEqual(saved().webai?.enabled, false, 'webai.enabled uložen jako false');
    assert.match(await ev('document.querySelector("[data-czek-settings] [data-warn][role=status]").textContent'), /vypnut[oé]/, 'panel potvrdil vypnutí');
    console.log('vypnutí se uložilo – výchozí stav obnoven');

    await cdp.shot(CDP, OC, path.join(base, 'nastaveni-webai.png')).catch(() => {});
    await ev('document.querySelector("[data-czek-settings] [data-back]").click()');
    assert.ok(await ev('!document.querySelector("[data-czek-settings]")'), 'nastavení zavřené');
    // 8) zapnout a zavřít nastavení → agent má nástroj web_ai sám, bez ručního restartu; vypnout a zavřít → zase ne
    const tool = async (want, why) => { for (let i = 0; i < 90; i++) { const l = await fetch(`http://${OC}/experimental/tool/ids`, { signal: AbortSignal.timeout(5000) }).then((r) => r.json()).catch(() => null); if (Array.isArray(l) && l.length && l.includes('web_ai') === want) return; await wait(700); } throw new Error('nedočkal jsem se: ' + why); };
    for (const want of [true, false]) {
      await until('!!window.__czekOpenSettings', 'okno', 90); await ev('window.__czekOpenSettings("webai")'); await until(`!!${masterSwitch}`, 'hlavní přepínač');
      if ((await ev(`${masterSwitch}.getAttribute("aria-checked")`)) !== String(want)) await ev(`${masterSwitch}.click()`); await until(`${masterSwitch}.getAttribute("aria-checked") === "${want}"`, 'přepnuto');
      await ev('document.querySelector("[data-czek-settings] [data-back]").click()'); await tool(want, want ? 'nástroj web_ai u agenta po zavření nastavení' : 'web_ai pryč po vypnutí'); console.log(want ? 'agent má web_ai hned po zavření nastavení' : 'po vypnutí ho nemá');
    }
    console.log('app-webai OK');
  } finally {
    clearTimeout(deadline);
    killTree(child);
    try { fake.server.close(); } catch {}
  }
})().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });

// Zabití celého stromu: Windows taskkill /T, Linux jinak SIGKILL skupiny (detached spawn) → žádný sirotek.
function killTree(child) {
  try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); return; } catch {}
  try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch {} }
}