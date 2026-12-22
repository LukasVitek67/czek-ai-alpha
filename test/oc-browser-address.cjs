'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const src=fs.readFileSync(require.resolve('../src/ocPreload.js'),'utf8');
const start=src.indexOf('function initBrowserDock()'),end=src.indexOf('// ------------------------------------------------------------ Vlo',start);
assert.ok(start>=0&&end>start);
function fixture(framerStatus=async()=>({status:"connected"})){
 const all=[],events={},sent=[],presets=[],briefs=[],insertions=[];
 const prompt={value:'',focus(){}}; const location={pathname:'/proj/session/a'}; const doc={activeElement:null,querySelector:q=>q==='[data-component="prompt-input"]'?prompt:null,execCommand:(cmd,flag,text)=>{insertions.push(text);return true;}};
 function el(tag,cls='',txt=''){
  const classNames=new Set(),handlers={},attrs={};
  const e={tag,className:cls,classList:{contains:k=>classNames.has(k),add:k=>classNames.add(k),
   remove:k=>classNames.delete(k),toggle(k,on){if(on)classNames.add(k);else classNames.delete(k);}},
   style:{setProperty(){}},textContent:txt,value:'',append(){},setAttribute:(k,v)=>attrs[k]=v,
   addEventListener:(k,fn)=>handlers[k]=fn,focus(){doc.activeElement=e;},
   getBoundingClientRect:()=>({left:0,top:0,width:500,height:300}),
   blur(){doc.activeElement=null;handlers.blur?.();},handlers};
  all.push(e);return e;
 }
 doc.head=el('head');doc.body=el('body');doc.documentElement=el('html');doc.createElement=el;
 const ctx={el,location,BR_CSS:"",headerBtn(){},document:doc,window:{addEventListener(){},dispatchEvent:e=>presets.push(e),getSelection:()=>null},CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail;}},T:k=>k,innerWidth:1000,URL,
  localStorage:{getItem:()=>null},ipcRenderer:{on:(k,fn)=>events[k]=fn,invoke:framerStatus,send:(...xs)=>sent.push(xs)},
  MutationObserver:class{observe(){}},ResizeObserver:class{observe(){}},addEventListener(){},setTimeout:(fn,delay)=>{if(delay===400)briefs.push(fn);},clearTimeout(){},
  requestAnimationFrame:fn=>fn()};
 vm.runInNewContext(src.slice(start,end)+';initBrowserDock()',ctx);
 events['br:show'](null,null);
 const input=all.find(e=>e.className==='br-url');
 const key=(k, props={})=>{const event={key:k,...props,preventDefault(){this.prevented=true;},stopPropagation(){this.stopped=true;}};
  return Promise.resolve(input.handlers.keydown(event)).then(()=>event);};
 const state=url=>events['br:state'](null,{url});
 return {input,key,state,presets,insertions,flushBriefs:()=>briefs.splice(0).forEach(fn=>fn()),route:u=>{location.pathname=u;},click:name=>all.find(e=>e.title===name).handlers.click(),focused:()=>doc.activeElement===input,nav:()=>sent.filter(x=>x[0]==='br:nav')};
}
test('leaving the address bar discards an abandoned draft and shows a redirect received while editing',()=>{
 const x=fixture();x.state('https://old.example/');
 x.input.focus();x.input.value='my draft';x.state('https://final.example/');
 assert.equal(x.input.value,'my draft');
 x.input.blur();assert.equal(x.input.value,'https://final.example/');
 assert.equal(x.nav().length,0);
});
test('Escape cancels the draft without navigation, then blur can show a blank page',async()=>{
 const x=fixture();x.state('https://old.example/');x.input.focus();x.input.value='my draft';
 const e=await x.key('Escape');
 assert.equal(e.prevented,true);assert.equal(x.input.value,'https://old.example/');assert.equal(x.nav().length,0);
 x.input.focus();x.input.value='another draft';x.state('about:blank');x.input.blur();assert.equal(x.input.value,'');
});
test('Enter uses the draft exactly once and applies the browser canonical URL once it arrives',async()=>{
 const x=fixture();x.state('https://old.example/');x.input.focus();x.input.value='example.org/new';
 await x.key('Enter');
 assert.equal(x.input.value,'example.org/new');
 assert.equal(x.nav().length,1);assert.equal(x.nav()[0][1].url,'https://example.org/new');
 x.state('https://final.example/new');assert.equal(x.input.value,'https://final.example/new');
});

