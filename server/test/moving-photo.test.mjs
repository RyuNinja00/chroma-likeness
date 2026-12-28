import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Worker,manualRequest} from "../worker.mjs";
import {Ledger} from "../ledger.mjs";
import {PhotoSpool} from "../recovery.mjs";
import {Marinara} from "../api.mjs";
import {clipModel} from "../spicy-api.mjs";
const path="/api/gallery/file/a/portrait.png",png=Buffer.from([137,80,78,71,13,10,26,10,0]);
const req=()=>({id:"q",revision:"r",at:Date.now(),kind:"animate",model:clipModel,confirm:true,path,galleryId:"still"});
const chat={id:"a",mode:"conversation",characterIds:["p"]};
async function fixture(t,mode="conversation"){
 const dir=await mkdtemp(join(tmpdir(),"chroma-clip-"));t.after(()=>rm(dir,{recursive:true,force:true}));
 const ledger=new Ledger(dir);await ledger.init();
 const room={...chat,mode};
 const shared={config:{spicyKey:"spicy-secret",models:{video:clipModel},imageProvider:"venice",veniceKey:"test",
   veniceModels:{gen:"artist"},nanoKey:"nano-secret",textModels:{nanogpt:{writer:"writer"}}},
   serverRuntime:{enabled:true,protocol:"native-v1",scope:"all",revision:"r"},"serverManual/a":req()};
 const photo={type:"image",url:path,galleryId:"still",name:"Character picture",prompt:"Adult hiking at the lake."};
 const extra={chromaLikeness:true,likenessCast:["p"],attachments:[photo]};
 const messages=[{id:"old",createdAt:new Date().toISOString(),role:"assistant",content:"Here",extra}];
 const gallery=[{id:"still",url:path,provider:"chroma-likeness"}];
 const stats={writer:0,submits:0,uploads:0},opts={};
 const api=new Marinara({origin:"http://marinara"},async(url,o)=>{
   if(url.endsWith("portrait.png"))return new Response(png,{headers:{"content-type":"image/png"}});
   if(url.endsWith("/characters/p/gallery/videos/file/clip.mp4"))
     return new Response(opts.broken?"invalid":"0000ftypisom0000");
   if(url.endsWith("/characters/p/gallery/videos/upload")){
     if(opts.noUpload)throw Error("network");
     assert.equal(o.body.get("file").type,"video/mp4");stats.uploads++;
     return Response.json({id:"v",url:opts.url||"/api/characters/p/gallery/videos/file/clip.mp4"});
   }
   if(url.includes("/messages?"))return Response.json(messages);
   if(url.endsWith("/messages")&&o.method==="POST")messages.push({id:"new",createdAt:new Date().toISOString(),...JSON.parse(o.body)});
   else if(url.endsWith("/old/extra")&&o.method==="PATCH")Object.assign(extra,JSON.parse(o.body));
   else throw Error("Unexpected request "+url);
   return Response.json({});
 });
 Object.assign(api,{extension:async()=>({id:"ext"}),storage:async()=>structuredClone(shared),patch:async(_,p)=>Object.assign(shared,p),
  chats:async()=>[room],chat:async()=>room,gallery:async()=>gallery,generationStatus:async()=>({active:false})});
 const w=new Worker(api,ledger);w.spool=new PhotoSpool(dir);
 w.clipFetcher=async(url,o)=>{
   assert.equal(o.redirect,"error");const u=new URL(url);
   if(url.includes("nano-gpt.com")){
     stats.writer++;opts.during?.();
     return Response.json({choices:[{finish_reason:"stop",message:{content:"The hiker smiles gently."}}]});
   }
   if(u.hostname==="cdn.spicyapi.ai"){
     assert.ok(!new Headers(o.headers).has("authorization"));
     if(o.method==="PUT")return new Response(null);
     assert.equal(u.pathname,"/out");
     return new Response(opts.badPayload?png:Buffer.from("0000ftypisom0000"));
   }
   assert.equal(o.headers.authorization,"Bearer spicy-secret");
   if(u.pathname.includes("/models/")){
     opts.lookups=(opts.lookups||0)+1;
     assert.equal(o.method,"GET");assert.equal(o.body,undefined);
     assert.ok(u.pathname.endsWith("/models/"+shared.config.models.video));
     opts.lookup?.();
     return Response.json({data:{inputSchema:opts.schema||{properties:{prompt:{},image_url:{type:"string"},duration:{type:"string",enum:["5"]}}}}});
   }
   if(u.pathname.endsWith("upload-url"))return Response.json({method:"PUT",uploadUrl:"https://cdn.spicyapi.ai/in",fileId:"fil_1",maxBytes:100});
   if(u.pathname.endsWith("commit"))return Response.json({uri:"spicy://f/fil_1"});
   assert.ok(u.pathname.endsWith("createTask"));stats.submits++;
   const {model,input}=JSON.parse(o.body);assert.equal(model,shared.config.models.video);
   opts.sentInput=input;
   if(!opts.schema){assert.equal(input.duration,"5");assert.equal(input.image_url,"spicy://f/fil_1");}
   assert.match(input.prompt,/smiles/);assert.ok(o.headers["Idempotency-Key"]);
   opts.sent?.();
   return Response.json({taskId:"job_1",state:"succeeded",output:{assets:[{url:"https://cdn.spicyapi.ai/poster.png"},{url:"https://cdn.spicyapi.ai/out",mime:"video/mp4"}]}});
 };
 return {w,shared,ledger,messages,extra,stats,opts,gallery,job:()=>Object.values(ledger.state.jobs)[0]};
}
for(const mode of ["conversation","roleplay","game"])test("one confirmed clip, no image retry or replay in "+mode,async t=>{
 const {w,ledger,stats,messages,shared,job}=await fixture(t,mode);
 const original=shared["serverManual/a"];
 await w.tick();assert.equal(job()?.status,"done",JSON.stringify(shared["serverManualResult/a"]));
 assert.deepEqual(ledger.usage(),{claims:1,text:1,image:1});
 assert.equal(job().spool,null);assert.equal(messages.length,mode==="conversation"?2:1);
 const clip=messages.at(-1).extra.attachments.at(-1);assert.equal(clip.type,"video");assert.equal(clip.durationSeconds,5);
 assert.equal(clip.videoId,"v");assert.equal(clip.filename,"clip.mp4");assert.ok(!("galleryId" in clip));
 assert.equal(clip.url,"/api/characters/p/gallery/videos/file/clip.mp4");
 assert.equal(messages[0].extra.attachments[0].type,"image");assert.equal(shared["nativeFrame/a"],undefined);
 delete shared["serverManualResult/a"];shared["serverManual/a"]=original;w.manualLast=false;await w.tick();
 assert.deepEqual(stats,{writer:1,submits:1,uploads:1});assert.deepEqual(ledger.state.cursors,{});
 assert.doesNotMatch(JSON.stringify(ledger.state),/secret|hiker|base64/);
});
test("manual clip requires consent, local still path and a supported video model",()=>{
 for(const bad of [{confirm:false},{model:"other"},{path:"/api/gallery/file/b/portrait.png"},{path:path+"?bad"},{textOnly:true},{galleryId:""}])
  assert.equal(manualRequest({"serverManual/a":{...req(),...bad}},[chat],"r"),null);
});
test("old, ambiguous, hidden and changed sources or exhausted quotas cannot spend",async t=>{
 for(const change of [f=>f.extra.hiddenFromAI=true,f=>f.extra.likenessLocked=true,f=>f.gallery.push(f.gallery[0]),
   f=>f.extra.likenessCast=["wrong"],f=>f.shared.config.videoOn=false,f=>f.w.providerLimits.image=0,
   f=>f.shared["serverManual/a"].at=1,f=>f.shared["serverManualCancel/a"]={id:"q"}]){
   const f=await fixture(t);change(f);await f.w.tick();assert.equal(f.stats.writer,0);assert.equal(f.stats.submits,0);
 }
});
test("pause during motion planning stops submission",async t=>{
 const f=await fixture(t);f.opts.during=()=>f.shared.serverRuntime.paused=true;
 await f.w.tick();assert.equal(f.job().status,"cancelled");assert.equal(f.stats.submits,0);
});
test("a completed clip stays recoverable after cancellation or an upload failure",async t=>{
 for(const cancel of [true,false]){
   const f=await fixture(t);
   if(cancel)f.opts.sent=()=>f.shared["serverManualCancel/a"]={id:"q"};else f.opts.noUpload=true;
   await f.w.tick();assert.equal(f.job().status,cancel?"cancelled-after-generation":"needs-review");
   assert.equal(f.job().spool.mime,"video/mp4");assert.equal(f.messages.length,1);
 }
});
test("a still returned for a clip never reaches the gallery",async t=>{
 const f=await fixture(t);f.opts.badPayload=true;await f.w.tick();
 assert.equal(f.job().status,"needs-review");assert.equal(f.stats.uploads,0);
});
test("client offers Docker-only key animation and submits IDs only on confirmation",async()=>{
 const src=readFileSync(new URL("../../extension/Chroma%20Likeness/extension.js",import.meta.url),"utf8");
 const shared={serverRuntime:{enabled:true},serverWorkerStatus:{movingPhoto:1,companion:{keys:{spicyapi:"Docker"}}}};
 let yes=false,queued;
 const controls=runInNewContext(src.slice(src.indexOf("function videoEnabled("),src.indexOf("const sceneFields ="))+
   src.slice(src.indexOf("async function animatePicture("),src.indexOf("async function animatePictureNow("))+"({videoEnabled,animatePicture})",
   {serverData:shared,config:{},modelFor:()=>shared.config?.models?.video??clipModel,defaultModels:{video:clipModel},spicyKey:()=>"",serverStore:{get:async()=>shared,patch:async p=>queued=p},
   chatId:"a",enc:encodeURIComponent,imgPath:v=>v,picturePermission:()=>({revision:"r"}),window:{confirm:()=>yes},uid:()=>"q",note:()=>{},dockerProgress:()=>{}});
 assert.ok(controls.videoEnabled());
 const row={id:"still",url:path,prompt:"private"};
 await controls.animatePicture(row);assert.equal(queued,undefined);
 yes=true;await controls.animatePicture(row);assert.equal(queued["serverManual/a"].kind,"animate");assert.equal(queued["serverManual/a"].saveVideo,true);
 assert.doesNotMatch(JSON.stringify(queued),/private/);
 shared.serverWorkerStatus.clipSchemas=1;shared.config={models:{video:"kling/2.1/image-to-video"}};
 assert.ok(controls.videoEnabled());await controls.animatePicture(row);
 assert.equal(queued["serverManual/a"].model,shared.config.models.video);
});
const kling="kling/2.1/image-to-video";
function choose(f,model,properties){
 f.shared.config.models.video=model;
 f.shared["serverManual/a"].model=model;
 f.opts.schema={properties:{prompt:{type:"string"},...properties}};
}
test("confirmed non-default video models bind their own opening frame, duration and silent settings",async t=>{
 for(const [model,props,expected] of [
   [kling,{image_url:{type:"string"},duration_seconds:{type:"integer",enum:[5,10]},resolution:{enum:["720p","1080p"]}},
     {image_url:"spicy://f/fil_1",duration_seconds:5,resolution:"720p"}],
   ["kling/o3/image-to-video",{start_frame_url:{type:"string"},duration_seconds:{minimum:3,maximum:15},generate_audio:{type:"boolean",default:true}},
     {start_frame_url:"spicy://f/fil_1",duration_seconds:5,generate_audio:false}],
   ["alibaba/wan-2.2/image-to-video",{image_url:{type:"string"}},{image_url:"spicy://f/fil_1"}],
   ["example/model/i2v",{image_urls:{type:"array",minItems:1},seconds:{type:"string",enum:["5s","10s"]}},
     {image_urls:["spicy://f/fil_1"],seconds:"5s"}]
 ]){
   const f=await fixture(t);choose(f,model,props);await f.w.tick();
   assert.equal(f.job()?.status,"done",JSON.stringify(f.shared["serverManualResult/a"]));
   assert.equal(f.opts.lookups,1);
   const {prompt,...fields}=f.opts.sentInput;assert.deepEqual(fields,expected);
   assert.deepEqual(f.stats,{submits:1,writer:1,uploads:1});
   assert.equal(f.messages.at(-1).extra.attachments[0].durationSeconds,5);
 }
});
test("video preflight refuses incompatible or changed selections before a writer, upload or video attempt",async t=>{
 for(const props of [{duration_seconds:{enum:[10]}},{duration:{maximum:4}},{},{duration:{enum:[5]},audio:{type:"boolean",const:true}},
     {duration:{enum:[5]},extra:{type:"string"}}]){
   const f=await fixture(t);choose(f,kling,{image_url:{type:"string"},...props});
   if(props.extra)f.opts.schema.required=["extra"];
   await f.w.tick();assert.equal(f.job().status,"skipped");assert.equal(f.stats.writer,0);assert.equal(f.stats.submits,0);
   assert.deepEqual(f.ledger.usage(),{claims:1,text:0,image:0});
 }
 const changed=await fixture(t);changed.shared["serverManual/a"].model=kling;
 await changed.w.tick();assert.equal(changed.opts.lookups,undefined);assert.equal(changed.stats.writer,0);
 const paused=await fixture(t);paused.opts.lookup=()=>paused.shared.serverRuntime.paused=true;
 await paused.w.tick();assert.equal(paused.stats.writer,0);assert.equal(paused.job().status,"cancelled");
 for(const model of ["https://vendor/site/image-to-video","v/../image-to-video","v/model%2f/image-to-video","v/m/text-to-video","v/m/image-to-video?x"]){
   assert.equal(manualRequest({"serverManual/a":{...req(),model}},[chat],"r"),null);
 }
});

