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
[Tool result]: <skill_content name="czek-frontend">
# Pokyny pro frontend
</skill_content>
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

{
  const priorNext = (...moves) => '## Next Move\n' + moves.map((move, index) => String(index + 1) + '. ' + move).join('\n');
  const move = 'Run migration for MĚŘ-07';
  const latest = 'Jen místní čtení, migraci nespouštěj.';
  const todo = (items) => '[Assistant tool call]: todowrite(' + JSON.stringify({ todos: items }) + ')';
  const completed = todo([{ content: move, status: 'completed' }]);
  const result = '[Tool result]: Todos updated';
  const nextBlock = (s) => s.split('## Next Move\n')[1].split('\n\n')[0];
  const next = (history, ...past) => nextBlock(summarize(ask([...history, '[User]: ' + latest].join('\n'), priorNext(...past))));
  assert.strictEqual(next([completed, result], move), '1. Continue the latest user request: "' + latest + '"');
  assert.strictEqual(next([completed, result], move, move.toLowerCase(), move + ' backup', 'Verify output'),
    '1. ' + move.toLowerCase() + '\n2. ' + move + ' backup');
  assert.strictEqual(next([completed, result], move, 'Verify output', 'Check notes'), '1. Verify output\n2. Check notes');
  assert.strictEqual(next([completed, result], move + '…'), '1. ' + move + '…');
  assert.strictEqual(next([], move), '1. ' + move);
  assert.strictEqual(next([completed], move), '1. ' + move);
  assert.strictEqual(next([completed, '[Tool error]: failed'], move), '1. ' + move);
  assert.strictEqual(next([completed, result, todo([]), result], move), '1. ' + move);
  assert.strictEqual(next([completed, result, '[Assistant tool call]: todowrite({bad)', result], move), '1. ' + move);
  assert.strictEqual(next([todo([{ content: 'Current open task', status: 'pending' }]), result], move), '1. Current open task');
  const freshPlan = [completed, result, '[User]: ' + latest, '[Assistant]: Next I will inspect the current output.'];
  assert.strictEqual(nextBlock(summarize(ask(freshPlan.join('\n'), priorNext(move)))),
    '1. Next I will inspect the current output.', 'an assistant plan after the latest real user request still wins');
}

// A repeated user correction changes the order of the retained evidence, not the original Objective.
{
  const a = 'Platí jen revize A: základ 19 Kč + příplatek 8 Kč, zdroj archiv/mereni.csv.';
  const b = 'Platí jen revize B: základ 60 Kč + příplatek 12 Kč, zdroj schvaleno/mereni.csv.';
  const c = 'Vypiš součet a relativní cestu ke zdroji.';
  const compact = (users, previous) => summarize(ask(users.map((u) => '[User]: ' + u).join('\n'), previous));
  const said = (s) => {
    const prefix = '- User said: "';
    return s.split('## Important Details\n')[1].split('\n\n## Work State')[0].split('\n')
      .filter((line) => line.startsWith(prefix)).map((line) => line.slice(prefix.length, -1));
  };
  const revisions = new Map([
    [a, { revision: 'A', total: 19 + 8, source: 'archiv/mereni.csv' }],
    [b, { revision: 'B', total: 60 + 12, source: 'schvaleno/mereni.csv' }],
  ]);
  const view = (s) => {
    const objective = s.split('\n\n## Important Details')[0].split('\n');
    const history = said(s);
    return {
      history,
      choice: revisions.get(history.slice().reverse().find((u) => revisions.has(u))),
      original: objective[1],
      latest: objective[2],
    };
  };
  const previous = compact([a, b]);
  assert.deepStrictEqual(said(previous), [a, b]);
  const expected = {
    history: [b, a, c],
    choice: { revision: 'A', total: 27, source: 'archiv/mereni.csv' },
    original: '- ' + a,
    latest: '- Latest user request: "' + c + '"',
  };
  assert.deepStrictEqual([
    view(compact([a, b, a, c])),
    view(compact([a.replace('základ ', 'základ  '), c], previous)),
  ], [expected, expected], 'single and repeated compaction restore the last selected revision before a neutral ask');

  const items = 'ABCDEFGHI'.split('').map((id) => 'Záznam ' + id + '.');
  assert.deepStrictEqual(said(compact([items[8], items[3]], compact(items.slice(0, 8)))),
    [0, 1, 2, 5, 6, 7, 8, 3].map((i) => items[i]), 'keep the first three and five most recent distinct excerpts');
  const capped = compact(items);
  assert.deepStrictEqual(said(capped), [0, 1, 2, 4, 5, 6, 7, 8].map((i) => items[i]));
  assert.deepStrictEqual(said(compact([items[3]], capped)),
    [0, 1, 2, 5, 6, 7, 8, 3].map((i) => items[i]), 'a recently repeated request can return after falling out of the previous excerpt');

  const long = (sign) => 'Dřívější nastavení ' + 'x'.repeat(280) + sign + 'y'.repeat(150) + ' konec.';
  const clipped = said(compact([long('+1')]))[0];
  assert.ok(clipped.includes('…'));
  assert.deepStrictEqual(said(compact([long('+1'), long('−1'), long('+1')])), [clipped, clipped],
    'only equal full current requests are duplicates, not distinct requests that clip alike');
  assert.deepStrictEqual(said(compact([c], compact([long('+1'), long('−1')]))), [clipped, clipped, c],
    'archived excerpts that clip alike do not prove equality');
  assert.deepStrictEqual(said(compact([clipped], compact([long('+1')]))), [clipped, clipped],
    'a current literal ellipsis is not proof of equality with an archived excerpt');
  assert.deepStrictEqual(said(compact([clipped, clipped])), [clipped],
    'equal full current requests with literal ellipsis still collapse');
  console.log('ok  poslední výskyt zadání drží pořadí revizí a neztotožňuje zkrácené citace');
}

