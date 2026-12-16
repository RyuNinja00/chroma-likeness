import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Ledger, lock, jobKey } from "../ledger.mjs";
import { Marinara } from "../api.mjs";
import { candidate, scopeChats, Worker, dailyKey } from "../worker.mjs";
import { profile, validate } from "../providers.mjs";
test("scope includes future chats only in all mode",()=>{
 const chats=[{id:"a",mode:"conversation"},{id:"b",mode:"roleplay"},{id:"x",mode:"other"}];
 assert.deepEqual(scopeChats(chats,{scope:"all"}).map(c=>c.id),["a","b"]);
 assert.deepEqual(scopeChats(chats,{scope:"list",chatIds:["b"]}).map(c=>c.id),["b"]);
});
test("old and already pictured replies are not candidates",()=>{
 const control={enabledAt:1000,baselines:{a:"old"}};
 const m={id:"new",role:"assistant",content:"Hello",createdAt:new Date(2000).toISOString()};
 assert.equal(candidate([m],control,"a")?.id,"new");
 assert.equal(candidate([{...m,id:"old"}],control,"a"),null);
 assert.equal(candidate([m],control,"a","new"),null);
 assert.equal(candidate([{...m,extra:{attachments:[{type:"image"}]}}],control,"a"),null);
 assert.equal(candidate([{...m,createdAt:new Date(500).toISOString()}],control,"a"),null);
});
test("ledger claims survive restart; volume lock excludes second worker",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"chroma-test-"));
 try{
  const release=await lock(dir);await assert.rejects(lock(dir),{code:"EEXIST"});
  const a=new Ledger(dir);await a.init();assert.equal(await a.claim("x"),true);await a.mark("x","generating");
  const b=new Ledger(dir);await b.init();assert.equal(await b.claim("x"),false);
  assert.equal(b.state.jobs.x.status,"generating");await release();
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("uses Marinara storage envelope and authenticated API",async()=>{
 const calls=[];
 const a=new Marinara({origin:"http://marinara",secret:"test",user:"",pass:""},async(url,opts)=>{
  calls.push([url,opts]);return new Response(JSON.stringify(url.endsWith("/storage")?{value:{config:{}}}:[{id:"abc",name:"Chroma Likeness",executionMode:"full-page"}]));
 });
 const ext=await a.extension();assert.equal(ext.id,"abc");
 assert.deepEqual(await a.storage(ext),{config:{}});
 assert.equal(calls[1][0],"http://marinara/api/personal-extensions/abc/storage");
 assert.equal(calls[1][1].headers["X-Admin-Secret"],"test");
 assert.equal(calls[1][1].redirect,"error");
});
test("one automatic job per reply; disabling prevents new work",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"chroma-test-"));
 try{
  const ledger=new Ledger(dir);await ledger.init();
  const chat={id:"a",mode:"roleplay",characterIds:["p"]};
  const reply={id:"m",role:"assistant",content:"A sunny garden",createdAt:new Date(2000).toISOString()};
  const shared={config:{story:"moments"},serverRuntime:{enabled:true,protocol:"native-v1",scope:"all",enabledAt:1000,revision:"1"}};
  let renders=0,deliveries=0;
  const api={extension:async()=>({id:"ext"}),storage:async()=>shared,patch:async(_e,p)=>Object.assign(shared,p),chats:async()=>[chat],chat:async()=>chat,turns:async()=>[reply],character:async()=>({id:"p"}),upload:async()=>({id:"g",url:"/api/gallery/file/a/g.png"}),deliver:async()=>{deliveries++}};
  const providers={validate:()=>({}),profile:c=>({...c,refs:[]}),plan:async()=>({characterId:"p",prompt:"A garden portrait"}),image:async()=>{renders++;return{blob:new Blob(["image"]),model:"test"}}};
  const worker=new Worker(api,ledger,providers);
  await worker.tick();await worker.tick();
  assert.equal(renders,1);assert.equal(deliveries,1);
  assert.equal(ledger.state.jobs[jobKey("reply","a","m")].status,"done");
  shared.serverRuntime.enabled=false;reply.id="m2";await worker.tick();assert.equal(renders,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("daily key uses previous date for midnight slot",()=>{
 assert.equal(dailyKey(new Date(2026,11,15,0,30)),"2026-12-14/night");
 assert.equal(dailyKey(new Date(2026,11,15,12)),null);
});
test("unsupported providers fail closed; hearted profile preserved",()=>{
 assert.throws(()=>validate({imageProvider:"comfyui"}));
 const p=profile({id:"p",data:{name:"Person",extensions:{chromaLikenessProfile:{version:1,anchor:{bytes:"YQ==",mime:"image/png",revision:"x"}}}}});
 assert.equal(p.refs[0],"data:image/png;base64,YQ==");
});
