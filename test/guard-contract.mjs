// Názvy z domluveného dokumentu proti kódu (src/guard/contract.mjs): co chybí, co se nesmí hlásit.
//   node test/guard-contract.mjs
import assert from 'node:assert'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { namedDocs, askedSections, namesIn, contractGaps, contractText } from '../src/guard/contract.mjs';
import { specFiles } from '../src/guard/review.mjs'; import { isInternalPrompt } from '../src/guard/task-kind.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-contract-')); fs.cpSync(path.join(here, 'fixtures/kurty'), dir, { recursive: true });
const plan = fs.readFileSync(path.join(dir, 'docs/PLAN.md'), 'utf8'), Z2 = 'trenér chce každé úterý v 18 na 10 týdnů. přidej opakování jak je v docs/PLAN.md', Z4 = 'udělej i to storno a měsíční přehled z plánu';
try {
  assert.deepStrictEqual(namedDocs(Z4, dir), ['docs/PLAN.md']); assert.deepStrictEqual(specFiles(Z4, dir), ['docs/PLAN.md']); assert.deepStrictEqual(specFiles(Z2, dir), ['docs/PLAN.md']);
  for (const t of ['oprav to prosím', 'změň barvu nadpisu', 'planeta v hlavičce je křivá', 'klientka si stěžuje že jí to pustilo na kurt']) assert.deepStrictEqual(namedDocs(t, dir), [], t);
  assert.deepStrictEqual(askedSections(plan, Z2).map((s) => s.head), ['Opakované rezervace']); assert.deepStrictEqual(askedSections(plan, Z4).map((s) => s.head), ['Storno poplatek', 'Měsíční přehled']);
  assert.deepStrictEqual(namesIn('`GET /api/prehled?mesic=2027-02` → `{ "mesic": "x", "trzba": 1 }` a **ne** `Nějaká věta`'), { keys: ['mesic', 'trzba'], paths: ['/api/prehled'] });
  // nic hotového: chybí všechno; po vzorovém řešení nic
  assert.deepStrictEqual(contractGaps(Z4, dir, ['docs/PLAN.md']), [{ doc: 'docs/PLAN.md', section: 'Storno poplatek', names: ['storno'] }, { doc: 'docs/PLAN.md', section: 'Měsíční přehled', names: ['/api/prehled', 'mesic', 'rezervaci', 'trzba'] }]);
  fs.cpSync(path.join(here, 'fixtures/kurty-hidden/vzor'), dir, { recursive: true }); assert.deepStrictEqual(contractGaps(Z4, dir, ['docs/PLAN.md']), []); assert.deepStrictEqual(contractGaps(Z2, dir, ['docs/PLAN.md']), []);
  // skutečná chyba modelu: rezervace místo rezervaci, i když je slovo v komentáři, ve větě a v testu
  const f = path.join(dir, 'src/rezervace.js'); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('rezervaci: aktivni.length', 'rezervace: aktivni.length') + "\n// vrátí rezervaci, když je\nconst VETA = 'Zrušte rezervaci včas.';\n"); fs.writeFileSync(path.join(dir, 'test/prehled.test.js'), "const x = { rezervaci: 1 };\n");
  const gaps = contractGaps(Z4, dir, ['docs/PLAN.md']); assert.deepStrictEqual(gaps, [{ doc: 'docs/PLAN.md', section: 'Měsíční přehled', names: ['rezervaci'] }]);
  const text = contractText(gaps, Z4); assert.match(text, /`rezervaci`/); assert.ok(text.includes(Z4)); assert.ok(isInternalPrompt(text), 'výzva se nesmí brát jako zadání uživatele');
  assert.deepStrictEqual(contractGaps(Z4, dir, []), []); assert.deepStrictEqual(contractGaps(Z4, dir, ['docs/NENI.md']), []);
  console.log('guard-contract OK');
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
