// Výsledek testů ze skutečného výstupu příkazu. Používá ho okno (src/result.js) i hlídač: agent nesmí skončit s neprošlými testy.
import { runSummary } from './acceptance.mjs';

// Testy; příkaz může být uvnitř delšího („cd app && npm test 2>&1 | tail“).
const TEST_CMD = /(?:^|[;&|(]\s*)(?:(?:env\s+)?(?:[A-Z_][A-Z0-9_]*=(?:"[^"]*"|'[^']*'|\S*)\s+)+)?((?:npm|pnpm|yarn|bun)(?:\.cmd)?\s+(?:run\s+)?(?:test|e2e)(?:[:-][\w-]+)?|(?:npx\s+)?(?:vitest|jest|playwright test)|node\s+--test|(?:(?:uv|poetry|pipenv|hatch)\s+run\s+)?(?:(?:[\w.:~\\/-]*[\\/])?(?:python(?:3(?:\.\d+)?)?(?:\.exe)?|py)\s+(?:-(?:X\s*\w+|W\s*\w+|[BbdEIOqsSu]+|3(?:\.\d+)?)\s+)*-m\s+|(?:[\w.:~\\/-]*[\\/]))?(?:pytest(?:\.exe)?|unittest)|cargo\s+test|go\s+test|dotnet\s+test|mvn\s+test|gradlew?(?:\.bat)?\s+test)(?=\s|$)/i;
const NOT_CODE = /\.(?:md|txt|log|csv)$/i;
const plain = (out) => String(out || '').replace(/\x1b\[[0-9;]*m/g, '');
const count = (out, re) => { const n = [...plain(out).matchAll(re)].map((m) => Number(m[1] || m[2] || m[3])); return n.length ? Math.max(...n) : 0; };
const passedCount = (out) => count(out, /(?:^|\s)(?:[#ℹ]\s*pass\s+(\d+)|(\d+) (?:passed|passing)|Ran (\d+) tests?)/gm);
const failedCount = (out) => count(out, /(?:^|\s)(?:[#ℹ]\s*fail\s+(\d+)|(\d+) (?:failed|failing))/gm) || [...plain(out).matchAll(/\b(?:failures|errors)=(\d+)/g)].reduce((a, m) => a + +m[1], 0) || count(out, /(?:^|\s)(\d+) errors? in /gm);

/** Mění zápis do tohohle souboru program (a tím platnost posledního výsledku testů)? */
export const isCode = (file) => !NOT_CODE.test(String(file || ''));

/** { state: 'ok' | 'fail', what, n, failed }; null = testy, ze kterých nejde poznat, že prošly; undefined = jiný příkaz. */
export function testRun(command, output, exit) {
  const what = TEST_CMD.exec(String(command || ''))?.[1]; if (!what) return undefined;
  const sum = runSummary(what, String(output || ''));
  if (sum.failed || (typeof exit === 'number' && exit !== 0)) return { state: 'fail', what, n: 0, failed: failedCount(output) };
  return sum.passed ? { state: 'ok', what, n: passedCount(output), failed: 0 } : null;
}
