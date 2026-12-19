import assert from 'node:assert/strict';
import {acceptance} from '../src/guard/acceptance.mjs';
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
