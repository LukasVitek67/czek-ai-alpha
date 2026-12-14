'use strict';
// Volání nástrojů přes web chat (fáze 5, kolo 9). Web chat služby nemá tool API – model na webu nemůže vrátit
// OpenAI tool_calls. Striktní formát: race.js (webaiRunner) přidá u kroku s nástroji do promptu katalog nástrojů
// a pokyn, že odpověď s voláním nástroje je PŘESNĭ jeden řádek `TOOL: {"name": ..., "arguments": {...}}` bez
// jiného textu. Takovou odpověď race.js převede na OpenAI tool_calls delta události (finish_reason tool_calls).
// Cokoli jiného (text před/i za, špatné JSON, neznámý nástroj) = špatný formát → kandidát se zahodí a závod
// jde jinou cestou (modely/combo). Služba se za špatný formát nepauzuje – vina je v odpovědi modelu na webu,
// ne ve službě (onFail v race.js: noCool pro „webai tool-format").
//
// Soukromí: do promptu jde poslední uživatelský text + katalog nástrojů (názvy, popisky, typy parametrů ze
// konfigurace appky – žádná data uživatele); kontrola tajemství běží až v control.js na celém promptu.

const MAX_TOOLS = 24;  // strop katalogu v promptu (prompt ať zůstává krátký i u velkého počtu nástrojů)
const DESC_MAX = 160;  // popisek nástroje se zkrátí na tuto délku
const RESP_MAX = 4000; // odpověď delší než tento počet znaků není tool call → špatný formát

/** Kompaktní katalog nástrojů (OpenAI tvar) do promptu: název, popisek, parametry (typy + povinné). */
function toolCatalog(tools) {
  const list = Array.isArray(tools) ? tools : [];
  const lines = [];
  for (const t of list.slice(0, MAX_TOOLS)) {
    const f = (t && t.function) || {};
    if (!f.name) continue;
    const desc = String(f.description || '').replace(/\s+/g, ' ').trim().slice(0, DESC_MAX);
    const props = (f.parameters && f.parameters.properties) || null;
    const req = new Set(Array.isArray(f.parameters && f.parameters.required) ? f.parameters.required : []);
    let params = '';
    if (props) {
      params = Object.keys(props).map((k) => `${k} (${String((props[k] && props[k].type) || 'any')}${req.has(k) ? ', required' : ''})`).join(', ');
    }
    lines.push(`- ${f.name}${desc ? ': ' + desc : ''}${params ? '; params: ' + params : ''}`);
  }
  return lines.join('\n');
}

/** Pokyn + katalog do promptu kroku s nástroji (race.js webaiRunner); bez platných nástrojů ''. */
function toolBlock(tools) {
  const catalog = toolCatalog(tools);
  if (!catalog) return '';
  return [
    '[webai tool-call format]',
    'If you need to call one of the tools below, reply with EXACTLY one line and nothing else:',
    'TOOL: {"name": "<tool name>", "arguments": {<arguments as a JSON object>}}',
    'If no tool is needed, reply with normal text.',
    '',
    'Available tools:',
    catalog,
  ].join('\n');
}

/**
 * Striktní parsing odpovědi web chatu na volání nástroje.
 * Vrací { ok: true, name, args } nebo { ok: false, why }. Platná je jen odpověď `TOOL: {json}` (volitelně
 * zabalená v jednom ``` fence); cokoli navíc (věta před/i za, špatné JSON, neznámý nástroj) = zahodit.
 */
function parseToolCall(text, tools) {
  const raw = String(text == null ? '' : text).trim();
  if (!raw) return { ok: false, why: 'prázdná odpověď' };
  if (raw.length > RESP_MAX) return { ok: false, why: `odpověď dlouhá ${raw.length} znaků (ne tool call)` };
  let t = raw;
  const fence = t.match(/^```[a-zA-Z0-9_-]*\n?([\s\S]*?)\n?```$/); // jedno zabalení do fence (modely to dělají i při striktním pokynu)
  if (fence) t = fence[1].trim();
  const m = t.match(/^TOOL:\s*([\s\S]+)$/);
  if (!m) return { ok: false, why: 'odpověď není řádek TOOL:' };
  let obj;
  try { obj = JSON.parse(m[1].trim()); } catch { return { ok: false, why: 'po TOOL: není platné JSON' }; }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { ok: false, why: 'neočekávaná struktura odpovědi' };
  if (typeof obj.name !== 'string' || !obj.name.trim()) return { ok: false, why: 'chybí name (string)' };
  const names = new Set((Array.isArray(tools) ? tools : []).map((x) => x && x.function && x.function.name).filter(Boolean));
  if (!names.has(obj.name)) return { ok: false, why: 'neznámý nástroj ' + obj.name.slice(0, 60) };
  let args = obj.arguments;
  if (args === undefined || args === null) args = {}; // nástroj bez parametrů
  if (typeof args !== 'object' || Array.isArray(args)) return { ok: false, why: 'arguments není JSON objekt' };
  return { ok: true, name: obj.name, args };
}

module.exports = { toolBlock, toolCatalog, parseToolCall, MAX_TOOLS, DESC_MAX, RESP_MAX };