import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Ledger} from "../ledger.mjs";
import {Worker} from "../worker.mjs";
import {profile,imageRequest} from "../providers.mjs";
import {compareLikeness} from "../likeness-learning.mjs";

const path="/api/gallery/file/chat/output.png";
const png=n=>Buffer.from([137,80,78,71,13,10,26,10,n]);
const vision=()=>Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify({approved:true,match:["eyes"],differ:["hair","nose"]})}}]});
async function fixture(fn,friend=false){
  const dir=await mkdtemp(join(tmpdir(),"likeness-"));
  try{
    const ledger=new Ledger(dir);await ledger.init();
    const chat={id:"chat",mode:"conversation",characterIds:["owner"]};
    const person=friend?"owner~friend~f1":"owner";
    const heart={version:1,anchor:{revision:"v1",url:"/api/gallery/file/chat/anchor.png",mime:"image/png",bytes:png(1).toString("base64")},
      learning:{v1:{traits:"Saved manual detail",manual:true}},ratings:{}};
    const extensions=friend?{chromaLikenessFriends:{f1:{name:"Friend",profile:heart}}}:{chromaLikenessProfile:heart};
    const card={id:"owner",data:{extensions}};
    const control={enabled:true,revision:"r",protocol:"native-v1",scope:"all",enabledAt:Date.now()-60000};
    const shared={serverRuntime:control,config:{charGallery:"off"},"serverManual/chat":{id:"m",revision:"r",kind:"scene",scene:"Garden",characterIds:[person],at:Date.now()}};
    const calls=[],writes=[];
    const api={extension:async()=>({}),storage:async()=>structuredClone(shared),patch:async(e,p)=>Object.assign(shared,p),
      chat:async()=>chat,chats:async()=>[chat],character:async()=>structuredClone(card),turns:async()=>[],
      generationStatus:async()=>({active:false}),upload:async()=>({id:"g",url:path}),deliver:async()=>{},
      config:{origin:"http://engine"},gallery:async()=>[{id:"g",url:path}],
      response:async url=>{assert.equal(url,path);return new Response(png(2),{headers:{"content-type":"image/png"}});},
      request:async(url,method,body)=>{
        assert.equal(url,"/api/characters/owner");assert.equal(method,"PATCH");
        const ext=body.data.extensions;
        const delta=friend?ext.chromaLikenessFriends.f1.profile:ext.chromaLikenessProfile;
        writes.push(delta);Object.assign(heart.ratings,delta.ratings);
      }};
    const providers={profile,validate:()=>({imageProvider:"venice",edit:"edit"}),plan:async()=>({characterId:person,prompt:"Garden"}),
      image:async()=>({model:"edit",blob:new Blob([png(2)],{type:"image/png"})})};
    const worker=new Worker(api,ledger,providers);
    worker.vision={key:"secret",vision:"vision"};
    worker.visionFetcher=async(url,init)=>{calls.push(JSON.parse(init.body));return vision();};
    await worker.tick();
    const entry=shared["photos/"+person][0];
    assert.equal(entry.anchorRevision,"v1");assert.ok(entry.learnId);
    const queue=(id,direction="down",previous=null)=>{
      shared["serverLikeness/chat"]={id,revision:"r",jobId:entry.learnId,at:Date.now(),person,galleryId:"g",
        anchorRevision:"v1",direction,previous,confirm:true};
    };
    const result=()=>shared["serverLikenessResult/chat"];
    queue("q1");
    await fn({worker,api,ledger,heart,card,control,shared,person,calls,writes,queue,result,dir,providers});
  }finally{await rm(dir,{recursive:true,force:true});}
}

test("a native solo rating compares verified bytes, preserves manual traits and guides the next render",()=>fixture(async f=>{
  const {worker,calls,writes,heart,card,ledger,result}=f;
  await worker.tick();
  assert.equal(result().status,"saved");assert.deepEqual(result().keys,["hair","nose"]);
  assert.equal(calls.length,1);assert.equal(calls[0].store,false);
  assert.deepEqual(calls[0].messages[1].content.map(v=>v.image_url.url),[1,2].map(n=>"data:image/png;base64,"+png(n).toString("base64")));
  assert.deepEqual(Object.keys(writes[0]),["ratings"]);assert.equal(heart.ratings[path].anchorRevision,"v1");
  const p=profile(card);
  assert.match(p.traits,/Saved manual detail/);assert.match(p.traits,/hair/);
  const next=imageRequest({imageProvider:"venice",edit:"e"},{prompt:"Garden"},p);
  assert.match(next.prompt,/hair/);assert.match(next.prompt,/nose/);assert.doesNotMatch(next.prompt,/eyes/);
  assert.deepEqual(ledger.usage(),{claims:2,text:2,image:1});
  assert.doesNotMatch(JSON.stringify(ledger.state),/data:image|secret|Saved manual detail/);
  heart.anchor.revision="v2";assert.deepEqual(profile(card).focus,[]);
}));

