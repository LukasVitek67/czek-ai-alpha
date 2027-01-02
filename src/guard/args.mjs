// Argumenty nástrojů, jak je slabší modely opravdu posílají: číslo jako text („960“), jiný název klíče (file_path),
// null u nepovinného. OpenCode je odmítne („SchemaError(Expected number | undefined, got "960"“) a krok přijde vniveč.
// Živě 7.–13. 12. 2026: 5× číslo jako text, 2× neplatné task_id. Opravuje se jen to, co má jediný možný význam;
// chybějící newString se nedoplňuje (mohlo by to smazat kód).
import fs from 'node:fs';
import os from 'node:os';
import { createRequire } from 'node:module';
const { pathBack } = createRequire(import.meta.url)('./loosejson.cjs');
const NUM = { read: ['offset', 'limit'], bash: ['timeout'], grep: ['limit'], glob: ['limit'], webfetch: ['timeout'] };
const BOOL = { edit: ['replaceAll'] };
const FILE = { filePath: ['file_path', 'filepath', 'path', 'file', 'filename', 'file_name'] };
const ALIAS = {
  read: { ...FILE, offset: ['start_line', 'startLine', 'from_line'], limit: ['max_lines', 'num_lines', 'line_count'] },
  write: { ...FILE, content: ['contents', 'text', 'file_text', 'data'] },
  edit: { ...FILE, oldString: ['old_string', 'old_str', 'oldText', 'old_text', 'search'], newString: ['new_string', 'new_str', 'newText', 'new_text', 'replace', 'replacement'], replaceAll: ['replace_all', 'all'] },
  bash: { command: ['cmd', 'script'], workdir: ['cwd', 'working_directory', 'dir', 'directory'] },
  grep: { pattern: ['query', 'regex', 'search'], include: ['glob', 'include_pattern'], path: ['dir', 'directory', 'folder', 'file_path', 'filePath'] },
  glob: { pattern: ['glob', 'query'], path: ['dir', 'directory', 'folder'] },
  read_many: { files: ['paths'] },
  webfetch: { url: ['uri', 'link'], query: ['prompt', 'question'] },
  web_search: { query: ['q', 'search_query', 'search_term', 'question'] },
  apply_patch: { patchText: ['patch', 'input', 'patch_text'] },
};
const OPTIONAL = { read: ['offset', 'limit'], bash: ['timeout', 'workdir'], grep: ['path', 'include', 'limit'], glob: ['path', 'limit'], webfetch: ['timeout', 'format', 'query'], web_search: ['range'], edit: ['replaceAll'], task: ['task_id'] };
const NULLISH_STR = /^(?:undefined|null)$/i;

