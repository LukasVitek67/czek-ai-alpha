'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {app,BrowserWindow,session}=require('electron');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'czek-header-test-'));
app.setPath('userData',profile);
app.commandLine.appendSwitch('disable-background-networking');
app.on('will-quit',()=>{try{fs.rmSync(profile,{recursive:true,force:true})}catch{}});
const s=fs.readFileSync(require.resolve('../src/ocPreload.js'),'utf8');
function section(first,last){const a=s.indexOf(first);const b=s.indexOf(last,a);assert.ok(a>=0&&b>a);return s.slice(a,b)}
const parts=[section('const FC_CSS =','// Okno bez horn'),section('function initFigcraftDock()','// ------------------------------------------------------------ Prohl'),section('const BR_CSS =','// ------------------------------------------------------------ Vlo')];
const html='<!doctype html><html lang="cs"><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;font:14px system-ui}header{height:50px;background:#ddd}header .grid{display:grid;grid-template-columns:1fr auto 1fr;height:50px;align-items:center;padding:0 12px}.right{display:flex;justify-content:flex-end;align-items:center}.right>div{display:flex;align-items:center;gap:6px}aside{width:280px;background:#eee;min-height:400px}main{position:absolute;left:286px;top:82px}.dock-title{margin:0;height:24px;overflow:hidden;white-space:nowrap}button{min-height:22px}</style><header><div class="grid"><div><button>Back</button><button>Next</button></div><div></div><div class="right"><div><button aria-controls="terminal-panel" aria-expanded="false">Native</button><button>Panels</button></div></div></div></header><aside data-component="sidebar-nav-desktop"></aside><main><button class="dock-title" data-session-title>OpenCode regression fixture</button></main></html>';
const pre='const el=(tag,cls,txt)=>{const e=document.createElement(tag); if(cls)e.className=cls;if(txt)e.textContent=txt;return e};const T=k=>k;const emitted=[];const listeners={};let finishCanvas;const ipcRenderer={on(k,fn){listeners[k]=fn},invoke(k){return k==="fc:url" ? new Promise(ok=>{finishCanvas=ok}) : Promise.resolve(null)},send(...x){emitted.push(x)}};';
let timer;
app.whenReady().then(async()=>{
 timer=setTimeout(()=>{console.error('UI harness timeout');app.exit(1)},40000);
 const ses=session.fromPartition('czek-header-dry-run',{cache:false});
 ses.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_details,done)=>done({cancel:true}));
 const win=new BrowserWindow({show:false,width:1440,height:800,webPreferences:{session:ses,sandbox:true,contextIsolation:true,backgroundThrottling:false}});
 try{
  await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html));
  await win.webContents.executeJavaScript(pre+parts.join('\n')+';initFigcraftDock();initBrowserDock();');
  const facts=await win.webContents.executeJavaScript(String.raw`
   (async()=>{
    const wait=()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)));
    const $=q=>document.querySelector(q);
    const click=el=>{const b=el.getBoundingClientRect();return b.width>0&&b.height>0&&el.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2));};
    const b=$('[data-czek-br-btn]'),f=$('[data-czek-fc-btn]'),t=$('[data-czek-terminal]');
    const native=$('button[aria-controls="terminal-panel"]:not([data-czek-terminal])');
    native.onclick=()=>native.setAttribute('aria-expanded',native.getAttribute('aria-expanded')==='true'?'false':'true');
    const title=$('[data-session-title]');let retained=0;title.onclick=()=>retained++;
    await wait(); title.click();
    const tr=title.getBoundingClientRect(),hr=$('header').getBoundingClientRect(),tags=document.querySelectorAll('[data-session-title]').length;
    const checks={title:tags===1&&retained===1&&tr.top>=hr.top&&tr.bottom<=hr.bottom&&tr.left>=$('aside').getBoundingClientRect().right&&tr.right<b.getBoundingClientRect().left&&click(title),terminalInitially:click(t)&&t.getAttribute('aria-expanded')==='false'};
    t.click(); await wait(); checks.terminalOpen=t.getAttribute('aria-expanded')==='true';
    t.click(); await wait(); checks.terminalClosed=t.getAttribute('aria-expanded')==='false';
    b.click(); await wait(); window.browserDebug={hit:click(b),top:$('[data-czek-br]').getBoundingClientRect().top,hrBottom:hr.bottom,br:b.getBoundingClientRect().toJSON(),topVar:getComputedStyle(document.documentElement).getPropertyValue('--czek-tools-top'),press:b.getAttribute('aria-pressed')}; checks.browser=click(b)&&b.getAttribute('aria-pressed')==='true'&&$('[data-czek-br]').getBoundingClientRect().top>=hr.bottom;
    b.click(); await wait(); checks.browserClosed=b.getAttribute('aria-pressed')==='false'&&emitted.filter(x=>x[0]==='br:rect').at(-1)?.[1]?.open===false;
    f.click(); await wait(); checks.canvas=click(f)&&f.getAttribute('aria-pressed')==='true'&&$('[data-czek-fc]').getBoundingClientRect().top>=hr.bottom;
    f.click(); await wait(); checks.canvasClosed=f.getAttribute('aria-pressed')==='false';
    b.click(); await wait(); f.click(); await wait(); checks.switch=f.getAttribute('aria-pressed')==='true'&&b.getAttribute('aria-pressed')==='false';
    $('.fc-x').click(); checks.xReturnsFocus=document.activeElement===f;

    const grip=$('.br-grip');
    // Synthetic events do not establish UA pointer capture. Exercise Chromium dispatch and the app's capture lifecycle.
    grip.setPointerCapture=()=>{};
    const drag=(type,id,x=900)=>grip.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:id,clientX:x,button:0}));
    const nativeVisible=()=>emitted.filter(x=>x[0]==='br:rect').at(-1)?.[1]?.open===true;
    const savedWidth=()=>getComputedStyle(document.documentElement).getPropertyValue('--czek-br-w');
    b.click(); await wait();
    drag('pointerdown',7);
    checks.dragHidesNative=!nativeVisible();
    drag('pointermove',7,920);
    const resized=savedWidth();
    drag('pointercancel',8);
    checks.foreignPointerDoesNotEndDrag=!nativeVisible();
    drag('pointercancel',7);
    await wait();
    drag('pointermove',7,1000);
    checks.cancelRestoresNativeAndRemovesMove=nativeVisible()&&resized===savedWidth();
    drag('pointerdown',9); drag('lostpointercapture',9); await wait();
    checks.lostCaptureRestoresNative=nativeVisible();
    drag('pointerdown',10); drag('pointerup',10); await wait();
    checks.pointerUpRestoresNative=nativeVisible();
    b.click(); await wait(); b.click(); await wait();
    checks.canReopenAfterCancelledDrag=nativeVisible();
    f.click();
    const pendingCanvas=finishCanvas;
    listeners['fc:url'](null,'about:blank#one');
    const firstFrame=$('[data-czek-fc] iframe');
    checks.canvasFirstFrame=firstFrame?.getAttribute('src')==='about:blank#one';
    listeners['fc:url'](null,'about:blank#two');
    checks.canvasUpdatesFrame=$('[data-czek-fc] iframe')?.getAttribute('src')==='about:blank#two';
    pendingCanvas('about:blank#stale');
    await Promise.resolve();
    checks.canvasIgnoresStaleReply=$('[data-czek-fc] iframe')?.getAttribute('src')==='about:blank#two';
    f.click();
    listeners['fc:url'](null,'about:blank#three');
    checks.canvasClosedKeepsFrame=$('[data-czek-fc] iframe')?.getAttribute('src')==='about:blank#two';
    f.click();
    checks.canvasReopensLatest=$('[data-czek-fc] iframe')?.getAttribute('src')==='about:blank#three'&&firstFrame===$('[data-czek-fc] iframe');
    const canvasGrip=$('.fc-grip');
    canvasGrip.setPointerCapture=()=>{};
    const dragCanvas=(type,id,x=750)=>canvasGrip.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:id,clientX:x,button:0}));
    const canvasWidth=()=>getComputedStyle(document.documentElement).getPropertyValue('--czek-fc-w');
    dragCanvas('pointerdown',21);
    checks.canvasDragDisablesFrame=firstFrame.style.pointerEvents==='none';
    dragCanvas('pointermove',21,800);
    const width=canvasWidth();
    dragCanvas('pointercancel',22);
    checks.canvasIgnoresOtherPointer=firstFrame.style.pointerEvents==='none';
    dragCanvas('pointercancel',21);
    dragCanvas('pointermove',21,1000);
    checks.canvasCancelRestoresFrame=firstFrame.style.pointerEvents===''&&canvasWidth()===width;
    dragCanvas('pointerdown',23); dragCanvas('lostpointercapture',23);
    checks.canvasLostCaptureRestoresFrame=firstFrame.style.pointerEvents==='';
    dragCanvas('pointerdown',24); dragCanvas('pointerup',24);
    checks.canvasReleaseRestoresFrame=firstFrame.style.pointerEvents==='';
    return {checks, debug:window.browserDebug};
   })()
  `);
  assert.equal(Object.keys(facts.checks).length,26,JSON.stringify(facts));
  for(const [name,value] of Object.entries(facts.checks)) assert.equal(value,true,name+' '+JSON.stringify(facts.debug));
  win.setContentSize(640,800);
  const compact=await win.webContents.executeJavaScript(`
   (async()=>{
    const $=q=>document.querySelector(q);
    const width=e=>e.getBoundingClientRect().width;
    const hit=e=>{const r=e.getBoundingClientRect();return r.width>0&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));};
    const wait=()=>new Promise(ok=>requestAnimationFrame(ok));
    const header=$('header'), b=$('[data-czek-br-btn]'), f=$('[data-czek-fc-btn]');
    $('.fc-x').click();
    const fullWidth=width(header);
    f.click(); await wait();
    const canvasOverlay=innerWidth<720&&width(header)===fullWidth&&width($('[data-czek-fc]'))===innerWidth&&hit($('.fc-x'))&&hit(f);
    $('.fc-x').click();
    const canvasFocus=document.activeElement===f && f.getAttribute('aria-pressed')==='false';
    b.click(); await wait();
    const browserOverlay=width(header)===fullWidth&&width($('[data-czek-br]'))===innerWidth&&hit($('[data-czek-br] .br-bar button:last-child'))&&hit(b);
    b.click(); await wait();
    return {canvasOverlay,canvasFocus,browserOverlay,browserCloses:b.getAttribute('aria-pressed')==='false'};
   })()
  `);
  for (const [name,value] of Object.entries(compact)) assert.equal(value,true,name);
  console.log('real Chromium fixture: '+(Object.keys(facts.checks).length+Object.keys(compact).length)+' checks passed');
 }finally{clearTimeout(timer);win.destroy()}
}).then(()=>app.quit()).catch(err=>{console.error(err);app.exit(1)});
