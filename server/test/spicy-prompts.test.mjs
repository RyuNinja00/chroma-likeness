import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {imageRequest,plan,validate,image} from "../providers.mjs";
import {renderSpicy} from "../spicy-api.mjs";
import {spicyEditPrompt} from "../spicy-prompts.mjs";

const pro="bytedance/seedream-5.0-pro/edit",five="bytedance/seedream-5.5/edit",qwen="alibaba/qwen-image-spicy-edit/edit";
const scene="Replace the jacket with a forest green raincoat.";
const config={imageProvider:"spicyapi",models:{gen:"bytedance/seedream-5.0-pro/text-to-image",edit:pro},
  nanoKey:"writer-key",textModels:{nanogpt:{writer:"test"}},spicyKey:"client-only"};
const worker=edit=>validate({...config,models:{...config.models,edit}},{CHROMA_SPICYAPI_KEY:"server-key"});
const person={name:"Sam",id:"p",traits:"round glasses. Match reference details: eyes: brown",refs:["heart","angle"]};
const source=readFileSync(new URL("../../extension/Chroma%20Likeness/extension.js",import.meta.url),"utf8");
function part(start,end){
  const i=source.indexOf(start),j=source.indexOf(end,i);assert.ok(i>=0&&j>i,start);return source.slice(i,j);
}
test("shipped extension embeds the same tested model rules",()=>{
  execFileSync(process.execPath,[fileURLToPath(new URL("../../scripts/sync-spicy-prompts.mjs",import.meta.url)),"--check"]);
});
function client(){
  const catalog={meta:new Map(),schemas:new Map(),live:new Set([pro,five]),lists:{edit:[[five],[pro]]}};
  const ctx={catalog,config:structuredClone(config),defaultModels:config.models,modelFor:()=>pro,
    imageProvider:()=>"spicyapi",modelMeta:id=>catalog.meta.get(id),modelSchema:async id=>catalog.schemas.get(id),
    negativePrompt:()=>"generic anatomy",takesNegative:()=>false,promptFamily:()=>"seedream",promptFamilyNames:{},
    ageHead:()=>"Adults only.",ageTail:()=>"Adult proportions.",sceneChangeOf:()=>"",followOnRefs:new WeakSet(),
    logStep(){},browserSpendGate:async()=>{},clothesChanged:()=>false,vals:v=>v||[],fitRatio:r=>r,spicyImage:async(prompt,model,ratio,width,height,refs)=>{
      ctx.sent={prompt,model,refs,body:ctx.buildInput(model,catalog.schemas.get(model),{prompt,refs,ratio,width,height})};
      return {blob:new Blob([Uint8Array.of(137,80,78,71)])};
    }};
  runInNewContext(part("// BEGIN shared SpicyAPI prompts","// END shared SpicyAPI prompts")+
    part("function savedModel(","function modelMeta(")+part("const hangingWord =","function negativeFor(")+
    part("function withoutSelfieNote(","// ---------- Model-aware prompting")+
    part("function refCapacity(","function soloPlan(")+part("function buildInput(","// Reference pictures are uploaded")+
    part("async function renderPictureOnce(","// ---------- Scene state"),ctx);
  return ctx;
}
test("explicit Seedream 5.0 Pro survives a newer live listing, unset default still upgrades",()=>{
  const ctx=client();assert.equal(ctx.savedModel(true),pro);
  delete ctx.config.models.edit;assert.equal(ctx.savedModel(true),five);
});
test("SpicyAPI Qwen keeps one source, drops stale outfit and never invents fields when the schema is missing",async()=>{
  const c=client();
  await c.renderPictureOnce(scene,"heart","3:4","key",qwen,"round glasses",null,false,"",{blob:"old",description:"blue coat"},["angle"]);
  assert.deepEqual(Object.keys(c.sent.body),["prompt","image_url"]);
  assert.equal(c.sent.body.image_url,"heart");
  assert.ok(c.sent.prompt.startsWith(scene));
  assert.match(c.sent.prompt,/Preserve identity/);
  assert.doesNotMatch(c.sent.prompt,/Image \d|old|blue coat|anatomy|change the pose/i);
  await assert.rejects(c.renderPictureOnce(scene,"one","1:1","key",qwen,"",{blob:"two"}),/one reference/);
});
test("Qwen uses textual outfit feedback and protects focus, POV and adult anchor under a tighter learned limit",async()=>{
  const c=client();
  c.config.promptLimits={["spicyapi|"+qwen]:{prompt:520}};
  const body="Walk along the pier. "+"Misty morning. ".repeat(100)+"First-person POV at eye level.";
  await c.renderPictureOnce(body,"heart","3:4","key",qwen,"round glasses. Match these details of the reference especially closely: eyes",null,false,"",
    {blob:"garment",description:"blue coat",notes:["brass buttons"]});
  assert.ok(c.sent.prompt.length<=520);
  for(const text of ["Walk along","First-person POV","Match eyes","blue coat","Adults only."])assert.ok(c.sent.prompt.includes(text),c.sent.prompt);
  assert.equal(c.sent.body.prompt,c.sent.prompt);
});
test("Seedream 5.0 Pro maps alternate angles and outfit to the actual upload order",async()=>{
  const c=client();c.catalog.meta.set(pro,{maxInputs:10});
  await c.renderPictureOnce("Reading at a library window.","heart","3:4","key",pro,"",null,false,"",{blob:"garment",notes:["brass buttons"]},["side","back"]);
  assert.deepEqual([...c.sent.body.image_urls],["heart","side","back","garment"]);
  assert.match(c.sent.prompt,/^Image 1 supplies/);
  assert.match(c.sent.prompt,/Image 3 is another angle/);
  assert.match(c.sent.prompt,/Image 4 supplies only the subject's garments/);
  assert.match(c.sent.prompt,/brass buttons/);
  assert.equal(c.sent.body.prompt,c.sent.prompt);
});
test("Seedream 5.5 starts with the result and binds a lone second outfit to its owner",async()=>{
  const c=client();c.catalog.schemas.set(five,{properties:{image_urls:{type:"array",maxItems:3},prompt:{maxLength:620}}});
  const pair={first:"Sam",second:"Lee",blob:"lee",traits:"freckles",outfits:[null,{blob:"coat"}]};
  await c.renderPictureOnce("Sam and Lee meet at a market.","sam","4:3","key",five,"glasses",pair,false,"");
  assert.deepEqual([...c.sent.body.image_urls],["sam","lee","coat"]);
  assert.match(c.sent.prompt,/^Place both.*market/);
  assert.match(c.sent.prompt,/Image 1 supplies Sam's identity. Image 2 supplies Lee's identity. Image 3 supplies only Lee's garments/);
  assert.equal(c.sent.prompt,c.sent.body.prompt);
});
test("follow-on edits retain the moment and oversized inputs fail before a partial prompt is sent",()=>{
  const details={scene:"Turn toward the window.",people:[person],continuing:true};
  for(const model of [pro,five,qwen]){
    const result=spicyEditPrompt({...details,model});assert.match(result,/Continue/);
    assert.throws(()=>spicyEditPrompt({...details,model,limit:30}),/too short/);
  }
});
test("worker uses the extension's SpicyAPI key unless Docker has one; direct mode and a supported model",()=>{
  assert.equal(validate(config,{}).imageKey,"client-only");
  assert.throws(()=>validate({...config,spicyKey:""},{}),/SpicyAPI key/);
  assert.throws(()=>validate(config,{CHROMA_SPICYAPI_KEY:"x",CHROMA_SHARED_MEDIA:"1"}),/direct mode/);
  assert.throws(()=>worker("unknown"),/supported/);
  assert.equal(worker(qwen).imageKey,"server-key");
});
test("worker sends only approved image roles and preserves learned traits on both editors",()=>{
  const p={prompt:"Sam in a park.",ratio:"3:4",guidance:[{index:0,description:"green raincoat",emphasis:["collar"]}],clothing:{data:"coat"}};
  for(const model of [pro,five,qwen]){
    const out=imageRequest(worker(model),p,person);
    assert.deepEqual(out.references,model===qwen?["heart"]:["heart","angle","coat"]);
    assert.match(out.prompt,/green raincoat/);assert.match(out.prompt,/Match eyes: brown/);
    if(model===qwen)assert.doesNotMatch(out.prompt,/Image \d/i);
    else assert.match(out.prompt,/Image 3 supplies only/);
  }
  assert.throws(()=>imageRequest(worker(qwen),p,[person,person]),/compatible/);
  assert.throws(()=>imageRequest(worker(five),p,[person,{refs:[]}]),/compatible/);
  assert.equal(imageRequest(worker(pro),p,{...person,refs:[]}).model,config.models.gen);
});
test("planner receives editor-specific writing guidance only for referenced subjects",async()=>{
  for(const [model,phrase] of [[pro,"Locate the subject"],[five,"Lead with the requested result"],[qwen,"one concise edit"]]){
    for(const refs of [[],["heart"]]){
      let system;
      await plan(worker(model),[],[{...person,refs}],"conversation",null,async(_,o)=>{
        system=JSON.parse(o.body).messages[0].content;
        return Response.json({choices:[{message:{content:'{"picture":false}'}}]});
      });
      assert.equal(system.includes(phrase),!!refs.length);
    }
  }
});
const png=Buffer.from([137,80,78,71,13,10,26,10]),data="data:image/png;base64,"+png.toString("base64");
function mockApi({badTarget=false,fail=false,instant=false}={}){
  const stats={created:[],uploads:0,polls:0};
  const done={taskId:"job_1",state:"succeeded",output:{assets:[{url:"https://cdn.spicyapi.ai/test.png"}]}};
  const ok=data=>Response.json({code:200,data});
  stats.fetch=async(url,opts)=>{
    const u=new URL(url);
    assert.equal(opts.redirect,"error");
    if(u.hostname!=="api.spicyapi.ai"){
      assert.equal(new Headers(opts.headers).has("authorization"),false);
      if(opts.method==="PUT"){stats.uploads++;assert.deepEqual(opts.body,png);return new Response(null);}
      assert.equal(u.hostname,"cdn.spicyapi.ai");return new Response(png);
    }
    assert.equal(opts.headers.authorization,"Bearer server-key");
    if(u.pathname.endsWith("/upload-url"))return ok({fileId:"fil_"+stats.uploads,method:"PUT",
      headers:{"content-type":"image/png"},uploadUrl:badTarget?"http://localhost/x":"https://bucket.r2.cloudflarestorage.com/abc"});
    if(u.pathname.endsWith("/commit"))return ok({uri:"spicy://f/"+u.pathname.split("/").at(-2)});
    if(u.pathname.endsWith("/createTask")){
      stats.created.push({id:opts.headers["Idempotency-Key"],...JSON.parse(opts.body)});
      return instant?ok(done):ok({taskId:"job_1",state:"queued"});
    }
    assert.equal(u.searchParams.get("taskId"),"job_1");
    stats.polls++;
    return ok(fail?{taskId:"job_1",state:"failed"}:stats.polls===1?{...done,output:{assets:[{pending:true}]}}:done);
  };
  return stats;
}
test("native upload, commit, create, pending asset and download preserve model, order and key isolation",async()=>{
  for(const model of [pro,five,qwen]){
    const mock=mockApi(),cfg=worker(model);
    const req=imageRequest(cfg,{prompt:scene,ratio:"3:4"},{...person,refs:[data,data]});
    const result=await renderSpicy(req,cfg.imageKey,mock.fetch,{id:"chroma-job",wait:async()=>{}});
    assert.equal(result.blob.type,"image/png");assert.equal(mock.polls,2);
    assert.equal(mock.created.length,1);
    const [job]=mock.created;assert.equal(job.id,"chroma-job");assert.equal(job.model,model);
    assert.deepEqual(job.input,model===qwen?{prompt:req.prompt,image_url:"spicy://f/fil_0"}:
      {prompt:req.prompt,image_urls:["spicy://f/fil_0","spicy://f/fil_1"],aspect_ratio:"3:4"});
  }
});
test("worker image entry point uses stable job id and never resubmits a failure",async()=>{
  const mock=mockApi({instant:true});
  await image({...worker(five),jobId:"stable"},{prompt:scene},{...person,refs:[data]},mock.fetch);
  assert.equal(mock.created[0].id,"stable");
  const failed=mockApi({fail:true});
  await assert.rejects(renderSpicy({model:pro,prompt:scene,references:[data]},"server-key",failed.fetch,{wait:async()=>{}}),/did not complete/);
  assert.equal(failed.created.length,1);
});
test("unsafe ticket or cancellation after staging cannot trigger creation",async()=>{
  const req={model:qwen,prompt:scene,references:[data]};
  const bad=mockApi({badTarget:true});
  await assert.rejects(renderSpicy(req,"server-key",bad.fetch),/media location/);
  assert.equal(bad.uploads,0);assert.equal(bad.created.length,0);
  const cancelled=mockApi();
  await assert.rejects(renderSpicy(req,"server-key",cancelled.fetch,{allowed:async()=>!cancelled.uploads}),/cancelled/);
  assert.equal(cancelled.created.length,0);
});
test("a direct clothing replacement does not reattach the old saved coat or its description",async()=>{
  const cfg=worker(pro);
  const subject={...person,closet:[{key:"o1",outfit:"old brown coat"}]};
  const p=await plan(cfg,[],[subject],"conversation",null,async()=>Response.json({choices:[
    {message:{content:JSON.stringify({picture:true,characterId:"p",prompt:"Sam wears a green raincoat."})}}
  ]}),{outfits:{p:"old brown coat"},outfitKeys:{p:"o1"}},true,{scene,characterIds:["p"]});
  assert.equal(p.changeOutfit,true);
  const req=imageRequest(cfg,{...p,clothing:{data:"garment",description:"old brown coat"}},subject);
  assert.deepEqual(req.references,person.refs);
  assert.doesNotMatch(req.prompt,/brown coat/);
  const c=client();c.catalog.meta.set(pro,{maxInputs:10});
  await c.renderPictureOnce(scene,"heart","3:4","key",pro,"",null,false,"",{blob:"old",description:"old brown coat"});
  assert.deepEqual([...c.sent.refs],["heart"]);assert.doesNotMatch(c.sent.prompt,/brown coat/);
});
test("two Seedream subjects keep separate feedback and clothing on long scenes",()=>{
  const result=spicyEditPrompt({model:five,scene:"Sam on the left, Lee on the right. "+"Cloudy sky. ".repeat(120),
    people:[{name:"Sam",focus:["eyes"]},{name:"Lee",focus:["hair"]}],
    garments:[{index:0,photo:true},{index:1,photo:true}],limit:780});
  for(const text of ["Sam on the left","Image 3 supplies only Sam's","Image 4 supplies only Lee's","Sam — Match eyes","Lee — Match hair"])assert.ok(result.includes(text),result);
  assert.ok(result.length<=780);
});
test("raw manual prompt goes through without model wording or invented reference slots",async()=>{
  const c=client();
  await c.renderPictureOnce("Adjust lighting.","heart","3:4","key",qwen,"glasses",null,true,"",null,["side"]);
  assert.equal(c.sent.prompt,"Adjust lighting.");assert.equal(c.sent.body.image_url,"heart");
});

test("a local lighting edit keeps the approved coat even when the writer paraphrases the instruction",async()=>{
  const {spicyWardrobeChange}=await import("../spicy-prompts.mjs");
  for(const scene of ["Change the lighting and keep the brown coat.","A person in a dress.","Do not replace her coat.","Wear the same jacket."])
    assert.equal(spicyWardrobeChange(scene),false,scene);
  for(const scene of ["Have Sam swap the jacket for a blazer.","At the park. Replace the scarf.","Wear a green raincoat."])
    assert.equal(spicyWardrobeChange(scene),true,scene);
  const cfg=worker(pro);
  const p=await plan(cfg,[],[person],"conversation",null,async()=>Response.json({choices:[
    {message:{content:JSON.stringify({picture:true,characterId:"p",prompt:"Soft light from the left."})}}
  ]}),{},true,{scene:"Change the light. Keep the coat.",characterIds:["p"]});
  const out=imageRequest(cfg,{...p,clothing:{data:"coat",description:"blue coat"}},person);
  assert.deepEqual(out.references,["heart","angle","coat"]);
  assert.match(out.prompt,/Preserve all other details of Image 1/);
});

// Longer, more concrete image-to-image prompts: look and anatomy lines, budgets from the
// model makers' guidance, and FLUX.2 Pro on SpicyAPI.
const flux="black-forest-labs/flux-2-pro/edit";
const detailed="Sam sits sideways on a window seat, left shoulder to the camera, right hand on her knee and left hand holding a mug at chest height. Waist-up, eye level, 50mm; warm light from the window on the left. Cream wool sweater, blue jeans.";
test("Seedream and FLUX.2 edits carry a look line and anatomy limits; Qwen stays bare",async()=>{
  const {spicyEditPrompt,spicyQuality}=await import("../spicy-prompts.mjs");
  for(const model of [pro,five,flux]){
    const p=spicyEditPrompt({model,scene:detailed,people:[{name:"Sam",traits:""}],anchor:"All people shown are adults."});
    assert.match(p,/natural skin texture with visible pores/);
    assert.match(p,/exactly one person with one head, two arms, two legs and five (?:separate )?fingers/);
    assert.ok(p.indexOf("Sam sits")<p.indexOf("Photorealistic"),"the change comes before the look");
    assert.ok(p.indexOf("Keep the same face")<p.indexOf("anatomy"),"limits come after the keep list");
    assert.ok(p.trim().endsWith("All people shown are adults."),"the adult anchor stays last");
    assert.doesNotMatch(p,/eye-level natural perspective/,"the scene's own camera wins");
  }
  const fluxLimits=spicyQuality("flux").limits,seedLimits=spicyQuality("five").limits;
  assert.doesNotMatch(fluxLimits,/\b(?:no|not|never|without|leave out)\b/i,"FLUX.2 has no negative prompt: positive wording only");
  assert.match(seedLimits,/Leave out text, captions, watermarks/);
  assert.match(spicyQuality("five",2).limits,/exactly two people, each with/);
  const q=spicyEditPrompt({model:qwen,scene:"Replace the jacket with a green raincoat.",people:[{traits:""}]});
  assert.doesNotMatch(q,/anatomy|pores/);
});
test("overlong scenes are shortened to the makers' recommended length, keeping roles, limits and anchor",async()=>{
  const {spicyEditPrompt,spicyEditProfile}=await import("../spicy-prompts.mjs");
  const long=detailed+" "+"The room has a bookshelf, a lamp and a rug. ".repeat(150);
  for(const model of [pro,five,flux]){
    const spec=spicyEditProfile(model);
    const p=spicyEditPrompt({model,scene:long,people:[{name:"Sam",traits:""}],angles:1,anchor:"All people shown are adults."});
    assert.ok(p.length<=spec.budget,model+" "+p.length+" > "+spec.budget);
    assert.match(p,/Image 2 is another angle/);assert.match(p,/Correct anatomy|correct anatomy/);assert.match(p,/All people shown are adults\.$/);
    assert.ok(p.includes("left hand holding a mug"),"the start of the scene survives");
  }
  assert.equal(spicyEditProfile(pro).budget,3300);assert.equal(spicyEditProfile(flux).refs,3);
  // A tight learned limit drops the look line before the limits, never the change or the roles.
  const tight=spicyEditPrompt({model:five,scene:detailed,people:[{name:"Sam",traits:""}],angles:1,anchor:"Adults.",limit:700});
  assert.ok(tight.length<=700);assert.doesNotMatch(tight,/visible pores/);assert.match(tight,/Image 1 supplies/);assert.match(tight,/Sam sits/);
});
test("the worker accepts FLUX.2 Pro and asks the writer for longer, concrete scenes",async()=>{
  const cfg=validate({...config,models:{gen:"black-forest-labs/flux-2-pro/text-to-image",edit:flux}},{CHROMA_SPICYAPI_KEY:"k"});
  assert.equal(cfg.edit,flux);
  const r=imageRequest(cfg,{prompt:"All people shown are adults. "+detailed,ratio:"3:4"},{...person,refs:["data:image/png;base64,AA","data:image/png;base64,AB","data:image/png;base64,AC","data:image/png;base64,AD"]});
  assert.ok(r.references.length<=3,"FLUX.2 Pro on SpicyAPI takes three images");assert.match(r.prompt,/five separate fingers/);
  let body;
  const fetcher=async(_u,o)=>{body=JSON.parse(o.body);return Response.json({choices:[{message:{content:JSON.stringify({picture:true,characterId:"p",prompt:"x".repeat(1550)})}}]});};
  const people=[{id:"p",name:"Sam",refs:["data:image/png;base64,AA"]}];
  const planned=await plan({...cfg,provider:"nanogpt",textKey:"t",writer:"w"},[{role:"user",content:"send a photo"}],people,"conversation",null,fetcher,{},true,{scene:"x",characterIds:["p"]});
  assert.equal(planned.prompt.length>1550,true,"a 1,550-character scene is accepted for this editor");
  assert.match(body.messages[0].content,/up to 1200 characters/);assert.match(body.messages[0].content,/where each hand is and what it touches/);
  await assert.rejects(plan({provider:"nanogpt",textKey:"t",writer:"w",imageProvider:"venice"},[{role:"user",content:"hi"}],[{id:"p",name:"Sam"}],"conversation",null,fetcher,{},true,{scene:"x",characterIds:["p"]}),/Invalid photo plan/);
});
test("Seedream and FLUX.2 pictures from text get the look and limits; Z-Image does not",()=>{
  const seed=validate({...config,models:{gen:"bytedance/seedream-5.5/text-to-image",edit:five}},{CHROMA_SPICYAPI_KEY:"k"});
  const t2i=imageRequest(seed,{prompt:"All people shown are adults. Sam on a beach.",ratio:"1:1"},{...person,refs:[]});
  assert.match(t2i.prompt,/^All people shown are adults\. Sam on a beach\. .*visible pores.*Leave out text/);
  const z=validate({...config,models:{gen:"alibaba/z-image-spicy-pro/text-to-image",edit:five}},{CHROMA_SPICYAPI_KEY:"k"});
  assert.doesNotMatch(imageRequest(z,{prompt:"Sam on a beach.",ratio:"1:1"},{...person,refs:[]}).prompt,/pores|Leave out/);
});
test("a failed FLUX.2 Pro task falls back once to Seedream 5.5; cancellations and timeouts do not",async()=>{
  const {fluxFallback}=await import("../providers.mjs");
  const cfg=validate({...config,models:{gen:"black-forest-labs/flux-2-pro/text-to-image",edit:flux}},{CHROMA_SPICYAPI_KEY:"k"});
  const cast={...person,refs:["data:image/png;base64,AA"]},p={prompt:"All people shown are adults. "+detailed,ratio:"3:4"};
  const req=imageRequest(cfg,p,cast);
  const failed=Object.assign(Error("SpicyAPI task did not complete (failed, CONTENT_POLICY)"),{taskFailed:true});
  const plan=fluxFallback(cfg,p,cast,req,failed);
  assert.equal(plan.request.model,five);assert.match(plan.request.prompt,/Leave out text/,"the retry uses Seedream's own wording");
  assert.ok(fluxFallback(cfg,p,cast,req,Object.assign(Error("SpicyAPI HTTP 422"),{status:422,submission:true})),"a refused submission falls back");
  assert.equal(fluxFallback(cfg,p,cast,req,Object.assign(Error("x"),{cancelled:true})),null);
  assert.equal(fluxFallback(cfg,p,cast,req,Error("SpicyAPI timed out")),null);
  const seed=validate({...config,models:{...config.models,edit:five}},{CHROMA_SPICYAPI_KEY:"k"});
  assert.equal(fluxFallback(seed,p,cast,imageRequest(seed,p,cast),failed),null,"only FLUX.2 falls back");
});
test("0.9.1: FLUX.2 falls back only on a refusal, never on a bad key, no balance, a rate limit or a failed download",async()=>{
  const {fluxFallback}=await import("../providers.mjs");
  const cfg=validate({...config,models:{gen:"black-forest-labs/flux-2-pro/text-to-image",edit:flux}},{CHROMA_SPICYAPI_KEY:"k"});
  const cast={...person,refs:["data:image/png;base64,AA"]},p={prompt:"All people shown are adults. "+detailed,ratio:"3:4"};
  const req=imageRequest(cfg,p,cast);
  for(const status of [401,402,403,429,500,503])
    assert.equal(fluxFallback(cfg,p,cast,req,Object.assign(Error("SpicyAPI HTTP "+status),{status,submission:true})),null,"HTTP "+status);
  assert.equal(fluxFallback(cfg,p,cast,req,Object.assign(Error("SpicyAPI HTTP 400"),{status:400,afterRender:true})),null,"the first picture was already paid for");
  assert.equal(fluxFallback(cfg,p,cast,req,Error("SpicyAPI rejected request")),null);
  assert.equal(fluxFallback(cfg,p,cast,req,Error("SpicyAPI task did not complete")),null,"an untagged error (0.9.0 retried every failure)");
});
test("0.9.1: a failed task keeps SpicyAPI's state and code; a failed download is marked as after the render",async()=>{
  const failing={...mockApi({fail:true})};
  const inner=failing.fetch;
  failing.fetch=async(url,opts)=>{const r=await inner(url,opts);
    if(new URL(url).pathname.endsWith("/recordInfo"))return Response.json({code:200,data:{taskId:"job_1",state:"failed",errorCode:"CONTENT_POLICY",errorMessage:"flagged by moderation"}});
    return r;};
  const e=await renderSpicy({model:pro,prompt:scene,references:[data]},"server-key",failing.fetch,{wait:async()=>{}}).catch(x=>x);
  assert.match(e.message,/did not complete \(failed, CONTENT_POLICY\)/);assert.equal(e.taskFailed,true);assert.equal(e.detail,"flagged by moderation");
  const download=mockApi({instant:true}),plain=download.fetch;
  download.fetch=async(url,opts)=>new URL(url).hostname==="cdn.spicyapi.ai"?new Response("no",{status:403}):plain(url,opts);
  const d=await renderSpicy({model:pro,prompt:scene,references:[data]},"server-key",download.fetch,{wait:async()=>{}}).catch(x=>x);
  assert.equal(d.status,403);assert.equal(d.afterRender,true);assert.ok(!d.submission);
});
test("0.9.1: the picked photo for Another is labelled as the photo to continue, not as another angle",()=>{
  const cfg=worker(five);
  const out=imageRequest(cfg,{prompt:"All people shown are adults. "+scene,ratio:"3:4",followPhoto:true},{...person,refs:["heart","angle","picked"]});
  assert.deepEqual(out.references,["heart","angle","picked"]);
  assert.match(out.prompt,/Image 2 is another angle/);
  assert.match(out.prompt,/Image 3 is the previous photo: continue its place, light and outfit/);
  assert.doesNotMatch(imageRequest(cfg,{prompt:scene,ratio:"3:4"},{...person,refs:["heart","angle"]}).prompt,/previous photo/);
});
test("the extension builds the same FLUX.2 Pro edit prompt and sizes the writer's scene from the profile",async()=>{
  const c=client();
  c.catalog.live.add(flux);c.catalog.meta.set(flux,{edit:true});
  await c.renderPictureOnce(detailed,"heart","3:4","key",flux,"round glasses",null,false,"",null,["a2","a3","a4"]);
  assert.ok(c.sent.refs.length<=3,"never more than FLUX.2 Pro's three images");
  assert.match(c.sent.prompt,/five separate fingers/);assert.match(c.sent.prompt,/natural skin texture/);
  assert.match(source,/const styleMax = editor \? editor\.scene/);
  assert.match(source,/editor\?\.budget/);
});

const repaint="alibaba/z-image-turbo-lora/edit";
const hearted={...person,refs:[data]},pair=[hearted,{id:"other",name:"Ren",traits:"short hair",refs:[data]}];
const schema=(many=false)=>({properties:{prompt:{type:"string"},...(many?{image_urls:{type:"array",maxItems:3}}:
  {image_url:{type:"string"},denoising_strength:{type:"number",minimum:0.52,maximum:0.64}})}});
function catalogApi(lookup){
  const api=mockApi({instant:true}),original=api.fetch;
  api.queries=[];
  api.fetch=async(url,o)=>{
    if(!url.includes("/models/"))return original(url,o);
    assert.equal(o.method,"GET");assert.equal(o.redirect,"error");assert.equal(o.body,undefined);
    assert.equal(o.headers.authorization,"Bearer server-key");assert.match(url,/\?includeSchema=1$/);
    const id=url.split("/models/")[1].split("?")[0];api.queries.push(id);
    const spec=lookup(id);
    return typeof spec==="number"?new Response(null,{status:spec}):Response.json({data:{inputSchema:spec}});
  };
  return api;
}
test("both repaint editors use a single primary, the live strength range and no unapproved fields",async()=>{
 for(const model of [repaint,"alibaba/z-image-base-lora/edit"])for(const [change,value] of [["small",0.52],[undefined,0.6],["big",0.64]]){
   const api=catalogApi(()=>schema());
   const r=await image({...worker(model),bigHandoff:"off"},{prompt:"Standing in a field",change},
     {...person,refs:[data,data]},api.fetch);
   assert.equal(r.model,model);assert.equal(api.uploads,1);assert.equal(api.created.length,1);
   const input=api.created[0].input;
   assert.equal(input.image_url,"spicy://f/fil_0");assert.equal(input.denoising_strength,value);
   assert.match(input.prompt,/round glasses/);assert.deepEqual(r.usedAngles,[]);
 }
});
test("repaint change classification survives planning each shot and follows the saved handoff order",async()=>{
 const cfg=worker(repaint);
 const planSet=await plan(cfg,[],[hearted],"conversation",null,async(_,o)=>{
   assert.match(JSON.parse(o.body).messages[0].content,/whole finished photo/);
   return Response.json({choices:[{message:{content:JSON.stringify({picture:true,shots:["small","big"].map(change=>
     ({characterId:"p",prompt:"Standing near a tree",change}))})}}]});
 },{},true,null,{set:{count:2}});
 assert.deepEqual(planSet.shots.map(p=>p.change),["small","big"]);
 for(const [pref,expected] of [["auto",five],["qwen",qwen]]){
   const api=catalogApi(id=>schema(id!==qwen));
   const r=await image({...cfg,bigHandoff:pref},planSet.shots[1],hearted,api.fetch);
   assert.deepEqual(api.queries,[expected]);assert.equal(r.model,expected);assert.equal(r.recovered,"compatible editor");
   assert.equal(api.created.length,1);
 }
 const unavailable=catalogApi(id=>id===repaint?schema():404);
 assert.equal((await image(cfg,planSet.shots[1],hearted,unavailable.fetch)).model,repaint);
 assert.deepEqual(unavailable.queries,[five,pro,qwen,repaint]);assert.equal(unavailable.created.length,1);
});
test("one-input pair upgrade checks capacity before either heart leaves Docker and submits once",async()=>{
 const cfg={...worker(qwen),fallback:"compatible"};
 const api=catalogApi(id=>id===five?schema(false):schema(true));
 const p=await plan(cfg,[],pair,"conversation",null,async(_,o)=>{
   assert.doesNotMatch(JSON.parse(o.body).messages[0].content,/Decline a two-person/);
   return Response.json({choices:[{message:{content:JSON.stringify({picture:true,characterId:"p",characterIds:["p","other"],prompt:"Sam and Ren in a garden"})}}]});
 });
 const r=await image(cfg,p,pair,api.fetch);
 assert.equal(r.model,pro);assert.deepEqual(api.queries,[five,pro]);assert.equal(api.created.length,1);
 assert.deepEqual(api.created[0].input.image_urls,["spicy://f/fil_0","spicy://f/fil_1"]);
 assert.equal(api.uploads,2);
});
test("unusable schemas, authorization failures and cancellation never upload or bill a pair",async()=>{
 for(const code of [401,403,404,429,500,schema(false)]){
   const api=catalogApi(()=>code);
   await assert.rejects(image({...worker(qwen),fallback:"compatible"},{prompt:"In a park"},pair,api.fetch));
   assert.equal(api.uploads,0);assert.equal(api.created.length,0);assert.equal(api.queries.length,[401,403,429,500].includes(code)?1:2);
 }
 const api=catalogApi(()=>schema());
 await assert.rejects(image({...worker(repaint),allowed:async()=>false},{change:"big",prompt:"Landscape"},hearted,api.fetch),/cancelled/);
 assert.deepEqual(api.queries,[]);assert.equal(api.uploads,0);
});
test("mixed-heart pairs use written looks only by choice, without images, private links or swapped identities",async()=>{
 const api=mockApi({instant:true}),mixed=[{...pair[0],refs:[]},pair[1]],cfg={...worker(qwen),fallback:"written"};
 const p={prompt:"At the cafe",clothing:{data:"private"}};
 const r=await image(cfg,p,mixed,api.fetch);
 assert.equal(r.written,true);assert.equal(api.uploads,0);assert.equal(api.created.length,1);
 assert.equal(r.model,cfg.gen);assert.match(api.created[0].input.prompt,/Sam — round glasses.*Ren — short hair/);
 assert.doesNotMatch(JSON.stringify(api.created),/private|base64|image_url/);
 for(const traits of ["","teenager","https://example.test/photo.jpg"]){
   await assert.rejects(image(cfg,p,[mixed[0],{...mixed[1],traits}],api.fetch),/written appearance/);
 }
 assert.equal(api.created.length,1);
});
test("live HTTP prompt length response supplies only a number, once, behind the retry gate",async()=>{
 const api=mockApi({instant:true}),reservations=[];
 let attempted=0;
 const f=async(url,o)=>url.endsWith("/createTask")&&attempted++===0?
   new Response("private scene prompt maximum 500 characters",{status:422}):api.fetch(url,o);
 const p={prompt:"An adult in a garden. ".repeat(40)};
 const r=await image({...worker(pro),onImageRetry:async plan=>{reservations.push(plan);return true;}},p,hearted,f);
 assert.equal(r.recovered,"prompt length");assert.equal(attempted,2);assert.equal(reservations.length,1);
 assert.equal(reservations[0].limit,500);assert.ok(api.created[0].input.prompt.length<=500);
 assert.doesNotMatch(JSON.stringify(reservations),/private scene/);
});
test("live limits keep the selected Seedream model, approved outfit and main heart, rebuilding reference numbers",async()=>{
 const api=catalogApi(()=>({properties:{prompt:{type:"string",maxLength:650},
   image_urls:{type:"array",maxItems:2},aspect_ratio:{type:"string",enum:["2:3","1:1"]}}}));
 const r=await image({...worker(pro),live:true},{prompt:"Standing in the garden. ".repeat(40),ratio:"3:4",
   clothing:{data,description:"green coat"}},{...person,refs:[data,data,data]},api.fetch);
 assert.equal(r.model,pro);assert.deepEqual(api.queries,[pro]);assert.equal(api.uploads,2);assert.equal(api.created.length,1);
 const input=api.created[0].input;
 assert.equal(input.aspect_ratio,"2:3");assert.ok(input.prompt.length<=650);
 assert.match(input.prompt,/Image 2 supplies only/);assert.doesNotMatch(input.prompt,/Image 3/);
});
test("additional SpicyAPI IDs require live mode, a compatible schema and an exact model role",async()=>{
 const models={edit:"example/portrait-v1/edit",gen:"example/studio/text-to-image"};
 assert.throws(()=>validate({...config,models},{}),/supported/);
 for(const edit of ["example/m/image-to-video","../edit","example/bad?x/edit","https://example.org/edit"])
   assert.throws(()=>validate({...config,serverModelChecks:"live",models:{...models,edit}},{}),/supported/);
 const cfg=validate({...config,serverModelChecks:"live",models},{CHROMA_SPICYAPI_KEY:"server-key"});
 const api=catalogApi(id=>({properties:{prompt:{type:"string"},...(id===models.edit?{input_image_url:{type:"string"}}:{})}}));
 await image(cfg,{prompt:"A garden"},hearted,api.fetch);
 await image(cfg,{prompt:"A garden"},{refs:[]},api.fetch);
 assert.deepEqual(api.queries,[models.edit,models.gen]);assert.equal(api.created[0].input.input_image_url,"spicy://f/fil_0");
 assert.deepEqual(api.created.map(x=>x.model),[models.edit,models.gen]);assert.equal(api.uploads,1);
 const bad=catalogApi(()=>({...schema(true),required:["unknown_setting"]}));
 await assert.rejects(image(cfg,{prompt:"A park"},hearted,bad.fetch),/required/);
 assert.equal(bad.uploads,0);assert.equal(bad.created.length,0);
});
test("a live pair limit can use an opted-in compatible alternate before any upload",async()=>{
 const api=catalogApi(id=>id===pro?schema(false):schema(true));
 const r=await image({...worker(pro),live:true,fallback:"compatible"},{prompt:"Sam and Ren at the lake."},pair,api.fetch);
 assert.deepEqual(api.queries,[pro,five]);assert.equal(r.model,five);
 assert.equal(api.uploads,2);assert.equal(api.created.length,1);
});
