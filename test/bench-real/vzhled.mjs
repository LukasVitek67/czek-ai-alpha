// Vzhled hotového webu v měřitelných bodech: co by designér vrátil. Plný počet z test/bench-real/tasks.mjs měly 25. 12. 2026
// i weby, kde nadpis ležel pod fotkou a návštěvník viděl kus kódu.
// node test/bench-real/vzhled.mjs <složka webu | index.html> … → body a co chybí
import { pathToFileURL } from 'node:url'; import fs from 'node:fs'; import path from 'node:path';
import { openBrowser } from '../../src/guard/cdp.mjs';

const PC = `(async()=>{
  const vis=e=>e.checkVisibility({opacityProperty:true,visibilityProperty:true})&&e.getBoundingClientRect().width>1, all=(q,r=document)=>[...r.querySelectorAll(q)].filter(vis), txt=e=>(e.innerText||'').replace(/\\s+/g,' ').trim();
  for(let y=0;y<document.documentElement.scrollHeight;y+=500){scrollTo(0,y);await new Promise(r=>setTimeout(r,60))} scrollTo(0,0); await new Promise(r=>setTimeout(r,300));
  const x=Object.assign(document.createElement('canvas'),{width:1,height:1}).getContext('2d',{willReadFrequently:true}), rgb=c=>{x.clearRect(0,0,1,1);x.fillStyle='#000';x.fillStyle=c;x.fillRect(0,0,1,1);return [...x.getImageData(0,0,1,1).data]}, lum=c=>{const [r,g,b]=c.map(v=>(v/=255)<=.03928?v/12.92:((v+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b};
  const under=e=>{for(let p=e;p;p=p.parentElement){const s=getComputedStyle(p);if(s.backgroundImage!=='none')return null;const c=rgb(s.backgroundColor);if(c[3]>250)return c}return [255,255,255,255]};
  const out=[], add=(n,ok,d)=>out.push([n,!!ok,String(d??'').slice(0,140)]);
  const h=all('h1')[0]; let seen=0,n=0; if(h){h.scrollIntoView({block:'center',behavior:'instant'});const g=document.createRange();g.selectNodeContents(h);for(const r of g.getClientRects())for(const k of [.1,.5,.9]){const t=document.elementFromPoint(r.left+r.width*k,r.top+r.height/2);n++;if(t&&(h.contains(t)||t.contains(h)))seen++}scrollTo(0,0)}
  add('hlavní nadpis je vidět',h&&n&&seen/n>.9,h?seen+'/'+n:'není h1');
  add('hlavní nadpis je na první obrazovce',h&&h.getBoundingClientRect().bottom<=innerHeight,h&&Math.round(h.getBoundingClientRect().bottom)+' px');
  const code=/['"\`]\\s*\\+\\s*[\\w.$]+\\s*\\+\\s*['"\`]|\\$\\{|\\{\\{|\\[object |(^|\\s)(undefined|NaN)(\\s|$)|lorem ipsum|';"?>/i; const bad=all('body *').filter(e=>!e.closest('script,style,pre,code,textarea')&&[...e.childNodes].some(c=>c.nodeType===3&&code.test(c.data)));
  add('v textu není kód ani výplň',!bad.length,bad[0]&&txt(bad[0]));
  const src=all('img').map(i=>i.currentSrc||i.src), dup=src.filter((s,i)=>src.indexOf(s)!==i); add('žádná fotka není použitá dvakrát',!dup.length,dup[0]&&dup[0].split('/').pop());
  const crop=all('img').filter(i=>{const r=i.getBoundingClientRect();return getComputedStyle(i).objectFit==='cover'&&i.naturalWidth&&r.width>200&&Math.max((r.width/r.height)/(i.naturalWidth/i.naturalHeight),(i.naturalWidth/i.naturalHeight)/(r.width/r.height))>2.4}); add('fotky nejsou uříznuté na proužek',!crop.length,crop[0]&&crop[0].src.split('/').pop());
  const filled=e=>{const c=rgb(getComputedStyle(e).backgroundColor);const u=under(e.parentElement);return c[3]>200&&u&&Math.abs(lum(c.slice(0,3))-lum(u.slice(0,3)))>.15}; const main=all('main a,main button,.hero a,section a,[class*=open-] a,body>div a').filter((e,i,a)=>a.indexOf(e)===i&&!e.closest('nav,header')&&e.getBoundingClientRect().bottom<innerHeight&&e.getBoundingClientRect().height>28&&filled(e)); add('na první obrazovce jedno hlavní tlačítko',main.length<=1,main.map(txt).join(' | '));
  add('hlavní tlačítko je vidět bez posouvání',all('a,button').some(e=>!e.closest('nav,header')&&e.getBoundingClientRect().height>28&&e.getBoundingClientRect().bottom<=innerHeight&&(filled(e)||parseFloat(getComputedStyle(e).borderTopWidth)>0)));
  const low=[]; for(const e of all('body *')){const own=[...e.childNodes].filter(c=>c.nodeType===3).map(c=>c.data).join('').trim();if(own.length<2||e.closest('option,select'))continue;const s=getComputedStyle(e),u=under(e);if(!u)continue;let c=rgb(s.color);let o=1;for(let p=e;p;p=p.parentElement)o*=+getComputedStyle(p).opacity;const a=c[3]/255*o;c=c.slice(0,3).map((v,i)=>v*a+u[i]*(1-a));const A=lum(c),B=lum(u.slice(0,3)),k=(Math.max(A,B)+.05)/(Math.min(A,B)+.05),big=parseFloat(s.fontSize)>=24;if(k<(big?3:4.5)-.05)low.push([k.toFixed(1),own.slice(0,40)])} add('text má dostatečný kontrast',!low.length,low[0]&&low[0].join(' '));
  const wide=all('p').filter(e=>{const l=txt(e).length;if(l<120)return false;const g=document.createRange();g.selectNodeContents(e);const rows=new Set([...g.getClientRects()].map(r=>Math.round(r.top)));return l/rows.size>95}); add('řádky se dají číst (do 95 znaků)',!wide.length,wide[0]&&txt(wide[0]));
  const heads=all('main h2,main h3,section h2,section h3').filter((e,i,a)=>a.indexOf(e)===i); const glued=heads.filter(e=>{const r=e.getBoundingClientRect(),p=e.previousElementSibling,q=e.nextElementSibling;if(!p||!q||!vis(p)||!vis(q))return false;const a=p.getBoundingClientRect(),b=q.getBoundingClientRect();if(a.bottom>r.top+2||b.top<r.bottom-2||b.left>r.right||a.right<r.left)return false;return r.top-a.bottom<b.top-r.bottom-1||r.top-a.bottom<12}); add('nadpis patří k textu pod sebou',!glued.length,glued[0]&&txt(glued[0]));
  const secs=all('main > section, main > div, body > section, body > div').filter(e=>e.getBoundingClientRect().height>120); const bgs=secs.map(e=>{const c=getComputedStyle(e).backgroundColor;return rgb(c)[3]<10?'':c}); const run=bgs.some((b,i)=>b&&i&&bgs[i-1]===b&&parseFloat(getComputedStyle(secs[i]).marginTop)<8); add('dvě barevné sekce nesplývají',!run);
  const pr=h&&h.previousElementSibling; add('háčky nadpisu neleží na řádku nad ním',!pr||!vis(pr)||!txt(pr)||h.getBoundingClientRect().top-pr.getBoundingClientRect().bottom>=.2*parseFloat(getComputedStyle(h).fontSize)||parseFloat(getComputedStyle(h).lineHeight)>=1.25*parseFloat(getComputedStyle(h).fontSize),pr&&txt(pr));
  const edge=all('body *').filter(e=>[...e.childNodes].some(c=>c.nodeType===3&&c.data.trim().length>2)).filter(e=>{const g=document.createRange();g.selectNodeContents(e);const r=g.getBoundingClientRect();return r.left<8&&r.right>0||r.right>innerWidth-8}); add('text se nelepí na okraj okna',!edge.length,edge[0]&&txt(edge[0]));
  const sizes=new Set(all('body *').filter(e=>[...e.childNodes].some(c=>c.nodeType===3&&c.data.trim().length>1)).map(e=>Math.round(parseFloat(getComputedStyle(e).fontSize)))); add('nejvýš 8 velikostí písma',sizes.size<=8,[...sizes].sort((a,b)=>a-b).join(' '));
  return out})()`;
