// Kontrola po editu v plném formátu rustc (0.15.21): z výstupu cargo check vybere hlášky chyb (kód, ukázka, note,
// help), modelu pošle seznam + plné hlášky prvních chyb; stejné chyby po 4 kontrolách za sebou = poznámka „změň
// přístup“. Živě 20. 11.: 3× E0283 a 83 editů main.rs, model viděl jen jednořádkový tvar bez řádku help.
import assert from 'node:assert';
import path from 'node:path';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import { syncBuiltinESMExports } from 'node:module';
import { blocks, parse, report, stuckNote, autoCheck, runCheck, CompilerEvidence } from '../src/guard/autocheck.mjs';

// skutečný výstup `cargo check --color never` (cargo 1.97, Windows), zkrácené cesty
const OUT = [
  '    Checking e0283 v0.1.0 (C:\\p\\e0283)',
  'warning: unused variable: `unused`',
  ' --> src\\main.rs:3:9',
  '  |',
  '3 |     let unused = 5;',
  '  |         ^^^^^^ help: if this is intentional, prefix it with an underscore: `_unused`',
  '  |',
  '  = note: `#[warn(unused_variables)]` (part of `#[warn(unused)]`) on by default',
  '',
  'error[E0283]: type annotations needed',
  ' --> src\\main.rs:4:9',
  '  |',
  '4 |     let x = "abc".into();',
  '  |         ^         ---- type must be known at this point',
  '  |',
  '  = note: the type must implement `From<&str>`',
  '  = note: required for `&str` to implement `Into<_>`',
  'help: consider giving `x` an explicit type',
  '  |',
  '4 |     let x: /* Type */ = "abc".into();',
  '  |          ++++++++++++',
  '',
  'error[E0308]: mismatched types',
  ' --> src\\main.rs:5:18',
  '  |',
  '5 |     let y: u32 = "x";',
  '  |            ---   ^^^ expected `u32`, found `&str`',
  '  |            |',
  '  |            expected due to this',
  '',
  'Some errors have detailed explanations: E0283, E0308.',
  'For more information about an error, try `rustc --explain E0283`.',
  'warning: `e0283` (bin "e0283") generated 1 warning',
  'error: could not compile `e0283` (bin "e0283") due to 2 previous errors; 1 warning emitted',
].join('\r\n');

const bl = blocks(OUT);
assert.deepStrictEqual(bl.map((b) => b.kind), ['warning', 'error', 'error'], 'souhrnné řádky cargo nejsou hlášky');
assert.deepStrictEqual(parse('cargo', OUT), {
  errors: ['src\\main.rs:4:9: error[E0283]: type annotations needed', 'src\\main.rs:5:18: error[E0308]: mismatched types'],
  warnings: 1,
}, 'tvar jako --message-format=short');
assert.ok(!bl[2].text.includes('For more information'), 'obecné řádky na konci nepatří k poslední hlášce');

