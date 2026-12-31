// Celá appka na kopii stavu uživatele (test/app-replica.js), přes CDP jako uživatel:
//  1) seznam úkolů pod promptem skrytý;
//  2) novější czek-ai-X.Y.Z.exe „na ploše“ (CZEK_DESKTOP_DIR) → lišta s restartem.
//   APP_EXE=none node test/app-ui.js   (REPLICA_OC_PORT=4419 – běží i vedle otevřené appky uživatele)
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeReplica, launch, killTree } = require('./app-replica');
const cdp = require('./app-cdp');

const OC_PORT = Number(process.env.REPLICA_OC_PORT) || require('./app-replica').ownPort(44100);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const b64 = (d) => Buffer.from(d).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

(async () => {
  const rep = makeReplica({ ocPort: OC_PORT, uiState: false });
  const desk = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-desk-'));
  fs.writeFileSync(path.join(desk, 'czek-ai-9.9.9.exe'), 'x');
  rep.env.CZEK_DESKTOP_DIR = desk;
  const child = launch(rep, process.env.APP_EXE || 'none'); // bez APP_EXE zdrojáky, ne stará sestavená appka v dist
  const P = `127.0.0.1:${OC_PORT}`;
  const ev = (js) => cdp.evaluate(rep.cdpPort, P, js);
  const res = {};
  try {
    let ok = false;
    for (let i = 0; i < 300 && !ok; i++) { ok = !!(await cdp.page(rep.cdpPort, P)); if (!ok) await wait(1000); }
    assert.ok(ok, 'OpenCode window did not appear');
    const sessions = await (await fetch(`http://${P}/session`)).json();
    if (!Array.isArray(sessions) || !sessions.length) { const { DatabaseSync } = require('node:sqlite'), f = path.join(rep.env.XDG_DATA_HOME, 'opencode', 'opencode.db'); const d = new DatabaseSync(f, { readOnly: true }); console.log('kopie profilu: chatů v databázi', d.prepare('select count(*) n from session').get().n, d.prepare('pragma quick_check').get(), JSON.stringify(sessions).slice(0, 300), await (await fetch(`http://${P}/path`)).text()); d.close(); }
    const last = sessions.sort((a, b) => b.time.updated - a.time.updated)[0];
    // jiný port než 4096 = jiný původ, bez localStorage uživatele → OpenCode by kreslilo nové rozvržení; appka
    // u uživatele jede v klasickém (stejně jako při prvním spuštění: newLayoutDesigns false)
    await ev(`(() => { const s = JSON.parse(localStorage.getItem('settings.v3') || '{}'); s.general = { ...(s.general || {}), newLayoutDesigns: false }; localStorage.setItem('settings.v3', JSON.stringify(s)); return 1; })()`);
    await ev(`location.href = '/${b64(last.directory)}/session/${last.id}'; 1`);
    for (let i = 0; i < 60 && !await ev(`!!document.querySelector('form [contenteditable=true]') && !!window.__czekOpenSettings`).catch(() => false); i++) await wait(500);
    // seznam úkolů skrytý
    res.todo = await ev(`(() => { const d = document.createElement('div'); d.setAttribute('data-component', 'session-todo-dock'); document.body.append(d); const v = getComputedStyle(d).display; d.remove(); return v; })()`);
    assert.strictEqual(res.todo, 'none', 'todo dock hidden');
    // lišta s novou verzí
    let up = null;
    for (let i = 0; i < 10 && !up; i++) { up = await ev(`document.querySelector('[data-czek-upgrade]')?.innerText || null`); if (!up) await wait(1000); }
    console.log('lišta nové verze:', JSON.stringify(up));
    assert.match(up || '', /9\.9\.9/, 'upgrade bar shows the newer version');
    console.log(`app-ui OK (úkoly skryté; lišta nové verze)`);
  } finally {
    killTree(child);
    setTimeout(() => { try { fs.rmSync(rep.base, { recursive: true, force: true }); fs.rmSync(desk, { recursive: true, force: true }); } catch {} }, 3000);
  }
})().catch((e) => { console.error(e.message || e); process.exitCode = 1; });
