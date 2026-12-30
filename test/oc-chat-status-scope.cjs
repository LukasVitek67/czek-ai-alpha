'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const src=fs.readFileSync(require.resolve('../src/ocChats.js'),'utf8');
const clip=(first,last)=>{const a=src.indexOf(first),b=src.indexOf(last,a);assert.ok(a>=0&&b>a);return src.slice(a,b);};
function deferred(){let resolve;const promise=new Promise(ok=>{resolve=ok});return {promise,resolve};}
function fixture(){
 const location={pathname:'/A/session/x'},directory=()=>location.pathname.split('/')[1]||'';
 const calls=[],signals=[],statuses=[],body=()=>statuses.shift()??{ok:true,json:async()=>({})};
 const document={activeElement:null}; const timers=new Map();let now=0,timerId=0;
 const el=(tag,attrs,...children)=>({attrs,children,append(...x){for(const n of x)n.parentElement=this;children.push(...x);},
  remove(){this.parentElement.children.splice(this.parentElement.children.indexOf(this),1);},
  setAttribute(k,v){this.attrs[k]=v;},addEventListener(){}});
 const list={replaceChildren(...nodes){this.nodes=nodes;},contains:()=>false};
 const add={setAttribute(){},querySelector:()=>({})};
 const root={querySelector:q=>q==='[data-czek-list]'?list:add,querySelectorAll:()=>[]};
 const row=id=>({id,title:id,directory:id.slice(-1),time:{updated:Date.now()}});
 const threads={collect:(_root,chats)=>({visible:chats,mode:'open',version:0,marked:0}),decorate(){},group(){}}; // filtry seznamu má test/app-workbench.js
 const c={threads,pinned:new Set(),activity:new Map(),location,AbortController,performance:{now:()=>now},setTimeout:(fn,ms)=>{timers.set(++timerId,{fn,at:now+ms});return timerId;},clearTimeout:id=>timers.delete(id),localStorage:{getItem:()=>null},VIEW:'fixture',document,menuButton:null,showOlder:false,T:{},el,tx:s=>s,folder:s=>s,b64:s=>s,root,
  here:()=>({dir:directory(),id:location.pathname.split('/')[3]||''}),tick:()=>c.fillActual(root),fetch:async(url,options)=>{
   calls.push(url);signals.push(options?.signal);
   if(url.startsWith('/experimental/session'))return {ok:true,json:async()=>[row('chat-A'),row('chat-B')]};
   return body();
  }};
 vm.runInNewContext(clip('  let view =','  // jméno')+clip('  const isBusy =','  // pravý panel')+';globalThis.loadActual=load;globalThis.fillActual=fill;',c);
 const badged=id=>Boolean(list.nodes?.find(n=>n.attrs?.['data-czek-chat-id']===id)?.children[0].children.some(n=>Object.hasOwn(n.attrs,'data-czek-busy')));
 return {load:c.loadActual,paint:()=>c.fillActual(root),route:(dir,id='x')=>{location.pathname=dir?'/'+dir+'/session/'+id:'/';},
  status(value){statuses.push({ok:true,json:async()=>value});},
  failStatus(){statuses.push({ok:false});},
  delayedStatus(){const requested=deferred(),answer=deferred();statuses.push({ok:true,json:()=>{requested.resolve();return answer.promise;}});return {requested:requested.promise,answer:answer.resolve};},
  calls,badged,row:id=>list.nodes?.find(n=>n.attrs?.["data-czek-chat-id"]===id),aborted:()=>signals[0]?.aborted===true,signalFor:i=>signals[i],pendingTimers:()=>timers.size,advance(ms){now+=ms;for(const [id,t] of timers){if(t.at<=now){timers.delete(id);t.fn();}}}};
}
test('switching project immediately stops showing an old project working, including when status is unavailable',async()=>{
 const x=fixture();x.status({'chat-A':{type:'busy'}});await x.load();assert.equal(x.badged('chat-A'),true);
 x.route('B');x.paint();assert.equal(x.badged('chat-A'),false);
 x.failStatus();await x.load();assert.equal(x.badged('chat-A'),false);
 x.status({'chat-B':{type:'retry'}});await x.load();assert.equal(x.badged('chat-B'),true);
 x.route('');x.paint();assert.equal(x.badged('chat-B'),false);
});
test('delayed JSON from old directory cannot replace status of the visible project',async()=>{
 const x=fixture(),hold=x.delayedStatus();
 const a=x.load();await hold.requested;
 x.route('B');hold.answer({'chat-A':{type:'busy'}});await a;
 assert.equal(x.badged('chat-A'),false);assert.equal(x.badged('chat-B'),false);
 x.status({'chat-B':{type:'busy'}});await x.load();assert.equal(x.badged('chat-B'),true);
 assert.equal(x.calls.filter(s=>s.startsWith('/session/status')).length,2);
});
test('a session switch inside one project keeps its scoped status; idle removes it',async()=>{
 const x=fixture();x.status({'chat-A':{type:'busy'}});await x.load();assert.equal(x.badged('chat-A'),true);
 x.route('A','different');x.paint();assert.equal(x.badged('chat-A'),true);
 x.status({'chat-A':{type:'idle'}});await x.load();assert.equal(x.badged('chat-A'),false);
});

