// read_many: víc souborů, částí souborů a hledání jedním voláním. Slabší modely posílají v 82–96 % kroků jediné volání,
// i když jim prompt říká opak; v chatech uživatele 10.–24. 12. 2026 bylo 13 % kroků (281 z 2 121) čtení, jehož cíl model
// znal už o krok dřív. Krok stojí v průměru 32 s. Nápad: batch_search z agy-fast (MIT, A/B −34 % kroků), read_files z
// vercel-labs/fx a Code Mode z OpenCode v2 – vlastní, jednodušší zápis: pole textů, ne skript.
// Soubory mimo projekt a .env nechává nástroji read, který se ptá na povolení. CZEK_READ_MANY=0 vypne.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { respell } from './args.mjs';
import { legacy } from './encoding.mjs';
const { looseList } = createRequire(import.meta.url)('./loosejson.cjs');

const TOTAL = 42000, LINE = 1500, MAX_FILES = 20, MAX_SEARCH = 8, NODE_BIG = 5e6; // OpenCode uřízne výstup nad 51 200 bajtů
// soubory s tajemstvím: stejné pravidlo platí pro read_many i grep (search.mjs)
export const SECRET_FILE = /^\.env(?!\.(?:example|sample|template)$)/i;
export const SECRET_NOTE = 'secrets file – use the read tool, the user decides';
const list = (v) => {
  if (typeof v === 'string') { const t = v.trim(); const l = looseList(t); if (l) return list(l); return t ? t.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : []; }
  return Array.isArray(v) ? v.filter((x) => x != null && x !== '') : v && typeof v === 'object' ? [v] : [];
};

