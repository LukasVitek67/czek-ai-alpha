// Opravená čeština okna (src/ocCzech.js) proti slovníkům skutečného OpenCode: každý klíč v něm je, místa {{…}} sedí, soubor zůstane platný.
// Po přechodu na nové OpenCode ukáže, které klíče zmizely.   OPENCODE_BIN=<opencode> node test/oc-czech.js
'use strict';
const assert = require('assert/strict'), fs = require('fs'), os = require('os'), path = require('path'), { spawn, spawnSync } = require('child_process');
const { FIX, isCzech, patchCzech, niceCommands } = require('../src/ocCzech');
const BIN = process.env.OPENCODE_BIN || 'opencode', wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-cs-')), port = require('./app-replica').ownPort(46900), env = { ...process.env, npm_config_registry: 'http://127.0.0.1:9/', npm_config_fetch_retries: '0' };
  for (const k of ['CONFIG', 'DATA', 'STATE', 'CACHE']) env[`XDG_${k}_HOME`] = path.join(d, k.toLowerCase());
  const p = spawn(BIN, ['serve', '--port', String(port), '--hostname', '127.0.0.1'], { cwd: d, env, stdio: 'ignore', windowsHide: true }), O = `http://127.0.0.1:${port}`;
  try {
    let html = ''; for (let i = 0; i < 100 && !html; i++) { await wait(300); html = await fetch(O + '/').then((r) => r.text()).catch(() => ''); }
    const main = /\/assets\/index-[\w-]+\.js/.exec(html)?.[0]; assert.ok(main, 'hlavní skript'); const js = await (await fetch(O + main)).text(), names = [...new Set(js.match(/(?<![\w-])cs-[\w-]+\.js/g) || [])].map((n) => 'assets/' + n); assert.equal(names.length, 2, 'dva české slovníky: ' + names);
    const all = {}; let done = 0, code = '';
    for (const n of names) {
      const url = `${O}/${n}`; assert.ok(isCzech(url)); const was = await (await fetch(url)).text(), r = patchCzech(was); done += r.done; code += r.code;
      const f = path.join(d, path.basename(n).replace(/\.js$/, '.mjs')); fs.writeFileSync(f, r.code); assert.equal(spawnSync(process.execPath, ['--check', f]).status, 0, n + ' je platný skript');
      for (const m of was.matchAll(/"([\w.-]+)":\s*(?:"|`)/g)) all[m[1]] = 1;
    }
    const gone = Object.keys(FIX).filter((k) => !all[k]); assert.deepEqual(gone, [], 'klíče, které OpenCode nemá'); assert.equal(done, Object.keys(FIX).length, 'všechny texty dosazené (jinak nesedí {{…}})');
    assert.match(code, /"ui\.sessionTurn\.diffs\.changed\.other":\s*"Změněno \{\{count\}\} souborů"/); assert.ok(!isCzech(O + '/assets/css-abc.js') && !isCzech(O + '/assets/csharp-abc.js') && !isCzech(O + '/assets/csv-abc.js'));
    for (const [k, v] of Object.entries(FIX)) assert.ok(!/\b(?:Připojte|Vyberte|Zadejte|Přidejte|Napište|Zkontrolujte|relac)/i.test(v), `${k}: vykání nebo „relace“`);
    const cmds = await (await fetch(`${O}/command`)).json(), cs = niceCommands(cmds, 'cs'), en = niceCommands(cmds, 'en'), of = (l, n) => l.find((c) => c.name === n); assert.match(of(cs, 'init').description, /pravidla pro agenta/); assert.match(of(cs, 'review').description, /Zkontroluje změny/); assert.match(of(en, 'review').description, /finds mistakes/); assert.equal(of(cs, 'init').template, of(cmds, 'init').template);
    assert.equal(niceCommands([{ name: 'ralph', source: 'command', description: 'czek-ai: smyčka' }], 'cs')[0].description, 'Smyčka'); assert.equal(niceCommands([{ name: 'review', source: 'command', description: 'moje vlastní' }], 'cs')[0].description, 'moje vlastní');
    assert.equal(patchCzech('x={"common.clear":"Bez {{a}}"}').done, 0, 'jiná místa → text zůstane');
    console.log(`oc-czech OK (${done} textů)`);
  } finally { p.kill(); if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true }); await wait(500); try { fs.rmSync(d, { recursive: true, force: true }); } catch {} }
})().catch((e) => { console.error('oc-czech FAILED:', e.message); process.exit(1); });
