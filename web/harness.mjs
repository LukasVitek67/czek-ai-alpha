// Data pro srovnání OpenCode × czek-ai se stejným open modelem: node web/harness.mjs <složka s výstupy test/bench-real/repo.mjs> → web/harness.json
// Druhý argument = jen modely s dokončenou řadou (např. DeepSeek). Zacyklení měří test/oc-loop-compare.js, výsledky jsou ve web/smycky.json.
// Úlohy, modely i počet kol se určují před měřením a do grafu jdou všechny běhy. Obě prostředí běží jako na čistém počítači
// (OPENCODE_DISABLE_CLAUDE_CODE=1, OPENCODE_DISABLE_EXTERNAL_SKILLS=1), jinak si čisté OpenCode načte skills z ~/.claude a ~/.agents.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const NAMES = { 'deepseek-v4.1-flash-free': 'DeepSeek V4.1 Flash', 'nemotron-3.5-lightning-free': 'Nemotron 3.5 Lightning', 'mimo-v2.6-flash-free': 'MiMo V2.6 Flash' }, runs = [];
for (const id of Object.keys(NAMES)) { const d = path.join(process.argv[2], id); if (fs.existsSync(d)) for (const n of fs.readdirSync(d)) if (n.endsWith('.json')) runs.push(JSON.parse(fs.readFileSync(path.join(d, n), 'utf8'))); }
runs.sort((a, b) => (a.at < b.at ? -1 : 1));
const out = Object.entries(NAMES).map(([id, name]) => { const of = (plain) => runs.filter((r) => r.model.endsWith(id) && (r.arm === 'cisty') === plain).map((r) => ({ u: r.fixture, s: r.wallS, t: r.testy, ok: r.success })); return { name, oc: of(true), cz: of(false) }; }).filter((m) => m.oc.length);
fs.writeFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'harness.json'), JSON.stringify({ day: runs.at(-1).at.slice(0, 10), models: out.filter((m) => !process.argv[3] || process.argv[3].split(',').some((n) => m.name.startsWith(n))) }) + '\n');
const sum = (l) => l.reduce((n, r) => n + r.s, 0); for (const m of out) console.log(m.name.padEnd(24), 'OpenCode', m.oc.filter((r) => r.ok).length + '/' + m.oc.length, sum(m.oc) + ' s', '| czek-ai', m.cz.filter((r) => r.ok).length + '/' + m.cz.length, sum(m.cz) + ' s', '|', m.oc.map((r) => `${r.u[0]}${r.s}${r.ok ? '' : '!' + r.t}`).join(' '), '×', m.cz.map((r) => `${r.u[0]}${r.s}${r.ok ? '' : '!' + r.t}`).join(' '));
