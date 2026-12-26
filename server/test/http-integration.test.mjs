import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {once} from "node:events";
import {mkdtemp,rm,readFile,lstat} from "node:fs/promises";
import {spawn,execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Marinara} from "../api.mjs";
import {Ledger,jobKey} from "../ledger.mjs";
import {Worker} from "../worker.mjs";
import {plan} from "../providers.mjs";
import {PhotoSpool} from "../recovery.mjs";
const pic=()=>new Blob([Uint8Array.from([137,80,78,71,13,10,26,10,0])],{type:"image/png"});
async function fixture(mode,fn){
 const dir=await mkdtemp(join(tmpdir(),"chroma-http-"));
 const reply={id:"reply1",role:"assistant",characterId:"p",content:"A walk in the garden.",createdAt:new Date(Date.now()-60000).toISOString(),extra:{tracker:"preserve"}};
 const chat={id:"a",mode,characterIds:["p"]};
 const shared={config:{initiative:"off",charGallery:"off"},serverRuntime:{enabled:true,protocol:"native-v1",scope:"all",revision:"r",enabledAt:Date.now()-120000},"serverManual/a":{id:"q",kind:"scene",scene:"Garden portrait",characterIds:["p"],replyId:reply.id,revision:"r",at:Date.now()}};
 const messages=[reply],counts={plan:0,image:0,upload:0,post:0,patch:0};
 const server=createServer(async(req,res)=>{
  try{
   assert.equal(req.headers["x-admin-secret"],"fake-admin");
   assert.equal(req.headers["x-marinara-csrf"],"1");
   const url=new URL(req.url,"http://localhost"),path=url.pathname;
   const chunks=[];for await(const c of req)chunks.push(c);
   const body=Buffer.concat(chunks);
   const json=()=>JSON.parse(body.toString());
   let out;
   if(path==="/api/personal-extensions/runtime/client")out=[{id:"ext",name:"Chroma Likeness",executionMode:"full-page"}];
   else if(path==="/api/personal-extensions/ext/storage"){if(req.method==="PATCH")Object.assign(shared,json());out={value:shared};}
   else if(path==="/api/chats")out=[chat];
   else if(path==="/api/chats/a")out=chat;
   else if(path==="/api/characters/p")out={id:"p",data:{name:"Person"}};
   else if(path==="/api/generate/status/a")out={active:false};
   else if(path==="/api/gallery/a/upload"){
    assert.equal(req.method,"POST");assert.match(req.headers["content-type"],/multipart\/form-data/);assert.ok(body.includes(Buffer.from("likeness.png")));counts.upload++;
    out={id:"g",url:"/api/gallery/file/a/g.png"};
   }else if(path==="/api/chats/a/messages"&&req.method==="GET")out=messages.slice(-Number(url.searchParams.get("limit")||32));
   else if(path==="/api/chats/a/messages"&&req.method==="POST"){
    counts.post++;messages.push({...json(),id:"photo"+counts.post,createdAt:new Date().toISOString()});out=messages.at(-1);
   }else if(path==="/api/chats/a/messages/reply1/extra"&&req.method==="PATCH"){
    counts.patch++;reply.extra={...reply.extra,...json()};out=reply;
   }else{res.writeHead(404);res.end();return;}
   res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify(out));
  }catch(e){res.writeHead(500);res.end(JSON.stringify({error:e.message}));}
 });
 server.listen(0,"127.0.0.1");await once(server,"listening");
 try{
  const api=new Marinara({origin:"http://127.0.0.1:"+server.address().port,secret:"fake-admin",user:"",pass:""});
  const ledger=new Ledger(dir);await ledger.init();
  const providers={validate:()=>({}),profile:c=>({id:c.id}),plan:async(_cfg,turns)=>{assert.deepEqual(turns,[]);counts.plan++;return{characterId:"p",prompt:"Garden portrait",text:"Here is the garden!"};},image:async()=>{counts.image++;return{blob:pic(),model:"mock"};}};
  const worker=new Worker(api,ledger,providers);worker.spool=new PhotoSpool(dir);
  await fn({api,ledger,worker,shared,reply,messages,counts});
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(dir,{recursive:true,force:true});}
}
function automaticPhotos({worker,shared,messages,counts},prompts){
 delete shared["serverManual/a"];
 shared.config.serverSets="on";
 messages.unshift({id:"user",role:"user",content:"Can you please send me 3 different photos at the pier?",createdAt:new Date(Date.now()-80000).toISOString()});
 worker.providers.validate=()=>({provider:"nanogpt",writer:"mock",textKey:"test"});
 const requests=[];
 worker.providers.plan=(...args)=>{
  args[5]=async(_,opts)=>{
   const body=JSON.parse(opts.body);
   requests.push(body.messages);
   const prompt=prompts[counts.plan++];
   return Response.json({choices:[{message:{content:JSON.stringify({picture:true,characterId:"p",prompt})}}]});
  };
  return plan(...args);
 };
 return requests;
}

