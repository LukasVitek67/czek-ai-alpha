// Kód, který se nikdy nespustil. Ve veřejných přepisech Terminal-Benche (Harness Leaderboard, GLM-5.3 Flash, 1. 1. 2027) OpenCode prohrál
// torch-pipeline-parallelism 6 ze 6: chyběla knihovna, model kód napsal, zkontroloval jen syntaxi a prohlásil ho za hotový. Oppi si ji dal
// do dočasného prostředí, kód spustil a vyhrál 4 z 6. Celkem skončilo bez spuštění 11 z 261 běhů OpenCode, úspěch 55 % místo 77 %.
// Kontrola před koncem (review.mjs) proto takový soubor jmenuje, i když je v úkolu jediný. CZEK_UNRUN=0 vypne.
import fs from 'node:fs'; import path from 'node:path';
const RUNS = /\.(?:py|mjs|cjs|js|sh|ps1|rb|go|c|cc|cpp|php|lua|pl|r|jl|java)$/i, SIDE = /(?:^|[/\\])(?:tests?|specs?|__tests__|node_modules|dist|build|config|migrations)[/\\]|(?:^|[/\\._-])(?:test|spec|config|setup|conftest|__init__|types)s?\.|\.d\.ts$/i;
const ALL = /\b(?:pytest|unittest|tox|nox|make|cmake|ninja|cargo\s+(?:run|test|build)|go\s+(?:run|test|build)|(?:npm|pnpm|yarn|bun)\s+(?:test|start|run)|npx\s+\S+|gradle|mvn|dotnet\s+(?:run|test)|javac|rake|docker(?:-|\s+)compose)\b/i;
const LOOK = /\b(?:py_compile|compileall)\b|\b(?:node|deno)\s+(?:--check|-c)\b|\b(?:ba)?sh\s+-n\b|\bphp\s+-l\b|\bruby\s+-c\b|ast\.parse/, JUST = /^\s*(?:sudo\s+)?(?:cat|ls|ll|chmod|chown|wc|head|tail|grep|rg|sed|awk|stat|file|cp|mv|rm|mkdir|touch|git|diff|tree|find|echo|cd|dir|type|Get-Content)\b/i;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), base = (f) => String(f).split(/[\\/]/).pop();
/** Zápis souboru nástrojem nebo přes `cat > soubor <<EOF`. */
export function wroteFile(ask, file) { if (ask && file && RUNS.test(file) && !SIDE.test(file)) (ask.scripts ??= new Map()).has(file) || ask.scripts.set(file, false); }
/** Příkaz: co zapsal a co z napsaného opravdu spustil. */
export function ranCommand(ask, command) {
  if (!ask) return; const raw = String(command || ''), body = raw.replace(/<<-?\s*['"]?(\w+)['"]?[^\n]*\n[\s\S]*?\n\s*\1(?=\s|$)/g, ' ');
  for (const m of raw.matchAll(/(?:^|[\s;&|])(?:cat|tee)\b[^\n|;&]*?(?:>{1,2}|tee(?:\s+-a)?)\s*["']?([^\s"'<>;&|]+)/g)) wroteFile(ask, m[1]);
  if (!ask.scripts?.size) return; if (ALL.test(body)) { for (const f of ask.scripts.keys()) ask.scripts.set(f, true); return; }
  const parts = body.split(/&&|\|\||[;\n|]/).filter((p) => p.trim() && !LOOK.test(p) && !JUST.test(p)).join('\n');
  for (const [f, done] of ask.scripts) if (!done) { const n = base(f), stem = n.replace(/\.\w+$/, ''), loads = new RegExp(`(?:import|from|require\\(|source|load)\\s*['"(]?[\\w./\\\\]*\\b${esc(stem)}\\b`); if (new RegExp(`(?<![\\w.-])${esc(n)}(?![\\w-])`).test(parts) || (/\b(?:python3?|py|node|ruby|php|lua|java|gcc|g\+\+|clang)\b/.test(raw) && (loads.test(raw) || (/\.(?:c|cc|cpp|java)$/i.test(n) && new RegExp(`\\b${esc(stem)}\\b`).test(parts))))) ask.scripts.set(f, true); }
}
const SRC = String.raw`[^\s"';&|]+\.(?:[cm]?[jt]sx?|py|rb|go|rs|java|cs|c|cc|cpp|h|hpp|php|kt|swift|lua|vue|svelte)\b`;
const EDITS = [new RegExp(String.raw`\b(?:sed\s+(?:-\w+\s+)*-i|perl\s+-\w*i)\b[^\n]*${SRC}`), new RegExp(String.raw`(?:^|[\s;&|])(?:cat|tee|echo|printf)\b[^\n|]*(?:>{1,2}|tee(?:\s+-a)?)\s*["']?${SRC}`), /\b(?:git\s+(?:apply|checkout\s+--|restore|stash)|patch\s+-p\d)(?=\s|$)/, /\b(?:python3?|py|node)\b[^]*(?:\.write_text\(|\.write\(|writeFileSync\()/];
/** Mění příkaz zdrojový kód (sed -i, heredoc do souboru, skript, který zapisuje)? Testy před ním pak už nic nedokládají. */
export const editsCode = (command) => { const c = String(command || ''); return EDITS.some((re) => re.test(c)) && !/(?:>{1,2}|tee)\s*["']?\/tmp\//.test(c.replace(/<<-?\s*['"]?(\w+)[^]*?\n\1/g, ' ')); };
/** Napsané a nikdy nespuštěné programy; [] když to uživatel nechce, testy prošly nebo jde o skripty stránky. */
export function unrun(ask, request = '', dir = '') {
  if (process.env.CZEK_UNRUN === '0' || !ask?.scripts?.size || ask.test || /nespou[sš]t|bez spu[sš]t[eě]n|jen (?:mi )?(?:napi[sš]|uka[zž])|\b(?:don'?t|do not|without)\s+(?:run|execut)|just (?:write|show)/iu.test(request)) return [];
  const at = (f) => (path.isAbsolute(f) ? f : path.join(dir || '.', f));
  const page = (f) => { if (!/\.js$/i.test(f)) return false; for (let d = path.dirname(at(f)), i = 0; i < 3; i++, d = path.dirname(d)) try { if (fs.readdirSync(d).some((x) => /\.html?$|^package\.json$/i.test(x))) return true; } catch { return false; } return false; };
  const all = [...ask.scripts]; if (all.some(([, done]) => done)) return []; // jeden program spustil: ostatní jsou nejspíš jeho části
  return all.map(([f]) => f).filter((f) => fs.existsSync(at(f)) && !page(f)).slice(0, 3);
}
export const unrunText = (files, prefix) => { const l = files.map((f) => `\`${base(f)}\``).join(', '), it = files.length > 1 ? 'them' : 'it'; return `${prefix} You never ran ${l}: checking the syntax or reading the code again is not a test. Run ${it} now the way ${it === 'it' ? 'it' : 'they'} will be used, with a small example whose right result you know, and fix what breaks. If a library or tool is missing, install it outside the project (Python: a virtual environment in the temp folder). If running ${it} would delete, send or change something real, call the functions with harmless data instead. Only if it truly cannot run on this computer, say so plainly. The request was:`; };
