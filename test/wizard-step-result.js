'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../src/renderer/app.js'), 'utf8');
const start = source.indexOf('const wiz = {');
const end = source.indexOf('\nfunction renderWizardDone(', start);
assert.ok(start >= 0 && end > start);

function el(tag, className = '', textContent = '') {
  return {
    tag, className, textContent, children: [],
    append(...children) { this.children.push(...children); },
    set innerHTML(_) { this.children.length = 0; },
  };
}

async function scenario(reopen) {
  const elements = Object.fromEntries(['#wizProgress', '#wizIntro', '#wizDots', '#wizCard'].map((id) => [id, el('div')]));
  const steps = [{ id: 'a' }, { id: 'b' }];
  const settings = { providerDefs: steps, providers: { a: { hasKey: true }, b: { hasKey: true } } };
  const writes = [], checks = [], refreshes = [];
  const find = (root, predicate) => predicate(root) ? root : root.children.map((child) => find(child, predicate)).find(Boolean);
  const card = () => elements['#wizCard'];
  const status = () => find(card(), (n) => n.className.startsWith('test'));
  const save = () => {
    find(card(), (n) => n.id === 'wizKey').value = 'synthetic-fixture';
    return find(card(), (n) => n.textContent === 'wiz.saveTest').onclick();
  };
  const choose = (index) => elements['#wizDots'].children[index].children[0].onclick();
  vm.runInNewContext(source.slice(start, end) + '\nrenderWizard();', {
    $: (id) => elements[id], el, t: (key, vars) => vars?.model ? key + ': ' + vars.model : key,
    WIZARD: { STEPS: steps, firstOpen: () => 0, cleanKey: (v) => v, notKey: () => null, ownerOf: () => null },
    S: { settings }, loadModels: (force) => refreshes.push(force),
    window: { api: {
      async setSettings(patch) { writes.push(patch.provider.id); return settings; },
      testProvider(id) { return new Promise((resolve) => checks.push({ id, resolve })); },
    } },
  });
  const flush = () => new Promise(setImmediate);
  const old = save();
  await flush();
  assert.equal(checks[0].id, 'a');
  choose(1);
  if (reopen) choose(0);
  const latest = save();
  await flush();
  assert.equal(checks[1].id, reopen ? 'a' : 'b');
  checks[1].resolve({ ok: true, model: 'current-model', ms: 1 });
  await latest;
  assert.equal(status().textContent, 'wiz.ok: current-model', 'current request result appears');
  checks[0].resolve({ ok: true, model: 'old-model', ms: 1 });
  await old;
  assert.equal(status().textContent, 'wiz.ok: current-model', 'old request must not replace the current result');
  assert.deepEqual(writes, ['a', reopen ? 'a' : 'b'], 'both intended key saves are preserved');
  assert.deepEqual(refreshes, [true, true], 'both saved keys refresh model availability');
}

(async () => {
  await scenario(process.argv[2] === 'reopen');
  if (process.argv[2] !== 'reopen') await scenario(true);
  console.log('wizard-step-result OK');
})().catch((err) => { console.error(err); process.exitCode = 1; });
