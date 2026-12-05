// F9 (5. 12.): neplatné volání nástroje odmítnuté providerelem (invalid_request_error „Tool call
// validation failed … did not match schema …“ / „not in request.tools“) → chyba na assistant zprávě
// (tokeny 0/0, finish null) a relace po idle zůstane stát (záběry: docs/research/loop-czek-perf-qwen4/
// results/derail-probe-2026-12-05T0543.json, …T0551.json). Guard po idle pošle výzvu zopakovat volání
// správně; stejná chyba jako událost session.error (cesta InvalidRequest bez zápisu do zprávy) také.
// Limity: deduplikace 2 s (OpenCode posílá víc idle událostí na tentýž stav chyby, IT 15/16),
// generické 2×/10 min + vlastní 2×/hod na relaci (smyčka neskončí nikdy). Bez OpenCode, ~10 s.
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CzekGuard } from '../src/guard/index.mjs';

const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'zd-gtoolval-')));
const log = path.join(dir, 'guard.jsonl');
process.env.CZEK_GUARD_LOG = log;
const prompts = [];
const h = await CzekGuard({ client: { session: { promptAsync: async (req) => { prompts.push(req); return {}; } } } }, { search: false, look: false, presets: false });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// přesný tvar chyby ze živého probe (data.message je JSON string s OpenAI-shaped chybou)
const F9 = (msg) => ({ name: 'UnknownError', data: { message: JSON.stringify({ message: msg, type: 'invalid_request_error', code: 'bad_request' }) } });
const upd = (sessionID, info) => h.event({ event: { type: 'message.updated', properties: { info: { role: 'assistant', sessionID, ...info } } } });
const idle = (sessionID) => h.event({ event: { type: 'session.status', properties: { sessionID, status: { type: 'idle' } } } });
const errEv = (sessionID, error) => h.event({ event: { type: 'session.error', properties: { sessionID, error } } });
const part = (sessionID, messageID, text) => h.event({ event: { type: 'message.part.updated', properties: { part: { sessionID, messageID, id: 'p1', type: 'text', text } } } });
const MODEL = { providerID: 'opencode-omniroute', modelID: 'auto/coding' };

// 1) chyba na assistant zprávě (tvar ze 6. 12. probe) + idle → guard pokračuje výzvou k opakování
await upd('s1', { id: 'm1', ...MODEL, mode: 'build', finish: null, error: F9("Tool call validation failed: tool call validation failed: parameters for tool read did not match schema: errors: [missing properties: 'filePath']") });
await idle('s1');
await sleep(2500); // > dedupликаčního okna 2 s, ať další scénář pokračuje
assert.strictEqual(prompts.length, 1, 'po chybě validace nástrojů guard pokračuje');
assert.match(prompts[0].body.parts[0].text, /validation|Make the call again correctly/i);
assert.deepStrictEqual(prompts[0].body.model, MODEL, 'pokračuje stejným modelem');
assert.strictEqual(prompts[0].body.agent, 'build', 'pokračuje se stejným agentem');

// 2) druhé selhání do 10 min → pokračuje znovu (generický strop 2×/10 min)
await upd('s1', { id: 'm2', ...MODEL, mode: 'build', finish: null, error: F9("Tool call validation failed: attempted to call tool 'edit' which was not in request.tools") });
await idle('s1');
await sleep(2500);
assert.strictEqual(prompts.length, 2, '2. pokračování do 10 min projde');

// 3) třetí selhání → přeskočeno (ochrana against smyčkou)
await upd('s1', { id: 'm3', ...MODEL, mode: 'build', finish: null, error: F9('Tool call validation failed: parameters for tool read did not match schema') });
await idle('s1');
await sleep(2500);
assert.strictEqual(prompts.length, 2, '3. pokračování do 10 min guard přeskočí');

// 4) chyba jen jako událost session.error (InvalidRequest cesta bez zápisu do zprávy) → také pokračuje
await upd('s2', { id: 'm1', ...MODEL, mode: 'build', finish: 'stop' });
errEv('s2', F9('Tool call validation failed: parameters for tool write did not match schema: errors: [missing properties: "content"]'));
await idle('s2');
await sleep(2500);
assert.strictEqual(prompts.length, 3, 'cesta session.error s validací nástrojů také pokračuje');

