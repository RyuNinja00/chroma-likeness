import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Ledger,jobKey } from "../ledger.mjs";
import { Worker,manualRequest,manualTarget } from "../worker.mjs";
import { validate,image } from "../providers.mjs";
const chat={id:"a",mode:"roleplay",characterIds:["p"]};
const makeReply=()=>({id:"m",role:"assistant",content:"A garden in spring",createdAt:new Date(Date.now()-60000).toISOString()});
test("manual request is scoped, expires and does not repeat after acknowledgment",()=>{
 const req={id:"q",replyId:"m",revision:"r",at:100};
 const shared={"serverManual/a":req};
 assert.equal(manualRequest(shared,[chat],"r",101).req.id,"q");
 assert.equal(manualRequest(shared,[chat],"r",1800101).expired,true);
 assert.equal(manualRequest(shared,[chat],"other",101),null);
 assert.equal(manualRequest(shared,[],"r",101),null);
 shared["serverManualResult/a"]={id:"q",status:"done"};
 assert.equal(manualRequest(shared,[chat],"r",101),null);
});
test("manual target refuses hidden or already pictured messages",()=>{
 const m=makeReply();
 assert.equal(manualTarget([m],"m").reply.id,"m");
 assert.equal(manualTarget([{...m,extra:{hiddenFromAI:true}}],"m").reason,"reply is hidden");
 assert.equal(manualTarget([{...m,extra:{attachments:[{type:"image"}]}}],"m").reason,"reply already pictured");
 assert.equal(manualTarget([{...m,extra:{handyPicture:{state:"drawing"}}}],"m").pending,true);
});
test("explicit contextual request runs with automatic story photos disabled, once",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"chroma-manual-"));
 try{
  const ledger=new Ledger(dir);await ledger.init();
  const reply=makeReply();
  const shared={config:{story:"off"},serverRuntime:{enabled:true,protocol:"native-v1",scope:"all",enabledAt:Date.now()-120000,revision:"r"},"serverManual/a":{id:"q",replyId:"m",revision:"r",at:Date.now()}};
  let renders=0,forced=false;
  const api={extension:async()=>({id:"ext"}),storage:async()=>shared,patch:async(_e,p)=>Object.assign(shared,p),chats:async()=>[chat],chat:async()=>chat,turns:async()=>[reply],character:async()=>({id:"p"}),upload:async()=>({id:"g",url:"/api/gallery/file/a/g.png"}),deliver:async()=>{}};
  const providers={validate:()=>({}),profile:c=>({...c,refs:[]}),plan:async(...args)=>{forced=args[7];return{characterId:"p",prompt:"A garden portrait"};},image:async()=>{renders++;return{blob:new Blob(["image"]),model:"test"};}};
  const w=new Worker(api,ledger,providers);
  await w.tick();await w.tick();await w.tick();
  assert.equal(forced,true);assert.equal(renders,1);
  assert.equal(ledger.state.jobs[jobKey("reply","a","m")].status,"done");
  assert.equal(shared["serverManualResult/a"].status,"done");
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("Runware model configuration and server credential override",()=>{
 const cfg=validate({textProvider:"nanogpt",imageProvider:"runware",textModels:{nanogpt:{writer:"writer"}},runwareModels:{gen:"model"},lock:"all"},{CHROMA_NANOGPT_KEY:"test",CHROMA_RUNWARE_KEY:"image"});
 assert.equal(cfg.imageProvider,"runware");assert.equal(cfg.imageKey,"image");
});
test("Runware correlates task UUID and validates inline image response",async()=>{
 let task;
 const b64=Buffer.from([137,80,78,71,13,10,26,10,0]).toString("base64");
 const r=await image({imageProvider:"runware",imageKey:"test",gen:"model"},{prompt:"A fully clothed person in a garden",ratio:"3:4"},{refs:[]},async(url,opts)=>{
  assert.equal(url,"https://api.runware.ai/v1");task=JSON.parse(opts.body)[0];
  return new Response(JSON.stringify({data:[{taskUUID:task.taskUUID,imageDataURI:"data:image/png;base64,"+b64}]}));
 });
 assert.equal(r.blob.type,"image/png");assert.equal(task.width,768);assert.equal(task.height,1024);
 await assert.rejects(image({imageProvider:"runware",imageKey:"test",gen:"model"},{prompt:"Garden"},{refs:[]},async()=>new Response(JSON.stringify({data:[{taskUUID:"wrong",imageDataURI:"data:image/png;base64,"+b64}]}))),/no usable inline image/);
});