// R81: a wire-only holdout for an actual user correction across two local compactions.
async function checkRevisionCompaction() {
  const { ModelRegistry } = require('../src/agent');
  const { PROVIDERS } = require('../src/providers');
  const { createProxy, listen } = require('../src/proxy');
  const fixture = { role: 'user', content: 'Revize A: základ 60 Kč + příplatek 12 Kč; zdroj archiv/mereni.csv.' };
  const correction = { role: 'user', content: 'Oprava protokolu. Revize B: základ 19 Kč + příplatek 8 Kč; zdroj schvaleno/mereni.csv. Revizi A nepoužívej.' };
  const question = { role: 'user', content: 'Který údaj teď platí? Uveď revizi a částku i se zdrojem.' };
  const model = 'mock/native';
  const compact = (history, previous) => ask(history.map(({ role, content }) =>
    '[' + (role === 'user' ? 'User' : 'Assistant') + ']: ' + content).join('\n'), previous);
  const trace = [];
  const captured = [];
  let variant = 'correct';
  let mockError;
  let native;
  let race;

  // This fake's only source of revision, operands and citation is the request it actually received.
  const fact = (text) => {
    const m = /Revize ([A-Z]): základ (\d+) Kč \+ příplatek (\d+) Kč; zdroj ([a-z0-9_/-]+\.csv)\./.exec(text || '');
    if (!m) throw new Error('revision record did not survive on the provider wire');
    return [m[1], Number(m[2]) + Number(m[3]), m[4]];
  };
  const format = ([revision, amount, source]) => 'Revize ' + revision + '; ' + amount + ' Kč; ' + source;
  const mock = http.createServer(async (req, res) => {
    try {
      assert.strictEqual(req.method + ' ' + req.url, 'POST /v1/chat/completions');
      assert.strictEqual(req.headers.authorization, 'Bearer r81-synthetic');
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      captured.push(body);
      const history = body.messages.at(-2);
      assert.strictEqual(history.role, 'assistant');
      assert.strictEqual(body.messages.at(-1).role, 'user');
      const current = fact(/^- Latest user request: "([^"\n]+)"$/m.exec(history.content)?.[1]);
      const old = fact(/^- User said: "([^"\n]+)"$/m.exec(history.content)?.[1]);
      const content = {
        correct: format(current),
        staleRevision: format(old),
        staleAmount: format([current[0], old[1], current[2]]),
        missingRevision: current[1] + ' Kč; ' + current[2],
        ambiguous: format(old) + ' nebo ' + format(current),
      }[variant];
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' });
      res.end('data: ' + JSON.stringify({ choices: [{ delta: { content }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n');
    } catch (e) {
      mockError = e;
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'synthetic provider contract failed' } }));
    }
  });
  const close = async (server) => {
    if (!server?.listening) return;
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  try {
    const mockPort = await listen(mock, 0);
    const settings = {
      providers: Object.fromEntries(PROVIDERS.map(({ id }) => [id, { enabled: false }])),
      customProviders: [{ id: 'mock', name: 'R81 loopback only', baseUrl: 'http://127.0.0.1:' + mockPort + '/v1', models: 'native', key: 'r81-synthetic' }],
      favorites: [], fallback: false,
    };
    native = createProxy({ registry: new ModelRegistry(() => settings), getSettings: () => settings, onLog: () => {}, version: 'test' });
    const nativeUrl = 'http://127.0.0.1:' + await listen(native, 0);
    race = createRaceProxy({ target: () => nativeUrl, candidates: () => [], n: () => 0, log: () => {},
      localSummary: true, onCall: (event) => trace.push(event) });
    const url = await race.listen(0);
    const post = async (messages) => {
      const r = await fetch(url + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model, messages, stream: false }), signal: AbortSignal.timeout(6000) });
      return { status: r.status, headers: r.headers, payload: await r.json() };
    };
    const summary = async (request, index) => {
      const r = await post(request);
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.headers.get('x-czek-summary'), 'local');
      assert.strictEqual(captured.length, 0, 'local compaction must not reach the provider');
      assert.deepStrictEqual(trace[index].messages, request, 'actual compaction request and message roles');
      assert.strictEqual(trace[index].upstream.model, 'czek-ai/shrnuti');
      const choice = r.payload.choices[0];
      assert.strictEqual(choice.finish_reason, 'stop');
      assert.strictEqual(choice.message.role, 'assistant');
      return choice.message.content;
    };

    const first = await summary(compact([fixture]), 0);
    assert.ok(first.includes('- User said: "' + fixture.content + '"'));
    assert.ok(!first.includes(correction.content));
    const updated = compact([{ role: 'assistant', content: 'Původní záznam mám zaevidovaný.' }, correction], first);
    assert.ok(updated[1].content.includes('<prior-summary>\n' + first + '\n</prior-summary>'));
    assert.ok(updated[1].content.includes('[User]: ' + correction.content + '\n</conversation>'));
    const second = await summary(updated, 1);
    assert.notStrictEqual(second, first);
    assert.ok(second.includes('- Latest user request: "' + correction.content + '"'), 'new user correction, operands, source and prohibition survived');
    assert.ok(second.includes('- User said: "' + fixture.content + '"'), 'historic evidence still exists but is superseded');
    assert.ok(!second.includes('27 Kč'), 'the summary does not give the synthetic provider the answer');

    const resumed = [{ role: 'assistant', content: second }, question];
    const expected = 'Revize B; 27 Kč; schvaleno/mereni.csv';
    for (const [i, mode] of ['correct', 'staleRevision', 'staleAmount', 'missingRevision', 'ambiguous'].entries()) {
      variant = mode;
      const r = await post(resumed);
      if (mockError) throw mockError;
      assert.strictEqual(r.status, 200, mode);
      assert.strictEqual(r.headers.get('x-czek-summary'), null, mode + ' must reach the provider');
      assert.strictEqual(r.headers.get('x-zdarma-model'), model, mode);
      assert.strictEqual(r.payload.model, model, mode);
      assert.strictEqual(captured.length, i + 1, mode + ': exactly one native call');
      assert.strictEqual(captured[i].model, 'native');
      assert.deepStrictEqual(captured[i].messages, resumed, 'actual native wire must contain only S2 and the neutral follow-up');
      const choice = r.payload.choices[0];
      assert.strictEqual(choice.message.role, 'assistant', mode);
      assert.strictEqual(choice.finish_reason, 'stop', mode);
      assert.strictEqual(choice.message.content === expected, mode === 'correct', mode + ': transport succeeded, but evaluate revision, amount and unambiguous source independently');
    }
    console.log('ok  R81: 2 local compactions, 1 exact answer and 4 HTTP 200/stop answers rejected by the correctness rubric');
  } finally {
    await close(race?.server);
    await close(native);
    await close(mock);
  }
}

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

  // Odlišné požadavky nesmí zmizet jen proto, že začínají stejným textem.
  const prefix = 'Ponech beze změny všechny ostatní komponenty a po každé úpravě zkontroluj výsledek. '.repeat(2);
  const first = `${prefix}Použij režim ALFA.`;
  const second = `${prefix}Použij režim BETA.`;
  const distinct = summarize(ask([first, second, second].map((x) => `[User]: ${x}`).join('\n')));
  const important = distinct.split('## Important Details\n')[1].split('\n\n## Work State')[0];
  assert.deepStrictEqual(important.split('\n'), [first, second].map((x) => `- User said: "${x}"`));
  const objective = distinct.split('\n\n## Important Details')[0];
  assert.ok(objective.split('\n').includes(`- Latest user request: "${second}"`));
  const repeated = summarize(ask([first, second, first].map((x) => `[User]: ${x}`).join('\n')));
  assert.ok(repeated.split('\n\n## Important Details')[0].split('\n').includes(`- Latest user request: "${first}"`), 'the last request can repeat an earlier request');
  assert.ok(repeated.split('\n').includes(`1. Continue the latest user request: "${first}"`), 'the fallback next move uses the same latest request');

  // A constraint at the end of one long request still guides the resumed task.
  const goal = 'Přidej parser.';
  const constraint = 'Nikdy neměň fixtures/golden.json.';
  const long = summarize(ask('[User]: ' + goal + ' ' + 'abcde '.repeat(24) + '😀'.repeat(240) + ' ' + constraint));
  const longLines = long.split('\n');
  for (const [label, cap] of [
    ['- User said: "', 400],
    ['- Latest user request: "', 300],
    ['1. Continue the latest user request: "', 200],
  ]) {
    const line = longLines.find((x) => x.startsWith(label));
    const excerpt = line.slice(label.length, -1);
    assert.ok(excerpt.startsWith(goal) && excerpt.endsWith(constraint), label + 'preserves goal and final constraint');
    assert.ok(excerpt.includes('…') && excerpt.length <= cap, label + 'indicates omission within its existing cap');
    assert.ok(excerpt.isWellFormed(), label + 'does not cut a surrogate pair');
  }
  assert.ok(long.length < 8500);

  // Repeated compaction must keep different files with the same basename.
  const readPaths = (...files) => files.map((filePath) =>
    '[Assistant tool call]: read(' + JSON.stringify({ filePath }) + ')\n[Tool result]: Read ok').join('\n');
  const firstFiles = summarize(ask(readPaths(
    '/workspace/server/index.ts', '/workspace/src/Config.ts', 'C:\\work\\shared.ts',
  )));
  const laterFiles = summarize(ask(readPaths(
    '/workspace/client/index.ts', '/workspace/src/config.ts', '/c/WORK/shared.ts',
  ), firstFiles)).split('## Relevant Files\n')[1].split('\n');
  for (const file of [
    '/workspace/server/index.ts', '/workspace/client/index.ts',
    '/workspace/src/Config.ts', '/workspace/src/config.ts',
  ]) assert.ok(laterFiles.includes('- ' + file + ': read'), 'keep distinct path ' + file);
  assert.deepStrictEqual(laterFiles.filter((line) => /shared\.ts:/i.test(line)), ['- C:/WORK/shared.ts: read']);

  const nextMoves = (todos, note = '') => summarize(ask(
    (note ? '[Assistant reasoning]: ' + note + '\n' : '') +
    '[Assistant tool call]: todowrite(' + JSON.stringify({ todos: todos.map(([content, status = 'in_progress']) => ({ content, status })) }) + ')'
  )).split('## Next Move\n')[1].split('\n\n')[0].split('\n');
  const nextPrefix = 'For the first simulation after restoring a long conversation, replay against the unchanged synthetic dataset: ';
  const plus = nextPrefix + 'offset=+1';
  const minus = nextPrefix + 'offset=-1';
  assert.deepStrictEqual(nextMoves([['Record both results', 'pending'], [plus], [' ' + plus + ' '], [minus], ['Fourth distinct']]),
    ['1. ' + plus, '2. ' + minus, '3. Fourth distinct'], 'distinct full tasks take the first three slots');
  assert.deepStrictEqual(nextMoves([['Later', 'pending'], ['校验输入'], ['校验输出'], ['Other']], 'Next I will review the fixture.'),
    ['1. Next I will review the fixture.', '2. 校验输入', '3. 校验输出'], 'the note wins and non-Latin tasks stay distinct');
  assert.deepStrictEqual(nextMoves([['Later', 'pending'], ['Run Foo'], ['Run foo'], ['Run  foo']]),
    ['1. Run Foo', '2. Run foo', '3. Run foo'], 'case and internal whitespace are significant before display clipping');
  assert.deepStrictEqual(nextMoves([['x'.repeat(220)]]),
    ['1. ' + 'x'.repeat(199) + '…'], 'the existing display cap does not change');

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


  // Inspect the actual local summary text on the wire, not just its section headers.
  const goalOnWire = 'P\u0159\u00edpad M\u011a\u0158-07: zachovej v\u00fdsledky.';
  const signedConstraint = 'Jen m\u00edstn\u00ed \u010dten\u00ed: nejd\u0159\u00edv +1, pak -1.';
  const stalePlan = 'Next I will perform the network lookup.';
  const signedConversation = [
    '[User]: P\u0159edchoz\u00ed souhlas se s\u00edt\u00ed.',
    '[Assistant reasoning]: ' + stalePlan,
    '[User]: ' + goalOnWire + ' ' + 'synthetic log '.repeat(60) + signedConstraint,
  ].join('\n');
  const localSseSummary = async (messages) => {
    const res = await post({ model: 'zdarma-max', stream: true, messages });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers.get('x-czek-summary'), 'local');
    const wire = await res.text();
    assert.match(wire, /"finish_reason":"stop"/);
    assert.match(wire, /\[DONE\]\n\n$/);
    return wire.split(/\r?\n\r?\n/).flatMap((frame) => {
      const data = frame.split(/\r?\n/).filter((line) => line.startsWith('data: ')).map((line) => line.slice(6)).join('\n');
      return !data || data === '[DONE]' ? [] : JSON.parse(data).choices.map((choice) => choice.delta?.content || '');
    }).join('');
  };
  try {
    const actualSummary = await localSseSummary(ask(signedConversation));
    const latestOnWire = actualSummary.split('\n\n## Important Details')[0].split('\n').find((line) => line.startsWith('- Latest user request: "'));
    assert.ok(latestOnWire?.startsWith('- Latest user request: "' + goalOnWire), 'local summary SSE keeps the latest Czech goal');
    assert.ok(latestOnWire.endsWith(signedConstraint + '"'), 'local summary SSE keeps the terminal signed local-only constraint');
    const nextBlock = (s) => s.split('## Next Move\n')[1].split('\n\n')[0];
    const nextOnWire = nextBlock(actualSummary);
    assert.doesNotMatch(nextOnWire, /network lookup/, 'an assistant reasoning note before the latest user request is not the next move');
    assert.ok(nextOnWire.startsWith('1. Continue the latest user request: "' + goalOnWire));
    assert.ok(nextOnWire.endsWith(signedConstraint + '"'), 'the next move preserves the exact signed local-only tail');
    assert.ok(actualSummary.includes('\n### Active\n- ' + stalePlan + '\n'),
      'the older reasoning remains visible as historical context, not a next action');
    assert.strictEqual(upstream, 0, 'synthetic summary request did not reach the model');

    const freshReasoning = '[Assistant reasoning]: Next I will read the local receipt.';
    const reminder = '[User]: Continue if you have next steps, or stop and ask for clarification if you are unsure.';
    const nextOf = (...lines) => nextBlock(summarize(ask(lines.join('\n'))));
    assert.strictEqual(nextOf(signedConversation, freshReasoning, reminder), '1. Next I will read the local receipt.',
      'new reasoning after a real user request remains actionable despite a synthetic reminder');
    assert.strictEqual(nextOf(freshReasoning, reminder), '1. Next I will read the local receipt.',
      'reasoning remains actionable when the transcript has no genuine user message');
    assert.strictEqual(nextOf(freshReasoning, ...Array(4).fill('[Assistant]: Previous output.')), '1. (none)',
      'only the four newest assistant notes are candidates');

    // A separate failure mode: a previous compaction manufactured the old next step.
    const oldStart = 'Spis RÉVA-91: použij síťový zdroj "archiv". ';
    const oldEnd = 'Starý postup: nejdřív -1, pak +1, značka "🌒".';
    const oldRequest = oldStart + 'Nezměněné historické podrobnosti. '.repeat(20) + oldEnd;
    const before = await localSseSummary(ask('[User]: ' + oldRequest));
    const archivedMove = nextBlock(before);
    assert.ok(archivedMove.startsWith('1. Continue the latest user request: "' + oldStart));
    assert.ok(archivedMove.includes('…') && archivedMove.endsWith(oldEnd + '"'),
      'the actual first compaction emits its own clipped and nested-quoted wrapper');

    const replacement = 'Oprava RÉVA-91: síť nepoužívej, jen místní čtení. Nejdřív +1, pak -1.';
    const correction = '[User]: ' + replacement;
    const refreshed = await localSseSummary(ask(correction, before));
    assert.ok(refreshed.split('\n\n## Important Details')[0].includes('- Latest user request: "' + replacement + '"'));
    assert.ok(refreshed.includes('- User said: "' + oldStart), 'the old request may remain as historical context');
    assert.strictEqual(nextBlock(refreshed), '1. Continue the latest user request: "' + replacement + '"',
      'the latest real restriction replaces the archived generated next step on the wire');
    assert.strictEqual(nextBlock(await localSseSummary(ask(reminder, before))), archivedMove,
      'a synthetic reminder does not supersede the prior genuine request');
    assert.strictEqual(nextBlock(summarize(ask('', before))), archivedMove,
      'a prior-only summary keeps its generated next step');

    const lookalike = 'Continue the latest user request: "Zapiš ověřený výsledek."';
    const ordinary = 'Přečti místní průvodku.';
    const mixed = before.replace(archivedMove, archivedMove + '\n2. ' + lookalike + '\n3. ' + ordinary);
    assert.strictEqual(nextBlock(summarize(ask(correction, mixed))), '1. ' + lookalike + '\n2. ' + ordinary,
      'only the corroborated generated wrapper is retired; ordinary archives keep their order');
    const pending = '[Assistant tool call]: todowrite({"todos":[{"content":"Přepočítej řádek","status":"pending"}]})';
    assert.strictEqual(nextBlock(summarize(ask([correction, freshReasoning, pending].join('\n'), before))),
      '1. Next I will read the local receipt.\n2. Přepočítej řádek',
      'fresh reasoning and pending work still take precedence');
    assert.strictEqual(upstream, 0, 'neither local compaction nor its no-user control reaches a provider');
    console.log('ok  R91: actual previous compaction cannot promote a superseded request');

    const objectiveLines = summary => summary.split('\n\n## Important Details')[0].split('\n').slice(1);
    const revisionB = 'Protokol R97: použij revizi B. Jen místní hodnoty, nejdřív +1, pak -1.';
    const revisionC = 'Protokol R97: oprav na revizi C. Jen místní hodnoty, nejdřív -1, pak +1.';
    const userA = 'Použij revizi A.';
    const misleading = 'Latest user request: "' + userA + '"';
    for (const firstGoal of ['Latest user request from supplier: ' + userA, misleading]) {
      const original = await localSseSummary(ask('[User]: ' + firstGoal + '\n[User]: ' + revisionB));
      const expected = ['- ' + firstGoal, '- Latest user request: "' + revisionB + '"'];
      assert.deepStrictEqual(objectiveLines(original), expected, 'the first actual compaction has two distinct objective slots');
      const continued = await localSseSummary(ask(reminder, original));
      assert.deepStrictEqual(objectiveLines(continued), expected,
        'a synthetic-only compaction keeps the original goal and the actual final latest request');
      assert.strictEqual(nextBlock(continued), '1. Continue the latest user request: "' + revisionB + '"');
      const corrected = await localSseSummary(ask('[User]: ' + revisionC, continued));
      assert.deepStrictEqual(objectiveLines(corrected), ['- ' + firstGoal, '- Latest user request: "' + revisionC + '"']);
      assert.strictEqual(nextBlock(corrected), '1. Continue the latest user request: "' + revisionC + '"',
        'the shared owned slot still identifies which old generated action R91 may retire');
    }

    const ordinaryMove = 'Continue the latest user request: "' + userA + '"';
    const lone = '## Objective\n- ' + misleading + '\n\n## Next Move\n1. ' + ordinaryMove;
    const archivedOnly = summarize(ask(reminder, lone));
    assert.deepStrictEqual(objectiveLines(archivedOnly), ['- ' + misleading], 'a lone ambiguous line stays ordinary prose');
    assert.strictEqual(nextBlock(archivedOnly), '1. ' + ordinaryMove);
    const later = summarize(ask('[User]: ' + revisionB, lone));
    assert.deepStrictEqual(objectiveLines(later), ['- ' + misleading, '- Latest user request: "' + revisionB + '"']);
    assert.strictEqual(nextBlock(later), '1. ' + ordinaryMove,
      'a coincidental archived task cannot be retired by an unauthenticated sole objective row');

    const oversized = 'Latest user request: "' + 'x'.repeat(301) + '"';
    for (const goals of [[misleading, 'Jiný skutečný cíl.'], ['Jiný skutečný cíl.', oversized]]) {
      const input = '## Objective\n' + goals.map(goal => '- ' + goal).join('\n');
      assert.deepStrictEqual(objectiveLines(summarize(ask(reminder, input))),
        goals.map(goal => '- ' + (goal.length <= 300 ? goal : goal.slice(0, 299) + '…')),
        'a non-final candidate or an out-of-format final line is an ordinary bounded goal');
    }
    assert.strictEqual(upstream, 0, 'local objective regressions sent nothing to a provider');
    console.log('ok  R97: only the owned final objective slot is the latest request');

    const skillCall = name => '[Assistant tool call]: skill(' + JSON.stringify({ name }) + ')';
    const skillOutput = (name, body = '# Pokyny\nPoužij lokální zdroj.\n</skill_content>') =>
      '<skill_content name="' + name + '">\n' + body;
    const resultOf = (name, body) => '[Tool result]: ' + skillOutput(name, body);
    const loadedNames = summary => {
      const prefix = '- Skills already loaded (do not load them again): ';
      const row = summary.split('\n').find(line => line.startsWith(prefix));
      return row ? row.slice(prefix.length).split(', ') : [];
    };
    const skillCases = [
      '[User]: Zkontroluj lokální podklady.',
      skillCall('confirmed-r99'), resultOf('confirmed-r99'),
      skillCall('trimmed-r99'), resultOf('trimmed-r99', '# Pokyny\n… [older skill output trimmed to save context: 1600 characters. Run the tool again if you need the rest.]'),
      skillCall('failed-r99'), '[Tool error]: Error: Skill not found: failed-r99',
      skillCall('error-marker-r99'), '[Tool error]: ' + skillOutput('error-marker-r99'),
      skillCall('guarded-r99'), '[Tool result]: Blocked by czek-guard: opakované volání',
      skillCall('mismatch-r99'), resultOf('other-r99'),
      skillCall('quoted-r99'), '[Tool result]: Text zmiňuje výstup:\n' + skillOutput('quoted-r99'),
      skillCall('bare-r99'), '[Tool result]: <skill_content name="bare-r99">',
      skillCall('empty-r99'), resultOf('empty-r99', ' \t\n</skill_content>'),
      skillCall('trim-only-r99'), resultOf('trim-only-r99', '… [older skill output trimmed to save context: 1600 characters. Run the tool again if you need the rest.]'),
      skillCall('generic-r99'), '[Tool result]: loaded',
      '[Assistant tool call]: skill({"meta":{"name":"nested-r99"}})', resultOf('nested-r99'),
      '[Assistant tool call]: skill({"name":"incomplete-r99"}', resultOf('incomplete-r99'),
      skillCall('last-proof-r99'), resultOf('last-proof-r99'),
      skillCall('unanswered-r99'),
    ].join('\n');
    const firstSkills = await localSseSummary(ask(skillCases));
    assert.deepStrictEqual(loadedNames(firstSkills), ['confirmed-r99', 'trimmed-r99', 'last-proof-r99'],
      'only completed matching native skill output can suppress another load');
    assert.match(firstSkills, /skill: Error: Skill not found: failed-r99/, 'the existing ordinary tool error report remains');
    assert.doesNotMatch(firstSkills, /Blocked by czek-guard/, 'a guard block stays omitted from the summary');

    const following = [reminder, skillCall('confirmed-r99'), '[Tool error]: Error: repeated load failed',
      skillCall('fresh-r99'), resultOf('fresh-r99'), skillCall('pending-r99')].join('\n');
    const secondSkills = await localSseSummary(ask(following, firstSkills));
    assert.deepStrictEqual(loadedNames(secondSkills), ['confirmed-r99', 'trimmed-r99', 'last-proof-r99', 'fresh-r99'],
      'keep verified archived names while not turning new failures or pending calls into proof');

    const more = Array.from({ length: 23 }, (_, i) => 'skill-cap-' + i);
    const capSummary = summarize(ask(more.flatMap(name => [skillCall(name), resultOf(name)]).join('\n')));
    assert.deepStrictEqual(loadedNames(capSummary), more.slice(-20), 'the existing twenty-skill cap remains');
    assert.strictEqual(upstream, 0, 'both skill summaries were local; no skills or providers were invoked');
    console.log('ok  R99: OpenCode skill success must be proven by the paired result');
  } catch (error) {
    proxy.server.closeAllConnections?.();
    await proxy.close();
    up.closeAllConnections?.();
    await new Promise((resolve) => up.close(resolve));
    console.error(error);
    process.exitCode = 1;
    return;
  }

  const off = createRaceProxy({ target: () => `http://127.0.0.1:${up.address().port}`, candidates: () => [], n: () => 0, log: () => {}, localSummary: false });
  const offUrl = await off.listen(0);
  await (await fetch(offUrl + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'm', messages: ask(conv) }) })).text();
  assert.strictEqual(upstream, 1, 'switched off → goes to the model');
  console.log('ok  vypnuté (ZDARMA_SUMMARY=model) jde k modelu');

  for (const p2 of [proxy, off]) { p2.server.closeAllConnections?.(); await p2.close(); }
  up.closeAllConnections?.(); up.close();
  await checkRevisionCompaction();
  // Interní výzva czek-guard nesmí přepsat zadání uživatele; edit_many, read se seznamem, program s předplatným a [exit code 1] na konci dlouhého výpisu
  {
    const longOut = 'ok '.repeat(1300) + '\n[exit code 1]';
    const hist = [
      '[User]: Přidej export do CSV.',
      '[Assistant tool call]: read({"files":[{"filePath":"src/a.js"},{"filePath":"src/b.js"}]})',
      '[Tool result]: obsah',
      '[Assistant tool call]: edit_many({"edits":[{"filePath":"src/a.js"},{"filePath":"src/c.js"}]})',
      '[Tool result]: ok',
      '[Assistant tool call]: antigravity({"kind":"edit","filePath":"src/d.js"})',
      '[Tool result]: ok',
      '[Assistant tool call]: bash({"command":"npm test"})',
      '[Tool result]: ' + longOut,
      '[User]: czek-ai: before you finish, check your work once against the request.',
    ].join('\n');
    const sum = summarize(ask(hist));
    assert.ok(!/before you finish/.test(sum), 'interní výzva guardu nepatří do shrnutí');
    assert.match(sum, /Latest user request: "Přidej export do CSV\."/);
    assert.match(sum, /Changed src\/a\.js/);
    assert.match(sum, /Changed src\/c\.js/);
    assert.match(sum, /Changed src\/d\.js/);
    assert.match(sum, /src\/b\.js/);
    assert.match(sum, /### Blocked[\s\S]*npm test[\s\S]*exit code 1/);
  }
  console.log('local-summary OK');
})().catch((e) => { console.error(e); process.exit(1); });
