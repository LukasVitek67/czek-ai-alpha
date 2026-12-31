'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../src/ocPreload.js'), 'utf8');
const start = source.indexOf('function initActive() {');
const end = source.indexOf('\nfunction initNoModelsWatch()', start);
assert.ok(start >= 0 && end > start);

async function check(rejectOld, duringSwitch = false) {
  let sid = 'a';
  let pill;
  let visibility;
  const calls = [];
  const node = () => ({
    style: {}, dataset: {}, setAttribute() {},
    append(toggle, contents) {
      this.toggle = toggle;
      toggle.nextElementSibling = contents;
    },
    querySelector(selector) {
      return selector === '[data-czek-full-auto]' ? this.parts?.find((part) => part.dataset?.czekFullAuto === '') : this.toggle;
    },
    replaceChildren(...parts) { this.parts = parts; this.text = parts.at(-1)?.text; },
    remove() { pill = undefined; },
  });
  const box = { after(p) { p.previousElementSibling = box; pill = p; } };
  const form = { parentElement: box };
  const document = {
    hidden: false, head: { append() {} }, createElement: node,
    createTextNode: (text) => ({ text }), querySelectorAll: () => [],
    querySelector: (selector) => selector === '[data-zdarma-active]' ? pill : { closest: () => form },
    addEventListener(name, callback) { if (name === 'visibilitychange') visibility = callback; },
  };
  vm.runInNewContext(source.slice(start, end) + '\ninitActive();', {
    document, window: { addEventListener() {} }, el: node, T: (key) => key,
    currentSession: () => sid, activeCadence: () => ({ poll: true, delay: 1 }),
    paintPlan() {}, setTimeout() {}, PREFS: { lang: 'en' }, ipcRenderer: {
      on() {},
      invoke(op, session) {
        assert.equal(op, 'oc:active');
        return new Promise((resolve, reject) => calls.push({ session, resolve, reject }));
      },
    },
  });
  const fresh = { last: { ok: true, model: 'same-model', providerName: 'mock', ms: 1 } };
  const flush = () => new Promise(setImmediate);
  if (duringSwitch) {
    const warned = { fullAuto: true, bypass: true, last: { ...fresh.last, quotaFallbackToMax: true, outputTruncated: true } };
    calls[0].resolve(warned);
    await flush();
    const before = pill;
    const toggle = before.toggle;
    const contents = toggle.nextElementSibling;
    assert.match(contents.text, /oc\.outputTruncated/);
    assert.match(before.title, /oc\.quotaFallbackMax/);
    visibility();
    assert.match(contents.text, /same-model/, 'same-session refresh keeps its model');
    calls[1].resolve(warned);
    await flush();
    sid = 'b';
    visibility();
    assert.equal(calls[2].session, 'b');
    assert.equal(pill, before, 'reuse the pill on the same form');
    assert.equal(pill.title, '', 'do not show prior session title while B is pending');
    assert.equal(contents.text, undefined, 'do not show prior session model while B is pending');
    assert.equal(toggle.textContent, 'Allow everything');
    assert.equal(contents.parts.some((part) => part.textContent === 'oc.fullAuto'), true);
    calls[2].resolve({ ...fresh, last: { ...fresh.last, model: 'new-model' } });
    await flush();
    assert.match(contents.text, /new-model/);
    assert.doesNotMatch(contents.text, /oc\.outputTruncated|oc\.quotaFallbackMax/);
    return;
  }
  sid = 'b';
  visibility();
  calls[1].resolve(fresh);
  await flush();
  sid = 'a';
  visibility();
  calls[2].resolve(fresh);
  await flush();
  assert.deepEqual(calls.map((x) => x.session), ['a', 'b', 'a']);
  const before = pill;
  assert.ok(before);
  const title = pill.title;
  const text = pill.toggle.nextElementSibling.text;
  assert.match(text, /same-model/);
  if (rejectOld) calls[0].reject(new Error('synthetic unavailable'));
  else calls[0].resolve({ last: { ...fresh.last, quotaFallbackToMax: true, outputTruncated: true } });
  await flush();
  assert.equal(pill, before, 'stale failure must not remove the current pill');
  assert.equal(pill.title, title, 'stale response must not change the current title');
  assert.equal(pill.toggle.nextElementSibling.text, text, 'stale response must not repaint the current pill');
}

(async () => {
  await check(process.argv[2] === 'rejection');
  if (process.argv[2] !== 'rejection') await check(true);
  await check(false, true);
  console.log('active-model-epoch OK');
})().catch((err) => { console.error(err); process.exitCode = 1; });