test("Conversation requests plan and deliver exactly three individual photos over HTTP",()=>fixture("conversation",async ctx=>{
 const {worker,ledger,messages,counts}=ctx;
 const requests=automaticPhotos(ctx,["Pat, an adult, at the pier. No minors.","Pat smiling beside the water.","Pat waves."]);
 for(let i=0;i<5;i++)await worker.tick();
 assert.deepEqual(counts,{plan:3,image:3,upload:3,post:3,patch:0});
 assert.deepEqual(ledger.usage(),{claims:3,text:3,image:3});
 assert.equal(new Set(messages.slice(2).map(m=>m.extra.chromaServerJob)).size,3);
 assert.doesNotMatch(messages[2].extra.attachments[0].prompt,/minors/i);
 requests.forEach(([system,input],i)=>{
  assert.ok(system.content.includes("photo "+(i+1)+" of 3"));
  assert.deepEqual(JSON.parse(input.content).frame,{index:i+1,total:3});
 });
}));

async function inspectNext(ledger,run){
 const viewer=spawn(process.execPath,[fileURLToPath(new URL("../inspect-prompt.mjs",import.meta.url))],
   {env:{...process.env,DATA_DIR:ledger.dir},stdio:["ignore","pipe","pipe"]});
 const exit=once(viewer,"close");
 let output="";
 viewer.stdout.setEncoding("utf8").on("data",data=>{output+=data;});
 try{
  const [ready]=await once(viewer.stderr,"data");
  assert.match(String(ready),/Waiting/);
  const path=join(ledger.dir,".chroma-inspect-prompt.fifo");
  assert.equal((await lstat(path)).mode&0o077,0);
  await run();
  assert.equal((await exit)[0],0);
  assert.ok(!output.includes("\u001b"));
  await assert.rejects(lstat(path),{code:"ENOENT"});
  return JSON.parse(output);
 }finally{if(viewer.exitCode===null)viewer.kill("SIGKILL");}
}

test("a rejected frame stops the set and only a one-shot local viewer gets the prompt",{timeout:10000},()=>fixture("conversation",async ctx=>{
 const {worker,ledger,shared,counts}=ctx;
 const prompt="PrivateMarker: Pat with a child at the pier.\n\u001b[31m";
 automaticPhotos(ctx,["Pat at the pier.",prompt,"Should never run"]);
 const output=await inspectNext(ledger,async()=>{
  for(let i=0;i<4;i++)await worker.tick();
  assert.deepEqual(counts,{plan:2,image:1,upload:1,post:1,patch:0});
  const rejected=shared.serverWorkerStatus.recentJobs.find(job=>job.status==="skipped");
  assert.equal(rejected.kind,"auto-frame");
  assert.equal(rejected.imageAt,null);
  assert.match(rejected.error,/Age check.*photo 2 of 3/);
  assert.equal(rejected.writerReason,null);
  assert.doesNotMatch(JSON.stringify(shared)+await readFile(ledger.path,"utf8"),/PrivateMarker|child at the pier/);
 });
 const rejected=ledger.recent().find(job=>job.status==="skipped");
 assert.deepEqual(output,{job:rejected.id,frame:{index:2,total:3},match:"child",prompt});
}));

