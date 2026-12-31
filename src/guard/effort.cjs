'use strict';
// Effort „Auto“: jak dlouho má model přemýšlet, podle toho, co uživatel chce. Drobnost a krátká otázka = low, běžná práce = medium,
// hledání příčiny a velké zadání = high. Nikdy xhigh ani max, ty si uživatel vybere sám (rychle berou limit předplatného). Opus 5 a novější
// a řady nad ním dostanou vždy medium (přání uživatele 31. 12. 2026). Používají ho programy s předplatným (src/agents) i czek-guard.
const { plain, isQuestion, isInternalPrompt } = require('./task-kind.cjs');
const ORDER = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

const HARD = new RegExp([
  /\b(?:nefunguj|nefung|nejde|nejdou|nejede|pada\b|padaji|spadn|spadl|zasek|seka se|zamrz|rozbit|rozbil|chybov)/, /\b(?:broken|crash|hangs?\b|freez|stuck|fails?\b|failing|flaky|doesn.?t work|not working|deadlock|race condition|memory leak|leaks?\b|stack ?trace|traceback|segfault)/,
  /\b(?:debug|najdi (?:pricinu|chybu|proc)|root cause|proc (?:to|se|mi|je|jsou|tam)\b.*(?:chyb|pomal|jin|spatn))/, /\b(?:architekt|refakto|refactor|restructur|prepis (?:cel|vse|to cel)|rewrite|migrac|migrat|zabezpec|bezpecnost|security|audit|zranitelnost|vulnerab)/,
  /\b(?:optimaliz|optimiz|zrychl|performance|algorit|soubezn|concurren|synchroniz|dukaz|prove\b)/, /\b(?:od nuly|from scratch|kompletn|cel(?:ou|y|e|eho) (?:app|aplikac|projekt|hru|web|system|eshop|e-shop)|(?:whole|entire|complete) (?:app|project|game|site|system)|navrhni (?:system|databaz|schema|api|strukturu))/,
].map((r) => r.source).join('|'));
const EASY = /^(?:prosim |please |a |jeste |taky )*(?:prejmenuj|rename|oprav (?:preklep|pravopis|carku)|fix (?:a |the )?typo|zmen (?:barvu|text|nazev|nadpis|cislo|cenu|verzi|velikost|font|ikonu)|change (?:the )?(?:colou?r|text|title|name|price|label|font|size)|preloz|translate|pridej (?:komentar|ikonu|odkaz|radek|mezeru)|add (?:a )?(?:comment|link|icon|line)\b|smaz|odstran|remove|delete|posun|zvetsi|zmensi|spust|run\b|commit|pushni|push\b|formatuj|format\b|ukaz|show|vypis|list\b|otevri|open\b)/;
const HELLO = /^(?:ahoj|cau|cus|nazdar|dobry den|diky|dekuji|dik|hi|hey|hello|thanks|thank you)\b[\s!.,?]*/;
const GO_ON = /^(?:pokracuj|dal\b|ok\b|okej|ano|jo\b|jasne|jasny|super|dobre|udelej to|sluc|do toho|continue|go on|go ahead|yes|yep|sure|do it|proceed)/;

/** Jak těžké je zadání: 'low' | 'medium' | 'high'; '' = z textu nejde poznat (pokračování) */
function weigh(text) {
  const t = plain(text).trim(); if (!t || isInternalPrompt(text)) return '';
  if (t.length < 60 && GO_ON.test(t) && !HARD.test(t)) return '';
  if (t.length > 1500 || (String(text).match(/^\s*(?:[-*•]|\d+[.)])\s+\S/gm) || []).length >= 5) return 'high';
  if (HARD.test(t)) return 'high';
  if (HELLO.test(t) && t.replace(HELLO, '').length < 20) return 'low';
  if (t.length < 160 && EASY.test(t)) return 'low';
  if (t.length < 160 && (isQuestion(text) || /^jak(?:[aeyou]|ym|ych|ou)\b.*\?$/.test(t))) return 'low';
  return 'medium';
}

/** Opus 5 a novější, Fable a Mythos: vždy medium. „opus“ bez čísla je v Claude Code nejnovější Opus. */
function steady(name) {
  const s = String(name || '').toLowerCase(); if (/\b(?:fable|mythos)\b/.test(s)) return true;
  const m = /opus(?:[\s-]*(\d+))?/.exec(s); return !!m && (!m[1] || Number(m[1]) >= 5);
}
/** Nejbližší úroveň, kterou model umí: raději nižší, nikdy nad high. */
function nearest(level, levels) {
  const i = ORDER.indexOf(level); if (levels.includes(level)) return level;
  for (let k = i - 1; k >= ORDER.indexOf('low'); k--) if (levels.includes(ORDER[k])) return ORDER[k];
  return level === 'low' && levels.includes('medium') ? 'medium' : '';
}
/**
 * @param {{ text: string, name: string, levels: string[], plan?: boolean, before?: string }} o `name` = jméno i id modelu, `before` = úroveň minulé zprávy
 * @returns {string} úroveň, nebo '' = nechat na modelu
 */
function autoEffort({ text, name, levels, plan, before }) {
  if (!Array.isArray(levels) || !levels.length) return '';
  if (steady(name)) return nearest('medium', levels);
  let want = weigh(text); if (!want) return before && levels.includes(before) ? before : nearest('medium', levels);
  if (plan && want !== 'high') want = want === 'low' ? 'medium' : 'high'; // plán je celý o přemýšlení
  return nearest(want, levels);
}
module.exports = { autoEffort, weigh, steady };
