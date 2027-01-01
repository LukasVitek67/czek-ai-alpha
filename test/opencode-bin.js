'use strict';
// Sdílená pojistka pro oc-* testy: bez OpenCode (OPENCODE_BIN nebo opencode v PATH) vrací findOpencode()
// null a spawn(null) shoze nečitelný TypeError – nebo test zavisí, leží-li před spawnem fake provider
// server, který drží event loop (IT 3: oc-toolval/oc-shim visely 120 s; IT 4 změřeno i na oc-guard:
// rc=124 při 30 s). Tuto kontrolu volej na začátku testu (po require), ať test skončí rychle (rc 1)
// se srozumitelnou českou zprávou dřív, než cokoli spustí. Stejný princip jako test/electron-args.js.
const { findOpencode } = require('../src/opencodeServer');

function requireOpencode() {
  const bin = findOpencode();
  if (!bin) {
    console.error('SELHÁNÍ: OpenCode nenalezen – nastav OPENCODE_BIN=<cesta k opencode>.');
    console.error('Linux: ~/.local/share/czek-bench/node_modules/opencode-linux-x64/bin/opencode (viz CLAUDE.md).');
    console.error('Windows: npm i -g opencode-ai, nebo instalaci OpenCode vyřeší samotná czek-ai appka.');
    process.exit(1);
  }
  return bin;
}

/** Volný port hned (synchronně). Pevná čísla se přetahovala mezi souběžnými testy a 4545 si 1. 1. 2027 vzala běžící appka. */
function freePort() {
  return Number(require('child_process').execFileSync(process.execPath, ['-e', 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'], { encoding: 'utf8', windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }));
}

module.exports = { requireOpencode, freePort };