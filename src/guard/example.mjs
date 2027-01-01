// Výstup programu proti ukázce z dokumentu. 1. 1. 2027, úloha „program“ (test/bench-real/repo.mjs): ZADANI.md chtělo klíč `kategorie`,
// Nemotron Lightning vypsal `kategori`, třikrát si výstup prohlédl a v závěrečné zprávě napsal správný název, který program nevypisoval.
// Hledání názvů v kódu (contract.mjs) to nepozná, protože proměnná se jmenovala správně. Klíče jde porovnat bez modelu, a to hned po
// spuštění, ne až na konci. CZEK_EXAMPLE=0 vypne.
import fs from 'node:fs'; import path from 'node:path';
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v), kind = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v), NAME = /^[a-z_$][\w$-]*$/i;
const tryJson = (s) => { try { const v = JSON.parse(s); return v && typeof v === 'object' ? v : undefined; } catch { return undefined; } };
/** JSON ve výpisu příkazu: celý výpis, jeho část mezi prvním a posledním řádkem se závorkou, nebo první řádek (JSON po řádcích). */
export function jsonIn(text) {
  const t = String(text || '').trim(); if (t.length > 400_000 || !/[{[]/.test(t)) return undefined;
  const whole = tryJson(t); if (whole) return whole;
  const a = t.search(/^[{[]/m); if (a < 0) return undefined; const rest = t.slice(a), ends = [...rest.matchAll(/^[}\]]\s*$/gm)];
  for (const e of ends.length ? [ends[0], ends.at(-1)] : []) { const v = tryJson(rest.slice(0, e.index + 1)); if (v) return v; }
  return tryJson(rest.split('\n')[0]);
}
/** Ukázky JSON v blocích kódu. Komentáře a „…“ v ukázce nevadí. */
export function samplesIn(text) {
  const out = []; for (const m of String(text || '').matchAll(/```[\w-]*[ \t]*\r?\n([\s\S]*?)```/g)) { const raw = m[1].trim(); if (!/^[{[]/.test(raw)) continue; const v = tryJson(raw) || tryJson(raw.replace(/("(?:\\.|[^"\\\n])*")|\/\/[^\n]*|,?\s*(?:\.\.\.|…)/g, (x, str) => str || '').replace(/,(\s*[}\]])/g, '$1')); if (v) out.push(v); }
  return out.slice(0, 20);
}
const flat = (s) => s.normalize('NFD').replace(/[^a-z0-9]/gi, '').toLowerCase();
/** Skoro stejný název: jiná koncovka, překlep, jiný zápis (mesic_celkem / mesicCelkem). */
export function near(a, b) {
  const x = flat(a), y = flat(b); if (x === y) return true; if (Math.min(x.length, y.length) < 4 || Math.abs(x.length - y.length) > 2) return false;
  let p = Array.from({ length: y.length + 1 }, (_, i) => i); for (let i = 1; i <= x.length; i++) { const q = [i]; for (let j = 1; j <= y.length; j++) q[j] = Math.min(q[j - 1] + 1, p[j] + 1, p[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1)); p = q; } return p[y.length] <= (Math.min(x.length, y.length) >= 7 ? 2 : 1);
}
// { "Služby": 80, "Zboží": 20 } je seznam dat, ne pojmenovaná pole: klíče se liší podle vstupu
const dataKeys = (o) => { const k = Object.keys(o), v = Object.values(o); return k.some((x) => !NAME.test(x)) || (k.length > 1 && v.every((x) => kind(x) === kind(v[0])) && (typeof v[0] !== 'object' || k.every((x) => /^[A-Z]/.test(x)))); };
function walk(sample, outs, at, diffs) {
  const objs = outs.flatMap((v) => (Array.isArray(v) && !Array.isArray(sample) ? v : [v]));
  if (Array.isArray(sample)) { const s = sample.find(isObj); const list = outs.filter(Array.isArray).flat(); if (s && list.length) walk(s, list, at + '[]', diffs); return; }
  const o = objs.filter(isObj).slice(0, 200); if (!isObj(sample) || !o.length) return;
  const want = Object.keys(sample), have = new Set(o.flatMap(Object.keys)), missing = want.filter((k) => !have.has(k)), extra = [...have].filter((k) => !want.includes(k)), data = dataKeys(sample);
  const pairs = []; for (const m of missing) { const e = extra.find((x) => near(m, x) && !pairs.some((p) => p[1] === x)); if (e) pairs.push([m, e]); }
  const gone = data ? pairs.filter(([m]) => want.every((k) => NAME.test(k)) && NAME.test(m)).map(([m]) => m) : missing;
  if (gone.length) diffs.push({ at, missing: gone, extra: data ? pairs.map((p) => p[1]) : extra.slice(0, 8), pairs });
  for (const k of want) if (have.has(k)) {
    const vals = o.map((x) => x[k]).filter((v) => v !== undefined && v !== null); if (!vals.length) continue; const ks = kind(sample[k]);
    if (!data && ks !== 'null' && vals.every((v) => kind(v) !== ks)) diffs.push({ at: at ? `${at}.${k}` : k, type: [ks, kind(vals[0])] }); else walk(sample[k], vals, at ? `${at}.${k}` : k, diffs);
  }
}
/** Rozdíly výstupu proti ukázce, které se týkají téže věci; [] když sedí, null když spolu nesouvisejí. */
export function compare(sample, value) {
  const s = Array.isArray(sample) ? sample.find(isObj) : sample, v = (Array.isArray(value) ? value : [value]).filter(isObj); if (!isObj(s) || !v.length) return null;
  const want = Object.keys(s), have = new Set(v.slice(0, 200).flatMap(Object.keys)), hit = want.filter((k) => have.has(k) || [...have].some((x) => near(k, x))).length; if (want.length < 2 || hit < Math.max(2, Math.ceil(want.length / 2))) return null;
  const diffs = []; if (Array.isArray(sample) !== Array.isArray(value)) diffs.push({ at: '', type: [kind(sample), kind(value)] }); walk(s, v, Array.isArray(sample) ? '[]' : '', diffs); return diffs;
}
const q = (l) => l.map((x) => `\`${x}\``).join(', '), AN = (t) => (/^[aeiou]/.test(t) ? `an ${t}` : `a ${t}`);
const line = (d) => { const where = d.at ? `\`${d.at}\`` : 'the top level'; return d.type ? `${where} is ${AN(d.type[0])} in the example, ${AN(d.type[1])} in the output` : `in ${where} the example has ${q(d.missing)}, the output ${d.pairs.length && d.pairs.length === d.missing.length ? `has ${q(d.pairs.map((p) => p[1]))} instead` : `does not${d.extra.length ? ` (it has ${q(d.extra)})` : ''}`}`; };
export class Example {
  constructor() { this.said = new Map(); }
  /** Výpis příkazu proti ukázkám ze zadání a z dokumentů. → undefined (nejde porovnat), '' (sedí), nebo věta pro model. */
  check({ request = '', dir = '', files = [], command = '', output = '', exit = 0 } = {}) {
    if (process.env.CZEK_EXAMPLE === '0' || Number(exit) > 0 || /^\s*(?:cat|head|tail|less|type|grep|rg|sed|awk|jq|git|ls|find|npm\s+(?:view|ls|config)|Get-Content)\b/i.test(command)) return undefined;
    const value = jsonIn(output); if (value === undefined) return undefined; let best;
    const docs = [['the request', request], ...files.filter((f) => /\.(?:md|txt)$/i.test(f)).map((f) => { try { const p = path.join(dir, f); return fs.statSync(p).size < 400_000 ? [f, fs.readFileSync(p, 'utf8')] : null; } catch { return null; } }).filter(Boolean)];
    for (const [name, text] of docs) for (const s of samplesIn(text)) { const d = compare(s, value); if (!d) continue; if (!d.length) return ''; if (!best || d.length < best.d.length) best = { name, d }; }
    return best ? `this output differs from the example in ${best.name}: ${best.d.slice(0, 5).map(line).join('; ')}. Other programs rely on the exact names and types, so follow the example${best.d.some((x) => x.missing) ? ' (only if a name is an optional value or comes from the data, leave it)' : ''}.` : undefined;
  }
  /** Tatáž věta nejvýš dvakrát za chat, pak už jen v kontrole před koncem. */
  once(sid, text) { const m = this.said.get(sid) || this.said.set(sid, new Map()).get(sid); if (this.said.size > 200) this.said.delete(this.said.keys().next().value); const n = (m.get(text) || 0) + 1; m.set(text, n); return n <= 2 ? `czek-ai: ${text}` : ''; }
}
