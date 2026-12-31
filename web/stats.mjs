// Počty commitů pro web: jen den, pořadí a kdo je pod commitem podepsaný. Nic jiného z historie se nezapisuje.
//   node web/stats.mjs <repo se soukromou historií> [větve…]   → web/data.json
import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), [repo = '.', ...refs] = process.argv.slice(2);
const out = execFileSync('git', ['-C', repo, 'log', ...(refs.length ? refs : ['origin/main', 'alpha/main']), '--reverse', '--date-order', '--date=short', '--format=%ad%x09%an%x09%(trailers:key=Co-Authored-By,valueonly,separator=%x2C)%(trailers:key=Co-authored-by,valueonly,separator=%x2C)'], { encoding: 'utf8', maxBuffer: 1e8 });
const days = new Map(), models = {}, who = { c: 0, d: 0, s: 0, n: 0 };
for (const l of out.split('\n')) {
  const [d, an, tr = ''] = l.split('\t'); if (!d) continue;
  // d = Dot (ChatGPT, GPT Astra), s = místní AI ve smyčce, c = Claude, n = bez podpisu modelu
  const k = /\bDot\b/.test(an) ? 'd' : an === 'strata-loop' ? 's' : /Claude/.test(tr + an) ? 'c' : 'n'; who[k]++; days.set(d, (days.get(d) || '') + k);
  if (k === 'c') { const m = /Claude (Opus|Sonnet|Haiku|Fable)( [\d.]+)/.exec(tr); const name = m ? `Claude ${m[1]}${m[2]}` : 'Claude'; models[name] = (models[name] || 0) + 1; }
}
const list = [...days].sort(([a], [b]) => (a < b ? -1 : 1)), total = list.reduce((n, [, s]) => n + s.length, 0), span = Math.round((Date.parse(list.at(-1)[0]) - Date.parse(list[0][0])) / 864e5) + 1;
const data = { total, span, first: list[0][0], last: list.at(-1)[0], best: list.reduce((a, b) => (b[1].length > a[1].length ? b : a)).map((x, i) => (i ? x.length : x)), who, models: Object.fromEntries(Object.entries(models).sort((a, b) => b[1] - a[1])), days: list };
fs.writeFileSync(path.join(here, 'data.json'), JSON.stringify(data) + '\n'); console.log(JSON.stringify({ ...data, days: list.length }));
