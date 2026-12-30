'use strict';

const assert = require('node:assert/strict');
const vm = require('node:vm');
const { createCompanion } = require('../src/workbench/companion');
const { mobileCode } = require('../src/workbench/mobile');

(async () => {
  let time = Date.now(), reads = 0, allow = true, online = true, sent = 0;
  const dir = '/fixture', id = 'ses_fixture1';
  const sessions = {
    info: async (folder, sid) => {
      assert.equal(folder, dir);
      assert.equal(sid, id);
      return { title: 'Private test', id };
    },
    inspect: async (folder, sid) => {
      reads++;
      assert.equal(folder, dir);
      assert.equal(sid, id);
      return { text: 'not exposed', view: { messages: [{ role: 'user', text: 'example', more: 'not exposed' }],
        state: 'idle', children: [{ title: 'not exposed' }], model: 'not exposed', tools: ['not exposed'] } };
    },
    send: () => { sent++; },
  };
  const host = createCompanion({ sessions, allowed: () => allow, online: () => online, now: () => time, en: () => true, notify() {} });
  try {
    for (const en of [true, false]) new vm.Script(mobileCode(en));
    assert.deepEqual(host.status(dir), { on: false });
    await assert.rejects(host.create(dir, id, 1000000, async () => true), /input/);
    await assert.rejects(host.create(dir, id, 15, async () => false), /cancelled/);
    assert.deepEqual(host.status(dir), { on: false });
    const room = await host.create(dir, id, 15, async () => true);
    assert.equal(host.status('other').url, undefined);
    await assert.rejects(host.create(dir, id, 15, async () => true), /busy/);
    const url = new URL(room.url), origin = url.origin;
    const invite = url.hash.slice(1);
    assert.equal(url.hostname, '127.0.0.1');
    assert.ok(invite.length === 43 && !url.search);
    const post = (route, key, body = '', from = origin) => fetch(origin + '/' + route, {
      method: 'POST', headers: { authorization: 'Bearer ' + key, origin: from }, body,
    });
    const page = await fetch(origin);
    assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.match(page.headers.get('cache-control'), /no-store/);
    const html = await page.text();
    assert.ok(!html.includes(invite) && !html.includes('Private test'));
    assert.equal((await post('pair', invite, '', 'http://example.invalid')).status, 403);
    assert.equal((await post('view', invite)).status, 403);
    assert.equal((await post('pair', 'unused')).status, 403);
    assert.equal(reads, 0);
    const { client } = await (await post('pair', invite)).json();
    assert.notEqual(client, invite);
    assert.equal((await post('pair', invite)).status, 403);
    assert.equal(host.status(dir).url, '');
    assert.equal((await post('view', invite)).status, 403);
    const view = await (await post('view', client)).json();
    assert.equal(view.messages[0].text, 'example');
    assert.ok(!JSON.stringify(view).includes('not exposed'));
    assert.equal((await post('view', client)).status, 429);
    assert.equal((await post('session', client)).status, 404);
    assert.equal((await post('suggest', client, 'a'.repeat(4100))).status, 413);
    assert.equal((await post('suggest', client, 'a suggestion')).status, 200);
    assert.equal((await post('suggest', client, 'another')).status, 429);
    const suggestion = host.status(dir).suggestions[0];
    assert.equal(suggestion.text, 'a suggestion');
    assert.throws(() => host.consume('other', suggestion.key), /missing/);
    assert.equal(host.consume(dir, suggestion.key).suggestions.length, 0);
    assert.equal(sent, 0);
    host.stop();
    assert.equal(host.status(dir).on, false);
    await assert.rejects(post('view', client));
    await host.create(dir, id, 15, async () => true);
    time += 15 * 60000;
    assert.equal(host.status(dir).on, false);
    allow = false;
    await assert.rejects(host.create(dir, id, 15, async () => true), /trust/);
    assert.equal(host.status(dir).on, false);
    console.log('companion OK · loopback, one viewer, text only, expiry, origin, single-use, no execution, revocation');
  } finally { host.stop(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