test("truncation during an automatic set reports counts, never leaks the fragment or repeats a paid attempt",{timeout:10000},()=>fixture("conversation",async ctx=>{
 const {worker,ledger,shared,counts}=ctx;
 automaticPhotos(ctx,[]);
 worker.providers.plan=(...args)=>{
  args[5]=async(_,opts)=>{
   const {max_tokens}=JSON.parse(opts.body);
   counts.plan++;
   const content=counts.plan===1?JSON.stringify({picture:true,characterId:"p",prompt:"Pat at the pier."}):'{"picture":true,"prompt":"PrivateMarker';
   return Response.json({choices:[{finish_reason:"length",message:{content,reasoning:"PrivateMarker"}}],
     usage:{completion_tokens:max_tokens,completion_tokens_details:{reasoning_tokens:3012}}});
  };
  return plan(...args);
 };
 const output=await inspectNext(ledger,async()=>{
  for(let i=0;i<4;i++)await worker.tick();
  assert.deepEqual(counts,{plan:2,image:1,upload:1,post:1,patch:0});
 });
 const failed=shared.serverWorkerStatus.recentJobs.find(job=>job.status==="needs-review");
 assert.equal(failed.stage,"planning");
 assert.equal(failed.imageAt,null);
 assert.match(failed.error,/Writer response truncated for photo 2 of 3.*4096.*3012/);
 assert.deepEqual(output,{job:failed.id,error:failed.error});
 assert.doesNotMatch(JSON.stringify([output,shared])+await readFile(ledger.path,"utf8"),/PrivateMarker/);
 assert.deepEqual(ledger.usage(),{claims:2,text:2,image:1});
}));

test("with sets off the same request stays a single reply and private validation details are discarded",()=>fixture("conversation",async ctx=>{
 const {worker,ledger,shared,counts}=ctx;
 automaticPhotos(ctx,["PrivateMarker: Pat and a teenager"]);
 delete shared.config.serverSets;
 await worker.tick();await worker.tick();
 assert.deepEqual(counts,{plan:1,image:0,upload:0,post:0,patch:0});
 const [job]=ledger.recent();
 assert.equal(job.kind,"reply");assert.equal(job.stage,"prompt rejected by validation");
 assert.match(job.error,/Age check.*Conversation photo sets are off/);
 assert.doesNotMatch(JSON.stringify(shared)+await readFile(ledger.path,"utf8"),/PrivateMarker|teenager/);
}));

test("actual HTTP worker path posts one conversation image with persistent job marker",async()=>fixture("conversation",async({worker,shared,messages,counts,ledger})=>{
 await worker.tick();const id=jobKey("scene","a","q");
 assert.equal(ledger.state.jobs[id].status,"done");
 assert.equal(messages.at(-1).content,"Here is the garden!");
 assert.equal(messages.at(-1).extra.chromaServerJob,id);
 assert.equal(messages.at(-1).extra.attachments[0].url,"/api/gallery/file/a/g.png");
 assert.equal(shared["serverManualResult/a"].status,"done");
 assert.deepEqual(counts,{plan:1,image:1,upload:1,post:1,patch:0});
}));
test("actual HTTP roleplay scene attaches to the captured reply without losing existing metadata",async()=>fixture("roleplay",async({worker,reply,counts,ledger})=>{
 await worker.tick();
 assert.equal(ledger.state.jobs[jobKey("scene","a","q")].status,"done");
 assert.equal(reply.extra.tracker,"preserve");
 assert.equal(reply.extra.attachments[0].galleryId,"g");
 assert.deepEqual(counts,{plan:1,image:1,upload:1,post:0,patch:1});
}));
test("gallery upload response cannot cross chat boundaries",async()=>{
 const api=new Marinara({origin:"http://marinara",secret:"",user:"",pass:""},async()=>new Response(JSON.stringify({id:"g",url:"/api/gallery/file/other/g.png"})));
 await assert.rejects(api.upload("a",pic(),"test","garden"),/Unexpected gallery URL/);
});
test("delivery refuses changed target without posting",async()=>fixture("roleplay",async({api,reply,counts})=>{
 const old={...reply,content:"Earlier text"};
 await assert.rejects(api.deliver({id:"a",mode:"roleplay"},old,"p",{id:"g",url:"/api/gallery/file/a/g.png"},"Garden","job"),/Target reply changed/);
 assert.equal(counts.post+counts.patch,0);
}));

