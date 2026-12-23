'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path').posix,assert=require('node:assert/strict'),test=require('node:test');
const src=fs.readFileSync(require.resolve('../src/designMain.js'),'utf8');
const tick=()=>new Promise(setImmediate);
function deferred(){let resolve;const promise=new Promise(ok=>{resolve=ok});return {promise,resolve};}
async function fixture(){
 let project='/project/old',frame,intervals=0;
 const captures=[],opened=[],writes=[], calls=[],blocks=[];
 const find=n=>n==='/project/old'?'old.figcraft':n==='/project'?'current.figcraft':'other.figcraft';
 const makeFrame=id=>({url:'http://127.0.0.1/design',frameTreeNodeId:id,processId:id,routingId:id,
  // js() v designMain.js čeká {v: výsledek} (nebo {e: chyba}); přímý dotaz „typeof“ dostane hodnotu rovnou
  async executeJavaScript(code){const r=await this.run(code);return code.startsWith('typeof')?r:{v:r};},
  async run(code){
   const kind=code.startsWith('typeof')?'ready':code.includes('captureDownloads')?'capture':
    ['file.open','doc.list','file.saveAs','file.markSaved'].find(n=>code.includes(`"${n}"`))||'other';
   calls.push([kind,id]);
   if(kind==='capture')captures.push(id);
   if(kind==='file.open')opened.push(code);
   const block=blocks.find(b=>b.kind===kind&&!b.used);
   if(block){block.used=true;block.started.resolve();await block.done.promise;}
   if(kind==='doc.list')return [{id:'reused',active:true,name:'fallback'}];
   if(kind==='file.saveAs')return {data:Buffer.from('latest').toString('base64')};
   if(kind==='other')return {};
   return true;
  }});
 frame=makeFrame(1);
 const w={isDestroyed:()=>false,webContents:{send(){},mainFrame:{get framesInSubtree(){return [frame]}}}};
 const disk={existsSync:()=>true,readdirSync:n=>[find(path.dirname(n))],statSync:()=>({mtimeMs:1}),
  readFileSync:file=>Buffer.from(file),mkdirSync(){},writeFileSync:(file,data)=>{
   if(!file.endsWith('/design.json'))writes.push([file,data.toString()]);
  }};
 const server={listen:async()=>{},port:8000,appUrl:()=>frame.url,appBase:()=>frame.url,apiUrl:()=>frame.url,close(){}};
 const box={module:{exports:{}},Buffer,process:{env:{},pid:1},setInterval:()=>++intervals,clearInterval(){},
  // moduly vedle designMain.js (designFix, designHtml…) skutečné, jen disk a server falešné
  require:n=>n==='fs'?disk:n==='path'?path:n==='./figcraft'?{ready:()=>true,createServer:()=>server}:require(n.startsWith('./')?'../src/'+n.slice(2):n)};
 vm.runInNewContext(src,box);
 const design=box.module.exports.initDesign({dataDir:'/test',settings:()=>({lastCwd:project}),ocWin:()=>w});
 await design.start();
 return {design,captures,opened,writes,calls,intervals:()=>intervals,
  project:p=>{project=p},frame:id=>{frame=makeFrame(id)},pause(kind){
   const b={kind,started:deferred(),done:deferred()};blocks.push(b);return b;
  }};
}
test('duplicate panel ready opens the document and starts polling just once',async()=>{
 const x=await fixture(),hold=x.pause('ready');
 const a=x.design.panelReady();await hold.started.promise;
 const b=x.design.panelReady();await tick();
 assert.equal(x.calls.filter(c=>c[0]==='ready').length,1);
 hold.done.resolve();await Promise.all([a,b]);
 assert.equal(x.opened.length,1);assert.equal(x.intervals(),1);
});
test('replaced frame may set up but stale readiness must never start it',async()=>{
 const x=await fixture(),hold=x.pause('ready');
 const a=x.design.panelReady();await hold.started.promise;
 x.frame(2);await x.design.panelReady();
 hold.done.resolve();await a;
 assert.deepEqual(x.captures,[2]);assert.equal(x.opened.length,1);assert.equal(x.intervals(),1);
});
test('original A readiness cannot run after an A to B to A transition',async()=>{
 const x=await fixture(),hold=x.pause('ready');
 const a=x.design.panelReady();await hold.started.promise;
 x.project('/other');await x.design.panelReady();
 x.project('/project/old');await x.design.panelReady();
 hold.done.resolve();await a;
 assert.equal(x.opened.length,2);assert.equal(x.intervals(),2);
});
for(const event of ['file.open','doc.list']){
 test(`late ${event} cannot redirect the current project save to the previously opened nested project`,async()=>{
  const x=await fixture(),hold=x.pause(event);
  const a=x.design.panelReady();await hold.started.promise;
  await x.design.api('status',{dir:'/project'});
  hold.done.resolve();await a;
  const r=await x.design.api('save',{dir:'/project'});
  assert.equal(r.text,'Saved the active document to design/current.figcraft.');
  assert.deepEqual(x.writes,[['/project/design/current.figcraft','latest']]);
 });
}
test('an explicit open reports that its frame disappeared before it completed',async()=>{
 const x=await fixture();
 await x.design.api('status',{dir:'/project'});
 const hold=x.pause('doc.list');
 const open=x.design.api('open',{dir:'/project',path:'design/manual.figcraft'});
 await hold.started.promise;
 x.frame(2);await x.design.panelReady();
 hold.done.resolve();await assert.rejects(open,/canvas or project changed/);
 assert.equal((await x.design.api('save',{dir:'/project'})).text,'Saved the active document to design/current.figcraft.');
});

