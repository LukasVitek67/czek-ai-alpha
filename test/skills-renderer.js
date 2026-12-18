'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class Element {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.style = {};
    this.attrs = {};
  }
  append(...children) { this.children.push(...children); }
  replaceChildren() { this.children = []; }
  addEventListener() {}
  setAttribute(name, value) { this.attrs[name] = value; }
  focus() { document.activeElement = this; }
}
const fields = Object.fromEntries(['#q', '#list', '#count', '#folder', '#resync'].map((id) => [id, new Element('div')]));
fields['#q'].value = '';
const document = {
  querySelector: (id) => fields[id],
  createElement: (tag) => new Element(tag),
  addEventListener() {},
};
const data = { lang: 'en', status: {}, catalog: { groups: [{ id: 'g' }], skills: [{ name: 'test', group: 'g', what: 'Synthetic guide' }] } };
const I18N = { t: (key) => key, setLang() {}, apply() {} };
const window = { skills: { data: async () => data } };
(async () => {
  await vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/renderer/skills.js'), 'utf8'), { document, I18N, window });
  const list = fields['#list'];
  const header = () => list.children[1];
  assert.equal(header().tagName, 'BUTTON');
  assert.equal(header().type, 'button');
  assert.equal(header().attrs['aria-expanded'], 'false');
  header().focus();
  header().onclick();
  assert.equal(header().attrs['aria-expanded'], 'true');
  assert.equal(list.children[2].className, 'sk-guide');
  assert.equal(document.activeElement, header(), 'focus follows the new button after expansion');
  header().onclick();
  assert.equal(header().attrs['aria-expanded'], 'false');
  assert.equal(list.children.length, 2);
  assert.equal(document.activeElement, header(), 'focus follows the new button after collapse');
  console.log('skills-renderer OK');
})().catch((err) => { console.error(err); process.exitCode = 1; });
