// Kontrola hotového webu: když agent skončí a v zadání měnil statickou stránku, czek-ai ji skrytě otevře ve skutečném
// prohlížeči, skutečnou myší proklikne tlačítka a agentovi vrátí jen konkrétní selhání (nejvýš MAX_ROUNDS kol).
// Proč: rozbor chatů 19. 12. – nejčastější stížnost „tlačítko nefunguje“ / „stále nefunguje“ po tom, co agent hlásil
// hotovo. Zásada (Anthropic, Unhobbling agent harnesses, 8. 12. 2026): místo obecného „ověř si to“ kontrola proti
// jasnému cíli, konkrétní chyby zpět a omezený počet pokusů.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { openBrowser, findBrowser } from './cdp.mjs';
import { desktopRoot } from './desktop.mjs';
import { finalForm } from './lang.mjs';

export const MAX_ROUNDS = 3;
const SKIP = /^(node_modules|\.git|\.czek|\.claude|\.opencode|dist|build|target|vendor|\.next|\.venv|__pycache__)$/i;
const TYPES = { '.html': 'text/html', '.htm': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.wasm': 'application/wasm', '.woff2': 'font/woff2' };

/** Webové soubory změněné od `since` (i ty, které agent zapsal přes bash). */
export function changedWebFiles(dir, since, { max = 4000, depth = 4 } = {}) {
  const out = [];
  let n = 0;
  (function walk(d, k) {
    let list;
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const f of list) {
      if (++n > max) return;
      const p = path.join(d, f.name);
      if (f.isDirectory()) { if (k < depth && !SKIP.test(f.name)) walk(p, k + 1); } else if (f.isFile() && /\.(?:html?|css|[cm]?js|tsx?|jsx|vue|svelte|astro|scss)$/i.test(f.name)) { try { if (fs.statSync(p).mtimeMs >= since) out.push(p); } catch {} }
    }
  })(dir, 0);
  return out;
}

