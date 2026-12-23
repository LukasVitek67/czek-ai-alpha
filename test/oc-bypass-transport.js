
const assert=require('node:assert/strict');
const http=require('node:http');
const {autoAllow}=require('../src/autoAllow');
(async()=>{
  const seen=[];
  let status=200;
  const server=http.createServer(async(req,res)=>{
    let body='';
    for await(const part of req)body+=part;
    seen.push([req.method,req.url,JSON.parse(body)]);
    res.writeHead(status); res.end();
  });
  await new Promise((ok)=>server.listen(0,'127.0.0.1',ok));
  try{
    const base='http://127.0.0.1:'+server.address().port;
    const event={directory:'C:/project with spaces',payload:{type:'permission.asked',properties:{id:'per_1',sessionID:'s1',permission:'bash',patterns:['echo ok']}}};
    assert.equal(autoAllow(base,{payload:{type:'question.asked',properties:{id:'q1'}}}),null);
    assert.deepEqual(seen,[]);
    assert.equal(await autoAllow(base,event),true);
    assert.deepEqual(seen,[['POST','/permission/per_1/reply?directory=C%3A%2Fproject%20with%20spaces',{reply:'once'}]]);
    status=403;
    assert.equal(await autoAllow(base,event),false);
  }finally{await new Promise(ok=>server.close(ok));}
  console.log('one-time OpenCode shell approval transport OK');
})().catch(err=>{console.error(err);process.exitCode=1;});
