import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {zenTierRouter,candidates} from '../src/guard/zen-tiers.mjs';
import {CzekGuard} from '../src/guard/index.mjs';
const m=(context=200000)=>({providerID:'opencode',cost:{input:0,output:0},capabilities:{toolcall:true},limit:{context}});
const ds='deepseek-v4.1-flash-free';
const models={[ds]:m(),'paid-free':{...m(),cost:{input:1,output:0}},'jev-1.13-free':{...m(),capabilities:{toolcall:false}},'future-free':m(1000000)};
const r=zenTierRouter({config:{providers:async()=>({data:{providers:[{id:'opencode',models}]}})}},Object.keys(candidates));
const pick=(tier,parts=[])=>r.select({providerID:'opencode-omniroute',modelID:'zdarma-'+tier},parts);
for(const tier of ['auto','max','high','low'])assert.equal((await pick(tier)).modelID,ds);
assert.equal((await pick('mid')).modelID,'future-free');
assert.equal(await pick('max',[{type:'file'}]),null);
assert.equal(await pick('unlimited'),null);
r.failed(ds); assert.equal((await pick('high')).modelID,'future-free');
r.failed('future-free');assert.equal(await pick('auto'),null);
{ // slow() platí i s krátkým limitem watchdogu a chyba po něm pauzu nezkrátí
 const z=zenTierRouter({config:{providers:async()=>({data:{providers:[{id:'opencode',models}]}})}},['high']);
 const get=async()=>(await z.select({providerID:'opencode-omniroute',modelID:'zdarma-high'},[])).modelID;
 const real=Date.now;
 z.slow(ds,1000); assert.equal(await get(),'future-free');
 z.failed(ds); Date.now=()=>real()+150000;
 try { assert.equal(await get(),'future-free'); } finally { Date.now=real; }
}
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'canvas-test-'));
const presetsFile=path.join(dir,'presets.json');
fs.writeFileSync(presetsFile,JSON.stringify({agents:{'web-design':{id:'web-design',name:'Web design',skills:[],plan:'Design a site.'}}}));
const hooks=await CzekGuard({directory:dir},{presetsFile,designUrl:'http://127.0.0.1:1',search:false,look:false});
assert.ok(hooks.tool?.design);
const msg=(id,text,agent='web-design')=>hooks['chat.message']({sessionID:id,agent},{message:{},parts:[{type:'text',text}]});
const write=id=>hooks['tool.execute.before']({sessionID:id,callID:id,tool:'write'},{args:{filePath:'index.html',content:'<main>Home</main>'}});
const design=async(id,args)=>{let o={output:'ok'};await hooks['tool.execute.after']({sessionID:id,tool:'design',callID:id,args},o);return o.output};
await msg('a','Redesign this website');
assert.match(await design('a',{action:'status'}),/read-only/);
await assert.rejects(write('a'),/FigCraft/);await write('a');
await msg('b','Build a landing page');await design('b',{action:'batch',commands:[{command:'node.create'}]});await write('b');
await msg('c','Build a landing page without FigCraft');await write('c');
await msg('d','Explain my function');await write('d');
await msg('edit','Fix the website footer');await write('edit');
await msg('skip','Build a landing page. Do not use FigCraft.');await write('skip');
// A stylesheet, read-only status or invalid draft does not satisfy the canvas step.
const start=id=>hooks['tool.execute.after']({sessionID:id,tool:'site_start',callID:id,args:{}},{output:'ok'});
await msg('e','Build a landing page');await start('e');await assert.rejects(write('e'),/FigCraft/);
await msg('f','Build a landing page, draw it in FigCraft first');await start('f');await assert.rejects(write('f'),/FigCraft/);
await msg('g','Build a responsive website from scratch');
await write('g').then(() => assert.fail('coding should prompt for a draft'), e => assert.match(e.message,/design draft/));
await msg('h','Build a responsive website from scratch');
await hooks['tool.execute.after']({ sessionID:'h', tool:'design',callID:'h',args:{action:'draft'} },{output:'Draft saved to design/New.figcraft.'});
await write('h');
await msg('normal','Create a website for a Czech bakery from scratch','build');
await msg('normal','Pokračuj.','build');
const system = {system:['You are a coding agent.']};
await hooks['experimental.chat.system.transform']({sessionID:'normal'},system);
assert.match(system.system.join(' '),/use design draft with desktop and mobile boards/);
await assert.rejects(write('normal'),/FigCraft/);
await msg('manual-portal','Vytvor webovy portal','web-design');
await assert.rejects(write('manual-portal'),/FigCraft/);
await msg('normal-optout','Build a website without FigCraft','build');
await write('normal-optout');
await msg('normal-edit','Fix the website footer','build');
await write('normal-edit');
for (const [id,text] of [
  ['czech','Udělej mi opravdu hezké webovky pro kavárnu'],
  ['portal','Vytvoř webový portál pro školu'],
  ['plain','Udelej web pro knihovnu'],
  ['accent','Vytvoř stránku pro kavárnu'],
  ['design','Design the checkout screen in FigCraft'],
  ['brief','Postav webovou stránku pro kavárnu'],
]) {
  await msg(id,text,'build');
  await assert.rejects(write(id),/FigCraft/);
}
for (const [id,text] of [
  ['no-board','Udělej webovky bez FigCraftu'],
  ['negative','Udělej web, nepoužívej plátno'],
  ['how','Jak vytvořit webovky?'],
  ['api','Create a REST API for my website'],
  ['game','Build a game for the web'],
  ['existing','Fix the login bug on the website'],
]) {
  await msg(id,text,'build');
  await write(id);
}
await msg('normal-plan','Create a new website for a bakery','plan');
await write('normal-plan');
// The real HTML importer returns one JSON line plus an autosave confirmation.
const htmlDone = async (id,drawn,suffix='(saved to design/Demo.figcraft)',widths) => {
  await msg(id,'Create a website','build');
  await hooks['tool.execute.after']({sessionID:id, tool:'design',callID:id,args:{action:'html',widths}},
    {output:JSON.stringify({drawn,images:0})+'\n'+suffix});
};
const frames=[{id:0,width:1440,height:840,layers:7},{id:9,width:390,height:900,layers:6}];
await htmlDone('both',frames);
await write('both');
await htmlDone('single',frames.slice(0,1),undefined,[1440]);
await write('single');
for(const [id,drawn,tail] of [
  ['empty',[]], ['partial',frames.slice(0,1)], ['blank',[frames[0],{...frames[1],layers:0}]],
  ['no-id',[frames[0],{...frames[1],id:null}]], ['not-saved',frames,'(autosave failed: read-only)'],
]) {
  await htmlDone(id,drawn,tail);
  await assert.rejects(write(id),/FigCraft/);
  await write(id); // only one reminder
}
await msg('explain','Explain how to build a website','build');
await write('explain');
console.log('Zen tiers and FigCraft routing OK');
