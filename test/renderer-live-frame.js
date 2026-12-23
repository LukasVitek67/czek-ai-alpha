'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../src/renderer/app.js'), 'utf8');
function section(start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, 'renderer functions to test');
  return source.slice(from, to);
}
const code = section('function addAssistant(', '\nfunction fillTool(') +
  section('function addNote(', '\nfunction alertNote(') +
  section('function scrollDown(', '\nfunction showPermission(');

function el(tag, classes = '', textContent = '') {
  const names = new Set((classes || '').split(/\s+/).filter(Boolean));
  return {
    tag, textContent, style: {}, children: [], parentNode: null, innerHTML: '',
    focus() {},
    classList: {
      add: (name) => names.add(name),
      remove: (name) => names.delete(name),
      contains: (name) => names.has(name),
    },
    append(...children) { for (const child of children) this.insertBefore(child, null); },
    insertBefore(child, reference) {
      if (reference !== null && reference.parentNode !== this) throw new Error('reference node is not a child');
      child.remove();
      const at = reference === null ? this.children.length : this.children.indexOf(reference);
      this.children.splice(at, 0, child);
      child.parentNode = this;
    },
    remove() {
      if (!this.parentNode) return;
      const siblings = this.parentNode.children;
      siblings.splice(siblings.indexOf(this), 1);
      this.parentNode = null;
    },
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; },
    querySelectorAll(selector) {
      const classes = selector.split(',').map(s => s.trim().slice(1));
      return this.children.flatMap(child => [
        ...(classes.some(name => child.classList.contains(name)) ? [child] : []), ...child.querySelectorAll(selector),
      ]);
    },
  };
}

function fixture(locale = 'cs') {
  const dict = require('../src/i18n')._dict;
  const lang = locale === 'en' ? 1 : 0;
  const suffix = dict['chat.textTools'][lang];
  const frames = [];
  const log = el('div');
  let status = '';
  const sessionId = 'synthetic-chat';
  const { onEvent, addAssistant, addUser } = vm.runInNewContext(
    code + section('function addUser(', '\nfunction addAssistant(') + '\n;({ onEvent, addAssistant, addUser });', {
    S: { sessionId, live: null, tools: new Map() },
    $: (selector) => { assert.equal(selector, '#log'); return log; },
    t: (key, vars) => key === 'chat.textTools' ? suffix
      : key === 'chat.instructionsClipped' ? dict[key]?.[lang].replace('{files}', vars.files)
      : key === 'chat.noVisibleAnswer' ? dict[key]?.[lang]
      : key + (vars ? ':' + Object.values(vars).join('/') : ''),
    md: (content) => 'md:' + content,
    clearWelcome() {},
    setStatus(value) { status = value; },
    el, stick: true,
    requestAnimationFrame: (fn) => frames.push(fn),
  });
  const event = (type, props) => onEvent({ sessionId, type, ...props });
  return {
    start(model = 'Model A', textMode = false) { event('assistant_start', { model, textMode }); return log.children.at(-1); },
    blank: () => addAssistant('').wrap, user: addUser,
    event, frames, status: () => status,
    after: (w) => log.children[log.children.indexOf(w) + 1],
    warningNodes: () => log.children.map(w => w.querySelector('.note')).filter(n => n?.classList.contains('warn')),
    warnings: () => log.children.map((w) => w.querySelector('.note')).filter((n) => n?.classList.contains('warn')).map((n) => n.textContent),
    flush() { while (frames.length) frames.shift()(); },
  };
}

const usage = { total_tokens: 31, prompt_tokens: 24, completion_tokens: 7 };
const tool = { id: 'tool-1', name: 'read_file', args: { path: 'example.txt' } };
let failed = 0;
function check(name, run) {
  try { run(); console.log('OK ' + name); }
  catch (error) { failed++; console.error('FAIL ' + name + ': ' + (error.message || error)); }
}

check('first visible same-model retry restores its model label and ignores discarded frames', () => {
  const f = fixture();
  const discarded = f.start();
  f.event('delta', { text: 'Odstraněný návrh.' });
  f.event('discard');
  assert.equal(discarded.parentNode, null);
  const retry = f.start();
  f.event('assistant_done', { content: 'Platná odpověď.' });
  f.flush();
  assert.equal(retry.querySelector('.who').textContent, 'Model A');
  assert.notEqual(retry.querySelector('.who').style.display, 'none');
  assert.equal(retry.querySelector('.md').innerHTML, 'md:Platná odpověď.');
});

check('discard leaves the last retained model as the deduplication baseline', () => {
  for (const [prior, expectedHidden] of [['Model A', true], ['Model B', false]]) {
    const f = fixture();
    const retained = f.start(prior);
    f.event('assistant_done', { content: 'Platná předchozí odpověď.' });
    f.start('Model A');
    f.event('discard');
    const retry = f.start('Model A');
    assert.ok(retained.parentNode);
    assert.notEqual(retained.querySelector('.who').style.display, 'none');
    assert.equal(retry.querySelector('.who').style.display === 'none', expectedHidden);
  }
});

check('blank assistant blocks neither claim a label nor erase a retained attribution', () => {
  const f = fixture();
  f.start('Model B');
  f.event('assistant_done', { content: 'Platná odpověď.' });
  const blank = f.blank();
  f.start('Model A');
  f.event('discard');
  const again = f.start('Model B');
  assert.equal(again.querySelector('.who').style.display, 'none');
  assert.equal(blank.querySelector('.who').textContent, '');
  assert.ok(blank.parentNode);
  f.event('assistant_done', { content: 'Druhá platná odpověď.' });
  const unlabeled = f.start('');
  f.event('discard');
  assert.equal(unlabeled.parentNode, null);
  assert.equal(f.start('Model B').querySelector('.who').style.display, 'none');
});

check('discard ignores another session and preserves the translated text-tools label on retry', () => {
  for (const [locale, suffix] of [['cs', ' · textové nástroje'], ['en', ' · text tools']]) {
    const f = fixture(locale);
    const first = f.start('Model A', true);
    f.event('discard', { sessionId: 'other-chat' });
    assert.ok(first.parentNode);
    f.event('discard');
    const retry = f.start('Model A', true);
    assert.equal(retry.querySelector('.who').textContent, 'Model A' + suffix);
    assert.notEqual(retry.querySelector('.who').style.display, 'none');
  }
});

check('a discard does not overwrite a later user-turn reset of the attribution cache', () => {
  const f = fixture();
  f.start('Model A');
  f.event('assistant_done', { content: 'Předchozí výměna.' });
  f.start('Model B');
  f.user('Nové zadání.');
  f.event('discard');
  assert.notEqual(f.start('Model A').querySelector('.who').style.display, 'none');
});

check('prepared instruction notice is localized plain text for the current chat only', () => {
  for (const [locale, expected] of [
    ['cs', 'Při přípravě dotazu Czek AI zkrátil pokyny v souborech: AGENTS.md, .github/copilot-instructions.md.'],
    ['en', 'Czek AI shortened project instructions while preparing the request: AGENTS.md, .github/copilot-instructions.md.'],
  ]) {
    const f = fixture(locale);
    f.event('assistant_start', { model: 'Other', sessionId: 'other-chat', clippedInstructions: ['QWEN.md'] });
    f.event('assistant_start', { model: 'Model A', clippedInstructions: 'AGENTS.md' });
    f.event('assistant_start', { model: 'Model A', clippedInstructions: ['<img src=x>', '/abs/AGENTS.md', {}, null] });
    assert.deepEqual(f.warnings(), []);
    f.event('assistant_start', { model: 'Model B', clippedInstructions: ['.github/copilot-instructions.md',
      'AGENTS.md', 'AGENTS.md', '<img src=x>', '../CLAUDE.md', 'agents.md', { name: 'QWEN.md' }] });
    assert.deepEqual(f.warnings(), [expected]);
    const note = f.warningNodes()[0];
    assert.equal(note.innerHTML, '');
    assert.equal(f.after(note.parentNode).querySelector('.who').textContent, 'Model B');
    f.event('discard');
    assert.deepEqual(f.warnings(), [expected], 'the note describes preparation, even if the answer is discarded');
  }
});

check('ordinary frames paint buffered text and reasoning', () => {
  const f = fixture();
  const msg = f.start();
  f.event('delta', { text: 'První část' });
  f.event('reasoning', { text: 'První úvaha' });
  assert.equal(f.frames.length, 1, 'one paint per frame');
  f.flush();
  assert.equal(msg.querySelector('.md').innerHTML, 'md:První část');
  assert.ok(msg.querySelector('.md').classList.contains('cursor'));
  assert.equal(msg.querySelector('.think').children[1].textContent, 'První úvaha');
});

check('held frame cannot replace final answer or restore its cursor during tool work', () => {
  const f = fixture();
  const msg = f.start();
  const body = msg.querySelector('.md');
  f.event('reasoning', { text: 'Nejdřív ' });
  f.flush();
  f.event('reasoning', { text: 'ověřím.' });
  const fence = '\n\n' + '```json\n' + JSON.stringify({ name: tool.name, arguments: tool.args }) + '\n```';
  f.event('delta', { text: 'Ověřený výsledek.' + fence });
  f.event('assistant_done', { content: 'Ověřený výsledek.', usage, hasTools: true });
  f.event('tool_call', tool);
  f.flush();
  assert.equal(body.innerHTML, 'md:Ověřený výsledek.');
  assert.ok(!body.classList.contains('cursor'));
  assert.equal(msg.querySelector('.who').title, 'chat.tokens:24/7');
  assert.equal(msg.querySelector('.think').children[1].textContent, 'Nejdřív ověřím.');
  assert.equal(msg.querySelector('.tool')._name, 'read_file');
});

