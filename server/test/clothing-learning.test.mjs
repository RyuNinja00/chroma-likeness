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
    const learning={limits:{jobs:10,text:10},quiet:[],config:{...config},fetcher:async(url,init)=>{
      calls.push(JSON.parse(init.body));assert.equal(init.headers.authorization,"Bearer fake-vision");
      assert.equal(url,learning.config.provider==="redpill"?"https://api.redpill.ai/v1/chat/completions":"https://api.venice.ai/api/v1/chat/completions");return response(payload);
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
  assert.equal(item.nativeOutfitReferences.items[1].rating,"unrated");
  item.nativeOutfitReferences.items[1].rating="down";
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

test("repeated reviews reuse saved observations after restart even at quota",()=>fixture(async f=>{
  const {ledger,run,learning,calls,item}=f;
  await run("rate-learn");
  const disk=new Ledger(ledger.dir);await disk.init();ledger.state=disk.state;
  learning.limits.text=1;
  assert.equal((await run("learn")).status,"done");assert.equal(item.nativeProposal.summary.newPhotos,0);
  assert.equal((await run("refresh-learning")).status,"needs-review");
  assert.deepEqual(ledger.usage(),{claims:1,text:1,image:0});assert.equal(calls.length,1);
  learning.limits.text=2;
  assert.equal((await run("refresh-learning")).status,"done");assert.equal(calls.length,2);
  assert.equal(item.nativeProposal.summary.negative,1);
  assert.deepEqual(item.nativeProposal.summary.emphasis,[{category:"coat",count:1}]);
}));

test("one additional rating sends only new bytes and folds in prior good and poor examples",()=>fixture(async f=>{
  const {run,item,calls,api,learning,records}=f;
  await run("rate-learn");
  item.nativeOutfitReferences.items.push({id:"third",chatId:"a",galleryId:"g3",rating:"up",note:""});
  records.push({id:"g3",url:"/api/gallery/file/a/third.png"});
  const old=api.fetcher;
  api.fetcher=async(url,init)=>url.endsWith("third.png")?new Response(bytes(3),{headers:{"content-type":"image/png"}}):old(url,init);
  learning.fetcher=async(url,init)=>{
    calls.push(JSON.parse(init.body));
    return response({approved:true,photos:[{garments:[color("green")]}]});
  };
  assert.equal((await run("learn",{referenceId:"third",evidence:[evidence[0],["third","g3","up"]]})).status,"done");
  assert.deepEqual(calls[1].messages[1].content.filter(s=>s.image_url).map(s=>s.image_url.url),[photo(3)]);
  assert.equal(item.nativeProposal.summary.positive,2);assert.equal(item.nativeProposal.summary.negative,1);
  assert.equal(item.nativeProposal.description,"blue solid wool coat");
  assert.deepEqual(item.nativeProposal.summary.disagreements,["coat color"]);
  item.nativeOutfitReferences.items[2].rating="unrated";
  await run("learn");assert.equal(item.nativeProposal.summary.positive,1);
}));

test("description-only approval conditions generation and restore updates the worn selection",()=>fixture(async f=>{
  const {run,control,shared,ledger,item,api}=f;
  await run("rate-learn");await run("approve");
  control.paused=false;
  shared["serverManual/a"]={id:"m",revision:"r",at:Date.now(),kind:"scene",scene:"Outside",characterIds:["p"]};
  api.upload=async()=>({id:"g",url:"/api/gallery/file/a/g.png"});api.deliver=async()=>{};
  let request;
  const worker=new Worker(api,ledger,{profile,validate:()=>({imageProvider:"venice",gen:"gen"}),
    plan:async()=>({characterId:"p",prompt:"Outside"}),
    image:async(...args)=>{request=imageRequest(...args);return {blob:new Blob([bytes(1)]),model:"gen"};}});
  await worker.tick();
  assert.deepEqual(request.references,[]);assert.match(request.prompt,/blue solid wool coat/);assert.match(request.prompt,/coat details/);
  assert.doesNotMatch(request.prompt,/red solid/);
  control.paused=true;await worker.tick();
  const opts={historyAt:item.nativeOutfitHistory[0].at,outfit:"Old coat",currentDescription:item.outfit};
  assert.equal((await run("restore-description",{...opts,historyAt:0})).status,"needs-review");
  assert.equal((await run("restore-description",opts)).status,"done");
  assert.equal(item.outfit,"Old coat");assert.equal(item.nativeGuidance,null);
  assert.equal(shared["state/a"].outfits.p,"Old coat");assert.equal(item.nativeOutfitHistory.length,0);
}));

test("forget clears stored observations and stops conditioning without losing votes or history",()=>fixture(async({run,ledger,item,calls})=>{
  await run("rate-learn");await run("approve",{conditionProvider:"venice"});
  assert.equal((await run("forget-learning")).status,"done");
  assert.deepEqual(ledger.state.clothingMemory,{});assert.equal(item.nativeConditioning,null);assert.equal(item.nativeGuidance,null);
  assert.equal(item.nativeOutfitHistory[0].description,"Old coat");assert.equal(item.nativeOutfitReferences.items[1].rating,"down");
  await run("learn");assert.equal(calls.length,2);
}));

test("a changed source or vision model invalidates only affected observations",()=>fixture(async({run,api,learning,item})=>{
  await run("rate-learn");
  const old=api.fetcher;
  api.fetcher=async(url,opts)=>url.endsWith("b.png")?new Response(bytes(4),{headers:{"content-type":"image/png"}}):old(url,opts);
  const counts=[];
  learning.fetcher=async(url,opts)=>{
    const count=JSON.parse(opts.body).messages[1].content.filter(s=>s.image_url).length;
    counts.push(count);return response({...payload,photos:payload.photos.slice(-count)});
  };
  await run("learn");assert.equal(item.nativeProposal.summary.newPhotos,1);
  learning.config={...config,vision:"another"};
  await run("learn");assert.deepEqual(counts,[1,2]);
}));

test("consensus requires independent positive evidence, preserves preferred traits and ignores negative-only garments",async()=>{
  const {summarize}=await import("../clothing-memory.mjs");
  const sample=(rating,...garments)=>({rating,garments});
  const hat={...color("brown"),category:"hat"};
  const rows=[sample("up",color("unknown")),sample("up",color("green"),hat),
    sample("up",color("green"),hat),sample("down",color("blue"),{...hat,category:"bag"})];
  assert.equal(summarize(rows,true).description,"green solid wool coat; brown solid wool hat");
  rows[0]=sample("up",color("red"));
  assert.match(summarize(rows,true).description,/red solid/);
  assert.match(summarize(rows,false).description,/green solid/);
  assert.doesNotMatch(summarize(rows).description,/bag/);
});

test("batch confirms the exact set, compares four in one call and excludes unrated photos",()=>fixture(async f=>{
  const {records,api,item,run,learning,ledger}=f;
  const lib=item.nativeOutfitReferences;
  lib.items[1].rating="down";
  for(let i=3;i<=6;i++){
    lib.items.push({id:"r"+i,chatId:"a",galleryId:"g"+i,rating:i===4?"unrated":"up",note:""});
    records.push({id:"g"+i,url:"/api/gallery/file/a/g"+i+".png"});
  }
  const get=api.fetcher;api.fetcher=async(url,opts)=>{
    const match=url.match(/g(\d)\.png$/);
    return match?new Response(bytes(Number(match[1])),{headers:{"content-type":"image/png"}}):get(url,opts);
  };
  let sent=[];
  learning.fetcher=async(url,opts)=>{
    sent=JSON.parse(opts.body).messages[1].content.filter(s=>s.image_url).map(s=>s.image_url.url);
    return response({...payload,photos:[...payload.photos,payload.photos[0],payload.photos[0]]});
  };
  assert.equal((await run("learn-batch")).status,"needs-review");assert.equal(sent.length,0);
  await run("learn-batch",{evidence:[...evidence,["r3","g3","up"],["r5","g5","up"]]});
  assert.deepEqual(sent,[1,2,3,5].map(photo));
  assert.equal(item.nativeProposal.summary.positive,3);assert.equal(item.nativeProposal.summary.negative,1);
  assert.equal(ledger.usage().text,1);
}));

test("a poor photo reinforces only the differing approved attributes, bound to the approval",()=>fixture(async f=>{
  const {approvedGuidance}=await import("../clothing-memory.mjs");
  const {run,ledger,item}=f;
  await run("rate-learn");
  assert.deepEqual(item.nativeProposal.summary.corrections,[{category:"coat",field:"color",value:"blue",count:1}]);
  await run("approve");
  const read=()=>approvedGuidance(ledger,item,"a","p","o1");
  assert.deepEqual(read().corrections,["coat color = blue"]);
  for(const edit of ["bytedance/seedream-5.0-pro/edit","bytedance/seedream-5.5/edit","alibaba/qwen-image-spicy-edit/edit"]){
    const req=imageRequest({imageProvider:"spicyapi",edit},{prompt:"A park",guidance:[{index:0,...read()}]},{refs:["heart"]});
    assert.match(req.prompt,/coat color = blue/);assert.doesNotMatch(req.prompt,/red/);
  }
  item.nativeGuidance.corrections[0]="wrong color";
  assert.equal(read(),null);
}));
test("changed bytes at the same URL block approval and drop unselected stale evidence without rebilling",()=>fixture(async f=>{
  const {api,item,run,calls,ledger}=f;
  await run("rate-learn");
  const fetcher=api.fetcher;
  api.fetcher=async(url,options)=>url.endsWith("b.png")?new Response(bytes(7),{headers:{"content-type":"image/png"}}):fetcher(url,options);
  assert.equal((await run("approve",{conditionProvider:"venice"})).status,"needs-review");
  assert.equal(item.outfit,"Old coat");assert.equal(item.nativeConditioning,undefined);
  assert.equal(ledger.state.jobs[item.nativeProposal.id].conditioning,undefined);
  assert.equal((await run("learn",{referenceId:"good",evidence:[evidence[0]]})).status,"done");
  assert.equal(item.nativeProposal.summary.negative,0);
  assert.deepEqual(item.nativeProposal.summary.corrections,[]);
  assert.equal(calls.length,1);
  assert.equal((await run("approve")).status,"done");
}));
test("replacement during wardrobe analysis keeps ratings but never publishes stale observations",()=>fixture(async f=>{
  const {api,learning,item,run,ledger}=f;
  learning.fetcher=async()=>{
    api.fetcher=async()=>new Response(bytes(5),{headers:{"content-type":"image/png"}});
    return response(payload);
  };
  assert.equal((await run("rate-learn")).status,"needs-review");
  assert.equal(item.nativeOutfitReferences.items[1].rating,"down");
  assert.equal(item.nativeProposal,null);assert.equal(ledger.state.clothingMemory,undefined);
  assert.equal(ledger.usage().text,1);
}));
test("a fresh refusal invalidates the earlier cached proposal without losing votes",()=>fixture(async f=>{
  const {learning,run,item}=f;
  await run("rate-learn");
  learning.fetcher=async()=>response({approved:false});
  assert.match((await run("refresh-learning")).detail,/declined/);
  assert.equal((await run("approve")).status,"needs-review");
  assert.equal(item.outfit,"Old coat");assert.equal(item.nativeOutfitReferences.items[1].rating,"down");
}));

test("RedPill wardrobe vision needs explicit confirmation and a separate observation cache",()=>fixture(async f=>{
  const {run,learning,calls}=f;
  assert.equal((await run("rate-learn")).status,"done");
  learning.config.provider="redpill";
  assert.equal((await run("learn")).status,"rejected");
  assert.equal(calls.length,1);
  assert.equal((await run("learn",{visionProvider:"redpill"})).status,"done");
  assert.equal(calls.length,2);
}));

test("manual edits, approved learning and legacy descriptions restore in order without reviving consent",()=>fixture(async f=>{
 const {run,item,shared}=f;
 await run("rate-learn");await run("approve",{conditionProvider:"venice"});
 assert.ok(item.nativeConditioning);
 const learned=item.outfit;
 assert.equal((await run("edit",{title:"Winter",outfit:"Green raincoat"})).status,"done");
 assert.equal(item.nativeConditioning,null);
 for(const expected of [learned,"Old coat","earlier"]){
   const result=await run("restore-description",{outfit:expected,currentDescription:item.outfit,historyAt:item.nativeOutfitHistory[0]?.at??0});
   assert.equal(result.status,"done");assert.equal(item.outfit,expected);assert.equal(item.nativeConditioning,null);
   assert.equal(shared["state/a"].outfits.p,expected);assert.equal(shared["state/a"].outfits.q,"Other");
 }
 assert.equal(item.nativeOutfitHistory.length,0);assert.equal(item.prevOutfit,null);
 assert.equal(item.nativeOutfitReferences.items.length,2);
}));
