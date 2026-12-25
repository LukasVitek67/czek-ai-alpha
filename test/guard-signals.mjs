// Text → signál (src/guard/user-signals.mjs) a zadání po zkrácení historie (src/guard/keep-request.mjs).
// Příklady jsou doslova ze skutečných chatů 24. 11.–23. 12. 2026.   node test/guard-signals.mjs
import assert from 'node:assert';
import { asksToStart, repeatedComplaint, complaintNote, START_TEXT } from '../src/guard/user-signals.mjs';
import { keepRequest, continueIndex, lastRequest, putBack } from '../src/guard/keep-request.mjs';
import { isInternalPrompt } from '../src/guard/task-kind.mjs';
import { isContinuation } from '../src/guard/acceptance.mjs';
import { createRequire } from 'node:module';
const localSummary = createRequire(import.meta.url)('../src/localSummary.js');

// 1) ptá se, jestli smí začít
for (const t of [
  'Začínám úpravou `styles.css` pro Chrome vzhled. Máš k tomu nějakou konkrétní poznámku, nebo jedu?',
  '3.  **UX/Nastavení:** Přidám menu do `.toolbar-end` u avatara.\n\nSouhlasíš s tímto pořadím?',
  'Potvrď: mám to rovnou implementovat v tomto repu, nebo vytvořit samostatný GitHub repo pro extension?',
  'I can add basic animations/carousels. Want me to attempt a simplified interactive version?',
  'Plán je hotový. Můžu začít?', 'Mám tedy pokračovat?', 'Chceš, abych to rovnou udělal?', 'Here is the plan. Shall I proceed?', 'Should I go ahead and implement this?', 'Does this plan look good?',
]) assert.ok(asksToStart(t), 'má poznat: ' + t);
for (const t of [
  'Jakou barvu má mít tlačítko?', 'hi — what next?', 'Co konkrétně mám udělat?', 'Ano — pomůžu s Blenderem. Co přesně chceš?',
  'Chceš něco upravit (barvy, přidat animace, další ukázky)?', // hotová práce, nabídka navíc
  'Hotovo. Souhlasíš s tím, že smažu složku data?', 'Should I delete the old database and start over?', 'Mám to rovnou zveřejnit?', 'Do you want me to apply this and force push to main?',
  'I suggest we revert the changes. Do you want me to proceed with reverting?', 'Můžu začít? Ne, začínám.', 'Hotovo, web běží.', '', null,
]) assert.ok(!asksToStart(t), 'nemá poznat: ' + t);
assert.ok(isInternalPrompt(START_TEXT), 'výzva guardu není zadání uživatele');

// 2) stále to nejde
for (const t of [
  'záložky stále nejdou přesouvat, plus na novou záložku chci vedle té uplně vpravo', 'stále tam není google search engine', 'still cant move tabs, also the "engine" is not duckduckgo',
  'still doesnt look like what i want, this isnt like the other search engines', "wtf dont you understand?!??!??! USE THE OFFICIAL GOOGLE SEARCH ENGINE", 'stale nefunguje tlacitko vstoupit, nic se proste nestane',
  'hra stale nefunguje', 'skoro, ale stale to neni 1:1', 'the selected projects still dont work like i just told you', 'search engine vubec nevypada jak má', 'pořád to padá', 'Zase je to rozbité', 'look at it, its not fixed at all', 'nic se nezměnilo',
]) assert.ok(repeatedComplaint(t), 'stížnost: ' + t);
for (const t of [
  'udělej mi jednoduchý web pro kavárnu', 'přidej tmavý režim', 'path to the .exe', 'super, funguje to', 'pokračuj', 'oprav chybu v kalkulačce', 'write a stillness poem', 'jaký je rozdíl mezi let a const?',
  'přidej hru, kde stále běží čas', 'tak ale pracuj!!!', '',
]) assert.ok(!repeatedComplaint(t), 'není stížnost: ' + t);
const note = complaintNote({ claim: 'Drag & Drop funguje přetažením myši.', earlier: ['záložky nejdou přesouvat'], look: true });
assert.match(note, /Drag & Drop funguje/); assert.match(note, /"záložky nejdou přesouvat"/); assert.match(note, /`look`/); assert.ok(!/`browser`/.test(note));

