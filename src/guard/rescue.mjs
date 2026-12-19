// Slabší model často celou stránku vypíše do chatu místo do souboru (19. 12.: gemini-3.1-flash-lite, i po výzvě podruhé).
// Celý HTML dokument z odpovědi proto uloží guard sám – do NOVÉHO souboru, nikdy nepřepíše existující.
import fs from 'node:fs';
import path from 'node:path';

const NOT_FILE = /do chatu|neukl[áa]dej|nevytv[áa][řr]ej soubor|jen (?:mi )?uka[žz]|in (?:the )?chat|don'?t (?:save|create)|just show/i;

// argument opsaný v jednoduchých uvozovkách: onclick="add(\'7\')" je v souboru chyba syntaxe. Jen když jsou escapované všechny.
const unquote = (c) => (/\\'/.test(c) && !/(^|[^\\])'/.test(c) ? c.replace(/\\'/g, "'") : c);
const CALL = /\[tool_call:\s*write\b[^'"\n]*(['"])([^'"\n]{1,300})\1[^'"\n]{0,20}content\s*[=:]?\s*(['"])([\s\S]*?)\3\s*\)?\](?=\s*(?:\[tool_call|\n|$))/g;
const WEB_FILE = /^[\w-][\w.-]*\.(?:html?|css|js|mjs|json|svg|txt|md)$/i;

/** Volání write napsaná textem (19. 12.: [tool_call: write for path 'calculator/index.html' content='…']) → [{ rel, text }], cesty jen uvnitř projektu. */
export function callsInReply(dir, text) {
  const out = new Map();
  for (const [, , p, , body] of String(text || '').matchAll(CALL)) {
    const rel = path.relative(dir, path.resolve(dir, p)), parts = rel.split(path.sep);
    if (!rel || path.isAbsolute(rel) || parts.length > 5 || !parts.slice(0, -1).every((x) => /^[\w-][\w .-]*$/.test(x) && x !== 'node_modules') || !WEB_FILE.test(parts.at(-1))) return [];
    out.set(rel, unquote(body));
  }
  return [...out].map(([rel, t]) => ({ rel, text: t }));
}

/** Uloží všechny soubory, nebo žádný: existující se nikdy nepřepíše a složka nesmí vést ven přes odkaz. */
function saveCalls(dir, files) {
  const root = fs.realpathSync.native(dir), done = [];
  if (files.some((f) => fs.existsSync(path.join(root, f.rel)))) return null;
  try {
    for (const f of files) {
      const to = path.join(root, f.rel), up = path.dirname(to);
      for (let d = up; d !== root; d = path.dirname(d)) if (fs.existsSync(d)) { const r = path.relative(root, fs.realpathSync.native(d)); if (r.startsWith('..') || path.isAbsolute(r)) throw new Error('ven'); }
      fs.mkdirSync(up, { recursive: true }); fs.writeFileSync(to, f.text + '\n', { flag: 'wx' }); done.push(to);
    }
  } catch { for (const d of done) try { fs.unlinkSync(d); } catch {} return null; }
  return files.sort((a, b) => /\.html?$/i.test(b.rel) - /\.html?$/i.test(a.rel)).map((f) => f.rel.replace(/\\/g, '/')).join(', ');
}

/** Nejdelší úplný HTML dokument v odpovědi – v bloku kódu i jako volání nástroje napsané textem: write(['<!DOCTYPE html>…</html>']). */
export function htmlInReply(text) {
  const found = [...String(text || '').matchAll(/<!doctype html[\s\S]*?<\/html>/gi)].map(([c]) => {
    // argument opsaný jako řetězec JSON (\n a \" místo skutečných znaků)
    if ((c.match(/\n/g) || []).length < 3 && /\\n/.test(c)) { try { return JSON.parse(`"${c.replace(/\r?\n/g, '\\n').replace(/(^|[^\\])"/g, '$1\\"')}"`); } catch { return null; } }
    return unquote(c);
  }).filter((c) => c && c.length > 400);
  return found.sort((a, b) => b.length - a.length)[0] || null;
}

/** Uloží dokument a vrátí jméno souboru; null = není co ukládat. */
export function saveReply(dir, text, userText = '') {
  if (NOT_FILE.test(userText)) return null;
  const html = htmlInReply(text);
  if (!html) return null;
  const calls = callsInReply(dir, text);
  if (calls.some((f) => /<!doctype html/i.test(f.text))) { const names = saveCalls(dir, calls); if (names) return names; }
  const said = [userText, text].map((t) => /(?:^|[\s`"'(/\\])([\w-]{1,60}\.html?)\b/i.exec(t.replace(/```[\s\S]*?```|<!doctype html[\s\S]*?<\/html>/gi, ' '))?.[1]).find(Boolean) || 'index.html';
  const ext = path.extname(said), base = path.basename(said, ext);
  for (let i = 1; i < 50; i++) {
    const name = i === 1 ? said : `${base}-${i}${ext}`;
    try { fs.writeFileSync(path.join(dir, name), html + '\n', { flag: 'wx' }); return name; } catch (e) { if (e.code !== 'EEXIST') return null; }
  }
  return null;
}
export const RESCUE_PREFIX = 'czek-ai saved the page you posted in the chat';
export const rescueText = (name) => `${RESCUE_PREFIX} as ${name} in the project folder (an existing file was not touched). Code in the chat is not a result: use the write and edit tools from now on. Read ${name} once, fix anything unfinished in it, then tell the user in their language in 1-2 sentences what it is and which file to open.`;
