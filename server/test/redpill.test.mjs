import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {plan,validate,visionSettings,visionPost} from "../providers.mjs";
const base="https://api.redpill.ai/v1";
const settings={textProvider:"redpill",textModels:{redpill:{writer:"vendor/model"},nanogpt:{writer:"other"}},
  imageProvider:"venice",veniceModels:{gen:"picture"},nanoKey:"nano",veniceKey:"image"};
test("native RedPill planner uses the selected writer and keeps image keys separate",async()=>{
  const cfg=validate({...settings,redpillKey:"client"},{CHROMA_REDPILL_KEY:"worker"});
  assert.equal(cfg.imageKey,"image");
  assert.equal(validate({...settings,redpillKey:"client"},{}).textKey,"client");
  assert.throws(()=>validate(settings,{}),/RedPill/);
  assert.throws(()=>validate({...settings,textModels:{}},{CHROMA_REDPILL_KEY:"key"}),/writing model/);
  const result=await plan(cfg,[],[{id:"p",name:"Pat"}],"conversation",null,async(url,opts)=>{
    assert.equal(url,base+"/chat/completions");
    assert.equal(opts.headers.authorization,"Bearer worker");assert.equal(opts.redirect,"error");
    const body=JSON.parse(opts.body);
    assert.equal(body.model,"vendor/model");assert.equal(body.stream,false);
    assert.equal(body.venice_parameters,undefined);
    return Response.json({choices:[{message:{content:JSON.stringify({picture:true,characterId:"p",prompt:"Garden"})}}]});
  });
  assert.equal(result.characterId,"p");
});
test("RedPill limits never cause cross-provider retries or disclose upstream error text",async()=>{
  const cfg=validate(settings,{CHROMA_REDPILL_KEY:"worker"});
  let calls=0;
  await assert.rejects(plan(cfg,[],[],"game",null,async()=>{
    calls++;return new Response("private detail",{status:429});
  }),e=>e.status===429&&!e.message.includes("private"));
  assert.equal(calls,1);
  const env={CHROMA_VENICE_KEY:"venice",CHROMA_GARMENT_VISION_MODEL:"legacy"};
  assert.equal(visionSettings({...env,CHROMA_REDPILL_KEY:"worker"}).provider,"venice");
  const missing=visionSettings({...env,CHROMA_REDPILL_VISION_MODEL:"vision"});
  assert.throws(()=>visionPost(missing,{},()=>{calls++;}),/Configure/);
  assert.equal(calls,1);
});
test("extension can list RedPill models and send direct authenticated requests without a relay",async()=>{
  const src=readFileSync(new URL("../../extension/Chroma%20Likeness/extension.js",import.meta.url),"utf8");
  const fragment=(start,end)=>src.slice(src.indexOf(start),src.indexOf(end,src.indexOf(start)));
  const api=runInNewContext(fragment("const redpillApi","const nanoApi")+
    fragment("function listOf(","function unwrap(")+fragment("async function sendChat(","// How far scene")+
    "({loadRedpillCatalog,redpillCatalog,isRedpillConnection,sendChat})",{
      textKey:()=>"user",textProviderNames:{redpill:"RedPill"},browserSpendGate:async()=>{},
      publicJson:async(url,key)=>{
        assert.equal(url,base+"/models");assert.equal(key,"user");
        return {data:[{id:"text",input_modalities:["text"]},{id:"vision",input_modalities:["text","image"]}]};
      },
      request:async(url,opts)=>{
        assert.equal(url,base+"/chat/completions");assert.equal(opts.headers.Authorization,"Bearer user");
        assert.equal(opts.redirect,"error");return Response.json({choices:[{finish_reason:"stop"}]});
      },URL
    });
  await api.loadRedpillCatalog();
  assert.equal(api.redpillCatalog.lists.writer.length,2);assert.equal(api.redpillCatalog.lists.vision[0][0],"vision");
  assert.equal(api.isRedpillConnection({baseUrl:base}),true);
  assert.equal(api.isRedpillConnection({baseUrl:"https://api.redpill.ai.invalid"}),false);
  await api.sendChat({model:"text",messages:[]},"user","redpill");
});
