// Kontrola proti zadání, než agent skončí. Slabší model ohlásí hotovo, i když část požadavků chybí (25. 12. 2026: úkol
// s pěti body, Nemotron 3.5 Lightning skončil s 26 z 29 skrytých testů). Nejlepší agenti v žebříčku Terminal-Bench 2 před
// koncem vrátí modelu původní zadání a chtějí důkaz ke každému bodu (KIRA „double confirmation“, LangChain kontrola před
// dokončením, AHE „mirror the evaluator“; docs/research/2026-12-25-pruzkum). Jednou na zadání, jen po větší práci.
// CZEK_FINISH_REVIEW=0 nebo volba review: false vypne.
import fs from 'node:fs';
import path from 'node:path';
import { namedDocs, gapLines } from './contract.mjs';
import { finalForm } from './lang.mjs';
import { unrunText } from './unrun.mjs'; import { missingText } from './outputs.mjs';

export const REVIEW_PREFIX = 'czek-ai: before you finish, check your work once against the request.';
const MIN_WRITES = 2, MIN_CALLS = 8; // menší úprava (překlep, jedna barva) kontrolu nepotřebuje; zadání v dokumentu ano, i když je to jediný soubor (ask.spec)
// „napiš program souhrn.mjs podle ZADANI.md“: jeden zápis a pět volání, program vypsal špatné součty a Nemotron 3 Ultra s nimi skončil, 3 ze 6 (1. 1. 2027)
export const specNamed = (request, dir) => specFiles(request, dir).some((f) => /\.(?:md|txt|pdf|docx)$/i.test(f));

const PASS = String.raw`(?:pro(?:ch[aá]z|[sš]l|jd)|splněn|zelen|v po[rř][aá]dku|pass(?:es|ed|ing)?\b|green\b|succeed)`;
const TESTS = String.raw`(?:test(?:y|ů|ech|s)?\b|npm test)`, CLAIM = new RegExp(`${TESTS}[^.!?\\n]{0,60}${PASS}|${PASS}[^.!?\\n]{0,40}${TESTS}`, 'iu');
/** Tvrdí odpověď, že testy prošly? Přiznané „nespustil jsem“ a „neprošly“ ne. */
export const claimsTests = (text) => String(text || '').split(/(?<=[.!?])\s+|\n/).some((s) => CLAIM.test(s) && !/nepro|nespu|neov[eě][rř]|nemohl|nepoda|\bnot\b|n't\b|fail|until|dokud|aby |ať /i.test(s));
/** Chce zadání, aby testy prošly? */
export const wantsTests = (text) => /(?:^|\s)(?:a[tť]|aby|dokud|until|so that|make)\s[^.!?\n]{0,60}\btest[^.!?\n]{0,30}(?:pro(?:jd|[sš]l|ch[aá]z)|pass|green)|(?:^|\s)(?:a[tť]|aby)\s+pro(?:jd|[sš]l|ch[aá]z)[^.!?\n]{0,50}\btest|\btests? (?:must |should |have to )?pass\b/iu.test(String(text || ''));

// „Testy padají, najdi chyby a oprav je“: celé zadání dokazují prošlé testy, kontrola by v něm neměla co hledat (31. 12. 2026: po
// ní Nemotron jen třikrát pustil tytéž testy). Něco nového, dokument nebo seznam bodů už dokazovat umí jen kontrola.
const FIX_TESTS = /\btest[^.!?\n]{0,60}(?:pad[aá]|selh[aá]v|neproch|nefung|fail|broken)|(?:oprav|sprav|fix|repair)[^.!?\n]{0,40}\btest/iu, MORE = /p[řr]idej|dopl[nň]|dokon[čc]|napi[šs]|vytvo[řr]|ud[ěe]lej|implement|zm[ěe][nň]|p[řr]epi[šs]|\b(?:add|create|write|build|finish|change|rename|refactor|update)\b|podle|according|\.(?:md|txt|pdf|docx)\b|\bissue\b|\n\s*(?:[-*•]|\d+[.)])\s/iu;
export const onlyTests = (text) => { const t = String(text || '').trim(); return t.length <= 400 && FIX_TESTS.test(t) && !MORE.test(t); };