function pictured(reply,shared,action){
 const original={type:"image",name:"Character picture",galleryId:"first",url:"/api/gallery/file/a/first.png",prompt:"Garden portrait"};
 Object.assign(reply.extra,{chromaLikeness:true,chromaServerJob:"old",likenessCast:["p"],attachments:[{type:"audio",url:"audio"},original]});
 shared["serverManual/a"]={kind:"variation",id:"v",action,replyId:reply.id,at:Date.now(),revision:"r",confirm:action==="replace",
   target:{index:1,galleryId:original.galleryId,url:original.url}};
 return original;
}
for(const mode of ["roleplay","game","conversation"])for(const action of ["regenerate","replace"]){
 test(mode+" "+action+" preserves unrelated media and does not repeat after replay",async()=>fixture(mode,async({worker,reply,api,shared,counts,messages})=>{
  const original=pictured(reply,shared,action),req=shared["serverManual/a"];
  if(mode==="conversation")reply.content="";
  const phases=[],patch=api.patch.bind(api);
  api.patch=async(e,p)=>{if(p.serverWorkerStatus)phases.push(p.serverWorkerStatus.photoActivity?.phase);return patch(e,p);};
  await worker.tick();
  assert.equal(shared["serverManualResult/a"].status,"done");
  assert.deepEqual(phases,["planning","generating","posting","done"]);
  assert.equal(reply.extra.tracker,"preserve");
  assert.equal(reply.extra.attachments[0].type,"audio");
  if(action==="replace"){
    assert.equal(reply.extra.attachments.length,2);
    assert.equal(reply.extra.attachments[1].galleryId,"g");
    assert.equal(counts.post,0);
  }else{
    assert.equal(reply.extra.attachments[1].url,original.url);
    assert.equal(messages.at(-1).extra.attachments.at(-1).galleryId,"g");
    assert.equal(await api.deliveryConfirmed("a","old",original.url),true);
  }
  shared["serverManual/a"]=req;delete shared["serverManualResult/a"];
  await worker.tick();await worker.tick();
  assert.equal(counts.image,1);
  assert.equal(counts.patch+counts.post,1);
 }));
}
for(const failure of ["changed","unconfirmed","hidden","render","stale","locked"]){
 test("replacement protects the original on "+failure,async()=>fixture("roleplay",async({worker,reply,shared,counts})=>{
  const original=pictured(reply,shared,"replace");
  if(failure==="stale")shared["serverManual/a"].target.index=0;
  if(failure==="unconfirmed")shared["serverManual/a"].confirm=false;
  if(failure==="hidden")reply.extra.hiddenFromAI=true;
  if(failure==="locked")reply.extra.likenessLocked=true;
  const render=worker.providers.image;
  worker.providers.image=async()=>{
    if(failure==="render")throw Error("failed");
    if(failure==="changed")reply.extra.attachments.push({type:"video",url:"new"});
    return render();
  };
  await worker.tick();
  assert.equal(counts.patch+counts.post,0);
  assert.equal(reply.extra.attachments[1],original);
  if(!["changed","render"].includes(failure))assert.equal(counts.plan,0);
  else assert.equal(shared["serverManualResult/a"].status,"needs-review");
 }));
}
test("manual append includes the pictured reply once outside automatic scope",async()=>fixture("roleplay",async({worker,reply,shared,counts})=>{
 pictured(reply,shared,"regenerate");
 Object.assign(shared.serverRuntime,{scope:"selected",chatIds:["different"]});
 const req=shared["serverManual/a"]={kind:"context",replyId:reply.id,id:"append",action:"append",revision:"r",at:Date.now()};
 await worker.tick();assert.equal(counts.plan,0);
 req.once=true;
 worker.providers.plan=async(...args)=>{
   assert.equal(args[1].at(-1).id,reply.id);assert.equal(args[9].includeReply,reply.id);
   return {characterId:"p",prompt:"Garden"};
 };
 await worker.tick();await worker.tick();
 assert.equal(counts.image,1);assert.equal(reply.extra.attachments.length,3);
 assert.deepEqual(shared.serverRuntime.chatIds,["different"]);
}));

