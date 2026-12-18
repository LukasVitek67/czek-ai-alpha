// Brainstorm pro slabého agenta: těžké úvahy (architektura, plán, volba řešení) za něj udělá silný model, agent dostane
// jen stručný výsledek, takže ho brainstorming nestojí tokeny kontextu. Nástroj `brainstorm` (src/guard/brainstorm.mjs):
//  • via "api" – automaticky: nejsilnější dostupný model přes OmniRoute (askModels), výsledek zkrácený a uložený do projektu;
//  • via "web" – člověk ve smyčce: zadání se zkopíruje do schránky, otevře se webový chat (DeepSeek, GLM, Kimi…), člověk
//    ho vloží, odpověď zkopíruje a potvrdí kartou v okně; appka nic neklepe do cizího webu (žádné přihlašování, CAPTCHA,
//    skriptování stránky – podmínky těch služeb to většinou zakazují). createWebSession drží stav, schránku čte appka.
'use strict';
const fs = require('fs');
const path = require('path');

/** Povolené weby (pevný seznam: nástroj nikdy neotevře adresu, kterou by si vymyslel model). */
const SITES = {
  deepseek: { name: 'DeepSeek', url: 'https://chat.deepseek.com/' },
  glm: { name: 'GLM (Z.ai)', url: 'https://chat.z.ai/' },
  kimi: { name: 'Kimi', url: 'https://www.kimi.com/' },
  qwen: { name: 'Qwen', url: 'https://chat.qwen.ai/' },
  gemini: { name: 'Gemini', url: 'https://gemini.google.com/' },
  chatgpt: { name: 'ChatGPT', url: 'https://chatgpt.com/' },
  mistral: { name: 'Mistral Le Chat', url: 'https://chat.mistral.ai/' },
};

/** Pokyn silnému modelu: stručně a použitelně pro slabšího agenta (méně tokenů k přečtení = úspora). */
const PREAMBLE = [
  'You are a senior software engineer. A smaller AI coding agent asks you for a decision or a plan; it will implement your answer.',
  'Answer in plain Markdown, at most about 500 words: 1) the recommendation in one or two sentences, 2) numbered concrete steps',
  '(files, names, commands), 3) the two or three risks that matter. Mention an alternative only if it is clearly better in some case.',
  'No code unless the question asks for it; no preamble, no summary of the question. Reply in the language of the question.',
].join(' ');

const MAX_QUESTION = 12000;   // znaků zadání od agenta
const MAX_ANSWER = 7000;      // znaků odpovědi, které se vrátí agentovi (zbytek jen v souboru)

/** Zadání pro model / webový chat. */
function buildPrompt(question) {
  const q = String(question || '').trim().slice(0, MAX_QUESTION);
  return `${PREAMBLE}\n\n--- QUESTION ---\n${q}`;
}

/** Odpověď zkrátí na hranici odstavce; delší znění zůstane v souboru. */
function trimAnswer(text, max = MAX_ANSWER, file = '') {
  const t = String(text || '').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const at = Math.max(cut.lastIndexOf('\n\n'), cut.lastIndexOf('\n'));
  return cut.slice(0, at > max * 0.6 ? at : max).trimEnd() + `\n\n[cut: ${t.length} characters in total${file ? `, full answer in ${file}` : ''}]`;
}

