// Load the shipped Settings navigation and Craft renderer without a browser bridge or network.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const tr = require('../src/i18n');
const src = p => fs.readFileSync(path.join(__dirname, '../src/renderer', p), 'utf8');
const html = src('index.html'), app = src('app.js');
assert.match(html, /<button data-page="craft"/, 'Craft must be reachable from the real Settings menu');
assert.match(html, /<div class="page" data-page="craft" hidden>/);
assert.match(html, /<script src="craftAnything.js"><\/script>/);
assert.match(html, /id="craftReport"[^>]+type="file"[^>]+accept="\.md"/);
for (const id of ['craftPreview', 'craftBrief']) assert.match(html, new RegExp('<textarea id="'+id+'"[^>]+readonly'));
const pages = app.match(/const PAGES = \[[^\]]+\];/)[0];
const show = app.slice(app.indexOf('function showPage('), app.indexOf('function openSettings('));
const nav = {dataset:{page:'craft'},classList:{toggle(){}}}, card = {dataset:{page:'craft'},hidden:true};
vm.runInNewContext(pages+'\nlet setPage, diagTimer, wizAlone = false; '+show+'\n document.querySelectorAll("#setNav button")[0].onclick();',{
  document:{querySelectorAll:s=>s==='#setNav button'?[nav]:[card]}, $:()=>({classList:{toggle(){}}}), resetLocalQwenCard(){}, clearInterval(){}, t:k=>tr.t(k) });
assert.equal(card.hidden, false, 'click opens Craft rather than a fallback page');
class Field {
  constructor(){this.value='';this.checked=false;this.disabled=false;this.children=[];this.files=[];this.textContent='';}
  addEventListener(key,fn){this['on'+key]=fn;}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;}
  select(){this.selected=this.value;}
  focus(){this.focused=true;}
}
const ids=Object.fromEntries([...html.matchAll(/id="(craft\w+)"/g)].map(m=>[m[1],new Field()]));
const document={getElementById:id=>{assert.ok(ids[id],id);return ids[id];},createElement:()=>new Field()};
const lang='cs'; tr.setLang(lang);
const fatal=()=>{throw Error('unexpected external operation');};
vm.runInNewContext(src('craftAnything.js'),{document,I18N:tr,TextDecoder,fetch:fatal,window:{api:new Proxy({},{get:fatal})}});
const E=id=>ids['craft'+id], val=(id,value)=>{E(id).value=value; E(id).oninput();};
const check=(id,v)=>{E(id).checked=v;E(id).onchange();};
const bytes=s=>new TextEncoder().encode(s);
const file=(name,b,opts={})=>({name,size:b.byteLength,arrayBuffer:async()=>b.buffer,...opts});
const pick=async f=>{E('Report').files=f?[f]:[];return E('Report').onchange();};
(async()=>{
  const raw='## ArtCraft report\nNeveřejný obsah 🧪\n<img src=x> [link](https://example.invalid)';
  await pick(file('export.MD',bytes(raw)));
  assert.equal(E('Preview').value,raw);
  assert.equal(E('Notes').value,'');
  assert.equal(E('Brief').value,'');
  // Invalid and stale imports cannot keep or overwrite the preview or leak into the brief.
  let read=false;
  await pick(file('x.txt',bytes('x'),{arrayBuffer(){read=true;}})); assert.equal(read,false); assert.equal(E('Preview').value,'');
  await pick(file('huge.md',bytes(''),{size:131073,arrayBuffer(){read=true;}}));assert.equal(read,false);
  await pick(file('bad.md',Uint8Array.of(0xff))); assert.equal(E('Preview').value,''); assert.ok(E('ReportState').textContent);
  let resolveSlow;const slow=pick(file('first.md',bytes('first'),{arrayBuffer:()=>new Promise(r=>{resolveSlow=r;})}));
  await pick(file('second.md',bytes(raw)));resolveSlow(bytes('first').buffer);await slow;assert.equal(E('Preview').value,raw);
  val('Goal','Školní rozvrh');val('Notes','Veřejně viditelný stav řádku '.repeat(11));val('Checks','Přepnu filtr\nZůstane aktivní poslední den');
  E('Build').onclick();assert.equal(E('Brief').value,'','authorization is required');
  check('Allowed',true); E('Build').onclick();
  const out=E('Brief').value;
  assert.ok(out.length>200);assert.ok(out.includes('Školní rozvrh'));assert.ok(out.includes('- [ ] Zůstane aktivní poslední den'));
  assert.ok(!out.includes('Neveřejný')&&!out.includes('example.invalid'));
  const box=E('List').children[0].children[0];box.checked=true;box.onchange();
  assert.ok(E('Brief').value.includes('- [x] Přepnu filtr'));assert.ok(E('Brief').value.includes('- [ ] Zůstane'));
  E('Select').onclick();assert.equal(E('Brief').selected,E('Brief').value);
  // A new report changes the authorization scope, even before its read settles.
  let failB;
  const pendingB=pick(file('B.md',bytes('B'),{arrayBuffer:()=>new Promise((_,reject)=>{failB=reject;})}));
  const assertNewScope=()=>{
    assert.equal(E('Allowed').checked,false);
    assert.equal(E('Brief').value,'');
    assert.equal(E('List').children.length,0);
    assert.equal(E('Select').disabled,true);
    E('Brief').selected='untouched'; E('Select').onclick();assert.equal(E('Brief').selected,'untouched');
    E('Build').onclick();assert.equal(E('Brief').value,'');
    assert.equal(E('Goal').value,'Školní rozvrh');
    assert.ok(E('Notes').value.startsWith('Veřejně'));
    assert.equal(E('Checks').value,'Přepnu filtr\nZůstane aktivní poslední den');
  };
  assertNewScope();
  failB(new Error('simulated file read failure'));await pendingB;assertNewScope();
  check('Allowed',true); E('Build').onclick();assert.ok(E('Brief').value.includes('- [ ] Přepnu filtr'));
  await pick(file('C.md',bytes('Nová předloha')));assertNewScope();
  check('Allowed',true); E('Build').onclick();assert.ok(E('Brief').value.includes('Zůstane aktivní poslední den'));
  val('Notes','Jiná vlastní poznámka');assert.equal(E('Brief').value,'');assert.equal(E('List').children.length,0);
  val('Checks','  ');E('Build').onclick();assert.equal(E('Brief').value,'');
  val('Checks','Kontrola');E('Build').onclick();assert.ok(E('Brief').value.includes('Jiná vlastní'));
  E('Clear').onclick();assert.equal(E('Brief').value,'');assert.equal(E('Preview').value,'');assert.equal(E('Goal').value,'');assert.equal(E('Allowed').checked,false);
  tr.setLang('en'); val('Goal','My board');val('Notes','Two lanes');val('Checks','Move card');check('Allowed',true);E('Build').onclick();
  assert.ok(E('Brief').value.includes(tr.t('craft.goal')));assert.ok(E('Brief').value.includes('- [ ] Move card'));
  console.log('Craft Settings: real navigation, import/validation/races, isolated brief, manual checks, CS/EN, select and reset OK');
})().catch(err=>{console.error(err);process.exitCode=1;});
