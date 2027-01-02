'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createLocalStrata, KEY_ENV } = require('../src/localStrata');

(async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'czek-strata-'));
  let active = false;
  let unsupported = true;
  let launches = 0;
  let key;
  const execute = async (file, args, opts) => {
    if (file === 'tar.exe') {
      const stage = args.at(-1);
      await fs.mkdir(path.join(stage, 'python'));
      await fs.writeFile(path.join(stage, 'python', 'python.exe'), '');
      await fs.writeFile(path.join(stage, 'strata.py'), '');
      return {};
    }
    assert.ok(opts.windowsHide);
    assert.ok(opts.env.APPDATA.startsWith(temp));
    if (args.includes('--version')) return { stdout: 'Strata Terminal 0.1.100' };
    if (args.includes('--plan') || args.includes('--yes')) {
      assert.equal(args[args.indexOf('--access') + 1], 'local');
      assert.equal(args[args.indexOf('--api-key-env') + 1], KEY_ENV);
      key = opts.env[KEY_ENV];
      assert.match(key, /^[a-f0-9]{64}$/);
    }
    if (args.includes('--plan')) return { stdout: JSON.stringify({ ok: true, plan: {
      warnings: unsupported ? ['This model may not start on this card.'] : [], download: { gb: 27.2 },
    } }) };
    if (args.includes('--yes')) { launches++; active = true; }
    if (args.includes('--stop')) active = false;
    return { stdout: JSON.stringify({ ok: true, running: active ? [{}] : [] }) };
  };
  const fetchFn = async (url, opts) => {
    const target = new URL(url);
    assert.equal(target.protocol, 'http:');
    assert.equal(target.hostname, '127.0.0.1');
    assert.ok(target.port);
    assert.equal(target.pathname, '/v1/models');
    assert.equal(opts.headers.authorization, 'Bearer ' + key);
    assert.equal(opts.redirect, 'error');
    return { ok: active, json: async () => ({ data: [{ id: 'qwen4-35b-a3b' }] }) };
  };
  const installArchive = async (release, dir) => {
    assert.match(release.sha256, /^[a-f0-9]{64}$/);
    return path.join(dir, release.name);
  };
  const create = () => createLocalStrata(() => temp, { execute, fetchFn, installArchive, platform: 'win32', arch: 'x64' });
  const service = create();
  const options = { context: 16384, build: 'Compact', vision: 'gpu', parallel: 2 };
  assert.equal((await service.status()).installed, false);
  await assert.rejects(() => service.operation('start', options), /Check hardware/);
  assert.equal((await service.operation('install')).installed, true);
  assert.equal((await service.operation('plan', options)).plan.blocked, true);
  await assert.rejects(() => service.operation('start', options), /not start/);
  assert.equal(launches, 0);
  unsupported = false;
  assert.match((await service.operation('plan', options)).plan.estimated, /27.2 GB/);
  await assert.rejects(() => service.operation('start', { ...options, parallel: 4 }), /Check hardware/);
  assert.equal((await service.operation('start', options)).running, true);
  assert.equal((await service.operation('start', options)).running, true);
  assert.equal(launches, 1);
  const reopened = create();
  const local = await reopened.provider();
  assert.equal(local.key, key);
  assert.ok(!JSON.stringify(local.config).includes(key));
  assert.deepEqual(local.config.models['qwen4-35b-a3b'].modalities.input, ['text', 'image']);
  assert.equal((await reopened.operation('stop')).running, false);
  assert.equal((await reopened.operation('stop')).running, false);
  assert.ok(await reopened.provider(), 'existing and restarted chats retain the model selection');
  // chyba bez klíče (prázdný klíč) nesmí rozbít hlášku vložením [redacted] mezi každý znak
  const badKeyDir = await fs.mkdtemp(path.join(os.tmpdir(), 'czek-strata-err-'));
  await fs.mkdir(path.join(badKeyDir, 'local-ai', 'strata', '0.1.100', 'python'), { recursive: true });
  await fs.writeFile(path.join(badKeyDir, 'local-ai', 'strata', '0.1.100', 'python', 'python.exe'), '');
  await fs.writeFile(path.join(badKeyDir, 'local-ai', 'strata', '0.1.100', 'strata.py'), '');
  await fs.writeFile(path.join(badKeyDir, 'local-ai', 'strata', 'connection.json'), JSON.stringify({ port: 12345, key: '' }));
  const errSvc = createLocalStrata(() => badKeyDir, { execute: async () => ({ stdout: JSON.stringify({ ok: false, error: { message: 'GPU busy' } }) }), fetchFn, installArchive, platform: 'win32', arch: 'x64' });
  await assert.rejects(() => errSvc.operation('stop'), (e) => e.message === 'GPU busy');
  await fs.rm(badKeyDir, { recursive: true, force: true });
  console.log('local-strata OK');
})().catch(err => { console.error(err); process.exitCode = 1; });
