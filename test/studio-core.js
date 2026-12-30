'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { Readable } = require('node:stream');
const { createHash, createHmac } = require('node:crypto');
const { release, installed, verifiedCopy } = require('../src/studio/runtime');
const { configure, validProof, localPort, environment } = require('../src/studio/server');
const { visible, scrub, excerpt, insert, addToDraft } = require('../src/studio/transfer');
const { setLocalGitDir } = require('../src/opencodeServer');

async function fresh(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'czek-studio-unit-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}
test('only supported release artifacts with pinned SHA-256', () => {
  for (const [platform, cpu] of [['win32','x64'],['linux','x64'],['linux','arm64'],['win32','arm64'],['darwin','arm64']]) {
    const b = release(platform, cpu);
    assert.ok(b.size > 0);
    assert.equal(b.url, 'https://github.com/pingdotgg/t3code/releases/download/v' + b.version + '/' + b.file);
    assert.match(b.hash, /^[a-f0-9]{64}$/);
    assert.ok(b.name.endsWith(platform + '-' + cpu));
  }
  assert.equal(release('unknown','arm64'), null);
});
test('reject truncated, oversized and modified archives before extraction', async t => {
  const dir = await fresh(t);
  const bytes = Buffer.from('archive');
  const build = { size: bytes.length, hash: createHash('sha256').update(bytes).digest('hex') };
  const events = [];
  const copy = (name, data) => verifiedCopy(Readable.from([Buffer.from(data)]), path.join(dir,name), build,
    new AbortController().signal, p => events.push(p));
  await assert.rejects(copy('short', 'arch'), /integrity/);
  await assert.rejects(copy('long', 'archives'), /integrity/);
  await assert.rejects(copy('change', 'Archive'), /integrity/);
  await copy('ok', bytes);
  assert.equal(events.at(-1), 100);
  assert.equal(installed(dir), null);
});
test('server identity depends on both private pipe and per-request challenge', () => {
  const proof = createHmac('sha256','test').update('t3-desktop-readiness:challenge').digest('hex');
  assert.ok(validProof('test','challenge',proof));
  assert.ok(!validProof('other','challenge',proof));
  assert.ok(!validProof('test','stale',proof));
  assert.ok(!validProof('test','challenge',''));
});
test('preserve Studio preferences across restarts, refresh only managed local endpoint', async t => {
  const dir = await fresh(t), oc = { origin: 'http://127.0.0.1:4567', bin: path.join(dir, 'opencode'), model: 'zdarma/max' };
  const file = path.join(dir, 'userdata','settings.json');
  await assert.rejects(configure(dir, { ...oc, origin: 'http://127.0.0.1:4567.example.com' }), /opencode/);
  await configure(dir, oc);
  const read = async () => JSON.parse(await fs.readFile(file, 'utf8'));
  const settings = await read();
  assert.equal(settings.defaultRuntimeMode,'approval-required');
  assert.equal(settings.defaultModelSelection.model,'zdarma/max');
  settings.defaultModelSelection = { instanceId: 'codex', model: 'local-choice' };
  settings.providerInstances.opencode.enabled = false;
  await fs.writeFile(file, JSON.stringify(settings));
  const next = { ...oc, origin: 'http://127.0.0.1:1234' };
  await configure(dir, next);
  settings.providerInstances.opencode.config.serverUrl = next.origin;
  assert.deepEqual(await read(), settings);
  settings.providerInstances.opencode.config.serverUrl = 'https://custom.invalid';
  await fs.writeFile(file, JSON.stringify(settings));
  await configure(dir, oc);
  assert.deepEqual(await read(), settings);
  await fs.writeFile(file, '{');
  await assert.rejects(configure(dir, oc), /settings/);
  assert.equal(await fs.readFile(file, 'utf8'), '{');
});
test('keep a stable local origin, avoid occupied ports and do not inherit service configuration', async t => {
  const dir = await fresh(t), port = await localPort(dir);
  assert.equal(await localPort(dir), port);
  const server = require('node:net').createServer();
  await new Promise((ok, fail) => server.once('error', fail).listen(port, '127.0.0.1', ok));
  t.after(() => server.close());
  assert.notEqual(await localPort(dir), port);
  const env = environment(dir);
  assert.equal(env.T3CODE_HOME, dir);
  assert.equal(env.T3CODE_LAN, 'false');
  assert.equal(env.T3CODE_TELEMETRY_TIER, 'off');
  assert.ok(!env.ELECTRON_RUN_AS_NODE && !env.NODE_OPTIONS && !env.VITE_DEV_SERVER_URL);
  if (process.platform === 'win32') {
    const fakeGit = path.join(dir, 'portable-git');
    await fs.mkdir(path.join(fakeGit, 'bin'), { recursive: true });
    await fs.mkdir(path.join(fakeGit, 'cmd'), { recursive: true });
    await fs.writeFile(path.join(fakeGit, 'bin', 'bash.exe'), 'stub');
    await fs.writeFile(path.join(fakeGit, 'cmd', 'git.exe'), 'stub');
    const prevIgnore = process.env.ZDARMA_IGNORE_SYSTEM_GIT;
    process.env.ZDARMA_IGNORE_SYSTEM_GIT = '1';
    setLocalGitDir(fakeGit);
    try {
      const envWithGit = environment(dir);
      const pathVal = envWithGit.PATH || envWithGit.Path || '';
      assert.ok(pathVal.toLowerCase().includes(path.join(fakeGit, 'cmd').toLowerCase()), 'portable Git cmd added to Studio PATH');
    } finally {
      setLocalGitDir(null);
      if (prevIgnore === undefined) delete process.env.ZDARMA_IGNORE_SYSTEM_GIT;
      else process.env.ZDARMA_IGNORE_SYSTEM_GIT = prevIgnore;
    }
  }
});
test('handoff excludes hidden items, tools and secrets, ignores closed popovers and blocks visible modals', async () => {
  const items = ['user_message','reasoning','command_execution','assistant_message'].map(type => ({ visibility: 'local', item: { type, text: type } }));
  items.push({ visibility:'synthetic', item: { type:'user_message', text:'synthetic' } });
  assert.deepEqual(visible(items).map(m => m.text), ['user_message','assistant_message']);
  assert.ok(!scrub('API_KEY=private abc\nAuthorization: Bearer private\nhttps://user:private@example.invalid').includes('private'));
  const large = Array.from({length: 10}, (_, i) => ({ role: 'user', text: 'message' + i + '-'.repeat(5000) }));
  const partial = excerpt(large, false);
  assert.ok(partial.length <= 8000 && partial.includes('message9') && !partial.includes('message0'));
  assert.equal(await addToDraft({ isDestroyed: () => false, getURL: () => 'new' }, 'draft', false, 'old'), false);
  const src = insert.toString();
  assert.ok(src.includes(':not([data-closed])') && src.includes('checkVisibility'), 'insert ignores Base UI pre-mounted hidden popovers');
});
