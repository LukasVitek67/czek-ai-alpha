// One document format for both the renderer's source view and the main-process file writer.
(function (root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports) module.exports=factory(require('./i18n')._dict);
  else root.CzekSiteDocument=factory(root.I18N._dict);
})(typeof window !== 'undefined' ? window : this, function(dict){
  'use strict';
  const draftCss = '.site-draft{--ink:#17231e;--accent:#14684d;box-sizing:border-box;max-width:64rem;margin:1.2rem auto;padding:clamp(1.2rem,4vw,3rem);background:#faf9f2;color:var(--ink);font:1rem/1.6 system-ui,sans-serif;overflow-wrap:anywhere;border-radius:.9rem}.site-draft *{box-sizing:border-box}.site-draft header{padding:1.2rem 0 1.8rem;border-bottom:2px solid var(--ink)}.site-draft .eyebrow,.site-draft small{font:bold .75rem/1.5 system-ui,sans-serif;color:var(--accent);letter-spacing:.05em}.site-draft h1{font:bold clamp(2.2rem,5vw,4.2rem)/1.08 system-ui,sans-serif;letter-spacing:-.04em;margin:.55rem 0;color:var(--ink)}.site-draft h2{color:var(--ink);font:bold 1.5rem/1.3 system-ui,sans-serif;margin:0 0 .45rem}.site-draft p{color:var(--ink);max-width:64ch;white-space:pre-line;margin:.4rem 0}.site-draft nav{display:flex;gap:.45rem;flex-wrap:wrap;margin:1rem 0}.site-draft nav a,.site-draft nav button{border:1px solid var(--accent);background:transparent;color:var(--accent);border-radius:1rem;padding:.2rem .85rem;font:inherit;text-decoration:none;cursor:pointer}.site-draft section{background:transparent;color:var(--ink);padding:1.2rem 0;margin:0;border:0;border-bottom:1px solid #c9d2c9}.site-draft .site-notes{margin-top:1.2rem;padding:1rem;background:#efeee5;border-radius:.55rem}.site-draft .site-notes h2{font-size:1rem}.site-draft :focus-visible{outline:3px solid var(--accent);outline-offset:2px}';
  const esc = s => s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  // No markup, paths, URLs or renderer-supplied IDs become document structure.
  const layoutIds = ['landing','portfolio','blog','docs'];
  const keys=(o,list)=>!!o && typeof o==='object' && !Array.isArray(o) &&
    Object.keys(o).length===list.length && list.every(k=>Object.hasOwn(o,k));
  const text=(s,max)=>typeof s==='string' && s.length<=max*2 && !!s.trim() &&
    Array.from(s).length<=max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ud800-\udfff\u202a-\u202e\u2066-\u2069]/u.test(s);
  function serialize(x) {
    const fields=['v','lang','layout','name','lead','sections','ai','includeNotes'];
    if(x?.includeNotes===true)fields.push('notes');
    if(!keys(x,fields) || x.v!==1 || !['cs','en'].includes(x.lang) || !layoutIds.includes(x.layout) ||
      typeof x.ai!=='boolean' || typeof x.includeNotes!=='boolean' || !text(x.name,120) ||
      !text(x.lead,300) || (x.includeNotes && !text(x.notes,2000)) ||
      !Array.isArray(x.sections) || x.sections.length!==3 || Object.keys(x.sections).length!==3)return null;
    for(let i=0;i<3;i++){
      if(!Object.hasOwn(x.sections,i))return null;
      const row=x.sections[i];
      if(!keys(row,['body','suggested']) || typeof row.suggested!=='boolean' || !text(row.body,2000))return null;
    }
    const t=k=>dict[k][x.lang==='en'?1:0], prefix='site.'+x.layout;
    const s={...x,kind:t(prefix),sections:x.sections.map((row,i)=>({...row,id:'s'+(i+1),title:t(prefix+'ABC'[i])}))};
    const includeNotes=x.includeNotes;
    const nav=s.sections.map(x=>'<a href="#'+x.id+'">'+esc(x.title)+'</a>').join('\n');
    const sections=s.sections.map(x=>'<section id="'+x.id+'"><h2>'+esc(x.title)+'</h2>'+
      (x.suggested?'<small>'+esc(t('site.placeholder'))+'</small>':'')+'<p>'+esc(x.body)+'</p></section>').join('\n');
    const notes=includeNotes && s.notes?'<aside class="site-notes"><h2>'+esc(t('site.notes'))+'</h2><p>'+esc(s.notes)+'</p></aside>':'';
    return '<!doctype html>\n<html lang="'+s.lang+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'+
      '<title>'+esc(s.name)+'</title><style>'+draftCss+'</style></head>\n<body><main class="site-draft"><header><span class="eyebrow">'+esc(s.kind)+(s.ai?' · '+esc(t('site.aiDraft')):'')+'</span><h1>'+
      esc(s.name)+'</h1><p>'+esc(s.lead)+'</p></header>\n<nav aria-label="'+esc(t('site.nav'))+'">'+nav+'</nav>\n'+sections+notes+'\n</main></body></html>';
  }
  return Object.freeze({serialize,draftCss});
});
