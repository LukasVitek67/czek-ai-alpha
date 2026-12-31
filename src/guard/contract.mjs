// Domluvené názvy z dokumentu, na který zadání odkazuje („udělej storno a přehled z plánu“), musí v kódu opravdu být.
// 31. 12. 2026 (test/bench-real/kurty.mjs): docs/PLAN.md chtěl v odpovědi pole `rezervaci`, silný model napsal `rezervace`, sám si k tomu
// napsal procházející test a ohlásil hotovo. Názvy polí a cesty API jde porovnat bez modelu, takže se porovnají a chybějící se vypíšou.
import fs from 'node:fs';
import path from 'node:path';
import { finalForm } from './lang.mjs';

const plain = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const words = (s) => plain(s).match(/[a-z0-9]{4,}/g) || [];
// čeština skloňuje konec slova: „plánu“ = PLAN, „opakování“ = „Opakované“
const same = (a, b) => { const n = Math.max(4, Math.min(a.length, b.length) - 2); return a.slice(0, n) === b.slice(0, n) && Math.abs(a.length - b.length) <= 4; };
const SKIP = /^(node_modules|\.git|\.czek|\.claude|\.opencode|dist|build|out|target|vendor|coverage|\.next|\.venv|venv|__pycache__|docs?|tests?|__tests__|spec|e2e)$/i;
const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|html?|py|rb|php|go|rs|java|kt|cs|swift|dart|sql|graphql|prisma|ya?ml|toml)$/i;

/** Dokumenty projektu, na které zadání ukazuje jménem bez přípony („z plánu“ → docs/PLAN.md). */
export function namedDocs(request, dir) {
  const said = words(request), nums = String(request).match(/\d+/g) || [], out = [];
  if (!dir || !said.length) return out;
  for (const d of ['', 'docs', 'doc']) {
    let list; try { list = fs.readdirSync(path.join(dir, d), { withFileTypes: true }); } catch { continue; }
    for (const f of list.slice(0, 200)) {
      if (!f.isFile() || !/\.(?:md|txt)$/i.test(f.name) || /^(readme|changelog|agents|claude|license|contributing)\b/i.test(f.name)) continue;
      const stem = words(f.name.replace(/\.\w+$/, ''));
      if (stem.length && stem.every((s) => said.some((w) => w === s || (s.length >= 4 && w.startsWith(s.slice(0, Math.max(4, s.length - 1))) && w.length <= s.length + 2))) && (f.name.match(/\d+/g) || []).every((x) => nums.includes(x))) out.push(d ? `${d}/${f.name}` : f.name);
    }
  }
  return out.slice(0, 3);
}

/** Jen části dokumentu, o které zadání stojí: nadpis, který zmiňuje. Ostatní funkce z plánu ještě být hotové nemají. */
export function askedSections(doc, request) {
  const said = words(request), parts = [];
  let head = '', body = [];
  const push = () => { if (head) parts.push({ head, text: body.join('\n') }); };
  for (const l of String(doc).split(/\r?\n/)) { const m = /^#{2,4}\s+(.+)/.exec(l); if (m) { push(); head = m[1]; body = []; } else body.push(l); }
  push();
  return parts.filter((p) => words(p.head).some((h) => said.some((w) => same(h, w))));
}

/** Názvy, na kterých se dá stavět: klíče JSON, cesty API a jejich parametry. Obyčejná slova v uvozovkách ne. */
export function namesIn(text) {
  const keys = new Set(), paths = new Set();
  for (const m of String(text).matchAll(/```[\s\S]*?```|`[^`\n]+`/g)) {
    const c = m[0].replace(/^```\w*|^`|`+$/g, '');
    for (const k of c.matchAll(/"([A-Za-z_$][\w$-]{1,40})"\s*:/g)) keys.add(k[1]);
    for (const k of c.matchAll(/(?:^|\s)(?:GET|POST|PUT|PATCH|DELETE)\s+(\/[\w\-/:{}.]*)(?:\?(\S+))?/g)) { paths.add(k[1]); for (const q of (k[2] || '').matchAll(/(?:^|&)([A-Za-z_]\w*)=/g)) keys.add(q[1]); }
    if (/^[a-z_$][\w$]{2,40}$/.test(c)) keys.add(c);
  }
  return { keys: [...keys], paths: [...paths] };
}

const bare = (s) => s.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|(^|[\s;{(])\/\/[^\n]*|^\s*#(?!\[|include)[^\n]*/gm, '$1');
export function sourceText(dir, { maxBytes = 3e6, maxFiles = 600 } = {}) {
  let out = '', n = 0, full = true;
  (function walk(d, k) {
    let list; try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const f of list) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) { if (k < 7 && !SKIP.test(f.name)) walk(p, k + 1); continue; }
      if (!f.isFile() || !CODE.test(f.name) || /\.(?:test|spec)\.\w+$|^test_|_test\.\w+$/i.test(f.name)) continue;
      if (++n > maxFiles || out.length > maxBytes) { full = false; return; }
      try { out += bare(fs.readFileSync(p, 'utf8')) + '\n'; } catch { full = false; }
    }
  })(dir, 0);
  return { text: out, full };
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Je název v kódu použitý jako název (klíč, vlastnost, proměnná, atribut), ne jako slovo ve větě? */
const usedKey = (src, k) => new RegExp(`(?:["'\`]${esc(k)}["'\`]|[.?]${esc(k)}(?![\\w$])|(?<![\\w$])${esc(k)}(?=\\s*(?:[:=})\\],;(]|\\?\\?|\\|\\||&&)))`).test(src);
/** Cesta bez parametrů musí být v kódu po částech („/api/serie/:id“ → „api“, „serie“; regex v kódu má \/). */
const usedPath = (src, p) => p.split('/').filter((x) => x && !/^[:{]/.test(x)).every((x) => new RegExp(`(?<![\\w$])${esc(x)}(?![\\w$])`).test(src));

/** Co dokument slíbil a kód nikde nemá: [{ doc, section, names }]. Prázdné pole = nic, nebo to nejde poznat. */
export function contractGaps(request, dir, docs) {
  if (!dir || !docs?.length) return [];
  const src = sourceText(dir);
  if (!src.full || !src.text) return [];
  const out = [];
  for (const doc of docs) {
    if (!/\.(?:md|txt)$/i.test(doc)) continue;
    let text; try { text = fs.readFileSync(path.join(dir, doc), 'utf8'); } catch { continue; }
    for (const s of askedSections(text, request)) {
      const { keys, paths } = namesIn(s.text), names = [...paths.filter((p) => !usedPath(src.text, p)), ...keys.filter((k) => !usedKey(src.text, k))];
      if (names.length) out.push({ doc, section: s.head, names: names.slice(0, 8) });
    }
  }
  return out.slice(0, 4);
}

export const CONTRACT_PREFIX = 'czek-ai compared the agreed names with your code.';
export const gapLines = (gaps) => gaps.map((g) => `- ${g.doc}, "${g.section}": ${g.names.map((n) => `\`${n}\``).join(', ')}`).join('\n');
export const contractText = (gaps, request) => `${CONTRACT_PREFIX} These exact names are in the document but nowhere in the project's code (tests and comments do not count):\n${gapLines(gaps)}\n\nOther people build on these names, so a similar word (another ending, plural or translation) breaks them. Read that section again, use the exact names in the code and fix your tests to expect them. If a name is really not needed for this request, leave it out and say so in one sentence.\nThen write the final message for the user again. It answers their request, not this note. ${finalForm(request)}\n"""\n${String(request).trim().slice(0, 1500)}\n"""`;
