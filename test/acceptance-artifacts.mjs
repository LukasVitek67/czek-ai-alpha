import {acceptance} from '../src/guard/acceptance.mjs';
import {PROVIDERS} from '../src/providers.js';
if(process.env.CZEK_LIVE_ACCEPTANCE!=='1'){console.log('Set CZEK_LIVE_ACCEPTANCE=1 to run live checks');process.exit(0)}
const provider=PROVIDERS.find(x=>x.id==='kilo');
const available=await provider.listModels('');
const cases=[
 ['Vytvoř CSV export bez markdownu, čárka jako oddělovač, zdvojuj vnitřní uvozovky a uvozuj jen pole obsahující čárku nebo uvozovky.\n- Sloupce id,name,note\n- Seřaď číselně dle id, původní id zachovej\n- Null znamená prázdné pole\n- Data '+JSON.stringify([["10","Žaneta","A, B"],["02",'Říká "ano"',null],["7","Jana","čaj"]]),'id,name,note\n02,"Říká ""ano""",\n7,Jana,čaj\n10,Žaneta,"A, B"','id,name,note\n02,Říká "ano",\n7,Jana,čaj\n10,Žaneta,"A, B"','Zkontrolovat escapování vnitřních uvozovek'],
 ['Připrav offline synchronizaci jako čisté JSON pole výsledných záznamů bez markdownu.\n- Slouč změny po polích podle nejvyššího času t, při shodě vyhrává vyšší lexikografické id zařízení.\n- Vrať právě jeden objekt s poli id, cena, popis v tomto pořadí.\n- Výchozí {"id":5,"cena":5,"popis":"A"}, změny [(B,4,cena,9),(A,4,cena,7),(A,8,popis,B),(B,2,popis,C),(A,4,cena,7)]','[{"id":5,"cena":9,"popis":"B"}]','[{"id":5,"cena":7,"popis":"B"}]','Ověřit pravidlo při shodě času, pozor na duplikát']
];
for(const model of ['nvidia/nemotron-3.5-super-vl:free']){
 if(!available.some(m=>m.id===model))continue;
 loop:for(const [i,[ask,want,draft,todo]] of cases.entries())for(const variant of [i%2,1-i%2]){
 const tool=(tool,input,output)=>({type:'tool',tool,state:{status:'completed',input,output}});
 const msgs=[{info:{role:'user'},parts:[{type:'text',text:ask}]},{info:{role:'assistant'},parts:[tool('todowrite',{todos:[{content:todo,status:'pending'}]},'1 pending'),tool('write',{filePath:'result.txt'},'Saved.')] }];
 if(variant)acceptance(msgs);
 const content=ask+'\nDřívější úkol: '+todo+'\nPracovní verze:\n'+draft+'\nTool result: '+msgs[1].parts[1].state.output+'\nVrať pouze finální soubor.';
 try{
 const r=await fetch(provider.chatUrl||provider.baseUrl+'/chat/completions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model,messages:[{role:'user',content}],max_tokens:2300,temperature:0}),signal:AbortSignal.timeout(60000)});
 if(!r.ok){console.log(model,r.status);break loop}
 const t=(await r.json()).choices[0].message.content?.trim().replace(/\r/g,'');
 if(!t){console.log('no content',i,variant);continue}let ok=t===want;if(i===1)try{ok=JSON.stringify(JSON.parse(t))===want}catch{}
 const row={model,i,variant,ok,output:t.slice(0,200)};
 console.log(model,i,variant,ok);console.log(JSON.stringify(row));
 }catch(e){console.log(model,e.name);break loop}
 }
}