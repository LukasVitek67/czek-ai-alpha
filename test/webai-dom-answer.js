'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const engine = fs.readFileSync(path.join(__dirname, '../src/webai/engine.js'), 'utf8');
const prompt = 'MĚŘ-07: Jaký je správný údaj?';
const answer = 'Správný údaj je −7. ✅';
const chrome = 'Nový chat\nVyhledat\nNastavení';
const popupSelector = '[role="dialog"],[class*="modal" i],[class*="popup" i],[class*="overlay" i]';

async function run({
  messages = {}, stop = false, popup = false, limit = false, stream = false,
  before = chrome, after, limitPattern, expectedSends = 1,
  beforeMessages = {}, transition = 'new', replaceDocument = false, captureFails = false, captureSlow = false,
} = {}) {
  let now = 0;
  let polled = 0;
  let sends = 0;
  let finishLateCapture;
  const clock = { now: () => now };
  const deadlines = new Set();
  const mod = { exports: {} };
  // Actual engine logic, with an isolated clock advanced by polling rather than real sleeps.
  vm.runInNewContext(engine, {
    module: mod,
    Buffer,
    Date: clock,
    setTimeout: (callback, ms) => {
      if (ms === 250) {
        const handle = {};
        deadlines.add(handle);
        if (captureSlow && finishLateCapture && !sends) {
          queueMicrotask(() => { if (deadlines.delete(handle)) { now += ms; callback(); } });
        }
        return handle; // resolved toy renderer calls should cancel this deadline
      }
      now += ms;
      polled += ms;
      assert.ok(polled <= 20, 'bounded fixture polling');
      queueMicrotask(callback);
    },
    clearTimeout: (handle) => { deadlines.delete(handle); },
  });
  const { ask, Page } = mod.exports;
  let activePage;
  const pageWindow = { unrelated: true };
  const makeNodes = (textMap) => Object.fromEntries(Object.entries(textMap)
    .map(([selector, texts]) => [selector, texts.map((innerText) => ({ innerText }))]));
  let nodes = makeNodes(beforeMessages);
  const sendButton = {
    disabled: false,
    click() {
      assert.ok(activePage);
      sends++;
      if (transition === 'new') nodes = makeNodes(messages);
      else if (transition === 'reveal') nodes['.primary'].pop();
      else if (transition === 'rewrite') nodes['.primary'][0].innerText = answer;
      else if (transition === 'whitespace') nodes['.primary'][0].innerText = ' \n' + answer + '\n ';
      if (replaceDocument) document = Object.create(document);
      if (stream) {
        activePage.streams.set('fixture', { method: 'POST', url: '/fixture', status: 200, mime: 'text/event-stream', done: true });
        activePage.bodies.set('fixture', Buffer.from('data: ' + JSON.stringify({ delta: answer }) + '\n\ndata: [DONE]\n\n'));
      }
    },
  };
  let document = {
    get body() { return { innerText: sends ? (after ?? (limit ? 'denní limit byl dosažen' : chrome)) : before }; },
    querySelector(selector) { return selector === '#fixture-stop' && stop ? {} : null; },
    querySelectorAll(selector) {
      if (selector === '#fixture-send') return [sendButton];
      if (selector === popupSelector) return popup ? [{ getClientRects: () => [{}] }] : [];
      if (!sends && captureFails && selector === '.primary') throw new Error('Synthetic baseline capture failure');
      return nodes[selector] || [];
    },
  };
  // No browser/network APIs: only stub transport/UI interaction at Page boundaries.
  // Keep actual guardState, domState, matching/parsing stream and ask decision path.
  const wc = {
    executeJavaScript: async (code) => {
      const evaluate = () => vm.runInNewContext(code, { Date: clock, document, window: pageWindow });
      if (captureSlow && code.includes('nodes=new WeakMap()')) {
        return new Promise((resolve) => { finishLateCapture = () => resolve(evaluate()); });
      }
      return evaluate();
    },
  };
  Object.assign(Page.prototype, {
    goto: async () => {},
    attach: async function () { activePage = this; },
    newChat: async () => false,
    consent: async () => 0,
    dismissPopups: async () => false,
    installRecorder: async () => true,
    findInput: async () => true,
    insertPrompt: async (_adapter, text) => {
      assert.equal(text, prompt);
      return { fallback: false };
    },
    continueGenerating: async () => false,
  });
  const result = await ask({
    adapter: { id: 'fixture', url: 'about:blank', messageSelectors: ['.primary'], stopSelectors: ['#fixture-stop'], sendSelectors: ['#fixture-send'], limitPattern },
    prompt,
    wc,
    opts: { timeoutMs: 8, pollMs: 1, stableMs: 2 },
  });
  assert.equal(sends, expectedSends, 'exact synthetic send clicks');
  if (captureSlow) {
    assert.equal(typeof finishLateCapture, 'function', 'scheduled capture remains outstanding');
    assert.ok(now >= 250, 'the capture deadline elapsed');
    finishLateCapture(); // finishes after ask's own cleanup attempt
  }
  assert.deepEqual(Object.getOwnPropertyNames(pageWindow), ['unrelated'], 'baseline leaves no state on the page');
  assert.equal(deadlines.size, 0, 'baseline leaves no pending renderer deadlines');
  return [result.ok, result.status, result.mode, result.text];
}