test("a changed friend vote after restart uses cached comparison without extra credits",()=>fixture(async f=>{
  const {worker,api,dir,providers,queue,heart,calls,result}=f;
  await worker.tick();queue("q2","up","down");
  const disk=new Ledger(dir);await disk.init();await disk.recoverInterrupted();
  const restarted=new Worker(api,disk,providers);
  restarted.vision=worker.vision;restarted.visionFetcher=worker.visionFetcher;restarted.providerLimits.text=2;
  await restarted.tick();
  assert.equal(result().status,"saved");assert.deepEqual(heart.ratings[path].keys,["eyes"]);assert.equal(calls.length,1);
  assert.deepEqual(disk.usage(),{claims:2,text:2,image:1});
},true));

test("missing consent, wrong chat, changed hearts and gallery replacement are rejected before transmission",()=>fixture(async f=>{
  const {shared,queue,api,worker,heart,calls,writes,result}=f;
  shared["serverLikeness/chat"].confirm=false;await worker.tick();assert.match(result().status,/invalid/);
  queue("q2");shared["serverLikeness/chat"].person="other";await worker.tick();await worker.tick();
  assert.match(result().status,/invalid/);
  queue("q3");heart.anchor.revision="new";await worker.tick();await worker.tick();
  assert.equal(result().status,"heart changed");
  queue("q4");heart.anchor.revision="v1";api.response=async()=>new Response(png(3),{headers:{"content-type":"image/png"}});
  await worker.tick();await worker.tick();assert.equal(result().status,"gallery image changed");
  assert.equal(calls.length,0);assert.equal(writes.length,0);
}));

test("busy chats and pause defer comparisons, quota prevents billing",()=>fixture(async f=>{
  const {control,api,worker,calls,result,ledger}=f;
  control.paused=true;await worker.tick();assert.equal(result(),undefined);control.paused=false;
  api.generationStatus=async()=>({active:true});await worker.tick();assert.equal(result(),undefined);
  api.generationStatus=async()=>({active:false});worker.providerLimits.text=1;await worker.tick();
  assert.match(result().status,/allowance/);assert.equal(calls.length,0);assert.equal(ledger.usage().claims,1);
}));

test("a concurrent manual vote wins and an ambiguous receipt never repeats vision",()=>fixture(async f=>{
  const {worker,heart,shared,result,writes,ledger}=f;
  let sent=0;
  worker.visionFetcher=async()=>{sent++;heart.ratings[path]={direction:"up",keys:["eyes"]};return vision();};
  await worker.tick();assert.equal(result().status,"feedback changed");
  delete shared["serverLikenessResult/chat"];await worker.tick();await worker.tick();
  assert.equal(sent,1);assert.equal(writes.length,0);assert.equal(ledger.usage().text,2);
}));
test("provider failure leaves original ratings intact and cannot replay on receipt loss",()=>fixture(async f=>{
  const {worker,shared,result,writes}=f;
  let sent=0;
  worker.visionFetcher=async()=>{sent++;throw Error("sensitive provider message");};
  await worker.tick();assert.equal(result().status,"needs-review");assert.doesNotMatch(JSON.stringify(result()),/sensitive/);
  delete shared["serverLikenessResult/chat"];await worker.tick();await worker.tick();
  assert.equal(sent,1);assert.equal(writes.length,0);
}));
test("likeness classification refuses arbitrary tags, conflicting labels and unsafe comparisons",async()=>{
  const run=raw=>compareLikeness("a","b",{key:"k",vision:"v"},async()=>Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify(raw)}}]}));
  assert.equal(await run({approved:false}),null);
  await assert.rejects(run({approved:true,match:["eyes"],differ:["eyes"]}),/Invalid/);
  await assert.rejects(run({approved:true,match:[],differ:["arbitrary text"]}),/Invalid/);
});
test("a queued cancellation costs nothing and a cancellation during comparison prevents a card write",()=>fixture(async f=>{
  const {shared,worker,queue,result,ledger,writes}=f;
  shared["serverLikenessCancel/chat"]={id:"q1"};await worker.tick();
  assert.equal(result().status,"cancelled");assert.equal(ledger.usage().text,1);
  queue("q2");worker.visionFetcher=async()=>{shared["serverLikenessCancel/chat"]={id:"q2"};return vision();};
  await worker.tick();await worker.tick();
  assert.equal(result().status,"cancelled");assert.equal(ledger.usage().text,2);assert.equal(writes.length,0);
}));

