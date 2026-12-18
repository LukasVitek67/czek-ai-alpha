'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { Usage } = require('../src/usage');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-usage-flush-'));
const daily = path.join(dir, 'usage.json');
const projects = path.join(dir, 'usage-projects.json');
const tracker = new Usage(daily, projects);
const source = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
const [hook] = source.match(/^app\.on\('before-quit'.*$/m) || [];
assert.ok(hook, 'before-quit handler exists');
function quit(usageTracker) {
  const ctx = { usageTracker, quitting: false, logLine() {},
    app: { on(event, handler) { assert.equal(event, 'before-quit'); handler(); } } };
  vm.runInNewContext(hook, ctx);
  assert.equal(ctx.quitting, true);
}
try {
  quit(null);
  quit(tracker);
  assert.equal(fs.existsSync(daily), false);
  assert.equal(fs.existsSync(projects), false);
  tracker.record({ provider: 'offline', model: 'synthetic', project: 'demo', ok: true,
    usage: { prompt_tokens: 7, completion_tokens: 3 } });
  assert.ok(tracker.saveTimer);
  assert.equal(fs.existsSync(daily), false);
  quit(tracker);
  assert.equal(tracker.saveTimer, null, 'quit cancels the pending delayed write');
  const restored = new Usage(daily, projects);
  assert.equal(restored.snapshot().providers[0].requests, 1);
  assert.equal(restored.snapshot().providers[0].tokensIn, 7);
  assert.equal(restored.project('demo').tokensOut, 3);
  assert.equal(restored.project('demo').requests, 1);
  fs.unlinkSync(daily);
  fs.unlinkSync(projects);
  quit(tracker);
  assert.equal(fs.existsSync(daily), false, 'no second write without a pending save');
  assert.equal(fs.existsSync(projects), false);
  console.log('usage-flush OK');
} finally {
  clearTimeout(tracker.saveTimer);
  fs.rmSync(dir, { recursive: true, force: true });
}