// 5) IT 16: OpenCode předložil message.updated vícekrát a poslalo víc idle událostí na tentýž
// stav chyby (baseline: 2× do 5–6 ms) → druhé idle do 2 s NESMÍ pokračovat znovu (deduplikace)
await upd('s5', { id: 'm1', ...MODEL, mode: 'build', finish: null, error: F9('Tool call validation failed: parameters for tool read did not match schema') });
await idle('s5');
await upd('s5', { id: 'm1', ...MODEL, mode: 'build', finish: null, error: F9('Tool call validation failed: parameters for tool read did not match schema') }); // předložení téže zprávy
await idle('s5');
await sleep(400);
assert.strictEqual(prompts.length, 4, 'duplicitní idlová událost do 2 s nepokračuje znovu');

// 6) obyčejná odpověď bez chyby a zastavení uživatelem nejsou validace → žádné pokračování
await upd('s3', { id: 'm1', ...MODEL, mode: 'build', finish: 'stop' });
await idle('s3');
await upd('s4', { id: 'm1', ...MODEL, mode: 'build', finish: null, error: { name: 'MessageAbortedError' } });
await idle('s4');
await sleep(400);
assert.strictEqual(prompts.length, 4, 'normální dokončení a abort není chyba validace nástrojů');

// 8) IT 17 (nález IT 16 / běh 0715): OpenCode zpracuje zprávu, kterou guard sám odeslal (TOOLVAL_TEXT
// s „Make the call again…") → chat.message na ni NESMÍ přepsat askOf. Bez opravy TOOLVAL_TEXT nastavil
// askOf.action=true a odpověď modelu „Hotovo…" po pokračování spustila falešnou větev promised
// (3. request providera). Po opravě guardové zprávy askOf zůstane prázdný → žádné promised.
await upd('s6', { id: 'm1', ...MODEL, mode: 'build', finish: null, error: F9('Tool call validation failed: parameters for tool read did not match schema') });
await idle('s6');
await sleep(400);
assert.strictEqual(prompts.length, 5, 's6: guard pokračuje po chybě validace');
await h['chat.message']({ sessionID: 's6' }, { parts: [{ type: 'text', text: prompts[4].body.parts[0].text }] });
await upd('s6', { id: 'm2', ...MODEL, mode: 'build', finish: 'stop' });
await part('s6', 'm2', 'Hotovo, soubor a.txt obsahuje hello.');
await idle('s6');
await sleep(400);
assert.strictEqual(prompts.length, 5, 'zpráva guardu nenastaví askOf → odpověď „Hotovo…" bez falešného promised');

// 9) pozitivní kontrola: oprava nesmí vypnout větev promised pro skutečné zadání uživatele
await h['chat.message']({ sessionID: 's7' }, { parts: [{ type: 'text', text: 'udělej mi web' }] });
await upd('s7', { id: 'm1', ...MODEL, mode: 'build', finish: 'stop' });
await part('s7', 'm1', 'Hotovo, web je hotový.');
await idle('s7');
await sleep(400);
assert.strictEqual(prompts.length, 6, 'zadání uživatele + „hotovo" bez nástroje → promised pokračuje (funkce zůstává)');

// 7) log: continue s why=toolval + záznamy o přeskočení (generický strop i deduplikace)
const lines = fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const conts = lines.filter((l) => l.kind === 'continue' && l.why === 'toolval');
assert.strictEqual(conts.length, 5, 'pět pokračování po chybě validace zalogováno');
// IT 17: jediné promised musí být to ze scénáře 9 (skutečné zadání uživatele), ne z guardovy zprávy
const promised = lines.filter((l) => l.kind === 'continue' && l.why === 'promised');
assert.strictEqual(promised.length, 1, 'promised zalogováno jen u zadání uživatele (scénář 9)');
const skips = lines.filter((l) => l.kind === 'continue-skip' && l.why === 'toolval');
assert.ok(skips.some((l) => /2× za 10 min/.test(String(l.msg || ''))), 'přeskočení generickým stropem zalogováno');
assert.ok(skips.some((l) => /duplicitní idlová událost/.test(String(l.msg || ''))), 'deduplikace zalogována');

fs.rmSync(dir, { recursive: true, force: true });
console.log('guard-toolval OK (' + prompts.length + ' pokračování, ' + conts.length + ' zalogováno)');