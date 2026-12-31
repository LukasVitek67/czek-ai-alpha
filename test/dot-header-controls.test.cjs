'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const src=fs.readFileSync(require.resolve('../src/ocPreload.js'),'utf8');
test('both top buttons close on the second click; native browser hides its view',()=>{
  for(const [section,name,key] of [['initBrowserDock','br','czek-br-open'],['initFigcraftDock','fc','czek-fc-open']]){
    const slice=src.split('function '+section+'()')[1];
    const start=slice.indexOf("btn.addEventListener('click',");
    const end=slice.indexOf("close.addEventListener('click',",start);
    assert.ok(start>=0&&end>start);
    const events=[]; let click, shown=false;
    const c={browserStateVersion:0,btn:{addEventListener(_,fn){click=fn}},document:{documentElement:{classList:{contains:k=>k===key&&shown}}},open:()=>{events.push('open');shown=true},hide:()=>{events.push('hide');shown=false},isOpen:()=>shown,ipcRenderer:{invoke:()=>Promise.resolve()},apply(){}};
    vm.runInNewContext(slice.slice(start,end),c);click();click();assert.deepEqual(events,['open','hide']);
    assert.ok(!src.includes('html.'+key+' [data-czek-'+name+'-btn]{display:none}'));
  }
  assert.match(src,/if \(!isOpen\(\) \|\| dragging\) \{ ipcRenderer.send\('br:rect', \{ open: false \}/);
});
test('terminal control delegates native state and never invents success',()=>{
 let button,native=null,handler,observe;
 const attrs={},btn={setAttribute:(k,v)=>attrs[k]=v,getAttribute:k=>attrs[k],style:{},addEventListener:(_,fn)=>handler=fn};
 const ctx={document:{body:{},documentElement:{lang:'cs'},querySelector:()=>native,createElement:()=>btn},headerBtn:b=>button=b,onDom:f=>f,requestAnimationFrame:f=>f(),MutationObserver:class{constructor(f){observe=f}observe(){}}};
 vm.runInNewContext(src.slice(src.indexOf('function initTerminalControl()'),src.indexOf('// Okno bez horn'))+';initTerminalControl()',ctx);
 assert.equal(button.hidden,true);let expanded='false',calls=0;native={disabled:false,getAttribute:()=>expanded,click(){calls++;expanded=expanded==='true'?'false':'true'}};
 observe();assert.equal(button.hidden,false);handler();assert.equal(calls,1);assert.equal(attrs['aria-expanded'],'true');handler();assert.equal(attrs['aria-expanded'],'false');native=null;observe();assert.equal(button.disabled,true);
});
test('terminal control follows a native button reused across layouts',()=>{
 let controls='other-panel', watch, deliver, handler, calls=0;
 const attrs={},btn={setAttribute:(k,v)=>attrs[k]=v,getAttribute:k=>attrs[k],style:{},addEventListener:(_,fn)=>handler=fn};
 const native={disabled:false,getAttribute:()=> 'true',click(){calls++}};
 const ctx={document:{body:{},documentElement:{},querySelector:()=>controls==='terminal-panel'?native:null,createElement:()=>btn},headerBtn(){},onDom:f=>f,requestAnimationFrame:f=>f(),MutationObserver:class{constructor(f){deliver=f}observe(_,opts){watch=opts}}};
 vm.runInNewContext(src.slice(src.indexOf('function initTerminalControl()'),src.indexOf('// Okno bez horn'))+';initTerminalControl()',ctx);
 const retarget=value=>{controls=value;if (watch.attributes&&watch.attributeFilter.includes('aria-controls')) deliver([{target:native,attributeName:'aria-controls'}]);};
 assert.equal(btn.hidden,true);
 retarget('terminal-panel');assert.equal(btn.hidden,false);assert.equal(btn.disabled,false);assert.equal(attrs['aria-expanded'],'true');
 retarget('other-panel');assert.equal(btn.hidden,true);assert.equal(btn.disabled,true);assert.equal(attrs['aria-expanded'],'false');
 handler();assert.equal(calls,0);
});
test('title uses empty space between controls, not width of the collapsed center track',()=>{
 const box=(left,right,height=34)=>({left,right,width:right-left,top:0,bottom:height,height});
 const control=(l,r)=>({getBoundingClientRect:()=>box(l,r)});
 let right=1200,lifted=false;const values={};const lane={querySelectorAll:()=>[],previousElementSibling:{querySelectorAll:()=>[control(14,124)]},nextElementSibling:{querySelectorAll:()=>[control(right,right+60)]}};
 const header={getBoundingClientRect:()=>box(0,1560,48),querySelector:q=>q.startsWith(':scope')?lane:null};
 const title={getBoundingClientRect:()=>box(320,800),offsetHeight:34,parentElement:null,closest:()=>null,hasAttribute:()=>lifted,setAttribute:()=>lifted=true,removeAttribute:()=>lifted=false};
 const ctx={markOne(){},rootVar:(k,v)=>values[k]=v,document:{getElementById:()=>null,documentElement:{toggleAttribute(){},style:{setProperty:(k,v)=>values[k]=v}},querySelector:s=>s==='[data-session-title]'?title:control(0,310)},headerSlotPlace:()=>({row:{closest:()=>header}}),getComputedStyle:e=>({visibility:e.hiddenNow?'hidden':'visible'})};
 vm.runInNewContext(src.slice(src.indexOf('function syncTitleLane()'),src.indexOf('function placeHeaderBtns()'))+';syncTitleLane()',ctx);
 assert.equal(lifted,true);assert.equal(values['--czek-title-x'],'318px');assert.equal(values['--czek-title-width'],'540px');
 right=420;ctx.syncTitleLane();assert.equal(lifted,false);
 // hledání skryté při otevřeném panelu místo nezabírá (dřív se název do lišty skoro nikdy nedostal)
 right=1200;const search={...control(330,570),hiddenNow:true};lane.querySelectorAll=()=>[search];ctx.syncTitleLane();assert.equal(lifted,true);assert.equal(values['--czek-title-width'],'540px');
 search.hiddenNow=false;ctx.syncTitleLane();assert.equal(lifted,false);
});