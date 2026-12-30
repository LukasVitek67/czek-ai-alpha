'use strict';

// These modules are serialized with the existing chat overlay. The project never loads a
// second client, webview, server, or runtime. No Node primitives cross into the page.
const fs = require('node:fs');
const path = require('node:path');
const views = {
  agents: require('./agentsView'), files: require('./filesView'),
  git: require('./gitView'), tasks: require('./tasksView'),
  project: require('./projectView'),
  prompts: require('./promptsView'),
  device: require('./deviceView'),
};
const create = require('./shell');
const parts = Object.entries(views).map(([name, fn]) => name + ':(' + fn + ')').join(',');
exports.script = 'options => (' + create + ')(options, {' + parts + '}, (' + require('./visual') + ')(options))';
exports.css = fs.readFileSync(path.join(__dirname, 'styles.css'), 'utf8');
