
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const {patchBundle}=require('../src/ocPatch');
const site = 'function alertFor(ev,backend){ const dir="demo",title=ev.details.type==="permission.asked"?lang.t("notification.permission.title"):lang.t("notification.question.title"),icon="checklist";if(ev.details.type==="permission.asked"&&backend.autoResponds(ev.details.properties,dir))return;return title; }';
const result=patchBundle(site);
assert.equal(result.alerts,1);
let bypass=false;
const context=vm.createContext({window:{__ZDARMA__:{bypassPermissionNotices:()=>bypass}},lang:{t:(x)=>x}});
const check=vm.runInContext(result.code+'; alertFor',context);
const permission={details:{type:'permission.asked',properties:{}}};
const question={details:{type:'question.asked',properties:{}}};
const manual={autoResponds:()=>false};
assert.equal(check(permission,manual),'notification.permission.title');
assert.equal(check(permission,{autoResponds:()=>true}),undefined);
bypass=true;
assert.equal(check(permission,manual),undefined);
assert.equal(check(question,manual),'notification.question.title');
bypass=false;
assert.equal(check(permission,manual),'notification.permission.title');
delete context.window.__ZDARMA__;
assert.equal(check(permission,manual),'notification.permission.title');
assert.equal(patchBundle(site+site).alerts,0);
assert.equal(patchBundle(site+site).code,site+site);
assert.equal(patchBundle('const unrelated = "permission.asked";').alerts,0);
(async()=>{
  if(process.argv.includes('--local-bundle')){
    const root='http://127.0.0.1:4096';
    const html=await (await fetch(root+'/',{signal:AbortSignal.timeout(6000)})).text();
    const asset=html.match(/\/assets\/index-[\w-]+\.js\b/)?.[0];
    assert.ok(asset);
    const source=await (await fetch(root+asset,{signal:AbortSignal.timeout(8000)})).text();
    const patched=patchBundle(source);
    assert.equal(patched.alerts,1);
    console.log('installed OpenCode bundle: exactly one notification guard matched');
  }
  console.log('permission notifications OK');
})().catch(err=>{console.error(err);process.exitCode=1;});
