import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Ledger,jobKey} from "../ledger.mjs";
import {processWardrobeRequest} from "../maintenance.mjs";
async function fixture(fn){
 const dir=await mkdtemp(join(tmpdir(),"wardrobe-maintenance-"));
 try{
  const ledger=new Ledger(dir);await ledger.init();
  const control={enabled:true,paused:true,revision:"r",pauseToken:"t"};
  const shared={serverRuntime:control,serverWorkerStatus:{drainedToken:"t",drainedRevision:"r",at:Date.now()},"serverWardrobe/a":{id:"q",revision:"r",pauseToken:"t",person:"p",action:"save",outfit:"Blue wool coat",title:"Coat",at:Date.now()}};
  const api={storage:async()=>shared,patch:async(_ext,patch)=>Object.assign(shared,patch)};
  await fn({ledger,shared,control,api,dir});
 }finally{await rm(dir,{recursive:true,force:true});}
}
test("maintenance persists claim, scrubs request and does not consume job quota",async()=>fixture(async({ledger,shared,control,api})=>{
 let calls=0;
 await processWardrobeRequest(api,ledger,{},shared,control,async(_api,args)=>{
  calls++;assert.equal(args.chatId,"a");assert.equal(args.person,"p");
  assert.equal(ledger.state.maintenance[jobKey("wardrobe","a","r","q")].status,"claimed");
  return {ok:true};
 });
 assert.equal(calls,1);assert.equal(shared["serverWardrobeResult/a"].status,"done");assert.equal(shared["serverWardrobe/a"].outfit,undefined);
 assert.deepEqual(ledger.usage(),{claims:0,text:0,image:0});
 assert.equal(await processWardrobeRequest(api,ledger,{},shared,control,async()=>{calls++;}),false);
 assert.equal(calls,1);
}));
test("interrupted wardrobe mutation is not replayed after restart",async()=>fixture(async({ledger,shared,control,api,dir})=>{
 await ledger.maintenanceReceipt(jobKey("wardrobe","a","r","q"),{id:"q",revision:"r",status:"claimed"});
 const fresh=new Ledger(dir);await fresh.init();
 await processWardrobeRequest(api,fresh,{},shared,control,async()=>{assert.fail("must not replay");});
 assert.equal(shared["serverWardrobeResult/a"].status,"needs-review");
}));
test("maintenance requires matching drain token",async()=>fixture(async({ledger,shared,control,api})=>{
 shared.serverWorkerStatus.drainedToken="old";
 assert.equal(await processWardrobeRequest(api,ledger,{},shared,control,async()=>{assert.fail("must not execute");}),false);
 assert.equal(ledger.state.maintenance,undefined);
}));
test("failed operation emits a redacted receipt",async()=>fixture(async({ledger,shared,control,api})=>{
 await processWardrobeRequest(api,ledger,{},shared,control,async()=>{throw Error("private clothing description");});
 assert.equal(shared["serverWardrobeResult/a"].status,"needs-review");
 assert.doesNotMatch(JSON.stringify(shared["serverWardrobeResult/a"]),/private clothing/);
}));
