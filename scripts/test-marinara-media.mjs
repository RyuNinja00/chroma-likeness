import {stripTypeScriptTypes} from "node:module";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {mediaRenderer} from "../server/marinara-media.mjs";
import {join} from "node:path";
import {instrument} from "../server/install-media.mjs";
// Optional contract test. Only run against a trusted checkout of Marinara.
// Compile the real queue and ComfyUI adapter with an offline transport.
const root=process.argv[2];
if(!root)throw Error("Pass the path to a trusted Marinara Engine checkout");
function compile(path){
  const source=readFileSync(join(root,"packages/server/src",path+".ts"),"utf8");
  return stripTypeScriptTypes(source,{mode:"transform"});
}
assert.match(instrument(compile("routes/connections.routes")),/installMedia\(app/);
const load=s=>import("data:text/javascript;base64,"+Buffer.from(s).toString("base64"));
const queue=await load(compile("services/image/image-generation-queue").replace(/import .*DEFAULT_MEDIA_GENERATION_CONCURRENCY.*/,"const DEFAULT_MEDIA_GENERATION_CONCURRENCY=2;").replace(/import .*logger.*/,"const logger=console;"));
const admissionSource=compile("services/generation/connection-admission");
const admission=await load("const logger=console;\n"+admissionSource.slice(
  admissionSource.indexOf("const states ="),admissionSource.indexOf("export class ConnectionAdmissionProvider")));
const engine={queue,...admission,storage:{getWithKey:async()=>({provider:"image_generation",baseUrl:"https://api.venice.ai/api/v1",apiKey:"test"})},resolveImageBackend:()=>"venice",normalizeLoopbackUrl:x=>x,imageAdmissionKey:x=>x};
let called=false;
const png=Buffer.from([137,80,78,71,13,10,26,10,1]);
const render=mediaRenderer(engine,{CHROMA_VENICE_CONNECTION:"gen"},async()=>{called=true;return Response.json({images:[png.toString("base64")]});});
const job={prompt:"A garden",model:"model",provider:"venice",width:768,height:1024,references:[]},signal=new AbortController().signal;
const laneKey=queue.mediaProviderLaneKey("https://api.venice.ai/api/v1","test");
let release;
const busy=new Promise(resolve=>{release=resolve;});
const other=queue.runInMediaProviderLane({laneKey,task:()=>busy});
const waiting=render(job,signal);await new Promise(r=>setTimeout(r,20));assert.equal(called,false);
release();await other;await waiting;assert.ok(called);
assert.equal(queue.inspectMediaProviderLanesForTests().activeLanes,0);
console.log("Live upstream queue module serialized a same-account Venice request",queue.inspectMediaProviderLanesForTests());
// Exercise the actual foreground idle window with a virtual clock in this
// isolated process. An unrelated foreground job must be able to take the lane.
const clock=globalThis.Date;
let now=clock.now(),attempts=0,submits=0;
const endpoint="https://api.venice.ai/api/v1";
try{
  globalThis.Date=class extends clock {
    constructor(...args){super(...(args.length?args:[now]));}
    static now(){return now;}
  };
  const foreground=()=>admission.withConnectionAdmission(endpoint,{kind:"foreground"},async()=>{});
  await foreground();
  const paused=mediaRenderer(engine,{CHROMA_VENICE_CONNECTION:"gen"},async()=>{
    submits++;
    assert.ok(now>=initial+admission.BACKGROUND_CONNECTION_IDLE_MS);
    return Response.json({images:[png.toString("base64")]});
  },async delay=>{
    assert.ok(++attempts<10);
    await new Promise(resolve=>setImmediate(resolve)); // Engine clears lane tails asynchronously.
    assert.equal(queue.inspectMediaGenerationConcurrencyForTests().activeGlobalPermits,0);
    assert.equal(queue.inspectMediaProviderLanesForTests().activeLanes,0);
    now+=delay;
    if(attempts===1)await queue.runInMediaProviderLane({laneKey:queue.mediaProviderLaneKey(endpoint,"test"),task:foreground});
  });
  const initial=now;
  await paused(job,signal);
  assert.equal(submits,1);
  assert.ok(attempts>1);
}finally{globalThis.Date=clock;admission.resetConnectionAdmissionForTests();}
const controller=new AbortController();
let unlock;
const blocker=queue.runInMediaProviderLane({laneKey:queue.mediaProviderLaneKey(endpoint,"test"),task:()=>new Promise(r=>{unlock=r;})});
called=false;
const cancelled=render(job,controller.signal);
await new Promise(resolve=>setImmediate(resolve));
controller.abort();
await assert.rejects(cancelled,{name:"AbortError"});
assert.equal(called,false);
unlock();await blocker;
await render(job,signal);
assert.equal(called,true);
console.log("Upstream admission deferred during foreground cooldown, resumed once and released a cancelled waiter");
const src=compile("services/image/image-generation");
const slots=compile("services/image/comfyui-reference-placeholders");
const code=src.slice(src.indexOf("export function resolveLocalBackendHeaders"),src.indexOf("function withLocalBackendHeaders"))+src.slice(src.indexOf("const DEFAULT_COMFYUI_WORKFLOW"),src.indexOf("function swarmUiHeaders"));
const calls=[],uploads=[];
let polls=0,expected=[];
const orchestration=src.slice(src.indexOf("export function imageAdmissionKey"),src.indexOf("\n}",src.indexOf("export async function generateImage("))+2);
assert.match(orchestration,/await settle\(outcome\)/);
const defaults={steps:20,cfgScale:7,sampler:"euler",scheduler:"normal",denoisingStrength:1};
const stubs={
  ...queue,...admission,DEFAULT_COMFYUI_DEFAULTS:defaults,
  resolveImageBackend:()=>"comfyui",normalizeImageUrl:x=>x,imageEditValidationError:()=>null,
  resolveComfyUiImageGenerationTimeoutMs:()=>10000,shouldAllowLocalUrlsForImageConnection:async()=>false,
  runSharedGpuTurn:(_,url,work)=>work(),withImageGenerationDeadline:(request,timeout,work)=>work(request.signal),
  formatGeneratedImageForStorage:x=>x,ToAPIsSubmittedTaskError:class extends Error{},ImageGenerationDeadlineError:class extends Error{},
  createHash,decryptCustomHeaders:x=>x,mergePromptPrefix:(_,x)=>x,mergeNegativePrompt:()=>"",buildComfyUiLoraWorkflowReplacements:()=>({}),decodeReferenceImage:r=>({base64:r.split(",")[1],mimeType:"image/png",ext:"png"}),COMFYUI_PLACEHOLDER_REFERENCE_BASE64:"stub",imageRequestSignal:req=>req.signal,COMFYUI_GEN_TIMEOUT_SECONDS:10,sleepWithAbort:async()=>{},isRecord:x=>!!x&&typeof x==="object",imageResultMetadata:()=>({mimeType:"image/png",ext:"png"}),
  localImageBackendFetch:async(url,init,options)=>{
    const path=new URL(url).pathname;calls.push(path);
    assert.equal(options.headers.Authorization,"Bearer token");assert.equal(options.headers["x-test"],"proxy");
    if(path==="/upload/image"){
      uploads.push(Buffer.from(await init.body.get("image").arrayBuffer()));
      return Response.json({name:"input"+uploads.length+".png"});
    }
    if(path==="/prompt"){const graph=JSON.parse(init.body).prompt;
      if(expected.length){
        assert.equal(graph["1"].inputs.text,job.prompt);
        expected.forEach((_,i)=>assert.equal(graph[i+2].inputs.image,"input"+(i+1)+".png"));
      }else{
        assert.equal(graph["6"].inputs.text,job.prompt);
        assert.equal(graph["4"].inputs.ckpt_name,"test.safetensors");
        assert.equal(graph["5"].inputs.width,job.width);
      }
      return Response.json({prompt_id:"p"});}
    if(path==="/history/p")return Response.json(++polls===1?{}:{p:{outputs:{"3":{images:[{filename:"out.png"}]}}}});
    if(path==="/view")return new Response(png,{headers:{"content-type":"image/png"}});
    assert.fail(path);
  }
};
const module=await load("export function factory({"+Object.keys(stubs).join(",")+"}){\n"+
  [slots,code,orchestration].join("\n").replaceAll("export ","")+"\nreturn generateImage;}");
const graph={1:{class_type:"CLIPTextEncode",inputs:{text:"%prompt%"}}};
for(let i=0;i<4;i++)graph[i+2]={class_type:"LoadImage",inputs:{image:"%reference_image_name_0"+(i+1)+"%"}};
const comfy=mediaRenderer({...engine,resolveImageBackend:()=>"comfyui",
  storage:{getWithKey:async id=>({provider:"image_generation",baseUrl:"http://comfy:8188",apiKey:"token",
    model:"test.safetensors",comfyuiWorkflow:id==="edit"?JSON.stringify(graph):null})},
  resolveConnectionImageDefaults:()=>({service:"comfyui",comfyui:defaults,customHeaders:{"x-test":"proxy"}}),
  generateImage:module.factory(stubs)
},{CHROMA_COMFY_CONNECTION:"g",CHROMA_COMFY_REFERENCE_CONNECTION:"edit"});
for(const count of [0,4]){
  calls.length=0;polls=0;
  expected=Array.from({length:count},(_,i)=>Buffer.concat([png,Buffer.from([i])]));
  const references=expected.map(bytes=>"data:image/png;base64,"+bytes.toString("base64"));
  const result=await comfy({...job,provider:"comfyui",references},signal);
  assert.deepEqual(Buffer.from(await result.blob.arrayBuffer()),png);
  assert.deepEqual(uploads,expected);
  assert.deepEqual(calls,[...expected.map(()=>"/upload/image"),"/prompt","/history/p","/history/p","/view"]);
  assert.equal(queue.inspectMediaGenerationConcurrencyForTests().activeGlobalPermits,0);
  console.log("Upstream generateImage and ComfyUI, mock network",calls);
}
