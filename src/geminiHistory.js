'use strict';
// Gemini přes OmniRoute nevidí část historie. Google dává podpis (thought_signature) jen prvnímu volání nástroje v kroku a
// OmniRoute volání bez podpisu z historie vynechá, zůstane z něj jen text výsledku. Týká se to druhého a dalšího souběžného
// volání, úprav rozepsaných z edit_many (src/editMany.js) a všech kroků, které v konverzaci udělal jiný model. Gemini pak neví,
// co je hotové: 25. 12. 2026 Flash-Lite poslal pět provedených úprav znovu („I omitted the actual edit for header.js“).
// Proto se před takový výsledek připíše jednou větou, co ho způsobilo. CZEK_GEMINI_HISTORY=0 vypne.

const MAX = 240; // znaků z každého dlouhého argumentu; nový obsah souboru ukazuje už výsledek úpravy
const cut = (s, n = MAX) => { const t = String(s ?? ''); return t.length > n ? t.slice(0, n) + '…' : t; };
const quote = (s) => '"' + cut(s).replace(/\r?\n/g, '\\n') + '"';

/** Co volání udělalo, jednou větou pro model. */
function describe(name, args) {
  let a = args; if (typeof a === 'string') { try { a = JSON.parse(a); } catch { return `${name} ${cut(args)}`; } }
  a = a && typeof a === 'object' ? a : {};
  const file = a.filePath || a.path || a.file;
  if (name === 'edit' && file) return `edit ${file}: replaced ${quote(a.oldString)} with ${quote(a.newString)}`;
  if (name === 'write' && file) return `write ${file} (${String(a.content ?? '').length} characters)`;
  if (name === 'read' && file) return `read ${file}${a.offset ? ` from line ${a.offset}` : ''}${a.limit ? `, ${a.limit} lines` : ''}`;
  if (name === 'edit_many' && Array.isArray(a.edits)) return `${a.edits.length} changes in one call: ${cut(a.edits.map((e) => `${e?.content != null ? 'write' : 'edit'} ${e?.filePath}`).join(', '), 400)}`;
  if (name === 'bash' && a.command) return `bash: ${cut(a.command, 400)}`;
  return `${name} ${cut(JSON.stringify(a), 400)}`;
}

/** Podpis má jen první volání, které sám Gemini udělal (OmniRoute mu dává id „call_“ + samé číslice). */
const signed = (call, i) => i === 0 && /^call_\d{12,}$/.test(String(call?.id || ''));

/** Zprávy pro Gemini; pro jiný model nebo když není co doplnit, vrátí totéž pole. Původní zprávy nemění. */
function withCallNotes(messages, model) {
  if (process.env.CZEK_GEMINI_HISTORY === '0' || !Array.isArray(messages) || !/^gemini\//i.test(String(model || ''))) return messages;
  let lost = new Map(), changed = false;
  const out = messages.map((m) => {
    if (m?.role === 'assistant') { // id volání se může v dalším kroku opakovat, platí vždy poslední krok
      lost = new Map(); (m.tool_calls || []).forEach((c, i) => { if (!signed(c, i) && c?.function?.name) lost.set(c.id, c); });
      return m;
    }
    const c = m?.role === 'tool' && lost.get(m.tool_call_id); if (!c) return m;
    const note = `(Earlier step: ${describe(c.function.name, c.function.arguments)}. Result:)\n`;
    if (typeof m.content === 'string') { changed = true; return { ...m, content: note + m.content }; }
    if (Array.isArray(m.content)) { changed = true; return { ...m, content: [{ type: 'text', text: note }, ...m.content] }; }
    return m;
  });
  return changed ? out : messages;
}

module.exports = { withCallNotes, describe };