test("broken content, another owner and external video URLs retain the spool without posting",async t=>{
 for(const opts of [{broken:true},{url:"/api/characters/q/gallery/videos/file/clip.mp4"},
   {url:"https://other.invalid/api/characters/p/gallery/videos/file/clip.mp4"}]){
   const f=await fixture(t);Object.assign(f.opts,opts);await f.w.tick();
   assert.equal(f.job().status,"needs-review");assert.equal(f.job().spool.mime,"video/mp4");
   assert.equal(f.messages.length,1);assert.equal(f.stats.uploads,1);
 }
});
test("gallery opt-out requires per-clip consent before spending",async t=>{
 const f=await fixture(t);f.shared.config.charGallery="off";
 await f.w.tick();assert.equal(f.stats.writer,0);
 f.shared["serverManual/a"]={...req(),id:"accepted",saveVideo:true};
 f.w.manualLast=false;await f.w.tick();assert.equal(f.job()?.status,"done");
});
test("client rejects wrong-card links and confirms a decoded video frame before posting",async()=>{
 const src=readFileSync(new URL("../../extension/Chroma%20Likeness/extension.js",import.meta.url),"utf8");
 let player,posts=0,downloads=0,saved;
 const controls=runInNewContext(src.slice(src.indexOf("function cardVideoPath("),src.indexOf("async function animatePicture("))+
   "({sendClip,clipFile})",{URL,location:{origin:"https://host.test"},enc:encodeURIComponent,FormData,own:"chroma-likeness",
   marinara:{setTimeout,clearTimeout},node:()=>player={removeAttribute(){},load(){},duration:1,videoWidth:64},
   host:async()=>saved,store:async()=>[],postMedia:async()=>{posts++},showClip:()=>{downloads++},note(){},logStep(){}});
 const clip=await controls.clipFile(new Blob(["0000ftypisom0000"]));
 await assert.rejects(controls.clipFile(new Blob(["poster"])),/MP4/);
 saved={id:"v",url:"/api/characters/q/gallery/videos/file/clip.mp4"};
 await controls.sendClip("a","p",clip);assert.equal(downloads,1);assert.equal(player,undefined);
 saved.url=saved.url.replace("/q/","/p/");
 const failure=controls.sendClip("a","p",clip);await new Promise(setImmediate);
 player.onerror();await failure;assert.equal(downloads,2);assert.equal(posts,0);
 const success=controls.sendClip("a","p",clip);await new Promise(setImmediate);
 assert.equal(posts,0);player.onloadeddata();await success;assert.equal(posts,1);
});
