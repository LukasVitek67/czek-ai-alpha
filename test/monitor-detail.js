'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/monitor.js'), 'utf8');
const handler = source.slice(source.indexOf('async function toggleDetail('), source.indexOf('const content ='));
let next = null;
const el = (tag, cls, textContent = '') => ({ tag, cls, textContent, children: [],
  append(node) { this.children.push(node); },
  classList: { contains(name) { return cls === name; } },
  remove() { next = null; },
});
const tr = { classList: new Set(), after(row) { next = row; },
  get nextElementSibling() { return next; },
};
tr.classList.remove = tr.classList.delete;
const results = [new Error('private backend detail'), { id: 'a' }, null];
let calls = 0;
const ctx = {
  el, t: (key) => key, document: { querySelectorAll: () => [] }, openId: null,
  window: { monitor: { async call(id) {
    assert.equal(id, 'a');
    const result = results[calls++];
    if (result instanceof Error) throw result;
    return result;
  } } },
  renderDetail(box, rec) { box.textContent = 'rendered ' + rec.id; },
};
const toggle = vm.runInNewContext(handler + '\ntoggleDetail', ctx);
const box = () => next.children[0].children[0];
(async () => {
  const opening = toggle(tr, 'a');
  assert.equal(box().textContent, 'mon.d.loading');
  await opening;
  assert.equal(box().textContent, 'mon.d.loadError');
  assert.equal(ctx.openId, 'a');
  await toggle(tr, 'a');
  assert.equal(next, null);
  assert.equal(ctx.openId, null);
  await toggle(tr, 'a');
  assert.equal(box().textContent, 'rendered a');
  await toggle(tr, 'a');
  await toggle(tr, 'a');
  assert.equal(box().textContent, 'mon.d.notFound');
  assert.equal(calls, 3);
  console.log('monitor-detail OK');
})().catch((err) => { console.error(err); process.exitCode = 1; });
