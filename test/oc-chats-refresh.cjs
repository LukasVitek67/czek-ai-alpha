'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const src=fs.readFileSync(require.resolve('../src/ocChats.js'),'utf8');
const threadList=require('../src/workbench/threads');
const start=src.indexOf('  const paintBusy ='),end=src.indexOf('  const setSide',start);
assert.ok(start>=0&&end>start);
function fixture(){
 let active,menuButton,menuOpen=false,busy=false;const document={get activeElement(){return active},hasFocus:()=>true};
 function el(tag,attrs={},...children){
  const node={tag,attrs,children,setAttribute(k,v){this.attrs[k]=v},getAttribute(k){return this.attrs[k]},hasAttribute(k){return Object.hasOwn(this.attrs,k)},append(x){children.push(x);x.parentElement=this},remove(){const siblings=this.parentElement.children;siblings.splice(siblings.indexOf(this),1)},addEventListener(){},focus(){active=this},contains(x){return this===x||children.some(c=>c?.contains?.(x))},querySelector(){if(tag==='new')return small;return null}};
  for(const child of children)if(child&&typeof child==="object")child.parentElement=node;
  return node;
 }
 const list=el('list'),add=el('new'),small=el('small');list.scrollTop=39;
 list.replaceChildren=(...nodes)=>{if(list.contains(active))active=null;list.children.splice(0,Infinity,...nodes)};
 const root={querySelector:q=>q==='[data-czek-list]'?list:add,querySelectorAll:()=>[]};
 const chat={id:'one',title:'One',directory:'project',time:{updated:Date.now()}};
 const chatMenu=el('menu',{},el('menuitem'));
 const c={pinned:new Set(),activity:new Map(),here:()=>({id:'one',dir:'project'}),document,showOlder:false,known:true,view:'chats',el,b64:s=>s,folder:s=>s,tx:s=>s,T:{},chats:[chat],isBusy:()=>busy,chatMenu,get menuButton(){return menuButton},closeChatMenu(){menuOpen=false;menuButton=null;if(chatMenu.contains(active))active=null}};
 c.threads=vm.runInNewContext('('+threadList.toString()+')',c)(c);
 vm.runInNewContext(src.slice(start,end)+';globalThis.testFill=fill;',c);
 const refresh=()=>c.testFill(root);refresh();
 const row=()=>list.children.find(n=>n.attrs?.['data-czek-chat-row']==='');
 return {refresh,row,chat,add,busy:v=>{busy=v},remove:()=>{c.chats=[]},get active(){return active},get menuOpen(){return menuOpen},openMenu(){menuOpen=true;menuButton=row().children[1];chatMenu.children[0].focus()},list};
}
test('keep keyboard focus on the same chat link across sidebar refresh',()=>{
 const x=fixture();x.row().children[0].focus();x.chat.title='Renamed';x.refresh();
 assert.equal(x.active,x.row().children[0]);assert.equal(x.list.scrollTop,39);
});
test('close the stale menu and focus the replacement options button',()=>{
 const x=fixture();x.openMenu();x.chat.title='Renamed';x.refresh();
 assert.equal(x.menuOpen,false);assert.equal(x.active,x.row().children[1]);
});

test('a newer time of a working chat keeps the row and its open menu',()=>{
 const x=fixture();x.openMenu();const row=x.row();x.chat.time.updated+=5000;x.refresh();
 assert.equal(x.row(),row);assert.equal(x.menuOpen,true);
});

test('if the focused chat no longer exists, focus returns to New Chat',()=>{
 const x=fixture();x.row().children[1].focus();x.remove();x.refresh();
 assert.equal(x.active,x.add);
});

test('background busy updates refresh only the indicator without replacing a chat row',()=>{
 const x=fixture();x.openMenu();const row=x.row(),active=x.active;
 x.busy(true);x.refresh();
 assert.equal(x.row(),row);assert.equal(x.menuOpen,true);assert.equal(x.active,active);
 assert.equal(row.children[0].children.filter(c=>c.hasAttribute('data-czek-busy')).length,1);
 x.refresh();assert.equal(row.children[0].children.length,2);
 x.busy(false);x.refresh();assert.equal(x.row(),row);assert.equal(row.children[0].children.length,1);
});