for(const mode of ["conversation","roleplay","game"]){
 test(mode+" skips the image call when Handy reserves the reply during planning",async()=>fixture(mode,async({worker,shared,reply,counts})=>{
  delete shared["serverManual/a"];
  shared.config.initiative="often";
  reply.content+=' <handy img="garden portrait"/>';
  worker.providers.plan=async()=>{
   counts.plan++;
   reply.extra.handyPicture={state:"drawing",at:Date.now(),requestId:"tab-1"};
   return {characterId:"p",prompt:"Garden portrait"};
  };
  await worker.tick();
  assert.deepEqual(counts,{plan:1,image:0,upload:0,post:0,patch:0});
  assert.equal(reply.extra.handyPicture.requestId,"tab-1");
 }));
}

test("Conversation keeps the render in the gallery if Handy finishes during generation",async()=>fixture("conversation",async({api,reply,counts})=>{
 reply.content+=' <handy img="garden portrait"/>';
 const before={...reply};
 reply.extra={...reply.extra,handyPicture:{state:"done"}};
 await assert.rejects(api.deliver({id:"a",mode:"conversation"},before,"p",{id:"g",url:"/api/gallery/file/a/g.png"},"Garden","job"),/already has an image/);
 assert.equal(counts.post+counts.patch,0);
}));

for(const mode of ["conversation","roleplay"]){
 test(mode+" delivers once after Handy fails and preserves the tagged reply",async()=>fixture(mode,async({worker,shared,reply,counts,messages})=>{
  delete shared["serverManual/a"];
  shared.config.initiative="often";
  const original=reply.content+' <handy img="garden portrait"/>';
  reply.content=original;
  reply.extra.handyPicture={state:"failed"};
  worker.providers.plan=async()=>{
   counts.plan++;
   return {characterId:"p",prompt:"Garden portrait",text:"Here is the garden!"};
  };
  await worker.tick();
  await worker.tick();
  const post=mode==="conversation"?1:0;
  assert.deepEqual(counts,{plan:1,image:1,upload:1,post,patch:1-post});
  assert.equal(reply.content,original);
  assert.equal(reply.extra.handyPicture.state,"failed");
  assert.equal(reply.extra.tracker,"preserve");
  assert.equal(messages.at(-1).extra.attachments[0].galleryId,"g");
 }));
}

function detect(ctx,line,response,decision){
 const {shared,messages,reply,worker,counts}=ctx;
 delete shared["serverManual/a"];
 messages.unshift({id:"user",role:"user",content:line,createdAt:new Date(Date.now()-80000).toISOString()});
 reply.content=response;
 worker.providers.validate=()=>({provider:"nanogpt",writer:"mock",textKey:"test"});
 const sent=[];
 worker.providers.plan=(...args)=>{
  args[5]=async(_,opts)=>{
   counts.plan++;
   sent.push(JSON.parse(opts.body).messages[0].content);
   return Response.json({choices:[{message:{content:JSON.stringify(decision)}}]});
  };
  return plan(...args);
 };
 return sent;
}
const planned={picture:true,unprompted:false,characterId:"p",prompt:"Pat in a blue jacket by a window."};

test("an indirect Conversation request can post once without granting a retry",()=>fixture("conversation",async ctx=>{
 const sent=detect(ctx,"Let me see your outfit.","Here you go!",planned);
 await ctx.worker.tick();await ctx.worker.tick();
 assert.deepEqual(ctx.counts,{plan:1,image:1,upload:1,post:1,patch:0});
 assert.match(sent[0],/implied request/);
 assert.match(sent[0],/No unsolicited/);
 assert.doesNotMatch(sent[0],/A photo is being taken, sent or asked for|must choose/);
}));

