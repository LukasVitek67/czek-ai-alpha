const assert = require('node:assert/strict');
const view = require('../src/modelStatus')();
const { Monitor } = require('../src/monitor');
const monitor = new Monitor({});
const event = (type, properties) => monitor.onOcEvent({ payload: { type, properties } });
const get = (sid, races = []) => view.read(sid, monitor.sessions.get(sid), races, { last: { ok: false, error: '429' } });
const info = { id: 'm', sessionID: 'a', role: 'assistant', providerID: 'opencode', modelID: 'flash-free' };
event('session.status', { sessionID: 'a', status: { type: 'busy' } });
event('message.updated', { info });
assert.equal(get('a').current[0].model, 'flash-free');
event('message.updated', { info: { ...info, finish: 'stop' } });
event('session.status', { sessionID: 'a', status: { type: 'idle' } });
assert.equal(get('a').current.length, 0);
assert.equal(get('a').last.model, 'flash-free');
const race = { session: 'b', t: Date.now(), runners: [{model:'failed',state:'vypadl: 429'}, {model:'working',state:'čeká'}] };
assert.equal(get('b', [race]).current.length, 1);
assert.ok(get('b', [race]).current[0].pending);
race.winner = 'working';
assert.equal(get('b', [race]).current[0].model, 'working');
assert.equal(get('a', [race]).current.length, 0);
const headers = { 'x-czek-session': 'b' };
view.record({headers, upstream:{model:'working',status:200}});
view.record({headers, upstream:{model:'failed',status:429}});
assert.equal(get('b').last.model, 'working');
assert.equal(get('new').last, null);
assert.equal(get(null).current.length, 0);
const fallback = { headers, combo: 'united-candidate', fallback: 'zdarma-max',
  upstream: { model: 'actual-answerer', provider: 'TestProvider', status: 200 } };
view.record(fallback);
assert.equal(get('b').last.model, 'actual-answerer');
assert.equal(get('b').last.quotaFallbackToMax, true);
assert.equal(get('a').last.quotaFallbackToMax, undefined);
view.record({ ...fallback, upstream: { model: 'another-failed', status: 429 } });
view.record({ ...fallback, upstream: { model: 'czek-ai/shrnuti', status: 200 } });
assert.equal(get('b').last.model, 'actual-answerer');
assert.equal(get('b').last.quotaFallbackToMax, true);
view.record({ ...fallback, upstream: { model: 'zdarma-max', status: 200 } });
assert.equal(get('b').last.quotaFallbackToMax, undefined, 'route alias is not a known actual model');
view.record({ ...fallback, fallback: 'unknown-route' });
assert.equal(get('b').last.quotaFallbackToMax, undefined);
view.record(fallback);
view.record({ ...fallback, fallback: undefined, race: { fallback: true },
  upstream: { model: 'ordinary-answerer', status: 200 } });
assert.equal(get('b').last.model, 'ordinary-answerer');
assert.equal(get('b').last.quotaFallbackToMax, undefined, 'ordinary success clears fallback evidence');
view.record({ ...fallback, response: { finish: 'length', content: 'must stay private' } });
assert.equal(get('b').last.outputTruncated, true);
assert.equal(get('b').last.quotaFallbackToMax, true);
assert.equal(get('b').last.response, undefined, 'do not expose the trace response');
assert.equal(get('a').last.outputTruncated, undefined);
for (const ignored of [
  { error: 'failed' },
  { upstream: { model: 'failed', status: 429 } },
  { upstream: { model: 'czek-ai/shrnuti', status: 200 } },
  { headers: {} },
]) {
  view.record({ ...fallback, response: { finish: 'stop' }, ...ignored });
  assert.equal(get('b').last.outputTruncated, true, 'ignore non-answer records');
}
for (const finish of ['stop', 'max_tokens', 'LENGTH', 'unknown', undefined]) {
  view.record({ ...fallback, response: { finish: 'length' } });
  view.record({ ...fallback, response: { finish } });
  assert.equal(get('b').last.outputTruncated, undefined, 'only exact length flags the latest answer');
}
console.log('model-status OK');
