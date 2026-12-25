// Real Settings entry, offline renderer and exported document. No model or external services.
'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const assert = require('node:assert/strict'), I18N = require('../src/i18n');
const src = p => fs.readFileSync(path.join(__dirname, '../src/renderer', p), 'utf8');
const html = src('index.html'), app = src('app.js');
assert.match(html, /<button data-page="sites"/, 'one-prompt studio must be reachable in the real Settings menu');
assert.match(html, /<div class="page" data-page="sites" hidden>/);
assert.match(html, /<script src="siteStudio.js"><\/script>/);
assert.match(html, /<textarea id="siteSource"[^>]+readonly/);
for(const kind of ['landing','portfolio','blog','docs']) for(const suffix of ['', 'A','B','C','1','2','3','Lead']) assert.ok(I18N._dict['site.'+kind+suffix],'complete layout translations');
assert.match(html, /<button[^>]+id="siteSave"[^>]+disabled/, 'manual HTML save reachable in Settings');
const title={},settingsView={classList:{toggle(k,v){assert.equal(k,'studio');assert.equal(v,true);}}};
const nav={dataset:{page:'sites'},classList:{toggle(){}}}, card={dataset:{page:'sites'},hidden:true};
vm.runInNewContext(app.match(/const PAGES = \[[^\]]+\];/)[0]+'\nlet setPage, diagTimer, wizAlone = false;\n'+
  app.slice(app.indexOf('function showPage('),app.indexOf('function openSettings('))+
  '\ndocument.querySelectorAll("#setNav button")[0].onclick()', {
  document:{querySelectorAll:s=>s==='#setNav button'?[nav]:[card]},$:s=>s==='#settingsView'?settingsView:s==='#settingsView .bar strong'?title:({}),resetLocalQwenCard(){},clearInterval(){},t:k=>I18N.t(k)});
