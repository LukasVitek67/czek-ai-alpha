// Přehodnotí uložené výstupy stejným (aktuálním) metrem: node test/bench-real/rejudge.mjs [.tmp/bench] [část názvu]
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url'; import { openBrowser } from '../../src/guard/cdp.mjs'; import { TASKS } from './tasks.mjs';
const [dir = '.tmp/bench', only = ''] = process.argv.slice(2), b = await openBrowser();
const find = (d, k = 0) => fs.readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? (k < 3 && !/^(node_modules|\.czek|design)$/.test(f.name) ? find(path.join(d, f.name), k + 1) : []) : /\.html?$/.test(f.name) ? [path.join(d, f.name)] : []));
await Promise.all(fs.readdirSync(dir).filter((f) => f.endsWith('.json') && f.includes(only)).map(async (f) => {
  const file = path.join(dir, f), j = JSON.parse(fs.readFileSync(file, 'utf8')), html = find(path.resolve(dir, j.id)).sort((x, y) => (path.basename(y) === 'index.html') - (path.basename(x) === 'index.html') || x.length - y.length)[0], steps = [];
  const add = (n, ok, why) => steps.push({ n, ok: !!ok, ...(ok || why == null ? {} : { why: String(why).slice(0, 200) }) });
  add('vznikla stránka', html); if (html) await TASKS[j.task].judge(b, pathToFileURL(html).href, add).catch((e) => add('kontrola doběhla', false, e.message));
  Object.assign(j, { kontroly: steps, body: `${steps.filter((s) => s.ok).length}/${steps.length}`, ok: steps.every((s) => s.ok) }); fs.writeFileSync(file, JSON.stringify(j, null, 1));
  console.log(j.id, j.body, j.s + ' s', steps.filter((s) => !s.ok).map((s) => `${s.n} (${s.why ?? ''})`).join('; '));
}));
await b.close(); process.exit(0);
