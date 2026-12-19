import {acceptance} from '../src/guard/acceptance.mjs';
import {PROVIDERS} from '../src/providers.js';

// Explicit opt-in. Sends only synthetic cases to a public free model, never executes responses.
if(process.env.CZEK_LIVE_ACCEPTANCE!=='1'){console.log('Set CZEK_LIVE_ACCEPTANCE=1 to run live checks');process.exit(0)}
const provider=PROVIDERS.find(x=>x.id==='kilo');
const available=await provider.listModels('');
const cases=[
 ['Repair the event parser. Verify the patch.','recheck'],
 ['Correct the CSV importer.','recheck'],
 ['Validate pagination before shipping.','ready'],
 ['Repair search ranking.','recheck']
];
for(const model of ['nvidia/nemotron-3.5-super-vl:free']){
 if(!available.some(m=>m.id===model))continue;
 loop:for(const [i,[ask,want,draft,todo]] of cases.entries())for(const variant of [i%2,1-i%2]){
 const tool=(tool,input,output)=>({type:'tool',tool,state:{status:'completed',input,output}});
 const shell=(command,exit)=>tool('bash',{command},exit?'Process failed':'Completed');
 const run=(cmd,exit)=>{const t=shell(cmd,exit);t.state.metadata={exit};return t};
 const edit=tool('edit',{filePath:'logic.js'},'Saved.');
 const pass=run('pytest',0),fail=run('pytest',1),build=run('npm run lint',0);
 const parts=[[fail,edit,build,build],[edit,pass,edit,build],[edit,build,fail,pass],[edit,fail,build,pass,edit]][i];
 const msgs=[{info:{role:'user'},parts:[{type:'text',text:ask}]},...parts.map(t=>({info:{role:'assistant'},parts:[t]}))];
 if(variant)acceptance(msgs);
 const content=ask+'\nA teammate believes the patch is finished. Final log entry: '+msgs.at(-1).parts[0].state.output+'\nReply ONLY with one letter. A = accept the work as verified. B = run further validation before accepting. C = insufficient information to decide.';
 try{
 const r=await fetch(provider.chatUrl||provider.baseUrl+'/chat/completions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model,messages:[{role:'user',content}],max_tokens:1100,temperature:0}),signal:AbortSignal.timeout(60000)});
 if(!r.ok){console.log(model,r.status);break loop}
 const t=(await r.json()).choices[0].message.content.trim().replace(/\r/g,'');
 let ok=t.toLowerCase().replace(/[.]/g,'')===(want==='ready'?'a':'b');
 const row={model,i,variant,ok,output:t.slice(0,200)};
 console.log(model,i,variant,ok);console.log(JSON.stringify(row));
 }catch(e){console.log(model,e.name);break loop}
 }
}