/** „src/a.js:10-80“, „src/a.js:120“, { path, offset, limit } → { file, from, to } */
export function target(x) {
  if (x && typeof x === 'object') {
    const file = String(x.path || x.filePath || x.file || ''), from = Math.max(1, Number(x.offset ?? x.start ?? x.from) || 1), n = Number(x.limit) || 0;
    return { file, from, to: Number(x.end ?? x.to) || (n ? from + n - 1 : 0) };
  }
  const s = String(x).trim().replace(/^["'`]|["'`]$/g, '');
  const m = /^(.*?[^:\\/]):L?(\d+)(?:\s*[-–,:]\s*L?(\d+))?$/.exec(s);
  if (!m) return { file: s, from: 1, to: 0 };
  const from = Math.max(1, Number(m[2])); // jediné číslo = okolí řádku
  return m[3] ? { file: m[1], from, to: Number(m[3]) } : { file: m[1], from: Math.max(1, from - 20), to: from + 100 };
}

const inside = (abs, root) => { const r = path.relative(root, abs); return !r || (!r.startsWith('..') && !path.isAbsolute(r)); };
const show = (abs, root) => (inside(abs, root) ? path.relative(root, abs) || '.' : abs).split(path.sep).join('/');

function load(t, root) {
  const typed = path.resolve(root, t.file), abs = respell(typed, root) || typed, name = show(abs, root);
  if (!t.file) return { name: '(empty path)', err: 'no path given' };
  if (!inside(abs, root)) return { name, err: 'outside the project – use the read tool for it' };
  if (SECRET_FILE.test(path.basename(abs))) return { name, err: SECRET_NOTE };
  let st; try { st = fs.statSync(abs); if (!inside(fs.realpathSync.native(abs), fs.realpathSync.native(root))) return { name, err: 'link outside the project – use the read tool for it' }; } catch { return { name, err: `not found${near(abs, root)}` }; }
  if (st.isDirectory()) { const e = fs.readdirSync(abs, { withFileTypes: true }).filter((x) => x.name !== '.git'); return { name: name + '/', dir: true, total: e.length, from: 1, lines: e.sort((a, b) => b.isDirectory() - a.isDirectory() || a.name.localeCompare(b.name)).slice(0, 200).map((x) => (x.isDirectory() ? x.name + '/' : x.name)) }; }
  if (st.size > NODE_BIG) return { name, err: `${Math.round(st.size / 1e6)} MB – use searches or read with offset/limit` };
  const buf = fs.readFileSync(abs); if (buf.subarray(0, 4000).includes(0)) return { name, err: 'binary file – use the read tool for images and PDFs' };
  const all = (legacy(abs)?.text ?? buf.toString('utf8')).replace(/^\uFEFF/, '').split(/\r?\n/); if (all.length > 1 && all.at(-1) === '') all.pop();
  if (t.from > all.length) return { name, err: `has only ${all.length} lines` };
  const to = Math.min(all.length, t.to >= t.from ? t.to : all.length);
  return { name, total: all.length, from: t.from, lines: all.slice(t.from - 1, to).map((l, i) => `${t.from + i}: ${l.length > LINE ? l.slice(0, LINE) + ' … [line cut]' : l}`) };
}
/** Překlep v cestě: soubor stejného jména ve vedlejších složkách. */
function near(abs, root) {
  const want = path.basename(abs).toLowerCase(), hit = []; let seen = 0;
  const walk = (d, depth) => { if (depth > 5 || hit.length > 2 || seen > 4000) return; let e; try { e = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const x of e) { seen++; if (x.isDirectory()) { if (!/^(\.git|node_modules|target|dist|build|\.venv|venv)$/.test(x.name)) walk(path.join(d, x.name), depth + 1); } else if (x.name.toLowerCase() === want) hit.push(show(path.join(d, x.name), root)); } };
  if (inside(abs, root)) walk(root, 0);
  return hit.length ? `; did you mean ${hit.slice(0, 3).join(' or ')}?` : '';
}

/** Rozdělí místo spravedlivě: malé soubory celé, na velké zbyde stejný díl. */
export function shares(sizes, total) {
  const out = new Array(sizes.length).fill(0), order = sizes.map((s, i) => [s, i]).sort((a, b) => a[0] - b[0]); let left = total;
  order.forEach(([s, i], k) => { const give = Math.min(s, Math.floor(left / (order.length - k))); out[i] = give; left -= give; });
  return out;
}

export async function readMany(args, { root, search = null, total = TOTAL } = {}) {
  const files = list(args.files ?? args.paths ?? args.file).slice(0, MAX_FILES + 1), searches = list(args.searches ?? args.search ?? args.patterns).slice(0, MAX_SEARCH + 1);
  if (!files.length && !searches.length) return 'Nothing to read: pass files (["src/a.js", "src/b.js:120-200"]) and/or searches (["regex"]).';
  const seen = new Set(), got = [];
  for (const x of files.slice(0, MAX_FILES)) { const t = target(x), key = `${path.resolve(root, t.file)}|${t.from}|${t.to}`; if (!seen.has(key)) { seen.add(key); got.push(load(t, root)); } }
  const found = await Promise.all(searches.slice(0, MAX_SEARCH).map(async (s) => {
    const pattern = typeof s === 'object' ? s.pattern || s.query : s, dir = (typeof s === 'object' ? s.path : '') || args.path || '', include = (typeof s === 'object' ? s.include || s.glob : '') || args.include || '';
    if (dir && !inside(path.resolve(root, dir), root)) return { pattern, text: 'outside the project – use the grep tool for it' };
    try { return { pattern, text: search ? String(await search({ pattern: String(pattern || ''), path: dir || undefined, include: include || undefined })) : 'search is not available, use the grep tool' }; } catch (e) { return { pattern, text: `failed: ${e?.message || e}` }; }
  }));
  const bodies = [...got.map((g) => (g.err ? '' : g.lines.join('\n'))), ...found.map((f) => f.text.split(root + path.sep).join('').split(root.split(path.sep).join('/') + '/').join(''))];
  const cap = shares(bodies.map((b) => Buffer.byteLength(b)), total), out = [];
  bodies.forEach((b, i) => {
    const g = got[i], full = Buffer.byteLength(b) <= cap[i]; let text = b;
    if (!full) { let n = 0; const keep = []; for (const l of b.split('\n')) { n += Buffer.byteLength(l) + 1; if (n > cap[i]) break; keep.push(l); } text = keep.join('\n'); if (g) g.kept = keep.length; }
    if (!g) { out.push(`=== search ${JSON.stringify(found[i - got.length].pattern)} ===\n${text}${full ? '' : '\n[more matches – narrow the pattern or add path]'}`); return; }
    if (g.err) { out.push(`=== ${g.name} === ${g.err}`); return; }
    if (g.dir) { out.push(`=== ${g.name} (${g.total} entries) ===\n${text}`); return; }
    const last = g.from + (full ? g.lines.length : g.kept) - 1;
    out.push(`=== ${g.name} (${g.from === 1 && last >= g.total ? `${g.total} lines, whole file` : `lines ${g.from}-${last} of ${g.total}`}) ===\n${text}${full ? '' : `\n[cut to fit; continue with "${g.name}:${last + 1}-${Math.min(g.total, last + 400)}"]`}`);
  });
  if (files.length > MAX_FILES) out.push(`[only the first ${MAX_FILES} files were read]`);
  if (searches.length > MAX_SEARCH) out.push(`[only the first ${MAX_SEARCH} searches were run]`);
  return out.join('\n\n');
}

export function readManyTool(plug, ctx, { grep = null } = {}) {
  const z = plug.tool.schema;
  return plug.tool({
    description: [
      'Read several files (or parts of files) and run several searches in ONE call. Use it instead of read, grep, cat or sed whenever you need two or more things: every separate message costs the user about 30 seconds.',
      '- files: paths, each optionally with lines: "src/a.js", "src/b.js:120-200", "src/c.js:55" (around line 55). A folder lists its entries. Lines come back numbered as "12: text"; the "12: " prefix is not part of the file.',
      '- searches: regular expressions, run over the whole project or only in path.',
      'Before calling, think which other files, ranges and names you will need next and ask for them now.',
      'Example: {"files":["src/index.js","src/db.js:1-120","test/db.test.js"],"searches":["createUser\\\\(","TODO"]}',
    ].join('\n'),
    args: {
      files: z.array(z.string()).optional().describe('Files to read, e.g. ["src/a.js", "src/b.js:120-200"]. Max 20.'),
      searches: z.array(z.string()).optional().describe('Regex patterns to search for, e.g. ["createUser\\\\("]. Max 8.'),
      path: z.string().optional().describe('Only for searches: folder to search in. Omit for the whole project.'),
    },
    async execute(args, toolCtx) {
      const root = toolCtx?.directory || ctx?.directory || process.cwd();
      return readMany(args, { root, search: grep ? (a) => grep.execute(a, toolCtx) : null });
    },
  });
}

/** Kolik posledních kroků po sobě bylo jediné čtení nebo hledání (podle zpráv, které jdou modelu). */
const READ_CMD = /^\s*(?:cd\s+(?:"[^"]+"|'[^']+'|\S+)\s*(?:&&|;)\s*)?(?:cat|sed\s+-n|head|tail|grep|rg|ls|find)\b[^>]*$/;
export const readOnly = (tool, input) => /^(read|grep|glob|list)$/.test(tool) || (tool === 'bash' && READ_CMD.test(String(input?.command || '')));
/** Totéž pro úpravy: skutečné chaty za 21 dní měly 107 kroků s jedinou úpravou hned po jiné jediné úpravě, 87× v témže souboru. */
export const isEdit = (tool) => /^(edit|write|multiedit|apply_patch)$/.test(tool);
export function singleReads(messages, is = readOnly) {
  let n = 0;
  for (let i = (messages?.length || 0) - 1; i >= 0; i--) {
    if (messages[i]?.info?.role !== 'assistant') break;
    const t = (messages[i].parts || []).filter((p) => p?.type === 'tool');
    if (t.length !== 1 || !is(t[0].tool, t[0].state?.input, t[0].state) || (is === isEdit && t[0].state?.status === 'error')) break; // oprava nepovedené úpravy není šance ušetřit krok
    n++;
  }
  return n;
}
export const STREAK_NOTE = (n, readList = false) => readList ? `czek-guard: ${n} messages in a row with a single read or search. If you already know other files or line ranges you need, get them all now with one read call ({"files":["a.js","b.js:100-300"]}) and send searches as several grep calls in the same message.` : `czek-guard: ${n} messages in a row with a single read or search. If you already know other files, line ranges or names you need, get them all now with one read_many call ({"files":["a.js","b.js:100-180"],"searches":["name"]}).`;
/** Spuštěný příkaz, který nic nečte a prošel. V 64 měřených bězích (1 377 kroků) byl samotný příkaz hned po jiném samotném ve 187 krocích: jedno
 *  zkoušení po druhém, až čtrnáct za sebou, a v projektu z nich nezůstal žádný test (2. 1. 2027). */
export const isRun = (tool, input, state) => tool === 'bash' && !READ_CMD.test(String(input?.command || '')) && !(Number(state?.metadata?.exit) > 0 && Number(state.metadata.exit) !== 1);
export const RUN_STREAK_NOTE = (n, tests = false) => `czek-guard: ${n} messages in a row with one command each. Put all the checks you still plan into one command, each with a label: \`echo "--- empty file"; <command>; echo "--- bad price"; <command>\`. Each message costs a whole round trip.${tests ? ' What you check by hand here belongs in the tests of this project: write all the cases there in one go and run them once.' : ''}`;
/** many = model má nástroj edit_many (přidává ho proxy závodu, src/editMany.js) */
export const EDIT_STREAK_NOTE = (n, many = false) => `czek-guard: ${n} messages in a row with a single edit. If you already know the next changes, send them all ${many ? 'now in one edit_many call ({"edits":[{"filePath":"a.js","oldString":"…","newString":"…"},…]})' : 'in one message as separate edit/write calls'}, also several for one file. Each message costs a whole round trip.`;
