// Zástupné komentáře místo kódu a „zbytek si doplňte“ (src/guard/lazy.mjs): co zachytit a co nechat být.
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { placeholderLines, omission, lazyEnding } from '../src/guard/lazy.mjs';

const hit = [
  ['a.js', '  // ... rest of the code'],
  ['a.js', '// ... rest of the code remains the same'],
  ['a.js', '// Rest of the component stays the same'],
  ['a.js', '// ...existing code...'],
  ['a.ts', '/* ... other methods ... */'],
  ['a.tsx', '{/* ... rest of your component */}'],
  ['a.js', 'function f() { // ... implementation of the rest\n}'.replace('implementation of the rest', 'rest of implementation')],
  ['a.js', '// existing code here'],
  ['a.js', '// Keep existing methods unchanged'],
  ['a.js', '// everything else stays the same'],
  ['a.css', '/* ... other styles ... */'],
  ['a.css', '/* Rest of the styles */'],
  ['index.html', '<!-- ... rest of the page ... -->'],
  ['index.html', '<!-- Rest of the content here -->'],
  ['index.html', '    <!-- ... existing sections ... -->'],
  ['a.py', '# ... rest of the code'],
  ['a.py', '    # existing code here'],
  ['a.js', '// zbytek kódu beze změny'],
  ['index.html', '<!-- ... zbytek stránky -->'],
  ['a.js', '// ... ostatní funkce'],
  ['a.rs', '// other routes...'],
];
const miss = [
  ['a.js', '// Return early so the rest of the code does not run'],
  ['a.js', '// the rest of the code runs only on Windows'],
  ['a.js', 'const rest = items.slice(1); // rest of the array'],
  ['a.js', 'const [first, ...rest] = list;'],
  ['a.js', 'return { ...existing, name };'],
  ['a.js', '// keep the same order as the server'],
  ['a.js', '// TODO: add validation'],
  ['a.js', '// Loading...'],
  ['a.js', "const msg = 'rest of the code';"],
  ['a.js', "fetch('https://example.com/rest/of/the/api')"],
  ['index.html', '<!-- Add more cards here -->'],
  ['index.html', '<p>Rest of the page…</p>'],
  ['a.py', '# your code here'],
  ['a.css', '#rest { color: red; }'],
  ['a.css', '#existing-code { display: none }'],
  ['a.js', '// Process the remaining items...'],
  ['a.js', '// other browsers need a polyfill'],
  ['README.md', '<!-- ... rest of the code -->'],
  ['notes.txt', '// ... rest of the code'],
];
for (const [f, s] of hit) assert.ok(placeholderLines(f, s).length, `má zachytit (${f}): ${s}`);
for (const [f, s] of miss) assert.deepStrictEqual(placeholderLines(f, s), [], `nemá zachytit (${f}): ${s}`);
console.log(`ok  zástupné komentáře: ${hit.length} zachyceno, ${miss.length} běžných řádků prošlo`);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-lazy-'));
try {
  const full = 'export function a() {\n  return 1;\n}\nexport function b() {\n  return 2;\n}\n';
  fs.writeFileSync(path.join(dir, 'x.js'), full);
  assert.ok(omission('write', { filePath: 'x.js', content: 'export function a() {\n  return 3;\n}\n// ... rest of the code\n' }, dir));
  assert.ok(omission('edit', { filePath: 'x.js', oldString: 'return 1;', newString: '// ... existing code ...\n  return 3;' }, dir));
  assert.ok(omission('multiedit', { filePath: 'x.js', edits: [{ oldString: 'a', newString: 'b' }, { oldString: 'return 2;', newString: '// rest of the function' }] }, dir));
  assert.strictEqual(omission('write', { filePath: 'x.js', content: full.replace('1', '3') }, dir), null);
  assert.strictEqual(omission('bash', { command: 'echo "// ... rest of the code"' }, dir), null);
  // co v souboru (nebo v nahrazovaném textu) už bylo, není nové vynechání
  fs.writeFileSync(path.join(dir, 'tpl.js'), 'function todo() {\n  // ... other methods\n}\n');
  assert.strictEqual(omission('write', { filePath: 'tpl.js', content: 'function todo() {\n  // ... other methods\n}\nconst x = 1;\n' }, dir), null);
  assert.strictEqual(omission('edit', { filePath: 'tpl.js', oldString: '// ... other methods\n}', newString: '// ... other methods\n  return 1;\n}' }, dir), null);
  console.log('ok  write/edit/multiedit: nově přidané vynechání zachyceno, existující komentář nevadí');
} finally { fs.rmSync(dir, { recursive: true, force: true }); }

const lazy = [
  'For brevity, I only created the home page.',
  'I created the header. You can add the remaining sections similarly.',
  'The other pages can be added in the same way.',
  'The validation is left as an exercise for you.',
  'Vytvořil jsem hlavní stránku. Ostatní stránky si můžete přidat podobně.',
  'Pro stručnost jsem udělal jen první funkci.',
  'Hotovo je menu, zbytek si doplňte.',
  'You can then implement the rest yourself.',
];
const fine = [
  'Done. All 5 pages are in the folder and the tests pass.',
  'You can add the remaining products in the admin panel.',
  'Hotovo, web je v index.html. Další produkty můžete přidat v adminu.',
  'Enjoy the rest of your day.',
  'I added a short summary.\n```js\n// for brevity\n```',
  'Should I skip the tests for brevity?',
  'The remaining 2 tests fail; I am fixing them now.',
];
for (const s of lazy) assert.ok(lazyEnding(s), 'má poznat odbytí: ' + s);
for (const s of fine) assert.strictEqual(lazyEnding(s), null, 'nemá hlásit: ' + s);
console.log(`ok  odbytá odpověď: ${lazy.length} poznáno, ${fine.length} běžných prošlo`);
console.log('guard-lazy OK');