// 3) po zkrácení historie: poslední zpráva i s obrázky zpět
const S = 'ses_1', CONT = 'Continue if you have next steps, or stop and ask for clarification if you are unsure how to proceed.';
const user = (id, text, extra = []) => ({ info: { id, role: 'user', sessionID: S }, parts: [{ id: id + 'p', type: 'text', text }, ...extra] });
const img = (n) => ({ id: 'prt_f' + n, type: 'file', mime: 'image/png', filename: 'image.png', url: 'data:image/png;base64,AAA' + n });
const cont = (id) => ({ info: { id, role: 'user', sessionID: S }, parts: [{ id: id + 'p', type: 'text', synthetic: true, text: CONT }] });
const ans = (id, text, summary) => ({ info: { id, role: 'assistant', sessionID: S, summary }, parts: [{ type: 'text', text }] });
const comp = (id) => ({ info: { id, role: 'user', sessionID: S }, parts: [{ type: 'compaction', auto: true }] });
const text = 'search engine vubec nevypada jak má, dávám ti fotku jak ted vypada a jak ma ted vypadat';
const all = () => [user('u1', 'udělej prohlížeč v Rustu'), ans('a1', 'hotovo'), user('u2', text, [img(1), img(2), { id: 'x', type: 'file', mime: 'text/plain', url: 'file:///a.txt' }]), comp('c1'), ans('s1', '## Objective', true), cont('k1')];
let asked = 0;
const keep = keepRequest(async () => { asked++; return all(); }, { isInternal: isInternalPrompt, isContinuation });
const step = () => [comp('c1'), ans('s1', '## Objective', true), cont('k1')];
let m = step();
assert.deepStrictEqual(await keep(m), { sessionID: S, chars: text.length, files: 2 });
assert.ok(m[2].parts[0].text.includes(text), 'zadání doslova'); assert.ok(!/stop and ask for clarification/.test(m[2].parts[0].text));
assert.deepStrictEqual(m[2].parts.filter((p) => p.type === 'file').map((p) => [p.url, p.messageID]), [[img(1).url, 'k1'], [img(2).url, 'k1']]);
const once = JSON.stringify(m);
m = step(); assert.strictEqual(await keep(m), null); assert.strictEqual(JSON.stringify(m), once, 'každý další krok stejný'); assert.strictEqual(asked, 1, 'historie se čte jen jednou');
assert.strictEqual(continueIndex([user('u1', 'ahoj')]), -1);
// zpráva zůstala ve zkrácené historii celá → nic nepřidávat
m = [comp('c1'), ans('s1', '…', true), all()[2], cont('k1')];
assert.strictEqual(await keep(m), null); assert.ok(m[3].parts[0].text === CONT && m[3].parts.length === 1);
// „pokračuj“ a výzvy guardu nejsou zadání
const h = [user('u1', 'udělej prohlížeč v Rustu', [img(3)]), ans('a1', 'x'), user('u2', 'pokračuj'), ans('a2', 'y'), user('g', START_TEXT), comp('c1'), ans('s1', '', true), cont('k1')];
const r = lastRequest(h, 'k1', { isInternal: isInternalPrompt, isContinuation });
assert.deepStrictEqual([r.id, r.nudge, r.files.length], ['u1', 'pokračuj', 1]);
m = step(); assert.ok(putBack(m, 2, r)); assert.match(m[2].parts[0].text, /they only wrote: "pokračuj"/);
const noted = lastRequest([user('u1', 'hra stále nefunguje', [{ type: 'text', synthetic: true, text: `\n\n<system-reminder>\n${note}\n</system-reminder>` }]), cont('k1')], 'k1');
assert.strictEqual(noted.text, 'hra stále nefunguje'); m = step(); putBack(m, 2, noted); assert.match(m[2].parts[0].text, /previous attempt did not fix this/);
// dlouhé zadání se zkrátí uprostřed; historie nedostupná → nic se nerozbije a zkusí se příště
m = step(); putBack(m, 2, { id: 'u9', text: 'A' + 'x'.repeat(20000) + 'Z', files: [], nudge: '' }); assert.ok(m[2].parts[0].text.length < 6700 && /A/.test(m[2].parts[0].text) && /xZ$/.test(m[2].parts[0].text));
assert.ok(!/word for word/.test(m[2].parts[0].text) && /middle left out/.test(m[2].parts[0].text), 'oříznuté zadání se nevydává za doslovné');
const off = keepRequest(async () => null, {}); m = step(); assert.strictEqual(await off(m), null); assert.strictEqual(m[2].parts[0].text, CONT);
// místní shrnutí vrácené zadání nepovažuje za novou zprávu a skrytou poznámku ke stížnosti nezapíše
const sum = localSummary.summarize([{ role: 'system', content: '' }, { role: 'user', content: `Here is the conversation so far:\n\n<conversation>\n[User]: hra stále nefunguje\n\n<system-reminder>\n${note}\n</system-reminder>\n\n[Assistant]: Let me run it.\n\n[User]: Continue if you have next steps: the earlier conversation was shortened\n</conversation>` }]);
assert.match(sum, /Latest user request: "hra stále nefunguje"/); assert.ok(!/czek-ai: the user says/.test(sum) && !/was shortened/.test(sum), sum);
console.log('guard-signals OK');