test("gallery replacement during comparison cannot train a vote or populate the reuse cache",()=>fixture(async f=>{
  const {worker,api,writes,shared,result,ledger}=f;
  worker.visionFetcher=async()=>{
    api.response=async()=>new Response(png(9),{headers:{"content-type":"image/png"}});
    return vision();
  };
  await worker.tick();
  assert.equal(result().status,"gallery image changed");
  assert.equal(writes.length,0);
  assert.equal(ledger.state.jobs[shared["serverLikeness/chat"].jobId].likeness,undefined);
  assert.deepEqual(ledger.usage(),{claims:2,text:2,image:1});
}));

test("a new heart during analysis cancels the old comparison",()=>fixture(async f=>{
  f.worker.visionFetcher=async()=>{f.heart.anchor.revision="v2";return vision();};
  await f.worker.tick();
  assert.equal(f.result().status,"feedback changed");assert.equal(f.writes.length,0);
},true));

test("pair references and learned corrections stay with the right person even when only the second has a heart",()=>{
  const first={name:"Mae",refs:[],focus:["eyes"]},second={name:"Leo",refs:["leo","side"],focus:["nose","hair"]};
  for(const imageProvider of ["venice","runware","comfyui"]){
    const cfg={imageProvider,edit:"edit"};
    const p={prompt:"Meet at a park",guidance:[{index:1,description:"blue coat",corrections:["coat color = blue"]}]};
    const one=imageRequest(cfg,p,[first,second]);
    assert.deepEqual(one.references,["leo"]);
    assert.match(one.prompt,/Image 1 supplies only the identity of person 2 \(Leo\)/);
    assert.match(one.prompt,/Leo\)'s nose, hair/);
    assert.match(one.prompt,/clothing for person 2 \(Leo\): blue coat/);
    assert.doesNotMatch(one.prompt,/eyes|Image 2/);
    const two=imageRequest(cfg,p,[{...first,refs:["mae"]},second]);
    assert.deepEqual(two.references,["mae","leo"]);
    assert.match(two.prompt,/Mae\)'s eyes.*Image 2.*Leo\)'s nose, hair/);
    const solo=imageRequest(cfg,{prompt:"Portrait",clothing:{description:"coat",data:"coat"}},second);
    assert.deepEqual(solo.references,["leo","side","coat"]);
    assert.match(solo.prompt,/Images 1 through 2.*last image only for the clothing/);
  }
});

test("editor evidence resolves conflicts, ranks extras and keeps the primary heart fixed",async()=>{
  const {referenceId,editorId}=await import("../providers.mjs");
  const ref=bytes=>({bytes,mime:"image/png"}),editor=editorId({edit:"a"});
  const p={version:1,anchor:{...ref("YQ=="),revision:"r"},extras:[ref("Yg=="),ref("Yw==")],ratings:{
    a:{editor,at:1,direction:"down",keys:["eyes","eyes"],angles:[referenceId("data:image/png;base64,Yg==")]},
    b:{editor,at:2,direction:"up",keys:["eyes"],angles:[referenceId("data:image/png;base64,Yw==")]},
    c:{editor,at:3,direction:"down",keys:["hair"]},
    d:{editor,anchorRevision:"old",direction:"down",keys:["nose"]}
  }};
  const card={id:"p",data:{extensions:{chromaLikenessProfile:p}}};
  const learned=profile(card,null,{},editor);
  assert.deepEqual(learned.focus,["hair","eyes"]);assert.ok(learned.confidence.eyes>learned.confidence.hair);
  assert.deepEqual(learned.refs.map(x=>x.slice(-4)),["YQ==","Yw==","Yg=="]);
  const other=profile(card,null,{},editorId({edit:"b"}));
  assert.deepEqual(other.focus,[]);assert.equal(other.refs[1].slice(-4),"Yg==");
});

test("a RedPill comparison requires matching provider consent and cannot reuse a Venice result",()=>fixture(async f=>{
  const {worker,shared,ledger,result,queue}=f;
  worker.vision={provider:"redpill",key:"rp",vision:"vision"};
  const request=shared["serverLikeness/chat"];
  const source=ledger.state.jobs[request.jobId];
  source.likeness={model:"vision",match:["eyes"],differ:["face"]};
  let count=0;
  worker.visionFetcher=async(url,init)=>{
    count++;
    assert.equal(url,"https://api.redpill.ai/v1/chat/completions");
    assert.equal(init.headers.authorization,"Bearer rp");
    assert.equal(JSON.parse(init.body).model,"vision");
    return vision();
  };
  await worker.tick();
  assert.equal(result().status,"vision provider changed");assert.equal(count,0);
  queue("q2");shared["serverLikeness/chat"].visionProvider="redpill";
  await worker.tick(); // reserve the intervening tick for normal chat work
  await worker.tick();assert.equal(result().status,"saved");assert.equal(count,1);
  assert.equal(ledger.state.jobs[request.jobId].likeness.model,"redpill:vision");
}));
