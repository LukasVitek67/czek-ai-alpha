'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const src=fs.readFileSync(require.resolve('../src/main.js'),'utf8');
const clip=(first,last)=>{const a=src.indexOf(first),b=src.indexOf(last,a);assert.ok(a>=0&&b>a);return src.slice(a,b);};
function fixture(name='opencode'){
 const timers=new Map(),wcEvents={},winEvents={},recoveries=[],probes=[];
 let next=0,url='/first',loading=false,destroyed=false;
 const wc={on:(ev,fn)=>{wcEvents[ev]=fn;},getURL:()=>url,isDestroyed:()=>destroyed,isLoadingMainFrame:()=>loading};
 const win={webContents:wc,on:(ev,fn)=>{winEvents[ev]=fn;},isDestroyed:()=>destroyed};
 const c={ocWin:win,settings:{},quitting:false,process:{env:{}},fullLog:null,logLine(){},recoverOpencode(){},
  collapseConsole:()=>null,setTimeout:(fn,delay)=>{assert.equal(delay,6000);timers.set(++next,fn);return next;},
  clearTimeout:id=>timers.delete(id),ocProbeLen:()=>new Promise(ok=>probes.push(ok)),
  recoverBlank:async(...a)=>{recoveries.push(a);}};
 vm.runInNewContext(clip('function watchWindow(', 'function watchRendererCdp('),c);
 c.watchWindow(win,name);
 const start=(to,main=true)=>{if(main)url=to;wcEvents['did-start-navigation']?.({url:to,isMainFrame:main});};
 return {c,recoveries,signal:()=>wcEvents['console-message']({level:'error',message:'Failed to finish bootstrap instance'}),
  fire:()=>{const [id,fn]=timers.entries().next().value??[]; if(fn){timers.delete(id);return fn();}},
  timers:()=>timers.size,pending:()=>probes.length,answer:n=>probes.shift()(n),start,
  setLoading:v=>{loading=v;},destroy:()=>{destroyed=true;wcEvents.destroyed?.();}};
}

test('a recovered composer and inconclusive probes do not trigger recovery from an old console hint',async()=>{
 for(const answer of [1,-1,-2]){
  const x=fixture();x.signal();const run=x.fire();
  if(x.pending())x.answer(answer);
  await run;assert.equal(x.recoveries.length,0);
 }
});
test('bootstrap checks stay with the original document, including a same-URL reload and route return',async()=>{
 for(const move of [
  x=>{x.c.ocWin={...x.c.ocWin};},
  x=>{x.start('/second');x.start('/first');},
  x=>{x.start('/first');},
  x=>{x.setLoading(true);},
  x=>{x.destroy();},
 ]){
  const x=fixture();x.signal();move(x);const run=x.fire();if(x.pending())x.answer(0);
  await run;assert.equal(x.recoveries.length,0);
 }
});
test('duplicate hints keep one leading check for the same document',async()=>{
 const x=fixture();x.signal();x.signal();x.signal();const count=x.timers();
 const run=x.fire();x.signal();if(x.pending())x.answer(0);await run;
 assert.equal(count,1);assert.equal(x.timers(),0);assert.equal(x.recoveries.length,1);
});
test('a current blank document still requests recovery and confirms it at decision time',async()=>{
 const x=fixture();let finish;
 x.c.recoverBlank=(...a)=>{x.recoveries.push(a);return new Promise(ok=>{finish=ok;});};
 x.signal();x.start('/iframe',false);const run=x.fire();if(x.pending())x.answer(0);
 await new Promise(setImmediate);assert.equal(x.recoveries.length,1);
 const opts=x.recoveries[0][1];
 try {
  assert.equal(opts?.isCurrent?.(),true);assert.equal(typeof opts?.confirmBlank,'function');
  const confirm=opts.confirmBlank();x.answer(1);assert.equal(await confirm,false);
  x.start('/first');assert.equal(opts.isCurrent(),false);
 } finally { finish();await run; }
});
test('navigation while the first probe is pending cannot start recovery for the new document',async()=>{
 const x=fixture();x.signal();const run=x.fire();x.start('/first');if(x.pending())x.answer(0);
 await run;assert.equal(x.recoveries.length,0);
});
test('other windows do not start an OpenCode bootstrap recovery',()=>{
 const x=fixture('chat');x.signal();assert.equal(x.timers(),0);
});

test('a late probe from the old document does not clear a newer document check',async()=>{
 const x=fixture();x.signal();const old=x.fire();
 x.start('/new');x.signal();x.answer(0);await old;
 assert.equal(x.timers(),1);assert.equal(x.recoveries.length,0);
 const fresh=x.fire();x.answer(0);await fresh;
 assert.equal(x.recoveries.length,1);assert.equal(x.timers(),0);
});