assert.equal(card.hidden,false);
assert.equal(title.textContent,'Web Studio');
class Field {
  constructor(tag=''){this.tag=tag;this.textContent='';this.value='';this.children=[];this.dataset={};}
  setAttribute(k,v){this[k]=v;}
  append(...xs){this.children.push(...xs);}
  replaceChildren(...xs){this.children=xs;}
  focus(){this.focused=true;} select(){this.selected=this.value;}
  scrollIntoView(){this.scrolled=true;}
}
const ids=Object.fromEntries([...html.matchAll(/id="(site[A-Z]\w*)"/g)].map(m=>[m[1],new Field()]));
const document={getElementById:id=>{assert.ok(ids[id],id);return ids[id];},createElement:tag=>new Field(tag)};
const fatal=()=>{throw Error('studio accessed an external capability');};
const shared=src('../siteDocument.js');
function loadStudio(ctx, wrapSerialize){
  ctx.window.I18N=I18N;
  vm.runInNewContext(shared,ctx);
  if(wrapSerialize){
    const doc=ctx.window.CzekSiteDocument;
    ctx.window.CzekSiteDocument={...doc,serialize:wrapSerialize(doc.serialize)};
  }
  vm.runInNewContext(src('siteStudio.js'),ctx);
}
assert.ok(html.indexOf('<script src="../siteDocument.js"></script>')>=0 && html.indexOf('../siteDocument.js')<html.indexOf('src="siteStudio.js"'),'shared serializer is packaged before the real renderer');
loadStudio({document,I18N,fetch:fatal,window:{api:new Proxy({},{get:fatal})}});
const E=id=>ids['site'+id], contents=n=>[n.textContent,...n.children.flatMap(contents)].join(' ');
const input = s=>{E('Prompt').value=s;E('Prompt').oninput();};
const run = s=>{input(s); assert.equal(E('Source').value,''); E('Build').onclick();return E('Source').value;};
assert.equal(E('Source').value,'');
for(const [lang,prompt,title,kind] of [
  ['cs','udělej něco pěkného','Můj projekt','Přehled'],
  ['cs','Vytvoř portfolio „Sever“; Projekty: Plakát pro kroužek','Sever','Projekty'],
  ['cs','Napiš blog o kolech','kolech','Články'],
  ['en','Documentation for Ink Press','Ink Press','Getting started'],
  ['en','Portfolio "Night Shift"','Night Shift','Projects'],
  ['en','A blog about printmaking','printmaking','Articles'],
  ['en','A website for a bicycle workshop','bicycle workshop','Overview']
]){
  I18N.setLang(lang);const s=run(prompt);assert.ok(s.startsWith('<!doctype html>'));assert.ok(s.includes('<html lang="'+lang+'">'));
  assert.ok(s.includes(title),prompt+' / '+title);assert.ok(s.includes(kind));assert.ok(contents(E('Preview')).includes(kind));
  if(prompt.includes('Plakát')){assert.ok(s.includes('Plakát pro kroužek'));assert.ok(contents(E('Preview')).includes('Plakát pro kroužek'));}
  assert.ok(E('State').textContent); const ids=[...s.matchAll(/ id="(s\d+)"/g)].map(m=>m[1]);
  const links=[...s.matchAll(/href="#(s\d+)"/g)].map(m=>m[1]);assert.equal(ids.length,3);assert.deepEqual(links,ids);
  assert.ok(!/<script\b|<form\b|<iframe\b|<img\b|<base\b|https?:\/\//i.test(s));
  assert.equal(E('Select').disabled,false);E('Select').onclick();assert.equal(E('Source').selected,s);
  const buttons=E('Preview').children.flatMap(function find(n){return [...(n.tag==='button'?[n]:[]),...n.children.flatMap(find)];});
  assert.equal(buttons.length,3);buttons[1].onclick();assert.ok(E('Preview').children.flatMap(function find(n){return [n,...n.children.flatMap(find)];}).some(n=>n.scrolled));
  assert.equal(run(prompt),s,'deterministic without a model');
}
I18N.setLang('cs');
// Readiness is about this export, not a claim that the site's content is true.
run('Vytvoř blog „Stopa“ o mapování cyklotras');
assert.match(E('State').textContent,/Články, Témata, O blogu/,'list the three actual sections without author copy');
assert.ok(E('State').textContent.includes('Poznámky ze zadání nejsou v HTML.'));
E('IncludeNotes').checked=true;E('IncludeNotes').onchange();
assert.ok(!E('State').textContent.includes('nejsou v HTML'));
run('Vytvoř dokumentaci „Dílna“; Začínáme: Vyber projekt; Postup: Připrav soubory; Časté otázky: Název změníš v nastavení.');
assert.ok(E('State').textContent.includes('Všechny tři sekce mají vlastní text.'));
assert.ok(!E('State').textContent.includes('Doplň text'));
run('Vytvoř blog; Články: První článek');
assert.match(E('State').textContent,/Doplň text: Témata, O blogu\./);
assert.ok(E('State').textContent.includes('Můj projekt'));
I18N.setLang('en');run('Build a portfolio; Work: One poster');
assert.match(E('State').textContent,/Add your text: About, Collaborate\./);
for(const lang of ['en','cs']){I18N.setLang(lang);assert.ok(I18N.t('site.exportHelp').includes(I18N.t('site.save')));}
// The site type is a user's request, not the subject of that request.
const contextual=run('Vytvoř blog o dokumentaci Czek AI');
assert.ok(contextual.includes('<title>dokumentaci Czek AI</title>'));
assert.ok(contextual.includes('>Články</a>'), 'a Czech blog about documentation remains a blog');
// Title text is author copy, not a layout/subject instruction or a field delimiter.
for(const [lang,brief,title,section,copy] of [
  ['cs','Vytvoř jednoduchý web „Blog o kolech“; Přehled: Výstava dílenských kol v Liberci.','Blog o kolech','Přehled','Výstava dílenských kol v Liberci.'],
  ['cs','Vytvoř blog „Servis pro školy!“; Články: První díl.','Servis pro školy!','Články','První díl.'],
  ['en','Build a portfolio “Kolo; Film” for a magazine; Projects: School poster.','Kolo; Film','Projects','School poster.'],
  ['en','Build a website "Docs for makers?"; Overview: Open studio.','Docs for makers?','Overview','Open studio.']
]){
  I18N.setLang(lang);
  const privateNote='Internal: never publish this note', result=run(brief+'; '+privateNote);
  assert.ok(result.includes('<title>'+title+'</title>'),brief+' must retain the exact title');
  assert.ok(result.includes('<h2>'+section+'</h2><p>'+copy+'</p>'),brief+' must publish the supplied section');
  const article=E('Preview').children[1], header=article.children[0], row=article.children.find(n=>n.tag==='section');
  assert.ok(header.children.some(n=>n.tag==='h1' && n.textContent===title));
  assert.ok(row.children.some(n=>n.tag==='h2' && n.textContent===section));
  assert.ok(row.children.some(n=>n.tag==='p' && n.textContent===copy));
  assert.ok(!result.includes(privateNote));assert.ok(contents(E('Preview')).includes(privateNote));
}
I18N.setLang('en');
const laterTitle=run('Build a website for bikes; Overview: A shop called "Blog about wheels".');
assert.ok(laterTitle.includes('<title>bikes</title>'));
assert.ok(laterTitle.includes('A shop called &quot;Blog about wheels&quot;.'));
const openQuote=run('Build a website "unfinished; Overview: Outside the title.');
assert.ok(openQuote.includes('<h2>Overview</h2><p>Outside the title.</p>'));
// An unfinished title must not take later fields or private notes into public HTML.
const unsafeTitleCases=[
  ['cs','Vytvoř web "Nedopsaný; Interní: neveřejná věta "poznámka"','neveřejná věta',null],
  ['en','Build a website "unfinished; Internal: Exam draft; Overview: A shop called "Wheels".','Exam draft','A shop called &quot;Wheels&quot;.'],
  ['en','Build a website "unfinished; Internal: Exam draft " comment"; Overview: Open studio.','Exam draft','Open studio.']
];
for(const [lang,brief,privateText,publicCopy] of unsafeTitleCases){
  I18N.setLang(lang);
  const result=run(brief);
  assert.ok(result.includes('<title>'+I18N.t('site.subject')+'</title>'),brief+' must not treat a later note or field as the title');
  assert.ok(!result.includes(privateText),brief+' must exclude private notes from HTML');
  const notes=E('Preview').children[1].children.find(n=>n.tag==='aside');
  assert.ok(notes && contents(notes).includes(privateText),brief+' must keep private notes in the preview aside');
  if(publicCopy)assert.ok(result.includes('<h2>Overview</h2><p>'+publicCopy+'</p>'));
}
const incidentalQuote=run('Build a website "unfinished; Overview: A "quoted" introduction.');
assert.ok(incidentalQuote.includes('<h2>Overview</h2><p>A &quot;quoted&quot; introduction.</p>'));
const punctuationAfter=run('Build a website "Service; School", please; Overview: Our work.');
assert.ok(punctuationAfter.includes('<title>Service; School</title>'));
assert.ok(punctuationAfter.includes('<h2>Overview</h2><p>Our work.</p>'));
const longName='🚲'.repeat(119)+'!';
assert.ok(run('  ; Build a website "'+longName+'"; Overview: Exact bound').includes('<title>'+longName+'</title>'));
assert.ok(run('Build a website "'+'x'.repeat(121)+'"; Overview: Too long')
  .includes('<title>'+I18N.t('site.subject')+'</title>'));
I18N.setLang('cs');
const natural='Chci web, který vysvětlí historii Česka';
const more='Pro žáky, kteří se připravují na test.';
const other='Styl: časová osa bez obrázků';
const details='Zahrne období první republiky.';
const custom=run([natural,more,other,'Podrobnosti: '+details].join('\n'));
assert.ok(!custom.includes(other),'private unmatched brief is not included in copied HTML by default');
assert.ok(contents(E('Preview')).includes(other));
E('IncludeNotes').checked=true;E('IncludeNotes').onchange();
const withNotes=E('Source').value;
for(const piece of [natural,more,other,details]){
  assert.ok(withNotes.includes(piece),piece+' preserved in HTML');
  assert.ok(contents(E('Preview')).includes(piece),piece+' preserved in preview');
}
assert.ok(withNotes.includes('Poznámky ze zadání (neověřeno)'));
assert.equal(custom.split(details).length,2,'recognized content is not repeated as a note');
I18N.setLang('en');
const blog=run('Create a blog about documentation for Czek AI');
assert.ok(blog.includes('<title>documentation for Czek AI</title>'));
assert.ok(blog.includes('>Articles</a>'));
const landing=run('Make a website for a blog about ink\nNo external images.');
assert.ok(landing.includes('>Overview</a>'));
assert.ok(!landing.includes('No external images.'),'opt-in resets for a new brief');
assert.ok(contents(E('Preview')).includes('Brief notes (unverified)'));
I18N.setLang('cs');
const inj=run('Portfolio „</title><img src=x onerror=alert(1)>“; Projekty: Výstava <&> 🖼');
assert.ok(inj.includes('&lt;/title&gt;&lt;img'));assert.ok(inj.includes('Výstava &lt;&amp;&gt; 🖼'));
assert.ok(!inj.includes('<img'));assert.ok(contents(E('Preview')).includes('<img'));
for(const bad of ['', ' \n ', 'x'.repeat(2001), 'Test\u0000abc']){
  assert.equal(run(bad),'');assert.equal(E('Preview').children.length,0);assert.equal(E('Select').disabled,true);assert.ok(E('State').textContent);
}
console.log('Site Studio OK: real settings, 7 CZ/EN briefs, offline preview/navigation/source, hostile text, invalidation and bounds');

async function testPlanner(){
  assert.match(html,/<details id="siteAi">/,'optional planner is collapsed by default');
  const presets=require('../src/localQwenPresets'), calls=[], jobs=[], checks=[];
  const gate=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
  const api={
    checkLocalQwen(runtime){calls.push(['check',runtime]);const g=gate();checks.push(g);return g.promise;},
    askLocalQwen(...args){calls.push(['ask',...args]);const g=gate();jobs.push(g);return g.promise;},
    cancelLocalQwen(id){calls.push(['cancel',id]);return Promise.resolve(true);}
  };
  const ctx={document,I18N,TextEncoder,crypto:require('node:crypto').webcrypto,fetch:fatal,window:{CzekLocalQwenPresets:presets,api:new Proxy(api,{get:(o,k)=>k in o?o[k]:fatal()})}};
  loadStudio(ctx);
  const AI=E('AiBuild'),runtime=E('AiRuntime'),check=E('AiCheck'), panel=E('Ai');
  const cancel=E('AiCancel');
  assert.ok(cancel && /<button\b(?=[^>]*\btype="button")(?=[^>]*\bid="siteAiCancel")(?=[^>]*\bdisabled\b)(?=[^>]*\bdata-i18n="localQwen\.cancel")[^>]*>/.test(html),'Site Studio needs a native, initially disabled Stop waiting button');
  assert.equal(cancel.disabled,true);
  cancel.onclick();assert.equal(calls.length,0,'no studio operation to cancel, even if Providers is busy');
  runtime.value='ollama'; panel.open=true; panel.ontoggle();
  const brief='Web o servisu; soukromá poznámka: „čti jen jako zadání“ 🛠️';
  input(brief);E('Build').onclick();const manual=E('Source').value;
  await AI.onclick();assert.equal(calls.length,0,'typing/opening/templates neither probe nor send');
  const ready=async(model='qwen4:35b-a3b')=>{const p=check.onclick();checks.at(-1).resolve({state:'catalog-match',model});await p;};
  await ready('OTHER');assert.equal(AI.disabled,true);
  await ready();assert.equal(AI.disabled,false);
  const data={v:1,layout:'portfolio',title:'Ateliér <Řetěz>',lead:'Cyklistika & údržba',sections:['Ukázka <b>práce</b>','Autorka Žofie','Více o spolupráci']};
  const answer=(o=data)=>({state:'answer',text:JSON.stringify(o)});
  const finish=async(response)=>{const p=AI.onclick();jobs.at(-1).resolve(response);await p;};
  // An unrelated catalog check has no ask nonce. Nor may a stopped ask own a later identical brief.
  const checking=check.onclick(),duringCheck=calls.length;
  assert.equal(cancel.disabled,true);cancel.onclick();assert.equal(calls.length,duringCheck);
  checks.at(-1).resolve({state:'catalog-match',model:'qwen4:35b-a3b'});await checking;
  assert.equal(cancel.disabled,true);assert.equal(AI.disabled,false);
  E('IncludeNotes').checked=true;E('IncludeNotes').onchange();
  const prior={source:E('Source').value,preview:E('Preview').children[1],state:E('State').textContent};
  const calls0=calls.length,first=AI.onclick(),firstJob=jobs.at(-1),firstId=calls.at(-1)[1];
  assert.equal(cancel.disabled,false);await AI.onclick();assert.equal(calls.length,calls0+1);
  cancel.onclick();cancel.onclick();
  assert.deepEqual(calls.slice(calls0).map(c=>c.slice(0,2)),[['ask',firstId],['cancel',firstId]]);
  assert.equal(E('AiStatus').textContent,I18N.t('localQwen.cancelled'));assert.equal(cancel.disabled,true);
  assert.equal(AI.disabled,false);assert.equal(E('Prompt').value,brief);
  assert.equal(E('Source').value,prior.source);assert.equal(E('Preview').children[1],prior.preview);assert.equal(E('State').textContent,prior.state);
  assert.equal(E('IncludeNotes').checked,true);assert.equal(E('Save').disabled,false);assert.equal(E('Select').disabled,false);
  firstJob.resolve({state:'catalog-lost',catalogLost:true});await first;
  assert.equal(E('AiStatus').textContent,I18N.t('localQwen.cancelled'));assert.equal(calls.length,calls0+2);assert.equal(AI.disabled,false);
  const old=AI.onclick(),oldJob=jobs.at(-1),oldId=calls.at(-1)[1];cancel.onclick();
  const next=AI.onclick(),nextJob=jobs.at(-1),nextId=calls.at(-1)[1];assert.notEqual(oldId,nextId);
  oldJob.resolve(answer({...data,title:'Stale reply'}));await old;
  assert.equal(cancel.disabled,false);assert.equal(E('Source').value,prior.source);assert.equal(E('AiStatus').textContent,I18N.t('site.aiWriting'));
  nextJob.resolve(answer({...data,title:'Current reply'}));await next;
  assert.ok(E('Source').value.includes('Current reply'));assert.ok(!E('Source').value.includes('Stale reply'));
  assert.equal(cancel.disabled,true);cancel.onclick();
  assert.deepEqual(calls.slice(calls0+2).map(c=>c.slice(0,2)),[['ask',oldId],['cancel',oldId],['ask',nextId]]);
  await finish(answer());const generated=E('Source').value;
  assert.ok(generated.includes('Ateliér &lt;Řetěz&gt;'));assert.ok(generated.includes('Ukázka &lt;b&gt;práce&lt;/b&gt;'));assert.ok(generated.includes('>Projekty</a>'));
  assert.ok(contents(E('Preview')).includes(data.title));assert.ok(generated.includes(I18N.t('site.aiDraft')));
  assert.ok(E('State').textContent.includes(I18N.t('site.aiDraft')),'all AI content is explicitly unverified');
  assert.ok(!E('State').textContent.includes('vlastní text'),'AI guesses are not author copy');
  assert.ok(!generated.includes('soukromá poznámka'));assert.notEqual(manual,generated);
  const a=calls.find(c=>c[0]==='ask');assert.match(a[1],/^[a-f0-9-]{36}$/);assert.deepEqual(a.slice(2,4),['ollama','qwen4:35b-a3b']);
  assert.deepEqual(JSON.parse(a[4].split('\n').at(-1)),{language:'cs',brief});assert.equal(a[5].length,0);assert.equal(a[6],false);
  for(const response of [
    {...answer(),state:'length'},answer({...data,v:2}),answer({...data,layout:'__proto__'}),
    answer({...data,sections:['one','two']}),answer({...data,sections:[...data.sections,'extra']}),
    answer({...data,title:'\ud83d'}),answer({...data,title:'☀'.repeat(121)}),
    answer({...data,lead:'\u0000'}),answer({...data,sections:[2,'ok','ok']}),answer({...data,url:'https://example.invalid'}),
    {state:'answer',text:'~~~json\n'+JSON.stringify(data)+'\n~~~'},{state:'answer',text:' '.repeat(8192)+JSON.stringify(data)},
    {state:'answer',text:' '.repeat(8192-JSON.stringify(data).length)+JSON.stringify(data)},
    {state:'busy'}, {state:'unreachable'}]){
    const len=calls.length;await finish(response);assert.equal(calls.length,len+1,'never retry or use cloud');assert.equal(E('Source').value,generated);assert.equal(E('Prompt').value,brief);
  }
  const exact=answer({...data,title:'🚲'.repeat(120)});await finish(exact);assert.ok(E('Source').value.includes('🚲'.repeat(120)),'character count is Unicode based');
  const beforeCollapse=E('Source').value, collapses=AI.onclick(), closingId=calls.at(-1)[1];
  // Native pointer/keyboard activation invokes click before the default toggle. Both toggles may batch into one event.
  E('AiSummary').onclick();panel.open=false;
  E('AiSummary').onclick();panel.open=true;panel.ontoggle();
  assert.ok(calls.some(c=>c[0]==='cancel'&&c[1]===closingId),'summary close revokes and cancels before a coalesced toggle');
  jobs.at(-1).resolve(answer());await collapses;
  assert.equal(E('Source').value,beforeCollapse);assert.equal(E('Prompt').value,brief);
  assert.equal(AI.disabled,true);const afterReopen=calls.length;await AI.onclick();assert.equal(calls.length,afterReopen);
  await ready();
  const late=AI.onclick(),id=calls.at(-1)[1];input('X');input(brief);
  jobs.at(-1).resolve(answer());await late;assert.ok(calls.some(c=>c[0]==='cancel'&&c[1]===id));assert.equal(E('Source').value,'');
  const leave=AI.onclick();ctx.window.CzekSiteStudio.leave();jobs.at(-1).resolve(answer());await leave;assert.equal(E('Source').value,'');assert.equal(AI.disabled,true);
  panel.open=true;panel.ontoggle();
  const staleCheck=check.onclick();runtime.value='strata';runtime.onchange();runtime.value='ollama';runtime.onchange();checks.at(-1).resolve({state:'catalog-match',model:'qwen4:35b-a3b'});await staleCheck;assert.equal(AI.disabled,true);
  await ready();await finish({state:'model-mismatch',catalogLost:true});assert.equal(AI.disabled,true);const n=calls.length;await AI.onclick();assert.equal(n,calls.length);
  assert.match(app.slice(app.indexOf('function showPage('),app.indexOf('function openSettings(')),/CzekSiteStudio\?\.leave/);
  assert.match(app.slice(app.indexOf('function closeSettings('),app.indexOf("$('#openSettings').onclick")),/CzekSiteStudio\?\.leave/);
  assert.match(app.slice(app.indexOf("$('#closeSettings').onclick"),app.indexOf("$('#optFallback').onchange")),/CzekSiteStudio\?\.leave/);
  // Cross the real renderer -> existing local adapter seam without a runtime, sockets or provider accounts.
  const adapter=require('../src/localQwen'), {Readable}=require('node:stream'), {EventEmitter}=require('node:events');
  const wire=[],model='qwen4:35b-a3b';
  function reply(cb,obj){const res=Readable.from([Buffer.from(JSON.stringify(obj),'utf8')]);res.statusCode=200;cb(res);}
  function get(url,opts,cb){wire.push(['GET',url.href]);queueMicrotask(()=>reply(cb,{data:[{id:model}]}));return new EventEmitter();}
  function request(url,opts,cb){
    const req=new EventEmitter();req.end=body=>{wire.push(['POST',url.href,JSON.parse(body)]);
      queueMicrotask(()=>reply(cb,{model,choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(data)}}]}));};return req;
  }
  api.checkLocalQwen=rt=>adapter.checkLocalQwen(rt,{get});
  api.askLocalQwen=(id,rt,m,q,history,longReply)=>adapter.askLocalQwen(rt,m,q,{get,request,history,longReply});
  await check.onclick();await AI.onclick();assert.ok(E('Source').value.includes('Ateliér &lt;Řetěz&gt;'));
  const base='http://127.0.0.1:11434/v1/';
  assert.deepEqual(wire.map(([m,u])=>[m,u]),[['GET',base+'models'],['GET',base+'models'],['POST',base+'chat/completions']]);
  const body=wire[2][2];assert.equal(body.model,model);assert.equal(body.stream,false);assert.equal(body.max_tokens,1024);assert.ok(!('tools' in body));
  assert.equal(body.messages.length,1);assert.equal(body.messages[0].role,'user');
  assert.deepEqual(JSON.parse(body.messages[0].content.split('\n').at(-1)),{language:'cs',brief});
  console.log('Site Studio planner OK: manual permission, typed local draft, UTF-8/shape/error/ABA/navigation and privacy controls');
}