test('a project switch starts a new status request without waiting for the old one',async()=>{
 const x=fixture(),hold=x.delayedStatus();
 const a=x.load();await hold.requested;
 x.route('B');x.status({'chat-B':{type:'busy'}});
 const b=x.load();await b;
 try {
  assert.equal(x.badged('chat-B'),true);
  assert.equal(x.aborted(),true);
 } finally {
  hold.answer({'chat-A':{type:'busy'}});await a;
 }
 assert.equal(x.badged('chat-B'),true);assert.equal(x.badged('chat-A'),false);
});

test('null and unknown status data do not break later refreshes or invent activity',async()=>{
 const x=fixture();x.status(null);await x.load();assert.equal(x.badged('chat-A'),false);
 x.status({'chat-A':{type:'unknown'}});await x.load();assert.equal(x.badged('chat-A'),false);
 x.status({'chat-A':{type:'retry'}});await x.load();assert.equal(x.badged('chat-A'),true);
});
test('late completion cannot clear the newer directory task or start duplicates',async()=>{
 const x=fixture(),old=x.delayedStatus();
 const a=x.load();await old.requested;
 x.route('B');const fresh=x.delayedStatus();
 const b=x.load();await fresh.requested;
 old.answer({'chat-A':{type:'busy'}});await a;
 const before=x.calls.length;await x.load();assert.equal(x.calls.length,before);
 fresh.answer({'chat-B':{type:'busy'}});await b;
 assert.equal(x.badged('chat-B'),true);assert.equal(x.badged('chat-A'),false);
});

test('a same-directory stalled reply stops blocking later refreshes after ten seconds',async()=>{
 const x=fixture(),hold=x.delayedStatus();
 const a=x.load();await hold.requested;
 try {
  x.advance(9999);await x.load();assert.equal(x.calls.length,2);
  x.advance(1);
  assert.equal(x.aborted(),true);
  x.status({'chat-A':{type:'retry'}});await x.load();
  assert.equal(x.badged('chat-A'),true);assert.equal(x.calls.length,4);
 } finally {
  hold.answer({});await a;
 }
 assert.equal(x.badged('chat-A'),true);
 assert.equal(x.pendingTimers(),0);
});
test('switching directories clears the old deadline without shortening the new one',async()=>{
 const x=fixture(),old=x.delayedStatus();
 const a=x.load();await old.requested;x.advance(9000);
 x.route('B');const fresh=x.delayedStatus(),b=x.load();await fresh.requested;
 try {
  assert.equal(x.pendingTimers(),1);
  x.advance(1000);assert.equal(x.signalFor(2).aborted,false);
  const count=x.calls.length;await x.load();assert.equal(x.calls.length,count);
 } finally {
  fresh.answer({'chat-B':{type:'busy'}});old.answer({});await Promise.all([a,b]);
 }
 assert.equal(x.pendingTimers(),0);
 assert.equal(x.badged('chat-B'),true);
});

test('the working indicator expires without fresh status and recovers on a valid retry',async()=>{
 const x=fixture();x.status({'chat-A':{type:'busy'}});await x.load();
 const before=x.row('chat-A');
 x.advance(4500);x.failStatus();await x.load();
 x.advance(4500);x.status([]);await x.load();
 x.advance(5999);x.paint();assert.equal(x.badged('chat-A'),true);
 x.advance(1);x.paint();assert.equal(x.badged('chat-A'),false);
 assert.equal(x.row('chat-A'),before);
 x.status({'chat-A':{type:'retry'}});await x.load();
 assert.equal(x.badged('chat-A'),true);
 x.advance(14000);x.status({'chat-A':{type:'busy'}});await x.load();
 x.advance(1000);x.paint();assert.equal(x.badged('chat-A'),true);
 x.status({});await x.load();assert.equal(x.badged('chat-A'),false);
});
test('returning to a project cannot repaint an expired working indicator',async()=>{
 const x=fixture();x.status({'chat-A':{type:'busy'}});await x.load();
 x.route('B');x.failStatus();await x.load();
 x.advance(60000);x.route('A');x.paint();assert.equal(x.badged('chat-A'),false);
});