// „zrychli ji, ale výpis musí být úplně stejný“: Nemotron Ultra zrychlil a při dvou pohybech ve stejnou chvíli vypsal jiný; testy na tom byly zelené (2. 1. 2027)
const SAME = /(?<!\p{L})(?:[úu]pln[ěe]|p[řr]esn[ěe]|naprosto|po[řr][áa]d|st[áa]le|mus[íi] b[ýy]t|mus[íi] z[ůu]stat|a[ťt] (?:to )?(?:z[ůu]stane|vypad[áa]|je|vypisuje)|(?:v[ýy]stup|v[ýy]pis|v[ýy]sledek|odpov[ěe][ďd])[^.!?\n]{0,30})\s+stejn|(?<!\p{L})(?:v[ýy]stup|v[ýy]pis|v[ýy]sledek)[^.!?\n]{0,30}(?:nezm[ěe]n|beze zm[ěe]ny|toto[žz]n)|\b(?:same|identical|unchanged) (?:output|results?|response)|\b(?:output|results?|response)\b[^.!?\n]{0,40}\b(?:the same|identical|unchanged|byte[- ]for[- ]byte)/iu;
/** Chce zadání, aby výstup zůstal do písmene stejný (zrychlení, přepsání)? */
export const sameWanted = (text) => /zrychl|pomal|optimal|refaktor|refactor|p[řr]epi[šs]|p[řr]eps|rewrite|speed|slow|faster|perform|zjednodu|simplif|uklid|clean|nahra[ďd]|replace/iu.test(String(text || '')) && SAME.test(String(text || ''));

/** gaveUp = model po 7 marných úpravách téže chyby dostal pokyn přestat a přiznal to: nic dalšího se neposílá. */
/** Má se po skončení práce poslat kontrola? ask = stav zadání z index.mjs (action, wrote, calls, writes, reviewed). */
export const reviewDue = (ask) => !!(ask?.action && !ask.plan && !ask.gaveUp && ask.missing?.length && !ask.named) || !!(ask?.action && ask.wrote && !ask.plan && !ask.gaveUp && (ask.reviewed ? stillFails(ask) : ask.test?.state === 'fail' || ask.unproven || ask.unrun?.length || ask.spec || ask.example || (ask.writes?.size || 0) >= MIN_WRITES || (ask.calls?.size || 0) >= MIN_CALLS));
// po kontrole ještě něco změnil a testy pořád neprocházejí → jednou znovu
const stillFails = (ask) => (ask.test?.state === 'fail' || ask.unproven) && !ask.again && (ask.writes?.size || 0) > ask.reviewed.writes;

