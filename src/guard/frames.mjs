// Selhaný příkaz ukáže jen „queue.test.js:29:10“, ne co na tom řádku je. Slabší model pak čte celý soubor znovu, nebo hádá: Gemini 3.5 Flash-Lite
// kvůli jednomu řádku testu osmkrát přepsala stejný soubor a šestkrát si přečetla celý test (31. 12. 2026). Ke výpisu se proto přidají řádky, na
// které chyba ukazuje (nejvýš tři místa v projektu), a když tatáž chyba přežije další úpravy, řekne se to. CZEK_FRAMES=0 vypne.
import fs from 'node:fs';
import path from 'node:path';

const EXT = String.raw`\.(?:[cm]?[jt]sx?|py|rb|go|php|vue|svelte)`;
const AT = new RegExp(String.raw`(?:file:\/\/\/?)?((?:[A-Za-z]:[\\/])?[^\s()"'<>|:*?]+(?: [^\s()"'<>|:*?]+)*?${EXT}):(\d+)(?::\d+)?`, 'g'), PY = /File "([^"]+\.py)", line (\d+)/g, TSC = /^([^\s()]+\.[cm]?tsx?)\((\d+),\d+\): error/gm;
const BEFORE = 6, AFTER = 1, MAX = 3, SKIP = /[\\/](?:node_modules|site-packages|dist|build|\.git)[\\/]|^node:/;
const why = (out) => (/^\s*(?:.*?(\S+ !== \S+).*|(?:AssertionError|[A-Z]\w*(?:Error|Exception))\b.*|(?:E\s+)?assert .*)$/m.exec(out)?.[0] || '').trim().slice(0, 160);

