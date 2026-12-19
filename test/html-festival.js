'use strict';
// Opt-in benchmark. Only synthetic briefs and model-generated HTML go to Czek AI.
// Run via Electron with CZEK_LIVE_HTML=1 and a local Czek AI instance.
const {app}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {render}=require('../src/htmlAudit');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'czek-render-bench-'));
app.setPath('userData',dir);
app.on('window-all-closed',()=>{});
const ask='Vytvoř česky web festivalu současné architektury. Menu má čtyři funkční odkazy na sekce programu, vše na jedné stránce. Každá sekce má vlastní titulek a informace o místě konání. V hero i patičce nezávislý formulář na odběr s povinným emailem a povinným souhlasem, obě hodnoty musí odejít. Přidej časový rozpis s pěti sloupci a titulkem MezinárodníArchitektonickáPřehlídka2026. Pouze jeden responzivní HTML soubor s vlastním CSS, bez skriptů, bez markdownu, do 2400 tokenů.';
async function generate(prev,feedback){
  const messages=[{role:'user',content:ask}];
  if(prev)messages.push({role:'assistant',content:prev},{role:'user',content:feedback+' Preserve requirements. Return only complete replacement HTML.'});
  const response=await fetch('http://127.0.0.1:20139/v1/chat/completions',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({model:'gemini-3-1-flash-lite',messages,temperature:0,max_tokens:4800}),redirect:'error',signal:AbortSignal.timeout(120000)});
  if(!response.ok)throw Error('HTTP '+response.status);
  const data=await response.json();
  const text=data.choices[0].message.content.trim().replace(/^\x60\x60\x60(?:html)?|\s*\x60\x60\x60$/gi,'');
  if(!/<html/i.test(text))throw Error('Missing HTML');
  return text;
}
function score(){
 const targets=new Set(Array.from(document.links).filter(a=>a.hash&&document.getElementById(a.hash.slice(1))&&!document.getElementById(a.hash.slice(1)).contains(a)).map(a=>a.hash));
 const forms=Array.from(document.forms).filter(form=>{
   const email=form.querySelector('input[type=email]'),consent=form.querySelector('input[type=checkbox]');
   if(!email||!consent)return false;
   email.value='invalid';consent.checked=true;if(form.checkValidity())return false;
   email.value='test+42@example.cz';consent.checked=false;if(form.checkValidity())return false;
   consent.checked=true;const values=Array.from(new FormData(form).values());
   return form.checkValidity()&&values.includes(email.value)&&values.length>=2;
 });
 return {targets:targets.size,forms:forms.length,fiveColumns:Array.from(document.querySelectorAll('tr')).some(r=>r.cells.length===5)};
}
app.whenReady().then(async()=>{
 if(process.env.CZEK_LIVE_HTML!=='1'){app.exit(0);return}
 const first=await generate();
 const baseline=await render(first,score);
 console.log('first',JSON.stringify(baseline));
 for(const arm of ['generic','audit']){
   let html=first,report=baseline;
   for(let round=1;round<=2;round++){
     const hint=arm==='audit'?'Local static Chromium check. Repair these issues with targeted edits: '+JSON.stringify(report.issues):'Review the first version and fix any issues.';
     html=await generate(html,hint);
     report=await render(html,score);
     console.log(arm,round,JSON.stringify(report));
   }
 }
 app.exit(0);
}).catch(e=>{console.error(e.message);app.exit(1)});
