'use strict';
// Help chat: na otázku o ovládání appky odpoví levný model zdarma podle podrobné verze nápovědy (src/help/ai.md), kterou uživatel nevidí.
// Do dotazu jdou jen stránky, které k otázce sedí, takže stačí malý model a pár tisíc tokenů. Odpověď vždy ukáže stránku z nápovědy
// s obrázkem; když žádný model neodpoví, odpoví nápověda sama nejbližší stránkou.
const fs = require('fs'), path = require('path');
const { TOPICS } = require('./topics');
const FILE = path.join(__dirname, 'ai.md'), IDS = new Set(TOPICS.map((t) => t.id));
let details = null;
/** Podrobné texty: id stránky → text. */
function detail() {
  if (!details) { details = new Map(); for (const part of fs.readFileSync(FILE, 'utf8').split(/^## /m).slice(1)) { const i = part.indexOf('\n'); details.set(part.slice(0, i).trim(), part.slice(i + 1).trim()); } }
  return details;
}
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const STOP = new Set('jak kde co je to se si na do v ve z ze s a i o u k ke pro proc kdy ktery ktera chci muzu mam jde da udelat neco the a an is are to in on of how do does can i my it what where when why want with for and or'.split(' '));
const words = (s) => norm(s).split(/[^a-z0-9.+/@]+/).filter((w) => w.length > 1 && !STOP.has(w));
// čeština skloňuje: stačí společný začátek (soubor/souborů, zálohovat/záloha)
const like = (a, b) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b.slice(0, Math.max(4, b.length - 2))) || b.startsWith(a.slice(0, Math.max(4, a.length - 2)))));
let index = null;
function terms() {
  if (!index) index = TOPICS.map((t) => ({ id: t.id, title: new Set(words(t.t.join(' '))), key: new Set(words(t.words + ' ' + t.lead.join(' '))), body: new Set(words([...t.steps.flat(), ...(t.tip || []), ...(t.table || []).flat(), detail().get(t.id) || ''].join(' '))) }));
  return index;
}
/** Stránky seřazené podle toho, jak sedí k otázce: [{ id, score }]. */
function rank(question) {
  const q = [...new Set(words(question))]; if (!q.length) return [];
  return terms().map((t) => { let score = 0; for (const w of q) { const hit = (set) => { for (const x of set) if (like(w, x)) return x === w ? 1 : 0.75; return 0; }; score += Math.max(6 * hit(t.title), 4 * hit(t.key), 1 * hit(t.body)); } return { id: t.id, score: score / q.length }; }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
}
const label = (t, en) => t.t[en ? 1 : 0];
/** Zadání pro model. Historie: poslední tři dvojice otázka a odpověď. */
function prompt(question, { en, history = [], state = '' } = {}) {
  const near = rank(history.length ? history.at(-1).q + ' ' + question : question).slice(0, 6).map((x) => x.id); for (const x of rank(question).slice(0, 4)) if (!near.includes(x.id)) near.unshift(x.id);
  const use = near.slice(0, 7), sys = [
    'You are the help assistant inside czek-ai, a Windows desktop app where an AI agent builds things in the project folder of the user. Answer questions about using the app, only from the help pages below.',
    `Write in the language of the question${en ? '' : ' (usually Czech, then address the user informally, tykání)'}. Be very short and plain: at most 3 numbered steps or 2 sentences, no introduction, no summary, no technical detail nobody asked for. The reader may be a beginner.`,
    `Use the exact button names of the ${en ? 'English' : 'Czech'} interface as written in the pages${en ? '' : '; never show the English names in brackets'}. Never invent a button, shortcut or function. If the pages do not contain the answer, say so in one sentence.`,
    'If the user wants work done (a website, code, a text), say it belongs into the normal chat, not here. Never ask for keys or passwords.',
    'The FIRST line of your answer must be exactly "PAGE: <id>", the one page that shows the answer best, from the list of ids, or "PAGE: none" when the pages do not contain the answer. Then the answer. Do not mention the page or its id in the text.',
    state ? 'Current state of the app: ' + state : '',
    'All page ids: ' + TOPICS.map((t) => `${t.id} (${label(t, en)})`).join(', '),
    'HELP PAGES:\n\n' + use.map((id) => `### ${id}: ${TOPICS.find((t) => t.id === id).t.join(' / ')}\n${detail().get(id)}`).join('\n\n'),
  ].filter(Boolean).join('\n\n');
  return [{ role: 'system', content: sys }, ...history.slice(-3).flatMap((h) => [{ role: 'user', content: String(h.q).slice(0, 500) }, { role: 'assistant', content: String(h.a).slice(0, 800) }]), { role: 'user', content: String(question).slice(0, 1000) }];
}
/** Text modelu → { page, text }. Co model přidal navíc (značky, úvahy), pryč. */
function read(raw, question) {
  let t = String(raw || '').replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '').trim();
  const m = /^\W*(?:PAGE|STR[ÁA]NKA)\W*:?\W*([a-z-]+)\W*$/im.exec(t), none = /^none$/i.test(m?.[1] || ''); let page = m && IDS.has(m[1]) ? m[1] : null; if (m) t = (t.slice(0, m.index) + t.slice(m.index + m[0].length)).trim();
  t = t.replace(/^#+\s*/gm, '').replace(/\n{3,}/g, '\n\n').trim(); if (!page && !none) page = [...IDS].find((id) => new RegExp('\\b' + id + '\\b').test(m?.[1] || '')) || rank(question)[0]?.id || null;
  return { page, text: t.slice(0, 1500) };
}
/** Bez modelu: nejbližší stránka a její kroky. */
function offline(question, en) {
  const best = rank(question)[0]; if (!best || best.score < 1.4) return { page: null, text: '' };
  const t = TOPICS.find((x) => x.id === best.id), k = en ? 1 : 0; return { page: t.id, text: t.steps.length ? t.steps.map((s, i) => `${i + 1}. ${s[k]}`).join('\n') : t.lead[k] };
}
/** @param chat (messages) => Promise<{text, model}> */
async function answer(question, { en = false, history = [], state = '', chat }) {
  const q = String(question || '').trim(); if (!q) return { page: null, text: '', offline: true };
  try {
    const r = await chat(prompt(q, { en, history, state })), out = read(r.text, q); if (!out.text) throw new Error('prázdná odpověď');
    return { ...out, model: r.model || '' };
  } catch (e) { return { ...offline(q, en), offline: true, why: e.message }; }
}
module.exports = { rank, prompt, read, offline, answer, detail };