/** Místa v projektu, na která výpis ukazuje: [{ file, line, code }], bez těch, jejichž kód už ve výpisu je. */
export function frames(output, dir) {
  const out = String(output || '').replace(/\x1b\[[0-9;]*m/g, ''), hits = []; if (!dir) return hits;
  for (const m of [...out.matchAll(AT), ...out.matchAll(PY), ...out.matchAll(TSC)].sort((a, b) => a.index - b.index)) {
    let f = m[1]; try { f = decodeURIComponent(f); } catch {} const abs = path.resolve(dir, f), rel = path.relative(dir, abs), line = Number(m[2]);
    if (!line || rel.startsWith('..') || path.isAbsolute(rel) || SKIP.test(abs) || hits.some((h) => h.abs === abs && Math.abs(h.line - line) <= BEFORE)) continue;
    let l; try { if (fs.statSync(abs).size > 2e6) continue; l = fs.readFileSync(abs, 'utf8').split(/\r?\n/); } catch { continue; }
    const text = l[line - 1]; if (text === undefined || (text.trim().length > 8 && out.includes(text.trim()))) continue; // rustc, vitest a pytest řádek ukazují samy
    const from = Math.max(1, line - BEFORE), to = Math.min(l.length, line + AFTER);
    hits.push({ abs, file: rel.replace(/\\/g, '/'), line, code: l.slice(from - 1, to).map((t, i) => `${from + i === line ? '>' : ' '} ${from + i}: ${t.slice(0, 200)}`).join('\n') }); if (hits.length >= MAX) break;
  }
  return hits;
}

/** Co přesně selhalo: vlastní hláška testu (v cyklu bývá vstup, který neprošel), skutečná a čekaná hodnota. '' = nejde poznat. */
export function facts(output) {
  const out = String(output || '').replace(/\x1b\[[0-9;]*m/g, ''), one = (re) => (re.exec(out)?.[1] || '').trim().slice(0, 120);
  const got = one(/^\s*actual: (.+?),?$/m) || one(/^\s*Received: +(.+)$/m), want = one(/^\s*expected: (.+?),?$/m) || one(/^\s*Expected: +(.+)$/m), own = /generatedMessage: false/.test(out) ? one(/AssertionError(?: \[ERR_ASSERTION\])?: (.+)$/m) : '';
  return [own && `the test's own message is "${own}" (in a loop this is usually the input that failed)`, got && want && `your code returned ${got}, the test expects ${want}`].filter(Boolean).join('; ');
}
// Stejná věta podvanácté nepomohla (Gemini 3.1 Flash-Lite 31. 12. 2026), proto se rada s každým dalším pádem mění a nakonec práci ukončí.
function stuckText(at, n, what) {
  const head = `This same failure (${at}) has now survived ${n} changes${what ? `: ${what}` : ''}.`;
  if (n >= 7) return `${head} Stop changing this code. Finish the rest of the task, then tell the user plainly which test still fails and what you tried.`;
  if (n >= 4) return `${head} You have been fixing something else. Do not edit yet: run one short command that calls the function with exactly the failing input and prints the result of every step inside it, then find the step where the value goes wrong.`;
  return `${head} So the idea behind the changes is wrong, not the details. Do not rewrite the file again. Take exactly that input, follow it through your code line by line and find the rule it should break but does not; then read what each argument in the marked line means (an id, an index, a count?) and change only that.`;
}

const COMMON = /^(?:assert|ok|equal|strictEqual|deepEqual|deepStrictEqual|notEqual|notStrictEqual|throws|rejects|match|test|it|describe|before|after|beforeEach|afterEach|expect|toBe|toEqual|toStrictEqual|require|import|String|Number|JSON|stringify|log|map|filter|forEach|join|push|slice|keys|print|len|range|str|int|if|for|while|switch|catch|function|return)$/;
/** Další místa v tomtéž souboru, kde se volají stejné funkce jako u chyby: význam argumentu bývá vidět jinde (`q.jump(4)` čeká 5 a o 30 řádků
 * dál stojí `q.jump(2); // current = 3`; Gemini 3.1 Flash-Lite 31. 12. 2026 na tom ztratila 9 běhů testů z 9). Nejvýš 8 řádků. */
function uses(hit) {
  let l; try { l = fs.readFileSync(hit.abs, 'utf8').split(/\r?\n/); } catch { return ''; }
  const from = Math.max(1, hit.line - BEFORE), to = hit.line + AFTER, names = new Set(); for (let i = from; i <= hit.line; i++) for (const m of (l[i - 1] || '').matchAll(/([A-Za-z_$][\w$]*)\s*\(/g)) if (!COMMON.test(m[1])) names.add(m[1]);
  const re = names.size && new RegExp(`(?<![\\w$])(?:${[...names].map((n) => n.replace(/\$/g, '\\$&')).join('|')})\\s*\\(`), out = [], seen = new Set(); if (!re) return '';
  l.forEach((t, i) => { const s = t.trim(); if ((i + 1 >= from && i + 1 <= to) || !re.test(t) || seen.has(s)) return; seen.add(s); out.push(`  ${i + 1}: ${s.slice(0, 200)}`); });
  // napřed řádky s poznámkou: ta význam říká přímo
  return out.length ? `\nOther calls of the same functions in ${hit.file} (compare what they expect, it shows what the arguments mean):\n${out.sort((a, b) => /\/\/|#/.test(b) - /\/\/|#/.test(a)).slice(0, 8).join('\n')}` : '';
}

/** Naposledy upravený soubor, jak je teď na disku. Model v zaseknutí pracuje s textem, který si pamatuje: Gemini 3.1 Flash-Lite poslala
 * v jednom běhu 12 úprav, které nic neměnily (31. 12. 2026). Nejvýš 160 řádků. */
function current(file, dir, test) {
  try {
    if (!file) return ''; const abs = path.resolve(dir, file), l = fs.readFileSync(abs, 'utf8').split(/\r?\n/); if (abs === test || l.length > 160) return '';
    return `\n${path.relative(dir, abs).replace(/\\/g, '/')} as it is on disk right now (what you remember of it may be out of date):\n${l.map((t, i) => `${i + 1}: ${t.slice(0, 200)}`).join('\n')}`;
  } catch { return ''; }
}

export class Frames {
  constructor() { this.seen = new Map(); this.over = new Set(); }
  /** Dostal model v chatu pokyn přestat? Závěrečná kontrola ho pak nesmí poslat opravovat totéž znovu. */
  gaveUp(sid) { return this.over.has(sid); }
  /** Nová zpráva uživatele: začíná se znovu. */
  fresh(sid) { this.over.delete(sid); this.seen.delete(sid); }
  /** Dodatek k výpisu selhaného příkazu; '' = nic. edits = kolik úprav model v chatu zatím udělal. */
  note(sid, output, dir, edits = 0, changed = '') {
    if (process.env.CZEK_FRAMES === '0') return ''; const hits = frames(output, dir); if (!hits.length) return '';
    const s = this.seen.get(sid) || new Map(); this.seen.set(sid, s); if (this.seen.size > 200) this.seen.delete(this.seen.keys().next().value);
    const h = hits[0], key = `${h.file}:${h.line}|${why(output)}`, was = s.get(key) || { runs: 0, edits: -1 }; if (edits > was.edits) was.runs++; was.edits = edits; s.set(key, was);
    const stuck = was.runs >= 3 ? `\n${stuckText(`${h.file}:${h.line}`, was.runs - 1, facts(output))}${was.runs === 3 || was.runs === 5 ? current(changed, dir, h.abs) : ''}` : '';
    if (was.runs >= 8) this.over.add(sid); if (this.over.size > 200) this.over.clear();
    return `The code this output points to:\n${hits.map((x) => `${x.file}\n${x.code}`).join('\n')}${was.runs === 2 || was.runs === 4 ? uses(h) : ''}${stuck}`;
  }
}
