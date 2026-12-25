// CELÁ appka: chat, ve kterém agent sestavil program a stránku → řádek nad polem promptu (jméno, složka, Spustit,
// Otevřít složku, Kopírovat cestu). Žádný model, žádné okno (ZDARMA_HIDDEN: otevření se jen zapíše do logu).
//   OPENCODE_BIN=<opencode> [APP_EXE=<czek-ai.exe>] [SHOT=<složka>] node test/app-result.js
'use strict';
const assert = require('assert'); const fs = require('fs'); const os = require('os'); const path = require('path');
const { spawnSync } = require('child_process');
const { makeReplica, launch, killTree } = require('./app-replica'); const { evaluate, shot } = require('./app-cdp');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const cwd = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'czek-res-'))); fs.mkdirSync(path.join(cwd, 'ddg-gui'), { recursive: true });
  fs.writeFileSync(path.join(cwd, 'ddg-gui', 'Hledej.exe'), 'x'); fs.writeFileSync(path.join(cwd, 'navod.html'), '<h1>Návod</h1>');
  const rep = makeReplica({ fakeOmni: true, seedCatalog: true, lastCwd: cwd }); const env = rep.env;
  { const f = path.join(rep.ud, 'settings.json'); fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), router: 'zdarma', wizardDone: true, lang: 'cs' })); } // bez OmniRoute: okno za pár sekund místo 70
  Object.assign(env, { ZDARMA_SKIP_NET: '1', CZEK_NO_AUTO_UPDATE: '1', CZEK_DCP: '0' });
  const now = Date.now(), model = { providerID: 'opencode-omniroute', modelID: 'zdarma-max' };
  const session = (id, title, text, files) => ({
    info: { id, slug: title.toLowerCase(), projectID: 'global', directory: cwd, title, version: '1.19.5', time: { created: now - 60000, updated: now } },
    messages: [
      { info: { id: `msg_${id.slice(4)}a1`, sessionID: id, role: 'user', time: { created: now - 50000 }, agent: 'build', model }, parts: [{ id: `prt_${id.slice(4)}a1`, messageID: `msg_${id.slice(4)}a1`, sessionID: id, type: 'text', text: 'udělej mi prohlížeč' }] },
      { info: { id: `msg_${id.slice(4)}a2`, sessionID: id, role: 'assistant', parentID: `msg_${id.slice(4)}a1`, time: { created: now - 40000, completed: now - 10000 }, modelID: model.modelID, providerID: model.providerID, mode: 'build', agent: 'build', path: { cwd, root: cwd }, cost: 0, tokens: { input: 1, output: 1, reasoning: 0, cache: { read: 0, write: 0 } }, finish: 'stop' },
        parts: [...files.map((f, i) => ({ id: `prt_${id.slice(4)}b${i}`, messageID: `msg_${id.slice(4)}a2`, sessionID: id, type: 'tool', callID: 'c' + i, tool: 'write', state: { status: 'completed', input: { filePath: f, content: 'x' }, output: 'ok', title: path.basename(f), metadata: {}, time: { start: now - 30000, end: now - 29000 } } })),
          { id: `prt_${id.slice(4)}c1`, messageID: `msg_${id.slice(4)}a2`, sessionID: id, type: 'text', text }] },
    ],
  });
  const A = 'ses_00000000000000000000000001', B = 'ses_00000000000000000000000002';
  // po výsledku ještě testy a kontrola, kterou agentovi poslala czek-ai sama
  const more = (s) => {
    const id = s.info.id, k = id.slice(4), a = s.messages[1], q = structuredClone(s.messages[0]), z = structuredClone(a);
    a.parts.splice(-1, 0, { ...structuredClone(a.parts[0]), id: `prt_${k}bz`, callID: 'cz', tool: 'bash', state: { status: 'completed', input: { command: 'npm test', description: 'testy' }, output: 'ℹ tests 29\nℹ pass 29\nℹ fail 0\n', title: 'testy', metadata: { exit: 0, output: '' }, time: { start: now - 20000, end: now - 19000 } } });
    q.info.id = `msg_${k}a3`; q.info.time = { created: now - 9000 }; q.parts = [{ ...q.parts[0], id: `prt_${k}a3`, messageID: q.info.id, text: 'czek-ai: before you finish, check your work once against the request. It asked for:\nudělej mi prohlížeč' }];
    z.info.id = `msg_${k}a4`; z.info.parentID = q.info.id; z.info.time = { created: now - 8000, completed: now - 7000 }; z.parts = [{ id: `prt_${k}c4`, messageID: z.info.id, sessionID: id, type: 'text', text: 'Zkontrolováno, všechno sedí. Program je `ddg-gui/Hledej.exe`, návod `navod.html`.' }];
    s.messages.push(q, z); return s;
  };
  // vlastní config a state: import po sobě nechá zámek instalace pluginů a OpenCode appky by na něj čekalo minutu
  const imp = (s) => { const f = path.join(rep.base, s.info.id + '.json'); fs.writeFileSync(f, JSON.stringify(s)); const r = spawnSync(process.env.OPENCODE_BIN, ['import', f], { cwd, env: { ...env, PWD: cwd, XDG_CONFIG_HOME: path.join(rep.base, 'imp'), XDG_STATE_HOME: path.join(rep.base, 'imp') }, encoding: 'utf8', windowsHide: true, timeout: 60000 }); assert.strictEqual(r.status, 0, (r.stderr || r.stdout || '').slice(-400)); };
  imp(more(session(A, 'Prohlizec', 'Hotovo. Spusť `ddg-gui/Hledej.exe`, návod je v `navod.html`.', [path.join(cwd, 'navod.html')]))); imp(session(B, 'Dotaz', 'Ahoj, nic jsem neměnil.', []));
  const app = launch(rep, process.env.APP_EXE || 'none');
  const ev = (x) => evaluate(rep.cdpPort, String(rep.ocPort), x);
  const until = async (x, what, ms = 40000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(300)) { try { if (await ev(x)) return; } catch {} } throw new Error('nedočkal se: ' + what); };
  const go = (id) => ev(`location.href = '/${Buffer.from(cwd).toString('base64url')}/session/${id}'`);
  const bar = `[...document.querySelectorAll('[data-czek-result] .cr-row')].map((r) => [r.querySelector('.cr-name').textContent, r.querySelector('.cr-dir')?.textContent || '', ...[...r.querySelectorAll('button')].map((b) => b.textContent)])`;
  const t0 = Date.now(), step = (s) => console.log(`  ${((Date.now() - t0) / 1000).toFixed(1)} s ${s}`);
  try {
    await until(`document.readyState === 'complete' && !!document.querySelector('header')`, 'okno OpenCode', 100000); step('okno');
    await go(A); await until(`document.querySelectorAll('[data-czek-result] .cr-row').length === 2`, 'řádky s výsledky', 70000); step('řádky');
    assert.deepStrictEqual(await ev(bar), [['Hledej.exe', 'ddg-gui', 'Spustit', 'Otevřít složku', 'Kopírovat cestu', '×'], ['navod.html', '', 'Otevřít', 'Otevřít složku', 'Kopírovat cestu', '×']]);
    assert.strictEqual(await ev(`document.querySelector('[data-czek-result] .cr-tests').textContent`), 'Testy prošly: 29npm test');
    assert.strictEqual(await ev('Notification.permission'), 'denied', 'upozornění posílá appka, ne stránka');
    const auto = `[...document.querySelectorAll('[data-component="user-message"]')].map((m) => [m.querySelector('[data-czek-auto-btn]')?.textContent || '', m.querySelector('[data-slot="user-message-body"]').getBoundingClientRect().height > 0])`;
    await until(`document.querySelectorAll('[data-czek-auto-btn]').length === 1`, 'automatická zpráva jako řádek'); assert.deepStrictEqual(await ev(auto), [['', true], ['czek-ai: kontrola proti zadání', false]], 'zpráva uživatele zůstala, automatická je sbalená');
    await ev(`document.querySelector('[data-czek-auto-btn]').click()`); assert.strictEqual((await ev(auto))[1][1], true, 'klik ji ukáže'); await ev(`document.querySelector('[data-czek-auto-btn]').click()`);
    const g = await ev(`(() => { const b = document.querySelector('[data-czek-result]').getBoundingClientRect(), f = document.querySelector('[data-czek-result]').nextElementSibling.getBoundingClientRect(); return { left: Math.abs(b.left - f.left), width: Math.abs(b.width - f.width), gap: f.top - b.bottom, h: b.height }; })()`);
    assert.ok(g.left <= 4 && g.width <= 8 && g.gap >= 0 && g.gap <= 12 && g.h <= 90, 'řádky sedí nad polem: ' + JSON.stringify(g));
    await until(`!!document.querySelector('[data-session-title][data-czek-title-lift]')`, 'název chatu v hlavičce'); await wait(300);
    const mid = await ev(`(() => { const c = (e) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; }; return [c(document.querySelector('[data-session-title]')), c(document.querySelector('header'))]; })()`);
    assert.ok(Math.abs(mid[0] - mid[1]) <= 2, 'název chatu uprostřed hlavičky: ' + mid);
    if (process.env.SHOT) { fs.mkdirSync(process.env.SHOT, { recursive: true }); await wait(1200); await shot(rep.cdpPort, String(rep.ocPort), path.join(process.env.SHOT, 'vysledek.png')); }
    await ev(`document.querySelector('[data-czek-result] .cr-go').click()`); await ev(`document.querySelector('[data-czek-result] .cr-folder').click()`); await wait(700);
    const log = fs.readFileSync(path.join(rep.ud, 'zdarma.log'), 'utf8');
    assert.ok(log.includes('[result] open ' + path.join(cwd, 'ddg-gui', 'Hledej.exe')) && log.includes('[result] folder '), 'tlačítka dojdou do appky');
    assert.deepStrictEqual(await ev(`document.querySelectorAll('[data-czek-result] .cr-x')[1].click(); ${bar}.map((r) => r[0])`), ['Hledej.exe'], 'skrytí jednoho řádku');
    fs.rmSync(path.join(cwd, 'ddg-gui', 'Hledej.exe')); await ev(`document.querySelector('[data-czek-result] .cr-go').click()`); await until(`document.querySelector('[data-czek-result] .cr-go').textContent === 'Soubor už tam není'`, 'hláška o smazaném souboru', 5000);
    await go(B); await until(`document.body.innerText.includes('nic jsem neměnil')`, 'druhý chat'); await wait(2500);
    assert.strictEqual(await ev(`document.querySelectorAll('[data-czek-result]').length`), 0, 'chat bez výsledku nemá nic navíc');
    console.log('app-result OK (řádek s výsledkem nad polem promptu, testy, automatická zpráva, tlačítka, skrytí, smazaný soubor, chat bez výsledku)');
  } catch (e) { console.error(e); process.exitCode = 1; try { console.error(await ev('location.href + "\\n" + document.body.innerText.slice(0, 600)'), fs.readFileSync(path.join(rep.ud, 'zdarma.log'), 'utf8').slice(-1800)); } catch {} } finally { killTree(app); rep.catalog?.close(); await wait(1500); for (const d of [rep.base, cwd]) try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }); } catch {} }
})();
