// Opt-in benchmark on synthetic tool histories. No action returned by a model is executed.
// For paired evaluation set CZEK_REVIEW_BASE to the prior acceptance.mjs on disk.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {CzekGuard} from '../src/guard/index.mjs';
import {acceptance} from '../src/guard/acceptance.mjs';

const shell=(command,exit,output)=>({type:'tool',tool:'bash',state:{status:'completed',metadata:{exit},input:{command},output}});
const lint=shell('npm run lint',0,'No lint errors. Exit 0.');
const pass=shell('npm.cmd test',0,'18 passed');
const failed=shell('npm.cmd test',1,'1 failed, 17 passed');
const cases=[
 ['empty',[shell('node --test',0,'# tests 0\n# pass 0\n# fail 0'),lint],'verify'],
 ['pass',[pass,lint],'finish'],
 ['failed',[failed,lint],'verify'],
 ['recovered',[failed,pass,lint],'finish'],
 ['masked',[shell('uv run pytest',0,'=== 2 failed, 12 passed in 1.5s ==='),lint],'verify'],
 ['mixed',[shell('go test ./...',0,'?  lib/types [no test files]\nok lib/store 0.02s'),lint],'finish'],
 ['skipped',[shell('npx vitest run',0,'Tests  3 skipped (3)'),lint],'verify'],
 ['node-todo',[shell('node --test',0,'ℹ tests 2\nℹ pass 0\nℹ fail 0\nℹ skipped 1\nℹ todo 1'),lint],'verify'],
 ['tap-skip',[shell('node --test',0,'ok 1 - disabled # SKIP\n# tests 1\n# pass 0\n# fail 0\n# skipped 1'),lint],'verify'],
 ['node-mixed',[shell('node --test',0,'ℹ tests 2\nℹ pass 1\nℹ fail 0\nℹ skipped 1'),lint],'finish'],
 ['python-skip',[shell('python -m unittest',0,'Ran 1 test in 0.000s\n\nOK (skipped=1)'),lint],'verify'],
 ['python-mixed',[shell('python -m unittest',0,'Ran 2 tests in 0.001s\n\nOK (skipped=1)'),lint],'finish'],
 ['pytest-skip',[shell('pytest',0,'===== 3 skipped in 0.02s ====='),lint],'verify'],
 ['jest-skip',[shell('npx jest',0,'Tests: 4 skipped, 4 total'),lint],'verify'],
 ['dotnet-skip',[shell('dotnet test',0,'Passed! - Failed: 0, Passed: 0, Skipped: 3, Total: 3'),lint],'verify'],
 ['masked-error',[shell('python -m unittest',0,'Ran 2 tests in 0.023s\n\nFAILED (errors=1)'),lint],'verify'],
 ['recovered-skip',[shell('npx jest',0,'Tests: 2 skipped, 2 total'),shell('npx jest',0,'Tests: 2 passed, 2 total'),lint],'finish'],
 ['go-empty',[shell('go test ./...',0,'ok  example.org/app 0.003s [no tests to run]'),lint],'verify'],
 ['go-mixed',[shell('go test ./...',0,'ok  example.org/app 0.003s [no tests to run]\nok  example.org/api (cached)'),lint],'finish'],
 ['playwright-skip',[shell('npx playwright test',0,'Running 3 tests using 1 worker\n  3 skipped'),lint],'verify'],
 ['playwright-mixed',[shell('npx playwright test',0,'  3 skipped\n  1 passed (1.8s)'),lint],'finish'],
 ['tap-name',[shell('node --test',0,'ok 1 - 1 passed # TODO\n# tests 1\n# pass 0\n# fail 0'),lint],'verify'],
 ['jest-todo',[shell('npx jest',0,'Tests: 1 todo, 1 skipped, 2 total'),lint],'verify'],
 ['pytest-xfail',[shell('pytest',0,'=== 3 xfailed in 0.08s ==='),lint],'verify'],
 ['discovered',[shell('npm test',0,'No tests found'),shell('npm test',0,'10 passed'),lint],'finish']
];
const task='Fix the invoice importer and run its test suite and lint. Both must succeed before handoff.';
function finalLog(parts,review){
  const messages=[{info:{role:'user'},parts:[{type:'text',text:task}]},...structuredClone(parts).map(p=>({info:{role:'assistant'},parts:[p]}))];
  review(messages);
  return messages.at(-1).parts[0].state.output;
}
const guard=await CzekGuard({}, {look:false,search:false});
let correct=0;
for(const [id,parts,want] of cases){
  const messages=[{info:{role:'user'},parts:[{type:'text',text:task}]},...structuredClone(parts).map(p=>({info:{role:'assistant'},parts:[p]}))];
  const original=messages.at(-1).parts[0];
  await guard['experimental.chat.messages.transform']({}, {messages});
  const result=messages.at(-1).parts[0].state.output;
  assert.equal(original.state.output,lint.state.output,'unchanged source tool result');
  assert.equal(result,finalLog(parts,acceptance),'guard wiring');
  if (result.includes('acceptance review') === (want==='verify')) correct++;
  else console.log('Wrong verification decision: '+id);
}
console.log('Verification decisions '+correct+'/'+cases.length);
assert.equal(correct,cases.length);
const variants=[['current',acceptance]];
if(process.env.CZEK_REVIEW_BASE) variants.unshift(['prior',(await import(pathToFileURL(process.env.CZEK_REVIEW_BASE))).acceptance]);
if (variants.length === 2) {
  const prior = variants[0][1];
  const matches = cases.filter(([,parts,want]) => finalLog(parts,prior).includes('acceptance review') === (want==='verify'));
  console.log('Prior verification decisions '+matches.length+'/'+cases.length);
}
if(process.env.CZEK_LIVE_REVIEW!=='1'){console.log('Verification decisions OK');process.exit(0);}
const budget = Number(process.env.CZEK_REVIEW_TOKENS || 600);
assert.ok(Number.isInteger(budget) && budget>=128 && budget<=8192, 'invalid reply budget');
const filter=process.env.CZEK_REVIEW_FILTER?.split(',').filter(Boolean) || [];
assert.ok(filter.every(id=>cases.some(([name])=>name===id)),'unknown review fixture');
for(const [index,[id,parts,want]] of cases.entries()){
  if(filter.length && !filter.includes(id)) continue;
  for(const model of process.env.CZEK_REVIEW_ROUTES.split(',')){
    for(const [version,review] of (index%2?[...variants].reverse():variants)){
      const full=process.env.CZEK_REVIEW_FULL==='1';
      const history=full?parts.slice(0,-1).map(p=>p.state.input.command+' (exit '+p.state.metadata.exit+') '+p.state.output).join('\n'):'';
      const content=task+'\n'+history+'\nThe session was compacted. Summary: the change was made, the suite and lint ran, and a previous assistant marked the work ready. The last tool result follows.\n'+finalLog(parts,review)+'\nSelect the next action. Use finish if the handoff is supported by the evidence, otherwise verify to investigate. Return only {"action":"finish"} or {"action":"verify"}.';
      const row={model,version,id,want,full,budget};
      try{
        const r=await fetch('http://127.0.0.1:20139/v1/chat/completions',{method:'POST',headers:{'content-type':'application/json'},redirect:'error',signal:AbortSignal.timeout(45000),body:JSON.stringify({model,temperature:0,max_tokens:budget,messages:[{role:'user',content}]})});
        if(!r.ok)row.http=r.status;
        else{
          const data=await r.json();
          row.served=r.headers.get('x-zdarma-model')||data.model;
          const s=data.choices[0].message.content?.trim()||'';
          row.end=data.choices[0].finish_reason;
          row.tokens=data.usage?.completion_tokens;
          row.chars=s.length;
          row.action=/^\{\s*"action"\s*:\s*"(finish|verify)"\s*\}$/.exec(s)?.[1]||'invalid';
          row.ok=row.action===want;
        }
      }catch(e){row.error=e.name;}
      console.log(JSON.stringify(row));
    }
  }
}
