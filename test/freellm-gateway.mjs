import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const gw = require('../src/freellmGateway.js');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-flm-'));
try {
  // 1) Missing binary
  const missing = await gw.status({ userData: tmp, appPath: tmp, port: 59991 });
  assert.equal(missing.installed, false);
  assert.equal(missing.running, false);
  assert.equal(missing.managed, false);

  const startMissing = await gw.start({ userData: tmp, appPath: tmp, port: 59991, waitMs: 500 });
  assert.equal(startMissing.missing, true);
  assert.equal(startMissing.started, false);

  // 2) Candidate resolution finds userData/gateway/FreeLLMAPI.exe
  const gwDir = path.join(tmp, 'gateway');
  fs.mkdirSync(gwDir, { recursive: true });
  const fakeExe = path.join(gwDir, 'FreeLLMAPI.exe');
  fs.writeFileSync(fakeExe, 'stub');
  assert.equal(gw.findBinary({ userData: tmp }), fakeExe);

  // 3) isRunning recognizes 401 and 200 on /v1/models
  const srv = http.createServer((req, res) => {
    res.writeHead(401, { 'content-type': 'application/json' });
    res.end('{"error":"unauthorized"}');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  try {
    assert.equal(await gw.isRunning(port), true);
    const already = await gw.start({ userData: tmp, appPath: tmp, port });
    assert.equal(already.alreadyRunning, true);
    assert.equal(already.started, false);
    assert.equal(gw.stop(), false, 'must not kill an externally running server');
  } finally {
    await new Promise((r) => srv.close(r));
  }

  console.log('freellm-gateway OK');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
