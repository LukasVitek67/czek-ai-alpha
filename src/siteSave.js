// Narrow, user-confirmed export. The renderer cannot supply a path or HTML bytes.
'use strict';
const {serialize}=require('./siteDocument');

function validDestination(file,platform) {
  if(typeof file!=='string' || file.length>4096 || /[\u0000-\u001f\u007f-\u009f]/.test(file))return false;
  const windows=platform==='win32';
  if(windows?!/^[A-Za-z]:[\\/]/.test(file):(!file.startsWith('/') || file.startsWith('//') || file.includes('\\')))return false;
  const parts=windows?file.slice(3).split(/[\\/]/):file.slice(1).split('/');
  if(parts.some(p=>!p || p==='.' || p==='..' || (windows && (
    /[<>:"|?*]|[. ]$/.test(p) || /^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|CLOCK\$|COM[1-9¹²³]|LPT[1-9¹²³])(?:\s*\.|$)/i.test(p)))))return false;
  return /^[\s\S]+\.html$/i.test(parts.at(-1));
}
function makeSave({trusted,getWindow,showDialog,writeFile,platform=process.platform}) {
  let busy=false;
  return async(e,...args)=>{
    if(!trusted(e) || args.length!==1)return {state:'invalid'};
    if(busy)return {state:'busy'};
    const html=serialize(args[0]);if(html===null)return {state:'invalid'};
    const owner=getWindow(), sender=e.sender, frame=e.senderFrame;
    let stale=false;
    const revoke=()=>{stale=true;};
    const events=['did-start-navigation','render-process-gone','destroyed'];
    busy=true;
    try {
      for(const event of events)sender.once(event,revoke);
      const result=await showDialog(owner,{defaultPath:'index.html',filters:[{name:'HTML',extensions:['html']}]});
      if(stale || owner!==getWindow() || !trusted(e) || frame!==e.senderFrame)return {state:'invalid'};
      if(result?.canceled===true)return {state:'cancelled'};
      if(result?.canceled!==false || !validDestination(result.filePath,platform))return {state:'invalid'};
      await writeFile(result.filePath,html,{encoding:'utf8',flag:'wx',mode:0o600});
      return {state:'saved'};
    } catch (err) {
      return {state:err?.code==='EEXIST'?'exists':'failed'};
    } finally {
      busy=false;
      for(const event of events)sender.removeListener(event,revoke);
    }
  };
}
module.exports={makeSave};
