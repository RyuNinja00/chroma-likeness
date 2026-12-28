import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

const ui=readFileSync(new URL("../../extension/Chroma%20Likeness/extension.js",import.meta.url),"utf8");
function part(a,b){
  const i=ui.indexOf(a),j=ui.indexOf(b,i+1);
  assert.ok(i>=0&&j>i,a);return ui.slice(i,j);
}
const path="/api/gallery/file/chat/p.png";
function fixture(status=403){
  const profile={version:1,anchor:{revision:"h",url:"/heart"},ratings:{}};
  const ref={revision:"h",url:"/heart",votes:profile.ratings},notes=[],requests=[],logs=[];
  const shared={serverRuntime:{enabled:true,protocol:"native-v1",scope:"all",revision:"r"}};
  const ctx={Response,URL,lifetime:{},location:{href:"https://local.test/"},netDown:new Map(),
    logStep:s=>logs.push(s),note:s=>notes.push(s),textProvider:()=>"redpill",textKey:()=>"example",
    textProviderNames:{redpill:"RedPill"},redpillApi:"https://api.redpill.ai/v1",redpillCatalog:{meta:new Map()},
    modelFor:()=>"vision",visionPhoto:async()=>"data:image/png;base64,TEST",replyJson:x=>x,
    window:{confirm:()=>true},marinara:{fetch:async(url,opts)=>{
      requests.push({url,body:JSON.parse(opts.body)});
      return Response.json(status===200?{keys:["eyes","eyes","unknown"]}:{error:"private detail"},{status});
    }},
    parse:x=>x,refCache:new Map(),enc:encodeURIComponent,traitKeys:["eyes","hair"],autoShare:async()=>{},
    host:async(url,method,body)=>{
      assert.equal(url,"/characters/p");assert.equal(method,"PATCH");
      Object.assign(profile.ratings,body.data.extensions.chromaLikenessProfile.ratings);
      return {data:{extensions:{chromaLikenessProfile:profile}}};
    },
    chatId:"chat",likenessRoute:{value:"auto"},serverStore:{get:async()=>shared},
    cardReference:async()=>ref,imgPath:x=>x,getPicture:async()=>({}),ratingVisionDenials:new Map(),
    queueLikeness:async()=>notes.push("queued")};
  const rate=runInNewContext(part("async function request(url","async function host(")+
    part("function shapeRequest(","// How far scene")+part("async function askVision(","async function describeReference(")+
    part("const profileField =","async function portableImage(")+part("async function updateReference(","async function getPicture(")+
    part("async function rate(row","// A heart must be")+"rate",ctx);
  return {ctx,shared,profile,notes,requests,logs,rate:(dir="up",url=path)=>rate({url},dir,"p")};
}
for(const status of [401,403])test("denied vision "+status+" keeps the thumb, skips further automatic charges and supports removal",async()=>{
  const f=fixture(status);await f.rate();
  assert.equal(f.requests[0].url,"https://api.redpill.ai/v1/chat/completions");
  assert.equal(f.profile.ratings[path].direction,"up");assert.equal(f.profile.ratings[path].keys.length,0);
  assert.match(f.notes.at(-1),/Rating saved/);assert.match(f.notes.at(-1),new RegExp("RedPill.*"+status));
  assert.doesNotMatch(JSON.stringify([f.logs,f.notes]),/private detail|data:image/);
  await f.rate("down");assert.equal(f.profile.ratings[path].direction,"down");
  await f.rate("down");assert.equal(f.profile.ratings[path],null);assert.equal(f.requests.length,1);
  f.ctx.likenessRoute.value="browser";await f.rate();assert.equal(f.requests.length,2);
});
test("explicit vote-only, no browser key and paused automatic mode never fetch images",async()=>{
  for(const setup of [f=>f.ctx.likenessRoute.value="vote",f=>f.ctx.textKey=()=>"",f=>f.shared.serverRuntime.paused=true]){
    const f=fixture();setup(f);f.ctx.getPicture=()=>assert.fail("unnecessary image read");await f.rate();
    assert.equal(f.profile.ratings[path].direction,"up");assert.equal(f.requests.length,0);
  }
});
test("automatic mode still prioritizes eligible Docker jobs and working browser comparisons",async()=>{
  const f=fixture(200);await f.rate();assert.equal(f.profile.ratings[path].keys.join(),"eyes");
  f.shared.serverWorkerStatus={likenessLearning:true};
  f.shared["photos/p"]=[{chat:"chat",path,learnId:"job",anchorRevision:"h"}];
  await f.rate("down");assert.equal(f.notes.at(-1),"queued");assert.equal(f.requests.length,1);
});
test("photo errors, cancelled spending and unconfirmed writes are never reported as saved",async()=>{
  for(const setup of [f=>f.ctx.getPicture=async()=>{throw Object.assign(Error("photo"),{status:403})},
      f=>f.ctx.window.confirm=()=>false,f=>f.ctx.host=async()=>{throw Error("write denied")},
      f=>f.ctx.host=async()=>({data:{extensions:{chromaLikenessProfile:f.profile}}})]){
    const f=fixture();setup(f);await assert.rejects(f.rate());assert.equal(f.notes.length,0);
    assert.equal(f.profile.ratings[path],undefined);
  }
});
test("a blocked browser model never prevents a subsequent eligible Docker comparison",async()=>{
  const f=fixture();await f.rate();
  f.shared.serverWorkerStatus={likenessLearning:true};
  f.shared["photos/p"]=[{chat:"chat",path,learnId:"job",anchorRevision:"h"}];
  await f.rate("down");assert.equal(f.notes.at(-1),"queued");
  assert.equal(f.requests.length,1);assert.equal(f.profile.ratings[path].direction,"up");
});
test("a changed heart or vote during comparison is never overwritten by a fallback",async()=>{
  for(const change of [{revision:"other"},{votes:{[path]:{direction:"down",keys:["hair"]}}}]){
    const f=fixture();const original=f.ctx.cardReference;
    f.ctx.marinara.fetch=async()=>{
      f.ctx.cardReference=async()=>({...await original(),...change});
      return new Response(null,{status:403});
    };
    await assert.rejects(f.rate(),/changed/);assert.equal(f.notes.length,0);
    assert.equal(f.profile.ratings[path],undefined);
  }
});