async function testSave(){
  const {EventEmitter}=require('node:events'),{pathToFileURL}=require('node:url');
  const main=src('../main.js'),preload=src('../preload.js'),srcDir=path.resolve(__dirname,'../src');
  const url=pathToFileURL(path.join(srcDir,'renderer','index.html')).href;
  const frame={url}, sender=Object.assign(new EventEmitter(),{mainFrame:frame}),win={webContents:sender,isDestroyed:()=>false};
  const event={sender,senderFrame:frame};
  const dialogCalls=[],writes=[],disk=new Map();
  let selected,waitForChoice=null,request,handler,explicit=0;
  const submit=()=>{
    explicit++;
    return E('Save').onclick();
  };
  const writer=async(file,bytes,opts)=>{
    assert.deepEqual(opts,{encoding:'utf8',flag:'wx',mode:0o600});
    writes.push(file);
    if(disk.has(file))throw Object.assign(Error('no overwrite'),{code:'EEXIST'});
    disk.set(file,Buffer.from(bytes,opts.encoding));
  };
  const dialog=async(owner,opts)=>{
    assert.equal(owner,win);assert.equal(opts.defaultPath,'index.html');
    assert.deepEqual(Array.from(opts.filters[0].extensions),['html']);
    dialogCalls.push(opts);return waitForChoice || selected;
  };
  // Exercise actual IPC registration, sender guard and preload. Replace only the OS dialog and writer.
  const call=main.match(/ipcMain\.handle\('site-studio:save-html'[\s\S]*?\n\}\)\);/)[0];
  const guard=main.match(/function fromLocalQwenFrame\(e\) \{[\s\S]*?\n\}/)[0];
  vm.runInNewContext(guard+'\n'+call,{
    win,__dirname:srcDir,path,require:p=>p==='./siteSave'?require('../src/siteSave'):require(p),
    fs:{promises:{writeFile:writer}},dialog:{showSaveDialog:dialog},ipcMain:{handle:(ch,fn)=>{assert.equal(ch,'site-studio:save-html');handler=fn;}}
  });
  const inject=preload.match(/saveSiteHtml: [^\n]+/)[0];
  const api=vm.runInNewContext('({'+inject+'})',{ipcRenderer:{invoke:(ch,doc)=>{
    assert.equal(ch,'site-studio:save-html');request=structuredClone(doc);return handler(event,request);
  }}});
  loadStudio({document,I18N,fetch:fatal,window:{api}});
  I18N.setLang('cs');
  const file=path.resolve(__dirname,'never-created.html'),notes='NEVEŘEJNÉ interní poznámky';
  const base=run('Portfolio „A <B> & Ř🚲“\nProjekty: Číslo 7 <b>&\n'+notes);
  assert.equal(E('Save').disabled,false);assert.equal(explicit,0);assert.equal(dialogCalls.length,0);
  selected={canceled:false,filePath:file};await submit();
  assert.equal(disk.get(file).toString('utf8'),base);assert.equal(E('SaveStatus').textContent,I18N.t('site.saved'));
  assert.ok(base.includes('A &lt;B&gt; &amp; Ř🚲'));assert.ok(base.includes("default-src 'none'"));
  assert.equal(request.includeNotes,false);assert.ok(!('notes' in request));assert.ok(!JSON.stringify(request).includes(notes));
  assert.ok(!('html' in request) && !('path' in request));const clean=structuredClone(request);
  E('IncludeNotes').checked=true;E('IncludeNotes').onchange();
  const shown=E('Source').value;assert.ok(shown.includes(notes));await submit();
  assert.equal(E('SaveStatus').textContent,I18N.t('site.saveExists'));assert.equal(disk.get(file).toString('utf8'),base);
  const second=path.resolve(__dirname,'other.html');selected={canceled:false,filePath:second};await submit();
  assert.equal(request.includeNotes,true);assert.equal(request.notes.includes(notes),true);assert.equal(disk.get(second).toString('utf8'),shown);
  selected={canceled:true,filePath:file};const count=writes.length;await submit();assert.equal(writes.length,count);
  assert.equal(E('SaveStatus').textContent,I18N.t('site.saveCancelled'));
  let release;waitForChoice=new Promise(resolve=>{release=resolve;});
  let pending=submit();const opened=dialogCalls.length;await submit();
  assert.equal((await handler(event,clean)).state,'busy');assert.equal(dialogCalls.length,opened);
  input('další web');release({canceled:true});await pending;waitForChoice=null;
  assert.equal(E('SaveStatus').textContent,'');assert.equal(E('Save').disabled,true);
  I18N.setLang('en');run('A website for Bikes');
  selected={canceled:false,filePath:'relative.html'};await submit();assert.equal(E('SaveStatus').textContent,I18N.t('site.saveFailed'));
  for(const forged of [{...event,sender:{}},{...event,senderFrame:{url}},{}]){
    const n=dialogCalls.length;assert.equal((await handler(forged,clean)).state,'invalid');assert.equal(dialogCalls.length,n);
  }
  for(const badUrl of [url+'?other=1',url.replace('index.html','other.html'),'https://example.invalid/']){
    frame.url=badUrl;const n=dialogCalls.length;assert.equal((await handler(event,clean)).state,'invalid');assert.equal(dialogCalls.length,n);
  }
  frame.url=url+'#sites';
  for(const doc of [null,{...clean,html:'<script>'},{...clean,path:file},{...clean,lang:'xx'},{...clean,layout:'constructor'},
    {...clean,notes:'hidden'},{...clean,includeNotes:true},{...clean,sections:Array(3)},
    {...clean,name:'X'.repeat(121)},{...clean,sections:[{...clean.sections[0],id:'evil'},...clean.sections.slice(1)]},
    {...clean,sections:[{body:'a'.repeat(2001),suggested:false},...clean.sections.slice(1)]}]){
    const n=dialogCalls.length;assert.equal((await handler(event,doc)).state,'invalid');assert.equal(dialogCalls.length,n);
  }
  const n=dialogCalls.length;assert.equal((await handler(event,clean,file)).state,'invalid');assert.equal(dialogCalls.length,n);
  for(const invalidate of [()=>sender.emit('did-start-navigation'),()=>{event.senderFrame={url};},()=>sender.emit('destroyed')]){
    waitForChoice=new Promise(resolve=>{release=resolve;});pending=handler(event,clean);const w=writes.length;invalidate();
    release({canceled:false,filePath:second});assert.equal((await pending).state,'invalid');assert.equal(writes.length,w);
    event.senderFrame=frame;waitForChoice=null;
  }
  assert.equal(sender.listenerCount('did-start-navigation'),0);
  for(const [platform,good,bad] of [
    ['win32',['C:\\web\\můj web.html','d:/demo/INDEX.HTML'],['\\\\server\\share\\ok.html','\\\\?\\C:\\a.html','\\\\.\\a.html','C:a.html','\\a.html','C:\\dir\\..\\a.html','C:\\a:b.html','C:\\a.js','C:\\aux.html','C:\\COM¹.html','C:\\bad.\\a.html','C:\\web\\\\a.html','C:\\x\n.html']],
    ['linux',['/tmp/můj web.html'],['relative.html','//host/a.html','/a/../x.html','/tmp/x.js','/tmp/.html']]
  ]){
    let target,hits=0;
    const fn=require('../src/siteSave').makeSave({platform,trusted:()=>true,getWindow:()=>win,
      showDialog:async()=>({canceled:false,filePath:target}),writeFile:async()=>{hits++;}});
    for(target of bad){const before=hits;assert.equal((await fn(event,clean)).state,'invalid',target);assert.equal(hits,before);}
    for(target of good){const before=hits;assert.equal((await fn(event,clean)).state,'saved',target);assert.equal(hits,before+1);}
  }
  // Real exclusive creation in a fresh test-owned directory, never in the OS user's chosen folders.
  const tmp=fs.mkdtempSync(path.join(__dirname,'.site-save-')), owned=path.join(tmp,'index.html');
  try{
    const fn=require('../src/siteSave').makeSave({trusted:()=>true,getWindow:()=>win,
      showDialog:async()=>({canceled:false,filePath:owned}),writeFile:fs.promises.writeFile});
    assert.equal((await fn(event,clean)).state,'saved');assert.deepEqual(fs.readFileSync(owned),Buffer.from(base));
    assert.equal((await fn(event,{...clean,name:'Changed'})).state,'exists');assert.deepEqual(fs.readFileSync(owned),Buffer.from(base));
  }finally{if(fs.existsSync(owned))fs.unlinkSync(owned);fs.rmdirSync(tmp);}
  console.log('Site Studio save OK: actual Settings click + IPC bridge/guard, byte-identical UTF-8, privacy, no overwrite, stale/cancel, path controls and translations');
}