test('a connected Framer brief does not leave an unvisited address on the browser toolbar',async()=>{
 const x=fixture();x.state('https://old.example/');x.input.focus();x.input.value='framer.com/projects/Project';
 await x.key('Enter');
 assert.equal(x.input.value,'https://old.example/');
 assert.equal(x.nav().length,0);
 assert.equal(x.presets.length,1);
});
test('a deferred Framer brief does not overwrite a new address being typed',async()=>{
 let resolve; const reply=new Promise(r=>{resolve=r;});
 const x=fixture(()=>reply);x.state('https://old.example/');x.input.focus();x.input.value='framer.com/projects/Project';
 const submit=x.key('Enter');x.input.focus();x.input.value='another draft';
 resolve({status:'connected'});await submit;
 assert.equal(x.input.value,'another draft');assert.equal(x.nav().length,0);
});

test('IME composition confirmation and cancellation must not navigate or discard the draft',async()=>{
 const x=fixture();x.state('https://old.example/');x.input.focus();x.input.value='partial.example';
 for(const props of [{isComposing:true},{keyCode:229}]){
  for(const name of ['Enter','Escape']){
   const e=await x.key(name,props);
   assert.equal(e.prevented,undefined);assert.equal(e.stopped,undefined);
   assert.equal(x.input.value,'partial.example');assert.equal(x.focused(),true);assert.equal(x.nav().length,0);
  }
 }
 x.input.value='confirmed.example';
 await x.key('Enter');
 assert.equal(x.nav().length,1);assert.equal(x.nav()[0][1].url,'https://confirmed.example');
});

test('a late Framer status cannot navigate or prepare a brief after the panel closes',async()=>{
 for(const status of ['connected','off']){
  let resolve;const x=fixture(()=>new Promise(r=>{resolve=r;}));
  x.input.value='framer.com/projects/First';const first=x.key('Enter');
  x.click('oc.brClose');resolve({status});await first;
  assert.equal(x.nav().length,0);assert.equal(x.presets.length,0);
 }
});
test('a newer submitted address supersedes the pending Framer address',async()=>{
 let resolve;const x=fixture(()=>new Promise(r=>{resolve=r;}));
 x.input.value='framer.com/projects/First';const first=x.key('Enter');
 x.input.value='second.example/new';await x.key('Enter');
 resolve({status:'off'});await first;
 assert.equal(x.nav().length,1);assert.equal(x.nav()[0][1].url,'https://second.example/new');
});
test('switching chats while Framer status is pending cancels the address action',async()=>{
 let resolve;const x=fixture(()=>new Promise(r=>{resolve=r;}));
 x.input.value='framer.com/projects/First';const first=x.key('Enter');
 x.route('/proj/session/b');resolve({status:'connected'});await first;
 assert.equal(x.nav().length,0);assert.equal(x.presets.length,0);
});
test('the queued Framer brief cannot be inserted into a different chat',async()=>{
 const x=fixture();x.input.value='framer.com/projects/First';await x.key('Enter');
 assert.equal(x.presets.length,1);x.route('/proj/session/b');x.flushBriefs();
 assert.equal(x.insertions.length,0);
 const y=fixture();y.input.value='framer.com/projects/Second';await y.key('Enter');
 y.state('https://canonical.example/');y.flushBriefs();assert.equal(y.insertions.length,1);
});

test('Back or Reload supersedes a pending Framer address',async()=>{
 for(const [button,type] of [['oc.brBack','back'],['oc.brReload','reload']]){
  let resolve;const x=fixture(()=>new Promise(r=>{resolve=r;}));
  x.input.value='framer.com/projects/First';const first=x.key('Enter');
  x.click(button);resolve({status:'off'});await first;
  assert.equal(x.nav().length,1);assert.equal(x.nav()[0][1].type,type);
 }
});