/** Úprava bez `filePath`: soubor z tohohle chatu, který hledaný text obsahuje právě jednou, a je jediný. Jinak '' a model dostane chybu jako dřív. */
export function fileOf(oldString, files) {
  if (typeof oldString !== 'string' || oldString.trim().length < 8) return ''; const old = oldString.replace(/\r\n/g, '\n'), hit = [];
  for (const f of new Set(files.filter(Boolean))) { let t; try { if (fs.statSync(f).size > 400_000) continue; t = fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'); } catch { continue; } const i = t.indexOf(old); if (i < 0) continue; if (t.indexOf(old, i + 1) >= 0) return ''; hit.push(f); }
  return hit.length === 1 ? hit[0] : '';
}
/** Cesta z Git Bashe v nástroji pro soubory: `/c/Users/…` → `C:/Users/…`, `/tmp/…` → stejná složka, jakou tím myslí bash (v chatech uživatele 15× „File /c/Users/… not found“). */
export function fromBash(p, dir) {
  if (process.platform !== 'win32' || typeof p !== 'string' || p[0] !== '/' || p[1] === '/') return null; const has = (x) => { try { return fs.existsSync(x); } catch { return false; } };
  const d = /^\/([a-z])(?:\/|$)/i.exec(p); if (d && has(d[1] + ':/')) return d[1].toUpperCase() + ':/' + p.slice(3);
  if (/^\/tmp(?:\/|$)/.test(p)) { let t = os.tmpdir(); try { t = fs.realpathSync.native(t); } catch { /* krátká */ } const real = t.replace(/\\/g, '/') + p.slice(4); return !has(real) && has((/^[A-Za-z]:/.exec(dir || '')?.[0] || 'C:') + p) ? null : real; }
  return null;
}
// cesty: uvozovky poslané jako součást cesty (`"src/sort.js"`) a `src\test.js`, ze kterého JSON udělal tabulátor
const PATHS = { read: ['filePath'], write: ['filePath'], edit: ['filePath'], bash: ['workdir'], grep: ['path'], glob: ['path'] };

const far = (a, b) => { let d = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const e = [i]; for (let j = 1; j <= b.length; j++) e.push(Math.min(d[j] + 1, e[j - 1] + 1, d[j - 1] + (a[i - 1] !== b[j - 1]))); d = e; } return d.at(-1); };
/**
 * Cesta do projektu opsaná s překlepem („C:\\Users\\jan.novk\\…“, Nemotron Lightning 1. 1. 2027, čtyři pády v jednom běhu) → správná, jinak null. Jen když
 * napsaná složka neexistuje, liší se nejvýš ve dvou jménech o pár písmen a jméno samotného projektu sedí: sousední projekt se tak nezamění.
 */
export function respell(p, dir) {
  if (!dir || typeof p !== 'string' || !/^(?:[A-Za-z]:[\\/]|\/)/.test(p)) return null;
  const win = p.replace(/^\/([a-z])(?=\/)/i, process.platform === 'win32' ? '$1:' : '/$1'), seg = (s) => s.split(/[\\/]+/), D = seg(dir.replace(/[\\/]+$/, '')), X = seg(win), same = (a, b) => a.toLowerCase() === b.toLowerCase(), sep = dir.includes('\\') ? '\\' : '/';
  // vynechaná složka projektu: „…/czek/CHANGELOG.md“ místo „…/czek/sklad/CHANGELOG.md“ (Nemotron Super VL 2. 1. 2027, dvakrát v jednom běhu); jen když napsaný soubor není a ten v projektu ano
  if (D.length >= 3 && X.length >= D.length && !same(X[D.length - 1], D.at(-1)) && D.slice(0, -1).every((s, i) => same(s, X[i]))) { const t = [...D, ...X.slice(D.length - 1)].join(sep); try { if (!fs.existsSync(X.slice(0, D.length).join(sep)) && fs.statSync(t).isFile()) return t; } catch { /* ani v projektu není */ } return null; }
  if (X.length < D.length || D.length < 3 || !same(X[D.length - 1], D.at(-1))) return null;
  const off = D.map((s, i) => [s, X[i], i]).filter(([a, b]) => !same(a, b)); if (!off.length || off.length > 2 || off.some(([a, b]) => a.length < 4 || far(a.toLowerCase(), b.toLowerCase()) > 3)) return null;
  try { if (fs.existsSync(X.slice(0, off[0][2] + 1).join(sep))) return null; } catch { return null; }
  return [...D, ...X.slice(D.length)].join(sep);
}

/** Opraví args na místě, vrátí seznam změn (prázdný = nic). dir = složka projektu. */
export function fixArgs(tool, args, dir = '') {
  const done = [];
  if (!args || typeof args !== 'object' || Array.isArray(args)) return done;
  const nums = new Set(NUM[tool] || []);
  for (const [key, names] of Object.entries(ALIAS[tool] || {})) {
    if (args[key] !== undefined) continue;
    const from = names.find((n) => typeof args[n] === 'string' || (nums.has(key) && typeof args[n] === 'number') || (key === 'replaceAll' && typeof args[n] === 'boolean') || (key === 'files' && Array.isArray(args[n])));
    if (from) { args[key] = args[from]; delete args[from]; done.push(`${from} → ${key}`); }
  }
  for (const key of OPTIONAL[tool] || []) if (args[key] === null || (args[key] === '' && key !== 'path') || (typeof args[key] === 'string' && NULLISH_STR.test(args[key].trim()))) { delete args[key]; done.push(`${key} prázdné`); }
  for (const key of NUM[tool] || []) if (typeof args[key] === 'string' && /^\s*\d+(?:\.\d+)?\s*$/.test(args[key])) { args[key] = Number(args[key]); done.push(`${key} jako číslo`); }
  if (tool === 'read') {
    if (args.offset === 0) { args.offset = 1; done.push('offset 0 → 1'); }
    if (args.limit === 0) { delete args.limit; done.push('limit 0 prázdné'); }
  }
  for (const key of BOOL[tool] || []) if (typeof args[key] === 'string' && /^(?:true|false)$/i.test(args[key].trim())) { args[key] = /true/i.test(args[key]); done.push(`${key} jako ano/ne`); }
  for (const key of PATHS[tool] || []) if (typeof args[key] === 'string') { const p = pathBack(args[key].trim().replace(/^(["'`])(.+)\1$/, '$2')); if (p && p !== args[key]) { args[key] = p; done.push(`${key} bez uvozovek`); } const b = fromBash(args[key], dir); if (b) { args[key] = b; done.push(`${key}: cesta z Git Bashe`); } const r = respell(args[key], dir); if (r) { args[key] = r; done.push(`${key}: překlep ve složce projektu`); } }
  if (tool === 'task' && typeof args.task_id === 'string' && !args.task_id.startsWith('ses')) { delete args.task_id; done.push('neplatné task_id'); }
  return done;
}
