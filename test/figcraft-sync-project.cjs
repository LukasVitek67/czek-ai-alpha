'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const src=fs.readFileSync(require.resolve('../src/designMain.js'),'utf8');
const start=src.indexOf('  // Probe at most one unchanged-size file'),end=src.indexOf('  async function activeDoc(',start);
assert.ok(start>=0&&end>start);
const setupKey=src.split('\n').filter(l=>l.includes('  const frameKey =')||l.includes('  const setupKey =')).join('\n');
function fixture(){
 let project='first',id=1,now=0;
 const pending=[], writes=[], kept=new Map();
 const disk=new Map();
 const c={frame:()=>({url:'about:blank',frameTreeNodeId:id,processId:id}),projDir:()=>project,syncEpoch:null,process:{env:{}},performance:{now:()=>now},log(){},safeName:name=>name,path:require('node:path').posix,Buffer,createHash:require('node:crypto').createHash,
  js:(code)=>new Promise((resolve,reject)=>pending.push(Object.assign(resolve,{code,reject}))),fs:{mkdirSync(){},writeFileSync:(path,data)=>{disk.set(path,data);writes.push([path,data.toString()]);},
   lstatSync: path=>disk.has(path)?{isFile:()=>true,size:disk.get(path).length}:undefined,readFileSync:path=>disk.get(path)}};
 vm.runInNewContext(setupKey+'\n'+src.slice(start,end),c);
 const key=vm.runInNewContext('setupKey(frame(),projDir())',c);
 const epoch={key,busy:false,turn:0,kept};c.syncEpoch=epoch;
 return {advance:ms=>{now+=ms;},start:()=>c.syncKept(c.syncEpoch),reset:()=>{c.syncEpoch={key,busy:false,turn:0,kept:new Map()};},pending,writes,kept,disk,move:()=>{project='second'},replace:()=>{id++}};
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


async function poll(x,list,answers){
 const start=x.pending.length, result=x.start();x.pending[start](list);
 for(const [i,answer] of answers.entries()){
  await new Promise(setImmediate);x.pending[start+1+i]((Buffer.isBuffer(answer)?answer:Buffer.from(answer)).toString('base64'));
 }
 await result;
 return x.pending.slice(start+1).map(p=>p.code);
}
test('same-sized save changes bytes while a quiet poll does not touch disk',async()=>{
 const x=fixture();await poll(x,files,['abc']);await poll(x,files,['xyz']);await poll(x,files,['xyz']);
 assert.deepEqual(x.writes.map(w=>w[1]),['abc','xyz']);
});
test('disk edits and deletions are not overwritten by an equal-size probe',async()=>{
 const x=fixture();await poll(x,files,['abc']);
 const file='first/design/draft.figcraft';
 x.disk.set(file,Buffer.from('other'));
 await poll(x,files,['xyz']);assert.equal(x.disk.get(file).toString(),'other');
 x.disk.set(file,Buffer.from('123'));
 await poll(x,files,['xyz']);assert.equal(x.disk.get(file).toString(),'123');
 x.disk.delete(file);await poll(x,files,['xyz']);assert.equal(x.disk.has(file),false);
 assert.equal(x.writes.length,1);
});
test('only one poll runs per epoch; old response cannot write after reset',async()=>{
 const x=fixture();const p=x.start();x.pending[0](files);
 await new Promise(setImmediate);
 await x.start();assert.equal(x.pending.length,2);
 x.reset();const next=x.start();x.pending[2](files);
 await new Promise(setImmediate);assert.equal(x.pending.length,4);
 x.pending[1]('YWJj');await p;assert.deepEqual(x.writes,[]);
 await x.start();assert.equal(x.pending.length,4);
 x.pending[3]('eHl6');await next;assert.deepEqual(x.writes.map(w=>w[1]),['xyz']);
});
test('refresh is fair under file-list reorder, with at most one equal-size read per poll',async()=>{
 const x=fixture();const list=Array.from({length:16},(_,i)=>({path:'board'+i+'.figcraft',size:3}));
 await poll(x,list,list.map((_,i)=>String(i).padStart(3,'0')));
 const seen=new Set();
 for(let i=0;i<16;i++){
  const start=x.pending.length,result=x.start();
  x.pending[start](i%2?[...list].reverse():list);
  await new Promise(setImmediate);
  assert.equal(x.pending.length,start+2);
  const match=/readFile\("board(\d+)\.figcraft"\)/.exec(x.pending[start+1].code);
  assert.ok(match);
  const id=Number(match[1]);seen.add(id);
  x.pending[start+1](Buffer.from(id===15?'new':String(id).padStart(3,'0')).toString('base64'));
  await result;
 }
 assert.equal(seen.size,16);
 assert.equal(x.writes.length,17);
 assert.equal(x.disk.get('first/design/board15.figcraft').toString(),'new');
});
test('a failed equal-size read releases the poll and can be retried',async()=>{
 const x=fixture();await poll(x,files,['abc']);
 const start=x.pending.length,p=x.start();x.pending[start](files);
 await new Promise(setImmediate);x.pending[start+1].reject(new Error('read failed'));
 await assert.rejects(p,/read failed/);
 await poll(x,files,['xyz']);assert.deepEqual(x.writes.map(w=>w[1]),['abc','xyz']);
});

test('the 8 MiB limit is inclusive and larger equal-size entries are not read',async()=>{
 const x=fixture();const cap=8*1024*1024;
 x.kept.set('large.figcraft',{size:cap+1,order:1});
 x.kept.set('edge.figcraft',{size:cap,order:2});
 const p=x.start();x.pending[0]([{path:'large.figcraft',size:cap+1},{path:'edge.figcraft',size:cap}]);
 await new Promise(setImmediate);assert.equal(x.pending.length,2);
 assert.match(x.pending[1].code,/readFile\("edge\.figcraft"\)/);
 x.pending[1](null);await p;
 assert.equal(x.writes.length,0);
});
test('a raced read with a different byte length stays eligible for the next poll',async()=>{
 const x=fixture();await poll(x,files,['abc']);
 await poll(x,files,['resized']);assert.equal(x.writes.length,1);
 await poll(x,files,['xyz']);assert.deepEqual(x.writes.map(w=>w[1]),['abc','xyz']);
});
test('case-colliding destinations cannot overwrite one another',async()=>{
 const x=fixture();const list=[{path:'Plan.figcraft',size:3},{path:'plan.figcraft',size:3}];
 await poll(x,list,[]);const start=x.pending.length;
 const p=x.start();x.pending[start](list);await p;
 assert.equal(x.pending.length,start+1);assert.equal(x.writes.length,0);
});

test('two more saves during a blocked read cannot finish before it',async()=>{
 const x=fixture();await poll(x,files,['abc']);
 const begin=x.pending.length, older=x.start();x.pending[begin](files);
 await new Promise(setImmediate);assert.equal(x.pending.length,begin+2);
 await x.start();await x.start();assert.equal(x.pending.length,begin+2);
 x.pending[begin+1]('b2xk');await older;
 await poll(x,files,['new']);
 assert.deepEqual(x.writes.map(w=>w[1]),['abc','old','new']);
});


test('actual renderer expression transfers changed bytes only, after validating current length',async()=>{
 const x=fixture();await poll(x,files,['abc']);
 const start=x.pending.length,p=x.start();x.pending[start](files);
 await new Promise(setImmediate);const js=x.pending[start+1].code;
 let bytes=Buffer.from('abc'), reads=0, encodes=0, size=3;
 const run=()=>vm.runInNewContext(js,{Uint8Array,crypto:require('node:crypto').webcrypto,
   window:{figcraft:{files:()=>[{path:'draft.figcraft',size}],readFile:()=>{reads++;return new Uint8Array(bytes);}}},
   btoa:text=>{encodes++;return Buffer.from(text,'binary').toString('base64');}});
 assert.equal(await run(),null);assert.equal(reads,1);assert.equal(encodes,0);
 bytes=Buffer.from('xyz');assert.equal(await run(),'eHl6');assert.equal(reads,2);assert.equal(encodes,1);
 size=4;assert.equal(await run(),null);assert.equal(reads,2);assert.equal(encodes,1);
 x.pending[start+1]('eHl6');await p;
 assert.deepEqual(x.writes.map(w=>w[1]),['abc','xyz']);
});

test('larger editor save leaves independently modified bytes and resumes after old mirror is restored',async()=>{
 const x=fixture();await poll(x,files,['abc']);
 const file='first/design/draft.figcraft', grown=[{path:'draft.figcraft',size:6}];
 x.disk.set(file,Buffer.from('123'));
 await poll(x,grown,['larger']);assert.equal(x.disk.get(file).toString(),'123');
 x.disk.set(file,Buffer.from('edited'));
 await poll(x,grown,['larger']);assert.equal(x.disk.get(file).toString(),'edited');
 x.disk.set(file,Buffer.from('abc'));
 await poll(x,grown,['larger']);assert.deepEqual(x.writes.map(w=>w[1]),['abc','larger']);
});
test('smaller editor save does not recreate a removed tracked project file',async()=>{
 const x=fixture();await poll(x,files,['abc']);
 const file='first/design/draft.figcraft';
 x.disk.delete(file);
 await poll(x,[{path:'draft.figcraft',size:2}],['xy']);
 assert.equal(x.disk.has(file),false);assert.equal(x.writes.length,1);
});
test('independently written identical new bytes are adopted without another write',async()=>{
 const x=fixture();await poll(x,files,['abc']);
 const file='first/design/draft.figcraft', grown=[{path:'draft.figcraft',size:6}];
 x.disk.set(file,Buffer.from('larger'));
 await poll(x,grown,['larger']);
 assert.equal(x.writes.length,1);assert.equal(x.kept.get('draft.figcraft').size,6);
 await poll(x,grown,['latest']);assert.deepEqual(x.writes.map(w=>w[1]),['abc','latest']);
});

test('conflicted large resize skips nine polls, then retries and adopts matching disk bytes',async()=>{
 const x=fixture();await poll(x,files,['abc']);
 const file='first/design/draft.figcraft';
 const bytes=Buffer.alloc(8*1024*1024+1, 120), list=[{path:'draft.figcraft',size:bytes.length}];
 x.disk.set(file,Buffer.from('123'));
 assert.equal((await poll(x,list,[bytes])).length,1);
 assert.equal(x.disk.get(file).toString(),'123');
 for(let i=1;i<=9;i++){
  x.advance(3000);
  const start=x.pending.length, p=x.start();x.pending[start](list);
  await new Promise(setImmediate);
  const retried=x.pending.length!==start+1;
  if(retried)x.pending[start+1](null);
  await p;assert.equal(retried,false,`3-second poll ${i} must skip the rejected size`);
 }
 x.disk.set(file,bytes);
 x.advance(3000);
 assert.equal((await poll(x,list,[bytes])).length,1);
 assert.equal(x.writes.length,1);
 assert.equal(x.kept.get('draft.figcraft').size,bytes.length);
});
test('a different resized candidate and another new document are not throttled',async()=>{
 const x=fixture();await poll(x,files,['abc']);
 const record=x.kept.get('draft.figcraft');
 record.retrySize=8*1024*1024+1;record.retryAt=30000;
 const rejected={path:'draft.figcraft',size:record.retrySize};
 const newFile={path:'other.figcraft',size:3};
 const start=x.pending.length,p=x.start();x.pending[start]([rejected,newFile]);
 await new Promise(setImmediate);
 const expression=x.pending[start+1].code;
 x.pending[start+1]('eHl6');
 if(expression.includes('draft.figcraft')){
  await new Promise(setImmediate);x.pending[start+2]('eHl6');
 }
 await p;
 assert.match(expression,/readFile\("other\.figcraft"\)/);
 assert.equal(x.disk.get('first/design/other.figcraft').toString(),'xyz');
 const changed=x.pending.length,next=x.start();x.pending[changed]([{...rejected,size:rejected.size+1}]);
 await new Promise(setImmediate);
 assert.match(x.pending[changed+1].code,/readFile\("draft\.figcraft"\)/);
 x.pending[changed+1](null);await next;
 await poll(x,[{path:'draft.figcraft',size:4}],['done']);
 assert.equal(x.disk.get('first/design/draft.figcraft').toString(),'done');
});
