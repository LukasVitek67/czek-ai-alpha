'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const activity = require('../src/threadActivity');

test('only changed, sanitized status is published across projects', () => {
  const events = [], state = activity(s => events.push(s));
  const emit = (type, sessionID, extra) => state.update({ type, properties: { sessionID, ...extra } });
  emit('session.status', 'A', { status: { type: 'busy' } });
  emit('session.status', 'A', { status: { type: 'busy' } });
  emit('message.part.updated', 'A', { text: 'private' });
  assert.equal(events.length, 1);
  emit('question.asked', 'A', { id: 'one', questions: ['private'] });
  emit('permission.asked', 'A', { id: 'two', patterns: ['private'] });
  emit('session.idle', 'A');
  emit('session.error', 'B', { error: { name: 'APIError', data: 'private' } });
  assert.deepEqual(state.snapshot(), { waiting: [['A', 2]], running: [], errors: ['B'] });
  emit('question.rejected', null, { requestID: 'one' });
  emit('session.status', 'B', { status: { type: 'retry' } });
  assert.deepEqual(state.snapshot(), { waiting: [['A', 1]], running: ['B'], errors: [] });
  emit('permission.replied', null, { permissionID: 'two' });
  emit('session.error', 'B', { error: { name: 'MessageAbortedError' } });
  assert.deepEqual(state.snapshot(), { waiting: [], running: [], errors: [] });
  assert.doesNotMatch(JSON.stringify(events), /private/);
});

test('reconnect discards stale state and deleted sessions leave no question behind', () => {
  const state = activity(() => {});
  state.update({ type: 'question.asked', properties: { id: 'old', sessionID: 'A' } });
  state.reconnect([{ id: 'current', sessionID: 'B' }]);
  assert.deepEqual(state.snapshot().waiting, [['B', 1]]);
  state.update({ type: 'session.deleted', properties: { info: { id: 'B' } } });
  assert.deepEqual(state.snapshot().waiting, []);
});
