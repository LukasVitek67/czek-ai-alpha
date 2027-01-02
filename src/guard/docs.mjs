// Zadání v PDF, Wordu, Excelu a PowerPointu jako text. OpenCode na .docx, .xlsx a .pptx odpoví „Cannot read binary file“ a PDF pošle jako přílohu, kterou
// modely zdarma nevidí. Změřeno 2. 1. 2027 (Nemotron 3 Ultra, test/bench-real/soubory.mjs): na jednu otázku k tabulce 12 příkazů a 176 000 tokenů, u
// přiloženého PDF odpověděl z úplně jiného souboru. Soubor se proto před čtením převede do dočasné složky a model dostane obyčejný text.
// PDF čte pdftotext, který je součástí Gitu pro Windows (appka ho instaluje); Office a LibreOffice jsou zip s XML, na to nic navíc netřeba.
// Všechno se děje v počítači, platí to i pro místní chat. CZEK_DOCS=0 vypne.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
const OFFICE = /\.(?:docx|docm|xlsx|xlsm|pptx|pptm|odt|ods|odp)$/i, PDF = /\.pdf$/i, MAX = 120e6, ENTRY = 60e6, DIR = () => { let t = os.tmpdir(); try { t = fs.realpathSync.native(t); } catch { /* krátká cesta */ } return path.join(t, 'czek-out'); };
export const docsOn = () => process.env.CZEK_DOCS !== '0';
export const isDoc = (f, pdf = true) => typeof f === 'string' && (OFFICE.test(f) || (pdf && PDF.test(f)));
/** Poskytovatelé, jejichž modely vidí PDF i s obrázky a rozvržením → PDF jim zůstane. Programy s předplatným (agent-…) z příloh berou jen obrázky, dostanou text. */
export const seesPdf = (providerID) => /^(?:anthropic|openai|google|google-vertex|google-vertex-anthropic|amazon-bedrock|azure)$/.test(providerID || '');