const MOBIL = `(()=>{const vis=e=>e.checkVisibility({opacityProperty:true,visibilityProperty:true})&&e.getBoundingClientRect().width>1,out=[];
  out.push(['mobil: nic nepřečnívá',document.documentElement.scrollWidth<=innerWidth+1,document.documentElement.scrollWidth]);
  const t=[...document.querySelectorAll('nav a,header a,button,.button,input:not([type=hidden]),select')].filter(vis).filter(e=>{const r=e.getBoundingClientRect();return r.height<36&&!/^(checkbox|radio)$/.test(e.type)}); out.push(['mobil: na odkazy a tlačítka se dá trefit (36 px)',!t.length,t[0]?(t[0].innerText||t[0].name||'').trim()+' '+Math.round(t[0].getBoundingClientRect().height)+' px':'']);
  const s=[...document.querySelectorAll('p,li,a,small,label,span')].filter(vis).filter(e=>[...e.childNodes].some(c=>c.nodeType===3&&c.data.trim().length>1)&&parseFloat(getComputedStyle(e).fontSize)<13); out.push(['mobil: písmo aspoň 13 px',!s.length,s[0]?s[0].innerText.trim().slice(0,40):'']);
  const h=[...document.querySelectorAll('h1')].find(vis); out.push(['mobil: hlavní nadpis začíná na první obrazovce',h&&h.getBoundingClientRect().top<innerHeight-40,h?Math.round(h.getBoundingClientRect().top)+' px':'']); return out})()`;

/** Vrátí [[co, splněno, podrobnost]…] pro stránku na adrese url. */
export async function vzhled(b, url) {
  const p = await b.newPage({ w: 1440, h: 900 }); await p.goto(url); await p.wait(1200); const pc = await p.eval(PC, 30000);
  await p.goto(url); await p.size(390, 844, true); await p.wait(600); return [...pc, ...await p.eval(MOBIL)];
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1').replace(/%20/g, ' '))) {
  const b = await openBrowser(); let sum = 0, max = 0;
  for (const a of process.argv.slice(2)) { const f = fs.statSync(a).isDirectory() ? path.join(a, 'index.html') : a, r = await vzhled(b, pathToFileURL(path.resolve(f)).href), ok = r.filter((x) => x[1]).length; sum += ok; max += r.length; console.log(`${path.basename(path.dirname(path.resolve(f)))}: ${ok}/${r.length}` + r.filter((x) => !x[1]).map((x) => `\n   chybí: ${x[0]}${x[2] ? ' (' + x[2] + ')' : ''}`).join('')); }
  console.log(`celkem ${sum}/${max}`); await b.close(); process.exit(0);
}
