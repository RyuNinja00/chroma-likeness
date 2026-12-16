import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Ledger,jobKey } from "../ledger.mjs";
import { Worker,manualRequest,automaticEligible } from "../worker.mjs";
import { plan } from "../providers.mjs";
const chat={id:"a",mode:"conversation",characterIds:["p","q"]};
const request=(overrides={})=>({id:"scene-1",kind:"scene",scene:"Two friends at a park",characterIds:["p","q"],revision:"r",at:Date.now(),...overrides});
test("scene request validation rejects malformed and out-of-scope input",()=>{
 for(const invalid of [request({scene:""}),request({scene:"x".repeat(1801)}),request({characterIds:["p","p"]}),request({characterIds:["p","q","r"]}),request({kind:"unknown"})]){
  assert.equal(manualRequest({"serverManual/a":invalid},[chat],"r"),null);
 }
 assert.equal(manualRequest({"serverManual/a":request()},[],"r"),null);
 assert.equal(manualRequest({"serverManual/a":request()},[chat],"r").req.kind,"scene");
});
async function runScene(fn,req=request()){
 const dir=await mkdtemp(join(tmpdir(),"chroma-scene-"));
 try{
  const ledger=new Ledger(dir);await ledger.init();
  const shared={config:{initiative:"off",daily:"on"},serverRuntime:{enabled:true,protocol:"native-v1",scope:"all",enabledAt:Date.now()-100000,revision:"r"},"serverManual/a":req};
  const counts={plan:0,image:0,deliver:0,history:0};
  const api={extension:async()=>({id:"ext"}),storage:async()=>shared,patch:async(_e,p)=>Object.assign(shared,p),chats:async()=>[chat],chat:async()=>chat,turns:async()=>{counts.history++;return[]},character:async(id)=>({id}),upload:async()=>({id:"g",url:"/api/gallery/file/a/g.png"}),deliver:async(_c,reply,person,_row,_prompt,_job,cast)=>{assert.equal(reply,null);assert.equal(person,"p");assert.deepEqual(cast,["p","q"]);counts.deliver++;}};
  const providers={validate:()=>({}),profile:c=>({...c,refs:[]}),plan:async(...args)=>{counts.plan++;assert.deepEqual(args[1],[]);assert.equal(args[4],null);assert.deepEqual(args[8],{scene:req.scene,characterIds:req.characterIds});return {characterId:"p",characterIds:["p","q"],prompt:"Two friends at a park"};},image:async()=>{counts.image++;return{blob:new Blob(["image"]),model:"mock"}}};
  const w=new Worker(api,ledger,providers);
  await fn({w,ledger,shared,counts});
 }finally{await rm(dir,{recursive:true,force:true});}
}
test("explicit scene runs without reading history; repeat acknowledgement does not generate again",async()=>runScene(async({w,ledger,shared,counts})=>{
 await w.tick();
 assert.deepEqual(counts,{plan:1,image:1,deliver:1,history:0});
 assert.equal(ledger.state.jobs[jobKey("scene","a","scene-1")].status,"done");
 assert.equal(shared["serverManualResult/a"].status,"done");
 assert.equal(shared["lastScene/a/p|q"],"Two friends at a park");
 assert.ok(!Object.keys(shared).some(k=>k.startsWith("daily/")));
 delete shared["serverManualResult/a"];w.manualLast=false;
 await w.tick();assert.equal(counts.image,1);assert.equal(shared["serverManualResult/a"].status,"done");
}));
test("a queued scene cannot access a character outside its chat",async()=>runScene(async({w,ledger,shared,counts})=>{
 await w.tick();assert.equal(counts.plan,0);assert.equal(counts.image,0);
 assert.equal(ledger.state.jobs[jobKey("scene","a","scene-1")].stage,"cast not in chat");assert.equal(shared["serverManualResult/a"].status,"skipped");
},request({characterIds:["not-in-chat"]})));
test("planner must preserve exact requested cast",async()=>{
 const cfg={provider:"nanogpt",writer:"mock",textKey:"mock",ratio:"auto"};
 const people=[{id:"p",name:"P"},{id:"q",name:"Q"}];
 let input;
 const fetcher=async(_u,o)=>{input=JSON.parse(JSON.parse(o.body).messages[1].content);return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({picture:true,characterId:"p",prompt:"A park"})}}]}));};
 await assert.rejects(plan(cfg,[],people,"conversation",null,fetcher,{},true,{scene:"A walk",characterIds:["p","q"]}),/cast differs/);
 assert.equal(input.requestedScene,"A walk");assert.deepEqual(input.requestedCast,["p","q"]);
});
test("automatic cadence honors prior pictures, explicit requests and disabled story mode",()=>{
 const pic={role:"assistant",content:"",extra:{attachments:[{type:"image"}]}};
 const reply={role:"assistant",content:"We walk in the park"};
 assert.equal(automaticEligible([pic,reply],"roleplay",{story:"moments"}),false);
 assert.equal(automaticEligible([pic,reply,reply,reply],"roleplay",{story:"moments"}),true);
 assert.equal(automaticEligible([pic,{role:"user",content:"Take a photo"},reply],"conversation",{initiative:"off"}),true);
 assert.equal(automaticEligible([pic,{role:"user",content:"Do not take a photo"},reply],"conversation",{initiative:"off"}),false);
 assert.equal(automaticEligible([{role:"assistant",content:"The camera clicked"}],"roleplay",{story:"photos"}),true);
 assert.equal(automaticEligible([{role:"assistant",content:"Take a photo"}],"roleplay",{story:"off"}),false);
});
