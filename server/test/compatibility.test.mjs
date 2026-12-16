import test from "node:test";
import assert from "node:assert/strict";
import {compatibility} from "../compatibility.mjs";
import {Marinara} from "../api.mjs";
import {pollDelay} from "../worker.mjs";
const modes=["conversation","roleplay","game"];
const chats=modes.flatMap(mode=>[1,2,3].map(i=>({id:"private-"+mode+i,mode,characterIds:["private-card"]})));
const m=(id,at)=>({id,createdAt:new Date(at).toISOString(),content:"private transcript"});
function fixture(){
 const calls=[];
 const api={
 extension:async()=>({id:"private-extension"}),storage:async()=>({config:{key:"secret-key"}}),chats:async()=>chats,
 chat:async id=>chats.find(c=>c.id===id),generationStatus:async()=>({active:false,translating:false}),
 page:async(id,n,before)=>{calls.push([id,before]);return before?[m("older",1000)]:[m("first",2000),m("last",3000)];},
 gallery:async()=>[{url:"private-url"}],character:async()=>({id:"private-card",data:{description:"private card"}})
 };
 return {api,calls};
}
test("audit samples two chats per mode, validates cursor and omits private data",async()=>{
 const {api,calls}=fixture(),out=await compatibility(api);
 assert.equal(out.ok,true);assert.deepEqual(out.samples.map(s=>s.sampled),[2,2,2]);
 assert.equal(calls.length,12);
 assert.doesNotMatch(JSON.stringify(out),/private-|private transcript|secret-key/);
});
test("audit respects selected scope and records unsupported routes without leaking details",async()=>{
 const {api}=fixture();
 api.storage=async()=>({serverRuntime:{enabled:true,scope:"selected",chatIds:[chats[0].id]}});
 api.gallery=async()=>{throw Object.assign(Error("private-url"),{status:404});};
 const out=await compatibility(api);
 assert.equal(out.ok,false);assert.deepEqual(out.samples.map(s=>s.sampled),[1,0,0]);
 assert.equal(out.samples[0].checks[0].checks.find(c=>c.name==="chat gallery").detail,"HTTP 404");
 assert.doesNotMatch(JSON.stringify(out),/private-/);
});
test("audit flags repeated cursor pages",async()=>{
 const {api}=fixture();api.page=async()=>[m("a",1000),m("b",2000)];
 const out=await compatibility(api);
 assert.equal(out.ok,false);
 assert.equal(out.samples[0].checks[0].checks.find(c=>c.name==="message pagination").ok,false);
});
test("API rejects malformed storage and messages",async()=>{
 const api=new Marinara({origin:"http://local",secret:"",user:"",pass:""},async()=>new Response(JSON.stringify({value:[]})));
 await assert.rejects(api.storage({id:"e"}),/Invalid extension storage/);
 api.fetcher=async()=>new Response(JSON.stringify([{id:"a",createdAt:"bad"}]));
 await assert.rejects(api.page("a"),/Malformed message page/);
});
test("API sorts timestamps and same-time IDs consistently with worker cursor",async()=>{
 const api=new Marinara({origin:"http://local",secret:"",user:"",pass:""},async()=>new Response(JSON.stringify([m("b",1000),m("A",1000),m("z",500)])));
 assert.deepEqual((await api.page("a")).map(x=>x.id),["z","A","b"]);
});

test("Engine polling backs off after repeated failure and resets after recovery",()=>{
 assert.deepEqual([0,1,2,3,4,5,10].map(pollDelay),[6000,12000,24000,48000,96000,120000,120000]);
});
test("repeated full cursor page remains incomplete",async()=>{
 const api=new Marinara({origin:"http://local",secret:"",user:"",pass:""},async()=>new Response(JSON.stringify([m("a",1000),m("b",2000)])));
 const result=await api.recentHistory("a",500,{pageSize:2,maxPages:5});
 assert.equal(result.complete,false);assert.equal(result.messages.length,2);
});
