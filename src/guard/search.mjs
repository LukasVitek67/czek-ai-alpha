// czek-guard: glob a grep přes ripgrep, které přeskakují node_modules a další závislostní složky.
// Plugin nástroj se stejným jménem nahradí vestavěný (OpenCode 1.19.5). Bez rg vrací {}; bez balíčku
// @opencode-ai/plugin na disku schema schématu nahradí shim (loadPluginApi), čekání se nedělá.
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SECRET_FILE, SECRET_NOTE } from './readmany.mjs';

// Běžné hledání v projektu: jen jistě závislostní/generované složky (dist/build/out tu nejsou – můžou nést
// skutečné soubory projektu). U velkého kořene se přidá HUGE_EXTRA (cache a build složky napříč diskem).
const EXCLUDE = ['node_modules', 'target', '.venv', 'venv', '__pycache__', '.next', '.nuxt', '.turbo', '.gradle'];
const HUGE_EXTRA = ['.cargo', '.rustup', '.cache', 'vendor', 'Library', 'AppData', 'dist', 'build', 'out'];
const LIMIT = 100;
const TIME_BUDGET_MS = 15000; // strop pro běžné hledání
const HUGE_BUDGET_MS = 8000; // kratší strop pro velké kořeny (disk, domovská složka, cache)
const HUGE_NOTE = '\n\n(Searched a very large root; dependency/cache folders were skipped and the search was time-limited. Narrow the path to your project for complete results.)';
const TIME_NOTE = '\n\n(Search time limit reached; results are partial. Narrow the path or pattern.)';
const NOTE = '- Dependency and build folders (node_modules, target, .venv, __pycache__, .next, ...) are skipped unless the glob, include or path names them.';

const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

// Model (zvlášť když shim schématu označí všechna pole jako required) může místo volitelného path poslat
// literal „undefined"/„null" nebo bílé znaky — description před nimi varuje, ale execute bere takovou hodnotu
// jako vynechání místo toho, aby končil chybou (změřeno test/oc-search-e2e.js: literal = chyba nástroje).
const JUNK_OPT = /^(undefined|null)$/i;
const cleanOpt = (v) => (typeof v === 'string' && (JUNK_OPT.test(v.trim()) || !v.trim()) ? undefined : v);
// Windows zpětná lomítka v globu (`src\*.js`) ripgrep bere jako escape; čárkou oddělené vzory bez složených závorek (`*.ts, *.tsx`) nefungují
export function normGlob(raw, stripDotSlash = false) {
  if (typeof raw !== 'string') return raw;
  let s = raw.trim();
  s = process.platform === 'win32' || /^[A-Za-z]:\\/.test(s) ? s.replace(/\\/g, '/') : s.replace(/\\(?![*?[\]{}\\])/g, '/');
  if (stripDotSlash) s = s.replace(/^\.\/+(?=\S)/, '');
  if (s.includes(',') && !/[{}]/.test(s)) {
    const parts = s.split(',').map((x) => x.trim()).filter(Boolean);
    if (parts.length > 1) s = `{${parts.join(',')}}`;
  }
  return s;
}

// rg.exe z PATH, jinak ten, který si stáhne OpenCode do své bin složky. POZOR: na Windows ji OpenCode dává do
// CACHE (XDG_CACHE_HOME, běžně ~/.cache/opencode/bin/rg.exe), ne do data složky. Dřív se hledalo jen v
// ~/.local/share/opencode/bin → na Windows se rg nenašel, guard glob/grep se vůbec nenasadil a OpenCode spadl
// zpět na vestavěné bez stropu a bez vyloučení (změřeno 20. 11.: glob/grep běžely 160–225 s a umřely na 120s killu).
export function findRg() {
  const name = process.platform === 'win32' ? 'rg.exe' : 'rg';
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    const clean = dir.trim().replace(/^"+|"+$/g, '');
    if (clean && isFile(path.join(clean, name))) return path.join(clean, name);
  }
  const home = os.homedir();
  const dataHome = process.env.XDG_DATA_HOME || path.join(home, '.local', 'share');
  const cacheHome = process.env.XDG_CACHE_HOME || path.join(home, '.cache');
  const cands = [
    path.join(dataHome, 'opencode', 'bin', name), // XDG_DATA_HOME, jinak ~/.local/share
    path.join(cacheHome, 'opencode', 'bin', name), // XDG_CACHE_HOME, jinak ~/.cache (Windows: sem OpenCode dává rg)
  ];
  for (const c of cands) if (isFile(c)) return c;
  return null;
}

