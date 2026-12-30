'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const threadList = vm.runInNewContext('(' + require('../src/workbench/threads').toString() + ')',
  { document: { hasFocus: () => true } });

const source = fs.readFileSync(path.join(__dirname, '../src/ocChats.js'), 'utf8');
const start = source.search(/^  (?:let showOlder = |const (?:isBusy|fill) = )/m);
const end = source.indexOf('  const setSide = ', start);
assert.ok(start >= 0 && end > start);
function el(tag, attrs, ...kids) {
  return {
    attrs: { ...attrs }, children: kids, append(...nodes) { for(const node of nodes)node.parentElement=this; this.children.push(...nodes); }, remove() { const kids=this.parentElement.children; kids.splice(kids.indexOf(this),1); },
    setAttribute(k, v) { this.attrs[k] = v; }, addEventListener() {},
  };
}
const add = el('a');
add.querySelector = () => ({});
const list = { contains: () => false, updates: 0, replaceChildren(...nodes) { this.nodes = nodes; this.updates++; } };
const root = {
  querySelectorAll: () => [],
  querySelector: s => s === '[data-czek-new]' ? add : list,
};
const busy = { abc: { type: 'idle' } };
const fill = vm.runInNewContext(source.slice(start, end) + '\nfill;', {
  threads: threadList({ el, tx: s => s, here: () => ({ dir: '/project', id: 'abc' }), activity: new Map() }),
  here: () => ({ dir: '/project', id: 'abc' }),
  pinned: new Set(), activity: new Map(), document: { activeElement: null }, menuButton: null, tx: s => s, view: 'chats', chats: [{ id: 'abc', directory: '/project', title: 'Chat', time: { updated: Date.now() } }],
  busy, busyDir: '/project', busyUntil: 15_000, performance: { now: () => 0 }, T: {}, el, folder: s => s, b64: s => Buffer.from(s).toString('base64url'),
});
const hasBadge = node => Boolean(node?.attrs && Object.hasOwn(node.attrs, 'data-czek-busy')) || Boolean(node?.children?.some(hasBadge));
const hasIndicator = () => list.nodes.some(hasBadge);

fill(root);
assert.equal(hasIndicator(), false);
busy.abc.type = 'busy';
fill(root);
assert.equal(hasIndicator(), true, 'explicit idle → busy must display the activity indicator');
const updates = list.updates;
fill(root);
assert.equal(list.updates, updates, 'unchanged status does not rebuild the sidebar');
busy.abc.type = 'idle';
fill(root);
assert.equal(hasIndicator(), false, 'explicit busy → idle must remove the activity indicator');

function calendarGroups(now, datedChats) {
  function FixedDate(...args) { return new Date(...(args.length ? args : [now])); }
  const sidebar = { contains: () => false, replaceChildren(...nodes) { this.nodes = nodes; } };
  const button = el('a');
  button.querySelector = () => ({});
  const container = {
    querySelectorAll: () => [],
    querySelector: s => s === '[data-czek-new]' ? button : sidebar,
  };
  const paint = vm.runInNewContext(source.slice(start, end) + '\nfill;', {
    threads: threadList({ el, tx: s => s, here: () => ({ dir: '/project', id: '' }), activity: new Map() }),
    Date: FixedDate, here: () => ({ dir: '/project', id: '' }),
    pinned: new Set(), activity: new Map(), document: { activeElement: null }, menuButton: null, tx: s => s, view: 'chats', chats: datedChats.map(([id, instant]) => ({
      id, title: id, directory: '/project', time: { updated: Date.parse(instant) },
    })),
    busy: {}, busyDir: '/project', busyUntil: 15_000, performance: { now: () => 0 }, T: { today: 'Today', yesterday: 'Yesterday', week: 'Last 5 days', older: 'Older', showMore: 'Show older', showLess: 'Show less' },
    el, folder: s => s, b64: s => Buffer.from(s).toString('base64url'),
  });
  paint(container);
  return sidebar.nodes.map(node => node.children[0]?.children?.[0]?.children?.[0] ?? node.children[0]);
}

const prevTz = process.env.TZ;
try {
  process.env.TZ = 'Europe/Prague';
  assert.equal(new Date('2026-03-30T12:00:00Z').getTimezoneOffset(), -120);
  assert.equal(new Date('2026-10-26T12:00:00Z').getTimezoneOffset(), -60);
  assert.deepEqual(calendarGroups('2026-03-30T12:00:00Z', [
    ['monday midnight', '2026-03-29T22:00:00Z'],
    ['sunday midnight', '2026-03-28T23:00:00Z'],
    ['saturday 23:30', '2026-03-28T22:30:00Z'],
    ['tuesday midnight', '2026-03-23T23:00:00Z'],
    ['monday 23:59', '2026-03-23T22:59:00Z'],
  ]), ['Today', 'monday midnight', 'Yesterday', 'sunday midnight', 'Last 5 days', 'saturday 23:30', 'Show older (2)']);
  assert.deepEqual(calendarGroups('2026-10-26T12:00:00Z', [
    ['sunday 00:30', '2026-10-24T22:30:00Z'],
    ['sunday midnight', '2026-10-24T22:00:00Z'],
    ['saturday 23:59', '2026-10-24T21:59:00Z'],
    ['tuesday midnight', '2026-10-19T22:00:00Z'],
    ['monday 23:59', '2026-10-19T21:59:00Z'],
  ]), ['Yesterday', 'sunday 00:30', 'sunday midnight', 'Last 5 days', 'saturday 23:59', 'Show older (2)']);
} finally {
  if (prevTz === undefined) delete process.env.TZ;
  else process.env.TZ = prevTz;
}
