// Effort „Auto“ (src/guard/effort.cjs): co z běžně psaného zadání vyjde a že u Opus 5+ je vždy medium.   node test/auto-effort.js
'use strict';
const assert = require('assert'), { autoEffort, weigh, steady } = require('../src/guard/effort.cjs'), ALL = ['low', 'medium', 'high', 'xhigh', 'max'];
const cases = {
  low: ['ahoj', 'Díky!', 'přejmenuj funkci load na loadUser', 'oprav překlep v nadpisu', 'změň barvu tlačítka na modrou', 'přelož README do angličtiny', 'smaž ten zakomentovaný řádek', 'co dělá tahle funkce?', 'What does this file do?', 'fix the typo in the header', 'rename foo to bar', 'jaká verze Node je potřeba?', 'spusť testy', 'commitni to', 'thanks'],
  medium: ['udělej web pro kavárnu s nabídkou a kontaktem', 'přidej do formuláře pole pro telefon a ulož ho do databáze', 'napiš testy pro košík', 'add a dark mode toggle to the settings page', 'přidej na web sekci Kontakt a zdraž espresso na 59 Kč', 'vytvoř komponentu kalendáře', 'write a script that renames photos by date', 'udělej piškvorky', 'napoj formulář na API'],
  high: ['nefunguje přihlášení', 'proč to padá po kliknutí na uložit?', 'appka se zasekne, když otevřu velký soubor', 'find the root cause of the memory leak', 'the tests are flaky, find out why', 'refaktoruj celý modul plateb', 'navrhni architekturu pro víc nájemců', 'udělej bezpečnostní audit přihlášení', 'zrychli načítání seznamu', 'udělej kompletní e-shop s košíkem a platbou', 'rewrite the parser from scratch', 'oprav race condition ve frontě', 'uprav web:\n- hlavička\n- patička\n- menu\n- galerie\n- kontakt', 'popis '.repeat(300)],
  '': ['pokračuj', 'ok', 'Ano, udělej to', 'go ahead', 'jasně, dál', ''],
};
let n = 0; const bad = []; for (const [want, list] of Object.entries(cases)) for (const t of list) { n++; const got = weigh(t); if (got !== want) bad.push(`„${t.slice(0, 60)}“ → ${got || '-'}, čekám ${want || '-'}`); } assert.deepStrictEqual(bad, []);
const e = (text, name, o = {}) => autoEffort({ text, name, levels: ALL, ...o });
// Opus 5 a výš vždy medium, ať je úkol jakýkoli; starší Opus, Sonnet a GPT podle úkolu
for (const name of ['Opus 5.6 opus', 'Claude Opus 5.5 claude-opus-5-5', 'opus', 'Opus 6', 'Opus 5', 'Fable 5.2 fable']) for (const t of ['ahoj', 'nefunguje přihlášení', 'pokračuj', 'x'.repeat(3000)]) assert.strictEqual(e(t, name, { plan: true, before: 'high' }), 'medium', name + ': ' + t.slice(0, 20));
for (const name of ['Opus 4.8 opus', 'claude-opus-4-8', 'Sonnet 5.6 sonnet', 'GPT-6.3 Astra', 'Gemini Neon']) assert.deepStrictEqual([e('ahoj', name), e('udělej piškvorky', name), e('nefunguje přihlášení', name)], ['low', 'medium', 'high'], name);
assert.ok(!steady('Opus 4.8 claude-opus-4-8') && !steady('Sonnet 5.6'));
// pokračování drží minulou úroveň; plán přidá stupeň; nikdy nad high; model bez úrovní nic
assert.strictEqual(e('pokračuj', 'Sonnet 5.6', { before: 'high' }), 'high'); assert.strictEqual(e('pokračuj', 'Sonnet 5.6'), 'medium'); assert.strictEqual(e('udělej piškvorky', 'Sonnet 5.6', { plan: true }), 'high'); assert.strictEqual(e('ahoj', 'Sonnet 5.6', { plan: true }), 'medium');
assert.strictEqual(e('nefunguje to', 'x', { levels: ['low', 'medium'] }), 'medium'); assert.strictEqual(e('ahoj', 'x', { levels: ['high', 'max'] }), '', 'raději nic než zbytečně vysoko'); assert.strictEqual(e('nefunguje to', 'x', { levels: ['max'] }), ''); assert.strictEqual(e('ahoj', 'x', { levels: ['medium', 'high'] }), 'medium'); assert.strictEqual(e('ahoj', 'x', { levels: [] }), '');
console.log(`auto-effort OK (${n} zadání, Opus 5+ vždy medium)`);