/** Zip → čtečka souborů podle jména (obsah se rozbalí, až když je potřeba; strop proti zip bombě). */
export function unzip(buf) {
  let e = buf.length - 22; while (e >= 0 && e > buf.length - 66000 && buf.readUInt32LE(e) !== 0x06054b50) e--; if (e < 0 || buf.readUInt32LE(e) !== 0x06054b50) throw new Error('not a zip file (an old .doc/.xls, a damaged or an encrypted file)');
  const list = new Map(); let p = buf.readUInt32LE(e + 16); for (let i = buf.readUInt16LE(e + 10); i > 0 && buf.readUInt32LE(p) === 0x02014b50; i--) { const n = buf.readUInt16LE(p + 28); list.set(buf.toString('utf8', p + 46, p + 46 + n), { how: buf.readUInt16LE(p + 10), size: buf.readUInt32LE(p + 20), at: buf.readUInt32LE(p + 42) }); p += 46 + n + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32); }
  const text = (name) => { const x = list.get(name); if (!x) return ''; const s = x.at + 30 + buf.readUInt16LE(x.at + 26) + buf.readUInt16LE(x.at + 28), raw = buf.subarray(s, s + x.size); return (x.how ? zlib.inflateRawSync(raw, { maxOutputLength: ENTRY }) : raw).toString('utf8'); };
  return { names: [...list.keys()], text };
}
const un = (s) => s.replace(/&(?:lt|gt|amp|quot|apos|#(\d+)|#x([0-9a-f]+));/gi, (m, d, h) => (d ? String.fromCodePoint(+d) : h ? String.fromCodePoint(parseInt(h, 16)) : { '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"', '&apos;': "'" }[m.toLowerCase()]));
const attr = (tag, name) => { const m = new RegExp(`(?:^|[\\s:])${name}="([^"]*)"`).exec(tag); return m ? un(m[1]) : null; }, cell = (s) => String(s).replace(/\s*\n\s*/g, ' / ').replace(/\|/g, '\\|').trim();
const table = (rows) => { const w = Math.max(0, ...rows.map((r) => r.length)); if (!w) return ''; const line = (r) => '| ' + Array.from({ length: w }, (_, i) => cell(r[i] ?? '')).join(' | ') + ' |'; return [line(rows[0]), '|' + ' --- |'.repeat(w), ...rows.slice(1).map(line)].join('\n'); };

/** Word: nadpisy, odstavce, odrážky, tabulky a poznámky pod čarou; smazaný text ze sledování změn ne. */
export function docxText(z) {
  const level = new Map(); for (const m of z.text('word/styles.xml').matchAll(/<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>([\s\S]*?)<\/w:style>/g)) { const n = /<w:name w:val="(?:heading|nadpis) (\d)"/i.exec(m[2]); if (n) level.set(m[1], +n[1]); else if (/<w:name w:val="Title"/i.test(m[2])) level.set(m[1], 1); }
  const runs = (x) => un(x.replace(/<w:del\b(?![^>]*\/>)[\s\S]*?<\/w:del>/g, '').replace(/<w:tab\/>/g, '\t').replace(/<w:(?:br|cr)\b[^>]*\/>/g, '\n').replace(/<w:footnoteReference\b[^>]*w:id="(\d+)"[^>]*\/>/g, '[^$1]').replace(/<w:instrText\b[\s\S]*?<\/w:instrText>/g, '').replace(/<[^>]+>/g, ''));
  const para = (x) => { const t = runs(x).replace(/[ \t]+$/g, ''); if (!t.trim()) return ''; const st = level.get(/<w:pStyle w:val="([^"]+)"/.exec(x)?.[1]), num = /<w:numPr>[\s\S]*?<\/w:numPr>/.exec(x)?.[0]; return st ? '#'.repeat(st) + ' ' + t.trim() : num ? '  '.repeat(+(/<w:ilvl w:val="(\d+)"/.exec(num)?.[1] || 0)) + '- ' + t.trim() : t; };
  const body = (x) => { const out = []; let i = 0; const re = /<w:(tbl|p)\b(?:[^>]*[^/])?>/g; for (let m; (re.lastIndex = i, m = re.exec(x));) { if (m[1] === 'p') { const e = x.indexOf('</w:p>', m.index); if (e < 0) break; out.push(para(x.slice(m.index, e))); i = e + 6; continue; }
    let d = 1, e = re.lastIndex; const t = /<(\/?)w:tbl(?:>|\s[^>]*>)/g; t.lastIndex = e; for (let k; d && (k = t.exec(x));) { d += k[1] ? -1 : 1; e = t.lastIndex; } const inner = x.slice(re.lastIndex, e - 8); out.push(table(split(inner, 'w:tr').map((r) => split(r, 'w:tc').map((c) => body(c).replace(/\n{2,}/g, '\n'))))); i = e; } return out.filter((s, n) => s || out[n - 1]).join('\n\n').replace(/\n\n(?=\s*- )(?<=(?:^|\n)\s*- [^\n]*\n\n)/g, '\n'); };
  const notes = [...z.text('word/footnotes.xml').matchAll(/<w:footnote\b[^>]*w:id="(\d+)"[^>]*>([\s\S]*?)<\/w:footnote>/g)].map((m) => [m[1], runs(m[2]).trim()]).filter((n) => n[1]).map(([id, t]) => `[^${id}]: ${t}`);
  const main = z.text('word/document.xml'); if (!main) throw new Error('no Word document inside'); return [body(main.slice(main.indexOf('<w:body>') + 8)), ...notes].join('\n\n').trim();
}
/** Prvky jedné úrovně (tabulka v buňce se nerozdělí). */
function split(x, tag) { const out = [], re = new RegExp(`<(/?)${tag}(?:>|\\s[^>]*>)`, 'g'); let d = 0, s = 0; for (let m; (m = re.exec(x));) { if (m[0].endsWith('/>')) continue; if (!m[1]) { if (!d++) s = re.lastIndex; } else if (!--d) out.push(x.slice(s, m.index)); } return out; }

const col = (r) => { let n = 0; for (const c of /^[A-Z]+/.exec(r)?.[0] || '') n = n * 26 + c.charCodeAt(0) - 64; return n - 1; };
const isDate = (id, code) => (id >= 14 && id <= 22) || (id >= 45 && id <= 47) || (id >= 27 && id <= 36) || (!!code && /[dmyhs]/i.test(code.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '')) && !/general/i.test(code));
function when(v, base) { const d = new Date(Math.round((v - (base ? 24107 : 25569)) * 864e5)), s = d.toISOString(); return v < 1 ? s.slice(11, 19) : Number.isInteger(v) ? s.slice(0, 10) : s.slice(0, 16).replace('T', ' '); }
/** Excel → [{ name, rows, formulas }]; hodnoty tak, jak je spočítal Excel, data jako 2026-03-01. */
export function xlsxSheets(z) {
  const book = z.text('xl/workbook.xml'), rel = new Map([...z.text('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)].map((m) => [attr(m[0], 'Id'), attr(m[0], 'Target')])), plain = (x) => un([...x.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));
  const shared = [...z.text('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => plain(m[1] || '')), st = z.text('xl/styles.xml'), fmt = new Map([...st.matchAll(/<numFmt\b[^>]*>/g)].map((m) => [attr(m[0], 'numFmtId'), attr(m[0], 'formatCode')])), dates = [...(/<cellXfs\b[\s\S]*?<\/cellXfs>/.exec(st)?.[0] || '').matchAll(/<xf\b[^>]*>/g)].map((m) => isDate(+attr(m[0], 'numFmtId'), fmt.get(attr(m[0], 'numFmtId')))), base = /date1904="(?:1|true)"/.test(book);
  const out = []; for (const m of book.matchAll(/<sheet\b[^>]*>/g)) { const t = rel.get(attr(m[0], 'r:id') || attr(m[0], 'id')) || ''; if (!/worksheet/.test(t)) continue; const x = z.text(t.startsWith('/') ? t.slice(1) : 'xl/' + t), rows = []; let formulas = 0;
    for (const r of x.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) { const row = []; for (const c of r[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) { const ty = attr(c[1], 't'), v = un(/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(c[2] || '')?.[1] || ''); if (/<f\b/.test(c[2] || '')) formulas++; const at = attr(c[1], 'r'), i = at ? col(at) : row.length; row[i] = ty === 's' ? shared[+v] ?? '' : ty === 'inlineStr' ? plain(c[2] || '') : ty === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : v !== '' && !ty?.match(/str|e/) && dates[+attr(c[1], 's')] && Number.isFinite(+v) ? when(+v, base) : v; } const n = +attr(r[1], 'r') || rows.length + 1; while (rows.length < n - 1 && rows.length < 1e5) rows.push([]); rows.push(Array.from(row, (c) => c ?? '')); }
    out.push({ name: attr(m[0], 'name') || 'List', rows, formulas, hidden: /hidden/i.test(attr(m[0], 'state') || '') }); } return out;
}
export function pptxText(z) {
  const num = (n) => +/(\d+)\.xml$/.exec(n)[1], say = (x) => split(x, 'a:p').map((p) => un(p.replace(/<a:br\b[^>]*\/>/g, '\n').replace(/<[^>]+>/g, '')).trim()).filter(Boolean);
  return z.names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => num(a) - num(b)).map((n) => { const x = z.text(n), t = split(x, 'a:tbl').map((b) => table(split(b, 'a:tr').map((r) => split(r, 'a:tc').map((c) => say(c).join(' '))))), l = say(x.replace(/<a:tbl>[\s\S]*?<\/a:tbl>/g, '')), note = /Target="([^"]*notesSlide\d+\.xml)"/.exec(z.text(n.replace('slides/', 'slides/_rels/') + '.rels'))?.[1], said = note ? say(z.text('ppt/notesSlides/' + path.posix.basename(note))).filter((s) => !/^\d+$/.test(s)) : []; return [`## Slide ${num(n)}${l[0] ? ': ' + l[0] : ''}`, ...l.slice(1).map((s) => '- ' + s), ...t, ...(said.length ? ['Notes: ' + said.join(' ')] : [])].join('\n'); }).join('\n\n');
}
/** LibreOffice: odstavce, nadpisy, tabulky; u .ods listy. */
export function odfText(z) { const x = z.text('content.xml'); if (!x) throw new Error('no content inside'); const t = (s) => un(s.replace(/<text:(?:tab|s)\b[^>]*\/>/g, ' ').replace(/<text:line-break\/>/g, '\n').replace(/<\/text:(?:p|h)>/g, '\n').replace(/<[^>]+>/g, '')).trim(), rows = (b) => split(b, 'table:table-row').map((r) => [...r.matchAll(/<table:(?:covered-)?table-cell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/table:(?:covered-)?table-cell>)/g)].flatMap((c) => Array(Math.min(+(attr(c[1], 'number-columns-repeated') || 1), 50)).fill(t(c[2] || '')))).map((r) => { while (r.length && !r.at(-1)) r.pop(); return r; });
  return x.slice(Math.max(0, x.indexOf('<office:body>'))).replace(/<table:table\b([^>]*)>([\s\S]*?)<\/table:table>/g, (_m, a, b) => `<text:p>${(attr(a, 'name') ? '## ' + attr(a, 'name') + '\n\n' : '') + table(rows(b).filter((r) => r.length)).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text:p>`).replace(/<text:h\b[^>]*outline-level="(\d)"[^>]*>/g, (_m, n) => '\n' + '#'.repeat(+n) + ' ').replace(/<text:list-item>\s*<text:p\b[^>]*>/g, '- ').replace(/<text:tab\/>/g, '\t').replace(/<text:line-break\/>/g, '\n').replace(/<\/text:(?:p|h)>/g, '\n').split(/<[^>]+>/).map(un).join('').replace(/\n{3,}/g, '\n\n').trim(); }

/** pdftotext z Gitu pro Windows (vedle bash.exe) nebo z PATH. */
function pdftotext() { const sh = process.env.SHELL || '', near = /[\\/]git[\\/].*bash(?:\.exe)?$/i.test(sh) ? [sh.replace(/[\\/](?:usr[\\/])?bin[\\/]bash(?:\.exe)?$/i, '')] : [], roots = [...near, process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Git'), process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'Git')].filter(Boolean); if (process.platform === 'win32') for (const r of roots) for (const m of ['mingw64', 'clangarm64', 'mingw32']) { const f = path.join(r, m, 'bin', 'pdftotext.exe'); if (fs.existsSync(f)) return f; } return 'pdftotext'; }
const run = (file, args, ms = 30000) => new Promise((ok, no) => execFile(file, args, { timeout: ms, maxBuffer: 80e6, windowsHide: true, encoding: 'utf8' }, (e, out, err) => (e ? no(new Error(e.code === 'ENOENT' ? 'pdftotext is not installed' : /password/i.test(err) ? 'the PDF is locked by a password' : String(err || e.message).trim().split('\n')[0])) : ok(out))));
export async function pdfText(file) { const pages = (await run(pdftotext(), ['-layout', '-enc', 'UTF-8', file, '-'])).replace(/\r/g, '').split('\f').map((p) => p.replace(/[ \t]+$/gm, '').replace(/^ {5,}/gm, '    ').replace(/(\S) {4,}(?=\S)/g, '$1    ').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '')); if (pages.length > 1 && !pages.at(-1)) pages.pop(); return { pages: pages.length, text: pages.join('').trim() ? pages.map((p, i) => `--- page ${i + 1} ---\n${p}`).join('\n\n') : '' }; }

const csv = (rows) => rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${String(c).replace(/"/g, '""')}"` : c)).join(',')).join('\n');
/** Převede soubor a vrátí cestu k textu, který si model přečte místo něj. Podruhé (stejný čas a velikost) jen vrátí hotové. */
export async function convert(file, { dir = DIR(), name = path.basename(file) } = {}) {
  const st = fs.statSync(file); if (!st.isFile()) throw new Error('not a file'); if (st.size > MAX) throw new Error('the file is larger than 120 MB');
  const to = path.join(dir, 'doc-' + crypto.createHash('sha1').update(`${file}|${st.size}|${st.mtimeMs}`).digest('hex').slice(0, 10)), safe = name.replace(/[^\p{L}\p{N}._ -]+/gu, '_'), out = path.join(to, safe + '.md'); if (fs.existsSync(out)) return out; fs.mkdirSync(to, { recursive: true });
  let text, what; if (PDF.test(name)) { const p = await pdfText(file); what = `a PDF, ${p.pages} page${p.pages > 1 ? 's' : ''}`; text = p.text || 'There is no text in this PDF, it is made of pictures (a scan). Tell the user you cannot read it, or ask for the text.'; } else {
    const z = unzip(fs.readFileSync(file)); if (/\.xls[xm]$/i.test(name)) { const l = xlsxSheets(z); what = `an Excel workbook, ${l.length} sheet${l.length > 1 ? 's' : ''}`; text = l.map((s) => { while (s.rows.length && !s.rows.at(-1).some(Boolean)) s.rows.pop(); const f = path.join(to, `${safe}.${s.name.replace(/[^\p{L}\p{N}_-]+/gu, '_')}.csv`); fs.writeFileSync(f, csv(s.rows)); return `## Sheet "${s.name}"${s.hidden ? ' (hidden)' : ''}: ${s.rows.length} rows\n${s.rows.length > 12 ? `Do not add numbers up in your head: this sheet as CSV for a script is in ${f.replace(/\\/g, '/')}\n` : ''}\n${table(s.rows)}`; }).join('\n\n'); }
    else if (/\.doc[xm]$/i.test(name)) { what = 'a Word document'; text = docxText(z); } else if (/\.ppt[xm]$/i.test(name)) { what = 'a PowerPoint presentation'; text = pptxText(z); } else { what = 'a LibreOffice document'; text = odfText(z); } }
  fs.writeFileSync(out, `[${name} is ${what}; this is its text, without pictures. To change the original, edit the file itself, not this copy.]\n\n${text}\n`); return out;
}

const piece = (out, max) => { const t = fs.readFileSync(out, 'utf8').trim(); return t.length > max ? `${t.slice(0, max)}\n[… ${t.length - max} more characters in ${out.replace(/\\/g, '/')}]` : t; };
/** Volání read: dokument → cesta k jeho textu. rest = další soubory ze seznamu `files`; dokumenty z něj vyjme a vrátí zvlášť. */
export async function readDocs(args, rest, root, { pdf = true } = {}) {
  const more = []; for (let i = rest.length - 1; i >= 0; i--) if (isDoc(rest[i].path, pdf)) more.unshift(path.resolve(root, rest.splice(i, 1)[0].path)); let from = null;
  if (isDoc(args?.filePath, pdf)) { const abs = path.resolve(root, args.filePath); if (fs.existsSync(abs)) { try { args.filePath = await convert(abs); from = abs; } catch (e) { throw new Error(`${path.basename(abs)} could not be turned into text: ${e.message}. Tell the user what is wrong with the file; do not guess its content.`); } } }
  return { from, more };
}
/** Text dalších dokumentů za výstup read. */
export const moreDocs = async (list) => (await Promise.all(list.map(async (f) => { try { return `<file path="${f.replace(/\\/g, '/')}">\n${piece(await convert(f), 30000)}\n</file>`; } catch (e) { return `<file path="${f.replace(/\\/g, '/')}">\nnot read: ${e.code === 'ENOENT' ? 'there is no such file' : e.message}\n</file>`; } }))).join('\n\n');
/** Soubor zmíněný ve zprávě přes @: OpenCode ho zkusí přečíst samo a do zprávy dá „Cannot read binary file“ → místo toho text. */
export async function mentioned(text) { const m = /^Read tool failed to read (.+) with the following error: Cannot read binary file/s.exec(text || ''); if (!m || !isDoc(m[1])) return null; try { return piece(await convert(m[1]), 24000); } catch (e) { return `${path.basename(m[1])} could not be turned into text: ${e.message}. Tell the user; do not guess its content.`; } }

/** Přiložené dokumenty (data URL) → text do zprávy. Dlouhý dokument se vloží po 24 000 znaků, celý zůstane v souboru. */
export async function attached(part, { dir = DIR() } = {}) {
  const m = /^data:([^;,]+)[^,]*;base64,(.+)$/s.exec(part?.url || ''), name = part?.filename || 'document.pdf'; if (!m || !(m[1] === 'application/pdf' || isDoc(name))) return null;
  const buf = Buffer.from(m[2], 'base64'), file = path.join(dir, 'att-' + crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12), isDoc(name) ? name.replace(/[^\p{L}\p{N}._ -]+/gu, '_') : 'document.pdf'); if (!fs.existsSync(file)) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, buf); }
  try { const out = await convert(file, { dir }), t = piece(out, 24000); return `[The user attached ${name}.]\n${t}\n[End of ${name}. The original is saved as ${file.replace(/\\/g, '/')}]`; } catch (e) { return `[The user attached ${name}, but its text could not be read: ${e.message}. Tell the user; do not guess the content and do not take another file instead. The original is saved as ${file.replace(/\\/g, '/')}]`; }
}
