'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const src=fs.readFileSync(require.resolve('../src/designMain.js'),'utf8');
const start=src.indexOf('  async function syncKept('),end=src.indexOf('  async function activeDoc(',start);
assert.ok(start>=0&&end>start);
const setupKey=src.split('\n').filter(l=>l.includes('  const frameKey =')||l.includes('  const setupKey =')).join('\n');
function fixture(){
 let project='first',id=1;
 const pending=[], writes=[], kept=new Map();
 const c={frame:()=>({url:'about:blank',frameTreeNodeId:id,processId:id}),projDir:()=>project,kept,process:{env:{}},log(){},safeName:name=>name,path:require('node:path').posix,Buffer,
  js:()=>new Promise(ok=>pending.push(ok)),fs:{mkdirSync(){},writeFileSync:(path,data)=>writes.push([path,data.toString()])}};
 vm.runInNewContext(setupKey+'\n'+src.slice(start,end),c);
 const key=vm.runInNewContext('setupKey(frame(),projDir())',c);
 return {start:()=>c.syncKept(key),pending,writes,kept,move:()=>{project='second'},replace:()=>{id++}};
}
const files=[{path:'draft.figcraft',size:3}];
test('ignore a file list that finishes after the project changes',async()=>{
 const x=fixture();const p=x.start();x.move();x.pending[0](files);
 await new Promise(setImmediate);if(x.pending[1])x.pending[1]('YWJj');await p;
 assert.equal(x.pending.length,1);assert.deepEqual(x.writes,[]);assert.equal(x.kept.size,0);
});
test('ignore bytes that finish after the editor frame changes',async()=>{
 const x=fixture();const p=x.start();x.pending[0](files);await new Promise(setImmediate);
 x.replace();x.pending[1]('YWJj');await p;
 assert.deepEqual(x.writes,[]);assert.equal(x.kept.size,0);
});
test('write valid bytes for the same project and frame',async()=>{
 const x=fixture();const p=x.start();x.pending[0](files);await new Promise(setImmediate);x.pending[1]('YWJj');await p;
 assert.deepEqual(x.writes,[['first/design/draft.figcraft','abc']]);assert.equal(x.kept.size,1);
});

test('an old timer cannot begin sync under a different project',async()=>{
 const x=fixture();x.move();await x.start();
 assert.equal(x.pending.length,0);assert.deepEqual(x.writes,[]);
});
