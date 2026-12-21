'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const src=fs.readFileSync(require.resolve('../src/designMain.js'),'utf8');
const start=src.indexOf('  let setupFlight = null;'),end=src.indexOf('  /** Ulo',start);
assert.ok(start>=0&&end>start);
const setup=src.slice(start,end);
function fixture(){
 const pending=[];let capture=0,opened=0,intervals=0;
 const newFrame=id=>({url:'http://127.0.0.1/design',frameTreeNodeId:id,processId:id,executeJavaScript:()=>new Promise(ok=>pending.push(ok))});
 let f=newFrame(1),project="first";const files=[];
 const context={readyFor:null,syncTimer:null,frame:()=>f,js:async()=>{capture++},kept:new Map(),docFile:new Map(),
  projDir:()=>project,path:{join:(...parts)=>parts.join('/')},fs:{readdirSync:()=>['draft.figcraft'],statSync:()=>({mtimeMs:1})},openFile:async file=>{opened++;files.push(file)},log(){},
  clearInterval(){},setInterval:()=>++intervals};
 vm.runInNewContext(setup,context);
 return {start:()=>context.setup(),pending,files,switchProject:p=>{project=p},replace:()=>{f=newFrame(2)},counts:()=>[capture,opened,intervals]};
}
test('concurrent ready signals initialize the same canvas and reopen its file once',async()=>{
 const x=fixture();const a=x.start(),b=x.start();assert.equal(x.pending.length,1);x.pending[0](true);await Promise.all([a,b]);
 assert.deepEqual(x.counts(),[1,1,1]);await x.start();assert.equal(x.pending.length,1);
});
test('a late ready reply from a replaced canvas cannot initialize the new one',async()=>{
 const x=fixture();const a=x.start();x.replace();x.pending[0](true);await a;
 assert.deepEqual(x.counts(),[0,0,0]);
 const b=x.start();x.pending[1](true);await b;assert.deepEqual(x.counts(),[1,1,1]);
});

test('setup for a new project does not join an older request on the same frame',async()=>{
 const x=fixture();const a=x.start();x.switchProject('second');const b=x.start();
 assert.equal(x.pending.length,2);
 x.pending[0](true);await a;assert.deepEqual(x.files,[]);
 x.pending[1](true);await b;assert.deepEqual(x.files,['second/design/draft.figcraft']);
});