check('tool-only completion retains reasoning without touching removed body', () => {
  const f = fixture();
  const msg = f.start();
  const body = msg.querySelector('.md');
  f.event('reasoning', { text: 'Potřebuji podklad.' });
  f.event('assistant_done', { content: '', usage, hasTools: true });
  f.event('tool_call', tool);
  f.flush();
  assert.equal(body.parentNode, null);
  assert.equal(body.innerHTML, '');
  assert.ok(!body.classList.contains('cursor'));
  assert.equal(msg.querySelector('.think').children[1].textContent, 'Potřebuji podklad.');
  assert.equal(msg.querySelector('.tool')._name, 'read_file');
});

check('late stream events after finalization do not revive the body or writing status', () => {
  const f = fixture();
  const msg = f.start();
  const body = msg.querySelector('.md');
  f.event('assistant_done', { content: '', hasTools: true });
  f.event('status', { text: 'Čekám na nástroj' });
  f.event('delta', { text: 'Starý stream' });
  f.event('reasoning', { text: 'Stará úvaha' });
  f.flush();
  assert.equal(body.parentNode, null);
  assert.equal(body.innerHTML, '');
  assert.equal(msg.querySelector('.think'), null);
  assert.equal(f.status(), 'Čekám na nástroj');
});

check('an old callback leaves the new block to its own frame', () => {
  const f = fixture();
  const a = f.start();
  f.event('delta', { text: 'Starý blok' });
  const paintA = f.frames.shift();
  f.event('discard');
  assert.equal(a.parentNode, null);
  const b = f.start('Model B');
  f.event('delta', { text: 'Nový blok' });
  paintA();
  assert.equal(a.querySelector('.md').innerHTML, '');
  assert.equal(b.querySelector('.md').innerHTML, '');
  f.flush();
  assert.equal(b.querySelector('.md').innerHTML, 'md:Nový blok');
});

check('only a current explicitly limited answer renders one warning and keeps its text', () => {
  const f = fixture();
  const msg = f.start();
  f.event('delta', { text: 'Návrh' });
  f.event('assistant_done', { sessionId: 'stale-chat', content: 'Cizí odpověď', outputTruncated: true });
  assert.equal(f.warnings().length, 0);
  f.event('assistant_done', { content: 'MĚŘ-07: výsledek je', outputTruncated: true, usage });
  f.event('assistant_done', { content: 'Opakovaná událost', outputTruncated: true });
  f.flush();
  assert.equal(msg.querySelector('.md').innerHTML, 'md:MĚŘ-07: výsledek je');
  assert.equal(msg.querySelector('.who').title, 'chat.tokens:24/7');
  assert.ok(!msg.querySelector('.md').classList.contains('cursor'));
  assert.deepStrictEqual(f.warnings(), ['oc.outputTruncated']);
  assert.ok(f.after(msg).querySelector('.note').classList.contains('warn'));
});

check('a current direct completion without visible text gets one passive localized warning', () => {
  for (const [locale, text] of [
    ['cs', 'Czek AI nemá textovou odpověď k zobrazení. Můžeš zkusit kratší přímý dotaz.'],
    ['en', 'There is no text answer to display. You can try a shorter, direct prompt.'],
  ]) {
    const f = fixture(locale);
    const terminal = { content: '', hasTools: false, noVisibleAnswer: true };
    f.event('assistant_done', terminal);
    assert.deepEqual(f.warnings(), [], 'no live view');
    f.start();
    f.event('discard');
    f.event('assistant_done', terminal);
    assert.deepEqual(f.warnings(), [], 'discarded completion should not report again');
    const msg = f.start('Current');
    f.event('reasoning', { text: 'Stejný dřívější mezikrok.' });
    f.event('assistant_done', { ...terminal, sessionId: 'stale-chat' });
    assert.deepEqual(f.warnings(), []);
    f.event('assistant_done', { ...terminal, usage, reasoning: 'NEZOBRAZOVAT-PŘÍDAVNÝ-TEXT' });
    f.event('assistant_done', terminal);
    f.flush();
    assert.equal(msg.querySelector('.md'), null);
    assert.equal(msg.querySelector('.think').children[1].textContent, 'Stejný dřívější mezikrok.');
    assert.equal(msg.querySelector('.who').title, 'chat.tokens:24/7');
    assert.deepEqual(f.warnings(), [text]);
    const note = f.after(msg).querySelector('.note');
    assert.equal(note.innerHTML, '');
    assert.equal(note.textContent, text);
  }
  for (const ev of [
    { content: '', hasTools: false }, { content: '', hasTools: false, noVisibleAnswer: 'true' },
    { content: '', hasTools: true, noVisibleAnswer: true },
    { content: 'Skutečný výstup.', hasTools: false, noVisibleAnswer: true },
  ]) {
    const f = fixture();
    f.start();
    f.event('assistant_done', ev);
    assert.deepEqual(f.warnings(), []);
  }
});

check('an ordinary complete answer does not render a limit warning', () => {
  const f = fixture();
  f.start();
  f.event('assistant_done', { content: 'Hotovo.' });
  f.flush();
  assert.deepStrictEqual(f.warnings(), []);
});

