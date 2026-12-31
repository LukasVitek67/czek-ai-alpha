// Skutečná Ollama (běží, má stažený model z argumentu): najde se, dostane kopii nastavení s kontextem 32K a odpoví přes bránu appky.
//   node test/local-ollama-live.js qwen3.5:0.8b      (na GitHubu .github/workflows/local-ai.yml)
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), { createLocalAi } = require('../src/localAi'), name = process.argv[2];
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-oll-')), ai = createLocalAi({ data: () => dir, log: console.log }); let s = await ai.status(); console.log(JSON.stringify(s.servers)); assert.ok(s.servers.some((x) => x.id === 'ollama' && x.count > 0), 'Ollama se našla');
  s = await ai.operation('server', { id: 'ollama', on: true }); const p = await ai.provider(), id = Object.keys(p.config.models).find((k) => k.startsWith('ollama/')); console.log(id, JSON.stringify(p.config.models[id])); assert.equal(p.config.models[id].limit.context, 32768);
  // zadání delší než výchozí kontext Ollamy (4 096): heslo je na začátku, takže uříznuté zadání ho nezná
  const long = 'The password is TULIPAN-42. ' + 'This sentence is only filler and means nothing at all. '.repeat(700), t0 = Date.now();
  const r = await fetch(p.config.options.baseURL + '/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + p.key }, body: JSON.stringify({ model: id, max_tokens: 600, reasoning_effort: 'none', messages: [{ role: 'user', content: long + '\nWhat is the password? Answer with the password only.' }] }) }), j = await r.json();
  console.log(Math.round((Date.now() - t0) / 1000) + ' s', JSON.stringify(j.usage), JSON.stringify(j.choices?.[0]?.message).slice(0, 400)); assert.ok(j.usage.prompt_tokens > 6000, 'zadání se neuřízlo'); assert.match(JSON.stringify(j.choices[0].message), /TULIPAN/i);
  const ps = await (await fetch('http://127.0.0.1:11434/api/ps')).json(); console.log(JSON.stringify(ps.models.map((m) => [m.name, m.context_length]))); await ai.close(); console.log('local-ollama-live OK (' + name + ')'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