// Velký kořen: disk (C:\, /), domovská složka nebo uvnitř cache (.cargo, .rustup, AppData, .cache)
export function isHugeRoot(dir) {
  const raw = String(dir || '').trim();
  if (/^[A-Za-z]:[\\/]*$/.test(raw)) return true;
  const d = path.resolve(raw || '.');
  if (d === path.parse(d).root) return true;
  const low = (p) => path.resolve(p).toLowerCase();
  if (low(d) === low(os.homedir())) return true;
  const cacheSegs = ['.cargo', '.rustup', 'appdata', '.cache'];
  return d.split(/[\\/]+/).some((s) => cacheSegs.includes(s.toLowerCase()));
}

// vynechá složku, pokud ji uživatel zmínil v globu, include nebo cestě (explicitní hledání funguje); hledaný obsah
// nerozhoduje – grep „event.target“ nesmí zapnout prohledávání target/
// u velkého kořene vynechá vždy všechno (zmínku uživatele ignoruje)
export function exclusions(dir, ...texts) {
  if (isHugeRoot(dir)) return [...EXCLUDE, ...HUGE_EXTRA].map((n) => `--glob=!**/${n}/**`);
  const segs = dir.split(/[\\/]+/);
  const hay = texts.filter(Boolean).join(' ');
  return EXCLUDE.filter((n) => !hay.includes(n) && !segs.includes(n)).map((n) => `--glob=!**/${n}/**`);
}

// poznámka pro výstup: velký kořen vždy, jinak jen když vypršel čas
function noteFor(dir, timedOut) {
  if (isHugeRoot(dir)) return HUGE_NOTE;
  return timedOut ? TIME_NOTE : '';
}

// chybný vzor nebo glob: rg končí 2 a píše na stderr (nečitelné soubory potlačuje --no-messages)
const rgError = (what, err) => new Error(`Invalid ${what} – ripgrep: ${err.trim().replace(/^rg: /, '').slice(0, 600)}\nPatterns are ripgrep (Rust) regular expressions and globs: escape special characters with a backslash to search for them literally (e.g. "foo\\(" or "[{]").`);

// spustí rg a streamuje řádky; onLine vrací false → zastavit a ubít proces; po budgetMs ho ubije (timedOut)
function runRg(rg, args, cwd, abort, onLine, budgetMs = TIME_BUDGET_MS) {
  return new Promise((resolve, reject) => {
    const child = spawn(rg, args, { cwd, windowsHide: true });
    let stopped = false;
    let timedOut = false;
    let buf = '';
    let err = '';
    const stop = () => { if (!stopped) { stopped = true; buf = ''; child.kill(); } };
    const onAbort = () => stop();
    const timer = setTimeout(() => { timedOut = true; stop(); }, budgetMs);
    timer.unref?.();
    if (abort) { if (abort.aborted) stop(); else abort.addEventListener('abort', onAbort, { once: true }); }
    const cleanup = () => { clearTimeout(timer); if (abort) abort.removeEventListener('abort', onAbort); };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      if (stopped) return;
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, '');
        buf = buf.slice(i + 1);
        if (line && onLine(line) === false) { stop(); return; }
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d) => { if (err.length < 4000) err += d; });
    child.on('error', (e) => { cleanup(); reject(e); });
    child.on('close', (code) => {
      cleanup();
      if (abort?.aborted) return reject(new Error('aborted'));
      if (buf && !stopped) onLine(buf.replace(/\r$/, ''));
      resolve({ code, stopped, err, timedOut });
    });
  });
}

// Schéma nástrojů bez balíčku na disku: tool() v @opencode-ai/plugin je identita (dist/tool.js: `return input`),
// jediná reálná závislost je zod kvůli schématům. Shim je nahrazuje prostými JSON Schema objekty – OpenCode
// (1.19.5, ToolRegistry) pole bez `_zod` vloží do parametrů nástroje jako jsou (ověřeno na skutečném OpenCode:
// nástroj se nastaví, execute doběhne, popisky zůstanou). OpenCode by označilo všechna pole jako
// `required`; nepovinná z toho vyjme hook tool.definition (tooldesc.mjs) podle značky optionalField.
export const optionalField = Symbol('optional');
const shimField = (schema) => {
  const f = { ...schema };
  f.describe = (d) => { f.description = d; return f; };
  f.optional = () => { f[optionalField] = true; return f; };
  return f;
};
const shimSchema = {
  string: () => shimField({ type: 'string' }),
  number: () => shimField({ type: 'number' }),
  boolean: () => shimField({ type: 'boolean' }),
  array: (items) => shimField({ type: 'array', items }),
  object: (properties) => shimField({
    type: 'object', properties,
    required: Object.keys(properties).filter(key => !properties[key][optionalField]),
  }),
  enum: (values) => shimField({ type: 'string', enum: values }),
  union: (fields) => shimField({ anyOf: fields.map((f) => (f && f.type ? { type: f.type } : f)) }),
};
const shimTool = (input) => input; // jako tool() v @opencode-ai/plugin
shimTool.schema = shimSchema;
let shimUsed = false;
function shimPluginApi() { shimUsed = true; return { tool: shimTool }; }

