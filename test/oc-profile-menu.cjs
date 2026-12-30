'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const src=fs.readFileSync(require.resolve('../src/ocChats.js'),'utf8');
const start=src.indexOf('  const railClick ='),end=src.indexOf('  const dialog =',start);
assert.ok(start>=0&&end>start);
function fixture(){
 const listeners={},doc={activeElement:null,addEventListener:(type,fn)=>(listeners[type]??=[]).push(fn)};
 const calls=[];
 const emit=(kind,e)=>{for(const fn of listeners[kind]??[])fn(e);};
 function el(tag,attrs={},...children){
  const events={};
  return {tag,attrs,children,hidden:'hidden' in attrs,isConnected:true,
   setAttribute(k,v){this.attrs[k]=v;},getAttribute(k){return this.attrs[k];},
   addEventListener:(t,fn)=>(events[t]??=[]).push(fn),
   click(){for(const fn of events.click??[])fn({target:this});},
   key(key,props={}){const e={key,...props,preventDefault(){this.cancelled=true},stopPropagation(){this.stopped=true}};
    for(const fn of events.keydown??[])fn(e);
    if(!e.stopped)emit('keydown',e);
    return e;},
   append(x){children.push(x);},contains(x){return this===x||children.some(n=>n?.contains?.(x));},
   querySelector(q){return children.find(n=>n?.tag===q)||null;},
   querySelectorAll(q){return children.filter(n=>q==='button'?n?.tag==='button':n?.attrs?.role==='menuitem');},
   focus(){doc.activeElement=this;emit('focusin',{target:this});}};
 }
 const outside=el('outside'),destination=el('destination');
 const c={trees:null,tools:null,threads:{control:()=>el('div')},el,document:doc,window:{__czekOpenSettings:s=>{calls.push(s);destination.focus();}},
  T:{search:'Search',newChat:'New chat',profile:'Profile',settings:'Settings',keys:'Keys',sync:'Sync',help:'Help'},
  tx:s=>s,paintProfile(){}};
 vm.runInNewContext(src.slice(start,end)+';globalThis.buildProfile=build;',c);
 const build=()=>{const nav=el('nav');const root=c.buildProfile(nav);
  const foot=root.children.find(n=>n.attrs&&'data-czek-foot' in n.attrs);
  const [menu,profile,context]=foot.children;
  return {menu,profile,context,items:menu.children};};
 return {build,outside,destination,doc,calls,emit};
}
test('native trigger activation opens the menu and focuses its first action; Escape restores Profile',()=>{
 const x=fixture(),{menu,profile,items}=x.build();
 profile.focus();profile.click();
 assert.equal(menu.hidden,false);assert.equal(profile.getAttribute('aria-expanded'),'true');
 assert.equal(x.doc.activeElement,items[0]);assert.equal(items[0].getAttribute('tabindex'),'-1');
 const e=menu.key('Escape');
 assert.equal(e.cancelled,true);assert.equal(e.stopped,true);
 assert.equal(menu.hidden,true);assert.equal(x.doc.activeElement,profile);
 assert.equal(profile.getAttribute('aria-expanded'),'false');
});
test('arrows wrap, Home and End work, and Tab leaves without preventing native focus movement',()=>{
 const x=fixture(),{menu,profile,items}=x.build();
 profile.focus();profile.key('ArrowUp');assert.equal(x.doc.activeElement,items.at(-1));
 menu.key('ArrowDown');assert.equal(x.doc.activeElement,items[0]);
 menu.key('End');assert.equal(x.doc.activeElement,items.at(-1));
 menu.key('Home');assert.equal(x.doc.activeElement,items[0]);
 for(const shiftKey of [false,true]){
  const e=menu.key('Tab',{shiftKey});
  assert.equal(e.cancelled,undefined);assert.equal(menu.hidden,true);assert.equal(x.doc.activeElement,profile);
  profile.key('ArrowDown');assert.equal(x.doc.activeElement,items[0]);
 }
});
test('choosing Settings hands focus to its destination; outside focus or click is not stolen',()=>{
 const x=fixture(),{menu,profile,items}=x.build();
 profile.focus();profile.click();items[0].click();
 assert.deepEqual(x.calls,['general']);assert.equal(menu.hidden,true);assert.equal(x.doc.activeElement,x.destination);
 profile.focus();profile.click();x.outside.focus();
 assert.equal(menu.hidden,true);assert.equal(x.doc.activeElement,x.outside);
 profile.focus();profile.click();x.emit('pointerdown',{target:x.outside});
 assert.equal(menu.hidden,true);assert.notEqual(x.doc.activeElement,profile);
});
test('a second sidebar owns focus independently of the first',()=>{
 const x=fixture(),a=x.build(),b=x.build();
 a.profile.focus();a.profile.click();b.profile.focus();b.profile.click();
 assert.equal(a.menu.hidden,true);assert.equal(b.menu.hidden,false);
 b.menu.key('Escape');assert.equal(x.doc.activeElement,b.profile);
 assert.equal(x.doc.activeElement===a.profile,false);
});
