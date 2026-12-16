import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Ledger} from "../ledger.mjs";
import {Marinara} from "../api.mjs";
import {processWardrobeRequest} from "../maintenance.mjs";
import {selectEvidence,clothingReference,compareClothing} from "../clothing-learning.mjs";
import {Worker} from "../worker.mjs";
import {imageRequest,profile} from "../providers.mjs";

const color=c=>({category:"coat",color:c,pattern:"solid",fabric:"wool"});
const payload={approved:true,photos:[{garments:[color("blue")]},{garments:[color("red")]}]};
const response=raw=>Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify(raw)}}]});
const bytes=n=>Buffer.from([137,80,78,71,13,10,26,10,n]);
const photo=n=>"data:image/png;base64,"+bytes(n).toString("base64");
const evidence=[["good","g","up"],["poor","b","down"]];
const config={key:"fake-vision",vision:"explicit"};
async function fixture(fn,friend=false){
  const dir=await mkdtemp(join(tmpdir(),"learning-"));
  try{
    const ledger=new Ledger(dir);await ledger.init();
    const person=friend?"p~friend~f1":"p";
    const control={enabled:true,paused:true,protocol:"native-v1",revision:"r",scope:"all",pauseToken:"t"};
    const state={outfitKeys:{[person]:"o1",q:"o2"},outfits:{[person]:"Old coat",q:"Other"},weather:"sun"};
    const shared={config:{imageProvider:"venice",charGallery:"off"},serverRuntime:control,
      serverWorkerStatus:{at:Date.now(),drainedToken:"t",drainedRevision:"r"},"state/a":state};
    const item={title:"Winter",picture:"legacy",prevOutfit:"earlier",outfit:"Old coat",nativeOutfitReferences:{version:1,preferredId:"good",
      items:[{id:"good",chatId:"a",galleryId:"g",rating:"up",note:""},{id:"poor",chatId:"a",galleryId:"b",rating:"unrated",note:""}]}};
    const ext=friend?{chromaLikenessFriends:{f1:{name:"Friend",closet:{o1:item}}}}:{chromaLikenessCloset:{o1:item}};
    const card={id:"p",data:{extensions:ext}},chat={id:"a",characterIds:["p"],mode:"conversation"};
    const records=["g","b"].map(id=>({id,url:"/api/gallery/file/a/"+id+".png"}));
    const calls=[];
    const api=new Marinara({origin:"http://engine",secret:"admin"},async(url,init)=>{
      assert.equal(init.headers["X-Admin-Secret"],"admin");assert.equal(init.redirect,"error");
      assert.match(url,/^http:\/\/engine\/api\/gallery\/file\/a\/[gb]\.png$/);
      return new Response(bytes(url.endsWith("g.png")?1:2),{headers:{"content-type":"image/png"}});
    });
    Object.assign(api,{extension:async()=>({}),storage:async()=>shared,patch:async(e,p)=>Object.assign(shared,p),gallery:async()=>records,
      chats:async()=>[chat],chat:async()=>chat,character:async()=>card,generationStatus:async()=>({active:false}),
      request:async(path,method,body)=>{
        assert.equal(path,"/api/characters/p");assert.equal(method,"PATCH");
        const data=body.data.extensions;
        Object.assign(item,(friend?data.chromaLikenessFriends.f1.closet:data.chromaLikenessCloset).o1);
      }});
    const learning={limits:{jobs:10,text:10},quiet:[],config,fetcher:async(url,init)=>{
      calls.push(JSON.parse(init.body));assert.equal(init.headers.authorization,"Bearer fake-vision");
      assert.equal(url,"https://api.venice.ai/api/v1/chat/completions");return response(payload);
    }};
    let n=0;
    const run=async(action,opts={})=>{
      shared["serverWardrobe/a"]={id:"req"+ ++n,at:Date.now(),revision:"r",pauseToken:"t",person,key:"o1",
        action,confirm:true,referenceId:"poor",rating:"down",evidence,proposalId:item.nativeProposal?.id,...opts};
      await processWardrobeRequest(api,ledger,{},shared,control,undefined,learning);
      return shared["serverWardrobeResult/a"];
    };
    await fn({api,ledger,item,shared,person,run,learning,calls,records,control});
  }finally{await rm(dir,{recursive:true,force:true});}
}
test("rate and learn compares actual positive and negative character photos and waits for review",()=>fixture(async f=>{
  const {run,item,calls,ledger,shared}=f;
  assert.equal((await run("rate-learn")).status,"done");
  assert.equal(item.outfit,"Old coat");assert.equal(item.nativeOutfitReferences.items[1].rating,"down");
  const p=item.nativeProposal;
  assert.deepEqual(p.comparison.onlyExample,[color("red")]);assert.equal(p.description,"blue solid wool coat");
  assert.equal(calls[0].store,false);
  assert.deepEqual(calls[0].messages[1].content.filter(x=>x.image_url).map(x=>x.image_url.url),[photo(1),photo(2)]);
  assert.doesNotMatch(JSON.stringify(ledger.state),/data:image|Old coat|fake-vision/);
  assert.equal((await run("approve")).status,"done");
  assert.equal(item.nativeOutfitHistory[0].description,"Old coat");assert.equal(item.prevOutfit,"earlier");
  assert.equal(item.picture,"legacy");assert.equal(item.nativeConditioning,null);assert.equal(item.outfit,p.description);
  assert.deepEqual(shared["state/a"],{outfitKeys:{p:"o1",q:"o2"},outfits:{p:p.description,q:"Other"},weather:"sun"});
  assert.deepEqual(ledger.usage(),{claims:1,text:1,image:0});assert.equal(calls.length,1);
}));
test("friend photo approval is bound to exact image, outfit, chat and provider",()=>fixture(async f=>{
  const {run,item,api,ledger,person}=f;
  await run("rate-learn");assert.equal((await run("approve",{conditionProvider:"venice"})).status,"done");
  const load=(chat="a",provider="venice")=>clothingReference(api,ledger,item,chat,person,"o1",provider);
  assert.equal(await load(),photo(1));assert.equal(await load("other"),null);assert.equal(await load("a","runware"),null);
  api.fetcher=async()=>new Response(bytes(3),{headers:{"content-type":"image/png"}});
  await assert.rejects(load(),/changed/);
  assert.equal((await run("stop-conditioning")).status,"done");assert.equal(await load(),null);
},true));
test("approved single-character clothing reaches the generation path without leaking negative examples",()=>fixture(async f=>{
  const {run,control,api,shared,ledger}=f;
  await run("rate-learn");await run("approve",{conditionProvider:"venice"});
  control.paused=false;
  shared["serverManual/a"]={id:"m",revision:"r",at:Date.now(),kind:"scene",scene:"Outside",characterIds:["p"]};
  api.upload=async()=>({id:"g",url:"/api/gallery/file/a/g.png"});api.deliver=async()=>{};
  let request;
  const w=new Worker(api,ledger,{profile,validate:()=>({imageProvider:"venice",edit:"edit"}),
    plan:async()=>({characterId:"p",prompt:"Outside",outfitKeys:{p:"o1"}}),
    image:async(...args)=>{request=imageRequest(...args);return {blob:new Blob([bytes(1)]),model:"edit"};}});
  await w.tick();
  assert.deepEqual(request.references,[photo(1)]);assert.match(request.prompt,/blue solid wool coat/);
  assert.equal(shared["serverManualResult/a"].status,"done");assert.equal(shared["photos/p"][0].outfitKey,"o1");
}));
test("review rejects edited descriptions, altered drafts and changed ratings",()=>fixture(async({run,item})=>{
  await run("rate-learn");item.outfit="New manual edit";
  assert.equal((await run("approve")).status,"needs-review");assert.equal(item.outfit,"New manual edit");
  await run("learn");item.nativeProposal.description="Invented";
  assert.equal((await run("approve")).status,"needs-review");
  await run("learn");item.nativeOutfitReferences.items[0].rating="down";
  assert.equal((await run("approve")).status,"needs-review");
  assert.equal((await run("reject")).status,"done");assert.equal(item.nativeProposal,null);
}));
test("approval does not transmit missing, foreign, duplicate or unconfirmed photos",()=>fixture(async({records,run,calls,item})=>{
  assert.equal((await run("rate-learn",{confirm:false})).status,"needs-review");assert.equal(item.nativeOutfitReferences.items[1].rating,"unrated");
  assert.equal((await run("rate-learn",{evidence:[]})).status,"needs-review");
  records.push(records[0]);await run("learn");records.pop();
  records[0].url="https://elsewhere/api/gallery/file/a/g.png";await run("learn");
  records.shift();await run("learn");assert.equal(calls.length,0);
  assert.throws(()=>selectEvidence(item,"other","poor"));
}));
test("quota and failed analysis preserve rating, prevent replay and redact provider error",()=>fixture(async f=>{
  const {run,learning,item,ledger,calls,shared,control,api}=f;
  learning.limits.text=0;await run("rate-learn");assert.equal(calls.length,0);
  assert.equal(item.nativeOutfitReferences.items[1].rating,"down");
  learning.limits.text=1;let sent=0;
  learning.fetcher=async()=>{sent++;throw Error("private provider error");};
  const result=await run("learn");assert.equal(result.status,"needs-review");
  assert.doesNotMatch(JSON.stringify(result),/private/);
  await processWardrobeRequest(api,ledger,{},shared,control,undefined,learning);
  assert.equal(sent,1);assert.equal(ledger.usage().text,1);assert.equal(item.outfit,"Old coat");
}));
test("vision refusals, malformed categories and incomplete comparisons cannot become drafts",async()=>{
  for(const raw of [{...payload,approved:false},{approved:true,photos:[]},
    {...payload,photos:[{garments:[{...color("blue"),category:"arbitrary prose"}]},payload.photos[1]]}]){
    assert.equal(await compareClothing([photo(1),photo(2)],"down",config,async()=>response(raw)),null);
  }
  await assert.rejects(compareClothing([photo(1)],"up",config,async()=>new Response("{}",{headers:{"x-venice-is-blurred":"true"}})),/declined/);
});
test("only one photo is needed for a first positive rating and no change is applied on dismissal",()=>fixture(async({run,item,learning})=>{
  learning.fetcher=async()=>response({approved:true,photos:[payload.photos[0]]});
  assert.equal((await run("learn",{referenceId:"good",evidence:[evidence[0]]})).status,"done");
  assert.equal(item.nativeProposal.comparison,null);
  await run("reject");assert.equal(item.outfit,"Old coat");
}));
test("latest native solo photo can be filed, rated and compared in one action",()=>fixture(async f=>{
  const {item,shared,records,run,calls}=f;
  shared["photos/p"]=[{id:"other",chat:"elsewhere",outfitKey:"o1"},{id:"latest",chat:"a",outfitKey:"o1"}];
  records.push({id:"latest",url:"/api/gallery/file/a/b.png"});
  const opts={galleryId:"latest",referenceId:"recent-latest",evidence:[evidence[0],["recent-latest","latest","down"]]};
  assert.equal((await run("rate-learn",{...opts,galleryId:"other"})).status,"needs-review");
  assert.equal((await run("rate-learn",opts)).status,"done");
  assert.equal(calls.length,1);assert.equal(item.nativeOutfitReferences.items.at(-1).rating,"down");
  assert.equal(item.nativeProposal.description,"blue solid wool coat");
}));
