// Skóre pro tabulku „Proti ostatním“ → web/benchmark.json.   node web/benchmark.mjs
// Ostatní: veřejné výsledky Harness Leaderboardu po jednotlivých úlohách (Hugging Face). czek-ai: náš běh týchž úloh a modelu přes Harbor
// (bench/harbor, výsledky v bench/harbor/vysledky/<benchmark>.json). Počítají se jen úlohy, které máme my i všichni ostatní.
import fs from 'node:fs';
const B = 'https://huggingface.co/buckets/harness-hub/harness-leaderboard/resolve/results/', DIR = 'GLM-5.3-Flash_high', IDS = ['opencode', 'codex', 'oppi', 'deepseek-harness', 'qwen-code'], here = (f) => new URL(f, import.meta.url);
const csv = (t) => { const [h, ...l] = t.trim().split(/\r?\n/), k = h.split(','); return l.map((x) => { const v = [...x.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map((m) => m[1]); return Object.fromEntries(k.map((n, i) => [n, v[i]])); }); }, avg = (a) => a.reduce((x, y) => x + y, 0) / a.length, text = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); return r.text(); };
const index = JSON.parse(await text(B + 'index.json')), out = { source: 'https://huggingface.co/spaces/harness-hub/harness-leaderboard', release: index.release, model: 'GLM-5.3 Flash', tasks: {}, scores: {}, czek: {} };
for (const b of ['terminal-bench-2.1', 'deep-swe']) {
  let ours; try { ours = new Map(JSON.parse(fs.readFileSync(here(`../bench/harbor/vysledky/${b}.json`), 'utf8')).filter((r) => r.agent === 'czek-ai' && r.reward !== null).map((r) => [r.task, r.reward === 1 ? 1 : 0])); } catch { continue; }
  const by = {}; for (const h of IDS) { const m = new Map(); for (const r of csv(await text(`${B}${h}/${DIR}/${b}/trials.csv`))) if (/^(?:pass|fail)$/.test(r.verdict)) m.set(r.task, [...(m.get(r.task) || []), r.verdict === 'pass' ? 1 : 0]); by[h] = m; }
  const same = [...ours.keys()].filter((t) => IDS.every((h) => by[h].has(t))), pct = (f) => Math.round(avg(same.map(f)) * 1000) / 10; if (!same.length) continue;
  out.tasks[b] = same.length; out.czek[b] = pct((t) => ours.get(t)); out.scores[b] = Object.fromEntries(IDS.map((h) => [h, pct((t) => avg(by[h].get(t)))]));
}
if (!Object.keys(out.czek).length) out.czek = null;
fs.writeFileSync(here('benchmark.json'), JSON.stringify(out, null, 1) + '\n'); console.log(JSON.stringify(out));
