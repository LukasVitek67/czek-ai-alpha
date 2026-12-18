'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

(async () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  const parser = src.match(/const dec = new TextDecoder\(\);\s*let buf = '';\s*for await \(const chunk of r.body\) \{[\s\S]*?^        \}/m)?.[0];
  assert.ok(parser, 'production OpenCode event framing must be present');
  const capture = parser.replace(/^ +if \(line\) \{.*$/m, '            if (line) events.push(JSON.parse(line.slice(5)));');
  assert.notEqual(capture, parser, 'stub only the event dispatch, not framing');

  const expected = [{ status: 'čekám 🔄' }, { status: 'hotovo' }];
  for (const nl of ['\n', '\r\n']) {
    const bytes = Buffer.from(`: heartbeat${nl}${nl}` + expected.map((event) => `data: ${JSON.stringify(event)}${nl}${nl}`).join(''));
    const read = async (body) => {
      const events = [];
      await vm.runInNewContext(`(async () => { ${capture} })()`, { TextDecoder, JSON, r: { body }, events });
      return events;
    };
    for (let cut = 0; cut <= bytes.length; cut++) {
      assert.deepEqual(await read([bytes.subarray(0, cut), bytes.subarray(cut)]), expected, `all events at byte split ${cut} with ${JSON.stringify(nl)}`);
    }
    assert.deepEqual(await read(Array.from(bytes, (b) => Buffer.from([b]))), expected);
  }
  console.log('opencode-event-framing OK');
})().catch((err) => { console.error(err); process.exitCode = 1; });
