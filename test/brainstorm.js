// Brainstorm (src/brainstorm.js): výběr nejsilnějších modelů, dotaz s náhradníky a pauzami, zkrácení a uložení odpovědi,
// webová relace přes schránku (člověk ve smyčce: kandidát, potvrzení, zrušení, vypršení, jen povolené weby).
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const B = require('../src/brainstorm');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  // --- zadání a zkrácení
  const p = B.buildPrompt('  Which DB for 3 tables?  ');
  assert.ok(p.startsWith(B.PREAMBLE) && p.endsWith('Which DB for 3 tables?'), 'pokyn + zadání');
  assert.ok(B.buildPrompt('x'.repeat(50000)).length < B.PREAMBLE.length + 12100, 'zadání omezené');
  assert.strictEqual(B.trimAnswer('short'), 'short');
  const long = Array.from({ length: 400 }, (_, i) => `Odstavec ${i} `.repeat(6)).join('\n\n');
  const cut = B.trimAnswer(long, 2000, 'a.md');
  assert.ok(cut.length < 2200 && /\[cut: \d+ characters in total, full answer in a\.md\]$/.test(cut), 'zkráceno + odkaz na soubor');
  assert.ok(!/Odstavec \d+ Odstav$/.test(cut.split('\n\n[cut')[0]), 'řez na hranici odstavce');

  // --- uložení do projektu
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-bs-'));
  const file = B.saveNote(dir, { question: 'Which DB / for tables?!', answer: 'Use SQLite.', via: 'api', who: 'deepseek-v4' });
  assert.ok(file.startsWith(path.join(dir, '.czek', 'brainstorm')) && /-which-db-for-tables\.md$/.test(file), file);
  assert.match(fs.readFileSync(file, 'utf8'), /# Brainstorm \(api: deepseek-v4\)[\s\S]*Which DB[\s\S]*Use SQLite\./);
  assert.strictEqual(B.saveNote('/nonexistent-drive-zz/\0x', { question: 'q', answer: 'a', via: 'api', who: 'm' }), '', 'chyba zápisu neshodí nástroj');

  // Simulate another process reserving the same name just before our write.
  const realWrite = fs.writeFileSync;
  let competingFile;
  let saved;
  try {
    fs.writeFileSync = (name, data, options) => {
      if (!competingFile && path.dirname(name) === path.dirname(file)) {
        competingFile = name;
        realWrite(name, 'other process answer', { flag: 'wx' });
      }
      return realWrite(name, data, options);
    };
    saved = B.saveNote(dir, { question: 'Simultaneous saves?', answer: 'Our answer', via: 'api', who: 'model' });
  } finally { fs.writeFileSync = realWrite; }
  assert.ok(saved && saved !== competingFile, 'concurrent note gets a different filename');
  assert.match(saved, /-simultaneous-saves-2\.md$/);
  assert.strictEqual(fs.readFileSync(competingFile, 'utf8'), 'other process answer');
  assert.match(fs.readFileSync(saved, 'utf8'), /Our answer/);

  // --- kandidáti: silné první, malé/vizuální/combo pryč
  const ids = ['gemini-3-flash-preview', 'zdarma-max', 'auto/coding', 'qwen3-vl-30b', 'glm-5-3-flash', 'kimi-k3-1-pro', 'deepseek-v4-1', 'nemotron-3-ultra-550b-a55b', 'mistral-large-4-1t-a52b',
    'gpt-oss-20b', 'gpt-oss-120b', 'llama-3-3-70b-instruct', 'llama-3-2-3b', 'ministral-14b-2512', 'nemotron-3-5-lightning', 'glm-4-7', 'glm-4-6v', 'deepseek-v4-1'];
  const c = B.brainCandidates(ids);
  console.log('  kandidáti:', c.join(', '));
  assert.strictEqual(c[0], 'deepseek-v4-1', 'DeepSeek v4 první');
  assert.ok(c.indexOf('kimi-k3-1-pro') < c.indexOf('mistral-large-4-1t-a52b') && c.indexOf('mistral-large-4-1t-a52b') < c.indexOf('nemotron-3-ultra-550b-a55b'), 'pořadí podle síly');
  for (const bad of ['zdarma-max', 'auto/coding', 'qwen3-vl-30b', 'glm-5-3-flash', 'gemini-3-flash-preview', 'gpt-oss-20b', 'llama-3-2-3b', 'ministral-14b-2512', 'nemotron-3-5-lightning', 'glm-4-6v']) assert.ok(!c.includes(bad), bad + ' nepatří mezi silné');
  for (const good of ['gpt-oss-120b', 'llama-3-3-70b-instruct', 'glm-4-7']) assert.ok(c.includes(good), good + ' je silný');
  assert.strictEqual(c.filter((x) => x === 'deepseek-v4-1').length, 1, 'bez duplicit');
  assert.deepStrictEqual(B.brainCandidates(['gemini-3-flash-preview', 'zdarma-max']), [], 'bez silných → prázdné (fallback řeší askModels)');

  // --- askModels: první selže, druhý odpoví; pauza selhaného
  const cool = new Map();
  let t = 1000;
  const calls = [];
  const chat = async (id, messages, ms) => {
    calls.push(id);
    assert.strictEqual(messages[0].role, 'user'); assert.ok(messages[0].content.includes('--- QUESTION ---') && ms === 5000);
    if (id === 'deepseek-v4-1') throw new Error('HTTP 429');
    return '1) Use SQLite. 2) One file. 3) Risk: concurrency.';
  };
  const r = await B.askModels('Which DB?', { ids, chat, cool, timeoutMs: 5000, now: () => t });
  assert.deepStrictEqual([r.model, r.errors.length], ['kimi-k3-1-pro', 1]);
  assert.deepStrictEqual(calls, ['deepseek-v4-1', 'kimi-k3-1-pro']);
  assert.ok(cool.get('deepseek-v4-1') > t, 'selhaný model má pauzu');
  calls.length = 0;
  await B.askModels('Again?', { ids, chat, cool, timeoutMs: 5000, now: () => t });
  assert.strictEqual(calls[0], 'kimi-k3-1-pro', 'model v pauze se přeskočí');
  t += 6 * 60000; calls.length = 0;
  await B.askModels('Later?', { ids, chat, cool, timeoutMs: 5000, now: () => t });
  assert.strictEqual(calls[0], 'deepseek-v4-1', 'po pauze znovu první');
  // prázdná odpověď = selhání; fallback combo se použije, když nejsou silné
  const e1 = await B.askModels('Q?', { ids: ['gemini-3-flash-preview'], fallback: ['zdarma-max'], chat: async (id) => (id === 'zdarma-max' ? 'A long enough answer from the combo.' : ''), cool: new Map() });
  assert.strictEqual(e1.model, 'zdarma-max');
  await assert.rejects(B.askModels('Q?', { ids: [], chat: async () => 'x' }), /není žádný silný model/);
  await assert.rejects(B.askModels('Q?', { ids, chat: async () => { throw new Error('boom'); }, tries: 2, cool: new Map() }), (e) => /neodpověděl/.test(e.message) && e.errors.length === 2, 'max tries');

  // --- webová relace
  let clip = 'něco co už bylo ve schránce'; const opened = [];
  let now = 5000;
  const mk = (extra = {}) => B.createWebSession({ clipboard: { read: () => clip, write: (s) => { clip = s; } }, open: (u) => opened.push(u), now: () => now, pollMs: 20, ...extra });
  const ws = mk();
  assert.throws(() => ws.start({ question: 'Q', site: 'https://evil.example' }), /unknown site/, 'jen povolené weby');
  assert.throws(() => ws.start({ question: 'Q', site: '__proto__' }), /unknown site/);
  const s = ws.start({ question: 'Design the schema', site: 'deepseek' });
  assert.deepStrictEqual([s.site, s.siteName, opened[0]], ['deepseek', 'DeepSeek', 'https://chat.deepseek.com/']);
  assert.ok(clip.includes('Design the schema') && clip.startsWith(B.PREAMBLE), 'zadání ve schránce');
  assert.throws(() => ws.start({ question: 'Q2', site: 'glm' }), /busy/, 'jedna relace naráz');
  await sleep(80);
  assert.strictEqual(ws.state().candidate, null, 'vlastní zadání ve schránce není odpověď');
  clip = 'ok'; await sleep(80);
  assert.strictEqual(ws.state().candidate, null, 'krátký text není odpověď');
  assert.deepStrictEqual(ws.act('use'), { ok: false, error: 've schránce není odpověď' }, 'bez kandidáta nejde použít');
  // čekání vrací waiting, pak done po potvrzení
  const w0 = await ws.wait(s.id, 60); assert.strictEqual(w0.status, 'waiting');
  clip = 'Recommendation: use PostgreSQL.\n1. Create tables users, orders.\n2. Add FK.\n'; await sleep(80);
  const st = ws.state();
  assert.ok(st.candidate && st.candidate.chars === clip.trim().length && st.candidate.preview.startsWith('Recommendation'), 'kandidát z nové schránky');
  const waiting = ws.wait(s.id, 5000);
  clip = 'Recommendation: use PostgreSQL, better version of the answer.'; await sleep(80); // člověk zkopíroval znovu → kandidát se obnoví
  assert.ok(ws.state().candidate.preview.includes('better version'));
  assert.deepStrictEqual(ws.act('use'), { ok: true });
  const done = await waiting;
  assert.deepStrictEqual([done.status, done.text, done.siteName], ['done', 'Recommendation: use PostgreSQL, better version of the answer.', 'DeepSeek']);
  assert.strictEqual(ws.state(), null, 'po dokončení karta zmizí');
  assert.strictEqual((await ws.wait(s.id, 10)).status, 'done', 'výsledek lze číst znovu');
  assert.strictEqual((await ws.wait('nope', 10)).status, 'unknown');
  assert.deepStrictEqual(ws.act('cancel'), { ok: false, error: 'nic neběží' });

  // zrušení z karty, otevřít znovu, vypršení, zrušení zvenku
  const s2 = ws.start({ question: 'Q2', site: 'glm' });
  clip = 'X'.repeat(50); await sleep(60);
  assert.deepStrictEqual(ws.act('reopen'), { ok: true }); assert.ok(clip.includes('Q2') && opened.at(-1) === 'https://chat.z.ai/' && ws.state().candidate === null, 'reopen: zadání zpět + chat znovu');
  assert.deepStrictEqual(ws.act('cancel'), { ok: true });
  assert.strictEqual((await ws.wait(s2.id, 10)).status, 'cancelled');
  assert.deepStrictEqual(ws.act('bogus'), { ok: false, error: 'nic neběží' });
  const s3 = ws.start({ question: 'Q3', site: 'kimi' });
  assert.deepStrictEqual(ws.act('bogus'), { ok: false, error: 'neznámá akce' });
  now += 16 * 60000; await sleep(60);
  assert.strictEqual((await ws.wait(s3.id, 10)).status, 'expired', 'po 15 min vyprší');
  const s4 = ws.start({ question: 'Q4', site: 'qwen' }); ws.cancel('jiné-id'); assert.ok(ws.state()); ws.cancel(s4.id);
  assert.strictEqual((await ws.wait(s4.id, 10)).status, 'cancelled', 'zrušení zvenku (agent přerušen)');
  // chyba čtení schránky relaci neshodí
  const bad = B.createWebSession({ clipboard: { read: () => { throw new Error('locked'); }, write() {} }, open() {}, pollMs: 20 });
  const sb = bad.start({ question: 'Q', site: 'gemini' }); await sleep(60); assert.strictEqual(bad.state().candidate, null); bad.cancel(sb.id);

  fs.rmSync(dir, { recursive: true, force: true });
  console.log('brainstorm OK (zadání/zkrácení/soubor, výběr silných modelů, náhradníci + pauzy, webová relace: schránka → kandidát → potvrzení, zrušení, vypršení, jen povolené weby)');
})().catch((e) => { console.error(e); process.exit(1); });