/** Soubory projektu, na které zadání odkazuje („udělej docs/ISSUE-42.md“): požadavky jsou v nich, ne ve zprávě. */
export function specFiles(request, dir) {
  if (!dir) return [];
  const names = [...String(request || '').matchAll(/(?:^|[\s"'`(@„“])((?:[\w.-]+[\\/])*[\w-][\w .-]*?\.(?:md|txt|pdf|docx|json|ya?ml|csv))(?=$|[\s"'`),.;:!?“”])/gi)].map((m) => m[1].trim());
  const named = [...new Set(names)].filter((n) => { try { return !path.isAbsolute(n) && fs.statSync(path.join(dir, n)).isFile(); } catch { return false; } });
  return (named.length ? named : namedDocs(request, dir)).slice(0, 4); // „z plánu“ = docs/PLAN.md
}

/** Text těch souborů rovnou do kontroly: „přečti si je znovu“ stálo celý krok a tokenů stejně. Moc dlouhé nebo netextové → {} a model si je přečte sám. */
export function specTexts(files, dir, max = 9000) {
  const out = {}; let sum = 0;
  for (const f of files || []) {
    if (!/\.(?:md|txt|json|ya?ml|csv)$/i.test(f)) return {};
    let t; try { t = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n').trim(); } catch { return {}; }
    if (!t || t.includes('\0') || (sum += t.length) > max) return {};
    out[f] = t;
  }
  return out;
}

export const TEST_FILE = /(?:^|\/)(?:tests?|__tests__|specs?|e2e)\/|[._-](?:test|spec)\.\w+$|(?:^|\/)test_[^/]+\.\w+$|[^/]Tests?\.(?:java|kt|cs)$/i; export const NO_DIR = /^(?:node_modules|\.git|dist|build|out|target|vendor|coverage|\.next|\.venv|venv|__pycache__|\.czek)$/i;
/** Čas poslední změny testů v projektu; 0 = žádné testy nemá. */
export function testsChanged(dir) {
  let last = 0, n = 0; (function walk(d, rel, k) { let l; try { l = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of l) { if (++n > 6000) return; const r = rel ? rel + '/' + e.name : e.name; if (e.isDirectory()) { if (k < 7 && !NO_DIR.test(e.name)) walk(path.join(d, e.name), r, k + 1); } else if (TEST_FILE.test(r)) try { last = Math.max(last, fs.statSync(path.join(d, e.name)).mtimeMs); } catch { /* zmizel */ } } })(dir, '', 0); return last;
}
/** Co domluvy chtějí u každé změny („ke každé změně test do `test/` a řádek do `CHANGELOG.md`“) a od `since` se to nezměnilo. */
export function untouched(dir, rules, since) {
  const newest = (p, k = 0) => { const s = fs.statSync(p); return s.isFile() ? s.mtimeMs : k > 4 ? 0 : Math.max(0, ...fs.readdirSync(p).slice(0, 400).map((f) => { try { return newest(path.join(p, f), k + 1); } catch { return 0; } })); };
  const out = [];
  for (const l of (rules?.text || '').split('\n')) {
    if (!/ka[žz]d(?:é|e|ou|á|a|ý|y)|v[žz]dy|\bevery\b|\beach\b|\balways\b|\bany change\b/i.test(l)) continue;
    // „každá změna chování má test“: bez cesty v uvozovkách se dřív nepoznalo a Nemotron Ultra přidal import ceníku bez jediného testu (2. 1. 2027)
    if (!/`[^`]*tests?[\\/]?`/i.test(l) && /(?<!\p{L})(?:test(?:y|em|u|ů)?|tests?|testem)(?!\p{L})/iu.test(l.replace(/`[^`]*`/g, '')) && !/\b(?:before|run|pass)|p[řr]ed |spus[tť]|projd|proch[áa]z/iu.test(l)) { const t = testsChanged(dir); if (t && t < since) out.push('any test'); }
    for (const m of l.matchAll(/`([\w.-]+(?:[\\/][\w.-]+)*[\\/]?)`/g)) { const p = path.resolve(dir, m[1]); try { if (p !== path.resolve(dir) && p.startsWith(path.resolve(dir)) && newest(p) < since) out.push(m[1]); } catch { /* není to soubor projektu */ } }
  }
  return [...new Set(out)].slice(0, 4);
}

/** Domluvy projektu z README nebo CONTRIBUTING („ke každé změně patří test a řádek do CHANGELOG“). AGENTS.md dává modelu už OpenCode. */
export function projectRules(dir, max = 1600) {
  const HEAD = /^(#{1,4})\s+(?:\d+[.)]\s*)?.*(?:domluv|pravidl|konvenc|z[áa]sady|jak p[řr]isp[ěe]|convention|guideline|contribut|code style|\brules\b(?! of the game)|house style)(?!.*\b(?:hry|hra|game)\b)/iu;
  for (const f of ['CONTRIBUTING.md', 'docs/CONTRIBUTING.md', '.github/CONTRIBUTING.md', 'README.md', 'readme.md']) {
    let lines; try { lines = fs.readFileSync(path.join(dir, f), 'utf8').slice(0, 60000).split(/\r?\n/); } catch { continue; }
    const i = lines.findIndex((l) => HEAD.test(l)); if (i < 0) continue;
    const depth = HEAD.exec(lines[i])[1].length, end = lines.findIndex((l, k) => k > i && /^#{1,6}\s/.test(l) && /^#+/.exec(l)[0].length <= depth);
    const text = lines.slice(i + 1, end < 0 ? undefined : end).join('\n').trim();
    if (text.length > 20) return { file: f, text: text.length > max ? text.slice(0, max).replace(/\n[^\n]*$/, '') + '\n…' : text };
  }
  return null;
}

export function reviewText({ request = '', files = [], texts = {}, see = '', test = null, gaps = [], rules = null, missed = [], passed = 0, unproven = false, missing = [], unrun = [], example = '', fits = '', renamed = [], rewrote = [], retest = [], siblings = [], bypasses = [], pred = '' } = {}) {
  const t = String(request).trim(), clip = t.length > 2400 ? `${t.slice(0, 1700)}\n…\n${t.slice(-600)}` : t;
  return [
    // agent skončil, i když poslední skutečný běh testů neprošel (25. 12. 2026: „všechny testy prošly“ při 9 z 15)
    missing.length ? missingText(missing, REVIEW_PREFIX) : test?.state === 'fail' ? `${REVIEW_PREFIX} It is not finished: your last run of \`${test.what}\` FAILED${test.failed ? ` (${test.failed} failing)` : ''} and nothing after it passed. ${passed ? `The same tests passed earlier in this chat (${passed} passing), so your changes broke them, not the environment, the time zone or the computer. ` : ''}Fix the cause in the code and run it again until it passes. If a failure existed before your work or cannot be fixed, say so plainly. The request was:`
      // „všechny testy procházejí“ bez jediného spuštění a dva ze tří souborů prázdné: 2 z 15 (Gemini 3.1 Flash-Lite, 31. 12. 2026)
      : unproven ? `${REVIEW_PREFIX} The tests have not been run since your last change to the code, so nobody knows whether they pass. Run them now, read the output, and fix the code until they do. Never write that tests pass without having seen it. The request was:`
      : unrun.length ? unrunText(unrun, REVIEW_PREFIX) : `${REVIEW_PREFIX} It asked for:`,
    `"""\n${clip}\n"""`,
    ...Object.entries(texts).map(([f, x]) => `The requirements, the whole ${f} as it is now (no need to read it again; if the request is about one part of it, only that part counts):\n"""\n${x}\n"""`),
    files.length && !Object.keys(texts).length ? `The requirements are in ${files.join(', ')}: read ${files.length > 1 ? 'them' : 'it'} again now.` : '',
    example ? `The last output of your program is still not right: ${example}` : '',
    renamed.length ? `Your change renamed texts that people or other programs may read: ${renamed.map((r) => `\`${r.from}\` → \`${r.to}\` (${r.file})`).join(', ')}. The request does not mention them: put the old text back unless the request cannot be met without it.` : '',
    retest.length ? `You changed what older tests expect, they were there before this request:\n${retest.map((r) => `- ${r.file}: \`${r.from}\` → \`${r.to}\``).join('\n')}\nKeep that only where the request itself asks for the new value. Otherwise the code is wrong, not the test: put the old expectation back and make the code pass it. People and other programs rely on the old output.` : '',
    rewrote.length ? `In ${rewrote.join(', ')} you only changed an older entry. The rules ask for a new one with every change: restore the old entry and add a new one.` : '',
    ...siblings.map((x) => `You changed \`${x.fn}\` in ${x.file}. Only ${x.callers.map((c) => `\`${c}\``).join(', ')} ${x.callers.length > 1 ? 'call' : 'calls'} it; ${x.missing.map((c) => `\`${c}\``).join(' and ')} also ${x.missing.length > 1 ? 'work' : 'works'} with ${x.shared.join(', ')} and ${x.missing.length > 1 ? 'do' : 'does'} not. Try the same situation through ${x.missing.map((c) => `\`${c}\``).join(' and ')}: if the problem from the request can happen there too, fix it there as well and add a test.`),
    ...bypasses.map((x) => `You changed a check in \`${x.fn}\` (${x.file}), which then writes through ${x.via}. ${x.others.join(' and ')} ${x.others.length > 1 ? 'write' : 'writes'} through ${x.via} too, without going through \`${x.fn}\`, so your check does not protect ${x.others.length > 1 ? 'them' : 'it'}. Try the situation from the request that way as well: if the same wrong result can happen there, fix it there too and add a test. If it cannot, leave that code alone.`),
    sameWanted(t) ? `The request says the result must stay exactly the same, and passing tests do not prove that. Prove it: ${pred ? `the program from before your change is ready to run in \`${pred}/\` (without tests; it is deleted afterwards, do not change it)` : 'put the version from before your change into a temporary folder'}. Run the old and the new one on the same larger data and compare the two outputs with \`diff\`. Make data where a shortcut shows: equal times and equal sort values, entries with nothing in them, zeros, accents, upper and lower case.` : '',
    gaps.length ? `These exact names from the document are nowhere in the project's code (tests and comments do not count), so something is missing or named differently:\n${gapLines(gaps)}` : '',
    rules ? `The rules of this project (${rules.file}) apply to every change, also when the request does not mention them:\n"""\n${rules.text}\n"""${missed.length ? `\nYou have not changed ${missed.join(' or ')} yet, although these rules ask for it with every change. Do it now.` : ''}` : missed.length ? `The rules of this project (AGENTS.md or CLAUDE.md) ask for a change in ${missed.join(' and ')} with every change and you have not made it yet. Do it now.` : '',
    '1. Go through every single requirement, also limits, exact texts and names, formats, edge cases and "do not" rules. For each one find the code or the output that proves it. Something you only assume is not done.',
    '2. Do what is missing or wrong. Leave alone what already works: no refactoring, no extra features. Look at your own changes too: put back anything nobody asked for (renamed labels or columns, other formats of values, restyled parts).',
    see ? `3. ${see}` : test?.state === 'ok' ? `3. \`${test.what}\` already passed after your last change${test.n ? ` (${test.n} tests)` : ''}: do not run it again unless you change something now.` : fits && !example ? `3. \`${fits}\` already ran after your last change and its output has the names and types of the example in the requirements: do not run it again unless you change something now. Look at the values in that output instead: nothing empty, null or NaN, no missing or extra rows, totals that match the input.` : '3. After your last change run the real thing the way the user will use it (the tests, the command, the program) and read the result: no empty, null or NaN values, no missing or extra rows, totals that match the input.',
    `Then finish with the message for the user: what is done, how you checked it, and plainly what is not done or not checked. ${finalForm(t)} If all of this is already proven by output you saw after your last change, change nothing and just write that message.`,
  ].filter(Boolean).join('\n');
}
