'use strict';

// Independent from scheduled tasks: typing must never rewrite pending workflow state.
// The path and contents are both encrypted. If the OS key store is unavailable the
// editor stays usable, but we never create a plaintext copy or overwrite a locked vault.
const path = require('node:path');
const files = require('./files');
const { vault } = require('./tasks');

function recovery(root, storage) {
  let active;
  function project(dir) {
    if (active?.dir !== dir) {
      const file = path.join(root, 'drafts', files.version(dir) + '.bin');
      active = { dir, ...vault(file, storage) };
    }
    return active;
  }
  function list(dir) {
    const { state, locked } = project(dir);
    return { locked, items: (state.drafts || []).filter(d => files.safe(d.path)) };
  }
  function change(dir, req) {
    if (!files.safe(req.path)) throw new Error('path');
    const { state, save, locked } = project(dir);
    if (locked) throw new Error('storage');
    const old = state.drafts || [];
    const others = old.filter(x => x.path !== req.path);
    if (req.clear === true) {
      if (old.length === others.length) return { ok: true };
    } else {
      if (!/^[a-f0-9]{64}$/.test(req.version) || typeof req.text !== 'string' || req.text.includes('\0')) throw new Error('input');
      if (Buffer.byteLength(req.text) > (2 << 20)) throw new Error('large');
      if (others.length >= 24 || others.reduce((n, d) => n + Buffer.byteLength(d.text), Buffer.byteLength(req.text)) > (6 << 20)) throw new Error('limit');
      others.push({ path: req.path, version: req.version, text: req.text, crlf: req.crlf === true });
    }
    state.drafts = others;
    try { save(); } catch (e) { state.drafts = old; throw e; }
    return { ok: true };
  }
  return { list, change };
}
module.exports = { recovery };
