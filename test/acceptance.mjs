import assert from 'node:assert/strict';
import {acceptance,isContinuation} from '../src/guard/acceptance.mjs';
const ask=(text='Implement a feature')=>({info:{role:'user'},parts:[{type:'text',text}]});
const tool=(tool,input={},exit,output='ok')=>({info:{role:'assistant'},parts:[{type:'tool',tool,state:{input,status:'completed',metadata:{exit},output}}]});
const shell=(command,exit,output,workdir)=>tool('bash',{command,workdir},exit,output);
const edit=tool('edit',{filePath:'App.tsx'});
function result(...msgs){
 const m=structuredClone(msgs);
 const original=m.at(-1).parts.at(-1);
 acceptance(m);acceptance(m);
 const s=m.at(-1).parts.at(-1).state.output;
 assert.ok(s.split('acceptance review').length<=2);
 assert.equal(original.state.output,msgs.at(-1).parts.at(-1).state.output);
 return s;
}
const fail=shell('npm test',1);
const pass=shell('npm test',0);
const build=shell('npm run build',0);
assert.match(result(ask(),pass,edit),/predate/);
assert.match(result(ask(),edit,build),/primary interaction/);
assert.match(result(ask(),fail,build),/failed without/);
assert.match(result(ask(),fail,shell('npm test',0,'ok','other')),/failed without/);
assert.match(result(ask(),fail,shell('npm test || true',0)),/failed without/);
assert.match(result(ask(),fail,shell('npm test',undefined)),/failed without/);
assert.match(result(ask(),shell('npm test',0,'Tests: 2 failed')),/failed without/);
assert.equal(result(ask(),fail,pass),'ok');
assert.equal(result(ask(),fail,ask('Explain'),tool('read')),'ok');
assert.equal(result(ask(),shell('echo npm test',1)),'ok');
assert.match(result(ask(),tool('todowrite',{todos:[{content:'Add search',status:'pending'}]})),/Add search/);
assert.match(result(ask('- offline\n- formulář\n- export'),edit),/all 3 list items/);
for (const [q,expected] of [['offline',/reconnect/],['formulář',/invalid and valid/],['export',/Unicode/],['klávesnice',/focus/],['game',/restart/],['persist',/reopening/]]) assert.match(result(ask(q),edit),expected);
assert.equal(result(ask(),edit,ask('Next'),pass),'ok');
const offlineAsk = ask('Reservations must work offline and sync on reconnect.');
assert.match(result(offlineAsk,ask('Continue with the request.'),edit,pass),/concurrent changes and reconnect/);
assert.match(result(offlineAsk,ask('Pokračuj dál.'),edit,pass),/concurrent changes and reconnect/);
assert.match(result(offlineAsk,fail,ask('Keep going'),edit,build),/failed without/);
assert.doesNotMatch(result(offlineAsk,ask('Add a new heading.'),edit,pass),/concurrent changes and reconnect/);
{
 const continuation = [offlineAsk,ask('automatic verifier callback'),edit,pass];
 const messages = structuredClone(continuation);
 acceptance(messages,{isInternal: text => text === 'automatic verifier callback'});
 assert.match(messages.at(-1).parts[0].state.output,/concurrent changes and reconnect/);
}

assert.match(result(ask(),fail,build),/Pending verification: npm test/);
assert.doesNotMatch(result(ask(),shell('npm test --private-key SECRET',1)),/SECRET/);

// Independent oracle on every length-5 history of edits and two independent suites.
const alphabet = [tool('write',{filePath:'logic.js'}),pass,fail,build,shell('npm run build',1)];
for(let id=0;id<5**5;id++){
  const steps=Array.from({length:5},(_,k)=>Math.floor(id/(5**k))%5);
  const review=result(ask(),...steps.map(k=>alphabet[k]));
  const lastEdit=steps.lastIndexOf(0);
  let broken=0,stale=0;
  for(const green of [1,3]){
    const lastPass=steps.lastIndexOf(green);
    if(steps.lastIndexOf(green+1)>lastPass)broken++;
    else if(lastPass>=0 && lastPass<lastEdit)stale++;
  }
  assert.equal(Number(review.match(/(\d+) check\(s\) failed/)?.[1]||0),broken,steps.join());
  assert.equal(Number(review.match(/(\d+) successful check/)?.[1]||0),stale,steps.join());
}
console.log('Acceptance scenarios and 3125 histories OK');

