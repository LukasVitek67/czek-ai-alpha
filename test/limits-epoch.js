'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../src/ocPreload.js'), 'utf8');
const cadence = source.indexOf('const ACTIVE_MS =');
const cadenceEnd = source.indexOf('\nlet PREFS', cadence);
const start = source.indexOf('const BAR_SEL =');
const end = source.indexOf('\nfunction initActive()', start);
assert.ok(cadence >= 0 && cadenceEnd > cadence && start > cadenceEnd && end > start);
const script = new vm.Script(source.slice(cadence, cadenceEnd) + '\n' + source.slice(start, end) + '\ninitLimits();');
const A = 'C:/mock/\u010caj';
const B = 'C:/mock/\u0158eka';
const flush = () => new Promise(setImmediate);
const tokens = (total) => ({ total, input: total - 3, cacheRead: 1, output: 2, reasoning: 0 });
const totals = (n) => ({
  totals: {
    session: { calls: n, tokens: tokens(n + 10), userMessages: n - 1 },
    project: { sessions: n + 1, calls: n + 2, tokens: tokens(n + 20) },
  },
  omni: null,
});
const textOf = (e) => [e.textContent, ...e.children.flatMap(textOf)].filter(Boolean);
const painted = (host, n) => {
  const lines = textOf(host);
  assert.ok(lines.includes('SESSION') && lines.includes('PROJECT ' + (n + 1)), JSON.stringify(lines));
  assert.deepEqual(lines.filter(t => t.startsWith('CALLS ')), [
    'CALLS ' + n + ' / TOKENS ' + (n + 10),
    'CALLS ' + (n + 2) + ' / TOKENS ' + (n + 20),
  ]);
};

function setup(hidden = false) {
  let observe, visibility, host;
  const calls = [], frames = [], timers = new Map(), location = {};
  const navigate = (dir, sid) => {
    location.pathname = '/' + Buffer.from(dir).toString('base64url') + '/session/' + sid;
  };
  navigate(A, 'a');
  const bar = {
    hasAttribute: () => false,
    closest: () => null,
    parentElement: { after(e) { e.isConnected = true; host = e; } },
  };
  const doc = {
    hidden, documentElement: {},
    addEventListener(kind, fn) { if (kind === 'visibilitychange') visibility = fn; },
    querySelectorAll: (s) => s === 'div.h-2.w-full.rounded-full.overflow-hidden.flex' ? [bar] : [],
    createElement: () => ({
      children: [], style: {}, isConnected: false, textContent: '', renders: 0,
      setAttribute() {},
      append(...xs) { this.children.push(...xs); },
      replaceChildren() { this.children = []; this.renders++; },
    }),
  };
  script.runInNewContext({
    document: doc, location, atob,
    PREFS: { locale: 'en-US', strings: {
      'oc.sessionTotals': 'SESSION', 'oc.projectTotals': 'PROJECT {s}', 'oc.callsTokens': 'CALLS {c} / TOKENS {t}',
    } },
    MutationObserver: class {
      constructor(fn) { observe = fn; }
      observe(target) { assert.equal(target, doc.documentElement); }
    },
    requestAnimationFrame: (fn) => frames.push(fn),
    setInterval(fn, delay) {
      assert.equal(delay, 8000);
      const id = Symbol();
      timers.set(id, fn);
      return id;
    },
    clearInterval: (id) => timers.delete(id),
    ipcRenderer: {
      invoke(op, dir, sid) { return new Promise((resolve, reject) => calls.push({ op, dir, sid, resolve, reject })); },
    },
  });
  const frame = () => {
    observe();
    assert.equal(frames.length, 1);
    frames.shift()();
    assert.equal(timers.size, 1);
    return host;
  };
  return {
    calls, doc, navigate, frame, visibility,
    tick() { assert.equal(timers.size, 1); timers.values().next().value(); },
    assertArgs(...pairs) {
      assert.deepEqual(calls.map(c => [c.op, c.dir, c.sid]), pairs.map(([dir, sid]) => ['oc:limits', dir, sid]));
    },
  };
}

