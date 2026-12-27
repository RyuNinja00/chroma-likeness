import test from "node:test";
import assert from "node:assert/strict";
import {validate,image} from "../providers.mjs";
import {capabilities,nearestRatio} from "../live-models.mjs";
import {processDiagnostic} from "../diagnostics.mjs";

const png=Buffer.from([137,80,78,71,13,10,26,10,0]);
const base={serverModelChecks:"live",imageProvider:"venice",nanoKey:"w",textModels:{nanogpt:{writer:"w"}},
  veniceKey:"account",veniceModels:{gen:"camera",edit:"paint"}};
const venice=validate(base,{});
const person={id:"s",name:"Sam",refs:["main","second","third"]},scene={prompt:"Sam at the beach. ",ratio:"3:4"};
function catalog(max=2){
  const calls=[],posts=[];
  const fetch=async(url,o)=>{
    if(o.method==="GET"){
      assert.ok(url.startsWith("https://api.venice.ai/api/v1/models?type="));
      assert.equal(o.body,undefined);assert.equal(o.redirect,"error");calls.push([url,o.headers.authorization]);
      return Response.json({data:[{id:url.endsWith("inpaint")?"paint":"camera",model_spec:{
        constraints:{promptCharacterLimit:340,aspectRatios:["1:1","2:3","16:9"]},capabilities:{maxInputImages:max}}}]});
    }
    const body=JSON.parse(o.body);posts.push(body);
    return body.modelId?new Response(png,{headers:{"content-type":"image/png"}}):Response.json({images:[png.toString("base64")]});
  };
  return {calls,posts,fetch};
}
test("the live Venice editor preserves the heart and approved clothing, fitting ratio and prompt before rendering",async()=>{
  const api=catalog();
  const result=await image(venice,{...scene,prompt:scene.prompt.repeat(40),clothing:{data:"coat",description:"red coat"}},person,api.fetch);
  assert.equal(api.calls.length,1);assert.equal(api.posts.length,1);
  const body=api.posts[0];assert.equal(body.modelId,"paint");assert.equal(body.aspect_ratio,"2:3");
  assert.ok(body.prompt.length<=340);assert.match(body.prompt,/clothing/);assert.deepEqual(body.images,["main","coat"]);
  assert.deepEqual(result.usedAngles,[]);assert.equal(result.usedHeart,true);
  assert.equal(nearestRatio("3:4",["broken","0:1","2:3","16:9"]),"2:3");
});
test("a provider reporting one slot cannot silently lose the other person or selected follow-up",async()=>{
  const api=catalog(1);
  await assert.rejects(image(venice,scene,[person,person],api.fetch),/multi-reference/);
  await assert.rejects(image(venice,{...scene,followPhoto:true},person,api.fetch),/follow-up/);
  assert.equal(api.posts.length,0);
});
test("live generation lists are cached separately by endpoint and key and a refresh invalidates stale data",async()=>{
  const api=catalog();
  for(let i=0;i<2;i++)await image(venice,scene,{refs:[]},api.fetch);
  assert.equal(api.calls.length,1);assert.equal(api.posts[0].width,undefined);assert.equal(api.posts[0].aspect_ratio,"2:3");
  await capabilities(venice,true,api.fetch);await capabilities({...venice,imageKey:"another"},true,api.fetch);
  await capabilities(venice,true,api.fetch,true);assert.equal(api.calls.length,4);
  const known=catalog();await image(validate({...base,serverModelChecks:"bundled"},{}),scene,person,known.fetch);
  assert.equal(known.calls.length,0);
});
test("invalid, offline or mismatched listings and pauses fail before submitting a picture",async()=>{
  for(const reply of [Response.json({data:[{id:"paint",model_spec:{offline:true}}]}),Response.json({data:[]}),
    new Response("sensitive response",{status:401}),new Response("malformed account response"),Response.json({data:[{id:"other"}]})]){
    let n=0;
    await assert.rejects(image(venice,scene,person,async(_,o)=>{assert.equal(o.method,"GET");n++;return reply;}),
      e=>!/(sensitive|malformed account)/.test(e.message));
    assert.equal(n,1);
  }
  const api=catalog();let allowed=true;
  await assert.rejects(image({...venice,allowed:async()=>allowed},scene,person,async(...args)=>{
    allowed=false;return api.fetch(...args);
  }),/cancelled/);
  assert.equal(api.posts.length,0);
});
test("Docker model checks use metadata only and expose neither keys nor private conversations",async()=>{
 const api=catalog();let report;
 const worker={providers:{validate},quiet:[],api:{patch:async(_,p)=>report=p.serverDiagnosticResult}};
 const state={config:base,serverDiagnostic:{id:"model-test",revision:"r",kind:"models",at:Date.now()}};
 await processDiagnostic(worker,"e",state,{revision:"r"},{fetcher:api.fetch});
 assert.equal(report.status,"ok");assert.match(report.detail,/2 refs/);
 assert.doesNotMatch(JSON.stringify(report),/account|camera|paint/);
 assert.equal(api.calls.length,2);assert.equal(api.posts.length,0);
});
test("a bad editor reports the failing role and preserves the generator check without provider text",async()=>{
 const api=catalog();let report;
 const worker={providers:{validate},quiet:[],api:{patch:async(_,p)=>report=p.serverDiagnosticResult}};
 const state={config:base,serverDiagnostic:{id:"model-read",kind:"models",at:Date.now()}};
 await processDiagnostic(worker,"e",state,{}, {fetcher:(url,o)=>url.endsWith("inpaint")?
   new Response("private token",{status:403}):api.fetch(url,o)});
 assert.equal(report.status,"failed");assert.match(report.detail,/Generator available.*Editor HTTP 403/);
 assert.doesNotMatch(report.detail,/private|token/);
});