const timeout = [false, 'timeout', '', ''];
const dom = [true, 'ok', 'dom', answer];
const limited = [false, 'limit', '', ''];
const cases = [
  ['page chrome without assistant nodes is not an answer', {}, timeout],
  ['matched primary assistant text stays authoritative', { messages: { '.primary': ['Starší odpověď', answer], '.assistant-message': ['Jiný text'] } }, dom],
  ['recognized generic assistant node remains a valid DOM answer', { messages: { '.assistant-message': [answer] } }, dom],
  ['empty matched placeholder is not an answer', { messages: { '.primary': [''] } }, timeout],
  ['echoed prompt is not an answer', { messages: { '.primary': [prompt] } }, timeout],
  ['stop control still marks generation as ongoing', { messages: { '.primary': [answer] }, stop: true }, timeout],
  ['visible popup still blocks the DOM answer', { messages: { '.primary': [answer] }, popup: true }, timeout],
  ['quota signal remains detectable in page body after send', { limit: true }, [false, 'limit', '', '']],
  ['ordinary SSE answer is preserved without DOM nodes', { stream: true }, [true, 'ok', 'stream', answer]],
  ['unchanged assistant node is not a new answer', { beforeMessages: { '.primary': [answer] }, transition: 'keep' }, timeout],
  ['whitespace-only changes do not make an old assistant node new', { beforeMessages: { '.primary': [answer] }, transition: 'whitespace' }, timeout],
  ['older assistant node revealed by removal is not a new answer', { beforeMessages: { '.primary': [answer, 'Poslední stará odpověď'] }, transition: 'reveal' }, timeout],
  ['new node with the same answer remains usable', { beforeMessages: { '.primary': [answer] }, messages: { '.primary': [answer] } }, dom],
  ['changed text in a reused assistant node remains usable', { beforeMessages: { '.primary': ['Starší odpověď'] }, transition: 'rewrite' }, dom],
  ['another document cannot borrow the previous baseline', { replaceDocument: true, messages: { '.primary': [answer] } }, timeout],
  ['failed baseline capture cannot produce a DOM-only answer', { captureFails: true, messages: { '.primary': [answer] } }, timeout],
  ['failed baseline capture does not block the genuine SSE answer', { captureFails: true, stream: true }, [true, 'ok', 'stream', answer]],
  ['timed-out capture cannot reinsert page state after a successful SSE answer', { captureSlow: true, stream: true }, [true, 'ok', 'stream', answer]],
  ['standalone Czech limit prevents sending', { before: 'Překročen limit', expectedSends: 0 }, limited],
  ['uppercase Czech limit with CRLF and punctuation prevents sending', { before: 'Nastavení\r\n \tPŘEKROČEN \tLIMIT! \r\nNový chat', expectedSends: 0 }, limited],
  ['standalone Czech limit after send stops instead of returning a DOM reply', { after: 'Nastavení\nPřekročen limit.\nNápověda', messages: { '.primary': [answer] } }, limited],
  ['English daily limit remains recognized', { before: 'Daily limit', expectedSends: 0 }, limited],
  ['other existing Czech status remains recognized', { before: 'Zkus to zítra', expectedSends: 0 }, limited],
  ['negated Czech prose is not a limit', { before: 'Dnes nebyl překročen limit.', messages: { '.primary': [answer] } }, dom],
  ['inline Czech description is not a limit', { after: 'Návod vysvětluje stav: Překročen limit.', messages: { '.primary': [answer] } }, dom],
  ['Czech line with a trailing word is not a standalone status', { before: 'Překročen limitovaný rozpočet?', messages: { '.primary': [answer] } }, dom],
  ['a standalone question is not a limit', { before: 'Překročen limit?', messages: { '.primary': [answer] } }, dom],
  ['erroneous vertical-tab match is no longer a limit', { before: 'p\vřekrocen limit', messages: { '.primary': [answer] } }, dom],
  ['custom limit override still detects its own status', { after: 'Vlastní rozsah', limitPattern: /vlastní rozsah/i }, limited],
  ['custom override still replaces the default', { before: 'Překročen limit', limitPattern: /vlastní rozsah/i, messages: { '.primary': [answer] } }, dom],
];

(async () => {
  let failures = 0;
  for (const [label, opts, expected] of cases) {
    try { assert.deepEqual(await run(opts), expected); console.log('OK ' + label); }
    catch (e) { failures++; console.error('FAIL ' + label + ': ' + e.message); }
  }
  assert.equal(failures, 0, failures + '/' + cases.length + ' WebAI output scenarios failed');
  console.log('webai-dom-answer OK (' + cases.length + ' scenarios)');
})().catch((e) => { console.error(e.message); process.exitCode = 1; });
