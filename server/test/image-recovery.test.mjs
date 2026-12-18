// Main's picture recovery on the worker: a shorter prompt after a length error, the
// uncensored model after a refusal, the custom negative prompt, each retry counted.
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {image,validate,lengthLimitFrom,defaultNegative} from "../providers.mjs";
import {Ledger} from "../ledger.mjs";
import {Worker} from "../worker.mjs";

const png=()=>new Response(Uint8Array.of(137,80,78,71,13,10,26,10,0,0),{headers:{"content-type":"image/png"}});
const genOk=()=>Response.json({images:[Buffer.from(Uint8Array.of(137,80,78,71,13,10,26,10,0,0)).toString("base64")]});
const base={imageProvider:"venice",imageKey:"k",gen:"z-image-turbo",edit:"seedream-v5-5-edit",negative:defaultNegative};
const solo={id:"p",name:"Pat",refs:[]};

test("a length error is retried once with a prompt that fits, and the limit is learned",async()=>{
  const bodies=[];let plan;
  const fetcher=async(_u,o)=>{const b=JSON.parse(o.body);bodies.push(b);
    return bodies.length===1?new Response(JSON.stringify({error:"Prompt must contain at most 1500 characters"}),{status:400}):genOk();};
  const r=await image({...base,onImageRetry:async x=>{plan=x;return true;}},{prompt:"word ".repeat(500),ratio:"1:1"},solo,fetcher);
  assert.equal(bodies.length,2);assert.ok(bodies[1].prompt.length<=1500);assert.equal(r.recovered,"prompt length");
  assert.equal(plan.limit,1500);assert.equal(plan.model,"z-image-turbo");
  const again=[];
  await image({...base,promptLimits:{"venice|z-image-turbo":1500}},{prompt:"word ".repeat(500),ratio:"1:1"},solo,async(_u,o)=>{again.push(JSON.parse(o.body));return genOk();});
  assert.equal(again.length,1);assert.ok(again[0].prompt.length<=1500,"the learned limit applies before the first try");
});

test("a refused edit is retried once on Qwen Edit Uncensored",async()=>{
  const calls=[];
  const fetcher=async(url,o)=>{const b=JSON.parse(o.body);calls.push(b.modelId||b.model);
    return calls.length===1?new Response(png().body,{headers:{"content-type":"image/png","x-venice-is-content-violation":"true"}}):png();};
  const r=await image({...base,onImageRetry:async()=>true},{prompt:"Pat on a beach",ratio:"3:4"},{...solo,refs:["data:image/png;base64,iVBORw=="]},fetcher);
  assert.deepEqual(calls,["seedream-v5-5-edit","qwen-edit-uncensored"]);assert.equal(r.recovered,"refusal");
});

test("a refused retry or an unreserved retry throws the original error after one call",async()=>{
  let n=0;
  const fetcher=async()=>{n++;return new Response("blocked by content policy",{status:400});};
  await assert.rejects(image({...base,onImageRetry:async()=>false},{prompt:"x",ratio:"1:1"},solo,fetcher),/HTTP 400/);
  assert.equal(n,1);
  n=0;await assert.rejects(image({...base,gen:"lustify-v8",onImageRetry:async()=>true},{prompt:"x",ratio:"1:1"},solo,fetcher));
  assert.equal(n,1,"no fallback from the fallback model itself");
});

test("the custom negative prompt reaches Venice models that take one",async()=>{
  const bodies=[];const fetcher=async(_u,o)=>{bodies.push(JSON.parse(o.body));return genOk();};
  await image({...base,gen:"lustify-v8",negative:"blurry, text"},{prompt:"x",ratio:"1:1"},solo,fetcher);
  await image({...base,negative:"blurry, text"},{prompt:"x",ratio:"1:1"},solo,fetcher);
  assert.equal(bodies[0].negative_prompt,"blurry, text");assert.equal(bodies[1].negative_prompt,undefined);
  const cfg=validate({textProvider:"venice",veniceKey:"v",imageProvider:"venice",textModels:{venice:{writer:"w"}},veniceModels:{gen:"lustify-v8"}},{});
  assert.equal(cfg.negative,defaultNegative);
  assert.equal(validate({textProvider:"venice",veniceKey:"v",imageProvider:"venice",textModels:{venice:{writer:"w"}},veniceModels:{gen:"g"},negative:""},{}).negative,"");
  assert.equal(lengthLimitFrom("String must contain at most 1500 character(s)"),1500);
  assert.equal(lengthLimitFrom("Unauthorized"),0);
});

