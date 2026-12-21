'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

(async () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/designMain.js'), 'utf8');
  const handler = source.match(/^      case 'screenshot': \{[\s\S]*?^      \}/m)?.[0];
  const render = source.match(/^  async function renderFile\([\s\S]*?^  \}/m)?.[0];
  assert.ok(render, 'production renderer is present');
  assert.ok(handler, 'production design screenshot handler is present');
  const p = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-design-shot-'));
  try {
    const first = Buffer.from([1, 2, 3]), second = Buffer.from([4, 5, 6]);
    const methods = [];
    const save = vm.runInNewContext(`(async (body) => { ${render} switch ('screenshot') { ${handler} } })`, {
      fs, path, p, Buffer, rel: path.relative, Date: class extends Date { constructor() { super('2026-01-02T03:04:05.999Z'); } },
      call: async (method) => {
        methods.push(method);
        return { data: (method === 'ui.screenshot' ? first : second).toString('base64'), width: 10, height: 10 };
      },
    });
    const a = await save({ ui: true });
    const b = await save({ ids: ['node'] });
    const dir = path.join(p, '.czek', 'screenshots');
    assert.deepEqual(methods, ['ui.screenshot', 'ui.render']);
    assert.equal(a.png, path.join(dir, 'design-2026-01-02T03-04-05.png'));
    assert.notEqual(a.png, b.png, 'two captures in the same second must use different paths');
    assert.equal(b.png, path.join(dir, 'design-2026-01-02T03-04-05-2.png'));
    assert.deepEqual(fs.readFileSync(a.png), first);
    assert.deepEqual(fs.readFileSync(b.png), second);
    assert.ok(b.text.includes(b.png), 'response identifies the file actually saved');
  } finally { fs.rmSync(p, { recursive: true, force: true }); }
  console.log('design-screenshot OK');
})().catch((err) => { console.error(err); process.exitCode = 1; });
