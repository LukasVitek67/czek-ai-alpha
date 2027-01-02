// Upozornění na konec práce (src/doneNotice.js): jednou, až po pokračování od guardu, ne u podagentů, ne po zastavení.
'use strict';
const assert = require('assert'); const { DoneNotice } = require('../src/doneNotice'); const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  let away = true; const got = []; const mk = () => new DoneNotice({ show: (x) => got.push(`${x.kind} ${x.session} ${x.title}`), info: async (id) => (id === 'sub' ? { title: 'x', child: true } : { title: 'Web' }), away: () => away, waitMs: 60, askMs: 40 });
  const n = mk(), ev = (type, properties) => n.onEvent({ directory: 'C:/p', payload: { type, properties } }), st = (id, type) => ev('session.status', { sessionID: id, status: { type } });
  const take = async (ms = 120) => { await wait(ms); return got.splice(0); };
  st('a', 'busy'); st('a', 'idle'); ev('session.idle', { sessionID: 'a' }); assert.deepStrictEqual(await take(), ['done a Web'], 'jedno upozornění i ze dvou událostí');
  st('a', 'busy'); st('a', 'idle'); await wait(20); st('a', 'busy'); assert.deepStrictEqual(await take(), [], 'guard pokračuje → ještě není hotovo'); st('a', 'idle'); assert.deepStrictEqual(await take(), ['done a Web']);
  st('a', 'idle'); ev('session.idle', { sessionID: 'a' }); assert.deepStrictEqual(await take(), [], 'otevření starého chatu nic nehlásí');
  st('sub', 'busy'); st('sub', 'idle'); assert.deepStrictEqual(await take(), [], 'podagent');
  st('a', 'busy'); ev('session.error', { sessionID: 'a', error: { name: 'MessageAbortedError' } }); st('a', 'idle'); assert.deepStrictEqual(await take(), [], 'zastavil to uživatel');
  st('a', 'busy'); ev('session.error', { sessionID: 'a', error: { name: 'APIError' } }); st('a', 'idle'); assert.deepStrictEqual(await take(), ['error a Web']);
  st('a', 'busy'); ev('session.error', { sessionID: 'a', error: { name: 'APIError' } }); st('a', 'idle'); await wait(10); st('a', 'busy'); st('a', 'idle'); assert.deepStrictEqual(await take(), ['done a Web'], 'po chybě se guard zotavil');
  away = false; st('a', 'busy'); st('a', 'idle'); assert.deepStrictEqual(await take(), [], 'uživatel se dívá'); away = true;
  ev('permission.asked', { id: 'p1', sessionID: 'a' }); ev('permission.replied', { requestID: 'p1', sessionID: 'a' }); assert.deepStrictEqual(await take(), [], 'povoleno samo');
  st('a', 'busy'); ev('question.asked', { id: 'q1', sessionID: 'a' }); st('a', 'idle'); assert.deepStrictEqual(await take(), ['ask a Web'], 'otevřená otázka potlačí protichůdné done');
  ev('question.replied', { requestID: 'q1', sessionID: 'a' }); st('a', 'busy'); st('a', 'idle'); assert.deepStrictEqual(await take(), ['done a Web'], 'po odpovědi na otázku už done zase funguje');
  st('a', 'busy'); ev('question.asked', { id: 'q9', sessionID: 'a' }); ev('session.error', { sessionID: 'a', error: { name: 'MessageAbortedError' } }); st('a', 'idle'); assert.deepStrictEqual(await take(), [], 'zastaveno uprostřed otázky'); st('a', 'busy'); st('a', 'idle'); assert.deepStrictEqual(await take(), ['done a Web'], 'další práce po zastavení se zase ohlásí');
  st('a', 'busy'); st('a', 'idle'); await wait(15); ev('session.deleted', { info: { id: 'a' } }); assert.deepStrictEqual(await take(), [], 'smazaný chat nepošle zpožděné upozornění');
  ev('něco', null); n.onEvent(null); n.onEvent({ payload: { type: 'session.status' } }); console.log('done-notice OK');
})().catch((e) => { console.error(e); process.exit(1); });
