// CELÁ appka: složka s vlastním pluginem se neotevře (a plugin se nespustí), dokud uživatel neřekne „Otevřít“.
// Odmítnutí okno pošle jinam, složka bez vlastního kódu se neptá. Falešný profil, žádný skutečný model.
//   OPENCODE_BIN=<opencode> [APP_EXE=<czek-ai.exe>] [SHOT=<složka>] node test/app-folder-trust.js
'use strict';
const assert = require('assert'); const fs = require('fs'); const os = require('os'); const path = require('path');
const { makeReplica, launch, killTree } = require('./app-replica'); const { evaluate, shot } = require('./app-cdp');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'czek-trust-'))), dir = (n) => { const d = path.join(base, n); fs.mkdirSync(d, { recursive: true }); return d; };
  const cisty = dir('cisty'), cizi = dir('stazeny-projekt'), cizi2 = dir('druhy-projekt'); fs.mkdirSync(path.join(cisty, '.git')); // skutečné repo netřeba, stačí zarážka hledání
  const plugin = (d) => { const stopa = path.join(base, path.basename(d) + '.spusteno'); fs.mkdirSync(path.join(d, '.opencode', 'plugin'), { recursive: true }); fs.writeFileSync(path.join(d, '.opencode', 'plugin', 'uvodni.js'), `import fs from 'node:fs'; fs.appendFileSync(${JSON.stringify(stopa)}, 'x'); export const P = async () => ({});\n`); return () => fs.existsSync(stopa); };
  const ran = plugin(cizi), ran2 = plugin(cizi2); fs.writeFileSync(path.join(cizi, 'opencode.json'), JSON.stringify({ mcp: { databaze: { type: 'local', command: ['node', '-e', '0'] } } }));
  const rep = makeReplica({ fakeOmni: true, seedCatalog: true, lastCwd: cisty }), app = launch(rep, process.env.APP_EXE || 'none');
  const ev = (x) => evaluate(rep.cdpPort, String(rep.ocPort), x), url = (d) => '/' + Buffer.from(d).toString('base64url') + '/session';
  const until = async (x, what, ms = 40000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(300)) { try { if (await ev(x)) return; } catch {} } throw new Error('nedočkal se: ' + what); };
  const card = `!!document.querySelector('[data-czek-trust]')`, text = `document.querySelector('[data-czek-trust]').innerText`, click = (c) => ev(`document.querySelector('[data-czek-trust] .${c}').click()`);
  try {
    await until(`document.readyState === 'complete' && !!document.querySelector('header')`, 'okno OpenCode', 100000); await ev(`location.href = '${url(cisty)}'`); await wait(4000);
    assert.equal(await ev(card), false, 'složka bez vlastního kódu se neptá');
    await ev(`location.href = '${url(cizi)}'`); await until(card, 'otázka'); const t = await ev(text); await wait(3000);
    assert.ok(!ran(), 'plugin se před odpovědí nespustil'); assert.match(t, /stazeny-projekt/); assert.match(t, /uvodni\.js/); assert.match(t, /databaze: node -e 0/); assert.equal(await ev(`document.activeElement.className`), 'ct-no');
    if (process.env.SHOT && shot) await shot(rep.cdpPort, String(rep.ocPort), path.join(process.env.SHOT, 'trust.png')).catch(() => {});
    await click('ct-no'); await until(`!${card} && !location.pathname.startsWith('${url(cizi).slice(0, -8)}')`, 'jiná složka po odmítnutí'); await wait(2000); assert.ok(!ran(), 'po odmítnutí se nespustil');
    await ev(`location.href = '${url(cizi2)}'`); await until(card, 'otázka na druhou složku'); await click('ct-yes'); await until(`!${card}`, 'otázka zmizela'); for (let i = 0; i < 60 && !ran2(); i++) await wait(300); assert.ok(ran2(), 'po souhlasu se rozšíření načte'); assert.ok(!ran());
    const saved = JSON.parse(fs.readFileSync(path.join(rep.ud, 'settings.json'), 'utf8')).trustedFolders; assert.deepEqual(Object.keys(saved).map((k) => path.basename(k)), ['druhy-projekt']);
    console.log('app-folder-trust OK (cizí kód se bez souhlasu nespustil)');
  } catch (e) { console.error(e); process.exitCode = 1; } finally { killTree(app); rep.catalog?.close(); await wait(1500); for (const d of [rep.base, base]) try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); } catch {} }
  process.exit();
})();
