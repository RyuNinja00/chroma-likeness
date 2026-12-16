import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Ledger,jobKey } from "../ledger.mjs";
import { Worker,manualRequest } from "../worker.mjs";
import { Marinara } from "../api.mjs";
async function temp(fn){
 const dir=await mkdtemp(join(tmpdir(),"chroma-operations-"));
 try{const ledger=new Ledger(dir);await ledger.init();await fn(ledger);}
 finally{await rm(dir,{recursive:true,force:true});}
}
const chat={id:"a",mode:"roleplay",characterIds:["p"]};
const setup=()=>{
 const reply={id:"m",role:"assistant",content:"A walk in the park",createdAt:new Date(Date.now()-60000).toISOString()};
 const shared={config:{story:"moments"},serverRuntime:{enabled:true,protocol:"native-v1",scope:"all",enabledAt:Date.now()-120000,revision:"r"}};
 const api={extension:async()=>({id:"ext"}),storage:async()=>shared,patch:async(_e,p)=>Object.assign(shared,p),chats:async()=>[chat],chat:async()=>chat,turns:async()=>[reply],character:async()=>({id:"p"}),upload:async()=>({id:"g",url:"/api/gallery/file/a/g.png"}),deliver:async()=>{}};
 return {api,shared,reply};
};
test("pause keeps server ownership and does not claim jobs",async()=>temp(async ledger=>{
 const {api,shared}=setup();shared.serverRuntime.paused=true;
 const w=new Worker(api,ledger,{validate:()=>{throw Error("should not call");}});
 await w.tick();
 assert.equal(shared.serverRuntime.enabled,true);
 assert.match(shared.serverWorkerStatus.mode,/paused/);
 assert.deepEqual(ledger.state.jobs,{});
 assert.equal(shared.serverWorkerStatus.budget.used,0);
}));
test("manual cancellation is acknowledged without a provider call",async()=>temp(async ledger=>{
 const {api,shared}=setup();
 shared["serverManual/a"]={id:"q",replyId:"m",revision:"r",at:Date.now()};
 shared["serverManualCancel/a"]={id:"q"};
 const w=new Worker(api,ledger,{validate:()=>({}),plan:()=>{throw Error("unexpected planning");}});
 await w.tick();
 assert.equal(shared["serverManualResult/a"].status,"cancelled");
 assert.deepEqual(ledger.state.jobs,{});
 assert.equal(manualRequest(shared,[chat],"r"),null);
}));
test("cancellation during planning prevents starting a paid image",async()=>temp(async ledger=>{
 const {api,shared}=setup();
 shared["serverManual/a"]={id:"q",replyId:"m",revision:"r",at:Date.now()};
 let images=0;
 const providers={validate:()=>({}),profile:c=>c,plan:async()=>{shared["serverManualCancel/a"]={id:"q"};return {characterId:"p",prompt:"Park portrait"};},image:async()=>{images++;throw Error("unexpected image");}};
 const w=new Worker(api,ledger,providers);await w.tick();
 assert.equal(images,0);assert.equal(ledger.state.jobs[jobKey("reply","a","m")].status,"cancelled");
 assert.equal(shared["serverManualResult/a"].status,"cancelled");
}));
test("reconciliation confirms existing delivery without issuing writes or image requests",async()=>temp(async ledger=>{
 const {api}=setup();
 const key=jobKey("reply","a","m");
 await ledger.claim(key,{chat:"a",reply:"m"});
 await ledger.mark(key,"needs-review",{galleryId:"g",galleryUrl:"/api/gallery/file/a/g.png",stage:"delivering"});
 let checks=0;
 api.deliveryConfirmed=async(chatId,id,url)=>{checks++;assert.equal(chatId,"a");assert.equal(id,key);assert.match(url,/g.png$/);return true;};
 const w=new Worker(api,ledger,{});
 assert.equal(await w.reconcile(),1);assert.equal(checks,1);
 assert.equal(ledger.state.jobs[key].status,"done");assert.equal(ledger.state.jobs[key].reconciled,true);
 assert.equal(await w.reconcile(),0);
}));
test("review records redact prompts, credentials and chat data",async()=>temp(async ledger=>{
 await ledger.claim("abc",{chat:"private",prompt:"private prompt",key:"secret",kind:"manual"});
 const result=JSON.stringify(ledger.recent());
 assert.doesNotMatch(result,/private|secret|prompt/);
 assert.match(result,/claimed/);
}));
test("Marinara handles a successful 204 response",async()=>{
 const api=new Marinara({origin:"http://marinara",secret:"",user:"",pass:""},async()=>new Response(null,{status:204}));
 assert.equal(await api.request("/api/test","PATCH",{}),null);
});
