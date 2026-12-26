// Které kroky nastavení appky jsou hotové (src/setup.js): klíče musí opravdu být, ostatní stačí potvrdit.
//   node test/setup.js
'use strict';
const assert = require('node:assert/strict'), { STEPS, status, confirm, keyCount } = require('../src/setup'), { I18N } = (() => { const m = require('../src/i18n'); return m.I18N ? m : { I18N: m }; })(), WIZARD = require('../src/wizard');
const done = (s, o) => status(s, o).steps.filter((x) => x.done).map((x) => x.id).join();
const k = (...ids) => Object.fromEntries(ids.map((id) => [id, { key: 'x' }]));
assert.equal(done({}), ''); assert.equal(status({}).finished, false); assert.equal(done(undefined), '');
assert.equal(done({ providers: k('gemini', 'nvidia') }), '', 'dva klíče nestačí'); assert.equal(done({ providers: k('gemini', 'nvidia', 'groq') }), 'keys', 'počítá se kterákoli služba');
assert.equal(keyCount({ providers: { ...k('gemini', 'nvidia', 'freellmapi', 'ollama'), zai: { key: 'x', enabled: false }, kilo: { enabled: true } } }), 2, 'místní brány, vypnuté a bez klíče ne');
assert.equal(done({ providers: k('gemini', 'nvidia', 'groq') }, { bad: ['groq'] }), '', 'neplatný klíč se nepočítá');
assert.equal(done({ sync: { enabled: true } }, { account: true }), 'plans,sync', 'co už uživatel má, znovu nepotvrzuje');
const s = { providers: k('gemini', 'nvidia', 'zai') }; assert.equal(confirm(s, 'keys'), false); assert.equal(confirm(s, 'neco'), false);
for (const id of STEPS) confirm(s, id); assert.deepEqual([status(s).finished, status(s).done], [true, 6]); delete s.providers.zai; assert.equal(status(s).finished, false, 'smazaný klíč → zase není hotovo');
for (const lang of ['cs', 'en']) { I18N.setLang(lang); for (const x of WIZARD.STEPS.filter((y) => y.id !== 'opencode')) for (const t of ['short', 'why', 'how']) assert.notEqual(I18N.t(`wiz.${x.id}.${t}`), `wiz.${x.id}.${t}`, `${lang} ${x.id}.${t}`); }
// skript stránky musí být samostatný (serializuje se) a syntakticky v pořádku v obou jazycích
const { setupScript, SETUP_CSS } = require('../src/setupGuide'); for (const l of ['cs', 'en']) new Function(setupScript(l)); assert.ok(!/gradient|backdrop-filter/.test(SETUP_CSS));
console.log('setup OK');
