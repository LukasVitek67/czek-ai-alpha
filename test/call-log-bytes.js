'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { CallLog } = require('../src/callLog');
const { day } = require('../src/fullLog');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-call-log-bytes-'));
const t = Date.now();
try {
  const log = new CallLog({ dir });
  const files = log.files(day(t));
  const synthetic = '\u017e\u0165\u{1f642}'.repeat(128);
  log.record({ id: 'one', t, messages: [{ role: 'user', content: synthetic }],
    tools: [{ type: 'function', function: { name: 'placeholder', description: synthetic } }],
    response: { text: synthetic } });
  const total = Object.values(files).reduce((sum, file) => sum + fs.statSync(file).size, 0);
  // Cap sits strictly between physical and old estimated size, even after reload.
  const oldOnReopen = fs.statSync(files.calls).size
    + fs.readFileSync(files.msgs, 'utf8').length + fs.readFileSync(files.tools, 'utf8').length;
  const cap = oldOnReopen + 1;
  assert.ok(cap < total);
  assert.equal(log.bytes, total, 'live accounting matches physical UTF-8 bytes');
  const reopened = new CallLog({ dir, maxDayBytes: cap });
  reopened.openDay(day(t));
  assert.equal(reopened.bytes, total, 'reopened accounting matches physical UTF-8 bytes');
  const priorMessages = fs.statSync(files.msgs).size;
  reopened.record({ id: 'two', t, messages: [{ role: 'user', content: 'different' }] });
  const last = JSON.parse(fs.readFileSync(files.calls, 'utf8').trimEnd().split('\n').at(-1));
  assert.equal(last.id, 'two');
  assert.equal(last.capped, true);
  assert.equal(fs.statSync(files.msgs).size, priorMessages, 'capped calls do not add full message data');
  // A crash can leave an incomplete UTF-8 sequence at the end of a log.
  fs.appendFileSync(files.msgs, Buffer.from([0xf0, 0x9f]));
  const torn = new CallLog({ dir });
  torn.openDay(day(t));
  assert.equal(torn.bytes, Object.values(files).reduce((sum, file) => sum + fs.statSync(file).size, 0),
    'reopen counts raw bytes even with a torn UTF-8 tail');
  console.log('call-log-bytes OK');
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
