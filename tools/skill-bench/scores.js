'use strict';
// Známky (<složka>/grades) → src/skill-scores.json + tabulka. node tools/skill-bench/scores.js <složka> [--write]
// Skóre oboru = průměr po úlohách opravený o obtížnost (chybějící úloha nesmí model zvýhodnit ani poškodit)
// a přitažený k mediánu podle počtu úloh (jedna úloha = slabší důkaz). Méně než 2 úlohy oboru → nehodnotit (v oboru o 1–2 úlohách stačí půlka).
const fs = require('fs');
const path = require('path');
const { tasks } = require('./tasks');
const DIR = path.resolve(process.argv[2] || '.tmp/skill-bench'), g = fs.readdirSync(path.join(DIR, 'grades')).map((f) => JSON.parse(fs.readFileSync(path.join(DIR, 'grades', f), 'utf8')));
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length, median = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
// psaní: splněná pravidla × smysl a čeština od soudců (judge.js); bez posudku se psaní nehodnotí
const judge = (() => { try { return JSON.parse(fs.readFileSync(path.join(DIR, 'judge.json'), 'utf8')); } catch { return {}; } })();
const by = {}; for (const r of g) { if (r.model === 'free') continue; /* rozcestník, pokaždé jiný model */ let s = r.score; if (r.skill === 'writing') { const j = judge[`${r.model}__${r.task}`]; if (!j) continue; s = Math.sqrt(s * j.score); } (by[r.task] ||= {})[r.model] = s; }
const skills = {};
for (const sk of [...new Set(tasks.map((t) => t.skill))]) {
  const ts = tasks.filter((t) => t.skill === sk && by[t.id]), models = [...new Set(ts.flatMap((t) => Object.keys(by[t.id])))];
  if (!ts.length) continue;
  const avg = Object.fromEntries(ts.map((t) => [t.id, mean(Object.values(by[t.id]))])), all = mean(Object.values(avg)), raw = {};
  for (const m of models) { const d = ts.filter((t) => m in by[t.id]).map((t) => by[t.id][m] - avg[t.id]); if (d.length >= Math.min(2, ts.length / 2)) raw[m] = { s: Math.max(0, all + mean(d)), n: d.length }; }
  const v = Object.values(raw); if (v.length < 4) continue; // málo modelů na srovnání
  const med = median(v.map((x) => x.s));
  skills[sk] = { tasks: ts.map((t) => t.id), models: Object.fromEntries(Object.entries(raw).map(([m, x]) => [m, Math.round((x.s * x.n + med * 0.5) / (x.n + 0.5) * 1000) / 1000]).sort((a, b) => b[1] - a[1])) };
}
for (const t of tasks) { const v = Object.entries(by[t.id] || {}).sort((a, b) => b[1] - a[1]); if (v.length) console.log(t.id.padEnd(17), String(v.length).padStart(2), 'modelů, nejlepší', v.slice(0, 4).map(([m, s]) => `${m} ${Math.round(s * 100)}`).join(', '), v[0][1] > 0.9 ? '  ! PŘÍLIŠ LEHKÉ' : ''); }
console.log(); for (const [k, s] of Object.entries(skills)) console.log(k.padEnd(9), Object.entries(s.models).map(([m, x]) => `${m} ${Math.round(x * 100)}`).join(' · '));
if (process.argv.includes('--write')) { fs.writeFileSync(path.join(__dirname, '../../src/skill-scores.json'), JSON.stringify({ at: new Date().toISOString().slice(0, 10), source: 'tools/skill-bench', skills }, null, 1) + '\n'); console.log('\nzapsáno do src/skill-scores.json'); }
