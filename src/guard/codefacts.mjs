// Dvě chyby, které jdou poznat přímo z nových řádků kódu, a tak se modelu řeknou hned u úpravy (1. 1. 2027, test/bench-real/kurty.mjs):
// 1. Dny přičtené k místnímu času v milisekundách (`getTime() + 7 * 86400000`): po změně času se hodina posune, trénink v 18:00 je v 19:00.
//    Udělal to Nemotron Ultra ve 3 z 5 běhů, i když domluvy projektu píšou „v 18:00 je v 18:00 i po změně času“, a vlastní testy mu prošly.
// 2. Věc, kterou domluvy projektu jmenovitě zakazují („Nikde jinde `new Date()` ani `Date.now()`“, „never use `any`“).
// Každá se ozve jednou za chat a soubor. CZEK_CODE_FACTS=0 vypne.
import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process';
import { lineDiff } from './difffacts.mjs';
const DAY = '(?:86_?400_?000|864e5|8\\.64e7|24\\s*\\*\\s*60\\s*\\*\\s*60\\s*\\*\\s*1_?000|24\\s*\\*\\s*36e5|24\\s*\\*\\s*3_?600_?000|24\\s*\\*\\s*3_?600\\s*\\*\\s*1_?000)';
const PLUS = new RegExp(`(?:new Date\\(|getTime\\(\\)|valueOf\\(\\))[^;\\n]*[+]\\s*[^;\\n]*${DAY}`), LOCAL = /\.(?:getHours|getDate|getDay|getMonth|getFullYear|toLocale\w*)\(/, INSTANT = /Date\.now\(\)|UTC|toISOString|expir|max_?age|ttl|cache|timeout/i;
const WEEK = new RegExp(`(?<![\\w.])7\\s*\\*\\s*${DAY}`);
const JS = /\.(?:[cm]?[jt]sx?|vue|svelte|astro)$/i, TEST = /(?:^|[\\/])(?:tests?|__tests__|specs?|e2e)[\\/]|[._-](?:test|spec)\.\w+$|^test_/i, CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|py|rb|php|go|rs|java|kt|cs|swift|dart|c|cc|cpp|h|hpp|sql|css|scss|html?)$/i;
const added = (old, now) => lineDiff(old, now, 0).split('\n').filter((l) => l[0] === '+').map((l) => l.slice(1)).filter((l) => !/^\s*(?:\/\/|\/?\*|#(?!\[|include)|<!--)/.test(l));
/** Nový řádek, který přičítá dny v milisekundách k místnímu času, nebo ''. */
// krok po týdnech je kalendářní vždycky, i když se na text převádí v jiném souboru; počítání čistě v UTC je v pořádku
export const clockMath = (lines, whole) => lines.find((l) => PLUS.test(l) && !INSTANT.test(l) && (LOCAL.test(whole) || (WEEK.test(l) && !/UTC|toISOString/.test(whole))))?.trim() || '';
// jen jednoznačný zákaz bez výjimky: „never use `x`“, „nikde jinde `x` ani `y`“; „avoid… where possible“ nebo „do not use `x` in public API“ ne
const NO = /(?:^|[^\p{L}])(?:nikd[ey](?: jinde)?(?: nepou[zž]\p{L}*| nevolej\p{L}*| nepi[sš]\p{L}*)?|nepou[zž][ií]v\p{L}*(?: se)?|nesm[ií] (?:b[yý]t|se (?:objevit|pou[zž]\p{L}*))|zak[aá]z[aá]n\p{L}*(?: je| jsou)?:?|(?:never|do not|don['’]?t|must not|mustn['’]?t) (?:use|call|import|write)|(?:forbidden|banned):?)\s+(?:the |any |a |p[rř][ií]kaz |funkci |typ )?(?=`)/iu, INSTEAD = /(?<!\p{L})(?:use|prefer|pou[zž]\p{L}*)\s[^.]*?[,(]\s*(?:not|ne|nikoli)\s+(?=`)/iu, MORE = /^\s*(?:(?:,|\/|or|and|nor|ani|nebo|a)\s*)+(?=`)/, SOFT = /^\s*(?:\p{L}+\s+)?(?:unless|when|where|if|in|from|as|for|except|outside|directly|pokud|kdy[zž]|v|ve|mimo|krom[eě]|p[rř]i|bez)(?!\p{L})/iu;
/** Kusy kódu, které domluvy zakazují: [{ token, rule }]. */
export function bans(rules) {
  const out = []; for (const line of String(rules || '').split('\n')) for (const re of [NO, INSTEAD]) {
    const m = re.exec(line); if (!m) continue; let rest = line.slice(m.index + m[0].length), list = [], t;
    while ((t = /^`([^`\n]{2,60})`/.exec(rest))) { list.push(t[1].trim()); rest = rest.slice(t[0].length); const n = MORE.exec(rest); if (!n) break; rest = rest.slice(n[0].length); }
    if (SOFT.test(rest)) continue; for (const x of list) if (!/^[\w./*-]+\.(?:[cm]?[jt]sx?|json|md|txt|ya?ml|toml|lock|env|css|html?|py|rs|go|sh|csv|sql|config)$|^\.|\.\.\.|…|[\\/]$|^(?:npm|npx|pnpm|yarn|bun|git|cargo|pip)\b|^[\w-]+\/[\w./-]*$/.test(x) && !out.some((b) => b.token === x)) out.push({ token: x, rule: line.trim().replace(/^[-*]\s*/, '').slice(0, 260) });
  } return out.slice(0, 20);
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), has = (line, t) => new RegExp(`${/^\w/.test(t) ? '(?<![\\w$.])' : ''}${esc(t).replace(/\\\(\\\)$/, '\\(\\s*\\)')}${/\w$/.test(t) ? '(?![\\w$])' : ''}`).test(line.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, (s) => (t.includes(s) ? s : '""')));
export const broken = (lines, list) => list.map((b) => ({ ...b, line: lines.find((l) => has(l.replace(/\/\/.*$/, ''), b.token))?.trim() })).filter((b) => b.line);
const read = (p) => { try { return fs.statSync(p).size < 200_000 ? fs.readFileSync(p, 'utf8') : ''; } catch { return ''; } };
/** Domluvy, které platí pro kód: oddíl z README nebo CONTRIBUTING (dodá volající) a celé AGENTS.md, CLAUDE.md. */
export const codeRules = (dir, section = '') => [section, ...['AGENTS.md', 'CLAUDE.md'].map((f) => read(path.join(dir, f)))].join('\n');
// Hotová migrace databáze: kdo ji už spustil, změnu v ní nikdy neuvidí. 2. 1. 2027 (PROJEKT=sklad): agent doplnil sloupec do staré migrace, jemu to na nové
// databázi fungovalo a v provozu by chyběl. Rails, Django, Alembic, Prisma, Laravel, Flyway, Supabase i vlastní `migrace/001_x.sql`.
const MIGRATION = /(?:^|\/)(?:migrations?|migrate|migrace|versions)\/(?:[^/]+\/)*(?:V?\d{2,}[._-][^/]*|[0-9a-f]{12}_[^/]*)(?:\/[^/]+)?\.(?:sql|py|rb|php|[cm]?[jt]s|up\.sql|go|java|kt)$/i;
/** Je to migrace uložená v Gitu (nebo projekt Git nemá), tedy nejspíš už někde spuštěná? */
export function doneMigration(file, dir) {
  const rel = path.relative(dir || '.', file).replace(/\\/g, '/'); if (!MIGRATION.test(rel) || rel.startsWith('..')) return false;
  try { const r = spawnSync('git', ['ls-files', '--error-unmatch', '--', rel], { cwd: dir, windowsHide: true, timeout: 4000, stdio: 'ignore' }); return r.error || r.status === 128 ? true : r.status === 0; } catch { return true; }
}
export class CodeFacts {
  constructor() { this.told = new Map(); this.rules = new Map(); }
  /** old = obsah před zadáním (null = nový soubor); section() = domluvy z README. → věta pro model, nebo ''. */
  note(sid, file, { old = null, dir = '', section = () => '' } = {}) {
    if (process.env.CZEK_CODE_FACTS === '0' || !CODE.test(file) || TEST.test(path.relative(dir || '.', file)) || /[\\/](?:node_modules|vendor|dist|build)[\\/]|\.min\./i.test(file)) return '';
    const now = read(file); if (!now) return ''; const lines = added(old, now), name = path.basename(file), told = this.told.get(sid) || this.told.set(sid, new Set()).get(sid), out = []; if (old && !told.has(file + '|migration') && doneMigration(file, dir)) { told.add(file + '|migration'); out.push(`${name} is a migration that is already part of the project. Databases that ran it will never run it again, so this change would reach only new databases. Put the old content back and make the change in a new migration file with the next number.`); } if (this.told.size > 200) this.told.delete(this.told.keys().next().value);
    const clock = JS.test(file) ? clockMath(lines, now) : ''; if (clock && !told.has(file + '|clock')) { told.add(file + '|clock'); out.push(`\`${clock.slice(0, 160)}\` in ${name} adds days as milliseconds to a local time. In the week when the clocks change the day has 23 or 25 hours, so 18:00 becomes 19:00 or 17:00. Move the calendar day instead: \`d.setDate(d.getDate() + days)\`.`); }
    let r = this.rules.get(dir); if (!r || Date.now() - r.at > 60_000) { r = { at: Date.now(), list: dir ? bans(codeRules(dir, section())) : [] }; this.rules.set(dir, r); if (this.rules.size > 50) this.rules.delete(this.rules.keys().next().value); }
    for (const b of broken(lines, r.list)) { const k = file + '|' + b.token; if (told.has(k)) continue; told.add(k); out.push(`\`${b.line.slice(0, 160)}\` in ${name} uses \`${b.token}\`, which the rules of this project forbid: "${b.rule}". Change it unless this place is the exception the rule allows.`); if (out.length > 2) break; }
    return out.map((x) => 'czek-ai: ' + x).join('\n');
  }
}