test("an implied cue the writer declines spends only one text call",()=>fixture("conversation",async ctx=>{
 detect(ctx,"How is the trip?","📸 Here I am by the lake.",{picture:false,reason:"unclear"});
 await ctx.worker.tick();await ctx.worker.tick();
 assert.deepEqual(ctx.ledger.usage(),{claims:1,text:1,image:0});
 assert.equal(ctx.counts.image,0);
}));

for(const [mode,config,instruction] of [
 ["conversation",{initiative:"sometimes"},/especially flirtatious or emotionally charged/],
 ["conversation",{initiative:"often"},/natural opportunity/],
 ["roleplay",{story:"moments"},/key story moment/],
 ["game",{story:"often"},/vivid story beats/]
]){
 test(mode+" "+(config.initiative||config.story)+" guides the automatic writer",()=>fixture(mode,async ctx=>{
  Object.assign(ctx.shared.config,config);
  const sent=detect(ctx,"How's it going?","I just arrived at the lake.",{...planned,unprompted:true});
  await ctx.worker.tick();await ctx.worker.tick();
  assert.match(sent[0],instruction);
  assert.deepEqual(ctx.ledger.usage(),{claims:1,text:1,image:1});
  assert.equal(ctx.counts[mode==="conversation"?"post":"patch"],1);
 }));
}

test("during cooldown a cue allows a check but the writer cannot turn it into an unsolicited photo",()=>fixture("conversation",async ctx=>{
 ctx.shared.config.initiative="often";
 const sent=detect(ctx,"Show me your outfit","Look!",{...planned,unprompted:true});
 ctx.messages.unshift({id:"earlier",role:"assistant",content:"",createdAt:new Date(Date.now()-100000).toISOString(),
  extra:{chromaLikeness:true,attachments:[{type:"image"}]}});
 await ctx.worker.tick();
 assert.match(sent[0],/No unsolicited/);
 assert.deepEqual(ctx.ledger.usage(),{claims:1,text:1,image:0});
 assert.equal(ctx.ledger.recent()[0].stage,"no usable photo plan");
}));

function photoChecks(ctx,mode){
 const path=fileURLToPath(new URL("../photo-checks.mjs",import.meta.url));
 return execFileSync(process.execPath,[path,mode],{env:{...process.env,DATA_DIR:ctx.ledger.dir},encoding:"utf8"});
}
test("every-reply checks are opt-in, persistent and reversible without changing the ledger",()=>fixture("conversation",async ctx=>{
 assert.match(photoChecks(ctx,"status"),/Cue-based/);
 for(const cmd of ["every-reply","every-reply","status"])assert.match(photoChecks(ctx,cmd),/paid writer/);
 for(const cmd of ["cues","cues","status"])assert.match(photoChecks(ctx,cmd),/Cue-based/);
 detect(ctx,"How are you?","Fine.",planned);
 await ctx.worker.tick();
 assert.deepEqual(ctx.ledger.usage(),{claims:0,text:0,image:0});
}));
for(const [description,decision,images] of [
 ["confirmed event",{...planned,photoEvent:"sent"},1],
 ["decline",{picture:false},0],
 ["missing event",planned,0],
 ["missing flag",{...planned,unprompted:undefined,photoEvent:"requested"},0],
 ["unprompted",{...planned,unprompted:true,photoEvent:"sent"},0],
 ["unknown event",{...planned,photoEvent:"possible"},0]
]){
 test("every-reply check handles "+description+" with a single writer call",()=>fixture("conversation",async ctx=>{
  photoChecks(ctx,"every-reply");
  const sent=detect(ctx,"Could I get a glimpse?","Here it is!",decision);
  await ctx.worker.tick();await ctx.worker.tick();
  assert.match(sent[0],/photoEvent/);
  assert.deepEqual(ctx.ledger.usage(),{claims:1,text:1,image:images});
  assert.equal(ctx.counts.post,images);
 }));
}
test("every-reply checks leave disabled story monitoring off",()=>fixture("game",async ctx=>{
 photoChecks(ctx,"every-reply");ctx.shared.config.story="off";
 detect(ctx,"Send a picture","Of course!",planned);
 await ctx.worker.tick();
 assert.equal(ctx.counts.plan,0);
}));
