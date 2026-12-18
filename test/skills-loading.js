'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../src/renderer/skills.js'), 'utf8');
function element() {
  return {
    children: [], style: {}, value: '', handlers: {}, attrs: {},
    setAttribute(name, value) { this.attrs[name] = String(value); },
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = nodes; },
    addEventListener(name, fn) { this.handlers[name] = fn; },
  };
}
async function main() {
  const nodes = Object.fromEntries(['#q', '#list', '#count', '#folder', '#resync'].map(k => [k, element()]));
  let resolve;
  const data = new Promise(r => { resolve = r; });
  const loaded = vm.runInNewContext(source, {
    document: { querySelector: k => nodes[k], createElement: element, addEventListener() {} },
    window: { skills: { data: () => data } },
    I18N: { t: k => k, setLang() {}, apply() {} },
  });
  const search = nodes['#q'];
  search.value = 'alpha';
  assert.doesNotThrow(() => search.handlers.input());
  resolve({ lang: 'cs', status: {}, catalog: { groups: [{id:'g'}], skills: [{group:'g',name:'alpha'},{group:'g',name:'beta'}] } });
  await loaded;
  const list = nodes['#list'];
  assert.equal(search.value, 'alpha');
  assert.equal(list.children.length, 2);
  assert.equal(list.children[1].children[1].textContent, 'alpha');
  search.value = 'beta';
  search.handlers.input();
  assert.equal(list.children.length, 2);
  assert.equal(list.children[1].children[1].textContent, 'beta');
}
main().catch(e => { console.error(e); process.exitCode = 1; });
