// Commity pro web: den a kdo je psal. Nic jiného z historie se nezapisuje.
//   node web/stats.mjs <složka se zrcadly repozitářů> [místní klon czek-ai s větví dot/loop]   → web/data.json
//   zrcadla: gh repo clone LukasVitek67/<repo> <složka>/<repo>.git -- --mirror --filter=blob:none
// Počítají se všechny větve všech repozitářů, ve kterých czek-ai vzniká, i trénink modelů a smyčky na domácím PC. Tentýž commit
// ve víc větvích nebo repozitářích jen jednou (stejný čas autora a stejný popis: přepsání autorů a cherry-pick mění SHA).
// Nepočítá se czek-ai-sync: to jsou automatické zálohy chatů z appky, ne práce.
import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), [dir, local] = process.argv.slice(2); if (!dir) throw new Error('chybí složka se zrcadly');
// kdo psal commity bez podpisu: s = lokální Qwen ve smyčce (docs/research/strata-loop), d = Dot (ChatGPT), n = nevíme (Codex a Antigravity)
const SOURCES = [['czek-ai.git', ['main'], 'n'], ['czek-ai-alpha.git', ['--branches'], 'n'], [local, ['refs/heads/dot/loop'], 'd'], ['czek-ai.git', ['--glob=refs/heads/loop/*'], 's'], ['czek-ai.git', ['--branches'], 'n'], ['czek-ai-model-coaching.git', ['--branches'], 's'], ['czek-ai-loop-czek-win.git', ['--branches'], 's']];
const seen = new Set(), rows = [], models = {}, who = { c: 0, d: 0, s: 0, n: 0 };
for (const [repo, refs, unsigned] of SOURCES) {
  if (!repo) continue; let added = 0;
  const out = execFileSync('git', ['-C', path.isAbsolute(repo) ? repo : path.join(dir, repo), 'log', ...refs, '--date=short', '--format=%at%x1f%ad%x1f%an%x1f%s%x1f%(trailers:key=Co-Authored-By,valueonly,separator=%x2C)%x1e'], { encoding: 'utf8', maxBuffer: 1e9 });
  for (const l of out.split('\x1e')) {
    const [at, d, an, s, tr = ''] = l.trim().split('\x1f'); if (!d || seen.has(at + s)) continue; seen.add(at + s); added++;
    const k = /\bDot\b/i.test(an) ? 'd' : an === 'strata-loop' ? 's' : /Claude/.test(tr + an) ? 'c' : unsigned; who[k]++; rows.push([Number(at), d, k]);
    if (k === 'c') { const m = /Claude (Opus|Sonnet|Haiku|Fable)( [\d.]+)/.exec(tr); const name = m ? `Claude ${m[1]}${m[2]}` : 'Claude'; models[name] = (models[name] || 0) + 1; }
  }
  console.log(String(added).padStart(5), path.basename(repo), refs.join(' '));
}
rows.sort((a, b) => a[0] - b[0]); const days = new Map(); for (const [, d, k] of rows) days.set(d, (days.get(d) || '') + k);
const list = [...days].sort(([a], [b]) => (a < b ? -1 : 1)), total = rows.length, span = Math.round((Date.parse(list.at(-1)[0]) - Date.parse(list[0][0])) / 864e5) + 1;
const data = { total, span, first: list[0][0], last: list.at(-1)[0], best: list.reduce((a, b) => (b[1].length > a[1].length ? b : a)).map((x, i) => (i ? x.length : x)), who, models: Object.fromEntries(Object.entries(models).sort((a, b) => b[1] - a[1])), days: list };
fs.writeFileSync(path.join(here, 'data.json'), JSON.stringify(data) + '\n'); console.log(JSON.stringify({ ...data, days: list.map(([d, s]) => d.slice(5) + ':' + s.length).join(' ') }));