const scenarios = [
  ['old response cannot paint a replacement host', async () => {
    const f = setup();
    const old = f.frame();
    old.isConnected = false;
    f.navigate(B, 'b');
    const fresh = f.frame();
    assert.notEqual(fresh, old);
    f.assertArgs([A, 'a'], [B, 'b']);
    f.calls[1].resolve(totals(2)); await flush(); painted(fresh, 2);
    f.calls[0].resolve(totals(7)); await flush(); painted(fresh, 2);
    assert.equal(old.renders, 0);
    assert.equal(fresh.renders, 1);
  }],
  ['older refresh of the same context does not overwrite the latest', async () => {
    const f = setup();
    const host = f.frame();
    f.tick();
    f.assertArgs([A, 'a'], [A, 'a']);
    f.calls[1].resolve(totals(2)); await flush(); painted(host, 2);
    f.calls[0].resolve(totals(7)); await flush(); painted(host, 2);
    assert.equal(host.renders, 1);
  }],
  ...[[B, 'a'], [A, 'b']].map(([dir, sid]) => ['old arrival after ' + (dir === A ? 'session' : 'directory') + ' switch without refresh', async () => {
    const f = setup();
    const host = f.frame();
    f.calls[0].resolve(totals(2)); await flush(); painted(host, 2);
    f.tick();
    f.navigate(dir, sid);
    assert.equal(f.frame(), host, 'a connected host is not replaced on navigation');
    f.assertArgs([A, 'a'], [A, 'a']);
    painted(host, 2); // no new loading/clearing policy for data painted before navigation
    f.calls[1].resolve(totals(7)); await flush(); painted(host, 2);
    f.tick();
    f.assertArgs([A, 'a'], [A, 'a'], [dir, sid]);
    f.calls[2].resolve(totals(3)); await flush(); painted(host, 3);
  }]),
  ['superseding A/B/A refreshes cannot revive the old A', async () => {
    const f = setup();
    const host = f.frame();
    f.navigate(B, 'b'); f.tick();
    f.navigate(A, 'a'); f.tick();
    f.assertArgs([A, 'a'], [B, 'b'], [A, 'a']);
    f.calls[2].resolve(totals(2)); await flush(); painted(host, 2);
    f.calls[1].resolve(totals(6)); f.calls[0].resolve(totals(7)); await flush(); painted(host, 2);
    assert.equal(host.renders, 1);
  }],
  ['queued result does not mutate a detached host', async () => {
    const f = setup();
    const host = f.frame();
    host.isConnected = false;
    f.assertArgs([A, 'a']);
    f.calls[0].resolve(totals(7)); await flush();
    assert.equal(host.renders, 0);
    assert.deepEqual(textOf(host), []);
  }],
  ...[false, true].map(reject => ['latest ' + (reject ? 'rejection' : 'no data') + ' keeps already painted totals', async () => {
    const f = setup();
    const host = f.frame();
    f.calls[0].resolve(totals(2)); await flush(); painted(host, 2);
    f.tick(); f.tick();
    f.assertArgs([A, 'a'], [A, 'a'], [A, 'a']);
    if (reject) f.calls[2].reject(new Error('synthetic IPC failure')); else f.calls[2].resolve(null);
    await flush(); painted(host, 2);
    f.calls[1].resolve(totals(7)); await flush(); painted(host, 2);
    assert.equal(host.renders, 1);
  }]),
  ['hidden cadence skips polling and visibility refresh works', async () => {
    const f = setup(true);
    const host = f.frame();
    f.tick(); f.visibility();
    f.assertArgs();
    f.doc.hidden = false;
    f.visibility();
    f.assertArgs([A, 'a']);
    f.calls[0].resolve(totals(2)); await flush(); painted(host, 2);
  }],
];

(async () => {
  let failures = 0;
  for (const [name, run] of scenarios) {
    try { await run(); }
    catch (error) { failures++; console.error(name, error); }
  }
  console.log('limits-epoch: ' + (scenarios.length - failures) + '/' + scenarios.length + ' passed');
  if (failures) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
