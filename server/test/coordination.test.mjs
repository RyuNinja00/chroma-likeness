import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Ledger,jobKey} from "../ledger.mjs";
import {Worker} from "../worker.mjs";
import {Marinara} from "../api.mjs";
async function fixture(fn){
 const dir=await mkdtemp(join(tmpdir(),"chroma-coordination-"));
 try{
  const ledger=new Ledger(dir);await ledger.init();
  const chat={id:"a",mode:"conversation",characterIds:["p"]};
  const shared={config:{initiative:"off"},serverRuntime:{enabled:true,protocol:"native-v1",scope:"all",enabledAt:Date.now()-120000,revision:"r"},"serverManual/a":{id:"q",kind:"scene",scene:"A garden portrait",characterIds:["p"],revision:"r",at:Date.now()}};
  const counts={plan:0,image:0,delivery:0};
  let active=false,checks=0;
  const api={extension:async()=>({id:"ext"}),storage:async()=>shared,patch:async(_e,p)=>Object.assign(shared,p),chats:async()=>[chat],chat:async()=>chat,turns:async()=>[],character:async()=>({id:"p"}),generationStatus:async()=>{checks++;return {active,translating:false}},upload:async()=>({id:"g",url:"/api/gallery/file/a/g.png"}),deliver:async()=>{counts.delivery++}};
  const providers={validate:()=>({}),profile:c=>c,plan:async()=>{counts.plan++;return{characterId:"p",prompt:"A garden portrait"}},image:async()=>{counts.image++;return {blob:new Blob(["image"]),model:"mock"}}};
  const w=new Worker(api,ledger,providers);
  await fn({w,ledger,shared,api,providers,counts,setActive:v=>active=v,getChecks:()=>checks});
 }finally{await rm(dir,{recursive:true,force:true});}
}
test("active native chat generation defers a request without claiming it",async()=>fixture(async({w,ledger,shared,counts,setActive})=>{
 setActive(true);await w.tick();
 assert.equal(counts.plan,0);assert.deepEqual(ledger.state.jobs,{});
 assert.match(shared.serverWorkerStatus.mode,/waiting for Marinara/);
 assert.equal(shared["serverManualResult/a"],undefined);
 setActive(false);w.manualLast=false;await w.tick();
 assert.equal(counts.image,1);assert.equal(counts.delivery,1);
}));
test("generation restarted during planning prevents an image call",async()=>fixture(async({w,ledger,shared,providers,counts,setActive})=>{
 const original=providers.plan;providers.plan=async(...args)=>{const p=await original(...args);setActive(true);return p};
 await w.tick();
 assert.equal(counts.plan,1);assert.equal(counts.image,0);
 assert.equal(ledger.state.jobs[jobKey("scene","a","q")].stage,"Marinara generation restarted");
 assert.equal(shared["serverManualResult/a"].status,"skipped");
}));
test("pause acknowledgement binds to current revision",async()=>fixture(async({w,shared,counts})=>{
 shared.serverRuntime.paused=true;shared.serverRuntime.pauseRequestedAt=Date.now();
 await w.tick();assert.equal(counts.plan,0);
 assert.equal(shared.serverWorkerStatus.drainedRevision,"r");
 assert.ok(shared.serverWorkerStatus.drainedAt>=shared.serverRuntime.pauseRequestedAt);
}));
test("completed manual request replaces scene text with a small receipt",async()=>fixture(async({w,shared,counts})=>{
 await w.tick();assert.equal(shared["serverManual/a"].scene,undefined);
 assert.equal(shared["serverManual/a"].receipt,true);assert.equal(shared["serverManual/a"].status,"done");
 delete shared["serverManualResult/a"];w.manualLast=false;await w.tick();
 assert.equal(shared["serverManualResult/a"].status,"done");assert.equal(counts.image,1);
}));
test("storage pressure prevents additional provider work",async()=>fixture(async({w,shared,counts,ledger})=>{
 shared.big="x".repeat(860000);await w.tick();assert.equal(counts.plan,0);assert.deepEqual(ledger.state.jobs,{});
 assert.match(shared.serverWorkerStatus.mode,/storage near limit/);
}));
test("native status uses exact upstream route and rejects malformed status",async()=>{
 const api=new Marinara({origin:"http://marinara",secret:"",user:"",pass:""},async(url)=>{
 assert.equal(url,"http://marinara/api/generate/status/a%20b");
 return new Response(JSON.stringify({active:false,translating:true}));
 });
 assert.deepEqual(await api.generationStatus("a b"),{active:false,translating:true});
 api.fetcher=async()=>new Response(JSON.stringify({active:"false"}));
 await assert.rejects(api.generationStatus("a b"),/Unexpected generation status/);
});
