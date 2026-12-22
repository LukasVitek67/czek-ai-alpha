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

function resumeRecovery(){
 const begin=src.indexOf('let blankRecoveryRunning =');
 const end=src.indexOf("ipcMain.handle('oc:blank'",begin);
 assert.ok(begin>=0&&end>begin);
 const hooks=fixture(),c=hooks.c;
 let healthReply,healthCalls=0,activity=false;
 const actions=[];
 Object.assign(c,{
  blankFixes:[],ocLastFix:null,ocBlockLog:null,URL,
  opencodeActivity:()=>activity,it61AgentBusy:value=>value,
  ocServer:{url:'http://localhost:9000',busy:async()=>false,restart:async()=>{actions.push('restart');}},
  it32ReloadDidntHelp:()=>false,ocServerAlive:()=>{healthCalls++;return new Promise(ok=>{healthReply=ok;});}
 });
 c.ocWin.webContents.reload=()=>actions.push('reload');
 c.ocWin.loadURL=async()=>{actions.push('load');};
 vm.runInNewContext(src.slice(begin,end),c);
 return {...hooks,actions,health:alive=>healthReply(alive),healthCalls:()=>healthCalls,busy:()=>{activity=true;}};
}
const settle=()=>new Promise(setImmediate);

test('resume cannot reload or restart after the composer reappears during the server check',async()=>{
 for(const alive of [true,false]){
  const x=resumeRecovery();x.resume();const run=x.tick();x.finish(0);await settle();
  assert.equal(x.healthCalls(),1);x.health(alive);await settle();
  if(x.count()===2)x.finish(1);
  await run;
  assert.deepEqual(x.actions,[]);assert.equal(x.count(),2);assert.equal(x.c.blankFixes.length,0);
 }
});
test('resume sends an inconclusive first probe to the existing watchdog instead of starting recovery',async()=>{
 for(const initial of [-1,-2]){
  const x=resumeRecovery();x.resume();const run=x.tick();x.finish(initial);await settle();
  if(x.healthCalls())x.health(true);
  await run;
  assert.equal(x.healthCalls(),0);assert.deepEqual(x.actions,[]);assert.equal(x.c.blankFixes.length,0);
 }
});
test('resume still recovers a confirmed blank page on both live-server and offline-server branches',async()=>{
 for(const alive of [true,false]){
  const x=resumeRecovery();x.resume();const run=x.tick();x.finish(0);await settle();
  x.health(alive);await settle();if(x.count()===2)x.finish(0);await run;
  assert.deepEqual(x.actions,alive?['reload']:['restart','load']);
  assert.equal(x.count(),2);assert.equal(x.c.blankFixes.length,1);
 }
});
test('resume cancels if the confirmation is unknown, the route changes or model activity starts',async()=>{
 const alterations=[x=>x.finish(-2),x=>{x.move('/other-chat');x.finish(0);},
  x=>{x.c.settings.ocAutoRecover=false;x.finish(0);},x=>{x.busy();x.finish(0);}];
 for(const alter of alterations){
  const x=resumeRecovery();x.resume();const run=x.tick();x.finish(0);await settle();
  x.health(true);await settle();if(x.count()===2)alter(x);await run;
  assert.deepEqual(x.actions,[]);assert.equal(x.count(),2);assert.equal(x.c.blankFixes.length,0);
 }
});
