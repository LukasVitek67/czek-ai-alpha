'use strict';
// Exercise the real picker renderer's document listener with no Electron window or IPC.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/picker.js'), 'utf8');

async function picker(recent = ['alpha', 'beta'], data, errors = []) {
  const calls = [];
  const listeners = {};
  const element = () => ({
    value: '', append() {}, replaceChildren() {}, focus() {}, scrollIntoView() {},
    classList: { toggle() {} }, addEventListener() {}, closest: () => null,
  });
  const ids = new Map(['#q', '#browse', '#addPinned', '#list'].map(id => [id, element()]));
  const document = {
    querySelector: id => ids.get(id), createElement: element,
    addEventListener(name, fn) { listeners[name] = fn; },
  };
  const api = {
    data: data || (async () => ({ pinned: [], recent, lang: 'cs' })),
    choose: p => calls.push(p), browse: () => calls.push('browse'), cancel: () => calls.push('cancel'),
  };
  vm.runInNewContext(source, {
    document, console: { error: (...args) => errors.push(args) }, window: { picker: api }, I18N: { t: k => k, setLang() {}, apply() {} },
  });
  await new Promise(resolve => setImmediate(resolve)); // startup loads and renders the recent folders
  function key(key, overrides = {}) {
    const event = { key, defaultPrevented: false, target: ids.get('#q'),
      preventDefault() { this.defaultPrevented = true; }, ...overrides };
    listeners.keydown(event);
    return event.defaultPrevented;
  }
  return { calls, key, clickBrowse: () => ids.get('#browse').onclick() };
}

test('Enter on a button stays native instead of opening the selected project', async () => {
  const { calls, key } = await picker();
  const button = { closest: selector => selector === 'button' ? button : null };
  assert.equal(key('Enter', { target: button }), false);
  assert.deepEqual(calls, []);
});

test('composing or already handled input does not run picker shortcuts', async () => {
  const { calls, key } = await picker();
  assert.equal(key('Enter', { isComposing: true }), false);
  assert.equal(key('Escape', { keyCode: 229 }), false);
  key('Enter', { defaultPrevented: true });
  assert.deepEqual(calls, []);
});

test('search navigation wraps, Enter opens the selection, Escape closes', async () => {
  const { calls, key } = await picker();
  for (const k of ['ArrowUp', 'Enter', 'ArrowDown', 'Enter', 'Escape']) assert.equal(key(k), true);
  assert.deepEqual(calls, ['beta', 'alpha', 'cancel']);
});

test('Enter in empty search results still opens Browse', async () => {
  const { calls, key } = await picker([]);
  assert.equal(key('Enter'), true);
  assert.deepEqual(calls, ['browse']);
});

test('implicit Enter waits for the initial list, but explicit Browse and Escape remain available', async () => {
  let resolve;
  const data = new Promise(r => { resolve = r; });
  const { calls, key, clickBrowse } = await picker(undefined, () => data);
  assert.equal(key('Enter'), true);
  assert.deepEqual(calls, []);
  clickBrowse();
  key('Escape');
  assert.deepEqual(calls, ['browse', 'cancel']);
  resolve({ pinned: [], recent: ['alpha'], lang: 'cs' });
  await new Promise(r => setImmediate(r));
  key('Enter');
  assert.deepEqual(calls, ['browse', 'cancel', 'alpha']);
});

test('failed startup is logged and releases the implicit Browse shortcut', async () => {
  let reject;
  const data = new Promise((_, r) => { reject = r; });
  const errors = [];
  const { calls, key } = await picker(undefined, () => data, errors);
  assert.equal(key('Enter'), true);
  assert.deepEqual(calls, []);
  const failure = new Error('test IPC failure');
  reject(failure);
  await new Promise(r => setImmediate(r));
  assert.equal(errors.length, 1);
  assert.equal(errors[0][1], failure);
  key('Enter');
  assert.deepEqual(calls, ['browse']);
});
