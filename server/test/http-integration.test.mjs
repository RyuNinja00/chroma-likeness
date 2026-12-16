import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {once} from "node:events";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Marinara} from "../api.mjs";
import {Ledger,jobKey} from "../ledger.mjs";
import {Worker} from "../worker.mjs";
import {PhotoSpool} from "../recovery.mjs";
const pic=()=>new Blob([Uint8Array.from([137,80,78,71,13,10,26,10,0])],{type:"image/png"});
async function fixture(mode,fn){
 const dir=await mkdtemp(join(tmpdir(),"chroma-http-"));
 const reply={id:"reply1",role:"assistant",characterId:"p",content:"A walk in the garden.",createdAt:new Date(Date.now()-60000).toISOString(),extra:{tracker:"preserve"}};
 const chat={id:"a",mode,characterIds:["p"]};
 const shared={config:{initiative:"off",charGallery:"off"},serverRuntime:{enabled:true,protocol:"native-v1",scope:"all",revision:"r",enabledAt:Date.now()-120000},"serverManual/a":{id:"q",kind:"scene",scene:"Garden portrait",characterIds:["p"],replyId:reply.id,revision:"r",at:Date.now()}};
 const messages=[reply],counts={plan:0,image:0,upload:0,post:0,patch:0};
 const server=createServer(async(req,res)=>{
  try{
   assert.equal(req.headers["x-admin-secret"],"fake-admin");
   assert.equal(req.headers["x-marinara-csrf"],"1");
   const url=new URL(req.url,"http://localhost"),path=url.pathname;
   const chunks=[];for await(const c of req)chunks.push(c);
   const body=Buffer.concat(chunks);
   const json=()=>JSON.parse(body.toString());
   let out;
   if(path==="/api/personal-extensions/runtime/client")out=[{id:"ext",name:"Chroma Likeness",executionMode:"full-page"}];
   else if(path==="/api/personal-extensions/ext/storage"){if(req.method==="PATCH")Object.assign(shared,json());out={value:shared};}
   else if(path==="/api/chats")out=[chat];
   else if(path==="/api/chats/a")out=chat;
   else if(path==="/api/characters/p")out={id:"p",data:{name:"Person"}};
   else if(path==="/api/generate/status/a")out={active:false};
   else if(path==="/api/gallery/a/upload"){
    assert.equal(req.method,"POST");assert.match(req.headers["content-type"],/multipart\/form-data/);assert.ok(body.includes(Buffer.from("likeness.png")));counts.upload++;
    out={id:"g",url:"/api/gallery/file/a/g.png"};
   }else if(path==="/api/chats/a/messages"&&req.method==="GET")out=messages.slice(-Number(url.searchParams.get("limit")||32));
   else if(path==="/api/chats/a/messages"&&req.method==="POST"){
    counts.post++;messages.push({...json(),id:"photo1",createdAt:new Date().toISOString()});out=messages.at(-1);
   }else if(path==="/api/chats/a/messages/reply1/extra"&&req.method==="PATCH"){
    counts.patch++;reply.extra={...reply.extra,...json()};out=reply;
   }else{res.writeHead(404);res.end();return;}
   res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify(out));
  }catch(e){res.writeHead(500);res.end(JSON.stringify({error:e.message}));}
 });
 server.listen(0,"127.0.0.1");await once(server,"listening");
 try{
  const api=new Marinara({origin:"http://127.0.0.1:"+server.address().port,secret:"fake-admin",user:"",pass:""});
  const ledger=new Ledger(dir);await ledger.init();
  const providers={validate:()=>({}),profile:c=>({id:c.id}),plan:async(_cfg,turns)=>{assert.deepEqual(turns,[]);counts.plan++;return{characterId:"p",prompt:"Garden portrait",text:"Here is the garden!"};},image:async()=>{counts.image++;return{blob:pic(),model:"mock"};}};
  const worker=new Worker(api,ledger,providers);worker.spool=new PhotoSpool(dir);
  await fn({api,ledger,worker,shared,reply,messages,counts});
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(dir,{recursive:true,force:true});}
}
test("actual HTTP worker path posts one conversation image with persistent job marker",async()=>fixture("conversation",async({worker,shared,messages,counts,ledger})=>{
 await worker.tick();const id=jobKey("scene","a","q");
 assert.equal(ledger.state.jobs[id].status,"done");
 assert.equal(messages.at(-1).content,"Here is the garden!");
 assert.equal(messages.at(-1).extra.chromaServerJob,id);
 assert.equal(messages.at(-1).extra.attachments[0].url,"/api/gallery/file/a/g.png");
 assert.equal(shared["serverManualResult/a"].status,"done");
 assert.deepEqual(counts,{plan:1,image:1,upload:1,post:1,patch:0});
}));
test("actual HTTP roleplay scene attaches to the captured reply without losing existing metadata",async()=>fixture("roleplay",async({worker,reply,counts,ledger})=>{
 await worker.tick();
 assert.equal(ledger.state.jobs[jobKey("scene","a","q")].status,"done");
 assert.equal(reply.extra.tracker,"preserve");
 assert.equal(reply.extra.attachments[0].galleryId,"g");
 assert.deepEqual(counts,{plan:1,image:1,upload:1,post:0,patch:1});
}));
test("gallery upload response cannot cross chat boundaries",async()=>{
 const api=new Marinara({origin:"http://marinara",secret:"",user:"",pass:""},async()=>new Response(JSON.stringify({id:"g",url:"/api/gallery/file/other/g.png"})));
 await assert.rejects(api.upload("a",pic(),"test","garden"),/Unexpected gallery URL/);
});
test("delivery refuses changed target without posting",async()=>fixture("roleplay",async({api,reply,counts})=>{
 const old={...reply,content:"Earlier text"};
 await assert.rejects(api.deliver({id:"a",mode:"roleplay"},old,"p",{id:"g",url:"/api/gallery/file/a/g.png"},"Garden","job"),/Target reply changed/);
 assert.equal(counts.post+counts.patch,0);
}));
