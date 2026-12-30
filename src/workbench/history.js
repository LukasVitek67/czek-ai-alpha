'use strict';

// Optional, read-only recovery of messages written by czek-ai 0.15.148. No server,
// subprocess, installer or writes to the original profile. Only open on user request.
const fs = require('node:fs');
const path = require('node:path');
const { scrub, excerpt } = require('./sessions');
const { internal } = require('../guard/task-kind.cjs');

const filename = root => path.join(path.dirname(root), 'studio', 'profile', 'userdata', 'statev2.sqlite');
function available(root) {
  try {
    const file = filename(root);
    return fs.lstatSync(file).isFile() && path.relative(fs.realpathSync(path.dirname(root)), fs.realpathSync(file)).split(path.sep).join('/') === 'studio/profile/userdata/statev2.sqlite';
  } catch { return false; }
}
function recover(root, id, en) {
  if (!available(root)) throw new Error('missing');
  const db = new (require('node:sqlite').DatabaseSync)(filename(root), { readOnly: true, allowExtension: false });
  try {
    db.exec('PRAGMA trusted_schema = OFF; PRAGMA query_only = ON;');
    const active = 'FROM orchestration_v2_projection_threads WHERE deleted_at IS NULL AND archived_at IS NULL';
    if (!id) {
      const rows = db.prepare('SELECT thread_id id, title, updated_at updated ' + active + ' ORDER BY updated_at DESC LIMIT 300').all();
      return { threads: rows.map(r => ({ ...r, title: scrub(String(r.title || '')).slice(0, 130) })) };
    }
    if (typeof id !== 'string' || id.length > 200 || !db.prepare('SELECT thread_id ' + active + ' AND thread_id = ?').get(id)) throw new Error('missing');
    const rows = db.prepare(
      "SELECT i.type, substr(coalesce(nullif(json_extract(i.payload_json, '$.text'), ''), json_extract(m.payload_json, '$.text')),1,32000) AS text " +
      'FROM orchestration_v2_projection_turn_items i LEFT JOIN orchestration_v2_projection_runs r ON r.run_id = i.run_id ' +
      "LEFT JOIN orchestration_v2_projection_messages m ON m.thread_id = i.thread_id AND m.message_id = json_extract(i.payload_json, '$.messageId') " +
      "WHERE i.thread_id = ? AND i.type IN ('user_message','assistant_message') AND i.parent_item_id IS NULL " +
      "AND coalesce(r.status, '') NOT IN ('queued','cancelled','rolled_back') " +
      "AND json_extract(i.payload_json, '$.senderThreadId') IS NULL AND json_extract(i.payload_json, '$.linkedSender') IS NULL " +
      "AND json_extract(i.payload_json, '$.idleCompaction') IS NULL AND json_extract(i.payload_json, '$.workflowScript') IS NULL " +
      "AND coalesce(json_extract(i.payload_json, '$.phase'), '') <> 'commentary' " +
      "AND coalesce(json_extract(i.payload_json, '$.streaming'), 0) = 0 " +
      'ORDER BY i.ordinal DESC LIMIT 100'
    ).all(id);
    const messages = rows.reverse().filter(row => typeof row.text === 'string' && row.text.trim() && !internal.test(row.text.slice(0, 200)))
      .map(row => ({ role: row.type === 'user_message' ? 'user' : 'assistant', text: scrub(row.text) }));
    return { messages, excerpt: excerpt(messages, en) };
  } catch { throw new Error('history'); }
  finally { db.close(); }
}
module.exports = { available, recover };
