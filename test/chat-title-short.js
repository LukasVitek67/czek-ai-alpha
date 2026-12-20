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
console.log('short title checks passed');
