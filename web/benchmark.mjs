// Skóre z veřejného Harness Leaderboardu (Hugging Face) pro tabulku „Proti ostatním“ → web/benchmark.json.   node web/benchmark.mjs
import fs from 'node:fs';
const SRC = 'https://huggingface.co/buckets/harness-hub/harness-leaderboard/resolve/results/cells.csv', MODEL = 'deepseek-ai/DeepSeek-V4.1-Flash', EFFORT = 'high';
const [head, ...lines] = (await (await fetch(SRC)).text()).trim().split(/\r?\n/), keys = head.split(','), rows = lines.map((l) => Object.fromEntries(l.split(',').map((v, i) => [keys[i], v]))).filter((r) => r.model === MODEL && r.effort === EFFORT);
const out = { source: 'https://huggingface.co/spaces/harness-hub/harness-leaderboard', release: rows[0].release, model: 'DeepSeek V4.1 Flash', effort: EFFORT, tasks: {}, scores: {} };
for (const b of ['terminal-bench-2.1', 'deep-swe']) { const c = rows.filter((r) => r.benchmark === b); out.tasks[b] = Number(c[0].n_tasks); if (new Set(c.map((r) => r.n_tasks)).size !== 1) throw new Error('různý počet úloh: ' + b); out.scores[b] = Object.fromEntries(['opencode', 'codex', 'oppi', 'deepseek-harness', 'qwen-code', 'pi', 'claude-code'].map((h) => [h, Math.round(Number(c.find((r) => r.harness === h).rate) * 1000) / 10])); }
fs.writeFileSync(new URL('benchmark.json', import.meta.url), JSON.stringify(out, null, 1) + '\n'); console.log(JSON.stringify(out));
