// Restart OpenCode (src/opencodeServer.js) na skutečném OpenCode: tři restarty naráz skončí na stejném portu, běží jen jeden server
// a obsazený port se chvíli počká. OPENCODE_BIN=<opencode> node test/oc-restart-port.js
'use strict';
const assert = require('assert'), fs = require('fs'), net = require('net'), os = require('os'), path = require('path');
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-port-')), x = (k) => { const d = path.join(base, k); fs.mkdirSync(d, { recursive: true }); return d; };
Object.assign(process.env, { XDG_CONFIG_HOME: x('config'), XDG_DATA_HOME: x('data'), XDG_STATE_HOME: x('state'), XDG_CACHE_HOME: x('cache') }); delete process.env.OPENCODE_CONFIG_DIR;
const cp = require('child_process'), real = cp.spawn, born = []; cp.spawn = (...a) => { const c = real(...a); born.push(c); return c; };
const { OpencodeServer, isOpencodeAt } = require('../src/opencodeServer');
const free = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const alive = () => born.filter((c) => c.exitCode === null && c.signalCode === null).length, cwd = x('projekt');
(async () => {
  const s = new OpencodeServer(), port = await free();
  try {
    await s.start(port, cwd); assert.strictEqual(s.port, port);
    const urls = await Promise.all([s.restart(), new Promise((r) => setTimeout(r, 150)).then(() => s.restart()), new Promise((r) => setTimeout(r, 600)).then(() => s.restart())]);
    await new Promise((r) => setTimeout(r, 500));
    assert.strictEqual(s.port, port, 'stejný port: ' + urls.join(' ')); assert.ok(await isOpencodeAt(port)); assert.strictEqual(alive(), 1, 'běží jediný server, ne ' + alive()); assert.ok(born.length <= 4, 'čekající restarty se spojily');
    // port po zabitém serveru drží ještě 2 s někdo jiný
    s.stop(); await new Promise((r) => setTimeout(r, 600)); const block = net.createServer(); await new Promise((r) => block.listen(port, '127.0.0.1', r)); setTimeout(() => block.close(), 2000);
    await s.restart(); assert.strictEqual(s.port, port, 'na obsazený port se počkalo');
    console.log('oc-restart-port OK');
  } finally { s.stop(); }
})().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
