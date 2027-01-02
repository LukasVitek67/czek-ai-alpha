// Soubor, který si zadání jmenovitě přeje, na konci musí být (src/guard/outputs.mjs).   node test/guard-outputs.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { missingOutputs, missingText } from '../src/guard/outputs.mjs';
import { reviewDue, reviewText } from '../src/guard/review.mjs';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zd-out-')), W = (f) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), 'x'); }, M = (t) => missingOutputs(t, dir).map((m) => m.name); W('poznamky.md'); W('src/a.js'); W('hotovo/vysledek.csv');
for (const [t, want] of [['Udělej z poznamky.md prezentaci prezentace.pptx na 4 až 6 snímků.', ['prezentace.pptx']], ['Udělej z poznamky.md hezký dokument ve Wordu referat.docx s nadpisy a tabulkou.', ['referat.docx']], ['Create report.pdf from data.csv', ['report.pdf']], ['Ulož to jako "můj výstup.json", ale ne moc dlouhé', []], ['Vytvoř index.html a style.css.', ['index.html', 'style.css']], ['Napiš skript tools/export.py, který čte z vstup.csv a zapíše vystup.csv', ['tools/export.py', 'vystup.csv']], ['Ulož výsledek do vysledek.csv', []], ['Vytvoř src/A.js', []],
  ['Smaž stary.js a udělej pořádek', []], ['Přejmenuj a.js na b.js', []], ['Oprav chybu v server.js', []], ['Co dělá utils.py?', []], ['Udělej web v Node.js s Vue.js', []], ['Uprav styl podle navrh.pdf a vytvoř web', []], ['Vytvoř appku, bez package.json', []], ['make it work like demo.html', []], ['Udělej test pro src/a.js', []], ['Udělej web jako https://example.com/index.html', []]]) assert.deepEqual(M(t), want, t);
// ---- soubor stejného druhu pod jiným jménem se nabídne k přejmenování, starší ne
const t0 = Date.now() - 1000; W('presentation.pptx'); W('stary.pptx'); fs.utimesSync(path.join(dir, 'stary.pptx'), 1, 1); const l = missingOutputs('Udělej prezentaci prezentace.pptx', dir, { since: t0 }); assert.deepEqual(l, [{ name: 'prezentace.pptx', like: 'presentation.pptx' }]); assert.match(missingText(l, 'P'), /names `prezentace\.pptx`, and there is no such file.*You made `presentation\.pptx` \(if that is it, rename it to `prezentace\.pptx`\)/);
assert.ok(reviewDue({ action: true, missing: l }) && !reviewDue({ action: true, missing: l, named: true }) && !reviewDue({ action: true, missing: [] }) && !reviewDue({ action: false, missing: l }), 'jednou a jen u úkolu'); assert.match(reviewText({ request: 'Udělej prezentaci prezentace.pptx', missing: l, test: { state: 'fail', what: 'x' } }), /no such file[^]*"""\nUdělej prezentaci/);
process.env.CZEK_OUTPUTS = '0'; assert.deepEqual(M('Vytvoř x.html'), []); fs.rmSync(dir, { recursive: true, force: true }); console.log('guard-outputs OK');