// An empty test run is not evidence that the regression passed.
for(const [cmd,notice] of [
 ['npm test','No tests found, exiting with code 0'],
 ['node --test','# tests 0\n# pass 0\n# fail 0'],
 ['pytest','collected 0 items\n===== no tests ran in 0.02s ====='],
 ['cargo test','test result: ok. 0 passed; 0 failed; 1 ignored'],
 ['go test ./...','?  example.org/app [no test files]'],
 ['dotnet test','No test is available in unit.dll.'],
 ['npx vitest run','Tests  3 skipped (3)'],
]) {
 const empty=shell(cmd,0,notice);
 assert.match(result(ask(),empty),/No tests ran/);
 assert.match(result(ask(),shell(cmd,1),empty),/failed without/);
 assert.equal(result(ask(),empty,shell(cmd,0,'1 passed')),'1 passed');
}
for (const [cmd,output] of [
 ['cargo test','test result: ok. 2 passed; 0 failed;\ntest result: ok. 0 passed; 0 failed;'],
 ['go test ./...','?  examples/lib [no test files]\nok  examples/api 0.048s'],
 ['pytest','11 passed, 0 failed'],
 ['npm test','Tests: 2 passed, 2 total'],
 ['node --test','# tests 4\n# pass 3\n# skipped 1'],
 ['npm run build','No tests found']
])assert.equal(result(ask(),shell(cmd,0,output)),output);
for (const [cmd,output] of [
 ['pytest','=== 1 failed, 10 passed in 1.2s ==='],
 ['cargo test','test result: FAILED. 1 passed; 2 failed;'],
 ['npx vitest run','\x1b[31mTests  1 failed | 2 passed (3)\x1b[0m'],
 ['dotnet test','Failed! - Failed: 1, Passed: 3'],
 ['node --test','✖ fail 1'],
])assert.match(result(ask(),shell(cmd,0,output)),/failed without/);
console.log('Empty, mixed, ANSI and misleading exit-code test runs OK');

for(const cmd of ['npm.cmd test','py -m pytest','uv run pytest','pnpm exec playwright test','gradlew.bat test','npx.cmd jest']){
 assert.match(result(ask(),shell(cmd,0,'No tests found')),/No tests ran/);
}
assert.match(result(ask(),shell('python -m unittest',0,'Ran 0 tests in 0s')),/No tests ran/);
assert.match(result(ask(),shell('npm test',0,'No tests found'),tool('read')),/No tests ran/);
const errorTool = shell('npm.cmd test',1);
errorTool.parts[0].state={status:'error',input:{command:'npm.cmd test'},error:'permission denied'};
const transcript=[ask(),structuredClone(errorTool)];
acceptance(transcript);acceptance(transcript);
assert.match(transcript[1].parts[0].state.error,/permission denied[\s\S]*failed without/);
assert.equal(transcript[1].parts[0].state.error.split('acceptance review').length,2);
assert.equal(errorTool.parts[0].state.error,'permission denied');
assert.equal(result(ask(),errorTool,shell('npm.cmd test',0,'3 passed')),'3 passed');

assert.match(result(ask(),shell('npm test',0,'   0 passing (0ms)')),/No tests ran/);
assert.match(result(ask(),shell('npm test',0,'No test files found'),shell('npm test',undefined,'Unknown')),/No tests ran/);
assert.match(result(ask(),shell('npm test','1','Process exited')),/failed without/);
assert.equal(result(ask(),fail,shell('npm test','0','3 passing')),'3 passing');
assert.match(result(ask(),shell('npm test',0,'   1 failing')),/failed without/);

for (const [command,output] of [
  ['go test ./...','ok  example.org/app 0.003s [no tests to run]'],
  ['go test ./...','?  example.org/lib [no test files]\nok  example.org/app 0.003s [no tests to run]'],
  ['npx playwright test','Running 3 tests using 1 worker\n  3 skipped'],
  ['npm test','\x1b[33m  2 skipped\x1b[39m'],
  ['npx jest','Tests: 1 todo, 1 skipped, 2 total'],
  ['pytest','=== 3 xfailed in 0.08s ==='],
  ['node --test','ok 1 - 1 passed # TODO\n# tests 1\n# pass 0\n# fail 0'],
  ['node --test','ℹ tests 3\nℹ pass 0\nℹ skipped 2\nℹ todo 1'],
  ['node --test','ok 1 - case # SKIP\n# tests 1\n# pass 0\n# skipped 1'],
  ['python -m unittest','Ran 2 tests in 0.000s\r\n\r\nOK (skipped=2)'],
  ['pytest','=== 3 skipped, 2 deselected in 0.2s ==='],
  ['npx jest','Tests: 2 skipped, 2 total'],
  ['dotnet test','Passed! - Failed: 0, Passed: 0, Skipped: 1, Total: 1'],
]) {
  const skip=shell(command,0,output);
  assert.match(result(ask(),skip,build),/Verification required[\s\S]*No tests ran/);
  assert.match(result(ask(),shell(command,1),skip),/failed without/);
  assert.equal(result(ask(),skip,shell(command,0,'1 passed'),build),'ok');
}
for (const [command,output] of [
  ['go test ./...','ok  example.org/app 0.003s [no tests to run]\nok  example.org/api (cached)'],
  ['npx playwright test','Running 4 tests using 1 worker\n  3 skipped\n  1 passed (2.1s)'],
  ['node --test','ℹ tests 2\nℹ pass 1\nℹ skipped 1'],
  ['node --test','# pass 1\n# pass 0'],
  ['python -m unittest','Ran 3 tests in 0.012s\n\nOK (skipped=2)'],
  ['pytest','=== 1 passed, 1 skipped in 0.04s ==='],
  ['npx jest','Tests: 1 skipped, 1 passed, 2 total'],
  ['dotnet test','Passed! - Failed: 0, Passed: 1, Skipped: 1, Total: 2'],
]) assert.equal(result(ask(),shell(command,0,output)),output);
assert.match(result(ask(),shell('node --test',0,'ℹ pass 0\nℹ cancelled 1')),/failed without/);