function deferred() {
  let resolve, reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

function sendFixture(sessionId = null, holdRefresh = false) {
  const inputEvents = new Map();
  let inputFocus = 0;
  const input = { value: 'Prosím pokračuj podle českého zadání.', style: {}, scrollHeight: 40,
    focus() { inputFocus++; }, addEventListener(type, listener) { inputEvents.set(type, listener); } };
  const log = el('div');
  let html = '', renders = 0, listings = 0, settingsCloses = 0;
  Object.defineProperty(log, 'innerHTML', {
    get: () => html,
    set(value) { html = value; for (const child of [...log.children]) child.remove(); },
  });
  let sendDisabled, onNextUnlock;
  const submitButton = {
    get disabled() { return sendDisabled; },
    set disabled(value) { sendDisabled = value; if (!value) onNextUnlock?.(); },
  };
  const nodes = { '#input': input, '#cwdBtn': {}, '#newChat': {}, '#sendBtn': submitButton, '#stopBtn': {}, '#status': {}, '#modeSel': { value: 'ask' }, '#log': log };
  const S = { sessionId, cwd: '/fixture', settings: { model: 'auto' }, running: new Set(), live: null, tools: new Map() };
  const calls = [], errors = [], openings = [], pickers = [], frames = [], permissions = [];
  const refresh = deferred(), listing = deferred(), refreshedView = deferred();
  const IPC = {
    send(args) {
      const ack = deferred();
      calls.push({ args, ...ack });
      return ack.promise;
    },
    getSession(id) {
      const load = deferred();
      openings.push({ id, ...load });
      return load.promise;
    },
    pickWorkspace(cwd) {
      const choice = deferred();
      pickers.push({ cwd, ...choice });
      return choice.promise;
    },
    setSettings: async (patch) => ({ ...S.settings, ...patch }),
    listSessions() {
      listings++;
      refresh.resolve();
      return holdRefresh ? listing.promise : Promise.resolve([]);
    },
    listModels: async () => ({ cooling: {}, autoOrder: [] }),
    replyPermission(...args) { permissions.push(args); },
  };
  const senderCode = code + section('function fillTool(', '\nfunction addNote(') +
    section('function showPermission(', '\n// ---------------------------------------------------------------- odesílání') + section('function addUser(', '\nfunction addAssistant(') +
    section('function renderCwd()', '\nfunction modelLabel(') +
    section('async function refreshSessions()', '\nfunction renderSessions(') +
    section('function newChat()', '\n// ---------------------------------------------------------------- vykreslování zpráv') +
    section('function setStatus(t)', "\n$('#sendBtn').onclick = sendMessage;") +
    section('function autoGrow()', "\ndocument.addEventListener('keydown',");
  const fn = vm.runInNewContext(senderCode + '\n;({ sendMessage, openSession, onEvent, updateRunning, renderCwd });', {
    S, $: (selector) => nodes[selector], window: { api: IPC, innerHeight: 500 }, t: (k) => k,
    renderSessions() { renders++; if (listings) refreshedView.resolve(); },
    closeSettings() { settingsCloses++; }, alertNote() {}, showWelcome() { log.innerHTML = 'welcome'; },
    clearWelcome() {}, el, stick: true, md: (text) => 'md:' + text, esc: (text) => String(text), addError(text) { errors.push(text); },
    requestAnimationFrame: (fn) => frames.push(fn),
  });
  fn.renderCwd();
  fn.updateRunning();
  const submitted = () => log.children.map((w) => w.children[0].textContent);
  return {
    S, input, calls, errors, send: fn.sendMessage, submitted, open: fn.openSession,
    openings, pickers, permissions, newChat: nodes['#newChat'].onclick, pick: nodes['#cwdBtn'].onclick,
    edit(value) { input.value = value; inputEvents.get('input')({ target: input }); },
    inputFocus: () => inputFocus,
    nextUnlock: () => new Promise(resolve => { onNextUnlock = resolve; }),
    event: (type, props = {}) => fn.onEvent({ sessionId: S.sessionId, type, ...props }),
    flush() { while (frames.length) frames.shift()(); },
    settingsCloses: () => settingsCloses,
    transcript: () => log.children.flatMap((w) => {
      const note = w.querySelector('.note'), body = w.querySelector('.md');
      return note ? [[note.textContent, note.classList.contains('warn')]] : body ? [body.innerHTML] : [];
    }),
    view: () => ({ sid: S.sessionId, cwd: S.cwd, cwdLabel: nodes['#cwdBtn'].textContent, log: submitted(), html,
      live: S.live, tools: [...S.tools], status: nodes['#status'].textContent, renders, listings }),
    idle: (id) => fn.onEvent({ type: 'idle', sessionId: id }),
    setStatus: (status) => { nodes['#status'].textContent = status; },
    status: () => nodes['#status'].textContent,
    buttons: () => [nodes['#sendBtn'].disabled, nodes['#stopBtn'].hidden],
    refresh: refresh.promise, refreshedView: refreshedView.promise, finishRefresh: () => listing.resolve([]),
  };
}

async function checkSend(name, run) {
  let watchdog;
  try {
    await Promise.race([
      Promise.resolve().then(run),
      // A pending promise alone would let Node exit before running the assertions.
      new Promise((_, reject) => {
        watchdog = setTimeout(() => reject(new Error('async renderer fixture did not settle')), 1000);
      }),
    ]);
    console.log('OK ' + name);
  } catch (error) { failed++; console.error('FAIL ' + name + ': ' + (error.message || error)); }
  finally { clearTimeout(watchdog); }
}

const savedChat = (cwd, text) => ({ cwd, messages: [{ role: 'user', content: text }] });

(async () => {
  await checkSend('reopening a saved built-in chat restores exactly the previously marked visible warning', async () => {
    const f = sendFixture('home');
    const reply = (content, extra) => ({ role: 'assistant', model: 'Model A', content, ...extra });
    const saved = { cwd: '/saved', messages: [
      { role: 'user', content: 'Zachovej původní přepis.', outputTruncated: true },
      reply('Používám nástroj.', { outputTruncated: true, tool_calls: [
        { id: 'test-only', type: 'function', function: { name: 'fixture_no_action', arguments: '{}' } },
      ] }),
      reply('Viditelná část odpovědi…', { outputTruncated: true }),
      reply('Obyčejná odpověď.', { outputTruncated: false }),
      reply('Řetězec není důkaz.', { outputTruncated: 'true' }),
      reply('Starší záznam bez příznaku.', { finishReason: 'length' }),
      reply(' \t', { outputTruncated: true }),
      reply('', { outputTruncated: true, audio: { ignored: true } }),
    ] };
    const expected = ['md:Používám nástroj.', 'md:Viditelná část odpovědi…', ['oc.outputTruncated', true],
      'md:Obyčejná odpověď.', 'md:Řetězec není důkaz.', 'md:Starší záznam bez příznaku.', 'md: \t'];
    for (let i = 0; i < 2; i++) {
      const open = f.open('saved');
      f.openings.at(-1).resolve(JSON.parse(JSON.stringify(saved)));
      await open;
      assert.deepEqual(f.transcript(), expected, 'one warning follows only the originally marked assistant text');
      assert.ok(f.S.tools.has('test-only'), 'an ineligible tool step still renders its tool');
    }
  });

  await checkSend('staying on the active sidebar row keeps the live reply through completion', async () => {
    const f = sendFixture('A');
    const send = f.send();
    f.calls[0].resolve({ sessionId: 'A' });
    await send;
    f.event('assistant_start', { model: 'Model A' });
    f.event('delta', { text: 'Živý začátek.' });
    f.flush();
    const live = f.S.live;
    assert.deepEqual(f.transcript(), ['md:Živý začátek.']);

    const stay = f.open('A');
    f.openings[0]?.resolve(savedChat('/stale-A', 'Disková kopie bez živé odpovědi'));
    await stay;
    const afterClick = f.S.live;
    f.event('delta', { text: ' A konec.' });
    f.event('assistant_done', { content: 'Živý začátek. A konec.' });
    f.idle('A');
    f.flush();
    assert.deepEqual(f.transcript(), ['md:Živý začátek. A konec.'], 'the real terminal handler still renders the final reply exactly once');
    assert.equal(afterClick, live);
    assert.deepEqual(f.openings, [], 'no saved transcript requested for the busy active chat');
    assert.equal(f.settingsCloses(), 1);
    assert.deepEqual(f.buttons(), [false, true]);
  });

  await checkSend('staying on a running chat keeps the unapproved permission card and tool node', async () => {
    const f = sendFixture('A');
    f.S.running.add('A');
    f.event('assistant_start', { model: 'Model A' });
    const tool = { id: 'fixture-action', name: 'fixture_no_action', args: {} };
    f.event('tool_call', tool);
    f.event('permission', { ...tool, reqId: 'fixture-permission' });
    const row = f.S.tools.get(tool.id), card = row.querySelector('.perm');
    assert.ok(card && row.parentNode);
    assert.equal(f.status(), 'chat.waitPerm');
    const stay = f.open('A');
    f.openings[0]?.resolve(savedChat('/stale-A', 'Starší přepis'));
    await stay;
    assert.ok(f.S.tools.get(tool.id) === row, 'same tool node, not a rebuilt saved snapshot');
    assert.ok(row.querySelector('.perm') === card, 'same, still unapproved permission card');
    assert.ok(row.parentNode === f.S.live.wrap, 'tool still belongs to the live reply');
    assert.equal(f.status(), 'chat.waitPerm');
    assert.deepEqual(f.permissions, [], 'no action was approved or sent by clicking the session');
  });

  await checkSend('staying on the active chat before send acknowledgment keeps its unsaved prompt', async () => {
    const f = sendFixture('A');
    f.input.value = 'Právě odeslaný český dotaz.';
    const send = f.send();
    assert.equal(f.S.running.has('A'), false, 'still pending, not yet acknowledged as running');
    const stay = f.open('A');
    f.openings[0]?.resolve(savedChat('/stale-A', 'Starší přepis'));
    await stay;
    f.calls[0].resolve({ sessionId: 'A' });
    await send;
    assert.deepEqual(f.submitted(), ['Právě odeslaný český dotaz.']);
    assert.equal(f.openings.length, 0);
    assert.deepEqual(f.buttons(), [true, false]);
  });

  await checkSend('explicitly staying on running A supersedes a previously started sidebar load for B', async () => {
    const f = sendFixture('A');
    f.S.running.add('A');
    f.event('assistant_start', { model: 'Model A' });
    f.event('delta', { text: 'Zůstávám u A.' });
    f.flush();
    const visible = f.view();
    const older = f.open('B');
    const stay = f.open('A');
    f.openings[1]?.resolve(savedChat('/stale-A', 'Starší A'));
    f.openings[0].resolve(savedChat('/B', 'Nechtěný B'));
    await Promise.all([older, stay]);
    assert.deepEqual(f.openings.map(({ id }) => id), ['B']);
    assert.deepEqual(f.view(), visible);
    assert.deepEqual(f.transcript(), ['md:Zůstávám u A.']);
    assert.equal(f.settingsCloses(), 2, 'every click still closes settings once');
  });

  await checkSend('idle same-session and genuinely different sidebar selections still load normally', async () => {
    const f = sendFixture('A');
    f.S.live = { text: 'Samotný zbytek bubliny neznamená běžící relaci.' };
    const same = f.open('A');
    assert.equal(f.openings[0]?.id, 'A');
    f.openings[0].resolve(savedChat('/A', 'Uložený A'));
    await same;
    assert.deepEqual(f.submitted(), ['Uložený A']);
    f.S.running.add('A');
    const other = f.open('B');
    assert.equal(f.openings[1]?.id, 'B');
    f.openings[1].resolve(savedChat('/B', 'Uložený B'));
    await other;
    assert.deepEqual([f.S.sessionId, f.submitted()], ['B', ['Uložený B']]);
    assert.equal(f.settingsCloses(), 2);
  });

  await checkSend('a delayed sidebar response cannot replace a newly opened chat', async () => {
    const f = sendFixture('home');
    const old = f.open('A'), latest = f.open('B');
    assert.deepEqual(f.openings.map(({ id }) => id), ['A', 'B']);
    f.openings[1].resolve(savedChat('/B', 'Přepis B'));
    await latest;
    f.S.live = { text: 'Obsah živé odpovědi B' };
    f.S.tools.set('working-B', { active: true });
    f.setStatus('Píše B');
    const visible = f.view();
    assert.deepEqual([visible.sid, visible.cwd, visible.cwdLabel, visible.log], ['B', '/B', '/B', ['Přepis B']]);
    f.openings[0].resolve(savedChat('/A', 'Starý přepis A'));
    await old;
    assert.deepEqual(f.view(), visible, 'a stale result cannot clear newer transcript, live state, tools or status');
  });

  await checkSend('sidebar A–B–A accepts only the latest load even for an equal ID', async () => {
    const f = sendFixture('home');
    const a1 = f.open('A'), b = f.open('B'), a2 = f.open('A');
    const before = f.view();
    f.openings[0].resolve(savedChat('/old-A', 'A1'));
    f.openings[1].resolve(savedChat('/old-B', 'B'));
    await Promise.all([a1, b]);
    assert.deepEqual(f.view(), before, 'neither older result can render while A2 is loading');
    f.openings[2].resolve(savedChat('/new-A', 'A2'));
    await a2;
    assert.deepEqual([f.S.sessionId, f.S.cwd, f.submitted()], ['A', '/new-A', ['A2']]);
  });

  await checkSend('New cancels a pending open even from an already empty view', async () => {
    const f = sendFixture();
    const old = f.open('A');
    f.newChat();
    const welcome = f.view();
    assert.deepEqual([welcome.sid, welcome.html, welcome.log], [null, 'welcome', []]);
    f.openings[0].resolve(savedChat('/A', 'Zapomenutý přepis'));
    await old;
    assert.deepEqual(f.view(), welcome);
  });

  const recoveryAnswer = { role: 'assistant', content: 'Ověřená česká odpověď: −27.', model: 'fixture/model',
    outputTruncated: true, reasoning: 'Dřívější mezikrok byl uložen.' };
  const recoveredEvent = { sessionId: 'A', content: recoveryAnswer.content, model: recoveryAnswer.model,
    outputTruncated: true, hasTools: false };
  const renderSettled = () => new Promise(resolve => setImmediate(resolve));
  async function backgroundTurn() {
    const f = sendFixture('A');
    const question = 'Jaká je ověřená hodnota?';
    f.edit(question);
    const send = f.send();
    f.calls[0].resolve({ sessionId: 'A' });
    await send;
    const b = f.open('B');
    f.openings[0].resolve(savedChat('/B', 'Přepis B'));
    await b;
    f.event('assistant_start', { sessionId: 'A', model: recoveryAnswer.model });
    const original = { id: 'A', ...savedChat('/A', question) };
    const fresh = { ...original, messages: [...original.messages, recoveryAnswer] };
    return { f, original, fresh };
  }

  async function reopenWhileRunning(f, original) {
    const opening = f.open('A');
    f.openings[1].resolve(original);
    await opening;
    assert.equal(f.S.sessionId, 'A');
    assert.equal(f.S.live, null);
  }

  await checkSend('return to a running chat restores an otherwise missed final answer once, only after idle', async () => {
    const { f, original, fresh } = await backgroundTurn();
    await reopenWhileRunning(f, original);
    f.edit('Neposlaný český koncept v A.');
    f.event('assistant_done', recoveredEvent);
    assert.equal(f.openings.length, 2);
    assert.deepEqual(f.transcript(), []);
    f.idle('A');
    assert.deepEqual(f.openings.map(({ id }) => id), ['B', 'A', 'A'], 'idle requests one authoritative saved transcript');
    f.idle('A');
    assert.equal(f.openings.length, 3, 'duplicate idle never consumes a second read');
    const historicalCall = { id: 'fixture-r104-read', type: 'function',
      function: { name: 'read_file', arguments: '{"path":"synthetic-104.txt"}' } };
    const withTools = { ...fresh, messages: [...original.messages,
      { role: 'assistant', model: recoveryAnswer.model, content: 'Dřívější nástrojový krok.', tool_calls: [historicalCall] },
      { role: 'tool', tool_call_id: historicalCall.id, name: 'read_file', ok: true, content: '3→SCHVÁLENO=−27' },
      { role: 'assistant', model: recoveryAnswer.model, content: null, tool_calls: [
        { id: 'fixture-diff-104', type: 'function', function: { name: 'edit_file', arguments: '{"path":"fixture-only.txt"}' } },
      ] },
      { role: 'tool', tool_call_id: 'fixture-diff-104', ok: true, content: 'Historický výstup',
        display: { kind: 'diff', diff: [{ t: '+', n: 3, s: 'Platný rozdíl.' }] } },
      recoveryAnswer,
    ] };
    f.openings[2].resolve(withTools);
    await renderSettled();
    assert.deepEqual(f.transcript(), ['md:Dřívější nástrojový krok.', 'md:' + recoveryAnswer.content, ['oc.outputTruncated', true]]);
    assert.equal(f.S.tools.get(historicalCall.id)?.querySelector('.out')?.textContent, '3→SCHVÁLENO=−27');
    assert.equal(f.S.tools.get('fixture-diff-104')?.querySelector('.diff')?.children[0]?.innerHTML,
      '<span class="n">3</span>+ Platný rozdíl.');
    assert.deepEqual(f.permissions, [], 'saved tool results are only displayed, never rerun or approved');
    assert.equal(f.input.value, 'Neposlaný český koncept v A.');
    assert.equal(f.inputFocus(), 0);
    assert.equal(f.calls.length, 1);
    assert.equal(f.settingsCloses(), 2, 'the passive read never reopens settings/navigation');
  });

  await checkSend('terminal and idle during the pending sidebar read are recovered after selecting A', async () => {
    const { f, original, fresh } = await backgroundTurn();
    const opening = f.open('A');
    f.event('assistant_done', recoveredEvent);
    f.idle('A');
    assert.equal(f.S.sessionId, 'B');
    assert.equal(f.openings.length, 2, 'do not fetch or paint another chat during the pending selection');
    f.openings[1].resolve(original);
    await opening;
    assert.deepEqual(f.openings.map(({ id }) => id), ['B', 'A', 'A']);
    f.openings[2].resolve(fresh);
    await renderSettled();
    assert.equal(f.S.sessionId, 'A');
    assert.deepEqual(f.transcript(), ['md:' + recoveryAnswer.content, ['oc.outputTruncated', true]]);
  });

  await checkSend('an older restoration cannot overwrite a genuinely newer A view in an A–B–A sequence', async () => {
    const { f, original, fresh } = await backgroundTurn();
    await reopenWhileRunning(f, original);
    f.event('assistant_done', recoveredEvent);
    f.idle('A');
    const stale = f.openings[2];
    assert.equal(stale?.id, 'A');
    const b = f.open('B');
    f.openings[3].resolve(savedChat('/B', 'Nově načtený B'));
    await b;
    const a = f.open('A');
    f.openings[4].resolve({ id: 'A', ...savedChat('/A', 'Nově načtený A') });
    await a;
    f.edit('Koncept z nové relace A.');
    const current = f.view();
    stale.resolve(fresh);
    await renderSettled();
    assert.deepEqual(f.view(), current);
    assert.equal(f.input.value, 'Koncept z nové relace A.');
    assert.equal(f.openings.length, 5);
  });

  await checkSend('a later accepted send in A prevents a pending recovery from erasing its live turn', async () => {
    const { f, original, fresh } = await backgroundTurn();
    await reopenWhileRunning(f, original);
    f.event('assistant_done', recoveredEvent);
    f.idle('A');
    const stale = f.openings[2];
    assert.equal(stale?.id, 'A');
    f.edit('Novější dotaz do A.');
    const newer = f.send();
    f.calls[1].resolve({ sessionId: 'A' });
    await newer;
    f.event('assistant_start', { model: 'Novější model' });
    f.event('delta', { text: 'Živý nový výstup.' });
    f.flush();
    const current = f.view();
    stale.resolve(fresh);
    await renderSettled();
    assert.deepEqual(f.view(), current);
    assert.deepEqual(f.transcript(), ['md:Živý nový výstup.']);
    assert.deepEqual(f.buttons(), [true, false]);
  });

  await checkSend('New detaches a pending final restoration and keeps its unsent draft', async () => {
    const { f, original, fresh } = await backgroundTurn();
    await reopenWhileRunning(f, original);
    f.event('assistant_done', recoveredEvent);
    f.idle('A');
    const stale = f.openings[2];
    assert.equal(stale?.id, 'A');
    f.newChat();
    f.edit('Koncept v novém chatu.');
    const view = f.view();
    stale.resolve(fresh);
    await renderSettled();
    assert.deepEqual(f.view(), view);
    assert.equal(f.input.value, 'Koncept v novém chatu.');
    assert.equal(f.openings.length, 3);
  });

  await checkSend('missing, failed or noncorroborating final save leaves the current transcript unchanged', async () => {
    for (const kind of ['null', 'reject', 'no-append', 'wrong-content', 'wrong-model', 'wrong-prefix', 'wrong-id']) {
      const { f, original, fresh } = await backgroundTurn();
      await reopenWhileRunning(f, original);
      f.event('assistant_done', recoveredEvent);
      f.idle('A');
      const recovery = f.openings[2];
      assert.equal(recovery?.id, 'A');
      const current = f.view();
      if (kind === 'reject') recovery.reject(new Error('fixture recovery IPC failed'));
      else {
        const candidates = {
          null: null, 'no-append': original, 'wrong-id': { ...fresh, id: 'B' },
          'wrong-content': { ...fresh, messages: [...original.messages, { ...recoveryAnswer, content: 'Jiná odpověď.' }] },
          'wrong-model': { ...fresh, messages: [...original.messages, { ...recoveryAnswer, model: 'other/model' }] },
          'wrong-prefix': { ...fresh, messages: [{ role: 'user', content: 'Jiný původní dotaz.' }, recoveryAnswer] },
        };
        recovery.resolve(candidates[kind]);
      }
      await renderSettled();
      assert.deepEqual(f.view(), current, kind);
      f.idle('A');
      assert.equal(f.openings.length, 3, 'no retry for ' + kind);
    }
  });

  await checkSend('invalid saved tool shapes cannot clear the current transcript on passive recovery', async () => {
    for (const kind of ['call-list', 'call-row', 'call-function', 'diff-list', 'diff-row', 'diff-fields', 'old-unmatched-diff']) {
      const { f, original } = await backgroundTurn();
      const call = (id, name = 'read_file') => ({ id, type: 'function', function: { name, arguments: '{}' } });
      original.messages.push(
        { role: 'assistant', content: 'Starší platný nástroj.', model: recoveryAnswer.model, tool_calls: [call('keep-read')] },
        { role: 'tool', tool_call_id: 'keep-read', content: '1→Ponech původní výsledek.', ok: true },
      );
      const coming = { role: 'assistant', content: 'Mezikrok obnoveného snímku.', model: recoveryAnswer.model };
      const diffOutput = diff => ({ role: 'tool', tool_call_id: 'fresh-diff', content: 'Změna', ok: true, display: { kind: 'diff', diff } });
      const additions = [coming];
      if (kind === 'call-list') coming.tool_calls = {};
      else if (kind === 'call-row') coming.tool_calls = [null];
      else if (kind === 'call-function') coming.tool_calls = [{ id: 'bad', function: null }];
      else {
        coming.tool_calls = [call('fresh-diff', 'edit_file')];
        if (kind === 'old-unmatched-diff') original.messages.push(diffOutput({}));
        else additions.push(diffOutput(kind === 'diff-list' ? {} : kind === 'diff-row' ? [null] : [{ t: '+', n: null, s: [] }]));
      }

      await reopenWhileRunning(f, original);
      f.edit('Nesmazat tento koncept.');
      f.event('assistant_done', recoveredEvent);
      f.idle('A');
      const oldView = f.view(), oldTranscript = f.transcript(), tool = f.S.tools.get('keep-read');
      assert.ok(tool?.querySelector('.out'));
      f.openings[2].resolve({ ...original, messages: [...original.messages, ...additions, recoveryAnswer] });
      await renderSettled();
      assert.deepEqual(f.transcript(), oldTranscript, kind);
      assert.deepEqual(f.view(), oldView, kind);
      assert.ok(f.S.tools.get('keep-read') === tool, 'a rejected snapshot cannot rebuild or discard the rendered tool: ' + kind);
      assert.equal(f.input.value, 'Nesmazat tento koncept.');
      f.idle('A');
      assert.equal(f.openings.length, 3, 'never retry a rejected snapshot');
    }
  });

  await checkSend('ordinary live completion, other sessions, and unsuccessful tool/stop/error events never trigger recovery', async () => {
    for (const kind of ['live', 'other', 'tools', 'blank', 'error', 'stopped']) {
      const { f, original } = await backgroundTurn();
      await reopenWhileRunning(f, original);
      if (kind === 'live') f.event('assistant_start', { model: recoveryAnswer.model });
      if (kind === 'error' || kind === 'stopped') f.event(kind, { text: 'Neúspěšný pokus.' });
      else f.event('assistant_done', { ...recoveredEvent, sessionId: kind === 'other' ? 'B' : 'A',
        hasTools: kind === 'tools', content: kind === 'blank' ? ' \t' : recoveryAnswer.content });
      f.idle('A');
      await renderSettled();
      assert.equal(f.openings.length, 2, kind);
      if (kind === 'live') assert.deepEqual(f.transcript().filter(item => typeof item === 'string'), ['md:' + recoveryAnswer.content]);
    }
  });

  await checkSend('only the latest missing sidebar result refreshes the list without replacing the view', async () => {
    const f = sendFixture('home', true);
    const home = f.open('home');
    f.openings[0].resolve(savedChat('/home', 'Zůstává zobrazeno'));
    await home;
    const before = f.view();
    const old = f.open('absent-old'), latest = f.open('absent-latest');
    f.openings[1].resolve(null);
    await old;
    assert.deepEqual(f.view(), before, 'a stale null must not trigger a sidebar refresh');
    f.openings[2].resolve(null);
    await latest;
    assert.deepEqual(f.view(), { ...before, listings: before.listings + 1 }, 'refresh waits for its list response');
    f.finishRefresh();
    await f.refreshedView;
    assert.deepEqual(f.view(), { ...before, renders: before.renders + 1, listings: before.listings + 1 });
  });

  await checkSend('only a confirmed workspace picker supersedes an older sidebar load', async () => {
    for (const result of ['cancel', 'reject', 'choose']) {
      const f = sendFixture();
      const old = f.open('A'), pick = f.pick();
      assert.equal(f.pickers[0].cwd, '/fixture');
      if (result === 'reject') {
        f.pickers[0].reject(new Error('fixture picker IPC failed'));
        await assert.rejects(pick, /fixture picker IPC failed/);
      } else {
        f.pickers[0].resolve(result === 'choose' ? '/chosen' : null);
        await pick;
      }
      const afterPicker = f.view();
      f.openings[0].resolve(savedChat('/A', 'Přepis A'));
      await old;
      if (result !== 'choose') assert.deepEqual([f.S.sessionId, f.S.cwd, f.submitted()], ['A', '/A', ['Přepis A']]);
      else {
        assert.deepEqual([afterPicker.sid, afterPicker.cwd, afterPicker.cwdLabel], [null, '/chosen', '/chosen']);
        assert.deepEqual(f.view(), afterPicker);
      }
    }
  });

  await checkSend('a different new workspace detaches an already loaded session, but the same folder does not', async () => {
    for (const choice of ['/chosen', '/A']) {
      const f = sendFixture();
      const open = f.open('A'), pick = f.pick();
      f.openings[0].resolve(savedChat('/A', 'Přepis A'));
      await open;
      assert.equal(f.S.sessionId, 'A');
      f.pickers[0].resolve(choice);
      await pick;
      const visible = f.view();
      const expected = choice === '/A' ? ['A', '/A', '/A', '', ['Přepis A']]
        : [null, '/chosen', '/chosen', 'welcome', []];
      assert.deepEqual([visible.sid, visible.cwd, visible.cwdLabel, visible.html, visible.log], expected);
    }
    const existing = sendFixture('visible');
    const pick = existing.pick();
    existing.pickers[0].resolve('/fixture');
    await pick;
    assert.equal(existing.S.sessionId, null, 'preserve the existing new-chat branch when picker was opened in a chat');
  });

  await checkSend('an accepted send cancels an older sidebar load but its acknowledgment cannot cancel a newer one', async () => {
    const f = sendFixture('visible');
    const older = f.open('A');
    f.input.value = 'Zůstávám v aktuálním chatu.';
    const sent = f.send();
    const sending = f.view();
    assert.equal(f.calls[0].args.sessionId, 'visible');
    f.openings[0].resolve(savedChat('/A', 'Starý A'));
    await older;
    assert.deepEqual(f.view(), sending);
    const newer = f.open('B');
    f.calls[0].resolve({ sessionId: 'visible' });
    await sent;
    f.openings[1].resolve(savedChat('/B', 'Nový B'));
    await newer;
    assert.deepEqual([f.S.sessionId, f.S.cwd, f.submitted()], ['B', '/B', ['Nový B']]);
  });

  await checkSend('blank and blocked sends do not cancel a pending sidebar load', async () => {
    for (const sid of [null, 'running']) {
      const f = sendFixture(sid);
      if (sid) f.S.running.add(sid);
      else f.input.value = ' \t\n';
      const open = f.open('A');
      await f.send();
      assert.equal(f.calls.length, 0);
      f.openings[0].resolve(savedChat('/A', 'Přepis A'));
      await open;
      assert.deepEqual([f.S.sessionId, f.S.cwd, f.submitted()], ['A', '/A', ['Přepis A']]);
    }
  });

  await checkSend('built-in composer sends and displays exact nonblank textarea content', async () => {
    const f = sendFixture('existing-chat');
    const text = '\t  printf "Příliš žluťoučký kůň"  \n\t# MĚŘ-07\n\n';
    f.input.value = text;
    const done = f.send();
    const outgoing = f.calls[0].args.text;
    const displayed = f.submitted();
    f.calls[0].resolve({ sessionId: 'existing-chat' });
    await done;
    assert.equal(outgoing, text);
    assert.deepEqual(displayed, [text]);
  });

  await checkSend('whitespace-only textarea neither sends nor adds a bubble', async () => {
    const f = sendFixture();
    const blank = '\t  \n\n  ';
    f.input.value = blank;
    await f.send();
    assert.equal(f.calls.length, 0);
    assert.deepEqual(f.submitted(), []);
    assert.equal(f.input.value, blank);
  });

  await checkSend('main derives the same 70-character title but passes raw text to the runner', async () => {
    const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
    const first = main.indexOf("ipcMain.handle('agent:send'");
    const last = main.indexOf("ipcMain.handle('agent:stop'", first);
    assert.ok(first >= 0 && last > first);
    const handlers = {}, saved = [], terminal = deferred();
    vm.runInNewContext(main.slice(first, last), {
      require: (n) => require(n.startsWith('./') ? '../src/' + n.slice(2) : n),
      ipcMain: { handle: (name, fn) => { handlers[name] = fn; } },
      fs: { existsSync: () => true }, running: new Map(), deletedRuns: new WeakSet(), AbortController,
      saveSession(session) { saved.push(JSON.parse(JSON.stringify(session))); },
      setInterval: () => 1, clearInterval() {},
      send(channel, event) { if (channel === 'agent:event' && event.type === 'idle') terminal.resolve(); },
      listSessions: () => [],
      agent: { async run({ session, text }) { session.messages.push({ role: 'user', content: text }); } },
    });
    const body = 'Příliš žluťoučký kůň\t' + 'x'.repeat(90);
    const raw = '\t  ' + body + '\n\n';
    const ack = await handlers['agent:send']({}, { newId: 'fixture92', text: raw, cwd: '/fixture' });
    await terminal.promise;
    assert.equal(ack.sessionId, 'fixture92');
    assert.equal(saved[0].title, ('Příliš žluťoučký kůň ' + 'x'.repeat(90)).slice(0, 70));
    assert.equal(saved[0].title.length, 70);
    assert.deepEqual(saved.at(-1).messages, [{ role: 'user', content: raw }]);
  });

  await checkSend('main attempts the final transcript save before emitting idle with the built-in session ID', async () => {
    const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
    const start = main.indexOf("ipcMain.handle('agent:send'");
    const end = main.indexOf("\nipcMain.handle('agent:running'", start);
    const get = main.indexOf("ipcMain.handle('sessions:get'");
    const afterGet = main.indexOf('\n', get);
    assert.ok(start >= 0 && end > start && get >= 0 && afterGet > get);
    const handlers = {}, stored = new Map(), wire = [];
    const id = 'fixture104', question = 'Přečti ověřenou hodnotu.';
    const terminal = deferred();
    vm.runInNewContext(main.slice(start, end) + '\n' + main.slice(get, afterGet), {
      require: (n) => require(n.startsWith('./') ? '../src/' + n.slice(2) : n),
      ipcMain: { handle: (name, fn) => { handlers[name] = fn; } },
      fs: { existsSync: () => true }, running: new Map(), deletedRuns: new WeakSet(), AbortController,
      loadSession: sid => stored.get(sid),
      saveSession(s) { stored.set(s.id, structuredClone(s)); },
      setInterval: () => 1, clearInterval() {}, listSessions: () => [],
      send(channel, event) {
        if (channel !== 'agent:event') return;
        wire.push(event);
        if (event.type === 'idle') terminal.resolve(stored.get(event.sessionId));
      },
      agent: {
        async run({ session, text, emit }) {
          session.messages.push({ role: 'user', content: text }, structuredClone(recoveryAnswer));
          emit({ type: 'assistant_done', content: recoveryAnswer.content, model: recoveryAnswer.model, hasTools: false, outputTruncated: true });
        },
      },
    });
    const ack = await handlers['agent:send']({}, { newId: id, text: question, cwd: '/fixture' });
    const savedWhenIdle = await terminal.promise;
    assert.equal(ack.sessionId, id);
    assert.deepEqual(wire.map(e => [e.type, e.sessionId]), [['assistant_done', id], ['idle', id]]);
    assert.deepEqual(savedWhenIdle.messages, [{ role: 'user', content: question }, recoveryAnswer]);
    assert.deepEqual(await handlers['sessions:get']({}, id), savedWhenIdle);
  });



  // Hold the actual registered built-in Agent IPC between transcript saves; every file is in memory.
  function mainSessionFixture() {
    const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
    function section(first, last) {
      const from = main.indexOf(first), to = main.indexOf(last, from + 1);
      assert.ok(from >= 0 && to > from, 'main fixture must use actual handlers');
      return main.slice(from, to);
    }
    const handlers = {}, files = new Map(), timers = new Map(), turns = new Map(), events = [], changes = [];
    const running = new Map(), deletedRuns = new WeakSet();
    const disk = '/memory/sessions', workspace = '/memory/workspace';
    const file = (id) => path.posix.join(disk, id + '.json');
    let timerId = 0, unlinkError;
    const missing = () => Object.assign(new Error('synthetic missing session'), { code: 'ENOENT' });
    vm.runInNewContext([
      section('function sessPath(', '// ---------------------------------------------------------------- okno'),
      section("ipcMain.handle('sessions:list'", "ipcMain.handle('workspace:pick'"),
      section("ipcMain.handle('agent:send'", "ipcMain.handle('permission:reply'"),
    ].join('\n'), {
      ipcMain: { handle: (name, fn) => { handlers[name] = fn; } },
      require: (n) => require(n.startsWith('./') ? '../src/' + n.slice(2) : n),
      path: path.posix, SESS_DIR: () => disk, I18N: { t: (key) => key },
      running, deletedRuns, AbortController,
      fs: {
        existsSync: (p) => p === workspace,
        mkdirSync: (p) => assert.equal(p, disk),
        readdirSync(p) {
          assert.equal(p, disk);
          return [...files.keys()].map(p => path.posix.basename(p));
        },
        readFileSync(p) { if (!files.has(p)) throw missing(); return files.get(p); },
        writeFileSync(p, value) { assert.equal(path.posix.dirname(p), disk); files.set(p, value); },
        renameSync(from, to) { assert.ok(files.has(from)); files.set(to, files.get(from)); files.delete(from); },
        unlinkSync(p) {
          assert.equal(path.posix.dirname(p), disk);
          if (unlinkError) throw Object.assign(new Error('synthetic denied delete'), { code: unlinkError });
          if (!files.delete(p)) throw missing();
        },
      },
      setInterval(fn, ms) { assert.equal(ms, 3000); timers.set(++timerId, fn); return timerId; },
      clearInterval(id) { assert.equal(timers.delete(id), true); },
      send(name, payload) {
        if (name === 'sessions:changed') changes.push(Array.from(payload, row => row.id).sort());
        if (name !== 'agent:event') return;
        events.push([payload.sessionId, payload.type]);
        if (payload.type === 'idle') turns.get(payload.sessionId).idle.resolve();
      },
      agent: {
        async run({ session, text, signal, emit }) {
          const release = deferred(), idle = deferred();
          turns.set(session.id, { release, idle, signal, timer: timerId });
          session.messages.push({ role: 'user', content: text });
          await release.promise;
          if (signal.aborted) { emit({ type: 'stopped' }); return; }
          session.messages.push({ role: 'assistant', content: 'Dokončený test.' });
          emit({ type: 'assistant_done', content: 'Dokončený test.', hasTools: false });
        },
      },
    });
    const ids = (rows) => Array.from(rows, row => row.id).sort();
    return {
      ids: () => ids(handlers['sessions:list']({})),
      get: (id) => handlers['sessions:get']({}, id),
      stop: (id) => handlers['agent:stop']({}, id),
      active: () => Array.from(handlers['agent:running']({})).sort(),
      remove: (id) => ids(handlers['sessions:delete']({}, id)),
      forgetFile: id => { assert.ok(files.delete(file(id))); },
      failUnlink: code => { unlinkError = code; },
      events, changes,
      start(id, text = 'Jednou smazaný text se nesmí vrátit.') {
        const ack = handlers['agent:send']({}, { newId: id, text, cwd: workspace });
        const held = turns.get(id);
        assert.ok(held, 'send has started on the main side, regardless of renderer acknowledging');
        return {
          ack, signal: held.signal,
          tick: () => { assert.ok(timers.has(held.timer)); timers.get(held.timer)(); },
          async finish() { held.release.resolve(); await held.idle.promise; },
        };
      },
    };
  }

  await checkSend('stopped and explicitly deleted session stays absent after periodic and final saves', async () => {
    const evidence = [];
    for (const tick of [true, false]) {
      const f = mainSessionFixture(), id = 'fixture110';
      const turn = f.start(id);
      assert.equal((await turn.ack).sessionId, id);
      assert.equal(f.stop(id), true);
      assert.equal(turn.signal.aborted, true, 'stop acknowledges before runner finishes');
      assert.deepEqual(f.active(), [id]);
      assert.deepEqual(f.remove(id), []);
      assert.equal(f.get(id), null);
      if (tick) {
        turn.tick();
        evidence.push({ phase: 'periodic while active', stored: f.get(id) !== null, listed: f.ids() });
      }
      await turn.finish();
      evidence.push({ phase: tick ? 'final after periodic' : 'final with no periodic', stored: f.get(id) !== null, listed: f.ids(), notice: f.changes.at(-1) });
      assert.deepEqual(f.active(), []);
      assert.deepEqual(f.events, [[id, 'stopped'], [id, 'idle']]);
    }
    assert.deepEqual(evidence, [
      { phase: 'periodic while active', stored: false, listed: [] },
      { phase: 'final after periodic', stored: false, listed: [], notice: [] },
      { phase: 'final with no periodic', stored: false, listed: [], notice: [] },
    ], 'explicit deletion must not be undone by either automatic write');
  });

  await checkSend('delete owns only its current run, including before ACK, without aborting or suppressing another run', async () => {
    const f = mainSessionFixture(), a = 'fixture110a', b = 'fixture110b';
    const first = f.start(a), independent = f.start(b, 'Druhá relace.');
    assert.deepEqual(f.remove(a), [b]); // intentional delete after main started, before caller handles the ACK
    assert.equal((await first.ack).sessionId, a);
    assert.equal(first.signal.aborted, false, 'persistence suppression is not a stop');
    assert.equal((await independent.ack).sessionId, b);
    first.tick();
    independent.tick();
    assert.equal(f.get(a), null);
    assert.equal(f.get(b).messages[0].content, 'Druhá relace.');
    await first.finish();
    assert.deepEqual(f.changes.at(-1), [b]);
    assert.deepEqual(f.active(), [b]);
    await independent.finish();
    assert.equal(f.get(b).messages.at(-1).content, 'Dokončený test.');
    const newTurn = f.start(a, 'Pozdější nový běh pod stejným ID.');
    assert.equal((await newTurn.ack).sessionId, a);
    newTurn.tick();
    assert.equal(f.get(a).messages[0].content, 'Pozdější nový běh pod stejným ID.');
    await newTurn.finish();
    assert.deepEqual(f.ids(), [a, b]);
    assert.deepEqual(f.changes.at(-1), [a, b]);
    assert.equal(f.get(a).messages.at(-1).content, 'Dokončený test.');
  });

  await checkSend('stop alone and a failed delete still save; an explicitly deleted absent file stays absent', async () => {
    for (const state of ['only-stop', 'denied', 'already-absent']) {
      const f = mainSessionFixture(), id = 'fixture110c';
      const turn = f.start(id, 'Zůstanu jen bez potvrzeného smazání.');
      await turn.ack;
      assert.equal(f.stop(id), true);
      if (state === 'denied') {
        f.failUnlink('EACCES');
        assert.deepEqual(f.remove(id), [id]);
      } else if (state === 'already-absent') {
        f.forgetFile(id);
        assert.deepEqual(f.remove(id), []);
      }
      turn.tick();
      const expected = state === 'already-absent' ? [] : [id];
      assert.deepEqual(f.ids(), expected, state);
      await turn.finish();
      assert.deepEqual(f.ids(), expected, state);
      assert.deepEqual(f.changes.at(-1), expected, state);
      if (expected.length) assert.equal(f.get(id).messages[0].content, 'Zůstanu jen bez potvrzeného smazání.');
    }
  });

  await checkSend('idle before acknowledging a new chat leaves the composer available', async () => {
    const f = sendFixture();
    const done = f.send(), ack = f.calls[0], id = ack.args.newId;
    assert.match(id, /^[a-z0-9]{6,24}$/);
    f.idle(id);
    ack.resolve({ sessionId: id });
    await done;
    assert.equal(f.S.sessionId, id);
    assert.equal(f.S.running.has(id), false, 'a late acknowledgment cannot resurrect an ended turn');
    assert.deepEqual(f.buttons(), [false, true]);
    assert.equal(f.status(), '');
  });

  await checkSend('idle during refresh is not overwritten by working', async () => {
    const f = sendFixture(null, true);
    const done = f.send(), ack = f.calls[0], id = ack.args.newId;
    ack.resolve({ sessionId: id });
    await f.refresh;
    const buttonsBeforeIdle = f.buttons();
    f.idle(id);
    f.finishRefresh();
    await done;
    assert.equal(f.S.running.has(id), false);
    assert.deepEqual(f.buttons(), [false, true]);
    assert.equal(f.status(), '');
    assert.deepEqual(buttonsBeforeIdle, [true, false], 'Stop is available while the accepted turn is active');
  });

  await checkSend('unrelated idle and duplicate send cannot clear or replace the pending request', async () => {
    const f = sendFixture('existing-chat');
    const done = f.send();
    assert.deepEqual(f.buttons(), [true, true], 'waiting for IPC blocks another submit but does not show Stop');
    f.input.value = 'Ponech druhý rozepsaný dotaz.';
    const duplicate = f.send(), attempts = f.calls.length;
    for (const extra of f.calls.slice(1)) extra.resolve({ error: 'Duplicate test request' });
    await duplicate;
    assert.equal(attempts, 1);
    assert.equal(f.input.value, 'Ponech druhý rozepsaný dotaz.');
    f.idle('different-chat');
    f.calls[0].resolve({ sessionId: 'existing-chat' });
    await done;
    assert.equal(f.S.running.has('existing-chat'), true);
    assert.deepEqual(f.buttons(), [true, false]);
    f.idle('existing-chat');
    assert.deepEqual(f.buttons(), [false, true]);
  });

  await checkSend('late acknowledgment records background work without switching the visible chat', async () => {
    const f = sendFixture('existing-chat');
    const done = f.send();
    f.S.sessionId = 'other-chat';
    f.S.running.add('other-chat');
    f.setStatus('Současný chat odpovídá.');
    f.calls[0].resolve({ sessionId: 'existing-chat' });
    await done;
    assert.equal(f.S.sessionId, 'other-chat');
    assert.equal(f.S.running.has('existing-chat'), true);
    assert.equal(f.status(), 'Současný chat odpovídá.');
  });

  await checkSend('explicit and rejected send errors release a pending new chat', async () => {
    for (const reject of [false, true]) {
      const f = sendFixture();
      const done = f.send();
      if (reject) f.calls[0].reject(new Error('fixture IPC error'));
      else f.calls[0].resolve({ error: 'fixture rejected request' });
      await done;
      assert.equal(f.S.sessionId, null);
      assert.deepEqual(f.buttons(), [false, true]);
      assert.equal(f.errors.length, 1);
      f.input.value = 'Nový pokus.';
      const retry = f.send();
      assert.equal(f.calls.length, 2);
      f.calls[1].resolve({ error: 'done' });
      await retry;
    }
  });

  await checkSend('main resolves the two send rejections before any save or agent work', async () => {
    const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
    const start = main.indexOf("ipcMain.handle('agent:send'");
    const end = main.indexOf("\nipcMain.handle('agent:running'", start);
    assert.ok(start >= 0 && end > start);
    const handlers = {};
    const active = { id: 'fixture-active', cwd: '/fixture', messages: [] };
    vm.runInNewContext(main.slice(start, end), {
      ipcMain: { handle: (name, fn) => { handlers[name] = fn; } },
      I18N: { t: (key) => key }, loadSession: () => active,
      fs: { existsSync: () => false }, running: new Map([[active.id, {}]]),
      saveSession() { assert.fail('explicit rejection must not save a draft'); },
      agent: { run() { assert.fail('explicit rejection must not start a turn'); } },
    });
    const send = handlers['agent:send'];
    assert.equal((await send({}, { sessionId: active.id, text: 'Dotaz' })).error, 'main.agentRunning');
    assert.equal((await send({}, { newId: 'fixture103', cwd: '/gone', text: 'Dotaz' })).error, 'main.noCwd');
  });

  const refusedText = '\t  Žluťoučký kůň: přesný český dotaz.\n\tDruhý řádek.  \n\n';
  await checkSend('known send rejection restores the exact untouched draft and removes only its optimistic bubble', async () => {
    for (const [sid, error] of [[null, 'main.noCwd'], ['an-existing-chat', 'main.agentRunning']]) {
      const f = sendFixture(sid);
      f.edit(refusedText);
      const send = f.send();
      assert.equal(f.input.value, '');
      assert.deepEqual(f.submitted(), [refusedText]);
      f.calls[0].resolve({ error });
      await send;
      assert.equal(f.input.value, refusedText);
      assert.equal(f.input.style.height, '42px');
      assert.deepEqual(f.submitted(), []);
      assert.equal(f.S.sessionId, sid);
      assert.deepEqual(f.errors, [error]);
      assert.deepEqual(f.buttons(), [false, true]);
      assert.equal(f.inputFocus(), 0, 'a failure must not steal focus');
      assert.equal(f.calls.length, 1, 'nothing automatically resends');
      const manual = f.send();
      assert.equal(f.calls[1].args.text, refusedText);
      const actualId = sid || f.calls[1].args.newId;
      f.calls[1].resolve({ sessionId: actualId });
      await manual;
      assert.deepEqual(f.submitted(), [refusedText], 'a manual retry displays one prompt, not the rejected one plus a duplicate');
      assert.equal(f.input.value, '');
    }
  });

  await checkSend('rejecting one optimistic send does not remove an earlier turn or a late reply in its view', async () => {
    const f = sendFixture('A');
    const a = f.open('A');
    f.openings[0].resolve(savedChat('/A', 'Předchozí odeslaný dotaz.'));
    await a;
    f.edit(refusedText);
    const send = f.send();
    f.event('assistant_start', { model: 'Aktivní model' });
    f.event('assistant_done', { content: 'Pozdní odpověď předchozího běhu.' });
    f.calls[0].resolve({ error: 'main.agentRunning' });
    await send;
    assert.deepEqual(f.submitted(), ['Předchozí odeslaný dotaz.', 'Aktivní model']);
    assert.deepEqual(f.transcript(), ['md:Pozdní odpověď předchozího běhu.']);
    assert.equal(f.input.value, refusedText);
    assert.deepEqual(f.errors, ['main.agentRunning']);
  });

  await checkSend('known rejection never overwrites newer typing even if the user has erased it', async () => {
    for (const replacement of ['', 'Nový návrh']) {
      const f = sendFixture('A');
      f.edit(refusedText);
      const send = f.send();
      f.edit('Nový návrh');
      if (!replacement) f.edit('');
      f.calls[0].resolve({ error: 'main.noCwd' });
      await send;
      assert.equal(f.input.value, replacement);
      assert.deepEqual(f.submitted(), [], 'only the known-rejected optimistic node is gone');
      assert.deepEqual(f.errors, ['main.noCwd']);
      assert.equal(f.inputFocus(), 0);
    }
  });

  await checkSend('a known rejection cannot affect another session or a reloaded same-ID transcript', async () => {
    for (const aba of [false, true]) {
      const f = sendFixture('A');
      f.edit(refusedText);
      const send = f.send();
      const b = f.open('B');
      f.openings[0].resolve(savedChat('/B', 'Zobrazený B'));
      await b;
      if (aba) {
        const a = f.open('A');
        f.openings[1].resolve(savedChat('/A', 'Nově načtený A'));
        await a;
        assert.equal(f.buttons()[0], true, 'the reloaded view still reflects the pending IPC');
      }
      f.edit('Rozepsaný text v aktuálním pohledu.');
      f.calls[0].resolve({ error: 'main.noCwd' });
      await send;
      assert.equal(f.S.sessionId, aba ? 'A' : 'B');
      assert.equal(f.input.value, 'Rozepsaný text v aktuálním pohledu.');
      assert.deepEqual(f.submitted(), [aba ? 'Nově načtený A' : 'Zobrazený B']);
      assert.deepEqual(f.errors, [], 'no stale error in the new transcript');
      assert.deepEqual(f.buttons(), [false, true], 'settled pending state must not leave the new view locked');
      assert.equal(f.inputFocus(), 0);
    }
  });

  await checkSend('after a refused ACK, a successful pending navigation never receives the old draft', async () => {
    const f = sendFixture('A');
    f.edit(refusedText);
    const send = f.send();
    const b = f.open('B');
    const unlocked = f.nextUnlock();
    f.calls[0].resolve({ error: 'main.noCwd' });
    await unlocked;
    assert.equal(f.input.value, '');
    f.openings[0].resolve(savedChat('/B', 'Aktuální B'));
    await Promise.all([b, send]);
    assert.deepEqual(f.submitted(), ['Aktuální B']);
    assert.equal(f.input.value, '');
    assert.deepEqual(f.errors, []);
  });

  for (const settlement of ['null', 'rejection']) {
    await checkSend('ACK before a sidebar ' + settlement + ' restores the exact draft only when A remains', async () => {
      const f = sendFixture('A');
      f.edit(refusedText);
      const send = f.send();
      const b = f.open('B');
      const rejected = settlement === 'rejection' ? assert.rejects(b, /fixture sidebar failure/) : null;
      const unlocked = f.nextUnlock();
      f.calls[0].resolve({ error: 'main.noCwd' });
      await unlocked;
      assert.equal(f.input.value, '', 'the shared composer must not fill while the target is unknown');
      if (rejected) {
        f.openings[0].reject(new Error('fixture sidebar failure'));
        await rejected;
      } else {
        f.openings[0].resolve(null);
        await b;
      }
      await send;
      assert.equal(f.S.sessionId, 'A');
      assert.equal(f.input.value, refusedText, 'failure to navigate does not lose the text');
      assert.deepEqual(f.submitted(), []);
      assert.deepEqual(f.errors, ['main.noCwd']);
      assert.deepEqual(f.buttons(), [false, true]);
    });
  }

  await checkSend('a missing sidebar load that settles before the refused ACK also permits recovery', async () => {
    const f = sendFixture('A');
    f.edit(refusedText);
    const send = f.send();
    const b = f.open('B');
    f.openings[0].resolve(null);
    await b;
    f.calls[0].resolve({ error: 'main.noCwd' });
    await send;
    assert.equal(f.input.value, refusedText);
    assert.deepEqual(f.submitted(), []);
  });

  await checkSend('deferred recovery follows the latest failed load, not an obsolete pending IPC', async () => {
    for (const newerDraft of [null, '', 'Aktuální koncept v A.']) {
      const f = sendFixture('A');
      f.edit(refusedText);
      const send = f.send();
      const stale = f.open('B');
      const unlocked = f.nextUnlock();
      f.calls[0].resolve({ error: 'main.noCwd' });
      await unlocked;
      const latest = f.open('C');
      if (newerDraft !== null) { f.edit('Nový text'); f.edit(newerDraft); }
      f.openings[1].resolve(null);
      await Promise.all([latest, send]);
      assert.equal(f.input.value, newerDraft ?? refusedText);
      assert.deepEqual(f.submitted(), []);
      f.openings[0].resolve(savedChat('/B', 'Opožděný B'));
      await stale;
      assert.equal(f.S.sessionId, 'A');
      assert.equal(f.input.value, newerDraft ?? refusedText);
    }
  });

  await checkSend('a new manual send supersedes deferred recovery without keeping its rejected bubble', async () => {
    const f = sendFixture();
    f.edit(refusedText);
    const first = f.send(), firstId = f.calls[0].args.newId;
    const stale = f.open('B');
    const unlocked = f.nextUnlock();
    f.calls[0].resolve({ error: 'main.noCwd' });
    await unlocked;
    assert.equal(f.S.sessionId, null);
    assert.equal(f.input.value, '', 'the older draft is not shown during the pending open');

    const nextText = 'Ručně poslaný nový český dotaz.';
    f.edit(nextText);
    const second = f.send(), nextCall = f.calls[1];
    assert.equal(nextCall.args.text, nextText);
    assert.notEqual(nextCall.args.newId, firstId);
    nextCall.resolve({ sessionId: nextCall.args.newId });
    await Promise.all([first, second]);
    assert.equal(f.S.sessionId, nextCall.args.newId);
    assert.deepEqual(f.submitted(), [nextText], 'the rejected optimistic node cannot survive beside the accepted second one');
    assert.deepEqual(f.errors, [], 'no error from the prior view is copied into the newer turn');
    assert.equal(f.input.value, '');
    assert.equal(f.calls.length, 2, 'only the two explicit submits run');
    assert.equal(f.openings.length, 1);
    f.openings[0].resolve(savedChat('/B', 'Opožděný B'));
    await stale;
    assert.equal(f.S.sessionId, nextCall.args.newId);
    assert.deepEqual(f.submitted(), [nextText]);
  });

  await checkSend('New or a confirmed workspace frees deferred recovery without reviving its draft', async () => {
    for (const viaPicker of [false, true]) {
      const f = sendFixture('A');
      f.edit(refusedText);
      const send = f.send();
      const stale = f.open('B');
      const unlocked = f.nextUnlock();
      f.calls[0].resolve({ error: 'main.noCwd' });
      await unlocked;
      if (viaPicker) {
        const picking = f.pick();
        f.pickers[0].resolve('/new-workspace');
        await picking;
      } else f.newChat();
      await send;
      assert.equal(f.S.sessionId, null);
      assert.equal(f.input.value, '');
      assert.deepEqual(f.errors, []);
      assert.deepEqual(f.submitted(), []);
      assert.equal(f.openings.length, 1, 'no additional sidebar request is made');
      f.openings[0].resolve(savedChat('/B', 'Opožděný B'));
      await stale;
      assert.equal(f.S.sessionId, null);
      assert.equal(f.input.value, '');
    }
  });

  await checkSend('a thrown unknown acknowledgement retains its old behavior and an accepted turn is never rolled back', async () => {
    for (const accepted of [false, true]) {
      const f = sendFixture('A');
      f.edit(refusedText);
      const send = f.send();
      if (accepted) {
        f.event('assistant_start', { model: 'Model A' });
        f.event('assistant_done', { content: 'Přijatá odpověď.' });
        f.idle('A');
        f.calls[0].resolve({ sessionId: 'A' });
      } else {
        f.calls[0].reject(new Error('fixture uncertain IPC'));
      }
      await send;
      assert.equal(f.input.value, '', 'not known rejected: do not prepare a potentially duplicate send');
      assert.equal(f.submitted()[0], refusedText);
      assert.deepEqual(f.transcript(), accepted ? ['md:Přijatá odpověď.'] : []);
      assert.deepEqual(f.errors, accepted ? [] : ['main.internal']);
    }
  });

  await checkSend('fallback IDs use their own idle state even for an existing send', async () => {
    for (const ended of [false, true]) {
      const f = sendFixture('missing-chat');
      const done = f.send(), ack = f.calls[0], fallback = ack.args.newId;
      assert.equal(ack.args.sessionId, 'missing-chat');
      assert.match(fallback, /^[a-z0-9]{6,24}$/);
      f.idle('missing-chat');
      if (ended) f.idle(fallback);
      ack.resolve({ sessionId: fallback });
      await done;
      assert.equal(f.S.sessionId, fallback);
      assert.equal(f.S.running.has(fallback), !ended);
      assert.deepEqual(f.buttons(), [!ended, ended]);
      assert.equal(f.status(), ended ? '' : 'chat.working');
    }
  });

  if (failed) process.exitCode = 1;
  else console.log('renderer-live-frame OK');
})().catch((error) => { console.error(error); process.exitCode = 1; });
