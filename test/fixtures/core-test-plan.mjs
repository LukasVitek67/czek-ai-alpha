import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Fallback, když v repozitáři chybí test/core-tests.json (částečný checkout): původní hardkovaný seznam z IT 86.
export const DEFAULT_CORE_TESTS = ['test/guard.mjs', 'test/tiers.js', 'test/i18n.js', 'test/race.js', 'test/race-free-quota.js', 'test/omni-probe-free-quota.js', 'test/evidence.js', 'test/agent-outcap.js'];

/** Seznam core testů: test/core-tests.json z repozitáře, pokud existuje a je platný, jinak DEFAULT_CORE_TESTS. */
export function loadCoreTests(repoDir) {
  const f = join(repoDir, 'test', 'core-tests.json');
  if (existsSync(f)) {
    try {
      const j = JSON.parse(readFileSync(f, 'utf8'));
      const list = Array.isArray(j) ? j : j && j.tests;
      if (Array.isArray(list) && list.length && list.every((t) => typeof t === 'string' && t.startsWith('test/'))) return { list, source: f };
    } catch { /* poškozený soubor → fallback, driver ať kvůli tomu nespadá */ }
  }
  return { list: DEFAULT_CORE_TESTS, source: 'default' };
}

/** Plán běhu: core test, jehož soubor v repozitáři chybí, dostane missing:true (driver ho zapíše jako
 *  MISSING do tests.json) – dřív se tichě přeskočil a seznam v tests.json se zmenšil bez stopy. */
export function planCoreTests(repoDir, list) {
  const l = list || loadCoreTests(repoDir).list;
  return l.map((t) => ({ t, missing: !existsSync(join(repoDir, t)) }));
}