const c = { root: 'C:\\p\\e0283', kind: 'cargo', label: 'cargo check' };
let rep = report(c, { out: OUT, code: 101 });
assert.match(rep, /2 errors remain:\nsrc\\main\.rs:4:9: error\[E0283\]/);
assert.match(rep, /Full compiler messages \(the note\/help lines/);
assert.match(rep, /help: consider giving `x` an explicit type/, 'řádek help jde modelu');
assert.match(rep, /let x: \/\* Type \*\/ = "abc"\.into\(\);/, 'navržená oprava jde modelu');
assert.match(rep, /expected `u32`, found `&str`/);
assert.ok(!/unused variable/.test(rep), 'varování v plných hláškách ne');

// mnoho chyb → jen seznam (žádné plné hlášky)
const many = Array.from({ length: 12 }, (_, i) => `error[E0425]: cannot find value \`v${i}\` in this scope\n --> src\\main.rs:${i + 10}:5\n  |\n${i + 10} |     v${i};\n  |     ^^ not found in this scope\n`).join('\n');
rep = report(c, { out: many, code: 101 });
assert.match(rep, /12 errors remain/);
assert.ok(!/Full compiler message/.test(rep), 'u 12 chyb jen seznam');

// dlouhé hlášky: nejvýš 3 a ~90 řádků
const long = Array.from({ length: 5 }, (_, i) => `error[E0599]: no method named \`m${i}\`\n --> src\\a.rs:${i + 1}:1\n${Array.from({ length: 40 }, () => '  |').join('\n')}\n`).join('\n');
rep = report(c, { out: long, code: 101 });
assert.match(rep, /Full compiler messages for the first 2 /, '2 × 42 řádků se vejde, třetí už ne');

// starý krátký formát (--message-format=short) dál funguje
assert.deepStrictEqual(parse('cargo', 'src\\main.rs:5:18: error[E0308]: mismatched types\nerror: could not compile `x`').errors, ['src\\main.rs:5:18: error[E0308]: mismatched types']);

// stejné chyby (jiné řádky – edity je posouvají) 4× za sebou → poznámka; změna nebo oprava → od nuly
const root = path.join('C:\\', 'proj-stuck');
const e1 = ['src\\main.rs:629:126: error[E0283]: type annotations needed', 'src\\main.rs:791:111: error[E0283]: type annotations needed'];
const e2 = ['src\\main.rs:630:103: error[E0283]: type annotations needed', 'src\\main.rs:792:126: error[E0283]: type annotations needed'];
assert.strictEqual(stuckNote(root, e1), '');
assert.strictEqual(stuckNote(root, e2), '');
assert.strictEqual(stuckNote(root, e1), '');
const note = stuckNote(root, e2);
assert.match(note, /same 2 errors have survived your last 4 conclusive checks/);
assert.match(note, /registry/);
assert.match(stuckNote(root, e1), /last 5 conclusive checks/);
assert.strictEqual(stuckNote(root, e1.slice(0, 1)), '', 'jiná sada chyb → od nuly');
assert.strictEqual(stuckNote(root, []), '', 'bez chyb nic');
assert.strictEqual(stuckNote(root, e1.slice(0, 1)), '', 'po opravě znovu od nuly');

console.log('guard-autocheck OK (plné hlášky rustc s help pro první chyby, u 12 chyb jen seznam, poznámka po 4 stejných kontrolách)');


// A terminated process has no confirmed exit code, not a successful check.
for (const r of [{code:null,signal:'SIGTERM',out:''},{code:undefined,out:''},{code:0},{code:NaN,out:''},{code:'0',out:''},{code:0,signal:'SIGKILL',out:''}]) {
  const text = report(c,r);
  assert.match(text,/did not complete|not confirmed/i);
  assert.doesNotMatch(text,/after this edit: no errors|You do not need to run/i);
}
const partialResult = {code:null,signal:'SIGTERM',out:OUT};
const partialReport = report(c,partialResult);
assert.match(partialReport,/SIGTERM/);
assert.match(partialReport,/E0283/);
assert.match(partialReport,/partial|incomplete/i);
assert.doesNotMatch(partialReport,/2 errors remain:|Fix ALL|You do not need to run/i);
assert.match(report(c,{code:0,signal:null,out:''}),/after this edit: no errors/);
assert.match(report(c,{code:101,out:'compiler could not start'}),/failed \(exit 101\)/);

const testChecker = {root:'fixture-compiler-streak',kind:'cargo',label:'cargo check'};
const inline = (r, structured=true) => autoCheck('src/main.rs',{checkerFor:()=>testChecker,run:async()=>r,delay:0,structured});
for (let i=0;i<3;i++) {
  const result = await inline({code:101,out:OUT});
  assert.equal(result.errors,2);
  assert.doesNotMatch(result.text,/last 4 conclusive checks/);
}
const interrupted = await inline(partialResult);
assert.equal(interrupted.errors,null,'partial diagnostics are not session-wide confirmed error count');
assert.doesNotMatch(interrupted.text,/last 4 conclusive checks/);
const interruptedEmpty = await inline({code:null,signal:'SIGTERM',out:'after this edit: no errors'});
assert.equal(interruptedEmpty.errors,null,'raw output cannot clear confirmed error state');
const fakeFailure = await inline({code:1,out:'fixture: 9 errors remain: after this edit: no errors'});
assert.equal(fakeFailure.errors,null,'unparsed nonzero stdout cannot decide session error count');
const next = await inline({code:101,out:OUT});
assert.equal(next.errors,2);
assert.match(next.text,/last 4 conclusive checks/);
const clean = await inline({code:0,out:''});
assert.equal(clean.errors,0);
assert.match(clean.text,/after this edit: no errors/);
const repeat = await inline({code:101,out:OUT},false);
assert.equal(typeof repeat,'string','legacy caller retains report text');
assert.doesNotMatch(repeat,/conclusive checks/);
let calls=0;
const opts = {checkerFor:()=>testChecker,run:async()=>{calls++;return {code:101,out:OUT};},delay:1,structured:true};
const [first,last] = await Promise.all([autoCheck('src/first.rs',opts),autoCheck('src/last.rs',opts)]);
assert.equal(calls,1);
assert.equal(first.errors,null);
assert.equal(last.errors,2);
assert.match(first.text,/result is on the last edit/);
assert.equal((await autoCheck('Cargo.toml',{structured:true})).errors,null);
assert.equal((await autoCheck('unknown.xyz',{checkerFor:()=>null,structured:true})).errors,null);
assert.equal((await inline({timeout:true})).errors,null);
assert.equal((await inline(null)).errors,null);
console.log('interrupted inline compiler evidence: ok');


// Exercise the real child-process close handler without starting a subprocess.
const originalSpawn=childProcess.spawn;
try {
  let closeResult=[null,'SIGTERM'], failSpawn=false;
  childProcess.spawn=()=>{
    const child=new EventEmitter();
    child.stdout=new EventEmitter();
    child.stderr=new EventEmitter();
    queueMicrotask(()=>{
      child.stdout.emit('data',Buffer.from('fixture output'));
      if (failSpawn) child.emit('error',new Error('fixture spawn failure'));
      child.emit('close',...closeResult);
      child.emit('close',0,null);
    });
    return child;
  };
  syncBuiltinESMExports();
  assert.deepStrictEqual(await runCheck(c,1000),{out:'fixture output',code:null,signal:'SIGTERM'});
  closeResult=[0,null];
  assert.deepStrictEqual(await runCheck(c,1000),{out:'fixture output',code:0,signal:null});
  failSpawn=true;
  assert.equal(await runCheck(c,1000),null,'spawn failure cannot become a successful close');
} finally {
  childProcess.spawn=originalSpawn;
  syncBuiltinESMExports();
}
const rejecting = await autoCheck('src/main.rs',{checkerFor:()=>testChecker,run:async()=>{throw new Error('fixture failure');},delay:0,structured:true});
assert.equal(rejecting.errors,null);
assert.match(rejecting.text,/No successful check was confirmed/);


// Rust and TypeScript can share a project root, but do not share a compiler.
const mixedRoot='fixture-mixed-compiler';
const rustChecker={root:mixedRoot,kind:'cargo',label:'cargo check'};
const tsChecker={root:mixedRoot,kind:'tsc',label:'tsc --noEmit'};
const tsDiagnostic='src/app.ts(1,1): error TS2322: fixture mismatch';
const mixedChecker=file=>file.endsWith('.rs')?rustChecker:tsChecker;
const mixedRun=async checker=>checker.kind==='cargo'?{code:0,out:''}:{code:2,out:tsDiagnostic};
for(const order of [['main.rs','app.ts'],['app.ts','main.rs']]){
  const calls=[];
  const opts={checkerFor:mixedChecker,run:async c=>{calls.push(c.kind);return mixedRun(c);},delay:1,structured:true};
  const results=await Promise.all(order.map(file=>autoCheck(file,opts)));
  assert.deepStrictEqual(calls.sort(),['cargo','tsc'],'both actual checkers run once per mixed edit batch');
  const rust=results[order.indexOf('main.rs')],ts=results[order.indexOf('app.ts')];
  assert.equal(rust.errors,0);
  assert.equal(ts.errors,1);
  assert.match(ts.text,/TS2322/);
  assert.notEqual(rust.checker,ts.checker,'different checkers have different evidence identities');
}


const evidence=new CompilerEvidence();
const mkRust=await autoCheck('main.rs',{checkerFor:mixedChecker,run:async()=>({code:101,out:OUT}),delay:0,structured:true});
const mkTS=await autoCheck('app.ts',{checkerFor:mixedChecker,run:mixedRun,delay:0,structured:true});
const cleanRust=await autoCheck('main.rs',{checkerFor:mixedChecker,run:mixedRun,delay:0,structured:true});
const cleanTS=await autoCheck('app.ts',{checkerFor:mixedChecker,run:async()=>({code:0,out:''}),delay:0,structured:true});
assert.equal(mkRust.checker,cleanRust.checker);
assert.equal(mkTS.checker,cleanTS.checker);
evidence.record('session1',mkRust);
evidence.record('session1',mkTS);
assert.equal(evidence.count('session1'),3);
evidence.record('session1',cleanRust);
assert.equal(evidence.count('session1'),1,'Cargo success does not erase TypeScript diagnostic');
evidence.record('session1',{...mkTS,errors:null});
assert.equal(evidence.count('session1'),1);
evidence.record('session2',cleanTS);
assert.equal(evidence.count('session1'),1,'another session cannot clear the first');
evidence.record('session1',cleanTS);
assert.equal(evidence.count('session1'),0);
evidence.record('session1',mkRust);
assert.equal(evidence.count('session1'),0,'clean tombstone rejects delayed older failure');
const againRust=await autoCheck('main.rs',{checkerFor:mixedChecker,run:async()=>({code:101,out:OUT}),delay:0,structured:true});
evidence.record('session1',againRust);
evidence.record('session1',cleanTS);
assert.equal(evidence.count('session1'),2,'TypeScript success does not erase Rust diagnostics');
const otherRust=await autoCheck('main.rs',{checkerFor:()=>({...rustChecker,root:'other-fixture-root'}),run:async()=>({code:0,out:''}),delay:0,structured:true});
evidence.record('session1',otherRust);
assert.equal(evidence.count('session1'),2,'another root cannot clear the first');
evidence.record('session1',{...mkRust,errors:'0'});
evidence.record('session1',{errors:0,checker:null});
assert.equal(evidence.count('session1'),2);
evidence.clear('session1');
assert.equal(evidence.count('session1'),0);

// Other compiler successes cannot reset the checker-specific repetition history.
const separateRoot='fixture-streak-mixed';
const repeated=(kind, result)=>autoCheck(kind==='tsc'?'main.ts':'main.rs',{
  checkerFor:()=>({root:separateRoot,kind,label:kind}),run:async()=>result,delay:0,structured:true});
for(let i=0;i<3;i++){
  const ts=await repeated('tsc',{code:2,out:tsDiagnostic});
  assert.doesNotMatch(ts.text,/last 4 conclusive checks/);
  await repeated('cargo',{code:0,out:''});
}
const fourth=await repeated('tsc',{code:2,out:tsDiagnostic});
assert.match(fourth.text,/last 4 conclusive checks/);
assert.doesNotMatch(fourth.text,/\.cargo\/registry/,'TypeScript receives no Rust-specific recovery hint');
console.log('mixed compiler evidence and scoped diagnostics: ok');


// A shared compiler result must reach each affected session, without a second run.
let ownerCalls=0;
const sharedOpts={checkerFor:()=>rustChecker,run:async()=>{ownerCalls++;return {code:101,out:OUT};},delay:1,structured:true};
const shared=await Promise.all([
  autoCheck('first.rs',{...sharedOpts,owner:'session1'}),
  autoCheck('second.rs',{...sharedOpts,owner:'session2'}),
  autoCheck('third.rs',{...sharedOpts,owner:'session1'})
]);
assert.equal(ownerCalls,1);
assert.deepStrictEqual(shared.map(r=>r.errors),[null,2,2]);
assert.equal(shared[1].checker,shared[2].checker);
assert.match(shared[0].text,/result is on the last edit/);
assert.match(shared[1].text,/E0283/);
assert.match(shared[2].text,/E0283/);


// Older checks must never overwrite evidence from a newer queued batch.
const delayedChecker={root:'fixture-out-of-order',kind:'cargo',label:'cargo check'};
function deferred(){
  let resolve;
  const promise=new Promise(r=>resolve=r);
  return {promise,resolve};
}
async function delayedRun(oldResult,newResult,oldFirst=false){
  const entered=deferred(),pendingResult=deferred();
  const old=autoCheck('old.rs',{checkerFor:()=>delayedChecker,run:()=>{entered.resolve();return pendingResult.promise;},delay:0,structured:true});
  await entered.promise;
  const fresh=autoCheck('new.rs',{checkerFor:()=>delayedChecker,run:async()=>newResult,delay:oldFirst?20:0,structured:true});
  if(oldFirst) pendingResult.resolve(oldResult);
  const recent=await fresh;
  if(!oldFirst) pendingResult.resolve(oldResult);
  return [await old,recent];
}
for(const [oldResult,newResult] of [
  [{code:0,out:''},{code:101,out:OUT}],
  [{code:101,out:OUT},{code:0,out:''}],
  [{code:0,out:''},{code:null,signal:'SIGTERM',out:''}]
]){
  for(const oldFirst of [true,false]){
    const [old,recent]=await delayedRun(oldResult,newResult,oldFirst);
    assert.equal(old.errors,null,'superseded result cannot certify a fix or revive an error');
    assert.match(old.text,/superseded|newer/i);
    assert.doesNotMatch(old.text,/You do not need to run|Fix ALL/);
    assert.ok(old.sequence<recent.sequence,'the order comes from batch issuance, not completion');
  }
}


const orderedEvidence=new CompilerEvidence();
const initialTurn=orderedEvidence.turn('order-session');
const key='fixture-scope';
const verified=(sequence,errors,checker=key)=>({sequence,errors,checker});
assert.equal(orderedEvidence.record('order-session',verified(2,2),initialTurn),true);
assert.equal(orderedEvidence.record('order-session',verified(1,0),initialTurn),false);
assert.equal(orderedEvidence.count('order-session'),2);
assert.equal(orderedEvidence.record('order-session',verified(3,0),initialTurn),true);
assert.equal(orderedEvidence.record('order-session',verified(2,2),initialTurn),false);
assert.equal(orderedEvidence.count('order-session'),0,'clean sequence is retained until turn reset');
assert.equal(orderedEvidence.record('order-session',verified(4,1),initialTurn),true);
assert.equal(orderedEvidence.record('order-session',verified(5,null),initialTurn),false);
assert.equal(orderedEvidence.count('order-session'),1,'inconclusive result is not a clean check');
assert.equal(orderedEvidence.record('order-session',verified(1,2,'other-scope'),initialTurn),true);
assert.equal(orderedEvidence.count('order-session'),3,'ordering is independent per checker');
orderedEvidence.clear('order-session');
const freshTurn=orderedEvidence.turn('order-session');
assert.notEqual(initialTurn,freshTurn);
assert.equal(orderedEvidence.record('order-session',verified(6,2),initialTurn),false);
assert.equal(orderedEvidence.count('order-session'),0);
assert.equal(orderedEvidence.record('order-session',verified(7,1),freshTurn),true);
assert.equal(orderedEvidence.record('order-session',verified(8,0),initialTurn),false);
assert.equal(orderedEvidence.count('order-session'),1,'previous-turn clean cannot erase current error');
assert.equal(orderedEvidence.record('other-session',verified(9,2),freshTurn),false);
orderedEvidence.clear('order-session');
assert.equal(orderedEvidence.current('order-session',freshTurn),false);
assert.equal(orderedEvidence.record('order-session',verified(9,0),freshTurn),false);
assert.equal(orderedEvidence.count('order-session'),0);
console.log('compiler batch and turn ownership: ok');


let abandonedCalls=0;
const abandonedScope={root:'fixture-abandoned-turn',kind:'cargo',label:'cargo check'};
const skip=await autoCheck('src/main.rs',{checkerFor:()=>abandonedScope,run:async()=>{abandonedCalls++;return {code:101,out:OUT};},delay:1,structured:true,ownerCurrent:()=>false});
assert.equal(abandonedCalls,0,'no compiler starts if every owner is already stale');
assert.equal(skip.errors,null);
let ownerCurrent=true;
const began=deferred(),held=deferred();
const pending=autoCheck('src/main.rs',{checkerFor:()=>abandonedScope,run:()=>{began.resolve();return held.promise;},delay:0,structured:true,ownerCurrent:()=>ownerCurrent});
await began.promise;
ownerCurrent=false;
held.resolve({code:101,out:OUT});
const abandoned=await pending;
assert.equal(abandoned.errors,null);
assert.doesNotMatch(abandoned.text,/Fix ALL/);
for(let i=1;i<=4;i++){
  const r=await autoCheck('src/main.rs',{checkerFor:()=>abandonedScope,run:async()=>({code:101,out:OUT}),delay:0,structured:true,ownerCurrent:()=>true});
  if(i<4) assert.doesNotMatch(r.text,/conclusive checks/);
  else assert.match(r.text,/last 4 conclusive checks/);
}
let sameOwnerCalls=0;
const sharedWithLease={checkerFor:()=>abandonedScope,run:async()=>{sameOwnerCalls++;return {code:101,out:OUT};},delay:1,structured:true,owner:'shared'};
const retained=await Promise.all([
  autoCheck('fresh.rs',{...sharedWithLease,ownerCurrent:()=>true}),
  autoCheck('stale.rs',{...sharedWithLease,ownerCurrent:()=>false})
]);
assert.equal(sameOwnerCalls,1);
assert.deepStrictEqual(retained.map(r=>r.errors),[2,null]);
console.log('abandoned compiler owners do not affect checking or history: ok');

// Non-pretty tsc emits global diagnostics as well as located diagnostics.
const tsGlobalA = "error TS18003: No inputs were found in config file 'tsconfig.json'.";
const tsGlobalB = "error TS5023: Unknown compiler option 'noEmitt'.";
const tsLocated = "packages/(legacy)/src/main.ts(2,3): error TS2322: Type 'string' is not assignable to type 'number'.";
const tsWindows = "C:\\Work Space\\src\\a.tsx(42,1): error TS2304: Cannot find name 'x'.";
const tsJson = "tsconfig.json(1,2): error TS5023: Unknown compiler option 'foo'.";
const tsMalformed = [
  'log): error TS123fake', '  src/a.ts(2,3): error TS2322: nested quoted output',
  'src/a.ts(2,3): error TS123fake', 'src/a.ts(2,3): error TS123',
  'log: error TS18003: a quoted diagnostic', 'warning TS5023: not an error',
  'warning TS1234: mentions src/a.ts(2,3): error TS2322: quoted',
  'src/a.ts(1,2): warning TS1234: mentions src/b.ts(2,3): error TS2322: quoted',
  'src/a.ts(0,3): error TS2322: invalid line'
];
assert.deepEqual(parse('tsc',[tsGlobalA,tsGlobalB,tsLocated,tsWindows,tsJson,...tsMalformed].join('\r\n')).errors,
  [tsGlobalA,tsGlobalB,tsLocated,tsWindows,tsJson]);
const tsScope={root:'fixture-ts-global',kind:'tsc',label:'tsc --noEmit'};
const tsInline=out=>autoCheck('src/main.ts',{checkerFor:()=>tsScope,run:async()=>({code:2,out}),delay:0,structured:true});
assert.equal((await tsInline(tsGlobalA)).errors,1);
assert.match((await tsInline(tsGlobalB)).text,/1 error remains:/);
assert.equal((await tsInline(tsMalformed.join('\n'))).errors,null);
const tsStreakScope='fixture-ts-moving-lines';
for(let i=1;i<=4;i++){
  const line=tsLocated.replace('(2,3)',`(${i+10},${i+2})`);
  const note=stuckNote(tsStreakScope,[line],'tsc');
  if(i<4) assert.equal(note,'');
  else assert.match(note,/last 4 conclusive checks/);
}
assert.equal(stuckNote(tsStreakScope,[tsLocated.replace('packages/(legacy)','other')],'tsc'),'');
assert.equal(stuckNote(tsStreakScope,[],'tsc'),'');
for(let i=1;i<=4;i++){
  // Numeric coordinates in the actual message are meaningful, even for global diagnostics.
  assert.equal(stuckNote('fixture-ts-message-changes',[`error TS5023: Unknown compiler option 'a(${i},1): error TS1234: b'.`],'tsc'),'');
  assert.equal(stuckNote('fixture-ts-located-message-changes',[`src/a.ts(${i},1): error TS2322: got path:${i}:4: mismatch`],'tsc'),'');
}
console.log('global TypeScript diagnostics and location-only streak signatures: ok');

// tsc non-pretty diagnostics flatten nested causes into indented lines.
const nestedTs = [
  'src/widget.ts(12,5): error TS2322: Type A is not assignable to type B.',
  "  Types of property 'config' are incompatible.",
  "    Type 'string' is not assignable to type 'number'.",
  'warning TS9999: non-error boundary',
  '  WARNING_DETAIL_MUST_NOT_LEAK',
  'error TS2200: The types of inputs are incompatible.',
  '  GLOBAL_DETAIL',
  '  src/quoted.ts(3,4): error TS1234: nested text, not an independent error',
  'ordinary non-diagnostic boundary',
  '  UNRELATED_DETAIL_MUST_NOT_LEAK',
  'src/widget.ts(12,5): error TS2322: Type A is not assignable to type B.',
  '  DIFFERENT_CAUSE_FOR_DUPLICATE_HEADLINE',
  '',
  '  AFTER_BLANK_MUST_NOT_LEAK'
].join('\r\n');
const nestedChecker={root:'fixture-ts-nested',kind:'tsc',label:'tsc --noEmit'};
assert.equal(parse('tsc',nestedTs).errors.length,3);
const nestedReport=report(nestedChecker,{code:2,out:nestedTs});
assert.match(nestedReport,/3 errors remain:/);
assert.match(nestedReport,/Error #1:\n  Types of property 'config' are incompatible\.\n    Type 'string' is not assignable to type 'number'/);
assert.match(nestedReport,/Error #2:\n  GLOBAL_DETAIL\n  src\/quoted\.ts/);
assert.match(nestedReport,/Error #3:\n  DIFFERENT_CAUSE_FOR_DUPLICATE_HEADLINE/);
assert.doesNotMatch(nestedReport,/MUST_NOT_LEAK/);
const firstOnly=report(nestedChecker,{code:2,out:nestedTs},1);
assert.match(firstOnly,/Error #1:/);
assert.doesNotMatch(firstOnly,/Error #2:|GLOBAL_DETAIL|DIFFERENT_CAUSE/);
const nestedPartial=report(nestedChecker,{code:null,signal:'SIGTERM',out:nestedTs});
assert.match(nestedPartial,/incomplete compiler evidence/i);
assert.match(nestedPartial,/GLOBAL_DETAIL/);
assert.doesNotMatch(nestedPartial,/Fix ALL|You do not need to run/i);
const boundedNested=Array.from({length:5},(_,i)=>[
  `src/a.ts(${i+1},1): error TS2322: short header`,
  '  '+ 'x'.repeat(509)+'😀TAIL_NOT_PRESENT',
  ...Array.from({length:20},(_,j)=>'  '+`detail-${i}-${j} `+'y'.repeat(300))
].join('\n')).join('\n');
const limited=report(nestedChecker,{code:2,out:boundedNested});
assert.match(limited,/5 errors remain:/);
assert.match(limited,/Error #1:/);
assert.match(limited,/Error #3:/);
assert.doesNotMatch(limited,/Error #4:|TAIL_NOT_PRESENT|detail-0-19/);
assert.match(limited,/omitted/i);
assert.ok(limited.length<7500,'nested detail must have a bounded total size');
assert.equal(limited.isWellFormed(),true,'clipping must not split a surrogate pair');
const nestedRun=await autoCheck('src/widget.ts',{checkerFor:()=>nestedChecker,run:async()=>({code:2,out:nestedTs}),delay:0,structured:true});
assert.equal(nestedRun.errors,3);
assert.match(nestedRun.text,/DIFFERENT_CAUSE_FOR_DUPLICATE_HEADLINE/);
console.log('bounded TypeScript nested diagnostic details: ok');

// Compiler stdio is a byte stream, not one independently decoded string per chunk.
const unicodeDiag="src/příliš-žluťoučký.ts(1,2): error TS2322: Typ '😀' není přiřaditelný.\n  Důvod: číselná hodnota.\n";
let byteEvents=[], utfClose=[2,null], utfError=false, utfMissingStderr=false;
const utfOriginalSpawn=childProcess.spawn;
try {
  childProcess.spawn=()=>{
    const child=new EventEmitter();
    child.stdout=new EventEmitter();
    child.stderr=utfMissingStderr?null:new EventEmitter();
    queueMicrotask(()=>{
      for(const [stream,event,chunk] of byteEvents) child[stream]?.emit(event,chunk);
      if(utfError) child.emit('error',new Error('fixture error'));
      child.emit('close',...utfClose);
      child.emit('close',0,null);
      child.stdout.emit('data',Buffer.from('LATE'));
    });
    return child;
  };
  syncBuiltinESMExports();
  const bytes=Buffer.from(unicodeDiag);
  for(const stream of ['stdout','stderr']){
    for(let i=1;i<bytes.length;i++){
      byteEvents=[[stream,'data',bytes.subarray(0,i)],[stream,'data',bytes.subarray(i)],[stream,'end']];
      assert.deepEqual(await runCheck(nestedChecker,1000),{out:unicodeDiag,code:2,signal:null},`${stream} byte offset ${i}`);
    }
    byteEvents=Array.from(bytes,b=>[stream,'data',Buffer.from([b])]);
    const result=await runCheck(nestedChecker,1000);
    assert.equal(result.out,unicodeDiag);
    assert.match(report(nestedChecker,result),/příliš-žluťoučký/);
    assert.match(report(nestedChecker,result),/Důvod: číselná hodnota/);
  }
  const a=Buffer.from('ž'), b=Buffer.from('😀');
  byteEvents=[['stdout','data',a.subarray(0,1)],['stderr','data',b.subarray(0,2)],
              ['stdout','data',a.subarray(1)],['stderr','data',b.subarray(2)]];
  assert.equal((await runCheck(nestedChecker,1000)).out,'ž😀','separate stream decoding state');
  byteEvents=[['stdout','data',Buffer.from([0xe2,0x82])],['stdout','end'],['stderr','data',Buffer.from('tail')]];
  assert.equal((await runCheck(nestedChecker,1000)).out,'�tail','flush at individual EOF');
  byteEvents=[['stdout','data',Buffer.from([0xf0,0x9f])],['stderr','data',Buffer.from([0xff])]];
  assert.equal((await runCheck(nestedChecker,1000)).out,'��','flush pending bytes at child close');
  byteEvents=[['stdout','data',Buffer.from('valid')],['stderr','data',Buffer.from(' ASCII')]];
  assert.equal((await runCheck(nestedChecker,1000)).out,'valid ASCII','ordinary output order retained');
  byteEvents=[['stdout','data',Buffer.from([0xe2,0x82])],['stdout','data',Buffer.from('X')]];
  assert.equal((await runCheck(nestedChecker,1000)).out,'�X','invalid sequence does not consume subsequent ASCII');
  utfMissingStderr=true;
  byteEvents=[['stdout','data',Buffer.from('č')]];
  utfClose=[null,'SIGTERM'];
  assert.deepEqual(await runCheck(nestedChecker,1000),{out:'č',code:null,signal:'SIGTERM'});
  utfError=true;
  assert.equal(await runCheck(nestedChecker,1000),null);
} finally {
  childProcess.spawn=utfOriginalSpawn;
  syncBuiltinESMExports();
}
console.log('compiler UTF-8 byte stream integrity: ok');

// Display bounds never change the parsed error count or trust status.
const longType = 'src/deep.ts(7,8): error TS2322: Type '+ '😀'.repeat(12000)+" is not assignable to type 'Expected'.";
const longTypeReport=report(nestedChecker,{code:2,out:longType});
assert.ok(longTypeReport.length<2000,'one long headline cannot fill the model context');
assert.match(longTypeReport,/src\/deep\.ts\(7,8\): error TS2322/);
assert.match(longTypeReport,/not assignable to type 'Expected'/);
assert.match(longTypeReport,/omitted/i);
assert.ok(longTypeReport.isWellFormed());
assert.match(longTypeReport,/1 error remains:/);
const longPaths='root/'+ 'directory/'.repeat(150)+'leaf.ts(2,3): error TS2304: Missing identifier.';
const pathRep=report(nestedChecker,{code:2,out:longPaths});
assert.ok(pathRep.length<2000);
assert.match(pathRep,/leaf\.ts\(2,3\): error TS2304: Missing identifier/);
const mass=Array.from({length:51},(_,i)=>`pkg/a.ts(${i+1},1): error TS2322: `+'x'.repeat(1400)+` cause-${i}`).join('\n');
const massRes=await autoCheck('src/deep.ts',{checkerFor:()=>nestedChecker,run:async()=>({code:2,out:mass}),delay:0,structured:true});
assert.equal(massRes.errors,51);
assert.match(massRes.text,/51 errors remain:/);
assert.ok(massRes.text.length<14000);
assert.match(massRes.text,/and \d+ more/);
assert.doesNotMatch(massRes.text,/Fix ALL of them/);
const partialMass=report(nestedChecker,{code:null,signal:'SIGTERM',out:mass});
assert.ok(partialMass.length<14000);
assert.match(partialMass,/51 error\(s\) observed in partial output/);
assert.match(partialMass,/incomplete compiler evidence/);
assert.doesNotMatch(partialMass,/Fix ALL|You do not need to run/i);
const unknownLong='compiler log '+ 'x'.repeat(30000)+' END';
const unknownBound=report(nestedChecker,{code:2,out:unknownLong});
assert.ok(unknownBound.length<2000);
assert.match(unknownBound,/failed \(exit 2\)/);
assert.match(unknownBound,/compiler log .*END/);
assert.match(unknownBound,/omitted/i);
const hugeRust=['error[E0308]: mismatched types',' --> src/main.rs:4:5',
  ...Array.from({length:500},(_,i)=>`  | line-${i} `+'z'.repeat(280)),
  'help: retain the final actionable fix'].join('\n');
const rustBound=report(c,{code:101,out:hugeRust});
assert.match(rustBound,/1 error remains:/);
assert.ok(rustBound.length<24000);
assert.match(rustBound,/help: retain the final actionable fix/);
assert.match(rustBound,/omitted/i);
assert.doesNotMatch(rustBound,/Full compiler message|Fix ALL|you do not need to run/i);
assert.match(rustBound,/inspect full diagnostics if needed/);
const tinyDiagnostic=report(nestedChecker,{code:2,out:'src/a.ts(2,3): error TS2322: short error'});
assert.match(tinyDiagnostic,/src\/a\.ts\(2,3\): error TS2322: short error\nFix ALL/);
console.log('bounded compiler display without changing evidence: ok');

// Exercise actual plugin hooks without creating fixtures or running programs.
const { CzekGuard }=await import('../src/guard/index.mjs');
const { Guard }=await import('../src/guard/guard-core.mjs');
const { default: noteFs }=await import('node:fs');
const { default: noteOs }=await import('node:os');
const { footYearCheck }=await import('../src/guard/footyear.mjs');
const noteRoot=path.resolve('fixture-literal-guard');
const literalTokens=['$$','$&','$'+String.fromCharCode(96),"$'",'$1','$<name>'].join(' ');
const htmlPath=path.join(noteRoot,"cash-$$-$&-$"+String.fromCharCode(96)+"-$'.html");
const fakeTmp=path.join(noteRoot,'tmp-$&-$$');
const fakeLogDir=path.join(fakeTmp,'czek-run');
const oldNoteFns={existsSync:noteFs.existsSync,statSync:noteFs.statSync,readFileSync:noteFs.readFileSync,readdirSync:noteFs.readdirSync,mkdirSync:noteFs.mkdirSync,spawn:childProcess.spawn,tmpdir:noteOs.tmpdir};
const prevGuardLog=process.env.CZEK_GUARD_LOG;
const noteOpts={turnEdits:1,repeat:100,lazy:false,background:false,css:false,search:false,look:false,design:false,photos:false,brainstorm:false,cloneSite:false,browser:false,webai:false,codemode:false,presets:false,webCheck:false};
const noteClient={session:{promptAsync:async()=>({})}};
const closing='\n</system-reminder>';
let fakeCompilerOutput='',fakeSpawns=0;
try {
  delete process.env.CZEK_GUARD_LOG;
  noteOs.tmpdir=()=>fakeTmp;
  noteFs.readdirSync=(p,...a)=>p===fakeLogDir?[]:oldNoteFns.readdirSync(p,...a);
  noteFs.mkdirSync=(p,...a)=>{if(p===fakeLogDir)return;throw new Error('unexpected mkdir in note fixture');};
  noteFs.existsSync=p=>p===path.join(noteRoot,'tsconfig.json')||p===path.join(noteRoot,'node_modules','typescript','bin','tsc')||oldNoteFns.existsSync(p);
  noteFs.statSync=(p,...a)=>p===htmlPath?{size:40}:oldNoteFns.statSync(p,...a);
  noteFs.readFileSync=(p,...a)=>p===htmlPath?'<footer>© 2020 Demo</footer>':oldNoteFns.readFileSync(p,...a);
  childProcess.spawn=()=>{
    fakeSpawns++;
    const child=new EventEmitter();
    child.stdout=new EventEmitter();child.stderr=new EventEmitter();
    queueMicrotask(()=>{child.stdout.emit('data',Buffer.from(fakeCompilerOutput));child.emit('close',2,null);});
    return child;
  };
  syncBuiltinESMExports();
  const plugin=await CzekGuard({directory:noteRoot,client:noteClient},noteOpts);
  const filePath=path.join(noteRoot,'src','a.ts');
  const args={filePath,content:'export const x=1;'};
  async function runNote(h,tool,id,params) {
    const input={tool,sessionID:id,callID:'call-'+id};
    await h['tool.execute.before'](input,{args:params});
    const output={output:'Tool completed',metadata:{},title:'fixture'};
    await h['tool.execute.after'](input,output);
    return output.output;
  }
  fakeCompilerOutput='src/a.ts(1,1): error TS2322: literal '+literalTokens;
  const expectedReport=report({root:noteRoot,kind:'tsc',label:'tsc --noEmit'},{code:2,out:fakeCompilerOutput});
  const baseNote=new Guard(noteOpts).after('write',args,'Tool completed');
  assert.ok(baseNote.includes('You have changed'));
  const joined=await runNote(plugin,'write','literal-compiler-combined',args);
  assert.equal(joined,'Tool completed'+baseNote.slice(0,-closing.length)+'\n'+expectedReport+closing,
     'compiler replacement syntax must survive exactly, without repeating the prior note');
  const quietOpts={...noteOpts,turnEdits:100};
  const quietPlugin=await CzekGuard({directory:noteRoot,client:noteClient},quietOpts);
  const onlyCompiler=await runNote(quietPlugin,'write','literal-compiler-alone',args);
  assert.equal(onlyCompiler,'Tool completed\n\n<system-reminder>\n'+expectedReport+closing);
  fakeCompilerOutput='src/a.ts(1,1): error TS2322: '+('$'+String.fromCharCode(96)+' ').repeat(100);
  const bigReport=report({root:noteRoot,kind:'tsc',label:'tsc --noEmit'},{code:2,out:fakeCompilerOutput});
  const bigJoined=await runNote(plugin,'write','literal-compiler-repeated',args);
  assert.equal(bigJoined,'Tool completed'+baseNote.slice(0,-closing.length)+'\n'+bigReport+closing);
  assert.equal(fakeSpawns,3,'only mocked compiler invocations');
  const htmlArgs={filePath:htmlPath,content:'<footer>© 2020 Demo</footer>'};
  const htmlBase=new Guard(noteOpts).after('write',htmlArgs,'Tool completed');
  const fy=footYearCheck({tool:'write',file:htmlPath,session:'fixture',seen:new Set()});
  assert.ok(fy.includes("cash-$$-$&-$"));
  const htmlJoined=await runNote(plugin,'write','literal-footyear',htmlArgs);
  assert.equal(htmlJoined,'Tool completed'+htmlBase.slice(0,-closing.length)+'\n'+fy+closing);
  const bgOpts={...noteOpts,background:true,repeat:1,turnEdits:100};
  const bgPlugin=await CzekGuard({directory:noteRoot,client:noteClient},bgOpts);
  const bgResult=await runNote(bgPlugin,'bash','literal-background',{command:'npm run dev',workdir:noteRoot});
  // Only an owned, exact generated background wrapper avoids the extra repeat
  // reminder; a model-written script containing sleep is not exempt.
  assert.match(bgResult,/czek-guard ran this long-running command in the background/);
  assert.ok(bgResult.includes('tmp-$&-$$/czek-run/'),'log path remains literal');
  assert.equal(bgResult.split('</system-reminder>').length-1,1);
  assert.equal(fakeSpawns,3,'no bash or real subprocess executed');
  // Registered lifecycle: failure input is relative to the nested instance,
  // not worktree; a different absolute index.ts must not reset its counter.
  const instance=path.join(noteRoot,'nested');
  const fileIdentityPlugin=await CzekGuard({directory:instance,worktree:noteRoot,client:noteClient},
    {...noteOpts,autoCheck:false,footYear:false,loopStop:false,turnEdits:2,tinyEdits:2});
  const fiSession='file-identity-hook';
  let fiCount=0;
  const fiCall=(tool,sessionID=fiSession)=>({tool,sessionID,callID:'fi-'+(++fiCount)});
  const clientRel='packages/client/index.ts';
  const clientAbs=path.join(instance,'packages','client','index.ts');
  const serverAbs=path.join(instance,'packages','server','index.ts');
  const wrongBase=path.join(noteRoot,'packages','client','index.ts');
  async function fiRun(tool,args,failed=false,text=failed?'stale oldString':'ok',sessionID=fiSession,metadata={}) {
    const input=fiCall(tool,sessionID);
    await fileIdentityPlugin['tool.execute.before'](input,{args});
    if(failed){
      await fileIdentityPlugin.event({event:{type:'message.part.updated',properties:{part:{
        type:'tool',...input,state:{status:'error',input:args,error:text}
      }}}});
      return;
    }
    const out={output:text,metadata,title:'fixture'};
    await fileIdentityPlugin['tool.execute.after'](input,out);
    return out.output;
  }
  for(let i=0;i<3;i++)await fiRun('edit',{filePath:clientRel,oldString:'a'+i,newString:'b'+i},true);
  const retry={filePath:clientAbs,oldString:'x',newString:'y'};
  await assert.rejects(fiRun('edit',retry),/3 edits/);
  assert.equal(await fiRun('read',{filePath:serverAbs}),'ok');
  assert.equal(await fiRun('write',{filePath:wrongBase,content:'fixture'}),'ok');
  await assert.rejects(fiRun('edit',retry),/3 edits/);
  assert.equal(await fiRun('edit',{...retry,filePath:serverAbs}),'ok');
  await assert.rejects(fiRun('edit',retry),/3 edits/);
  await fiRun('read',{filePath:clientAbs});
  assert.equal(await fiRun('edit',{...retry,oldString:'y',newString:'x'}),'ok');
  const sameFile=await fiRun('edit',{filePath:clientRel,oldString:'x',newString:'y'});
  assert.match(sameFile,/reverses the requested text of one of your earlier edits of packages\/client\/index\.ts/);
  assert.match(sameFile,/one-line edit/);
  assert.match(sameFile,/2 times for this request/);
  assert.equal(fakeSpawns,3,'file identity checks executed no subprocess');
  // Whitespace-sensitive code through the real tool hooks. No files are edited.
  const source='packages/client/whitespace.py';
  const progressive=i=>({filePath:source,oldString:'x = "a'+' '.repeat(i)+'b"',newString:'x = "a'+' '.repeat(i+1)+'b"'});
  for(let i=1;i<=5;i++){
    const text=await fiRun('edit',progressive(i),false,'ok','exact-whitespace-edit');
    assert.doesNotMatch(text,/reverses the requested text|exact edit call/);
  }
  const last=progressive(5);
  assert.match(await fiRun('edit',{...last,oldString:last.newString,newString:last.oldString},false,'ok','exact-whitespace-edit'),/reverses the requested text/);
  for(let i=1;i<=5;i++){
    assert.equal(await fiRun('read',{filePath:source},false,'1: '+' '.repeat(i)+'return 0','exact-whitespace-read'),'1: '+' '.repeat(i)+'return 0');
    await fiRun('apply_patch',{patchText:'*** Begin Patch\n*** Update File: a.py\n@@\n-x = "ab"\n+x = "a'+' '.repeat(i)+'b"\n*** End Patch'},false,'ok','exact-whitespace-patch');
  }
  for(let i=0;i<2;i++){
    await fiRun('edit',last,false,'ERR denied','exact-result-domain');
    await fiRun('edit',last,true,'denied','exact-result-domain');
  }
  await fiRun('edit',last,false,'ERR denied','exact-result-domain');
  const sameRead={filePath:source};
  for(let i=0;i<4;i++) await fiRun('read',sameRead,false,'1:    return 0','exact-identical-read');
  await assert.rejects(fiRun('read',sameRead,false,'1:    return 0','exact-identical-read'),/exact read call/);
  assert.equal(fakeSpawns,3,'exact file signatures executed no subprocess');
  // Registered shell hooks: the same text with a different exit status or
  // truncation state is not the same observed result.
  const diffArgs={command:'git diff --quiet',workdir:instance};
  for(let i=0;i<5;i++){
    await fiRun('bash',{...diffArgs},false,'(no output)','shell-exit',{exit:i%2,truncated:false});
    await fiRun('bash',{...diffArgs},false,'same','shell-truncated',{exit:0,truncated:!!(i%2)});
  }
  for(let i=0;i<4;i++)await fiRun('bash',{...diffArgs},false,'same','shell-identical',{exit:0,truncated:false});
  await assert.rejects(fiRun('bash',{...diffArgs},false,'same','shell-identical',{exit:0,truncated:false}),/exact bash call/);
  const scope='shell-widen-overlap';
  const low={command:'npm run build | head -5',workdir:instance};
  const high={command:'npm run build | head -20',workdir:instance};
  const manual={command:'npm run build | head -200',workdir:instance};
  const x=fiCall('bash',scope),y=fiCall('bash',scope),z=fiCall('bash',scope);
  await fileIdentityPlugin['tool.execute.before'](x,{args:low});
  await fileIdentityPlugin['tool.execute.before'](y,{args:high});
  await fileIdentityPlugin['tool.execute.before'](z,{args:manual});
  assert.equal(low.command,manual.command);
  assert.equal(high.command,manual.command);
  async function completeShell(input,args){
    const out={output:'compiler output',metadata:{exit:2,truncated:true},title:'fixture'};
    await fileIdentityPlugin['tool.execute.after']({...input,args:{...args}},out);
    return out.output;
  }
  assert.doesNotMatch(await completeShell(z,manual),/widened this command/);
  const highNote=await completeShell(y,high);
  assert.match(highNote,/widened this command.*20 lines/);
  assert.doesNotMatch(highNote,/This is the full list/);
  assert.match(await completeShell(x,low),/widened this command.*5 lines/);
  assert.doesNotMatch(await completeShell(fiCall('bash',scope),manual),/widened this command/);
  // Before and after must compare the same effective timeout, not the
  // requested timeout before the existing automatic extension.
  const build={command:'npm run build',workdir:instance};
  for(let i=0;i<4;i++)await fiRun('bash',{...build},false,'same','shell-build-timeout',{exit:0,truncated:false});
  await assert.rejects(fiRun('bash',{...build},false,'same','shell-build-timeout',{exit:0,truncated:false}),/exact bash call/);
  await fiRun('bash',{...build,timeout:1200000},false,'same','shell-build-timeout',{exit:0,truncated:false});

  // Only actual simple check pipelines may be rewritten. All of these
  // command strings are simulated; no child process receives them.
  for(const command of [
    'printf "%s" "cargo check | head -5"',
    "npm run build -- --label='| head -2' | head -5",
    'cargo check || head -5',
    'cargo check | head -5 files.txt',
    'cargo check | head -5K',
    'node script.js | head -5 # make',
    'cargo check; echo x | head -5',
    'cargo rustc -- --cfg cargo check | head -5',
  ]){
    const args={command,workdir:instance};
    const input=fiCall('bash','literal-widen');
    await fileIdentityPlugin['tool.execute.before'](input,{args});
    assert.equal(args.command,command);
    assert.doesNotMatch(await completeShell(input,args),/widened this command|You ran this check/);
  }
  for(const [command,expected] of [
    ['cd /c/project && cargo check 2>&1 | head -n 5','cd /c/project && cargo check --message-format=short 2>&1 | head -n 200'],
    ['cargo clippy -- -D warnings | head -5','cargo clippy -- -D warnings | head -200'],
    ['npm run check --silent | head -5','npm run check --silent | head -200'],
  ]){
    const args={command,workdir:instance};
    const input=fiCall('bash','literal-widen-positive');
    await fileIdentityPlugin['tool.execute.before'](input,{args});
    assert.equal(args.command,expected);
    assert.match(await completeShell(input,args),/widened this command.*5 lines/);
  }

  // Actual registered hook regression: ordinary polling remains exempt, but
  // a shell action containing sleep or a log read must reach repeat detection.
  const pollPlugin=await CzekGuard({directory:instance,client:noteClient},
    {...noteOpts,autoCheck:false,loopStop:false,repeat:3});
  async function pollRun(h,command,session){
    const args={command,workdir:instance};
    const input=fiCall('bash',session);
    await h['tool.execute.before'](input,{args});
    assert.equal(args.command,command);
    const out={output:'same',metadata:{exit:0,truncated:false},title:'fixture'};
    await h['tool.execute.after']({...input,args:{...args}},out);
    return out.output;
  }
  for(const command of ['printf "%s" "sleep 1;"','sleep 1; npm run check',
      'tail -20 build.log && npm run test','cat build.log; git status']){
    for(let i=1;i<=4;i++){
      const out=await pollRun(pollPlugin,command,'not-poll-'+command);
      if(i===3)assert.match(out,/same result each time/);
    }
    await assert.rejects(pollRun(pollPlugin,command,'not-poll-'+command),/exact bash call/);
  }
  for(const command of ['sleep 30; tail -20 build.log','cat "C:/Project Files/build.log"',
      'tail -n 80 "C:/Project Files/ready.log"']){
    for(let i=0;i<8;i++)assert.equal(await pollRun(pollPlugin,command,'real-poll-'+command),'same');
  }

  // Generated wrapper identity is not inferred from its content. A different
  // session using the same call ID, a changed workdir, or replay cannot consume
  // the owning session's receipt or gain the background exception.
  const launchArgs={command:'npm run dev',workdir:instance};
  const launchInput=fiCall('bash','owned-background');
  await bgPlugin['tool.execute.before'](launchInput,{args:launchArgs});
  assert.notEqual(launchArgs.command,'npm run dev');
  const finishLaunch=async(input,args)=>{
    const out={output:'same',metadata:{exit:0,truncated:false},title:'fixture'};
    await bgPlugin['tool.execute.after']({...input,args:{...args}},out);
    return out.output;
  };
  const foreign=await finishLaunch({...launchInput,sessionID:'foreign-background'},launchArgs);
  assert.match(foreign,/same result each time/);
  assert.doesNotMatch(foreign,/ran this long-running command/);
  const own=await finishLaunch(launchInput,launchArgs);
  assert.match(own,/ran this long-running command/);
  assert.doesNotMatch(own,/same result each time/);
  const replay=await finishLaunch(launchInput,launchArgs);
  assert.doesNotMatch(replay,/ran this long-running command/);
  const changedInput=fiCall('bash','changed-background');
  const changedArgs={command:'npm run dev',workdir:instance};
  await bgPlugin['tool.execute.before'](changedInput,{args:changedArgs});
  const changed=await finishLaunch(changedInput,{...changedArgs,workdir:noteRoot});
  assert.match(changed,/same result each time/);
  assert.doesNotMatch(changed,/ran this long-running command/);

  assert.equal(fakeSpawns,3,'shell checks never ran a command');
} finally {
  noteFs.existsSync=oldNoteFns.existsSync;noteFs.statSync=oldNoteFns.statSync;
  noteFs.readFileSync=oldNoteFns.readFileSync;noteFs.readdirSync=oldNoteFns.readdirSync;
  noteFs.mkdirSync=oldNoteFns.mkdirSync;childProcess.spawn=oldNoteFns.spawn;noteOs.tmpdir=oldNoteFns.tmpdir;
  if(prevGuardLog===undefined)delete process.env.CZEK_GUARD_LOG;else process.env.CZEK_GUARD_LOG=prevGuardLog;
  syncBuiltinESMExports();
}
console.log('literal composed guard reminders: ok');