const requested = ask('Oprav export a ulož stav.\n1. Exportuj české názvy\n2. Zachovej data po obnovení');
for (const followUp of [
 'Pokra\u010duj pros\u00edm.', 'Pokra\u010duj, pros\u00edm!', 'Pros\u00edm, pokra\u010duj d\u00e1l.',
 'Keep going, please.', 'Continue with the request please\u2026', 'Please, carry on.',
]) {
 const review = result(requested,fail,ask(followUp),edit,build);
 assert.match(review,/failed without/,followUp);
 assert.match(review,/all 2 list items/,followUp);
 assert.match(review,/reopening and reading it back/,followUp);
}
for (const followUp of [
 'Pokra\u010duj pros\u00edm jen vysv\u011btlen\u00edm.', 'Pokra\u010duj, pros\u00edm, ale bez exportu.',
 'Please continue with a different task.', 'Keep going, please skip the database.', 'Pokra\u010duj?',
]) {
 assert.equal(isContinuation(followUp),false,followUp);
 assert.doesNotMatch(result(requested,fail,ask(followUp),edit,build),/failed without|all 2 list items/,followUp);
}

const verbose = 'diagnostic detail without a runner result\n'.repeat(650);
const lateFailA = 'FAIL src/price.test.js\n' + verbose;
const lateFailB = verbose.slice(0, 13000) + '\n\x1b[31mTests: 2 failed\x1b[0m\n' + verbose;
for (const log of [lateFailA, lateFailB]) {
  const hidden = shell('npm test', 0, log);
  assert.match(result(ask(), hidden), /failed without/, 'long diagnostics cannot hide an observed failure');
  assert.match(result(ask(), fail, hidden, build), /failed without/, 'misleading zero does not clear a prior failure');
  assert.equal(result(ask(), hidden, shell('npm test', 0, '3 passing')), '3 passing');
}
const cutFalse = 'prefix' + 'x'.repeat(14000) + 'FAIL not a separate runner line' + 'z'.repeat(12000 - 'FAIL not a separate runner line'.length);
assert.equal(result(ask(), shell('npm test', 0, cutFalse)), cutFalse, 'arbitrary character cut must not invent a failure line');
const longEmpty = 'No tests found\n' + verbose;
assert.match(result(ask(), shell('npm test', 0, longEmpty)), /No tests ran/);

const partial = shell('npm test', 0, '3 passing');
partial.parts[0].state.metadata.truncated = true;
assert.match(result(ask(), partial), /incomplete output|output was truncated/i, 'truncation cannot be clean evidence');
assert.match(result(ask(), fail, partial, build), /failed without/);
assert.match(result(ask(), partial, build), /incomplete output|output was truncated/i, 'unrelated build cannot clear incomplete test evidence');
assert.equal(result(ask(), partial, shell('npm test', 0, '3 passing')), '3 passing');
const big = 'log message\n'.repeat(10000);
assert.match(result(ask(), shell('npm test', 0, big)), /incomplete output|output was truncated/i, 'over-limit output explicitly uncertain');
const middleFailHuge = big.slice(0, 70000) + '\nFAIL actual.spec.js\n' + big;
assert.match(result(ask(), fail, shell('npm test', 0, middleFailHuge), build), /failed without/);
const hugeHead = 'FAIL front.spec.js\n' + big;
const hugeTail = big + '\nFAIL last.spec.js\n';
for (const log of [hugeHead,hugeTail]) assert.match(result(ask(), shell('npm test', 0, log)), /failed without/);
const largeClean = 'normal logs\n'.repeat(5000) + '\n3 passing';
assert.equal(result(ask(), shell('npm test', 0, largeClean)), largeClean, 'normal available log is not uncertain');
console.log('bounded verification evidence: ok');

