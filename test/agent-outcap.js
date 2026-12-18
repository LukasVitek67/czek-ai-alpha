// IT 44: strop výstupu po přetečení kontextu v agentní smyčce (src/agent.js).
// Dřív: po 400 „context“ useklo VŠECHNY další odpovědi v tahu na max_tokens 4096 (import 0.14.4, bez měření) –
// i u modelu se 128k kontextem, přitom proxy jinde posílá DEFAULT_OUT 16 384 a combo COMBO_OUTPUT 16 000.
// Teď: strop = headroom po kompresi (kontext − rozpočet zpráv) s podlahou 4 096 a stropem 16 384.
// Falešný poskytovatel (žádný klíč, žádná síť ven): 1. dotaz 400 „Prompt is too long“ → ctxLevel 1,
// 2. dotaz 200 SSE. Měří se max_tokens na drátě v druhém dotazu.
'use strict';
const os = require('os'), http = require('http'), assert = require('assert');
const { ModelRegistry, Agent, compact, systemPrompt } = require('../src/agent');
const { streamChat } = require('../src/llm');
const tiers = require('../src/tiers');
let srv;

(async () => {
  const bodies = [];
  let n = 0;
  let responseFixture = null;
  let contextFixture = null;
  let routeFixture = null;
  const usage = { prompt_tokens: 32, completion_tokens: 6, total_tokens: 38 };
  srv = http.createServer((req, res) => {
    let data = '';
    req.setEncoding('utf8');
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      bodies.push(JSON.parse(data || '{}'));
      n++;
      if (routeFixture) { routeFixture(bodies.at(-1), req.url, res, data); return; }
      if (responseFixture) {
        const { format, content, finishReason, reasoning, toolCalls } = typeof responseFixture === 'function' ? responseFixture(n) : responseFixture;
        const message = { content, ...(reasoning ? { reasoning_content: reasoning } : {}), ...(toolCalls ? { tool_calls: toolCalls } : {}) };
        const finish = finishReason === undefined ? {} : { finish_reason: finishReason };
        if (format === 'json') {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ choices: [{ message, ...finish }], usage }));
        } else {
          res.writeHead(200, { 'content-type': 'text/event-stream' });
          const frame = (chunk) => 'data: ' + JSON.stringify(chunk) + '\n\n';
          res.write(frame({ choices: [{ delta: message }] }));
          if (finishReason !== undefined) res.write(frame({ choices: [{ delta: {}, ...finish }] }));
          res.end(frame({ choices: [], usage }) + 'data: [DONE]\n\n');
        }
        return;
      }
      if (contextFixture ? bodies.at(-1).messages.some(m => m.content === contextFixture.bulk) : n === 1) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Prompt is too long: the input exceeds the context' } }));
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: contextFixture?.answer || 'Hotovo.' }, finish_reason: 'stop' }] }) + '\n\n');
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;

  const run = async (context, seed) => {
    bodies.length = 0; n = 0;
    const reg = new ModelRegistry(() => ({ fallback: false }));
    reg.list = async () => ({ models: [{ key: 'fake/m1', provider: 'fake', providerName: 'fake', id: 'm1', tools: !seed?.textMode, context, usable: true }] });
    reg.provider = () => ({ p: { id: 'fake', kind: seed?.providerKind ?? 'openai', baseUrl: `http://127.0.0.1:${port}/v1`, headers: () => ({}) }, key: '' });
    const agent = new Agent(reg, () => ({ fallback: false }));
    const session = { id: 's', cwd: seed?.cwd ?? os.tmpdir(), messages: seed ? structuredClone(seed.history) : [], allowAlways: [] };
    const evs = [];
    await agent.run({
      session, text: seed?.latest ?? 'Ahoj', model: seed?.model ?? 'fake/m1', mode: 'ask',
      emit: (e) => { evs.push(e); seed?.onEvent?.(e); },
      askPermission: async () => ({ decision: 'always' }), signal: seed?.signal ?? new AbortController().signal,
    });
    if (seed) return { evs, session };
    assert.ok(evs.some((e) => e.type === 'done'), 'run must finish');
    if (responseFixture) return { evs, session };
    assert.ok(evs.some((e) => e.type === 'notice' && /zkrac|kontext/i.test(e.text || '')), 'context notice expected');
    return bodies;
  };

  // 128k kontext: headroom po kompresi ~40 900 → strop 16 384 (před change: 4 096)
  let b = await run(128000);
  assert.equal(b.length, 2, 'two requests: 400 + retry');
  assert.equal(b[0].max_tokens, undefined, 'first request sends no max_tokens');
  assert.equal(b[1].max_tokens, 16384, 'big context: cap 16 384, got ' + b[1].max_tokens);

  // 32k kontext: headroom 12 100 → 11 100 (rezerva 1 000)
  b = await run(32000);
  assert.equal(b[1].max_tokens, 11100, 'mid context: cap 11 100, got ' + b[1].max_tokens);

  // 8k kontext: headroom jen ~4 000 → podlaha 4 096 (zachování původního chování pro malé modely)
  b = await run(8000);
  assert.equal(b[1].max_tokens, 4096, 'small context: floor 4 096, got ' + b[1].max_tokens);

  // A 400 retry can cut before a user turn at the exact four-message tail boundary.
  {
    const bulk = 'x'.repeat(80000);
    const answer = 'M\u011a\u0158-07: Nejd\u0159\u00edv +1, pak -1. Jen m\u00edstn\u00ed \u010dten\u00ed.';
    const latest = '\t  M\u011a\u0158-07: Jen m\u00edstn\u00ed \u010dten\u00ed, nejd\u0159\u00edv +1, pak -1.\n\t# zachovej odsazen\u00ed  \n\n';
    const goal = { role: 'user', content: 'C\u00edl: zkontroluj sou\u010det.' };
    const recent = { role: 'user', content: 'Nepou\u017e\u00edvej s\u00ed\u0165, vych\u00e1zej z m\u00edstn\u00ed hodnoty.' };
    const called = { role: 'assistant', content: 'Ov\u011b\u0159\u00edm hodnotu.', tool_calls: [
      { id: 'fixture-local', type: 'function', function: { name: 'read_file', arguments: '{"path":"fixture-only.txt"}' } },
    ] };
    const result = { role: 'tool', tool_call_id: 'fixture-local', content: '7' };
    const history = [goal, { role: 'assistant', content: bulk }, recent, called, { ...result, name: 'read_file' }];
    const newMessage = { role: 'user', content: latest };
    const tail = [recent, called, result, newMessage];
    contextFixture = { bulk, answer };
    const { evs, session } = await run(32000, { history, latest });
    contextFixture = null;
    assert.deepStrictEqual(bodies.map(b => b.messages.some(m => m.content === bulk)), [true, true, false],
      'only the third request drops the oversized old turn at the legal last-four boundary');
    for (const body of bodies) {
      assert.deepStrictEqual(body.messages[1], goal);
      assert.deepStrictEqual(body.messages.slice(-4), tail, 'preserve both recent instructions and the complete tool pair');
    }
    assert.equal(evs.filter(e => e.type === 'notice' && /zkrac|kontext/i.test(e.text || '')).length, 2);
    assert.equal(evs.filter(e => /^tool_/.test(e.type)).length, 0, 'never replay historical tool work');
    assert.equal(evs.filter(e => e.type === 'done').length, 1);
    assert.equal(evs.filter(e => e.type === 'error').length, 0);
    assert.deepStrictEqual(session.messages, [...history, newMessage, { role: 'assistant', content: answer, model: 'fake/m1' }],
      'only the outbound retry is compacted; stored history remains intact');
  }

  // Explain and persist explicit response limits without modifying or retrying the visible answer.
  let savedPartial;
  for (const [format, finishReason, truncated] of [
    ['sse', 'length', true], ['json', 'length', true], ['sse', 'stop', false], ['sse', undefined, false],
  ]) {
    const content = 'MĚŘ-07: Neúplný součet je';
    responseFixture = { format, content, finishReason };
    const { evs, session } = await run(32000);
    const label = format + '/' + finishReason;
    assert.equal(bodies.length, 1, label + ': no retry');
    assert.equal(bodies[0].model, 'm1');
    assert.equal(evs.filter((e) => e.type === 'done').length, 1);
    const answers = evs.filter((e) => e.type === 'assistant_done');
    assert.equal(answers.length, 1);
    const answer = answers[0];
    assert.strictEqual(answer.outputTruncated, truncated ? true : undefined, label + ': explicit visible output limit signal');
    assert.equal(answer.hasTools, false);
    assert.deepStrictEqual(answer.usage, usage);
    assert.equal(answer.content, content);
    assert.equal(evs.filter((e) => e.type === 'delta').map((e) => e.text).join(''), content);
    const restored = JSON.parse(JSON.stringify(session));
    const assistants = restored.messages.filter((m) => m.role === 'assistant');
    assert.deepStrictEqual(assistants, [{ role: 'assistant', content, model: 'fake/m1', ...(truncated ? { outputTruncated: true } : {}) }],
      label + ': persist only a proven visible truncation across JSON storage');
    if (truncated) savedPartial = assistants[0];
  }

  responseFixture = { format: 'json', content: null, reasoning: 'Jen průběžné uvažování', finishReason: 'length' };
  const hidden = await run(32000);
  assert.equal(hidden.evs.find((e) => e.type === 'assistant_done').outputTruncated, undefined);
  assert.deepStrictEqual(hidden.session.messages.at(-1), {
    role: 'assistant', content: '', model: 'fake/m1', reasoning: 'Jen průběžné uvažování',
  }, 'reasoning-only length remains unmarked');

  responseFixture = (request) => request === 1
    ? { format: 'sse', content: 'Nejdřív kontext. <tool_call>{"name":"fixture_no_action","arguments":{}}</tool_call>', finishReason: 'length' }
    : { format: 'sse', content: 'Konečná částečná odpověď.', finishReason: 'length' };
  const afterTool = await run(32000, { history: [], latest: 'Předveď test.', textMode: true });
  const assistantSteps = afterTool.session.messages.filter((m) => m.role === 'assistant');
  assert.deepStrictEqual(afterTool.evs.filter((e) => e.type === 'assistant_done').map((e) => [e.hasTools, e.outputTruncated]),
    [[true, undefined], [false, true]]);
  assert.deepStrictEqual(assistantSteps.map((m) => m.outputTruncated), [undefined, true],
    'the parsed tool step is ineligible; the subsequent final answer keeps its own mark');
  assert.equal(bodies.length, 2, 'only the simulated unknown tool leads to one additional model step');

  // R116: the Built-in Agent can safely acknowledge an explicit stop without visible output.
  const reasoningOnly = 'Syntetický průběžný mezikrok.';
  const direct = { history: [], latest: 'Proveď kontrolní výpočet.' };
  const blankStop = { format: 'json', content: null, reasoning: reasoningOnly, finishReason: 'stop' };
  const starts = evs => evs.filter(e => e.type === 'assistant_done');
  const markedCompletions = evs => starts(evs).filter(e => Object.hasOwn(e, 'noVisibleAnswer'));
  responseFixture = { format: 'json', content: 'Kontrolní odpověď.', finishReason: 'stop' };
  const ordinary = await run(32000, direct), baselineBody = structuredClone(bodies[0]);
  assert.deepStrictEqual(markedCompletions(ordinary.evs), []);
  for (const [format, content, textMode] of [['json', null, false], ['sse', '', false], ['sse', ' \n\t', true]]) {
    responseFixture = { ...blankStop, format, content };
    const { evs, session } = await run(32000, { ...direct, textMode });
    assert.equal(bodies.length, 1, 'one original POST, not an automatic retry');
    if (!textMode) assert.deepStrictEqual(bodies[0], baselineBody, 'no request or accounting format change');
    assert.equal(bodies[0].max_tokens, undefined);
    assert.deepStrictEqual(bodies[0].messages.at(-1), { role: 'user', content: direct.latest });
    assert.equal(Object.hasOwn(bodies[0], 'tools'), !textMode);
    assert.deepStrictEqual(evs.map(e => e.type), ['assistant_start', 'reasoning', ...(content ? ['delta'] : []), 'assistant_done', 'done']);
    assert.deepStrictEqual(session.messages, [{ role: 'user', content: direct.latest },
      { role: 'assistant', content: content || '', model: 'fake/m1', reasoning: reasoningOnly }],
    'no new persisted field and the earlier content/reasoning row is unchanged');
    assert.deepStrictEqual(starts(evs), [{ type: 'assistant_done', content: content || '', model: 'fake/m1', usage,
      hasTools: false, noVisibleAnswer: true }], 'only the completed event reports a blank explicit stop');
  }

  for (const patch of [
    { format: 'sse', finishReason: undefined }, { finishReason: 'length' }, { finishReason: 'unexpected' },
    { finishReason: { bogus: 'stop' } }, { reasoning: undefined }, { reasoning: '\t ' }, { content: 'Odpověď zůstala.' },
  ]) {
    responseFixture = { ...blankStop, ...patch };
    const { evs } = await run(32000, direct);
    assert.equal(bodies.length, 1);
    assert.deepStrictEqual(markedCompletions(evs), []);
    if (!patch.reasoning?.trim() && Object.hasOwn(patch, 'reasoning')) assert.ok(evs.some(e => e.type === 'error'));
  }

  const ctrl = new AbortController();
  responseFixture = blankStop;
  const aborted = await run(32000, { ...direct, signal: ctrl.signal,
    onEvent(e) { if (e.type === 'reasoning') ctrl.abort(); } });
  assert.equal(ctrl.signal.aborted, true);
  assert.equal(bodies.length, 1);
  assert.deepStrictEqual(markedCompletions(aborted.evs), []);
  const preAborted = await run(32000, { ...direct, signal: AbortSignal.abort() });
  assert.deepStrictEqual(bodies, []);
  assert.deepStrictEqual(markedCompletions(preAborted.evs), []);

  const syntheticTool = { id: 'tool-r116-fixture', type: 'function', function: { name: 'fixture_no_action', arguments: '{}' } };
  for (const textMode of [false, true]) {
    responseFixture = request => request === 1 ? { ...blankStop,
      ...(textMode ? { content: '<tool_call>{"name":"fixture_no_action","arguments":{}}</tool_call>' }
        : { toolCalls: [syntheticTool] }) } : { ...blankStop, content: 'Hotovo.' };
    const { evs } = await run(32000, { ...direct, textMode });
    assert.equal(bodies.length, 2, 'existing unknown synthetic tool flow only');
    assert.deepStrictEqual(starts(evs).map(e => e.hasTools), [true, false]);
    assert.deepStrictEqual(markedCompletions(evs), []);
    assert.deepStrictEqual(evs.filter(e => e.type === 'tool_result').map(e => e.ok), [false]);
  }

  for (const malformed of ['{', JSON.stringify({ error: { message: 'syntetická chyba' } })]) {
    routeFixture = (_body, _url, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(malformed);
    };
    try {
      const { evs } = await run(32000, direct);
      assert.equal(bodies.length, 1);
      assert.deepStrictEqual(markedCompletions(evs), []);
      assert.deepStrictEqual(evs.slice(-2).map(e => e.type), ['discard', 'error']);
    } finally { routeFixture = null; }
  }

  {
    const horde = require('../src/horde'), actual = horde.chat;
    let fakeCalls = 0;
    horde.chat = async () => {
      fakeCalls++;
      return { content: '', reasoning: reasoningOnly, toolCalls: [], finishReason: 'stop', usage: null };
    };
    try {
      const { evs } = await run(32000, { ...direct, providerKind: 'horde' });
      assert.equal(fakeCalls, 1);
      assert.deepStrictEqual(bodies, []);
      assert.deepStrictEqual(markedCompletions(evs), [], 'Horde synthesizes stop and does not attest a direct terminal');
    } finally { horde.chat = actual; }
  }
  console.log('agent-outcap R116 OK (explicit normalized stop, one POST, unchanged history, and terminal controls)');

  const { outputTruncated, ...unmarked } = savedPartial;
  assert.equal(outputTruncated, true);
  const priorUser = { role: 'user', content: 'Předchozí zadání' };
  const latest = 'Navazující otázka.';
  responseFixture = { format: 'json', content: 'Další odpověď.', finishReason: 'stop' };
  for (const textMode of [false, true]) {
    await run(32000, { history: [priorUser, unmarked], latest, textMode });
    const baseline = structuredClone(bodies);
    const restored = await run(32000, { history: [priorUser, savedPartial], latest, textMode });
    assert.deepStrictEqual(bodies, baseline, 'native and text-mode paths send identical wire requests with or without the stored mark');
    assert.deepStrictEqual(bodies[0].messages.at(-2), { role: 'assistant', content: savedPartial.content });
    assert.equal(restored.session.messages[1].outputTruncated, true, 'sending another message never removes the persisted mark');
  }

  const nested = { role: 'tool', tool_call_id: 'fixture', content: 'x'.repeat(1800), display: { outputTruncated: true } };
  const history = [priorUser, nested, unmarked, ...Array.from({ length: 12 }, (_, i) => ({ role: 'user', content: 'Zpráva ' + i }))];
  const marked = history.map((m, i) => i === 2 ? savedPartial : m);
  const tokens = (input) => Math.ceil(JSON.stringify(input).length / 3.2);
  const budget = tokens(history);
  assert.ok(tokens(marked) > budget, 'naively counting the stored flag crosses the compact threshold');
  const compacted = compact(marked, budget);
  assert.deepStrictEqual(compacted, compact(history, budget));
  assert.equal(compacted[1].content, nested.content, 'do not trim an older tool result merely because of a display flag');
  assert.deepStrictEqual(compacted[1].display, nested.display, 'do not scrub unrelated nested data with a same-named key');

  const legacy = [priorUser, null, undefined, , '', false, 3, savedPartial];
  assert.deepStrictEqual(compact(legacy, 4000), [priorUser, {}, {}, , {}, {}, {}, unmarked],
    'legacy null and primitive entries keep the existing compact copy shape, including a sparse slot');

  const autoHistory = [{ role: 'user', content: '' }, null, undefined, , unmarked];
  const nextUser = { role: 'user', content: latest };
  autoHistory[0].content = 'x'.repeat(Math.floor(47999 * 3.2) - JSON.stringify([...autoHistory, nextUser]).length);
  const autoMarked = autoHistory.slice();
  autoMarked[4] = savedPartial;
  assert.equal(tokens([...autoHistory, nextUser]), 47999);
  assert.ok(tokens([...autoMarked, nextUser]) >= 48000, 'naively counting the mark crosses Auto routing threshold');
  const originalOrder = tiers.order, originalRouteAuto = tiers.routeAuto;
  const routes = [], estimates = [];
  try {
    tiers.routeAuto = (messages, tools, estimate) => {
      estimates.push([estimate, messages[1], messages[2], Object.hasOwn(messages, 3)]);
      return originalRouteAuto(messages, tools, estimate);
    };
    tiers.order = (route, models) => { routes.push(route); return models; };
    await run(200000, { history: autoHistory, latest, model: 'auto' });
    await run(200000, { history: autoMarked, latest, model: 'auto' });
  } finally { tiers.order = originalOrder; tiers.routeAuto = originalRouteAuto; }
  assert.deepStrictEqual(estimates, [[47999, null, undefined, false], [47999, null, undefined, false]],
    'Auto estimates preserve the raw legacy values and holes whether or not the flag is stored');
  assert.deepStrictEqual(routes, ['max', 'max'], 'the marker cannot change the actual selected Auto tier');
  console.log('agent-outcap OK (response truncation survives JSON without affecting provider requests or budgets)');

  // A mock replacement derives its answer from the actual wire, not the gold result.
  const source = 'rozpočet/podklady.txt';
  const oldCall = { id: 'local-evidence', type: 'function',
    function: { name: 'read_file', arguments: JSON.stringify({ path: source }) } };
  const transcript = '1→NÁVRH=-6\n2→' + 'historická poznámka '.repeat(35) + '\n3→SCHVÁLENO=-21';
  const evidence = { role: 'tool', tool_call_id: oldCall.id, content: transcript };
  const constraint = { role: 'user', content: 'Jen z místního schváleného řádku. Od hodnoty odečti 4 Kč.' };
  const question = { role: 'user', content: '\tJaký je tedy rozdíl? Uveď přesnou cestu a číslo řádku.\n' };
  const seeded = [
    { role: 'user', content: 'Ověř rozpočet pro revizi B.' },
    { role: 'assistant', content: null, tool_calls: [oldCall] },
    { ...evidence, name: 'read_file' },
    ...Array.from({ length: 7 }, (_, i) => [
      { role: 'user', content: 'Zapiš poznámku ' + i },
      { role: 'assistant', content: 'Poznámka je hotová.' },
    ]).flat(),
    constraint, { role: 'assistant', content: 'Použiji místní schválenou hodnotu.' },
  ];
  assert.ok(transcript.indexOf('SCHVÁLENO=') > 300 && transcript.length < 1500);

  async function runRoute({ fallback = true, bRetries = false, disableA = false } = {}) {
    bodies.length = 0;
    const models = [
      { key: 'fixture-a/small', provider: 'fixture-a', id: 'small', usable: true, tools: true, context: 8000 },
      { key: 'fixture-b/large', provider: 'fixture-b', id: 'large', usable: true, tools: true, context: 128000 },
    ];
    const settings = { fallback };
    const registry = new ModelRegistry(() => settings);
    let aEnabled = true, countB = 0;
    const routes = [], events = [];
    registry.list = async () => ({ models });
    registry.autoOrder = () => models;
    registry.provider = id => id === 'fixture-a' || id === 'fixture-b' ? {
      p: { id, baseUrl: 'http://127.0.0.1:' + port + '/' + id, headers: () => ({}) },
      key: '', enabled: id !== 'fixture-a' || aEnabled,
    } : null;
    routeFixture = (body, url, res) => {
      routes.push(url);
      const small = body.model === 'small';
      if (!small) countB++;
      if (small || (bRetries && countB === 1)) {
        if (small && disableA) aEnabled = false;
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Prompt is too long: the input exceeds the context' } }));
        return;
      }
      const result = body.messages.find(m => m.role === 'tool' && m.tool_call_id === oldCall.id);
      const call = body.messages.flatMap(m => m.tool_calls || []).find(t => t.id === result?.tool_call_id);
      const row = /^(\d+)→SCHVÁLENO=(-?\d+)$/m.exec(result?.content || '');
      const amount = body.messages.findLast(m => m.role === 'user' && /odečti/.test(m.content))?.content.match(/odečti (\d+) Kč/);
      const content = JSON.stringify(row && call && amount
        ? { rozdil: Number(row[2]) - Number(amount[1]), zdroj: JSON.parse(call.function.arguments).path, radek: Number(row[1]) }
        : { rozdil: null, zdroj: null, radek: null });
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end('data: ' + JSON.stringify({ choices: [{ delta: { content }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n');
    };
    const session = { id: 'fixture-route-budget', cwd: os.tmpdir(), messages: structuredClone(seeded), allowAlways: [] };
    try {
      await new Agent(registry, () => settings).run({
        session, text: question.content, model: models[0].key, signal: AbortSignal.timeout(6000),
        emit: e => events.push(e), askPermission() { throw new Error('no fixture tool should run'); },
      });
    } finally { routeFixture = null; }
    assert.deepStrictEqual(session.messages.slice(0, seeded.length + 1), [...seeded, question],
      'retry and fallback never mutate stored evidence, prior instructions or exact latest input');
    assert.equal(events.filter(e => e.type.startsWith('tool_')).length, 0, 'historical tool is not executed again');
    const final = events.filter(e => e.type === 'assistant_done');
    return { final, events, session, routes };
  }

  const signature = () => bodies.map(b => [b.model, b.max_tokens, b.messages.find(m => m.role === 'tool')?.content === transcript]);
  const firstRoute = [['small', undefined, true], ['small', 4096, false], ['small', 4096, false]];
  const freshRoute = ['large', undefined, true];
  const caps = ['large', 16384, false];
  const grounded = { rozdil: -25, zdroj: source, radek: 3 };
  for (const options of [{}, { fallback: false }, { bRetries: true }, { disableA: true }]) {
    const { final, events, session, routes } = await runRoute(options);
    if (options.fallback === false) {
      assert.deepStrictEqual(signature(), firstRoute, 'disabled fallback never contacts the replacement');
      assert.equal(final.length, 0);
      assert.equal(events.filter(e => e.type === 'error').length, 1);
      assert.deepStrictEqual(session.messages, [...seeded, question]);
      continue;
    }
    assert.equal(final.length, 1);
    assert.equal(final[0].model, 'fixture-b/large');
    assert.deepStrictEqual(JSON.parse(final[0].content), options.bRetries ? { rozdil: null, zdroj: null, radek: null } : grounded,
      'the larger fallback can give a grounded Czech answer from the untrimmed evidence');
    assert.deepStrictEqual(signature(), [...(options.disableA ? firstRoute.slice(0, 1) : firstRoute), freshRoute, ...(options.bRetries ? [caps] : [])],
      'a fresh route starts untrimmed without an inherited recovery cap; its own context retry can trim and cap normally');
    assert.deepStrictEqual(routes, bodies.map(b => (b.model === 'small' ? '/fixture-a' : '/fixture-b') + '/chat/completions'));
    for (const body of bodies) {
      assert.deepStrictEqual(body.messages.at(-1), question);
      assert.ok(body.messages.some(m => m.content === constraint.content), 'the recent local-only restriction is retained');
      const i = body.messages.findIndex(m => m.role === 'tool');
      assert.deepStrictEqual(body.messages[i - 1], { role: 'assistant', content: null, tool_calls: [oldCall] });
      assert.equal(body.messages[i].tool_call_id, evidence.tool_call_id, 'tool pair stays connected on every route');
    }
    assert.equal(session.messages.length, seeded.length + 2);
    assert.equal(session.messages.at(-1).content, final[0].content);
    assert.equal(events.filter(e => e.type === 'done').length, 1);
    assert.equal(events.filter(e => e.type === 'error').length, 0);
  }
  console.log('agent-outcap OK (fallback starts from native evidence and owns its independent context retry)');

  // Old numbered reads must never look as if an interrupted source row was complete.
  const firstRow = '1→PŘEDCHOZÍ=8';
  const clippedValue = '3→SCHVÁLENO=12';
  const oldMarker = '… [starší výstup zkrácen kvůli kontextu]';
  const readAt = (cut, continuation, nl = '\n') => {
    const lead = firstRow + nl + '2→poznámka: ';
    return lead + 'x'.repeat(cut - lead.length - nl.length - clippedValue.length)
      + nl + clippedValue + continuation + nl + '4→' + 'z'.repeat(400);
  };
  function historicalRead(text, name = 'read_file', ok = true) {
    const call = { id: 'r101-read', type: 'function',
      function: { name, arguments: JSON.stringify({ path: 'synthetic-source.txt' }) } };
    const tool = { role: 'tool', name, content: text, tool_call_id: call.id, ok };
    const history = [{ role: 'user', content: 'Použij schválený údaj z místního podkladu.' },
      { role: 'assistant', content: null, tool_calls: [call] }, tool,
      ...Array.from({ length: 7 }, (_, i) => [
        { role: 'user', content: 'Průběžná poznámka ' + i }, { role: 'assistant', content: 'Zapsáno.' },
      ]).flat()];
    return { history, call, tool };
  }
  async function retryRead(source, want) {
    const { history, call, tool } = historicalRead(source);
    const latest = 'Napiš hodnotu ze schváleného řádku č. 3; chybějící údaj nehádej.';
    const finalInput = { role: 'user', content: latest };
    const sentReads = [];
    routeFixture = (body, _url, res) => {
      const result = body.messages.find(m => m.role === 'tool' && m.tool_call_id === tool.tool_call_id);
      sentReads.push(result?.content);
      if (sentReads.length === 1) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Prompt is too long: the input exceeds the context' } }));
        return;
      }
      const value = /^3→SCHVÁLENO=(\d+)$/m.exec(result?.content || '');
      const content = value ? value[1] : 'CHYBÍ PODKLAD';
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end('data: ' + JSON.stringify({ choices: [{ delta: { content }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n');
    };
    try {
      const { evs, session } = await run(8000, { history, latest });
      const final = evs.filter(e => e.type === 'assistant_done');
      assert.equal(final.length, 1);
      assert.equal(final[0].content, want, 'R101: expected ' + want + ', got ' + final[0].content + ' from the numbered wire excerpt');
      assert.equal(sentReads.length, 2);
      assert.equal(sentReads[0], source);
      assert.deepStrictEqual(bodies.map(b => b.max_tokens), [undefined, 4096]);
      for (const body of bodies) {
        const i = body.messages.findIndex(m => m.role === 'tool');
        assert.deepStrictEqual(body.messages[i - 1], { role: 'assistant', content: null, tool_calls: [call] });
        assert.strictEqual(body.messages[i].tool_call_id, tool.tool_call_id);
        assert.deepStrictEqual(body.messages.at(-1), finalInput);
      }
      assert.equal(evs.filter(e => e.type === 'done').length, 1);
      assert.equal(evs.filter(e => e.type === 'error' || e.type.startsWith('tool_')).length, 0);
      assert.deepStrictEqual(session.messages.slice(0, -1), [...history, finalInput], 'never rewrite the stored read');
      return sentReads[1];
    } finally { routeFixture = null; }
  }

  const bisected = readAt(300, '00');
  assert.equal(bisected.slice(0, 300).split('\n').at(-1), clippedValue);
  assert.ok(bisected.includes('3→SCHVÁLENO=1200\n'));
  const retryExcerpt = await retryRead(bisected, 'CHYBÍ PODKLAD');
  assert.strictEqual(retryExcerpt, bisected.slice(0, bisected.indexOf(clippedValue)) + oldMarker);
  const boundary = readAt(300, '');
  assert.equal(boundary[300], '\n');
  assert.strictEqual(await retryRead(boundary, '12'), boundary.slice(0, 300) + '\n' + oldMarker);

  const compactRead = (source, { natural = false, name, ok, recent = false } = {}) => {
    const { history, call, tool } = historicalRead(source, name, ok);
    const input = recent ? [history[0], history[1], tool, history[3]] : history;
    const before = structuredClone(input);
    const budget = natural ? Math.ceil(JSON.stringify(input).length / 3.2) - 5 : 4000;
    const result = compact(input, budget, natural ? 0 : 1);
    const i = result.findIndex(m => m.role === 'tool');
    assert.deepStrictEqual(result[i - 1].tool_calls, [call]);
    assert.equal(result[i].tool_call_id, call.id);
    assert.deepStrictEqual(input, before);
    return result[i].content;
  };
  const crlfBoundary = readAt(300, '', '\r\n');
  assert.equal(crlfBoundary.slice(300, 302), '\r\n');
  assert.strictEqual(compactRead(crlfBoundary), crlfBoundary.slice(0, 300) + '\n' + oldMarker);
  const crlfSplit = readAt(299, '', '\r\n');
  assert.equal(crlfSplit.slice(299, 301), '\r\n');
  assert.strictEqual(compactRead(crlfSplit), crlfSplit.slice(0, 301) + oldMarker);
  const longFirst = '1→PRVNÍ=' + 'a'.repeat(340) + '\n2→SCHVÁLENO=1200';
  assert.strictEqual(compactRead(longFirst), oldMarker, 'do not present an incomplete first row as source');
  assert.strictEqual(compactRead(bisected, { recent: true }), bisected, 'do not change recent tool outputs');
  for (const other of [{ name: 'grep' }, { ok: false }]) {
    assert.strictEqual(compactRead(bisected, other), bisected.slice(0, 300) + '\n' + oldMarker);
  }
  const unnumbered = 'Nečíslovaný výstup. '.repeat(20);
  assert.strictEqual(compactRead(unnumbered), unnumbered.slice(0, 300) + '\n' + oldMarker);
  const naturalCut = readAt(1500, '00');
  assert.strictEqual(compactRead(naturalCut, { natural: true }), naturalCut.slice(0, naturalCut.indexOf(clippedValue)) + oldMarker,
    'apply the same partial-row rule at the ordinary 1500-unit cap');
  console.log('agent-outcap R101 OK (compacted read evidence never invents a complete source row)');

  // R117: old successful grep citations use the real tool grammar and its 300-unit per-row preview.
  const sourcePath = 'svazek:leden/rozpočet.txt';
  const grepPrior = sourcePath + ':7: PŘEDCHOZÍ=7';
  const grepTarget = sourcePath + ':27: SCHVÁLENO=12';
  function grepAt(cut, pivot, continuation = '', { nl = '\n', tailRows = 2 } = {}) {
    const first = grepPrior + nl;
    const fillerSpace = cut - first.length - pivot.length;
    const headers = Array.from({ length: Math.ceil(fillerSpace / 245) },
      (_, i) => sourcePath + ':' + (i + 8) + ': POZNÁMKA=');
    let remaining = fillerSpace - headers.reduce((n, row) => n + row.length + nl.length, 0);
    const filler = headers.map((header, i) => {
      const size = Math.ceil(remaining / (headers.length - i));
      remaining -= size;
      assert.ok(size >= 0 && size + 'POZNÁMKA='.length <= 300);
      return header + 'x'.repeat(size) + nl;
    }).join('');
    const complete = first + filler;
    const tail = Array.from({ length: tailRows }, (_, i) => sourcePath + ':' + (i + 40) + ': ' + 'z'.repeat(150));
    const text = complete + pivot + continuation + nl + tail.join(nl);
    assert.equal(text.slice(complete.length, cut), pivot);
    return { text, complete };
  }
  function historicalGrep(content, { name = 'grep', ok = true, status = true } = {}) {
    const { call, history, tool } = historicalRead(content, name, ok);
    call.function.arguments = JSON.stringify({ pattern: 'SCHVÁLENO|PŘEDCHOZÍ|POZNÁMKA|zzz', path: sourcePath });
    if (!status) delete tool.ok;
    return { call, history, tool };
  }
  async function sendGrep(source, { retry = true, textMode = false, number = null } = {}) {
    const { call, history, tool } = historicalGrep(source);
    const latest = 'Vrať částku ze schváleného řádku 27 a porovnávací řádek 7. Nehádej.';
    const received = [];
    let decoded;
    routeFixture = (body, _url, res) => {
      const wire = textMode
        ? body.messages.find(m => m.role === 'user' && m.content?.startsWith('<tool_result name="grep">\n'))
          ?.content.slice('<tool_result name="grep">\n'.length, -'\n</tool_result>'.length)
        : body.messages.find(m => m.role === 'tool' && m.tool_call_id === tool.tool_call_id)?.content;
      received.push(wire);
      if (retry && received.length === 1) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Prompt is too long: the input exceeds the context' } }));
        return;
      }
      const claim = (line, key) => {
        const label = sourcePath + ':' + line + ': ' + key + '=';
        const raw = wire?.split(/\r?\n/).find(row => row.startsWith(label))?.slice(label.length);
        return /^\d+$/.test(raw || '') ? { hodnota: Number(raw), zdroj: sourcePath, řádek: line } : null;
      };
      decoded = { dříve: claim(7, 'PŘEDCHOZÍ'), aktuálně: claim(27, 'SCHVÁLENO') };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(decoded) }, finish_reason: 'stop' }] }));
    };
    try {
      const { evs, session } = await run(8000, { history, latest, textMode });
      assert.deepStrictEqual(decoded, { dříve: { hodnota: 7, zdroj: sourcePath, řádek: 7 },
        aktuálně: number === null ? null : { hodnota: number, zdroj: sourcePath, řádek: 27 } },
      'synthetic solver accepts only complete cited rows from its received prompt');
      assert.deepStrictEqual(JSON.parse(session.messages.at(-1).content), decoded);
      assert.deepStrictEqual(session.messages.slice(0, -1), [...history, { role: 'user', content: latest }]);
      assert.deepStrictEqual(bodies.map(body => body.max_tokens), retry ? [undefined, 4096] : [undefined]);
      if (retry) assert.strictEqual(received[0], source);
      for (const body of bodies) {
        assert.deepStrictEqual(body.messages.at(-1), { role: 'user', content: latest });
        if (textMode) {
          const index = body.messages.findIndex(m => m.content?.startsWith('<tool_result name="grep">'));
          assert.ok(index > 0);
          assert.equal(body.messages[index - 1].content,
            '<tool_call>{"name": "grep", "arguments": ' + call.function.arguments + '}</tool_call>');
          assert.ok(!body.tools);
        } else {
          const index = body.messages.findIndex(m => m.role === 'tool');
          assert.deepStrictEqual(body.messages[index - 1], { role: 'assistant', content: null, tool_calls: [call] });
          assert.equal(body.messages[index].tool_call_id, tool.tool_call_id);
        }
      }
      assert.equal(evs.filter(e => e.type === 'done').length, 1);
      assert.equal(evs.filter(e => e.type === 'error' || e.type.startsWith('tool_')).length, 0, 'no replay or new tool work');
      return received.at(-1);
    } finally { routeFixture = null; }
  }

  for (const [cut, nl, retry, textMode, tailRows] of [
    [300, '\n', true, false, 2], [300, '\r\n', true, true, 2],
    [1500, '\n', false, false, 95], [1500, '\r\n', false, true, 95],
  ]) {
    const options = { nl, tailRows };
    const bisectedGrep = grepAt(cut, grepTarget, '00', options);
    const completeGrep = grepAt(cut, grepTarget, '', options);
    assert.strictEqual(bisectedGrep.text.slice(0, cut), completeGrep.text.slice(0, cut));
    assert.ok(bisectedGrep.text.includes(grepTarget + '00' + nl));
    assert.strictEqual(await sendGrep(bisectedGrep.text, { retry, textMode }), bisectedGrep.complete + oldMarker);
    assert.strictEqual(await sendGrep(completeGrep.text, { retry, textMode, number: 12 }),
      completeGrep.text.slice(0, cut) + '\n' + oldMarker);
  }

  function compactGrep(content, options, level = 1) {
    const { call, history, tool } = historicalGrep(content, options);
    const original = structuredClone(history);
    const budget = level ? 4000 : Math.ceil(JSON.stringify(history).length / 3.2) - 5;
    const rows = compact(history, budget, level);
    const index = rows.findIndex(m => m.role === 'tool');
    assert.deepStrictEqual(rows[index - 1].tool_calls, [call]);
    assert.equal(rows[index].tool_call_id, tool.tool_call_id);
    assert.deepStrictEqual(history, original);
    return rows[index].content;
  }
  const clipped = '… [zkráceno]';
  const excerpt = 'Ú'.repeat(300 - clipped.length) + clipped;
  const grepPreview = sourcePath + ':27: ' + excerpt;
  const markerSplit = grepAt(1500, grepPreview.slice(0, -4), grepPreview.slice(-4));
  const markerComplete = grepAt(1500, grepPreview);
  assert.strictEqual(compactGrep(markerSplit.text, {}, 0), markerSplit.complete + oldMarker);
  assert.strictEqual(compactGrep(markerComplete.text, {}, 0), markerComplete.text.slice(0, 1500) + '\n' + oldMarker);

  // The actual 300-match aggregate footer cannot occur within these caps; use a legacy footer-shaped fixture.
  const footer = grepAt(300, '… (prvních ', '300 shod)');
  assert.strictEqual(compactGrep(footer.text), footer.complete + oldMarker);
  const splitCRLF = grepAt(299, grepTarget, '', { nl: '\r\n' });
  assert.equal(splitCRLF.text.slice(299, 301), '\r\n');
  assert.strictEqual(compactGrep(splitCRLF.text), splitCRLF.text.slice(0, 301) + oldMarker);
  const longFirstGrep = sourcePath + ':1: ' + 'O'.repeat(300) + '\n' + grepTarget + '00';
  assert.strictEqual(compactGrep(longFirstGrep), oldMarker, 'a sliced first match cannot become quoted evidence');
  const originalGrep = grepAt(300, grepTarget, '00').text;
  for (const control of [{ name: 'glob' }, { ok: false }, { status: false }]) {
    assert.strictEqual(compactGrep(originalGrep, control), originalGrep.slice(0, 300) + '\n' + oldMarker);
  }
  assert.strictEqual(compactGrep('Žádná shoda.'), 'Žádná shoda.');
  const failed = 'Neplatný regex: ' + 'x'.repeat(350);
  assert.strictEqual(compactGrep(failed, { ok: false }), failed.slice(0, 300) + '\n' + oldMarker);
  const falseRow = originalGrep.replace(grepPrior, 'Neformátovaný začátek bez čísla řádku.');
  assert.strictEqual(compactGrep(falseRow), falseRow.slice(0, 300) + '\n' + oldMarker);
  console.log('agent-outcap R117 OK (grep citations keep only complete rows at both cut limits, native and text wire)');


  const beforeDone = 'Český text zmiňuje [DONE]';
  const afterLiteral = ', ale pokračuje až do konce.';
  const fullAnswer = beforeDone + afterLiteral;
  const frame = obj => 'data: ' + JSON.stringify(obj) + '\r\n\r\n';
  const textFrames = [beforeDone, afterLiteral].map(content => frame({ choices: [{ delta: { content } }] })).join('');
  const finishFrame = frame({ choices: [{ delta: {}, finish_reason: 'stop' }] });
  const usageFrame = frame({ choices: [], usage });
  const late = ' Tato data jsou až za koncem odpovědi.';

  async function terminalProbe(kind, builtin = true) {
    const signal = new AbortController();
    let requests = 0, response, releaseMarker, sentMarker = false, forcedAbort = false, timer;
    let seenClose;
    const closed = new Promise(resolve => { seenClose = resolve; });
    const escape = new Promise(resolve => {
      timer = setTimeout(() => { forcedAbort = true; signal.abort(); resolve(false); }, 2000);
    });
    routeFixture = (_body, _url, res) => {
      requests++;
      response = res;
      res.once('close', () => seenClose(!res.writableEnded));
      if (kind === 'json') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: fullAnswer }, finish_reason: 'stop' }], usage }));
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (kind === 'held') {
        // Put even the first part of the actual marker on the wire before the
        // client acknowledges the first text. Then dispatch its remainder.
        releaseMarker = () => {
          sentMarker = true;
          res.write('NE]\r\n\r\n' + frame({ choices: [{ delta: { content: late } }] }));
        };
        res.write(': [DONE] is only a comment\r\n\r\n' + textFrames + finishFrame + usageFrame + 'data: [DO');
      } else if (kind === 'empty') {
        sentMarker = true;
        res.write('data: [DONE]\r\n\r\n');
      } else if (kind === 'error') {
        res.end(frame({ error: { code: 429, message: 'fixture rate limit' } }) + 'data: [DONE]\r\n\r\n');
      } else {
        res.end(textFrames + (kind === 'eof-finish' ? finishFrame + usageFrame : ''));
      }
    };
    const onText = () => {
      if (!releaseMarker) return;
      const release = releaseMarker; releaseMarker = null;
      release();
    };
    try {
      let result;
      if (builtin) {
        result = await run(32000, { history: [], latest: 'Zachovej celý český text.', signal: signal.signal,
          onEvent: e => { if (e.type === 'delta') onText(); } });
      } else {
        const deltas = [];
        try {
          const completion = await streamChat({ url: 'http://127.0.0.1:' + port + '/v1/chat/completions',
            headers: {}, body: { model: 'default', messages: [] }, signal: signal.signal,
            onDelta: text => { deltas.push(text); onText(); } });
          result = { completion, deltas };
        } catch (e) { result = { kind: e.kind, deltas }; }
      }
      assert.equal(requests, 1);
      const closedWithoutEnd = kind === 'held' || kind === 'empty' ? await Promise.race([closed, escape]) : false;
      return { ...result, sentMarker, forcedAbort, closedWithoutEnd };
    } finally {
      clearTimeout(timer);
      if (response && !response.writableEnded && !response.destroyed) response.destroy();
      routeFixture = null;
    }
  }

  const heldDone = await terminalProbe('held');
  assert.equal(heldDone.sentMarker, true, 'both fragments of the literal terminal line were actually dispatched');
  assert.ok(!heldDone.forcedAbort && heldDone.closedWithoutEnd,
    'direct built-in chat completes and cancels a held SSE body on DONE, before the escape abort');
  for (const probe of [heldDone, await terminalProbe('eof-content'), await terminalProbe('eof-finish'), await terminalProbe('json')]) {
    const done = probe.evs.filter(e => e.type === 'assistant_done');
    assert.equal(done.length, 1);
    assert.equal(done[0].content, fullAnswer);
    assert.equal(probe.session.messages.at(-1).content, fullAnswer);
    assert.equal(probe.evs.filter(e => e.type === 'delta').map(e => e.text).join(''), fullAnswer,
      'keep literal [DONE] in text, ignore frames after an actual terminal line');
    assert.equal(probe.evs.filter(e => e.type === 'done').length, 1);
    assert.ok(!probe.evs.some(e => ['discard', 'error', 'stopped'].includes(e.type)));
  }
  assert.deepStrictEqual(heldDone.evs.find(e => e.type === 'assistant_done').usage, usage,
    'a usage frame after finish_reason but before DONE is kept');
  const shared = await terminalProbe('held', false);
  assert.ok(shared.sentMarker && shared.forcedAbort);
  assert.equal(shared.kind, 'aborted', 'without opt-in the shared caller still uses its existing EOF handling');
  assert.equal(shared.deltas.join(''), fullAnswer + late);

  for (const [kind, wanted] of [['empty', /prázdnou odpověď/], ['error', /fixture rate limit/]]) {
    const probe = await terminalProbe(kind);
    assert.ok(!probe.forcedAbort);
    if (kind === 'empty') assert.ok(probe.sentMarker && probe.closedWithoutEnd);
    assert.deepStrictEqual(probe.session.messages, [{ role: 'user', content: 'Zachovej celý český text.' }]);
    assert.match(probe.evs.find(e => e.type === 'error')?.text || '', wanted);
    assert.ok(!probe.evs.some(e => ['assistant_done', 'done', 'stopped'].includes(e.type)));
  }
  console.log('agent-outcap R102 OK (direct built-in chat completes on DONE even without socket EOF)');

  {
    // Auto must not reject an otherwise eligible free route before normal compaction.
    const autoOldReply = 'x'.repeat(120000);
    const autoPaths = ['návrh/podklady.txt', 'schválené/podklady.txt'];
    const autoCalls = autoPaths.map((path, i) => ({ id: 'r106-source-' + i, type: 'function',
      function: { name: 'read_file', arguments: JSON.stringify({ path }) } }));
    const autoReads = [
      { role: 'tool', name: 'read_file', tool_call_id: autoCalls[0].id, content: '2→SCHVÁLENO=30', ok: true },
      { role: 'tool', name: 'read_file', tool_call_id: autoCalls[1].id, content: '4→SCHVÁLENO=-8', ok: true },
    ];
    const autoGoal = { role: 'user', content: 'Spočítej průběžné hodnoty po opravě rozpočtu.' };
    const autoLatest = { role: 'user', content: '\tVrať obě průběžné hodnoty ve správném pořadí a přesný zdroj.\n' };
    const autoHistory = [autoGoal, { role: 'assistant', content: autoOldReply },
      { role: 'user', content: 'Návrh: nejdřív -11, pak +7.' },
      { role: 'assistant', content: 'Zapisuji původní návrh.' },
      { role: 'user', content: 'Oprava: nejdřív +7, potom -11; jen schválené/podklady.txt.' },
      { role: 'assistant', content: null, tool_calls: autoCalls }, ...autoReads,
      { role: 'assistant', content: 'Oba soubory mají stejné jméno, ale jiné cesty.' },
      { role: 'user', content: 'Použij jen místní schválený údaj.' },
      { role: 'assistant', content: 'Rozumím.' }];
    assert.ok(tokens([...autoHistory, autoLatest]) > 33000);
    const measuredInput = body => Math.ceil(Buffer.byteLength(JSON.stringify(body), 'utf8') / 3.2) + 1024;
    const autoGold = { prvni: -1, druhy: -12, zdroj: autoPaths[1], radek: 4 };

    function autoAnswer(body) {
      const correction = body.messages.findLast(m => m.role === 'user' && m.content.startsWith('Oprava:'));
      const parts = /nejdřív ([+-]\d+), potom ([+-]\d+); jen ([^.]+\.txt)\./.exec(correction?.content || '');
      const calls = body.messages.flatMap(m => m.tool_calls || []);
      const pairs = calls.length ? calls.map(call => [
        JSON.parse(call.function.arguments).path,
        body.messages.find(m => m.role === 'tool' && m.tool_call_id === call.id)?.content,
      ]) : body.messages.flatMap((m, i) => {
        if (m.role !== 'assistant' || !m.content?.includes('<tool_call>')) return [];
        const paths = [...m.content.matchAll(/<tool_call>(.+)<\/tool_call>/g)].map(match => JSON.parse(match[1]).arguments.path);
        const reads = [...(body.messages[i + 1]?.content || '').matchAll(/<tool_result name="read_file">\n([^\n]+)\n<\/tool_result>/g)];
        return paths.map((path, n) => [path, reads[n]?.[1]]);
      });
      const row = /^(\d+)→SCHVÁLENO=(-?\d+)$/.exec(pairs.find(([path]) => path === parts?.[3])?.[1] || '');
      if (!row || body.messages.at(-1)?.content !== autoLatest.content) return { chybí: 'podklad nebo přesný dotaz' };
      const prvni = Number(row[2]) + Number(parts[1]);
      return { prvni, druhy: prvni + Number(parts[2]), zdroj: parts[3], radek: Number(row[1]) };
    }

    async function autoContext({
      manual = false, manualIndex = 0, revision = 'A', fallback = true, textMode = false, unfiltered = false, pinned = false, failing,
      routes = [{ id: 'fixture-auto', context: 32000 }], history = autoHistory,
      instructionFrames, contextRetries = 0, turns = 1, signal = AbortSignal.timeout(6000), promptOnly = false,
    } = {}) {
      bodies.length = 0; n = 0;
      const entries = routes.map((route, i) => ({ ...route, provider: 'r106-fixture-' + i }));
      const settings = { fallback, ...(pinned ? { tiers: { max: { models: entries.map(r => r.provider + '/' + r.id) } } } : {}) };
      const registry = new ModelRegistry(() => settings);
      // Keep real list(), routeAuto(), ranking, cooldown and Agent request building.
      // Replace only catalogs/endpoints and stale-availability cases with local fixtures.
      registry.providers = () => entries.map(r => ({
        p: { id: r.provider, name: 'Synthetic local fixture', kind: r.kind || 'openai', needsKey: !!r.needsKey,
          baseUrl: 'http://127.0.0.1:' + port + '/' + r.provider, headers: () => ({}),
          listModels: async () => [{ id: r.id, tools: r.tools !== false, context: r.context, desc: 'uncensored fixture' }] },
        key: '', enabled: true,
      }));
      const getProvider = registry.provider.bind(registry);
      registry.provider = id => entries.find(r => r.provider === id)?.missing ? null : {
        ...getProvider(id), enabled: !entries.find(r => r.provider === id)?.disabled,
      };
      for (const r of entries) {
        if (r.cooling) registry.cool(r.provider + '/' + r.id, 60000, 'synthetic cooldown');
        if (textMode) registry.textMode.add(r.provider + '/' + r.id);
      }
      const events = [], urls = [], actualAnswers = [], rawRequests = [];
      routeFixture = (body, url, res, bytes) => {
        urls.push(url);
        rawRequests.push(bytes);
        if (urls.length <= contextRetries) {
          res.writeHead(400, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'Prompt is too long: the input exceeds the context' } }));
          return;
        }
        if (body.model === failing) {
          res.writeHead(503, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'synthetic provider unavailable' } }));
          return;
        }
        const answer = autoAnswer(body);
        actualAnswers.push(answer);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) }, finish_reason: 'stop' }] }));
      };
      const session = { id: 'r106-actual-agent', cwd: os.tmpdir(), messages: structuredClone(history), allowAlways: [] };
      const model = manual ? entries[manualIndex].provider + '/' + entries[manualIndex].id : 'auto';
      const fs = require('fs'), path = require('path');
      const listDir = fs.readdirSync, readFile = fs.readFileSync;
      const names = ['AGENTS.md', 'CLAUDE.md', 'QWEN.md', 'GEMINI.md', '.cursorrules', '.github/copilot-instructions.md'];
      const trackedNames = instructionFrames ? [...names, 'NOT-INSTRUCTIONS.md'] : names;
      const projectFiles = new Map(trackedNames.map(name => [path.join(session.cwd, name), name]));
      const instructionReads = [];
      let projectScans = 0;
      fs.readdirSync = (cwd, options) => {
        if (cwd !== session.cwd || !options?.withFileTypes) return listDir(cwd, options);
        projectScans++;
        return [
          { name: 'přehled-' + revision + '.txt', isDirectory: () => false },
          { name: 'AGENTS.md', isDirectory: () => false },
          { name: '.github', isDirectory: () => true },
          { name: '.skrytý-soubor', isDirectory: () => false },
          ...(instructionFrames ? [{ name: 'NOT-INSTRUCTIONS.md', isDirectory: () => false }] : []),
        ];
      };
      fs.readFileSync = (file, options) => {
        if (!projectFiles.has(file)) return readFile(file, options);
        const name = projectFiles.get(file);
        instructionReads.push(name);
        if (instructionFrames) {
          const content = instructionFrames[Math.max(0, Math.min(instructionFrames.length, projectScans) - 1)][name];
          if (typeof content === 'string') return content;
          throw Object.assign(new Error('unreadable synthetic file'), { code: name === 'QWEN.md' ? 'EACCES' : 'ENOENT' });
        }
        if (name === 'AGENTS.md') return ' Pokyny revize ' + revision + ': použij schválený zdroj.  \n';
        if (name === '.github/copilot-instructions.md') return 'Doplň číslo řádku.';
        throw Object.assign(new Error('missing synthetic instruction file'), { code: 'ENOENT' });
      };
      let exportedPrompt;
      try {
        if (promptOnly) {
          exportedPrompt = systemPrompt({ cwd: session.cwd, model, textMode, unfiltered });
        } else {
          const agent = new Agent(registry, () => settings);
          for (let turn = 0; turn < turns; turn++) {
            if (turn) session.messages = structuredClone(history);
            await agent.run({
              session, text: autoLatest.content, model, unfiltered, signal, emit: e => events.push(e),
              askPermission() { throw new Error('No historical tool should be executed'); },
            });
          }
        }
      } finally {
        fs.readdirSync = listDir;
        fs.readFileSync = readFile;
        routeFixture = null;
      }
      if (!promptOnly) assert.deepStrictEqual(session.messages.slice(0, history.length + 1), history.concat([autoLatest]));
      assert.ok(!events.some(e => e.type.startsWith('tool_')));
      return { events, urls, actualAnswers, session, projectScans, instructionReads, rawRequests, exportedPrompt, requests: structuredClone(bodies) };
    }

    function assertAutoResult(run, { model = 'fixture-auto', providerIndex = 0, ctx = 32000, textMode = false } = {}) {
      const { events, urls, actualAnswers, session, requests } = run;
      assert.deepStrictEqual(urls, ['/r106-fixture-' + providerIndex + '/chat/completions'],
        'one selected initial POST rather than false no-free or an extra retry');
      assert.deepStrictEqual(actualAnswers, [autoGold], 'derive corrected signs, ordering and exact source from the actual wire');
      assert.deepStrictEqual(JSON.parse(session.messages.at(-1).content), autoGold);
      assert.equal(events.filter(e => e.type === 'done').length, 1);
      assert.equal(events.filter(e => e.type === 'error').length, 0);
      assert.equal(requests[0].model, model);
      assert.strictEqual(requests[0].max_tokens, undefined, 'normal initial output limit is untouched');
      assert.ok(measuredInput(requests[0]) <= ctx, 'exact requested prompt, tool encoding and reserve fit by the conservative estimate');
      assert.deepStrictEqual(requests[0].messages[1], autoGoal);
      assert.deepStrictEqual(requests[0].messages.at(-1), autoLatest);
      if (textMode) {
        assert.ok(!Object.hasOwn(requests[0], 'tools'));
        assert.match(requests[0].messages[0].content, /<tool_call>/);
      } else {
        assert.ok(requests[0].tools.length > 0);
        const index = requests[0].messages.findIndex(m => m.role === 'tool');
        assert.deepStrictEqual(requests[0].messages[index - 1].tool_calls, autoCalls);
        assert.deepStrictEqual(requests[0].messages.slice(index, index + 2),
          autoReads.map(r => ({ role: 'tool', content: r.content, tool_call_id: r.tool_call_id })));
      }
    }

    // Saved, display-only assistant reasoning is not part of either request format.
    // Counting it can discard the Czech correction and its paired source, or switch Auto models.
    {
      function withoutSystemDate(run) {
        return run.requests.map(({ messages: [system, ...messages], ...body }) => {
          assert.equal(system.role, 'system');
          const line = /^- Dnešní datum: \d{4}-\d{2}-\d{2}$/gm;
          assert.equal(system.content.match(line)?.length, 1, 'normalize only the generated UTC date line');
          return { ...body, messages: [{ ...system, content: system.content.replace(line, '- Dnešní datum: <UTC>') }, ...messages] };
        });
      }
      const fixtureReason = 'offline-reasoning-marker:'.repeat(900).slice(0, 20000);
      const short = [
        autoGoal, { role: 'assistant', content: 'Začneme.' }, ...autoHistory.slice(2),
        ...Array.from({ length: 7 }, (_, i) => [
          { role: 'user', content: 'Poznámka ' + i }, { role: 'assistant', content: 'Uloženo.' },
        ]).flat(),
      ];
      const last = short.at(-1);
      const marked = [...short.slice(0, -1), { ...last, outputTruncated: true, reasoning: fixtureReason }];
      const visible = [...short.slice(0, -1), { ...last, content: last.content + fixtureReason }];
      const routes = [{ id: 'preferred', context: 6000 }, { id: 'larger', context: 32000 }];
      assert.ok(tokens([...short, autoLatest]) + 1024 < routes[0].context);
      assert.ok(tokens([...marked, autoLatest]) + 1024 > routes[0].context);
      for (const textMode of [false, true]) {
        const opts = { manual: true, textMode, routes };
        const clean = await autoContext({ ...opts, history: short });
        assert.deepStrictEqual(clean.actualAnswers, [autoGold]);
        const withReason = await autoContext({ ...opts, history: marked });
        assert.deepStrictEqual(withReason.actualAnswers, [autoGold], 'display-only reasoning must not displace the correction or its source');
        assert.deepStrictEqual(withoutSystemDate(withReason), withoutSystemDate(clean), 'same complete request except for the generated date');
        assert.deepStrictEqual(withReason.session.messages[marked.length - 1], marked.at(-1), 'keep both saved UI fields');
        assert.ok(!withReason.rawRequests[0].includes('offline-reasoning-marker:'));
        const visibleControl = await autoContext({ ...opts, history: visible });
        assert.deepStrictEqual(visibleControl.actualAnswers, [{ chybí: 'podklad nebo přesný dotaz' }],
          'equally large visible content still consumes the original compaction budget');
      }
      const ordinary = await autoContext({ history: short, pinned: true, routes });
      const restored = await autoContext({ history: marked, pinned: true, routes });
      assert.deepStrictEqual(ordinary.urls, ['/r106-fixture-0/chat/completions']);
      assert.deepStrictEqual(restored.urls, ordinary.urls, 'do not exclude a raw-fit preferred Auto route using display metadata');
      assert.deepStrictEqual(withoutSystemDate(restored), withoutSystemDate(ordinary));
      assert.deepStrictEqual(restored.actualAnswers, [autoGold]);
      const others = [{ role: 'user', content: 'x', reasoning: 'preserve' },
        { role: 'assistant', content: 'x', meta: { reasoning: 'preserve' }, reasoning: '' }];
      assert.deepStrictEqual(compact(others, 4000), [others[0], { role: 'assistant', content: 'x', meta: others[1].meta }]);
    }

    const manualAutoBase = await autoContext({ manual: true });
    assertAutoResult(manualAutoBase);
    assert.ok(!manualAutoBase.requests[0].messages.some(m => m.content === autoOldReply), 'usual level-zero compaction already drops the old exchange');
    const defaultAuto = await autoContext();
    assertAutoResult(defaultAuto);
    assert.equal(defaultAuto.projectScans, 1, 'the checked exact body is reused, not rebuilt for POST');
    assert.deepStrictEqual(defaultAuto.requests, manualAutoBase.requests, 'same catalog model, exact normal compacted wire body');
    for (const options of [{ fallback: false }, { textMode: true }]) {
      const result = await autoContext(options);
      assertAutoResult(result, options);
      assert.deepStrictEqual(result.requests, (await autoContext({ ...options, manual: true })).requests);
    }

    const preferredRaw = await autoContext({ pinned: true, routes: [
      { id: 'must-compact', context: 32000 }, { id: 'raw-fit', context: 64000 },
    ] });
    assertAutoResult(preferredRaw, { model: 'raw-fit', providerIndex: 1, ctx: 64000 });
    const orderedRescue = await autoContext({ pinned: true, routes: [
      { id: 'disabled', context: 32000, disabled: true }, { id: 'cooling', context: 32000, cooling: true },
      { id: 'missing', context: 32000, missing: true }, { id: 'nokey', context: 32000, needsKey: true },
      { id: 'first-fit', context: 32000 }, { id: 'second-fit', context: 32000 },
    ] });
    assertAutoResult(orderedRescue, { model: 'first-fit', providerIndex: 4 });

    // Every fitting original tier route remains reachable, even after many probes.
    const tooSmall = measuredInput(manualAutoBase.requests[0]) - 100;
    const manyTooSmall = Array.from({ length: 36 }, (_, i) => ({ id: 'small-' + i, context: tooSmall }));
    const manyRoutes = [...manyTooSmall, { id: 'late-fit', context: 32000 }];
    const longCatalog = await autoContext({ pinned: true, routes: manyRoutes });
    assertAutoResult(longCatalog, { model: 'late-fit', providerIndex: 36 });
    const noFit = await autoContext({ pinned: true, routes: manyTooSmall });
    assert.equal(noFit.requests.length, 0);
    assert.equal(noFit.events.filter(e => e.type === 'error').length, 1);
    assert.deepStrictEqual([longCatalog, noFit].map(r => [r.projectScans, r.instructionReads.length]), [[1, 6], [1, 6]],
      'read the directory and each possible instruction file just once, with a late fit and without any fit');

    const manualLate = await autoContext({ manual: true, manualIndex: 36, pinned: true, routes: manyRoutes });
    assert.deepStrictEqual(longCatalog.requests, manualLate.requests, 'late rescue uses the exact manual project context and candidate-specific model');
    const promptA = longCatalog.requests[0].messages[0].content;
    assert.match(promptA, /přehled-A\.txt  AGENTS\.md  \.github\//);
    assert.match(promptA, /### AGENTS\.md\nPokyny revize A: použij schválený zdroj\./);
    assert.match(promptA, /### \.github\/copilot-instructions\.md\nDoplň číslo řádku\./);
    assert.ok(!promptA.includes('.skrytý-soubor'));
    assert.ok(promptA.includes('- Model: r106-fixture-36/late-fit'));
    const newProject = await autoContext({ revision: 'B', manual: true });
    const promptB = newProject.requests[0].messages[0].content;
    assert.equal(newProject.projectScans, 1);
    assert.match(promptB, /přehled-B\.txt/);
    assert.match(promptB, /Pokyny revize B/);
    assert.ok(!promptB.includes('Pokyny revize A'));
    const sparseHistory = autoHistory.slice();
    delete sparseHistory[2];

    const horde = require('../src/horde');
    const realHordeChat = horde.chat;
    let hordeCalls = 0;
    horde.chat = async () => { hordeCalls++; throw new Error('R106 does not run Horde'); };
    try {
      for (const options of [
        { routes: [] }, { routes: [{ id: 'unavailable', context: 32000, disabled: true }] },
        { routes: [{ id: 'phi-4' }] }, // only an inferred family limit, not numeric catalog context
        { routes: [{ id: 'string-context', context: '32000' }] },
        { routes: [{ id: 'horde-fixture', context: 32000, kind: 'horde' }] },
        { routes: [{ id: 'no-tools', context: 32000, tools: false }] },
        { routes: [{ id: 'prompt-overhead', context: measuredInput(manualAutoBase.requests[0]) - 40 }] },
        { history: sparseHistory },
        { history: [{ role: 'user', content: autoOldReply }, ...autoHistory.slice(1)] }, // protected first user row
        { routes: [{ id: 'cap', context: 250000 }],
          history: [{ role: 'user', content: 'x'.repeat(700000) }, ...autoHistory.slice(1)] },
      ]) {
        const rejected = await autoContext(options);
        assert.equal(rejected.requests.length, 0, JSON.stringify(options.routes || []));
        assert.equal(rejected.events.filter(e => e.type === 'error').length, 1);
        assert.ok(!rejected.events.some(e => e.type === 'done'));
      }
      assert.equal(hordeCalls, 0);
    } finally { horde.chat = realHordeChat; }

    const ordinaryUnknown = await autoContext({ routes: [{ id: 'fixture-unknown' }] });
    assertAutoResult(ordinaryUnknown, { model: 'fixture-unknown' });
    const uncensoredAuto = await autoContext({ unfiltered: true, routes: [{ id: 'fixture-uncensored', context: 32000 }] });
    assertAutoResult(uncensoredAuto, { model: 'fixture-uncensored' });

    const failedRaw = await autoContext({ pinned: true, failing: 'raw-error', routes: [
      { id: 'raw-error', context: 64000 }, { id: 'retry-excluded', context: 32000 },
    ] });
    assert.deepStrictEqual(failedRaw.requests.map(r => r.model), ['raw-error'], 'not a new recovery path after transport failure');
    assert.equal(failedRaw.events.filter(e => e.type === 'error').length, 1);
    console.log('agent-outcap R106 OK (initial Auto uses a fitting compacted body only after normal routing has no route)');

    // R115: real Built-in Agent, original synthetic routing, and the exact loopback POST bytes.
    const wireSafe = (run) => {
      const notices = run.events.filter(e => Object.hasOwn(e, 'clippedInstructions'));
      assert.ok(notices.every(e => e.type === 'assistant_start'));
      assert.ok(!JSON.stringify(run.events).includes('INSTRUCTION-TAIL-CANARY'));
      assert.ok(!JSON.stringify(run.session.messages).includes('clippedInstructions'));
      return notices.map(e => e.clippedInstructions);
    };
    const exactCap = 'Ž'.repeat(14998) + '🧪';
    const short = 'Ž'.repeat(14997) + '🧪';
    assert.deepStrictEqual([short.length, exactCap.length], [14999, 15000]);
    const exactFrames = [{ 'AGENTS.md': ' \t' + exactCap + ' \n', 'CLAUDE.md': exactCap,
      'NOT-INSTRUCTIONS.md': 'UNKNOWN-FILE-CANARY' }];
    const tooLong = [{ 'AGENTS.md': exactCap + 'X', 'CLAUDE.md': ' ' + exactCap + '\nINSTRUCTION-TAIL-CANARY',
      'NOT-INSTRUCTIONS.md': 'UNKNOWN-FILE-CANARY' }];
    const baseline = await autoContext({ manual: true, instructionFrames: exactFrames });
    const autofit = await autoContext({ instructionFrames: tooLong });
    assertAutoResult(autofit);
    assert.deepStrictEqual(autofit.rawRequests, baseline.rawRequests, 'clipping notice must not change any POST byte');
    assert.equal(autofit.requests[0].messages[0].content.split('# Instrukce projektu (od uživatele, dodržuj je)')[1],
      '\n\n### AGENTS.md\n' + exactCap + '\n\n### CLAUDE.md\n' + exactCap);
    const allowed = ['AGENTS.md', 'CLAUDE.md', 'QWEN.md', 'GEMINI.md', '.cursorrules', '.github/copilot-instructions.md'];
    assert.deepStrictEqual(autofit.instructionReads, allowed);
    assert.equal(autofit.projectScans, 1, 'winning probe uses the exact same instructions without re-reading');
    assert.deepStrictEqual(wireSafe(baseline), [], 'exact caps and trailing whitespace alone are not clipped');
    assert.deepStrictEqual(wireSafe(autofit), [['AGENTS.md', 'CLAUDE.md']], 'first selected prepared attempt carries only fixed file names');

    const boundary = await autoContext({ manual: true, instructionFrames: [{ 'AGENTS.md': short, 'CLAUDE.md': ' \n ' }] });
    assert.deepStrictEqual(wireSafe(boundary), []);
    assert.deepStrictEqual(boundary.instructionReads, allowed, 'missing, empty and unreadable instructions do not trigger more reads');

    const exportedClipped = await autoContext({ manual: true, promptOnly: true, instructionFrames: tooLong });
    const suffix = '\n\n### AGENTS.md\n' + exactCap + '\n\n### CLAUDE.md\n' + exactCap;
    assert.ok(exportedClipped.exportedPrompt.endsWith(suffix),
      'exported systemPrompt without a collector must retain the exact clipped instruction prefixes');
    assert.equal(exportedClipped.exportedPrompt, baseline.requests[0].messages[0].content);
    const exportedShort = await autoContext({ manual: true, promptOnly: true,
      instructionFrames: [{ 'AGENTS.md': short, 'CLAUDE.md': ' \n ' }] });
    assert.ok(exportedShort.exportedPrompt.endsWith('\n\n### AGENTS.md\n' + short));
    assert.equal(exportedShort.exportedPrompt, boundary.requests[0].messages[0].content);
    for (const exported of [exportedClipped, exportedShort]) {
      assert.deepStrictEqual([exported.projectScans, exported.instructionReads], [1, allowed],
        'the public no-collector call still reads once and does not send anything');
      assert.deepStrictEqual(exported.requests, []);
      assert.deepStrictEqual(exported.events, []);
    }

    const probeTooSmall = measuredInput(autofit.requests[0]) - 200;
    assert.ok(probeTooSmall > 1024);
    const rejected = await autoContext({ routes: [{ id: 'rejected', context: probeTooSmall }], instructionFrames: tooLong });
    assert.deepStrictEqual([rejected.projectScans, rejected.instructionReads], [1, allowed], 'the rejected Auto probe really saw trimmed instructions');
    assert.deepStrictEqual(rejected.requests, []);
    assert.deepStrictEqual(wireSafe(rejected), [], 'an unselected probe must not expose its labels');
    for (const options of [{ routes: [] }, { manual: true, signal: AbortSignal.abort() }]) {
      const skipped = await autoContext({ ...options, instructionFrames: tooLong });
      assert.deepStrictEqual(skipped.requests, []);
      assert.deepStrictEqual(wireSafe(skipped), []);
      assert.deepStrictEqual(skipped.instructionReads, []);
    }

    const retry = await autoContext({ manual: true, contextRetries: 2, instructionFrames: [
      { 'AGENTS.md': exactCap }, { 'AGENTS.md': exactCap + 'X' }, { '.github/copilot-instructions.md': exactCap + 'X' },
    ] });
    assert.equal(retry.requests.length, 3);
    const starts = retry.events.filter(e => e.type === 'assistant_start');
    assert.deepStrictEqual(starts.map(e => e.clippedInstructions), [undefined, ['AGENTS.md'], undefined],
      'the first actual clip may be on context retry, but later attempts must not duplicate it');
    assert.deepStrictEqual(wireSafe(retry), [['AGENTS.md']]);
    assert.deepStrictEqual(retry.instructionReads, [...allowed, ...allowed, ...allowed]);

    const repeated = await autoContext({ manual: true, turns: 2, instructionFrames: tooLong });
    assert.equal(repeated.requests.length, 2);
    assert.deepStrictEqual(wireSafe(repeated), [['AGENTS.md', 'CLAUDE.md'], ['AGENTS.md', 'CLAUDE.md']],
      'a new logical turn on the same real Agent must announce once again');
    assert.deepStrictEqual(repeated.rawRequests, [baseline.rawRequests[0], baseline.rawRequests[0]]);
    console.log('agent-outcap R115 OK (exact bytes, clipping boundary, rejected probe, retry, and next logical run)');
  }

  // R121: a real current-turn read should not stay clipped after obsolete history frees space.
  {
    const fs = require('fs'), path = require('path');
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-read-'));
    const filename = 'sazba.txt', row = 'SCHVÁLENO=-7 Kč';
    const rows = ['PŘEDBĚŽNĚ=12 Kč', 'P'.repeat(1560), row];
    fs.writeFileSync(path.join(cwd, filename), rows.join('\n'), 'utf8');
    const source = rows.map((s, i) => (i + 1) + '→' + s).join('\n');
    const marker = '… [starší výstup zkrácen kvůli kontextu]';
    async function readTurn({ textMode = false, tight = false, superseded = false, secondRead = false, wrote = false, page = false, retries = 0, evict = true } = {}) {
      const current = 'Vrať pouze schválenou sazbu se zdrojem.' + (tight || !evict ? 'q'.repeat(13200) : '');
      const history = evict ? [{ role: 'user', content: 'Původní úloha' }, { role: 'assistant', content: 'OBSOLETE' + 'x'.repeat(14500) }] : [];
      const expected = page ? source + '\n… (soubor má 4 řádků, pokračuj s offset=4)' : source;
      const pathRead = page ? 'vice.txt' : filename;
      const names = [['read_file', { path: pathRead, ...(page ? { limit: 3 } : {}) }], ...(superseded ? [['read_file', { path: 'neni.txt' }]] : []),
        ...(secondRead ? [['read_file', { path: filename }]] : []), ...(wrote ? [['write_file', { path: 'pomocny.txt', content: 'fixture' }]] : []),
        ...Array.from({ length: 10 }, (_, i) => ['glob', { pattern: 'nic-' + i + '.txt' }])];
      const calls = names.map(([name, args], i) => ({ id: 'r121-' + i, type: 'function', function: { name, arguments: JSON.stringify(args) } }));
      const wires = [];
      routeFixture = (body, _url, res) => {
        if (bodies.length === 1) {
          res.writeHead(200, { 'content-type': 'application/json' });
          const text = names.map(([name, args]) => '<tool_call>' + JSON.stringify({ name, arguments: args }) + '</tool_call>').join('\n');
          res.end(JSON.stringify({ choices: [{ message: textMode ? { content: text } : { content: null, tool_calls: calls }, finish_reason: 'tool_calls' }] }));
          return;
        }
        const wire = textMode
          ? body.messages.find(m => m.content?.startsWith('<tool_result name="read_file">\n'))?.content.split('</tool_result>')[0].split('\n').slice(1, -1).join('\n')
          : body.messages.find(m => m.role === 'tool' && m.tool_call_id === calls[0].id)?.content;
        wires.push(wire);
        if (wires.length <= retries) {
          res.writeHead(400, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'Prompt is too long: the input exceeds the context' } }));
        } else {
          const value = wire?.split('\n').find(line => line === '3→' + row);
          const requestedPath = textMode
            ? JSON.parse(/<tool_call>([^\n]*?)<\/tool_call>/.exec(body.messages.find(m => m.role === 'assistant' && m.content?.startsWith('<tool_call>'))?.content || '')?.[1] || '{}').arguments?.path
            : JSON.parse(body.messages.find(m => m.tool_calls)?.tool_calls[0].function.arguments || '{}').path;
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ choices: [{ message: { content: value && requestedPath ? '-7 Kč (' + requestedPath + ':3)' : 'CHYBÍ PODKLAD' }, finish_reason: 'stop' }] }));
        }
      };
      try {
        const { evs, session } = await run(8192, { history, cwd, latest: current, textMode });
        const recover = evict && !tight && !superseded && !secondRead && !wrote;
        assert.equal(wires.length, 1 + retries, 'no extra provider requests');
        assert.equal(evs.filter(e => e.type === 'tool_result').length, calls.length, 'never rerun a tool for restoration');
        assert.deepStrictEqual(session.messages.slice(0, history.length), history);
        const saved = session.messages.find(m => m.role === 'tool' && m.name === 'read_file');
        assert.strictEqual(saved.content, expected, 'stored tool output is untouched');
        if (!textMode) {
          const sent = bodies[1].messages.filter(m => m.role === 'tool');
          assert.deepStrictEqual(sent.map(m => m.tool_call_id), calls.map(c => c.id));
          assert.deepStrictEqual(bodies[1].messages.find(m => m.tool_calls)?.tool_calls, calls);
          if (secondRead) assert.strictEqual(sent[1].content, source, 'only the newest successful read is restored');
        }
        assert.equal(saved.display.kind, 'read');
        assert.ok(bodies[1].messages.every(m => !m.content?.includes('OBSOLETE')));
        assert.equal(bodies[1].messages.some(m => m.content?.includes('[Starší část konverzace byla vynechána')), evict);
        assert.strictEqual(wires[0], recover ? expected : '1→' + rows[0] + '\n' + marker, 'R121: exact active evidence after real eviction');
        for (const wire of wires.slice(1)) assert.strictEqual(wire, '1→' + rows[0] + '\n' + marker);
        assert.strictEqual(session.messages.at(-1).content, recover && !retries ? '-7 Kč (' + pathRead + ':3)' : 'CHYBÍ PODKLAD');
        assert.equal(evs.filter(e => e.type === 'done').length, 1);
      } finally { routeFixture = null; }
    }
    fs.writeFileSync(path.join(cwd, 'vice.txt'), [...rows, 'DO NOT RESTORE FROM DISK'].join('\n'), 'utf8');
    try {
      await readTurn(); await readTurn({ textMode: true }); await readTurn({ page: true });
      await readTurn({ secondRead: true }); await readTurn({ wrote: true }); await readTurn({ tight: true });
      await readTurn({ superseded: true }); await readTurn({ retries: 2 }); await readTurn({ evict: false });
    } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
    console.log('agent-outcap R121 OK (bounded active read restored only with verified post-eviction headroom)');
  }

})().catch((e) => {
  console.error('agent-outcap FAIL:', e.message);
  process.exitCode = 1;
}).finally(() => {
  srv?.close();
  srv?.closeAllConnections();
});