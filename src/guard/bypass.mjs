// Opravená pojistka, kterou jiná cesta obchází. 2. 1. 2027, test/bench-real/kurty.mjs PROJEKT=sklad: „na skladě nesmí být nikdy minus“.
// Dva modely ze tří opravily podmínku ve `vydej()`, který pak volá `zapis()`, a nevšimly si, že `odesli()` v jiném souboru volá `zapis()` přímo.
// Pozná se to z kódu: funkce dostala novou nebo přísnější podmínku před zápisem a tentýž zápis dělá ještě někdo jiný.
// JavaScript, TypeScript a Python. Řekne se to v závěrečné kontrole (review.mjs). CZEK_DIFF_FACTS=0 vypne.
import fs from 'node:fs'; import path from 'node:path';
import { functionsIn, lineDiff } from './difffacts.mjs';
const JS = /\.(?:[cm]?[jt]sx?)$/i, PY = /\.py$/i, SKIP = /^(?:node_modules|\.git|\.czek|\.claude|\.opencode|dist|build|out|target|vendor|coverage|\.next|\.venv|venv|env|__pycache__|site-packages|docs?|tests?|__tests__|spec|e2e|fixtures)$/i, TEST = /(?:^|[\\/])(?:tests?|__tests__|specs?|e2e)[\\/]|[._-](?:test|spec)\.\w+$|(?:^|[\\/])test_[^\\/]+$|\.min\.|\.d\.ts$/i;
const esc = (s) => s.replace(/\$/g, '\\$'), fam = (f) => (PY.test(f) ? 'py' : JS.test(f) ? 'js' : '');
/** Kód bez komentářů, řádky zůstanou na svých místech. */
const bare = (text, kind) => kind === 'py' ? text.replace(/^(\s*)#.*$/gm, '$1') : text.replace(/\/\*[^]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/^(\s*)\/\/.*$/gm, '$1');
/** Funkce v Pythonu podle odsazení: { name, body, line, end }. */
export function pyFunctions(text) {
  const l = String(text || '').replace(/\r\n/g, '\n').split('\n'), out = [];
  l.forEach((x, i) => { const m = /^([ \t]*)(?:async\s+)?def\s+(\w+)\s*\(/.exec(x); if (!m) return; let j = i, d = 0; do { const c = l[j].replace(/(["'])(?:\\.|(?!\1).)*\1/g, ''); d += (c.match(/[([{]/g) || []).length - (c.match(/[)\]}]/g) || []).length; j++; } while (d > 0 && j < l.length); const od = j;
    while (j < l.length && (!l[j].trim() || l[j].match(/^[ \t]*/)[0].length > m[1].length)) j++; while (j > od && !l[j - 1].trim()) j--; out.push({ name: m[2], body: l.slice(od, j).join('\n'), line: i + 1, end: j }); });
  return out;
}
const fnsOf = (text, kind) => { if (kind === 'py') return pyFunctions(text); let at = 0; return functionsIn(text).map((f) => { const i = text.indexOf(f.body, at), s = i < 0 ? text.indexOf(f.body) : i; at = s; const line = text.slice(0, s).split('\n').length; return { ...f, line, end: line + f.body.split('\n').length - 1 }; }); };
const GUARD = /\b(?:if|elif|unless|assert|while)\b|\b(?:raise|throw)\b|\?\s|&&|\|\|/, STOPS = /\b(?:raise|throw|reject|abort|assert)\b|\breturn\b/;
const WRITES = /\b(?:INSERT\s+(?:OR\s+\w+\s+)?INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|REPLACE\s+INTO)\b|\.push\(|\.append\(|Object\.assign\(|writeFile|\.(?:save|create|insert|insertOne|update|updateOne|delete|deleteOne|setItem|executemany)\(|(?:\bthis|\bself)\.[\w.]+(?:\[[^\]]+\])?\s*[-+*/|]?=(?!=)/i;
const TABLE = /\b(?:INSERT\s+(?:OR\s+\w+\s+)?INTO|UPDATE|DELETE\s+FROM|REPLACE\s+INTO)\s+["'`]?(\w+)["'`]?(?=\s*(?:\(|SET\b|WHERE\b|VALUES\b|["'`]|$))/gim;
const COMMON = /^(?:get|set|add|put|log|run|save|load|read|write|print|open|close|send|push|pop|call|exec|execute|query|update|remove|delete|create|insert|append|main|init|render|format|parse|test|next|then|map|filter|commit|emit)$/i;
/** Všechny soubory s kódem ve složce: [{ file, text }]. */
export function codeFiles(dir, kind, { maxFiles = 400, maxBytes = 3e6 } = {}) {
  const out = []; let n = 0; (function walk(d, k) { let list; try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const f of list) { if (out.length >= maxFiles || n > maxBytes) return; const p = path.join(d, f.name); if (f.isDirectory()) { if (k < 7 && !SKIP.test(f.name)) walk(p, k + 1); continue; } const rel = path.relative(dir, p).replace(/\\/g, '/'); if (!f.isFile() || fam(f.name) !== kind || TEST.test(rel)) continue; try { const t = fs.readFileSync(p, 'utf8'); if (t.length < 300_000) { out.push({ file: rel, text: t.replace(/\r\n/g, '\n') }); n += t.length; } } catch { /* nejde přečíst */ } } })(dir, 0); return out;
}
const quiet = (s) => s.replace(/(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g, '""'); // jiný text chyby není jiná podmínka
// pojistka = změněná podmínka, za kterou (na témže nebo na dvou dalších řádcích) je chyba nebo konec; nová větev rozcestníku `elif prikaz == "cenik"` ne
const guards = (before, now) => { const d = lineDiff(quiet(before), quiet(now), 3).split('\n').filter((l) => l[0] !== '-'); return d.some((l, i) => l[0] === '+' && GUARD.test(l.slice(1)) && d.slice(i, i + 3).some((x) => STOPS.test(x.slice(1)))); };
/** Funkce, které v tomhle zadání dostaly jinou podmínku. */
const tightened = (changes, kind) => new Set(changes.flatMap((c) => { if (!c.now || fam(c.file) !== kind || TEST.test(c.file)) return []; const was = new Map(fnsOf(bare((c.old || '').replace(/\r\n/g, '\n'), kind), kind).map((f) => [f.name, f.body])); return fnsOf(bare(c.now.replace(/\r\n/g, '\n'), kind), kind).filter((f) => was.get(f.name) !== f.body && (!was.has(f.name) || guards(was.get(f.name), f.body))).map((f) => f.name); }));
/** → [{ file, fn, via, others: ['`odesli` in sklad/objednavky.py'] }] */
export function bypassed(changes, dir) {
  const out = []; for (const c of changes) { const kind = fam(c.file); if (!kind || !c.old || !c.now || TEST.test(c.file) || c.now.length > 200_000) continue;
    const old = bare(c.old.replace(/\r\n/g, '\n'), kind), now = bare(c.now.replace(/\r\n/g, '\n'), kind), was = new Map(fnsOf(old, kind).map((f) => [f.name, f.body])); const jine = tightened(changes, kind); let all;
    for (const f of fnsOf(now, kind)) { const before = was.get(f.name); if (before === undefined || before === f.body || !STOPS.test(f.body)) continue;
      if (!guards(before, f.body)) continue;
      all ??= codeFiles(dir, kind).map((x) => { const text = bare(x.text, kind); return { ...x, text, fns: fnsOf(text, kind) }; }); const defs = all.flatMap((x) => x.fns.map((g) => ({ ...g, file: x.file })));
      const sites = (re) => all.flatMap((x) => x.text.split('\n').flatMap((l, i) => { re.lastIndex = 0; if (!re.test(l)) return []; const g = x.fns.filter((h) => h.line <= i + 1 && h.end >= i + 1).sort((a, b) => b.line - a.line)[0]; return [{ file: x.file, line: i + 1, fn: g?.name, body: g?.body || '', def: new RegExp(`(?:def|function)\\s+`).test(l) }]; }));
      const own = (s) => s.fn === f.name && s.file === c.file, calls = (body, n) => new RegExp(`(?<![\\w$])${esc(n)}\\s*\\(`).test(body), add = (via, list) => { if (list.some((s) => !own(s) && jine.has(s.fn))) return 1; const o = new Map(); /* jinou cestu už model v tomhle zadání upravil taky → ví o nich */ for (const s of list) if (!own(s) && !calls(s.body, f.name)) o.set(s.file + '|' + (s.fn || s.line), s.fn ? `\`${s.fn}\` in ${s.file}` : `${s.file}:${s.line}`); if (o.size && o.size <= 3) out.push({ file: c.file, fn: f.name, via, others: [...o.values()] }); return o.size; };
      // 1. zápis přes pomocnou funkci, která je v projektu jen jedna
      const last = Math.max(...[...f.body.matchAll(/\b(?:raise|throw|return)\b/g)].map((m) => m.index).slice(0, 1)); let found = false;
      for (const w of new Set([...f.body.slice(Math.max(0, last)).matchAll(/(?<![\w$])([A-Za-z_$][\w$]{2,})\s*\((?=[^()]*[A-Za-z])/g)].map((m) => m[1]))) { if (w === f.name || COMMON.test(w)) continue; const d = defs.filter((g) => g.name === w); if (d.length !== 1 || !WRITES.test(d[0].body)) continue;
        if (add(`\`${w}\``, sites(new RegExp(`(?<![\\w$])(?<!def )(?<!function )${esc(w)}\\s*\\(`)).filter((s) => !(s.file === d[0].file && s.line >= d[0].line - 1 && s.line <= d[0].end)))) { found = true; break; } }
      // 2. přímý zápis do téže tabulky
      if (!found) for (const t of new Set([...f.body.matchAll(TABLE)].map((m) => m[1]))) if (add(`table \`${t}\``, sites(new RegExp(`\\b(?:INSERT\\s+(?:OR\\s+\\w+\\s+)?INTO|UPDATE|REPLACE\\s+INTO)\\s+["'\`]?${t}\\b`, 'i')))) break; } }
  return out.slice(0, 2);
}
