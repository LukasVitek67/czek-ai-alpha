// Lenost modelů (inspirace: unlazy a anti-laziness-guard; vlastní kód):
//  1) zástupný komentář místo kódu („// ... rest of the code“, „<!-- zbytek stránky -->“) v zápisu do souboru –
//     slabý model jím přepíše skutečný kód. Guard takový write/edit odmítne a řekne si o celý kód.
//  2) odpověď, která kus práce přehodí na uživatele („pro stručnost…“, „you can add the remaining pages“) → guard
//     jednou pošle výzvu to dodělat.
import fs from 'node:fs';
import path from 'node:path';

// jen soubory s kódem; v .md/.txt je „zbytek kódu“ normální text
const CODE = /\.(?:[cm]?[jt]sx?|py|rb|rs|go|java|kt|swift|dart|c|h|cc|cpp|hpp|cs|php|html?|vue|svelte|astro|css|scss|less|sql|sh|ps1|lua)$/i;
const HASH = /\.(?:py|rb|sh|ps1)$/i; // „#“ je komentář jen tady (v CSS je to id)

const NOUN = '(?:code|file|component|function|class|implementation|page|content|styles?|rules|script|html|css|markup|logic|methods?|functions?|routes?|handlers|imports|sections?|app)';
const OMIT = [
  // „... rest of the code“, „…existing code…“, „... other methods“, „... (zbytek)“
  /^(?:\.{3}|…)\s*[[(]?\s*(?:the\s+|your\s+|all\s+(?:the\s+)?)?(?:rest|remaining|remainder|existing|previous|original|other|unchanged|zbytek|ostatní|stávající|původní)\b/i,
  // „Rest of the component stays the same“ (ne „the rest of the code runs only…“)
  new RegExp(`^[[(]?\\s*(?:the\\s+)?rest\\s+of\\s+(?:the\\s+|your\\s+|this\\s+)?${NOUN}(?!\\s+(?:is\\s+(?!unchanged|the same)|runs|will|can|should|must|does|expects|relies|handles|assumes|uses|works|only))\\b`, 'i'),
  new RegExp(`^[[(]?\\s*(?:keep\\s+(?:the\\s+|all\\s+)?)?(?:existing|previous|original|other)\\s+${NOUN}\\s*(?:\\.{3}|…|(?:here|goes\\s+here|remains?(?:\\s+(?:the\\s+same|unchanged))?|stays?\\s+(?:the\\s+same|unchanged)|unchanged|as\\s+before)(?![\\w-]))`, 'i'),
  /^[[(]?\s*(?:the\s+)?(?:code|implementation|everything\s+else|all\s+else)\s+(?:remains?|stays?|is)\s+(?:the\s+same|unchanged)\b/i,
  new RegExp(`^(?:\\.{3}|…)?\\s*(?:the\\s+)?(?:rest|remaining|other|more)\\s+(?:\\w+\\s+){0,2}${NOUN}\\s*(?:here\\s*)?(?:\\.{3}|…)`, 'i'),
  /^(?:\.{3}|…)?\s*(?:zde\s+(?:je\s+|bude\s+)?)?(?:zbytek|ostatní|stávající|původní)\s+(?:část\s+)?(?:kódu|souboru|funkc[eí]|stylů|metod|obsahu|komponenty|stránky)(?![\p{L}])/iu,
];

// text komentáře na řádku (celý řádkový komentář nebo komentář za kódem), jinak null
function commentOf(line, hash) {
  const t = line.trim();
  let m = /^(?:\/\/+|\/\*+|\*(?!\/)|<!--|\{\s*\/\*+)\s*(.*)$/.exec(t);
  if (!m && hash) m = /^#+(?!!)\s*(.*)$/.exec(t);
  if (!m && /^--\s/.test(t)) m = /^--\s+(.*)$/.exec(t);
  if (!m) m = /(?:^|[\s;{}),])(?:\/\/|\/\*|<!--)\s*(.*)$/.exec(t);
  if (!m && hash) m = /\s#\s+(.*)$/.exec(t);
  return m ? m[1].replace(/\s*(?:\*\/\s*\}?|-->)\s*.*$/, '').trim() : null;
}

/** Řádky se zástupným komentářem (oříznuté). */
export function placeholderLines(file, text) {
  if (!CODE.test(String(file || ''))) return [];
  const hash = HASH.test(file);
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    if (line.length > 300) continue;
    const c = commentOf(line, hash);
    if (c && OMIT.some((re) => re.test(c))) out.push(line.trim());
  }
  return out;
}

const read = (f) => { try { return fs.statSync(f).size < 2e6 ? fs.readFileSync(f, 'utf8') : ''; } catch { return ''; } };

/** Zástupný řádek, který zápis do souboru PŘIDÁVÁ (co v souboru / v nahrazovaném textu už bylo, nevadí), jinak null. */
export function omission(tool, args, dir) {
  const file = args?.filePath || args?.file_path;
  if (!file || !CODE.test(file)) return null;
  const pairs = [];
  if (tool === 'write') pairs.push([() => read(path.resolve(dir || process.cwd(), file)), args.content]);
  else if (tool === 'edit') pairs.push([() => args.oldString ?? args.old_string ?? '', args.newString ?? args.new_string]);
  else if (tool === 'multiedit') for (const e of args.edits || []) pairs.push([() => e.oldString ?? e.old_string ?? '', e.newString ?? e.new_string]);
  else return null;
  for (const [before, after] of pairs) {
    const added = placeholderLines(file, after);
    if (!added.length) continue;
    const had = new Set(placeholderLines(file, before()));
    const line = added.find((l) => !had.has(l));
    if (line) return line;
  }
  return null;
}

export const OMIT_TEXT = (tool, line) => `czek-ai blocked this ${tool}: it writes a placeholder instead of code ("${line.slice(0, 120)}"), which would delete or skip real code. Send the real code: write out every line, or use edit with only the lines you change (no "rest of the code" comments).`;

const DEFER = [
  /\bfor (?:the sake of )?brevity\b/i,
  /\bin the interest of time\b/i,
  /\b(?:left|leave|leaving) (?:the rest|the remaining[^.\n]{0,40}|it) (?:as an exercise|to you|up to you)\b/i,
  /\bas an exercise (?:for|to) (?:you|the reader)\b/i,
  /\byou can (?:now |then |easily )?(?:add|implement|create|write|fill in|complete|finish) (?:the )?(?:rest(?! of the (?:day|week))|(?:remaining|other) (?:pages|files|sections|components|functions|features|code|logic|parts))\b/i,
  /\b(?:remaining|other) (?:pages|files|sections|components|functions|features) (?:can|should) be (?:added|implemented|created|done) (?:similarly|later|the same way|in the same way)\b/i,
  /pro stručnost(?![\p{L}])/iu,
  /zbytek (?:si )?(?:už )?(?:můžeš|můžete|doplň|doplňte|dodělej|dodělejte)(?![\p{L}])/iu,
  /(?:další|ostatní|zbylé) (?:stránky|soubory|sekce|funkce|komponenty|části) (?:si )?(?:už )?(?:můžeš|můžete) (?:přidat|doplnit|vytvořit|dodělat)/iu,
];

/** Věta, kterou model přehazuje práci na uživatele (mimo bloky kódu; ne když se na konci ptá), jinak null. */
export function lazyEnding(text) {
  const prose = String(text || '').replace(/```[\s\S]*?```/g, ' ').trim();
  if (!prose || /\?\s*$/.test(prose)) return null;
  for (const re of DEFER) { const m = re.exec(prose); if (m) return m[0]; }
  return null;
}

export const LAZY_TEXT = (phrase) => `You left part of the task undone ("${phrase.slice(0, 80)}"). Finish all of it now with your tools: write every file and part the user asked for, then check it. Do not describe what could be done, do it.`;
