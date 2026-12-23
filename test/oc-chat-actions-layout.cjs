'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const src=fs.readFileSync(require.resolve('../src/ocChats.js'),'utf8');
const start=src.indexOf('  const chatMenu ='),end=src.indexOf('  const actionStatus =',start);
assert.ok(start>=0&&end>start);
function fixture(){
 const docEvents={},winEvents={},calls=[];
 const doc={activeElement:null,body:{append(){}},addEventListener:(k,fn)=>docEvents[k]=fn};
 const rect=(top,bottom)=>({top,bottom,left:10,right:100,width:90,height:bottom-top});
 let y=40,connected=true;
 const items=[{},{}],attrs={};
 const el=()=>({
  get hidden(){return this.closed;},set hidden(v){this.closed=v;if(v&&this.contains(doc.activeElement))doc.activeElement=null;},
  contains:t=>items.includes(t),setAttribute(){},addEventListener(){},querySelectorAll:()=>items
 });
 const root={querySelector:q=>q==='[data-czek-new]'?add:null};
 const owner={contains:t=>t===trigger,getBoundingClientRect:()=>rect(10,300)};
 const add={focus(o){doc.activeElement=this;calls.push(['new',o?.preventScroll]);},getBoundingClientRect:()=>rect(5,25)};
 const trigger={
  setAttribute:(k,v)=>attrs[k]=v,contains:t=>t===trigger,get isConnected(){return connected;},
  closest:q=>q==='[data-czek-list]'?owner:root,
  getBoundingClientRect:()=>rect(y,y+24),focus(o){doc.activeElement=this;calls.push(['row',o?.preventScroll]);}
 };
 const outside={};
 const c={el,document:doc,window:{addEventListener:(k,fn)=>winEvents[k]=fn},innerWidth:1000,innerHeight:650,trigger};
 vm.runInNewContext(src.slice(start,end)+';globalThis.menu=chatMenu;globalThis.open=()=>{menuButton=trigger;chatMenu.hidden=false;};',c);
 const open=()=>{c.open();attrs['aria-expanded']='true';doc.activeElement=items[0];};
 return {menu:c.menu,open,doc,calls,attrs,owner,outside,trigger,offscreen:()=>y=-50,
  detach:()=>{connected=false},resize:()=>winEvents.resize(),scroll:t=>docEvents.scroll({target:t}),
  pointer:t=>docEvents.pointerdown({target:t})};
}
test('sidebar scroll dismisses the active menu and returns focus without scrolling back',()=>{
 const x=fixture();x.open();x.scroll(x.owner);
 assert.equal(x.menu.hidden,true);assert.equal(x.attrs['aria-expanded'],'false');
 assert.equal(x.doc.activeElement,x.trigger);assert.deepEqual(x.calls,[['row',true]]);
});
test('resize returns keyboard focus when the menu owns it, not when focus is elsewhere',()=>{
 const x=fixture();x.open();x.resize();
 assert.equal(x.menu.hidden,true);assert.equal(x.doc.activeElement,x.trigger);
 x.open();x.doc.activeElement=x.outside;x.resize();
 assert.equal(x.menu.hidden,true);assert.equal(x.doc.activeElement,x.outside);assert.deepEqual(x.calls,[['row',true]]);
});
test('if the row scrolls out of view, focus the visible New chat control instead',()=>{
 const x=fixture();x.open();x.offscreen();x.scroll(x.owner);
 assert.equal(x.menu.hidden,true);assert.deepEqual(x.calls,[['new',true]]);
});
test('outside clicks, unrelated scrolling and detached controls do not steal focus',()=>{
 const x=fixture();x.open();x.scroll(x.outside);assert.equal(x.menu.hidden,false);
 x.doc.activeElement=x.outside;x.pointer(x.outside);assert.equal(x.doc.activeElement,x.outside);assert.equal(x.menu.hidden,true);
 x.open();x.detach();x.resize();assert.equal(x.menu.hidden,true);assert.deepEqual(x.calls,[]);
});
