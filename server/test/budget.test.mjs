import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Ledger} from "../ledger.mjs";
import {Worker,providerLimits} from "../worker.mjs";
test("provider limits inherit from the job cap and reject invalid values",()=>{
 assert.deepEqual(providerLimits({MAX_JOBS_PER_24H:"12",MAX_TEXT_CALLS_PER_24H:"",MAX_IMAGE_CALLS_PER_24H:"5"}),{text:12,image:5});
 assert.throws(()=>providerLimits({MAX_TEXT_CALLS_PER_24H:"-1"}));
});
test("rolling usage counts attempts rather than successful replies",()=>{
 const l=new Ledger("/unused"), now=Date.now(), old=now-86400001;
 l.state.jobs={legacy:{at:now-100},skipped:{at:now-200,accountingVersion:1},textOnly:{at:now-300,accountingVersion:1,textSubmittedAt:now-100},image:{at:old,accountingVersion:1,textSubmittedAt:old,imageSubmittedAt:now-100},expired:{at:old}};
 assert.deepEqual(l.usage(now),{claims:3,text:2,image:2});
});
test("image allowance prevents new planner and image attempts",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"chroma-budget-"));
 try{
  const l=new Ledger(dir);await l.init();
  await l.claim("spent",{accountingVersion:1});await l.mark("spent","done",{imageSubmittedAt:Date.now(),textSubmittedAt:Date.now()});
  const chat={id:"a",mode:"conversation"};
  const shared={config:{},serverRuntime:{enabled:true,protocol:"native-v1",scope:"all",revision:"r",enabledAt:Date.now()-60000},"serverManual/a":{id:"q",kind:"scene",scene:"A garden",characterIds:["p"],revision:"r",at:Date.now()}};
  const api={extension:async()=>({id:"e"}),storage:async()=>shared,patch:async(_e,p)=>Object.assign(shared,p),chats:async()=>[chat]};
  let calls=0;const worker=new Worker(api,l,{validate:()=>({}),plan:async()=>{calls++;},image:async()=>{calls++;}});
  worker.providerLimits={text:24,image:1};
  await worker.tick();
  assert.equal(calls,0);assert.equal(shared["serverManualResult/a"].status,"provider allowance reached");
  assert.equal(shared.serverWorkerStatus.budget.image.used,1);
  assert.equal(Object.keys(l.state.jobs).length,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});
