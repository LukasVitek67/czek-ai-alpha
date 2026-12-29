'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { patchQueue } = require('../src/ocQueue');
const { patchBundle } = require('../src/ocPatch');

// Local, minified shape. Dollar signs exercise replacement strings too.
const input = [
  'const can=M(()=>{const x=r.id;return x?u.general.followup()==="queue"&&busy(x)&&!ui.blocked()&&!child():!1})',
  'add=d=>{set$("items",d.sessionID,a=>[...a??[],{id:ids.ascending("message"),...d}]),set$("failed",d.sessionID,void 0),set$("paused",d.sessionID,void 0)}',
  'send=(s,i)=>!(st.items[s]??[]).find(o=>o.id===i)||pending(s)?Promise.resolve():submit()',
].join(',');
test('unknown or ambiguous bundle and browser bridge leave upstream unchanged', () => {
  for (const s of [input + input, input.replace('pending(s)', 'pending()'), input.replace('paused', 'other')]) {
    assert.equal(patchQueue(s), s);
  }
  assert.equal(patchBundle(input, { picker: false }).code, input);
  assert.equal(patchQueue(patchQueue(input)), patchQueue(input));
});

function fixture() {
  const win = {}, route = { id: 'a' }, st = { items: {}, failed: {}, paused: {} };
  const flags = { busy: true, blocked: false, pending: false, child: false };
  const dataset = { czekFollowup: 'queue' };
  let seq = 0;
  const vars = { window: win, document: { documentElement: { dataset } }, r: route, st,
    busy: () => flags.busy, ui: { blocked: () => flags.blocked }, child: () => flags.child,
    pending: () => flags.pending, ids: { ascending: () => String(++seq) },
    set$(k, id, f) { st[k][id] = typeof f === 'function' ? f(st[k][id]) : f; } };
  const run = Function(...Object.keys(vars), patchBundle(input).code + ';return {can,add}')(...Object.values(vars));
  return { ...run, api: win.__czekQueue, dataset, route, flags, st };
}
test('mode changes immediately, never queues in a child or blocked session', () => {
  const { can, flags, dataset } = fixture();
  assert.equal(can(), true);
  dataset.czekFollowup = 'steer'; assert.equal(can(), false);
  dataset.czekFollowup = 'queue';
  for (const key of ['blocked', 'child']) {
    flags[key] = true; assert.equal(can(), false); flags[key] = false;
  }
  flags.busy = false; assert.equal(can(), false);
});
test('paused queue retains full payloads and rejects stale or in-flight operations', () => {
  const { api, st, route, flags, can, add } = fixture();
  const draft = { sessionID: 'a', prompt: [{ type: 'image', blob: {} }], model: { modelID: 'test' } };
  add(draft); api.change('a', 'pause'); flags.busy = false;
  assert.equal(can(), true);
  add({ sessionID: 'a', prompt: 'next' });
  assert.equal(api.read('a').paused, true);
  assert.ok(!JSON.stringify(api.read('a')).includes('image'));
  api.change('a', 'up', '2');
  assert.equal(st.items.a[1].prompt, draft.prompt);
  assert.equal(st.items.a[1].model, draft.model);
  api.change('a', 'down', '2');
  assert.deepEqual(api.read('a').ids, ['1', '2']);
  api.change('a', 'up', '2');
  route.id = 'b'; api.change('a', 'remove', '1');
  assert.equal(api.read('a'), undefined);
  assert.equal(can(), false);
  route.id = 'a'; flags.pending = true; api.change('a', 'remove', '1');
  assert.deepEqual(api.read('a').ids, ['2', '1']);
  flags.pending = false; st.failed.a = '2'; add({ sessionID: 'a' });
  assert.equal(api.read('a').failed, '2');
  api.change('a', 'remove', '2'); api.change('a', 'resume');
  assert.equal(api.read('a').failed, undefined);
  assert.equal(api.read('a').paused, false);
});
