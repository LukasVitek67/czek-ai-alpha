'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const renderer = read('src/renderer/app.js');
const html = read('src/renderer/index.html');
const match = /\/\/ Local Qwen readiness \(manual only\)\r?\n([\s\S]*?)\r?\n\/\/ End local Qwen readiness/.exec(renderer);
assert.ok(match && /id="localQwenCheck"/.test(html), 'settings offers a manual Local Qwen 4 check');
const setupHelp = /<details id="localQwenSetup"[^>]*>([\s\S]*?)<\/details>/.exec(html);
assert.ok(setupHelp, 'local setup help is available before a connection');
assert.doesNotMatch(setupHelp[1], /<(?:a|form|button|input|textarea|script)\b|\son[a-z]+=|data-i18n-html/i,
  'setup help provides no actions, prompt inputs or executable markup');
const smokeKeys = ['Intro', 'First', 'Next', 'Second', 'Expected'].map((suffix) => 'localQwen.setupSmoke' + suffix);
assert.deepEqual([...setupHelp[1].matchAll(/\bdata-i18n="(localQwen\.setupSmoke\w+)"/g)].map((hit) => hit[1]), smokeKeys,
  'the two prompts and the expectation appear in order inside the existing passive setup help');
const i18n = require('../src/i18n');
for (const lang of ['cs', 'en']) {
  i18n.setLang(lang);
  const marker = 'RÉVA-27';
  const copy = smokeKeys.map((key) => i18n.t(key));
  assert.ok(copy.every((text, i) => text && text !== smokeKeys[i]), 'all smoke instructions are translated');
  assert.deepEqual(copy.map((text) => text.split(marker).length - 1), [0, 1, 0, 0, 1],
    'only the first prompt and the expected result contain the test code');
  const id = 'qwen4-35b-a3b-ud-q4_k_xl';
  const found = i18n.t('localQwen.found', { model: id });
  assert.equal(found.split(id).length - 1, 1, 'the real catalog translation preserves the selected ID');
  assert.doesNotMatch(found, /\{model\}/);
  assert.match(found, lang === 'cs' ? /Katalog nepotvrzuje/ : /catalog match does not confirm/i);
}
i18n.setLang('cs');
assert.ok(html.includes('src="../localQwenPresets.js"') &&
  html.indexOf('src="../localQwenPresets.js"') < html.indexOf('src="app.js"'), 'shared presets load before the card');
