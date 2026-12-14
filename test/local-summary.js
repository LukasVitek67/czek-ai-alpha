// Shrnutí historie bez modelu (src/localSummary.js): zachová zadání, upravené soubory, další krok a minulé
// shrnutí; proxy na požadavek odpoví sama a k modelu nic nepošle. Falešný upstream, žádné API.
'use strict';
const assert = require('assert');
const http = require('http');
const { isSummaryRequest, summarize } = require('../src/localSummary');
const { createRaceProxy } = require('../src/race');

const SYSTEM = 'You are a context summarization agent. You are given a conversation between a user and an agent.';
const prior = `## Objective
- Build a landing page for the bakery.

## Important Details
- Use the colour #aa5500.

## Work State
### Completed
- Created C:/web/style.css
### Active
- (none)
### Blocked
- (none)

## Next Move
1. Write index.html

## Relevant Files
- C:\\web\\style.css: tokens`;
const conv = `[User]: přidej prosím kontaktní formulář a nic nemaž

<dcp-message-id>m0001</dcp-message-id>

[Assistant reasoning]: I will load the skill first.
[Assistant tool call]: skill({"name":"czek-frontend"})
[Tool result]: loaded
[Assistant tool call]: write({"filePath":"C:\\\\web\\\\index.html","content":"<h1>x</h1>"})
[Tool result]: Wrote file successfully.
[Assistant tool call]: edit({"filePath":"/c/web/index.html","oldString":"x","newString":"y"})
[Tool result]: Edit applied successfully.
[Assistant tool call]: bash({"command":"npm run build"})
[Tool error]: Error: missing script: build
[Assistant tool call]: bash({"command":"ls /c/web"})
[Tool error]: Blocked by czek-guard: this exact bash call already ran 4 times
[User]: Continue if you have next steps, or stop and ask for clarification if you are unsure.
[Assistant reasoning]: The build script is missing. Next I will add the contact form to index.html.`;
const ask = (c, p) => [{ role: 'system', content: SYSTEM }, { role: 'user', content: `Here is the conversation so far:\n\n<conversation>\n${c}\n</conversation>\n\n${p ? `Here is the summary of the conversation before the <conversation> above:\n\n<prior-summary>\n${p}\n</prior-summary>\n\n` : ''}<template>\n## Objective\n</template>` }];

(async () => {
  assert.ok(isSummaryRequest({ messages: ask(conv) }));
  assert.ok(!isSummaryRequest({ messages: ask(conv), tools: [{}] }), 'agent step with tools is not a summary');
  assert.ok(!isSummaryRequest({ messages: [{ role: 'system', content: 'You are a title generator.' }, { role: 'user', content: 'x' }] }));

  const s = summarize(ask(conv, prior));
  for (const h of ['## Objective', '## Important Details', '### Completed', '### Active', '### Blocked', '## Next Move', '## Relevant Files']) assert.ok(s.includes(h), 'section ' + h);
  assert.match(s, /Build a landing page for the bakery/, 'objective kept from the previous summary');
  assert.match(s, /#aa5500/, 'detail kept from the previous summary');
  assert.match(s, /přidej prosím kontaktní formulář a nic nemaž/, 'what the user asked, word for word');
  assert.ok(!/Continue if you have next steps/.test(s), 'automatic message is not a user instruction');
  assert.match(s, /Changed C:\/web\/index\.html \(2 edits\)/, 'both path spellings are one file');
  assert.match(s, /npm run build/); assert.match(s, /missing script/);
  assert.ok(!/Blocked by czek-guard/.test(s));
  assert.match(s, /Next I will add the contact form/);
  assert.match(s, /Skills already loaded[^\n]*czek-frontend/);
  assert.ok(s.length < 8500, 'short: ' + s.length);
  console.log('ok  shrnutí drží zadání, soubory, chybu a další krok');

  // opakované zkracování nesmí růst donekonečna
  let p = s;
  for (let i = 0; i < 12; i++) p = summarize(ask(conv.replace(/index\.html/g, `page${i}.html`), p));
  assert.ok(p.length < 8500, 'after 13 rounds: ' + p.length);
  assert.match(p, /přidej prosím kontaktní formulář/);
  console.log(`ok  po 13 zkráceních má ${p.length} znaků`);

  assert.strictEqual(summarize([{ role: 'system', content: SYSTEM }, { role: 'user', content: 'something else' }]), null, 'unknown shape → ask the model');

  let upstream = 0;
  const up = http.createServer((req, res) => { upstream++; req.resume(); req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); }); });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const records = [];
  const proxy = createRaceProxy({ target: () => `http://127.0.0.1:${up.address().port}`, candidates: () => [], n: () => 2, log: () => {}, onCall: (r) => records.push(r) });
  const url = await proxy.listen(0);
  const post = (body) => fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const t0 = Date.now();
  const r = await post({ model: 'zdarma-max', stream: true, stream_options: { include_usage: true }, messages: ask(conv) });
  const sse = await r.text();
  assert.strictEqual(upstream, 0, 'nothing sent to the model');
  assert.strictEqual(r.headers.get('x-czek-summary'), 'local');
  assert.match(sse, /## Objective/); assert.match(sse, /"finish_reason":"stop"/); assert.match(sse, /"total_tokens"/); assert.match(sse, /\[DONE\]\n\n$/);
  assert.strictEqual(records.at(-1).upstream.model, 'czek-ai/shrnuti');
  console.log(`ok  proxy odpověděla sama za ${Date.now() - t0} ms, model nedostal nic`);

  const off = createRaceProxy({ target: () => `http://127.0.0.1:${up.address().port}`, candidates: () => [], n: () => 0, log: () => {}, localSummary: false });
  const offUrl = await off.listen(0);
  await (await fetch(offUrl + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'm', messages: ask(conv) }) })).text();
  assert.strictEqual(upstream, 1, 'switched off → goes to the model');
  console.log('ok  vypnuté (ZDARMA_SUMMARY=model) jde k modelu');

  for (const p2 of [proxy, off]) { p2.server.closeAllConnections?.(); await p2.close(); }
  up.closeAllConnections?.(); up.close();
  console.log('local-summary OK');
})().catch((e) => { console.error(e); process.exit(1); });
