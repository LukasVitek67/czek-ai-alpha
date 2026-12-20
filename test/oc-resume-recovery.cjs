'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const src=fs.readFileSync(require.resolve('../src/main.js'),'utf8');
const start=src.indexOf("powerMonitor.on('resume',");const end=src.indexOf('}, 15000);',start);
assert.ok(start>=0&&end>start);
const register=src.slice(start,src.indexOf('});',end)+3);
function fixture(){
 let onResume,tick,complete,probeCount=0,url='/first';const recoveries=[];
 const probe=()=>{probeCount++;return new Promise(ok=>{complete=ok})};
 const win={isDestroyed:()=>false,webContents:{getURL:()=>url,executeJavaScript:probe}};
 const c={ocWin:win,settings:{},quitting:false,powerMonitor:{on:(_,fn)=>onResume=fn},logLine(){},OC_TEXT_PROBE_JS:'',ocProbeLen:()=>probe(),recoverBlank:async(...a)=>{recoveries.push(a)},setTimeout:(fn,delay)=>{if(delay===15000)tick=fn}};
 vm.runInNewContext(register,c);
 return {c,recoveries,move:u=>{url=u},resume:()=>onResume(),tick:()=>tick(),finish:n=>complete(n),count:()=>probeCount};
}
test('a replaced window is not probed by the old resume timer',async()=>{
 const x=fixture();x.resume();x.c.ocWin={...x.c.ocWin};
 const done=x.tick();if(x.count())x.finish(0);await done;
 assert.equal(x.count(),0);assert.equal(x.recoveries.length,0);
});
test('a blank verdict no longer reloads after the user switches chats',async()=>{
 const x=fixture();x.resume();const done=x.tick();x.move('/other-chat');x.finish(0);await done;
 assert.equal(x.recoveries.length,0);
});
test('an unchanged blank window still requests recovery, carrying a stale guard',async()=>{
 const x=fixture();x.resume();const done=x.tick();x.finish(0);await done;
 assert.equal(x.recoveries.length,1);const valid=x.recoveries[0][1].isCurrent;
 assert.equal(valid(),true);x.move('/other-chat');assert.equal(valid(),false);
});
test('a visible composer is not reloaded',async()=>{
 const x=fixture();x.resume();const done=x.tick();x.finish(1);await done;assert.equal(x.recoveries.length,0);
});
test('a chat switch during server health check cancels reload or restart',async()=>{
 const begin=src.indexOf('async function recoverBlankNow(');
 const end=src.indexOf("ipcMain.handle('oc:blank'",begin);
 assert.ok(begin>=0&&end>begin);
 for(const alive of [true,false]){
  let valid=true,finish,calls=0;
  const c={settings:{},quitting:false,ocWin:{isDestroyed:()=>false,webContents:{reload(){calls++}}},
   blankFixes:[],ocLastFix:null,opencodeActivity:()=>({}),it61AgentBusy:()=>false,
   ocServer:{busy:async()=>false,restart:async()=>{calls++}},it32ReloadDidntHelp:()=>false,
   ocServerAlive:()=>new Promise(ok=>{finish=ok})};
  vm.runInNewContext(src.slice(begin,end),c);
  const attempt=c.recoverBlankNow('fixture',{isCurrent:()=>valid});
  await new Promise(setImmediate);assert.equal(typeof finish, "function");
  valid=false;finish(alive);
  const result=await attempt;
  assert.equal(result.why,'stale');assert.equal(calls,0);assert.equal(c.blankFixes.length,0);
 }
});