/** Soubor .czek/brainstorm/<čas>-<slug>.md v projektu (zadání + odpověď + čím vzniklo). Vrací cestu nebo ''. */
function saveNote(dir, { question, answer, via, who }) {
  try {
    const d = path.join(dir, '.czek', 'brainstorm');
    fs.mkdirSync(d, { recursive: true });
    const slug = String(question || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'brainstorm';
    // Milisekundy v razítku + počítadlo při shodě: dvě poznámky ze stejného zadání ve stejné sekundě se nesmějí
    // přepsat (jinak zmizí ta první; test/oc-brainstorm.js volí brainstorm 2× se stejným zadáním).
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 23);
    const body = `# Brainstorm (${via}: ${who})\n\n## Question\n\n${String(question || '').trim()}\n\n## Answer\n\n${String(answer || '').trim()}\n`;
    for (let n = 1; ; n++) {
      const file = path.join(d, `${stamp}-${slug}${n === 1 ? '' : '-' + n}.md`);
      try {
        fs.writeFileSync(file, body, { flag: 'wx' });
        return file;
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
    }
  } catch { return ''; }
}

// ---------------------------------------------------------------- API: nejsilnější model přes OmniRoute

// Pořadí podle síly na úvahy (id v OmniRoute mají tečky nahrazené pomlčkami). Co tu není, se nepoužije – brainstorm nemá
// padnout na malý model; bez shody se použije combo slabého agenta (fallback v askModels).
const BRAIN_PREF = [
  /deepseek[.-]?v?[4-9]|deepseek[.-]r[2-9]/, /kimi[.-]k[3-9]/, /glm[.-]5/, /mistral[.-]large/, /nemotron[.-]3[.-]ultra/,
  /qwen[.-]?3[.-]?[5-9].*(max|plus|397|480|235)|qwen3[.-]max/, /minimax[.-]m3/, /gemini[.-][3-9].*pro|gemini[.-]2[.-]5[.-]pro/, /gpt[.-]oss[.-]120b/,
  /deepseek/, /kimi/, /glm[.-]4[.-][67](?!v)/, /llama[.-](3[.-]3[.-]70b|4)/,
];
const SMALL = /lite|nano|mini|small|tiny|e4b|bolt|flash|[-.]([1-9]|[12]\d)b(?![0-9a-z])|vl\b|vision|embed|rerank|guard|moderation/;

/** Id modelů seřazená od nejsilnějšího (jen známá rodina, bez malých a bez combo zdarma-*, auto/*). */
function brainCandidates(ids) {
  const score = (id) => BRAIN_PREF.findIndex((re) => re.test(id));
  return [...new Set(ids)]
    .filter((id) => !/^zdarma-|^auto\//.test(id) && !SMALL.test(id.toLowerCase()) && score(id.toLowerCase()) >= 0)
    .sort((a, b) => score(a.toLowerCase()) - score(b.toLowerCase()));
}

/**
 * Zeptá se nejsilnějších modelů (max `tries`, každý s časovým limitem), první použitelná odpověď vyhrává.
 * @param {{ids: string[], fallback?: string[], chat: (id: string, messages: object[], timeoutMs: number) => Promise<string>, cool?: Map<string, number>, tries?: number, timeoutMs?: number, now?: () => number}} o
 * @returns {Promise<{text: string, model: string, errors: string[]}>}
 */
async function askModels(question, o) {
  const now = o.now || Date.now;
  const cool = o.cool || new Map();
  const strong = brainCandidates(o.ids || []);
  const list = [...strong, ...(o.fallback || [])].filter((id) => (cool.get(id) || 0) <= now());
  const errors = [];
  const messages = [{ role: 'user', content: buildPrompt(question) }];
  let tried = 0;
  for (const id of list) {
    if (++tried > (o.tries || 4)) break;
    try {
      const text = String(await o.chat(id, messages, o.timeoutMs || 120000) || '').trim();
      if (text.length >= 20) return { text, model: id, errors };
      errors.push(`${id}: prázdná odpověď`);
      cool.set(id, now() + 10 * 60000);
    } catch (e) { errors.push(`${id}: ${e.message}`); cool.set(id, now() + 5 * 60000); }
  }
  const e = new Error(list.length ? `žádný silný model neodpověděl: ${errors.join('; ').slice(0, 400)}` : 'v OmniRoute není žádný silný model ani záložní combo');
  e.errors = errors;
  throw e;
}

// ---------------------------------------------------------------- web: člověk ve smyčce (schránka)

const MIN_ANSWER = 30; // kratší text ve schránce se za odpověď nepovažuje

/**
 * Jedna probíhající relace brainstormu přes webový chat. Schránku čte a píše appka (clipboard), web otevře `open`.
 * @param {{clipboard: {read: () => string, write: (s: string) => void}, open: (url: string) => void, now?: () => number, timeoutMs?: number, pollMs?: number}} o
 */
function createWebSession(o) {
  const now = o.now || Date.now;
  const TIMEOUT = o.timeoutMs || 15 * 60000;
  let cur = null;
  let seq = 0;

  const finish = (status, text = '') => {
    if (!cur || cur.done) return;
    cur.done = { status, text };
    clearInterval(cur.timer);
    for (const w of cur.waiters) w();
    cur.waiters.clear();
    cur.endedAt = now();
  };
  const tick = () => {
    if (!cur || cur.done) return;
    if (now() - cur.startedAt > TIMEOUT) return finish('expired');
    let t = '';
    try { t = String(o.clipboard.read() || ''); } catch {}
    t = t.trim();
    // odpověď = nový, delší text ve schránce, než je naše zadání (potvrzuje ji až člověk tlačítkem)
    if (t && t !== cur.sent.trim() && t.length >= MIN_ANSWER && (!cur.candidate || cur.candidate.text !== t)) cur.candidate = { text: t, at: now() };
  };

  return {
    /** Spustí relaci: zadání do schránky, otevře se chat. Hodí 'busy' (už běží) nebo 'unknown site'. */
    start({ question, site }) {
      const s = Object.hasOwn(SITES, site) ? SITES[site] : null;
      if (!s) throw new Error(`unknown site "${site}" (use one of: ${Object.keys(SITES).join(', ')})`);
      if (cur && !cur.done) throw new Error('busy: another brainstorm is waiting for the user');
      const sent = buildPrompt(question);
      o.clipboard.write(sent);
      o.open(s.url);
      cur = { id: `bs${++seq}`, site, siteName: s.name, url: s.url, sent, startedAt: now(), candidate: null, done: null, waiters: new Set(), endedAt: 0 };
      cur.timer = setInterval(tick, o.pollMs || 1000);
      cur.timer.unref?.();
      return { id: cur.id, site, siteName: s.name };
    },
    /** Počká nejvýš `ms` na konec relace: { status: 'waiting' | 'done' | 'cancelled' | 'expired' | 'unknown', text? }. */
    async wait(id, ms = 25000) {
      if (!cur || cur.id !== id) return { status: 'unknown' };
      if (!cur.done) await new Promise((res) => {
        const w = () => { clearTimeout(t); res(); };
        const t = setTimeout(() => { cur?.waiters.delete(w); res(); }, ms);
        cur.waiters.add(w);
      });
      return cur.done ? { ...cur.done, site: cur.site, siteName: cur.siteName } : { status: 'waiting' };
    },
    /** Stav pro kartu v okně (null = nic neběží). */
    state() {
      if (!cur || cur.done) return null;
      return { id: cur.id, site: cur.site, siteName: cur.siteName, startedAt: cur.startedAt, expiresAt: cur.startedAt + TIMEOUT,
        candidate: cur.candidate ? { chars: cur.candidate.text.length, preview: cur.candidate.text.slice(0, 280) } : null };
    },
    /** Akce z karty: use (převzít zkopírovaný text), cancel, reopen (otevřít chat znovu a zadání zpět do schránky). */
    act(action) {
      if (!cur || cur.done) return { ok: false, error: 'nic neběží' };
      if (action === 'use') {
        if (!cur.candidate) { tick(); if (!cur.candidate) return { ok: false, error: 've schránce není odpověď' }; }
        finish('done', cur.candidate.text.slice(0, 20000));
        return { ok: true };
      }
      if (action === 'cancel') { finish('cancelled'); return { ok: true }; }
      if (action === 'reopen') { try { o.clipboard.write(cur.sent); o.open(cur.url); cur.candidate = null; } catch (e) { return { ok: false, error: e.message }; } return { ok: true }; }
      return { ok: false, error: 'neznámá akce' };
    },
    /** Zrušení zvenku (agent přerušen). */
    cancel(id) { if (cur && cur.id === id) finish('cancelled'); },
    _tick: tick,
  };
}

module.exports = { SITES, PREAMBLE, MAX_ANSWER, buildPrompt, trimAnswer, saveNote, BRAIN_PREF, brainCandidates, askModels, createWebSession };
