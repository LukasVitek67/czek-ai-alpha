'use strict';
// Registry adaptérů služeb Web AI (docs/webai-navrh.md): id → { id, title, url, loginChecks, inputSelectors,
// sendSelectors, messageSelectors, stopSelectors, newChatSelectors, streamPattern, errorPatterns, limitPatterns }.
// Fáze 3+ sem přidává skutečné služby (z.ai, DeepSeek, Kimi, ChatGPT web…) – adaptér je jen data + malé funkce,
// jádro (src/webai/engine.js) nezná konkrétní weby. Web AI je ve výchozím stavu VYPNUTÉ (src/webai/control.js),
// adaptér sám o sobě nic neposílá.
const registry = new Map();

// Fáze 3 (kolo 4): první skutečná služba – DeepSeek web (podmínky + handoff: docs/webai-podminky.md,
// docs/webai-pro-uzivatele.md). Selektory neověřené na živém webu → záložní výběry jádra + „výběry zastaraly“.
register(require('./providers/deepseek'));
// Fáze 5 (kolo 7): Kimi web – selektory z veřejných userscriptů, neověřeno na živém webu (stejně jako DeepSeek).
register(require('./providers/kimi'));
// Fáze 5 (kolo 10): ChatGPT web – selektory a tvar proudu z veřejných zdrojů (userscript example + reverse
// engineering repo), neověřeno na živém webu; parseEvent parsová kumulativní parts události.
register(require('./providers/chatgpt'));

function register(adapter) {
  if (!adapter || !adapter.id || !adapter.url) throw new Error('adaptér potřebuje id a url');
  // Testovací šev: CZEK_WEBAI_URL_<ID> přepíše url adaptér – testy celé appky (test/app-webai.js) míří na
  // falešný web (test/webai-fake/server.js), žádná skutečná síť. Za běhu uživatel proměnnou nenastavuje.
  const envUrl = process.env['CZEK_WEBAI_URL_' + String(adapter.id).toUpperCase().replace(/[^A-Z0-9]/g, '_')];
  if (envUrl) adapter = { ...adapter, url: envUrl };
  registry.set(adapter.id, adapter);
  return adapter;
}

const get = (id) => registry.get(String(id || '')) || null;
const list = () => [...registry.values()].map((a) => ({ id: a.id, title: a.title || a.id, url: a.url }));

module.exports = { register, get, list };