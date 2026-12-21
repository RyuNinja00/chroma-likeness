// The insisting writer retry is a second paid provider call. It must be reserved
// against the text allowance and recorded, and pausing must stop it.
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Ledger} from "../ledger.mjs";
import {Worker} from "../worker.mjs";
import {plan} from "../providers.mjs";

async function run(textLimit,{pauseOnFirst=false}={}){
  const dir=await mkdtemp(join(tmpdir(),"chroma-retry-"));
  try{
    const ledger=new Ledger(dir);await ledger.init();
    const chat={id:"a",mode:"conversation",characterIds:["p"]};
    const turns=[{id:"u",role:"user",content:"Send me a photo of you at the beach",createdAt:new Date(1000).toISOString()},
      {id:"m",role:"assistant",characterId:"p",content:"She laughs and takes a selfie for you.",createdAt:new Date(2000).toISOString()}];
    const shared={config:{initiative:"often"},serverRuntime:{enabled:true,protocol:"native-v1",scope:"all",enabledAt:500,revision:"1"}};
    let writerCalls=0,renders=0;
    const fetcher=async()=>{
      writerCalls++;
      if(pauseOnFirst)shared.serverRuntime.paused=true;
      const answer=writerCalls===1?{picture:false,reason:"unsure"}:{picture:true,characterId:"p",prompt:"Pat smiling on a sunny beach"};
      return Response.json({choices:[{message:{content:JSON.stringify(answer)}}]});
    };
    const api={extension:async()=>({id:"ext"}),storage:async()=>shared,patch:async(_e,p)=>Object.assign(shared,p),chats:async()=>[chat],chat:async()=>chat,
      turns:async()=>turns,character:async()=>({id:"p",data:{name:"Pat"}}),upload:async()=>({id:"g",url:"/api/gallery/file/a/g.png"}),deliver:async()=>{}};
    const providers={validate:()=>({provider:"nanogpt",writer:"w",textKey:"k",imageProvider:"venice"}),profile:c=>({id:c.id,name:"Pat",refs:[]}),
      plan:(...args)=>{args[5]=fetcher;return plan(...args);},
      image:async()=>{renders++;return{blob:new Blob(["image"]),model:"test"}}};
    const worker=new Worker(api,ledger,providers);
    worker.providerLimits={text:textLimit,image:10};
    await worker.tick();
    return {writerCalls,renders,usage:ledger.usage(),jobs:Object.values(ledger.state.jobs)};
  }finally{await rm(dir,{recursive:true,force:true});}
}

test("a text limit of 1 allows exactly one writer request",async()=>{
  const r=await run(1);
  assert.equal(r.writerCalls,1);
  assert.equal(r.usage.text,1);
  assert.equal(r.renders,0);
  assert.match(r.jobs[0].writerReason||"",/text allowance/);
});

test("the insisting retry is recorded as a second text attempt",async()=>{
  const r=await run(2);
  assert.equal(r.writerCalls,2);
  assert.equal(r.usage.text,2);
  assert.equal(r.renders,1);
});

test("pausing during the first writer call prevents the retry",async()=>{
  const r=await run(5,{pauseOnFirst:true});
  assert.equal(r.writerCalls,1);
  assert.equal(r.usage.text,1);
});
