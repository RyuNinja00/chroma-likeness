import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Marinara } from "../api.mjs";
import { Ledger } from "../ledger.mjs";
import { nextReply } from "../worker.mjs";
import { validate, image, plan } from "../providers.mjs";
const m=(id,ms,extra={})=>({id,createdAt:new Date(ms).toISOString(),role:"assistant",content:"A garden",extra});
test("catch-up processes replies in order and stops for pending native images",()=>{
 const c={enabledAt:1000,baselines:{}}, first=m("a",2000), second=m("b",3000);
 assert.equal(nextReply([first,second],c,"chat",null,20000).reply.id,"a");
 assert.equal(nextReply([first,second],c,"chat",{id:"a",createdAt:first.createdAt},20000).reply.id,"b");
 assert.equal(nextReply([m("a",2000,{handyPicture:{state:"drawing",at:2000}}),second],c,"chat",null,20000).pending,true);
 const skip=nextReply([m("a",2000,{attachments:[{type:"image"}]}),second],c,"chat",null,20000);
 assert.equal(skip.advance.id,"a");assert.equal(skip.reply.id,"b");
});
test("same-timestamp message cursor is stable",()=>{
 const a=m("a",2000),b=m("b",2000);
 assert.equal(nextReply([a,b],{enabledAt:1000},"chat",{id:"a",createdAt:a.createdAt},20000).reply.id,"b");
});
test("pagination uses Marinara's timestamp and ID boundary",async()=>{
 const requests=[];
 const api=new Marinara({origin:"http://marinara",secret:"",user:"",pass:""},async(url)=>{
  requests.push(new URL(url));
  return new Response(JSON.stringify(requests.length===1?[m("c",3000),m("d",4000)]:[m("a",1000),m("b",2000)]));
 });
 const h=await api.recentHistory("chat",2500,{pageSize:2,maxPages:3});
 assert.equal(h.complete,true);assert.deepEqual(h.messages.map(x=>x.id),["a","b","c","d"]);
 assert.equal(requests[1].searchParams.get("before"),new Date(3000).toISOString()+"|c");
});
test("pagination reports incomplete history rather than dropping replies",async()=>{
 const api=new Marinara({origin:"http://marinara",secret:"",user:"",pass:""},async()=>new Response(JSON.stringify([m("c",3000),m("d",4000)])));
 const h=await api.recentHistory("chat",1000,{pageSize:2,maxPages:1});
 assert.equal(h.complete,false);
});
test("gallery upload names match MIME and character gallery route",async()=>{
 const calls=[];
 const api=new Marinara({origin:"http://marinara",secret:"",user:"",pass:""},async(url,opts)=>{
  calls.push([url,opts.body.get("file").name]);return new Response(JSON.stringify({id:"g",url:"/api/gallery/file/chat/g.jpg"}));
 });
 const jpg=new Blob(["jpeg"],{type:"image/jpeg"});
 await api.upload("chat",jpg,"model","prompt");await api.mirrorCharacter("person",jpg);
 assert.deepEqual(calls,[["http://marinara/api/gallery/chat/upload","likeness.jpg"],["http://marinara/api/characters/person/gallery/upload","likeness.jpg"]]);
});
test("interrupted work becomes needs-review without resubmission",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"chroma-recovery-"));
 try{
  const l=new Ledger(dir);await l.init();await l.claim("a");await l.mark("a","generating");
  const next=new Ledger(dir);await next.init();await next.recoverInterrupted();
  assert.equal(next.state.jobs.a.status,"needs-review");assert.equal(next.state.jobs.a.stage,"generating");
  assert.equal(await next.claim("a"),false);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("native environment credentials override client keys",()=>{
 const c={textProvider:"nanogpt",imageProvider:"venice",textModels:{nanogpt:{writer:"writer"}},veniceModels:{gen:"image"}};
 const v=validate(c,{CHROMA_NANOGPT_KEY:"text",CHROMA_VENICE_KEY:"image"});
 assert.equal(v.textKey,"text");assert.equal(v.imageKey,"image");
});
test("invalid provider image rejected before upload",async()=>{
 await assert.rejects(image({gen:"test",imageKey:"test"},{prompt:"Garden"},{refs:[]},async()=>new Response(JSON.stringify({images:["YQ=="]}))),/signature invalid/);
});
test("hidden context is not sent to the planner",async()=>{
 let body;
 const cfg={provider:"nanogpt",writer:"writer",textKey:"test"};
 await plan(cfg,[m("a",1000,{hiddenFromAI:true}),m("b",2000)],[{id:"p",name:"Person"}],"roleplay",null,async(_url,opts)=>{
  body=JSON.parse(JSON.parse(opts.body).messages[1].content);
  return new Response(JSON.stringify({choices:[{message:{content:'{"picture":false}'}}]}));
 });
 assert.equal(body.recent.length,1);
});

test("planner validates two-person cast, framing and ordinary outfit state",async()=>{
 const cfg={provider:"nanogpt",writer:"writer",textKey:"test",ratio:"auto"};
 const people=[{id:"a",name:"A"},{id:"b",name:"B"}];
 const response={picture:true,characterId:"a",characterIds:["a","b"],prompt:"Two friends in a garden",framing:"landscape",outfits:{a:"blue coat",b:"green sweater"}};
 const mock=async()=>new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(response)}}]}));
 const p=await plan(cfg,[],people,"roleplay",null,mock,{outfits:{a:"red coat"}});
 assert.deepEqual(p.characterIds,["a","b"]);assert.equal(p.ratio,"4:3");assert.equal(p.outfits.b,"green sweater");
 response.characterIds=["a","unknown"];
 await assert.rejects(plan(cfg,[],people,"roleplay",null,mock),/Invalid pictured cast/);
});
test("two-person edit reserves one reference per character with safe mode off as on main",async()=>{
 const a={refs:["data:image/png;base64,YQ==","extra"]},b={refs:["data:image/png;base64,Yg=="]};
 let body;
 const r=await image({edit:"test",imageKey:"test"},{prompt:"Two friends in a garden",ratio:"4:3"},[a,b],async(_url,opts)=>{
  body=JSON.parse(opts.body);
  return new Response(new Uint8Array([137,80,78,71,13,10,26,10,0]),{headers:{"content-type":"image/png"}});
 });
 assert.equal(r.model,"test");assert.deepEqual(body.images,[a.refs[0],b.refs[0]]);assert.equal(body.aspect_ratio,"4:3");assert.equal(body.safe_mode,false);
});

test("Handy picture requests get the browser grace period and failed pictures can fall back",()=>{
 const row=m("a",1000),next=(message,age)=>nextReply([message],{enabledAt:1},"chat",null,1000+age);
 row.content='Garden. <handy img="portrait"/>';
 assert.equal(next(row,18000).pending,true);
 assert.equal(next({...row,content:'Garden. <pics="portrait">'},18000).pending,true);
 assert.equal(next(row,25000).reply,row);
 const failed={...row,extra:JSON.stringify({handyPicture:{state:"failed"}})};
 assert.equal(next(failed,18000).reply,failed);
 assert.equal(next({...row,content:'Garden. <handy act="wave"/>'},18000).reply.id,"a");
 assert.equal(next({...row,content:'<handy stop/>'},30000).advance.id,"a");
});
