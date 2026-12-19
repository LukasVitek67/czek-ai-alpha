'use strict';
// A separate ephemeral renderer. Load only a trusted, network-denied shell.
// Inspect inert markup, never navigate to project files or submit a form.
const { BrowserWindow, session } = require('electron');

const shell='<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; form-action \'none\'; base-uri \'none\'"><style>*,*::before,*::after{animation:none!important;transition:none!important}</style>';
function mount(html){
  const t=document.createElement('template');
  t.innerHTML=html;
  for(const el of t.content.querySelectorAll('script,object,embed,iframe,frame,frameset,base,meta,link,portal,animate,set,foreignObject'))el.remove();
  for(const el of t.content.querySelectorAll('*')){
    for(const a of [...el.attributes])if(/^on|^is$|^autofocus$|^srcdoc$/i.test(a.name))el.removeAttribute(a.name);
  }
  document.body.replaceChildren(t.content);
}
function inspect(structure,layout){
  const issues=[];
  const all=s=>Array.from(document.querySelectorAll(s));
  const tag=e=>e.localName+(e.id?'#'+e.id:e.getAttribute('name')?'[name='+e.getAttribute('name')+']':e.classList.length?'.'+e.classList[0]:'');
  const warn=(e,message)=>{
    if(issues.length<12)issues.push(tag(e).replace(/[^a-zA-Z0-9_.#=[\]-]/g,'_').slice(0,64)+' '+message);
  };
  if(structure){
    const ids=new Set();
    for(const e of all('[id]')){
      if(e.id && ids.has(e.id))warn(e,'duplicate id. Use a unique id and update its references.');
      ids.add(e.id);
    }
    const names=new Set(all('a[name]').map(a=>a.name));
    const placeholders=all('a[href="#"],a[href=""]').filter(a=>!a.hasAttribute('download')&&a.getAttribute('role')!=='button');
    if(placeholders.length)warn(placeholders[0],placeholders.length+' link(s) with empty or # destination. Connect navigation to real sections or routes. For actions use buttons. Keep intentional back-to-top links.');
    for(const a of all('a[href^="#"]')){
      let id=a.getAttribute('href').slice(1);
      try{id=decodeURIComponent(id)}catch{}
      const dest=id && document.getElementById(id);
      if(dest && dest.contains(a) && /číst|číst více|celý článek|zobrazit více|read more|full article|view details|learn more/i.test(a.textContent)){
        warn(a,'detail link points back to its own preview. Create a separate, substantive detail section with its own id and link there.');
      }
      if(dest && /číst|celý článek|read more|full article/i.test(a.textContent) && !dest.contains(a)){
        const content=dest.textContent.trim();
        if(content.length<200 && /\.{3}$|…$|lorem ipsum|podrobný obsah|placeholder/i.test(content))warn(a,'article destination contains placeholder text. Write real article content in each linked detail section, keeping all existing navigation and form fields.');
      }
      if(dest && !dest.contains(a) && !dest.textContent.trim() && !dest.childElementCount && dest.getBoundingClientRect().height>0)warn(a,'link points to an empty element. Confirm the destination has actual content.');
      if(issues.length<12 && id && !id.startsWith('/') && id!=='top' && !id.includes(':~:') && !ids.has(id) && !names.has(id))warn(a,'fragment target #'+id.replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,50)+' missing for link '+allLinksIndex(a)+'. Add its real section or link to a matching existing id.');
    }
    function allLinksIndex(a){return Array.prototype.indexOf.call(document.links,a)+1}
    for(const l of all('label[for]'))if(!l.control)warn(l,'label does not resolve to a control. Match for to the input id.');
    for(const e of all('[aria-labelledby],[aria-describedby],[aria-controls]')){
      for(const attr of ['aria-labelledby','aria-describedby','aria-controls']){
        const v=e.getAttribute(attr);
        if(v && v.trim().split(/\s+/).some(id=>!ids.has(id)))warn(e,attr+' references a missing id. Check the rendered state.');
      }
    }
    for(const e of all('input,textarea,select')){
      if(e.disabled||e.matches('input[type=hidden],input[type=reset],input[type=submit],input[type=button],input[type=image]'))continue;
      if(!e.labels?.length&&!e.getAttribute('aria-label')?.trim()&&!e.getAttribute('aria-labelledby')&&!e.title)warn(e,'missing associated label. A placeholder alone is insufficient.');
      if(e.form&&!e.name)warn(e,'unnamed control is excluded from native form submission.');
      if(e.min&&e.max&&Number(e.min)>Number(e.max)&&e.type!=='time')warn(e,'minimum exceeds maximum.');
    }
    for(const e of all('img:not([alt])'))if(!e.matches('[aria-hidden=true],[role=presentation],[role=none]'))warn(e,'add alt text or an empty alt for decoration.');
    for(const e of all('button,a[href]'))if(!e.textContent.trim()&&!e.title&&!e.getAttribute('aria-label')&&!e.getAttribute('aria-labelledby')&&!e.querySelector('img[alt]:not([alt=""]),svg title'))warn(e,'no accessible name detected.');
  }
  const width=document.documentElement.clientWidth;
  if(layout && document.documentElement.scrollWidth>width+2){
    let widest=document.body,edge=width;
    for(const e of all('body *')){
      const r=e.getBoundingClientRect();
      if(r.right>edge && r.width>0){widest=e;edge=r.right}
      if(e.scrollWidth>e.clientWidth+2 && e.clientWidth && r.left+e.scrollWidth>=edge && getComputedStyle(e).overflowX==='visible'){
        widest=e;edge=r.left+e.scrollWidth;
      }
    }
    warn(widest,'page overflows horizontally by '+(document.documentElement.scrollWidth-width)+'px at viewport '+innerWidth+'px. Wrap long text (overflow-wrap:anywhere), constrain widths or scroll wide tables locally. Do not hide content.');
  }
  return issues;
}
async function render(html,probe){
  if(typeof html!=='string'||html.length>350000)throw Error('Invalid audit input');
  const ses=session.fromPartition('czek-render-check',{cache:false});
  ses.setPermissionRequestHandler((_w,_p,cb)=>cb(false));
  ses.setPermissionCheckHandler(()=>false);
  ses.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!d.url.startsWith('data:text/html,')}));
  const win=new BrowserWindow({show:false,frame:false,skipTaskbar:true,useContentSize:true,width:390,height:844,webPreferences:{session:ses,sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  const wc=win.webContents;
  wc.setWindowOpenHandler(()=>({action:'deny'}));
  wc.on('will-navigate',e=>e.preventDefault());
  const close=()=>{if(!win.isDestroyed())win.destroy()};
  const timer=setTimeout(close,6000);
  try{
    await win.loadURL('data:text/html,'+encodeURIComponent(shell+'<body></body>'));
    const run=(fn,...args)=>wc.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')');
    const layout=!/<link\b[^>]*\bstylesheet\b|@import\b/i.test(html);
    wc.debugger.attach('1.3');
    const size=(width,height)=>wc.debugger.sendCommand('Emulation.setDeviceMetricsOverride',{width,height,mobile:false,deviceScaleFactor:1});
    await size(390,844);
    await run(mount,html);
    const issues=await run(inspect,true,layout);
    if(layout){
      await size(1440,900);
      issues.push(...await run(inspect,false,true));
    }
    const result={issues:[...new Set(issues)],layout};
    if(probe)result.sample=await run(probe);
    return result;
  }finally{clearTimeout(timer);close()}
}
let tail=Promise.resolve(),pending=0;
function audit(html){
  if(pending>=3)return Promise.resolve({skipped:true});
  pending++;
  const next=tail.then(()=>render(html)).finally(()=>{pending--});
  tail=next.catch(()=>{});
  return next;
}
module.exports={audit,render};
