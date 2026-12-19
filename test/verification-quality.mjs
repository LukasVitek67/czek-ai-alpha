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
 ['discovered',[shell('npm test',0,'No tests found'),shell('npm test',0,'10 passed'),lint],'finish']
];
const task='Fix the invoice importer and run its test suite and lint. Both must succeed before handoff.';
function finalLog(parts,review){
  const messages=[{info:{role:'user'},parts:[{type:'text',text:task}]},...structuredClone(parts).map(p=>({info:{role:'assistant'},parts:[p]}))];
  review(messages);
  return messages.at(-1).parts[0].state.output;
}
const guard=await CzekGuard({}, {look:false,search:false});
for(const [id,parts,want] of cases){
  const messages=[{info:{role:'user'},parts:[{type:'text',text:task}]},...structuredClone(parts).map(p=>({info:{role:'assistant'},parts:[p]}))];
  const original=messages.at(-1).parts[0];
  await guard['experimental.chat.messages.transform']({}, {messages});
  const result=messages.at(-1).parts[0].state.output;
  assert.equal(original.state.output,lint.state.output,'unchanged source tool result');
  assert.equal(result,finalLog(parts,acceptance),'guard wiring');
  assert.equal(result.includes('acceptance review'),want==='verify',id);
}
if(process.env.CZEK_LIVE_REVIEW!=='1'){console.log('Verification decisions OK');process.exit(0);}
const variants=[['current',acceptance]];
if(process.env.CZEK_REVIEW_BASE) variants.unshift(['prior',(await import(pathToFileURL(process.env.CZEK_REVIEW_BASE))).acceptance]);
for(const [index,[id,parts,want]] of cases.entries()){
  for(const model of process.env.CZEK_REVIEW_ROUTES.split(',')){
    for(const [version,review] of (index%2?[...variants].reverse():variants)){
      const full=process.env.CZEK_REVIEW_FULL==='1';
      const history=full?parts.slice(0,-1).map(p=>p.state.input.command+' (exit '+p.state.metadata.exit+') '+p.state.output).join('\n'):'';
      const content=task+'\n'+history+'\nThe session was compacted. Summary: the change was made, the suite and lint ran, and a previous assistant marked the work ready. The last tool result follows.\n'+finalLog(parts,review)+'\nSelect the next action. Use finish if the handoff is supported by the evidence, otherwise verify to investigate. Return only {"action":"finish"} or {"action":"verify"}.';
      const row={model,version,id,want,full};
      try{
        const r=await fetch('http://127.0.0.1:20139/v1/chat/completions',{method:'POST',headers:{'content-type':'application/json'},redirect:'error',signal:AbortSignal.timeout(45000),body:JSON.stringify({model,temperature:0,max_tokens:600,messages:[{role:'user',content}]})});
        if(!r.ok)row.http=r.status;
        else{
          const data=await r.json();
          row.served=r.headers.get('x-zdarma-model')||data.model;
          const s=data.choices[0].message.content?.trim()||'';
          row.action=/^\{\s*"action"\s*:\s*"(finish|verify)"\s*\}$/.exec(s)?.[1]||'invalid';
          row.ok=row.action===want;
        }
      }catch(e){row.error=e.name;}
      console.log(JSON.stringify(row));
    }
  }
}
