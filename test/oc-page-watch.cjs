'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const src=fs.readFileSync(require.resolve('../src/main.js'),'utf8');
const anchor=src.indexOf('  ocWatchTick++;'),start=src.lastIndexOf('setInterval(async () => {',anchor),end=src.indexOf('}, 5000);',anchor);
assert.ok(start>=0&&anchor>start&&end>anchor);
const script=src.slice(start,end+'}, 5000);'.length);
function fixture(isLoading=false){
 let tick,done,url='/first',loading=isLoading;const recovery=[];
 const probe=()=>new Promise(ok=>{done=ok});
 const c={ocWatchTick:0,ocWatchBusy:false,ocWatchBusySince:0,quitting:false,settings:{},ocBlankSince:1000,ocLoadSince:1000,ocNoReplySince:1000,ocHealthySince:0,ocFrozenStreak:2,ocDiagAt:0,ocLastFix:null,ocRecoverInflight:false,ocBlockLog:null,
  ocWin:{isDestroyed:()=>false,webContents:{isLoading:()=>loading,getURL:()=>url,executeJavaScript:probe}},Date:{now:()=>101000},OC_TEXT_PROBE_JS:'',setInterval:fn=>{tick=fn},setTimeout(){},
  ocWatchLog(){},ocWatchUrl:()=>url,logLine(){},ocProbeLen:probe,ocServerAlive:async()=>false,it39FrozenConfirmed:n=>n>=3,it41FrozenVerdict:()=> 'server-stall',
  it32ReloadDidntHelp:()=>false,it70BlankRecover:()=>true,it67RecoverProceeds:()=>true,
  recoverBlank:async(...a)=>{recovery.push(a);return {ok:true}}};
 vm.runInNewContext(script,c);
 return {c,recovery,tick:()=>tick(),signal:n=>done(n),move:x=>{url=x},load:x=>{loading=x}};
}
test('discard an old blank probe after switching chats',async()=>{
 const x=fixture();const p=x.tick();x.move('/other-chat');x.signal(0);await p;
 assert.equal(x.recovery.length,0);assert.equal(x.c.ocBlankSince,0);assert.equal(x.c.ocWatchBusy,false);
});
test('do not restart after a slow document finishes opening during health probe',async()=>{
 const x=fixture(true);const p=x.tick();x.load(false);x.signal(-2);await p;
 assert.equal(x.recovery.length,0);assert.equal(x.c.ocLoadSince,0);assert.equal(x.c.ocFrozenStreak,0);
});
test('persistent blank same-chat recovery still runs and passes a scoped guard',async()=>{
 const x=fixture();const p=x.tick();x.signal(0);await p;
 assert.equal(x.recovery.length,1);const valid=x.recovery[0][1].isCurrent;assert.equal(valid(),true);
 x.move('/another');assert.equal(valid(),false);
});