/** True, když poslední loadPluginApi() vrátil shim (balíček není na disku). */
export function pluginApiWasShim() { return shimUsed; }

/**
 * Plugin API pro schéma nástrojů. @opencode-ai/plugin (i se zod) si OpenCode instaluje do konfigurační složky
 * samo, na čistém profilu až při první instanci (10–30 s). Import holým jménem dřív, než je balík na disku,
 * selže a běhové prostředí si neúspěch pamatuje do restartu serveru – pak se nenačte ani plugin OmniRoute,
 * který chce stejný balík, a appka je bez modelů (změřeno 15. 11.). Proto se importuje přímo z souboru a jen
 * když balík na disku je (3 pokusy s ?retry= objedou cache selhání importu).
 *
 * Dřív se, když balík na disku není, čekalo až 45 s a teprve pak nástroj vrátily null – POST /session stál
 * celou tu dobu (změřeno 5. 12.: 50,2 s proti 5,1 s s balíčkem) a guard nakonec neměl glob/grep vůbec →
 * OpenCode spadl zpět na vestavěné hledání (bez stropu a bez vyloučení node_modules, 160–225 s). Teď se nečeká:
 * balík není → ihned shim (nástroje se nastaví okamžitě); balík se objeví (příští restart) → zase pravé zod.
 */
