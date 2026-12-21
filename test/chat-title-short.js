const assert = require('node:assert/strict');
const {shortChatTitle:f,applyTitleDefaults:g}=require('../src/chatTitle');
assert.equal(f('Prosím, oprav zavírání plátna v aplikaci pro Windows'),'oprav zavírání plátna v aplikaci');
assert.equal(f('https://github.com/acme/rodinny-web'),'rodinny-web');
assert.equal(f('https://example.com/abc?secret=123 nový design Wishlistu'),'nový design Wishlistu');
assert.equal(f('Přepis DuckDuckGo do Rustu s nízkou RAM'),'Přepis DuckDuckGo do Rustu');
assert.ok([...f('ž'.repeat(100))].length<=32);
assert.equal(f('https://github.com/acme/example\nPoužij toto repo a přepiš DuckDuckGo v Rustu.'),'přepiš DuckDuckGo v Rustu');
assert.equal(f('https://github.com/acme/example\nUse this repo to redesign Wishlist.'),'redesign Wishlist');
assert.equal(f('https://github.com/acme/rodinny-web\nPoužij toto repo.'),'rodinny-web');
assert.equal(f('Použij toto repo a popiš změny.'),'Použij toto repo a popiš');
assert.equal(f('https://github.com/acme/examples\nPoužij toto repo jako předlohu.'),'Použij toto repo jako předlohu');
const c={agent:{title:{model:'mine'}}};g(c);assert.equal(c.agent.title.model,'mine');assert.match(c.agent.title.prompt,/2–5/);
const old=JSON.stringify(c);g(c);assert.equal(JSON.stringify(c),old);
for(const title of [{prompt:'custom'},{disable:true}]){const x={agent:{title}};g(x);assert.equal(x.agent.title,title);}
for (const [input, expected] of [
  ['Přechod z C na C++', 'Přechod z C na C++'],
  ['Oprav C# parser', 'Oprav C# parser'],
  ['Nastav F# překladač', 'Nastav F# překladač'],
  ['Test C++17 parser', 'Test C++17 parser'],
  ['Build C#12 parser', 'Build C#12 parser'],
  ['Srovnej C/C++ a C#', 'Srovnej C/C++ a C#'],
  ['Fix C++/CLI build', 'Fix C++/CLI build'],
  ['C++', 'C++'],
  ['Review C++, F#, C#.','Review C++ F# C#'],
  ['Oprav A++ parser', 'Oprav A parser'],
  ['Fix Thing# and Thing+ docs','Fix Thing and Thing docs'],
  ['https://example.org/C++?token=hidden Fix C# parser','Fix C# parser'],
  ['C++ C# F# Rust Go Python', 'C++ C# F# Rust Go'],
]) assert.equal(f(input), expected, input);
const unicodeTitle=f('𐐀'.repeat(29)+' C++ parser');
assert.equal(unicodeTitle,'𐐀'.repeat(29));assert.equal([...unicodeTitle].length,29);
console.log('short title checks passed');
