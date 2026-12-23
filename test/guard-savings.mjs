// Úspory z rozboru logů 23. 12.: hledání přes celý disk a staré úvahy modelu.   node test/guard-savings.mjs
import assert from 'node:assert/strict';
import { wholeDisk } from '../src/guard/wholedisk.mjs';
import { trimReasoning } from '../src/guard/trim.mjs';
process.env.CZEK_WHOLEDISK = '1'; // i mimo Windows
for (const c of ['find / -name "lukasv-tech" -type d 2>/dev/null | head -5', 'find / -name "image.png" -not -path "*/node_modules/*"', 'find ~ -name x', 'cd a && find /c/Users/pepa -iname "*.db"', 'grep -rli "GOOGLE_API_KEY" ~ --include="*.md"', 'grep -rl "KEY" /c/Users/pepa /root 2>/dev/null', 'find "C:/" -name a'])
  assert.equal(wholeDisk(c), true, c);
for (const c of ['find . -name "*.rs"', 'find src test -name a', 'find ~ -maxdepth 2 -name x', 'find /c/Users/pepa/Documents/projekt -name a', 'grep -rn "x" src', 'grep "a" ~/.bashrc', 'ls ~', 'find /tmp/opencode -name a', 'rg foo', 'cat a | grep -r b .'])
  assert.equal(wholeDisk(c), false, c);
process.env.CZEK_WHOLEDISK = '0'; assert.equal(wholeDisk('find / -name a'), false);
const long = 'x'.repeat(1000), msgs = Array.from({ length: 12 }, (_, i) => ({ parts: [{ type: 'reasoning', text: long, ...(i === 1 ? { metadata: { anthropic: { signature: 'a' } } } : {}) }, { type: 'text', text: long }] }));
const r = trimReasoning(msgs); assert.equal(r.trimmed, 3); assert.equal(msgs[0].parts[0].text.length, 162); assert.equal(msgs[1].parts[0].text.length, 1000, 'podepsané beze změny'); assert.equal(msgs[4].parts[0].text.length, 1000); assert.equal(msgs[0].parts[1].text.length, 1000);
console.log('guard-savings OK');
