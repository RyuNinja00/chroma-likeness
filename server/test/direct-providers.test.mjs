import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {validate,imageRequest,image} from "../providers.mjs";
import {renderComfy} from "../direct-comfy.mjs";
import {companionReport,resolveCompanion} from "../companion.mjs";
const png=Buffer.from([137,80,78,71,13,10,26,10,0]);
const data="data:image/png;base64,"+png.toString("base64");
const settings={textModels:{nanogpt:{writer:"writer"}},nanoKey:"private",imageProvider:"comfyui",
  comfyUrl:"http://wrong",comfyModels:{gen:"studio.safetensors"},comfy:{detail:"on",likeness:0.6}};
const env={CHROMA_COMFY_URL:"http://comfy:8188"};
const scene={prompt:"Standing in the park",ratio:"3:4"},person={name:"Ren",refs:[data]};
const client=readFileSync(new URL("../../extension/Chroma%20Likeness/extension.js",import.meta.url),"utf8");
const native=readFileSync(new URL("../direct-comfy.mjs",import.meta.url),"utf8");
test("the native checkpoint and Klein graph builders match the original client",()=>{
  for(const fn of ["kleinGraph","comfyGraph"]){
    const start=client.indexOf("function "+fn+"(");
    assert.ok(start>0);assert.ok(native.includes(client.slice(start,client.indexOf("\n}",start)+2)));
  }
});
test("only the host can choose the direct ComfyUI origin, never shared storage",()=>{
 for(const url of [undefined,"ftp://comfy","http://x:y@host","http://comfy/a","http://comfy?token=abc"])
   assert.throws(()=>validate(settings,{CHROMA_COMFY_URL:url}),/CHROMA_COMFY_URL/);
 const cfg=validate(settings,env);
 assert.equal(cfg.comfyOrigin,env.CHROMA_COMFY_URL);
 assert.equal(cfg.edit,cfg.gen);
 assert.equal(validate(settings,{...env,CHROMA_SHARED_MEDIA:"1"}).comfyOrigin,undefined);
 assert.doesNotMatch(JSON.stringify(companionReport(settings,resolveCompanion(settings,env),env)),/private|wrong|8188/);
});
function fakeComfy(){
  const requests=[],graphs=[];
  const fetch=async(url,opts)=>{
    assert.ok(url.startsWith("http://comfy:8188/"));assert.equal(opts.redirect,"error");
    assert.equal(new Headers(opts.headers).has("authorization"),false);
    const path=new URL(url).pathname;requests.push(path);
    if(path.startsWith("/object_info/")){
      const node=path.split("/").pop();
      const options={ckpt_name:[["studio.safetensors"]],unet_name:[["klein9b.safetensors"]],
        vae_name:[["flux2-vae.safetensors"]],clip_name:["COMBO",{options:["qwen_3_8b_fp8.safetensors"]}]};
      return Response.json({[node]:{input:{required:options}}});
    }
    if(path==="/upload/image")return Response.json({name:opts.body.get("image").name,type:"input"});
    if(path==="/prompt"){graphs.push(JSON.parse(opts.body).prompt);return Response.json({prompt_id:"task-123"});}
    if(path==="/history/task-123")return Response.json({"task-123":{status:{completed:true},
      outputs:{[graphs[0]["13"]?"13":"9"]:{images:[{filename:"preview.png",type:"temp",subfolder:""}]}}}});
    assert.equal(path,"/view");return new Response(png);
  };
  return {fetch,requests,graphs};
}
async function comfyRun(cfg,cast,adapter){
 const r=await renderComfy(imageRequest(cfg,scene,cast),cfg,cast,adapter.fetch,async()=>{});
 assert.equal(r.blob.type,"image/png");return adapter.graphs[0];
}
test("direct SDXL pair keeps separate face masks, selected likeness and detail pass",async()=>{
 const cfg=validate(settings,env),api=fakeComfy();
 const g=await comfyRun(cfg,[person,{...person,name:"Sky"}],api);
 assert.equal(g[30].inputs.weight,0.6);assert.deepEqual(g[30].inputs.attn_mask,["42",0]);assert.deepEqual(g[31].inputs.attn_mask,["43",0]);
 assert.equal(g[7].class_type,"KSampler");assert.equal(api.graphs.length,1);
 assert.equal(api.requests.filter(x=>x==="/upload/image").length,2);
 const solo=imageRequest(cfg,{...scene,clothing:{data:"private garment"}},person);
 assert.deepEqual(solo.references,[data]);
});
test("direct Klein resolves companion files and uses reference latents",async()=>{
 const cfg=validate({...settings,comfyModels:{gen:"klein9b.safetensors"}},env);
 const g=await comfyRun(cfg,[person],fakeComfy());
 assert.equal(g[2].inputs.clip_name,"qwen_3_8b_fp8.safetensors");
 assert.equal(g[23].class_type,"ReferenceLatent");assert.equal(g[7].inputs.steps,4);
});
test("direct ComfyUI checks pause before upload",async()=>{
 const cfg=validate(settings,env),api=fakeComfy();
 await assert.rejects(comfyRun({...cfg,allowed:async()=>false},[person],api),/cancelled/);

 assert.ok(api.requests.every(p=>p.startsWith("/object_info/")));
});
const ou={...settings,imageProvider:"openuncensored",ouModels:{gen:"pony-realism",edit:"qwen-image-3-edit"},ouKey:"extension"};
const ouEnv={CHROMA_OPENUNCENSORED_KEY:"docker"};
test("direct OpenUncensored uses Docker credentials, original sizes, tags, negatives and inline cost",async()=>{
 const cfg=validate(ou,ouEnv);
 assert.throws(()=>validate(ou,{CHROMA_SHARED_MEDIA:"1"}),/direct/);
 const out=await image(cfg,scene,{refs:[]},async(url,o)=>{
   assert.equal(url,"https://api.openuncensored.com/v1/images/generations");assert.equal(o.redirect,"error");
   assert.equal(o.headers.authorization,"Bearer docker");
   const body=JSON.parse(o.body);assert.equal(body.size,"1024x1536");assert.match(body.prompt,/^score_9/);
   assert.ok(body.negative_prompt);assert.equal(body.n,1);
   return Response.json({data:[{b64_json:png.toString("base64")}],ou:{cost_usd:0.017}});
 });
 assert.equal(out.cost,0.017);assert.equal(out.blob.type,"image/png");
});
test("OU edit preserves the garment and the primary heart within three inputs",async()=>{
 const cfg=validate(ou,{}),p={...scene,prompt:"garden ".repeat(300),clothing:{description:"coat",data:"coat"}};
 await image(cfg,p,{refs:["heart","angle","extra"]},async(url,o)=>{
   assert.match(url,/\/edits$/);const body=JSON.parse(o.body);assert.ok(body.prompt.length<=1500);
   assert.deepEqual(body.images,["heart","angle","coat"]);assert.match(body.prompt,/last image/);
   return Response.json({data:[{url:data}]});
 });
});
test("size retry requires a reservation, rejects external assets and never follows them",async()=>{
 let calls=0;
 const cfg=validate(ou,{}),fetch=async(url,o)=>{
   calls++;const body=JSON.parse(o.body);
   return body.size?new Response("invalid size",{status:400}):Response.json({data:[{url:"https://other.site/path"}]});
 };
 await assert.rejects(image(cfg,scene,{refs:[]},fetch),/400/);assert.equal(calls,1);
 await assert.rejects(image({...cfg,onImageRetry:async p=>p.reason==="default size"},scene,{refs:[]},fetch),/inline/);
 assert.equal(calls,3);
});
test("Runware single-image editors keep the primary and never silently drop a second person",()=>{
 const cfg={imageProvider:"runware",edit:"runware:108@20"};
 assert.deepEqual(imageRequest(cfg,scene,{refs:["heart","extra"]}).references,["heart"]);
 assert.throws(()=>imageRequest(cfg,scene,[person,person]),/multi-reference/);
});