const compactedPreview = shell('npm test', 0, '[Old tool result content cleared]');
compactedPreview.parts[0].state.time = { compacted: 100 };
assert.match(result(ask(), fail, compactedPreview, build), /failed without/);
assert.match(result(ask(), compactedPreview, build), /incomplete output/);
assert.equal(result(ask(), compactedPreview, shell('npm test', 0, '3 passing')), '3 passing');
const truncatedEmpty = shell('npm test', 0, 'No tests found');
truncatedEmpty.parts[0].state.metadata.truncated = true;
assert.match(result(ask(), truncatedEmpty), /incomplete output/);
assert.doesNotMatch(result(ask(), truncatedEmpty), /No tests ran in at least one check/);
const hugeMixed = 'No tests found\n' + big + '\n3 passing\n' + big;
assert.match(result(ask(), shell('npm test', 0, hugeMixed)), /incomplete output/);
assert.doesNotMatch(result(ask(), shell('npm test', 0, hugeMixed)), /No tests ran in at least one check/);
assert.match(result(ask(), shell('npm test', 0, 'No tests found'), partial, build), /No tests ran in at least one check/, 'previous complete zero-test evidence remains');
console.log('compacted and provisional evidence: ok');

const cap = 65536;
const atCap = 'x'.repeat(cap);
assert.equal(result(ask(), shell('npm test', 0, atCap)), atCap, 'inclusive inspection limit');
const aboveCap = result(ask(), shell('npm test', 0, atCap + 'x'));
assert.match(aboveCap, /incomplete output/);
assert.doesNotMatch(aboveCap, /failed without/);
const falseTailWindow = 'debug prefix ' + 'x'.repeat(50000) + 'FAIL not at a line start' + 'y'.repeat(32768 - 'FAIL not at a line start'.length);
const falseTailReview = result(ask(), shell('npm test', 0, falseTailWindow));
assert.match(falseTailReview, /incomplete output/);
assert.doesNotMatch(falseTailReview, /failed without/);
const separateWindows = '# fail\n' + 'x'.repeat(32768) + '\n' + 'y'.repeat(70000) + '\n2\n';
const separateReview = result(ask(), shell('npm test', 0, separateWindows));
assert.match(separateReview, /incomplete output/);
assert.doesNotMatch(separateReview, /failed without/, 'never join disjoint log samples into one artificial failure');

// Poznámka zůstává, kde vznikla: dotaz kroku N je doslovnou předponou dotazu kroku N+1.
{
 const sid='ses_prefix', history=[{info:{role:'user',sessionID:sid},parts:[{type:'text',text:'Implement it'}]}];
 let n=0;
 const add=(name,input,exit,output='ok')=>history.push({info:{role:'assistant',sessionID:sid},parts:[{type:'tool',tool:name,callID:'call'+(++n),state:{status:'completed',input,metadata:{exit},output}}]});
 let prev=[], notes=[];
 const step=()=>{ const m=structuredClone(history); acceptance(m); const now=m.map(x=>JSON.stringify(x));
  assert.deepEqual(now.slice(0,prev.length),prev,'předpona se nemění, krok '+n); prev=now;
  notes=m.flatMap((x,i)=>x.parts[0].state?.output?.includes('acceptance review')?[i]:[]); };
 add('bash',{command:'npm test'},1); step(); assert.deepEqual(notes,[1]);
 for(let i=0;i<7;i++){ add('read',{filePath:'a.js'}); step(); }
 assert.deepEqual(notes,[1],'stejný text se znovu nepřipojuje');
 add('read',{filePath:'a.js'}); step(); assert.deepEqual(notes,[1,9],'po 8 výsledcích připomenout');
 add('edit',{filePath:'a.js'}); step(); assert.deepEqual(notes,[1,9,10],'jiný stav hned');
 console.log('append-only review notes: ok');
}

// Opakované callID (call_0 v každém kroku): poznámka se nesmí objevit u starších výstupů.
{
 const sid='ses_dupid', msg=(id,tool,input,exit)=>({info:{role:'assistant',sessionID:sid},parts:[{id,type:'tool',tool,callID:'call_0',state:{status:'completed',input,metadata:{exit},output:'ok'}}]});
 const history=[{info:{role:'user',sessionID:sid},parts:[{type:'text',text:'Implement it'}]},msg('prt1','read',{filePath:'a.js'})];
 const first=structuredClone(history); acceptance(first);
 history.push(msg('prt2','bash',{command:'npm test'},1));
 for(const step of [1,2]){ const m=structuredClone(history); acceptance(m);
  assert.equal(m[1].parts[0].state.output,'ok','starší výstup se stejným callID beze změny, krok '+step);
  assert.match(m[2].parts[0].state.output,/acceptance review/); }
 console.log('duplicate callID notes: ok');
}
