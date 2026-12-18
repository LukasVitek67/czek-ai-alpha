// Generated agent tips: no OpenCode process, network or real configuration.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-agent-tips-'));
try {
  process.env.XDG_CONFIG_HOME = path.join(dir, 'config');
  process.env.XDG_DATA_HOME = path.join(dir, 'data');
  process.env.XDG_STATE_HOME = path.join(dir, 'state');
  process.env.XDG_CACHE_HOME = path.join(dir, 'cache');
  delete process.env.OPENCODE_CONFIG_DIR;
  const oc = require('../src/opencode');

  oc.writeConfig(4545, [], { snapshotOff: true, guard: false, dcp: false });
  const cfg = JSON.parse(fs.readFileSync(oc.CONFIG_FILE(), 'utf8'));
  assert.ok(cfg.instructions.includes(oc.AGENT_TIPS_FILE()), 'generated config loads the agent tips');
  const tips = fs.readFileSync(oc.AGENT_TIPS_FILE(), 'utf8');

  assert.doesNotMatch(tips, /npm run tauri dev > dev\.log 2>&1 &/, 'do not suggest shell backgrounding for a guard-managed launch');
  assert.match(tips, /recognized.+czek-guard.+enabled/i, 'automatic backgrounding must be conditional');
  assert.match(tips, /read the log.+instead of relaunching/i);
  assert.match(tips, /finite commands.+bash.+timeout/i);
  assert.doesNotMatch(tips, /pipe builds and installs through/i, 'a successful tail must not mask a failed build');
  assert.match(tips, /redirect.+2>&1.+inspect.+separate command/i);
  assert.match(tips, /after 2 minutes by default.+3–15 minutes.+milliseconds.+600000/, 'concrete limits: default timeout, build length, unit');
  assert.match(tips, /Never sleep longer than 60 s/);
  console.log('oc-agent-tips OK');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
