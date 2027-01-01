// Argumenty nástrojů, jak je slabší modely opravdu posílají: číslo jako text („960“), jiný název klíče (file_path),
// null u nepovinného. OpenCode je odmítne („SchemaError(Expected number | undefined, got "960"“) a krok přijde vniveč.
// Živě 7.–13. 12. 2026: 5× číslo jako text, 2× neplatné task_id. Opravuje se jen to, co má jediný možný význam;
// chybějící newString se nedoplňuje (mohlo by to smazat kód).
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { pathBack } = createRequire(import.meta.url)('./loosejson.cjs');
const NUM = { read: ['offset', 'limit'], bash: ['timeout'], grep: ['limit'], glob: ['limit'], webfetch: ['timeout'] };
const BOOL = { edit: ['replaceAll'] };
const FILE = { filePath: ['file_path', 'filepath', 'path', 'file', 'filename', 'file_name'] };
const ALIAS = {
  read: FILE,
  write: { ...FILE, content: ['contents', 'text', 'file_text', 'data'] },
  edit: { ...FILE, oldString: ['old_string', 'old_str', 'oldText', 'old_text', 'search'], newString: ['new_string', 'new_str', 'newText', 'new_text', 'replace', 'replacement'], replaceAll: ['replace_all'] },
  bash: { command: ['cmd', 'script'] },
  grep: { pattern: ['query', 'regex', 'search'], include: ['glob', 'include_pattern'] },
  glob: { pattern: ['glob', 'query'] },
  webfetch: { url: ['uri', 'link'] },
  apply_patch: { patchText: ['patch', 'input', 'patch_text'] },
};
const OPTIONAL = { read: ['offset', 'limit'], bash: ['timeout', 'workdir'], grep: ['path', 'include', 'limit'], glob: ['path', 'limit'], webfetch: ['timeout', 'format'], edit: ['replaceAll'], task: ['task_id'] };

// cesty: uvozovky poslané jako součást cesty (`"src/sort.js"`) a `src\test.js`, ze kterého JSON udělal tabulátor
const PATHS = { read: ['filePath'], write: ['filePath'], edit: ['filePath'], bash: ['workdir'], grep: ['path'], glob: ['path'] };

const far = (a, b) => { let d = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const e = [i]; for (let j = 1; j <= b.length; j++) e.push(Math.min(d[j] + 1, e[j - 1] + 1, d[j - 1] + (a[i - 1] !== b[j - 1]))); d = e; } return d.at(-1); };
/**
 * Cesta do projektu opsaná s překlepem („C:\\Users\\jan.novk\\…“, Nemotron Lightning 1. 1. 2027, čtyři pády v jednom běhu) → správná, jinak null. Jen když
 * napsaná složka neexistuje, liší se nejvýš ve dvou jménech o pár písmen a jméno samotného projektu sedí: sousední projekt se tak nezamění.
 */
export function respell(p, dir) {
  if (!dir || typeof p !== 'string' || !/^(?:[A-Za-z]:[\\/]|\/)/.test(p)) return null;
  const win = p.replace(/^\/([a-z])(?=\/)/i, process.platform === 'win32' ? '$1:' : '/$1'), seg = (s) => s.split(/[\\/]+/), D = seg(dir.replace(/[\\/]+$/, '')), X = seg(win), same = (a, b) => a.toLowerCase() === b.toLowerCase();
  if (X.length < D.length || D.length < 3 || !same(X[D.length - 1], D.at(-1))) return null;
  const off = D.map((s, i) => [s, X[i], i]).filter(([a, b]) => !same(a, b)); if (!off.length || off.length > 2 || off.some(([a, b]) => a.length < 4 || far(a.toLowerCase(), b.toLowerCase()) > 3)) return null;
  const sep = dir.includes('\\') ? '\\' : '/'; try { if (fs.existsSync(X.slice(0, off[0][2] + 1).join(sep))) return null; } catch { return null; }
  return [...D, ...X.slice(D.length)].join(sep);
}

/** Opraví args na místě, vrátí seznam změn (prázdný = nic). dir = složka projektu. */
export function fixArgs(tool, args, dir = '') {
  const done = [];
  if (!args || typeof args !== 'object' || Array.isArray(args)) return done;
  for (const [key, names] of Object.entries(ALIAS[tool] || {})) {
    if (args[key] !== undefined) continue;
    const from = names.find((n) => typeof args[n] === 'string' || (key === 'replaceAll' && typeof args[n] === 'boolean'));
    if (from) { args[key] = args[from]; delete args[from]; done.push(`${from} → ${key}`); }
  }
  for (const key of OPTIONAL[tool] || []) if (args[key] === null || (args[key] === '' && key !== 'path')) { delete args[key]; done.push(`${key} prázdné`); }
  for (const key of NUM[tool] || []) if (typeof args[key] === 'string' && /^\s*\d+(?:\.\d+)?\s*$/.test(args[key])) { args[key] = Number(args[key]); done.push(`${key} jako číslo`); }
  for (const key of BOOL[tool] || []) if (typeof args[key] === 'string' && /^(?:true|false)$/i.test(args[key].trim())) { args[key] = /true/i.test(args[key]); done.push(`${key} jako ano/ne`); }
  for (const key of PATHS[tool] || []) if (typeof args[key] === 'string') { const p = pathBack(args[key].trim().replace(/^(["'`])(.+)\1$/, '$2')); if (p && p !== args[key]) { args[key] = p; done.push(`${key} bez uvozovek`); } const r = respell(args[key], dir); if (r) { args[key] = r; done.push(`${key}: překlep ve složce projektu`); } }
  if (tool === 'task' && typeof args.task_id === 'string' && !args.task_id.startsWith('ses')) { delete args.task_id; done.push('neplatné task_id'); }
  return done;
}
