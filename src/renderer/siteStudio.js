// Template generation is offline. Only the optional, explicit local planner uses the existing Qwen bridge.
(() => {
  'use strict';
  const by = id => document.getElementById('site'+id);
  const t = (key, vars) => I18N.t(key, vars);
  const prompt = by('Prompt'), preview = by('Preview'), source = by('Source'), state = by('State'), select = by('Select');
  const fold = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
  // These are static, owned labels, not commands or file paths.
  const layouts = {
    docs: { type:/\b(?:dokumentac\w*|documentation|manual|navod\w*|priruck\w*|knowledge base|docs)\b/,
      fields:[['zaciname','uvod','getting started','intro'],['postup','guide','kroky','steps'],['caste otazky','faq','otazky','questions']] },
    portfolio: { type:/\b(?:portfoli\w*|photography portfolio|osobni tvorb\w*)\b/,
      fields:[['projekty','projekty a prace','projects','work'],['o mne','about','bio'],['spoluprace','collaborate','collaboration','kontakt','contact']] },
    blog: { type:/\b(?:blog\w*|magazin\w*|journal|magazine|zapisnik\w*|denik\w*)\b/,
      fields:[['clanky','articles','prispevky','posts'],['temata','topics','kategorie','categories'],['o blogu','about this blog','about']] },
    landing: { type:null, fields:[['prehled','uvod','overview','intro'],['podrobnosti','details','nabidka','services'],['dalsi krok','next step','kontakt','contact']] }
  };
  const {serialize,draftCss}=window.CzekSiteDocument;
  function makeSpec(raw) {
    if(typeof raw!=='string' || raw.length>2000 || !raw.trim() || badCodePoint.test(raw) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(raw))return null;
    const brief=raw.replace(/^[;\s]+/u,'');
    // A quoted title belongs to the opening clause. Later sections/notes can have their own quotes.
    const found=/„[^„“”"\r\n]{1,120}“|“[^„“”"\r\n]{1,120}”|"[^„“”"\r\n]{1,120}"/u.exec(brief);
    const foundEnd=found?found.index+found[0].length:0;
    // An ambiguous closer or a field-shaped clause must not pull private notes into the title.
    const quote=found && !/[;\r\n]/.test(brief.slice(0,found.index)) &&
      /^(?:$|[\s;:,.!?()[\]{}–—])/u.test(brief.slice(foundEnd)) &&
      !/;\s*[^;:\r\n]{1,32}:/u.test(found[0])?found:null;
    const end=quote?foundEnd:0;
    const parts=brief.slice(end).split(/[;\r\n]+/);
    parts[0]=brief.slice(0,end)+parts[0]; // retain semicolons inside the title only
    const lines=parts.map(x=>x.trim()).filter(Boolean);
    if(!lines.length)return null;
    const first=lines[0], task=quote?first.slice(0,quote.index)+' '+first.slice(end):first;
    const subject=task.match(/(?:^|\s)(?:pro|o|for|about)\s+(.+)$/iu);
    const key=fold(task.slice(0,subject?.index ?? task.length));
    const kind=Object.keys(layouts)
      .map(id=>({id, match:layouts[id].type?.exec(key)})).filter(item=>item.match)
      .sort((a,b)=>a.match.index-b.match.index)[0]?.id || 'landing';
    const prefix='site.'+kind;
    let name=quote?quote[0].slice(1,-1).trim():(subject?.[1] || '').trim().replace(/[.!?]+$/,'');
    if(!name && !/^(?:udělej|vytvoř|napiš|chci|prosím|make|create|build|design|generate|give|a website|web(?:site)?\b)/iu.test(first))
      name=first;
    if(!quote && name.length>120)name=Array.from(name).slice(0,115).join('')+'…';
    const fallback=!name;
    const notes=first===name?[]:[first];
    const copy=layouts[kind].fields.map(()=>[]);
    for(const line of lines.slice(1)){
      const m=line.match(/^([^:]{1,32}):\s*(.+)$/u);
      const slot=m?layouts[kind].fields.findIndex(aliases=>aliases.includes(fold(m[1]))):-1;
      if(slot===-1)notes.push(line);
      else copy[slot].push(m[2].trim());
    }
    const sections=copy.map((items,i)=>({id:'s'+(i+1),title:t(prefix+'ABC'[i]),suggested:!items.length,body:items.join('\n')||t(prefix+(i+1))}));
    return {layout:kind,lang:I18N.lang==='en'?'en':'cs',kind:t(prefix),name:name||t('site.subject'),fallback,lead:t(prefix+'Lead'),sections,notes:notes.join('\n')};
  }
  function payload(s,withNotes=false){
    const includeNotes=!!(withNotes && s.notes);
    return {v:1,lang:s.lang,layout:s.layout,name:s.name,lead:s.lead,ai:!!s.ai,
      sections:s.sections.map(({body,suggested})=>({body,suggested})),includeNotes,
      ...(includeNotes?{notes:s.notes}:{})};
  }
  function show(s) {
    const node=(tag,text)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;return e;};
    const style=node('style',draftCss), article=node('article'), head=node('header'), type=node('span',s.kind+(s.ai?' · '+t('site.aiDraft'):'')), nav=node('nav');
    article.className='site-draft';article.lang=s.lang;type.className='eyebrow';nav.setAttribute('aria-label',t('site.nav'));
    head.append(type,node('h1',s.name),node('p',s.lead));article.append(head,nav);
    for(const x of s.sections){
      const section=node('section'), jump=node('button',x.title);
      section.tabIndex=-1; jump.type='button'; jump.onclick=()=>{section.focus({preventScroll:true});section.scrollIntoView({block:'nearest'});};nav.append(jump);
      section.append(node('h2',x.title));if(x.suggested)section.append(node('small',t('site.placeholder')));
      section.append(node('p',x.body));article.append(section);
    }
    if(s.notes){const notes=node('aside');notes.className='site-notes';notes.append(node('h2',t('site.notes')),node('p',s.notes));article.append(notes);}
    preview.replaceChildren(style,article);
  }

  const panel=by('Ai'), runtime=by('AiRuntime'), check=by('AiCheck'), generate=by('AiBuild'), cancel=by('AiCancel'), status=by('AiStatus');
  const include=by('IncludeNotes'), notesOption=by('NotesOption');
  const save=by('Save'), saveStatus=by('SaveStatus');
  let saveRevision=0, saving=false, exportDoc=null;
  let draft=null, checked=null, revision=0, nonce=null, checking=false;
  const presets=window.CzekLocalQwenPresets;
  const badCodePoint=/[\uD800-\uDFFF\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u;
  const validBrief=raw=>typeof raw==='string' && raw.length<=2000 && !!raw.trim() &&
    !badCodePoint.test(raw) && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(raw);
  function reflect(){
    check.disabled=checking || !!nonce;
    cancel.disabled=!nonce;
    generate.disabled=!checked || checked.runtime!==runtime.value || checking || !!nonce || !validBrief(prompt.value);
  }
  function stop(forget){
    revision++; checking=false;
    const active=nonce;nonce=null;
    if(active)window.api.cancelLocalQwen(active).catch(()=>{});
    if(forget)checked=null;
    status.textContent=checked?t('site.aiReady',{model:checked.model}):'';
    reflect();
  }
  cancel.onclick=()=>{
    if(!nonce)return;
    stop(false);
    status.textContent=t('localQwen.cancelled');
  };
  function clearDraft(){
    saveRevision++;save.disabled=true;saveStatus.textContent='';
    draft=null;exportDoc=null;include.checked=false;notesOption.hidden=true;preview.replaceChildren();source.value='';state.textContent='';select.disabled=true;
  }
  function refreshExport(){
    saveRevision++;saveStatus.textContent='';
    const doc=payload(draft,include.checked);
    let html;try{html=serialize(doc);}catch{}
    exportDoc=typeof html==='string' && html.length?doc:null;
    source.value=exportDoc?html:'';select.disabled=!exportDoc;save.disabled=!exportDoc || saving;

    const hints=[t('site.assumed',{kind:draft.kind})];
    if(draft.ai)hints.push(t('site.aiDraft'));
    if(!exportDoc)hints.push(t('site.exportInvalid'));
    else{
      if(draft.fallback)hints.push(t('site.subjectFallback',{name:draft.name}));
      const missing=draft.sections.filter(s=>s.suggested).map(s=>s.title);
      if(missing.length)hints.push(t('site.missingCopy',{sections:missing.join(', ')}));
      else if(!draft.ai)hints.push(t('site.authorCopy'));
      if(draft.notes && !doc.includeNotes)hints.push(t('site.notesOmitted'));
    }
    state.textContent=hints.join(' ');
  }
  function offer(spec){
    draft=spec;include.checked=false;notesOption.hidden=!spec.notes;show(spec);refreshExport();
  }
  include.onchange=()=>{if(draft)refreshExport();};
  save.onclick=async()=>{
    if(!exportDoc || saving)return;
    const ticket=saveRevision, doc=exportDoc;
    saving=true;save.disabled=true;saveStatus.textContent='';
    let result;try{result=await window.api.saveSiteHtml(doc);}catch{}
    saving=false;save.disabled=!exportDoc;
    if(ticket!==saveRevision)return;
    const key={saved:'site.saved',cancelled:'site.saveCancelled',exists:'site.saveExists'}[result?.state];
    saveStatus.textContent=t(typeof key==='string'?key:'site.saveFailed');
  };

  prompt.oninput=()=>{stop(false);clearDraft();};
  by('Build').onclick=()=>{
    stop(false);clearDraft();const spec=makeSpec(prompt.value);if(!spec){state.textContent=t('site.invalid');return;}
    offer(spec);
  };
  select.onclick=()=>{if(source.value){source.focus();source.select();}};
  // A cancelled or edited request never owns a later revision, even if the user types the original text again.
  window.CzekSiteStudio=Object.freeze({leave:()=>{saveRevision++;saveStatus.textContent='';stop(true);panel.open=false;}});
  runtime.onchange=()=>stop(true);
  // Native mouse and keyboard summary activation happen before the default toggle.
  // Revoke on close synchronously: browser toggle notifications may coalesce a close and reopen.
  by('AiSummary').onclick=()=>{if(panel.open)stop(true);};
  panel.ontoggle=()=>{if(!panel.open)stop(true);};
  check.onclick=async()=>{
    if(!panel.open || checking || nonce)return;
    const rt=runtime.value, preset=presets?.forRuntime(rt);if(!preset)return;
    stop(true);const ticket=revision;checking=true;reflect();status.textContent=t('site.aiChecking');
    let r;try{r=await window.api.checkLocalQwen(rt);}catch{}
    if(ticket!==revision || runtime.value!==rt || !panel.open)return;
    checking=false;
    checked=r?.state==='catalog-match' && preset.ids.includes(r.model)?{runtime:rt,model:r.model}:null;
    status.textContent=checked?t('site.aiReady',{model:checked.model}):t('site.aiUnavailable');reflect();
  };
  const plannerInstruction=[
    'Write a concise, useful website draft in the requested language from the brief supplied as JSON data below.',
    'Return exactly one JSON object. No Markdown fences, HTML, external links, tools or explanation.',
    'Schema: {"v":1,"layout":"landing|portfolio|blog|docs","title":"...","lead":"...","sections":["...","...","..."]}. Choose ONE listed layout.',
    'Title <=120 characters, lead <=240, exactly three short section bodies <=400 characters each. Use useful, specific plain text. Do not invent credentials, prices or contact details.',
    'Section order: landing overview/details/next step; portfolio work/about/contact; blog articles/topics/about; docs getting started/steps/FAQ.'
  ].join('\n');
  function parseDraft(text,lang){
    if(typeof text!=='string' || text.length>8192 || new TextEncoder().encode(text).length>8192)return null;
    let d;try{d=JSON.parse(text);}catch{return null;}
    if(!d || Array.isArray(d) || typeof d!=='object' ||
      Object.keys(d).sort().join(',')!=='layout,lead,sections,title,v' ||
      d.v!==1 || typeof d.layout!=='string' || !Object.hasOwn(layouts,d.layout) ||
      !Array.isArray(d.sections) || d.sections.length!==3)return null;
    const valid=(x,max,body=false)=>typeof x==='string' && !!x.trim() && Array.from(x).length<=max &&
      !badCodePoint.test(x) && !(body?/[\u0000-\u0009\u000b-\u001f]/:/[\u0000-\u001f]/).test(x);
    if(!valid(d.title,120) || !valid(d.lead,240) || !d.sections.every(x=>valid(x,400,true)))return null;
    const prefix='site.'+d.layout;
    return {ai:true,layout:d.layout,lang,kind:t(prefix),name:d.title,lead:d.lead,notes:'',
      sections:d.sections.map((body,i)=>({id:'s'+(i+1),title:t(prefix+'ABC'[i]),suggested:false,body}))};
  }
  generate.onclick=async()=>{
    const rt=runtime.value, brief=prompt.value, lang=I18N.lang==='en'?'en':'cs';
    if(!panel.open || !checked || checked.runtime!==rt || nonce || checking || !validBrief(brief))return;
    const model=checked.model, id=crypto.randomUUID(), ticket=++revision;nonce=id;
    reflect();status.textContent=t('site.aiWriting');
    let r;try{r=await window.api.askLocalQwen(id,rt,model,plannerInstruction+'\n'+JSON.stringify({language:lang,brief}),[],false);}catch{}
    if(ticket!==revision || nonce!==id)return;
    nonce=null;
    if(!panel.open || runtime.value!==rt || prompt.value!==brief){stop(true);return;}
    const spec=r?.state==='answer'?parseDraft(r.text,lang):null;
    if(spec){offer(spec);status.textContent=t('site.aiReady',{model});}
    else if(r?.catalogLost){checked=null;status.textContent=t('site.aiUnavailable');}
    else status.textContent=r?.state==='busy'?t('localQwen.busy'):t('site.aiFailed');
    reflect();
  };
  reflect();
})();