/** Stránky, které se mají zkusit: změněné .html, jinak index.html nejblíž změněnému .css/.js. Projekt s buildem = nic. */
export function pagesOf(dir, files) {
  const pages = new Set(files.filter((f) => /\.html?$/i.test(f)));
  if (!pages.size) {
    for (const f of files) for (let d = path.dirname(f); ; d = path.dirname(d)) {
      const i = path.join(d, 'index.html');
      if (fs.existsSync(i)) { pages.add(i); break; }
      if (path.relative(dir, d) === '' || path.dirname(d) === d) break;
    }
  }
  const built = (f) => {
    for (let d = path.dirname(f); ; d = path.dirname(d)) {
      try { const j = JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')); const dep = { ...j.dependencies, ...j.devDependencies }; return ['vite', 'next', 'react-scripts', 'astro', 'webpack', 'parcel', '@angular/core', '@sveltejs/kit', 'electron', '@tauri-apps/cli'].some((x) => x in dep); } catch {}
      if (path.relative(dir, d) === '' || path.dirname(d) === d) return false;
    }
  };
  return [...pages].filter((f) => !built(f) && !/\{%|\{\{\s*[\w.]+\s*\}\}|<\?php/.test(read(f))).sort((a, b) => (path.basename(b) === 'index.html') - (path.basename(a) === 'index.html') || a.length - b.length).slice(0, 3);
}
const read = (f) => { try { return fs.readFileSync(f, 'utf8').slice(0, 2e6); } catch { return ''; } };

// Inspect a fresh build only when a supported front-end project has already produced it.
export function builtPages(dir, files, since) {
  const sources = new Map();
  const base = path.resolve(dir);
  const frameworks = ['vite', 'astro', 'react-scripts', 'next', '@sveltejs/kit'];
  for (const file of files) {
    for (let d = path.dirname(file); ; d = path.dirname(d)) {
      try {
        const packageJson = JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8'));
        const deps = { ...packageJson.dependencies, ...packageJson.devDependencies };
        if (frameworks.some(name => name in deps)) {
          const at = fs.statSync(file).mtimeMs;
          sources.set(d, Math.max(at, sources.get(d) || since));
        }
        break;
      } catch {}
      if (d === base || path.dirname(d) === d) break;
    }
  }
  const found = [];
  for (const [dir, latest] of sources) {
    for (const out of ['dist', 'build', 'out']) {
      const file = path.join(dir, out, 'index.html');
      try {
        if (path.relative(fs.realpathSync(dir), fs.realpathSync(file)).startsWith('..')) continue;
        const entry = fs.statSync(file);
        if (!entry.isFile() || entry.mtimeMs < since || entry.mtimeMs + 1000 < latest) continue;
        found.push(file);
        break;
      } catch {}
    }
  }
  return found.slice(0, 3);
}

/** Stránka, kterou posílá vlastní server projektu → kořen jejích souborů, jinak null. Otevřená z disku by hlásila chyby, které nejsou:
 *  31. 12. 2026 kvůli nim agent v projektu se server.js přepsal cesty /styl.css, skript i styly, o které nikdo nestál. */
export function serverRoot(dir, file) {
  const html = read(file), at = path.dirname(file);
  const abs = [...html.matchAll(/<(?:link|script|img|source)\b[^>]*?\s(?:href|src)\s*=\s*["']?\/(?!\/)([^"'\s>?#]+)/gi)].map((m) => m[1]);
  let root = null;
  for (let d = at; ; d = path.dirname(d)) {
    if (abs.some((a) => fs.existsSync(path.join(d, a)))) { root = d; break; }
    if (path.relative(dir, d) === '' || path.dirname(d) === d) break;
  }
  const local = [...html.matchAll(/<script\b[^>]*?\ssrc\s*=\s*["']?(?!https?:|\/\/)([^"'\s>?#]+)/gi)].map((m) => read(path.join(m[1].startsWith('/') ? root || at : at, m[1])));
  const api = [html, ...local].some((t) => /(?:fetch|axios(?:\.\w+)?|EventSource|\.open)\(\s*(?:["'][A-Z]+["']\s*,\s*)?["'`]\/(?!\/)/.test(t)) || /<form\b[^>]*\saction\s*=\s*["']?\/(?!\/)/i.test(html);
  if (!api && !root) return null;
  for (let d = at; ; d = path.dirname(d)) {
    if (hasServer(d)) return root || at;
    if (path.relative(dir, d) === '' || path.dirname(d) === d) return null;
  }
}
function hasServer(d) {
  try { const j = JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')); if (/\b(?:node|nodemon|tsx|ts-node|bun|deno)\s+(?!--test)\S/.test(`${j.scripts?.start || ''}\n${j.scripts?.dev || ''}`) || ['express', 'fastify', 'koa', 'hono', '@hapi/hapi', 'polka'].some((x) => x in { ...j.dependencies, ...j.devDependencies })) return true; } catch {}
  return ['server.js', 'server.mjs', 'server.cjs', 'server.ts', 'app.py', 'main.py', 'server.py', 'manage.py', 'main.go', 'config.ru', 'artisan'].some((f) => /listen|serve|flask|fastapi|django|run\(|laravel|rack/i.test(read(path.join(d, f))));
}

function serve(root, { isolated = false } = {}) {
  const realRoot = fs.realpathSync(root);
  const csp = "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; sandbox allow-same-origin allow-scripts allow-forms";
  const s = http.createServer((q, r) => {
    let p;
    try { p = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname)); } catch { r.writeHead(400).end(); return; }
    if (path.relative(root, p).startsWith('..')) { r.writeHead(403).end(); return; }
    if (isolated && !['GET', 'HEAD'].includes(q.method)) { r.writeHead(405).end(); return; }
    try {
      if (fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
      const actual = fs.realpathSync(p);
      if (path.relative(realRoot, actual).startsWith('..') || !fs.statSync(actual).isFile()) { r.writeHead(403).end(); return; }
      const b = fs.readFileSync(actual);
      r.writeHead(200, {
        'content-type': TYPES[path.extname(actual).toLowerCase()] || 'application/octet-stream',
        ...(isolated ? { 'content-security-policy': csp } : {}),
      }).end(q.method === 'HEAD' ? undefined : b);
    } catch { r.writeHead(404).end(); }
  });
  return new Promise((ok) => s.listen(0, '127.0.0.1', () => ok({ port: s.address().port, close: () => s.close() })));
}

// viditelné ovládací prvky; popis = text, jak ho vidí uživatel
// (tlačítko, které by odeslalo formulář na cizí adresu, se nemačká)
// atributy on…, které nejsou celý JavaScript; new Function jen přečte, nic nespustí
const CUT_HANDLERS = `(()=>{const out=[];for(const e of document.querySelectorAll('*'))for(const a of e.attributes){if(!/^on[a-z]+$/.test(a.name)||!a.value.trim())continue;try{new Function('event',a.value)}catch(x){if(x instanceof SyntaxError&&out.length<3)out.push({name:a.name,el:'<'+e.localName+(e.id?' id="'+e.id+'"':'')+'>',end:a.value.trim().slice(-40)})}}return out})()`;
// hlavní nadpis pod fotkou: text napsaný před <img position:absolute> fotka zakryje celý (web kavárny 25. 12. 2026)
const HIDDEN_H1 = `(()=>{const h=[...document.querySelectorAll('h1')].find(e=>e.innerText.trim()&&e.checkVisibility({opacityProperty:true,visibilityProperty:true}));if(!h)return null;const y0=scrollY;h.scrollIntoView({block:'center',behavior:'instant'});const g=document.createRange();g.selectNodeContents(h);let n=0,c=0,by=null;for(const r of g.getClientRects())for(const k of [.1,.5,.9]){const x=r.left+r.width*k,y=r.top+r.height/2;if(r.width<8||x<0||y<0||x>=innerWidth||y>=innerHeight)continue;n++;const t=document.elementFromPoint(x,y);if(t&&/^(img|video)$/.test(t.localName)&&!h.contains(t)){c++;by=t}}scrollTo(0,y0);return n&&c/n>.6?{text:h.innerText.trim().slice(0,60),by:'<'+by.localName+' src="'+(by.getAttribute('src')||'').slice(0,60)+'">'}:null})()`;
// zbytek kódu nebo nevyplněná hodnota v textu, který návštěvník vidí; ukázky kódu (pre, code, textarea) se nehlásí
const CODE_TEXT = `(()=>{const re=/['"\`]\\s*\\+\\s*[\\w.$\\[\\]]+\\s*\\+\\s*['"\`]|['"\`];?\\s*\\)?;?\\s*"\\s*\\/?>|\\$\\{[^}]{1,60}\\}|\\{\\{\\s*[\\w.]+\\s*\\}\\}|\\[object [A-Z]\\w*\\]|(?:^|[\\s:(])(?:undefined|NaN)(?=$|[\\s.,:)%])/,out=[],w=document.createTreeWalker(document.body||document,NodeFilter.SHOW_TEXT);for(let n;(n=w.nextNode());){const p=n.parentElement,t=n.data.replace(/\\s+/g,' ').trim();if(!p||!t||p.closest('script,style,noscript,template,pre,code,kbd,samp,textarea,[contenteditable]')||!re.test(t)||(/^(?=.*(undefined|NaN))/.test(t)&&t.length>60&&!/[+$\\[{]/.test(t))||!p.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue;out.push(t.slice(0,80));if(out.length>2)break}return out})()`;
const CONTROLS = `[...document.querySelectorAll('button,[role=button],input[type=button],input[type=submit],a[onclick]')].map((e,i)=>{e.dataset.czekI=i;return e}).filter(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>3&&r.height>3&&s.visibility!=='hidden'&&s.display!=='none'&&!e.disabled&&e.getAttribute('aria-disabled')!=='true'&&!/^(https?:|mailto:|\\/\\/)/i.test((e.getAttribute('formaction')||e.form?.getAttribute('action')||''))&&e.checkVisibility({opacityProperty:true})}).map(e=>({i:+e.dataset.czekI,t:(e.innerText||e.value||e.getAttribute('aria-label')||e.id||e.className||'').toString().trim().replace(/\\s+/g,' ').slice(0,40)}))`;
const START = /start|play|begin|enter|launch|continue|hrát|hraj|začít|zač[ií]n|vstoup|spustit|pokračovat|nová hra/i;
// vyplní viditelná pole rozumnými hodnotami a vrátí odesílací tlačítko (vyhledávání a cizí adresy ne)
const FILL = `(()=>{const f=document.forms[INDEX];if(!f||!f.checkVisibility()||f.role==='search'||f.querySelector('[type=search],[type=password],[type=file]'))return null;const act=f.getAttribute('action');if(act&&/^(https?:|mailto:|\\/\\/)/i.test(act))return null;const b=[...f.querySelectorAll('button,[type=submit]')].find(b=>(b.type||'submit')==='submit'&&!b.disabled);if(!b||![...f.elements].some(e=>/^(text|email|tel|textarea|date|number|select-one)$/.test(e.type)))return null;
const d=new Date(Date.now()+3*864e5),day=d.toISOString().slice(0,10),V={email:'jana@example.com',tel:'+420777123456',date:day,time:'17:00','datetime-local':day+'T17:00',month:day.slice(0,7),url:'https://example.com',color:'#336699'};
for(const e of f.elements){if(e.disabled||e.readOnly||!e.type||/^(hidden|submit|button|reset|fieldset|output)$/.test(e.type)||!e.checkVisibility())continue;if(e.type==='select-one'){const o=[...e.options].find(o=>o.value&&!o.disabled);if(o)e.value=o.value}else if(e.type==='checkbox'||e.type==='radio')e.checked=true;else{let v=V[e.type];if(e.type==='number'||e.type==='range')v=String(Math.max(+e.min||1,1));if(e.type==='date'&&e.max&&v>e.max)v=e.max;Object.getOwnPropertyDescriptor(e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(e,v??'Jana Nováková')}e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))}
b.scrollIntoView({block:'center',behavior:'instant'});const r=b.getBoundingClientRect();window.__czekForm=true;return{x:r.x+r.width/2,y:r.y+r.height/2,t:(b.innerText||b.value||'').trim().slice(0,40),text:document.body.innerText}})()`;
const name = (e) => `"${e.t || 'button without text'}"`;
const uniq = (a) => [...new Set(a)];

// Prvek po skutečném kliknutí: zakrytý jiným prvkem / bez obsluhy a bez účinku / chyba
async function tryControl(page, c) {
  const before = page.events.errors.length;
  const at = await page.eval(`(()=>{const e=document.querySelector('[data-czek-i="${c.i}"]');if(!e)return null;e.scrollIntoView({block:'center',behavior:'instant'});const r=e.getBoundingClientRect();const x=Math.min(Math.max(r.x+r.width/2,1),innerWidth-2),y=Math.min(Math.max(r.y+r.height/2,1),innerHeight-2);const h=document.elementFromPoint(x,y);const ok=h&&(e.contains(h)||h.contains(e)&&!!h.closest('button,label,[role=button]')||h.shadowRoot);return{x,y,cover:ok?null:(h?h.tagName.toLowerCase()+(h.id?'#'+h.id:h.className&&typeof h.className==='string'?'.'+h.className.trim().split(/\\s+/)[0]:''):'nothing'),inForm:!!e.closest('form'),link:e.tagName==='A'&&!!e.getAttribute('href'),decl:e.hasAttribute('popovertarget')||e.hasAttribute('commandfor')}})()`);
  if (!at) return null;
  if (at.cover) return `The button ${name(c)} cannot be clicked: another element (${at.cover}) covers it.`;
  await page.eval(`(()=>{window.__czekM=0;window.__czekO?.disconnect();window.__czekO=new MutationObserver(()=>window.__czekM++);window.__czekO.observe(document,{subtree:true,childList:true,attributes:true,characterData:true});window.__czekU=location.href+scrollY})()`);
  const handled = at.inForm || at.link || at.decl || await page.hasListener(`document.querySelector('[data-czek-i="${c.i}"]')`);
  await page.click(at.x, at.y);
  await page.wait(250);
  const errs = page.events.errors.slice(before);
  if (errs.length) return `Clicking ${name(c)} throws: ${errs[0]}`;
  if (!handled && !page.events.dialogs.length && !(await page.eval('window.__czekM>0||location.href+scrollY!==window.__czekU').catch(() => true))) return `The button ${name(c)} does nothing: no click handler is attached to it.`;
  return null;
}

/** Zkontroluje jednu stránku. Vrací seznam konkrétních selhání (anglicky, pro model). */
export async function checkPage(browser, file, { direct = true, built = false, root = null, problems = [] } = {}) {
  let srv = null, url = pathToFileURL(file).href;
  let page;
  const open = async () => { await page.goto(url); await page.wait(900); };
  try {
    if (built) {
      srv = await serve(path.dirname(file), { isolated: true });
      url = `http://127.0.0.1:${srv.port}/${encodeURIComponent(path.basename(file))}`;
    } else if (root) { // stránka serveru: jen soubory, bez jeho API → zkouší se vzhled a chyby v kódu, ne tlačítka a data
      srv = await serve(root);
      url = `http://127.0.0.1:${srv.port}/${path.relative(root, file).split(path.sep).map(encodeURIComponent).join('/')}`;
    }
    page = await browser.newPage(built ? { readOnlyOrigin: new URL(url).origin } : {});
    await open();
    // moduly / fetch z disku prohlížeč zakazuje: zkusit přes http a podle toho poradit
    if (!built && !root && [...page.events.errors, ...page.events.failed].some((e) => /CORS policy|origin 'null'|Failed to fetch|ERR_FAILED|URL scheme "file"/i.test(e))) {
      if (direct) problems.push('Opened directly from disk (double-click on the file) the page does not work: the browser blocks ES modules and fetch() on file://. Use classic <script> tags and inline data so it works without a server.');
      await page.close();
      srv = await serve(path.dirname(file));
      url = `http://127.0.0.1:${srv.port}/${encodeURIComponent(path.basename(file))}`;
      page = await browser.newPage();
      await open();
    }
    const missing = () => page.events.failed.filter((f) => !/favicon|ERR_ABORTED|ERR_(INTERNET|NAME|CONNECTION|ADDRESS|NETWORK|TIMED|PROXY|CERT)/.test(f) && (/^file:|127\.0\.0\.1/.test(f) || /HTTP (4|5)\d\d/.test(f)));
    const staticFile = (f) => /\.(?:css|m?js|png|jpe?g|webp|svg|gif|ico|woff2?|mp4|webm|json)(?:[?#\s]|$)/i.test(f);
    for (const e of uniq(page.events.errors).filter((e) => !root || (/\b(?:Syntax|Reference)Error\b/.test(e) && !/in promise|JSON/.test(e))).slice(0, 4)) problems.push(`JavaScript error on load: ${e}`);
    for (const f of uniq(missing()).filter((f) => !root || (staticFile(f) && !/\/api\//.test(f))).slice(0, 5)) problems.push(`File not loaded: ${f.replace(/^file:\/\/\/\S*\//, '').replace(/^http:\/\/127\.0\.0\.1:\d+\//, '')}`);
    const blank = await page.eval(`!document.body||(!document.body.innerText.trim()&&!document.querySelector('canvas,svg,img,video,iframe'))`);
    if (blank && !root) problems.push('The page is empty: nothing is visible after it loads.');

    // slabší modely občas vloží čínský znak doprostřed latinky („měnící se龘“); stránka psaná znakově se nehlásí
    const stray = await page.eval(`(()=>{const t=document.body?.innerText||'',re=/[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}]/gu,n=(t.match(re)||[]).length;if(!n||n>12||n>Math.max(3,t.length*.02))return [];return t.split('\\n').filter(l=>l.match(re)&&/\\p{Script=Latin}{2}/u.test(l)).map(l=>l.trim().slice(0,80)).slice(0,3)})()`);
    if (stray.length) problems.push(`Stray foreign characters in the text: ${stray.map((t) => `"${t}"`).join(', ')}`);

    // uvozovka uvnitř atributu ho usekne: onsubmit="…innerHTML='<div class=\"done\">…'" → handler nefunguje a zbytek kódu
    // je vidět na stránce (web kavárny 25. 12. 2026)
    const cut = await page.eval(CUT_HANDLERS);
    for (const c of cut) problems.push(`The ${c.name} attribute of ${c.el} is cut off after ${JSON.stringify(c.end)}: a double quote inside the attribute ends it, a backslash does not help in HTML. Move the code to a <script> with addEventListener and delete the attribute.`);
    const under = await page.eval(HIDDEN_H1);
    if (under) problems.push(`The main heading "${under.text}" is hidden behind ${under.by}, visitors cannot see it. Put the text above the photo (position: relative; z-index: 1) or write the photo first.`);
    const code = await page.eval(CODE_TEXT);
    if (code.length) problems.push(`Pieces of code are visible as text on the page: ${code.map((t) => JSON.stringify(t)).join(', ')}.`);

    // nečitelný text: jen prvky s vlastním neprůhledným pozadím bez obrázku (jinde se podklad nedá určit jistě)
    const faint = await page.eval(`(()=>{const x=Object.assign(document.createElement('canvas'),{width:1,height:1}).getContext('2d',{willReadFrequently:true});const rgb=c=>{x.clearRect(0,0,1,1);x.fillStyle='#000';x.fillStyle=c;x.fillRect(0,0,1,1);return [...x.getImageData(0,0,1,1).data]};const L=c=>{const[r,g,b]=c.slice(0,3).map(v=>(v/=255)<=.03928?v/12.92:((v+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b};const out=[];for(const e of document.querySelectorAll('body *')){const s=getComputedStyle(e);if(s.backgroundColor==='rgba(0, 0, 0, 0)'||s.backgroundImage!=='none'||!e.checkVisibility({opacityProperty:true,visibilityProperty:true})||e.disabled||s.webkitTextFillColor!==s.color||s.backgroundClip==='text')continue;const t=[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join('').trim();if(t.length<2||e.getBoundingClientRect().width<8)continue;const a=rgb(s.backgroundColor),b=rgb(s.color);if(a[3]<255||b[3]<255)continue;const p=L(a),q=L(b),k=(Math.max(p,q)+.05)/(Math.min(p,q)+.05);if(k<2)out.push('"'+t.slice(0,30)+'" (contrast '+k.toFixed(1)+':1)')}return [...new Set(out)].slice(0,3)})()`);
    if (faint.length) problems.push(`Unreadable text, almost the same colour as its background: ${faint.join(', ')}. Aim for at least 4.5:1.`);

    // tlačítka: každé na čerstvě načtené stránce, „Start“ první
    const list = blank || root ? [] : (await page.eval(CONTROLS)).filter((c) => !/^[\d.,+\-−–*×x÷/=()%^]$/.test(c.t)); // klávesy kalkulačky zkouší calcCheck příkladem
    const picked = [...list.filter((c) => START.test(c.t)), ...list.filter((c) => !START.test(c.t))].filter((c, i, a) => a.findIndex((x) => x.t === c.t) === i).slice(0, 12);
    for (const c of picked) {
      await page.goto(url); page.events.errors.length = 0; page.events.dialogs.length = 0;
      await page.wait(350); await page.eval(CONTROLS);
      const r = await tryControl(page, c);
      if (r) problems.push(r);
      if (problems.length > 8) break;
    }
    if (!blank && !root && problems.length < 6) problems.push(...await calcCheck(page, url));
    // web založený nástrojem site_start: stažené fotky, které na stránce nejsou (model na ně rád zapomene)
    const idle = blank ? [] : unusedPhotos(path.dirname(file));
    if (idle.length) problems.push(`Photos were prepared but the page does not use them: ${idle.join(', ')}. Put them in: a \`section class="half"\` with a photo beside text, or \`section class="photos"\`.`);
    if (!blank) problems.push(...await page.eval(LOOKS));
    const stock = blank ? [] : stockPhotos(path.dirname(file));
    if (stock.length) for (const h of await page.eval(OWN_WORK.replace('NAMES', JSON.stringify(stock)))) problems.push(`Under "${h}" there are stock photos, so visitors would take them for this business's own work or people. Add a short visible note to that section (in Czech "Ilustrační foto"), or use text there instead.`);
    // formuláře: vyplnit, odeslat, něco se musí viditelně stát (formulář na cizí adresu se neodesílá)
    const forms = blank || root ? 0 : await page.eval(`document.forms.length`);
    for (let i = 0; i < Math.min(forms, 2); i++) {
      await page.goto(url); page.events.errors.length = 0; page.events.dialogs.length = 0; await page.wait(400);
      const f = await page.eval(FILL.replace('INDEX', i));
      if (!f) continue;
      await page.click(f.x, f.y); await page.wait(1600);
      const label = `"${f.t || 'submit'}"`, errs = page.events.errors.slice(0, 1);
      if (errs.length) { if (!problems.some((p) => p.includes(errs[0]))) problems.push(`Submitting the filled form with ${label} throws: ${errs[0]}`); continue; }
      if (page.events.dialogs.length) continue;
      const r = await page.eval(`({same:window.__czekForm===true,text:document.body.innerText,invalid:(()=>{const e=document.forms[${i}]?.querySelector(':invalid');return e?(e.name||e.id||e.type):null})()})`);
      if (r.same && r.invalid) continue; // pole, které neumíme vyplnit správně → nehlásit
      if (r.same ? r.text === f.text : r.text.trim() === f.text.trim()) problems.push(`Submitting the filled form with ${label} ${r.same ? 'does nothing visible' : 'only reloads the page'}: show a clear confirmation (and keep it on screen).`);
    }
    // hra / scéna na plátně: po startu běží, něco je vidět a nepadá
    if (await page.eval(`[...document.querySelectorAll('canvas')].some(c=>c.width*c.height>40000)||/new\\s+(THREE\\.)?WebGL(1)?Renderer/.test(document.documentElement.innerHTML)`)) {
      await page.goto(url); page.events.errors.length = 0; await page.wait(1200);
      const s = (await page.eval(CONTROLS)).find((c) => START.test(c.t));
      if (s) await tryControl(page, s);
      await page.wait(1800);
      for (const k of ['w', 'ArrowUp', 'd']) await page.key(k, { hold: 250 });
      await page.wait(600);
      for (const e of uniq(page.events.errors).slice(0, 2)) if (!problems.some((p) => p.includes(e))) problems.push(`JavaScript error ${s ? `after clicking ${name(s)} and pressing movement keys` : 'while running'}: ${e}`);
      if (s && (await page.eval(CONTROLS)).some((c) => c.t === s.t) && !problems.some((p) => p.includes(name(s)))) problems.push(`After clicking ${name(s)} the start screen stays visible, so the game does not start.`);
      const shades = await browser.shades(await page.shot());
      if (shades < 8) problems.push(`The canvas shows almost a single colour after start (${shades} distinct shades), so the player sees nothing. Check the camera, lights and the render loop.`);
    }
    // odkazy v rámci stránky, mobil, obsah schovaný animací
    await page.goto(url); await page.wait(400);
    const dead = await page.eval(`[...new Set([...document.querySelectorAll('a[href^="#"]')].filter(a=>{let h=a.getAttribute('href').slice(1);try{h=decodeURIComponent(h)}catch{}return h&&h!=='top'&&!document.getElementById(h)&&!document.getElementsByName(h).length&&!h.startsWith('/')}).map(a=>a.getAttribute('href')))].slice(0,6)`);
    if (dead.length) problems.push(`Links point to sections that do not exist: ${dead.join(', ')}`);
    const hidden = await page.eval(`(async()=>{for(let y=0;y<Math.min(document.documentElement.scrollHeight,15000);y+=500){scrollTo(0,y);await new Promise(r=>setTimeout(r,90))}await new Promise(r=>setTimeout(r,1100));const o=e=>{let v=1;for(let x=e;x;x=x.parentElement)v*=+getComputedStyle(x).opacity;return v};return [...document.querySelectorAll('main h1,main h2,main h3,main p,section h2,section h3,section p')].filter(e=>e.innerText.trim()&&e.offsetParent&&!e.closest('[aria-hidden=true],dialog,[role=dialog],[inert]')&&o(e)<.05).map(e=>e.innerText.trim().slice(0,40)).slice(0,3)})()`, 15000).catch(() => []);
    if (hidden.length >= 2) problems.push(`Text stays invisible (opacity 0) even after scrolling to it: ${hidden.map((t) => `"${t}"`).join(', ')}. Content must be visible without the animation.`);
    for (const viewport of [375, 320]) {
      await page.size(viewport, 812, true); await page.goto(url); await page.wait(500);
      const wide = await page.eval(`(()=>{const w=document.documentElement;if(!document.querySelector('meta[name=viewport]'))return 'no viewport';const limit=Math.min(w.clientWidth,${viewport});if(w.scrollWidth<=limit+2)return null;const e=[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>limit+2).sort((a,b)=>b.getBoundingClientRect().right-a.getBoundingClientRect().right)[0];return w.scrollWidth+' px, caused by '+(e?e.tagName.toLowerCase()+(e.id?'#'+e.id:typeof e.className==='string'&&e.className?'.'+e.className.trim().split(/\\s+/)[0]:''):'?')})()`);
      if (wide === 'no viewport') problems.push('The page has no <meta name="viewport" content="width=device-width, initial-scale=1">, so it is tiny on a phone.');
      else if (wide) problems.push(`On a ${viewport} px wide phone the page scrolls sideways (${wide}).`);
      if (wide === 'no viewport') break;
    }
  } finally { await page?.close().catch(() => {}); srv?.close(); }
  return uniq(problems).slice(0, 8);
}

/** Celá kontrola po dokončení; null = není co nebo čím kontrolovat. */
/** Jména volných fotek, které do projektu dal nástroj photos / site_start. */
export function stockPhotos(dir) { try { return [...fs.readFileSync(path.join(dir, 'images', 'FOTKY.txt'), 'utf8').matchAll(/^([\w-]+\.jpg): /gm)].map((m) => m[1]); } catch { return []; } }
/** Kalkulačka (tlačítka 0–9, + a =): opravdu na ní spočítá 7 + 8 a 0,1 + 0,2. */
async function calcCheck(page, url) {
  const KEYS = `(()=>{const o={};for(const e of document.querySelectorAll('button,input[type=button],[role=button],[onclick]')){const t=(e.innerText||e.value||'').trim(),r=e.getBoundingClientRect();if(t&&t.length<4&&r.width>8&&!(t in o))o[t]=[r.x+r.width/2,r.y+r.height/2]}return o})()`;
  await page.goto(url); page.events.errors.length = 0; await page.wait(300);
  const keys = await page.eval(KEYS), dot = keys['.'] ? '.' : keys[','] ? ',' : null;
  if (!keys['='] || !keys['+'] || ![...'0123456789'].every((d) => keys[d])) return [];
  // An unchanged example, keypad label or help text cannot stand in for the answer.
  const DISPLAY = `(() => [...document.querySelectorAll('body *')].flatMap(e=>{
    if(e.closest('button,[role=button],script,style,[hidden]')||!e.checkVisibility({opacityProperty:true,visibilityProperty:true}))return [];
    const value=e.matches('input:not([type=hidden]):not([type=button]),textarea')?e.value:
      e.matches('output,[role=status]')||!e.children.length?e.innerText:'';
    const raw=String(value||'').trim();
    const result=raw.includes('=')?raw.slice(raw.lastIndexOf('=')+1).trim():raw;
    return /^[-−+]?\\d+(?:[.,]\\d+)?$/.test(result)?[result.replace('−','-').replace(',','.')]:[];
  }))()`;
  const run = async (seq) => {
    await page.goto(url); page.events.errors.length = 0; await page.wait(300);
    const before = await page.eval(DISPLAY);
    const counts = new Map();
    for (const value of before) counts.set(value, (counts.get(value) || 0) + 1);
    for (const k of seq) { const q = (await page.eval(KEYS))[k]; if (q) await page.click(...q); await page.wait(40); }
    await page.wait(150);
    return (await page.eval(DISPLAY)).filter(value => {
      const remaining = counts.get(value) || 0;
      if (!remaining) return true;
      counts.set(value, remaining - 1);
      return false;
    });
  };
  const out = [], a = await run(['7', '+', '8', '=']);
  if (!a.some(value => Number(value) === 15)) {
    // proč: chyba z kliknutí (nejčastěji onclick="f(\\'7\\')" – v HTML se uvozovky neescapují)
    const err = page.events.errors[0], esc = await page.eval(`[...document.querySelectorAll('[onclick]')].filter(e=>/\\\\['"]/.test(e.getAttribute('onclick'))).length`);
    return ['This is a calculator, but clicking 7 + 8 = does not show 15.' + (err ? ` Error on click: ${err}.` : '') + (esc ? ` ${esc} onclick attributes contain \\' with a backslash. HTML needs plain quotes: onclick="add('7')".` : '')];
  }
  if (!dot) out.push('The calculator has no decimal point key, so 0.5 cannot be entered with the mouse.');
  else {
    const b = await run(['0', dot, '1', '+', '0', dot, '2', '=']);
    if (!b.some(value => Number(value) === 0.3)) {
      const artifact = b.find(value => /^0\.3\d{10,}$/.test(value) && Math.abs(Number(value) - 0.3) < 1e-10);
      const observed = artifact || b.at(-1);
      const detail = observed ? ' The display shows ' + observed + '.' : ' The result display does not update.';
      out.push('Clicking 0.1 + 0.2 = does not show 0.3.' + detail + ' Format the display value only, for example String(Number(result.toPrecision(12))), and keep the unrounded numeric value for subsequent operations. Recheck 7 + 8 = 15 too.');
    }
  }
  return out;
}
// co na stránce vidí člověk, ale ne měření funkcí: text splývající s pozadím, text přes text, fotka jako úzký pruh, jedna fotka pořád dokola
const LOOKS = `(()=>{const file=u=>{try{return u.startsWith('data:')?'embedded in the page':decodeURIComponent(u.split('/').pop()).slice(0,60)}catch{return 'image'}};const out=[],seen=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>4&&r.height>4&&s.visibility!=='hidden'&&s.display!=='none'&&e.checkVisibility?.({opacityProperty:true})!==false};
const q=t=>'"'+t.trim().replace(/\\s+/g,' ').slice(0,40)+'"';
const imgs=[...document.images].filter(i=>i.naturalWidth>300&&seen(i));
const n={};for(const i of imgs)n[i.currentSrc]=(n[i.currentSrc]||0)+1;
for(const [s,c] of Object.entries(n))if(c>2||c>1&&imgs.filter(i=>i.currentSrc===s&&i.getBoundingClientRect().width>=240).length>1)out.push('The photo '+file(s)+' is on the page '+c+' times. Use it once; get other photos or replace the rest with text.');
const thin=imgs.filter(i=>{const r=i.getBoundingClientRect();return r.height>200&&r.width<r.height/3.2||r.width>400&&r.height<40});
if(thin.length)out.push(thin.length+' photo(s) are squeezed into a narrow strip ('+thin.slice(0,2).map(i=>file(i.currentSrc)+' '+Math.round(i.getBoundingClientRect().width)+'x'+Math.round(i.getBoundingClientRect().height)).join(', ')+'). Fix the layout of that section.');
const ctx=new OffscreenCanvas(1,1).getContext('2d',{willReadFrequently:true}),rgba=c=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=c;ctx.fillRect(0,0,1,1);const d=ctx.getImageData(0,0,1,1).data;return [d[0],d[1],d[2],d[3]/255]};
const lum=c=>{const f=v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4};return .2126*f(c[0])+.7152*f(c[1])+.0722*f(c[2])};
const texts=[...document.querySelectorAll('h1,h2,h3,h4,p,li,a,button,label,small,span,em,i,dt,dd,td,th,b,strong,figcaption,label')].filter(e=>[...e.childNodes].some(x=>x.nodeType===3&&x.data.trim().length>2)&&seen(e)).slice(0,600);
const bad=[];for(const e of texts){let op=1,bg=null,skip=false;for(let x=e;x;x=x.parentElement){const s=getComputedStyle(x);if(s.backgroundImage!=='none'||s.backdropFilter!=='none'&&s.backdropFilter||s.mixBlendMode!=='normal'){skip=true;break}const b=rgba(s.backgroundColor);if(b[3]>.98){bg=b;break}if(b[3]>.02||s.position==='absolute'||s.position==='fixed'){skip=true;break}op*=+s.opacity}
if(skip||getComputedStyle(e).webkitBackgroundClip==='text'||e.disabled)continue;bg=bg||[255,255,255,1];const c=rgba(getComputedStyle(e).color),a=c[3]*op,m=[0,1,2].map(i=>c[i]*a+bg[i]*(1-a)),l1=lum(m),l2=lum(bg),k=(Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05);
const r=e.getBoundingClientRect();if(k<2.6&&!imgs.some(i=>{const b=i.getBoundingClientRect();return b.left<r.right&&b.right>r.left&&b.top<r.bottom&&b.bottom>r.top}))bad.push([e,k])}
if(bad.length)out.push('Text almost invisible against its background (contrast '+bad[0][1].toFixed(1)+':1, needs 4.5): '+bad.slice(0,3).map(([e])=>q(e.innerText)).join(', ')+(bad.length>3?' and '+(bad.length-3)+' more':'')+'.');
const box=e=>{const g=document.createRange();g.selectNodeContents(e);return [...g.getClientRects()].filter(r=>r.width>6&&r.height>6)};
const flow=[...new Set(texts.map(e=>{while(getComputedStyle(e).display==='inline'&&e.parentElement)e=e.parentElement;return e}))].filter(e=>{for(let x=e;x&&x!==document.body;x=x.parentElement){const p=getComputedStyle(x).position;if(p==='fixed'||p==='sticky'||p==='absolute')return false}return getComputedStyle(e).display!=='inline'}).slice(0,250).map(e=>[e,box(e)]);
o:for(let i=0;i<flow.length;i++)for(let j=i+1;j<Math.min(flow.length,i+9);j++){const [a,A]=flow[i],[b,B]=flow[j];if(a.contains(b)||b.contains(a))continue;for(const r of A)for(const s of B){const w=Math.min(r.right,s.right)-Math.max(r.left,s.left),h=Math.min(r.bottom,s.bottom)-Math.max(r.top,s.top);if(w>12&&h>Math.min(r.height,s.height)*.45){out.push('Text overlaps other text: '+q(a.innerText)+' and '+q(b.innerText)+'. Fix the layout of that section.');break o}}}
return out})()`;
const OWN_WORK = `(()=>{const n=NAMES,re=/naš(e|í|ich|i)\\s+(prác|realizac|zakáz|výrob|projekt|tým|lid)|ukázk[ya]\\s+(naší\\s+)?(prác|realizac|tvorby)|^realizace|^reference|portfolio|z naší dílny|our (work|team|projects)/i;return [...document.querySelectorAll('h2,h3')].filter(h=>{if(!re.test(h.innerText.trim()))return false;const s=h.closest('section')||h.parentElement;return [...s.querySelectorAll('img')].some(i=>n.some(x=>i.src.endsWith('/'+x)))&&!/ilustrační|illustrat|stock photo/i.test(s.innerText)}).map(h=>h.innerText.trim().slice(0,60))})()`;
/** Fotky ve složce images, na které neodkazuje žádné HTML/CSS/JS; jen u webu, který má styly ze site_start. */
export function unusedPhotos(dir) {
  try {
    const files = fs.readdirSync(dir), css = files.filter((f) => /^site.*\.css$/.test(f)).map((f) => fs.readFileSync(path.join(dir, f), 'utf8'));
    if (!css.some((t) => t.startsWith('/* Base from czek-ai'))) return [];
    const all = files.filter((f) => /\.(html?|css|js)$/i.test(f)).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
    return fs.readdirSync(path.join(dir, 'images')).filter((f) => /\.jpg$/i.test(f) && !all.includes(f)).slice(0, 4).map((f) => 'images/' + f);
  } catch { return []; }
}
// Soubory webu, jak vypadaly před prací: kopie složky stránky s vrácenými původními verzemi. null = nejde to jistě poznat.
function pageBefore(root, before, since) {
  const files = [], base = path.resolve(root), old = new Map([...before].map(([f, t]) => [path.resolve(f).toLowerCase(), t]));
  let size = 0, sure = true;
  (function walk(d) {
    let list; try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { sure = false; return; }
    for (const f of list) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) { if (!SKIP.test(f.name)) walk(p); continue; }
      if (!f.isFile()) continue;
      let st; try { st = fs.statSync(p); } catch { sure = false; continue; }
      if ((size += st.size) > 30e6 || files.length > 500) { sure = false; return; }
      if (st.mtimeMs >= since && WEB_FILE.test(f.name) && !old.has(p.toLowerCase())) sure = false; // změněné mimo editační nástroje: původní verzi neznáme
      files.push(p);
    }
  })(base);
  if (!sure) return null;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-web-pred-'));
  for (const p of files) { const t = old.get(p.toLowerCase()), to = path.join(tmp, path.relative(base, p)); if (t === null) continue; fs.mkdirSync(path.dirname(to), { recursive: true }); if (t === undefined) fs.copyFileSync(p, to); else fs.writeFileSync(to, t); }
  return tmp;
}
const WEB_FILE = /\.(?:html?|css|m?js|cjs)$/i;
/** Totéž nehezké místo před prací i po ní, i když se o pár pixelů pohnulo. */
const sameProblem = (p) => p.replace(/\(\d+ px, caused by [^)]*\)/, '').replace(/\d+(?:\.\d+)?:1/g, '');

/** `before` = Map(soubor → obsah před první úpravou v tomhle zadání, null = nebyl). S ní se nehlásí, co na stránce bylo už dřív:
 *  kdo chce přidat pole do formuláře, nestojí o přestavbu tabulky na mobilu. */
export async function webCheck(dir, since, { userText = '', timeoutMs = 75000, before = null } = {}) {
  if (!findBrowser()) return null;
  // stránky appek Tauri/Electron v běžném prohlížeči hlásí chyby, které v appce nejsou → ty se zkoušejí v jejím okně (desktop.mjs)
  const files = changedWebFiles(dir, since).filter((f) => !desktopRoot(f));
  const builds = builtPages(dir, files, since);
  const pages = [...builds, ...pagesOf(dir, files)].slice(0, 3);
  if (!pages.length) return null;
  const t0 = Date.now(), direct = !/localhost|server/i.test(userText);
  const browser = await openBrowser();
  let timer;
  // chyby se sbírají průběžně, ať je vypršení času nezahodí; nedokončená stránka dostane incomplete
  const out = pages.map((f) => ({ file: path.relative(dir, f).replace(/\\/g, '/') || f, problems: [], incomplete: true }));
  const work = (async () => {
    for (const [i, f] of pages.entries()) {
      if (Date.now() - t0 > timeoutMs / 2) break;
      const built = builds.includes(f), root = built ? null : serverRoot(dir, f);
      await checkPage(browser, f, { direct, built, root, problems: out[i].problems });
      const known = before && [...before].find(([p]) => path.resolve(p).toLowerCase() === path.resolve(f).toLowerCase());
      if (out[i].problems.length && before?.size && !built && known?.[1] !== null && Date.now() - t0 < timeoutMs / 2) {
        const base = root || path.dirname(f), tmp = pageBefore(base, before, since);
        if (tmp) try {
          const old = new Set((await checkPage(browser, path.join(tmp, path.relative(base, f)), { direct, root: root && tmp })).map(sameProblem));
          const mine = out[i].problems.filter((p) => !old.has(sameProblem(p)));
          if (mine.length < out[i].problems.length) { out[i].earlier = out[i].problems.length - mine.length; out[i].problems.splice(0, Infinity, ...mine); }
        } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
      }
      delete out[i].incomplete;
    }
  })();
  try {
    await Promise.race([work, new Promise((ok) => { timer = setTimeout(ok, timeoutMs); })]);
    const found = out.map((p) => ({ ...p, problems: uniq(p.problems).slice(0, 8) }));
    return { ms: 0, pages: found, get took() { return Date.now() - t0; } };
  } finally { clearTimeout(timer); work.catch(() => {}); await browser.close(); }
}

export const WEB_PREFIX = 'czek-ai opened your page in a real browser';
export const webText = (pages, round, request = '') => `${WEB_PREFIX} and clicked through it. These things do not work:\n${pages.filter((p) => p.problems.length).map((p) => `${p.file}\n${p.problems.map((x) => `- ${x}`).join('\n')}`).join('\n')}${pages.some((p) => p.incomplete) ? '\n(The check ran out of time and is not complete: there may be more problems.)' : ''}\n\nFix the causes in the files. The page is checked again when you finish.${request ? ` Then write the final message for the user again. It answers their request below (what is done, how you checked it), not this note; mention these fixes in half a sentence at most. ${finalForm(request)}\n"""\n${String(request).trim().slice(0, 1500)}\n"""` : ' Then finish with a short message in the user\'s language.'}${round >= MAX_ROUNDS ? ' This was the last check: if something still cannot be fixed, tell the user plainly which of these points does not work.' : ''}`;
