// setup a CLI token běží asynchronně: hlavní proces Electronu (appka i záložní proxy) během nich nestojí.
// Falešný OmniRoute v dočasné složce.  node test/omni-async-spawn.js
'use strict';
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { OmniRoute } = require('../src/omniroute');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-spawn-'));
  const utils = path.join(dir, 'bin', 'cli', 'utils');
  const bin = path.join(dir, 'bin', 'omniroute.mjs');
  const marker = path.join(dir, 'setup.txt');
  const mod = path.join(utils, 'cliToken.mjs');
  try {
    fs.mkdirSync(utils, { recursive: true });
    fs.writeFileSync(mod, "export const getCliToken = () => new Promise((r) => setTimeout(() => r('a'.repeat(64)), 400));");
    fs.writeFileSync(bin, "import fs from 'fs'; setTimeout(() => fs.writeFileSync('setup.txt', process.argv.slice(2).join(' ') + ' ' + process.env.DATA_DIR), 400);");
    const o = new OmniRoute({ dataDir: dir });
    o.inst = { root: dir, bin };
    o.nodeBin = process.execPath;
    let ticks = 0;
    const timer = setInterval(() => ticks++, 20);
    await o.preseedDashboard();
    assert.equal(fs.readFileSync(marker, 'utf8'), 'setup --non-interactive ' + dir);
    assert.ok(ticks >= 3, 'event loop runs during setup: ' + ticks);
    ticks = 0;
    assert.equal(await o.token(), 'a'.repeat(64));
    assert.ok(ticks >= 3, 'event loop runs during token: ' + ticks);
    clearInterval(timer);
    // chyba spuštění: jako dřív bez výjimky, token null
    o.nodeBin = path.join(dir, 'neni');
    await o.preseedDashboard();
    assert.equal(await o.token(), null);
    console.log('omni-async-spawn OK');
  } finally {
    for (const f of [marker, mod, bin]) try { fs.unlinkSync(f); } catch {}
    for (const d of [utils, path.join(dir, 'bin', 'cli'), path.join(dir, 'bin'), dir]) try { fs.rmdirSync(d); } catch {}
  }
})().catch((e) => { console.error(e); process.exit(1); });