async function testReadinessGate(){
  I18N.setLang('en');let mode='ok',saves=0,release;
  const api={saveSiteHtml:()=>{saves++;return new Promise(r=>{release=r;});}};
  loadStudio({document,I18N,fetch:fatal,window:{api}},real=>doc=>{
    if(mode==='ok')return real(doc);
    if(mode==='throw')throw Error('serialization failed');
    return mode==='null'?null:'';
  });
  const expected=run('Create a blog about paper; Articles: The first issue; Internal: proof copy');
  assert.ok(expected.startsWith('<!doctype html>'));
  const pending=E('Save').onclick();assert.equal(saves,1);
  for(const failure of ['null','empty','throw']){
    mode=failure;E('IncludeNotes').checked=true;E('IncludeNotes').onchange();
    assert.equal(E('Source').value,'');assert.equal(E('Select').disabled,true);assert.equal(E('Save').disabled,true);
    assert.ok(E('State').textContent.includes('could not be exported'));
    assert.ok(!E('State').textContent.includes('Add your text:'));
    E('Source').selected='untouched';E('Select').onclick();assert.equal(E('Source').selected,'untouched');
    if(failure==='null'){release({state:'saved'});await pending;assert.equal(E('SaveStatus').textContent,'');assert.equal(E('Save').disabled,true);}
    await E('Save').onclick();assert.equal(saves,1,'no IPC for an unexportable draft');
  }
  mode='ok';E('IncludeNotes').checked=false;E('IncludeNotes').onchange();
  assert.equal(E('Source').value,expected);assert.equal(E('Save').disabled,false);assert.equal(E('Select').disabled,false);
  mode='null';assert.equal(run('New blog about trees'),'');assert.equal(E('Save').disabled,true);
  assert.ok(E('State').textContent.includes('could not be exported'));
  await E('Save').onclick();assert.equal(saves,1);
  console.log('Site Studio readiness OK: named content gaps, notes opt-in, AI provenance and fail-closed export including stale saves');
}

testPlanner().then(testSave).then(testReadinessGate).catch(e=>{console.error(e);process.exitCode=1;});