test("a single ComfyUI heart in a pair stays on the correct half",async()=>{
 const cfg=validate(settings,env);
 for(const left of [true,false]){
   const empty={name:"Sky",refs:[]};
   const g=await comfyRun(cfg,left?[person,empty]:[empty,person],fakeComfy());
   assert.deepEqual(g[30].inputs.attn_mask,["42",0]);assert.equal(g[31],undefined);
   assert.equal(g[42].inputs.x,left?0:g[41].inputs.width);
 }
});

test("a three-input editor retains Another and the approved garment before optional angles",()=>{
 const cfg={imageProvider:"venice",edit:"seedream-v5-5-edit"};
 const r=imageRequest(cfg,{prompt:"Continue from the last reference photo: park",followPhoto:true,
    clothing:{description:"coat",data:"coat"}},{refs:["heart","angle","picked"]});
 assert.deepEqual(r.references,["heart","picked","coat"]);
 assert.match(r.prompt,/Continue from reference image 2:/);
});
test("Runware can preserve both hearts with same-provider Edit Plus only by opt-in",()=>{
 const cfg={imageProvider:"runware",edit:"runware:108@20",fallback:"compatible"};
 assert.equal(imageRequest(cfg,scene,person).model,cfg.edit);
 const req=imageRequest(cfg,scene,[person,{name:"Lee",refs:["second"]}]);
 assert.equal(req.model,"runware:108@22");assert.deepEqual(req.references,[data,"second"]);
 assert.throws(()=>imageRequest({...cfg,shared:true},scene,[person,person]),/multi-reference/);
});
test("when IPAdapter is absent, opt-in SDXL can use a written look without uploading a face",async()=>{
 const api=fakeComfy(),fetcher=(url,o)=>url.endsWith("IPAdapterAdvanced")?Response.json({}):api.fetch(url,o);
 const subject={...person,traits:"Red hair and glasses"};
 await assert.rejects(image(validate(settings,env),scene,subject,fetcher),/IPAdapter/);
 const result=await image(validate({...settings,serverEditorFallback:"written"},env),scene,subject,fetcher);
 assert.equal(result.written,true);assert.equal(api.graphs.length,1);
 assert.match(JSON.stringify(api.graphs[0]),/Red hair and glasses/);
 assert.doesNotMatch(JSON.stringify(api.graphs[0]),/IPAdapter|Image 1/);assert.ok(!api.requests.includes("/upload/image"));
});
