// Rok v patičce (src/guard/footyear.mjs): po zápisu HTML s „© <starý rok>“ guard připojí poznámku, jednou na soubor a relaci.
// Skutečné stránky z A/B web-design 5. 12. (docs/research/2026-12-05-design-skills/ab): B a C měly © 2025, E 2026.
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { staleYears, footYearCheck } from '../src/guard/footyear.mjs';

const Y = 2026;
assert.deepStrictEqual(staleYears('<footer>© 2025 Zrno & pára</footer>', Y), [2025]);
assert.deepStrictEqual(staleYears('&copy; 2024 Firma', Y), [2024]);
assert.deepStrictEqual(staleYears('Copyright 2023', Y), [2023]);
assert.deepStrictEqual(staleYears('© 2026 Zrno & pára', Y), [], 'aktuální rok je v pořádku');
assert.deepStrictEqual(staleYears('© 2019–2026 Firma', Y), [], 'rozsah končící aktuálním rokem je v pořádku');
assert.deepStrictEqual(staleYears('<footer>© 2019–2024 Firma</footer>', Y), [2024], 'rozsah končící starým rokem se hlásí');
assert.deepStrictEqual(staleYears('<p>Založeno 2019, pražíme od 2020.</p>', Y), [], 'roky mimo copyright nevadí');

const ab = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'docs', 'research', '2026-12-05-design-skills', 'ab');
const page = (v) => fs.readFileSync(path.join(ab, v, 'proj', 'index.html'), 'utf8');
if (fs.existsSync(path.join(ab, 'b'))) {
  assert.deepStrictEqual(staleYears(page('b'), Y), [2025], 'běh B: © 2025');
  assert.deepStrictEqual(staleYears(page('c'), Y), [2025], 'běh C: © 2025');
  assert.deepStrictEqual(staleYears(page('e'), Y), [], 'běh E: © 2026');
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-footyear-'));
const f = path.join(dir, 'index.html');
fs.writeFileSync(f, '<footer>© 2025 Test</footer>');
const seen = new Set();
const n1 = footYearCheck({ tool: 'write', file: f, session: 's', seen, year: Y });
assert.match(n1, /says 2025, but the current year is 2026/);
assert.strictEqual(footYearCheck({ tool: 'edit', file: f, session: 's', seen, year: Y }), '', 'podruhé už ne');
assert.strictEqual(footYearCheck({ tool: 'write', file: path.join(dir, 'a.css'), session: 's', seen, year: Y }), '', 'jen HTML');
assert.strictEqual(footYearCheck({ tool: 'read', file: f, session: 's2', seen, year: Y }), '', 'jen zápis');
fs.rmSync(dir, { recursive: true, force: true });
console.log('guard-footyear OK (© starý rok → poznámka, aktuální rok a rozsahy ne, skutečné stránky B/C 2025, E 2026)');
