// Úspory z rozboru logů 23. 12.: hledání přes celý disk a staré úvahy modelu.   node test/guard-savings.mjs
import assert from 'node:assert/strict';
import { wholeDisk } from '../src/guard/wholedisk.mjs';
import { trimCut, trimReasoning, trimToolOutputs } from '../src/guard/trim.mjs';
process.env.CZEK_WHOLEDISK = '1'; // i mimo Windows
for (const c of ['find / -name "lukasv-tech" -type d 2>/dev/null | head -5', 'find / -name "image.png" -not -path "*/node_modules/*"', 'find ~ -name x', 'cd a && find /c/Users/pepa -iname "*.db"', 'grep -rli "GOOGLE_API_KEY" ~ --include="*.md"', 'grep -rl "KEY" /c/Users/pepa /root 2>/dev/null', 'find "C:/" -name a'])
  assert.equal(wholeDisk(c), true, c);
for (const c of ['find . -name "*.rs"', 'find src test -name a', 'find ~ -maxdepth 2 -name x', 'find /c/Users/pepa/Documents/projekt -name a', 'grep -rn "x" src', 'grep "a" ~/.bashrc', 'ls ~', 'find /tmp/opencode -name a', 'rg foo', 'cat a | grep -r b .'])
  assert.equal(wholeDisk(c), false, c);
process.env.CZEK_WHOLEDISK = '0'; assert.equal(wholeDisk('find / -name a'), false);
const long = 'x'.repeat(2000), msgs = Array.from({ length: 12 }, (_, i) => ({ parts: [{ type: 'reasoning', text: long, ...(i === 1 ? { metadata: { anthropic: { signature: 'a' } } } : {}) }, { type: 'text', text: long }] }));
process.env.CZEK_TRIM_BATCH = '0'; const r = trimReasoning(msgs); delete process.env.CZEK_TRIM_BATCH; assert.equal(r.trimmed, 3); assert.equal(msgs[0].parts[0].text.length, 602); assert.equal(msgs[1].parts[0].text.length, 2000, 'podepsané beze změny'); assert.equal(msgs[4].parts[0].text.length, 2000); assert.equal(msgs[0].parts[1].text.length, 2000);
const kratka = [{ parts: [{ type: 'reasoning', text: 'x'.repeat(1100) }] }]; assert.equal(trimReasoning(kratka, { cut: 1 }).trimmed, 0, 'běžně dlouhá úvaha zůstane celá i ve staré části');

// Zkracování po dávkách: začátek dotazu se mezi kroky nemění (jinak poskytovatel vše za změnou zpracuje znovu)
const step = (i, n = 6000) => ({ info: { role: 'assistant' }, parts: [{ type: 'reasoning', text: 'r'.repeat(i % 4 ? 300 : 1900) }, { type: 'tool', tool: 'read', state: { status: 'completed', input: { filePath: 'f' + i }, output: `${i}:` + 'x'.repeat(n), time: {} } }] });
const user = { info: { role: 'user' }, parts: [{ type: 'text', text: 'úkol' }] }, all = [user, ...Array.from({ length: 60 }, (_, i) => step(i))];
const send = (n) => { const m = all.slice(0, n).map((x) => ({ info: x.info, parts: [...x.parts] })), cut = trimCut(m); trimToolOutputs(m, undefined, { cut }); trimReasoning(m, { cut }); return m.map((x) => JSON.stringify(x.parts)); };
let moved = 0, max = 0, prev = send(1);
for (let n = 2; n <= all.length; n++) { const now = send(n); if (prev.some((p, i) => p !== now[i])) moved++; max = Math.max(max, now.join('').length); prev = now; }
assert.ok(moved >= 3 && moved <= 8, `z 60 kroků se dřívější text změnil jen ${moved}×`);
process.env.CZEK_TRIM_BATCH = '0'; let slid = 0; prev = send(1); for (let n = 2; n <= all.length; n++) { const now = send(n); if (prev.some((p, i) => p !== now[i])) slid++; prev = now; } delete process.env.CZEK_TRIM_BATCH;
assert.ok(slid > 50, `klouzavé okno (staré chování) měnilo dřívější text ${slid}×`); assert.ok(max < 125000, `dotaz nepřeroste (${max})`);
assert.equal(trimCut(all.slice(0, 12)), 0, 'pod mezí se nezkracuje nic');
// deset souborů přečtených v jednom kroku: model je ještě neviděl → celé, i když jsou přes mez
const batch = { info: { role: 'assistant' }, parts: Array.from({ length: 10 }, (_, i) => step(i, 15000).parts[1]) }, b = [user, step(0), batch].map((x) => ({ info: x.info, parts: [...x.parts] }));
trimToolOutputs(b); assert.ok(b[2].parts.every((p, i) => p === batch.parts[i]), 'výstupy, které model ještě neviděl, zůstávají celé'); assert.notEqual(b[1].parts[1], step(0).parts[1]);
console.log(`guard-savings OK (dřívější text se změní ${moved}× z 60 kroků, dřív ${slid}×)`);
