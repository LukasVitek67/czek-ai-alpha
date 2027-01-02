// Seznam úkolů běžící práce (src/planTracker.js): co ho mění, co ho maže a kdy se nic nedomýšlí.   node test/plan-tracker.js
'use strict';
const assert = require('assert'), { PlanTracker, statusOf } = require('../src/planTracker'), { internal } = require('../src/guard/task-kind.cjs');
const t = new PlanTracker(internal), S = 'ses_1', st = () => t.get(S)?.items.map((i) => i.status).join(' ') ?? null;
const user = (id, text, synthetic) => { t.event({ type: 'message.updated', properties: { info: { id, sessionID: S, role: 'user' } } }); t.event({ type: 'message.part.updated', properties: { part: { type: 'text', messageID: id, sessionID: S, text, synthetic } } }); };
const tool = (...s) => t.event({ type: 'message.part.updated', properties: { part: { type: 'tool', sessionID: S, state: { metadata: { czekPlan: s.map((status, i) => ({ text: 'krok ' + i, status })) } } } } });
const status = (type) => t.event({ type: 'session.status', properties: { sessionID: S, status: { type } } });
user('m1', 'udělej web'); assert.strictEqual(st(), null); tool('now', 'todo'); assert.strictEqual(st(), 'now todo');
t.event({ type: 'message.updated', properties: { info: { id: 'm1', sessionID: S, role: 'user' } } }); assert.strictEqual(st(), 'now todo', 'pozdější změna téže zprávy nic nemaže');
tool('done', 'now'); status('idle'); assert.strictEqual(st(), 'done done'); assert.strictEqual(t.get(S).over, true);
user('m2', 'czek-ai: before you finish, check your work once against the request.'); assert.strictEqual(st(), 'done done', 'zpráva od czek-ai seznam nemaže'); status('busy'); assert.strictEqual(t.get(S).over, false); status('idle');
user('m3', 'teď změň barvu'); assert.strictEqual(st(), null, 'nové zadání');
tool('done', 'now', 'todo'); status('idle'); assert.strictEqual(st(), null, 'model přestal kroky hlásit → seznam nevisí');
tool('done', 'now', 'todo'); t.event({ type: 'session.error', properties: { sessionID: S, error: { name: 'MessageAbortedError' } } }); status('idle'); assert.strictEqual(st(), 'done now todo', 'zastavená práce ukáže, kde skončila'); assert.strictEqual(t.get(S).failed, true);
t.set(S, [{ text: ' A\n b ', status: 'done' }, { text: 'C', status: 'todo' }, { text: '', status: 'todo' }, { text: 'x', status: 'divný' }]); status('idle'); assert.deepStrictEqual(t.get(S).items, [{ text: 'A b', status: 'done' }, { text: 'C', status: 'todo' }], 'vlastní seznam programu zůstane, jak je');
assert.deepStrictEqual(['completed', 'in_progress', 'inProgress', 'pending', 'blocked', 'cancelled', 'canceled', 'deleted', 'skipped'].map(statusOf), ['done', 'now', 'now', 'todo', 'todo', null, null, null, null]);
console.log('plan-tracker OK');
