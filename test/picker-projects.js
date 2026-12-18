'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

(async () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  const helpers = src.match(/^const (?:samePath|uniqPaths) = .*;$/gm);
  const picker = src.match(/^async function pickerData\(\) \{[\s\S]*?^\}/m);
  assert.equal(helpers?.length, 2);
  assert.ok(picker, 'pickerData must be present in main.js');
  const candidates = Array.from({ length: 26 }, (_, i) => `C:/Projects/Recent-${i}`);
  const settings = { pinnedFolders: ['C:/Projects/Alpha'], recentFolders: ['c:\\projects\\ALPHA', 'C:/Projects/Alpha-extra', ...candidates] };
  const scanned = [];
  const result = await vm.runInNewContext(`${helpers.join('\n')}\n${picker[0]}\npickerData();`, {
    path: path.win32, settings, isDir: () => true, ocProjects: async () => [],
    subProjects: (p) => { scanned.push(p); return []; }, I18N: { lang: 'cs' },
  });
  assert.deepEqual(Array.from(result.pinned), [path.win32.resolve('C:/Projects/Alpha')]);
  const expectedRecent = ['C:/Projects/Alpha-extra', ...candidates.slice(0, 24)].map((p) => path.win32.resolve(p));
  assert.deepEqual(Array.from(result.recent), expectedRecent, 'exclude pinned aliases before limiting recent projects, without dropping similar names');
  assert.deepEqual(scanned, [...result.pinned, ...expectedRecent], 'scan each displayed project just once');
  console.log('picker-projects OK');
})().catch((err) => { console.error(err); process.exitCode = 1; });
