'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sources = require('../src/chatProviders');

(async () => {
  const env = {};
  const puter = sources.sourceFor('czek-puter');
  const router = sources.sourceFor('czek-free-llm-router');
  assert.deepEqual(sources.configure({}, env), {});
  const settings = { providers: {
    [puter.id]: { key: 'puter-test-token' },
    [router.id]: { key: 'router-test-token' },
  } };
  const out = sources.configure(settings, env);
  assert.equal(out[puter.id].options.apiKey, '{env:CZEK_PUTER_CHAT_KEY}');
  assert.equal(env.CZEK_FREE_LLM_ROUTER_KEY, 'router-test-token');
  assert.ok(out[router.id].models['auto:coding'].tool_call);
  assert.ok(!JSON.stringify(out).includes('test-token'));
  await sources.validate(puter, 'valid-format', () => { throw Error('Puter validation must not submit a billable request'); });
  await sources.validate(router, 'test-router', async (url, opts) => {
    assert.equal(url, 'http://127.0.0.1:4000/v1/models');
    assert.equal(opts.redirect, 'error');
    assert.equal(opts.headers.authorization, 'Bearer test-router');
    return { ok: true, json: async () => ({ data: [{ id: 'auto:coding' }] }) };
  });
  await assert.rejects(() => sources.validate(router, 'test-router', async () => ({ status: 401 })), /rejected/);
  await assert.rejects(() => sources.validate(router, 'test-router', async () => ({
    ok: true, json: async () => ({ data: [{ id: 'other' }] }),
  })), /coding profile/);

  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-chat-providers-'));
  process.env.XDG_CONFIG_HOME = base;
  process.env.XDG_DATA_HOME = path.join(base, 'data');
  delete process.env.OPENCODE_CONFIG_DIR;
  const opencode = require('../src/opencode');
  const opts = { onlyTiers: true, tiers: [], connectedProviders: out };
  const { file } = opencode.writeConfig(33333, [], opts);
  const config = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(config().enabled_providers.includes(puter.id));
  assert.ok(config().enabled_providers.includes(router.id));
  assert.ok(config().model.startsWith('zdarma/'), 'optional providers never become the default');
  delete settings.providers[router.id];
  opts.connectedProviders = sources.configure(settings, env);
  opencode.writeConfig(33333, [], opts);
  assert.ok(!config().provider[router.id]);
  assert.ok(!config().enabled_providers.includes(router.id));
  assert.equal(env.CZEK_FREE_LLM_ROUTER_KEY, undefined);
  console.log('chat-providers OK');
})().catch(err => { console.error(err); process.exitCode = 1; });
