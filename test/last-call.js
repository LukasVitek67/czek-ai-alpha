// Selhání modelu bez textu chyby (OmniRoute u 429 často žádný neuloží) nesmí pod polem promptu ukázat holé „chyba:“.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const I18N = require('../src/i18n');
const { withReason } = require('../src/lastCall');

const t = (k, p) => I18N.t(k, p);
// stejné složení textu jako v ocPreload.js
const line = (last) => t('oc.error', { e: withReason(last, t).error || '' });
const row = (status, error) => ({ ok: false, status, model: 'groq/llama-3.3-70b', error });

I18N.setLang('cs');
assert.strictEqual(line(row(429, '')), 'chyba: groq/llama-3.3-70b má vyčerpaný limit (HTTP 429)');
assert.strictEqual(line(row(429, null)), 'chyba: groq/llama-3.3-70b má vyčerpaný limit (HTTP 429)');
assert.strictEqual(line(row(503, '   ')), 'chyba: groq/llama-3.3-70b neodpověděl (HTTP 503)');
assert.strictEqual(line(row(0, undefined)), 'chyba: groq/llama-3.3-70b neodpověděl');
assert.strictEqual(line({ ok: false, model: null, error: '' }), 'chyba: model neodpověděl');
// skutečný text chyby zůstává, úspěch a „nic“ se nemění
assert.strictEqual(line(row(529, 'overloaded')), 'chyba: overloaded');
const ok = { ok: true, model: 'x', error: '' };
assert.strictEqual(withReason(ok, t), ok);
assert.strictEqual(withReason(null, t), null);

I18N.setLang('en');
assert.strictEqual(line(row(429, '')), 'error: groq/llama-3.3-70b hit its rate limit (HTTP 429)');

// main.js to opravdu používá a řádek z OmniRoute nese stavový kód
const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
assert.ok(/last: withReason\(omniLast \|\| a\?\.last \|\| null/.test(main), 'activeInfo nepoužívá withReason');
assert.ok(/omniLast = \{\s*ok: [^\n]*\n\s*status: Number\(r\.status\)/.test(main), 'omniLast nemá status');
console.log('last-call OK');
