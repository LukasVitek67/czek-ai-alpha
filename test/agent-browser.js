// agent-browser v czek-ai (src/agentBrowser.js): instalace do dočasné složky (npm --prefix, žádné -g), PATH a systémový
// Chrome/Edge pro agenta, a skutečné použití jako agent: otevřít stránku, set viewport 390 844 (opravdu 390 px), snímek,
// chyba v konzoli. Síť: stáhne agent-browser z npm (~10 MB).
//   node test/agent-browser.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const ab = require('../src/agentBrowser');
const { findNode } = require('../src/omniroute');
const { npmCliFor } = require('../src/installer');

(async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-ab-'));
  const env = { PATH: 'X' };
  try {
    assert.strictEqual(ab.ready(d), false);
    ab.applyEnv(d, env);
    assert.strictEqual(env.PATH.split(path.delimiter)[0], ab.binDir(d), 'binárka první v PATH');
    const br = ab.systemBrowser();
    console.log('systémový prohlížeč:', br);
    if (br) assert.strictEqual(env.AGENT_BROWSER_EXECUTABLE_PATH, br);
    const nd = findNode();
    const r = await ab.install(d, { node: nd.node, npmCli: npmCliFor(nd.node), log: (...a) => console.log(...a) });
    assert.ok(r.ok && ab.ready(d), 'nainstalováno: ' + r.error);
    const again = await ab.install(d, { node: nd.node, npmCli: npmCliFor(nd.node) });
    assert.ok(again.skipped, 'podruhé se neinstaluje');
    const run = (...a) => execFileSync(ab.binPath(d), a, { encoding: 'utf8', env: { ...process.env, ...env, AGENT_BROWSER_SESSION: 'czek-test-' + process.pid }, timeout: 90000 }).trim();
    assert.match(run('--version'), new RegExp(ab.VERSION.replace(/\./g, '\\.')));
    // první krok skillu agent-browser: návod core z balíčku (dřív „Skills directory not found“ → agent to zkoušel dokola)
    assert.match(execFileSync(ab.binPath(d), ['skills', 'get', 'core'], { encoding: 'utf8', env: { ...process.env, ...env, HOME: d, USERPROFILE: d }, timeout: 30000 }), /name: core/, 'skills get core');
    if (br) {
      const page = path.join(d, 'p.html');
      fs.writeFileSync(page, '<!doctype html><meta name=viewport content="width=device-width"><h1 id=w></h1><script>w.textContent=innerWidth+"x"+innerHeight;console.error("czek-test-error")</script>');
      run('open', 'file:///' + page.replace(/\\/g, '/'));
      run('set', 'viewport', '390', '844');
      run('reload');
      const wh = run('eval', 'innerWidth+"x"+innerHeight');
      console.log('viewport:', wh);
      assert.match(wh, /390x844/, 'opravdu 390 px (headless Chrome sám pod 500 px neumí)');
      const shot = path.join(d, 'phone.png');
      run('screenshot', shot);
      assert.ok(fs.statSync(shot).size > 1000, 'snímek');
      const cons = run('errors');
      console.log('chyby stránky:', cons.slice(0, 120));
      run('close');
    }
    console.log('agent-browser OK (instalace do složky, PATH + systémový prohlížeč, viewport 390, snímek)');
  } finally {
    try { execFileSync(ab.binPath(d), ['close'], { stdio: 'ignore', env: { ...process.env, ...env, AGENT_BROWSER_SESSION: 'czek-test-' + process.pid }, timeout: 20000 }); } catch {}
    setTimeout(() => { try { fs.rmSync(d, { recursive: true, force: true }); } catch {} }, 2000);
  }
})().catch((e) => { console.error(e.message || e); process.exitCode = 1; });
