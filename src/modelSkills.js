'use strict';
// Který model je v čem nejlepší: skóre z těžkých úloh po oborech (tools/skill-bench → src/skill-scores.json).
// Tier (Max, Medium…) proto nemá tvrdé pořadí: skill() pozná z konverzace, co uživatel dělá, a order() posune
// dopředu modely, které to umí nejlíp. Model bez měření jde hned za prokázaně nejlepší
// a před prokázaně slabší (měřené jsou hlavně malé modely, medián by silný neměřený model srazil), jinak platí pořadí tieru. CZEK_SKILL_ORDER=0 = pevné pořadí jako dřív.
const fs = require('fs');
const path = require('path');
const { taskKind } = require('./taskKind');
const { modelKey } = require('./evidence');

const BAND = 0.12; // modely do 12 % od nejlepšího jsou rovnocenné: mezi nimi rozhoduje rychlost a pořadí tieru
const MIN_BEST = 0.2; // ani nejlepší obor neumí (pod 20 %) → rozdíly jsou náhoda, nech pořadí tieru
const UNKNOWN = 0.8; // neměřený model: hned druhá skupina
const PRESET_SKILL = { 'web-design': 'web', 'ui-design': 'web', 'web-app': 'code', backend: 'code', bugfix: 'code', 'game-3d': 'game', school: 'code', refactor: 'code', architecture: 'reverse' };
// jiné sestavení téhož modelu (deepseek-v4.1-flash-1017 / -1214 / -free): není-li změřené samo, platí měření sourozence
const family = (k) => k.replace(/-free$/, '').replace(/-\d{4}$/, '');
let data = null;
function load(file = process.env.CZEK_SKILL_FILE || path.join(__dirname, 'skill-scores.json')) {
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { data = { skills: {} }; }
  for (const s of Object.values(data.skills || {})) {
    const m = {}; for (const [k, x] of Object.entries(s.models)) m[modelKey(k)] = Math.max(x, m[modelKey(k)] ?? 0); s.models = m; // různé zápisy jednoho modelu = jeden klíč
    const v = Object.values(s.models).sort((a, b) => b - a);
    s.family = {}; for (const [k, x] of Object.entries(s.models)) s.family[family(k)] = Math.max(x, s.family[family(k)] ?? 0);
    s.best = v[0] >= MIN_BEST ? v[0] : 0;
  }
  return data;
}
const get = () => data || load();
const on = () => process.env.CZEK_SKILL_ORDER !== '0';
const textOf = (m) => (typeof m?.content === 'string' ? m.content : Array.isArray(m?.content) ? m.content.map((p) => p?.text || '').join('\n') : '');

const presetNames = () => {
  const { presets = [] } = require('./presets/presets.json');
  return presets.flatMap((p) => [p.name?.en, p.name?.cs, p.name, p.id].filter((x) => typeof x === 'string').map((n) => [n, PRESET_SKILL[p.id]]));
};
/** Obor rozdělané práce: nejnovější zpráva uživatele, ze které je poznat; jinak zvolený postup; jinak null. */
function skill(messages) {
  if (!on() || !Array.isArray(messages)) return null;
  const users = messages.filter((m) => m?.role === 'user').slice(-30);
  for (let i = users.length - 1; i >= 0; i--) { const k = taskKind(textOf(users[i])); if (k) return k.skill; }
  const system = messages.filter((m) => m?.role === 'system').map(textOf).join('\n');
  const name = /^# czek-ai preset: ([^\r\n]{1,60})\r?$/m.exec(system)?.[1]
    || /This chat uses the "([^"]{1,60})" playbook/.exec(system)?.[1];
  return (name && presetNames().find(([n]) => n === name)?.[1]) || null;
}
/**
 * Obor „code“: kdo dokončil skutečné úlohy agenta (src/model-evidence.json), je v něm nejlepší skupina bez ohledu na
 * jednorázové testy. Ty měří těžké algoritmy na jeden pokus; Gemini Flash-Lite a qwen4 v nich mají pětinu nejlepšího, ale
 * hotový projekt opraví na 29 z 29. Dřív je u „oprav chybu“ předběhly neměřené modely, které skoro neodpovídají, a čtyři
 * kroky trvaly 99 s (25. 12. 2026).
 */
const agentProven = (id, sk) => sk === 'code' && process.env.CZEK_AGENT_PROVEN !== '0' && require('./providers').PROVEN.test(String(id));
/** Skóre 0–1 vůči nejlepšímu v oboru; neměřený = UNKNOWN. */
function value(id, sk) {
  const s = get().skills?.[sk];
  if (!s?.best) return null;
  if (agentProven(id, sk)) return 1;
  const k = modelKey(id), v = s.models[k] ?? s.family[family(k)];
  return v === undefined ? UNKNOWN : v / s.best;
}
const PROVEN = 0.7; // aspoň 70 % nejlepšího = v oboru prokázaně silný, ať se jmenuje „lite“ nebo „mini“
const measured = (id, s) => { const k = modelKey(id); return s.models[k] ?? s.family[family(k)] ?? 0; };
/** Je model v oboru prokázaně silný? Bez oboru: aspoň v jednom (tier Max ho pak smí nabídnout). */
function proven(id, sk) {
  if (!on()) return false;
  const all = get().skills || {}, list = sk ? [all[sk]] : Object.values(all);
  return agentProven(id, sk) || list.some((s) => s?.best && measured(id, s) >= PROVEN * s.best);
}
/** 0 = nejlepší skupina, 1 = o 12 % slabší, … */
const band = (id, sk) => { const v = value(id, sk); return v === null ? 0 : Math.floor((1 - v) / BAND + 1e-9); };
/** Stabilní přeřazení seznamu podle oboru; bez měření beze změny. */
function order(list, sk, idOf = (x) => x.id) {
  if (!sk || !on() || !get().skills?.[sk]?.best) return list;
  return list.map((x, i) => ({ x, i, b: band(idOf(x), sk) })).sort((a, b) => a.b - b.b || a.i - b.i).map((y) => y.x);
}
/** Pro nastavení: obor → tři nejlepší modely. */
const summary = () => Object.entries(get().skills || {}).filter(([, s]) => s.best).map(([id, s]) => ({ id, top: Object.entries(s.models).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([model, score]) => ({ model, score })) }));
/** Celkově silný model: průměrně aspoň polovina nejlepšího přes všechny změřené obory (jen změřené). */
function strong(id) {
  const r = Object.values(get().skills || {}).filter((s) => s.best && (modelKey(id) in s.models || family(modelKey(id)) in s.family)).map((s) => measured(id, s) / s.best);
  return r.length > 0 && r.reduce((a, b) => a + b, 0) / r.length >= 0.5;
}
module.exports = { family: (id) => family(modelKey(id)), strong, proven, skill, value, band, order, summary, load, PRESET_SKILL };
