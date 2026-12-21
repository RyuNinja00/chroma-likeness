import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Ledger,jobKey} from "../ledger.mjs";
import {Worker,manualRequest,nextReply} from "../worker.mjs";
const a={id:"a",mode:"conversation"},b={id:"b",mode:"conversation"};
const message=(id,at)=>({id,createdAt:new Date(at).toISOString(),role:"assistant",content:"A garden"});
const first=message("m1",1000),later=message("m2",2000);
test("a deferred oldest manual request does not starve later requests",()=>{
 const req=(id,at)=>({id,kind:"scene",scene:"Garden",characterIds:["p"],revision:"r",at});
 const shared={"serverManual/a":req("first",1000),"serverManual/b":req("second",2000)};
 assert.equal(manualRequest(shared,[a,b],"r",3000).req.id,"first");
 assert.equal(manualRequest(shared,[a,b],"r",3000,"first").req.id,"second");
 assert.equal(manualRequest(shared,[a,b],"r",3000,"second").req.id,"first");
});
async function fixture(fn){
 const dir=await mkdtemp(join(tmpdir(),"chroma-backlog-"));
 try{
  const ledger=new Ledger(dir);await ledger.init();
  const shared={config:{},serverRuntime:{enabled:true,protocol:"native-v1",scope:"all",revision:"r",paused:true,pauseToken:"token",enabledAt:1},"serverReset/a":{id:"reset",revision:"r",pauseToken:"token",messageId:first.id,createdAt:first.createdAt}};
  let lookups=0;
  const api={extension:async()=>({id:"ext"}),storage:async()=>shared,patch:async(_e,p)=>Object.assign(shared,p),chats:async()=>[a,b],findMessage:async(_id,p)=>{lookups++;return [later,first].find(p)||null;}};
  const w=new Worker(api,ledger,{validate:()=>{throw Error("No provider should be called");}});
  await fn({w,ledger,shared,api,dir,lookups:()=>lookups});
 }finally{await rm(dir,{recursive:true,force:true});}
}
test("reset persists exact captured boundary and survives missing acknowledgement",async()=>fixture(async({w,ledger,shared,dir,lookups})=>{
 const key=jobKey("reply","a","old");await ledger.claim(key);
 await w.tick();assert.equal(ledger.state.cursors.a.id,"m1");
 assert.equal(shared["serverResetResult/a"].status,"advanced");
 assert.equal(ledger.state.jobs[key].status,"claimed");
 assert.equal(nextReply([first,later],shared.serverRuntime,"a",ledger.state.cursors.a,30000).reply.id,"m2");
 delete shared["serverResetResult/a"];
 const loaded=new Ledger(dir);await loaded.init();const restarted=new Worker(w.api,loaded,w.providers);
 await restarted.tick();assert.equal(lookups(),1);assert.equal(loaded.state.cursors.a.id,"m1");
 assert.equal(shared["serverResetResult/a"].status,"advanced");
}));
test("reset never rolls a timestamp cursor backwards",async()=>fixture(async({w,ledger,shared})=>{
 await ledger.cursor("a",{id:later.id,createdAt:later.createdAt});await w.tick();
 assert.equal(ledger.state.cursors.a.id,later.id);assert.equal(shared["serverResetResult/a"].status,"already current");
}));
test("reset does not run with mismatched pause token",async()=>fixture(async({w,ledger,shared,lookups})=>{
 shared["serverReset/a"].pauseToken="old";await w.tick();
 assert.equal(lookups(),0);assert.equal(ledger.state.cursors.a,undefined);
}));
test("reset fails closed when the exact boundary is absent",async()=>fixture(async({w,ledger,shared})=>{
 shared["serverReset/a"].messageId="missing";await w.tick();
 assert.equal(ledger.state.cursors.a,undefined);assert.equal(shared["serverResetResult/a"].status,"target no longer available");
}));
test("blocked status records incomplete history and does not advance the cursor",async()=>fixture(async({w,ledger,shared,api})=>{
 shared.serverRuntime.paused=false;delete shared["serverReset/a"];
 w.providers={validate:()=>({})};api.recentHistory=async()=>({messages:[later],complete:false});
 await w.tick();assert.equal(ledger.state.cursors.a,undefined);
 assert.equal(shared.serverWorkerStatus.blocked.a.reason,"history exceeds catch-up limit");
}));