test("the worker counts a recovery retry and refuses it when the image allowance is spent",async()=>{
  for(const [limit,calls,used] of [[1,1,1],[5,2,2]]){
    const dir=await mkdtemp(join(tmpdir(),"chroma-recovery-"));
    try{
      const ledger=new Ledger(dir);await ledger.init();
      const chat={id:"a",mode:"conversation",characterIds:["p"]};
      const shared={config:{charGallery:"off"},serverRuntime:{enabled:true,protocol:"native-v1",scope:"all",enabledAt:Date.now()-60000,revision:"r"},
        "serverManual/a":{id:"q",kind:"scene",scene:"Pat on a beach",characterIds:["p"],revision:"r",at:Date.now()}};
      let n=0;
      const fetcher=async()=>{n++;return n===1?new Response(png().body,{headers:{"content-type":"image/png","x-venice-is-blurred":"true"}}):genOk();};
      const api={extension:async()=>({id:"e"}),storage:async()=>shared,patch:async(_e,p)=>Object.assign(shared,p),chats:async()=>[chat],chat:async()=>chat,turns:async()=>[],
        character:async()=>({id:"p"}),upload:async()=>({id:"g",url:"/api/gallery/file/a/g.png"}),deliver:async()=>{}};
      const worker=new Worker(api,ledger,{validate:()=>({...base,gen:"z-image-turbo"}),profile:c=>({...c,name:"Pat",refs:[]}),
        plan:async()=>({characterId:"p",characterIds:["p"],prompt:"Pat on a beach",ratio:"1:1",outfits:{},outfitKeys:{}}),
        image:(cfg,p,person)=>image(cfg,p,person,fetcher)});
      worker.providerLimits={text:10,image:limit};
      await worker.tick();
      assert.equal(n,calls);assert.equal(ledger.usage().image,used);
    }finally{await rm(dir,{recursive:true,force:true});}
  }
});

test("explicit scenes skip filtered models unless the extension says to keep the chosen one",async()=>{
  const sent=[];const fetcher=async(_u,o)=>{const b=JSON.parse(o.body);sent.push(b.modelId||b.model);return b.modelId?png():genOk();};
  const heart={...solo,refs:["data:image/png;base64,iVBORw=="]};
  await image({...base,explicitRoute:"uncensored"},{prompt:"Pat topless on the bed",ratio:"3:4"},heart,fetcher);
  await image({...base,explicitRoute:"uncensored"},{prompt:"Pat in a café",ratio:"3:4"},heart,fetcher);
  await image({...base,explicitRoute:"chosen"},{prompt:"Pat topless on the bed",ratio:"3:4"},heart,fetcher);
  await image({...base,gen:"seedream-v5-5",explicitRoute:"uncensored"},{prompt:"Pat naked in the shower",ratio:"1:1"},solo,fetcher);
  assert.deepEqual(sent,["qwen-edit-uncensored","seedream-v5-5-edit","seedream-v5-5-edit","lustify-v8"]);
  assert.equal(validate({textProvider:"venice",veniceKey:"v",imageProvider:"venice",textModels:{venice:{writer:"w"}},veniceModels:{gen:"g"},explicitRoute:"chosen"},{}).explicitRoute,"chosen");
});

test("SpicyAPI as the writing provider uses the extension's SpicyAPI key",async()=>{
  const cfg=validate({textProvider:"spicyapi",spicyKey:"spicy-from-extension",textModels:{spicyapi:{writer:"spicy/roleplay-70b"}},imageProvider:"venice",veniceKey:"v",veniceModels:{gen:"lustify-v8"}},{});
  assert.equal(cfg.provider,"spicyapi");assert.equal(cfg.textKey,"spicy-from-extension");
  assert.equal(validate({textProvider:"spicyapi",spicyKey:"x",textModels:{spicyapi:{writer:"w"}},imageProvider:"venice",veniceKey:"v",veniceModels:{gen:"g"}},{CHROMA_SPICYAPI_KEY:"docker"}).textKey,"docker","a Docker key wins");
  const {writerPing}=await import("../providers.mjs");
  let url,auth;await writerPing(cfg,async(u,o)=>{url=u;auth=o.headers.authorization;return Response.json({choices:[{message:{content:"ok"}}]});});
  assert.equal(url,"https://api.spicyapi.ai/v1/chat/completions");assert.equal(auth,"Bearer spicy-from-extension");
});

test("0.9.1: without a retry hook (a server test picture) a refusal is never retried",async()=>{
  let n=0;
  const fetcher=async()=>{n++;return new Response(png().body,{headers:{"content-type":"image/png","x-venice-is-content-violation":"true"}});};
  await assert.rejects(image({...base},{prompt:"Pat on a beach",ratio:"3:4"},{...solo,refs:["data:image/png;base64,iVBORw=="]},fetcher),/declined/);
  assert.equal(n,1,"0.9.0 made a second, unrecorded paid call here");
});
