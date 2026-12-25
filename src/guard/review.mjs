// Kontrola proti zadání, než agent skončí. Slabší model ohlásí hotovo, i když část požadavků chybí (25. 12. 2026: úkol
// s pěti body, Nemotron 3.5 Lightning skončil s 26 z 29 skrytých testů). Nejlepší agenti v žebříčku Terminal-Bench 2 před
// koncem vrátí modelu původní zadání a chtějí důkaz ke každému bodu (KIRA „double confirmation“, LangChain kontrola před
// dokončením, AHE „mirror the evaluator“; docs/research/2026-12-25-pruzkum). Jednou na zadání, jen po větší práci.
// CZEK_FINISH_REVIEW=0 nebo volba review: false vypne.
import fs from 'node:fs';
import path from 'node:path';

export const REVIEW_PREFIX = 'czek-ai: before you finish, check your work once against the request.';
const MIN_WRITES = 2, MIN_CALLS = 8; // menší úprava (překlep, jedna barva) kontrolu nepotřebuje

/** Má se po skončení práce poslat kontrola? ask = stav zadání z index.mjs (action, wrote, calls, writes, reviewed). */
export const reviewDue = (ask) => !!(ask?.action && ask.wrote && !ask.plan && !ask.reviewed && (ask.test?.state === 'fail' || (ask.writes?.size || 0) >= MIN_WRITES || (ask.calls?.size || 0) >= MIN_CALLS));

/** Soubory projektu, na které zadání odkazuje („udělej docs/ISSUE-42.md“): požadavky jsou v nich, ne ve zprávě. */
export function specFiles(request, dir) {
  if (!dir) return [];
  const names = [...String(request || '').matchAll(/(?:^|[\s"'`(@„“])((?:[\w.-]+[\\/])*[\w-][\w .-]*?\.(?:md|txt|pdf|docx|json|ya?ml|csv))(?=$|[\s"'`),.;:!?“”])/gi)].map((m) => m[1].trim());
  return [...new Set(names)].filter((n) => { try { return !path.isAbsolute(n) && fs.statSync(path.join(dir, n)).isFile(); } catch { return false; } }).slice(0, 4);
}

export function reviewText({ request = '', files = [], see = '', test = null } = {}) {
  const t = String(request).trim(), clip = t.length > 2400 ? `${t.slice(0, 1700)}\n…\n${t.slice(-600)}` : t;
  return [
    // agent skončil, i když poslední skutečný běh testů neprošel (25. 12. 2026: „všechny testy prošly“ při 9 z 15)
    test?.state === 'fail' ? `${REVIEW_PREFIX} It is not finished: your last run of \`${test.what}\` FAILED${test.failed ? ` (${test.failed} failing)` : ''} and nothing after it passed. Fix the cause in the code and run it again until it passes. If a failure existed before your work or cannot be fixed, say so plainly. The request was:` : `${REVIEW_PREFIX} It asked for:`,
    `"""\n${clip}\n"""`,
    files.length ? `The requirements are in ${files.join(', ')}: read ${files.length > 1 ? 'them' : 'it'} again now.` : '',
    '1. Go through every single requirement, also limits, exact texts and names, formats, edge cases and "do not" rules. For each one find the code or the output that proves it. Something you only assume is not done.',
    '2. Do what is missing or wrong. Leave alone what already works: no refactoring, no extra features.',
    see ? `3. ${see}` : '3. After your last change run the real thing the way the user will use it (the tests, the command, the program) and read the result.',
    'Then finish with 2-5 sentences in the user\'s language: what is done, how you checked it, and plainly what is not done or not checked. If all of this is already proven by output you saw after your last change, change nothing and just write that message.',
  ].filter(Boolean).join('\n');
}
