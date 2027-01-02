'use strict';
// Zkouška klíče lidskou řečí (src/keyTest.js): skutečné odpovědi služeb → co uvidí uživatel. A všichni poskytovatelé
// proti podvrženým odpovědím: klíč smí jen na adresy své služby, špatný klíč, HTML místo dat, prázdný i podivný seznam.
const assert = require('assert'), { keyKind, keyVerdict } = require('../src/keyTest'), { PROVIDERS, chatUrlOf } = require('../src/providers');
const t = (k, p) => k + ' ' + JSON.stringify(p);
for (const [kind, error] of [
  ['bad', 'HTTP 401: Incorrect API key provided'], ['bad', 'HTTP 400: API key not valid. Please pass a valid API key.'], ['bad', 'HTTP 401: Unauthorized'], ['bad', 'HTTP 403: Invalid token'], ['bad', 'HTTP 403: Authorization failed'],
  ['refused', 'HTTP 403: Access to this model is restricted in your region'],
  ['paid', 'HTTP 403: token quota is not enough, token remain quota: $0.65, need quota: $1.38'],
  ['limit', 'HTTP 429: You exceeded your current quota, please check your plan and billing details'], ['limit', 'HTTP 429: Rate limit reached for model'],
  ['paid', 'HTTP 402: You have depleted your monthly included credits'], ['down', 'Vypršel čas (server neodpovídá)'], ['down', 'fetch failed'], ['down', 'HTTP 503: upstream'], ['other', 'HTTP 404: page not found'],
]) assert.strictEqual(keyKind({ ok: false, error }), kind, error);
assert(keyVerdict({ ok: false, error: 'HTTP 429: x' }, t).good, 'klíč s vyčerpaným limitem je dobrý'); assert(!keyVerdict({ ok: false, error: 'HTTP 401: x' }, t).good); assert.strictEqual(keyKind({ ok: false, none: true, error: 'x' }), 'nomodel');

const root2 = (h) => h.split('.').slice(-2).join('.'), real = global.fetch, KEY = 'test-klic-0123456789abcdef', odd = [null, {}, { id: null }, { id: 5 }, { id: 'x/model-instruct:free' }, { name: 'jen-jmeno-instruct', pricing: null }, 'text'];
const SAME = { cohere: ['cohere.com', 'cohere.ai'], huggingface: ['huggingface.co'] }; // jedna firma, dvě domény
const reply = (status, body, type = 'application/json') => new Response(body, { status, headers: { 'content-type': type } });
(async () => {
  let n = 0; const bad = [];
  for (const p of PROVIDERS.filter((x) => x.kind !== 'horde')) {
    const key = p.id === 'cloudflare' ? 'ucet123:' + KEY : KEY, home = [root2(new URL(p.baseUrl).hostname), ...(SAME[p.id] || [])];
    if (p.keyUrl && !p.local) home.push(root2(new URL(p.keyUrl).hostname));
    const run = async (name, answer, check) => {
      const seen = []; global.fetch = async (u, o = {}) => { const url = new URL(typeof u === 'string' ? u : u.url || String(u)); seen.push([url, JSON.stringify(o.headers || {})]); return answer(); };
      let list = null, err = null; try { list = await p.listModels(key); } catch (e) { err = e; } n++;
      for (const [url, h] of seen) if ((h + url.href).includes(KEY)) { if (!home.includes(root2(url.hostname))) bad.push(`${p.id}: klíč odešel na ${url.hostname}`); if (url.href.includes(KEY)) bad.push(`${p.id}: klíč je v adrese ${url.pathname}`); }
      if (err && /TypeError|Cannot read|is not a function|not iterable/.test(err.name + err.message)) bad.push(`${p.id}/${name}: ${err.message}`);
      if (list && !Array.isArray(list)) bad.push(`${p.id}/${name}: místo seznamu ${typeof list}`); if (list && list.some((m) => !m || typeof m.id !== 'string' || !m.id)) bad.push(`${p.id}/${name}: model bez jména`);
      check?.(list, err);
    };
    await run('špatný klíč', () => reply(401, '{"error":{"message":"Incorrect API key provided"}}'));
    await run('HTML', () => reply(200, '<!doctype html><title>Údržba</title>', 'text/html'));
    await run('prázdno', () => reply(200, '{"data":[]}')); await run('bez pole', () => reply(200, '{"data":null}')); await run('null', () => reply(200, 'null'));
    await run('podivné položky', () => reply(200, JSON.stringify({ data: odd, models: odd, result: odd })));
    const chat = chatUrlOf(p, key); if (chat && !/^https:\/\/|^http:\/\/(127\.0\.0\.1|localhost)/.test(chat)) bad.push(`${p.id}: dotazy nejdou přes https (${chat})`);
  }
  global.fetch = real; console.log(`${PROVIDERS.length} poskytovatelů, ${n} zkoušek, chyb ${bad.length}`); if (bad.length) { console.log([...new Set(bad)].join('\n')); process.exitCode = 1; } else console.log('key-test OK');
})();
