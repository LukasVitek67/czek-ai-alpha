// Uložený seznam modelů pluginu OmniRoute se při obnově jen odloží (src/opencode.js), ať je po ukončení appky další start rychlý.   node test/omni-cache-prev.js
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-prev-')); process.env.XDG_DATA_HOME = base; process.env.XDG_CONFIG_HOME = path.join(base, 'c');
const oc = require('../src/opencode'), dir = path.join(base, 'opencode', 'plugins'), f = path.join(dir, 'omniroute-opencode-omniroute.json'), put = (x) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, JSON.stringify({ v: 2, rawModels: [1], rawCombos: [1], x })); };
oc.restoreOmniPluginCache(); assert.ok(!fs.existsSync(f), 'nic není, nic nevznikne');
put('první'); assert.ok(oc.omniPluginCacheExists()); oc.clearOmniPluginCache(); assert.ok(!oc.omniPluginCacheExists(), 'OpenCode si řekne o čerstvé'); oc.clearOmniPluginCache();
oc.restoreOmniPluginCache(); assert.ok(oc.omniPluginCacheExists() && /první/.test(fs.readFileSync(f, 'utf8')), 'po ukončení se vrátí');
put('nová'); oc.restoreOmniPluginCache(); assert.match(fs.readFileSync(f, 'utf8'), /nová/, 'čerstvá má přednost'); oc.clearOmniPluginCache(); oc.restoreOmniPluginCache(); assert.match(fs.readFileSync(f, 'utf8'), /nová/);
fs.rmSync(base, { recursive: true, force: true }); console.log('omni-cache-prev OK');