test('a setup that never finished must not prevent the same project from starting again',async()=>{
 const x=await fixture(),capture=x.pause('capture');
 const first=x.design.panelReady();await capture.started.promise;
 x.project('/other');const ready=x.pause('ready');
 const other=x.design.panelReady();await ready.started.promise;
 x.project('/project/old');await x.design.panelReady();
 ready.done.resolve();capture.done.resolve();
 await Promise.all([first,other]);
 assert.equal(x.opened.length,1);assert.equal(x.intervals(),1);
});

for(const event of ['doc.list','file.saveAs']){
 test(`save stops if the editor frame changes while awaiting ${event}`,async()=>{
  const x=await fixture();await x.design.api('status',{dir:'/project'});
  const hold=x.pause(event);
  const save=x.design.api('save',{dir:'/project',...(event==='file.saveAs'?{path:'design/explicit.figcraft'}:{})});
  await hold.started.promise;
  x.frame(2);await x.design.panelReady();
  hold.done.resolve();
  await assert.rejects(save,/canvas or project changed while saving/);
  assert.deepEqual(x.writes,[]);
  assert.equal(x.calls.filter(c=>c[0]==='file.markSaved').length,0);
  assert.equal(x.calls.filter(c=>c[0]==='file.saveAs').length,event==='doc.list'?0:1);
  assert.equal((await x.design.api('save',{dir:'/project'})).text,'Saved the active document to design/current.figcraft.');
  assert.deepEqual(x.writes,[['/project/design/current.figcraft','latest']]);
 });
}
test('a frame change after a completed disk write does not report a false save failure',async()=>{
 const x=await fixture();await x.design.api('status',{dir:'/project'});
 const hold=x.pause('file.markSaved');
 const save=x.design.api('save',{dir:'/project',path:'design/explicit.figcraft'});
 await hold.started.promise;
 assert.deepEqual(x.writes,[['/project/design/explicit.figcraft','latest']]);
 x.frame(2);await x.design.panelReady();hold.done.resolve();
 assert.equal((await save).text,'Saved the active document to design/explicit.figcraft.');
});

test('save does not start on a replacement frame whose project setup never completed',async()=>{
 const x=await fixture();await x.design.api('status',{dir:'/project'});
 await x.design.api('open',{dir:'/project',path:'design/manual-from-frame1.figcraft'});
 x.frame(2);
 const ready=x.pause('ready'), setupReady=x.pause('ready');
 const save=x.design.api('save',{dir:'/project'});
 await ready.started.promise;ready.done.resolve();await setupReady.started.promise;
 x.frame(3);setupReady.done.resolve();
 await assert.rejects(save,/canvas or project changed while saving/);
 assert.deepEqual(x.writes,[]);
 assert.equal(x.calls.filter(c=>c[0]==='file.saveAs').length,0);
 assert.equal((await x.design.api('save',{dir:'/project'})).text,'Saved the active document to design/current.figcraft.');
});
