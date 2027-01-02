// `read` bere seznam souborů. Modely posílají v 94 % kroků jediné volání (6 357 kroků uživatele, do 31. 12. 2026) a vedle stojícího
// nástroje read_many si většinou nevšimnou; když je seznam přímo v nástroji, který volají vždy, vezmou všechno naráz (Gemini 3.5
// Flash-Lite na stejném zadání: dřív 0 až 1 soubor, se seznamem 2 až 5). První soubor čte dál samo OpenCode (povolení, obrázky, PDF,
// soubory mimo projekt), zbytek přidá readMany. CZEK_READ_LIST=0 vrátí původní read a read_many.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { target, readMany, SECRET_FILE } from './readmany.mjs';
const { looseList } = createRequire(import.meta.url)('./loosejson.cjs');

export const READ_DESC = `Read files and folders. Takes a list: put EVERY file and range you need now into one call; each separate call costs the user about 10-30 seconds.

- \`files\`: absolute paths or paths in the project, each optionally with lines: "src/a.js", "src/b.js:120-260", "src/c.js:55" (around line 55). A folder lists its entries. Images, PDF, Word (.docx), Excel (.xlsx) and PowerPoint (.pptx) work too: documents come back as text.
- Small files come back whole. For a big file ask for one generous range (200+ lines), not several small slices.
- Lines are numbered as "12: text"; the "12: " prefix is not part of the file.
- Use grep to find names in big files, glob when you do not know the path. Do not use cat, sed, head or tail for files, nor unzip or pdftotext for documents.`;
export const READ_SCHEMA = { type: 'object', properties: { files: { type: 'array', minItems: 1, items: { type: 'string' }, description: 'Every file or range you need now, e.g. ["src/a.js","src/b.js:120-260","test/a.test.js"]' } }, required: ['files'], additionalProperties: false };

const MEDIA = /\.(?:png|jpe?g|gif|webp|bmp|avif|pdf)$/i, WIDE = 150, WHOLE = 200;
const listOf = (v) => { if (typeof v === 'string') { const t = v.trim(); const l = looseList(t); if (l) return listOf(l); return t ? t.split(/\r?\n|,\s+(?=[\w./\\]+\.\w)/).map((s) => s.trim()).filter(Boolean) : []; } return Array.isArray(v) ? v.filter(Boolean).flatMap((x) => (typeof x !== 'string' ? [x] : x.trim().startsWith('[') ? looseList(x) : [x.trim().replace(/^["'`]+|["'`]+\]?$/g, '')])) : v && typeof v === 'object' ? [v] : []; };

/** Úzký výřez rozšíří: model by si o vedlejší řádky řekl dalším krokem. Šířka podle 1 293 skutečných výřezů: 150 řádků ušetří 2,0 % kroků a přidá
 * 54 řádků na výřez, 220 řádků 2,7 % a 94, 600 řádků 4,0 % a 302; co se přidá, jde pak s každým dalším dotazem. */
export function widen(t, total) {
  if (!t.to) return t; const n = t.to - t.from + 1; if (n >= WIDE || !total) return t;
  if (total <= WHOLE) return { ...t, from: 1, to: 0 };
  const add = Math.ceil((WIDE - n) / 2), from = Math.max(1, t.from - add); return { ...t, from, to: Math.min(total, from + WIDE - 1 > t.to ? from + WIDE - 1 : t.to) };
}
const lines = (abs) => { try { const st = fs.statSync(abs); if (!st.isFile() || st.size > 3e6) return 0; return fs.readFileSync(abs, 'utf8').split('\n').length; } catch { return 0; } };

/** Seznam `files` → args pro vestavěný read; zbytek seznamu vrátí. Volání s filePath nechá být (jen rozšíří úzký výřez). */
export function splitRead(args, root, files = args?.files ?? args?.paths) {
  if (!args || typeof args !== 'object') return [];
  const list = listOf(files);
  if (!list.length) {
    if (typeof args.filePath === 'string' && Number(args.limit) > 0) { const w = widen({ file: args.filePath, from: Math.max(1, Number(args.offset) || 1), to: Math.max(1, Number(args.offset) || 1) + Number(args.limit) - 1 }, lines(path.resolve(root, args.filePath))); args.offset = w.from; if (w.to) args.limit = w.to - w.from + 1; else { delete args.offset; delete args.limit; } }
    return [];
  }
  const all = list.slice(0, 20).map(target).filter((t) => t.file).map((t) => { const abs = path.resolve(root, t.file); return { ...widen(t, t.to ? lines(abs) : 0), abs }; });
  const inside = (p) => { const r = path.relative(root, p); return !r.startsWith('..') && !path.isAbsolute(r); };
  // vestavěný read musí dostat to, co readMany nesmí nebo neumí; jinak první soubor, který existuje
  let i = all.findIndex((t) => !inside(t.abs) || SECRET_FILE.test(path.basename(t.abs)) || MEDIA.test(t.abs)); if (i < 0) i = all.findIndex((t) => fs.existsSync(t.abs)); if (i < 0) i = 0;
  const [first] = all.splice(i, 1); if (!first) return [];
  args.filePath = first.abs; delete args.offset; delete args.limit; if (first.from > 1) args.offset = first.from; if (first.to) args.limit = first.to - first.from + 1;
  return all.map((t) => ({ path: t.file, start: t.from, end: t.to || undefined }));
}
/** Zbytek seznamu jako text za výstup vestavěného read. */
export const readRest = (rest, root) => readMany({ files: rest }, { root });
/** Dotaz pro model: u read se seznamem jen `files` (cestu prvního souboru si do volání přidala appka kvůli nástroji a oknu). */
export function cleanReads(messages) {
  for (const m of messages || []) for (const [i, p] of (m?.parts || []).entries()) { const x = p?.type === 'tool' && p.tool === 'read' && p.state?.input; if (!x || !Array.isArray(x.files) || !('filePath' in x)) continue; const { filePath, offset, limit, ...input } = x; m.parts[i] = { ...p, state: { ...p.state, input } }; }
}
