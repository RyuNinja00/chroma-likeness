import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,writeFile,readFile,readdir,copyFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {setTimeout as sleep} from "node:timers/promises";
import {mediaRenderer,validateWorkflow} from "../marinara-media.mjs";
import {announce,ready,exchange,serveOne,takeResult,expireMedia} from "../media-exchange.mjs";
import {instrument} from "../install-media.mjs";
import {Worker} from "../worker.mjs";
import {Ledger,jobKey} from "../ledger.mjs";
import {PhotoSpool} from "../recovery.mjs";
import {validate,imageRequest} from "../providers.mjs";

const png=Buffer.from([137,80,78,71,13,10,26,10,1]),picture={blob:new Blob([png],{type:"image/png"}),model:"model"};
const id=jobKey("photo"),signal=new AbortController().signal;
const ref="data:image/png;base64,"+png.toString("base64");
const graph=(slots=[])=>JSON.stringify({"1":{class_type:"CLIPTextEncode",inputs:{text:"%prompt%"}},
  ...Object.fromEntries(slots.map((image,i)=>[i+2,{class_type:"LoadImage",inputs:{image}}]))});
const job={provider:"comfyui",references:[],width:768,height:1024,prompt:"A garden in spring"};
async function fixture(fn){
  const dir=await mkdtemp(join(tmpdir(),"shared-media-"));
  try{await announce(dir,["comfyui"]);await fn(dir);}finally{await rm(dir,{recursive:true,force:true});}
}
async function waitPending(dir){
  for(let i=0;i<200;i++){
    if((await readdir(dir)).some(f=>f.endsWith(".pending")))return;
    await sleep(5);
  }
  assert.fail("Missing worker request");
}
test("optional Docker build instruments the connections plugin exactly once",()=>{
  const input="async function connectionsRoutes(app) {const storage = createConnectionsStorage(app.db); resolveConnectionImageDefaults();}";
  const result=instrument(input);
  assert.match(result,/installMedia\(app/);
  assert.throws(()=>instrument(result));
  assert.throws(()=>instrument("unrecognized server"));
});
test("shared media config requires opt-in and omits secrets and browser URLs from exchange",()=>{
  const config={imageProvider:"comfyui",nanoKey:"secret",textModels:{nanogpt:{writer:"writer"}},comfyUrl:"http://untrusted"};
  assert.throws(()=>validate(config,{}));
  const cfg=validate(config,{CHROMA_SHARED_MEDIA:"1"});
  assert.doesNotMatch(JSON.stringify(imageRequest(cfg,job,{refs:[ref]})),/secret|untrusted/);
});
test("Venice edit takes Engine lane then background permit and admission before one submission",async()=>{
  const calls=[];
  const engine={storage:{getWithKey:async()=>({provider:"image_generation",baseUrl:"https://api.venice.ai/api/v1",apiKey:"test"})},
    resolveImageBackend:()=>"venice",normalizeLoopbackUrl:x=>x,imageAdmissionKey:x=>x,
    queue:{mediaProviderLanesEnabled:()=>true,mediaProviderLaneKey:(base,key)=>{assert.equal(key,"test");return base;},
      mediaProviderLaneGapMs:()=>0,runInMediaProviderLane:async args=>{calls.push(args.laneKey);return args.task();},
      runMediaGenerationRequest:async args=>{calls.push(args.priority);assert.equal(args.queue,false);return args.task();}},
    withConnectionAdmission:async(k,mode,task)=>{calls.push(mode.kind);return task();}};
  const render=mediaRenderer(engine,{CHROMA_VENICE_CONNECTION:"p"},async(url,init)=>{
    const body=JSON.parse(init.body);assert.equal(body.safe_mode,false);assert.deepEqual(body.images,[ref]);
    calls.push(url);return new Response(png,{headers:{"content-type":"image/png"}});
  });
  await render({...job,provider:"venice",model:"edit",references:[ref]},signal);
  assert.deepEqual(calls,["https://api.venice.ai/api/v1","background","background","https://api.venice.ai/api/v1/image/multi-edit"]);
  engine.queue.mediaProviderLanesEnabled=()=>false;
  await assert.rejects(render(job,signal),/Enable/);
});
test("ComfyUI uses saved Engine model, headers, credential, graph and abort signal without nesting permits",async()=>{
  const seen=[],defaults={customHeaders:{"x-proxy":"private"}};
  const engine={queue:{mediaProviderLanesEnabled:()=>true},resolveImageBackend:()=>"comfyui",
    resolveConnectionImageDefaults:()=>defaults,storage:{getWithKey:async key=>{
      seen.push(key);return {provider:"image_generation",model:"saved",apiKey:"token",baseUrl:"http://comfy:8188/",
        imageGenerationSource:"comfyui",comfyuiWorkflow:key==="edit"?graph(["%reference_image_name%"]):null};
    }},generateImage:async(source,url,key,hint,opts)=>{
      assert.equal(url,"http://comfy:8188");assert.equal(key,"token");assert.equal(source,"comfyui");
      assert.equal(opts.admissionMode.kind,"background");assert.equal(opts.signal,signal);assert.equal(opts.model,"saved");
      assert.equal(opts.imageDefaults,defaults);assert.equal(opts.prompt,job.prompt);
      if(opts.comfyWorkflow)assert.deepEqual(opts.referenceImages,[ref]);
      return {base64:png.toString("base64"),mimeType:"image/png"};
    }};
  const render=mediaRenderer(engine,{CHROMA_COMFY_CONNECTION:"gen",CHROMA_COMFY_REFERENCE_CONNECTION:"edit"});
  assert.equal((await render(job,signal)).blob.size,png.length);
  await render({...job,references:[ref]},signal);
  assert.deepEqual(seen,["gen","edit"]);
  engine.resolveImageBackend=()=>"openai";
  await assert.rejects(mediaRenderer(engine,{CHROMA_COMFY_CONNECTION:"gen"})(job,signal),/mismatch/);
});
test("ComfyUI rejects UI exports, missing prompts and unsupported or dropped reference slots",()=>{
  for(const raw of ["{","{}",'{"nodes":[]}',graph().replace("%prompt%","hardcoded")])assert.throws(()=>validateWorkflow(raw,0));
  assert.throws(()=>validateWorkflow(null,1));
  assert.throws(()=>validateWorkflow(graph(["%reference_image_name_05%"]),1));
  assert.throws(()=>validateWorkflow(graph(["%reference_image_name%"]),2));
  assert.throws(()=>validateWorkflow(graph(["%reference_image_01%"]),0));
  validateWorkflow(graph(["%reference_image%","%reference_image_name_02%"]),2);
});
test("one shared submission delivers through worker and leaves no image or prompt in exchange",async()=>fixture(async dir=>{
  const ledger=new Ledger(dir);await ledger.init();
  const chat={id:"a",mode:"conversation",characterIds:["p"]};
  const shared={config:{charGallery:"off"},serverRuntime:{enabled:true,revision:"r",protocol:"native-v1",scope:"all"},
    "serverManual/a":{id:"m",kind:"scene",scene:"Park",characterIds:["p"],at:Date.now(),revision:"r"}};
  let delivered=0;
  const api={extension:async()=>({}),storage:async()=>shared,patch:async(e,p)=>Object.assign(shared,p),chats:async()=>[chat],
    chat:async()=>chat,character:async()=>({id:"p"}),upload:async(c,blob)=>{assert.equal(blob.size,png.length);return {id:"g",url:"/g"};},
    deliver:async()=>delivered++};
  const worker=new Worker(api,ledger,{validate:()=>({shared:true,imageProvider:"comfyui"}),profile:()=>({id:"p",refs:[]}),
    plan:async()=>({characterId:"p",prompt:job.prompt}),image:async()=>assert.fail("direct fallback")});
  worker.mediaDir=dir;worker.spool=new PhotoSpool(dir);
  await announce(dir,[]);await worker.tick();assert.equal(ledger.usage().claims,0);
  await announce(dir,["comfyui"]);worker.manualLast=false;
  const run=worker.tick();await waitPending(dir);await serveOne(dir,async()=>picture,signal);await run;
  assert.equal(delivered,1);assert.deepEqual(ledger.usage(),{claims:1,text:1,image:1});
  assert.equal((await readdir(dir)).some(f=>/\.(image|result|pending)$/.test(f)),false);
}));
test("cancel while queued propagates abort to the host and never resubmits",async()=>fixture(async dir=>{
  let active=true;
  const wait=assert.rejects(exchange(dir,id,job,async()=>active,5),e=>e.cancelled);
  await waitPending(dir);
  await serveOne(dir,async(_,s)=>{
    active=false;
    await sleep(1000,null,{signal:s});assert.fail("not aborted");
  },signal,5);
  await wait;await assert.rejects(takeResult(dir,id),/cancelled/);
  await assert.rejects(exchange(dir,id,job,async()=>true),/Already submitted/);
}));
test("interrupted worker recovers result to spool without replay, duplicate claim blocked",async()=>fixture(async dir=>{
  const ledger=new Ledger(dir);await ledger.init();
  await ledger.claim(id,{sharedMedia:true,accountingVersion:1});
  await ledger.mark(id,"generating",{imageSubmittedAt:Date.now()});
  const path=join(dir,id+".pending"),body=JSON.stringify({expires:Date.now()+10000,request:job});
  await writeFile(path,body);await serveOne(dir,async()=>picture,signal);
  await writeFile(path,body);await serveOne(dir,async()=>assert.fail("duplicate"),signal);
  const restored=new Ledger(dir);await restored.init();await restored.recoverInterrupted();
  const w=new Worker({},restored);w.mediaDir=dir;w.spool=new PhotoSpool(dir);
  await w.recoverMedia();const j=restored.state.jobs[id];
  assert.equal(j.status,"needs-review");assert.equal((await w.spool.read(id,j.spool)).size,png.length);
  assert.equal(restored.usage().image,1);
  await expireMedia(dir,Date.now()+90000000);
  assert.equal(await ready(dir,"comfyui"),true);assert.ok(await readFile(ledger.path));
}));
test("expired exchange request cannot contact a backend",async()=>fixture(async dir=>{
  await writeFile(join(dir,id+".pending"),JSON.stringify({expires:Date.now()-1,request:job}));
  await serveOne(dir,async()=>assert.fail("expired"),signal);
  await assert.rejects(takeResult(dir,id),/cancelled/);
}));

class Busy extends Error {}
function comfyEngine(generateImage,workflow=null){
  return {BackgroundConnectionBusyError:Busy,queue:{mediaProviderLanesEnabled:()=>true},
    storage:{getWithKey:async()=>({provider:"image_generation",baseUrl:"http://comfy:8188",comfyuiWorkflow:workflow})},
    resolveImageBackend:()=>"comfyui",resolveConnectionImageDefaults:()=>({}),generateImage};
}
const connection={CHROMA_COMFY_CONNECTION:"gen"};
test("only a real pre-admission refusal can re-enter the queue",async()=>{
  for(const failure of [new Busy(),Object.assign(Error("busy"),{name:"BackgroundConnectionBusyError"}),Error("lost response")]){
    let attempts=0,waits=0;
    const engine=comfyEngine(async(_s,_u,_k,_h,{admissionMode})=>{
      if(++attempts===1)throw new Busy();
      if(failure instanceof Busy)await admissionMode.beforeAttempt();
      throw failure;
    });
    const render=mediaRenderer(engine,connection,undefined,async()=>waits++);
    await assert.rejects(render(job,signal),e=>e===failure);
    assert.equal(attempts,2);assert.equal(waits,1);
  }
});
test("cancellation or disabling queueing during cooldown blocks submission",async()=>{
  for(const disable of [false,true]){
    let attempts=0;
    const stop=new AbortController();
    const engine=comfyEngine(async()=>{attempts++;throw new Busy();});
    const render=mediaRenderer(engine,connection,undefined,async(ms,_,opts)=>{
      assert.equal(opts.signal,stop.signal);
      if(disable)engine.queue.mediaProviderLanesEnabled=()=>false;
      else stop.abort();
    });
    await assert.rejects(render(job,stop.signal),disable?/Enable/:{name:"AbortError"});
    assert.equal(attempts,1);
  }
});
test("ComfyUI slot checks ignore keys and refuse references that Engine would collapse",async()=>{
  const bad=graph().replace('"text":"%prompt%"','"%prompt%":"fixed"');
  assert.throws(()=>validateWorkflow(bad,0),/prompt/);
  assert.throws(()=>validateWorkflow(graph().replace('"text"','"%reference_image%"'),1),/drops/);
  validateWorkflow(graph().replace('"%prompt%"','[{"nested":"portrait %prompt%"}]'),0);
  const engine=comfyEngine(async()=>assert.fail("no submission"),graph(["%reference_image%","%reference_image_02%"]));
  await assert.rejects(mediaRenderer(engine,connection)({...job,references:[ref,ref]},signal),/Duplicate/);
});
test("two monitored chats each get one delivery through shared ComfyUI across cooldown and restart",async()=>fixture(async dir=>{
  const chats=["b","a"].map(id=>({id,mode:"conversation",characterIds:[id]}));
  const shared={config:{charGallery:"off"},serverRuntime:{enabled:true,revision:"r",protocol:"native-v1",scope:"all",enabledAt:Date.now()-60000}};
  const createdAt=new Date(Date.now()-30000).toISOString(),delivered=[],submits=[];
  const api={extension:async()=>({}),storage:async()=>shared,patch:async(_,p)=>Object.assign(shared,p),
    chats:async()=>chats,chat:async id=>chats.find(c=>c.id===id),
    turns:async()=>[{id:"reply",role:"assistant",content:"Here is a photo",createdAt}],
    character:async id=>({id}),upload:async id=>({id,url:"/"+id}),
    deliver:async(chat,reply,person,row)=>delivered.push([chat.id,reply.id,person,row.id])};
  async function start(){
    const ledger=new Ledger(dir);await ledger.init();await ledger.recoverInterrupted();
    const w=new Worker(api,ledger,{validate:()=>({shared:true,imageProvider:"comfyui"}),
      profile:card=>({...card,refs:[ref]}),plan:async(_,turns,[p])=>({characterId:p.id,prompt:"Garden "+p.id}),
      image:async()=>assert.fail("direct fallback")});
    w.mediaDir=dir;w.spool=new PhotoSpool(dir);
    return w;
  }
  let busy=true;
  const engine=comfyEngine(async(_s,_u,_k,_h,req)=>{
    if(busy){busy=false;throw new Busy();}
    await req.admissionMode.beforeAttempt();
    assert.deepEqual(req.referenceImages,[ref]);
    submits.push(req.prompt);
    return {base64:png.toString("base64"),mimeType:"image/png"};
  },graph(["%reference_image_name%"]));
  const render=mediaRenderer(engine,connection,undefined,async()=>{});
  const w=await start();
  for(const chat of chats){
    const run=w.tick();await waitPending(dir);await serveOne(dir,render,signal);await run;
  }
  const restarted=await start();
  await restarted.tick();await restarted.tick();
  assert.deepEqual(restarted.ledger.usage(),{claims:2,text:2,image:2});
  assert.deepEqual(submits,["Garden a","Garden b"]);
  assert.deepEqual(delivered,[["a","reply","a","a"],["b","reply","b","b"]]);
}));


test("the optional Engine image can load its media adapter using only the modules it copies",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"chroma-media-import-"));
 try{
  const dockerfile=await readFile(new URL("../Dockerfile.marinara",import.meta.url),"utf8");
  const files=dockerfile.match(/^COPY (.+) \/app\/packages\/server\/dist\/chroma\//m)[1].split(/\s+/);
  for(const file of files)await copyFile(new URL("../"+file,import.meta.url),join(dir,file));
  const adapter=await import(pathToFileURL(join(dir,"marinara-media.mjs")));
  assert.equal(typeof adapter.installMedia,"function");
 }finally{await rm(dir,{recursive:true,force:true});}
});
