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
const engine={queue,storage:{getWithKey:async()=>({provider:"image_generation",baseUrl:"https://api.venice.ai/api/v1",apiKey:"test"})},resolveImageBackend:()=>"venice",normalizeLoopbackUrl:x=>x,imageAdmissionKey:x=>x,withConnectionAdmission:(_,mode,f)=>f()};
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
const src=compile("services/image/image-generation");
const slots=compile("services/image/comfyui-reference-placeholders");
const code=src.slice(src.indexOf("export function resolveLocalBackendHeaders"),src.indexOf("function withLocalBackendHeaders"))+src.slice(src.indexOf("const COMFYUI_OUTPUT_FILE_KEYS"),src.indexOf("function swarmUiHeaders"));
const calls=[];
const stubs={
  createHash,decryptCustomHeaders:x=>x,mergePromptPrefix:(_,x)=>x,mergeNegativePrompt:()=>"",buildComfyUiLoraWorkflowReplacements:()=>({}),decodeReferenceImage:r=>({base64:r.split(",")[1],mimeType:"image/png",ext:"png"}),COMFYUI_PLACEHOLDER_REFERENCE_BASE64:"stub",imageRequestSignal:req=>req.signal,COMFYUI_GEN_TIMEOUT_SECONDS:10,sleepWithAbort:async()=>{},isRecord:x=>!!x&&typeof x==="object",imageResultMetadata:()=>({mimeType:"image/png",ext:"png"}),
  localImageBackendFetch:async(url,init,options)=>{
    const path=new URL(url).pathname;calls.push(path);
    assert.equal(options.headers.Authorization,"Bearer token");assert.equal(options.headers["x-test"],"proxy");
    if(path==="/upload/image")return Response.json({name:"input.png"});
    if(path==="/prompt"){const graph=JSON.parse(init.body).prompt;assert.equal(graph["1"].inputs.text,job.prompt);assert.equal(graph["2"].inputs.image,"input.png");return Response.json({prompt_id:"p"});}
    if(path==="/history/p")return Response.json(calls.length===3?{}:{p:{outputs:{"3":{images:[{filename:"out.png"}]}}}});
    if(path==="/view")return new Response(png,{headers:{"content-type":"image/png"}});
    assert.fail(path);
  }
};
const module=await load("export function factory({"+Object.keys(stubs).join(",")+"}){\n"+
  slots.replaceAll("export ","")+"\n"+code.replaceAll("export ","")+"\nreturn generateComfyUI;}");
const generateComfyUI=module.factory(stubs);
const comfy=mediaRenderer({...engine,resolveImageBackend:()=>"comfyui",storage:{getWithKey:async()=>({provider:"image_generation",baseUrl:"http://comfy:8188",apiKey:"token",comfyuiWorkflow:JSON.stringify({1:{class_type:"CLIPTextEncode",inputs:{text:"%prompt%"}},2:{class_type:"LoadImage",inputs:{image:"%reference_image_name%"}}})})},resolveConnectionImageDefaults:()=>({service:"comfyui",comfyui:{},customHeaders:{"x-test":"proxy"}}),generateImage:(_,url,key,hint,req)=>generateComfyUI(url,req,key)},{CHROMA_COMFY_CONNECTION:"g"});
const result=await comfy({...job,provider:"comfyui",references:["data:image/png;base64,"+png.toString("base64")]},signal);
assert.deepEqual(Buffer.from(await result.blob.arrayBuffer()),png);
assert.deepEqual(calls,["/upload/image","/prompt","/history/p","/history/p","/view"]);
console.log("Upstream generateComfyUI, mock network",calls);
