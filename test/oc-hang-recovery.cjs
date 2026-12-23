'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const src=fs.readFileSync(require.resolve('../src/main.js'),'utf8');
const anchor=src.indexOf('if (!ocHangSince || Date.now() - ocHangSince <= 45000)');
const start=src.lastIndexOf('setInterval(async () => {',anchor);
const end=src.indexOf('}, 5000);',anchor);
assert.ok(start>=0&&anchor>start&&end>anchor);
const watchdog=src.slice(start,end+'}, 5000);'.length);
function fixture(){
 let tick,complete,url='/chat';const calls=[];
 const c={ocHangSince:1000,Date:{now:()=>47000},settings:{},quitting:false,
  ocWin:{isDestroyed:()=>false,webContents:{getURL:()=>url}},
  setInterval:fn=>{tick=fn},ocProbeLen:()=>new Promise(ok=>{complete=ok}),
  recoverBlank:async(...a)=>{calls.push(a)}};
 vm.runInNewContext(watchdog,c);
 return {c,calls,tick:()=>tick(),signal:n=>complete(n),move:x=>{url=x}};
}
test('visible composer after transient freeze prevents an unnecessary reload',async()=>{
 const x=fixture();const p=x.tick();x.signal(1);await p;assert.equal(x.calls.length,0);
});
test('a responsive blank page is still eligible for recovery',async()=>{
 const x=fixture();const p=x.tick();x.signal(0);await p;
 assert.equal(x.calls.length,1);assert.equal(x.calls[0][1].frozen,false);
});
test('a still-unresponsive renderer can recover, only while the same chat is active',async()=>{
 const x=fixture();const p=x.tick();x.signal(-2);await p;
 assert.equal(x.calls.length,1);assert.equal(x.calls[0][1].frozen,true);
 const valid=x.calls[0][1].isCurrent;assert.equal(valid(),true);
 x.move('/another');assert.equal(valid(),false);
});
test('late unresponsive verdict after navigation cannot reload another chat',async()=>{
 const x=fixture();const p=x.tick();x.move('/other-chat');x.signal(-2);await p;assert.equal(x.calls.length,0);
});
