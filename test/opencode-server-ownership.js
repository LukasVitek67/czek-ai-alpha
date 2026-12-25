// Obsazený port při startu: OpenCode z dřívějška (pád appky) se převezme, cizí služba ne.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');

const source = fs.readFileSync(path.join(__dirname, '../src/opencodeServer.js'), 'utf8');

function fixture(externalTitle) {
  const preferred = 4096;
  const alternate = 4367;
  const fakeBin = path.join(__dirname, 'synthetic-opencode.exe');
  const spawned = [];
  const killed = [];
  const binds = [];
  const requests = [];
  const module = { exports: {} };
  const requireFake = (id) => {
    if (id === 'child_process') return {
      spawn(bin, args) {
        const child = new EventEmitter();
        child.stdout = new EventEmitter();
        child.stderr = new EventEmitter();
        child.exitCode = null;
        child.killed = false;
        child.pid = 7001;
        spawned.push({ bin, args, child });
        return child;
      },
      execFileSync(_exe, args) { killed.push(args[1]); },
    };
    if (id === 'net') return { createServer() {
      const probe = new EventEmitter();
      probe.listen = (port, host, listening) => {
        assert.equal(host, '127.0.0.1');
        binds.push(port);
        if (port === preferred) probe.emit('error', Object.assign(new Error('occupied'), { code: 'EADDRINUSE' }));
        else listening();
      };
      probe.address = () => ({ port: alternate });
      probe.close = (callback) => callback();
      return probe;
    } };
    if (id === 'fs') return {
      statSync(file) { return { isFile: () => file === fakeBin }; },
      existsSync: () => true,
    };
    if (id === 'os') return { homedir: () => path.dirname(fakeBin) };
    if (id === 'path') return path;
    if (id === './ocGet') return { opened: new Set() };
    throw new Error('Unexpected dependency: ' + id);
  };
  vm.runInNewContext(source, {
    module, require: requireFake,
    process: { platform: 'win32', env: { OPENCODE_BIN: fakeBin, SHELL: 'synthetic' } },
    AbortSignal, setTimeout,
    async fetch(url) {
      const port = Number(new URL(url).port);
      requests.push(port);
      const title = port === preferred ? externalTitle : 'OpenCode';
      return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(0), text: async () => '<title>' + title + '</title>' };
    },
  });
  return { server: new module.exports.OpencodeServer(), preferred, alternate, fakeBin, spawned, killed, binds, requests };
}

(async () => {
  // Stejná adresa = stejný localStorage okna (šířky panelů, nastavení OpenCode) a žádný druhý proces nad stejnou databází.
  {
    const { server, preferred, spawned, killed } = fixture('OpenCode');
    const url = 'http://127.0.0.1:' + preferred + '/';
    assert.equal(await server.start(preferred), url, 'a running OpenCode keeps its address');
    assert.equal(await server.start(preferred), url);
    assert.equal(spawned.length, 0, 'no second OpenCode next to the running one');
    server.stop();
    assert.deepEqual(killed, [], 'stop does not kill a process this instance did not spawn');
  }
  {
    const { server, preferred, alternate, fakeBin, spawned, killed } = fixture('Unrelated service');
    const url = 'http://127.0.0.1:' + alternate + '/';
    assert.equal(await server.start(preferred), url, 'an unrelated service is not borrowed');
    assert.equal(spawned.length, 1);
    assert.equal(spawned[0].bin, fakeBin);
    assert.deepEqual(Array.from(spawned[0].args), ['serve', '--port', String(alternate), '--hostname', '127.0.0.1']);
    assert.equal(await server.start(preferred), url, 'healthy current child is reused');
    assert.equal(spawned.length, 1);
    server.stop();
    assert.deepEqual(killed, ['7001'], 'stop only the child spawned by this instance');
  }
  console.log('opencode-server-ownership OK');
})().catch((err) => { console.error(err); process.exitCode = 1; });