export async function loadPluginApi() {
  let nm;
  try { nm = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'node_modules'); } catch { return shimPluginApi(); }
  const entry = path.join(nm, '@opencode-ai', 'plugin', 'dist', 'index.js');
  if (isFile(entry) && isFile(path.join(nm, 'zod', 'package.json'))) {
    for (let i = 0; i < 3; i++) {
      const m = await import(pathToFileURL(entry).href + (i ? `?retry=${i}` : '')).catch(() => null);
      if (m?.tool?.schema) return m;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  return shimPluginApi();
}

/** Vrátí { glob, grep } nebo {} (OpenCode si pak nechá vestavěné nástroje). */
export async function searchTools(ctx) {
  const plug = await loadPluginApi();
  const z = plug?.tool?.schema;
  if (!plug?.tool || !z) return {};
  const rg = findRg();
  if (!rg) return {};

  const baseOf = (toolCtx) => toolCtx?.directory || ctx?.directory || process.cwd();

  const glob = plug.tool({
    description: [
      '- Fast file pattern matching tool that works with any codebase size',
      '- Supports glob patterns like "**/*.js" or "src/**/*.ts"',
      '- Returns matching file paths',
      '- Use this tool when you need to find files by name patterns',
      '- When you are doing an open-ended search that may require multiple rounds of globbing and grepping, use the Task tool instead',
      '- You have the capability to call multiple tools in a single response. It is always better to speculatively perform multiple searches as a batch that are potentially useful.',
      NOTE,
    ].join('\n'),
    args: {
      pattern: z.string().describe('Glob pattern to match files against'),
      path: z.string().optional().describe('The directory to search in. If not specified, the current working directory will be used. IMPORTANT: Omit this field to use the default directory. DO NOT enter "undefined" or "null" - simply omit it for the default behavior. Must be a valid directory path if provided.'),
    },
    async execute(args, toolCtx) {
      const dir = path.resolve(baseOf(toolCtx), cleanOpt(args.path) || '.');
      if (!isDir(dir)) throw new Error(`glob path must be a directory: ${dir}`);
      const pattern = normGlob(args.pattern, true);
      if (!pattern) throw new Error('pattern is required');
      const rgArgs = ['--no-config', '--files', '--no-messages', `--glob=${pattern}`, '--glob=!**/.git/**', ...exclusions(dir, pattern), '.'];
      const out = [];
      let more = false;
      const res = await runRg(rg, rgArgs, dir, toolCtx?.abort, (line) => {
        if (out.length >= LIMIT) { more = true; return false; }
        out.push(path.resolve(dir, line));
        return true;
      }, isHugeRoot(dir) ? HUGE_BUDGET_MS : TIME_BUDGET_MS);
      const note = noteFor(dir, res.timedOut);
      if (!out.length && res.code === 2 && res.err.trim()) throw rgError('glob pattern', res.err);
      if (!out.length) return `No files found${note}`;
      let s = out.join('\n');
      if (more) s += `\n\n(Results are truncated: showing first ${LIMIT} results. Consider using a more specific path or pattern.)`;
      return s + note;
    },
  });

  const grep = plug.tool({
    description: [
      '- Fast content search tool that works with any codebase size',
      '- Searches file contents using regular expressions',
      '- Supports full regex syntax (eg. "log.*Error", "function\\s+\\w+", etc.)',
      '- Filter files by pattern with the include parameter (eg. "*.js", "*.{ts,tsx}") — ONLY when the user asks for specific file types; otherwise omit it or send "*" to search all files',
      '- Returns file paths and line numbers with matching lines',
      '- Use this tool when you need to find files containing specific patterns',
      '- If you need to identify/count the number of matches within files, use the Bash tool with `rg` (ripgrep) directly. Do NOT use `grep`.',
      '- When you are doing an open-ended search that may require multiple rounds of globbing and grepping, use the Task tool instead',
      NOTE,
    ].join('\n'),
    args: {
      pattern: z.string().describe('The regex pattern to search for in file contents'),
      path: z.string().optional().describe('The directory to search in. Defaults to the current working directory.'),
      include: z.string().optional().describe('File pattern to include in the search (e.g. "*.js"). Set ONLY when the user asks for specific file types; otherwise omit it or use "*" for all files.'),
    },
    async execute(args, toolCtx) {
      if (!args.pattern) throw new Error('pattern is required');
      const rawInclude = cleanOpt(args.include), include = rawInclude ? normGlob(rawInclude, false) : undefined;
      const p = path.resolve(baseOf(toolCtx), cleanOpt(args.path) || '.');
      let cwd = p;
      let target = '.';
      if (isFile(p)) { cwd = path.dirname(p); target = path.basename(p); }
      else if (!isDir(p)) throw new Error(`grep path does not exist: ${p}`);
      if (target !== '.' && SECRET_FILE.test(target)) return `${target}: ${SECRET_NOTE}`;
      const secrets = new Set();
      const rgArgs = ['--no-config', '--json', '--hidden', '--no-messages',
        ...(target === '.' ? [...(include ? [`--glob=${include}`] : []), '--glob=!**/.git/**', ...exclusions(cwd, include)] : []),
        '--', args.pattern, target];
      const files = new Map(); // soubor → řádky výsledků (v pořadí prvního výskytu)
      let count = 0;
      let more = false;
      const res = await runRg(rg, rgArgs, cwd, toolCtx?.abort, (line) => {
        let ev;
        try { ev = JSON.parse(line); } catch { return true; }
        if (ev.type !== 'match') return true;
        if (count >= LIMIT) { more = true; return false; }
        const d = ev.data;
        const base = path.basename(d.path.text);
        if (SECRET_FILE.test(base)) { secrets.add(base); return true; } // obsah .env se k modelu nesmí dostat
        const file = path.resolve(cwd, d.path.text);
        let text = (d.lines.text ?? '').replace(/\r?\n$/, '');
        if (text.length > 2000) {
          const hit = d.submatches?.[0]?.start ?? 0;
          if (hit > 1600) {
            const from = Math.max(0, hit - 400);
            text = (from ? '...' : '') + text.slice(from, from + 2000) + (from + 2000 < text.length ? '...' : '');
          } else text = text.slice(0, 2000) + '...';
        }
        if (!files.has(file)) files.set(file, []);
        files.get(file).push(`  Line ${d.line_number}: ${text}`);
        count++;
        return true;
      }, isHugeRoot(cwd) ? HUGE_BUDGET_MS : TIME_BUDGET_MS);
      const note = (secrets.size ? `\n\n(${[...secrets].join(', ')}: ${SECRET_NOTE})` : '') + noteFor(cwd, res.timedOut);
      if (!count) {
        // 1 = nic nenalezeno, 2 bez hlášky = částečná chyba (např. nečitelný soubor)
        if (res.code === 2 && res.err.trim()) throw rgError('search pattern or include', res.err);
        if (!res.stopped && res.code !== 0 && res.code !== 1 && res.code !== 2) throw new Error(`ripgrep failed with code ${res.code}`);
        return `No files found${note}`;
      }
      const parts = [`Found ${count} matches${more ? ' (more matches available)' : ''}`];
      for (const [file, ms] of files) parts.push('', `${file}:`, ...ms);
      let s = parts.join('\n');
      if (more) s += '\n\n(Results truncated. Consider using a more specific path or pattern.)';
      return s + note;
    },
  });

  return { glob, grep };
}
