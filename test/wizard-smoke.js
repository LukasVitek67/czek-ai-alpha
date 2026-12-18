'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const I18N = require('../src/i18n');

// Execute only the production handler. No Electron, real IPC, servers or credentials.
const main = fs.readFileSync(require.resolve('../src/main'), 'utf8');
const start = main.indexOf("ipcMain.handle('wizard:smoke'");
assert.notEqual(start, -1);
const end = main.indexOf('\n});', start);
assert.ok(end > start);
const source = main.slice(start, end + '\n});'.length);

async function run(via, body, status = 200) {
  let handler, calls = 0;
  const omniRoute = via === 'omniroute';
  vm.runInNewContext(source, {
    ipcMain: { handle(name, fn) { assert.equal(name, 'wizard:smoke'); handler = fn; } },
    omni: omniRoute ? { ready: true, comboFor() { return 'zdarma-max'; }, ensureKey: async () => null } : null,
    raceUrl: 'http://fixture.invalid',
    proxy: { server: true },
    proxyStatus: () => ({ url: 'http://fixture.invalid' }),
    I18N: { t: (key) => key },
    logLine() {},
    AbortSignal,
    fetch: async (url, opts) => {
      calls++;
      assert.equal(url, 'http://fixture.invalid' + (omniRoute ? '/v1' : '') + '/chat/completions');
      assert.equal(opts.method, 'POST');
      assert.equal(JSON.parse(opts.body).stream, false);
      return { status, ok: status >= 200 && status < 300, text: async () => body, headers: { get: () => null } };
    },
  });
  const result = await handler();
  assert.equal(calls, 1);
  assert.equal(result.via, via);
  return result;
}

const message = (fields) => JSON.stringify({ model: 'test-model', choices: [{ message: fields }] });

(async () => {
  for (const via of ['proxy', 'omniroute']) {
    for (const [label, body, status] of [
      ['reasoning-only', message({ reasoning_content: 'not a visible answer' }), 200],
      ['empty response', '', 204],
      ['malformed JSON', '<html>internal fixture body</html>', 200],
      ['empty choices', '{"choices":[]}', 200],
      ['error envelope', '{"error":{"message":"internal fixture body"}}', 200],
      ['blank content', message({ content: ' \n\t' }), 200],
      ['invalid content type', message({ content: { unexpected: true } }), 200],
      ['tool-only', message({ tool_calls: [{ id: 'call-1' }] }), 200],
    ]) {
      const result = await run(via, body, status);
      assert.equal(result.ok, false, via + ' ' + label);
      assert.equal(result.status, status);
      assert.equal(result.error, 'wiz.smokeNoReply');
      assert.equal('reply' in result, false);
    }
    const good = await run(via, message({ content: '  Ahoj  ', reasoning_content: 'do not expose' }));
    assert.equal(good.ok, true);
    assert.equal(good.model, 'test-model');
    assert.equal(good.reply, 'Ahoj');
    const error = await run(via, '{"error":{"message":"fixture unavailable"}}', 503);
    assert.equal(error.ok, false);
    assert.equal(error.status, 503);
    assert.equal(error.error, 'fixture unavailable');
  }
  assert.ok(I18N._dict['wiz.smokeNoReply']?.every((text) => typeof text === 'string' && text.length));
  assert.equal(I18N._dict['wiz.smokeNoReply'].length, 2);
  console.log('wizard smoke OK (20 mocked responses across proxy and OmniRoute)');
})().catch((error) => { console.error(error); process.exitCode = 1; });