// Manual portable benchmark (no IPC, model or chat).
{
  const area = /<details id="qbench">([\s\S]*?)<\/details>/.exec(html);
  assert.ok(area, 'portable benchmark is available collapsed, independently of local chat');
  assert.ok(!setupHelp[1].includes('qbench') && html.indexOf('<details id="qbench">') > html.indexOf('id="localQwenContextText"'));
  assert.ok(html.includes('src="../localQwenBenchmark.js"') && html.indexOf('src="../localQwenBenchmark.js"') < html.indexOf('src="app.js"'));
  const api = require('../src/localQwenBenchmark');
  const nodes = {}, handlers = {};
  for (const id of ['case','p1','p2','answer','grade','none','status']) {
    assert.ok(area[1].includes('id="qbench-' + id + '"'));
    nodes[id] = { value:'', textContent:'', dataset:{}, addEventListener(type, cb) { handlers[id + ':' + type] = cb; } };
  }
  for (const id of ['p1','p2','answer']) {
    const tag = new RegExp('<textarea id="qbench-' + id + '"[^>]*>').exec(area[1])[0];
    assert.equal(/\breadonly\b/.test(tag), id !== 'answer');
    assert.doesNotMatch(tag, /maxlength/);
    assert.ok(area[1].includes('for="qbench-' + id + '"'));
  }
  for (const lang of ['en','cs']) {
    i18n.setLang(lang);
    for (const [,key] of area[1].matchAll(/data-i18n="([^"]+)"/g)) assert.notEqual(i18n.t(key), key);
  }
  for (const id of ['grade','none']) assert.match(area[1], new RegExp('<button id="qbench-' + id + '" type="button"'));
  const block = /\/\/ Manual offline benchmark\n([\s\S]*?)\n\/\/ End manual offline benchmark/.exec(renderer.replace(/\r\n/g,'\n'));
  assert.ok(block);
  let grades = 0;
  vm.runInNewContext(block[1], { TextEncoder, t:k=>{assert.notEqual(i18n.t(k),k);return i18n.t(k);},
    window:{CzekLocalQwenBenchmark:{...api,grade:s=>{grades++; return api.grade(s);}}},
    $:sel=>{assert.match(sel,/^#qbench-/);const n=nodes[sel.slice(8)];assert.ok(n,sel);return n;}
  });
  assert.equal(nodes.case.textContent,api.caseId);
  assert.deepEqual([nodes.p1.value,nodes.p2.value],api.prompts);
  const input=v=>{nodes.answer.value=v;handlers['answer:input']();assert.equal(nodes.status.textContent,'');};
  const verdict=k=>assert.equal(nodes.status.textContent,i18n.t('qbench.'+k));
  assert.equal(grades,0); handlers['none:click']();verdict('unscored');assert.equal(grades,0);
  const score=(v,k)=>{input(v);handlers['grade:click']();verdict(k);assert.equal(nodes.answer.value,v);};
  const good='{"predat":{"id":"D","revize":"D2","osoba":"Adam"},"nepredat":{"A":"ZRUSENO","B":"MIMO_INTERVAL","C":"BEZ_OPRAVNENI"}}';
  const exact='\uFEFF'+good+' '.repeat(16384-3-good.length);
  score(exact,'correct');score(exact+' ','size');score('\uFEFF\uFEFF'+good,'wrong');
  score('😀'.repeat(4096),'wrong');score('😀'.repeat(4096)+'a','size');
  score('\uD800','invalid');score('\uDC00','invalid');score('\uFEFF\t ','empty');
  score('<b>bad</b>','wrong');assert.equal(grades,4);handlers['none:click']();verdict('unscored');
  assert.equal(grades,4);assert.deepEqual([nodes.p1.value,nodes.p2.value],api.prompts);
}

const setupPresets = read('src/localQwenPresets.js');
assert.match(read('src/preload.js'), /checkLocalQwen: \(runtime\) => ipcRenderer\.invoke\('local-qwen:check', runtime\)/);
assert.match(read('src/preload.js'), /askLocalQwen: \(id, runtime, model, prompt, history, longReply\) => ipcRenderer\.invoke\('local-qwen:ask', id, runtime, model, prompt, history, longReply\)/);
assert.match(html, /id="localQwenNewChat"/, 'settings exposes explicit chat reset');
assert.match(html, /id="localQwenContextDetails"/, 'retained context can be inspected');
assert.match(html, /<button id="localQwenSendLong" type="button"[^>]*aria-describedby="localQwenSendLongHint" disabled>/,
  'long send is explicit, described and not a form submit');
const ipc = /function fromLocalQwenFrame\(e\) \{[\s\S]*?(?=\r?\n\r?\nipcMain\.handle\('settings:set')/.exec(read('src/main.js'));
assert.ok(ipc, 'main exposes the bounded check');
const { checkLocalQwen, askLocalQwen } = require('../src/localQwen');

async function controls(bridge) {
  const selector = { value: 'strata' };
  const button = { disabled: false };
  const status = { textContent: '' };
  const prompt = { value: '' }, send = {}, sendLong = {}, cancel = {}, answer = {}, answerState = {};
  const newChat = {}, context = {}, details = {}, contextState = {};
  const setupAddress = {}, setupEndpoint = {}, setupModel = {}, setupIds = {}, setupTiming = {};
  const elapsed = { hidden: true, textContent: '' };
  let now = 100, nextTimer = 0;
  const intervals = new Map();
  const advance = (ms) => {
    now += ms;
    for (const tick of [...intervals.values()]) tick();
  };
  const pending = new Map(), calls = [], asks = [], cancelled = [];
  const nodes = {
    '#localQwenRuntime': selector, '#localQwenCheck': button, '#localQwenResult': status,
    '#localQwenPrompt': prompt, '#localQwenSend': send, '#localQwenSendLong': sendLong, '#localQwenCancel': cancel,
    '#localQwenAnswer': answer, '#localQwenAnswerState': answerState,
    '#localQwenNewChat': newChat, '#localQwenContextText': context,
    '#localQwenContextDetails': details, '#localQwenContextState': contextState,
    '#localQwenSetupAddress': setupAddress, '#localQwenSetupEndpoint': setupEndpoint,
    '#localQwenSetupModel': setupModel, '#localQwenSetupIds': setupIds, '#localQwenSetupTiming': setupTiming,
    '#localQwenElapsed': elapsed,
  };
  const ctx = {
    $: (q) => nodes[q],
    t: (key, vars) => ['localQwen.missing', 'localQwen.llamaCppMissing'].includes(key)
      ? i18n.t(key, vars) : key + (vars?.model ? ':' + vars.model : vars ? ':' + vars.seconds + '/' + vars.limit : ''),
    URL,
    performance: { now: () => now },
    setInterval: (tick, period) => {
      assert.equal(period, 1000);
      intervals.set(++nextTimer, tick);
      return nextTimer;
    },
    clearInterval: (id) => intervals.delete(id),
    resetLocalQwenCard: () => { throw new Error('test must use the real reset'); },
    crypto: { randomUUID: () => 'id-' + asks.length },
    TextEncoder,
    window: { api: {
      checkLocalQwen: (id) => {
        calls.push(id);
        return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
      },
      askLocalQwen: (...args) => new Promise(resolve => asks.push({ args: JSON.parse(JSON.stringify(args)), resolve })),
      cancelLocalQwen: async (id) => { cancelled.push(id); },
    } },
  };
  if (bridge) {
    ctx.window.api = bridge;
    let nonce = 0;
    ctx.crypto.randomUUID = () => 'reservation-' + ++nonce;
  }
  vm.runInNewContext(setupPresets, ctx);
  vm.runInNewContext(match[1], ctx);
  if (bridge) return {
    check: () => button.onclick(),
    send: async (text) => {
      prompt.value = text;
      prompt.oninput();
      assert.equal(send.disabled, false, 'each benchmark turn is explicitly enabled by the renderer');
      await send.onclick();
      return { state: answerState.textContent, text: answer.textContent };
    },
  };
  assert.deepEqual(calls, [], 'loading settings never checks a runtime');
  assert.equal(setupTiming.textContent, '90 s');
  assert.equal(setupEndpoint.textContent, 'http://127.0.0.1:8080/v1');
  assert.equal(setupIds.textContent, 'qwen4-35b-a3b, qwen4-35b-a3b-gsq-rco-iq3_xxs, qwen4-35b-a3b-ud-q4_k_xl');
  selector.value = 'llamacpp'; selector.onchange();
  assert.equal(setupEndpoint.textContent, 'http://127.0.0.1:9931/v1');
  assert.equal(setupIds.textContent, 'qwen4-35b-a3b');
  selector.value = 'https://other.invalid'; selector.onchange();
  assert.equal(setupAddress.hidden, true);
  assert.equal(setupModel.hidden, true);
  assert.equal(setupEndpoint.textContent, '');
  assert.equal(setupIds.textContent, '');
  selector.value = 'strata'; selector.onchange();
  assert.equal(setupAddress.hidden, false);
  assert.equal(setupModel.hidden, false);
  assert.deepEqual([calls.length, asks.length, cancelled.length], [0, 0, 0], 'setup never talks to a runtime');
  prompt.value = 'cannot send before checking'; prompt.oninput();
  assert.equal(send.disabled, true);
  await send.onclick();
  assert.deepEqual(asks, []);
  const first = button.onclick();
  assert.equal(button.disabled, true);
  assert.equal(status.textContent, 'localQwen.checking');
  selector.value = 'ollama';
  selector.onchange();
  assert.deepEqual(calls, ['strata'], 'changing backend is not authorization to send a request');
  assert.equal(setupEndpoint.textContent, 'http://127.0.0.1:11434/v1');
  assert.equal(setupIds.textContent, 'qwen4:35b-a3b');
  assert.equal(status.textContent, '');
  const second = button.onclick();
  pending.get('strata').resolve({ state: 'catalog-match', model: 'qwen4-35b-a3b' });
  await first;
  assert.equal(status.textContent, 'localQwen.checking', 'late result cannot overwrite another backend');
  assert.equal(button.disabled, true);
  pending.get('ollama').resolve({ state: 'catalog-match', model: 'qwen4:35b-a3b' });
  await second;
  assert.deepEqual(calls, ['strata', 'ollama']);
  assert.equal(status.textContent, 'localQwen.found:qwen4:35b-a3b');
  assert.equal(button.disabled, false);
  assert.equal(send.disabled, true, 'checking a model never sends text');

  prompt.value = '  Jak se máš? 🧪 '; prompt.oninput();
  const a = send.onclick();
  assert.deepEqual(asks[0].args, ['id-0', 'ollama', 'qwen4:35b-a3b', '  Jak se máš? 🧪 ', []]);
  assert.equal(send.disabled, true);
  assert.equal(cancel.disabled, false);
  assert.equal(elapsed.hidden, false, 'a pending local request shows elapsed time');
  assert.equal(elapsed.textContent, 'localQwen.elapsed:0/90');
  assert.equal(intervals.size, 1);
  const oldTick = [...intervals.values()][0];
  const requests = calls.length + asks.length;
  advance(3200);
  assert.equal(elapsed.textContent, 'localQwen.elapsed:3/90', 'uses elapsed clock, not the number of ticks');
  assert.equal(answerState.textContent, 'localQwen.waiting', 'the live status is not rewritten each tick');
  assert.equal(calls.length + asks.length, requests, 'elapsed time is only UI status, never a request');
  selector.value = 'strata'; selector.onchange();
  assert.equal(elapsed.hidden, true);
  assert.equal(intervals.size, 0);
  selector.value = 'ollama'; selector.onchange();
  assert.deepEqual(cancelled, ['id-0'], 'leaving the runtime cancels once even if we switch back');
  assert.equal(prompt.value, '');
  const recheck = button.onclick();
  pending.get('ollama').resolve({ state: 'catalog-match', model: 'qwen4:35b-a3b' });
  await recheck;
  prompt.value = 'Nová otázka.'; prompt.oninput();
  const b = send.onclick();
  assert.equal(elapsed.textContent, 'localQwen.elapsed:0/90');
  assert.equal(intervals.size, 1);
  now += 2000;
  oldTick();
  assert.equal(elapsed.textContent, 'localQwen.elapsed:0/90', 'queued stale tick cannot update its replacement');
  advance(0);
  assert.equal(elapsed.textContent, 'localQwen.elapsed:2/90');
  asks[0].resolve({ state: 'answer', text: 'STALE' });
  await a;
  assert.equal(answer.textContent, '');
  assert.equal(answerState.textContent, 'localQwen.waiting');
  assert.equal(send.disabled, true, 'stale completion cannot clear the new send');
  assert.equal(intervals.size, 1);
  cancel.onclick();
  assert.equal(elapsed.hidden, true);
  assert.equal(elapsed.textContent, '');
  assert.equal(intervals.size, 0);
  assert.deepEqual(cancelled, ['id-0', 'id-1']);
  assert.equal(answerState.textContent, 'localQwen.cancelled');
  asks[1].resolve({ state: 'answer', text: 'also stale' });
  await b;
  assert.equal(answer.textContent, '');
  assert.equal(answerState.textContent, 'localQwen.cancelled');
  const c = send.onclick();
  advance(93000);
  assert.equal(elapsed.textContent, 'localQwen.elapsed:90/90');
  assert.equal(answerState.textContent, 'localQwen.waiting', 'elapsed limit never invents a backend result or cancels an active request');
  assert.equal(cancel.disabled, false);
  assert.deepEqual(cancelled, ['id-0', 'id-1']);
  asks[2].resolve({ state: 'length', text: '<img> je jen text' });
  await c;
  assert.equal(elapsed.hidden, true);
  assert.equal(intervals.size, 0);
  assert.equal(answer.textContent, '<img> je jen text');
  assert.equal(answerState.textContent, 'localQwen.partial');
  const issue = (text) => {
    prompt.value = text;
    prompt.oninput();
    const done = send.onclick();
    return { ask: asks.at(-1), done };
  };
  const finish = async (text, reply, expected) => {
    const current = issue(text);
    assert.deepEqual(current.ask.args.slice(3), [text, expected]);
    current.ask.resolve(reply);
    await current.done;
  };
  const pair = { user: 'Kód je réva-7.', assistant: 'Beru: réva-7.' };
  await finish(pair.user, { state: 'answer', text: pair.assistant }, []);
  assert.equal(prompt.value, '', 'completed input is already visible in temporary context');
  assert.equal(details.hidden, false);
  assert.match(context.textContent, /Kód je réva-7\.[\s\S]*Beru: réva-7\./);
  assert.ok(!context.textContent.includes('<img> je jen text'), 'partial answer never enters the memory');

  const followup = { user: 'Jaký je kód?', assistant: 'réva-7' };
  const held = issue('Zrušený dotaz');
  assert.deepEqual(held.ask.args[4], [pair]);
  cancel.onclick();
  await finish(followup.user, { state: 'answer', text: followup.assistant }, [pair]);
  held.ask.resolve({ state: 'answer', text: 'STALE HISTORY' });
  await held.done;
  assert.equal(answer.textContent, 'réva-7');
  assert.ok(!context.textContent.includes('STALE HISTORY'));
  await finish('Neúplný dotaz', { state: 'length', text: 'NEÚPLNÉ', contextTrimmed: true }, [pair, followup]);
  assert.equal(contextState.textContent, 'localQwen.contextTrimmed');
  const beforeLimit = [calls.length, asks.length];
  const savedContext = context.textContent;
  const retryPrompt = 'Tento dotaz můžu zjednodušit.';
  await finish(retryPrompt, { state: 'output-limit', text: 'MUST NOT BE DISPLAYED' }, [pair, followup]);
  assert.equal(answerState.textContent, 'localQwen.outputLimit');
  assert.equal(answer.textContent, '', 'the limit state must not expose any text');
  assert.equal(context.textContent, savedContext, 'only completed exchanges remain in context');
  assert.equal(prompt.value, retryPrompt, 'keep the original draft for a simpler retry');
  assert.deepEqual([prompt.disabled, send.disabled, cancel.disabled], [false, false, true]);
  assert.equal(elapsed.hidden, true);
  assert.equal(intervals.size, 0);
  assert.deepEqual([calls.length, asks.length], [beforeLimit[0], beforeLimit[1] + 1], 'no retry or catalog request on limit');
  await finish('Nedokončený dotaz', { state: 'invalid-answer' }, [pair, followup]);
  assert.ok(!context.textContent.includes('NEÚPLNÉ'));

  const same = button.onclick();
  assert.equal(send.disabled, true);
  const sameDraft = '\t Nový koncept při kontrole stejného modelu. 🧪\n';
  prompt.value = sameDraft; prompt.oninput();
  pending.get('ollama').resolve({ state: 'catalog-match', model: 'qwen4:35b-a3b' });
  await same;
  assert.equal(prompt.value, sameDraft);
  assert.equal(context.textContent, savedContext, 'same exact ID keeps both new typing and prior conversation');
  const thirdPair = { user: 'Třetí otázka', assistant: 'Třetí odpověď' };
  const fourthPair = { user: 'Čtvrtá otázka', assistant: 'Čtvrtá odpověď' };
  await finish(thirdPair.user, { state: 'answer', text: thirdPair.assistant }, [pair, followup]);
  await finish(fourthPair.user, { state: 'answer', text: fourthPair.assistant }, [pair, followup, thirdPair]);
  assert.equal(contextState.textContent, 'localQwen.contextTrimmed');
  assert.ok(!context.textContent.includes(pair.user), 'fourth completed exchange evicts the oldest');
  const gone = issue('Před resetem');
  assert.deepEqual(gone.ask.args[4], [followup, thirdPair, fourthPair]);
  details.open = true;
  newChat.onclick();
  assert.equal(details.open, false);
  assert.equal(context.textContent, '');
  assert.equal(contextState.textContent, '');
  assert.equal(details.hidden, true);
  assert.equal(prompt.value, '');
  await finish('Po resetu', { state: 'answer', text: 'Čistý chat' }, []);
  gone.ask.resolve({ state: 'answer', text: 'RESET STALE' });
  await gone.done;
  assert.equal(answer.textContent, 'Čistý chat');
  assert.ok(!context.textContent.includes('RESET STALE'));
  assert.ok(cancelled.includes(gone.ask.args[0]));

  selector.value = 'strata'; selector.onchange();
  const canonical = 'qwen4-35b-a3b', alternate = 'qwen4-35b-a3b-gsq-rco-iq3_xxs';
  const checkStrata = button.onclick();
  pending.get('strata').resolve({ state: 'catalog-match', model: canonical });
  await checkStrata;
  await finish('A', { state: 'answer', text: 'STARÝ MODEL' }, []);
  prompt.value = 'Nedotčený koncept původního modelu.';
  prompt.oninput();
  const changeID = button.onclick();
  pending.get('strata').resolve({ state: 'catalog-match', model: alternate });
  await changeID;
  assert.equal(context.textContent, '', 'different exact ID invalidates memory even on the same runtime');
  assert.equal(prompt.value, '', 'the old draft still clears if the user did not touch it during the check');


  // The old model's conversation may expire, but keystrokes during the catalog check belong to the user.
  const editLocalDraft = (value) => { prompt.value = value; prompt.oninput(); };
  const resetToCanonical = button.onclick();
  pending.get('strata').resolve({ state: 'catalog-match', model: canonical });
  await resetToCanonical;
  const exactNewDraft = '\t  Příliš žluťoučký kůň 🧪\n\tDruhý řádek.  \n\n';
  const equalDraft = '\t Stejný text po editaci 🧪 \n';
  for (const [label, nextModel, before, edits, after] of [
    ['fresh pending edit', alternate, 'Dřívější koncept.', [exactNewDraft], exactNewDraft],
    ['equal-text ABA pending edit', canonical, equalDraft, ['Dočasně přepsaný text.', equalDraft], equalDraft],
    ['typed then erased pending edit', alternate, 'Předchozí koncept.', ['Rozepsáno.', ''], ''],
  ]) {
    await finish('Historie starého modelu', { state: 'answer', text: 'Pouze původní relace.' }, []);
    assert.match(context.textContent, /Pouze původní relace/);
    editLocalDraft(before);
    const beforeCalls = calls.length, beforeAsks = asks.length, beforeCancels = cancelled.length;
    const refreshing = button.onclick();
    assert.equal(prompt.disabled, false, 'manual checking leaves the composer editable');
    assert.deepEqual([send.disabled, sendLong.disabled], [true, true]);
    for (const draft of edits) editLocalDraft(draft);
    await send.onclick();
    await sendLong.onclick();
    assert.equal(asks.length, beforeAsks);
    pending.get('strata').resolve({ state: 'catalog-match', model: nextModel });
    await refreshing;
    assert.equal(prompt.value, after, label);
    assert.equal(context.textContent, '', 'new model never inherits the old model’s history');
    assert.equal(contextState.textContent, '');
    assert.equal(details.hidden, true);
    assert.equal(status.textContent, 'localQwen.found:' + nextModel);
    assert.deepEqual([calls.length, asks.length, cancelled.length], [beforeCalls + 1, beforeAsks, beforeCancels],
      'checking never automatically sends or cancels anything');
    assert.deepEqual([send.disabled, sendLong.disabled], after ? [false, false] : [true, true]);
    if (after) {
      // Use the existing composer directly: reassigning the draft here would mask the loss.
      const nextTurn = send.onclick();
      assert.deepEqual(asks.at(-1).args.slice(1), ['strata', nextModel, after, []]);
      asks.at(-1).resolve({ state: 'answer', text: 'Jen nová relace.' });
      await nextTurn;
      assert.equal(prompt.value, '', 'a successful send still clears its submitted draft');
      newChat.onclick();
    } else {
      await send.onclick(); await sendLong.onclick();
      assert.equal(asks.length, beforeAsks);
    }
  }
  const staleChangedID = button.onclick();
  const staleStrataReply = pending.get('strata');
  selector.value = 'ollama'; selector.onchange();
  const otherRuntimeDraft = '\t Rozepisuju dotaz pro jiný server. 🧪\n';
  editLocalDraft(otherRuntimeDraft);
  staleStrataReply.resolve({ state: 'catalog-match', model: canonical });
  await staleChangedID;
  assert.equal(prompt.value, otherRuntimeDraft);
  assert.equal(status.textContent, '', 'an obsolete successful check does not affect the selected runtime');
  assert.deepEqual([send.disabled, sendLong.disabled], [true, true]);
  selector.value = 'strata'; selector.onchange();
  const returnToStrata = button.onclick();
  pending.get('strata').resolve({ state: 'catalog-match', model: alternate });
  await returnToStrata;
  await finish('B', { state: 'answer', text: 'Nový model' }, []);
  await finish('Ověřit katalog při odeslání', { state: 'missing', expected: [alternate] }, [
    { user: 'B', assistant: 'Nový model' },
  ]);
  assert.equal(send.disabled, true);
  assert.equal(context.textContent, '');
  const recovered = button.onclick();
  pending.get('strata').resolve({ state: 'catalog-match', model: alternate });
  await recovered;
  await finish('Po obnovení katalogu', { state: 'answer', text: 'Nová paměť' }, []);
  let prior = { user: 'Po obnovení katalogu', assistant: 'Nová paměť' };
  const privateNoVisible = { state: 'no-visible-text', text: 'NO-VISIBLE TEXT CANARY',
    reasoning: 'NO-VISIBLE REASONING CANARY', model: 'NO-VISIBLE MODEL CANARY' };
  const blankDraft = '\t  Proč se zastavil výpočet? 🧪\nDruhý řádek.  ';
  const beforeBlank = [calls.length, asks.length, cancelled.length], keptOnBlank = context.textContent;
  await finish(blankDraft, privateNoVisible, [prior]);
  assert.equal(answerState.textContent, 'localQwen.noVisibleText', 'show a distinct passive hint, not an answer');
  assert.equal(answer.textContent, '');
  assert.equal(prompt.value, blankDraft, 'retain the exact uncompleted draft');
  assert.equal(context.textContent, keptOnBlank, 'only earlier successful pairs stay in context');
  assert.equal(status.textContent, 'localQwen.found:' + alternate, 'readiness stays checked for the original model');
  assert.doesNotMatch([answerState.textContent, answer.textContent, status.textContent, context.textContent].join('\n'), /CANARY/);
  assert.deepEqual([send.disabled, sendLong.disabled, cancel.disabled, elapsed.hidden, intervals.size], [false, false, true, true, 0]);
  assert.deepEqual([calls.length, asks.length, cancelled.length], [beforeBlank[0], beforeBlank[1] + 1, beforeBlank[2]],
    'the notice does not send, check or cancel anything automatically');

  const obsoleteBlank = issue('Odložená odpověď');
  cancel.onclick();
  const shorter = issue('Kolik?');
  assert.deepEqual(shorter.ask.args.slice(1), ['strata', alternate, 'Kolik?', [prior]],
    'the next manually submitted short prompt carries only the earlier successful pair');
  const currentRequests = [calls.length, asks.length, cancelled.length];
  obsoleteBlank.ask.resolve(privateNoVisible);
  await obsoleteBlank.done;
  assert.equal(answerState.textContent, 'localQwen.waiting', 'a stale no-visible status cannot replace a newer request');
  assert.equal(context.textContent, keptOnBlank);
  assert.equal(prompt.value, 'Kolik?');
  assert.equal(send.disabled, true);
  assert.deepEqual([calls.length, asks.length, cancelled.length], currentRequests);
  shorter.ask.resolve({ state: 'invalid-answer' });
  await shorter.done;
  assert.equal(answerState.textContent, 'localQwen.invalidAnswer', 'other terminal states remain distinct');

  try {
    for (const [lang, text] of [
      ['cs', 'Lokální server dokončil požadavek bez viditelného textu. Můžeš zkusit krátký přímý dotaz.'],
      ['en', 'The local server finished without visible text. You can try a short, direct prompt.'],
    ]) {
      i18n.setLang(lang);
      assert.equal(i18n.t('localQwen.noVisibleText', { model: 'CANARY', text: 'CANARY' }), text);
    }
  } finally { i18n.setLang('cs'); }
  await finish('Pomalejší model', { state: 'timeout' }, [prior]);
  assert.equal(answerState.textContent, 'localQwen.timeout', 'completion timeout describes waiting for the answer');
  assert.equal(intervals.size, 0);
  assert.equal(elapsed.hidden, true);
  assert.match(context.textContent, /Nová paměť/, 'completion timeout does not erase validated older pairs');
  assert.equal(send.disabled, false);
  for (const state of ['unreachable', 'timeout']) {
    await finish('Selhání předběžného katalogu', { state, catalogLost: true }, [prior]);
    assert.equal(answerState.textContent, state === 'timeout' ? 'localQwen.catalogTimeout' : 'localQwen.unreachable');
    assert.equal(intervals.size, 0);
    assert.equal(elapsed.hidden, true);
    assert.equal(context.textContent, '', 'catalog transport/timeout loses previous conversation');
    assert.equal(send.disabled, true, 'explicit recheck is required to send again');
    await send.onclick();
    assert.equal(asks.at(-1).args[3], 'Selhání předběžného katalogu', 'a disabled send cannot reuse the previous catalog');
    const attach = button.onclick();
    pending.get('strata').resolve({ state: 'catalog-match', model: alternate });
    await attach;
    prior = { user: 'Znovu po kontrole ' + state, assistant: 'Jen nová paměť ' + state };
    await finish(prior.user, { state: 'answer', text: prior.assistant }, []);
  }
  const disconnectedDraft = 'Zopakuj výpočet prosím.';
  const beforeDisconnect = [calls.length, asks.length];
  await finish(disconnectedDraft, { state: 'unreachable', catalogLost: true }, [prior]);
  assert.equal(answerState.textContent, 'localQwen.unreachable');
  assert.equal(answer.textContent, '');
  assert.equal(context.textContent, '', 'the failed connection ends the previous local session');
  assert.equal(details.hidden, true);
  assert.equal(prompt.value, disconnectedDraft, 'manual retry must not lose the draft');
  assert.deepEqual([send.disabled, button.disabled, cancel.disabled], [true, false, true]);
  await send.onclick();
  assert.deepEqual([calls.length, asks.length], [beforeDisconnect[0], beforeDisconnect[1] + 1]);

  const reattachAfterDisconnect = button.onclick();
  pending.get('strata').resolve({ state: 'catalog-match', model: alternate });
  await reattachAfterDisconnect;
  assert.equal(prompt.value, disconnectedDraft);
  assert.equal(send.disabled, false);
  assert.deepEqual([calls.length, asks.length], [beforeDisconnect[0] + 1, beforeDisconnect[1] + 1],
    'a successful same-ID check does not send automatically');
  const retryAfterDisconnect = send.onclick();
  assert.deepEqual(asks.at(-1).args.slice(1), ['strata', alternate, disconnectedDraft, []],
    'a sender explicitly retrying on the same ID cannot carry over disconnected history');
  asks.at(-1).resolve({ state: 'answer', text: 'Pouze nový chat.' });
  await retryAfterDisconnect;
  assert.ok(!context.textContent.includes(prior.assistant));
  assert.ok(context.textContent.includes('Pouze nový chat.'));
  const timeoutDraft = 'Mám rozepsanou otázku. 🧪';
  prompt.value = 'Starší verze před kontrolou.'; prompt.oninput();
  assert.equal(send.disabled, false);
  const beforeManualDeadline = [calls.length, asks.length];
  const manualDeadline = button.onclick();
  editLocalDraft(timeoutDraft);
  pending.get('strata').resolve({ state: 'timeout', expected: [canonical, alternate] });
  await manualDeadline;
  assert.equal(status.textContent, 'localQwen.catalogTimeout', 'manual check timeout is not a disconnected runtime');
  assert.equal(answerState.textContent, '');
  assert.equal(context.textContent, '', 'the failed manual recheck cannot keep the old local session');
  assert.equal(prompt.value, timeoutDraft);
  assert.deepEqual([send.disabled, sendLong.disabled, button.disabled], [true, true, false]);
  await send.onclick();
  await sendLong.onclick();
  assert.deepEqual([calls.length, asks.length], [beforeManualDeadline[0] + 1, beforeManualDeadline[1]]);

  const manualRetry = button.onclick();
  pending.get('strata').resolve({ state: 'catalog-match', model: alternate });
  await manualRetry;
  assert.equal(prompt.value, timeoutDraft);
  assert.equal(send.disabled, false);
  assert.deepEqual([calls.length, asks.length], [beforeManualDeadline[0] + 2, beforeManualDeadline[1]],
    'a successful manual retry does not send anything');
  const firstAfterDeadline = send.onclick();
  assert.deepEqual(asks.at(-1).args.slice(1), ['strata', alternate, timeoutDraft, []],
    'explicit sending after a same-ID recheck starts without older history');
  asks.at(-1).resolve({ state: 'answer', text: 'Nová odpověď.' });
  await firstAfterDeadline;

  let mismatchHistory = [{ user: timeoutDraft, assistant: 'Nová odpověď.' }];
  for (let i = 0; i < 3; i++) {
    const pair = { user: 'Starší místní dotaz ' + i, assistant: 'Starší odpověď ' + i };
    await finish(pair.user, { state: 'answer', text: pair.assistant }, mismatchHistory);
    mismatchHistory = [...mismatchHistory, pair].slice(-3);
  }
  assert.equal(contextState.textContent, 'localQwen.contextTrimmed');
  details.open = true;
  const mismatchDraft = '  Ověř místní výpočet. 🧪\nOdsazení zachovej.  ';
  const mismatch = { state: 'model-mismatch', catalogLost: true, model: 'MODEL ID CANARY',
    text: 'RESPONSE TEXT CANARY', reasoning: 'REASONING CANARY', contextTrimmed: true };
  const beforeWrongModel = [calls.length, asks.length];
  await finish(mismatchDraft, mismatch, mismatchHistory);
  assert.equal(answerState.textContent, 'localQwen.modelMismatch');
  assert.equal(answer.textContent, '');
  assert.equal(status.textContent, '', 'the old catalog match is no longer a ready status');
  assert.equal(context.textContent, '');
  assert.equal(contextState.textContent, '');
  assert.equal(details.open, false);
  assert.equal(details.hidden, true);
  assert.equal(elapsed.textContent, '');
  assert.equal(elapsed.hidden, true);
  assert.equal(intervals.size, 0);
  assert.equal(prompt.value, mismatchDraft, 'a wrong-ID response keeps the exact draft');
  assert.doesNotMatch([answerState.textContent, answer.textContent, status.textContent, context.textContent].join('\n'), /CANARY/);
  assert.deepEqual([send.disabled, sendLong.disabled, button.disabled, prompt.disabled], [true, true, false, false]);
  await send.onclick();
  await sendLong.onclick();
  assert.deepEqual([calls.length, asks.length], [beforeWrongModel[0], beforeWrongModel[1] + 1],
    'neither send control can reuse the revoked catalog; there is no auto-check or resend');

  const attachSameId = button.onclick();
  pending.get('strata').resolve({ state: 'catalog-match', model: alternate });
  await attachSameId;
  assert.equal(prompt.value, mismatchDraft);
  assert.deepEqual([send.disabled, sendLong.disabled], [false, false]);
  assert.deepEqual([calls.length, asks.length], [beforeWrongModel[0] + 1, beforeWrongModel[1] + 1], 'manual same-ID check sends no prompt');
  const postMismatch = send.onclick();
  assert.deepEqual(asks.at(-1).args.slice(1), ['strata', alternate, mismatchDraft, []],
    'the next manual send carries the exact draft and none of the previous pairs');
  asks.at(-1).resolve({ state: 'answer', text: 'Odpověď po ruční kontrole.' });
  await postMismatch;
  let latestPair = { user: mismatchDraft, assistant: 'Odpověď po ruční kontrole.' };
  for (const settingsReset of [false, true]) {
    const old = issue('Starý požadavek, který se má zahodit.');
    if (settingsReset) {
      ctx.resetLocalQwenCard();
      const newReady = button.onclick();
      pending.get('strata').resolve({ state: 'catalog-match', model: alternate });
      await newReady;
    } else cancel.onclick();
    const newer = { user: 'Novější dotaz ' + settingsReset, assistant: 'Novější odpověď ' + settingsReset };
    await finish(newer.user, { state: 'answer', text: newer.assistant }, settingsReset ? [] : [latestPair]);
    latestPair = newer;
    prompt.value = 'Ponech nový koncept.'; prompt.oninput();
    const keptContext = context.textContent;
    old.ask.resolve(mismatch);
    await old.done;
    assert.equal(status.textContent, 'localQwen.found:' + alternate, 'stale mismatch cannot revoke newer readiness');
    assert.equal(answerState.textContent, 'localQwen.replied');
    assert.equal(answer.textContent, newer.assistant);
    assert.equal(context.textContent, keptContext);
    assert.equal(prompt.value, 'Ponech nový koncept.');
    assert.deepEqual([send.disabled, sendLong.disabled, elapsed.hidden], [false, false, true]);
  }
  try {
    for (const [lang, expected] of [
      ['cs', 'Server nahlásil jiný model. Před dalším dotazem znovu ověř lokální server.'],
      ['en', 'The server reported a different model. Check the local server again before sending another prompt.'],
    ]) {
      i18n.setLang(lang);
      assert.equal(i18n.t('localQwen.modelMismatch', { model: 'MODEL ID CANARY' }), expected);
    }
  } finally { i18n.setLang('cs'); }

  const failingCheck = button.onclick();
  pending.get('strata').reject(new Error('fixture'));
  await failingCheck;
  assert.equal(context.textContent, '');
  assert.equal(send.disabled, true);

  ctx.resetLocalQwenCard();
  assert.equal(prompt.value, '');
  assert.equal(answer.textContent, '');
  assert.equal(send.disabled, true);
  assert.equal(context.textContent, '');
  assert.equal(contextState.textContent, '');

  selector.value = 'llamacpp'; selector.onchange();
  const third = button.onclick();
  pending.get('llamacpp').reject(new Error('fixture'));
  await third;
  assert.equal(status.textContent, 'localQwen.unreachable');
  assert.equal(button.disabled, false);
  assert.equal(intervals.size, 0, 'leaving the card or only checking readiness retains no waiting timer');
  assert.match(html, /id="localQwenElapsed"[^>]*aria-hidden="true"/, 'ticks are never a live status');

  prompt.value = 'Před ověřením'; prompt.oninput();
  const beforeLong = asks.length;
  assert.equal(sendLong.disabled, true);
  await sendLong.onclick();
  assert.equal(asks.length, beforeLong, 'long send also requires a checked catalog');
  const readyForLong = button.onclick();
  assert.deepEqual([send.disabled, sendLong.disabled], [true, true]);
  pending.get('llamacpp').resolve({ state: 'catalog-match', model: 'qwen4-35b-a3b' });
  await readyForLong;
  assert.equal(asks.length, beforeLong, 'checking does not send anything');
  prompt.value = ''; prompt.oninput();
  assert.deepEqual([send.disabled, sendLong.disabled], [true, true]);
  await sendLong.onclick();
  assert.equal(asks.length, beforeLong, 'blank long prompt must not send');
  prompt.value = 'Delší dotaz'; prompt.oninput();
  assert.deepEqual([send.disabled, sendLong.disabled], [false, false]);
  const longer = sendLong.onclick();
  const longAsk = asks.at(-1);
  assert.deepEqual(longAsk.args.slice(1), ['llamacpp', 'qwen4-35b-a3b', prompt.value, [], true]);
  assert.deepEqual([send.disabled, sendLong.disabled, cancel.disabled], [true, true, false]);
  assert.equal(elapsed.textContent, 'localQwen.elapsed:0/90');
  await send.onclick();
  await sendLong.onclick();
  assert.equal(asks.length, beforeLong + 1, 'a pending long request blocks both send buttons');
  cancel.onclick();
  assert.equal(cancelled.at(-1), longAsk.args[0]);
  const ordinary = send.onclick();
  const ordinaryAsk = asks.at(-1);
  assert.deepEqual(ordinaryAsk.args.slice(1), ['llamacpp', 'qwen4-35b-a3b', 'Delší dotaz', []],
    'after cancel, regular send does not inherit the long flag');
  longAsk.resolve({ state: 'answer', text: 'STALE LONG RESPONSE' });
  await longer;
  assert.equal(answerState.textContent, 'localQwen.waiting');
  ordinaryAsk.resolve({ state: 'answer', text: 'Normální odpověď.' });
  await ordinary;
  assert.equal(answer.textContent, 'Normální odpověď.');

  prompt.value = 'Ještě delší dotaz'; prompt.oninput();
  const switching = sendLong.onclick();
  const switchedLong = asks.at(-1);
  assert.equal(switchedLong.args.at(-1), true);
  selector.value = 'ollama'; selector.onchange();
  assert.equal(cancelled.at(-1), switchedLong.args[0]);
  assert.deepEqual([send.disabled, sendLong.disabled], [true, true]);
  switchedLong.resolve({ state: 'answer', text: 'STALE RUNTIME' });
  await switching;
  assert.equal(answer.textContent, '');
  assert.equal(context.textContent, '');
  assert.equal(intervals.size, 0);


  const llamaId = 'qwen4-35b-a3b', llamaDraft = '\tČekám na katalog.  \n';
  const llamaMissing = { state: 'missing', expected: [llamaId], model: 'C:\\fixture\\PRIVATE.gguf' };
  const missing = (id, reply) => {
    const done = button.onclick();
    pending.get(id).resolve(reply);
    return done;
  };
  const aliasHint = (text) => {
    assert.match(text, /--alias qwen4-35b-a3b\b/);
    assert.match(text, /--port 9931\b/);
    assert.doesNotMatch(text, /UNTRUSTED|PRIVATE\.gguf|--port 11434/);
  };
  selector.value = 'llamacpp'; selector.onchange();
  prompt.value = llamaDraft; prompt.oninput();
  const callsBeforeAlias = calls.length, asksBeforeAlias = asks.length;
  try {
    for (const [lang, lead, condition] of [
      ['cs', /^Lokální server odpověděl,/, /Pokud v llama\.cpp spouštíš správné váhy Qwen 4 35B-A3B/],
      ['en', /^The local server replied,/, /If you’re running the correct Qwen 4 35B-A3B weights with llama\.cpp/],
    ]) {
      i18n.setLang(lang);
      await missing('llamacpp', llamaMissing);
      aliasHint(status.textContent);
      assert.match(status.textContent, lead, 'catalog does not prove which runtime answered');
      assert.match(status.textContent, condition, 'alias advice only applies when starting the intended weights');
      assert.equal(prompt.value, llamaDraft);
      assert.deepEqual([send.disabled, sendLong.disabled], [true, true]);
      await send.onclick(); await sendLong.onclick();
      assert.equal(asks.length, asksBeforeAlias, 'guidance never admits or sends to a model');
    }
  } finally { i18n.setLang('cs'); }
  assert.deepEqual(calls.slice(callsBeforeAlias), ['llamacpp', 'llamacpp'], 'one catalog call per manual check');
  await missing('llamacpp', { ...llamaMissing, expected: ['UNTRUSTED EXPECTED CANARY'] });
  aliasHint(status.textContent);

  for (const state of ['not-ready', 'invalid-catalog', 'timeout', 'unreachable']) {
    await missing('llamacpp', { state });
    assert.doesNotMatch(status.textContent, /--alias|--port/);
  }
  const staleLlama = button.onclick();
  selector.value = 'ollama'; selector.onchange();
  const ollamaMissing = { state: 'missing', expected: ['qwen4:35b-a3b'] };
  await missing('ollama', ollamaMissing);
  const ollamaStatus = status.textContent;
  assert.equal(ollamaStatus, i18n.t('localQwen.missing', { expected: 'qwen4:35b-a3b' }));
  pending.get('llamacpp').resolve(llamaMissing);
  await staleLlama;
  assert.equal(status.textContent, ollamaStatus, 'stale llama.cpp result cannot add a hint for Ollama');

  const staleOllama = button.onclick();
  selector.value = 'llamacpp'; selector.onchange();
  await missing('llamacpp', llamaMissing);
  const llamaStatus = status.textContent;
  aliasHint(llamaStatus);
  pending.get('ollama').resolve(ollamaMissing);
  await staleOllama;
  assert.equal(status.textContent, llamaStatus, 'stale Ollama result cannot remove the active llama.cpp hint');

  await missing('llamacpp', { state: 'catalog-match', model: llamaId });
  assert.equal(status.textContent, 'localQwen.found:' + llamaId);
  prompt.value = llamaDraft; prompt.oninput();
  const sendAfterReady = send.onclick();
  assert.deepEqual(asks.at(-1).args.slice(1), ['llamacpp', llamaId, llamaDraft, []]);
  asks.at(-1).resolve({ ...llamaMissing, catalogLost: true });
  await sendAfterReady;
  aliasHint(answerState.textContent);
  assert.equal(prompt.value, llamaDraft, 'a missing model during send keeps the exact unsent draft');
  assert.equal(answer.textContent, '');
  assert.deepEqual([send.disabled, sendLong.disabled], [true, true]);
}

async function senderGuard() {
  const handlers = {}, checks = [], asks = [];
  const ownFrame = { url: 'file:///fixture/src/renderer/index.html#settings' };
  const sender = Object.assign(new (require('node:events').EventEmitter)(), { mainFrame: ownFrame, isDestroyed: () => false });
  const ctx = {
    ipcMain: { handle: (name, fn) => { handlers[name] = fn; } },
    win: { webContents: sender, isDestroyed: () => false },
    require: (id) => id === './localQwen' ? {
      checkLocalQwen: (runtime) => { checks.push(runtime); return { state: 'fixture' }; },
      askLocalQwen: (runtime, model, prompt, { signal, history, longReply }) => new Promise(resolve =>
        asks.push({ runtime, model, prompt, history, longReply, signal, resolve })),
    } : require(id),
    AbortController, path,
    __dirname: path.resolve('/fixture/src'),
  };
  ownFrame.url = require('node:url').pathToFileURL(path.join(ctx.__dirname, 'renderer', 'index.html')).href + '#settings';
  vm.runInNewContext(ipc[0], ctx);
  const event = { sender, senderFrame: ownFrame };
  const subframe = { sender, senderFrame: { ...ownFrame } };
  const [check, ask, cancel] = ['local-qwen:check', 'local-qwen:ask', 'local-qwen:cancel'].map(name => handlers[name]);
  assert.equal(check({ sender: {}, senderFrame: ownFrame }, 'ollama').state, 'invalid');
  assert.equal(check(subframe, 'strata').state, 'invalid');
  const url = ownFrame.url;
  ownFrame.url = 'file:///untrusted/settings.html';
  assert.equal(check(event, 'strata').state, 'invalid');
  ownFrame.url = url;
  assert.equal(check(event, 'llamacpp').state, 'fixture');
  assert.deepEqual(checks, ['llamacpp']);

  const a = '12345678-0000-0000-0000-123456789abc';
  const b = '22345678-0000-0000-0000-123456789abc';
  const args = ['strata', 'qwen4-35b-a3b', 'Jen tento dotaz.'];
  assert.equal((await ask(subframe, a, ...args)).state, 'invalid');
  assert.equal((await ask({ sender: {}, senderFrame: ownFrame }, a, ...args)).state, 'invalid');
  ownFrame.url = 'file:///untrusted/settings.html';
  assert.equal((await ask(event, a, ...args)).state, 'invalid');
  ownFrame.url = url;
  assert.equal((await ask(event, 'not an ID', ...args)).state, 'invalid');
  assert.deepEqual(asks, []);

  const history = [{ user: 'Jen předchozí dotaz.', assistant: 'Dřívější odpověď.' }];
  assert.equal((await ask(subframe, a, ...args, history, true)).state, 'invalid');
  for (const invalid of [null, 1, 4096, 'true', [], { max_tokens: 4096 }]) {
    assert.equal((await ask(event, a, ...args, history, invalid)).state, 'invalid');
  }
  assert.deepEqual(asks, [], 'invalid flags cannot acquire a local request');
  assert.equal(sender.listenerCount('did-start-loading'), 0);
  const resultA = ask(event, a, ...args, history, true);
  assert.deepEqual([asks[0].runtime, asks[0].model, asks[0].prompt, asks[0].longReply], [...args, true]);
  assert.deepEqual(asks[0].history, history, 'history crosses only the dedicated local IPC path');
  assert.equal((await ask(event, b, ...args)).state, 'busy');
  assert.equal(cancel(subframe, a), false);
  assert.equal(cancel(event, b), false);
  assert.equal(asks[0].signal.aborted, false);
  assert.equal(cancel(event, a), true);
  assert.equal(asks[0].signal.aborted, true);
  const resultB = ask(event, b, ...args);
  assert.equal(asks[1].longReply, false, 'a legacy IPC request without the argument keeps the default');
  asks[0].resolve({ state: 'cancelled' });
  assert.equal((await resultA).state, 'cancelled');
  assert.equal(cancel(event, a), false, 'stale ID cannot cancel the replacement');
  assert.equal(asks[1].signal.aborted, false);
  sender.emit('did-start-loading');
  assert.equal(asks[1].signal.aborted, true, 'navigating away aborts the pending request');
  asks[1].resolve({ state: 'cancelled' });
  assert.equal((await resultB).state, 'cancelled');
  assert.equal(sender.listenerCount('did-start-loading'), 0);
  assert.equal(sender.listenerCount('destroyed'), 0);

  const resultC = ask(event, a, ...args);
  sender.emit('destroyed');
  assert.equal(asks[2].signal.aborted, true);
  asks[2].resolve({ state: 'cancelled' });
  await resultC;
}

async function wire() {
  let mode = { data: [] }, onStall;
  const calls = [], upstream = [];
  const fake = http.createServer((req, res) => {
    upstream.push({ url: req.url, method: req.method, auth: req.headers.authorization, cookie: req.headers.cookie });
    if (req.url !== '/v1/models') return res.writeHead(500).end('unexpected route');
    if (mode === 'stall') {
      // A broken candidate must fail instead of leaving the test server open.
      req.socket.setTimeout(1500, () => req.socket.destroy());
      onStall();
      return;
    }
    if (mode === 'drop') return req.socket.destroy();
    if (mode === 'bad-status') return res.writeHead(503).end('fixture unavailable');
    if (mode === 'redirect') return res.writeHead(302, { location: '/elsewhere' }).end();
    if (mode === 'malformed') return res.writeHead(200).end('{');
    if (mode === 'big') return res.writeHead(200).end(' '.repeat(512 * 1024 + 1));
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(mode));
  });
  try {
    await new Promise((resolve, reject) => { fake.once('error', reject); fake.listen(0, '127.0.0.1', resolve); });
    const get = (url, opts, callback) => {
      calls.push(String(url));
      assert.ok(opts.signal instanceof AbortSignal);
      assert.equal(opts.agent, false);
      return http.get('http://127.0.0.1:' + fake.address().port + '/v1/models', opts, callback);
    };
    const plan = [
      ['ollama', { data: [{ id: 'other' }, { id: 'qwen4:35b-a3b' }] }, 'catalog-match', 'qwen4:35b-a3b', 11434],
      ['strata', { data: [{ id: 'qwen4-35b-a3b-gsq-rco-iq3_xxs' }] }, 'catalog-match', 'qwen4-35b-a3b-gsq-rco-iq3_xxs', 8080],
      ['strata', { data: [{ id: 'qwen4-35b-a3b', status: 'ready' }] }, 'catalog-match', 'qwen4-35b-a3b', 8080],
      ['llamacpp', { data: [{ id: 'C:/fixture/PRIVATE/qwen4-35b-a3b.gguf' }] }, 'missing', null, 9931],
      ['llamacpp', { data: [{ id: 'qwen4-35b-a3b', status: { value: 'loaded' } }] }, 'catalog-match', 'qwen4-35b-a3b', 9931],
      ['ollama', { data: [{ id: 'qwen4:4b' }, { id: 'qwen4:35b-a3b-extra' }] }, 'missing', null, 11434],
      ['ollama', { data: [{ name: 'qwen4:35b-a3b' }, { id: 'QWEN4:35B-A3B' }] }, 'missing', null, 11434],
      ['ollama', { data: [] }, 'missing', null, 11434],
      ['llamacpp', { data: [{ id: 'qwen4-35b-a3b', status: { value: 'unloaded' } }] }, 'not-ready', null, 9931],
      ['strata', { data: [{ id: 'qwen4-35b-a3b', status: 'loading' }] }, 'not-ready', null, 8080],
      ['strata', { data: [{ id: 'qwen4-35b-a3b', status: 'failed' }] }, 'not-ready', null, 8080],
      ['llamacpp', { data: [{ id: 'qwen4-35b-a3b', status: { value: { toLowerCase: 'not a method' } } }] }, 'not-ready', null, 9931],
      ['ollama', { data: 'qwen4:35b-a3b' }, 'invalid-catalog', null, 11434],
      ['ollama', 'malformed', 'invalid-catalog', null, 11434],
      ['ollama', 'big', 'invalid-catalog', null, 11434],
      ['ollama', 'redirect', 'invalid-catalog', null, 11434],
      ['strata', 'drop', 'unreachable', null, 8080],
      ['strata', 'bad-status', 'invalid-catalog', null, 8080],
    ];
    for (const [runtime, body, state, model, port] of plan) {
      mode = body;
      const before = upstream.length;
      const check = await checkLocalQwen(runtime, { get });
      assert.equal(check.state, state, runtime + ' ' + state);
      assert.equal(check.model ?? null, model);
      assert.equal(calls.at(-1), 'http://127.0.0.1:' + port + '/v1/models');
      assert.equal(upstream.length, before + 1);
    }
    mode = { data: [{ id: 'C:/fixture/PRIVATE/qwen4-35b-a3b.gguf' }] };
    const beforeMissingAlias = upstream.length;
    let promptAttempts = 0;
    const missingAlias = await askLocalQwen('llamacpp', 'qwen4-35b-a3b', 'Neposílat bez přesné shody.', {
      get, request: () => { promptAttempts++; throw new Error('missing alias must not send'); },
    });
    assert.deepEqual(missingAlias, { state: 'missing', expected: ['qwen4-35b-a3b'], catalogLost: true });
    assert.equal(calls.at(-1), 'http://127.0.0.1:9931/v1/models');
    assert.deepEqual(upstream.slice(beforeMissingAlias), [{ url: '/v1/models', method: 'GET', auth: undefined, cookie: undefined }]);
    assert.equal(promptAttempts, 0);

    const realTimeout = AbortSignal.timeout;
    const manualDeadline = new AbortController();
    const timeoutBudgets = [];
    const timeoutWireStart = upstream.length;
    const timeoutCallsStart = calls.length;
    let timedOut;
    try {
      AbortSignal.timeout = (ms) => {
        timeoutBudgets.push(ms);
        return manualDeadline.signal;
      };
      mode = 'stall';
      onStall = () => manualDeadline.abort(new DOMException('Fixture deadline elapsed', 'TimeoutError'));
      timedOut = await checkLocalQwen('strata', { get });
    } finally { AbortSignal.timeout = realTimeout; onStall = undefined; }
    assert.deepEqual(timeoutBudgets, [2000], 'manual check keeps one original catalog deadline');
    assert.equal(manualDeadline.signal.aborted, true, 'the fake observed the GET before expiring its deadline');
    assert.deepEqual(calls.slice(timeoutCallsStart), ['http://127.0.0.1:8080/v1/models']);
    assert.deepEqual(upstream.slice(timeoutWireStart), [{
      url: '/v1/models', method: 'GET', auth: undefined, cookie: undefined,
    }], 'a stalled check makes one catalog request and never a completion');
    assert.deepEqual(timedOut, {
      state: 'timeout', expected: ['qwen4-35b-a3b', 'qwen4-35b-a3b-gsq-rco-iq3_xxs', 'qwen4-35b-a3b-ud-q4_k_xl'],
    }, 'a manual catalog deadline is not a disconnected runtime');
    for (const invalid of ['constructor', '__proto__', 'http://127.0.0.1:8080/v1/models', { runtime: 'strata', port: 8081 }, null]) {
      const before = calls.length;
      assert.deepEqual(await checkLocalQwen(invalid, { get }), { state: 'invalid' });
      assert.equal(calls.length, before, 'invalid renderer data cannot make a request');
    }
    assert.ok(upstream.every((r) => r.url === '/v1/models' && r.method === 'GET' && !r.auth && !r.cookie));
    return plan.length + 1;
  } finally {
    if (fake.listening) await new Promise((resolve) => { fake.close(resolve); fake.closeAllConnections(); });
  }
}

async function chatWire() {
  assert.equal(typeof askLocalQwen, 'function', 'local Qwen catalog readiness alone cannot answer a text prompt');
  const model = 'qwen4-35b-a3b', alternate = 'qwen4-35b-a3b-gsq-rco-iq3_xxs';
  const prompt = '  Kolik zaplatím? MĚŘ-07 🧪\nNeber dřívější zprávy. ';
  const answer = 'Přesně 36 Kč. 🧪';
  const reply = (patch = {}, choice = {}) => ({ model, choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: answer }, ...choice }], ...patch });
  let catalog = { data: [{ id: model }] }, mode = reply(), onPartial;
  const wire = [], attempted = [];
  let onAnswerChunk;
  const sendJson = (res, body) => {
    res.writeHead(200);
    if (!body?.rawChunks) return res.end(JSON.stringify(body));
    for (const chunk of body.rawChunks.slice(0, -1)) res.write(chunk);
    const finish = () => {
      if (!res.destroyed && !res.writableEnded) res.end(body.rawChunks.at(-1));
    };
    return body.afterFirst ? body.afterFirst.then(finish) : finish();
  };
  const fake = http.createServer(async (req, res) => {
    const record = { method: req.method, path: req.url, auth: req.headers.authorization, cookie: req.headers.cookie };
    wire.push(record);
    if (req.url === '/v1/models') {
      if (catalog === 'redirect') return res.writeHead(307, { location: '/decoy' }).end();
      if (catalog === 'drop') { req.socket.destroy(); return; }
      if (catalog === 'bad-status') return res.writeHead(503).end('DO NOT RETURN FIXTURE BODY');
      if (catalog === 'malformed') return res.writeHead(200).end('{');
      if (catalog === 'hold') { res.writeHead(200).write('{"data":'); onPartial?.(); return; }
      return sendJson(res, catalog);
    }
    if (req.url !== '/v1/chat/completions') return res.writeHead(500).end('unexpected route');
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    record.body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (mode === 'drop') { req.socket.destroy(); return; }
    if (mode === 'redirect') return res.writeHead(302, { location: '/decoy' }).end();
    if (mode === 'hold') { res.writeHead(200).write('{"choices":'); onPartial?.(); return; }
    if (mode === 'large') return res.writeHead(200).end(' '.repeat(512 * 1024 + 1));
    if (mode === 'malformed') return res.writeHead(200).end('{');
    if (mode === 'bad-status') return res.writeHead(500).end('DO NOT RETURN FIXTURE BODY');
    if (typeof mode === 'function') {
      try { return sendJson(res, mode(record.body)); }
      catch { return res.writeHead(500).end('invalid synthetic fixture input'); }
    }
    return sendJson(res, mode);
  });
  const locate = (url, opts, callback, fn, routeLog) => {
    routeLog.push({ url: String(url), method: opts.method, agent: opts.agent, signal: opts.signal });
    assert.ok(opts.signal instanceof AbortSignal);
    return fn('http://127.0.0.1:' + fake.address().port + url.pathname, opts, (res) => {
      if (url.pathname === '/v1/chat/completions' && onAnswerChunk) res.on('data', onAnswerChunk);
      callback(res);
    });
  };
  const makeOptions = (extra = {}, routeLog = attempted) => ({
    get: (url, opts, cb) => locate(url, opts, cb, http.get, routeLog),
    request: (url, opts, cb) => locate(url, opts, cb, http.request, routeLog),
    timeoutMs: 2000, ...extra,
  });
  const ask = (extra) => askLocalQwen('strata', model, prompt, makeOptions(extra));
  async function check(expected, paths) {
    const n = wire.length;
    const value = await ask();
    assert.equal(value.state, expected);
    assert.deepEqual(wire.slice(n).map((w) => w.path), paths);
    assert.ok(!JSON.stringify(value).includes('DO NOT RETURN FIXTURE BODY'));
    return value;
  }
  try {
    await new Promise((resolve, reject) => { fake.once('error', reject); fake.listen(0, '127.0.0.1', resolve); });
    const endpoints = ['/v1/models', '/v1/chat/completions'];
    assert.equal((await check('answer', endpoints)).text, answer);
    assert.deepEqual(wire[1].body, { model, messages: [{ role: 'user', content: prompt }], stream: false, max_tokens: 1024 });

    const beforeLong = wire.length;
    assert.equal((await ask({ longReply: true })).state, 'answer');
    assert.equal((await ask()).state, 'answer');
    assert.equal((await ask({ longReply: false })).state, 'answer');
    assert.deepEqual(wire.slice(beforeLong).map((w) => w.path), [...endpoints, ...endpoints, ...endpoints]);
    assert.deepEqual(wire.slice(beforeLong).filter((w) => w.method === 'POST').map((w) => w.body), [
      { ...wire[1].body, max_tokens: 4096 }, wire[1].body, wire[1].body,
    ], 'only explicit long send changes the local output cap; the next send uses the default');
    const beforeInvalidBudget = attempted.length;
    for (const invalid of [null, 0, 1, 4096, 'true', 'false', [], {}, [true]]) {
      assert.deepEqual(await ask({ longReply: invalid }), { state: 'invalid' });
    }
    assert.equal(attempted.length, beforeInvalidBudget, 'invalid flags cannot make even a catalog request');

    const followup = 'A jaké bylo přesné číslo?';
    const askWith = (text, history) => askLocalQwen('strata', model, text, makeOptions({ history }));
    const history = [{ user: prompt, assistant: answer }];
    const beforeFollowup = wire.length;
    assert.equal((await askWith(followup, history)).state, 'answer');
    assert.deepEqual(wire.slice(beforeFollowup).map(w => w.path), endpoints);
    assert.deepEqual(wire.at(-1).body, { model, messages: [
      { role: 'user', content: prompt }, { role: 'assistant', content: answer }, { role: 'user', content: followup },
    ], stream: false, max_tokens: 1024 }, 'second turn sends the exact completed exchange and latest text');

    const retained = { user: 'ž'.repeat(3000), assistant: '🧪'.repeat(2000) };
    const latest = 'é'.repeat(1192);
    const windows = [{ user: 'old user', assistant: 'old answer' }, retained];
    assert.equal(Buffer.byteLength(retained.user + retained.assistant + latest), 16384);
    assert.equal((await askWith(latest, windows)).contextTrimmed, true);
    assert.deepEqual(wire.at(-1).body.messages, [
      { role: 'user', content: retained.user }, { role: 'assistant', content: retained.assistant },
      { role: 'user', content: latest },
    ], 'UTF-8 budget accepts the exact boundary and discards whole earlier exchanges');
    assert.equal((await askWith(latest + 'x', windows)).contextTrimmed, true);
    assert.deepEqual(wire.at(-1).body.messages, [{ role: 'user', content: latest + 'x' }]);

    const beforeBadHistory = attempted.length;
    for (const bad of [null, {}, [null], ['text'], [{ user: 'a', assistant: 'b', role: 'system' }],
      [{ user: 'a', assistant: {} }], [{ user: 'a', assistant: ' ' }], Array(4).fill(history[0])]) {
      assert.deepEqual(await askWith(followup, bad), { state: 'invalid' });
    }
    assert.deepEqual(await askWith('🧪'.repeat(4096) + 'x', history), { state: 'invalid' });
    assert.equal(attempted.length, beforeBadHistory, 'untrusted history must not make any connection');

    catalog = { data: [{ id: alternate }] };
    await check('missing', ['/v1/models']);
    const beforeMismatch = wire.length;
    assert.equal((await askWith(followup, history)).state, 'missing');
    assert.deepEqual(wire.slice(beforeMismatch).map(w => w.path), ['/v1/models'], 'no history sent to alternate ID');
    catalog = { data: [{ id: model, status: 'unloaded' }] };
    await check('not-ready', ['/v1/models']);
    catalog = { data: [{ id: model }, { id: model }] };
    await check('not-ready', ['/v1/models']);
    catalog = 'redirect';
    await check('invalid-catalog', ['/v1/models']);
    for (const [failure, expected] of [['drop', 'unreachable'], ['bad-status', 'invalid-catalog'], ['malformed', 'invalid-catalog']]) {
      catalog = failure;
      const before = wire.length;
      const status = await askWith(followup, history);
      assert.equal(status.state, expected);
      assert.equal(status.catalogLost, true, 'failed preflight must revoke local readiness');
      assert.deepEqual(wire.slice(before).map(w => w.path), ['/v1/models'], 'failed catalog never sends the prompt or context');
    }
    const originalTimeout = AbortSignal.timeout;
    const preflightDeadlines = [];
    const beforePreflightTimeout = wire.length;
    try {
      AbortSignal.timeout = (ms) => {
        const ctrl = new AbortController();
        preflightDeadlines.push({ ms, ctrl });
        return ctrl.signal;
      };
      catalog = 'hold';
      onPartial = () => preflightDeadlines[1].ctrl.abort();
      assert.deepEqual(await askWith(followup, history), { state: 'timeout', catalogLost: true });
    } finally { AbortSignal.timeout = originalTimeout; onPartial = undefined; }
    assert.equal(preflightDeadlines.length, 2);
    assert.deepEqual(wire.slice(beforePreflightTimeout).map(w => w.path), ['/v1/models']);

    catalog = { data: [{ id: model }] };
    mode = reply({}, { finish_reason: 'length' });
    assert.equal((await check('length', endpoints)).text, answer);
    for (const bad of [reply({ model: undefined }), reply({ model: ' \t' }), reply({ model: {} }),
      reply({ error: { message: 'DO NOT RETURN FIXTURE BODY' } }),
      reply({}, { finish_reason: null }), reply({}, { finish_reason: 'tool_calls' }),
      reply({}, { message: { content: answer } }), reply({}, { message: { role: 'assistant', content: '   ' } }),
      reply({}, { message: { role: 'assistant', content: answer, tool_calls: [{}] } }),
      'redirect', 'large', 'malformed', 'bad-status']) {
      mode = bad;
      await check('invalid-answer', endpoints);
    }
    // A runtime can use its whole output budget before returning any visible text.
    const hidden = 'SYNTHETIC REASONING MUST NOT BE RETURNED';
    const localMessage = (content) => ({ role: 'assistant', content, reasoning_content: hidden });
    const outputReason = (finish_reason, message, envelope = {}) => reply(envelope, { finish_reason, message });

    const wrongAnswer = 'MISMATCH TEXT CANARY';
    for (const reported of [alternate, model.toUpperCase(), model + ' ', 'MODEL ID CANARY']) {
      for (const reason of ['stop', 'length']) {
        mode = outputReason(reason, localMessage(wrongAnswer), { model: reported });
        const n = wire.length, a = attempted.length;
        assert.deepEqual(await askWith(followup, history), { state: 'model-mismatch', catalogLost: true },
          'a different concrete model ID with visible content clears readiness without exposing any body or ID');
        assert.deepEqual(wire.slice(n).map(({ method, path }) => [method, path]), [
          ['GET', '/v1/models'], ['POST', '/v1/chat/completions'],
        ]);
        assert.deepEqual(wire.at(-1).body, { model, messages: [
          { role: 'user', content: prompt }, { role: 'assistant', content: answer }, { role: 'user', content: followup },
        ], stream: false, max_tokens: 1024 }, 'the only POST was to the originally checked model, before the mismatch was known');
        assert.equal(attempted.length, a + 2, 'never retry or reroute after the mismatch');
      }
    }
    const different = { model: alternate };
    for (const bad of [
      outputReason('length', localMessage(' \n'), different),
      outputReason('stop', localMessage([]), different),
      outputReason('length', localMessage(null), different),
      outputReason('tool_calls', localMessage(wrongAnswer), different),
      outputReason('stop', { ...localMessage(wrongAnswer), role: 'tool' }, different),
      outputReason('stop', { ...localMessage(wrongAnswer), tool_calls: [{}] }, different),
      outputReason('stop', { ...localMessage(wrongAnswer), function_call: {} }, different),
      outputReason('stop', localMessage(wrongAnswer), { ...different, error: { message: hidden } }),
      { ...reply(different), choices: [reply().choices[0], reply().choices[0]] },
    ]) {
      mode = bad;
      assert.deepEqual(await check('invalid-answer', endpoints), { state: 'invalid-answer' },
        'malformed/unsupported data cannot be promoted to an explicit model mismatch');
    }
    const recheckStart = wire.length;
    assert.deepEqual(await checkLocalQwen('strata', makeOptions()), { state: 'catalog-match', model });
    assert.deepEqual(wire.slice(recheckStart).map(({ method, path }) => [method, path]), [['GET', '/v1/models']]);
    const retryDraft = '  Nejdřív ověř místní výsledek.\n';
    mode = outputReason('stop', localMessage(answer));
    assert.deepEqual(await askWith(retryDraft, []), { state: 'answer', text: answer });
    assert.deepEqual(wire.at(-1).body, { model, messages: [{ role: 'user', content: retryDraft }], stream: false, max_tokens: 1024 });
    const limited = [];
    for (const content of [null, '', ' \n\t']) {
      const n = wire.length;
      mode = outputReason('length', localMessage(content));
      limited.push(await askWith(followup, history));
      assert.deepEqual(wire.slice(n).map((w) => w.path), endpoints);
      assert.equal(wire.at(-1).body.max_tokens, 1024);
    }
    assert.deepEqual(limited, Array.from({ length: 3 }, () => ({ state: 'output-limit' })),
      'explicit output exhaustion with no visible text is not an invalid server response');

    mode = outputReason('stop', localMessage(answer));
    assert.deepEqual(await check('answer', endpoints), { state: 'answer', text: answer });
    mode = outputReason('length', localMessage(answer));
    assert.deepEqual(await check('length', endpoints), { state: 'length', text: answer });
    for (const rejected of [
      outputReason('length', localMessage(undefined)),
      outputReason('length', localMessage(0)),
      outputReason('length', localMessage([])),
      outputReason('length', { ...localMessage(null), role: 'tool' }),
      outputReason('length', { ...localMessage(null), tool_calls: [{}] }),
      outputReason('length', { ...localMessage(null), function_call: {} }),
      outputReason('length', localMessage(null), { model: alternate }),
      outputReason('length', localMessage(null), { error: { message: hidden } }),
    ]) {
      mode = rejected;
      assert.deepEqual(await check('invalid-answer', endpoints), { state: 'invalid-answer' });
    }

    const noVisibleCases = [];
    for (const content of [null, '', ' \n\t']) {
      const n = wire.length, a = attempted.length;
      mode = outputReason('stop', localMessage(content));
      noVisibleCases.push(await askWith(followup, history));
      assert.deepEqual(wire.slice(n).map(({ method, path }) => [method, path]),
        [['GET', '/v1/models'], ['POST', '/v1/chat/completions']]);
      assert.equal(attempted.length, a + 2, 'a stop with no visible text cannot cause retry or fallback');
      assert.deepEqual(wire.at(-1).body, { model, messages: [
        { role: 'user', content: prompt }, { role: 'assistant', content: answer }, { role: 'user', content: followup },
      ], stream: false, max_tokens: 1024 });
    }
    assert.deepEqual(noVisibleCases, Array.from({ length: 3 }, () => ({ state: 'no-visible-text' })),
      'a checked Strata route can finish without visible text; reasoning is never returned');

    for (const bad of [
      ...[undefined, 0, [], {}].map(value => outputReason('stop', localMessage(value))),
      ...[undefined, null, '', ' \n', 1, [hidden], { text: hidden }].map(value => outputReason('stop', {
        ...localMessage(null), reasoning_content: value,
      })),
      outputReason('stop', { ...localMessage(null), role: 'tool' }),
      outputReason('stop', { ...localMessage(null), tool_calls: [{}] }),
      outputReason('stop', { ...localMessage(null), function_call: {} }),
      outputReason('stop', { ...localMessage(null), error: { message: hidden } }),
      outputReason('stop', localMessage(null), { error: { message: hidden } }),
      outputReason('stop', localMessage(null), { model: alternate }),
      outputReason('stop', localMessage(null), { model: model.toUpperCase() }),
      outputReason('stop', localMessage(null), { model: model + ' ' }),
      outputReason('tool_calls', localMessage(null)),
      reply({}, { message: localMessage(null), error: { message: hidden } }),
      { ...reply(), choices: [outputReason('stop', localMessage(null)).choices[0], reply().choices[0]] },
    ]) {
      mode = bad;
      assert.deepEqual(await check('invalid-answer', endpoints), { state: 'invalid-answer' },
        'malformed, wrong-ID or unsupported completion evidence must not explain the lack of visible text');
    }

    for (const [runtime, id, port] of [
      ['ollama', 'qwen4:35b-a3b', 11434], ['llamacpp', model, 9931],
    ]) {
      const n = wire.length, otherAttempts = [];
      catalog = { data: [{ id }] };
      mode = outputReason('stop', localMessage(null), { model: id });
      assert.deepEqual(await askLocalQwen(runtime, id, followup, makeOptions({ history }, otherAttempts)),
        { state: 'invalid-answer' });
      assert.deepEqual(wire.slice(n).map((w) => w.path), endpoints);
      assert.deepEqual(otherAttempts.map(({ url, agent }) => [url, agent]),
        endpoints.map(path => ['http://127.0.0.1:' + port + path, false]), 'runtime endpoints remain exact and loopback-only');
      assert.equal(wire.at(-1).body.model, id);
      assert.equal(wire.at(-1).body.max_tokens, 1024);
    }
    catalog = { data: [{ id: model }] };

    // Use raw wire bytes; a JS string could not reproduce a malformed UTF-8 response.
    const jsonBytes = (value) => Buffer.from(JSON.stringify(value));
    const raw = (...rawChunks) => ({ rawChunks });
    const goodCatalog = { data: [{ id: model }] };
    const withText = (content) => reply({}, { message: { role: 'assistant', content } });
    const textWithReplacement = 'Platí žlutý kód 🧪 a doslovný znak �.';
    const valid = jsonBytes(withText(textWithReplacement));
    const cut = valid.indexOf(Buffer.from('🧪')) + 2;
    assert.ok(cut > 2);
    const validChunks = [valid.subarray(0, cut), valid.subarray(cut)];
    const seenChunks = [];
    let releaseSuffix, observedBytes = 0, prefixVerified = false;
    const afterFirst = new Promise((resolve) => { releaseSuffix = resolve; });
    mode = { ...raw(...validChunks), afterFirst };
    onAnswerChunk = (chunk) => {
      seenChunks.push(Buffer.from(chunk));
      observedBytes += chunk.length;
      // The client may fragment even one HTTP write. Only release the suffix
      // after it has consumed the full prefix, ending inside the emoji.
      if (observedBytes === cut && Buffer.concat(seenChunks).equals(validChunks[0])) {
        prefixVerified = true;
        releaseSuffix();
      }
    };
    try { assert.equal((await check('answer', endpoints)).text, textWithReplacement); }
    finally {
      onAnswerChunk = undefined;
      releaseSuffix(); // also settle the fake if the bounded client request fails
    }
    assert.ok(prefixVerified && seenChunks.length >= 2, 'the valid emoji spans response data events');
    assert.deepEqual(Buffer.concat(seenChunks), valid, 'the full valid bytes arrived unchanged');

    const corrupt = (value) => {
      const buf = jsonBytes(value), marker = Buffer.from('BAD_UTF8');
      const pos = buf.indexOf(marker);
      assert.ok(pos >= 0 && buf.indexOf(marker, pos + marker.length) < 0);
      return raw(buf.subarray(0, pos), Buffer.from([0xc3, 0x28]), buf.subarray(pos + marker.length));
    };
    const bom = Buffer.from([0xef, 0xbb, 0xbf]);
    const outcomes = [];
    for (const [label, catalogFixture, completionFixture] of [
      ['invalid completion UTF-8', goodCatalog, corrupt(withText('Doplň BAD_UTF8 údaje.'))],
      ['invalid catalog UTF-8', corrupt({ data: [{ id: model, note: 'BAD_UTF8' }] }), reply()],
      ['BOM completion', goodCatalog, raw(bom, jsonBytes(reply()))],
      ['BOM catalog', raw(bom, jsonBytes(goodCatalog)), reply()],
    ]) {
      catalog = catalogFixture;
      mode = completionFixture;
      const n = wire.length;
      const result = await askWith(followup, history);
      outcomes.push([label, result, wire.slice(n).map((w) => w.path)]);
    }
    const invalidCatalog = { state: 'invalid-catalog', expected: [model], catalogLost: true };
    assert.deepEqual(outcomes, [
      ['invalid completion UTF-8', { state: 'invalid-answer' }, endpoints],
      ['invalid catalog UTF-8', invalidCatalog, ['/v1/models']],
      ['BOM completion', { state: 'invalid-answer' }, endpoints],
      ['BOM catalog', invalidCatalog, ['/v1/models']],
    ], 'malformed UTF-8 must not become a successful completion or authorize a POST');
    catalog = goodCatalog;
    mode = reply();

    const beforeInvalid = attempted.length;
    for (const [runtime, id, text] of [
      ['http://127.0.0.1:8080', model, prompt], ['strata', model + ':cloud', prompt],
      ['strata', model, ' '], ['strata', model, '🧪'.repeat(4097)], [{runtime: 'strata'}, model, prompt],
    ]) assert.deepEqual(await askLocalQwen(runtime, id, text, makeOptions()), { state: 'invalid' });
    const already = new AbortController();
    already.abort();
    assert.deepEqual(await ask({ signal: already.signal }), { state: 'cancelled' });
    assert.equal(attempted.length, beforeInvalid, 'invalid or already-cancelled sends cannot make a request');

    catalog = 'hold';
    const getCancel = new AbortController();
    onPartial = () => getCancel.abort();
    const beforeGetCancel = wire.length;
    assert.deepEqual(await ask({ signal: getCancel.signal }), { state: 'cancelled' });
    assert.deepEqual(wire.slice(beforeGetCancel).map((w) => w.path), ['/v1/models']);

    catalog = { data: [{ id: model }] };
    mode = 'hold';
    const postCancel = new AbortController();
    onPartial = () => postCancel.abort();
    const beforePostCancel = wire.length;
    assert.deepEqual(await ask({ signal: postCancel.signal }), { state: 'cancelled' });
    assert.deepEqual(wire.slice(beforePostCancel).map((w) => w.path), endpoints);
    onPartial = undefined;
    const beforeTimeout = wire.length;
    assert.deepEqual(await ask({ timeoutMs: 350 }), { state: 'timeout' });
    assert.deepEqual(wire.slice(beforeTimeout).map((w) => w.path), endpoints);
    mode = 'drop';
    const beforePostDrop = wire.length;
    const beforePostDropAttempts = attempted.length;
    const disconnected = await askWith(followup, history);
    assert.deepEqual(wire.slice(beforePostDrop).map((w) => w.path), endpoints);
    assert.equal(attempted.length, beforePostDropAttempts + 2, 'no retry on a disconnected local completion');
    assert.deepEqual(wire.at(-1).body.messages, [
      { role: 'user', content: prompt }, { role: 'assistant', content: answer }, { role: 'user', content: followup },
    ], 'the catalog passed and the fake received the POST before disconnecting');
    assert.deepEqual(disconnected, { state: 'unreachable', catalogLost: true });

    mode = 'bad-status';
    assert.deepEqual(await check('invalid-answer', endpoints), { state: 'invalid-answer' },
      'an ordinary non-200 response is not a disconnected session');
    mode = reply({ model: alternate });
    assert.deepEqual(await check('model-mismatch', endpoints), { state: 'model-mismatch', catalogLost: true },
      'a structurally valid wrong-ID reply is different from a non-200 response');
    mode = 'hold';
    // Advance the original request deadline deterministically, after the GET and
    // part of the POST have already completed. A fresh POST budget is not allowed.
    const realTimeout = AbortSignal.timeout;
    const deadlines = [];
    let originalAbortedPost = false;
    const beforeSharedDeadline = wire.length;
    try {
      AbortSignal.timeout = (ms) => {
        const ctl = new AbortController();
        deadlines.push({ ms, ctl });
        return ctl.signal;
      };
      onPartial = () => {
        deadlines[0].ctl.abort();
        originalAbortedPost = attempted.at(-1).signal.aborted;
        for (const { ctl } of deadlines) ctl.abort(); // ensure a bad candidate can't leave the fixture hanging
      };
      assert.deepEqual(await ask({ timeoutMs: 1234 }), { state: 'timeout' });
    } finally { AbortSignal.timeout = realTimeout; onPartial = undefined; }
    assert.deepEqual(wire.slice(beforeSharedDeadline).map((w) => w.path), endpoints);
    assert.deepEqual(deadlines.map((d) => d.ms), [1234, 2000], 'one end-to-end budget plus the catalog cap');
    assert.equal(originalAbortedPost, true, 'the original deadline cancels the later POST');


    // CZ-ROZPIS-01: verify transport and the scoring oracle separately. This is public synthetic data, not inference.
    const { caseId, prompts, grade } = require('./fixtures/cz-rozpis-01');
    const [ledger, question] = prompts;
    const ack = 'PŘEVZATO';
    const gold = {
      predat: { id: 'D', revize: 'D2', osoba: 'Adam' },
      nepredat: { A: 'ZRUSENO', B: 'MIMO_INTERVAL', C: 'BEZ_OPRAVNENI' },
    };
    const minutes = (time) => {
      const [hour, minute] = time.split(':').map(Number);
      return hour * 60 + minute;
    };
    const decideReservation = (messages, defect) => {
      // Derive the decision only from the actual two-turn request, never from the golden answer.
      const [earlier, priorAnswer, latest] = messages;
      const at = /(\d+\.\d+\.) v (\d\d:\d\d)\b/.exec(latest?.content || '');
      if (!at || earlier?.role !== 'user' || priorAnswer?.role !== 'assistant' || latest.role !== 'user') {
        return { error: 'Chybí rozpis nebo čas.' };
      }
      const lines = earlier.content.split('\n');
      if (!lines[0].endsWith(at[1])) return { error: 'Rozpis je z jiného dne.' };
      const now = minutes(at[2]), reservations = new Map(), changes = new Map();
      for (const line of lines) {
        const [id, revize, osoba, start, end, access] = line.split('|').map(s => s.trim());
        if (/^[A-D]$/.test(id)) {
          const rows = reservations.get(id) || [];
          rows.push({ id, revize, osoba, start: minutes(start), end: minutes(end), access });
          reservations.set(id, rows);
        } else if (id === 'ZMĚNA') {
          const effectiveAt = minutes(defect === 'early-activation' ? start : end);
          if (effectiveAt <= now && effectiveAt >= (changes.get(revize)?.at ?? -1)) changes.set(revize, { at: effectiveAt, status: osoba });
        }
      }
      let predat = null;
      const nepredat = {};
      for (const [id, rows] of reservations) {
        const current = rows.filter(r => r.start <= now && (defect === 'inclusive-end' ? now <= r.end : now < r.end))
          .sort((a, b) => b.start - a.start)[0];
        if (changes.get(id)?.status === 'ZRUŠENO') nepredat[id] = 'ZRUSENO';
        else if (!current) nepredat[id] = 'MIMO_INTERVAL';
        else if (current.access !== 'PŘEVZETÍ' && defect !== 'observer-can-receive') nepredat[id] = 'BEZ_OPRAVNENI';
        else if (predat === null) predat = { id, revize: current.revize, osoba: current.osoba };
        // Negative replies give a plausible but wrong exclusion instead of breaking the answer schema.
        else nepredat[id] = 'MIMO_INTERVAL';
      }
      return { predat, nepredat };
    };

    const requestShape = (messages) => ({ model, messages, stream: false, max_tokens: 1024 });
    const expectedCalls = ['GET /v1/models', 'POST /v1/chat/completions'];
    const requestsSince = (start) => wire.slice(start).map(r => r.method + ' ' + r.path);
    const preservedLedger = [];
    async function runReservation({ text = ledger, defect, noModel = false } = {}) {
      catalog = { data: [{ id: model }] };
      const start = wire.length, adapterReplies = [], checked = [];
      const ui = await controls({
        checkLocalQwen: async runtime => {
          assert.equal(runtime, 'strata');
          const value = await checkLocalQwen(runtime, makeOptions());
          checked.push(value);
          return value;
        },
        askLocalQwen: async (_id, runtime, id, question, history) => {
          assert.deepEqual([runtime, id], ['strata', model]);
          const value = await askLocalQwen(runtime, id, question, makeOptions({ history }));
          adapterReplies.push(value);
          return value;
        },
      });
      assert.deepEqual(requestsSince(start), [], 'setting up the test card never makes a request');
      await ui.check();
      assert.deepEqual(checked, [{ state: 'catalog-match', model }]);
      assert.deepEqual(requestsSince(start), ['GET /v1/models']);
      const first = wire.length;
      mode = reply({}, { message: { role: 'assistant', content: ack } });
      assert.deepEqual(await ui.send(text), { state: 'localQwen.replied', text: ack });
      assert.deepEqual(requestsSince(first), expectedCalls);
      assert.deepEqual(wire.at(-1).body, requestShape([{ role: 'user', content: text }]));
      assert.deepEqual(adapterReplies[0], { state: 'answer', text: ack });

      const second = wire.length;
      if (noModel) catalog = { data: [{ id: alternate }] };
      mode = (body) => reply({}, { message: { role: 'assistant', content: JSON.stringify(decideReservation(body.messages, defect)) } });
      const result = await ui.send(question);
      const outcome = adapterReplies[1];
      assert.equal(adapterReplies.length, 2);
      if (noModel) {
        assert.deepEqual(requestsSince(second), ['GET /v1/models']);
        assert.equal(outcome.state, 'missing');
        assert.equal(outcome.catalogLost, true);
        assert.equal(result.text, '');
        assert.notEqual(result.state, 'localQwen.replied');
        return { scored: null };
      }
      assert.equal(outcome.state, 'answer');
      assert.deepEqual(result, { state: 'localQwen.replied', text: outcome.text });
      assert.deepEqual(requestsSince(second), expectedCalls);
      assert.deepEqual(wire.at(-1).body, requestShape([
        { role: 'user', content: text }, { role: 'assistant', content: ack }, { role: 'user', content: question },
      ]), 'actual renderer supplies the exact completed exchange and original follow-up to the checked Strata ID');
      if (text === ledger) preservedLedger.push(wire.at(-1).body);
      return { scored: grade(outcome.text), decoded: JSON.parse(outcome.text) };
    }

    assert.deepEqual(await runReservation(), { scored: true, decoded: gold });
    const wrongVerdicts = [];
    for (const [defect, wrongId] of [['early-activation', 'A'], ['inclusive-end', 'B'], ['observer-can-receive', 'C']]) {
      const wrong = await runReservation({ defect });
      assert.equal(wrong.decoded.predat?.id, wrongId, 'the distinct plausible semantic failure happened');
      assert.deepEqual([...Object.keys(wrong.decoded.nepredat), wrongId].sort(), ['A', 'B', 'C', 'D']);
      assert.ok(Object.values(wrong.decoded.nepredat).every(reason => ['ZRUSENO', 'MIMO_INTERVAL', 'BEZ_OPRAVNENI'].includes(reason)));
      wrongVerdicts.push(wrong.decoded);
      assert.equal(wrong.scored, false, 'a well-formed reply and HTTP 200 with normal stop do not prove Czech correctness');
    }
    assert.deepEqual(preservedLedger, Array(4).fill(preservedLedger[0]), 'correct and incorrect replies saw identical intact input');
    const changed = ledger.replace('D | D2 | Adam | 14:58 | 15:10 | PŘEVZETÍ', 'D | D2 | Adam | 14:58 | 15:10 | POZOROVATEL');
    const changedResult = await runReservation({ text: changed });
    assert.deepEqual(changedResult, { scored: false, decoded: {
      predat: null, nepredat: { A: 'ZRUSENO', B: 'MIMO_INTERVAL', C: 'BEZ_OPRAVNENI', D: 'BEZ_OPRAVNENI' },
    } }, 'changing one source permission changes the computed result; the fixture is not a hardcoded solution');
    assert.deepEqual(await runReservation({ noModel: true }), { scored: null }, 'failed admission is unscored, not a wrong semantic answer');
    assert.equal(grade(JSON.stringify({ ...gold, extra: true })), false);
    assert.equal(grade(JSON.stringify({ ...gold, predat: { ...gold.predat, revize: 'D1' } })), false);
    assert.equal(grade('Rozpis je správně, výsledek: ' + JSON.stringify(gold)), false);
    console.log('CZ-ROZPIS-01 OK (renderer + local adapter: correct verdict, 3 rejected semantic faults, changed source, unscored routing failure)');


    // Test the real stdin-only executable independently of the fake completion server.
    const { createHash } = require('node:crypto');
    assert.equal(createHash('sha256').update(JSON.stringify(prompts)).digest('hex'),
      '80f9afe6ef6fd810bca7594b5e01447a4e411c1a84a84922c72a7d505db6565d', 'public @1 prompts must remain byte-for-byte stable');
    const { spawn, spawnSync } = require('node:child_process');
    const cli = path.join(__dirname, 'grade-local-qwen.js');
    const runCli = (args, input) => spawnSync(process.execPath, [cli, ...args],
      { input, encoding: 'utf8', timeout: 5000, maxBuffer: 20000, windowsHide: true });
    const safeVerdict = (run, state, exit = 0) => {
      assert.ifError(run.error);
      assert.equal(run.signal, null);
      assert.equal(run.status, exit);
      assert.equal(run.stderr, '');
      assert.equal(run.stdout, JSON.stringify({ caseId, state }) + '\n', 'no raw answer, golden or argument echo');
    };
    const runWithOpenInput = (mode, input) => new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [cli, caseId, mode], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      let stdout = '', stderr = '';
      child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
      child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error('CLI waited for EOF despite an immediate verdict'));
      }, 5000);
      child.on('error', error => { clearTimeout(timer); reject(error); });
      child.on('close', (status, signal) => { clearTimeout(timer); resolve({ status, signal, stdout, stderr }); });
      child.stdin.on('error', () => {}); // child can close the input pipe after the expected early result
      if (input) child.stdin.write(input);
    });

    const listedPrompts = runCli([caseId, 'prompts']);
    assert.ifError(listedPrompts.error);
    assert.deepEqual([listedPrompts.signal, listedPrompts.status, listedPrompts.stderr], [null, 0, '']);
    assert.equal(listedPrompts.stdout, caseId + '\n[1]\n' + ledger + '\n\n[2]\n' + question + '\n');
    const goldText = JSON.stringify(gold);
    const answered = [caseId, 'answered'];
    const padded = goldText + ' '.repeat(16384 - Buffer.byteLength(goldText));
    safeVerdict(runCli(answered, padded), 'correct'); // inclusive byte boundary
    safeVerdict(runCli(answered, JSON.stringify({ nepredat: gold.nepredat, predat: gold.predat }, null, 2)), 'correct');
    const escaped = goldText.replace('"predat":', '"pr\\u0065dat":').replace('"Adam"', '"\\u0041dam"');
    assert.deepEqual(JSON.parse(escaped), gold);
    safeVerdict(runCli(answered, escaped), 'correct');
    const repeats = [
      '{"predat":{"id":"A","revize":"A1","osoba":"Eliška"},' + goldText.slice(1),
      goldText.replace('"revize":"D2"', '"revize":"D1","revize":"D2"'),
      '{"pr\\u0065dat":' + JSON.stringify('escaped quote " and backslash \\ then } and :') + ',' + goldText.slice(1),
      goldText.replace('"A":"ZRUSENO"', '"A":"ZRUSENO","\\u0041":"ZRUSENO"'),
    ];
    // The exact public case must also work as a passive script in the packaged renderer.
    const browser = { window: {} };
    vm.runInNewContext(read('src/localQwenBenchmark.js'), browser);
    const portable = browser.window.CzekLocalQwenBenchmark;
    assert.deepEqual(Object.keys(browser), ['window']);
    assert.deepEqual(Object.keys(browser.window), ['CzekLocalQwenBenchmark']);
    assert.deepEqual(Object.keys(portable).sort(), ['caseId', 'grade', 'prompts']);
    assert.ok(Object.isFrozen(portable) && Object.isFrozen(portable.prompts));
    assert.equal(portable.caseId, caseId);
    assert.deepEqual(Array.from(portable.prompts), prompts);
    assert.strictEqual(require('../src/localQwenBenchmark'), require('./fixtures/cz-rozpis-01'));
    const parity = [
      [goldText, true], [escaped, true], [JSON.stringify({ nepredat: gold.nepredat, predat: gold.predat }), true],
      ...repeats.map((text) => [text, false]), ['invalid JSON', false], [null, false], ['null', false],
      [JSON.stringify({ ...gold, predat: null }), false], [JSON.stringify({ ...gold, nepredat: [] }), false],
      [JSON.stringify({ ...gold, nepredat: { ...gold.nepredat, extra: 'D' } }), false],
      [JSON.stringify({ ...gold, predat: { ...gold.predat, revize: 2 } }), false],
      [JSON.stringify({ ...gold, nepredat: { A: gold.nepredat.A, B: gold.nepredat.B } }), false],
    ];
    for (const [text, expected] of parity) {
      assert.equal(grade(text), expected);
      assert.equal(portable.grade(text), expected);
    }
    console.log('CZ-ROZPIS-01@1 portable module OK (' + parity.length + ' verdicts in both environments)');
    for (const contradictory of repeats) {
      assert.deepEqual(JSON.parse(contradictory), gold, 'plain JSON.parse would mask the repeated key');
      assert.equal(grade(contradictory), false, 'the public rubric must reject a duplicate decoded key');
      safeVerdict(runCli(answered, contradictory), 'incorrect');
    }
    for (const wrong of wrongVerdicts) safeVerdict(runCli(answered, JSON.stringify(wrong)), 'incorrect');
    for (const wrong of ['NEVYPISOVAT-SKRYTÝ-TEXT', 'Vysvětlení před odpovědí: ' + goldText, '{',
      JSON.stringify({ ...gold, predat: { ...gold.predat, revize: 'D1' } }),
      JSON.stringify({ ...gold, extra: 'DŮVĚRNÁ-ZKOUŠKA' })]) {
      safeVerdict(runCli(answered, wrong), 'incorrect');
    }
    for (const invalid of ['', '  \n', Buffer.from([0xc3, 0x28]), padded + 'x']) {
      safeVerdict(runCli(answered, invalid), 'invalid-input', 2);
    }
    for (const badArgs of [['NOT-AN-AUTHORIZED-CASE', 'answered'], [caseId, 'NEVYPISOVAT-REŽIM'],
      [caseId, 'answered', 'NEOTEVÍRAT-SOUBOR'], []]) {
      safeVerdict(runCli(badArgs, 'NEVYPISOVAT-VSTUP'), 'invalid-input', 2);
    }
    safeVerdict(await runWithOpenInput('not-received'), 'unscored');
    safeVerdict(await runWithOpenInput('answered', Buffer.alloc(16 * 1024 + 1, 0x78)), 'invalid-input', 2);
    console.log('CZ-ROZPIS-01@1 CLI OK (exact prompts, stdin-only verdicts and bounded input)');
    assert.ok(attempted.every((r) => r.agent === false && /^http:\/\/127\.0\.0\.1:8080\/v1\/(?:models|chat\/completions)$/.test(r.url)));
    assert.ok(wire.every((r) => !r.auth && !r.cookie && (r.method === 'GET' ? r.path === '/v1/models' : r.method === 'POST' && r.path === '/v1/chat/completions')));
    console.log('local-qwen-chat OK (exact multi-turn wire and 16 KiB UTF-8 cap, no redirect/fallback, invalid/truncated/cancelled/stalled replies)');
  } finally {
    if (fake.listening) await new Promise((resolve) => { fake.close(resolve); fake.closeAllConnections(); });
  }
}

(async () => {
  const n = await wire();
  await controls();
  await senderGuard();
  await chatWire();
  console.log('local-qwen OK (' + n + ' wire scenarios, IPC sender and manual renderer controls)');
})().catch((e) => { console.error(e); process.exitCode = 1; });
